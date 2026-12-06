import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import test from "node:test";
import { commandEnv, planCommand, runCommand, CommandError } from "../src/commands.js";
import { tempDir } from "./helpers.js";

const node = process.execPath;
const never = new AbortController().signal;

test("argv runs the program directly: shell characters are plain arguments", async () => {
    const cwd = tempDir("cmd");
    const plan = planCommand({ argv: [node, "-e", "console.log(JSON.stringify(process.argv.slice(1)))", "a & b", "c|d", "$(x)", "%PATH%", "한글 값"] }, cwd, 10_000);
    assert.equal(plan.mode, "argv");
    assert.equal(plan.shell, null);
    const result = await runCommand(plan, never);
    assert.equal(result.exitCode, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), ["a & b", "c|d", "$(x)", "%PATH%", "한글 값"]);
});

test("argv paths resolve against the command's working folder", async () => {
    const cwd = tempDir("cmd");
    const plan = planCommand({ argv: [relative(cwd, node), "-e", "console.log(process.cwd())"] }, cwd, 10_000);
    assert.equal(plan.file.toLowerCase(), node.toLowerCase());
    const result = await runCommand(plan, never);
    assert.equal(result.exitCode, 0, result.stderr);
    assert.equal(result.stdout.trim().toLowerCase(), cwd.toLowerCase());
});

test("the shell form names its shell and runs a pipeline there", async () => {
    const cwd = tempDir("cmd");
    const plan = planCommand({ command: process.platform === "win32" ? "Write-Output 'one two' | ForEach-Object { $_.ToUpper() }" : "echo 'one two' | tr a-z A-Z" }, cwd, 120_000);
    assert.equal(plan.mode, "shell");
    assert.ok(plan.shell && plan.file === plan.shell);
    assert.match(plan.file, process.platform === "win32" ? /powershell\.exe$/i : /\/(bash|zsh|sh|dash)$/);
    // The CLI's own default limit: the first Windows PowerShell start on a
    // fresh machine (a CI runner) took over 10 s and was ended as a timeout.
    const result = await runCommand(plan, never);
    assert.equal(result.timedOut, false, `timed out after ${result.durationMs} ms`);
    assert.equal(result.exitCode, 0, result.stderr);
    assert.match(result.stdout, /ONE TWO/);
});

test("a folder with spaces and Korean, a non-zero exit, stderr and closed stdin", async () => {
    const cwd = join(tempDir("cmd"), "폴더 with space");
    mkdirSync(cwd);
    const plan = planCommand({ argv: [node, "-e", "process.stdin.on('data',()=>{}).on('end',()=>{console.error('stdin closed in '+process.cwd());process.exit(3)})"] }, cwd, 10_000);
    const result = await runCommand(plan, never);
    assert.equal(result.exitCode, 3);
    assert.ok(result.stderr.includes("stdin closed in") && result.stderr.includes("폴더 with space"), result.stderr);
});

test("output is bounded to the first and last 32 KB with the omission counted", async () => {
    const plan = planCommand({ argv: [node, "-e", "process.stdout.write('H'.repeat(40000)+'M'.repeat(100000)+'T'.repeat(40000))"] }, tempDir("cmd"), 20_000);
    const result = await runCommand(plan, never);
    assert.equal(result.stdoutOmittedBytes, 180_000 - 65_536);
    assert.ok(result.stdout.startsWith("H".repeat(1000)));
    assert.ok(result.stdout.endsWith("T".repeat(1000)));
    assert.match(result.stdout, /bytes omitted/);
});

/** The arguments after node for a parent that starts a grandchild which would write a marker file after 4 s. The paths travel as arguments, never inside the script text. */
const treeScript = (marker: string) => {
    const dir = tempDir("tree");
    const grandchild = join(dir, "grandchild.cjs");
    writeFileSync(grandchild, `setTimeout(() => require("fs").writeFileSync(process.argv[2], "survived"), 4000); setInterval(() => {}, 1000);\n`);
    const parent = join(dir, "parent.cjs");
    writeFileSync(
        parent,
        `const child = require("child_process").spawn(process.execPath, [process.argv[2], process.argv[3]], { stdio: "ignore" });\nconsole.log("child " + child.pid);\nsetInterval(() => {}, 1000);\n`
    );
    return [parent, grandchild, marker];
};

test("a timeout ends the command and the process it started", async () => {
    const cwd = tempDir("cmd");
    const marker = join(cwd, "survived.txt");
    const plan = planCommand({ argv: [node, ...treeScript(marker)], timeoutSeconds: 1.5 }, cwd, 10_000);
    const result = await runCommand(plan, never);
    assert.equal(result.timedOut, true);
    assert.deepEqual(result.residualProcesses, []);
    const grandchild = Number(/child (\d+)/.exec(result.stdout)?.[1]);
    assert.ok(grandchild > 0, result.stdout);
    await new Promise((r) => setTimeout(r, 5000));
    assert.equal(existsSync(marker), false, "the grandchild was ended with the tree");
});

test("cancelling ends the command tree too", async () => {
    const cwd = tempDir("cmd");
    const marker = join(cwd, "survived.txt");
    const controller = new AbortController();
    const plan = planCommand({ argv: [node, ...treeScript(marker)] }, cwd, 60_000);
    const running = runCommand(plan, controller.signal);
    setTimeout(() => controller.abort(), 800);
    const result = await running;
    assert.equal(result.cancelled, true);
    assert.deepEqual(result.residualProcesses, []);
    await new Promise((r) => setTimeout(r, 5000));
    assert.equal(existsSync(marker), false);
});

