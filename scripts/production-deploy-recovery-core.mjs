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

/**
 * Sort the commit's workflow runs into what matters here.
 *
 * `selfRunId` is this workflow's own run: it is on the same commit and still
 * in progress while it reads, so counting it would wait forever.
 */
export const classifyCommitRuns = (runs = [], { selfRunId } = {}) => {
  const others = runs.filter((run) => String(run?.id) !== String(selfRunId ?? ""));
  const pending = others.filter((run) => run?.status !== "completed");
  const failed = others.filter(
    (run) => run?.status === "completed" && !PASSING_CONCLUSIONS.has(String(run?.conclusion || ""))
  );
  return {
    pendingDependabot: pending.filter(isDependabotRun).map(runLabel),
    pendingOther: pending.filter((run) => !isDependabotRun(run)).map(runLabel),
    failedDependabot: failed.filter(isDependabotRun).map(runLabel),
    failedOther: failed.filter((run) => !isDependabotRun(run)).map(runLabel),
  };
};

/**
 * Whether to keep polling GitHub.
 *
 * Dependabot's runs start some seconds after the push, so a reading taken
 * before `settleMs` may simply not contain them yet. After that:
 *   - no Dependabot run failed and none is running: nothing to recover, stop;
 *   - a Dependabot run failed: wait for every other run to finish, because a
 *     recovery decision needs the commit's own lanes to be complete.
 */
export const shouldKeepWaiting = (classified, { elapsedMs, settleMs }) => {
  if (elapsedMs < settleMs) return true;
  if (classified.pendingDependabot.length > 0) return true;
  if (classified.failedDependabot.length === 0) return false;
  if (classified.failedOther.length > 0) return false;
  return classified.pendingOther.length > 0;
};

/**
 * Services whose deployment of `sha` was skipped and never replaced.
 *
 * A deployment of the same commit created after the SKIPPED row (a person
 * pressing Deploy Latest Commit, or an earlier run of this workflow) means
 * the service is already handled, whatever that deployment's status.
 */
export const skippedServices = (deployments = [], sha) => {
  const byService = new Map();
  for (const deployment of deployments) {
    if (deployment?.commitHash !== sha) continue;
    const list = byService.get(deployment.serviceId) || [];
    list.push(deployment);
    byService.set(deployment.serviceId, list);
  }
  const result = [];
  for (const [serviceId, list] of byService) {
    const latest = [...list].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0];
    if (latest?.status === "SKIPPED") result.push({ serviceId, serviceName: latest.serviceName || serviceId });
  }
  return result.sort((a, b) => a.serviceName.localeCompare(b.serviceName));
};

/**
 * The one decision. Returns `{ action, reason, services }` where action is
 *   "none"     -- nothing was skipped because of Dependabot, or it is handled;
 *   "hold"     -- a lane of the commit's own failed or never finished: the
 *                 skip is the gate working, so leave it;
 *   "report"   -- recoverable, but the switch is off or no token is set: tell
 *                 a person which button to press;
 *   "deploy"   -- start a deployment of `sha` for `services`.
 */
export const decideRecovery = ({ classified, mainHeadSha, sha, deployments, enabled, hasToken }) => {
  if (classified.failedDependabot.length === 0) return { action: "none", reason: "no_dependabot_failure", services: [] };
  if (classified.failedOther.length > 0) return { action: "hold", reason: "own_lane_failed", services: [] };
  if (classified.pendingOther.length > 0 || classified.pendingDependabot.length > 0) {
    return { action: "hold", reason: "runs_still_pending", services: [] };
  }
  if (mainHeadSha !== sha) return { action: "none", reason: "main_moved_on", services: [] };
  if (deployments === null) {
    return { action: "report", reason: hasToken ? "deployments_unreadable" : "no_token", services: [] };
  }
  const services = skippedServices(deployments, sha);
  if (services.length === 0) return { action: "none", reason: "nothing_skipped", services };
  if (!enabled) return { action: "report", reason: "switch_off", services };
  if (!hasToken) return { action: "report", reason: "no_token", services };
  return { action: "deploy", reason: "dependabot_only", services };
};

export const RECOVERY_SWITCH_NAME = "PRODUCTION_DEPLOY_RECOVERY_ENABLED";

export const isSwitchOn = (value) => String(value ?? "").trim().toLowerCase() === "true";

/** One Slack message for a person reading it on a phone. */
export const buildRecoveryMessage = ({ decision, sha, classified, runUrl, results = [] }) => {
  const shortSha = String(sha || "").slice(0, 8);
  const names = decision.services.map((service) => service.serviceName).join(", ") || "(none read)";
  const cause = `Failed Dependabot runs: ${classified.failedDependabot.join("; ") || "(none)"}`;
  const lines = [];
  if (decision.action === "deploy") {
    const failedStarts = results.filter((result) => !result.ok);
    lines.push(
      failedStarts.length === 0
        ? `:large_green_circle: Production deployment of ${shortSha} was skipped only because of Dependabot runs; a new deployment was started for ${names}.`
        : `:red_circle: Production deployment of ${shortSha} was skipped only because of Dependabot runs, and starting a new one failed for ${failedStarts.map((r) => r.serviceName).join(", ")}. Press Deploy Latest Commit on those services.`
    );
  } else {
    const why = {
      switch_off: `${RECOVERY_SWITCH_NAME} is not true`,
      no_token: "no Railway token is configured for this workflow",
      deployments_unreadable: "Railway's deployment list could not be read",
    }[decision.reason] || decision.reason;
    lines.push(
      decision.services.length > 0
        ? `:large_orange_circle: Production deployment of ${shortSha} was skipped only because of Dependabot runs (every other run on the commit passed). Not redeployed automatically: ${why}. Press Deploy Latest Commit on: ${names}.`
        : `:large_orange_circle: A Dependabot run failed on ${shortSha} and every other run on the commit passed, so Railway has most likely skipped the Tomverse web deployment (Wait for CI counts Dependabot's runs). Not checked or redeployed automatically: ${why}. Check the Tomverse service and press Deploy Latest Commit if its row is SKIPPED.`
    );
  }
  lines.push(cause);
  if (runUrl) lines.push(`Run: ${runUrl}`);
  return lines.join("\n");
};
