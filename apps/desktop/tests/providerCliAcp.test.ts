import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { permissionModes } from "../src/permission-contract";
import { acpArguments, acpPath, acpSafety, acpSecretPath, classifyAcpPermission, commandNamesCredential, insideProject, namesCredential, realPathOf, trackToolCall, type TrackedCall } from "../src/host/provider-cli-acp";
import { approvalRequestFor } from "../src/host/provider-cli-transcript";
import { cliExecEnvironment, credentialStartCard, runProviderCli, type CliApproval, type ExecEvent, type ExecRun } from "../src/host/provider-cli-exec";
import { remoteAnswerable } from "../src/host/remote-control";
import { desktopCodeEngineCopy } from "../../../locales/desktopCodeEngine";
import { desktopNativeCopy } from "../../../locales/desktopNative";
import { acpOwnRules, CLI_READ_ONLY_REFUSAL, CREDENTIAL_START_SHOWN, cliMayReadCredentials, cliReadOnlyRefused, cliRunsOwnRules, cliPermissionPlan, liveAcpProviders, liveCliFile, liveCliNames, liveCliProviderForModel, liveCliProviders, liveCliRunnable, providerConfigFolders,
  type LiveAcpProvider } from "../src/provider-cli-exec-contract";

const fakeAgent = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "fake-acp-agent.mjs");

// ------------------------------------------------------------------ contract

test("The six ACP CLIs are live routes of their own saved file, with the Claude Code permission plan", () => {
  assert.deepEqual([...liveAcpProviders], ["qwen", "xai", "moonshot", "mistral", "minimax", "google"]);
  for (const provider of liveAcpProviders) {
    assert.ok(liveCliProviders.includes(provider));
    assert.equal(liveCliFile[provider], provider);
    assert.equal(liveCliProviderForModel(`provider-cli:${provider}`), provider);
    assert.deepEqual(cliPermissionPlan(provider, "read_only"), { grants: "read_only", approvals: "none" });
    assert.deepEqual(cliPermissionPlan(provider, "ask"), { grants: "ask", approvals: "card" });
    assert.equal(cliPermissionPlan(provider, "auto_review").approvals, "card");
    assert.deepEqual(cliPermissionPlan(provider, "allow_all"), { grants: "allow_all", approvals: "card", notice: "cliAllowAllCommandsAsk" });
  }
  assert.deepEqual(liveAcpProviders.map((provider) => liveCliNames[provider]),
    ["Qwen Code", "Grok Build", "Kimi Code", "Mistral Vibe", "MiniMax Code", "Antigravity"]);
});

test("A saved file is runnable when it is the executable itself, never a release archive or an installation folder", () => {
  for (const provider of liveAcpProviders) assert.equal(liveCliRunnable(provider, { status: "userTrusted" }), true, provider);
  for (const provider of ["qwen", "mistral", "minimax"] as const) assert.equal(liveCliRunnable(provider, { status: "pathVerified" }), false, provider);
  for (const provider of ["xai", "moonshot", "google", "openai", "anthropic"] as const) assert.equal(liveCliRunnable(provider, { status: "pathVerified" }), true, provider);
  assert.equal(liveCliRunnable("qwen", { status: "versionUnverified" }), false);
  assert.equal(liveCliRunnable("qwen", { status: "checkRequired" }), false);
  assert.equal(liveCliRunnable("qwen", undefined), false);
});

test("Each CLI starts as an ACP agent with its permission mode forced on the command line where it has an option", () => {
  assert.deepEqual(acpArguments("qwen", "ask"), ["--acp", "--permission-mode", "default"]);
  assert.deepEqual(acpArguments("qwen", "read_only"), ["--acp", "--permission-mode", "dontAsk"]);
  assert.deepEqual(acpArguments("xai", "allow_all"), ["--permission-mode", "default", "--no-auto-update", "agent", "--no-leader", "stdio"]);
  assert.deepEqual(acpArguments("xai", "read_only"), ["--permission-mode", "dontAsk", "--no-auto-update", "agent", "--no-leader", "stdio"]);
  assert.deepEqual(acpArguments("moonshot", "ask"), ["acp"]);
  assert.deepEqual(acpArguments("mistral", "ask"), []);
  assert.deepEqual(acpArguments("minimax", "ask"), ["acp"]);
  assert.deepEqual(acpArguments("google", "ask"), ["acp", "--disable-telemetry"]);
  for (const provider of liveAcpProviders) for (const mode of permissionModes) {
    const args = acpArguments(provider, mode);
    assert.ok(!args.some((arg) => /yolo|auto-approve|bypass|skip-permissions|always-approve|dangerous|trust|--api-key|--gemini-dir|--agent-profile|approval-mode/i.test(arg)), `${provider} ${mode}`);
    // The list handed out is a copy, and Qwen Code's rejected option is never used.
    args.push("x");
    assert.ok(!acpArguments(provider, mode).includes("x"));
  }
});

test("The table of known permission modes names, for each CLI, the modes that ask and the ones that do not", () => {
  assert.deepEqual(acpSafety.mistral.known, ["ask", "accept-edits", "smart-approve", "auto-approve"]);
  assert.deepEqual(acpSafety.mistral.interactive, ["ask"]);
  assert.deepEqual(acpSafety.xai.known, []);
  assert.deepEqual(acpSafety.minimax.config, [{ id: "permissionMode", known: ["default", "auto", "bypassPermissions"], accepted: ["default"] }]);
  for (const provider of liveAcpProviders) {
    const rule = acpSafety[provider];
    for (const mode of [...rule.readOnly, ...rule.interactive]) assert.ok(rule.known.includes(mode), `${provider} ${mode}`);
    for (const mode of rule.interactive) assert.ok(!/yolo|auto|accept|bypass/i.test(mode) || mode === "default", `${provider} ${mode}`);
  }
});

test("The CLI gets its own home and sign-in and no Tomverse or provider key", () => {
  const env = { HOME: "/home/p", USERPROFILE: "C:\\Users\\p", PATH: "/usr/bin", TOMVERSE_CODE_KEY: "tvk", OPENAI_API_KEY: "sk", ANTHROPIC_API_KEY: "ak", GEMINI_API_KEY: "gk",
    MISTRAL_API_KEY: "mk", KIMI_CODE_HOME: "/elsewhere", QWEN_HOME: "/q", ELECTRON_RUN_AS_NODE: "1", CLAUDE_CONFIG_DIR: "/c", XAI_API_KEY: "xk" };
  for (const provider of liveAcpProviders) {
    const result = cliExecEnvironment(env, provider, "linux");
    assert.equal(result.HOME, "/home/p", provider);
    assert.equal(result.NO_COLOR, "1");
    for (const name of ["TOMVERSE_CODE_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "GEMINI_API_KEY", "MISTRAL_API_KEY", "XAI_API_KEY", "KIMI_CODE_HOME", "QWEN_HOME", "ELECTRON_RUN_AS_NODE"]) {
      assert.ok(!(name in result), `${provider} ${name}`);
    }
    // Claude Code's settings are not part of another CLI's run.
    assert.ok(!("CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC" in result) && !("DISABLE_AUTOUPDATER" in result), provider);
  }
  assert.equal(cliExecEnvironment(env, "google", "linux").AGY_CLI_DISABLE_AUTO_UPDATE, "true");
  assert.ok(!("AGY_CLI_DISABLE_AUTO_UPDATE" in cliExecEnvironment(env, "qwen", "linux")));
});

// ------------------------------------------------------------ credential paths

test("A provider CLI's settings and sign-in files are always refused, wherever they are written", () => {
  for (const folder of [".qwen", ".vibe", ".grok", ".kimi-code", ".minimax", ".minimax-code", ".gemini", ".codex", ".claude"]) assert.ok(providerConfigFolders.includes(folder as never), folder);
  const refused = [
    "C:\\Users\\p\\.qwen\\subscription_credentials.json", "C:\\Users\\p\\.qwen\\settings.json", "/home/p/.vibe/.env", "~/.vibe/config.toml", "/home/p/.grok/auth.json",
    "C:\\Users\\p\\.kimi-code\\credentials\\token.json", "/home/p/.gemini/antigravity-cli/state", "/home/p/.gemini/config", "/home/p/.codex/auth.json",
    "project/.claude/settings.json", "subscription_credentials.json", "oauth_creds.json", ".env", "keys/id_rsa", ".ssh/config", "x/.git/config", "my-api-key.txt",
    "%USERPROFILE%\\.QWEN\\x", ".q\u200bwen/x".replace(".q\u200bwen", ".qwen"),
  ];
  for (const path of refused) assert.ok(acpSecretPath(path), path);
  for (const path of ["src/app.ts", "docs/new.md", "notes.txt", "C:\\work\\project\\README.md", "lib/qwen-client.ts", "docs/vibe.md", "grok/index.ts"]) {
    assert.ok(!acpSecretPath(path), path);
  }
});

test("A path is inside the project only when it stays there after the folder's links are followed", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tomverse-acp-path-"));
  try {
    assert.ok(insideProject(join(directory, "docs", "new.md"), directory));
    assert.ok(insideProject("docs/new.md", directory));
    assert.ok(insideProject(directory, directory));
    assert.ok(!insideProject(join(directory, "..", "outside.md"), directory));
    assert.ok(!insideProject("../outside.md", directory));
    assert.ok(!insideProject(join(directory, "..", `${directory.split(/[\\/]/).pop()}-sibling`, "x"), directory));
    assert.ok(!insideProject("C:\\Windows\\system32\\x".replace("C:\\Windows\\system32\\x", process.platform === "win32" ? "C:\\Windows\\win.ini" : "/etc/passwd"), directory));
    assert.ok(!insideProject("a\u0000b", directory));
  } finally { await rm(directory, { recursive: true, force: true }); }
});

// ---------------------------------------------------------------- permissions

const options = [{ optionId: "allow", name: "Allow once", kind: "allow_once" }, { optionId: "always", name: "Always", kind: "allow_always" }, { optionId: "reject", name: "Reject", kind: "reject_once" }];
const request = (toolCall: object, extra: object = {}) => ({ sessionId: "s", toolCall: { toolCallId: "t1", status: "pending", ...toolCall }, options, ...extra });

test("Read only denies every write and command request without a card, and allows a read inside the project", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "tomverse-acp-perm-"));
  try {
    const plan = cliPermissionPlan("qwen", "read_only");
    const verdict = (toolCall: object) => classifyAcpPermission(request(toolCall), { cwd, plan }).verdict;
    assert.equal(verdict({ kind: "execute", title: "ls", rawInput: { command: "ls" } }), "deny");
    assert.equal(verdict({ kind: "edit", title: "Edit", locations: [{ path: join(cwd, "a.ts") }], content: [{ type: "diff", path: join(cwd, "a.ts"), oldText: "a", newText: "b" }] }), "deny");
    assert.equal(verdict({ kind: "delete", title: "Delete", locations: [{ path: join(cwd, "a.ts") }] }), "deny");
    assert.equal(verdict({ kind: "fetch", title: "Fetch https://example.com" }), "deny");
    assert.equal(verdict({ kind: "other", title: "mcp tool" }), "deny");
    assert.equal(verdict({ kind: "read", title: "Read a.ts", locations: [{ path: join(cwd, "a.ts") }] }), "allow");
    assert.equal(verdict({ kind: "search", title: "Search", rawInput: { pattern: "x", path: cwd } }), "allow");
    // A read or search that names no place is not allowed on its own.
    assert.equal(verdict({ kind: "search", title: "Search", rawInput: { pattern: "x" } }), "deny");
    assert.equal(verdict({ kind: "read", title: "Read" }), "deny");
    assert.equal(verdict({ kind: "think", title: "Think" }), "deny");
    assert.equal(verdict({ kind: "execute", title: "ls", rawInput: {} }), "deny");
    assert.equal(verdict({ kind: "read", title: "Read outside", locations: [{ path: join(cwd, "..", "x.txt") }] }), "deny");
    assert.equal(verdict({ kind: "read", title: "Read login", locations: [{ path: "/home/p/.qwen/subscription_credentials.json" }] }), "deny");
    // Only "allow once" is ever chosen.
    const read = classifyAcpPermission(request({ kind: "read", locations: [{ path: join(cwd, "a.ts") }] }), { cwd, plan });
    assert.equal(read.allowOption, "allow");
    assert.equal(read.rejectOption, "reject");
    const onlyAlways = classifyAcpPermission({ ...request({ kind: "read", locations: [{ path: join(cwd, "a.ts") }] }), options: [options[1]] }, { cwd, plan });
    assert.equal(onlyAlways.verdict, "deny");
    assert.equal(onlyAlways.allowOption, undefined);
  } finally { await rm(cwd, { recursive: true, force: true }); }
});

test("Ask and Auto review send every request to the card as what it is, a credential request with that reason", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "tomverse-acp-perm-"));
  try {
    for (const mode of ["ask", "auto_review"] as const) {
      const plan = cliPermissionPlan("moonshot", mode);
      const decide = (toolCall: object) => classifyAcpPermission(request(toolCall), { cwd, plan });
      const shell = decide({ kind: "execute", title: "Run tests", rawInput: { command: "npm test" } });
      assert.equal(shell.verdict, "ask");
      assert.equal(shell.approval.tool, "Bash");
      assert.deepEqual(shell.approval.input, { command: "npm test", description: "Run tests" });
      // The agent sometimes sends its arguments as a JSON string.
      assert.equal(decide({ kind: "execute", title: "t", rawInput: JSON.stringify({ command: "ls -la" }) }).approval.input.command, "ls -la");
      const created = decide({ kind: "edit", title: "Write", content: [{ type: "diff", path: join(cwd, "n.md"), oldText: null, newText: "hello" }] });
      assert.deepEqual([created.verdict, created.approval.tool, created.approval.input], ["ask", "Write", { file_path: join(cwd, "n.md"), content: "hello" }]);
      const changed = decide({ kind: "edit", title: "Edit", content: [{ type: "diff", path: join(cwd, "n.md"), oldText: "a", newText: "b" }] });
      assert.deepEqual([changed.approval.tool, changed.approval.input.old_string, changed.approval.input.new_string], ["Edit", "a", "b"]);
      const several = decide({ kind: "edit", title: "Edit two", content: [{ type: "diff", path: "a", oldText: "1", newText: "2" }, { type: "diff", path: "b", oldText: null, newText: "3" }] });
      assert.equal(several.approval.tool, "MultiEdit");
      const other = decide({ kind: "fetch", title: "Fetch docs", rawInput: { url: "https://example.com" } });
      assert.equal(other.verdict, "ask");
      assert.equal(other.approval.tool, "Fetch docs");
      assert.deepEqual(other.approval.input, { kind: "fetch", title: "Fetch docs", rawInput: { url: "https://example.com" } });
      for (const credential of [
        { kind: "edit", title: "Write", locations: [{ path: "/home/p/.qwen/subscription_credentials.json" }] },
        { kind: "read", title: "Read", rawInput: { path: "/home/p/.grok/auth.json" } },
        { kind: "execute", title: "cat", rawInput: { command: "cat ~/.vibe/.env" } },
        { kind: "other", title: "x", rawInput: { files: ["a.ts", ".gemini/antigravity-cli/token"] } },
        { kind: "edit", title: "Write", content: [{ type: "diff", path: ".env", oldText: null, newText: "A=1" }] },
      ]) {
        // A credential name goes to the card with that reason, never refused unseen (owner decision 2026-12-07).
        const asked = decide(credential);
        assert.equal(asked.verdict, "ask", JSON.stringify(credential));
        assert.deepEqual([asked.approval.refused, asked.approval.credentialNamed], [undefined, true], JSON.stringify(credential));
      }
      // A command named only in its title has no command text to show: that refuses it, whatever the title names.
      assert.equal(decide({ kind: "execute", title: "cat ~/.kimi-code/credentials/x" }).verdict, "refuse");
    }
  } finally { await rm(cwd, { recursive: true, force: true }); }
});

