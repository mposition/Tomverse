import { spawn, type ChildProcessByStdio } from "node:child_process";
import { randomUUID } from "node:crypto";
import { lstat, mkdir, mkdtemp, readdir, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import type { Readable, Writable } from "node:stream";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { killTree } from "../../../tomverse-cli/src/commands.js";
import { same } from "../../../tomverse-cli/src/workspace.js";
import type { CodeNativeAssignment, CodeTaskPlan, RunStatus } from "../contract";
import { cliFixtureInput, type CliFixtureInput } from "./cli-fixture-input";
import { claudeReadOnlyTools, observeClaudeFixtureTurn, type ClaudeTurnObservation } from "./claude-turn";
import { assertProjectRoot, type ProjectRoot } from "./project-root";
import { stageCliExecutable } from "./provider-cli-path";

const closingDeadline = Symbol("closing-deadline");
type SavedContext = { session: CodeNativeAssignment; plan?: CodeTaskPlan };

async function checkDirectory(path: string) {
  if (!(await lstat(path)).isDirectory() || !same(await realpath(path), path)) throw new Error("The saved Claude Code folder changed.");
}

async function checkTranscript(profile: string, sessionId: string) {
  const projects = join(profile, "projects");
  await checkDirectory(projects);
  const matches: string[] = [];
  for (const entry of await readdir(projects, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const directory = join(projects, entry.name);
    await checkDirectory(directory);
    const transcript = join(directory, `${sessionId}.jsonl`);
    const stat = await lstat(transcript).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      return undefined;
    });
    if (!stat) continue;
    if (!stat.isFile() || !stat.size || stat.size > 16 * 1024 * 1024 || !same(await realpath(transcript), transcript)) {
      throw new Error("The saved Claude Code transcript changed.");
    }
    matches.push(transcript);
  }
  if (matches.length !== 1) throw new Error("Claude Code did not save a unique conversation for this task.");
}

