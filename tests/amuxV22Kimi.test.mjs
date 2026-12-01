// Owner decision 2026-12-01: the Kimi Code plan runs as Claude Code against
// Moonshot's global Anthropic-compatible endpoint, as Z.ai's plan does
// (tests/amuxV22Zai.test.mjs holds the shared run). Nothing here calls a model.

import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import test from "node:test";

import { amuxCliPricedModelId, amuxCliUsageReceiptSchema, makeAmuxCliUsageReceipt } from
  "../lib/amux/cliUsageLedgerCore.ts";
import { inspectClaudeCliResultUsage } from "../lib/amux/cliUsageObservationCore.ts";
import { amuxV22ChannelPreflight } from "../lib/amux/v22ChannelRun.mjs";
// One name per line, as in amuxV22Zai.test.mjs (gitleaks).
import {
  AMUX_V22_PLAN_PROVIDERS,
  amuxV22CliEnv,
  amuxV22PlanClaudeArgs,
  amuxV22PlanEnv,
  parseAmuxV22OneShotRequest,
  readAmuxV22PlanKey,
  runAmuxV22OneShot,
} from "../lib/amux/v22OneShotSidecar.mjs";
import { v22ExecutionReceiptVerified, v22ExecutionSourceForProvider } from
  "../lib/amux/v22TaskExecutionCore.ts";
import { AMUX_V22_AUTH_SOURCES } from "../lib/amux/v22WorkerAuthStage.mjs";
import { AMUX_V22_PROVIDERS, amuxV22OneShotRouteSupported, amuxV22ProviderForClass,
  amuxV22ProviderRoleSupported, amuxV22ReviewAuthorVendor } from "../lib/amux/v22WorkerClaimCore.ts";
import { AMUX_WORKER_PROVIDER_CLASS_TABLE } from "../lib/amux/workerRegistryCore.ts";

const ATTEMPT = "00000000-0000-4000-8000-000000000005";
const MODEL = "k3.1-pro";
const KEY = `synthetic-kimi-${"e".repeat(24)}`;
const config = { worker: "kimi-impl", provider: "kimi", worktreePath: "/srv/tomverse/worktrees/kimi-impl",
  homePath: "/var/lib/tomverse-amux-v22-kimi-impl/home",
  claudeConfigDir: "/var/lib/tomverse-amux-v22-kimi-impl/cli" };
const request = { version: 1, attemptId: ATTEMPT, worker: "kimi-impl", role: "implement",
  modelId: MODEL, budgetMicrousd: 1_000_000, prompt: "Change a file." };

test("Kimi implements as a Claude worker does, under Moonshot's name and its own models only", () => {
  assert.deepEqual(AMUX_WORKER_PROVIDER_CLASS_TABLE.kimi,
    { cli: "Claude Code (Kimi)", verified: false, maxRole: "implementation" });
  assert.equal(amuxV22ProviderForClass("kimi"), "kimi");
  assert.equal(AMUX_V22_PROVIDERS.kimi.implement, true);
  for (const role of ["implement", "investigate", "design", "review"])
    assert.equal(amuxV22ProviderRoleSupported("kimi", role), true, role);
  for (const modelId of [MODEL, "k3", "kimi-for-coding", "kimi-for-coding-highspeed"])
    assert.equal(amuxV22OneShotRouteSupported("kimi", modelId), true, modelId);
  for (const modelId of ["claude-opus-5-5", "glm-5.4", "k3.1-pro[1m]", "k", "gpt-6"])
    assert.equal(amuxV22OneShotRouteSupported("kimi", modelId), false, modelId);
  assert.equal(amuxV22ReviewAuthorVendor("kimi", MODEL), "kimi");
  assert.deepEqual(parseAmuxV22OneShotRequest(request, "kimi-impl", "kimi"), request);
  // The archived CLI's sign-in is no longer staged.
  assert.equal(Object.hasOwn(AMUX_V22_AUTH_SOURCES, "kimi"), false);
});

