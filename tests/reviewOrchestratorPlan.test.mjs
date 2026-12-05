// Coding-plan reviewers (owner decision 2026-12-05): Z.ai's GLM Coding Plan
// and the Kimi Code plan, run as Claude Code with the plan's own key. Nothing
// here calls a vendor.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { PassThrough } from "node:stream";
import { validateConfig } from "../tools/review-orchestrator/lib/config.mjs";
import { REVIEW_PLANS, kimiQuotaFromUsage, planQuota, planReviewerEnv, planUsageRequest, readPlanKey,
  zaiQuotaFromUsage } from "../tools/review-orchestrator/lib/plan.mjs";
import { Orchestrator } from "../tools/review-orchestrator/lib/service.mjs";
import { Store } from "../tools/review-orchestrator/lib/store.mjs";

const KEY = `synthetic-plan-key-${"f".repeat(20)}`;
const posix = process.platform !== "win32";
const base = { stateDir: "/x", repos: { demo: { url: "u", mirror: "m" } } };
const plan = (overrides = {}) => ({ id: "zai", vendor: "zai", plan: "zai", planKeyFile: "/k/zai.key",
  quotaProbe: "plan", model: "glm-5.3", enabled: true, command: "/opt/claude", args: [], ...overrides });

test("a plan reviewer is configured by its plan: vendor, key file, quota and model", () => {
  assert.ok(validateConfig({ ...base, providers: [plan(), plan({ id: "kimi", vendor: "moonshot", plan: "kimi",
    planKeyFile: "/k/kimi.key", model: "k3.1-pro" })] }));
  for (const [change, error] of [
    [{ plan: "qwen" }, /plan is zai or kimi/],
    [{ vendor: "anthropic" }, /vendor is zai/],
    [{ plan: "kimi" }, /vendor is moonshot/],
    [{ planKeyFile: "keys/zai.key" }, /planKeyFile/],
    [{ planKeyFile: "/k/../zai.key" }, /planKeyFile/],
    [{ quotaProbe: "amux" }, /quotaProbe plan/],
    [{ model: undefined }, /names its model/],
    [{ passEnv: ["ANTHROPIC_API_KEY"] }, /no extra environment/],
    [{ io: "antigravity-stream-json" }, /no extra environment/],
  ]) assert.throws(() => validateConfig({ ...base, providers: [plan(change)] }), error, JSON.stringify(change));
  // quotaProbe plan without a plan is refused too.
  assert.throws(() => validateConfig({ ...base, providers: [{ id: "c", vendor: "anthropic", enabled: true,
    command: "c", args: [], quotaProbe: "plan" }] }), /plan is zai or kimi/);
  // The endpoints are the global ones.
  assert.ok(!JSON.stringify(Object.values(REVIEW_PLANS).map((p) => [p.baseUrl, p.usage.hostname]))
    .match(/bigmodel\.cn|kimi\.com/));
});

