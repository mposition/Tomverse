import assert from "node:assert/strict";
import test from "node:test";
import { createHmac, randomUUID } from "node:crypto";
import { setImmediate } from "node:timers/promises";
import { RESPONSE_LATENCY_ANALYSIS_RULE, clientLatencyBodySchema, latencyDistribution, summarizeResponseLatency, responseLatencyContext, storedResponseLatencyTimings, attributePairedClientLatency, type ClientLatencyFailure, type ResponseLatencySample } from "../lib/responseLatencyCore";
import { createResponseLatencyToken, verifyResponseLatencyToken } from "../lib/responseLatencyToken";
import { createClientLatency } from "../lib/responseLatencyClient";
import { createLatencyStages } from "../lib/responseLatencyStages";

test("stage observations keep overlapping work separate and stop exactly once", async () => {
  let time = 0;
  const recorder = createLatencyStages({}, () => time);
  const context = recorder.stage("contextPrepareMs");
  time = 20;
  const draft = recorder.stage("draftPrepareMs");
  time = 50; context();
  time = 70; draft(); context();
  assert.deepEqual({ ...recorder.timings }, { contextPrepareMs: 50, draftPrepareMs: 50 });
  await assert.rejects(recorder.measure("refinerPrepareMs", async () => { time = 100; throw Error("refused"); }));
  assert.equal(recorder.timings.refinerPrepareMs, 30);
});

test("full send reports separate preparation, headers, first content, stream end and finalization", async () => {
  const original = globalThis.fetch;
  let time = 100;
  let body: Record<string, unknown> = {};
  globalThis.fetch = async (_url, init) => { body = JSON.parse(String(init?.body)); return new Response(null, { status: 204 }); };
  try {
    const recorder = createClientLatency(0, { contextPrepareMs: 50, draftPrepareMs: 50 }, () => time);
    const location = recorder.stage("locationMs");
    time = 130; location(); recorder.dispatched();
    time = 200; recorder.headers(new Response(null, { headers: { "X-Response-Latency-Token": "proof" } }));
    recorder.content(" ");
    time = 300; recorder.content("answer");
    time = 400; recorder.content("longer answer"); recorder.streamEnded();
    time = 420; recorder.finish("completed");
    assert.ok(clientLatencyBodySchema.safeParse(body).success);
    assert.deepEqual(body, { token: "proof", outcome: "completed", prepareMs: 130, firstContentMs: 300, completionMs: 420,
      stages: { contextPrepareMs: 50, draftPrepareMs: 50, locationMs: 30, responseHeadersMs: 70,
        dispatchToContentMs: 170, contentToEndMs: 100, clientFinalizeMs: 20 } });
    for (const stages of [{ prompt: "private" }, { contextPrepareMs: -1 }, { modelSyncMs: 421 }, { routingMs: 4 }]) {
      assert.equal(clientLatencyBodySchema.safeParse({ ...body, stages }).success, false);
    }
    // An intent lookup can finish before the panel asks for its result.
    // Its overlap can exceed the remaining location wait, up to the full lookup.
    for (const overlap of [0, 70, 100]) {
      const stages = { locationIntentMs: 100, freshLocationOverlapMs: overlap, locationMs: 30 };
      assert.ok(clientLatencyBodySchema.safeParse({ ...body, stages }).success);
    }
    for (const stages of [{ freshLocationOverlapMs: 1 }, { locationIntentMs: 100, freshLocationOverlapMs: 101 }]) {
      assert.equal(clientLatencyBodySchema.safeParse({ ...body, stages }).success, false);
    }
    const restored = createClientLatency(undefined, { contextPrepareMs: 5_000 }, () => time);
    restored.dispatched();
    restored.headers(new Response(null, { headers: { "X-Response-Latency-Token": "proof" } }));
    time += 10; restored.content("restored answer"); restored.finish("completed");
    assert.ok(clientLatencyBodySchema.safeParse(body).success);
    assert.equal((body.stages as Record<string, number>).contextPrepareMs, undefined);
  } finally { globalThis.fetch = original; }
});

