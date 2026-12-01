import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { request as httpsRequest } from "node:https";
import { isAbsolute, join } from "node:path";

import { amuxV22ChannelEnv, createAmuxV22ChannelRunHome } from "./v22ChannelRun.mjs";
import { inspectAmuxV19ChannelAuth } from "./ideaV19CliChannelHost.mjs";
import { readAmuxV22KimiPlanKey, readAmuxV22ZaiCodingPlanKey } from "./v22OneShotSidecar.mjs";

/**
 * Subscription quota of a non-Claude v22 sidecar's own sign-in (owner report
 * 2026-11-08: the Agent office showed only Claude's quota). Each probe is the
 * read the AMUX server's usage page and the review orchestrator already make
 * for the same account (vendor/amux .../api/usage.rs probe_codex_usage,
 * agent_quota.rs probe_copilot_usage and probe_cursor_usage;
 * tools/review-orchestrator/lib/{quota,copilot-quota,cursor-quota}.mjs):
 *
 * - Codex: `codex app-server` answers `account/rateLimits/read`.
 * - Copilot: the headless CLI answers `account.getQuota`.
 * - Cursor: the dashboard's GetCurrentPeriodUsage.
 * - Z.ai: the Coding Plan's quota/limit read, as Z.ai's own glm-plan-usage
 *   Claude Code plugin makes it (zai-org/zai-coding-plugins
 *   query-usage.mjs). The path is not in Z.ai's API reference, so any other
 *   answer is unknown.
 * - Kimi: the Kimi Code plan's `usages` read, as Moonshot's own kimi-code CLI
 *   makes it (packages/oauth/src/managed-usage.ts), on its global host.
 *
 * None sends a prompt, starts a session or spends a request. The CLI probes
 * run in the same cut-down home a v22 run gets (createAmuxV22ChannelRunHome):
 * no refresh secret, so a probe can never rotate the operator's login, and
 * no user config, MCP server or hook. Anything unexpected is null -- the
 * sidecar then answers quota_unavailable -- never a made-up number.
 */

const PROBE_TIMEOUT_MS = 10_000;
// agy 1.5.4 took 9 s from a fresh run home on the box (2026-11-11); the
// bridge waits 30 s for the sidecar (wsl_bridge.rs v22_sidecar_quota).
const ANTIGRAVITY_PROBE_TIMEOUT_MS = 20_000;
const MAX_STREAM_BYTES = 256_000;
const MAX_BODY_BYTES = 128_000;
const MAX_AUTH_BYTES = 64 * 1024;
const NAME = /^[A-Za-z0-9._:-]{1,120}$/;
const GROUP_NAME = /^[A-Za-z0-9][A-Za-z0-9 ._()-]{0,79}$/;
const plain = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const finiteAtLeastZero = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0;

export const AMUX_V22_CHANNEL_QUOTA_PROVIDERS = Object.freeze(["openai", "github-copilot", "cursor",
  "antigravity", "zai", "kimi"]);

/** The observation the bridge accepts: the most-used window decides, never
 * rounded up, and the earliest reset is when it can change. */
function channelObservation(provider, windows, observedAt) {
  if (windows.length === 0 || windows.length > 12) return null;
  const used = Math.max(...windows.map((window) => window.used));
  const remaining = Math.floor(Math.min(100, Math.max(0, 100 - used)) * 100);
  return { provider, remaining_basis_points: remaining,
    confidence_basis_points: 10_000, exhausted: remaining === 0,
    source: "provider_api", observed_at: observedAt,
    reset_at: new Date(Math.min(...windows.map((window) => window.reset))).toISOString() };
}

/**
 * Codex `account/rateLimits/read`. The account-wide bucket is `codex` in
 * rateLimitsByLimitId (older CLIs send only `rateLimits`); another bucket
 * limits one model (for example Spark) and does not bound this worker's.
 * A present window needs its usage and a future `resetsAt` (Unix seconds).
 */
