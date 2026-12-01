import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import test from "node:test";

import { normalizeAmuxV22AntigravityQuota, normalizeAmuxV22CodexQuota,
  normalizeAmuxV22CopilotQuota, normalizeAmuxV22CursorQuota, normalizeAmuxV22KimiQuota,
  normalizeAmuxV22ZaiQuota, amuxV22KimiUsageRequest,
  amuxV22ZaiUsageRequest, probeAmuxV22ChannelQuota } from
  "../lib/amux/v22ChannelQuota.mjs";
import { AMUX_V22_PLAN_PROVIDERS, createAmuxV22SidecarHandler, readAmuxV22PlanKey } from "../lib/amux/v22OneShotSidecar.mjs";

const at = "2026-11-08T00:00:00.000Z";
const now = Date.parse(at);
const inSeconds = (hours) => Math.floor(now / 1000) + hours * 3600;
const config = { worker: "codex-chore", binaryPath: "/usr/local/bin/cli",
  worktreePath: "/srv/tomverse/worktrees/codex-chore", homePath: "/home/review/codex-chore",
  claudeConfigDir: "/home/review/.amux-cli-profiles/codex" };

const fields = ["provider", "remaining_basis_points", "confidence_basis_points", "exhausted",
  "source", "observed_at", "reset_at"];
function assertObservation(value, provider, remaining, resetAt) {
  assert.deepEqual(Object.keys(value).sort(), [...fields].sort());
  assert.equal(value.provider, provider);
  assert.equal(value.remaining_basis_points, remaining);
  assert.equal(value.exhausted, remaining === 0);
  assert.equal(value.confidence_basis_points, 10_000);
  assert.equal(value.source, "provider_api");
  assert.equal(value.observed_at, at);
  assert.equal(value.reset_at, resetAt);
}

test("Codex quota reads the account-wide bucket's windows, never a model bucket", () => {
  const body = { rateLimits: { planType: "pro" }, rateLimitsByLimitId: {
    codex: { primary: { usedPercent: 45.5, windowDurationMins: 300, resetsAt: inSeconds(3) },
      secondary: { usedPercent: 61, windowDurationMins: 10080, resetsAt: inSeconds(90) } },
    codex_bengalfox: { primary: { usedPercent: 100, resetsAt: inSeconds(1) } } } };
  assertObservation(normalizeAmuxV22CodexQuota(body, at), "openai", 3900,
    new Date(inSeconds(3) * 1000).toISOString());
  // An older CLI sends only the legacy snapshot.
  assertObservation(normalizeAmuxV22CodexQuota({ rateLimits: {
    primary: { usedPercent: 100, resetsAt: inSeconds(2) }, secondary: null } }, at),
  "openai", 0, new Date(inSeconds(2) * 1000).toISOString());
  for (const bad of [null, [], {}, { rateLimits: { planType: "pro" } },
    { rateLimits: { primary: { usedPercent: 10 } } },
    { rateLimits: { primary: { usedPercent: 10, resetsAt: inSeconds(-1) } } },
    { rateLimits: { primary: { usedPercent: -1, resetsAt: inSeconds(1) } } },
    { rateLimits: { primary: { usedPercent: "10", resetsAt: inSeconds(1) } } },
    { rateLimits: { primary: { usedPercent: 10, resetsAt: String(inSeconds(1)) } } }])
    assert.equal(normalizeAmuxV22CodexQuota(bad, at), null, JSON.stringify(bad));
  assert.equal(normalizeAmuxV22CodexQuota(body, "not a time"), null);
});

test("Copilot quota is the premium entitlement with its own reset", () => {
  const resetDate = "2026-12-01T00:00:00Z";
  const reset = new Date(resetDate).toISOString();
  const row = { remainingPercentage: 25.555, entitlementRequests: 300, usedRequests: 224,
    resetDate };
  assertObservation(normalizeAmuxV22CopilotQuota({ quotaSnapshots: { premium_interactions: row } }, at),
    "github-copilot", 2555, reset);
  assertObservation(normalizeAmuxV22CopilotQuota({ quotaSnapshots: { premium_interactions:
    { ...row, usedRequests: 300, remainingPercentage: 3 } } }, at), "github-copilot", 0, reset);
  assertObservation(normalizeAmuxV22CopilotQuota({ quotaSnapshots: { premium_interactions:
    { isUnlimitedEntitlement: true, entitlementRequests: -1, resetDate } } }, at),
  "github-copilot", 10_000, reset);
  // Copilot CLI 1.0.94 sends the read's own moment as resetDate: the next
  // monthly reset (1st, 00:00 UTC) stands in for one that is not ahead.
  for (const stale of ["2026-11-07T16:00:00-08:00", "2026-11-01T00:00:00Z", at])
    assertObservation(normalizeAmuxV22CopilotQuota({ quotaSnapshots: { premium_interactions:
      { ...row, resetDate: stale } } }, at), "github-copilot", 2555, "2026-12-01T00:00:00.000Z");
  assert.equal(normalizeAmuxV22CopilotQuota({ quotaSnapshots: { premium_interactions:
    { ...row, resetDate: "2026-12-31T23:00:00Z" } } }, "2026-12-31T23:30:00.000Z").reset_at,
  "2027-01-01T00:00:00.000Z");
  for (const bad of [{ ...row, resetDate: undefined }, { ...row, resetDate: "not a date" },
    { ...row, remainingPercentage: 101 }, { ...row, entitlementRequests: 0 },
    { ...row, usedRequests: undefined }, { isUnlimitedEntitlement: true, resetDate }])
    assert.equal(normalizeAmuxV22CopilotQuota({ quotaSnapshots: { premium_interactions: bad } }, at),
      null, JSON.stringify(bad));
  assert.equal(normalizeAmuxV22CopilotQuota({ quotaSnapshots: { chat: row } }, at), null);
});

