import assert from "node:assert/strict";
import test, { mock } from "node:test";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";
import { createClientLatency } from "../../lib/responseLatencyClient";
import { responseLatencyContext } from "../../lib/responseLatencyCore";

const root = resolve(import.meta.dirname, "../..");
const url = (path: string) => pathToFileURL(resolve(root, path)).href;
const require = createRequire(import.meta.url);
process.env.DATABASE_URL = "postgresql://test:test@127.0.0.1:1/test";
process.env.NEXTAUTH_SECRET = "response-latency-test-only";
process.env.ALLOWED_REQUEST_HOSTS = "localhost:3100";
process.env.NEXTAUTH_URL = "http://localhost:3100";
delete process.env.E2E_DISABLE_DATABASE;

const writes: Record<string, unknown>[] = [];
const samples = new Map<string, unknown>();
let unavailable = false;
const prisma = {
  responseLatencySample: {
    createMany: async (args: { data: { id: string }[]; skipDuplicates: boolean }) => {
      writes.push(args);
      assert.equal(args.skipDuplicates, true);
      if (unavailable) throw new Error("database unavailable");
      for (const row of args.data) if (!samples.has(row.id)) samples.set(row.id, row);
    },
    findMany: async () => { if (unavailable) throw new Error("database unavailable"); return [...samples.values()]; },
  },
  comparisonReviewRun: { findMany: async () => [] },
};
mock.module(url("lib/prisma.ts"), { namedExports: { prisma } });
const security = require(resolve(root, "lib/apiSecurity.ts")) as typeof import("../../lib/apiSecurity");
let limited = false;
mock.module(url("lib/apiSecurity.ts"), { namedExports: { ...security,
  consumeApiRateLimit: async () => {
    if (limited) throw new security.ApiSecurityError(429, "API_RATE_LIMITED", "rate limited");
  },
} });

let loaded: {
  POST: (request: Request) => Promise<Response>;
  createToken: (id: string, product: "chat", mode: "auto" | "manual") => string | null;
  evidence: () => Promise<{ status: string }>;
} | undefined;
async function load() {
  if (!loaded) {
    const route = await import(url("app/api/chat/timing/route.ts"));
    const token = await import(url("lib/responseLatencyToken.ts"));
    const store = await import(url("lib/responseLatencyStore.ts"));
    loaded = { POST: route.POST, createToken: token.createResponseLatencyToken, evidence: store.readResponseLatencyEvidence };
  }
  return loaded;
}
const request = (body: unknown, origin: string | null = "http://localhost:3100") => new Request("http://localhost:3100/api/chat/timing", {
  method: "POST", headers: { "Content-Type": "application/json", ...(origin ? { Origin: origin } : {}) }, body: JSON.stringify(body),
});

test("timing endpoint rejects absent/foreign origins, forged proofs and content fields before writing or logging a sample id", async (t) => {
  const warnings = t.mock.method(console, "warn", () => {});
  const { POST, createToken } = await load();
  const body = { token: createToken(randomUUID(), "chat", "auto"), outcome: "completed", prepareMs: 5, firstContentMs: 10, completionMs: 20 };
  const before = writes.length;
  assert.equal((await POST(request(body, null))).status, 403);
  assert.equal((await POST(request(body, "https://attacker.test"))).status, 403);
  assert.equal((await POST(request({ ...body, token: "forged" }))).status, 403);
  assert.equal((await POST(request({ ...body, prompt: "never store this" }))).status, 400);
  assert.equal((await POST(request({ ...body, firstContentMs: 3 }))).status, 400);
  assert.equal(writes.length, before);
  assert.equal(warnings.mock.callCount(), 0);
});

test("a valid proof records one sample; replay cannot overwrite it or choose dimensions", async (t) => {
  const warnings = t.mock.method(console, "warn", () => {});
  const { POST, createToken } = await load();
  const id = randomUUID();
  const body = { token: createToken(id, "chat", "auto"), outcome: "completed", prepareMs: 5, firstContentMs: 10, completionMs: 20 };
  assert.equal((await POST(request(body))).status, 204);
  assert.equal((await POST(request({ ...body, completionMs: 30 }))).status, 204);
  assert.deepEqual(samples.get(`${id}:client`), {
    id: `${id}:client`, product: "chat", mode: "auto", modelId: null, provider: null, source: "client", outcome: "completed",
    timings: { prepareMs: 5, firstContentMs: 10, completionMs: 20 },
  });
  limited = true;
  try {
    const before = writes.length;
    assert.equal((await POST(request(body))).status, 429);
    assert.equal(writes.length, before);
    assert.deepEqual(warnings.mock.calls[0].arguments, [JSON.stringify({
      event: "response_latency_report_refused", sampleId: `${id}:client`, status: 429,
    })]);
  } finally { limited = false; }
});

