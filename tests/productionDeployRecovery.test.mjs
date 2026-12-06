import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  buildRecoveryMessage,
  classifyCommitRuns,
  decideRecovery,
  isDependabotRun,
  isSwitchOn,
  nothingToRecover,
  shouldKeepWaiting,
  skippedServices,
} from "../scripts/production-deploy-recovery-core.mjs";

const SHA = "fe76858b34784bd551510b43f1b2c384541a4de6";
const OTHER = "af2c1f49e622ee527eaca79c6ad3ba11a97b6e70";

const run = (name, overrides = {}) => ({
  id: name,
  name,
  event: "push",
  path: `.github/workflows/${name}.yml`,
  status: "completed",
  conclusion: "success",
  ...overrides,
});
const dependabot = (name, overrides = {}) =>
  run(name, { event: "dynamic", path: "dynamic/dependabot/dependabot-updates", ...overrides });

// The 2026-12-06 #4549 shape: every push lane green, three security updates
// failed with fix_unavailable / fix_incomplete.
const releaseRuns = [
  run("Credit Finance DB Integration"),
  run("CodeQL Advanced"),
  run("Back-merge main into develop"),
  dependabot("npm_and_yarn in /. for glob", { conclusion: "failure" }),
  dependabot("npm_and_yarn in /. for tar", { conclusion: "failure" }),
  dependabot("npm_and_yarn in /tools/marketing-video for terser"),
];

const deployments = [
  { serviceId: "web", serviceName: "Tomverse", status: "SKIPPED", createdAt: "2026-12-06T06:06:28Z", commitHash: SHA },
  { serviceId: "voice", serviceName: "Voice Recovery", status: "SKIPPED", createdAt: "2026-12-06T06:06:28Z", commitHash: SHA },
  { serviceId: "cron", serviceName: "Credit Reconciliation", status: "SUCCESS", createdAt: "2026-12-06T06:06:28Z", commitHash: SHA },
  { serviceId: "web", serviceName: "Tomverse", status: "SUCCESS", createdAt: "2026-12-05T12:43:00Z", commitHash: OTHER },
];

const decide = (overrides = {}) =>
  decideRecovery({
    classified: classifyCommitRuns(releaseRuns),
    mainHeadSha: SHA,
    sha: SHA,
    deployments,
    enabled: true,
    hasToken: true,
    ...overrides,
  });

test("a Dependabot run is recognised by its dynamic event and path, not its name", () => {
  assert.equal(isDependabotRun(dependabot("anything")), true);
  assert.equal(isDependabotRun(run("npm_and_yarn in /. for glob")), false);
  // Other dynamic workflows (CodeQL default setup, Copilot) are not Dependabot.
  assert.equal(isDependabotRun(run("x", { event: "dynamic", path: "dynamic/github-code-scanning/codeql" })), false);
});

test("the commit's runs split into Dependabot and its own, pending and failed", () => {
  const classified = classifyCommitRuns([
    ...releaseRuns,
    run("Admin Console E2E", { status: "in_progress", conclusion: null }),
    run("self", { id: 42, status: "in_progress", conclusion: null }),
  ], { selfRunId: "42" });
  assert.deepEqual(classified.failedDependabot, ["npm_and_yarn in /. for glob", "npm_and_yarn in /. for tar"]);
  assert.deepEqual(classified.failedOther, []);
  assert.deepEqual(classified.pendingOther, ["Admin Console E2E"]);
  assert.deepEqual(classified.pendingDependabot, []);
});

test("cancelled or timed-out lanes of our own count as failures", () => {
  for (const conclusion of ["failure", "cancelled", "timed_out", "action_required", "startup_failure"]) {
    const classified = classifyCommitRuns([...releaseRuns, run("E2E", { conclusion })]);
    assert.deepEqual(classified.failedOther, ["E2E"], conclusion);
  }
  const skipped = classifyCommitRuns([...releaseRuns, run("E2E", { conclusion: "skipped" })]);
  assert.deepEqual(skipped.failedOther, []);
});

test("the 2026-12-06 skip is recovered for exactly the skipped services", () => {
  const decision = decide();
  assert.equal(decision.action, "deploy");
  assert.deepEqual(decision.services.map((s) => s.serviceName), ["Tomverse", "Voice Recovery"]);
});