test("Cursor quota is the less-used plan pool, exhausted only when both are full", () => {
  const end = String(now + 10 * 86_400_000);
  const reset = new Date(Number(end)).toISOString();
  assertObservation(normalizeAmuxV22CursorQuota({ billingCycleEnd: end,
    planUsage: { totalPercentUsed: 30, autoPercentUsed: 12.5, apiPercentUsed: 41 } }, at),
  "cursor", 8750, reset);
  // The 2026-11-10 account: Cursor models full, other models 14% used -> still served.
  assertObservation(normalizeAmuxV22CursorQuota({ billingCycleEnd: end, planUsage: { limit: 2000,
    autoPercentUsed: 100, apiPercentUsed: 13.91111111111111, totalPercentUsed: 96.01481481481483 } }, at),
  "cursor", 8608, reset);
  assertObservation(normalizeAmuxV22CursorQuota({ billingCycleEnd: end,
    planUsage: { autoPercentUsed: 100, apiPercentUsed: 100, totalPercentUsed: 100 } }, at),
  "cursor", 0, reset);
  assertObservation(normalizeAmuxV22CursorQuota({ billingCycleEnd: end,
    planUsage: { totalPercentUsed: 41 } }, at), "cursor", 5900, reset);
  assertObservation(normalizeAmuxV22CursorQuota({ billingCycleEnd: Number(end),
    planUsage: { remaining: 500, limit: 2000 } }, at), "cursor", 2500, reset);
  assertObservation(normalizeAmuxV22CursorQuota({ billingCycleEnd: end, creditGrantsBalance:
    { creditBalanceCents: "1250" }, planUsage: { totalPercentUsed: 20, remaining: 0 } }, at),
  "cursor", 0, reset);
  for (const bad of [{ planUsage: { totalPercentUsed: 30 } },
    { billingCycleEnd: String(now - 1), planUsage: { totalPercentUsed: 30 } },
    { billingCycleEnd: end, planUsage: { totalPercentUsed: -1 } },
    { billingCycleEnd: end, planUsage: { remaining: 500 } },
    { billingCycleEnd: end, planUsage: {} },
    { billingCycleEnd: "1e15", planUsage: { totalPercentUsed: 1 } }])
    assert.equal(normalizeAmuxV22CursorQuota(bad, at), null, JSON.stringify(bad));
});

/** `agy -p "/usage" --output-format json` as agy 1.5.4 printed it on the box
 * (2026-11-11), with the clock moved to this test's. */
const agyUsage = (gemini = [0.75, 0.9]) => ({ conversation_id: "", status: "SUCCESS",
  response: "Gemini Models\tWeekly Limit Remaining\t75%\n", duration_seconds: 0, num_turns: 0,
  usage: { input_tokens: 0, output_tokens: 0, total_tokens: 0 },
  command: { name: "usage", data: { groups: [
    { name: "Gemini Models", buckets: [
      { id: "gemini-weekly", window: "weekly", remaining_fraction: gemini[0],
        reset_time: "2026-11-14T09:42:37Z" },
      { id: "gemini-5h", window: "5h", remaining_fraction: gemini[1],
        reset_time: "2026-11-08T03:00:00Z" }] },
    { name: "Claude and GPT models", buckets: [
      { id: "3p-weekly", window: "weekly", remaining_fraction: 0.01, reset_time: "2026-11-14T08:03:00Z" }] },
    { name: "Gemini 4 Argon", buckets: [
      { id: "gemini-argon-wtu-weekly", window: "weekly", remaining_fraction: 0,
        reset_time: "2026-11-14T09:42:27Z" }] }] } } });