test("only a signed failure report logs its bounded browser observation", async (t) => {
  const { POST, createToken } = await load();
  const logs = t.mock.method(console, "info", () => {});
  const id = randomUUID();
  const body = { token: createToken(id, "chat", "manual"), outcome: "failed", failure: "client_deadline",
    prepareMs: 5, firstContentMs: 10, completionMs: 20 };
  assert.equal((await POST(request({ ...body, token: "forged" }))).status, 403);
  assert.equal((await POST(request({ ...body, failure: "private browser error" }))).status, 400);
  assert.equal((await POST(request({ ...body, outcome: "cancelled" }))).status, 400);
  assert.equal(logs.mock.callCount(), 0);
  assert.equal((await POST(request(body))).status, 204);
  assert.equal(logs.mock.callCount(), 1);
  assert.deepEqual(JSON.parse(String(logs.mock.calls[0].arguments[0])), {
    event: "chat_client_turn_failed", sampleId: id, product: "chat", mode: "manual",
    failure: "client_deadline", firstContentSeen: true,
  });
  assert.equal((samples.get(`${id}:client`) as { outcome: string }).outcome, "failed");
});

test("telemetry outages are traceable and do not break responses or produce zero latencies", async (t) => {
  const warnings = t.mock.method(console, "warn", () => {});
  const { POST, createToken, evidence } = await load();
  const id = randomUUID();
  const body = { token: createToken(id, "chat", "auto"), outcome: "failed",
    prepareMs: 5, firstContentMs: null, completionMs: 20 };
  unavailable = true;
  try {
    const response = await POST(request(body));
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.equal(samples.has(`${id}:client`), false);
    assert.deepEqual(warnings.mock.calls[0].arguments, [JSON.stringify({
      event: "response_latency_record_failed", sampleId: `${id}:client`, source: "client",
    })]);
    assert.deepEqual(await evidence(), { status: "unavailable", windowDays: 7 });
  } finally { unavailable = false; }
  assert.equal((await POST(request(body))).status, 204);
  assert.equal((await POST(request(body))).status, 204);
  assert.equal((samples.get(`${id}:client`) as { outcome: string }).outcome, "failed");
});

test("a presearch browser sample pairs when the timing retry can write after a transient outage", { timeout: 5_000 }, async (t) => {
  const { POST, createToken } = await load();
  const store = await import(url("lib/responseLatencyStore.ts")) as typeof import("../../lib/responseLatencyStore");
  const id = randomUUID();
  const modelId = "presearch-timing-delivery-model";
  await store.recordResponseLatency(`${id}:server`, {
    product: "chat", mode: "auto", source: "server", modelId, provider: "openai", outcome: "completed",
    timings: { presearchMs: 40, firstContentMs: 140 },
  });
  const statuses: number[] = [];
  const delivered = Promise.withResolvers<void>();
  t.mock.method(console, "warn", () => {});
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    unavailable = statuses.length === 0;
    try {
      const response = await POST(request(JSON.parse(String(init.body))));
      statuses.push(response.status);
      if (statuses.length === 2) delivered.resolve();
      return response;
    } finally { unavailable = false; }
  });
  let now = 10;
  const recorder = createClientLatency(0, {}, () => now);
  recorder.dispatched();
  recorder.headers(new Response(null, { headers: { "X-Response-Latency-Token": createToken(id, "chat", "auto")! } }));
  now = 160; recorder.content("answer");
  now = 230; recorder.finish("completed");
  await delivered.promise;
  assert.deepEqual(statuses, [503, 204]);
  const evidence = await store.readResponseLatencyEvidence();
  assert.equal(evidence.status, "available");
  const browser = evidence.groups.find(group => group.source === "client" && group.modelId === modelId);
  assert.equal(browser?.count, 1);
  assert.equal(browser?.timings.firstContentMs.p95Ms, 160);
  assert.equal(browser?.timings.completionMs.p95Ms, 230);
});

