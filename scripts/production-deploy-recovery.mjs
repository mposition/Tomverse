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
 * Time budget: every request has its own timeout, and the whole script works
 * to a deadline below the step's 55-minute limit, so the closing Slack message
 * is always sent by this process rather than lost to the runner killing it.
 *
 * Environment:
 *   GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_RUN_ID   from Actions
 *   RECOVERY_SHA                    the main commit to watch
 *   PRODUCTION_DEPLOY_RECOVERY_ENABLED   "true" to deploy; anything else reports
 *   PRODUCTION_DEPLOY_RECOVERY_RAILWAY_TOKEN   a Railway project token scoped
 *                                   to the production environment
 *   RECOVERY_SETTLE_SECONDS, RECOVERY_DEADLINE_SECONDS   optional overrides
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
const REQUEST_TIMEOUT_MS = 20_000;
// Waiting for a WAITING row to turn: at most this long, inside the deadline.
const WAITING_REREAD_MS = 5 * 60_000;
// Room kept before the deadline for the decision, the deploy requests and
// the message: each request is bounded by REQUEST_TIMEOUT_MS.
const CLOSING_RESERVE_MS = 4 * 60_000;
const env = process.env;

const sha = String(env.RECOVERY_SHA || "").trim();
const repository = String(env.GITHUB_REPOSITORY || "").trim();
const githubToken = String(env.GITHUB_TOKEN || "").trim();
const railwayToken = String(env.PRODUCTION_DEPLOY_RECOVERY_RAILWAY_TOKEN || "").trim();
const enabled = isSwitchOn(env[RECOVERY_SWITCH_NAME]);
const settleMs = Number(env.RECOVERY_SETTLE_SECONDS || 240) * 1000;
// 50 minutes: the workflow step allows 55.
const deadline = Date.now() + Number(env.RECOVERY_DEADLINE_SECONDS || 3000) * 1000;
const runUrl = env.GITHUB_RUN_ID
  ? `${env.GITHUB_SERVER_URL || "https://github.com"}/${repository}/actions/runs/${env.GITHUB_RUN_ID}`
  : "";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const errorText = (error) => (error instanceof Error ? error.message : String(error));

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
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`GitHub ${path.split("?")[0]} returned ${response.status}`);
  return response.json();
};

/** Every run on the commit, with GitHub's own count to prove nothing was missed. */
const listRuns = async () => {
  const runs = [];
  let totalCount = null;
  let listChanged = false;
  for (let page = 1; page <= 10; page += 1) {
    const body = await github(`/actions/runs?head_sha=${sha}&per_page=100&page=${page}`);
    if (!Array.isArray(body.workflow_runs) || typeof body.total_count !== "number") {
      throw new Error("GitHub returned a run list without workflow_runs or total_count");
    }
    if (totalCount !== null && totalCount !== body.total_count) listChanged = true;
    totalCount = body.total_count;
    runs.push(...body.workflow_runs);
    if (runs.length >= totalCount || body.workflow_runs.length === 0) break;
  }
  return { runs, totalCount, listChanged };
};

const mainHead = async () => {
  const body = await github("/commits/main");
  if (!/^[0-9a-f]{40}$/.test(String(body?.sha || ""))) throw new Error("GitHub returned main without a sha");
  return body.sha;
};