test("Antigravity quota is the named group's more-used bucket, other groups aside", () => {
  const read = (body, group = "Gemini Models") => normalizeAmuxV22AntigravityQuota(body, at, group);
  assertObservation(read(agyUsage()), "antigravity", 7500, "2026-11-08T03:00:00.000Z");
  // Measured shape: a 5-hour bucket at 1 and a weekly one just below it.
  assert.equal(read(agyUsage([0.9998478293418884, 1])).remaining_basis_points, 9998);
  assertObservation(read(agyUsage([0.4, 0])), "antigravity", 0, "2026-11-08T03:00:00.000Z");
  // The default group is "Gemini Models", where Argon now sits (2026-11-28).
  assertObservation(normalizeAmuxV22AntigravityQuota(agyUsage(), at), "antigravity", 7500,
    "2026-11-08T03:00:00.000Z");
  // A group the panel does not have, or a name that is not one, is unknown.
  for (const group of ["Gemini 5 Argon", "", " Gemini Models", null, 7])
    assert.equal(read(agyUsage(), group), null, String(group));
  const without = (mutate) => { const body = agyUsage(); mutate(body); return body; };
  for (const bad of [null, {}, without((b) => { b.status = "ERROR"; }),
    without((b) => { b.command.name = "status"; }),
    without((b) => { b.command.data.groups.shift(); }),
    without((b) => { b.command.data.groups[0].buckets = []; }),
    without((b) => { b.command.data.groups[0].buckets[0].remaining_fraction = 1.2; }),
    without((b) => { b.command.data.groups[0].buckets[0].remaining_fraction = "0.5"; }),
    without((b) => { b.command.data.groups[0].buckets[1].reset_time = at; }),
    without((b) => { b.command.data.groups[0].buckets[1].reset_time = "soon"; })])
    assert.equal(read(bad), null, JSON.stringify(bad)?.slice(0, 80));
});

/** agy 1.5.4 `/usage` as measured on the box 2026-11-13 (Claude and GPT
 * group trimmed to one bucket). Gemini 4 Argon is its own group, apart from
 * "Gemini Models" (Flash, Pro), with a weekly bucket only. */
const measuredAgyUsage = () => ({ conversation_id: "", status: "SUCCESS", duration_seconds: 0,
  num_turns: 0, usage: { input_tokens: 0, output_tokens: 0, total_tokens: 0 },
  command: { name: "usage", data: { groups: [
    { name: "Gemini Models", description: "Models within this group: Gemini Flash, Gemini Pro",
      buckets: [
        { id: "gemini-weekly", window: "weekly", remaining_fraction: 0.9998,
          reset_time: "2026-11-17T09:42:37Z" },
        { id: "gemini-5h", window: "5h", remaining_fraction: 1,
          reset_time: "2026-11-13T06:41:39Z" }] },
    { name: "Claude and GPT models", buckets: [
      { id: "3p-weekly", window: "weekly", remaining_fraction: 0.5,
        reset_time: "2026-11-17T08:03:00Z" }] },
    { name: "Gemini 4 Argon", buckets: [
      { id: "gemini-argon-wtu-weekly", window: "weekly", remaining_fraction: 0.97,
        reset_time: "2026-11-17T09:42:27Z" }] }] } } });

test("the measured 2026-11-13 panel gives a worker named on Argon's old group that weekly bucket", () => {
  const measuredAt = "2026-11-13T02:00:00.000Z";
  const argon = normalizeAmuxV22AntigravityQuota(measuredAgyUsage(), measuredAt, "Gemini 4 Argon");
  assert.equal(argon.remaining_basis_points, 9700);
  assert.equal(argon.reset_at, "2026-11-17T09:42:27.000Z");
  assert.equal(argon.exhausted, false);
  // Before the fix the worker read the Flash/Pro group: 99.98% and its 5-hour reset.
  const flashPro = normalizeAmuxV22AntigravityQuota(measuredAgyUsage(), measuredAt, "Gemini Models");
  assert.equal(flashPro.remaining_basis_points, 9998);
  assert.equal(flashPro.reset_at, "2026-11-13T06:41:39.000Z");
  // A named group missing from a later panel is unknown, never another group's number.
  const withoutArgon = measuredAgyUsage();
  withoutArgon.command.data.groups.pop();
  assert.equal(normalizeAmuxV22AntigravityQuota(withoutArgon, measuredAt, "Gemini 4 Argon"), null);
});

/** agy 1.5.4 `/usage` on the box 2026-11-28: Argon's own group is gone (it is
 * listed in "Gemini Models"), and a window nobody has used yet comes full with
 * reset_time 1970-01-01. */