test("bounded optional stages are stored; content and server timing impersonation are refused", async () => {
  const { POST, createToken } = await load();
  const id = randomUUID();
  const body = { token: createToken(id, "chat", "auto"), outcome: "completed", prepareMs: 10, firstContentMs: 20, completionMs: 30,
    stages: { contextPrepareMs: 7, draftPrepareMs: 6, dispatchToContentMs: 10 } };
  for (const stages of [{ prompt: "never store" }, { routingMs: 1 }, { locationMs: 31 }]) {
    assert.equal((await POST(request({ ...body, stages }))).status, 400);
  }
  assert.equal((await POST(request(body))).status, 204);
  assert.deepEqual((samples.get(`${id}:client`) as { timings: unknown }).timings,
    { ...body.stages, prepareMs: 10, firstContentMs: 20, completionMs: 30 });
});

test("server stages separate routing from admission and provider/tool waiting", async () => {
  const { createServerLatency } = await import(url("lib/responseLatencyServer.ts"));
  const id = randomUUID();
  let time = 0;
  const timing = createServerLatency(id, () => time);
  time = 10; const stopRouting = timing.stage("routingMs");
  time = 40; stopRouting();
  time = 55; timing.provider();
  time = 100; timing.content();
  time = 120; timing.content(); timing.finish("completed", "model", "provider");
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.deepEqual((samples.get(`${id}:server`) as { timings: unknown }).timings,
    { beforeRoutingMs: 10, routingMs: 30, preProviderMs: 55, afterRoutingMs: 15,
      firstContentMs: 100, providerToContentMs: 45, settlementMs: 120, _context: responseLatencyContext(process.env) });
});

test("a turn that dies before its stream can say how far it got and which step was open", async () => {
  const { createServerLatency } = await import(url("lib/responseLatencyServer.ts"));
  let time = 0;
  const timing = createServerLatency(randomUUID(), () => time);
  time = 10; timing.checkpoint("refinerConsumed");
  time = 20; const stopRouting = timing.stage("routingMs");
  time = 35; stopRouting();
  time = 40; timing.checkpoint("accessAcquired");
  time = 50; timing.stage("presearchMs");
  time = 12_000;
  const seen = timing.prestream();
  assert.equal(seen.elapsedMs, 12_000);
  assert.deepEqual(seen.checkpoints, [{ name: "refinerConsumed", ms: 10 }, { name: "accessAcquired", ms: 40 }]);
  assert.equal(seen.timings.routingMs, 15);
  assert.equal(seen.openStage, "presearchMs", "the stage still running when the request ended");
  assert.equal(seen.openStageMs, 11_950);
  assert.ok(!("openStage" in { ...createServerLatency(randomUUID(), () => 0).prestream() }), "nothing open, nothing reported");
  // Bounded, whatever a future caller does.
  for (let index = 0; index < 100; index += 1) timing.checkpoint(`c${index}`);
  assert.ok(timing.prestream().checkpoints.length <= 32);
});

test("the server timing store separates both probe arms on the same build and mode", async t => {
  const { createServerLatency } = await import(url("lib/responseLatencyServer.ts"));
  const { readResponseLatencyEvidence } = await import(url("lib/responseLatencyStore.ts")) as typeof import("../../lib/responseLatencyStore");
  const build = "c".repeat(40);
  const previousBuild = process.env.RAILWAY_GIT_COMMIT_SHA;
  process.env.RAILWAY_GIT_COMMIT_SHA = build;
  t.after(() => {
    if (previousBuild === undefined) delete process.env.RAILWAY_GIT_COMMIT_SHA;
    else process.env.RAILWAY_GIT_COMMIT_SHA = previousBuild;
  });
  for (const [arm, routingMs] of [["control", 40], ["fast_path", 0]] as const) {
    let time = 0;
    const timer = createServerLatency(randomUUID(), () => time);
    timer.dimensions.mode = "auto";
    timer.dimensions.product = "chat";
    timer.trivialRouterArm(arm);
    const stop = timer.stage("routingMs");
    time = routingMs;
    stop();
    timer.finish("completed", "probe-model", "openai");
  }
  const evidence = await readResponseLatencyEvidence();
  assert.equal(evidence.status, "available");
  const groups = evidence.groups.filter(group => group.modelId === "probe-model");
  assert.deepEqual(groups.map(group => [group.context?.build, group.mode, group.context?.trivialRouterArm, group.timings.routingMs.p50Ms]),
    [[build, "auto", "control", 40], [build, "auto", "fast_path", 0]]);
});