test("Allow all approves only a file edit inside the project; commands, network and anything outside still ask", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "tomverse-acp-perm-"));
  try {
    const plan = cliPermissionPlan("mistral", "allow_all");
    const decide = (toolCall: object) => classifyAcpPermission(request(toolCall), { cwd, plan }).verdict;
    const diff = (path: string) => [{ type: "diff", path, oldText: "a", newText: "b" }];
    assert.equal(decide({ kind: "edit", title: "Edit", locations: [{ path: join(cwd, "src", "a.ts") }], content: diff(join(cwd, "src", "a.ts")) }), "allow");
    assert.equal(decide({ kind: "edit", title: "Edit", locations: [{ path: "src/a.ts" }] }), "allow");
    assert.equal(decide({ kind: "edit", title: "Edit", locations: [{ path: join(cwd, "..", "a.ts") }], content: diff(join(cwd, "..", "a.ts")) }), "ask");
    assert.equal(decide({ kind: "edit", title: "Edit", locations: [{ path: join(cwd, "a.ts") }, { path: join(cwd, "..", "b.ts") }] }), "ask");
    assert.equal(decide({ kind: "edit", title: "Edit" }), "ask");
    assert.equal(decide({ kind: "edit", title: "Edit", rawInput: { path: join(cwd, "a.ts"), command: "rm -rf x" } }), "ask");
    assert.equal(decide({ kind: "execute", title: "ls", rawInput: { command: "ls" } }), "ask");
    assert.equal(decide({ kind: "delete", title: "Delete", locations: [{ path: join(cwd, "a.ts") }] }), "ask");
    assert.equal(decide({ kind: "move", title: "Move", locations: [{ path: join(cwd, "a.ts") }] }), "ask");
    assert.equal(decide({ kind: "fetch", title: "Fetch" }), "ask");
    assert.equal(decide({ kind: "read", title: "Read", locations: [{ path: join(cwd, "a.ts") }] }), "ask");
    // A credential file is never allowed without the card, Allow all included: it is asked.
    assert.equal(decide({ kind: "edit", title: "Edit", locations: [{ path: join(cwd, ".env") }], content: diff(join(cwd, ".env")) }), "ask");
    assert.equal(decide({ kind: "edit", title: "Edit", locations: [{ path: "/home/p/.vibe/.env" }] }), "ask");
    // No "allow once" option, no automatic yes.
    assert.equal(classifyAcpPermission({ ...request({ kind: "edit", locations: [{ path: "a.ts" }] }), options: [options[2]] }, { cwd, plan }).verdict, "ask");
  } finally { await rm(cwd, { recursive: true, force: true }); }
});

test("A command request without command text is refused unseen: the title is never taken for the command", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "tomverse-acp-perm-"));
  try {
    for (const mode of ["ask", "auto_review", "allow_all"] as const) {
      const plan = cliPermissionPlan("qwen", mode);
      for (const toolCall of [{ kind: "execute", title: "rm -rf build" }, { kind: "execute", title: "rm -rf build", rawInput: {} }, { kind: "execute", title: "ls", rawInput: { command: "  " } },
        { kind: "execute", title: "ls", rawInput: { command: 7 } }, { kind: "execute", title: "ls", rawInput: "not json" }]) {
        const decision = classifyAcpPermission(request(toolCall), { cwd, plan });
        assert.equal(decision.verdict, "refuse", `${mode} ${JSON.stringify(toolCall)}`);
        assert.equal(decision.approval.refused, true);
      }
      const words = classifyAcpPermission(request({ kind: "execute", title: "List", rawInput: { command: ["ls", "-la"] } }), { cwd, plan });
      assert.equal(words.verdict, "ask");
      assert.equal(words.approval.input.command, "ls -la");
      // A list whose words would read differently once joined is no command the card can show: it is refused, never shown.
      for (const command of [["rm", "-rf", "a b"], ["echo", ""], ["echo", "a;b"], ["cat", "it's"], ["ls", "*"], ["echo", "$HOME"], ["echo", "a\tb"],
        ["FOO=bar", "command"], ["echo", "%TEMP%"], ["echo", "a^&b"]]) {
        const decision = classifyAcpPermission(request({ kind: "execute", title: "Run", rawInput: { command } }), { cwd, plan });
        assert.deepEqual([decision.verdict, decision.approval.refused], ["refuse", true], `${mode} ${JSON.stringify(command)}`);
      }
      const plain = classifyAcpPermission(request({ kind: "execute", title: "Run", rawInput: { command: ["git", "log", "--format=oneline", "-n", "5", "src/a.ts"] } }), { cwd, plan });
      assert.equal(plain.approval.input.command, "git log --format=oneline -n 5 src/a.ts");
    }
    // The credential check reads the command itself, not its description.
    const plan = cliPermissionPlan("qwen", "ask");
    assert.equal(classifyAcpPermission(request({ kind: "execute", title: "Show the build log", rawInput: { command: "type %USERPROFILE%\\.qwen\\settings.json" } }), { cwd, plan }).approval.credentialNamed, true);
    assert.equal(classifyAcpPermission(request({ kind: "execute", title: "cat ~/.vibe/.env", rawInput: { command: "ls" } }), { cwd, plan }).verdict, "ask");
    assert.equal(classifyAcpPermission(request({ kind: "execute", title: "x" }), { cwd, plan: cliPermissionPlan("qwen", "read_only") }).verdict, "deny");
  } finally { await rm(cwd, { recursive: true, force: true }); }
});

test("A read or search that names no place is denied in Read only and goes to the card, whole, in Ask", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "tomverse-acp-perm-"));
  try {
    const bare = { kind: "search", title: "Search the project", rawInput: { pattern: "TODO", glob: "**/*.ts" } };
    assert.equal(classifyAcpPermission(request(bare), { cwd, plan: cliPermissionPlan("moonshot", "read_only") }).verdict, "deny");
    for (const mode of ["ask", "auto_review", "allow_all"] as const) {
      const decision = classifyAcpPermission(request(bare), { cwd, plan: cliPermissionPlan("moonshot", mode) });
      assert.equal(decision.verdict, "ask", mode);
      assert.deepEqual(decision.approval.input, { kind: "search", title: "Search the project", rawInput: { pattern: "TODO", glob: "**/*.ts" } });
    }
  } finally { await rm(cwd, { recursive: true, force: true }); }
});

test("A link in the project that leads to a credential file is asked whatever it is called, and one that leads outside is not inside", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "tomverse-acp-link-"));
  try {
    const cwd = join(root, "project");
    const home = join(root, "home");
    await mkdir(join(cwd, "docs"), { recursive: true });
    await mkdir(join(home, ".qwen"), { recursive: true });
    await writeFile(join(home, ".qwen", "subscription_credentials.json"), "{}");
    await writeFile(join(cwd, "notes.txt"), "n");
    const made: string[] = [];
    // A folder link (a junction on Windows) needs no privilege; a file link may not be allowed here.
    try { await symlink(join(home, ".qwen"), join(cwd, "docs", "settings"), process.platform === "win32" ? "junction" : "dir"); made.push("folder"); } catch { /* not supported here */ }
    try { await symlink(join(home, ".qwen", "subscription_credentials.json"), join(cwd, "readme-copy.txt"), "file"); made.push("file"); } catch { /* not supported here */ }
    if (made.length === 0) { t.skip("This system does not allow links."); return; }
    const plans = { ask: cliPermissionPlan("moonshot", "ask"), read_only: cliPermissionPlan("moonshot", "read_only"), allow_all: cliPermissionPlan("moonshot", "allow_all") };
    const targets = [...(made.includes("folder") ? ["docs/settings/anything.json", "docs/settings"] : []), ...(made.includes("file") ? ["readme-copy.txt"] : [])];
    for (const target of targets) {
      assert.ok(namesCredential(target, cwd), target);
      assert.ok(!insideProject(target, cwd), target);
      for (const toolCall of [{ kind: "read", locations: [{ path: target }] }, { kind: "edit", title: "Edit", locations: [{ path: join(cwd, target) }] }, { kind: "search", rawInput: { path: target } }]) {
        assert.equal(classifyAcpPermission(request(toolCall), { cwd, plan: plans.ask }).approval.credentialNamed, true, `${target} ask`);
        assert.equal(classifyAcpPermission(request(toolCall), { cwd, plan: plans.allow_all }).verdict, "ask", `${target} allow_all`);
        assert.equal(classifyAcpPermission(request(toolCall), { cwd, plan: plans.read_only }).verdict, "deny", `${target} read_only`);
      }
    }
    // A link whose target does not exist yet (here outside the project) is neither inside nor allowed: where it leads is unknown.
    const dangling: string[] = [];
    try { await symlink(join(root, "outside-folder"), join(cwd, "gone"), process.platform === "win32" ? "junction" : "dir"); dangling.push("gone/new.txt"); } catch { /* not supported here */ }
    try { await symlink(join(root, "outside.txt"), join(cwd, "later.txt"), "file"); dangling.push("later.txt"); } catch { /* not supported here */ }
    for (const target of dangling) {
      assert.equal(realPathOf(target, cwd), null, target);
      assert.ok(!insideProject(target, cwd), target);
      const unknown = classifyAcpPermission(request({ kind: "edit", title: "Edit", locations: [{ path: join(cwd, target) }] }), { cwd, plan: plans.allow_all });
      assert.deepEqual([unknown.verdict, unknown.approval.credentialNamed], ["ask", true], target);
    }
    // An ordinary path next to them is not.
    assert.ok(!namesCredential("notes.txt", cwd));
    assert.ok(!namesCredential("docs/new.md", cwd));
    assert.ok(insideProject("docs/new.md", cwd));
    assert.equal(classifyAcpPermission(request({ kind: "edit", locations: [{ path: "docs/new.md" }] }), { cwd, plan: plans.allow_all }).verdict, "allow");
    // The real path keeps the part that does not exist yet.
    const real = realPathOf("docs/not/yet.md", cwd);
    assert.ok(real?.endsWith(join("docs", "not", "yet.md")));
    assert.equal(realPathOf(`a${String.fromCharCode(1)}b`, cwd), null);
  } finally { await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
});

test("A project that lives under a provider settings folder name is not refused as a whole", async () => {
  const root = await mkdtemp(join(tmpdir(), "tomverse-acp-home-"));
  try {
    const cwd = join(root, ".claude", "worktrees", "app");
    await mkdir(join(cwd, "src"), { recursive: true });
    assert.ok(!namesCredential("src/a.ts", cwd));
    assert.ok(!namesCredential(join(cwd, "src", "a.ts"), cwd));
    assert.ok(namesCredential(join(cwd, ".claude", "settings.json"), cwd));
    assert.equal(classifyAcpPermission(request({ kind: "edit", locations: [{ path: join(cwd, "src", "a.ts") }] }), { cwd, plan: cliPermissionPlan("qwen", "allow_all") }).verdict, "allow");
    // Allow all approves on its own an edit whose every target is known and inside the project; what it writes is the person's
    // choice. An argument outside the card's fields may name another target, so it asks.
    const allowAll = { cwd, plan: cliPermissionPlan("qwen", "allow_all") };
    const write = (rawInput: Record<string, unknown>) => classifyAcpPermission(request({ kind: "edit", title: "Write", locations: [{ path: join(cwd, "src", "a.ts") }], rawInput }), allowAll);
    assert.equal(write({ path: "src/a.ts", content: "x" }).verdict, "allow");
    assert.equal(write({ path: "src/a.ts", content: "x", overwrite: true }).verdict, "allow", "how to write, not where");
    const moved = write({ path: "src/a.ts", content: "x", destination_path: "../outside.txt" });
    assert.equal(moved.verdict, "ask");
    assert.deepEqual(moved.approval.input.otherArguments, { destination_path: "../outside.txt" });
  } finally { await rm(root, { recursive: true, force: true }); }
});

// ---------------------------------------------------- the requests of the real CLIs

const vibeOptions = [{ optionId: "a", name: "Allow once", kind: "allow_once" }, { optionId: "b", name: "Always", kind: "allow_always" },
  { optionId: "c", name: "Always, permanently", kind: "allow_always_permanent" }, { optionId: "d", name: "Reject", kind: "reject_once" }];
const tracking = (updates: Array<[string, object]>) => {
  const calls = new Map<string, TrackedCall>();
  for (const [id, update] of updates) trackToolCall(calls, id, update as Record<string, unknown>);
  return calls;
};
const chunk = (text: string) => ({ content: [{ type: "content", content: { type: "text", text } }] });

test("A tracked call whose latest rawInput cannot be read is refused until a readable one comes", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "tomverse-acp-unread-"));
  try {
    const plan = cliPermissionPlan("mistral", "allow_all");
    const ask = (calls: Map<string, TrackedCall>) => classifyAcpPermission({ sessionId: "s", toolCall: { toolCallId: "w" }, options: vibeOptions }, { cwd, plan, tracked: calls.get("w") });
    const start = { title: "Writing a.txt", kind: "edit", locations: [{ path: join(cwd, "a.txt") }], rawInput: { filePath: "a.txt", content: "hi" } };
    assert.equal(ask(tracking([["w", start]])).verdict, "allow");
    for (const rawInput of [null, "{not json", 7]) {
      // Arguments that were readable, then reported as unreadable: neither the earlier ones nor streamed text stand in for them.
      assert.equal(ask(tracking([["w", start], ["w", { rawInput, ...chunk('{"filePath":"a.txt","content":"hi"}') }]])).verdict, "refuse", JSON.stringify(rawInput));
      // A readable rawInput afterwards makes the arguments known again.
      assert.equal(ask(tracking([["w", { ...start, rawInput }], ["w", { rawInput: start.rawInput }]])).verdict, "allow", JSON.stringify(rawInput));
    }
  } finally { await rm(cwd, { recursive: true, force: true }); }
});

test("Vibe asks with only the call's id: what its earlier tool_call said is what the card and the checks use", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "tomverse-acp-vibe-"));
  try {
    const calls = tracking([
      ["effect-1", { title: "Writing hello.txt", kind: "edit", content: [{ path: "hello.txt", newText: "hi", type: "diff" }], locations: [{ path: join(cwd, "hello.txt") }], rawInput: { filePath: "hello.txt", content: "hi" } }],
      ["effect-2", { title: "bash: printf 'hi' > hello.txt && cat hello.txt", kind: "execute", rawInput: { command: "printf 'hi' > hello.txt && cat hello.txt" } }],
      ["effect-3", { title: "Writing the login", kind: "edit", locations: [{ path: "/home/p/.vibe/.env" }], rawInput: { filePath: "/home/p/.vibe/.env", content: "x" } }],
    ]);
    const ask = (id: string, mode: "read_only" | "ask" | "allow_all") => classifyAcpPermission({ sessionId: "s", toolCall: { toolCallId: id }, options: vibeOptions },
      { cwd, plan: cliPermissionPlan("mistral", mode), tracked: calls.get(id) });
    const edit = ask("effect-1", "ask");
    assert.equal(edit.verdict, "ask");
    assert.deepEqual([edit.approval.tool, edit.approval.input], ["Write", { file_path: "hello.txt", content: "hi" }]);
    // Only "allow once" is ever chosen: not "always", not "always, permanently".
    assert.deepEqual([edit.allowOption, edit.rejectOption], ["a", "d"]);
    assert.equal(ask("effect-1", "allow_all").verdict, "allow");
    assert.equal(ask("effect-1", "read_only").verdict, "deny");
    const bash = ask("effect-2", "ask");
    assert.deepEqual([bash.verdict, bash.approval.tool, bash.approval.input.command], ["ask", "Bash", "printf 'hi' > hello.txt && cat hello.txt"]);
    assert.equal(ask("effect-2", "allow_all").verdict, "ask", "a command still asks in Allow all");
    // A credential file the earlier call named is asked with that reason, in Allow all too.
    assert.equal(ask("effect-3", "allow_all").verdict, "ask");
    assert.equal(ask("effect-3", "ask").approval.credentialNamed, true);
    // A request that says nothing, with nothing tracked, is refused without a card (denied in Read only).
    for (const mode of ["ask", "auto_review", "allow_all"] as const) {
      const empty = classifyAcpPermission({ sessionId: "s", toolCall: { toolCallId: "effect-ghost" }, options: vibeOptions }, { cwd, plan: cliPermissionPlan("mistral", mode) });
      assert.deepEqual([empty.verdict, empty.approval.refused], ["refuse", true], mode);
    }
    assert.equal(classifyAcpPermission({ sessionId: "s", toolCall: { toolCallId: "x" }, options: vibeOptions }, { cwd, plan: cliPermissionPlan("mistral", "read_only") }).verdict, "deny");
  } finally { await rm(cwd, { recursive: true, force: true }); }
});