test("the key is a private regular file of this account, never a link", { skip: !posix }, () => {
  const dir = mkdtempSync(join(tmpdir(), "review-plan-key-"));
  try {
    const file = join(dir, "zai.key");
    writeFileSync(file, `${KEY}\n`, { mode: 0o600 });
    assert.equal(readPlanKey(file), KEY);
    chmodSync(file, 0o640);
    assert.equal(readPlanKey(file), null);
    chmodSync(file, 0o600);
    assert.equal(readPlanKey(file, { uid: process.getuid() + 1 }), null);
    symlinkSync(file, join(dir, "link.key"));
    assert.equal(readPlanKey(join(dir, "link.key")), null);
    writeFileSync(join(dir, "bad.key"), "not a key", { mode: 0o600 });
    assert.equal(readPlanKey(join(dir, "bad.key")), null);
    assert.equal(readPlanKey(join(dir, "missing.key")), null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("the reviewer's environment is the plan's endpoint, key and model, with a fresh profile", () => {
  const dir = mkdtempSync(join(tmpdir(), "review-plan-env-"));
  try {
    const profile = join(dir, "plan-profiles", "job-0");
    const source = { PATH: "/usr/bin", HOME: "/home/review", ANTHROPIC_API_KEY: "leak", CLAUDE_CONFIG_DIR: "/home/review/.claude" };
    const env = planReviewerEnv(plan({ plan: "kimi", vendor: "moonshot", model: "k3.1-pro" }), profile,
      { source, readKey: () => KEY });
    assert.equal(env.ANTHROPIC_BASE_URL, "https://api.kimi.ai/coding/");
    assert.equal(env.ANTHROPIC_API_KEY, KEY);
    assert.equal(env.CLAUDE_CONFIG_DIR, profile);
    assert.ok(existsSync(profile));
    for (const name of ["ANTHROPIC_MODEL", "ANTHROPIC_DEFAULT_FABLE_MODEL", "ANTHROPIC_DEFAULT_OPUS_MODEL",
      "ANTHROPIC_DEFAULT_SONNET_MODEL", "ANTHROPIC_DEFAULT_HAIKU_MODEL", "CLAUDE_CODE_SUBAGENT_MODEL"])
      assert.equal(env[name], "k3.1-pro", name);
    assert.equal(env.CLAUDE_CODE_MAX_CONTEXT_TOKENS, "262144");
    const zai = planReviewerEnv(plan(), join(dir, "p2"), { source, readKey: () => KEY });
    assert.equal(zai.ANTHROPIC_AUTH_TOKEN, KEY);
    assert.equal(zai.ANTHROPIC_API_KEY, undefined);
    assert.equal(zai.ANTHROPIC_BASE_URL, "https://api.z.ai/api/anthropic");
    assert.equal(planReviewerEnv(plan(), join(dir, "p3"), { source, readKey: () => null }), null);
    assert.equal(planReviewerEnv(plan({ model: "glm 5" }), join(dir, "p4"), { source, readKey: () => KEY }), null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("each plan's quota is its most-used window; any other shape is unknown", () => {
  const zai = (...limits) => ({ code: 200, success: true, data: { limits } });
  assert.deepEqual(zaiQuotaFromUsage(zai({ type: "TOKENS_LIMIT", percentage: 12 },
    { type: "CREDIT_LIMIT", percentage: 40 }, { type: "TIME_LIMIT", percentage: 99 })),
  { state: "available", remainingPercent: 60 });
  assert.deepEqual(zaiQuotaFromUsage(zai({ type: "TOKENS_LIMIT", percentage: 100 })),
    { state: "exhausted", remainingPercent: 0 });
  for (const bad of [null, {}, { ...zai(), success: false }, zai(), zai({ type: "TIME_LIMIT", percentage: 1 }),
    zai({ type: "OTHER", percentage: 1 }), zai({ type: "TOKENS_LIMIT", percentage: "12" })])
    assert.deepEqual(zaiQuotaFromUsage(bad), { state: "unknown" }, JSON.stringify(bad));
  assert.deepEqual(kimiQuotaFromUsage({ usages: { limit_5h: { used_ratio: 0.1 }, limit_7d: { used_ratio: "0.4" },
    limit_month_code: { used_ratio: 0.99 } } }), { state: "available", remainingPercent: 60 });
  assert.deepEqual(kimiQuotaFromUsage({ usages: { limit_month_total: { used_ratio: 1.2 } } }),
    { state: "exhausted", remainingPercent: 0 });
  for (const bad of [null, { usages: [] }, { usages: {} }, { usages: { limit_7d: "x" } },
    { usages: { limit_7d: { used_ratio: -1 } } }, { usages: { limit_7d: { used_ratio: "0x1" } } }])
    assert.deepEqual(kimiQuotaFromUsage(bad), { state: "unknown" }, JSON.stringify(bad));
});

test("the quota read sends the key only to the plan's own host, and any failure is unknown", async () => {
  const calls = [];
  const requestFn = (status, text) => (target, onResponse) => {
    calls.push(target);
    const req = new EventEmitter();
    req.end = () => { const r = new PassThrough(); r.statusCode = status; onResponse(r); r.end(text); };
    return req;
  };
  assert.deepEqual(await planUsageRequest("zai", KEY, requestFn(200, "{\"a\":1}")), { a: 1 });
  assert.deepEqual([calls[0].hostname, calls[0].path, calls[0].method, calls[0].rejectUnauthorized,
    calls[0].headers.Authorization], ["api.z.ai", "/api/monitor/usage/quota/limit", "GET", true, KEY]);
  await planUsageRequest("kimi", KEY, requestFn(200, "{}"));
  assert.deepEqual([calls[1].hostname, calls[1].path, calls[1].headers.Authorization],
    ["api.kimi.ai", "/coding/v1/usages", `Bearer ${KEY}`]);
  for (const status of [301, 401, 500]) await assert.rejects(planUsageRequest("zai", KEY, requestFn(status, "{}")));
  const provider = plan();
  assert.deepEqual(await planQuota(provider, { readKey: () => KEY,
    request: async () => ({ code: 200, success: true, data: { limits: [{ type: "TOKENS_LIMIT", percentage: 25 }] } }) }),
  { state: "available", remainingPercent: 75 });
  assert.deepEqual(await planQuota(provider, { readKey: () => null, request: async () => assert.fail() }),
    { state: "unknown" });
  assert.deepEqual(await planQuota(provider, { readKey: () => KEY, request: async () => { throw new Error("x"); } }),
    { state: "unknown" });
});

const TOOL = resolve("tools/review-orchestrator");
const CLIENT = join(TOOL, "client/review.mjs");
const SERVER = join(TOOL, "bin/review-orchestrator.mjs");
const FAKE = resolve("tests/fixtures/review-orchestrator/fake-reviewer.mjs");
const run = (cmd, args, opts = {}) => {
  const result = spawnSync(cmd, args, { encoding: "utf8", ...opts });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
};
const git = (cwd, ...args) => {
  const result = run("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { cwd });
  assert.equal(result.code, 0, result.stderr);
};

test("a plan review runs with its key in its environment only, and a missing key closes the slot", { skip: !posix }, async () => {
  const root = mkdtempSync(join(tmpdir(), "review-orch-plan-"));
  try {
    const origin = join(root, "origin");
    mkdirSync(origin);
    git(origin, "init", "-q", "-b", "develop");
    writeFileSync(join(origin, "a.txt"), "one\n");
    git(origin, "add", ".");
    git(origin, "commit", "-q", "-m", "base");
    const work = join(root, "work");
    git(root, "clone", "-q", origin, work);
    const keyFile = join(root, "zai.key");
    writeFileSync(keyFile, `${KEY}\n`, { mode: 0o600 });
    const raw = { stateDir: join(root, "state"), pollMs: 50, waitMaxSeconds: 1,
      repos: { demo: { url: origin, mirror: join(root, "state", "mirrors", "demo.git") } },
      providers: [plan({ planKeyFile: keyFile, command: process.execPath, args: [FAKE, "planenv", "--model", "{model}"] })] };
    const configPath = join(root, "config.json");
    writeFileSync(configPath, JSON.stringify(raw));
    const env = { ...process.env, REVIEW_ORCH_CONFIG: configPath, REVIEW_ORCH_LOCAL_BIN: SERVER };
    const client = (...args) => run(process.execPath, [CLIENT, ...args], { cwd: work, env });
    writeFileSync(join(work, "a.txt"), "two\n");
    git(work, "add", ".");
    git(work, "commit", "-q", "-m", "change");
    const config = validateConfig(raw);
    const available = { zai: { state: "available" } };

    const { jobId } = JSON.parse(client("submit", "--author", "claude", "--repo", "demo").stdout);
    const orchestrator = new Orchestrator(config);
    orchestrator.tick(available);
    await orchestrator.idle();
    const slot = new Store(config.stateDir).readSlot(jobId, 0);
    assert.equal(slot.verdict, "accept", JSON.stringify(slot));
    const keyHash = createHash("sha256").update(KEY).digest("hex").slice(0, 12);
    assert.equal(slot.findings[0].summary, `base=https://api.z.ai/api/anthropic key=${keyHash} model=glm-5.3 ` +
      `profile=${join(config.stateDir, "plan-profiles", `${jobId}-0`)} argv=false`);
    // The run's profile is gone once the slot closed.
    assert.deepEqual(readdirSync(join(config.stateDir, "plan-profiles")), []);

    // No key: the review never starts, and the slot goes back to the queue
    // for another vendor (a reviewer's failure, not an answer).
    rmSync(keyFile);
    const second = JSON.parse(client("submit", "--author", "claude", "--repo", "demo").stdout).jobId;
    const again = new Orchestrator(config);
    again.tick(available);
    await again.idle();
    const refused = new Store(config.stateDir).readSlot(second, 0);
    assert.equal(refused.status, "queued", JSON.stringify(refused));
    assert.equal(refused.attempts, 1, JSON.stringify(refused));
    assert.equal(refused.verdict, undefined, JSON.stringify(refused));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