test("a failing lane of our own is never overridden", () => {
  const classified = classifyCommitRuns([...releaseRuns, run("Credit Finance DB Integration 2", { conclusion: "failure" })]);
  const decision = decide({ classified });
  assert.equal(decision.action, "hold");
  assert.equal(decision.reason, "own_lane_failed");
});

test("a run still going at the time limit is reported, never deployed past", () => {
  // The loop only ends with a pending run at its time limit, and nothing
  // re-checks afterwards, so a person has to hear about it.
  const classified = classifyCommitRuns([...releaseRuns, run("CodeQL 2", { status: "in_progress", conclusion: null })]);
  const decision = decide({ classified });
  assert.equal(decision.action, "report");
  assert.equal(decision.reason, "runs_still_pending");
  const text = buildRecoveryMessage({ decision, sha: SHA, classified });
  assert.match(text, /CodeQL 2/);
  assert.match(text, /nothing re-checks/);
});

test("a later deployment of another commit (a rollback by hand) is not overridden", () => {
  const rolledBack = [
    ...deployments,
    { serviceId: "web", serviceName: "Tomverse", status: "SUCCESS", createdAt: "2026-12-06T06:20:00Z", commitHash: OTHER },
  ];
  const decision = decide({ deployments: rolledBack });
  assert.deepEqual(decision.services.map((s) => s.serviceName), ["Voice Recovery"]);
});

test("no Dependabot failure means Wait for CI was not affected", () => {
  const classified = classifyCommitRuns([run("CodeQL Advanced"), dependabot("terser")]);
  assert.equal(decide({ classified }).action, "none");
});

test("an older commit is not deployed once main has moved on", () => {
  const decision = decide({ mainHeadSha: OTHER });
  assert.equal(decision.action, "none");
  assert.equal(decision.reason, "main_moved_on");
});

test("a service already redeployed by hand is left alone", () => {
  const withManual = [
    ...deployments,
    { serviceId: "web", serviceName: "Tomverse", status: "BUILDING", createdAt: "2026-12-06T06:37:08Z", commitHash: SHA },
  ];
  const decision = decide({ deployments: withManual });
  assert.deepEqual(decision.services.map((s) => s.serviceName), ["Voice Recovery"]);
  assert.deepEqual(skippedServices(withManual.filter((d) => d.serviceId === "web"), SHA), []);
});

test("nothing skipped means nothing to do", () => {
  const deployed = deployments.map((d) => ({ ...d, status: "SUCCESS" }));
  assert.equal(decide({ deployments: deployed }).reason, "nothing_skipped");
});

test("off by default: the switch must be exactly true, and off only reports", () => {
  for (const value of [undefined, "", "1", "yes", "false"]) assert.equal(isSwitchOn(value), false, String(value));
  assert.equal(isSwitchOn(" TRUE "), true);
  const decision = decide({ enabled: false });
  assert.equal(decision.action, "report");
  assert.equal(decision.reason, "switch_off");
  assert.equal(decision.services.length, 2);
});

test("without a token it still reports, and says it could not check", () => {
  const decision = decide({ hasToken: false, deployments: null });
  assert.equal(decision.action, "report");
  assert.equal(decision.reason, "no_token");
  const text = buildRecoveryMessage({ decision, sha: SHA, classified: classifyCommitRuns(releaseRuns) });
  assert.match(text, /most likely skipped/);
  assert.match(text, /Deploy Latest Commit/);
  assert.match(text, /for glob/);
});

test("an unreadable deployment list with a token reports rather than deploys", () => {
  assert.deepEqual(decide({ deployments: null }), { action: "report", reason: "deployments_unreadable", services: [] });
});

