import { existsSync } from "node:fs";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { killTree } from "../../../tomverse-cli/src/commands.js";
import { same } from "../../../tomverse-cli/src/workspace.js";
import { cliFixtureInput, type CliFixtureInput } from "./cli-fixture-input";
import { isolatedCliEnvironment, stageQwenRelease } from "./cli-protocol";
import { assertProjectRoot } from "./project-root";
import { observeQwenAcpTurn } from "./qwen-acp-turn";
import { spawnNativeFixture } from "./spawn-native-fixture";

const rejectTools = [
  "agent", "ask_user_question", "enter_plan_mode", "enter_worktree", "exit_plan_mode", "exit_worktree",
  "get_goal", "list_agents", "record_artifact", "report_findings", "send_message", "skill", "task_stop", "update_goal",
];

function assertDisposableProject(temp: string, project: string) {
  const child = relative(temp, project);
  if (!child || child.startsWith("..") || isAbsolute(child)) throw new Error("Qwen Code requires a temporary fixture folder.");
  for (let current = project; !same(current, temp); current = dirname(current)) {
    if ([".qwen", ".mcp.json", ".env"].some((name) => existsSync(join(current, name)))) {
      throw new Error("A local configuration would alter the Qwen Code fixture.");
    }
  }
}

export async function runQwenFixture(fixtureInput: CliFixtureInput,
  input: Omit<Parameters<typeof observeQwenAcpTurn>[1], "origin" | "version" | "model"> & {
    retainedProfile?: string; beforeStart?: (signal: AbortSignal) => Promise<void>;
  },
  publish: Parameters<typeof observeQwenAcpTurn>[2],
) {
  const fixture = cliFixtureInput.parse(fixtureInput);
  const agent = input.mode === "agent";
  if ((agent && (!fixture.allowFileEdits || !input.patchTool || !input.retainedProfile)) ||
      (!agent && input.patchTool) || (input.retainedProfile && !fixture.allowSavedHistory) || /^[\/!]/.test(input.prompt.trimStart())) {
    throw new Error("Invalid Qwen Code fixture scope.");
  }
  const signal = AbortSignal.any([input.signal, AbortSignal.timeout(120_000)]);
  const temp = await realpath(tmpdir());
  assertProjectRoot(input.project);
  assertDisposableProject(temp, input.project.path);
  const directory = await mkdtemp(join(temp, "tomverse-qwen-release-"));
  const profile = input.retainedProfile ?? join(directory, "qwen");
  let child: ReturnType<typeof spawnNativeFixture> | undefined;
  let closed: Promise<number | null> | undefined;
  let force: Promise<unknown> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const forceClose = () => {
    if (child && child.exitCode === null && child.signalCode === null) force ??= killTree(child).catch(() => child?.kill("SIGKILL"));
    return force;
  };
  const cancel = () => { timer ??= setTimeout(forceClose, 6_000); };
  try {
    const profilePath = relative(temp, profile);
    if (!profilePath || profilePath.startsWith("..") || isAbsolute(profilePath) || !same(await realpath(dirname(profile)), dirname(profile))) {
      throw new Error("The Qwen Code fixture profile changed.");
    }
    if (!input.previous) await mkdir(profile, { mode: 0o700 });
    if (!same(await realpath(profile), profile)) throw new Error("The Qwen Code fixture profile moved.");
    const { executable, entry } = await stageQwenRelease(fixture.executable, directory, fixture.version, signal);
    const mode = agent ? "default" : "plan";
    const tools = ["read_file", "todo_write", ...(agent ? ["write_file"] : [])];
    const settings = {
      general: { enableAutoUpdate: false, batchAutoCollect: false },
      ui: { enableFollowupSuggestions: false },
      memory: { enableManagedAutoMemory: false, enableManagedAutoDream: false, enableAutoSkill: false },
      telemetry: { enabled: false }, privacy: { usageStatisticsEnabled: false }, disableAllHooks: true,
      security: { auth: { selectedType: "openai" } }, model: { name: fixture.model },
      modelProviders: { openai: [{ id: fixture.model, name: fixture.model, baseUrl: `${fixture.origin}/v1`, envKey: "OPENAI_API_KEY" }] },
      permissions: { deny: rejectTools },
      tools: { core: tools, toolSearch: { enabled: false }, todoWrite: { enabled: true }, approvalMode: mode },
    };
    const systemSettings = join(directory, "system.json");
    await Promise.all([writeFile(join(profile, "settings.json"), JSON.stringify(settings)), writeFile(systemSettings, "{}")]);
    await input.beforeStart?.(signal);
    signal.throwIfAborted();
    assertProjectRoot(input.project);
    assertDisposableProject(temp, input.project.path);
    child = spawnNativeFixture(executable, [entry, "--acp", "--approval-mode", mode, "--auth-type=openai", "--model", fixture.model], {
      cwd: input.project.path,
      env: { ...isolatedCliEnvironment(process.env, directory), QWEN_HOME: profile, QWEN_USAGE_STATISTICS_ENABLED: "false",
        QWEN_CODE_SYSTEM_SETTINGS_PATH: systemSettings, QWEN_CODE_SYSTEM_DEFAULTS_PATH: systemSettings,
        OPENAI_API_KEY: "tomverse-loopback-only", OPENAI_BASE_URL: `${fixture.origin}/v1`,
        HTTP_PROXY: fixture.origin, HTTPS_PROXY: fixture.origin, ALL_PROXY: fixture.origin, NO_PROXY: "127.0.0.1", NODE_USE_ENV_PROXY: "1" },
    });
    closed = new Promise((resolve) => child!.once("close", resolve));
    child.on("error", () => undefined);
    child.stdin.on("error", () => undefined);
    signal.addEventListener("abort", cancel, { once: true });
    if (signal.aborted) cancel();
    const outcome = await observeQwenAcpTurn(child, { ...input,
      protectedRoots: [...input.protectedRoots, directory, profile, join(input.project.path, ".qwen")],
      model: fixture.model, origin: fixture.origin, version: fixture.version, signal }, publish);
    child.stdout.resume();
    child.stdin.end();
    const exit = await Promise.race([closed, delay(5_000, null, { ref: false })]);
    if (force || exit !== 0) return { status: "unknown" as const };
    publish(outcome);
    return { status: outcome.status };
  } catch {
    return { status: child?.pid ? "unknown" as const : signal.aborted ? "stopped" as const : "failed" as const };
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
    await forceClose();
    if (!closed || await Promise.race([closed.then(() => true), delay(5_000, false, { ref: false })])) {
      await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => undefined);
    } else {
      child?.stdin.destroy();
      child?.stdout.destroy();
    }
  }
}
