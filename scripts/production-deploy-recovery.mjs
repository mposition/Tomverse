/**
 * Redeploy a main commit whose production deployment Railway skipped only
 * because a Dependabot security-update run on it failed.
 *
 * Why and when: scripts/production-deploy-recovery-core.mjs. This file reads
 * the environment, polls GitHub, reads and (with the switch on) starts Railway
 * deployments, and posts one Slack message. It never exits non-zero: the
 * workflow that runs it is itself a run on the commit, and a red run there
 * would skip the deployment this exists to rescue.
 *
 * Environment:
 *   GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_RUN_ID   from Actions
 *   RECOVERY_SHA                    the main commit to watch
 *   PRODUCTION_DEPLOY_RECOVERY_ENABLED   "true" to deploy; anything else reports
 *   PRODUCTION_DEPLOY_RECOVERY_RAILWAY_TOKEN   a Railway project token scoped
 *                                   to the production environment
 *   RECOVERY_SETTLE_SECONDS, RECOVERY_MAX_WAIT_SECONDS   optional overrides
 *   RELEASE_LANE_ALERT_SLACK_WEBHOOK_URL / OPS_ALERT_SLACK_WEBHOOK_URL /
 *   SLACK_WEBHOOK_URL               the release-lane webhook, first one set
 */

import {
  buildRecoveryMessage,
  classifyCommitRuns,
  decideRecovery,
  isSwitchOn,
  RECOVERY_SWITCH_NAME,
  shouldKeepWaiting,
  skippedServices,
} from "./production-deploy-recovery-core.mjs";
import { resolveWebhookUrl } from "./notify-release-lane-failure-core.mjs";

const RAILWAY_GRAPHQL_URL = "https://backboard.railway.com/graphql/v2";
const POLL_MS = 30_000;
const env = process.env;

const sha = String(env.RECOVERY_SHA || "").trim();
const repository = String(env.GITHUB_REPOSITORY || "").trim();
const githubToken = String(env.GITHUB_TOKEN || "").trim();
const railwayToken = String(env.PRODUCTION_DEPLOY_RECOVERY_RAILWAY_TOKEN || "").trim();
const enabled = isSwitchOn(env[RECOVERY_SWITCH_NAME]);
const settleMs = Number(env.RECOVERY_SETTLE_SECONDS || 240) * 1000;
const maxWaitMs = Number(env.RECOVERY_MAX_WAIT_SECONDS || 3000) * 1000;
const runUrl = env.GITHUB_RUN_ID
  ? `${env.GITHUB_SERVER_URL || "https://github.com"}/${repository}/actions/runs/${env.GITHUB_RUN_ID}`
  : "";

const done = (message) => {
  console.log(message);
  process.exit(0);
};

if (!/^[0-9a-f]{40}$/.test(sha) || !repository || !githubToken) {
  done("RECOVERY_SHA, GITHUB_REPOSITORY and GITHUB_TOKEN are required; nothing checked.");
}

