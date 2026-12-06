/**
 * Decisions for scripts/production-deploy-recovery.mjs. No network, no
 * environment: every input is passed in, so tests/productionDeployRecovery
 * can exercise each outcome.
 *
 * Why this exists
 * ---------------
 *
 * Railway's Wait for CI holds a deployment until every GitHub Actions run on
 * the commit has finished, and marks it SKIPPED if any run concluded failure.
 * It reads every run on the commit, and Dependabot security updates run as
 * GitHub Actions too (event `dynamic`, path `dynamic/dependabot/...`).
 *
 * When a push to main changes a package manifest, Dependabot re-runs a
 * security update for every open alert. An alert whose fix it cannot make --
 * a transitive dependency pinned by its parent -- ends that run as `failure`
 * ("fix_unavailable", "fix_incomplete"). The commit's own lanes can all be
 * green and the Tomverse app service is still SKIPPED, while the services
 * without Wait for CI deploy the commit. Production then runs mixed versions,
 * and the web service's pre-deploy migrations do not run.
 *
 * 2026-12-06: release #4549 (fe76858b) and Dependabot #4550 (af2c1f49) were
 * both skipped this way (glob/tar/ws security updates failed 3 s before the
 * SKIPPED rows). The owner deployed each by hand. The same cause skipped #3336
 * on 2026-11-05 and #3067 on 2026-10-27.
 *
 * What it decides
 * ---------------
 *
 * The SKIPPED row is not revived by anything on GitHub; it needs a new
 * deployment. This module decides whether the commit is one Railway would
 * have deployed had Dependabot's runs not been counted: every other run on it
 * finished, none of them failed, at least one Dependabot run failed, and main
 * still points at it. Only then, and only with the switch on, does the caller
 * start a deployment of exactly that commit for exactly the services whose
 * deployment of it was skipped.
 *
 * A failing lane of our own is never overridden. That is the gate Wait for CI
 * exists for, and this module only removes a run that is not about the
 * commit.
 */

export const DEPENDABOT_RUN_PATH_PREFIX = "dynamic/dependabot/";

/** Conclusions that let a run through Wait for CI. */
const PASSING_CONCLUSIONS = new Set(["success", "skipped", "neutral"]);

export const isDependabotRun = (run) =>
  run?.event === "dynamic" &&
  typeof run?.path === "string" &&
  run.path.startsWith(DEPENDABOT_RUN_PATH_PREFIX);

const runLabel = (run) => String(run?.name || run?.path || run?.id || "unnamed run");

export const RECOVERY_WORKFLOW_PATH = ".github/workflows/production-deploy-recovery.yml";

/**
 * Sort the commit's workflow runs into what matters here.
 *
 * Every run of this workflow is left out, not only this one: a manual run on
 * the same commit waits in the concurrency group for this one, and counting it
 * as pending would make each wait for the other until the time limit.
 */
export const classifyCommitRuns = (runs = [], { selfRunId, totalCount, listChanged = false } = {}) => {
  const uniqueIds = new Set(runs.map((run) => String(run?.id)));
  const others = runs.filter(
    (run) =>
      String(run?.id) !== String(selfRunId ?? "") &&
      !(typeof run?.path === "string" && run.path.startsWith(RECOVERY_WORKFLOW_PATH))
  );
  const pending = others.filter((run) => run?.status !== "completed");
  const failed = others.filter(
    (run) => run?.status === "completed" && !PASSING_CONCLUSIONS.has(String(run?.conclusion || ""))
  );
  return {
    pendingDependabot: pending.filter(isDependabotRun).map(runLabel),
    pendingOther: pending.filter((run) => !isDependabotRun(run)).map(runLabel),
    failedDependabot: failed.filter(isDependabotRun).map(runLabel),
    failedOther: failed.filter((run) => !isDependabotRun(run)).map(runLabel),
    // GitHub's total_count is the source of truth for "every run was read".
    // A run added while the pages were read shifts the page boundaries: one
    // run comes back twice and another not at all, and the duplicate would
    // hide the gap from a plain length check. So a repeated id, or a
    // total_count that changed between pages, also means incomplete.
    incomplete:
      listChanged === true ||
      uniqueIds.size !== runs.length ||
      (typeof totalCount === "number" && totalCount > uniqueIds.size),
  };
};

/**
 * Whether to keep polling GitHub.
 *
 * Dependabot's runs start some seconds after the push, so a reading taken
 * before `settleMs` may simply not contain them yet. After that:
 *   - no Dependabot run failed: wait while any run is still going. Railway
 *     waits for every run on the commit, and a Dependabot run can be created
 *     late, after the first readings; it can still fail and skip the
 *     deployment until the last run finishes. A failing lane of our own
 *     already decides the skip, so that stops the wait;
 *   - a Dependabot run failed: wait for every other run to finish, because a
 *     recovery decision needs the commit's own lanes to be complete.
 */