const railway = async (query, variables = {}) => {
  const response = await fetch(RAILWAY_GRAPHQL_URL, {
    method: "POST",
    headers: { "content-type": "application/json", "project-access-token": railwayToken },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.errors || !body.data) {
    const detail = Array.isArray(body.errors) ? body.errors.map((e) => e?.message).join("; ") : "";
    throw new Error(`Railway returned ${response.status}${detail ? `: ${detail}` : ""}`);
  }
  return body.data;
};

const edgesOf = (connection, what) => {
  if (!Array.isArray(connection?.edges)) throw new Error(`Railway returned no ${what} list`);
  return connection.edges.map((edge) => edge?.node || {});
};

/** The token's scope and the production services, read once. */
const readScope = async () => {
  const scope = (await railway("query { projectToken { projectId environmentId } }")).projectToken;
  if (!scope?.projectId || !scope?.environmentId) throw new Error("Railway returned no token scope");
  const environment = (
    await railway(
      "query($id: String!) { environment(id: $id) { name serviceInstances { edges { node { serviceId serviceName } } } } }",
      { id: scope.environmentId }
    )
  ).environment;
  if (environment?.name !== "production") throw new Error(`the Railway token is scoped to "${environment?.name}", not production`);
  const services = edgesOf(environment.serviceInstances, "service").filter((node) => node.serviceId);
  if (services.length === 0) throw new Error("Railway returned no production services");
  return { ...scope, services };
};

/** One service's recent deployments; throws rather than return a partial list. */
const readServiceDeployments = async (scope, service) => {
  const data = await railway(
    "query($input: DeploymentListInput!, $first: Int) { deployments(input: $input, first: $first) { edges { node { id status createdAt meta } } } }",
    { input: { projectId: scope.projectId, environmentId: scope.environmentId, serviceId: service.serviceId }, first: 20 }
  );
  return edgesOf(data.deployments, "deployment").map((node) => ({
    serviceId: service.serviceId,
    serviceName: service.serviceName,
    status: node.status,
    createdAt: node.createdAt,
    commitHash: node.meta?.commitHash,
  }));
};

// Throws once fewer than `needMs` remain, so a slow API cannot run the
// process into the step limit before the closing message is sent.
const ensureTime = (needMs, what) => {
  if (Date.now() + needMs > deadline) throw new Error(`no time left before the deadline for ${what}`);
};

const readAllDeployments = async (scope) => {
  const all = [];
  for (const service of scope.services) {
    ensureTime(REQUEST_TIMEOUT_MS + 60_000, "reading deployments");
    all.push(...(await readServiceDeployments(scope, service)));
  }
  return all;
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
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    console.log(response.ok ? `Message sent via ${name}.` : `Webhook returned ${response.status}.`);
  } catch (error) {
    console.log(`Webhook failed: ${errorText(error)}`);
  }
};