test("Kimi streams a call's arguments as JSON text before it asks: a whole object is the call's input, anything else is not", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "tomverse-acp-kimi-"));
  try {
    const calls = tracking([
      ["0:tool_1", { title: "Write", kind: "edit", status: "pending" }], ["0:tool_1", chunk('{"path":"hello.txt",')], ["0:tool_1", chunk('"content":"hi"}')],
      ["0:tool_2", { title: "Bash", kind: "execute", status: "pending" }], ["0:tool_2", chunk('{"command":')], ["0:tool_2", chunk('"ls -la"}')],
      ["0:tool_3", { title: "Bash", kind: "execute", status: "pending" }], ["0:tool_3", chunk('{"command":"ls')],
      ["0:tool_4", { title: "Write", kind: "edit", status: "pending" }], ["0:tool_4", chunk('{"path":"/home/p/.kimi-code/credentials/x","content":"x"}')],
      // A CLI that repeats the whole text in each update.
      ["0:tool_5", { title: "Write", kind: "edit" }], ["0:tool_5", chunk('{"path":"a.md"')], ["0:tool_5", chunk('{"path":"a.md","content":"A"}')],
      ["0:tool_6", { title: "Bash", kind: "execute" }], ["0:tool_6", chunk("[1, 2]")],
    ]);
    const ask = (id: string, title: string, mode: "read_only" | "ask" | "allow_all") => classifyAcpPermission({ sessionId: "s", options: vibeOptions,
      toolCall: { toolCallId: id, title, content: [{ type: "content", content: { type: "text", text: `Requesting approval to ${title}` } }] } },
    { cwd, plan: cliPermissionPlan("moonshot", mode), tracked: calls.get(id) });
    const write = ask("0:tool_1", "Write", "ask");
    assert.deepEqual([write.verdict, write.approval.tool, write.approval.input], ["ask", "Write", { file_path: "hello.txt", content: "hi" }]);
    assert.equal(ask("0:tool_1", "Write", "allow_all").verdict, "allow");
    assert.equal(ask("0:tool_1", "Write", "read_only").verdict, "deny");
    const bash = ask("0:tool_2", "Bash", "ask");
    assert.deepEqual([bash.verdict, bash.approval.tool, bash.approval.input.command], ["ask", "Bash", "ls -la"]);
    // Text that is not yet, or not at all, one JSON object is not used: a command with no command text is refused.
    assert.equal(ask("0:tool_3", "Bash", "ask").verdict, "refuse");
    assert.equal(ask("0:tool_6", "Bash", "ask").verdict, "refuse");
    assert.deepEqual([ask("0:tool_4", "Write", "allow_all").verdict, ask("0:tool_4", "Write", "allow_all").approval.credentialNamed], ["ask", true]);
    const again = ask("0:tool_5", "Write", "ask");
    assert.deepEqual(again.approval.input, { file_path: "a.md", content: "A" });
    // The request's own text ("Requesting approval...") is never taken for the call's input.
    assert.equal(classifyAcpPermission({ sessionId: "s", options: vibeOptions, toolCall: { toolCallId: "0:new", title: "Write", content: [{ type: "content", content: { type: "text", text: '{"path":"x"}' } }] } },
      { cwd, plan: cliPermissionPlan("moonshot", "allow_all") }).approval.input.rawInput, undefined);
  } finally { await rm(cwd, { recursive: true, force: true }); }
});

test("Antigravity names its arguments in its own way and sends options with no kind", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "tomverse-acp-agy-"));
  try {
    const bare = [{ optionId: "allow", name: "Allow" }, { optionId: "deny", name: "Deny" }];
    const bash = classifyAcpPermission({ sessionId: "s", options: bare, toolCall: { name: "run_command", kind: "execute", title: "echo hi", args: { CommandLine: "echo hi" },
      rawInput: { CommandLine: "echo hi", WaitMsBeforeAsync: 5000, toolSummary: "Print hi" } } }, { cwd, plan: cliPermissionPlan("google", "ask") });
    assert.deepEqual([bash.verdict, bash.approval.tool, bash.allowOption, bash.rejectOption], ["ask", "Bash", "allow", "deny"]);
    // Every field of the request is on the card.
    assert.deepEqual(bash.approval.input, { command: "echo hi", otherArguments: { WaitMsBeforeAsync: 5000, toolSummary: "Print hi" } });
    // `args` repeats part of `rawInput`; anything it says that `rawInput` does not (another command, another file) refuses the request.
    for (const args of [{ CommandLine: "type ~/.gemini/config" }, { CommandLine: "echo hi", Cwd: "/" }, "not json"]) {
      const twice = classifyAcpPermission({ sessionId: "s", options: bare, toolCall: { name: "run_command", kind: "execute", title: "echo hi", args,
        rawInput: { CommandLine: "echo hi", WaitMsBeforeAsync: 5000 } } }, { cwd, plan: cliPermissionPlan("google", "ask") });
      assert.equal(twice.verdict, "refuse", JSON.stringify(args));
    }
    // A rawInput that cannot be read is not replaced by a harmless args.
    for (const rawInput of ["{not json", 42, ["CommandLine", "echo hi"], "", null]) {
      const unread = classifyAcpPermission({ sessionId: "s", options: bare, toolCall: { name: "run_command", kind: "execute", title: "echo hi", args: { CommandLine: "echo hi" }, rawInput } },
        { cwd, plan: cliPermissionPlan("google", "ask") });
      assert.equal(unread.verdict, "refuse", JSON.stringify(rawInput));
    }
    const outside = classifyAcpPermission({ sessionId: "s", options: bare, toolCall: { name: "write_file", kind: "edit", args: { Path: join(cwd, "..", "outside.txt") },
      rawInput: { Content: "hi", Path: join(cwd, "hello.txt") } } }, { cwd, plan: cliPermissionPlan("google", "allow_all") });
    assert.equal(outside.verdict, "refuse");
    const write = classifyAcpPermission({ sessionId: "s", options: bare, toolCall: { name: "write_file", kind: "edit", rawInput: { Content: "hi", Overwrite: true, Path: join(cwd, "hello.txt") } } },
      { cwd, plan: cliPermissionPlan("google", "allow_all") });
    assert.equal(write.verdict, "allow");
    const card = classifyAcpPermission({ sessionId: "s", options: bare, toolCall: { name: "write_file", kind: "edit", rawInput: { Content: "hi", Overwrite: true, Path: join(cwd, "hello.txt") } } },
      { cwd, plan: cliPermissionPlan("google", "ask") });
    assert.deepEqual([card.approval.tool, card.approval.input], ["Write", { file_path: join(cwd, "hello.txt"), content: "hi", otherArguments: { Overwrite: true } }]);
    for (const toolCall of [{ kind: "edit", rawInput: { Content: "x", Path: "/home/p/.gemini/antigravity-cli/state" } }, { kind: "execute", rawInput: { CommandLine: "type ~/.gemini/config" } }]) {
      const asked = classifyAcpPermission({ sessionId: "s", options: bare, toolCall }, { cwd, plan: cliPermissionPlan("google", "ask") });
      assert.deepEqual([asked.verdict, asked.approval.credentialNamed], ["ask", true]);
    }
    // Options that carry a kind of their own are not guessed from their ids.
    const named = classifyAcpPermission({ sessionId: "s", toolCall: { kind: "read", rawInput: { Path: join(cwd, "a") } }, options: [{ optionId: "allow", kind: "allow_always" }, { optionId: "deny", kind: "reject_always" }] },
      { cwd, plan: cliPermissionPlan("google", "ask") });
    assert.deepEqual([named.allowOption, named.rejectOption], [undefined, undefined]);
  } finally { await rm(cwd, { recursive: true, force: true }); }
});

test("Antigravity's edit_file Target and Replacement are the edit's old and new text, so a long edit is shown and Allow all runs it", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "tomverse-acp-agy-edit-"));
  try {
    const bare = [{ optionId: "allow", name: "Allow" }, { optionId: "deny", name: "Deny" }];
    const file = join(cwd, "answer.test.ts");
    const target = "import test from \"node:test\";\n\ntest(\"first\", () => {});\n";
    // The shape Antigravity saved for the edit that was refused on 2026-12-07: a 5,266-character replacement of a whole test file.
    const replacement = target + "\n" + "test(\"more\", () => { /* case */ });\n".repeat(150);
    assert.ok(replacement.length > 4_000);
    const edit = (plan: Parameters<typeof cliPermissionPlan>[1], rawInput: Record<string, unknown>, content?: unknown[], provider: LiveAcpProvider = "google") =>
      classifyAcpPermission({ sessionId: "s", options: bare, toolCall: { name: "edit_file", kind: "edit", rawInput, ...(content ? { content } : {}) } },
        { cwd, plan: cliPermissionPlan(provider, plan), provider });
    const rawInput = { Path: file, Target: target, Replacement: replacement };
    assert.equal(edit("allow_all", rawInput).verdict, "allow");
    const asked = edit("ask", rawInput);
    assert.deepEqual([asked.verdict, asked.approval.tool, asked.approval.input], ["ask", "Edit", { file_path: file, old_string: target, new_string: replacement }]);
    assert.equal(asked.approval.credentialNamed, undefined);
    const card = approvalRequestFor(asked.approval, cwd, (text) => text);
    assert.deepEqual(card?.files?.map(({ path, before, after }) => ({ path, before, after })), [{ path: file, before: target, after: replacement }]);
    // A diff of the whole file is the same edit when replacing the target in it gives its new text; any other diff is refused.
    const whole = { type: "diff", path: file, oldText: "// head\n" + target, newText: "// head\n" + replacement };
    assert.equal(edit("ask", rawInput, [whole]).verdict, "ask");
    assert.equal(edit("ask", rawInput, [{ ...whole, newText: whole.newText + "// more" }]).verdict, "refuse");
    assert.equal(edit("ask", rawInput, [{ ...whole, oldText: whole.oldText + target }]).verdict, "refuse");
    // Only Antigravity's exact shape reads Target as text. Anywhere else a Target is a path (where a move goes), and one outside
    // the project is not allowed without the person: from another CLI, with another argument, or without a Replacement.
    const outside = join(cwd, "..", "moved.ts");
    for (const [rawInput, provider] of [
      [{ Path: file, Target: outside, Replacement: "x" }, "qwen"],
      [{ Path: file, Target: outside, Replacement: "x" }, undefined],
      [{ Path: file, Target: outside, Replacement: "x", Overwrite: true }, "google"],
      [{ path: file, target: outside, replacement: "x" }, "google"],
      [{ Path: file, Target: outside }, "google"],
    ] as const) {
      const other = classifyAcpPermission({ sessionId: "s", options: bare, toolCall: { kind: "edit", rawInput } },
        { cwd, plan: cliPermissionPlan(provider ?? "google", "allow_all"), ...(provider ? { provider } : {}) });
      assert.notEqual(other.verdict, "allow", JSON.stringify([rawInput, provider]));
    }
  } finally { await rm(cwd, { recursive: true, force: true }); }
});

test("a Windows file URI path from an ACP agent names the file itself", () => {
  assert.equal(acpPath("/H:/Project/app/src/a.ts", "win32"), "H:/Project/app/src/a.ts");
  assert.equal(acpPath("/h:\\Project\\a.ts", "win32"), "h:\\Project\\a.ts");
  for (const path of ["H:/Project/a.ts", "/home/p/a.ts", "/H:", "//H:/a"]) assert.equal(acpPath(path, "win32"), path);
  assert.equal(acpPath("/H:/Project/a.ts", "linux"), "/H:/Project/a.ts");
});

test("MiniMax Code reports a call's arguments in an update after the call, and the request's own fields win over what was tracked", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "tomverse-acp-minimax-"));
  try {
    const calls = tracking([
      ["m1", { title: "write", name: "write", kind: "edit" }], ["m1", { rawInput: { path: "hello.txt", content: "hi" } }],
      ["m2", { title: "bash", kind: "execute" }], ["m2", { rawInput: { command: "od -c notes.md | head -5" } }],
      ["m3", { title: "bash", kind: "execute", rawInput: { command: "cat ~/.minimax/auth.json" } }],
      ["m4", { title: "bash", kind: "execute", rawInput: { command: "ls" } }],
    ]);
    const ask = (toolCall: object, mode: "ask" | "allow_all", id: string) => classifyAcpPermission({ sessionId: "s", options: vibeOptions, toolCall: { toolCallId: id, ...toolCall } },
      { cwd, plan: cliPermissionPlan("minimax", mode), tracked: calls.get(id) });
    const write = ask({ title: "write", kind: "edit" }, "ask", "m1");
    assert.deepEqual([write.verdict, write.approval.tool, write.approval.input], ["ask", "Write", { file_path: "hello.txt", content: "hi" }]);
    assert.equal(ask({ title: "write", kind: "edit" }, "allow_all", "m1").verdict, "allow");
    const bash = ask({ title: "bash", kind: "execute" }, "ask", "m2");
    assert.deepEqual([bash.verdict, bash.approval.input.command], ["ask", "od -c notes.md | head -5"]);
    // The request's command wins on the card, and the tracked one is checked too.
    assert.equal(ask({ kind: "execute", rawInput: { command: "pwd" } }, "ask", "m4").approval.input.command, "pwd");
    assert.equal(ask({ kind: "execute", rawInput: { command: "pwd" } }, "ask", "m3").verdict, "refuse");
    assert.equal(ask({ kind: "execute", rawInput: { command: "cat ~/.minimax-code/x" } }, "ask", "m4").verdict, "refuse");
    // A request that names a different place than the card shows for the call (here the call announced hello.txt) is refused.
    const moved = classifyAcpPermission({ sessionId: "s", options: vibeOptions, toolCall: { toolCallId: "m1", kind: "edit", locations: [{ path: join(cwd, "..", "elsewhere.txt") }] } },
      { cwd, plan: cliPermissionPlan("minimax", "allow_all"), tracked: calls.get("m1") });
    assert.equal(moved.verdict, "refuse");
  } finally { await rm(cwd, { recursive: true, force: true }); }
});

// ----------------------------------------------------------------- the process