const agyUsage20261128 = () => ({ conversation_id: "", status: "SUCCESS",
  command: { name: "usage", data: { groups: [
    { name: "Gemini Models", description: "Models within this group: Gemini 4 Neon, Gemini 4 Carbon, " +
      "Gemini 4 Argon, Gemini 4 Hydrogen, Orchestrator (Neon), Orchestrator (Carbon), " +
      "Orchestrator (Argon), Gemini 3.8 Flash", buckets: [
      { id: "gemini-weekly", window: "weekly", remaining_fraction: 0.9994462132453918,
        reset_time: "2026-12-05T03:58:17Z" },
      { id: "gemini-5h", window: "5h", remaining_fraction: 0.99, reset_time: "2026-11-28T08:58:17Z" }] },
    { name: "Claude and GPT models", buckets: [
      { id: "3p-weekly", window: "weekly", remaining_fraction: 1, reset_time: "1970-01-01T00:00:00Z" },
      { id: "3p-5h", window: "5h", remaining_fraction: 1, reset_time: "1970-01-01T00:00:00Z" }] }] } } });

test("the measured 2026-11-28 panel: Argon reads Gemini Models, an unused window is full", () => {
  const measuredAt = "2026-11-28T03:59:00.000Z";
  // The Argon worker names no group, so it takes the default, Gemini Models.
  const argon = normalizeAmuxV22AntigravityQuota(agyUsage20261128(), measuredAt);
  assert.equal(argon.remaining_basis_points, 9900);
  assert.equal(argon.reset_at, "2026-11-28T08:58:17.000Z");
  assert.equal(normalizeAmuxV22AntigravityQuota(agyUsage20261128(), measuredAt, "Gemini 4 Argon"), null);
  // Unused Claude and GPT windows: full, resetting no earlier than one 5-hour window away.
  const opus = normalizeAmuxV22AntigravityQuota(agyUsage20261128(), measuredAt, "Claude and GPT models");
  assert.equal(opus.remaining_basis_points, 10_000);
  assert.equal(opus.exhausted, false);
  assert.equal(opus.reset_at, "2026-11-28T08:59:00.000Z");
  // The epoch is only "unused" for a full bucket of a known window.
  const mutate = (change) => { const body = agyUsage20261128(); change(body.command.data.groups[1].buckets[0]); return body; };
  for (const bad of [mutate((b) => { b.remaining_fraction = 0.5; }), mutate((b) => { b.window = "daily"; }),
    mutate((b) => { b.reset_time = "1970-01-01T00:00:01Z"; })])
    assert.equal(normalizeAmuxV22AntigravityQuota(bad, measuredAt, "Claude and GPT models"), null,
      JSON.stringify(bad.command.data.groups[1].buckets[0]));
});

/** A fake CLI: records what it was started with and answers each written
 * request through `answer`, which returns the frames to print. */
function fakeCli(answer, decode) {
  const started = [];
  let killed = 0;
  const spawnChild = (binary, args, options) => {
    const child = new EventEmitter();
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    child.kill = () => { killed += 1; setImmediate(() => child.emit("close", null)); };
    started.push({ binary, args, options });
    let pending = "";
    child.stdin.on("data", (chunk) => {
      pending += chunk.toString("utf8");
      const { messages, rest } = decode(pending);
      pending = rest;
      for (const message of messages)
        for (const reply of answer(message)) child.stdout.write(reply);
    });
    return child;
  };
  return { spawnChild, started, killed: () => killed };
}
const lineDecode = (text) => {
  const lines = text.split("\n");
  return { rest: lines.pop(), messages: lines.filter(Boolean).map((line) => JSON.parse(line)) };
};
const frameDecode = (text) => {
  const messages = [];
  for (;;) {
    const match = /^Content-Length: (\d+)\r\n\r\n/.exec(text);
    if (!match || text.length < match[0].length + Number(match[1])) return { messages, rest: text };
    messages.push(JSON.parse(text.slice(match[0].length, match[0].length + Number(match[1]))));
    text = text.slice(match[0].length + Number(match[1]));
  }
};
const frame = (message) => {
  const body = JSON.stringify(message);
  return `Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`;
};
const runHome = (copilotToken = null) => {
  const homes = [];
  return { homes, create: async (provider, given, { now: clock }) => {
    assert.equal(given, config); assert.equal(clock, now);
    const home = { provider, cleaned: false, copilotToken,
      config: { ...given, homePath: "/home/review/codex-chore/run-x",
        claudeConfigDir: provider === "openai" ? "/home/review/codex-chore/run-x/codex" :
          "/home/review/codex-chore/run-x/.config" } };
    home.cleanup = async () => { home.cleaned = true; };
    homes.push(home);
    return home;
  } };
};

