import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createEventBus, createMemoryEventBus } from "../src/infra/eventBus.js";

describe("EventBus (Memory)", () => {
  it("delivers events to subscribers asynchronously", async () => {
    const bus = createMemoryEventBus();
    const received = [];

    bus.subscribe("test.event", (payload) => {
      received.push(payload);
    });

    bus.publish("test.event", { message: "hello" });
    bus.publish("test.event", { message: "world" });

    await bus.drain();
    // Allow macrotasks to flush
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(received.length, 2);
    assert.deepEqual(received[0], { message: "hello" });
    assert.deepEqual(received[1], { message: "world" });
  });

  it("tolerates failing handlers without crashing", async () => {
    const bus = createMemoryEventBus();
    let secondHandlerRan = false;

    bus.subscribe("test.failing", () => {
      throw new Error("Boom!");
    });

    bus.subscribe("test.failing", () => {
      secondHandlerRan = true;
    });

    bus.publish("test.failing", { data: 123 });
    await bus.drain();
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(secondHandlerRan, true);
  });

  it("createEventBus defaults to memory when redisUrl is null", async () => {
    const bus = await createEventBus({ redisUrl: null });
    assert.equal(bus.kind, "memory");
    await bus.drain();
  });
});