test("polling waits for every run unless one of our own lanes failed", () => {
  const settleMs = 240_000;
  const clean = classifyCommitRuns([run("CodeQL", { status: "in_progress", conclusion: null }), dependabot("terser")]);
  assert.equal(shouldKeepWaiting(clean, { elapsedMs: 10_000, settleMs }), true, "too early to know");
  // A Dependabot run can be created late and still skip the deployment
  // while any run is going, so a clean commit waits for its slowest lane.
  assert.equal(shouldKeepWaiting(clean, { elapsedMs: 300_000, settleMs }), true, "own lane still going");
  const finished = classifyCommitRuns([run("CodeQL"), dependabot("terser")]);
  assert.equal(shouldKeepWaiting(finished, { elapsedMs: 300_000, settleMs }), false, "clean commit, all done: stop");
  const ownFailedNoBot = classifyCommitRuns([run("CodeQL", { conclusion: "failure" }), run("E2E", { status: "in_progress", conclusion: null })]);
  assert.equal(shouldKeepWaiting(ownFailedNoBot, { elapsedMs: 300_000, settleMs }), false, "our lane decided the skip");
  // At the time limit, an own lane still going with no Dependabot run yet is reported, not dropped.
  const lateBot = decide({ classified: classifyCommitRuns([run("CodeQL", { status: "in_progress", conclusion: null })]) });
  assert.equal(lateBot.action, "report");
  assert.equal(lateBot.reason, "dependabot_still_pending");
  const pendingBot = classifyCommitRuns([dependabot("glob", { status: "in_progress", conclusion: null })]);
  assert.equal(shouldKeepWaiting(pendingBot, { elapsedMs: 300_000, settleMs }), true);
  const failedWaiting = classifyCommitRuns([...releaseRuns, run("E2E", { status: "queued", conclusion: null })]);
  assert.equal(shouldKeepWaiting(failedWaiting, { elapsedMs: 300_000, settleMs }), true);
  const ownFailed = classifyCommitRuns([...releaseRuns, run("E2E", { conclusion: "failure" }), run("x", { status: "queued", conclusion: null })]);
  assert.equal(shouldKeepWaiting(ownFailed, { elapsedMs: 300_000, settleMs }), false);
  assert.equal(shouldKeepWaiting(classifyCommitRuns(releaseRuns), { elapsedMs: 300_000, settleMs }), false);
});

test("the deploy message names a failed start so a person presses the button once", () => {
  const decision = decide();
  const text = buildRecoveryMessage({
    decision,
    sha: SHA,
    classified: classifyCommitRuns(releaseRuns),
    results: [
      { serviceId: "web", serviceName: "Tomverse", ok: true },
      { serviceId: "voice", serviceName: "Voice Recovery", ok: false },
    ],
  });
  assert.match(text, /no deployment was started for Voice Recovery/);
  assert.match(text, /Started: Tomverse/);
});

test("the deploy message never claims a start that was not recorded", () => {
  const decision = decide();
  const classified = classifyCommitRuns(releaseRuns);
  // No outcomes at all (the loop stopped early): both count as not started.
  assert.match(buildRecoveryMessage({ decision, sha: SHA, classified, results: [] }), /no deployment was started for Tomverse, Voice Recovery/);
  // Both deployed by someone else in the meantime.
  const allLeft = buildRecoveryMessage({
    decision,
    sha: SHA,
    classified,
    results: decision.services.map((s) => ({ ...s, ok: false, leftAlone: true })),
  });
  assert.match(allLeft, /nothing was started/);
  assert.doesNotMatch(allLeft, /was started for/);
  // All started.
  const allOk = buildRecoveryMessage({ decision, sha: SHA, classified, results: decision.services.map((s) => ({ ...s, ok: true })) });
  assert.match(allOk, /a new deployment was started for Tomverse, Voice Recovery/);
});

test("every check before a deploy request sits inside the per-service error handling", () => {
  const script = readFileSync(new URL("../scripts/production-deploy-recovery.mjs", import.meta.url), "utf8");
  const loop = script.slice(script.indexOf("for (const [index, service] of services.entries())"));
  const tryAt = loop.indexOf("try {");
  assert.ok(tryAt >= 0 && tryAt < loop.indexOf("await mainHead()"));
  assert.ok(tryAt < loop.indexOf("await readServiceDeployments("));
});

test("another run of this workflow on the same commit is not waited for", () => {
  // A manual run queued in the concurrency group behind this one would
  // otherwise be pending until this one ends, and this one would wait for it.
  const queued = run("Production Deploy Recovery", {
    id: 99,
    path: ".github/workflows/production-deploy-recovery.yml@refs/heads/main",
    event: "workflow_dispatch",
    status: "queued",
    conclusion: null,
  });
  const classified = classifyCommitRuns([...releaseRuns, queued], { selfRunId: 42 });
  assert.deepEqual(classified.pendingOther, []);
  assert.equal(decide({ classified }).action, "deploy");
});