export function normalizeAmuxV22CodexQuota(body, observedAt) {
  const now = Date.parse(observedAt);
  if (!Number.isFinite(now) || !plain(body)) return null;
  const byId = plain(body.rateLimitsByLimitId) ? body.rateLimitsByLimitId : null;
  const bucket = byId && Object.hasOwn(byId, "codex") ? byId.codex : body.rateLimits;
  if (!plain(bucket)) return null;
  const windows = [];
  for (const key of ["primary", "secondary"]) {
    const row = bucket[key];
    if (row === null || row === undefined) continue;
    if (!plain(row) || !finiteAtLeastZero(row.usedPercent) ||
        !Number.isSafeInteger(row.resetsAt) || row.resetsAt * 1000 <= now) return null;
    windows.push({ used: row.usedPercent, reset: row.resetsAt * 1000 });
  }
  return channelObservation("openai", windows, observedAt);
}

/**
 * Copilot `account.getQuota`, the premium-request entitlement (the same key
 * the AMUX usage page reads). Unlimited is the explicit pair the CLI sends;
 * otherwise percentage, entitlement and used count must all be present. The
 * reset is the entitlement's own `resetDate` when it is still ahead. Copilot
 * CLI 1.0.94 sends the moment of the read there instead (seen on the box
 * 2026-11-10), so a reset not ahead is the next premium-request reset,
 * which GitHub sets at 00:00 UTC on the 1st of each month.
 */
export function normalizeAmuxV22CopilotQuota(result, observedAt) {
  const now = Date.parse(observedAt);
  const row = result?.quotaSnapshots?.premium_interactions;
  if (!Number.isFinite(now) || !plain(row) || typeof row.resetDate !== "string") return null;
  let reset = Date.parse(row.resetDate);
  if (!Number.isFinite(reset)) return null;
  if (reset <= now) {
    const today = new Date(now);
    reset = Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 1);
  }
  if (row.isUnlimitedEntitlement === true && row.entitlementRequests === -1)
    return channelObservation("github-copilot", [{ used: 0, reset }], observedAt);
  if (!finiteAtLeastZero(row.remainingPercentage) || row.remainingPercentage > 100 ||
      !finiteAtLeastZero(row.entitlementRequests) || row.entitlementRequests === 0 ||
      !finiteAtLeastZero(row.usedRequests)) return null;
  const used = row.usedRequests >= row.entitlementRequests ? 100 : 100 - row.remainingPercentage;
  return channelObservation("github-copilot", [{ used, reset }], observedAt);
}

/**
 * Cursor GetCurrentPeriodUsage, the included plan only. The plan has two
 * pools: Cursor's own models (`autoPercentUsed`) and the other models
 * (`apiPercentUsed`); a full Cursor-models pool goes on in the other-models
 * pool (owner report 2026-11-10: Cursor models 100%, other models 14%, CLI
 * still served). So the less-used pool is what is left, and the plan is
 * exhausted only when both are full. `totalPercentUsed` blends the two and
 * is used only when neither is sent; with no percentage, the money left
 * against the limit. A credit-grant balance spent after the plan is not
 * counted. The reset is the billing cycle's end (epoch ms, an int64 the
 * Connect JSON encoding may send as a string).
 */