test("Codex probe asks app-server only for rate limits, inside the cut-down run home", async () => {
  const methods = [];
  const cli = fakeCli((message) => {
    methods.push(message.method);
    if (message.id === 1) return ["codex diagnostic line\n", `${JSON.stringify({ id: 1, result: {} })}\n`];
    if (message.id === 2) return [`${JSON.stringify({ id: 2, result: { rateLimits: {
      primary: { usedPercent: 20, resetsAt: inSeconds(4) } } } })}\n`];
    return [];
  }, lineDecode);
  const home = runHome();
  const result = await probeAmuxV22ChannelQuota("openai", config,
    { now: () => now, spawn: cli.spawnChild, createRunHome: home.create });
  assertObservation(result, "openai", 8000, new Date(inSeconds(4) * 1000).toISOString());
  assert.deepEqual(methods, ["initialize", "initialized", "account/rateLimits/read"]);
  assert.equal(cli.started.length, 1);
  const [{ binary, args, options }] = cli.started;
  assert.equal(binary, config.binaryPath);
  assert.deepEqual(args, ["app-server", "--stdio", "--disable", "remote_control"]);
  assert.equal(options.cwd, "/home/review/codex-chore/run-x");
  assert.deepEqual(options.env, { HOME: "/home/review/codex-chore/run-x", PATH: "/usr/bin:/bin",
    LANG: "C.UTF-8", CODEX_HOME: "/home/review/codex-chore/run-x/codex" });
  assert.equal(cli.killed(), 1);
  assert.equal(home.homes[0].cleaned, true);
});

test("Copilot probe uses only the run's token and the connect/getQuota exchange", async () => {
  const token = "ghu_" + "a".repeat(36);
  const methods = [];
  const cli = fakeCli((message) => {
    methods.push(message.method);
    if (message.id === 1) return [frame({ jsonrpc: "2.0", id: 9, method: "session.event", params: {} }),
      frame({ jsonrpc: "2.0", id: 1, error: { code: -32601 } })];
    if (message.id === 2) return [frame({ jsonrpc: "2.0", id: 2, result: { protocolVersion: 3 } })];
    if (message.id === 3) {
      assert.deepEqual(message.params, { gitHubToken: token });
      return [frame({ jsonrpc: "2.0", id: 3, result: { quotaSnapshots: { premium_interactions: {
        remainingPercentage: 60, entitlementRequests: 300, usedRequests: 120,
        resetDate: "2026-12-01T00:00:00Z" } } } })];
    }
    return [];
  }, frameDecode);
  const home = runHome(token);
  const result = await probeAmuxV22ChannelQuota("github-copilot", config,
    { now: () => now, spawn: cli.spawnChild, createRunHome: home.create });
  assertObservation(result, "github-copilot", 6000, "2026-12-01T00:00:00.000Z");
  assert.deepEqual(methods, ["connect", undefined, "ping", "account.getQuota"]);
  const [{ args, options }] = cli.started;
  assert.ok(args.includes("--no-auto-login") && args.includes("--headless"));
  // Copilot CLI 1.0.107 exits 1 on `--no-remote`; `--no-remote-export` is still accepted.
  assert.equal(args.includes("--no-remote"), false);
  assert.equal(args.includes("--no-remote-export"), true);
  assert.equal(options.env.COPILOT_GITHUB_TOKEN, token);
  assert.equal(JSON.stringify(result).includes(token), false);
  assert.equal(home.homes[0].cleaned, true);
});

test("Antigravity probe prints only the usage panel, from a read-only run home", async () => {
  const started = [];
  let roleAsked = null;
  const spawnChild = (binary, args, options) => {
    const child = new EventEmitter();
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    child.kill = () => setImmediate(() => child.emit("close", null));
    started.push({ binary, args, options });
    setImmediate(() => child.stdout.write(`${JSON.stringify(agyUsage())}\n`));
    return child;
  };
  const home = runHome();
  const create = async (provider, given, options) => {
    roleAsked = options.role;
    return home.create(provider, given, options);
  };
  // Without a named group the probe reads Gemini Models.
  const result = await probeAmuxV22ChannelQuota("antigravity", config,
    { now: () => now, spawn: spawnChild, createRunHome: create });
  assertObservation(result, "antigravity", 7500, "2026-11-08T03:00:00.000Z");
  // The sidecar's TOMVERSE_AMUX_V22_ANTIGRAVITY_QUOTA_GROUP names another group.
  const named = { ...config, quotaGroup: "Claude and GPT models" };
  assertObservation(await probeAmuxV22ChannelQuota("antigravity", named, { now: () => now,
    spawn: spawnChild, createRunHome: async (_provider, given) => ({
      config: { ...given, homePath: "/home/review/codex-chore/run-y" }, cleanup: async () => {} }) }),
  "antigravity", 100, "2026-11-14T08:03:00.000Z");
  assert.equal(roleAsked, "review");
  const [{ binary, args, options }] = started;
  assert.equal(binary, config.binaryPath);
  assert.deepEqual(args.slice(0, 6), ["-p", "/usage", "--output-format", "json", "--agent", "amux-v22-read"]);
  assert.equal(args.includes("--disable-slash-commands"), false);
  assert.deepEqual(JSON.parse(args[7]).permissions.deny.slice(0, 2), ["command(*)", "write_file(*)"]);
  assert.equal(options.env.AGY_CLI_DISABLE_AUTO_UPDATE, "true");
  assert.equal(options.cwd, "/home/review/codex-chore/run-x");
  assert.equal(home.homes[0].cleaned, true);
});