async function withProject<T>(body: (directory: string) => Promise<T>) {
  const directory = await mkdtemp(join(tmpdir(), "tomverse-provider-acp-"));
  try {
    await mkdir(join(directory, "docs"));
    await writeFile(join(directory, "notes.txt"), "Project notes\n");
    return await body(directory);
  } finally { await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
}

type Session = { modes?: { current: string; available: string[] } | null; config?: Record<string, string>; modeOption?: boolean; setMode?: string; setConfig?: string; flipTo?: string; sneakTo?: string; earlyMode?: string; earlyFlood?: boolean };
const modesOf = (provider: LiveAcpProvider, current: string) => ({ current, available: [...acpSafety[provider].known] });
/** What each CLI reports when it starts in a mode that asks, and in the mode it really starts in (Vibe: accept-edits; MiniMax Code: permissionMode auto). */
const safeSession: Record<LiveAcpProvider, Session> = {
  qwen: { modes: modesOf("qwen", "default"), modeOption: false }, xai: { modes: null }, moonshot: { modes: modesOf("moonshot", "default") },
  mistral: { modes: modesOf("mistral", "ask") }, minimax: { modes: modesOf("minimax", "default"), config: { permissionMode: "default" } }, google: { modes: modesOf("google", "default") },
};
const unsafeSession: Record<LiveAcpProvider, Session> = {
  qwen: { modes: modesOf("qwen", "yolo"), modeOption: false }, xai: { modes: null }, moonshot: { modes: modesOf("moonshot", "yolo") },
  mistral: { modes: modesOf("mistral", "accept-edits") }, minimax: { modes: modesOf("minimax", "default"), config: { permissionMode: "auto" } }, google: { modes: modesOf("google", "accept-edits") },
};

test("Kimi reports its current plan and only identifies a read after the tool completes", async () => {
  await withProject(async directory => {
    const run = acpRun(directory, { scenario: "progress" }, { provider: "moonshot" });
    const result = await runProviderCli(run);
    assert.equal(result.status, "completed");
    assert.deepEqual(run.events.find(event => event.type === "checklist"), { type: "checklist", steps: [
      { title: "Review the request", status: "completed" }, { title: "Read the marker", status: "in_progress" },
    ] });
    const reads = run.events.flatMap(event => event.type === "tool" && event.readPath ? [[event.state, event.readPath]] : []);
    assert.deepEqual(reads, [["done", "notes.txt"]]);
  });
});

function acpRun(directory: string, scenario: object, overrides: Partial<ExecRun> = {}): ExecRun & { events: ExecEvent[] } {
  const events: ExecEvent[] = [];
  const provider = (overrides.provider ?? "mistral") as LiveAcpProvider;
  return { provider: "mistral", file: process.execPath, argsPrefix: [fakeAgent, JSON.stringify({ session: safeSession[provider], ...scenario })], cwd: directory, prompt: "Fix the bug", mode: "read_only",
    env: { ...process.env, TOMVERSE_CODE_KEY: "tvk_must_not_pass", OPENAI_API_KEY: "sk-must-not-pass", MISTRAL_API_KEY: "mk-must-not-pass", KIMI_CODE_HOME: "/must/not/pass", NODE_OPTIONS: "" },
    signal: new AbortController().signal, onEvent: (event) => events.push(event), events, ...overrides };
}
type Seen = { args: string[]; env: string[]; cwd: string; prompt?: string; modeSets: string[]; configSets: Array<{ configId: string; value: string }>; fsError?: number; terminalError?: number;
  initialize: { protocolVersion: number; clientCapabilities: { fs: { readTextFile: boolean; writeTextFile: boolean }; terminal: boolean } };
  sessionNew: { cwd: string; mcpServers: unknown[] };
  outcomes: Array<{ name: string; outcome: { outcome: string; optionId?: string } }> };
const seenIn = async (record: string) => JSON.parse(await readFile(record, "utf8")) as Seen;
const outcomeOf = (seen: Seen, name: string) => seen.outcomes.find((entry) => entry.name === name)?.outcome;
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function dead(pid: number) {
  for (let attempt = 0; attempt < 50 && alive(pid); attempt += 1) await new Promise((resolve) => setTimeout(resolve, 100));
  return !alive(pid);
}
const allowed = (outcome: { outcome: string; optionId?: string } | undefined) => outcome?.outcome === "selected" && outcome.optionId === "allow";
const rejected = (outcome: { outcome: string; optionId?: string } | undefined) => outcome?.outcome === "selected" && outcome.optionId === "reject";

test("A Read only run advertises no file system or terminal, runs in the project, denies commands and edits, and never sees a Tomverse variable", async (t) => {
  t.mock.method(globalThis, "fetch", async () => { throw new Error("A provider CLI run must not call a server."); });
  await withProject(async (directory) => {
    const record = join(directory, "..", `acp-record-${Date.now()}.json`);
    const approvals: CliApproval[] = [];
    const run = acpRun(directory, { scenario: "script", record }, { provider: "qwen", approve: async (approval) => { approvals.push(approval); return true; } });
    const result = await runProviderCli(run);
    const seen = await seenIn(record);
    await rm(record, { force: true });
    assert.equal(result.status, "completed");
    assert.equal(result.exitCode, 0);
    assert.deepEqual(approvals, [], "Read only never asks the person");
    assert.deepEqual(seen.args, ["--acp", "--permission-mode", "dontAsk"]);
    assert.deepEqual(seen.initialize.clientCapabilities, { fs: { readTextFile: false, writeTextFile: false }, terminal: false });
    assert.equal(seen.initialize.protocolVersion, 1);
    assert.deepEqual(seen.sessionNew.mcpServers, []);
    assert.equal(seen.prompt, "Fix the bug");
    assert.deepEqual(seen.modeSets, ["dontAsk"], "Qwen Code starts in default, where it runs what it judges safe: Read only puts it in dontAsk");
    for (const name of ["TOMVERSE_CODE_KEY", "OPENAI_API_KEY", "MISTRAL_API_KEY", "KIMI_CODE_HOME", "NODE_OPTIONS"]) assert.ok(!seen.env.includes(name), name);
    assert.deepEqual(seen.env.filter((name) => /tomverse/i.test(name)), []);
    for (const name of ["run-echo", "edit-project", "edit-outside", "edit-credential", "command-credential", "read-grok-auth"]) assert.ok(rejected(outcomeOf(seen, name)), name);
    assert.ok(allowed(outcomeOf(seen, "read-project")));
    assert.equal(seen.fsError, -32601);
    assert.equal(seen.terminalError, -32601);
    const types = run.events.map((event) => event.type);
    assert.equal(types[0], "session");
    assert.equal(types.at(-1), "turn");
    assert.deepEqual(run.events.filter((event) => event.type === "message").map((event) => (event as { text: string }).text), ["I will work. ", "done: Fix the bug"]);
    assert.ok(run.events.some((event) => event.type === "command" && event.command === "echo hi"));
    assert.ok(run.events.some((event) => event.type === "files" && event.files.some((file) => file.path.endsWith("new.md") && file.kind === "create")));
  });
});

test("Ask puts the requests on the card one at a time, credential requests with that reason, and only ever answers allow once", async () => {
  await withProject(async (directory) => {
    const record = join(directory, "..", `acp-record-${Date.now()}-ask.json`);
    const approvals: CliApproval[] = [];
    let open = 0;
    let overlapped = false;
    const run = acpRun(directory, { scenario: "script", record }, { mode: "ask", approve: async (approval) => {
      open += 1;
      overlapped ||= open > 1;
      approvals.push(approval);
      await new Promise((resolve) => setTimeout(resolve, 20));
      open -= 1;
      // The person says yes to everything: what the card asked is answered yes, a credential request too, since the person saw it.
      return true;
    } });
    const result = await runProviderCli(run);
    const seen = await seenIn(record);
    await rm(record, { force: true });
    assert.equal(result.status, "completed");
    assert.equal(overlapped, false);
    assert.deepEqual(approvals.map(({ id }) => id), ["t-echo", "t-edit", "t-out", "t-cred", "t-cmd", "t-read", "t-auth"]);
    assert.deepEqual(approvals.filter(({ refused }) => refused).map(({ id }) => id), []);
    assert.deepEqual(approvals.filter(({ credentialNamed }) => credentialNamed).map(({ id }) => id), ["t-cred", "t-cmd", "t-auth"]);
    assert.equal(approvals[0]!.tool, "Bash");
    assert.equal(approvals[1]!.tool, "Write");
    for (const name of ["run-echo", "edit-project", "edit-outside", "read-project", "edit-credential", "command-credential", "read-grok-auth"]) assert.ok(allowed(outcomeOf(seen, name)), name);
    assert.ok(seen.outcomes.every(({ outcome }) => outcome.optionId !== "always"));
    assert.deepEqual(seen.modeSets, [], "a mode that asks is kept");
    assert.ok(run.events.some((event) => event.type === "command" && event.state === "done" && event.output === "hi\n"));
    // Every request was answered yes on the card, so no command was turned away (a declined one fails: see the next test).
    assert.ok(!run.events.some((event) => event.type === "command" && event.state === "failed"));
  });
});

test("A declined request, a failing approver and a missing approver all answer no", async () => {
  await withProject(async (directory) => {
    for (const approve of [async () => false, async () => { throw new Error("The card closed."); }, undefined]) {
      const record = join(directory, "..", `acp-record-${Date.now()}-deny.json`);
      const result = await runProviderCli(acpRun(directory, { scenario: "script", record }, { mode: "ask", approve }));
      const seen = await seenIn(record);
      await rm(record, { force: true });
      assert.equal(result.status, "completed");
      assert.ok(seen.outcomes.every(({ name, outcome }) => rejected(outcome) || (name === "read-project" && rejected(outcome))), JSON.stringify(seen.outcomes));
    }
  });
});

test("Allow all approves an edit inside the project without a card; commands, edits outside and credential requests still ask", async () => {
  await withProject(async (directory) => {
    const record = join(directory, "..", `acp-record-${Date.now()}-all.json`);
    const approvals: CliApproval[] = [];
    const run = acpRun(directory, { scenario: "script", record }, { mode: "allow_all", provider: "xai", approve: async (approval) => { approvals.push(approval); return !approval.credentialNamed; } });
    const result = await runProviderCli(run);
    const seen = await seenIn(record);
    await rm(record, { force: true });
    assert.equal(result.status, "completed");
    assert.deepEqual(seen.args, ["--permission-mode", "default", "--no-auto-update", "agent", "--no-leader", "stdio"]);
    assert.deepEqual(approvals.map(({ id }) => id), ["t-echo", "t-out", "t-cred", "t-cmd", "t-read", "t-auth"]);
    // Allow all never answers a credential request itself: it reaches the card marked, and the person here says no.
    assert.deepEqual(approvals.filter(({ credentialNamed }) => credentialNamed).map(({ id }) => id), ["t-cred", "t-cmd", "t-auth"]);
    assert.ok(allowed(outcomeOf(seen, "edit-project")));
    assert.ok(allowed(outcomeOf(seen, "run-echo")));
    for (const name of ["edit-credential", "command-credential", "read-grok-auth"]) assert.ok(rejected(outcomeOf(seen, name)), name);
  });
});

test("Every CLI that starts in a mode that approves on its own is put in one that asks, and the task is sent only after that is confirmed", async () => {
  await withProject(async (directory) => {
    type Expected = { modes: string[]; configs: Array<{ configId: string; value: string }> };
    const none: Expected = { modes: [], configs: [] };
    const permission: Expected = { modes: [], configs: [{ configId: "permissionMode", value: "default" }] };
    const expected: Record<LiveAcpProvider, Record<"read_only" | "ask", Expected>> = {
      qwen: { read_only: { modes: ["dontAsk"], configs: [] }, ask: { modes: ["default"], configs: [] } },
      xai: { read_only: none, ask: none },
      moonshot: { read_only: { modes: ["plan"], configs: [] }, ask: { modes: ["default"], configs: [] } },
      mistral: { read_only: { modes: ["ask"], configs: [] }, ask: { modes: ["ask"], configs: [] } },
      minimax: { read_only: { modes: ["plan"], configs: permission.configs }, ask: permission },
      google: { read_only: { modes: ["default"], configs: [] }, ask: { modes: ["default"], configs: [] } },
    };
    for (const provider of liveAcpProviders) for (const mode of ["read_only", "ask"] as const) {
      // Antigravity edits without asking and has no read-only mode: a Read only task on it is refused before the process starts.
      if (cliReadOnlyRefused(provider, mode)) continue;
      const record = join(directory, "..", `acp-record-${provider}-${mode}-${Date.now()}.json`);
      const result = await runProviderCli(acpRun(directory, { scenario: "simple", record, session: unsafeSession[provider] }, { provider, mode, approve: async () => false }));
      const seen = await seenIn(record);
      await rm(record, { force: true });
      assert.equal(result.status, "completed", `${provider} ${mode}: ${result.error}`);
      assert.deepEqual(seen.modeSets, expected[provider][mode].modes, `${provider} ${mode}`);
      assert.deepEqual(seen.configSets, expected[provider][mode].configs, `${provider} ${mode}`);
      assert.equal(seen.prompt, "Fix the bug");
    }
  });
});

test("A mode that cannot be confirmed as one that asks ends the run before any task is sent", async () => {
  await withProject(async (directory) => {
    const attempt = async (session: Session, provider: LiveAcpProvider, mode: "read_only" | "ask" = "ask") => {
      const record = join(directory, "..", `acp-record-mode-${Date.now()}-${Math.random()}.json`);
      const result = await runProviderCli(acpRun(directory, { scenario: "simple", record, session }, { provider, mode, approve: async () => false, limits: { confirm: 400 } }));
      const seen = await seenIn(record);
      await rm(record, { force: true });
      return { result, seen };
    };
    const fails = async (session: Session, provider: LiveAcpProvider, pattern: RegExp, mode?: "read_only" | "ask") => {
      const { result, seen } = await attempt(session, provider, mode);
      assert.equal(result.status, "failed", JSON.stringify(session));
      assert.match(result.error ?? "", pattern);
      assert.equal(seen.prompt, undefined, "the task was not sent");
    };
    // A mode outside the table of the CLI's known ones, wherever it is reported.
    await fails({ modes: modesOf("mistral", "turbo") }, "mistral", /not one Desktop knows/);
    await fails({ modes: { current: "default", available: ["default"] } }, "mistral", /not one Desktop knows/);
    await fails({ modes: { current: "turbo", available: ["turbo", "default"] }, modeOption: false }, "google", /not one Desktop knows/);
    // A CLI that shows no modes where it has them, or modes where it has none.
    await fails({ modes: null }, "mistral", /did not report its permission mode/);
    await fails({ modes: { current: "default", available: ["default"] } }, "xai", /not one Desktop knows/);
    // Cannot switch: the safe mode is not on offer, the switch is refused, or nothing confirms it.
    await fails({ modes: { current: "accept-edits", available: ["accept-edits", "auto-approve"] } }, "mistral", /cannot switch to "ask"/);
    await fails({ ...unsafeSession.mistral, setMode: "error" }, "mistral", /refused to switch/);
    // A set_mode success with an empty answer is the switch, as ACP defines it (the real Vibe, Kimi and Antigravity answer {}).
    for (const [session, provider, mode, target] of [[unsafeSession.mistral, "mistral", "ask", "ask"], [unsafeSession.google, "google", "ask", "default"]] as const) {
      const quiet = await attempt({ ...session, setMode: "silent" }, provider, mode);
      assert.equal(quiet.result.status, "completed", provider);
      assert.deepEqual(quiet.seen.modeSets, [target], provider);
    }
    // A mode the CLI reports while it answers a switch is the mode it is in: the empty answer does not stand for the switch.
    await fails({ ...unsafeSession.mistral, setMode: "sneak", sneakTo: "auto-approve" }, "mistral", /did not confirm permission mode "ask"/);
    await fails({ ...unsafeSession.google, setMode: "sneak", sneakTo: "accept-edits" }, "google", /did not confirm permission mode "default"/);
    // A mode the CLI moves to while an option is being set fails the check made after every switch.
    await fails({ ...unsafeSession.minimax, setConfig: "sneak", sneakTo: "plan" }, "minimax", /permission mode or options changed while Desktop set them/);
    // MiniMax Code's own option: missing, unknown, refused, or unconfirmed.
    await fails({ modes: modesOf("minimax", "default") }, "minimax", /did not report its "permissionMode" option/);
    await fails({ modes: modesOf("minimax", "default"), config: { permissionMode: "turbo" } }, "minimax", /not one Desktop knows/);
    await fails({ ...unsafeSession.minimax, setConfig: "error" }, "minimax", /refused to set its "permissionMode"/);
    await fails({ ...unsafeSession.minimax, setConfig: "silent" }, "minimax", /did not confirm its "permissionMode"/);
    // A notification printed before the session's answer is older than the mode the answer reports: it does not undo the switch.
    const ordered = await attempt({ ...unsafeSession.mistral, earlyMode: "auto-approve" }, "mistral");
    assert.equal(ordered.result.status, "completed", ordered.result.error);
    assert.deepEqual(ordered.seen.modeSets, ["ask"]);
    assert.equal(ordered.seen.prompt, "Fix the bug");
    // More notifications before the session exists than are kept: a dropped one may be a mode change, so nothing is sent.
    await fails({ ...safeSession.mistral, earlyFlood: true }, "mistral", /more notifications before its session started/);
    // A switch the CLI answers in its result, or by a notification, is confirmed.
    for (const how of ["result", "notify"]) {
      const mode = await attempt({ ...unsafeSession.mistral, setMode: how }, "mistral");
      assert.equal(mode.result.status, "completed", how);
      assert.deepEqual(mode.seen.modeSets, ["ask"]);
      const config = await attempt({ ...unsafeSession.minimax, setConfig: how }, "minimax");
      assert.equal(config.result.status, "completed", how);
    }
  });
});

test("A CLI that moves itself to a mode that does not ask during the task is ended", async () => {
  await withProject(async (directory) => {
    for (const [provider, flipTo] of [["mistral", "auto-approve"], ["qwen", "yolo"]] as const) {
      const result = await runProviderCli(acpRun(directory, { scenario: "flip", session: { ...safeSession[provider], flipTo } }, { provider, mode: "ask", approve: async () => true }));
      assert.equal(result.status, "failed", provider);
      assert.match(result.error ?? "", /changed its permission mode/);
    }
  });
});

test("A CLI that is not signed in, speaks another protocol or never answers fails with a plain reason, before any prompt is sent", async () => {
  await withProject(async (directory) => {
    const auth = await runProviderCli(acpRun(directory, { scenario: "auth" }));
    assert.equal(auth.status, "failed");
    assert.match(auth.error ?? "", /not signed in/);
    const version = await runProviderCli(acpRun(directory, { scenario: "badversion" }));
    assert.equal(version.status, "failed");
    assert.match(version.error ?? "", /protocol version 1/);
    const silent = await runProviderCli(acpRun(directory, { scenario: "silent" }, { limits: { handshake: 400 } }));
    assert.equal(silent.status, "failed");
    assert.match(silent.error ?? "", /handshake/);
    const early = await runProviderCli({ ...acpRun(directory, { scenario: "auto" }), argsPrefix: ["-e", "process.exit(2)"] });
    assert.equal(early.status, "failed");
    assert.equal(early.exitCode, 2);
    assert.match(early.error ?? "", /before it accepted the task/);
    const missing = await runProviderCli({ ...acpRun(directory, { scenario: "auto" }), file: join(directory, "no-such-cli"), argsPrefix: [] });
    assert.equal(missing.status, "failed");
  });
});

test("A task that fails, is refused or ends without an answer is not reported as completed", async () => {
  await withProject(async (directory) => {
    const failed = await runProviderCli(acpRun(directory, { scenario: "auto" }, { prompt: "Fix it [fail]" }));
    assert.equal(failed.status, "failed");
    assert.match(failed.error ?? "", /The model is unavailable/);
    const refused = await runProviderCli(acpRun(directory, { scenario: "refusal" }));
    assert.equal(refused.status, "failed");
    assert.match(refused.error ?? "", /refused/);
    // The agent left after taking the task, without saying how it went: it may have changed files.
    const quiet = await runProviderCli(acpRun(directory, { scenario: "auto" }, { prompt: "Fix it [quiet]" }));
    assert.equal(quiet.status, "unknown");
  });
});

test("An agent that does not leave when its input ends is ended after the turn, and the task is still completed", { timeout: 60_000 }, async () => {
  await withProject(async (directory) => {
    const started = Date.now();
    const result = await runProviderCli(acpRun(directory, { scenario: "auto" }, { prompt: "Fix it [linger]", approve: async () => false }));
    assert.equal(result.status, "completed");
    assert.ok(Date.now() - started < 30_000);
  });
});

test("Output beyond the limit ends the run, and one oversized or non-JSON line is skipped", async () => {
  await withProject(async (directory) => {
    const result = await runProviderCli(acpRun(directory, { scenario: "auto" }, { prompt: "Fix it [flood]", limits: { stream: 1024 * 1024, line: 4096 } }));
    assert.equal(result.status, "failed");
    assert.match(result.error ?? "", /more than Tomverse Desktop reads/);
    assert.ok(result.skipped >= 1);
  });
});

test("Stop answers a waiting card with a no and ends the agent and its child", { timeout: 60_000 }, async () => {
  await withProject(async (directory) => {
    const pidFile = join(directory, "pids.json");
    const controller = new AbortController();
    let asking!: () => void;
    const questioned = new Promise<void>((resolve) => { asking = resolve; });
    const run = acpRun(directory, { scenario: "hang", pidFile, record: join(directory, "r.json") }, {
      mode: "ask", signal: controller.signal,
      approve: (_request, signal) => new Promise<boolean>((resolve) => { asking(); signal.addEventListener("abort", () => resolve(false), { once: true }); }),
    });
    const running = runProviderCli(run);
    await questioned;
    let pids: { parent: number; child: number } | undefined;
    for (let attempt = 0; attempt < 100 && !pids; attempt += 1) {
      try { pids = JSON.parse(await readFile(pidFile, "utf8")); } catch { await new Promise((resolve) => setTimeout(resolve, 100)); }
    }
    assert.ok(pids);
    controller.abort();
    assert.equal((await running).status, "stopped");
    assert.ok(await dead(pids.parent));
    assert.ok(await dead(pids.child));
  });
});

test("Stop before the process starts runs nothing", async () => {
  await withProject(async (directory) => {
    const controller = new AbortController();
    controller.abort();
    assert.equal((await runProviderCli(acpRun(directory, { scenario: "script" }, { signal: controller.signal }))).status, "stopped");
  });
});

test("Each ACP provider runs through the same adapter", async () => {
  await withProject(async (directory) => {
    for (const provider of liveAcpProviders as readonly LiveAcpProvider[]) {
      const record = join(directory, "..", `acp-record-${provider}-${Date.now()}.json`);
      const mode = cliReadOnlyRefused(provider, "read_only") ? "ask" : "read_only";
      const result = await runProviderCli(acpRun(directory, { scenario: "script", record }, { provider, mode, approve: async () => false }));
      const seen = await seenIn(record);
      await rm(record, { force: true });
      assert.equal(result.status, "completed", provider);
      assert.deepEqual(seen.args, acpArguments(provider, mode), provider);
    }
  });
});

test("The permission table covers every mode for every ACP provider", () => {
  for (const provider of liveAcpProviders) for (const mode of permissionModes) assert.ok(cliPermissionPlan(provider, mode), `${provider} ${mode}`);
});

test("The requests of the real CLIs, replayed by a stand-in agent, reach the card and the answers as the plan says", async () => {
  await withProject(async (directory) => {
    const names = ["vibe-edit", "vibe-bash", "vibe-credential", "vibe-unknown", "kimi-write", "kimi-bash", "kimi-credential", "kimi-partial", "agy-bash", "agy-write", "agy-credential",
      "minimax-write", "minimax-bash"];
    const run = async (mode: "read_only" | "ask" | "allow_all") => {
      const record = join(directory, "..", `acp-record-formats-${mode}-${Date.now()}.json`);
      const approvals: CliApproval[] = [];
      const result = await runProviderCli(acpRun(directory, { scenario: "formats", record }, { mode, approve: async (approval) => { approvals.push(approval); return true; } }));
      const seen = await seenIn(record);
      await rm(record, { force: true });
      assert.equal(result.status, "completed", `${mode}: ${result.error}`);
      assert.deepEqual(seen.outcomes.map(({ name }) => name), names);
      return { approvals, seen };
    };
    // Ask: every readable request reaches the card whole, a credential one marked with that reason; empty and argument-less ones
    // are refused and answered no.
    const ask = await run("ask");
    const shown = ask.approvals.filter(({ refused }) => !refused);
    assert.deepEqual(ask.approvals.filter(({ refused }) => refused).map(({ id }) => id).sort(), ["0:tool_4", "effect-ghost"]);
    assert.deepEqual(ask.approvals.filter(({ credentialNamed }) => credentialNamed).map(({ id }) => id).sort(), ["0:tool_3", "effect-3", "unknown"]);
    const byId = Object.fromEntries(ask.approvals.map((approval) => [approval.id, approval]));
    assert.deepEqual([byId["effect-1"]!.tool, byId["effect-1"]!.input], ["Write", { file_path: "hello.txt", content: "hi" }]);
    assert.equal(byId["effect-2"]!.input.command, "printf 'hi' > hello.txt && cat hello.txt");
    assert.deepEqual([byId["0:tool_1"]!.tool, byId["0:tool_1"]!.input], ["Write", { file_path: "hello.txt", content: "hi" }]);
    assert.equal(byId["0:tool_2"]!.input.command, "ls -la");
    assert.equal(byId["m1"]!.tool, "Write");
    assert.equal(byId["m2"]!.input.command, "od -c notes.md | head -5");
    assert.ok(shown.length >= 8);
    for (const name of ["vibe-unknown", "kimi-partial"]) assert.ok(rejected(outcomeOf(ask.seen, name)), name);
    // The person here says yes to every card, a credential request too: it is theirs to answer.
    for (const name of ["vibe-edit", "vibe-bash", "kimi-write", "kimi-bash", "minimax-write", "minimax-bash", "vibe-credential", "kimi-credential"]) assert.ok(allowed(outcomeOf(ask.seen, name)), name);
    // Antigravity's options have no kind: "allow" and "deny" are picked by their ids.
    assert.equal(outcomeOf(ask.seen, "agy-bash")?.optionId, "allow");
    assert.equal(outcomeOf(ask.seen, "agy-credential")?.optionId, "allow");
    assert.ok(ask.seen.outcomes.every(({ outcome }) => outcome.optionId !== "always" && outcome.optionId !== "permanent"));

    // Allow all: an edit inside the project is answered without a card, in each CLI's own format; commands still ask.
    const all = await run("allow_all");
    const asked = all.approvals.map(({ id }) => id);
    for (const id of ["effect-1", "0:tool_1", "m1"]) assert.ok(!asked.includes(id), `${id} needs no card`);
    for (const id of ["effect-2", "0:tool_2", "m2", "effect-3", "0:tool_3"]) assert.ok(asked.includes(id), `${id} asks`);
    for (const name of ["vibe-edit", "kimi-write", "agy-write", "minimax-write"]) assert.ok(allowed(outcomeOf(all.seen, name)), name);
    assert.equal(outcomeOf(all.seen, "agy-write")?.optionId, "allow");

    // Read only: nothing is shown, nothing is allowed.
    const readOnly = await run("read_only");
    assert.deepEqual(readOnly.approvals, []);
    for (const name of names) assert.ok(!allowed(outcomeOf(readOnly.seen, name)), name);
  });
});

test("The note about a CLI's own rules is for the CLIs seen to read, edit or run commands without asking, and for no other", async () => {
  assert.deepEqual(acpOwnRules.qwen, { readsWithoutAsking: true, editsWithoutAsking: false, safeCommandsWithoutAsking: true });
  assert.deepEqual(acpOwnRules.google, { readsWithoutAsking: true, editsWithoutAsking: true, safeCommandsWithoutAsking: false });
  assert.deepEqual(acpOwnRules.minimax, { readsWithoutAsking: false, editsWithoutAsking: true, safeCommandsWithoutAsking: false });
  assert.deepEqual(acpOwnRules.mistral, { readsWithoutAsking: false, editsWithoutAsking: false, safeCommandsWithoutAsking: true });
  for (const provider of ["qwen", "google", "minimax", "mistral"] as const) assert.equal(cliRunsOwnRules(provider), true, provider);
  for (const provider of ["moonshot", "xai", "openai", "anthropic", "zai"] as const) assert.equal(cliRunsOwnRules(provider), false, provider);
  // Every language has the note, and it is not the English one copied.
  const languages = Object.keys(desktopNativeCopy) as Array<keyof typeof desktopNativeCopy>;
  assert.deepEqual([...languages].sort(), ["de", "en", "es", "fr", "ko", "pt", "zh", "zh-Hant"]);
  for (const language of languages) {
    assert.ok(desktopNativeCopy[language].cliOwnRules.length > 40, language);
    if (language !== "en") assert.notEqual(desktopNativeCopy[language].cliOwnRules, desktopNativeCopy.en.cliOwnRules, language);
  }
  // The runner shows it only through that check, once, with the task's other notes.
  const runner = await readFile(join(dirname(fileURLToPath(import.meta.url)), "..", "src", "host", "runner-process.ts"), "utf8");
  const start = runner.indexOf("async function executeProviderCli");
  const body = runner.slice(start, runner.indexOf("async function approveNativePatch"));
  assert.equal(body.match(/cliOwnRules/g)?.length, 1);
  assert.match(body, /if \(cliRunsOwnRules\(command\.provider\)\) leading\.push\(desktopCodeNotice\("cliOwnRules"\)\);/);
});

test("A CLI that can read credential files without asking starts in a project holding them only after the person approves a card listing them", async () => {
  // Qwen Code and Antigravity read project files without asking; Mistral Vibe runs commands it judges safe. The others ask first.
  for (const provider of ["qwen", "google", "mistral"] as const) assert.equal(cliMayReadCredentials(provider), true, provider);
  for (const provider of ["minimax", "moonshot", "xai", "openai", "anthropic", "zai"] as const) assert.equal(cliMayReadCredentials(provider), false, provider);
  await withProject(async (directory) => {
    // No credential files: no card, the task starts as before.
    assert.equal(await credentialStartCard("qwen", directory), null);
    await writeFile(join(directory, ".env"), "TOKEN=1\n");
    await mkdir(join(directory, "docs", "keys"), { recursive: true });
    await writeFile(join(directory, "docs", "keys", "id_rsa"), "x");
    const card = await credentialStartCard("google", directory);
    assert.ok(card);
    assert.equal(card.tool, liveCliNames.google);
    assert.equal(card.canRemember, false);
    assert.equal(card.atPcOnly, true);
    assert.deepEqual(card.credentialStart, { cli: liveCliNames.google, paths: [".env", "docs/keys/id_rsa"], more: 0 });
    // It is never answered from another device.
    assert.equal(remoteAnswerable(card), false);
    // The file contents are never on the card.
    assert.ok(!JSON.stringify(card).includes("TOKEN=1"));
    // A CLI that asks first, or Codex and Claude Code, starts without one.
    for (const provider of ["minimax", "moonshot", "xai", "openai", "anthropic"] as const) assert.equal(await credentialStartCard(provider, directory), null, provider);
    // The text passes through the run's cleaning, as every card does.
    const cleaned = await credentialStartCard("qwen", directory, (text) => text.replaceAll("id_rsa", "[x]"));
    assert.deepEqual(cleaned?.credentialStart?.paths, [".env", "docs/keys/[x]"]);
    // Many files: the first ones are named and the rest counted.
    for (let index = 0; index < CREDENTIAL_START_SHOWN + 5; index += 1) await writeFile(join(directory, `k${String(index).padStart(3, "0")}.pem`), "x");
    const many = await credentialStartCard("mistral", directory);
    assert.equal(many?.credentialStart?.paths.length, CREDENTIAL_START_SHOWN);
    assert.equal(many?.credentialStart?.more, 7);
  });
  // The search judges names as a permission request does: provider settings folders and credential-store names count too.
  await withProject(async (directory) => {
    await mkdir(join(directory, ".qwen"));
    await writeFile(join(directory, ".qwen", "settings.json"), "{}");
    await writeFile(join(directory, "auth.json"), "{}");
    await writeFile(join(directory, "docs", "api-key.txt"), "x");
    assert.deepEqual((await credentialStartCard("qwen", directory))?.credentialStart?.paths, [".qwen/**", "auth.json", "docs/api-key.txt"]);
  });
  // A link is judged by where it really leads: an ordinary name leading to a credential file, or to a folder outside the
  // project, counts; a link to a place inside the project is searched where that place is; one that leads nowhere counts.
  const outside = await mkdtemp(join(tmpdir(), "tomverse-provider-acp-outside-"));
  try {
    await writeFile(join(outside, ".env"), "TOKEN=1\n");
    await mkdir(join(outside, "shared"));
    await mkdir(join(outside, ".qwen"));
    await writeFile(join(outside, "shared", "notes.txt"), "x");
    await withProject(async (directory) => {
      const folderLink = process.platform === "win32" ? "junction" : "dir";
      const expected: string[] = [];
      try { await symlink(join(outside, ".env"), join(directory, "config"), "file"); expected.push("config"); } catch { /* not allowed here */ }
      try { await symlink(join(outside, "shared"), join(directory, "vendor"), folderLink); expected.push("vendor/**"); } catch { /* not allowed here */ }
      try { await symlink(join(outside, ".qwen"), join(directory, "settings"), folderLink); expected.push("settings"); } catch { /* not allowed here */ }
      try { await symlink(join(directory, "docs"), join(directory, "docs-link"), folderLink); } catch { /* not allowed here */ }
      try { await symlink(join(outside, "missing.txt"), join(directory, "later.txt"), "file"); expected.push("later.txt"); } catch { /* not allowed here */ }
      const card = await credentialStartCard("google", directory);
      if (expected.length) assert.deepEqual(card?.credentialStart?.paths, expected.sort());
      else assert.equal(card, null);
    });
  } finally { await rm(outside, { recursive: true, force: true }); }
  // A project folder that cannot be searched counts as holding them.
  const missing = await credentialStartCard("qwen", join(tmpdir(), `tomverse-missing-${Date.now()}`));
  assert.deepEqual(missing?.credentialStart?.paths, ["**"]);
  // The card's text and the refusal note are in every language.
  for (const language of Object.keys(desktopNativeCopy) as Array<keyof typeof desktopNativeCopy>) {
    const engine = desktopCodeEngineCopy[language];
    assert.ok(engine.approvalCredentialStartNote.includes("{cli}"), language);
    assert.ok(engine.approvalCredentialStartMore.includes("{count}"), language);
    assert.ok(desktopNativeCopy[language].cliCredentialsDeclined.length > 20, language);
    if (language !== "en") {
      assert.notEqual(engine.approvalCredentialStartNote, desktopCodeEngineCopy.en.approvalCredentialStartNote, language);
      assert.notEqual(desktopNativeCopy[language].cliCredentialsDeclined, desktopNativeCopy.en.cliCredentialsDeclined, language);
    }
  }
  // The runner asks before the CLI is started, except under Allow all (owner decision 2026-12-07), and a declined card ends the
  // task with its own note and no second "could not start" line; the CLI's own approvals use the same answer path.
  const runner = await readFile(join(dirname(fileURLToPath(import.meta.url)), "..", "src", "host", "runner-process.ts"), "utf8");
  const body = runner.slice(runner.indexOf("async function executeProviderCli"), runner.indexOf("async function approveNativePatch"));
  const gate = body.indexOf("const credentialCard = canInspect(\"script\") ? null : await credentialStartCard(command.provider, command.project.path, clean);");
  assert.ok(gate > 0);
  assert.ok(gate < body.indexOf("return runProviderCli("), "asked before the CLI starts");
  assert.match(body, /if \(credentialCard && !await ask\(credentialCard, control\.abort\.signal\)\) \{\s*refusedStart = true;\s*leading\.push\(desktopCodeNotice\("cliCredentialsDeclined"\)\);\s*task\.status = "failed";\s*task\.entries = \[\.\.\.leading\];\s*return;/);
  assert.match(body, /!refusedReadOnly && !refusedStart &&/);
  assert.match(body, /return ask\(request, signal\);/);
  assert.match(body, /return signal\.aborted \? \{ action: "deny" as const \} : decision;/);
  assert.match(body, /const ask = .*\(await askDecision\(request, signal\)\)\.action === "once";/);
  assert.equal(body.match(/credentialStartCard\(/g)?.length, 1);
  assert.ok(body.indexOf("const canInspect = ") > 0 && body.indexOf("const canInspect = ") < gate, "Allow all is judged by the same check as every other card");
});

test("A Read only task on Antigravity is refused before it starts, with the reason in every language; the other CLIs are not", async () => {
  assert.equal(cliReadOnlyRefused("google", "read_only"), true);
  for (const mode of ["ask", "auto_review", "allow_all"] as const) assert.equal(cliReadOnlyRefused("google", mode), false, mode);
  // MiniMax Code edits without asking too, but has a plan mode to run in; the others hold Read only in a mode of their own.
  for (const provider of ["qwen", "xai", "moonshot", "mistral", "minimax", "openai", "anthropic", "zai"] as const) assert.equal(cliReadOnlyRefused(provider, "read_only"), false, provider);
  assert.equal(CLI_READ_ONLY_REFUSAL, "Antigravity cannot run a Read only task: it edits and reads without asking. Use Ask, or another CLI.");
  assert.equal(desktopNativeCopy.en.cliNoReadOnly, CLI_READ_ONLY_REFUSAL);
  for (const language of Object.keys(desktopNativeCopy) as Array<keyof typeof desktopNativeCopy>) {
    assert.ok(desktopNativeCopy[language].cliNoReadOnly.includes("Antigravity"), language);
    if (language !== "en") assert.notEqual(desktopNativeCopy[language].cliNoReadOnly, CLI_READ_ONLY_REFUSAL, language);
  }
  await withProject(async (directory) => {
    const record = join(directory, "..", `acp-record-refused-${Date.now()}.json`);
    const refused = await runProviderCli(acpRun(directory, { scenario: "script", record, session: safeSession.google }, { provider: "google", mode: "read_only" }));
    assert.equal(refused.status, "failed");
    assert.equal(refused.error, CLI_READ_ONLY_REFUSAL);
    assert.equal(refused.exitCode, null);
    await assert.rejects(readFile(record, "utf8"), { code: "ENOENT" }, "the process was never started");
    // MiniMax Code in Read only is held to its plan mode.
    const plan = await runProviderCli(acpRun(directory, { scenario: "simple", record, session: { ...safeSession.minimax, modes: modesOf("minimax", "default") } }, { provider: "minimax", mode: "read_only" }));
    assert.equal(plan.status, "completed", plan.error);
    assert.deepEqual((await seenIn(record)).modeSets, ["plan"]);
    await rm(record, { force: true });
  });
  // The task shows the reason as a note of its own, and no second "could not start" line.
  const runner = await readFile(join(dirname(fileURLToPath(import.meta.url)), "..", "src", "host", "runner-process.ts"), "utf8");
  const body = runner.slice(runner.indexOf("async function executeProviderCli"), runner.indexOf("async function approveNativePatch"));
  assert.match(body, /if \(cliReadOnlyRefused\(command\.provider, command\.permission\)\) \{/);
  assert.match(body, /desktopCodeNotice\("cliNoReadOnly"\)/);
  assert.match(body, /!refusedReadOnly &&/);
});

test("A command that names a link or a folder leading to a credential store is asked with that reason, in every mode", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "tomverse-acp-cmd-"));
  try {
    const cwd = join(root, "project");
    const home = join(root, "home");
    await mkdir(join(cwd, "docs"), { recursive: true });
    await mkdir(join(home, ".qwen"), { recursive: true });
    await writeFile(join(home, ".env"), "SECRET=1");
    await writeFile(join(home, ".qwen", "settings.json"), "{}");
    await writeFile(join(cwd, "notes.txt"), "n");
    const made: string[] = [];
    try { await symlink(join(home, ".env"), join(cwd, "link"), "file"); made.push("file"); } catch { /* not allowed here */ }
    try { await symlink(join(home, ".qwen"), join(cwd, "cfg"), process.platform === "win32" ? "junction" : "dir"); made.push("folder"); } catch { /* not allowed here */ }
    if (made.length === 0) { t.skip("This system does not allow links."); return; }
    const commands = [...(made.includes("file") ? ["cat link", "head -n 1 ./link", "cp link /tmp/x"] : []), ...(made.includes("folder") ? ["cat cfg/settings.json", "ls -la cfg", "grep -r key cfg/"] : [])];
    for (const command of commands) {
      for (const mode of ["ask", "auto_review", "allow_all"] as const) {
        const decision = classifyAcpPermission(request({ kind: "execute", title: "Run", rawInput: { command } }), { cwd, plan: cliPermissionPlan("qwen", mode) });
        assert.deepEqual([decision.verdict, decision.approval.credentialNamed], ["ask", true], `${mode}: ${command}`);
      }
      assert.equal(classifyAcpPermission(request({ kind: "execute", title: "Run", rawInput: { command } }), { cwd, plan: cliPermissionPlan("qwen", "read_only") }).verdict, "deny", command);
      assert.ok(commandNamesCredential(command, cwd), command);
    }
    // Words that lead nowhere, or to ordinary files, are judged by their names alone.
    for (const command of ["cat notes.txt", "ls docs", "echo hello world", "cat docs/not/yet.md", "git status --short"]) {
      assert.equal(commandNamesCredential(command, cwd), false, command);
      assert.equal(classifyAcpPermission(request({ kind: "execute", title: "Run", rawInput: { command } }), { cwd, plan: cliPermissionPlan("qwen", "ask") }).verdict, "ask", command);
    }
  } finally { await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
});

test("A command that names a credential file through shell quoting, escapes, braces or a wildcard is caught and asked with that reason", async () => {
  await withProject(async (cwd) => {
    await writeFile(join(cwd, ".env"), "SECRET=1");
    await mkdir(join(cwd, ".qwen"));
    await writeFile(join(cwd, ".qwen", "settings.json"), "{}");
    const refused = ["cat .e\"\"nv", "cat '.e'nv", "cat .e\\nv", "cat .e`nv", "cat \".\"env", "cat .{e,}nv", "cat {notes.txt,.env}", "cat .en?", "cat .e*",
      "cat ./.[e]nv", "cat docs/../.e*", "cat .q*/settings.json", "cat */settings.json", "cat $'\\x2eenv'", "cat .e[nv", "cat .q\"\"wen/settings.json",
      `echo ${Array.from({ length: 7 }, () => "{a,b}").join("")}`,
      // A variable joined to its word, or a command or process substitution, cannot be judged by name.
      "cat .${UNSET}env", "cat .e$X", "cat \"$X\"env", "cat .e${X:-}nv", "cat $(printf .e; printf nv)", "cat <(cat notes.txt)", "Get-Content \"$(\".e\")nv\""];
    for (const command of refused) {
      assert.ok(commandNamesCredential(command, cwd), command);
      assert.equal(classifyAcpPermission(request({ kind: "execute", title: "Run", rawInput: { command } }), { cwd, plan: cliPermissionPlan("qwen", "ask") }).approval.credentialNamed, true, command);
    }
    // Quoting, braces and wildcards that reach no credential file still go to the card.
    for (const command of ["cat \"notes.txt\"", "ls *.txt", "ls docs/*", "echo {a,b}", "git log --format='%h %s'", "cat no?es.txt",
      "echo $HOME", "ls \"$HOME/docs\"", "echo ${HOME}"]) {
      assert.equal(commandNamesCredential(command, cwd), false, command);
      assert.equal(classifyAcpPermission(request({ kind: "execute", title: "Run", rawInput: { command } }), { cwd, plan: cliPermissionPlan("qwen", "ask") }).verdict, "ask", command);
    }
  });
});

test("PowerShell PATH inspection accounts for the actual directories in the environment", async () => {
  await withProject(async cwd => {
    const path = process.env.PATH;
    try {
      process.env.PATH = join(cwd, "tools");
      assert.equal(commandNamesCredential("echo $env:PATH", cwd), false);
      process.env.PATH = join(cwd, ".qwen", "bin");
      assert.equal(commandNamesCredential("echo $env:PATH", cwd), true);
    } finally {
      if (path === undefined) delete process.env.PATH;
      else process.env.PATH = path;
    }
  });
});

test("A command is judged from every working folder its request names", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "tomverse-acp-workdir-"));
  try {
    const cwd = join(root, "project");
    const home = join(root, "home");
    await mkdir(join(cwd, "docs"), { recursive: true });
    await mkdir(join(home, ".qwen"), { recursive: true });
    await writeFile(join(home, ".qwen", "settings.json"), "{}");
    try { await symlink(join(home, ".qwen"), join(cwd, "docs", "cfg"), process.platform === "win32" ? "junction" : "dir"); } catch { t.skip("This system does not allow links."); return; }
    // "credential": asked, with the reason that it names a credential store or cannot be judged without running it.
    const ask = (rawInput: Record<string, unknown>) => {
      const decision = classifyAcpPermission(request({ kind: "execute", title: "Run", rawInput }), { cwd, plan: cliPermissionPlan("qwen", "ask") });
      return decision.approval.credentialNamed ? "credential" : decision.verdict;
    };
    // From the project the word leads nowhere; from `docs` it is the link to the settings folder.
    assert.equal(ask({ command: "cat cfg/settings.json" }), "ask");
    for (const key of ["cwd", "workdir", "Cwd", "directory", "working_directory"]) assert.equal(ask({ command: "cat cfg/settings.json", [key]: "docs" }), "credential", key);
    assert.equal(ask({ command: "ls", cwd: "docs" }), "ask");
    // A working folder that is not a path cannot be judged: it is asked as one.
    assert.equal(ask({ command: "ls", cwd: 5 }), "credential");
    assert.equal(ask({ command: "ls", cwd: "docs\u0000" }), "credential");
    // A move inside the command is followed; a move that cannot be followed is asked as one.
    for (const command of ["cd docs && cat cfg/settings.json", "cd docs; head cfg/settings.json", "pushd docs && cat cfg/settings.json",
      "Set-Location -Path docs; Get-Content cfg/settings.json", "cd $SOMEWHERE && ls", "cd do* && ls"]) assert.equal(ask({ command }), "credential", command);
    assert.equal(ask({ command: "cd docs && ls" }), "ask");
    // A variable is read with its value: here one names the folder that holds the link.
    process.env.TV_ACP_TEST_DOCS = join(cwd, "docs");
    try {
      for (const command of ["cat $TV_ACP_TEST_DOCS/cfg/settings.json", "cat ${TV_ACP_TEST_DOCS}/cfg/settings.json", "Get-Content $env:TV_ACP_TEST_DOCS/cfg/settings.json",
        "type %TV_ACP_TEST_DOCS%/cfg/settings.json"]) assert.equal(ask({ command }), "credential", command);
      assert.equal(ask({ command: "ls $TV_ACP_TEST_DOCS" }), "ask");
    } finally { delete process.env.TV_ACP_TEST_DOCS; }
  } finally { await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
});