test("a rejected timing report leaves one content-free local observation with the same browser clock", () => {
  const name = "tomverse.chat.turn";
  const original = globalThis.fetch;
  const reports: Array<{ firstContentMs: number | null; completionMs: number }> = [];
  globalThis.fetch = async (_url, init) => {
    reports.push(JSON.parse(String(init?.body)));
    return new Response(null, { status: 429 });
  };
  let now = 100;
  try {
    performance.clearMeasures(name);
    const turn = createClientLatency(now, {}, () => now);
    turn.dispatched();
    turn.headers(new Response(null, { headers: { "X-Response-Latency-Token": "test-only-proof" } }));
    now += 700;
    turn.content("private answer");
    now += 130;
    turn.finish("completed");
    turn.finish("cancelled");
    const [entry] = performance.getEntriesByName(name, "measure") as PerformanceMeasure[];
    assert.equal(reports.length, 1);
    assert.equal(entry.startTime, 100);
    assert.equal(entry.duration, reports[0].completionMs);
    assert.deepEqual(entry.detail, { clock: "submit", outcome: "completed", firstContentMs: reports[0].firstContentMs });

    const restored = createClientLatency(undefined, {}, () => now);
    restored.headers(new Response(null, { headers: { "X-Response-Latency-Token": "another-proof" } }));
    now += 17;
    restored.finish("cancelled");
    const entries = performance.getEntriesByName(name, "measure") as PerformanceMeasure[];
    assert.equal(entries.length, 1);
    assert.equal(entries[0].duration, 17);
    assert.deepEqual(entries[0].detail, { clock: "panel", outcome: "cancelled", firstContentMs: null });
  } finally {
    globalThis.fetch = original;
    performance.clearMeasures(name);
  }
});

test("timing submission retries the same sample once on transport or server failure", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const attempts: RequestInit[] = [];
  const responses: Response[] = [];
  let response: number | "transport" | "adapter" = 204;
  t.mock.method(globalThis, "fetch", (_url: string, options: RequestInit) => {
    attempts.push(options);
    if (response === "adapter") throw new Error("keepalive unavailable");
    if (response === "transport") return Promise.reject(new TypeError("transport interrupted"));
    const reply = new Response(response === 204 ? null : "Timing report unavailable", { status: response });
    responses.push(reply);
    return Promise.resolve(reply);
  });

  for (const [initial, retry, total] of [
    ["transport", 204, 2], ["adapter", 204, 2], [503, 503, 2], [502, 204, 2],
    [204, 204, 1], [400, 204, 1], [403, 204, 1], [429, 204, 1],
  ] as const) {
    attempts.length = 0;
    responses.length = 0;
    response = initial;
    const recorder = createClientLatency(0, {}, () => 10);
    recorder.headers(new Response(null, { headers: { "X-Response-Latency-Token": "signed-proof" } }));
    recorder.content("private text");
    recorder.finish("completed");
    recorder.finish("failed");
    await setImmediate();
    response = retry;
    t.mock.timers.runAll();
    await setImmediate();
    assert.deepEqual(attempts.map(attempt => attempt.keepalive), total === 2 ? [true, false] : [true], String(initial));
    assert.ok(responses.every(reply => reply.body === null || reply.bodyUsed), String(initial));
    assert.ok(attempts.every(attempt => attempt.body === attempts[0].body));
    assert.doesNotMatch(String(attempts[0].body), /private text/);
  }
});

test("a failed browser turn reports how far its stream got, and only a failure carries one", () => {
  const original = globalThis.fetch;
  const reports: Array<Record<string, unknown>> = [];
  globalThis.fetch = async (_url, init) => { reports.push(JSON.parse(String(init?.body))); return new Response(null, { status: 204 }); };
  let now = 0;
  const turn = (run: (recorder: ReturnType<typeof createClientLatency>) => void,
    outcome: "completed" | "cancelled" | "failed" = "failed", observedFailure?: ClientLatencyFailure) => {
    const recorder = createClientLatency(0, {}, () => now);
    recorder.dispatched();
    recorder.headers(new Response(null, { headers: { "X-Response-Latency-Token": "proof" } }));
    now += 10; run(recorder); now += 10;
    recorder.finish(outcome, observedFailure);
    return reports.at(-1)!;
  };
  try {
    assert.equal(turn(() => {}).failure, "stream_broken_before_content");
    assert.equal(turn(r => r.content("partial")).failure, "stream_broken_after_content");
    assert.equal(turn(r => r.streamEnded()).failure, "ended_without_content");
    assert.equal(turn(r => { r.content("partial"); r.streamEnded(); }).failure, "ended_after_content");
    for (const reason of ["client_deadline", "server_deadline", "server_reported_failure", "missing_response_body", "response_persistence"] as const) {
      assert.equal(turn(r => r.streamEnded(), "failed", reason).failure, reason);
    }
    for (const outcome of ["completed", "cancelled"] as const) {
      assert.equal("failure" in turn(r => r.streamEnded(), outcome, "client_deadline"), false);
    }
    for (const report of reports) assert.ok(clientLatencyBodySchema.safeParse(report).success);
    const failed = reports[0];
    assert.equal(clientLatencyBodySchema.safeParse({ ...failed, outcome: "completed" }).success, false);
    assert.equal(clientLatencyBodySchema.safeParse({ ...failed, failure: "private text" }).success, false);
  } finally { globalThis.fetch = original; }
});