test("a CLI that errors, closes or floods gives no reading and is always cleaned up", async () => {
  for (const answer of [
    (message) => message.id === 2 ? [`${JSON.stringify({ id: 2, error: { code: 1 } })}\n`] : [],
    (message) => message.id === 2 ? ["x".repeat(300_000)] : [],
    (message) => message.id === 2 ? [`${JSON.stringify({ id: 2, result: { rateLimits: {} } })}\n`] : [],
  ]) {
    const cli = fakeCli(answer, lineDecode);
    const home = runHome();
    assert.equal(await probeAmuxV22ChannelQuota("openai", config,
      { now: () => now, spawn: cli.spawnChild, createRunHome: home.create }), null);
    assert.equal(home.homes[0].cleaned, true);
  }
  const closing = fakeCli(() => [], lineDecode);
  const spawnAndClose = (...args) => {
    const child = closing.spawnChild(...args);
    setImmediate(() => child.emit("close", 1));
    return child;
  };
  assert.equal(await probeAmuxV22ChannelQuota("openai", config,
    { now: () => now, spawn: spawnAndClose, createRunHome: runHome().create }), null);
  // A sign-in the run would refuse is no reading, and starts no CLI.
  let spawned = 0;
  assert.equal(await probeAmuxV22ChannelQuota("openai", config, { now: () => now,
    spawn: () => { spawned += 1; }, createRunHome: async () => { throw new Error("refused"); } }), null);
  assert.equal(spawned, 0);
  for (const provider of ["anthropic", "gemini", ""])
    assert.equal(await probeAmuxV22ChannelQuota(provider, config, { spawn: () => { spawned += 1; } }), null);
  assert.equal(await probeAmuxV22ChannelQuota("openai", { ...config, binaryPath: "codex" },
    { spawn: () => { spawned += 1; } }), null);
  assert.equal(spawned, 0);
});

test("Cursor probe sends the cut-down copy's access token and zeroes the sign-in", async () => {
  const payload = Buffer.from(JSON.stringify({ exp: Math.floor(now / 1000) + 86_400 })).toString("base64url");
  const accessToken = `eyJhbGciOiJIUzI1NiJ9.${payload}.signature-not-real`;
  let read;
  const sent = [];
  const end = String(now + 86_400_000);
  const result = await probeAmuxV22ChannelQuota("cursor", { ...config, worker: "cursor-chore" }, {
    now: () => now,
    readFile: async (path) => {
      assert.equal(path, `${config.claudeConfigDir}/cursor/auth.json`.replaceAll("/", path.includes("\\") ? "\\" : "/"));
      read = Buffer.from(JSON.stringify({ accessToken, refreshToken: "refresh-secret-not-real" }));
      return read;
    },
    request: async (token) => { sent.push(token);
      return { billingCycleEnd: end, planUsage: { totalPercentUsed: 75 } }; },
  });
  assertObservation(result, "cursor", 2500, new Date(Number(end)).toISOString());
  assert.deepEqual(sent, [accessToken]);
  assert.equal(read.every((byte) => byte === 0), true);
  // An expired access token is refused before any request (operator,
  // 2026-11-16: an unexpired one has no minimum remaining time).
  const soon = Buffer.from(JSON.stringify({ exp: Math.floor(now / 1000) - 60 })).toString("base64url");
  assert.equal(await probeAmuxV22ChannelQuota("cursor", config, { now: () => now,
    readFile: async () => Buffer.from(JSON.stringify({ accessToken: `a.${soon}.b`, refreshToken: "r" })),
    request: async () => { sent.push("unexpected"); return {}; } }), null);
  assert.equal(sent.length, 1);
});

test("the sidecar answers a reading only for its own provider", async () => {
  const requestId = "00000000-0000-4000-8000-000000000002";
  const reading = (provider) => ({ provider, remaining_basis_points: 5000,
    confidence_basis_points: 10_000, exhausted: false, source: "provider_api",
    observed_at: at, reset_at: "2026-12-01T00:00:00.000Z" });
  for (const [provider, observed, kind] of [["openai", "openai", "quota"],
    ["openai", "anthropic", "quota_unavailable"], ["cursor", "github-copilot", "quota_unavailable"],
    ["anthropic", "anthropic", "quota"]]) {
    const handler = createAmuxV22SidecarHandler({ worker: "codex-chore", stateDir: "/unused",
      provider, run: async () => ({}), quota: async () => reading(observed) });
    const answer = await handler({ op: "quota", requestId, worker: "codex-chore" });
    assert.equal(answer.kind, kind, `${provider}/${observed}`);
    assert.equal(answer.observation?.provider ?? null, kind === "quota" ? provider : null);
  }
});


