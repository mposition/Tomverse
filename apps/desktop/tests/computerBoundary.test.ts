import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { computerCommand } from "../src/computer-contract";

const here = dirname(fileURLToPath(import.meta.url));
const host = join(here, "..", "src", "host");
const read = (file: string) => readFileSync(join(host, file), "utf8");

test("the screen tools reach the open task only: schedules never start with them, and a CLI lane's requests go to the one host check", () => {
  for (const file of ["schedule-launch.ts", "schedule-engine.ts"]) assert.doesNotMatch(read(file), /computerUse|computerAgent|computer-agent/, file);
  const main = read("main.ts");
  // The API run and the provider CLI start both take them from the person's switch.
  assert.equal((main.match(/computerUse: true/g) ?? []).length, 2);
  assert.match(main, /\.\.\.\(computer\.host\.toolsAvailable\(\) \? \{ computerUse: true \} : \{\}\)/);
  assert.match(main, /\.\.\.\(!project\.remote && computer\.host\.toolsAvailable\(\) \? \{ computerUse: true \} : \{\}\)/, "never for a remote project");
  // The host answers only the live run: the API run, or the open provider CLI task (one function for both).
  assert.equal((main.match(/run: codeAgentRun,/g) ?? []).length, 2, "the browser and the screen read the same live run");
  assert.match(main, /if \(event\.type === "computer-agent"\) \{ void finishForegroundTool\(computer\.host\.handle\(event\)\); return; \}/);
  assert.match(main, /computerAgent: async \(_lane, event\) => \{/);
  // A lane answers its own process, and only a provider CLI lane that is not being stopped asks the host.
  const lanes = read("task-lanes.ts");
  assert.match(lanes, /lane\.workspace\.type === "start-provider-cli" && lane\.stopRequestedAt === undefined && !lane\.spec\.owner\?\.aborted/);
  assert.match(lanes, /The screen is available to the open task only\./);
  // The runner registers the tools only when the start command carries the switch, and not for a remote project.
  const runner = read("runner-process.ts");
  assert.match(runner, /const computerTools = command\.computerUse && !command\.project\.remote \? createCliComputerTools\(/);
});

test("the renderer reaches the screen only through the typed command, and there is no window to name", () => {
  const preload = read("preload.ts");
  assert.match(preload, /ipcRenderer\.invoke\("desktop:code-computer", command\)/);
  assert.match(read("main.ts"), /main\("desktop:code-computer", \(value\) => computer\.host\.command\(value\)\)/);
  for (const removed of [{ type: "select", id: "1a2b:4242" }, { type: "list" }, { type: "revoke" }]) assert.equal(computerCommand.safeParse(removed).success, false, removed.type);
  assert.equal(computerCommand.safeParse({ type: "enable", enabled: true }).success, false, "the confirmation is part of the command");
  assert.equal(computerCommand.safeParse({ type: "enable", enabled: true, confirmed: true }).success, true);
  assert.equal(computerCommand.safeParse({ type: "give" }).success, true);
});

test("the Windows backend and its script are the only code that sends input, and no screenshot is ever written to a file", () => {
  const files = readdirSync(host).filter((name) => /\.ts$/.test(name));
  const inputs = files.filter((name) => /SendInput|SetCursorPos/.test(read(name))).map((name) => relative(host, join(host, name)));
  assert.deepEqual(inputs, ["computer-win-script.ts"]);
  const backend = read("computer-backend-windows.ts");
  // The only file it writes is the script itself, into a private temporary folder.
  assert.equal((backend.match(/writeFileSync\(/g) ?? []).length, 1);
  assert.match(backend, /writeFileSync\(script, WINDOWS_COMPUTER_SCRIPT/);
  for (const name of ["computer-host.ts", "computer-wiring.ts", "computer-policy.ts", "provider-cli-computer.ts"]) assert.doesNotMatch(read(name), /writeFile|createWriteStream|appendFile/, name);
});

test("Windows is the only platform with a backend: the unverified Linux one is gone", () => {
  assert.equal(existsSync(join(host, "computer-backend-x11.ts")), false);
  const files = readdirSync(host).filter((name) => /\.ts$/.test(name));
  assert.deepEqual(files.filter((name) => /["']xdotool["']/.test(read(name))), []);
  const platform = read("computer-platform.ts");
  assert.match(platform, /platform === "win32" \? createWindowsBackend\(\) : null/);
});
