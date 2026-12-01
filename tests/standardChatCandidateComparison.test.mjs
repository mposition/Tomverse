import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, rmdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { compareStandardChatCandidates, standardCandidatePlan } from "../scripts/compare-standard-chat-candidates.mjs";
import { responseLatencyContext } from "../lib/responseLatencyCore.ts";

const build = "a".repeat(40);
const cutoff = "2026-11-18T03:34:55.633Z";
const received = "2026-11-18T03:21:00Z";
const settingsSha256 = "c".repeat(64);
const models = standardCandidatePlan.suggestedModels;
const script = fileURLToPath(new URL("../scripts/compare-standard-chat-candidates.mjs", import.meta.url));

function fixture(caseIndex = 0, repeat = 0) {
  const row = standardCandidatePlan.cases[caseIndex];
  const a = { traceId: randomUUID(), promptSha256: row.promptSha256, settingsSha256, webSearchMode: "off", answerSha256: "1".repeat(64) };
  const b = { ...a, traceId: randomUUID(), answerSha256: "2".repeat(64) };
  const checks = Object.fromEntries(Object.keys(row.checks).map(key => [key, true]));
  const review = {
    reviewedAt: "2026-11-18T03:25:00Z",
    a: { answerSha256: a.answerSha256, checks: { ...checks } },
    b: { answerSha256: b.answerSha256, checks: { ...checks } },
    ab: "A", ba: "B",
  };
  const samples = Object.entries({ a, b }).flatMap(([arm, capture]) => {
    const common = { createdAt: received, product: "chat", mode: "manual", outcome: "completed" };
    return [
      { ...common, id: `${capture.traceId}:server`, source: "server", modelId: models[arm],
        timings: { _context: responseLatencyContext({ RAILWAY_GIT_COMMIT_SHA: build }) } },
      { ...common, id: `${capture.traceId}:client`, source: "client", modelId: null,
        timings: { firstContentMs: arm === "a" ? 300 : 180, completionMs: arm === "a" ? 600 : 420 } },
    ];
  });
  return { pair: { caseId: row.id, repeat, a, b, review }, samples };
}

const report = (fixtures, origin = "recorded", overrides = {}) => compareStandardChatCandidates(
  { version: standardCandidatePlan.version, origin, cycleStartsAt: cutoff, build, models, settingsSha256,
    pairs: fixtures.map(row => row.pair), ...overrides },
  fixtures.flatMap(row => row.samples),
);

test("the offline plan freezes three official-source prompts and their review criteria", () => {
  const plan = JSON.parse(execFileSync(process.execPath, ["--import", "tsx", script, "--plan"], { encoding: "utf8" }));
  assert.deepEqual(plan, standardCandidatePlan);
  assert.deepEqual(plan.cases.map(row => row.kind), ["general", "coding", "multilingual"]);
  for (const row of plan.cases) {
    assert.equal(row.promptSha256, createHash("sha256").update(row.prompt).digest("hex"));
    assert.ok(Object.keys(row.checks).length > 0);
    for (const { url, excerpt } of row.sources) {
      assert.ok(row.prompt.includes(url) && row.prompt.includes(excerpt));
      assert.ok(["science.nasa.gov", "www.rfc-editor.org"].includes(new URL(url).hostname));
    }
  }
});

test("the CLI joins the local fixture manifest and timing export without producing pre-cycle evidence", () => {
  const { pair, samples } = fixture();
  const dir = mkdtempSync(join(tmpdir(), "standard-candidate-test-"));
  const manifestPath = join(dir, "manifest.json"), timingsPath = join(dir, "timings.json");
  try {
    writeFileSync(manifestPath, JSON.stringify({
      version: standardCandidatePlan.version, origin: "fixture", cycleStartsAt: cutoff, settingsSha256, build, models, pairs: [pair],
    }));
    writeFileSync(timingsPath, JSON.stringify(samples));
    const artifact = JSON.parse(execFileSync(process.execPath, ["--import", "tsx", script, "--manifest", manifestPath,
      "--timings", timingsPath], { encoding: "utf8" }));
    assert.deepEqual(artifact, report([{ pair, samples }], "fixture"));
  } finally {
    rmSync(manifestPath, { force: true });
    rmSync(timingsPath, { force: true });
    rmdirSync(dir);
  }
});