test("Z.ai quota is the most-used model window; MCP time and unknown rows aside", () => {
  const week = now + 3 * 86_400_000;
  const five = now + 2 * 3_600_000;
  const row = (type, unit, number, percentage, nextResetTime) =>
    ({ type, unit, number, percentage, nextResetTime });
  const body = (...limits) => ({ code: 200, success: true, data: { level: "pro", limits } });
  assertObservation(normalizeAmuxV22ZaiQuota(body(row("TOKENS_LIMIT", 3, 5, 12, five),
    row("TOKENS_LIMIT", 6, 1, 40, week), row("TIME_LIMIT", 5, 1, 99, week)), at),
  "zai", 6000, new Date(five).toISOString());
  assertObservation(normalizeAmuxV22ZaiQuota(body(row("CREDIT_LIMIT", 6, 1, 100, week)), at),
    "zai", 0, new Date(week).toISOString());
  // An unused window has no reset yet: full, one window ahead.
  assertObservation(normalizeAmuxV22ZaiQuota(body(row("TOKENS_LIMIT", 3, 5, 0)), at),
    "zai", 10_000, new Date(now + 5 * 3_600_000).toISOString());
  for (const bad of [null, [], {}, { code: 200, success: true }, { ...body(), success: false },
    { ...body(row("TOKENS_LIMIT", 3, 5, 12, five)), code: 401 }, body(),
    body(row("TIME_LIMIT", 5, 1, 10, week)), body(row("OTHER_LIMIT", 3, 5, 12, five)),
    body(row("TOKENS_LIMIT", 3, 5, "12", five)), body(row("TOKENS_LIMIT", 3, 5, -1, five)),
    body(row("TOKENS_LIMIT", 3, 5, 12)), body(row("TOKENS_LIMIT", 3, 5, 12, now)),
    body(row("TOKENS_LIMIT", 9, 5, 0)), body(row("TOKENS_LIMIT", 3, 0, 0)), body(null)])
    assert.equal(normalizeAmuxV22ZaiQuota(bad, at), null, JSON.stringify(bad));
});

test("Z.ai probe reads the run's key file and starts no CLI", async () => {
  const key = "zai-test-key-not-real-000";
  const reset = now + 3_600_000;
  const sent = [];
  const options = { now: () => now, spawn: () => assert.fail("no CLI"),
    createRunHome: () => assert.fail("no run home"),
    readPlanKey: async (provider, given) => { assert.equal(provider, "zai"); assert.equal(given.claudeConfigDir, config.claudeConfigDir); return key; },
    request: async (token) => { sent.push(token); return { code: 200, success: true, data: { limits: [
      { type: "TOKENS_LIMIT", unit: 3, number: 5, percentage: 25, nextResetTime: reset }] } }; } };
  assertObservation(await probeAmuxV22ChannelQuota("zai", config, options), "zai", 7500,
    new Date(reset).toISOString());
  assert.deepEqual(sent, [key]);
  assert.equal(await probeAmuxV22ChannelQuota("zai", config, { ...options,
    readPlanKey: async () => null }), null);
  assert.equal(await probeAmuxV22ChannelQuota("zai", config, { ...options,
    request: async () => { throw new Error("quota unavailable"); } }), null);
  assert.equal(sent.length, 1);
});

test("Z.ai's key goes only to the global host, and only a 200 is a reading", async () => {
  const calls = [];
  const requestFn = (statusCode, text) => (target, onResponse) => {
    calls.push(target);
    const req = new EventEmitter();
    req.end = (body) => {
      assert.equal(body, undefined);
      const response = new PassThrough();
      response.statusCode = statusCode;
      onResponse(response);
      response.end(text);
    };
    return req;
  };
  assert.deepEqual(await amuxV22ZaiUsageRequest("k", requestFn(200, "{\"code\":200}")), { code: 200 });
  const [target] = calls;
  assert.equal(target.hostname, new URL(AMUX_V22_PLAN_PROVIDERS.zai.baseUrl).hostname);
  assert.equal(target.hostname, "api.z.ai");
  assert.equal(target.path, "/api/monitor/usage/quota/limit");
  assert.equal(target.method, "GET");
  assert.equal(target.rejectUnauthorized, true);
  assert.equal(target.headers.Authorization, "k");
  for (const status of [301, 302, 401, 429, 500])
    await assert.rejects(amuxV22ZaiUsageRequest("k", requestFn(status, "{}")));
  await assert.rejects(amuxV22ZaiUsageRequest("k", requestFn(200, "<html>")));
});

