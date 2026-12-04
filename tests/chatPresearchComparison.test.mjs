import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rmdir, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { comparePresearch, comparePresearchQa } from "../scripts/compare-chat-presearch.mjs";

const ids = Array.from({ length: 8 }, (_, i) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`);
const pairs = Array.from({ length: 4 }, (_, i) => ({ caseId: "search", repeat: i, off: ids[i * 2], on: ids[i * 2 + 1] }));
function event(i) {
  const enabled = i % 2 === 1;
  return { event: "chat_turn_timing", outcome: "completed", traceId: ids[i], modelId: i === 3 ? "other" : "same",
    serverMsToFirstVisibleChunk: 100, serverMsToSettlement: 200,
    search: { flagEnabled: enabled, selectionEligible: true, planOffered: enabled,
      plannedQueries: +enabled, presearchEntered: enabled, presearchBackendRequests: +enabled,
      evidenceInjected: enabled, injectedSources: +enabled, modelCalls: i === 1 ? 1 : 2, finishedSteps: i === 1 ? 1 : 2,
      modelCallsWithSearchResults: i === 1 ? 0 : 1, toolOnlySearchSteps: i === 1 ? 0 : 1,
      searchToolCalls: i === 1 ? 0 : 1, searchStepsAfterResults: 0,
      answerBackendRequests: enabled ? 0 : 1, successfulBackendRequests: 1, returnedSources: 1, sourceCards: 1,
      mentionedSources: 0, mentionedInjectedSources: 0, raw: "private answer" } };
}
function timing(i) {
  return { id: ids[i] + ":client", source: "client", mode: "auto", product: "chat", outcome: "completed",
    timings: { firstContentMs: i % 2 ? 500 : 1500, completionMs: 2000 } };
}
function qaPair(index, modelId = "same", switches = {}) {
  const arm = { deployment: "release-a", modelId, questionSha256: "a".repeat(64), sourcesSha256: "b".repeat(64),
    settingsSha256: "c".repeat(64), switches, answerReview: "pass" };
  return { ...pairs[index], qa: { off: { ...arm }, on: { ...arm } } };
}
test("paired comparisons count actual dispatches, keep missing signed timings and unmatched events out of the denominator", () => {
  const logs = ids.slice(0, 7).map((_, i) => event(i));
  Object.assign(logs[0].search, { presearchMs: 0, answerProviderMs: 70, firstProviderOutputMs: 20 });
  Object.assign(logs[1].search, { presearchMs: 30, answerProviderMs: 25, firstProviderOutputMs: 14 });
  // An older log has no phase timings. An ON turn without a plan is still
  // a valid flag comparison, but is omitted from the executed-path cohort.
  Object.assign(logs[3].search, { plannedQueries: 0, presearchEntered: false, presearchBackendRequests: 0,
    evidenceInjected: false, injectedSources: 0, presearchMs: null, answerProviderMs: 40, firstProviderOutputMs: 16 });
  logs[5].search.flagEnabled = false;
  logs[1] = { message: JSON.stringify(logs[1]) };
  const report = comparePresearch(pairs, logs, [timing(0), timing(1), timing(2)]);
  assert.equal(report.pairs, 4);
  assert.equal(report.eligibleCompletedPairs, 2);
  assert.equal(report.sameModelPairs, 1);
  assert.equal(report.sameModelWithPresearchPairs, 1);
  assert.deepEqual(report.matched.presearchMs.onMinusOff, { count: 1, p50: 30, p95: 30 });
  assert.deepEqual(report.matched.answerProviderMs.onMinusOff, { count: 1, p50: -45, p95: -45 });
  assert.deepEqual(report.matchedSameModelWithPresearch.firstProviderOutputMs.onMinusOff, { count: 1, p50: -6, p95: -6 });
  assert.equal(report.injectedWithSourcesPairs, 1);
  assert.equal(report.fewerModelCallsPairs, 1);
  assert.deepEqual(report.matched.modelCalls.onMinusOff, { count: 2, p50: -1, p95: 0 });
  assert.deepEqual(report.matched.firstMs.onMinusOff, { count: 1, p50: -1000, p95: -1000 });
  assert.deepEqual(report.matched.firstMs.within10s, { observedPairs: 1, off: 1, on: 1 });
  const slowEnd = timing(0), onTarget = timing(1);
  slowEnd.timings.completionMs = 10_001;
  onTarget.timings.completionMs = 10_000;
  assert.deepEqual(comparePresearch(pairs, logs, [slowEnd, onTarget, timing(2)]).matched.completionMs.within10s,
    { observedPairs: 1, off: 0, on: 1 });
  assert.equal(report.matched.serverFirstMs.off.count, 2);
  assert.equal(report.rows[1].on.firstMs, null);
  assert.equal(report.rows[2].on.issue, "flag_mismatch");
  assert.equal(report.rows[3].on.issue, "missing_event");
  assert.ok(!JSON.stringify(report).includes("private answer"));
  assert.ok(ids.every(id => !JSON.stringify(report).includes(id)));
  assert.throws(() => comparePresearch([pairs[0], pairs[0]], logs, []), /more than once/);
  assert.throws(() => comparePresearch(pairs, [event(0), { ...event(0), modelId: "conflict" }], []), /Conflicting/);
});

test("CLI joins exported JSONL logs and signed timings without a database", async t => {
  const dir = await mkdtemp(join(tmpdir(), "chat-presearch-"));
  const files = ["pairs.json", "logs.jsonl", "timings.json"].map(name => join(dir, name));
  t.after(async () => {
    await Promise.all(files.map(file => unlink(file)));
    await rmdir(dir);
  });
  await Promise.all([
    writeFile(files[0], JSON.stringify([pairs[0]])),
    writeFile(files[1], [event(0), event(1)].map(e => JSON.stringify({ message: JSON.stringify(e) })).join("\n")),
    writeFile(files[2], "\uFEFF" + JSON.stringify([timing(0), timing(1)])),
  ]);
  const report = JSON.parse(execFileSync(process.execPath, ["--import", "tsx", "scripts/compare-chat-presearch.mjs",
    "--pairs", files[0], "--logs", files[1], "--timings", files[2]], { encoding: "utf8" }));
  assert.equal(report.matched.completionMs.off.count, 1);
  assert.equal(report.fewerModelCallsPairs, 1);
  assert.deepEqual(report.matched.presearchMs.off, { count: 0, p50: null, p95: null });
  await writeFile(files[0], JSON.stringify([qaPair(0)]));
  const qa = JSON.parse(execFileSync(process.execPath, ["--import", "tsx", "scripts/compare-chat-presearch.mjs",
    "--qa", "--pairs", files[0], "--logs", files[1], "--timings", files[2]], { encoding: "utf8" }));
  assert.equal(qa.cohorts[0].byFlag.on.answerReview.pass, 1);
});

test("QA separates deployment, model and switch states and describes both sides of the first-content threshold", () => {
  const switches = { CHAT_ROUTER_COMPACT_SEARCH_MENU_ENABLED: "false", CHAT_QWEN_GROUNDED_LOOKUP_ENABLED: "unset" };
  const baseline = qaPair(0, "same", switches);
  baseline.qa.on.switches = Object.fromEntries(Object.entries(switches).reverse());
  const anotherDeployment = qaPair(1, "same", switches);
  for (const arm of Object.values(anotherDeployment.qa)) arm.deployment = "release-b";
  const anotherModel = qaPair(2, "other", switches);
  anotherModel.qa.on.answerReview = "fail";
  const anotherSwitch = qaPair(3, "same", { ...switches, CHAT_ROUTER_COMPACT_SEARCH_MENU_ENABLED: "true" });
  const logs = ids.slice(0, 7).map((_, i) => event(i));
  logs[3].modelId = "same";
  logs[4].modelId = logs[5].modelId = "other";
  logs[6].outcome = "failed_before_stream";
  Object.assign(logs[1].search, { presearchMs: 3000, firstProviderOutputMs: 2000, answerProviderMs: 5000 });
  const server = { id: ids[1] + ":server", source: "server", product: "chat", mode: "auto", modelId: "same",
    timings: { routingMs: 1500, presearchMs: 3000, preProviderMs: 5000, providerToContentMs: 7000 } };
  const browser = ids.slice(0, 6).map((_, i) => timing(i));
  browser[0].timings.completionMs = 10_000;
  browser[1].timings = { firstContentMs: 12_000, completionMs: 14_000 };
  browser[4].timings = { firstContentMs: 1_000, completionMs: 14_000 };
  browser[5].timings = { firstContentMs: 15_000, completionMs: 14_000 };
  const report = comparePresearchQa([baseline, anotherDeployment, anotherModel, anotherSwitch], logs, [...browser, server]);
  assert.deepEqual(report.rejectedPairs, []);
  assert.equal(report.cohorts.length, 4);
  const [a, b, other, changedSwitch] = report.cohorts;
  assert.equal(a.byFlag.off.completedWithin10s.count, 1);
  assert.equal(a.byFlag.off.over10s.count, 0);
  assert.equal(a.byFlag.on.over10s.firstContentOver10s, 1);
  assert.equal(a.byFlag.on.over10s.routingMs.p95, 1500);
  assert.equal(a.byFlag.on.over10s.presearchMs.p95, 3000);
  assert.equal(a.byFlag.on.over10s.preProviderMs.p95, 5000);
  assert.equal(a.byFlag.on.over10s.providerToContentMs.p95, 7000);
  assert.equal(a.byFlag.on.over10s.firstProviderOutputMs.p95, 2000);
  assert.equal(a.byFlag.on.over10s.answerProviderMs.p95, 5000);
  assert.equal(a.byFlag.on.over10s.browserContentToEndMs.p95, 2000);
  assert.equal(b.deployment, "release-b");
  assert.equal(other.modelId, "other");
  assert.equal(other.byFlag.off.over10s.firstContentWithin10s, 1);
  assert.equal(other.byFlag.on.over10s.firstContentUnknown, 1);
  assert.equal(other.byFlag.on.over10s.routingMs.count, 0);
  assert.equal(other.byFlag.on.answerReview.fail, 1);
  assert.equal(changedSwitch.switches.CHAT_ROUTER_COMPACT_SEARCH_MENU_ENABLED, "true");
  assert.equal(changedSwitch.byFlag.off.failed, 1);
  assert.equal(changedSwitch.byFlag.on.unverified, 1);
  assert.equal(changedSwitch.byFlag.on.answerReview.unreviewed, 1);
  assert.ok(ids.every(id => !JSON.stringify(report).includes(id)));
});

test("QA excludes a pair with changed evidence, deployment, model, switch settings or observed flag", () => {
  const pair = qaPair(0);
  const logs = [event(0), event(1)];
  logs[1].search.flagEnabled = false;
  pair.qa.on = { ...pair.qa.on, deployment: "release-b", sourcesSha256: "d".repeat(64),
    switches: { CHAT_ROUTER_COMPACT_SEARCH_MENU_ENABLED: "true" } };
  logs[1].modelId = "other";
  const report = comparePresearchQa([pair], logs, [timing(0), timing(1)]);
  assert.deepEqual(report.cohorts, []);
  assert.deepEqual(report.rejectedPairs, [{ caseId: "search", repeat: 0,
    issues: ["sourcesSha256", "deployment", "switches", "observedModel", "observedFlag"] }]);
});

test("QA keeps valid arms from separate deployments even when they cannot form a comparison pair", () => {
  const pair = qaPair(0);
  pair.qa.on.deployment = "release-b";
  const report = comparePresearchQa([pair], [event(0), event(1)], [timing(0), timing(1)]);
  assert.deepEqual(report.rejectedPairs, [{ caseId: "search", repeat: 0, issues: ["deployment"] }]);
  assert.deepEqual(report.cohorts.map(({ deployment, byFlag }) =>
    [deployment, byFlag.off?.attempted ?? 0, byFlag.on?.attempted ?? 0]),
  [["release-a", 1, 0], ["release-b", 0, 1]]);
});

test("browser completion percentiles keep successful mates and the 10-second rate counts every attempt", () => {
  const logs = ids.slice(0, 6).map((_, index) => event(index));
  logs[1].outcome = "failed_before_stream";
  logs[2].outcome = "cancelled";
  logs[5].search.flagEnabled = false;
  const samples = [timing(0), timing(3), timing(4), timing(5), timing(7)];
  samples[0].timings.completionMs = 10_000;
  samples[1].timings.completionMs = 10_001;
  delete samples[2].timings.firstContentMs;
  samples[4].outcome = "failed";
  const report = comparePresearch(pairs, logs, samples);
  assert.equal(report.eligibleCompletedPairs, 0);
  assert.deepEqual(report.byArm.off, {
    attempted: 4, failed: 0, cancelled: 1, unverified: 1, missingBrowser: 2,
    browserCompletionMs: { count: 2, p50: 2000, p95: 10_000 },
    completedWithin10s: { count: 1, rate: 0.25 },
  });
  assert.deepEqual(report.byArm.on, {
    attempted: 4, failed: 2, cancelled: 0, unverified: 1, missingBrowser: 1,
    browserCompletionMs: { count: 1, p50: 10_001, p95: 10_001 },
    completedWithin10s: { count: 0, rate: 0 },
  });
});