export function normalizeAmuxV22CursorQuota(body, observedAt) {
  const now = Date.parse(observedAt);
  const plan = body?.planUsage;
  if (!Number.isFinite(now) || !plain(plan)) return null;
  const end = typeof body.billingCycleEnd === "string" && /^\d{1,15}$/.test(body.billingCycleEnd)
    ? Number(body.billingCycleEnd) : body.billingCycleEnd;
  if (!Number.isSafeInteger(end) || end <= now) return null;
  const keys = ["totalPercentUsed", "autoPercentUsed", "apiPercentUsed"];
  if (keys.some((key) => plan[key] !== undefined && !finiteAtLeastZero(plan[key])) ||
      (plan.remaining !== undefined && !Number.isFinite(plan.remaining))) return null;
  const pools = ["autoPercentUsed", "apiPercentUsed"].filter((key) => plan[key] !== undefined)
    .map((key) => plan[key]);
  let used = pools.length > 0 ? Math.min(...pools)
    : plan.totalPercentUsed !== undefined ? plan.totalPercentUsed : null;
  if (used === null && Number.isFinite(plan.remaining)) {
    if (plan.remaining <= 0) used = 100;
    else if (Number.isFinite(plan.limit) && plan.limit > 0)
      used = Math.max(0, 100 * (1 - plan.remaining / plan.limit));
  }
  if (Number.isFinite(plan.remaining) && plan.remaining <= 0) used = 100;
  if (used === null) return null;
  return channelObservation("cursor", [{ used, reset: end }], observedAt);
}

/**
 * Antigravity `agy -p "/usage" --output-format json` (agy 1.5.4, measured on
 * the box 2026-11-11 and 2026-11-13: no model turn, zero tokens). The plan
 * groups models; each group has one or two buckets (weekly, five-hour) with
 * `remaining_fraction` and `reset_time`. Which group bounds the worker
 * depends on its model: "Gemini Models" holds every Gemini 4 model (Argon
 * joined it; its own group was gone by 2026-11-23) and 3.8 Flash; "Claude and
 * GPT models" holds Claude Opus and Sonnet 5.5 and GPT-OSS (box, 2026-11-28).
 * One Antigravity worker runs one model (owner decision 2026-11-20: Argon,
 * Hydrogen and Opus workers), and the quota request carries no model, so each
 * worker's sidecar names its group (TOMVERSE_AMUX_V22_ANTIGRAVITY_QUOTA_GROUP,
 * default "Gemini Models"), and that group's more-used bucket decides. A
 * named group that is missing or empty is unknown: the panel changed, and
 * another group's number would assign on the wrong limit.
 *
 * A window nobody has used yet starts at the first request, so the panel
 * sends it full with `reset_time` 1970-01-01 (box, 2026-11-28). That is a
 * full window, not an old reading; it can reset no earlier than one window
 * from now.
 */
export const AMUX_V22_ANTIGRAVITY_QUOTA_GROUP = "Gemini Models";
const ANTIGRAVITY_WINDOW_MS = Object.freeze({ weekly: 7 * 24 * 3_600_000, "5h": 5 * 3_600_000 });

export function normalizeAmuxV22AntigravityQuota(body, observedAt,
  groupName = AMUX_V22_ANTIGRAVITY_QUOTA_GROUP) {
  const now = Date.parse(observedAt);
  if (!Number.isFinite(now) || typeof groupName !== "string" || !GROUP_NAME.test(groupName) ||
      !plain(body) || body.status !== "SUCCESS" ||
      body.command?.name !== "usage" || !Array.isArray(body.command?.data?.groups)) return null;
  const group = body.command.data.groups.find((row) => plain(row) && row.name === groupName);
  if (!group || !Array.isArray(group.buckets) || group.buckets.length === 0) return null;
  const windows = [];
  for (const bucket of group.buckets) {
    const fraction = bucket?.remaining_fraction;
    let reset = typeof bucket?.reset_time === "string" ? Date.parse(bucket.reset_time) : NaN;
    if (fraction === 1 && reset === 0 && Object.hasOwn(ANTIGRAVITY_WINDOW_MS, bucket.window))
      reset = now + ANTIGRAVITY_WINDOW_MS[bucket.window];
    if (!finiteAtLeastZero(fraction) || fraction > 1 || !Number.isFinite(reset) || reset <= now)
      return null;
    windows.push({ used: 100 * (1 - fraction), reset });
  }
  return channelObservation("antigravity", windows, observedAt);
}

