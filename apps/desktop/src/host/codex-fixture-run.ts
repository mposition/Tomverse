import { spawn, type ChildProcessByStdio } from "node:child_process";
import { lstat, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import type { Readable, Writable } from "node:stream";
import { setTimeout as delay } from "node:timers/promises";
import { killTree } from "../../../tomverse-cli/src/commands.js";
import { same } from "../../../tomverse-cli/src/workspace.js";
import type { RunStatus } from "../contract";
import { codexFixtureInput, type CodexFixtureInput } from "./codex-fixture-input";
import { codexFixtureProvider, observeCodexFixtureTurn, type CodexPreviousTurn, type CodexSteer, type CodexTurnObservation } from "./codex-turn";
import { assertProjectRoot, type ProjectRoot } from "./project-root";
import { stageCliExecutable } from "./provider-cli-path";

type Process = ChildProcessByStdio<Writable, Readable, null>;
const stillRunning = (child: Process) => child.exitCode === null && child.signalCode === null;
const closingDeadline = Symbol("closing-deadline");

export async function runCodexFixture(
  fixtureInput: CodexFixtureInput,
  input: { project: ProjectRoot; prompt: string; mode: "ask" | "plan"; clientVersion: string; signal: AbortSignal;
    history?: { home: string; previous?: CodexPreviousTurn } },
  publish: (observation: CodexTurnObservation) => void,
  steeringReady: (steer: CodexSteer) => void,
): Promise<Extract<RunStatus, "completed" | "stopped" | "failed" | "unknown">> {
  let directory: string | undefined;
  let child: Process | undefined;
  let closed: Promise<number | null> | undefined;
  let force: Promise<unknown> | undefined;
  let cancelTimer: ReturnType<typeof setTimeout> | undefined;
  const abort = AbortSignal.any([input.signal, AbortSignal.timeout(90_000)]);
  const forceClose = () => {
    if (child && stillRunning(child)) force ??= killTree(child).catch(() => child?.kill("SIGKILL"));
    return force;
  };
  const onCancel = () => { cancelTimer ??= setTimeout(forceClose, 8_000); };
  try {
    const fixture = codexFixtureInput.parse(fixtureInput);
    abort.throwIfAborted();
    const temp = await realpath(tmpdir());
    const project = relative(temp, input.project.path);
    if (!project || project.startsWith("..") || isAbsolute(project) || !isAbsolute(fixture.executable)) throw new Error("Invalid fixture path.");
    assertProjectRoot(input.project);
    directory = await mkdtemp(join(temp, "tomverse-codex-fixture-"));
    const home = input.history ? resolve(input.history.home) : join(directory, "home");
    const retained = relative(temp, home);
    if (!retained || retained.startsWith("..") || isAbsolute(retained) || !same(await realpath(dirname(home)), dirname(home))) {
      throw new Error("Invalid fixture profile path.");
    }
    if (!input.history?.previous) await mkdir(home, { mode: 0o700 });
    if (!(await lstat(home)).isDirectory() || !same(await realpath(home), home)) throw new Error("The fixture profile changed.");
    const toolTemp = join(directory, "temp");
    await mkdir(toolTemp, { mode: 0o700 });
    const executable = await stageCliExecutable("openai", fixture.executable, directory, fixture.version, abort);
    const config = [
      `model = ${JSON.stringify(fixture.model)}`, `model_provider = "${codexFixtureProvider}"`, 'web_search = "disabled"',
      `[model_providers.${codexFixtureProvider}]`, 'name = "Tomverse loopback fixture"',
      `base_url = ${JSON.stringify(`${fixture.origin}/v1`)}`, 'wire_api = "responses"', "requires_openai_auth = false",
      "request_max_retries = 0", "stream_max_retries = 0", "supports_websockets = false",
      "[tools.update_plan]", "enabled = true",
    ].join("\n");
    const configPath = join(home, "config.toml");
    if (input.history?.previous) {
      if (!(await lstat(configPath)).isFile() || !same(await realpath(configPath), configPath) || await readFile(configPath, "utf8") !== config) {
        throw new Error("The saved Codex configuration changed.");
      }
    } else {
      await writeFile(configPath, config, { flag: "wx", mode: 0o600 });
    }
    abort.throwIfAborted();
    assertProjectRoot(input.project);
    child = spawn(executable, ["app-server", "--listen", "stdio://", "--disable", "remote_control"], {
      cwd: input.project.path, detached: process.platform !== "win32", windowsHide: true, stdio: ["pipe", "pipe", "ignore"],
      env: { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR,
        PATH: process.platform === "win32" ? directory : "/usr/bin:/bin", HOME: directory, CODEX_HOME: home, USERPROFILE: directory,
        APPDATA: directory, LOCALAPPDATA: directory, TEMP: toolTemp, TMP: toolTemp, TMPDIR: toolTemp,
        HTTP_PROXY: fixture.origin, HTTPS_PROXY: fixture.origin, ALL_PROXY: fixture.origin, NO_PROXY: "127.0.0.1" },
    });
    closed = new Promise((resolve) => child!.once("close", resolve));
    child.on("error", () => undefined);
    child.stdin.on("error", () => undefined);
    abort.addEventListener("abort", onCancel, { once: true });
    if (abort.aborted) onCancel();
    const observation = await observeCodexFixtureTurn(child, {
      profile: home, root: input.project.path, model: fixture.model, version: input.clientVersion, prompt: input.prompt, signal: abort,
      planOnly: input.mode === "plan", history: input.history,
    }, publish, steeringReady);
    child.stdout.resume();
    child.stdin.end();
    const exit = await Promise.race([closed, delay(5_000, closingDeadline, { ref: false })]);
    if (exit !== 0 || force || observation.hasUnconfirmedCommand) return "unknown";
    if (observation.status === "interrupted") return "stopped";
    return observation.status === "completed" ? "completed" : "failed";
  } catch {
    return child?.pid ? "unknown" : input.signal.aborted ? "stopped" : "failed";
  } finally {
    clearTimeout(cancelTimer);
    abort.removeEventListener("abort", onCancel);
    await forceClose();
    const exited = !closed || await Promise.race([closed, delay(5_000, closingDeadline, { ref: false })]) !== closingDeadline;
    if (!exited) {
      child?.stdin.destroy();
      child?.stdout.destroy();
    }
    if (directory && exited) await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => undefined);
  }
}