let classified = classifyCommitRuns([]);
let decision = null;
const results = [];
try {
  // 1. Wait for the commit's runs, inside the deadline.
  const started = Date.now();
  for (;;) {
    const { runs, totalCount, listChanged } = await listRuns();
    classified = classifyCommitRuns(runs, { selfRunId: env.GITHUB_RUN_ID, totalCount, listChanged });
    if (classified.incomplete) break;
    if (!shouldKeepWaiting(classified, { elapsedMs: Date.now() - started, settleMs })) break;
    if (Date.now() + POLL_MS > deadline - CLOSING_RESERVE_MS - WAITING_REREAD_MS) break;
    await sleep(POLL_MS);
  }
  console.log(JSON.stringify(classified, null, 2));
  if (!classified.incomplete && classified.failedDependabot.length === 0 && classified.pendingDependabot.length === 0) {
    done("No Dependabot run failed on this commit; Wait for CI is not affected.");
  }

  // 2. Decide. A WAITING row with nothing SKIPPED is re-read for a while.
  let scope = null;
  let scopeError = "";
  if (railwayToken) {
    try {
      scope = await readScope();
    } catch (error) {
      scopeError = errorText(error);
      console.log(`Railway could not be read: ${scopeError}`);
    }
  }
  const waitingUntil = Math.min(Date.now() + WAITING_REREAD_MS, deadline - CLOSING_RESERVE_MS);
  for (;;) {
    // The runs are read again on every pass, so a run that started and failed
    // while a row was WAITING is part of the decision that deploys.
    const latest = await listRuns();
    classified = classifyCommitRuns(latest.runs, { selfRunId: env.GITHUB_RUN_ID, totalCount: latest.totalCount, listChanged: latest.listChanged });
    let deployments = null;
    if (scope) {
      try {
        deployments = await readAllDeployments(scope);
      } catch (error) {
        console.log(`Railway deployments could not be read: ${errorText(error)}`);
      }
    }
    decision = decideRecovery({
      classified,
      mainHeadSha: await mainHead(),
      sha,
      deployments,
      enabled,
      hasToken: Boolean(railwayToken),
    });
    if (decision.reason !== "deployment_waiting" || Date.now() + POLL_MS > waitingUntil) break;
    await sleep(POLL_MS);
  }
  console.log(`Decision: ${decision.action} (${decision.reason}); services: ${decision.services.map((s) => s.serviceName).join(", ") || "none"}`);
  if (decision.action === "none" || decision.action === "hold") done("Nothing to do.");

  // 3. Deploy. One attempt per service and no retry: a request whose outcome
  // is unknown may still have started a deployment, and a second request
  // would start another. Every service gets exactly one recorded outcome.
  if (decision.action === "deploy") {
    const services = decision.services;
    for (const [index, service] of services.entries()) {
      // Bounded reads of the run list (up to ten pages), the service's
      // deployments and main, then the request, plus the closing message.
      if (Date.now() + 14 * REQUEST_TIMEOUT_MS + 60_000 > deadline) {
        console.log("No time left before the deadline; no further deployment started.");
        for (const rest of services.slice(index)) results.push({ ...rest, ok: false });
        break;
      }
      let stage = "re-reading the commit's runs";
      try {
        // The commit's own runs first: one that started or failed since the
        // decision means the gate is no longer only Dependabot's. This is
        // the slowest read (up to ten pages), so it goes before the two
        // checks that must sit right next to the request.
        const latest = await listRuns();
        const now = classifyCommitRuns(latest.runs, { selfRunId: env.GITHUB_RUN_ID, totalCount: latest.totalCount, listChanged: latest.listChanged });
        if (now.incomplete || now.failedOther.length > 0 || now.pendingOther.length > 0) {
          classified = now;
          decision = {
            ...decision,
            action: "report",
            reason: "own_runs_changed",
            services: [
              ...results.filter((r) => r.ok !== true && r.leftAlone !== true && r.unknown !== true).map(({ serviceId, serviceName }) => ({ serviceId, serviceName })),
              ...services.slice(index),
            ],
          };
          console.log("The commit's own runs changed since the decision; no further deployment started.");
          break;
        }
        // Then the service's own list, then main, then the request at once,
        // so the two checks sit as close to the request as they can: a person
        // may have deployed it (this commit or a rollback) since the decision,
        // and a newer main commit must not be overwritten by this older one
        // nor leave the services split between the two.
        stage = "reading its deployments";
        const fresh = await readServiceDeployments(scope, service);
        if (!skippedServices(fresh, sha).some((s) => s.serviceId === service.serviceId)) {
          console.log(`${service.serviceName} has a newer deployment than this commit's SKIPPED row; left alone.`);
          results.push({ ...service, ok: false, leftAlone: true });
          continue;
        }
        stage = "checking main";
        if ((await mainHead()) !== sha) {
          // Name every service still needing a person: the ones not reached
          // and any whose start already failed.
          const failedEarlier = results.filter((r) => r.ok !== true && r.leftAlone !== true && r.unknown !== true);
          decision = {
            ...decision,
            action: "report",
            reason: "main_moved_during_recovery",
            services: [...failedEarlier.map(({ serviceId, serviceName }) => ({ serviceId, serviceName })), ...services.slice(index)],
          };
          console.log("main moved to a newer commit; no further deployment started.");
          break;
        }
        stage = "starting a deployment";
        const data = await railway(
          "mutation($serviceId: String!, $environmentId: String!, $commitSha: String) { serviceInstanceDeployV2(serviceId: $serviceId, environmentId: $environmentId, commitSha: $commitSha) }",
          { serviceId: service.serviceId, environmentId: scope.environmentId, commitSha: sha }
        );
        const deploymentId = data.serviceInstanceDeployV2;
        if (typeof deploymentId !== "string" || deploymentId.length === 0) {
          throw new Error(`Railway answered without a deployment id (${JSON.stringify(deploymentId)})`);
        }
        console.log(`Started deployment ${deploymentId} for ${service.serviceName}.`);
        results.push({ ...service, ok: true });
      } catch (error) {
        console.log(`${service.serviceName}: failed while ${stage}: ${errorText(error)}`);
        // A failed deploy request (timeout, unreadable answer, missing id) may
        // still have started a deployment: its outcome is unknown, and the
        // message says to look before pressing anything.
        results.push({ ...service, ok: false, unknown: stage === "starting a deployment" });
      }
    }
  } else if (decision.reason === "deployments_unreadable" && scopeError) {
    decision = { ...decision, detail: scopeError };
  }
} catch (error) {
  // Anything outside the per-service handling still ends in a message.
  console.log(`Production deploy recovery stopped: ${errorText(error)}`);
  const services = decision?.action === "deploy" ? decision.services.filter((s) => !results.some((r) => r.serviceId === s.serviceId)) : [];
  decision = { action: "report", reason: "error", detail: errorText(error), services, waiting: decision?.waiting };
}
await notify(buildRecoveryMessage({ decision, sha, classified, runUrl, results }));
process.exit(0);
