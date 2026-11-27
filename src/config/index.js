import { availableParallelism } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT_DIR = fileURLToPath(new URL("../../", import.meta.url));

function required(env, name) {
  const value = env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

function integer(env, name, fallback) {
  const raw = env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number.parseInt(raw, 10);
  if (!Number.isSafeInteger(value))
    throw new Error(`${name} must be an integer`);
  return value;
}

function key32(env, name) {
  const key = Buffer.from(required(env, name), "base64");
  if (key.length !== 32)
    throw new Error(`${name} must be 32 bytes (base64). Run: npm run keys`);
  return key;
}

function parseKeyRing(env) {
  const activeKeyId = env.PII_ACTIVE_KEY_ID || "k1";
  if (env.PII_KEY_RING) {
    try {
      const parsed = JSON.parse(env.PII_KEY_RING);
      const keys = {};
      for (const [kid, val] of Object.entries(parsed)) {
        const buf = Buffer.from(val, "base64");
        if (buf.length !== 32) throw new Error(`Key "${kid}" must be 32 bytes`);
        keys[kid] = buf;
      }
      return { activeKeyId, keys };
    } catch (e) {
      throw new Error(`Invalid PII_KEY_RING: ${e.message}`);
    }
  }

  const primaryKey = key32(env, "PII_ENCRYPTION_KEY");
  const keys = { [activeKeyId]: primaryKey };

  for (const [k, v] of Object.entries(env)) {
    const match = k.match(/^PII_KEY_([A-Za-z0-9_-]+)$/);
    if (match && v) {
      const kid = match[1].toLowerCase();
      const buf = Buffer.from(v, "base64");
      if (buf.length === 32) keys[kid] = buf;
    }
  }

  return { activeKeyId, keys };
}

function workers(raw) {
  if (raw === "auto") return availableParallelism();
  const n = Number.parseInt(raw ?? "1", 10);
  return Number.isSafeInteger(n) && n > 0 ? n : 1;
}

function deepFreeze(obj) {
  for (const value of Object.values(obj)) {
    if (value && typeof value === "object" && !Buffer.isBuffer(value))
      deepFreeze(value);
  }
  return Object.freeze(obj);
}

/** Reads and validates configuration once at startup (fail fast). */
export function loadConfig(env = process.env) {
  const nodeEnv = env.NODE_ENV ?? "development";

  return deepFreeze({
    env: nodeEnv,
    isProduction: nodeEnv === "production",
    http: {
      host: env.HOST ?? "0.0.0.0",
      port: integer(env, "PORT", 3000),
      bodyLimitBytes: integer(env, "BODY_LIMIT_BYTES", 256 * 1024),
      requestTimeoutMs: integer(env, "REQUEST_TIMEOUT_MS", 30_000),
      headersTimeoutMs: 15_000,
      keepAliveTimeoutMs: 65_000,
      shutdownTimeoutMs: integer(env, "SHUTDOWN_TIMEOUT_MS", 15_000),
      trustProxy: env.TRUST_PROXY === "true",
      publicDir: path.join(ROOT_DIR, "public"),
      vendorDir: {
        fontawesome: path.join(
          ROOT_DIR,
          "node_modules",
          "@fortawesome",
          "fontawesome-free",
        ),
        fontDisplay: path.join(
          ROOT_DIR,
          "node_modules",
          "@fontsource",
          "cormorant-garamond",
          "files",
        ),
        fontText: path.join(
          ROOT_DIR,
          "node_modules",
          "@fontsource-variable",
          "manrope",
          "files",
        ),
      },
    },
    db: {
      url: required(env, "DATABASE_URL"),
      poolMax: integer(env, "DB_POOL_MAX", 10),
      statementTimeoutMs: integer(env, "DB_STATEMENT_TIMEOUT_MS", 10_000),
    },
    redisUrl: env.REDIS_URL || null,
    security: {
      piiKey: parseKeyRing(env),
      blindIndexKey: key32(env, "BLIND_INDEX_KEY"),
      tokenSecret: key32(env, "TOKEN_SECRET"),
      tokenTtlSec: integer(env, "TOKEN_TTL_SEC", 8 * 60 * 60),
      webhookSecret: required(env, "WEBHOOK_SECRET"),
    },
    rateLimit: {
      globalPerMinute: integer(env, "RATE_LIMIT_PER_MINUTE", 300),
      loginPerMinute: integer(env, "LOGIN_RATE_LIMIT_PER_MINUTE", 10),
    },
    appointments: {
      slotMinutes: 30,
      slotCapacity: integer(env, "APPOINTMENT_SLOT_CAPACITY", 3),
    },
    integrations: {
      // Partner APIs on private/internal addresses (and plain http) are refused in
      // production unless explicitly allowed; development allows localhost mocks.
      allowPrivateHosts:
        env.INTEGRATION_ALLOW_PRIVATE_HOSTS === undefined ||
        env.INTEGRATION_ALLOW_PRIVATE_HOSTS === ""
          ? nodeEnv !== "production"
          : env.INTEGRATION_ALLOW_PRIVATE_HOSTS === "true",
    },
    courier: {
      apiKey:
        env.COURIER_API_KEY ||
        "JVWcXS0BXeWB3qfXsegMrIbYjOu68NziAH5gK5R0K5pZx1ohV6",
      baseUrl: env.COURIER_BASE_URL || "https://use.api.co.id",
      defaultOriginDistrict: env.COURIER_DEFAULT_ORIGIN_DISTRICT || "317305",
      defaultSenderName: env.COURIER_SENDER_NAME || "Raja Emas Indonesia",
      defaultSenderPhone: env.COURIER_SENDER_PHONE || "081199998888",
      defaultSenderAddress:
        env.COURIER_SENDER_ADDRESS ||
        "Jl. Kebon Jeruk Raya No. 27, Jakarta Barat",
    },
    cluster: { workers: workers(env.CLUSTER_WORKERS) },
    log: { level: env.LOG_LEVEL ?? "info" },
  });
}