test("quality and both latency endpoints are independent; repetitions yield one reviewed case", () => {
  const fixtures = [fixture(), fixture(0, 1), fixture(1)];
  fixtures[2].pair.review.ab = fixtures[2].pair.review.ba = "equal";
  const result = report(fixtures);
  assert.deepEqual(result.rows.map(row => row.quality.verdict), ["a", "a", "tie"]);
  assert.equal(result.latency.firstContentMs.bMinusA.p50Ms, -120);
  assert.equal(result.latency.completionMs.bMinusA.p95Ms, -180);
  assert.equal(result.latency.completionMs.a.count, 3);
  assert.deepEqual(result.preCycleComparisons.map(row => [row.kind, row.verdict, row.repetitions]),
    [["general", "a", 2], ["coding", "tie", 1]]);
  assert.deepEqual(report(fixtures, "fixture").preCycleComparisons, []);
  assert.doesNotMatch(JSON.stringify(result), new RegExp(fixtures[0].pair.a.traceId));
});

test("dispatch controls, late measurements, failed answers and missing browser timing remain distinct", () => {
  const badPrompt = fixture(0, 0), wrongModel = fixture(0, 1), wrongBuild = fixture(0, 2);
  const wrongSearch = fixture(0, 3), failed = fixture(0, 4), late = fixture(1), noBrowser = fixture(2);
  badPrompt.pair.b.promptSha256 = "e".repeat(64);
  wrongModel.samples[2].modelId = models.a;
  wrongBuild.samples[2].timings._context.build = "f".repeat(40);
  wrongSearch.pair.b.webSearchMode = "always";
  failed.samples[2].outcome = "empty";
  late.samples[3].createdAt = cutoff;
  noBrowser.samples.pop();
  const result = report([badPrompt, wrongModel, wrongBuild, wrongSearch, failed, late, noBrowser]);
  assert.deepEqual(result.rows.slice(0, 4).map(row => row.issue),
    ["prompt_mismatch", "dispatch_mismatch", "build_mismatch", "search_or_settings_mismatch"]);
  assert.equal(result.rows[4].b.serverOutcome, "empty");
  assert.equal(result.rows[4].quality.verdict, "undecided");
  assert.equal(result.rows[5].b.browserIssue, "missing_browser_sample");
  assert.equal(result.rows[5].b.browserOutcome, null);
  assert.equal(result.rows[6].b.completionMs, null);
  assert.equal(result.latency.completionMs.b.count, 0);
  assert.deepEqual(result.preCycleComparisons, []);
});

test("missing checks, disagreement, post-cutoff reviews and changed answers cannot become evidence", () => {
  const disagreements = fixture(0, 1), missingCheck = fixture(1), late = fixture(2), changedAnswer = fixture(2, 1);
  disagreements.pair.review.ba = "A";
  delete missingCheck.pair.review.b.checks.citations;
  late.pair.review.reviewedAt = cutoff;
  changedAnswer.pair.review.a.answerSha256 = "f".repeat(64);
  const result = report([fixture(), disagreements, missingCheck, late, changedAnswer]);
  assert.deepEqual(result.rows.map(row => row.quality.issue),
    [null, "quality_not_established", "incomplete_checks", "review_outside_window", "review_answer_mismatch"]);
  assert.deepEqual(result.preCycleComparisons, []);
  assert.throws(() => report([fixture()], "recorded", { models: { ...models, b: "gemini-3-7-flash" } }), /standard-tier/);
  const duplicate = fixture();
  assert.throws(() => report([duplicate, duplicate]), /appears more than once/);
});