/**
 * Z.ai `GET /api/monitor/usage/quota/limit` (owner decision 2026-12-01). Each
 * Coding Plan window is a TOKENS_LIMIT or CREDIT_LIMIT row: `percentage` used,
 * its length as `number` times `unit` (1 day, 3 hour, 5 minute, 6 week) and
 * `nextResetTime` (epoch ms). TIME_LIMIT is the MCP tools' monthly count,
 * which no model call spends, and is left out. An unused window carries no
 * reset: it is full and can reset no earlier than one window from now. A row
 * of a kind this does not know may be a limit too, so it makes the reading
 * unknown.
 */
const ZAI_UNIT_MS = Object.freeze({ 1: 86_400_000, 3: 3_600_000, 5: 60_000, 6: 7 * 86_400_000 });

export function normalizeAmuxV22ZaiQuota(body, observedAt) {
  const now = Date.parse(observedAt);
  if (!Number.isFinite(now) || !plain(body) || body.success !== true || body.code !== 200 ||
      !Array.isArray(body.data?.limits)) return null;
  const windows = [];
  for (const row of body.data.limits) {
    if (!plain(row)) return null;
    if (row.type === "TIME_LIMIT") continue;
    if (row.type !== "TOKENS_LIMIT" && row.type !== "CREDIT_LIMIT") return null;
    if (!finiteAtLeastZero(row.percentage)) return null;
    let reset = row.nextResetTime;
    if (row.percentage === 0 && (reset === undefined || reset === null)) {
      if (!Number.isSafeInteger(row.number) || row.number < 1 || row.number > 366 ||
          !Object.hasOwn(ZAI_UNIT_MS, row.unit)) return null;
      reset = now + row.number * ZAI_UNIT_MS[row.unit];
    }
    if (!Number.isSafeInteger(reset) || reset <= now) return null;
    windows.push({ used: row.percentage, reset });
  }
  return channelObservation("zai", windows, observedAt);
}

/**
 * Kimi Code `GET /coding/v1/usages` (owner decision 2026-12-01): one ratio
 * pool per limit, with the share used (0 to 1; the client also takes a
 * numeric string) and the reset. `limit_month_code` is Kimi Code's part of
 * the monthly total, not a limit of its own, and the bought extra usage is
 * not the plan's. A pool nobody has used may carry no reset: it is full and
 * can reset no earlier than one window from now (a month is at least 28 days).
 */
const KIMI_POOL_MS = Object.freeze({ limit_5h: 5 * 3_600_000, limit_7d: 7 * 86_400_000,
  limit_month_total: 28 * 86_400_000 });

export function normalizeAmuxV22KimiQuota(body, observedAt) {
  const now = Date.parse(observedAt);
  if (!Number.isFinite(now) || !plain(body) || !plain(body.usages)) return null;
  const windows = [];
  for (const [key, length] of Object.entries(KIMI_POOL_MS)) {
    const pool = body.usages[key];
    if (pool === undefined || pool === null) continue;
    if (!plain(pool)) return null;
    const ratio = typeof pool.used_ratio === "string" && /^\d{1,4}(\.\d{1,20})?$/.test(pool.used_ratio)
      ? Number(pool.used_ratio) : pool.used_ratio;
    if (!finiteAtLeastZero(ratio)) return null;
    const unset = pool.reset_time === undefined || pool.reset_time === null || pool.reset_time === "";
    const reset = ratio === 0 && unset ? now + length
      : typeof pool.reset_time === "string" ? Date.parse(pool.reset_time) : NaN;
    if (!Number.isFinite(reset) || reset <= now) return null;
    windows.push({ used: 100 * ratio, reset });
  }
  return channelObservation("kimi", windows, observedAt);
}