export const shouldKeepWaiting = (classified, { elapsedMs, settleMs }) => {
  if (elapsedMs < settleMs) return true;
  if (classified.failedDependabot.length === 0) {
    if (classified.failedOther.length > 0) return false;
    return classified.pendingDependabot.length > 0 || classified.pendingOther.length > 0;
  }
  // After one, the skip has happened and only our own runs decide recovery.
  if (classified.failedOther.length > 0) return false;
  return classified.pendingOther.length > 0;
};

/**
 * Whether the job can end without reading Railway or telling anyone: the
 * full run list shows no Dependabot failure, and either one of our own lanes
 * failed (that decides the skip) or no run at all is still going. Anything
 * else goes on to decideRecovery, which reports a run still going.
 */
export const nothingToRecover = (classified) =>
  !classified.incomplete &&
  classified.failedDependabot.length === 0 &&
  (classified.failedOther.length > 0 ||
    (classified.pendingDependabot.length === 0 && classified.pendingOther.length === 0));

/**
 * Services whose newest deployment of any commit is `sha`'s SKIPPED row.
 *
 * Any deployment created after that row -- the same commit pressed by hand,
 * an earlier run of this workflow, or a different commit a person chose (a
 * rollback) -- means someone has decided what the service runs, and that is
 * not overridden here.
 */
export const skippedServices = (deployments = [], sha) => servicesWhoseLatestIs(deployments, sha, "SKIPPED");

/**
 * Services whose deployment of `sha` has not been decided yet.
 *
 * Railway has marked the row SKIPPED within seconds of the first failed run
 * (06:07:42Z glob failure, 06:07:45Z SKIPPED on 2026-12-06), without waiting
 * for the other runs. Should it ever wait for every run instead, this run is
 * one of them, so the row would still read WAITING here: the caller re-reads
 * for a few minutes and then hands it to a person rather than deploy.
 */
export const waitingServices = (deployments = [], sha) => servicesWhoseLatestIs(deployments, sha, "WAITING");

const servicesWhoseLatestIs = (deployments, sha, status) => {
  const byService = new Map();
  for (const deployment of deployments) {
    const list = byService.get(deployment.serviceId) || [];
    list.push(deployment);
    byService.set(deployment.serviceId, list);
  }
  const result = [];
  for (const [serviceId, list] of byService) {
    const latest = [...list].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0];
    if (latest?.commitHash === sha && latest?.status === status) result.push({ serviceId, serviceName: latest.serviceName || serviceId });
  }
  return result.sort((a, b) => a.serviceName.localeCompare(b.serviceName));
};

/**
 * The one decision. Returns `{ action, reason, services }` where action is
 *   "none"     -- nothing was skipped because of Dependabot, or it is handled;
 *   "hold"     -- a lane of the commit's own failed: the skip is the gate
 *                 working, so leave it (that lane alerts on its own);
 *   "report"   -- recoverable but not here (switch off, no token, a run still
 *                 going at the time limit, a row still WAITING): tell a
 *                 person what to check and which button to press;
 *   "deploy"   -- start a deployment of `sha` for `services`.
 */
export const decideRecovery = ({ classified, mainHeadSha, sha, deployments, enabled, hasToken }) => {
  // Once main has moved on, the newer commit's own runs and its own run of
  // this workflow decide production; nothing about this commit is acted on or
  // reported, so no message can send a person to deploy the newer one blind.
  if (mainHeadSha !== sha) return { action: "none", reason: "main_moved_on", services: [] };
  // A run list that was not read in full cannot show that no lane of our own
  // failed, so nothing is deployed on it.
  if (classified.incomplete) return { action: "report", reason: "runs_unreadable", services: [] };
  if (classified.failedDependabot.length === 0) {
    // Any run still going at the time limit leaves the deployment undecided:
    // a Dependabot run (one already going, or one created later) may yet
    // fail and skip it after this job has gone, so a person hears about it.
    // A failing lane of our own already decides the skip, so only a commit
    // whose own runs have not failed is worth a message.
    const anyPending = classified.pendingDependabot.length > 0 || classified.pendingOther.length > 0;
    if (anyPending && classified.failedOther.length === 0) {
      return { action: "report", reason: "dependabot_still_pending", services: [] };
    }
    return { action: "none", reason: "no_dependabot_failure", services: [] };
  }
  if (classified.failedOther.length > 0) return { action: "hold", reason: "own_lane_failed", services: [] };
  // Only our own runs gate the recovery: a deployment started through the API
  // does not wait for CI, and one Dependabot failure already explains the skip.
  if (classified.pendingOther.length > 0) {
    // Only reached at the time limit; nothing re-checks later, so say so.
    return { action: "report", reason: "runs_still_pending", services: [] };
  }
  if (deployments === null) {
    return { action: "report", reason: hasToken ? "deployments_unreadable" : "no_token", services: [] };
  }
  // A WAITING service never holds back a SKIPPED one; it is named alongside.
  const waiting = waitingServices(deployments, sha);
  const services = skippedServices(deployments, sha);
  if (services.length === 0) {
    if (waiting.length > 0) return { action: "report", reason: "deployment_waiting", services: waiting, waiting: [] };
    return { action: "none", reason: "nothing_skipped", services, waiting };
  }
  if (!enabled) return { action: "report", reason: "switch_off", services, waiting };
  if (!hasToken) return { action: "report", reason: "no_token", services, waiting };
  return { action: "deploy", reason: "dependabot_only", services, waiting };
};

