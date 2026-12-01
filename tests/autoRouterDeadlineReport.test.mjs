import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, rmdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { summarizeAutoRouterDeadlines } from "../scripts/report-auto-router-deadlines.mjs";

const call = (traceId, extra = {}) => ({
  event: "chat_auto_llm_router", routerModelId: "gpt-6-luna", version: "auto-router-v2", traceId,
  outcome: "picked", taskKind: "general", timeoutMs: 7_000, latencyMs: 2_000,
  rewriteAsked: false, combinedImageIntent: false, searchPlanAsked: false, routerLocationScope: null,
  reasoningEffort: "low", ...extra,
});

const failure = (traceId, extra = {}) => ({
  event: "auto_llm_router_call_failed", source: "live", traceId, routerModelId: "gpt-6-luna",
  outcome: "timeout", timeoutMs: 7_000, ...extra,
});

const wrapped = row => ({ attributes: Object.entries(row).map(([key, value]) => ({ key, value: JSON.stringify(value) })) });

test("groups compare picked p90 to each applied deadline with other outcomes still visible", () => {
  const records = [
    call("one"), call("two", { latencyMs: 4_500 }),
    call("deadline", { latencyMs: 7_001, outcome: "timeout" }),
    failure("deadline", { abortSource: "router_deadline" }),
    call("image", { timeoutMs: 8_000, latencyMs: 6_000, combinedImageIntent: true }),
    call("search", { searchPlanAsked: true, routerLocationScope: "existing" }),
    call("external", { taskKind: "external_api" }),
  ];
  const report = summarizeAutoRouterDeadlines(records);
  assert.equal(report.calls, 6);
  assert.equal(report.deadlineKnown, 6);
  assert.equal(report.groups.length, 4);
  const [plain] = report.groups;
  assert.equal(plain.deadlineMs, 7_000);
  assert.deepEqual(plain.outcomes, { picked: 2, invalid: 0, error: 0, timeout: 1 });
  assert.deepEqual(plain.causes, { router_deadline: 1 });
  assert.deepEqual(plain.latency, { count: 3, p50Ms: 4_500, p90Ms: 7_001, p95Ms: 7_001 });
  assert.deepEqual(plain.pickedLatency, { count: 2, p50Ms: 2_000, p90Ms: 4_500, p95Ms: 4_500 });
  assert.equal(plain.p90MarginMs, 2_500);
  assert.equal(report.groups.find(group => group.combinedImage).deadlineMs, 8_000);
  assert.equal(report.groups.find(group => group.surface === "external_api").latency.count, 1);
});

test("older summaries recover only matching failure deadlines and keep unknown causes and deadlines", () => {
  const result = summarizeAutoRouterDeadlines([
    wrapped(call("legacy-picked", { taskKind: undefined, timeoutMs: undefined, combinedImageIntent: undefined })),
    call("legacy-timeout", { outcome: "timeout", timeoutMs: undefined }),
    failure("legacy-timeout"),
    call("caller", { outcome: "error" }),
    failure("caller", { outcome: "error", abortSource: "caller" }),
    call("provider", { outcome: "error", failure: { kind: "provider", statusCode: 503 } }),
    call("mismatched", { outcome: "timeout" }),
    failure("mismatched", { timeoutMs: 8_000, abortSource: "router_deadline" }),
    failure("mismatched", { source: "routing_optimizer", abortSource: "router_deadline" }),
  ]);
  assert.equal(result.deadlineKnown, 4);
  assert.equal(result.deadlineUnknown, 1);
  assert.equal(result.deadlineFromFailure, 1);
  const known = result.groups.find(group => group.deadlineMs === 7_000);
  assert.deepEqual(known.causes, { timeout_cause_unknown: 2, caller: 1, provider_http: 1 });
  assert.equal(known.pickedLatency.count, 0);
  assert.equal(known.p90MarginMs, null);
  const missing = result.groups.find(group => group.deadlineMs === null);
  assert.equal(missing.surface, "unknown");
  assert.equal(missing.combinedImage, null);
  assert.equal(missing.p90MarginMs, null);
});

test("identical rows count once, malformed records are counted and conflicting observations are refused", () => {
  const row = call("duplicate");
  const result = summarizeAutoRouterDeadlines([row, { message: JSON.stringify(row) }, call("bad", { latencyMs: -1 })]);
  assert.equal(result.calls, 1);
  assert.equal(result.invalidRecords, 1);
  assert.throws(() => summarizeAutoRouterDeadlines([row, { ...row, timeoutMs: 8_000 }]), /Conflicting router call/);
});

test("the offline CLI accepts Railway JSONL and emits aggregate fields only", () => {
  const script = fileURLToPath(new URL("../scripts/report-auto-router-deadlines.mjs", import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), "router-deadline-test-"));
  const path = join(dir, "logs.jsonl");
  try {
    const input = [wrapped({ ...call("private-trace"), prompt: "private request text" }), { message: "irrelevant" }];
    writeFileSync(path, input.map(row => JSON.stringify(row)).join("\n"), "utf8");
    const output = execFileSync(process.execPath, ["--import", "tsx", script, "--logs", path], { encoding: "utf8" });
    assert.deepEqual(JSON.parse(output), summarizeAutoRouterDeadlines(input));
    assert.doesNotMatch(output, /private-trace|private request text/);
  } finally {
    rmSync(path, { force: true });
    rmdirSync(dir);
  }
});