const github = async (path) => {
  const response = await fetch(`https://api.github.com/repos/${repository}${path}`, {
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${githubToken}`,
      "x-github-api-version": "2022-11-28",
    },
  });
  if (!response.ok) throw new Error(`GitHub ${path} returned ${response.status}`);
  return response.json();
};

const listRuns = async () => {
  const runs = [];
  for (let page = 1; page <= 5; page += 1) {
    const body = await github(`/actions/runs?head_sha=${sha}&per_page=100&page=${page}`);
    const batch = Array.isArray(body.workflow_runs) ? body.workflow_runs : [];
    runs.push(...batch);
    if (batch.length < 100) break;
  }
  return runs;
};

const railway = async (query, variables = {}) => {
  const response = await fetch(RAILWAY_GRAPHQL_URL, {
    method: "POST",
    headers: { "content-type": "application/json", "project-access-token": railwayToken },
    body: JSON.stringify({ query, variables }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.errors) {
    const detail = Array.isArray(body.errors) ? body.errors.map((e) => e?.message).join("; ") : "";
    throw new Error(`Railway returned ${response.status}${detail ? `: ${detail}` : ""}`);
  }
  return body.data || {};
};

/** Production deployments of `sha`, or null when they cannot be read. */
const readDeployments = async () => {
  if (!railwayToken) return { scope: null, deployments: null };
  try {
    const scope = (await railway("query { projectToken { projectId environmentId } }")).projectToken || {};
    const environment =
      (
        await railway(
          "query($id: String!) { environment(id: $id) { name serviceInstances { edges { node { serviceId serviceName } } } } }",
          { id: scope.environmentId }
        )
      ).environment || {};
    if (environment.name !== "production") {
      console.log(`The Railway token is scoped to "${environment.name}", not production; nothing read.`);
      return { scope: null, deployments: null };
    }
    const deployments = [];
    for (const edge of environment.serviceInstances?.edges || []) {
      const { serviceId, serviceName } = edge.node || {};
      const data = await railway(
        "query($input: DeploymentListInput!, $first: Int) { deployments(input: $input, first: $first) { edges { node { id status createdAt meta } } } }",
        { input: { projectId: scope.projectId, environmentId: scope.environmentId, serviceId }, first: 20 }
      );
      for (const item of data.deployments?.edges || []) {
        const node = item.node || {};
        deployments.push({
          serviceId,
          serviceName,
          status: node.status,
          createdAt: node.createdAt,
          commitHash: node.meta?.commitHash,
        });
      }
    }
    return { scope, deployments };
  } catch (error) {
    console.log(`Railway deployments could not be read: ${error instanceof Error ? error.message : error}`);
    return { scope: null, deployments: null };
  }
};

const notify = async (text) => {
  const { name, url } = resolveWebhookUrl(env);
  if (!url || !url.startsWith("https://")) {
    console.log("No release-lane webhook configured; message not sent.");
    return;
  }
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: text.slice(0, 3_000) }),
    });
    console.log(response.ok ? `Message sent via ${name}.` : `Webhook returned ${response.status}.`);
  } catch (error) {
    console.log(`Webhook failed: ${error instanceof Error ? error.message : error}`);
  }
};

try {
  const started = Date.now();
  let classified;
  for (;;) {
    classified = classifyCommitRuns(await listRuns(), { selfRunId: env.GITHUB_RUN_ID });
    const elapsedMs = Date.now() - started;
    if (!shouldKeepWaiting(classified, { elapsedMs, settleMs }) || elapsedMs >= maxWaitMs) break;
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  console.log(JSON.stringify(classified, null, 2));

  if (classified.failedDependabot.length === 0 && classified.pendingDependabot.length === 0) {
    done("No Dependabot run failed on this commit; Wait for CI is not affected.");
  }

  const mainHead = async () => (await github("/commits/main")).sha;
  let scope;
  let decision;
  // A WAITING row is re-read for up to five minutes; see waitingServices().
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const read = await readDeployments();
    scope = read.scope;
    decision = decideRecovery({
      classified,
      mainHeadSha: await mainHead(),
      sha,
      deployments: read.deployments,
      enabled,
      hasToken: Boolean(railwayToken),
    });
    if (decision.reason !== "deployment_waiting") break;
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  console.log(`Decision: ${decision.action} (${decision.reason}); services: ${decision.services.map((s) => s.serviceName).join(", ") || "none"}`);

  if (decision.action === "none" || decision.action === "hold") done("Nothing to do.");

  const results = [];
  if (decision.action === "deploy") {
    // One attempt per service and no retry: a deployment request whose
    // outcome is unknown may still have started one, and a second request
    // would start another. The message names any service that failed so a
    // person can check and press the button once.
    // Every service gets exactly one recorded outcome, so the message can never
    // claim a start that did not happen.
    const services = decision.services;
    for (const [index, service] of services.entries()) {
      let stage = "checking main";
      try {
        // main is read again right before every request: a newer commit that
        // landed meanwhile must not be overwritten by this older one, nor
        // leave the services split between the two.
        if ((await mainHead()) !== sha) {
          // Name every service still needing a person: the ones not reached
          // and any whose start already failed.
          const failedEarlier = results.filter((r) => r.ok !== true && r.leftAlone !== true);
          decision = {
            action: "report",
            reason: "main_moved_during_recovery",
            services: [...failedEarlier.map(({ serviceId, serviceName }) => ({ serviceId, serviceName })), ...services.slice(index)],
          };
          console.log("main moved to a newer commit; no further deployment started.");
          break;
        }
        // And the service's own list, for the same reason: a person may have
        // deployed it (this commit or a rollback) since the decision was read.
        stage = "reading its deployments";
        const fresh = await readDeployments();
        if (fresh.deployments === null) throw new Error("deployment list unreadable");
        if (!skippedServices(fresh.deployments, sha).some((s) => s.serviceId === service.serviceId)) {
          console.log(`${service.serviceName} has a newer deployment than this commit's SKIPPED row; left alone.`);
          results.push({ ...service, ok: false, leftAlone: true });
          continue;
        }
        stage = "starting a deployment";
        const data = await railway(
          "mutation($serviceId: String!, $environmentId: String!, $commitSha: String) { serviceInstanceDeployV2(serviceId: $serviceId, environmentId: $environmentId, commitSha: $commitSha) }",
          { serviceId: service.serviceId, environmentId: scope.environmentId, commitSha: sha }
        );
        console.log(`Started deployment ${data.serviceInstanceDeployV2} for ${service.serviceName}.`);
        results.push({ ...service, ok: true });
      } catch (error) {
        console.log(`${service.serviceName}: failed while ${stage}: ${error instanceof Error ? error.message : error}`);
        results.push({ ...service, ok: false });
      }
    }
  }

  await notify(buildRecoveryMessage({ decision, sha, classified, runUrl, results }));
} catch (error) {
  console.log(`Production deploy recovery stopped: ${error instanceof Error ? error.message : error}`);
}
process.exit(0);
