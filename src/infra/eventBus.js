import { randomBytes } from "node:crypto";
import { EventEmitter } from "node:events";

export const STREAM_KEY = "crm:events";
export const GROUP_NAME = "crm:workers";
export const DLQ_STREAM_KEY = "crm:events:dlq";
export const MAX_RETRIES = 3;

/**
 * Factory Event Bus:
 * - Redis Streams bila `redisUrl` disediakan (mode multi-proses & multi-instance).
 * - In-memory EventEmitter bila `redisUrl` kosong atau saat pengujian lokal.
 */
export async function createEventBus(optionsOrLogger) {
  const options =
    typeof optionsOrLogger === "object" &&
    optionsOrLogger !== null &&
    "logger" in optionsOrLogger
      ? optionsOrLogger
      : { logger: optionsOrLogger, redisUrl: null };

  const { redisUrl, logger } = options;

  if (!redisUrl) {
    return createMemoryEventBus(logger);
  }

  try {
    return await createRedisEventBus(redisUrl, logger);
  } catch (err) {
    logger?.error("eventBus.redis_init_failed", {
      err: err.message,
      fallback: "memory",
    });
    return createMemoryEventBus(logger);
  }
}

/**
 * In-process event bus fallback.
 */
export function createMemoryEventBus(logger) {
  const emitter = new EventEmitter();
  const pending = new Set();

  return Object.freeze({
    kind: "memory",

    publish(event, payload) {
      setImmediate(() => emitter.emit(event, payload));
    },

    subscribe(event, handler) {
      emitter.on(event, (payload) => {
        const task = Promise.resolve()
          .then(() => handler(payload))
          .catch((err) =>
            logger?.error?.("event.handler_failed", { event, err }),
          )
          .finally(() => pending.delete(task));
        pending.add(task);
      });
    },

    drain: () => Promise.allSettled([...pending]),
  });
}

/**
 * Distributed Event Bus berbasis Redis Streams (XADD, XREADGROUP, XACK).
 */
export async function createRedisEventBus(redisUrl, logger) {
  const { createClient } = await import("redis");

  const producer = createClient({ url: redisUrl });
  producer.on("error", (err) =>
    logger?.error?.("eventBus.producer_error", { err: err.message }),
  );
  await producer.connect();

  const consumer = producer.duplicate();
  consumer.on("error", (err) =>
    logger?.error?.("eventBus.consumer_error", { err: err.message }),
  );
  await consumer.connect();

  const consumerId = `worker-${process.pid}-${randomBytes(4).toString("hex")}`;
  const subscribers = new Map(); // eventType -> Set of handler functions
  const pending = new Set();
  let stopping = false;

  // 1. Setup Consumer Group jika belum ada
  try {
    await consumer.xGroupCreate(STREAM_KEY, GROUP_NAME, "$", {
      MKSTREAM: true,
    });
    logger?.info?.("eventBus.group_created", {
      group: GROUP_NAME,
      stream: STREAM_KEY,
    });
  } catch (err) {
    if (!err.message?.includes("BUSYGROUP")) {
      logger?.warn?.("eventBus.group_create_warn", { err: err.message });
    }
  }

  // 2. Dispatcher untuk memproses pesan yang diterima dari Stream
  async function processMessage(message) {
    const { id, message: fields } = message;
    const type = fields.type;
    const rawPayload = fields.payload;
    const retryCount = Number.parseInt(fields.retry ?? "0", 10);

    let payload;
    try {
      payload = JSON.parse(rawPayload);
    } catch {
      logger?.error?.("eventBus.corrupt_payload", { id, type, rawPayload });
      await producer
        .xAdd(DLQ_STREAM_KEY, "*", {
          type: type ?? "unknown",
          payload: rawPayload ?? "",
          error: "Invalid JSON payload",
          failedAt: new Date().toISOString(),
        })
        .catch(() => {});
      await producer.xAck(STREAM_KEY, GROUP_NAME, id).catch(() => {});
      return;
    }

    const handlers = subscribers.get(type);
    if (!handlers || handlers.size === 0) {
      // Tidak ada subscriber untuk tipe event ini, ACK agar tidak tersangkut di PEL
      await producer.xAck(STREAM_KEY, GROUP_NAME, id).catch(() => {});
      return;
    }

    try {
      for (const handler of handlers) {
        await handler(payload);
      }
      await producer.xAck(STREAM_KEY, GROUP_NAME, id);
    } catch (err) {
      const nextRetry = retryCount + 1;
      logger?.error?.("event.handler_failed", {
        event: type,
        messageId: id,
        retry: nextRetry,
        err: err.message,
      });

      if (nextRetry >= MAX_RETRIES) {
        logger?.warn?.("event.moved_to_dlq", {
          event: type,
          messageId: id,
          retries: nextRetry,
          err: err.message,
        });
        await producer
          .xAdd(DLQ_STREAM_KEY, "*", {
            type,
            payload: rawPayload,
            error: err.message,
            failedAt: new Date().toISOString(),
            retries: String(nextRetry),
          })
          .catch(() => {});
      } else {
        // Re-publish ke stream dengan increment counter
        await producer
          .xAdd(STREAM_KEY, "*", {
            type,
            payload: rawPayload,
            retry: String(nextRetry),
            lastError: err.message,
          })
          .catch(() => {});
      }
      // Selalu ACK pesan lama yang telah diproses/dialihkan
      await producer.xAck(STREAM_KEY, GROUP_NAME, id).catch(() => {});
    }
  }

  // 3. Consumer Polling Loop (non-blocking XREADGROUP)
  async function runConsumerLoop() {
    while (!stopping) {
      try {
        const streams = await consumer.xReadGroup(
          GROUP_NAME,
          consumerId,
          [{ key: STREAM_KEY, id: ">" }],
          { COUNT: 10, BLOCK: 2000 },
        );

        if (!streams || !streams.length) continue;

        for (const stream of streams) {
          for (const message of stream.messages) {
            if (stopping) break;
            const task = processMessage(message).finally(() =>
              pending.delete(task),
            );
            pending.add(task);
          }
        }
      } catch (err) {
        if (stopping) break;
        logger?.error?.("eventBus.read_error", { err: err.message });
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
  }

  // Jalankan consumer loop di background
  runConsumerLoop().catch((err) => {
    logger?.error?.("eventBus.loop_fatal", { err: err.message });
  });

  return Object.freeze({
    kind: "redis",
    consumerId,

    publish(event, payload) {
      const data = {
        type: event,
        payload: JSON.stringify(payload),
        retry: "0",
        publishedAt: new Date().toISOString(),
      };
      // Fire-and-forget dengan error logging agar tidak memblokir thread HTTP
      producer.xAdd(STREAM_KEY, "*", data).catch((err) => {
        logger?.error?.("event.publish_failed", { event, err: err.message });
      });
    },

    subscribe(event, handler) {
      if (!subscribers.has(event)) {
        subscribers.set(event, new Set());
      }
      subscribers.get(event).add(handler);
    },

    async drain() {
      stopping = true;
      await Promise.allSettled([...pending]);
      try {
        await consumer.quit();
        await producer.quit();
      } catch (err) {
        logger?.warn?.("eventBus.drain_close_error", { err: err.message });
      }
    },
  });
}