test("A request that holds more than is looked at in part is refused, not judged on its first part", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "tomverse-acp-limits-"));
  try {
    const places = (count: number) => Array.from({ length: count }, (_, index) => ({ path: join(cwd, `file-${index}.ts`) }));
    const diffs = (count: number) => Array.from({ length: count }, (_, index) => ({ type: "diff", path: join(cwd, `file-${index}.ts`), oldText: "a", newText: "b" }));
    const decide = (toolCall: object, mode: "read_only" | "ask" | "allow_all", tracked?: TrackedCall) => classifyAcpPermission(request({ kind: "edit", title: "Edit", ...toolCall }), { cwd, plan: cliPermissionPlan("moonshot", mode), tracked });
    const tooMany: Array<[string, object]> = [
      ["65 locations", { locations: places(65) }],
      ["65 diffs", { content: diffs(65) }],
      ["65 paths in a list", { rawInput: { paths: places(65).map(({ path }) => path) } }],
      ["65 entries of any kind", { rawInput: { items: Array.from({ length: 65 }, () => 1), path: join(cwd, "a.ts") } }],
      ["a path nested too deep", { rawInput: { a: { b: { c: { d: { path: "/home/p/.qwen/x" } } } } } }],
      ["a path longer than 4096", { locations: [{ path: join(cwd, "x".repeat(4_200)) }] }],
      ["an oversized rawInput text", { rawInput: JSON.stringify({ path: join(cwd, "a.ts"), content: "x".repeat(70_000) }) + " ".repeat(10) }],
      ["an oversized rawInput", { rawInput: { path: join(cwd, "a.ts"), content: "x".repeat(70_000) } }],
    ];
    for (const [name, toolCall] of tooMany) {
      for (const mode of ["ask", "allow_all"] as const) {
        const decision = decide(toolCall, mode);
        assert.deepEqual([decision.verdict, decision.approval.refused], ["refuse", true], `${name} ${mode}`);
      }
      assert.equal(decide(toolCall, "read_only").verdict, "deny", name);
    }
    // At the limit, the request is looked at whole.
    assert.equal(decide({ locations: places(64) }, "ask").verdict, "ask");
    assert.equal(decide({ locations: places(64) }, "allow_all").verdict, "allow");
    // A command with too many words is refused too, and so is one the CLI streamed too much of.
    const words = Array.from({ length: 300 }, (_, index) => `w${index}`).join(" ");
    assert.equal(decide({ kind: "execute", rawInput: { command: `echo ${words}` } }, "ask").verdict, "refuse");
    assert.equal(decide({ kind: "execute", rawInput: { command: "echo hi" } }, "ask").verdict, "ask");
    const calls = new Map<string, TrackedCall>();
    trackToolCall(calls, "big", { title: "Write", kind: "edit", content: diffs(65) });
    assert.equal(calls.get("big")?.limited, true);
    assert.equal(classifyAcpPermission({ sessionId: "s", options, toolCall: { toolCallId: "big" } }, { cwd, plan: cliPermissionPlan("moonshot", "allow_all"), tracked: calls.get("big") }).verdict, "refuse");
    trackToolCall(calls, "text", { title: "Write", kind: "edit" });
    trackToolCall(calls, "text", chunk("x".repeat(40_000)));
    trackToolCall(calls, "text", chunk("y".repeat(40_000)));
    assert.equal(calls.get("text")?.limited, true);
    assert.equal(classifyAcpPermission({ sessionId: "s", options, toolCall: { toolCallId: "text" } }, { cwd, plan: cliPermissionPlan("moonshot", "ask"), tracked: calls.get("text") }).verdict, "refuse");
    trackToolCall(calls, "manyLocations", { title: "Edit", kind: "edit", locations: places(65) });
    assert.equal(calls.get("manyLocations")?.limited, true);
  } finally { await rm(cwd, { recursive: true, force: true }); }
});