test("the run's environment is the global endpoint, the plan key and the route's model", () => {
  const runHome = { config: { ...config, homePath: `${config.homePath}/run-1`,
    claudeConfigDir: `${config.homePath}/run-1/.claude` } };
  const env = amuxV22CliEnv("kimi", config, runHome, { planKey: KEY, modelId: MODEL });
  assert.deepEqual(env, { HOME: runHome.config.homePath, PATH: "/usr/bin:/bin", LANG: "C.UTF-8",
    CLAUDE_CONFIG_DIR: runHome.config.claudeConfigDir,
    ANTHROPIC_BASE_URL: "https://api.kimi.ai/coding/", ANTHROPIC_API_KEY: KEY,
    API_TIMEOUT_MS: "3000000", ANTHROPIC_DEFAULT_FABLE_MODEL: MODEL,
    ANTHROPIC_DEFAULT_OPUS_MODEL: MODEL, ANTHROPIC_DEFAULT_SONNET_MODEL: MODEL,
    ANTHROPIC_DEFAULT_HAIKU_MODEL: MODEL, CLAUDE_CODE_SUBAGENT_MODEL: MODEL,
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", DISABLE_AUTOUPDATER: "1",
    CLAUDE_CODE_AUTO_COMPACT_WINDOW: "262144", CLAUDE_CODE_MAX_CONTEXT_TOKENS: "262144" });
  // kimi.com is the mainland China region.
  assert.ok(!JSON.stringify([env, AMUX_V22_PLAN_PROVIDERS]).includes("kimi.com"));
  for (const [provider, key, modelId] of [["kimi", null, MODEL], ["kimi", "short", MODEL],
    ["kimi", KEY, "glm-5.4"], ["kimi", KEY, "claude-opus-5-5"], ["zai", KEY, MODEL],
    ["anthropic", KEY, MODEL], ["toString", KEY, MODEL]])
    assert.throws(() => amuxV22PlanEnv(provider, key, modelId), /invalid plan run/);
  for (const name of ["settings.json", "settings.local.json"])
    assert.equal(amuxV22ChannelPreflight("kimi", config,
      { exists: (path) => path.replaceAll("\\", "/").endsWith(`/.claude/${name}`) }),
    "project_cli_config_present", name);
  assert.equal(amuxV22ChannelPreflight("kimi", config, { exists: () => false, ownGitDir: () => true }), null);
  // A linked worktree (or no repository at all) would read another checkout's settings.
  assert.equal(amuxV22ChannelPreflight("kimi", config, { exists: () => false, ownGitDir: () => false }),
    "project_cli_config_present");
  assert.equal(amuxV22ChannelPreflight("kimi", config, { exists: () => false }), "project_cli_config_present");
});

test("only a plan provider has a plan key file", async () => {
  for (const provider of ["anthropic", "qwen", "__proto__", "../zai"])
    assert.equal(await readAmuxV22PlanKey(provider, config,
      { openFile: () => assert.fail("no file is opened") }), null);
});

