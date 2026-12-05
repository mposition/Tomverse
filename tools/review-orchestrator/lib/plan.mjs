import { closeSync, constants, fstatSync, mkdirSync, openSync, readSync, rmSync } from "node:fs";
import { request as httpsRequest } from "node:https";
import { join } from "node:path";
import { reviewerEnv } from "./env.mjs";

/**
 * A reviewer on another vendor's coding plan, run as Claude Code against the
 * vendor's Anthropic-compatible endpoint with the plan's own key (owner
 * decision 2026-12-05): the same connection as the AMUX zai and kimi workers
 * (lib/amux/v22OneShotSidecar.mjs AMUX_V22_PLAN_PROVIDERS), kept here because
 * this server imports nothing from the app.
 *
 * - zai: Z.ai's GLM Coding Plan. Quota: the read Z.ai's own glm-plan-usage
 *   Claude Code plugin makes.
 * - kimi: the Kimi Code plan. Quota: the read Moonshot's kimi-code CLI makes.
 *
 * Global endpoints only: open.bigmodel.cn and api.kimi.com are mainland
 * China. The key is a file of the review account (`planKeyFile`), read when a
 * review or a quota read starts and handed to the CLI in its environment only.
 */
export const REVIEW_PLANS = Object.freeze({
  zai: Object.freeze({ vendor: "zai", baseUrl: "https://api.z.ai/api/anthropic",
    keyEnv: "ANTHROPIC_AUTH_TOKEN", env: Object.freeze({}),
    usage: Object.freeze({ hostname: "api.z.ai", path: "/api/monitor/usage/quota/limit",
      authorization: (key) => key }) }),
  kimi: Object.freeze({ vendor: "moonshot", baseUrl: "https://api.kimi.ai/coding/",
    keyEnv: "ANTHROPIC_API_KEY",
    env: Object.freeze({ CLAUDE_CODE_AUTO_COMPACT_WINDOW: "262144",
      CLAUDE_CODE_MAX_CONTEXT_TOKENS: "262144" }),
    usage: Object.freeze({ hostname: "api.kimi.ai", path: "/coding/v1/usages",
      authorization: (key) => `Bearer ${key}` }) }),
});
export const isReviewPlan = (plan) => typeof plan === "string" && Object.hasOwn(REVIEW_PLANS, plan);

const KEY = /^[A-Za-z0-9._-]{20,256}$/;
const MODEL = /^[A-Za-z0-9._-]{1,120}$/;
const UNKNOWN = Object.freeze({ state: "unknown" });

/**
 * The key, or null: a regular file (never a link) of this account, readable
 * by it alone, holding one key.
 */