export async function runClaudeFixture(fixtureInput: CliFixtureInput,
  input: { project: ProjectRoot; prompt: string; mode: "ask" | "plan"; signal: AbortSignal; history?: { home: string; previous?: SavedContext } },
  publish: (observation: ClaudeTurnObservation) => void,
  registerFollowUp?: Parameters<typeof observeClaudeFixtureTurn>[3],
): Promise<Extract<RunStatus, "completed" | "stopped" | "failed" | "unknown">> {
  let directory: string | undefined;
  let child: ChildProcessByStdio<Writable, Readable, null> | undefined;
  let closed: Promise<number | null> | undefined;
  let force: Promise<unknown> | undefined;
  let cancelTimer: ReturnType<typeof setTimeout> | undefined;
  const signal = AbortSignal.any([input.signal, AbortSignal.timeout(90_000)]);
  const forceClose = () => {
    if (child && child.exitCode === null && child.signalCode === null) force ??= killTree(child).catch(() => child?.kill("SIGKILL"));
    return force;
  };
  const onCancel = () => { cancelTimer ??= setTimeout(forceClose, 6_000); };
  try {
    const fixture = cliFixtureInput.parse(fixtureInput);
    signal.throwIfAborted();
    const temp = await realpath(tmpdir());
    const project = relative(temp, input.project.path);
    if (!project || project.startsWith("..") || isAbsolute(project) || !isAbsolute(fixture.executable)) throw new Error("Invalid fixture path.");
    assertProjectRoot(input.project);
    directory = await mkdtemp(join(temp, "tomverse-claude-fixture-"));
    const history = input.history;
    const previous = history?.previous;
    const profile = history ? resolve(history.home) : join(directory, "home");
    const retained = relative(temp, profile);
    if ((history && !fixture.allowSavedHistory) || !retained || retained.startsWith("..") || isAbsolute(retained)) {
      throw new Error("Invalid fixture profile path.");
    }
    await checkDirectory(dirname(profile));
    if (!previous) await mkdir(profile, { mode: 0o700 });
    await checkDirectory(profile);
    const sessionId = previous ? z.uuid().parse(previous.session.threadId) : randomUUID();
    if (previous) {
      if (previous.session.model !== fixture.model || previous.session.provider !== "anthropic") throw new Error("The saved Claude session changed.");
      await checkTranscript(profile, sessionId);
    }
    const home = join(directory, "home-env");
    const toolTemp = join(directory, "temp");
    await Promise.all([mkdir(home, { mode: 0o700 }), mkdir(toolTemp, { mode: 0o700 })]);
    const executable = await stageCliExecutable("anthropic", fixture.executable, directory, fixture.version, signal);
    signal.throwIfAborted();
    assertProjectRoot(input.project);
    // The pinned CLI omits TaskCreate and TaskUpdate in bare mode.
    const args = [
      "--print", "--restricted", "--input-format", "stream-json", "--output-format", "stream-json",
      "--verbose", "--include-partial-messages", "--replay-user-messages", "--permission-mode", "plan", "--permission-prompts", "none",
      "--tools", claudeReadOnlyTools.join(","), "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}',
      "--setting-sources", "", "--settings", '{"disableAllHooks":true}', "--disable-slash-commands",
      "--model", fixture.model, "--max-turns", "12", previous ? "--resume" : "--session-id", sessionId,
    ];
    if (!history) args.push("--no-session-persistence");
    if (input.mode === "plan") args.push("--append-system-prompt", "Inspect the workspace read-only, publish an ordered task list, and stop before implementation.");
    child = spawn(executable, args, {
      cwd: input.project.path, detached: process.platform !== "win32", windowsHide: true, stdio: ["pipe", "pipe", "ignore"],
      env: {
        SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR, PATH: directory,
        HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home, TEMP: toolTemp, TMP: toolTemp, TMPDIR: toolTemp,
        CLAUDE_CONFIG_DIR: profile, ANTHROPIC_BASE_URL: fixture.origin, ANTHROPIC_API_KEY: "sk-ant-tomverse-loopback-only",
        HTTP_PROXY: fixture.origin, HTTPS_PROXY: fixture.origin, ALL_PROXY: fixture.origin, NO_PROXY: "127.0.0.1",
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", DISABLE_AUTOUPDATER: "1",
        CLAUDE_CODE_ENABLE_TODO_TOOLS: "1", CLAUDE_CODE_TASK_LIST_ID: sessionId,
      },
    });
    closed = new Promise((resolve) => child!.once("close", resolve));
    child.on("error", () => undefined);
    child.stdin.on("error", () => undefined);
    signal.addEventListener("abort", onCancel, { once: true });
    if (signal.aborted) onCancel();
    const result = await observeClaudeFixtureTurn(child, { project: input.project, sessionId, turnId: randomUUID(),
      model: fixture.model, prompt: input.prompt, signal, previousPlan: previous?.plan }, publish, registerFollowUp);
    child.stdout.resume();
    child.stdin.end();
    const exit = await Promise.race([closed, delay(5_000, closingDeadline, { ref: false })]);
    if (force || result.unconfirmed) return "unknown";
    if (result.status === "interrupted" && (exit === 0 || exit === 1) && signal.aborted) {
      if (history) await checkTranscript(profile, sessionId);
      return "stopped";
    }
    if (exit !== 0) return "unknown";
    if (signal.aborted && result.status !== "completed") return "unknown";
    return result.status === "completed" ? "completed" : "failed";
  } catch {
    return child?.pid ? "unknown" : input.signal.aborted ? "stopped" : "failed";
  } finally {
    clearTimeout(cancelTimer);
    signal.removeEventListener("abort", onCancel);
    await forceClose();
    const exited = !closed || await Promise.race([closed, delay(5_000, closingDeadline, { ref: false })]) !== closingDeadline;
    if (!exited) {
      child?.stdin.destroy();
      child?.stdout.destroy();
    }
    if (directory && exited) await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => undefined);
  }
}