test("a Kimi receipt is Claude Code's counts under Kimi's name, settled as the selected model", () => {
  const claude = inspectClaudeCliResultUsage({ type: "result", subtype: "success", is_error: false,
    result: "Done.", num_turns: 2, usage: { input_tokens: 900, output_tokens: 120,
      cache_read_input_tokens: 300, cache_creation_input_tokens: 0 },
    modelUsage: { [MODEL]: { inputTokens: 900, outputTokens: 120, cacheReadInputTokens: 300,
      cacheCreationInputTokens: 0 } } },
  { exitCode: 0, stdoutComplete: true, freshPrintInvocation: true });
  const receipt = makeAmuxCliUsageReceipt({ invocationId: ATTEMPT,
    binding: { kind: "task_attempt", attemptId: ATTEMPT }, worker: "kimi-impl",
    selectedModelId: MODEL, cliVersion: null, authentication: "unknown",
    startedAt: "2026-12-01T04:00:00.000Z", endedAt: "2026-12-01T04:01:00.000Z",
    status: "succeeded", observation: { ...claude, cli: "kimi", models: [] } });
  assert.deepEqual([receipt.cli, receipt.provider, receipt.source, receipt.actualModelId,
    receipt.inputTokensIncludeCacheRead, receipt.inputTokensIncludeCacheWrite],
  ["kimi", "kimi", "kimi_claude_result", null, false, false]);
  assert.equal(amuxCliPricedModelId(receipt), MODEL);
  assert.equal(v22ExecutionSourceForProvider("kimi"), "kimi_claude_result");
  assert.equal(v22ExecutionReceiptVerified({ attemptId: ATTEMPT, invocationIds: [ATTEMPT],
    events: [{ invocationId: ATTEMPT, status: "succeeded", completeness: receipt.completeness,
      projectedApiCostMicrousd: 10n, cli: "kimi", source: "kimi_claude_result", actualModelId: null,
      selectedModelId: MODEL }], outcome: "succeeded", reservedCostMicrousd: 1_000_000n,
    resultStored: true, expectedExecutionSource: "kimi_claude_result", budgetBound: false }),
  receipt.completeness === "reported_complete");
  for (const change of [{ provider: "zai" }, { source: "zai_claude_result" }, { source: "kimi_wire" },
    { inputTokensIncludeCacheRead: true }, { inputTokensIncludeCacheWrite: null }])
    assert.equal(amuxCliUsageReceiptSchema.safeParse({ ...receipt, ...change }).success, false,
      JSON.stringify(change));
});

test("a Kimi run is Claude Code in its jail, with the plan's rules and the key only in its environment", async () => {
  const calls = [];
  const spawnChild = (binary, args, spawnOptions) => {
    const child = new EventEmitter();
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    child.kill = () => {};
    calls.push({ binary, args, spawnOptions });
    queueMicrotask(() => { child.emit("spawn");
      child.stdout.end(`${JSON.stringify({ type: "result", subtype: "success", is_error: false,
        result: "It drops a line.", num_turns: 1, usage: { input_tokens: 50, output_tokens: 10,
          cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
        modelUsage: { [MODEL]: { inputTokens: 50, outputTokens: 10, cacheReadInputTokens: 0,
          cacheCreationInputTokens: 0 } } })}\n`);
      child.emit("close", 0, null); });
    return child;
  };
  const read = { ...request, role: "investigate" };
  const options = { syntheticPlatform: true, spawnChild, channelPreflight: () => null,
    ensureDependencies: async () => ({ ok: true, installed: false }),
    createShellJail: async () => ({ binPath: "/jail/bin", prefixPath: "/jail/prefix",
      cleanup: async () => {} }),
    managedSettingsPresent: () => false,
    createPlanRunHome: async (value) => ({ config: { ...value, homePath: "/run-home",
      claudeConfigDir: "/run-home/.claude" }, copilotToken: null, cleanup: async () => {} }),
    readPlanKey: async (provider) => { assert.equal(provider, "kimi"); return KEY; } };
  const at = { ...config, binaryPath: "/opt/claude/bin/claude" };
  const outcome = await runAmuxV22OneShot(read, at, options);
  const [{ binary, args, spawnOptions }] = calls;
  assert.equal(binary, "/opt/claude/bin/claude");
  assert.deepEqual(args, amuxV22PlanClaudeArgs(read, config));
  assert.ok(!args.includes(KEY));
  assert.equal(spawnOptions.env.ANTHROPIC_API_KEY, KEY);
  assert.equal(spawnOptions.env.ANTHROPIC_BASE_URL, "https://api.kimi.ai/coding/");
  assert.equal(spawnOptions.env.CLAUDE_CODE_SHELL_PREFIX, "/jail/prefix");
  assert.equal(outcome.kind, "succeeded");
  assert.deepEqual([outcome.usageReceipt.cli, outcome.usageReceipt.source, outcome.usageReceipt.actualModelId],
    ["kimi", "kimi_claude_result", null]);
  const refused = await runAmuxV22OneShot(read, at, { ...options, readPlanKey: async () => null });
  assert.deepEqual([refused.kind, refused.cliStarted, refused.failure],
    ["failed", false, "channel_auth_refused"]);
  assert.equal(calls.length, 1);
});