const lineProtocol = {
  encode: (message) => `${JSON.stringify(message)}\n`,
  // The app-server may print non-JSON diagnostics; those lines are skipped.
  decode(buffer) {
    const messages = [];
    let rest = buffer;
    for (let at = rest.indexOf(10); at >= 0; at = rest.indexOf(10)) {
      const line = rest.subarray(0, at).toString("utf8");
      rest = rest.subarray(at + 1);
      try { messages.push(JSON.parse(line)); } catch { /* diagnostic */ }
    }
    return rest.length > MAX_BODY_BYTES ? null : { messages, rest };
  },
};

const frameProtocol = {
  encode(message) {
    const body = Buffer.from(JSON.stringify(message));
    return Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`), body]);
  },
  decode(buffer) {
    const messages = [];
    let rest = buffer;
    for (;;) {
      const at = rest.indexOf("\r\n\r\n");
      if (at === -1) return rest.length > 8_192 ? null : { messages, rest };
      const lengths = rest.subarray(0, at).toString("ascii").split("\r\n")
        .map((line) => /^Content-Length:\s*(\d+)\s*$/i.exec(line)).filter(Boolean);
      const length = lengths.length === 1 ? Number(lengths[0][1]) : NaN;
      if (!Number.isInteger(length) || length < 1 || length > MAX_BODY_BYTES) return null;
      if (rest.length < at + 4 + length) return { messages, rest };
      try { messages.push(JSON.parse(rest.subarray(at + 4, at + 4 + length).toString("utf8"))); }
      catch { return null; }
      rest = rest.subarray(at + 4 + length);
    }
  },
};

/** One bounded JSON-RPC exchange with a CLI started only for it. The whole
 * process group is killed when it answers, fails or runs out of time. */
function probeChild(spawnChild, binary, args, { env, cwd }, protocol, conversation,
  timeoutMs = PROBE_TIMEOUT_MS) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawnChild(binary, args, { stdio: ["pipe", "pipe", "ignore"], env, cwd,
        detached: true });
    } catch { resolve(null); return; }
    let settled = false;
    let total = 0;
    let buffer = Buffer.alloc(0);
    const finish = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        if (child.pid) process.kill(-child.pid, "SIGKILL"); else child.kill("SIGKILL");
      } catch { try { child.kill("SIGKILL"); } catch { /* already stopped */ } }
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    timer.unref?.();
    const send = (message) => {
      try { child.stdin.write(protocol.encode(message)); } catch { finish(null); }
    };
    child.on("error", () => finish(null));
    child.on("close", () => finish(null));
    child.stdin.on("error", () => finish(null));
    child.stdout.on("data", (chunk) => {
      total += chunk.length;
      if (settled) return;
      if (total > MAX_STREAM_BYTES) { finish(null); return; }
      const decoded = protocol.decode(Buffer.concat([buffer, chunk]));
      if (!decoded) { finish(null); return; }
      buffer = decoded.rest;
      for (const message of decoded.messages) {
        if (settled) return;
        if (plain(message)) conversation.onMessage(message, send, finish);
      }
    });
    conversation.start(send);
  });
}

const CODEX_ARGS = ["app-server", "--stdio", "--disable", "remote_control"];
const codexConversation = {
  // Codex stops on stdin EOF, so stdin stays open until the answer.
  start(send) {
    send({ jsonrpc: "2.0", id: 1, method: "initialize",
      params: { clientInfo: { name: "tomverse-v22-quota", version: "1" },
        capabilities: { experimentalApi: true } } });
    send({ jsonrpc: "2.0", method: "initialized", params: {} });
    send({ jsonrpc: "2.0", id: 2, method: "account/rateLimits/read", params: null });
  },
  onMessage(message, _send, finish) {
    if (message.id === 2) finish(message.error ? null : message.result ?? null);
  },
};

const COPILOT_ARGS = ["--headless", "--stdio", "--no-auto-update", "--disable-builtin-mcps",
  // Not `--no-remote`: Copilot CLI 1.0.107 removed it and exits 1 on it. The probe
  // sends no prompt and is killed when it answers, so remote control has nothing to reach.
  "--no-custom-instructions", "--no-remote-export",
  // The token in the environment is the only login it may use.
  "--no-auto-login", "--auth-token-env", "COPILOT_GITHUB_TOKEN",
  "--secret-env-vars", "COPILOT_GITHUB_TOKEN"];
const copilotConversation = (token) => {
  const getQuota = (send) => send({ jsonrpc: "2.0", id: 3, method: "account.getQuota",
    params: { gitHubToken: token } });
  return {
    start: (send) => send({ jsonrpc: "2.0", id: 1, method: "connect", params: {} }),
    onMessage(message, send, finish) {
      if (message.id === 1 && message.error?.code === -32601)
        send({ jsonrpc: "2.0", id: 2, method: "ping", params: {} });
      else if (message.id === 1 || message.id === 2) {
        if (message.error || !Number.isFinite(message.result?.protocolVersion)) finish(null);
        else getQuota(send);
      } else if (message.id === 3) finish(message.error ? null : message.result ?? null);
      else if (message.method !== undefined && message.id !== undefined)
        send({ jsonrpc: "2.0", id: message.id,
          error: { code: -32601, message: "Method not supported" } });
    },
  };
};

// The usage panel only; a read-only agent and deny-all session settings, so
// even a CLI that took "/usage" for a prompt could run no tool.
const ANTIGRAVITY_ARGS = ["-p", "/usage", "--output-format", "json", "--agent",
  "amux-v22-read", "--settings", JSON.stringify({ permissions: {
    deny: ["command(*)", "write_file(*)", "read_url(*)", "execute_url(*)", "mcp(*)"] } })];
const antigravityConversation = {
  start() {},
  onMessage(message, _send, finish) {
    if (message.command !== undefined || message.status !== undefined) finish(message);
  },
};

/** One bounded HTTPS read of a fixed host. No redirect is followed: any
 * status but 200 is no reading, so the token goes nowhere else. */
const usageRequest = (target, body, requestFn = httpsRequest) => new Promise((resolve, reject) => {
  const req = requestFn({ port: 443, rejectUnauthorized: true,
    signal: AbortSignal.timeout(PROBE_TIMEOUT_MS), ...target }, (response) => {
    if (response.statusCode !== 200) { response.resume(); reject(new Error("quota unavailable")); return; }
    const parts = [];
    let length = 0;
    response.on("data", (part) => {
      length += part.length;
      if (length > MAX_BODY_BYTES) req.destroy(new Error("quota response limit"));
      else parts.push(part);
    });
    response.on("error", reject);
    response.on("end", () => {
      try { resolve(JSON.parse(Buffer.concat(parts).toString("utf8"))); }
      catch { reject(new Error("quota unavailable")); }
    });
  });
  req.on("error", reject);
  req.end(body);
});
const cursorUsageRequest = (token) => usageRequest({
  hostname: "api2.cursor.sh", method: "POST",
  path: "/aiserver.v1.DashboardService/GetCurrentPeriodUsage",
  headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json",
    "Connect-Protocol-Version": "1", "Content-Length": 2 } }, "{}");
// The host is the run endpoint's (AMUX_V22_ZAI_BASE_URL): the global one.
// The key is sent bare, as Z.ai's plugin sends it.
export const amuxV22ZaiUsageRequest = (key, requestFn) => usageRequest({
  hostname: "api.z.ai", method: "GET", path: "/api/monitor/usage/quota/limit",
  headers: { Authorization: key, Accept: "application/json",
    "Accept-Language": "en-US,en" } }, undefined, requestFn);

// kimi-code's `global` region (packages/oauth/src/region.ts). Its other
// region, api.kimi.com, is mainland China, which is out of scope.
export const amuxV22KimiUsageRequest = (key, requestFn) => usageRequest({
  hostname: "api.kimi.ai", method: "GET", path: "/coding/v1/usages",
  headers: { Authorization: `Bearer ${key}`, Accept: "application/json" } }, undefined, requestFn);

/** The Cursor access token from the same cut-down copy a run gets (expiring
 * within six hours is refused, as for a run); its buffers are zeroed. */
async function cursorAccessToken(config, now, read) {
  const bytes = await read(join(config.claudeConfigDir, "cursor", "auth.json"));
  try {
    if (bytes.length > MAX_AUTH_BYTES) return null;
    const { copy } = inspectAmuxV19ChannelAuth("cursor", bytes, now);
    try {
      const token = JSON.parse(copy.toString("utf8")).accessToken;
      return typeof token === "string" && token.length >= 16 && token.length <= 8192 &&
        !/[\r\n]/.test(token) ? token : null;
    } finally { copy.fill(0); }
  } finally { bytes.fill(0); }
}

/**
 * The quota of this sidecar's own provider sign-in, or null. `options` lets
 * tests replace the clock, the run home, the CLI spawn and the HTTPS read.
 */
export async function probeAmuxV22ChannelQuota(provider, config, options = {}) {
  const clock = options.now ?? Date.now;
  let home = null;
  try {
    if (!AMUX_V22_CHANNEL_QUOTA_PROVIDERS.includes(provider) || !NAME.test(config?.worker) ||
        ![config.binaryPath, config.claudeConfigDir, config.homePath].every((path) =>
          typeof path === "string" && isAbsolute(path))) return null;
    if (provider === "cursor") {
      const token = await cursorAccessToken(config, clock(), options.readFile ?? readFile);
      if (!token) return null;
      const body = await (options.request ?? cursorUsageRequest)(token);
      return normalizeAmuxV22CursorQuota(body, new Date(clock()).toISOString());
    }
    if (provider === "zai") {
      // The run's own key file check; no CLI starts for this read.
      const key = await (options.readZaiKey ?? readAmuxV22ZaiCodingPlanKey)(config);
      if (!key) return null;
      const body = await (options.request ?? amuxV22ZaiUsageRequest)(key);
      return normalizeAmuxV22ZaiQuota(body, new Date(clock()).toISOString());
    }
    if (provider === "kimi") {
      const key = await (options.readKimiKey ?? readAmuxV22KimiPlanKey)(config);
      if (!key) return null;
      const body = await (options.request ?? amuxV22KimiUsageRequest)(key);
      return normalizeAmuxV22KimiQuota(body, new Date(clock()).toISOString());
    }
    home = await (options.createRunHome ?? createAmuxV22ChannelRunHome)(provider, config,
      { now: clock(), ...(provider === "antigravity" ? { role: "review" } : {}) });
    const env = amuxV22ChannelEnv(provider, home.config, { copilotToken: home.copilotToken });
    const spawnChild = options.spawn ?? spawn;
    const where = { env, cwd: home.config.homePath };
    if (provider === "openai") {
      const result = await probeChild(spawnChild, config.binaryPath, CODEX_ARGS, where,
        lineProtocol, codexConversation);
      return normalizeAmuxV22CodexQuota(result, new Date(clock()).toISOString());
    }
    if (provider === "antigravity") {
      const result = await probeChild(spawnChild, config.binaryPath, ANTIGRAVITY_ARGS, where,
        lineProtocol, antigravityConversation, ANTIGRAVITY_PROBE_TIMEOUT_MS);
      return normalizeAmuxV22AntigravityQuota(result, new Date(clock()).toISOString(),
        config.quotaGroup ?? AMUX_V22_ANTIGRAVITY_QUOTA_GROUP);
    }
    if (!home.copilotToken) return null;
    const result = await probeChild(spawnChild, config.binaryPath, COPILOT_ARGS, where,
      frameProtocol, copilotConversation(home.copilotToken));
    return normalizeAmuxV22CopilotQuota(result, new Date(clock()).toISOString());
  } catch { return null; }
  finally { await home?.cleanup?.().catch(() => {}); }
}