test("a WAITING service is never deployed over, and never holds back a SKIPPED one", () => {
  const classified = classifyCommitRuns(releaseRuns);
  // Tomverse WAITING, Voice Recovery SKIPPED: Voice is recovered, Tomverse is named.
  const webWaiting = deployments.map((d) => (d.serviceId === "web" && d.commitHash === SHA ? { ...d, status: "WAITING" } : d));
  const mixed = decide({ deployments: webWaiting });
  assert.equal(mixed.action, "deploy");
  assert.deepEqual(mixed.services.map((s) => s.serviceName), ["Voice Recovery"]);
  assert.deepEqual(mixed.waiting.map((s) => s.serviceName), ["Tomverse"]);
  const mixedText = buildRecoveryMessage({
    decision: mixed,
    sha: SHA,
    classified,
    results: [{ serviceId: "voice", serviceName: "Voice Recovery", ok: true }],
  });
  assert.match(mixedText, /started for Voice Recovery/);
  assert.match(mixedText, /Still WAITING on Railway, not touched: Tomverse/);
  // Switch off: the SKIPPED one is named for the button, the WAITING one too.
  const off = decide({ deployments: webWaiting, enabled: false });
  const offText = buildRecoveryMessage({ decision: off, sha: SHA, classified });
  assert.match(offText, /Press Deploy Latest Commit on: Voice Recovery/);
  assert.match(offText, /not touched: Tomverse/);
  // Only WAITING rows: report them by name.
  const bothWaiting = deployments.map((d) => (d.commitHash === SHA && d.serviceId !== "cron" ? { ...d, status: "WAITING" } : d));
  const waitingOnly = decide({ deployments: bothWaiting });
  assert.equal(waitingOnly.action, "report");
  assert.equal(waitingOnly.reason, "deployment_waiting");
  assert.match(buildRecoveryMessage({ decision: waitingOnly, sha: SHA, classified }), /WAITING for: Tomverse, Voice Recovery/);
});

test("a run list GitHub did not return in full is never deployed on", () => {
  const classified = classifyCommitRuns(releaseRuns, { totalCount: releaseRuns.length + 1 });
  assert.equal(classified.incomplete, true);
  const decision = decide({ classified });
  assert.equal(decision.action, "report");
  assert.equal(decision.reason, "runs_unreadable");
  assert.match(buildRecoveryMessage({ decision, sha: SHA, classified }), /could not all be read/);
  assert.equal(classifyCommitRuns(releaseRuns, { totalCount: releaseRuns.length }).incomplete, false);
});

test("an error still ends in a message naming what was not handled", () => {
  const decision = { action: "report", reason: "error", detail: "GitHub /commits/main returned 502", services: [{ serviceId: "web", serviceName: "Tomverse" }] };
  const text = buildRecoveryMessage({ decision, sha: SHA, classified: classifyCommitRuns(releaseRuns) });
  assert.match(text, /stopped on an error/);
  assert.match(text, /returned 502/);
  assert.match(text, /Not handled: Tomverse/);
});

test("a long cause list is shortened; the instruction and the run link always survive", () => {
  const many = Array.from({ length: 200 }, (_, i) => dependabot(`npm_and_yarn in /. for package-${i} - Update #${i}`, { conclusion: "failure" }));
  const classified = classifyCommitRuns([...releaseRuns, ...many]);
  const decision = decide({ classified, enabled: false });
  const text = buildRecoveryMessage({ decision, sha: SHA, classified, runUrl: "https://github.com/o/r/actions/runs/1" });
  assert.ok(text.length <= 3_000);
  assert.match(text, /Press Deploy Latest Commit on: Tomverse, Voice Recovery/);
  assert.match(text, /Run: https:\/\/github.com\/o\/r\/actions\/runs\/1/);
  assert.match(text, /and \d+ more/);
});

test("when main moves mid-recovery the message says what was already started", () => {
  const text = buildRecoveryMessage({
    decision: { action: "report", reason: "main_moved_during_recovery", services: [{ serviceId: "voice", serviceName: "Voice Recovery" }] },
    sha: SHA,
    classified: classifyCommitRuns(releaseRuns),
    results: [{ serviceId: "web", serviceName: "Tomverse", ok: true }],
  });
  assert.match(text, /main moved past/);
  assert.doesNotMatch(text, /press Deploy Latest Commit/i);
  assert.match(text, /Deployment already started for: Tomverse/);
});