test("Kimi quota is the most-used pool of the plan, its Kimi Code share aside", () => {
  const week = new Date(now + 3 * 86_400_000).toISOString();
  const body = (usages) => ({ user: {}, usages });
  assertObservation(normalizeAmuxV22KimiQuota(body({
    limit_5h: { used_ratio: 0.1, reset_time: "2026-11-08T02:00:00.443553353Z" },
    limit_7d: { used_ratio: "0.4", reset_time: week },
    limit_month_code: { used_ratio: 0.99, reset_time: week } }), at),
  "kimi", 6000, "2026-11-08T02:00:00.443Z");
  assertObservation(normalizeAmuxV22KimiQuota(body({
    limit_month_total: { used_ratio: 1.2, reset_time: week } }), at), "kimi", 0, week);
  // A pool nobody has used: full, one window ahead.
  assertObservation(normalizeAmuxV22KimiQuota(body({ limit_5h: { used_ratio: 0 } }), at),
    "kimi", 10_000, new Date(now + 5 * 3_600_000).toISOString());
  for (const bad of [null, [], {}, { usages: [] }, body({}), body({ limit_7d: "full" }),
    body({ limit_month_code: { used_ratio: 0.1, reset_time: week } }),
    body({ limit_7d: { used_ratio: -0.1, reset_time: week } }),
    body({ limit_7d: { used_ratio: "0x1", reset_time: week } }),
    body({ limit_7d: { used_ratio: 0.1 } }), body({ limit_7d: { used_ratio: 0.1, reset_time: at } }),
    body({ limit_7d: { used_ratio: 0.1, reset_time: now } }), body({ limit_7d: { reset_time: week } })])
    assert.equal(normalizeAmuxV22KimiQuota(bad, at), null, JSON.stringify(bad));
});

test("Kimi probe sends its plan key to the global host only and starts no CLI", async () => {
  const key = "kimi-test-key-not-real-000";
  const reset = new Date(now + 3_600_000).toISOString();
  const sent = [];
  const options = { now: () => now, spawn: () => assert.fail("no CLI"),
    createRunHome: () => assert.fail("no run home"),
    readPlanKey: async (provider, given) => { assert.equal(provider, "kimi"); assert.equal(given.claudeConfigDir, config.claudeConfigDir); return key; },
    request: async (token) => { sent.push(token);
      return { usages: { limit_5h: { used_ratio: 0.25, reset_time: reset } } }; } };
  assertObservation(await probeAmuxV22ChannelQuota("kimi", config, options), "kimi", 7500, reset);
  assert.deepEqual(sent, [key]);
  assert.equal(await probeAmuxV22ChannelQuota("kimi", config, { ...options,
    readPlanKey: async () => null }), null);
  assert.equal(sent.length, 1);

  const calls = [];
  const requestFn = (statusCode) => (target, onResponse) => {
    calls.push(target);
    const req = new EventEmitter();
    req.end = () => {
      const response = new PassThrough();
      response.statusCode = statusCode;
      onResponse(response);
      response.end("{\"usages\":{}}");
    };
    return req;
  };
  assert.deepEqual(await amuxV22KimiUsageRequest(key, requestFn(200)), { usages: {} });
  assert.equal(calls[0].hostname, "api.kimi.ai");
  assert.equal(calls[0].hostname, new URL(AMUX_V22_PLAN_PROVIDERS.kimi.baseUrl).hostname);
  assert.equal(calls[0].path, "/coding/v1/usages");
  assert.equal(calls[0].method, "GET");
  assert.equal(calls[0].rejectUnauthorized, true);
  assert.equal(calls[0].headers.Authorization, `Bearer ${key}`);
  for (const status of [302, 401, 404, 500])
    await assert.rejects(amuxV22KimiUsageRequest(key, requestFn(status)));
});

test("Kimi's plan key is its own root-owned file, never Z.ai's", async () => {
  const opened = [];
  const openFile = (info) => async (path) => {
    opened.push(path.replaceAll("\\", "/"));
    const bytes = Buffer.from("kimi-test-key-not-real-000\n");
    let sentBytes = false;
    return { stat: async () => ({ isFile: () => true, uid: 0, mode: 0o100640, size: bytes.length, ...info }),
      read: async (target, offset) => {
        if (sentBytes) return { bytesRead: 0 };
        sentBytes = true;
        return { bytesRead: bytes.copy(target, offset) };
      }, close: async () => {} };
  };
  assert.equal(await readAmuxV22PlanKey("kimi", config, { openFile: openFile({}) }), "kimi-test-key-not-real-000");
  assert.equal(opened[0], `${config.claudeConfigDir}/kimi/coding-plan-key`);
  assert.equal(await readAmuxV22PlanKey("kimi", config, { openFile: openFile({ uid: 1000 }) }), null);
  assert.equal(await readAmuxV22PlanKey("kimi", config, { openFile: openFile({ mode: 0o100644 }) }), null);
});