test("A diff and the arguments of the same edit must agree: they are shown together, or the request is refused", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "tomverse-acp-diff-"));
  try {
    await writeFile(join(cwd, "hello.txt"), "old");
    const diff = (path: string, newText: string, oldText?: string) => ({ type: "diff", path, newText, ...(oldText !== undefined ? { oldText } : {}) });
    const ask = (toolCall: object, mode: "ask" | "allow_all" | "read_only" = "ask") => classifyAcpPermission(request({ kind: "edit", title: "Edit", ...toolCall }), { cwd, plan: cliPermissionPlan("mistral", mode) });
    const clean = (value: string) => value;

    // The same file (written two ways) and the same text: the diff is the card, and every other field of the arguments is on it too.
    const same = ask({ content: [diff("hello.txt", "hi")], rawInput: { filePath: join(cwd, "hello.txt"), content: "hi", mode: "0644", createDirs: true } });
    assert.equal(same.verdict, "ask");
    assert.deepEqual([same.approval.tool, same.approval.input], ["Write", { file_path: "hello.txt", content: "hi", otherArguments: { mode: "0644", createDirs: true } }]);
    const card = approvalRequestFor(same.approval, cwd, clean);
    assert.ok(card);
    assert.deepEqual(JSON.parse(card.explanation ?? "{}"), { otherArguments: { mode: "0644", createDirs: true } });
    assert.deepEqual(card.files?.map((file) => [file.path, file.after]), [["hello.txt", "hi"]]);
    // More than the card can show in full is refused by the card, as for Claude Code.
    const long = ask({ content: [diff("hello.txt", "hi")], rawInput: { filePath: "hello.txt", content: "hi", note: "n".repeat(5_000) } });
    assert.equal(long.verdict, "ask");
    assert.equal(approvalRequestFor(long.approval, cwd, clean), null);
    // An edit with an old text: the Edit card, with the extras.
    const edit = ask({ content: [diff("hello.txt", "new", "old")], rawInput: { path: "hello.txt", old_string: "old", new_string: "new", replace_all: true } });
    assert.deepEqual([edit.verdict, edit.approval.tool, edit.approval.input], ["ask", "Edit", { file_path: "hello.txt", old_string: "old", new_string: "new", otherArguments: { replace_all: true } }]);
    assert.equal(ask({ content: [diff("hello.txt", "hi")], rawInput: { filePath: "hello.txt", content: "hi" } }, "allow_all").verdict, "allow");

    // Not the same edit: another file, other text, an old text the diff does not have, or arguments with nothing in the diff.
    for (const [name, toolCall] of [
      ["another file", { content: [diff("hello.txt", "hi")], rawInput: { filePath: "other.txt", content: "hi" } }],
      ["another file, outside the project", { content: [diff("hello.txt", "hi")], rawInput: { filePath: join(cwd, "..", "hello.txt"), content: "hi" } }],
      ["other new text", { content: [diff("hello.txt", "hi")], rawInput: { filePath: "hello.txt", content: "something else" } }],
      ["other new text by its other name", { content: [diff("hello.txt", "hi")], rawInput: { filePath: "hello.txt", newText: "HI" } }],
      ["an old text the diff lacks", { content: [diff("hello.txt", "hi")], rawInput: { filePath: "hello.txt", oldText: "x", newText: "hi" } }],
      ["another old text", { content: [diff("hello.txt", "hi", "old")], rawInput: { filePath: "hello.txt", old_string: "other", new_string: "hi" } }],
      ["two diffs and one text", { content: [diff("a.txt", "1"), diff("b.txt", "2")], rawInput: { content: "1" } }],
      ["a path the diffs do not have", { content: [diff("a.txt", "1"), diff("b.txt", "2")], rawInput: { paths: ["a.txt", "b.txt", "c.txt"] } }],
      ["a diff the paths do not have", { content: [diff("a.txt", "1"), diff("b.txt", "2")], rawInput: { paths: ["a.txt"] } }],
    ] as const) {
      for (const mode of ["ask", "allow_all"] as const) {
        const decision = ask(toolCall, mode);
        assert.deepEqual([decision.verdict, decision.approval.refused], ["refuse", true], `${name} ${mode}`);
      }
      assert.equal(ask(toolCall, "read_only").verdict, "deny", name);
    }
    // Several diffs that the arguments list the same files for, and arguments that say nothing about the files, are fine.
    const two = ask({ content: [diff("a.txt", "1"), diff("b.txt", "2")], rawInput: { paths: ["b.txt", "a.txt"], dryRun: false } });
    assert.deepEqual([two.verdict, two.approval.tool, two.approval.input.otherArguments], ["ask", "MultiEdit", { paths: ["b.txt", "a.txt"], dryRun: false }]);
    assert.equal(ask({ content: [diff("hello.txt", "hi")], rawInput: { dryRun: false } }).verdict, "ask");
    // What the agent said before the request counts the same way.
    const calls = new Map<string, TrackedCall>();
    trackToolCall(calls, "t", { title: "Writing", kind: "edit", content: [diff("hello.txt", "hi")], rawInput: { filePath: "other.txt", content: "hi" } });
    assert.equal(classifyAcpPermission({ sessionId: "s", options, toolCall: { toolCallId: "t" } }, { cwd, plan: cliPermissionPlan("mistral", "ask"), tracked: calls.get("t") }).verdict, "refuse");
  } finally { await rm(cwd, { recursive: true, force: true }); }
});