test("distributions distinguish missing data from zero and separate product/source cohorts", () => {
  assert.deepEqual(latencyDistribution([]), { count: 0, p50Ms: null, p95Ms: null });
  assert.deepEqual(latencyDistribution([30, 0, 10, 20]), { count: 4, p50Ms: 10, p95Ms: 30 });
  const sample: ResponseLatencySample = { product: "chat", mode: "auto", source: "server", modelId: "a", provider: "openai", outcome: "completed", timings: { firstContentMs: 100 } };
  const summary = summarizeResponseLatency([sample, { ...sample, outcome: "failed", timings: {} }, { ...sample, product: "review" }, { ...sample, source: "client" }]);
  assert.equal(summary.groups.length, 4);
  assert.equal(summary.groups[0].count, 1);
  assert.equal(summary.groups[0].timings.firstContentMs.count, 1);
  assert.equal(summary.groups[0].evidence, "small_sample");
  assert.deepEqual(summary.groups[0].outcomes, { completed: 1 });
  assert.deepEqual(summary.groups[1].outcomes, { failed: 1 });
});

test("client reports reject text, dimensions, negative, excessive and out-of-order durations", () => {
  const valid = { token: "proof", outcome: "completed", prepareMs: 10, firstContentMs: 20, completionMs: 30 };
  assert.ok(clientLatencyBodySchema.safeParse(valid).success);
  for (const extra of [{ prompt: "secret" }, { modelId: "forged" }, { prepareMs: -1 }, { completionMs: 3_600_001 }, { firstContentMs: 9 }, { firstContentMs: 31 }]) {
    assert.equal(clientLatencyBodySchema.safeParse({ ...valid, ...extra }).success, false);
  }
});

test("server cohorts separate deployments, configured flags and unknown history without recording environment values", () => {
  const context = responseLatencyContext({ RAILWAY_GIT_COMMIT_SHA: "a".repeat(40), CHAT_ROUTER_PRESEARCH_ENABLED: "true", DATABASE_URL: "private", CHAT_ROUTER_COMPACT_SEARCH_MENU_ENABLED: "private" });
  assert.deepEqual(context, { build: "a".repeat(40), routerPresearch: "true", parallelContextPrecheck: "unset", compactSearchMenu: "other" });
  assert.doesNotMatch(JSON.stringify(context), /private|DATABASE_URL/);
  assert.equal(responseLatencyContext({ RAILWAY_GIT_COMMIT_SHA: "invalid" }).build, null);
  const sample: ResponseLatencySample = { product: "chat", mode: "auto", source: "server", modelId: "a", provider: "openai", outcome: "completed", timings: { firstContentMs: 100, settlementMs: 200 } };
  const summary = summarizeResponseLatency([sample, { ...sample, context }, { ...sample, context },
    { ...sample, context: { ...context, build: "b".repeat(40) } },
    { ...sample, context: { ...context, parallelContextPrecheck: "true" } }]);
  assert.deepEqual(summary.groups.map(group => group.count), [2, 1, 1, 1]);
  assert.equal(summary.groups[0].context?.build, context.build);
  assert.equal(summary.groups[1].context, undefined);
  assert.equal(summary.groups[0].timings.firstContentMs.p50Ms, 100);
  assert.ok(!("_context" in summary.groups[0].timings));
  assert.deepEqual(storedResponseLatencyTimings({ firstContentMs: 0, _context: context }), { timings: { firstContentMs: 0 }, context });
  assert.deepEqual(storedResponseLatencyTimings({ firstContentMs: 0 }), { timings: { firstContentMs: 0 }, context: undefined });
  assert.equal(storedResponseLatencyTimings({ prompt: "private", _context: context }), null);
  assert.equal(storedResponseLatencyTimings({ firstContentMs: 0, _context: { ...context, secret: "private" } })?.context, undefined);
  assert.equal(clientLatencyBodySchema.safeParse({ token: "proof", outcome: "completed", prepareMs: 0, firstContentMs: 0, completionMs: 1, context }).success, false);
});