test("main is read again before every deployment request", () => {
  const script = readFileSync(new URL("../scripts/production-deploy-recovery.mjs", import.meta.url), "utf8");
  const loop = script.slice(script.indexOf("for (const [index, service] of services.entries())"));
  assert.ok(loop.indexOf("await mainHead()") > 0);
  assert.ok(loop.indexOf("await mainHead()") < loop.indexOf("serviceInstanceDeployV2("));
  // ...and the service's deployment list, so a deployment a person started
  // after the decision is not overwritten.
  assert.ok(loop.indexOf("await readServiceDeployments(") > 0);
  assert.ok(loop.indexOf("skippedServices(fresh,") < loop.indexOf("serviceInstanceDeployV2("));
});

test("Dependabot runs still going at the time limit are reported", () => {
  const classified = classifyCommitRuns([run("CodeQL Advanced"), dependabot("glob", { status: "in_progress", conclusion: null })]);
  const decision = decide({ classified });
  assert.equal(decision.action, "report");
  assert.equal(decision.reason, "dependabot_still_pending");
  assert.match(buildRecoveryMessage({ decision, sha: SHA, classified }), /still going/);
});

test("the workflow cannot skip the deployment it watches, and deploys only behind the switch", () => {
  const workflow = readFileSync(new URL("../.github/workflows/production-deploy-recovery.yml", import.meta.url), "utf8");
  assert.match(workflow, /continue-on-error: true/);
  assert.match(workflow, /branches: \[main\]/);
  assert.match(workflow, /PRODUCTION_DEPLOY_RECOVERY_ENABLED: \$\{\{ vars\.PRODUCTION_DEPLOY_RECOVERY_ENABLED \}\}/);
  assert.doesNotMatch(workflow, /run:\s*npm ci/);
  const script = readFileSync(new URL("../scripts/production-deploy-recovery.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(script, /process\.exit\(1\)/);
  // One serviceInstanceDeployV2 call site, inside the deploy branch.
  assert.equal(script.match(/serviceInstanceDeployV2\(/g)?.length, 1);
});

test("when main moves mid-recovery, a service whose start already failed is still named", () => {
  const script = readFileSync(new URL("../scripts/production-deploy-recovery.mjs", import.meta.url), "utf8");
  const moved = script.slice(script.indexOf('reason: "main_moved_during_recovery"') - 400, script.indexOf('reason: "main_moved_during_recovery"') + 200);
  assert.match(moved, /failedEarlier/);
  assert.match(moved, /services\.slice\(index\)/);
});

test("a deploy request with an unknown outcome says to look before pressing anything", () => {
  const decision = decide();
  const text = buildRecoveryMessage({
    decision,
    sha: SHA,
    classified: classifyCommitRuns(releaseRuns),
    results: [
      { serviceId: "web", serviceName: "Tomverse", ok: false, unknown: true },
      { serviceId: "voice", serviceName: "Voice Recovery", ok: true },
    ],
  });
  assert.match(text, /outcome is unknown/);
  assert.match(text, /Outcome unknown for: Tomverse/);
  assert.match(text, /look at the service's deployment list before pressing anything/);
  assert.doesNotMatch(text, /no deployment was started for Tomverse/);
  assert.match(text, /Started: Voice Recovery/);
});

test("only a failed deploy request is an unknown outcome, and the run stops before the deadline", () => {
  const script = readFileSync(new URL("../scripts/production-deploy-recovery.mjs", import.meta.url), "utf8");
  assert.match(script, /unknown: stage === "starting a deployment"/);
  const loop = script.slice(script.indexOf("for (const [index, service] of services.entries())"));
  assert.ok(loop.indexOf("> deadline") < loop.indexOf("await readServiceDeployments("));
  assert.match(script, /AbortSignal\.timeout\(REQUEST_TIMEOUT_MS\)/);
  assert.equal(script.match(/AbortSignal\.timeout\(REQUEST_TIMEOUT_MS\)/g).length, 3);
});

test("once main has moved on, nothing about the older commit is acted on or reported", () => {
  for (const classified of [
    classifyCommitRuns([...releaseRuns, run("E2E", { status: "in_progress", conclusion: null })]),
    classifyCommitRuns(releaseRuns, { totalCount: 99 }),
    classifyCommitRuns(releaseRuns),
  ]) {
    const decision = decide({ classified, mainHeadSha: OTHER });
    assert.equal(decision.action, "none");
    assert.equal(decision.reason, "main_moved_on");
  }
});

test("every message that names the button says it ships main's current head", () => {
  const classified = classifyCommitRuns(releaseRuns);
  const decisions = [
    decide({ enabled: false }),
    decide({ hasToken: false, deployments: null }),
    decide({ classified: classifyCommitRuns(releaseRuns, { totalCount: 99 }) }),
    { action: "report", reason: "error", detail: "x", services: [] },
  ];
  for (const decision of decisions) {
    const text = buildRecoveryMessage({ decision, sha: SHA, classified });
    assert.match(text, /Deploy Latest Commit/, decision.reason);
    assert.match(text, /ships main's current head\. Press it only while main is still fe76858b/, decision.reason);
  }
});

test("pending Dependabot runs: our own failure sends nothing, our own pending runs are named", () => {
  const ownFailed = classifyCommitRuns([run("E2E", { conclusion: "failure" }), dependabot("glob", { status: "in_progress", conclusion: null })]);
  assert.equal(decide({ classified: ownFailed }).action, "none");
  const ownPending = classifyCommitRuns([run("E2E", { status: "in_progress", conclusion: null }), dependabot("glob", { status: "in_progress", conclusion: null })]);
  const decision = decide({ classified: ownPending });
  assert.equal(decision.reason, "dependabot_still_pending");
  const text = buildRecoveryMessage({ decision, sha: SHA, classified: ownPending });
  assert.match(text, /has finished and passed\. Not finished yet, so not passed: E2E\./);
});

test("messages never call unfinished runs passed, and wait only on our own runs", () => {
  const ownPending = classifyCommitRuns([run("E2E", { status: "in_progress", conclusion: null }), dependabot("glob", { status: "in_progress", conclusion: null })]);
  const pendingText = buildRecoveryMessage({ decision: decide({ classified: ownPending }), sha: SHA, classified: ownPending });
  assert.match(pendingText, /has finished and passed\. Not finished yet, so not passed: E2E\./);
  assert.doesNotMatch(pendingText, /still going here/);
  // Own runs pending after a Dependabot failure: name only our own.
  const failedAndPending = classifyCommitRuns([
    ...releaseRuns,
    run("E2E", { status: "in_progress", conclusion: null }),
    dependabot("ws", { status: "in_progress", conclusion: null }),
  ]);
  const decision = decide({ classified: failedAndPending });
  assert.equal(decision.reason, "runs_still_pending");
  const text = buildRecoveryMessage({ decision, sha: SHA, classified: failedAndPending });
  assert.match(text, /own runs had not finished .*: E2E\. Once every one of them has passed/);
  assert.doesNotMatch(text, /: E2E; ws/);
  // Only a Dependabot run still going after one failed: our runs decide, so recover.
  const onlyBotPending = classifyCommitRuns([...releaseRuns, dependabot("ws", { status: "in_progress", conclusion: null })]);
  assert.equal(decide({ classified: onlyBotPending }).action, "deploy");
});

test("the run list is read again on every decision pass", () => {
  const script = readFileSync(new URL("../scripts/production-deploy-recovery.mjs", import.meta.url), "utf8");
  const pass = script.slice(script.indexOf("const waitingUntil"), script.indexOf("decision = decideRecovery({"));
  assert.match(pass, /await listRuns\(\)/);
  assert.match(pass, /classified = classifyCommitRuns\(/);
});

test("after a Dependabot failure, a slow Dependabot run does not hold the wait", () => {
  const settleMs = 240_000;
  const done = classifyCommitRuns([...releaseRuns, dependabot("ws", { status: "in_progress", conclusion: null })]);
  assert.equal(shouldKeepWaiting(done, { elapsedMs: 300_000, settleMs }), false);
  const ownPending = classifyCommitRuns([...releaseRuns, run("E2E", { status: "queued", conclusion: null }), dependabot("ws", { status: "in_progress", conclusion: null })]);
  assert.equal(shouldKeepWaiting(ownPending, { elapsedMs: 300_000, settleMs }), true);
});

test("the Railway credential reaches main's code only", () => {
  const workflow = readFileSync(new URL("../.github/workflows/production-deploy-recovery.yml", import.meta.url), "utf8");
  assert.match(workflow, /\n    if: github\.ref == 'refs\/heads\/main'\n/);
  assert.match(workflow, /\n    environment: production-deploy-recovery\n/);
});

test("each deployment request re-reads the commit's runs and stops if its own lanes changed", () => {
  const script = readFileSync(new URL("../scripts/production-deploy-recovery.mjs", import.meta.url), "utf8");
  const before = script.slice(script.indexOf('stage = "re-reading the commit\'s runs"'), script.indexOf('stage = "starting a deployment"'));
  assert.match(before, /await listRuns\(\)/);
  assert.match(before, /now\.incomplete \|\| now\.failedOther\.length > 0 \|\| now\.pendingOther\.length > 0/);
  assert.match(before, /reason: "own_runs_changed"/);
  assert.match(before, /break;/);
  const classified = classifyCommitRuns([...releaseRuns, run("E2E", { conclusion: "failure" })]);
  const text = buildRecoveryMessage({
    decision: { action: "report", reason: "own_runs_changed", services: [{ serviceId: "a", serviceName: "Tomverse" }] },
    sha: SHA,
    classified,
  });
  assert.match(text, /own runs changed .*E2E.* not started: Tomverse/);
  assert.match(text, /only once every run of the commit's own has finished and passed/);
});

test("a run list whose pages shifted while being read is incomplete", () => {
  // A run added between pages: one run comes back twice, another not at all.
  const shifted = [...releaseRuns, releaseRuns[0]];
  const duplicate = classifyCommitRuns(shifted, { totalCount: shifted.length });
  assert.equal(duplicate.incomplete, true);
  assert.equal(decide({ classified: duplicate }).reason, "runs_unreadable");
  const changed = classifyCommitRuns(releaseRuns, { totalCount: releaseRuns.length, listChanged: true });
  assert.equal(changed.incomplete, true);
  assert.equal(classifyCommitRuns(releaseRuns, { totalCount: releaseRuns.length }).incomplete, false);
  const script = readFileSync(new URL("../scripts/production-deploy-recovery.mjs", import.meta.url), "utf8");
  assert.match(script, /if \(totalCount !== null && totalCount !== body\.total_count\) listChanged = true;/);
  // Every classification of a list read from GitHub passes the flag on.
  const calls = (script.match(/classifyCommitRuns\([^)]*\)/g) ?? []).filter((call) => call.includes("selfRunId"));
  assert.equal(calls.length, 3);
  for (const call of calls) assert.match(call, /listChanged/);
});

test("before each request: runs, then the service's deployments, then main, then the request", () => {
  const script = readFileSync(new URL("../scripts/production-deploy-recovery.mjs", import.meta.url), "utf8");
  const loop = script.slice(script.indexOf("for (const [index, service] of services.entries())"));
  const order = ["await listRuns()", "await readServiceDeployments(scope, service)", "await mainHead()", "serviceInstanceDeployV2("].map((needle) => loop.indexOf(needle));
  assert.ok(order.every((at) => at > 0), String(order));
  assert.deepEqual([...order].sort((x, y) => x - y), order);
});

test("the job ends quietly only when nothing is still going or our own lane failed", () => {
  const ownGoing = classifyCommitRuns([run("CodeQL", { status: "in_progress", conclusion: null }), dependabot("terser")]);
  assert.equal(nothingToRecover(ownGoing), false, "own lane still going at the time limit goes on to a report");
  assert.equal(decide({ classified: ownGoing }).reason, "dependabot_still_pending");
  assert.equal(nothingToRecover(classifyCommitRuns([run("CodeQL"), dependabot("terser")])), true);
  assert.equal(nothingToRecover(classifyCommitRuns([run("CodeQL", { conclusion: "failure" }), run("E2E", { status: "queued", conclusion: null })])), true);
  assert.equal(nothingToRecover(classifyCommitRuns(releaseRuns)), false, "a Dependabot failure always goes on");
  assert.equal(nothingToRecover(classifyCommitRuns([run("CodeQL")], { totalCount: 2 })), false, "an incomplete list goes on");
  // The script's quiet exit is this function and nothing else.
  const script = readFileSync(new URL("../scripts/production-deploy-recovery.mjs", import.meta.url), "utf8");
  const head = script.slice(script.indexOf("// 1. Wait"), script.indexOf("// 2. Decide."));
  assert.equal(head.match(/\bdone\(/g)?.length, 1);
  assert.match(head, /if \(nothingToRecover\(classified\)\) \{\n\s+done\(/);
});