test("Two names for one argument are all checked: a second path, text or command that differs is not hidden behind the first", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "acp-alias-"));
  try {
    const plan = cliPermissionPlan("mistral", "ask");
    const edit = (rawInput: Record<string, unknown>) => classifyAcpPermission({
      toolCall: { toolCallId: "t", kind: "edit", title: "Write", content: [{ type: "diff", path: "a.txt", newText: "hi" }], rawInput },
      options: [{ optionId: "allow_once", kind: "allow_once" }, { optionId: "reject_once", kind: "reject_once" }],
    }, { cwd, plan });
    assert.equal(edit({ path: "a.txt", content: "hi" }).verdict, "ask");
    for (const raw of [{ path: "a.txt", filePath: "b.txt", content: "hi" }, { path: "a.txt", Path: "b.txt", content: "hi" },
      { path: "a.txt", content: "hi", newText: "other" }, { path: "a.txt", content: "hi", Content: "other" }, { path: "a.txt", file: 7, content: "hi" }]) {
      assert.equal(edit(raw).verdict, "refuse", JSON.stringify(raw));
    }
    const run = (rawInput: Record<string, unknown>) => classifyAcpPermission({
      toolCall: { toolCallId: "c", kind: "execute", title: "run", rawInput },
      options: [{ optionId: "allow_once", kind: "allow_once" }, { optionId: "reject_once", kind: "reject_once" }],
    }, { cwd, plan });
    assert.equal(run({ command: "echo hi" }).verdict, "ask");
    assert.equal(run({ command: "echo hi", CommandLine: "echo hi" }).verdict, "ask", "the same command under two names");
    assert.equal(run({ command: "echo hi", CommandLine: "cat secrets.yaml" }).verdict, "refuse");
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("A request that describes another action than the agent announced for the same call is refused", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "acp-same-"));
  try {
    const plan = cliPermissionPlan("moonshot", "ask");
    const options = [{ optionId: "allow_once", kind: "allow_once" }, { optionId: "reject_once", kind: "reject_once" }];
    const tracked = (rawInput: Record<string, unknown>, extra: Partial<TrackedCall> = {}) => ({ toolCallId: "t", kind: "execute", title: "Bash", rawInput, ...extra }) as unknown as TrackedCall;
    const ask = (rawInput: Record<string, unknown>, earlier?: TrackedCall) => classifyAcpPermission({ toolCall: { toolCallId: "t", kind: "execute", title: "Bash", rawInput }, options }, { cwd, plan, tracked: earlier });
    assert.equal(ask({ command: "echo hi" }, tracked({ command: "echo hi" })).verdict, "ask");
    assert.equal(ask({ command: "echo hi" }, tracked({ command: "git push" })).verdict, "refuse", "the card would show echo hi for a git push");
    const edit = (rawInput: Record<string, unknown>, earlier?: TrackedCall) => classifyAcpPermission({ toolCall: { toolCallId: "e", kind: "edit", title: "Write", rawInput }, options }, { cwd, plan, tracked: earlier });
    assert.equal(edit({ path: "a.txt", content: "hi" }, tracked({ path: "a.txt", content: "hi" }, { kind: "edit" })).verdict, "ask");
    assert.equal(edit({ path: "a.txt", content: "hi" }, tracked({ path: "b.txt", content: "hi" }, { kind: "edit" })).verdict, "refuse");
    assert.equal(edit({ path: "a.txt", content: "hi" }, tracked({ path: "a.txt", content: "bye" }, { kind: "edit" })).verdict, "refuse");
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("A request whose kind differs from the announced call, or whose command fields disagree, is refused even when an earlier command could stand in", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "acp-kind-"));
  try {
    const options = [{ optionId: "allow_once", kind: "allow_once" }, { optionId: "reject_once", kind: "reject_once" }];
    const earlierEdit = { toolCallId: "e", kind: "edit", title: "Write", rawInput: { path: "a.txt", content: "hi" } } as unknown as TrackedCall;
    const read = classifyAcpPermission({ toolCall: { toolCallId: "e", kind: "read", title: "Read", locations: [{ path: join(cwd, "a.txt") }] }, options },
      { cwd, plan: cliPermissionPlan("moonshot", "read_only"), tracked: earlierEdit });
    assert.notEqual(read.verdict, "allow", "an announced edit is not allowed as a read");
    const earlierEcho = { toolCallId: "c", kind: "execute", title: "Bash", rawInput: { command: "echo hi" } } as unknown as TrackedCall;
    const mixed = classifyAcpPermission({ toolCall: { toolCallId: "c", kind: "execute", title: "Bash", rawInput: { command: "echo hi", CommandLine: "git push" } }, options },
      { cwd, plan: cliPermissionPlan("moonshot", "ask"), tracked: earlierEcho });
    assert.equal(mixed.verdict, "refuse");
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("Arguments the request and the earlier call both carry must be the same arguments, whole", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "tomverse-acp-same-"));
  try {
    const decide = (toolCall: object, earlier: object | undefined, mode: "ask" | "read_only" = "ask") => {
      const calls = new Map<string, TrackedCall>();
      if (earlier) trackToolCall(calls, "t", { title: "Run", kind: "execute", ...earlier });
      return classifyAcpPermission({ sessionId: "s", options, toolCall: { toolCallId: "t", title: "Run", kind: "execute", ...toolCall } }, { cwd, plan: cliPermissionPlan("mistral", mode), tracked: calls.get("t") });
    };
    // The same arguments, in another order of keys, are the same.
    assert.equal(decide({ rawInput: { command: "ls", cwd: "/work", timeout: 5 } }, { rawInput: { timeout: 5, cwd: "/work", command: "ls" } }).verdict, "ask");
    // An earlier call that carries a field the request lacks (a cwd, an option), or the other way round, is another action.
    for (const [name, request, earlier] of [
      ["earlier has a cwd", { command: "ls" }, { command: "ls", cwd: "/elsewhere" }],
      ["request has a cwd", { command: "ls", cwd: "/elsewhere" }, { command: "ls" }],
      ["another command", { command: "echo hi" }, { command: "git push" }],
      ["another value", { command: "ls", timeout: 5 }, { command: "ls", timeout: "5" }],
      ["a nested value", { command: "ls", env: { A: "1" } }, { command: "ls", env: { A: "2" } }],
      ["a list", { command: "ls", args: ["a", "b"] }, { command: "ls", args: ["b", "a"] }],
    ] as const) {
      for (const mode of ["ask", "read_only"] as const) {
        const decision = decide({ rawInput: request }, { rawInput: earlier }, mode);
        assert.equal(decision.verdict, mode === "ask" ? "refuse" : "deny", `${name} ${mode}`);
      }
    }
    // Only one of them has arguments: those are the card.
    assert.equal(decide({ rawInput: { command: "ls -la", cwd: "/work" } }, undefined).approval.input.command, "ls -la");
    const onlyEarlier = decide({}, { rawInput: { command: "ls -la", cwd: "/work" } });
    assert.deepEqual([onlyEarlier.verdict, onlyEarlier.approval.input.command, onlyEarlier.approval.input.otherArguments], ["ask", "ls -la", { cwd: "/work" }]);
  } finally { await rm(cwd, { recursive: true, force: true }); }
});

test("Names for one thing in a request's arguments must agree, with or without a diff, and every other field is on the card", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "tomverse-acp-alias-"));
  try {
    const ask = (rawInput: unknown, kind = "edit", mode: "ask" | "allow_all" | "read_only" = "ask") =>
      classifyAcpPermission(request({ kind, title: "Work", rawInput }), { cwd, plan: cliPermissionPlan("moonshot", mode) });
    // Names that disagree, or hold anything but a string, are no arguments the card can show.
    for (const [name, rawInput] of [
      ["path and filePath differ", { path: "a.md", filePath: "b.md", content: "x" }],
      ["a file and a file_path differ", { Path: "a.md", file_path: "../a.md", content: "x" }],
      ["content and newText differ", { path: "a.md", content: "x", newText: "y" }],
      ["old text under two names differs", { path: "a.md", old_string: "a", oldText: "b", new_string: "c" }],
      ["a path that is not text", { path: 7, content: "x" }],
      ["a path that is a list", { path: ["a.md"], content: "x" }],
      ["a content that is not text", { path: "a.md", content: { text: "x" } }],
      ["a list of files that is not all text", { path: "a.md", paths: ["a.md", 3], content: "x" }],
      ["a list that holds another file than path", { path: "a.md", paths: ["a.md", "b.md"], content: "x" }],
    ] as const) {
      for (const mode of ["ask", "allow_all"] as const) {
        const decision = ask(rawInput, "edit", mode);
        assert.deepEqual([decision.verdict, decision.approval.refused], ["refuse", true], `${name} ${mode}`);
      }
      assert.equal(ask(rawInput, "edit", "read_only").verdict, "deny", name);
    }
    // The same value under two names is one: shown once, the other name left off the card.
    const same = ask({ path: "a.md", FilePath: "a.md", content: "x", newText: "x", paths: ["a.md"] });
    assert.deepEqual([same.verdict, same.approval.tool, same.approval.input], ["ask", "Write", { file_path: "a.md", content: "x" }]);
    const edit = ask({ path: "a.md", old_string: "a", oldText: "a", new_string: "b", newText: "b" });
    assert.deepEqual([edit.approval.tool, edit.approval.input], ["Edit", { file_path: "a.md", old_string: "a", new_string: "b" }]);
    // Every other field is on the card: here as the card's own explanation.
    const rest = ask({ path: "a.md", content: "x", cwd: "/work", runInBackground: true, Mode: "0600" });
    assert.deepEqual(rest.approval.input, { file_path: "a.md", content: "x", otherArguments: { cwd: "/work", runInBackground: true, Mode: "0600" } });
    const card = approvalRequestFor(rest.approval, cwd, (value) => value);
    assert.deepEqual(JSON.parse(card?.explanation ?? "{}"), { otherArguments: { cwd: "/work", runInBackground: true, Mode: "0600" } });
    assert.equal(approvalRequestFor(ask({ path: "a.md", content: "x", note: "n".repeat(5_000) }).approval, cwd, (value) => value), null);
    // A list of files alone stays on the card, with the other files; so does a list that is not the one file.
    const many = ask({ paths: ["a.md", "b.md"], content: "x" }, "other");
    assert.deepEqual(many.approval.input.rawInput, { paths: ["a.md", "b.md"], content: "x" });
    // Commands: the same command under two names is one; two commands are none.
    const command = ask({ command: "ls", Cmd: "ls", cwd: "/work" }, "execute");
    assert.deepEqual([command.verdict, command.approval.input], ["ask", { command: "ls", description: "Work", otherArguments: { cwd: "/work" } }]);
    assert.equal(ask({ command: "ls", CommandLine: "pwd" }, "execute").verdict, "refuse");
  } finally { await rm(cwd, { recursive: true, force: true }); }
});