export const RECOVERY_SWITCH_NAME = "PRODUCTION_DEPLOY_RECOVERY_ENABLED";

export const isSwitchOn = (value) => String(value ?? "").trim().toLowerCase() === "true";

/** One Slack message for a person reading it on a phone. */
export const buildRecoveryMessage = ({ decision, sha, classified, runUrl, results = [] }) => {
  const shortSha = String(sha || "").slice(0, 8);
  const names = decision.services.map((service) => service.serviceName).join(", ") || "(none read)";
  const cause = `Failed Dependabot runs: ${shortList(classified.failedDependabot) || "(none)"}`;
  const lines = [];
  if (decision.action === "deploy") {
    // Read from the recorded outcomes only, never from decision.services: a
    // service with no recorded outcome counts as not started.
    const outcome = (service) => results.find((result) => result.serviceId === service.serviceId);
    const startedNames = decision.services.filter((s) => outcome(s)?.ok === true).map((s) => s.serviceName);
    const leftAlone = decision.services.filter((s) => outcome(s)?.leftAlone === true).map((s) => s.serviceName);
    const notStarted = decision.services
      .filter((s) => outcome(s)?.ok !== true && outcome(s)?.leftAlone !== true && outcome(s)?.unknown !== true)
      .map((s) => s.serviceName);
    const head = `Production deployment of ${shortSha} was skipped only because of Dependabot runs`;
    if (notStarted.length > 0) {
      lines.push(
        `:red_circle: ${head}, and no deployment was started for ${notStarted.join(", ")}. Check those services and press Deploy Latest Commit once.`
      );
    } else if (unknownNames(decision, results).length > 0) {
      lines.push(`:red_circle: ${head}; a deployment request was sent but its outcome is unknown (see below).`);
    } else if (startedNames.length > 0) {
      lines.push(`:large_green_circle: ${head}; a new deployment was started for ${startedNames.join(", ")}.`);
    } else {
      lines.push(`:white_circle: ${head}; nothing was started, because each service has been deployed since.`);
    }
    if (startedNames.length > 0 && lines[0].startsWith(":red_circle:")) lines.push(`Started: ${startedNames.join(", ")}`);
    if (leftAlone.length > 0) lines.push(`Left alone (deployed since by someone else): ${leftAlone.join(", ")}`);
  } else {
    const why = {
      switch_off: `${RECOVERY_SWITCH_NAME} is not true`,
      no_token: "no Railway token is configured for this workflow",
      deployments_unreadable: "Railway's deployment list could not be read",
      deployment_waiting: "Railway still shows the deployment as WAITING, so it was left for a person to check",
      main_moved_during_recovery: "main moved to a newer commit while deployments were being started",
    }[decision.reason] || decision.reason;
    if (decision.reason === "runs_unreadable") {
      lines.push(
        `:large_orange_circle: The workflow runs on ${shortSha} could not all be read, so whether only Dependabot's runs failed is unknown. Not redeployed automatically. Look at the Tomverse service and press Deploy Latest Commit if its row is SKIPPED and the commit's own runs passed.`
      );
    } else if (decision.reason === "error") {
      lines.push(
        `:red_circle: Production deploy recovery stopped on an error while checking ${shortSha}: ${decision.detail || "unknown"}. ${
          decision.services.length > 0 ? `Not handled: ${names}. ` : ""
        }Look at the Tomverse service and press Deploy Latest Commit if its row is SKIPPED and the commit's own runs passed.`
      );
    } else if (decision.reason === "main_moved_during_recovery") {
      // Deploy Latest Commit would now deploy the newer commit, whose runs
      // this job never checked, so the message does not tell anyone to press it.
      lines.push(
        `:large_orange_circle: main moved past ${shortSha} while its deployments were being restarted, so the rest were not started: ${names}. The newer commit's own runs and its own recovery run decide its deployment. Check that it deploys to these services; do not redeploy ${shortSha} over it.`
      );
    } else if (decision.reason === "own_runs_changed") {
      const changed = shortList([...classified.failedOther, ...classified.pendingOther]);
      lines.push(
        `:large_orange_circle: The commit's own runs changed while deployments of ${shortSha} were being restarted (a run started, failed, or could not be read: ${changed || "run list incomplete"}), so the rest were not started: ${names}. Press Deploy Latest Commit on them only once every run of the commit's own has finished and passed.`
      );
    } else if (decision.reason === "dependabot_still_pending") {
      lines.push(
        `:large_orange_circle: Runs on ${shortSha} were still going at this job's time limit${classified.pendingDependabot.length ? ` (Dependabot: ${shortList(classified.pendingDependabot)})` : ""}. If a Dependabot run on it fails before they finish, Railway skips the Tomverse web deployment and nothing re-checks it. Look at the Tomverse service, and press Deploy Latest Commit only if its row is SKIPPED, no Dependabot run is still going, and every other run on the commit has finished and passed.${classified.pendingOther.length ? ` Not finished yet, so not passed: ${shortList(classified.pendingOther)}.` : ""}`
      );
    } else if (decision.reason === "runs_still_pending") {
      // Only our own runs can turn into a pass; a Dependabot run still going is
      // not something to wait for.
      const pending = shortList(classified.pendingOther);
      lines.push(
        `:large_orange_circle: A Dependabot run failed on ${shortSha}, so Railway has most likely skipped the Tomverse web deployment, but the commit's own runs had not finished within this job's time limit and nothing re-checks them: ${pending}. Once every one of them has passed, press Deploy Latest Commit on the Tomverse service if its row is SKIPPED.`
      );
    } else {
      lines.push(
        decision.reason === "deployment_waiting"
          ? `:large_orange_circle: A Dependabot run failed on ${shortSha} and every other run on the commit passed, but Railway still shows the deployment as WAITING for: ${names}. Not redeployed automatically. Check those services and press Deploy Latest Commit if a row turns SKIPPED.`
          : decision.services.length > 0
          ? `:large_orange_circle: Production deployment of ${shortSha} was skipped only because of Dependabot runs (every other run on the commit passed). Not redeployed automatically: ${why}. Press Deploy Latest Commit on: ${names}.`
          : `:large_orange_circle: A Dependabot run failed on ${shortSha} and every other run on the commit passed, so Railway has most likely skipped the Tomverse web deployment (Wait for CI counts Dependabot's runs). Not checked or redeployed automatically: ${why}. Check the Tomverse service and press Deploy Latest Commit if its row is SKIPPED.`
      );
    }
  }
  const started = results.filter((result) => result.ok).map((result) => result.serviceName);
  if (decision.action !== "deploy" && started.length > 0) lines.push(`Deployment already started for: ${started.join(", ")}`);
  const unknown = unknownNames(decision, results);
  if (unknown.length > 0) {
    lines.push(
      `Outcome unknown for: ${unknown.join(", ")}. The request may have started a deployment: look at the service's deployment list before pressing anything, and press Deploy Latest Commit only if no new deployment of ${shortSha} is there.`
    );
  }
  const waiting = (decision.waiting || []).map((service) => service.serviceName);
  if (waiting.length > 0) {
    lines.push(`Still WAITING on Railway, not touched: ${waiting.join(", ")}. Press Deploy Latest Commit there if a row turns SKIPPED.`);
  }
  // The button deploys whatever main is when it is pressed, which may be a
  // newer commit than the one checked here. Every message that names it says so.
  if (lines.some((line) => /Deploy Latest Commit/.test(line))) lines.push(latestCommitCaveat(shortSha));
  // The action comes first and the run link before the cause list, so a long
  // list is what gets cut, never the instruction or the link.
  if (runUrl) lines.push(`Run: ${runUrl}`);
  lines.push(cause);
  return lines.join("\n").slice(0, SLACK_TEXT_LIMIT);
};

export const SLACK_TEXT_LIMIT = 3_000;

export const latestCommitCaveat = (shortSha) =>
  `Deploy Latest Commit ships main's current head. Press it only while main is still ${shortSha}; if main has moved, check the newer commit's own runs and deployment instead.`;

const unknownNames = (decision, results) => results.filter((result) => result.unknown === true).map((result) => result.serviceName);

const shortList = (items, max = 5) =>
  items.length <= max ? items.join("; ") : `${items.slice(0, max).join("; ")}; and ${items.length - max} more`;