test("exact request pairs give browser timings their server deployment/model while missing or mismatched pairs stay unknown", () => {
  const context = responseLatencyContext({ RAILWAY_GIT_COMMIT_SHA: "a".repeat(40) });
  const base: ResponseLatencySample = { product: "chat", mode: "auto", source: "server", modelId: "actual-model", provider: "openai", outcome: "completed", context, timings: { firstContentMs: 100 } };
  const rows = attributePairedClientLatency([{ ...base, id: "request:server" },
    { ...base, id: "request:client", source: "client", modelId: null, context: undefined, timings: { firstContentMs: 150, completionMs: 900 } },
    { ...base, id: "missing:client", source: "client", context: undefined },
    { ...base, id: "request:client", source: "client", mode: "manual", context: undefined }]);
  assert.equal(rows[1].context?.build, context.build);
  assert.equal(rows[1].modelId, "actual-model");
  assert.equal(rows[1].timings.completionMs, 900);
  assert.equal(rows[2].context, undefined);
  assert.equal(rows[3].context, undefined);
  assert.ok(rows.every(row => !("id" in row)));
});

test("timing proof binds dimensions and purpose, expires and rejects tampering", () => {
  const old = process.env.NEXTAUTH_SECRET;
  process.env.NEXTAUTH_SECRET = "latency-test-only-secret";
  try {
    const id = randomUUID();
    const token = createResponseLatencyToken(id, "review", "auto", 100)!;
    assert.equal(verifyResponseLatencyToken(token, 200)?.id, id);
    assert.equal(verifyResponseLatencyToken(token, 200)?.product, "review");
    assert.equal(verifyResponseLatencyToken(token, 3_600_100), null);
    assert.equal(verifyResponseLatencyToken(`${token}x`, 200), null);
    const [body, signature] = token.split(".");
    const payload = JSON.parse(Buffer.from(body, "base64url").toString());
    payload.product = "chat";
    assert.equal(verifyResponseLatencyToken(`${Buffer.from(JSON.stringify(payload)).toString("base64url")}.${signature}`, 200), null);
    payload.purpose = "unrelated-feature";
    const wrongPurpose = Buffer.from(JSON.stringify(payload)).toString("base64url");
    const wrongSignature = createHmac("sha256", process.env.NEXTAUTH_SECRET).update(`response-latency:${wrongPurpose}`).digest("base64url");
    assert.equal(verifyResponseLatencyToken(`${wrongPurpose}.${wrongSignature}`, 200), null);
    process.env.NEXTAUTH_SECRET = "rotated";
    assert.equal(verifyResponseLatencyToken(token, 200), null);
    delete process.env.NEXTAUTH_SECRET;
    assert.equal(createResponseLatencyToken(id, "chat", "manual"), null);
  } finally {
    if (old === undefined) delete process.env.NEXTAUTH_SECRET; else process.env.NEXTAUTH_SECRET = old;
  }
});

test("browser sends one bounded report without answer text, only after a signed header", async () => {
  const original = globalThis.fetch;
  const bodies: Record<string, unknown>[] = [];
  globalThis.fetch = async (_url, init) => { bodies.push(JSON.parse(String(init?.body))); return new Response(null, { status: 204 }); };
  try {
    const absent = createClientLatency();
    absent.finish("failed");
    assert.equal(bodies.length, 0);
    const recorder = createClientLatency(performance.now() - 100);
    recorder.dispatched();
    recorder.headers(new Response(null, { headers: { "X-Response-Latency-Token": "proof" } }));
    recorder.content(" ");
    recorder.content("private answer never sent");
    recorder.finish("completed");
    recorder.finish("failed");
    assert.equal(bodies.length, 1);
    assert.ok(clientLatencyBodySchema.safeParse(bodies[0]).success);
    assert.doesNotMatch(JSON.stringify(bodies), /private answer/);
    await Promise.resolve();
    globalThis.fetch = () => { throw new Error("native adapter unavailable"); };
    const native = createClientLatency();
    native.headers(new Response(null, { headers: { "X-Response-Latency-Token": "proof" } }));
    assert.doesNotThrow(() => native.finish("failed"));
  } finally { globalThis.fetch = original; }
});

test("presearch evidence separates tokenless failures from server-completed attempts missing a browser report", async () => {
  const original = globalThis.fetch;
  let sent = 0;
  globalThis.fetch = async () => { sent += 1; return new Response(null, { status: 204 }); };
  try {
    // A failed_before_stream response carries no latency token, so its browser pair can never exist.
    const tokenless = createClientLatency(performance.now() - 50);
    tokenless.dispatched();
    tokenless.headers(new Response(null, { status: 500 }));
    tokenless.finish("failed");
    assert.equal(sent, 0);
  } finally { globalThis.fetch = original; }
  assert.match(RESPONSE_LATENCY_ANALYSIS_RULE, /missingClientNoToken attempts failed before a stream/);
  assert.match(RESPONSE_LATENCY_ANALYSIS_RULE, /missingClientServerCompleted attempts finished on the server/);
});