test("the store attributes only server samples and reads legacy and deployment cohorts separately", async () => {
  const store = await import(url("lib/responseLatencyStore.ts"));
  const old = process.env.RAILWAY_GIT_COMMIT_SHA;
  try {
    process.env.RAILWAY_GIT_COMMIT_SHA = "a".repeat(40);
    const sample = { product: "chat", mode: "auto", modelId: "cohort-model", provider: "openai", source: "server", outcome: "completed", timings: { firstContentMs: 100 } };
    await store.recordResponseLatency(randomUUID(), sample);
    process.env.RAILWAY_GIT_COMMIT_SHA = "b".repeat(40);
    await store.recordResponseLatency(randomUUID(), sample);
    await store.recordResponseLatency(randomUUID(), { ...sample, source: "client", context: responseLatencyContext(process.env) });
    samples.set("legacy", { ...sample, timings: { firstContentMs: 200 } });
    const evidence = await store.readResponseLatencyEvidence();
    const groups = evidence.groups.filter((group: { modelId: string }) => group.modelId === "cohort-model");
    assert.equal(groups.length, 4);
    assert.deepEqual(groups.filter((group: { context?: unknown }) => group.context).map((group: { context: { build: string } }) => group.context.build), ["a".repeat(40), "b".repeat(40)]);
    assert.equal(groups.find((group: { source: string }) => group.source === "client").context, undefined);
  } finally {
    if (old === undefined) delete process.env.RAILWAY_GIT_COMMIT_SHA; else process.env.RAILWAY_GIT_COMMIT_SHA = old;
  }
});

test("the evidence reader pairs signed browser reports with server build/model without changing browser durations", async () => {
  const store = await import(url("lib/responseLatencyStore.ts"));
  const { POST, createToken } = await load();
  const id = randomUUID();
  await store.recordResponseLatency(`${id}:server`, { product: "chat", mode: "auto", source: "server", modelId: "paired-model", provider: "openai", outcome: "completed", timings: { firstContentMs: 100 } });
  assert.equal((await POST(request({ token: createToken(id, "chat", "auto"), outcome: "completed", prepareMs: 5, firstContentMs: 110, completionMs: 200 }))).status, 204);
  const evidence = await store.readResponseLatencyEvidence();
  const client = evidence.groups.find((group: { source: string; modelId: string }) => group.source === "client" && group.modelId === "paired-model");
  assert.ok(client.context);
  assert.equal(client.timings.firstContentMs.p50Ms, 110);
  assert.equal(client.timings.completionMs.p50Ms, 200);
  assert.equal((samples.get(`${id}:client`) as { timings: { _context?: unknown } }).timings._context, undefined);
});

test("paired browser reports keep the observed Refiner arms and both latency endpoints separate", async () => {
  const { createServerLatency } = await import(url("lib/responseLatencyServer.ts"));
  const store = await import(url("lib/responseLatencyStore.ts"));
  const { POST, createToken } = await load();
  for (const [path, arm, firstContentMs, completionMs] of [
    [undefined, "sequential", 130, 240], [undefined, "overlap", 100, 235],
    ["text", "sequential", 120, 230], ["text", "overlap", 90, 225],
  ] as const) {
    const id = randomUUID();
    const timing = createServerLatency(id);
    Object.assign(timing.dimensions, { product: "chat", mode: "auto" });
    timing.setRefinerRouterPreparation(arm, path);
    timing.finish("completed", "same-refiner-trial-model", "openai");
    const body = { token: createToken(id, "chat", "auto"), outcome: "completed", prepareMs: 5,
      stages: { refinerPrepareMs: 4 }, firstContentMs, completionMs };
    assert.equal((await POST(request({ ...body, refinerRouterPreparation: "overlap", refinerRouterPath: "text" }))).status, 400);
    assert.equal((await POST(request(body))).status, 204);
  }
  const evidence = await store.readResponseLatencyEvidence();
  const browser = evidence.groups.filter((group: { source: string; modelId: string }) =>
    group.source === "client" && group.modelId === "same-refiner-trial-model");
  assert.deepEqual(browser.map((group: { context: { refinerRouterPath?: string; refinerRouterPreparation: string };
    timings: Record<string, { p50Ms: number }> }) => [group.context.refinerRouterPath, group.context.refinerRouterPreparation,
    group.timings.refinerPrepareMs.p50Ms, group.timings.firstContentMs.p50Ms, group.timings.completionMs.p50Ms]),
    [[undefined, "sequential", 4, 130, 240], [undefined, "overlap", 4, 100, 235],
      ["text", "sequential", 4, 120, 230], ["text", "overlap", 4, 90, 225]]);
});