test("commands get a small environment: never the Tomverse key or other secrets", async () => {
    const privateNames = ["TOMVERSE_API_KEY", "TOMVERSE_ENDPOINT", "AWS_SECRET_ACCESS_KEY", "OPENAI_API_KEY", "GITHUB_TOKEN",
        "NODE_OPTIONS", "NODE_PATH", "ELECTRON_RUN_AS_NODE"];
    const env = commandEnv(["MY_TOOL_HOME", ...privateNames], {
        PATH: "/bin",
        HOME: "/home/u",
        TOMVERSE_API_KEY: "tvk_secret",
        TOMVERSE_ENDPOINT: "https://x",
        AWS_SECRET_ACCESS_KEY: "aws",
        OPENAI_API_KEY: "sk",
        GITHUB_TOKEN: "gh",
        NODE_OPTIONS: "injected",
        NODE_PATH: "injected",
        ELECTRON_RUN_AS_NODE: "injected",
        MY_TOOL_HOME: "/opt/tool",
    });
    assert.equal(env.PATH, "/bin");
    assert.equal(env.MY_TOOL_HOME, "/opt/tool", "a name the user listed is passed");
    for (const name of privateNames) assert.equal(env[name], undefined, name);
    process.env.TOMVERSE_API_KEY = "tvk_should_not_leak";
    try {
        const plan = planCommand({ argv: [node, "-e", "console.log(process.env.TOMVERSE_API_KEY ?? 'absent')"] }, tempDir("cmd"), 10_000);
        assert.ok(!plan.envNames.includes("TOMVERSE_API_KEY"));
        assert.equal((await runCommand(plan, never)).stdout.trim(), "absent");
    } finally {
        delete process.env.TOMVERSE_API_KEY;
    }
});

test("argv refuses a Windows batch script; the shell form is the way to run it", { skip: process.platform !== "win32" }, () => {
    const cwd = tempDir("cmd");
    writeFileSync(join(cwd, "tool.cmd"), "@echo off\r\necho hi\r\n");
    assert.throws(() => planCommand({ argv: [join(cwd, "tool.cmd"), "a&b"] }, cwd, 10_000), /batch script/);
    assert.throws(() => planCommand({ argv: ["npm", "test"] }, cwd, 10_000), /batch script|not/);
    assert.equal(planCommand({ command: "npm test" }, cwd, 10_000).mode, "shell");
});

test("exactly one of argv or command; sane timeouts", () => {
    const cwd = tempDir("cmd");
    assert.throws(() => planCommand({}, cwd, 1000), CommandError);
    assert.throws(() => planCommand({ argv: ["x"], command: "x" }, cwd, 1000), CommandError);
    assert.throws(() => planCommand({ argv: ["x"], timeoutSeconds: -1 }, cwd, 1000), /positive/);
    assert.equal(planCommand({ argv: [node], timeoutSeconds: 99_999 }, cwd, 1000).timeoutMs, 30 * 60_000);
    assert.equal(planCommand({ argv: [node] }, cwd, 120_000).timeoutMs, 120_000);
    void readFileSync;
});

test("a granted variable reaches the planned command and its approval, while the name filter still holds without a grant", async () => {
    const cwd = tempDir("cmd-granted");
    process.env.TOMVERSE_GRANT_FIXTURE_SECRET = "from-the-host-env";
    try {
        const withheld = planCommand({ argv: [node, "-e", "process.stdout.write(process.env.TOMVERSE_GRANT_FIXTURE_SECRET ?? 'absent')"] }, cwd, 10_000, ["TOMVERSE_GRANT_FIXTURE_SECRET"]);
        assert.equal(withheld.envNames.includes("TOMVERSE_GRANT_FIXTURE_SECRET"), false);
        assert.equal((await runCommand(withheld, never, undefined, ["TOMVERSE_GRANT_FIXTURE_SECRET"])).stdout, "absent");
        const granted = { TOMVERSE_GRANT_FIXTURE_SECRET: "approved-value" };
        const plan = planCommand({ argv: [node, "-e", "process.stdout.write(process.env.TOMVERSE_GRANT_FIXTURE_SECRET ?? 'absent')"] }, cwd, 10_000, [], granted);
        assert.equal(plan.envNames.includes("TOMVERSE_GRANT_FIXTURE_SECRET"), true, "the approval card lists the granted name");
        assert.equal((await runCommand(plan, never, undefined, [], undefined, granted)).stdout, "approved-value");
    } finally {
        delete process.env.TOMVERSE_GRANT_FIXTURE_SECRET;
    }
});

test("what a launch wrapper leaves for one start (a sandbox spec holding the environment) is removed when the program ends or cannot start", async () => {
    const { composeLaunch } = await import("../src/sandbox.js");
    const cwd = tempDir("cmd-cleanup");
    const plan = planCommand({ argv: [node, "-e", "process.stdout.write('ran')"] }, cwd, 10_000);
    const spec = join(cwd, "spec.json");
    const removed: string[] = [];
    const inner = (file: string, args: readonly string[]) => {
        writeFileSync(spec, "{}");
        return { file, args, cleanup: () => { removed.push("inner"); writeFileSync(spec, ""); } };
    };
    const outer = (file: string, args: readonly string[]) => ({ file, args, cleanup: () => removed.push("outer") });
    const result = await runCommand(plan, never, undefined, [], composeLaunch(inner, outer));
    assert.equal(result.stdout, "ran");
    assert.deepEqual(removed, ["inner", "outer"]);
    assert.equal(readFileSync(spec, "utf8"), "");
    removed.length = 0;
    const missing = await runCommand({ ...plan, file: join(cwd, "no-such-program.exe") }, never, undefined, [], composeLaunch(inner, outer));
    assert.ok(missing.spawnError || missing.exitCode !== 0);
    assert.deepEqual(removed, ["inner", "outer"], "a start that fails cleans up too");
});
