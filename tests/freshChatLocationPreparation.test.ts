import assert from "node:assert/strict";
import test from "node:test";
import { createChatLocationSession } from "@tomverse/chat-core";
import { chatLocationSession, prepareFreshChatLocationIntent } from "../lib/chatLocationClient";
import { createClientLatency } from "../lib/responseLatencyClient";
import { clientLatencyBodySchema } from "../lib/responseLatencyCore";

test("a classified fresh intent records the part before the saved turn needed it", async t => {
  const scope = "account:timed";
  const text = "Where am I?";
  const opened = Promise.withResolvers<void>();
  const classifier = Promise.withResolvers<Response>();
  const report = Promise.withResolvers<unknown>();
  let now = 100;
  t.mock.method(performance, "now", () => now);
  const fetchMock = t.mock.method(globalThis, "fetch", async (url: RequestInfo | URL, init?: RequestInit) => {
    if (url === "/api/chat/location-intent") {
      opened.resolve();
      return classifier.promise;
    }
    assert.equal(url, "/api/chat/timing");
    report.resolve(JSON.parse(String(init?.body)));
    return new Response(null, { status: 204 });
  });
  chatLocationSession.setIdentity(scope);
  t.after(() => chatLocationSession.setIdentity(null));

  const latency = createClientLatency(now);
  const reader = prepareFreshChatLocationIntent(scope, "timed", text).handoff();
  await opened.promise;
  now = 110;
  const finishSave = latency.stage("messageSaveMs");
  now = 140;
  finishSave();
  const read = reader.readForSavedTurn(scope, text, new AbortController().signal, latency.freshLocation);
  now = 170;
  classifier.resolve(Response.json({ preparationOutcome: "classified", requiresLocation: false }));
  assert.equal(await read, false);
  latency.dispatched();
  latency.headers(new Response(null, { headers: { "X-Response-Latency-Token": "fixture" } }));
  now = 200;
  latency.content("First body");
  now = 220;
  latency.streamEnded();
  latency.finish("completed");

  const captured = clientLatencyBodySchema.parse(await report.promise);
  assert.equal(captured.stages?.messageSaveMs, 30);
  assert.equal(captured.stages?.locationIntentMs, 70);
  assert.equal(captured.stages?.freshLocationOverlapMs, 40);
  assert.equal(captured.firstContentMs, 100);
  assert.equal(captured.completionMs, 120);
  assert.equal(fetchMock.mock.callCount(), 2);
});

test("stopping a saved-turn reader preserves its in-flight decision for a reconnect", async t => {
  const scope = "account:reconnect";
  const text = "Where am I?";
  const response = Promise.withResolvers<Response>();
  const reading = Promise.withResolvers<void>();
  const request = t.mock.method(globalThis, "fetch", async () => response.promise);
  chatLocationSession.setIdentity(scope);
  const reader = prepareFreshChatLocationIntent(scope, "reconnect", text).handoff();
  let deviceReads = 0;
  const turns = createChatLocationSession(async () => {
    deviceReads++;
    return { latitude: -27.47, longitude: 153.03, accuracy: 100, timestamp: Date.now() };
  });
  turns.setIdentity(scope);
  const first = new AbortController();
  const stopped = turns.readForTurn(scope, first.signal, {
    turnId: "saved",
    requiresLocation: async () => {
      reading.resolve();
      return (await reader.readForSavedTurn(scope, text, first.signal, () => {
        assert.fail("a stopped reader must not record overlap");
      })) === true;
    },
  });
  await reading.promise;
  first.abort();
  await assert.rejects(stopped, { name: "AbortError" });
  const reconnected = turns.readForTurn(scope, new AbortController().signal, {
    turnId: "saved",
    requiresLocation: () => assert.fail("the saved decision is shared by turn id"),
  });
  assert.equal(deviceReads, 0);
  response.resolve(Response.json({ preparationOutcome: "classified", requiresLocation: true }));
  const fix = await reconnected;
  assert.ok(fix && turns.canShare(fix, scope));
  assert.equal(deviceReads, 1);
  assert.equal(request.mock.callCount(), 1);
});

test("only a different authored question on the same account can fall back after an uncertain call", async t => {
  const scope = "account:fallback";
  const request = t.mock.method(globalThis, "fetch", async () => {
    throw Error("transport outcome unknown");
  });
  chatLocationSession.setIdentity(scope);
  const reader = prepareFreshChatLocationIntent(scope, "fallback", "first question").handoff();
  const read = (owner: string, text: string) => reader.readForSavedTurn(owner, text,
    new AbortController().signal, (_duration, overlap) => assert.equal(overlap, undefined));
  assert.equal(await read(scope, "first question"), false);
  assert.equal(await read(scope, "different saved text"), null);
  chatLocationSession.setIdentity("account:other");
  assert.equal(await read("account:other", "different saved text"), false);
  assert.equal(await read(scope, "first question"), false);
  assert.equal(await read(scope, "different saved text"), false);
  assert.equal(request.mock.callCount(), 1);
});