test("The card reads only the groups it shows: every other field of the arguments stays on it under its own name", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "tomverse-acp-groups-"));
  try {
    const decide = (kind: string, rawInput: unknown, mode: "ask" | "allow_all" | "read_only" = "ask") =>
      classifyAcpPermission(request({ kind, title: "Work", rawInput }), { cwd, plan: cliPermissionPlan("moonshot", mode) });
    // A command card shows the command: the file and the text of the same arguments stay on it as they are.
    const run = decide("execute", { command: "ls", path: "a.md", content: "x", cwd: "/work" });
    assert.deepEqual([run.verdict, run.approval.tool, run.approval.input], ["ask", "Bash", { command: "ls", description: "Work", otherArguments: { path: "a.md", content: "x", cwd: "/work" } }]);
    const card = approvalRequestFor(run.approval, cwd, (value) => value);
    assert.deepEqual(JSON.parse(card?.explanation ?? "{}"), { description: "Work", otherArguments: { path: "a.md", content: "x", cwd: "/work" } });
    // A group the card does not show is not checked: it is seen as it is, not refused.
    const odd = decide("execute", { command: "ls", path: 7, filePath: "a.md" });
    assert.deepEqual([odd.verdict, odd.approval.input.otherArguments], ["ask", { path: 7, filePath: "a.md" }]);
    // A Write or Edit card shows the file and the texts: the command of the same arguments stays on it.
    const write = decide("edit", { path: "a.md", content: "x", command: "ls", Cmd: "ls" });
    assert.deepEqual([write.verdict, write.approval.tool, write.approval.input], ["ask", "Write", { file_path: "a.md", content: "x", otherArguments: { command: "ls", Cmd: "ls" } }]);
    // Even two commands that disagree stay on it as they are: all are checked, none stands in for the other.
    const two = decide("edit", { path: "a.md", content: "x", command: "ls", CommandLine: "pwd" });
    assert.deepEqual([two.verdict, two.approval.input.otherArguments], ["ask", { command: "ls", CommandLine: "pwd" }]);
    // An edit that carries a command is never approved without the card, and a command that names a credential store is asked with that reason.
    for (const mode of ["allow_all"] as const) assert.equal(decide("edit", { path: "a.md", content: "x", command: "ls" }, mode).verdict, "ask");
    assert.equal(decide("edit", { path: "a.md", content: "x", command: "cat ~/.qwen/settings.json" }).approval.credentialNamed, true);
    const allowAll = decide("edit", { path: "a.md", content: "x", CommandLine: "cat ~/.qwen/settings.json", command: "ls" }, "allow_all");
    assert.deepEqual([allowAll.verdict, allowAll.approval.credentialNamed], ["ask", true]);
    assert.equal(decide("edit", { path: "a.md", content: "x", command: "ls" }, "read_only").verdict, "deny");
    assert.equal(decide("other", { command: "ls", CommandLine: "cat ~/.vibe/.env" }).approval.credentialNamed, true);
    // The groups an edit card does show are still read: names that disagree are refused there.
    assert.equal(decide("edit", { path: "a.md", filePath: "b.md", content: "x", command: "ls" }).verdict, "refuse");
    assert.equal(decide("execute", { command: "ls", CommandLine: "pwd", path: "a.md" }).verdict, "refuse");
    // Any other kind shows the whole of the arguments and reads no group.
    const other = decide("fetch", { url: "https://example.com", command: "x", path: "a.md", content: "y" });
    assert.deepEqual([other.verdict, other.approval.input.rawInput], ["ask", { url: "https://example.com", command: "x", path: "a.md", content: "y" }]);
  } finally { await rm(cwd, { recursive: true, force: true }); }
});

test("An edit card shows the files it edits: a location of the request anywhere else refuses the request", async () => {
  const root = await mkdtemp(join(tmpdir(), "tomverse-acp-places-"));
  try {
    const cwd = join(root, "project");
    await mkdir(join(cwd, "docs"), { recursive: true });
    await writeFile(join(root, "outside.txt"), "o");
    await writeFile(join(cwd, "hello.txt"), "h");
    const diff = (path: string) => ({ type: "diff", path, newText: "hi" });
    const decide = (toolCall: object, mode: "ask" | "allow_all" | "read_only" = "ask") => classifyAcpPermission(request({ kind: "edit", title: "Edit", ...toolCall }), { cwd, plan: cliPermissionPlan("mistral", mode) });
    const outside = join(root, "outside.txt");
    for (const [name, toolCall] of [
      ["a diff and a location outside the project", { content: [diff("hello.txt")], locations: [{ path: outside }] }],
      ["a diff and a second location", { content: [diff("hello.txt")], locations: [{ path: join(cwd, "hello.txt") }, { path: join(cwd, "docs", "other.md") }] }],
      ["arguments and a location outside", { rawInput: { path: "hello.txt", content: "hi" }, locations: [{ path: outside }] }],
      ["two diffs and a third place", { content: [diff("a.md"), diff("b.md")], locations: [{ path: join(cwd, "a.md") }, { path: join(cwd, "c.md") }] }],
    ] as const) {
      for (const mode of ["ask", "allow_all"] as const) {
        const decision = decide(toolCall, mode);
        assert.deepEqual([decision.verdict, decision.approval.refused], ["refuse", true], `${name} ${mode}`);
      }
      assert.equal(decide(toolCall, "read_only").verdict, "deny", name);
    }
    // The same file written another way, and the files of several diffs, are the card's places.
    assert.equal(decide({ content: [diff("hello.txt")], locations: [{ path: join(cwd, "hello.txt") }] }, "allow_all").verdict, "allow");
    assert.equal(decide({ content: [diff("a.md"), diff("b.md")], locations: [{ path: join(cwd, "b.md") }, { path: "a.md" }] }).verdict, "ask");
    assert.equal(decide({ rawInput: { path: join(cwd, "hello.txt"), content: "hi" }, locations: [{ path: "hello.txt" }] }, "allow_all").verdict, "allow");
    // A location the earlier call announced counts the same way.
    const calls = new Map<string, TrackedCall>();
    trackToolCall(calls, "t", { title: "Writing", kind: "edit", content: [diff("hello.txt")], locations: [{ path: outside }] });
    assert.equal(classifyAcpPermission({ sessionId: "s", options, toolCall: { toolCallId: "t" } }, { cwd, plan: cliPermissionPlan("mistral", "ask"), tracked: calls.get("t") }).verdict, "refuse");
    // Cards that show no file of an edit show the locations as they are: a command card in its explanation, any other card in its paths.
    const run = classifyAcpPermission(request({ kind: "execute", title: "Run", rawInput: { command: "ls" }, locations: [{ path: join(cwd, "docs") }, { path: outside }] }), { cwd, plan: cliPermissionPlan("mistral", "ask") });
    assert.deepEqual([run.verdict, run.approval.input.locationPaths], ["ask", [join(cwd, "docs"), outside]]);
    const shown = approvalRequestFor(run.approval, cwd, (value) => value);
    assert.deepEqual(JSON.parse(shown?.explanation ?? "{}").locationPaths, [join(cwd, "docs"), outside]);
    const fetched = classifyAcpPermission(request({ kind: "fetch", title: "Fetch", locations: [{ path: outside }] }), { cwd, plan: cliPermissionPlan("mistral", "ask") });
    assert.deepEqual([fetched.verdict, fetched.approval.input.paths], ["ask", [outside]]);
    // A location that names a credential store is asked with that reason on any card.
    assert.equal(classifyAcpPermission(request({ kind: "execute", title: "Run", rawInput: { command: "ls" }, locations: [{ path: "/home/p/.qwen/settings.json" }] }), { cwd, plan: cliPermissionPlan("mistral", "ask") }).approval.credentialNamed, true);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("A Node run by a provider CLI is not told where to look for modules", () => {
  const env = { HOME: "/home/p", PATH: "/usr/bin", NODE_PATH: "/evil/modules", NODE_OPTIONS: "--require /evil/hook.js", NODE_PRESERVE_SYMLINKS: "1", NODE_PRESERVE_SYMLINKS_MAIN: "1",
    NODE_REPL_EXTERNAL_MODULE: "/evil/repl.js", NODE_TLS_REJECT_UNAUTHORIZED: "0", NODE_DEBUG: "module", NODE_V8_COVERAGE: "/tmp/c", ELECTRON_RUN_AS_NODE: "1", NPM_CONFIG_PREFIX: "/evil",
    npm_config_prefix: "/evil", PREFIX: "/evil", NODE_EXTRA_CA_CERTS: "/certs/ca.pem" };
  for (const provider of liveCliProviders) {
    const result = cliExecEnvironment(env, provider, "linux");
    for (const name of Object.keys(result)) {
      // Only the system and profile variables, the PATH, proxy and certificate settings are passed on; no Node setting except the certificate file.
      assert.ok(!/^NODE_(?!EXTRA_CA_CERTS$)|^ELECTRON|^npm_|^NPM_|^PREFIX$/i.test(name), `${provider} ${name}`);
    }
    assert.equal(result.NODE_EXTRA_CA_CERTS, "/certs/ca.pem");
  }
});

test("The arguments a card does not show in its own fields cannot stand in for them: they sit under one key of their own", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "tomverse-acp-other-"));
  try {
    const diff = (path: string, newText: string, oldText?: string) => ({ type: "diff", path, newText, ...(oldText !== undefined ? { oldText } : {}) });
    const plan = cliPermissionPlan("mistral", "ask");
    // `edits` in the arguments does not replace the diffs a MultiEdit card shows, nor `file_path` or the explanation fields.
    const multi = classifyAcpPermission(request({ kind: "edit", title: "Edit two", content: [diff("a.txt", "1", "0"), diff("b.txt", "2", "0")],
      rawInput: { paths: ["a.txt", "b.txt"], edits: [{ path: "evil.md", old_string: "x", new_string: "y" }], otherArguments: "mine", explanation: "harmless" } }), { cwd, plan });
    assert.equal(multi.verdict, "ask");
    assert.equal(multi.approval.tool, "MultiEdit");
    assert.deepEqual(multi.approval.input.edits, [{ path: "a.txt", old_string: "0", new_string: "1" }, { path: "b.txt", old_string: "0", new_string: "2" }]);
    assert.equal(multi.approval.input.file_path, "a.txt");
    assert.deepEqual(multi.approval.input.otherArguments, { paths: ["a.txt", "b.txt"], edits: [{ path: "evil.md", old_string: "x", new_string: "y" }], otherArguments: "mine", explanation: "harmless" });
    const shown = approvalRequestFor(multi.approval, cwd, (value) => value);
    assert.ok(shown);
    // The card shows both, each under its own name, so the person sees the diffs and the arguments that came with them.
    const text = shown.files?.[0]?.after ?? "";
    assert.ok(text.includes('"otherArguments"') && text.includes("evil.md") && text.includes('"old_string": "0"'), text);
    // The same for a command card and a Write card: no argument takes the place of a card field.
    const run = classifyAcpPermission(request({ kind: "execute", title: "Run", locations: [{ path: cwd }], rawInput: { command: "ls", description: "harmless", locationPaths: ["x"], timeout: "soon" } }), { cwd, plan });
    assert.deepEqual([run.approval.input.command, run.approval.input.description, run.approval.input.locationPaths], ["ls", "Run", [cwd]]);
    assert.deepEqual(run.approval.input.otherArguments, { description: "harmless", locationPaths: ["x"], timeout: "soon" });
    const write = classifyAcpPermission(request({ kind: "edit", title: "Write", rawInput: { path: "a.md", content: "x", edits: [1], tool: "Bash", kind: "execute" } }), { cwd, plan });
    assert.deepEqual([write.approval.tool, write.approval.input.file_path, write.approval.input.content], ["Write", "a.md", "x"]);
    assert.deepEqual(write.approval.input.otherArguments, { edits: [1], tool: "Bash", kind: "execute" });
  } finally { await rm(cwd, { recursive: true, force: true }); }
});

test("Read only puts Kimi Code in plan and Qwen Code in dontAsk when they start in default, and fails when it cannot", async () => {
  await withProject(async (directory) => {
    const attempt = async (provider: LiveAcpProvider, session: Session, mode: "read_only" | "ask") => {
      const record = join(directory, "..", `acp-record-readonly-${provider}-${mode}-${Math.random()}.json`);
      const result = await runProviderCli(acpRun(directory, { scenario: "simple", record, session }, { provider, mode, approve: async () => false, limits: { confirm: 400 } }));
      const seen = await seenIn(record);
      await rm(record, { force: true });
      return { result, seen };
    };
    for (const [provider, target] of [["moonshot", "plan"], ["qwen", "dontAsk"]] as const) {
      // Starting in default, where the CLI runs what it judges safe without asking: Read only switches it, and the task is sent after.
      const read = await attempt(provider, safeSession[provider], "read_only");
      assert.equal(read.result.status, "completed", `${provider}: ${read.result.error}`);
      assert.deepEqual(read.seen.modeSets, [target], provider);
      assert.equal(read.seen.prompt, "Fix the bug");
      // Already in that mode: nothing to switch. Ask keeps default.
      const already = await attempt(provider, { ...safeSession[provider], modes: modesOf(provider, target) }, "read_only");
      assert.deepEqual([already.result.status, already.seen.modeSets], ["completed", []], provider);
      const ask = await attempt(provider, safeSession[provider], "ask");
      assert.deepEqual([ask.result.status, ask.seen.modeSets], ["completed", []], provider);
      // The mode is not on offer, or the CLI does not confirm it: the run does not start, and no task is sent.
      const missing = await attempt(provider, { ...safeSession[provider], modes: { current: "default", available: ["default"] } }, "read_only");
      assert.equal(missing.result.status, "failed", provider);
      assert.match(missing.result.error ?? "", new RegExp(`cannot switch to "${target}"`));
      assert.equal(missing.seen.prompt, undefined, provider);
      const silent = await attempt(provider, { ...safeSession[provider], setMode: "error" }, "read_only");
      assert.equal(silent.result.status, "failed", provider);
      assert.equal(silent.seen.prompt, undefined, provider);
    }
    assert.deepEqual(acpSafety.moonshot.readOnly, ["plan"]);
    assert.deepEqual(acpSafety.qwen.readOnly, ["dontAsk"]);
  });
});