export function readPlanKey(path, { uid = process.getuid?.() } = {}) {
  let fd;
  try {
    // O_NONBLOCK: a FIFO at the path opens at once and is then refused as no file.
    fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    const info = fstatSync(fd);
    if (!info.isFile() || info.size > 4096 || (uid !== undefined && info.uid !== uid) ||
        (info.mode & 0o077) !== 0) return null;
    const bytes = Buffer.alloc(4097);
    let total = 0;
    for (;;) {
      const read = readSync(fd, bytes, total, bytes.length - total, total);
      if (read === 0) break;
      total += read;
      if (total >= bytes.length) return null;
    }
    const key = bytes.subarray(0, total).toString("utf8").trim();
    bytes.fill(0);
    return KEY.test(key) ? key : null;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/**
 * The reviewer's environment: the review account's usual one, a fresh empty
 * Claude profile (`profileDir`, made here and removed by the caller), and the
 * plan's endpoint, key and model for every alias Claude Code may pick. Null
 * without a usable key.
 */
export function planReviewerEnv(provider, profileDir, { source = process.env, readKey = readPlanKey } = {}) {
  const plan = REVIEW_PLANS[provider.plan];
  if (!plan || typeof provider.model !== "string" || !MODEL.test(provider.model)) return null;
  const key = readKey(provider.planKeyFile);
  if (!key) return null;
  mkdirSync(profileDir, { recursive: true, mode: 0o700 });
  const model = provider.model;
  return { ...reviewerEnv(provider, source), CLAUDE_CONFIG_DIR: profileDir,
    ANTHROPIC_BASE_URL: plan.baseUrl, [plan.keyEnv]: key, API_TIMEOUT_MS: "3000000",
    ANTHROPIC_MODEL: model, ANTHROPIC_DEFAULT_FABLE_MODEL: model, ANTHROPIC_DEFAULT_OPUS_MODEL: model,
    ANTHROPIC_DEFAULT_SONNET_MODEL: model, ANTHROPIC_DEFAULT_HAIKU_MODEL: model,
    CLAUDE_CODE_SUBAGENT_MODEL: model, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
    DISABLE_AUTOUPDATER: "1", ...plan.env };
}

export const removePlanProfile = (profileDir) => rmSync(profileDir, { recursive: true, force: true });

const plain = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const atLeastZero = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0;
const quotaOf = (windows) => {
  if (windows.length === 0) return UNKNOWN;
  const remainingPercent = Math.max(0, Math.min(100, 100 - Math.max(...windows)));
  return { state: remainingPercent === 0 ? "exhausted" : "available", remainingPercent };
};

/**
 * Z.ai: each Coding Plan window is a TOKENS_LIMIT or CREDIT_LIMIT row with its
 * `percentage` used; TIME_LIMIT is the MCP tools' monthly count, which no
 * review spends. Any other row kind may be a limit too, so it is unknown.
 */
export function zaiQuotaFromUsage(body) {
  if (!plain(body) || body.success !== true || body.code !== 200 || !Array.isArray(body.data?.limits)) {
    return UNKNOWN;
  }
  const used = [];
  for (const row of body.data.limits) {
    if (!plain(row)) return UNKNOWN;
    if (row.type === "TIME_LIMIT") continue;
    if (row.type !== "TOKENS_LIMIT" && row.type !== "CREDIT_LIMIT") return UNKNOWN;
    if (!atLeastZero(row.percentage)) return UNKNOWN;
    used.push(row.percentage);
  }
  return quotaOf(used);
}

/**
 * Kimi Code: one ratio pool per limit (`used_ratio`, 0 to 1, also sent as a
 * numeric string). `limit_month_code` is Kimi Code's part of the monthly
 * total, not a limit of its own.
 */
export function kimiQuotaFromUsage(body) {
  if (!plain(body) || !plain(body.usages)) return UNKNOWN;
  const used = [];
  for (const key of ["limit_5h", "limit_7d", "limit_month_total"]) {
    const pool = body.usages[key];
    if (pool === undefined || pool === null) continue;
    if (!plain(pool)) return UNKNOWN;
    const ratio = typeof pool.used_ratio === "string" && /^\d{1,4}(\.\d{1,20})?$/.test(pool.used_ratio)
      ? Number(pool.used_ratio) : pool.used_ratio;
    if (!atLeastZero(ratio)) return UNKNOWN;
    used.push(100 * ratio);
  }
  return quotaOf(used);
}

/** One bounded HTTPS GET of the plan's usage, never redirected: 200 and JSON or nothing. */
export function planUsageRequest(plan, key, requestFn = httpsRequest) {
  const usage = REVIEW_PLANS[plan].usage;
  return new Promise((resolve, reject) => {
    const req = requestFn({ hostname: usage.hostname, port: 443, path: usage.path, method: "GET",
      rejectUnauthorized: true, signal: AbortSignal.timeout(12_000),
      headers: { Authorization: usage.authorization(key), Accept: "application/json" } }, (response) => {
      if (response.statusCode !== 200) { response.resume(); reject(new Error("plan usage unavailable")); return; }
      const parts = [];
      let length = 0;
      response.on("data", (part) => {
        length += part.length;
        if (length > 128_000) req.destroy(new Error("plan usage too large"));
        else parts.push(part);
      });
      response.on("error", reject);
      response.on("end", () => {
        try { resolve(JSON.parse(Buffer.concat(parts).toString("utf8"))); }
        catch { reject(new Error("plan usage unavailable")); }
      });
    });
    req.on("error", reject);
    req.end();
  });
}

/** The plan's quota with the reviewer's own key; unknown on any failure. */
export async function planQuota(provider, { readKey = readPlanKey, request = planUsageRequest } = {}) {
  if (!isReviewPlan(provider.plan)) return UNKNOWN;
  const key = readKey(provider.planKeyFile);
  if (!key) return UNKNOWN;
  try {
    const body = await request(provider.plan, key);
    return provider.plan === "zai" ? zaiQuotaFromUsage(body) : kimiQuotaFromUsage(body);
  } catch {
    return UNKNOWN;
  }
}

/** Where a plan review's own Claude profile lives: under the state directory, per slot. */
export const planProfileDir = (stateDir, jobId, slotIndex) =>
  join(stateDir, "plan-profiles", `${jobId}-${slotIndex}`);
