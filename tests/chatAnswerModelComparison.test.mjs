import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rmdir, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { compareAnswerModels } from "../scripts/compare-chat-answer-models.mjs";

const control = {
  build: "a".repeat(40),
  questionSha256: "b".repeat(64),
  evidenceSha256: "c".repeat(64),
  searchSettingsSha256: "d".repeat(64),
  presearchEnabled: true,
};
const pair = {
  caseId: "voyager", repeat: 1,
  a: { ...control, modelId: "gpt-5-4-mini", traceId: "00000000-0000-4000-8000-000000000001" },
  b: { ...control, modelId: "gemini-3-6-flash", traceId: "00000000-0000-4000-8000-000000000002" },
};
const event = ({ modelId, traceId }, firstProviderOutputMs, answerProviderMs) => ({
  event: "chat_turn_timing", traceId, modelId, outcome: "completed",
  serverMsToFirstVisibleChunk: 150, serverMsToSettlement: 230,
  search: {
    flagEnabled: true, planOffered: true, plannedQueries: 2, selectionEligible: true,
    presearchEntered: true, presearchBackendRequests: 2, evidenceInjected: true, injectedSources: 2,
    modelCalls: 1, modelCallsWithSearchResults: 0, finishedSteps: 1, toolOnlySearchSteps: 0, searchToolCalls: 0,
    searchStepsAfterResults: 0, answerBackendRequests: 0, successfulBackendRequests: 2,
    returnedSources: 2, sourceCards: 2, mentionedSources: 2, mentionedInjectedSources: 2,
    firstProviderOutputMs, answerProviderMs, presearchMs: 35,
  },
});
const timing = ({ traceId }, firstContentMs, completionMs) => ({
  id: `${traceId}:client`, source: "client", product: "chat", mode: "auto", outcome: "completed",
  timings: { firstContentMs, completionMs },
});
const events = () => [event(pair.a, 20, 110), event(pair.b, 30, 90)];
const timings = () => [timing(pair.a, 400, 900), timing(pair.b, 600, 800)];

test("compares different actual models with paired first content, completion and provider timings", () => {
  const report = compareAnswerModels([pair], events(), timings());
  assert.equal(report.matchedPairs, 1);
  assert.deepEqual(report.models, { a: pair.a.modelId, b: pair.b.modelId });
  assert.equal(report.matched.firstMs.bMinusA.p50, 200);
  assert.equal(report.matched.completionMs.bMinusA.p95, -100);
  assert.equal(report.matched.answerProviderMs.bMinusA.p95, -20);
  assert.equal(report.matched.firstProviderOutputMs.bMinusA.p95, 10);
  const serialized = JSON.stringify(report);
  assert.ok(!serialized.includes(pair.a.traceId));
  assert.ok(!serialized.includes(control.evidenceSha256));
  const missing = compareAnswerModels([pair], events(), [timings()[0]]);
  assert.equal(missing.matched.completionMs.bMinusA.count, 0);
  assert.equal(missing.matched.answerProviderMs.bMinusA.count, 1);
});

test("excludes unverified controls, actual dispatches, search paths and failed turns", () => {
  for (const [field, value, issue] of [
    ["build", "1".repeat(40), "build_mismatch"],
    ["questionSha256", "1".repeat(64), "question_mismatch"],
    ["evidenceSha256", "1".repeat(64), "evidence_mismatch"],
    ["searchSettingsSha256", "1".repeat(64), "search_settings_mismatch"],
    ["presearchEnabled", false, "search_settings_mismatch"],
  ]) {
    const mismatched = { ...pair, b: { ...pair.b, [field]: value } };
    const report = compareAnswerModels([mismatched], events(), timings());
    assert.equal(report.rows[0].issue, issue);
    assert.equal(report.matched.firstMs.a.count, 0);
  }
  for (const [change, issue] of [
    [{ modelId: pair.a.modelId }, "model_mismatch"],
    [{ search: { ...events()[1].search, returnedSources: 1 } }, "search_path_mismatch"],
    [{ outcome: "failed" }, "ineligible_turn"],
  ]) {
    const logs = events();
    Object.assign(logs[1], change);
    const report = compareAnswerModels([pair], logs, timings());
    assert.equal(report.rows[0].issue, issue);
    assert.equal(report.matchedPairs, 0);
  }
  assert.throws(() => compareAnswerModels([pair, pair], events(), []), /more than once/);
  assert.throws(() => compareAnswerModels([{ ...pair, b: { ...pair.b, modelId: pair.a.modelId } }], [], []), /distinct models/);
});

test("reads the manifest, JSONL logs and browser timings without model calls", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "chat-model-latency-"));
  const files = ["manifest.json", "logs.jsonl", "timings.json"].map(name => join(dir, name));
  t.after(async () => {
    await Promise.all(files.map(file => unlink(file)));
    await rmdir(dir);
  });
  await Promise.all([
    writeFile(files[0], JSON.stringify([pair])),
    writeFile(files[1], events().map(row => JSON.stringify({ message: JSON.stringify(row) })).join("\n")),
    writeFile(files[2], JSON.stringify(timings())),
  ]);
  const output = execFileSync(process.execPath, ["--import", "tsx", "scripts/compare-chat-answer-models.mjs",
    "--pairs", files[0], "--logs", files[1], "--timings", files[2]], { encoding: "utf8" });
  assert.equal(JSON.parse(output).matched.completionMs.bMinusA.p95, -100);
});
