import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { linkSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Workspace } from "../../tomverse-cli/src/workspace.js";
import { readGitInFolder } from "../src/host/git-worktree";
import { bindProjectRoot } from "../src/host/project-root";
import { claudeParser } from "../src/host/provider-cli-exec";
import { readOnlyShellPlan, runReadOnlyShell, shellReadNote, tokenizeShell } from "../src/host/provider-cli-shell-read";

const bash = (command: string, extra: Record<string, unknown> = {}) => ({ id: "r1", tool: "Bash", input: { command, ...extra } });

function project() {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "tv-shell-read-")));
  mkdirSync(join(root, "locales"));
  writeFileSync(join(root, "locales", "desktopCodeProjects.ts"), "export const a = 1;\n");
  writeFileSync(join(root, "notes.txt"), Array.from({ length: 30 }, (_, i) => "line " + (i + 1)).join("\n") + "\n");
  writeFileSync(join(root, ".env"), "TOKEN=abc\n");
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.email=t@example.test", "-c", "user.name=t", "-c", "commit.gpgsign=false", ...args], { cwd: root, stdio: "pipe" });
  git("init", "-q", "-b", "main");
  git("add", "locales", "notes.txt");
  git("commit", "-q", "-m", "first");
  git("commit", "-q", "--allow-empty", "-m", "second");
  return root;
}

test("the reported compound read is one host plan, and its steps are fixed reads", () => {
  const root = "H:\\Project\\ai-chat-hub-desktop-studio-v2";
  const command = 'cd "H:\\Project\\ai-chat-hub-desktop-studio-v2" && ls locales/desktopCodeProjects.ts 2>/dev/null; git log --oneline -3 origin/develop; ' +
    "git merge-base HEAD origin/develop | head -1; git rev-list --count HEAD..origin/develop 2>/dev/null";
  const plan = readOnlyShellPlan(bash(command, { description: "Check branch state" }), root, "win32");
  assert.ok(plan);
  assert.deepEqual(plan.items.map(item => [item.join, item.step.kind, item.quiet]), [
    ["first", "cd", false], ["and", "list", true], ["then", "git", false], ["then", "git", false], ["then", "git", true]]);
  assert.deepEqual(plan.items[2]!.step, { kind: "git", args: ["--literal-pathspecs", "-c", "log.showSignature=false", "log", "--no-ext-diff", "--no-textconv", "--oneline", "-3", "origin/develop"], scoped: true });
  assert.deepEqual(plan.items[3]!.filters, [{ kind: "head", lines: 1 }]);
  // Git Bash spells the same folder /h/Project/...
  assert.ok(readOnlyShellPlan(bash("cd /h/Project/ai-chat-hub-desktop-studio-v2 && git status --short"), root, "win32"));
});

test("anything that could write, run a program, expand or leave the project keeps the card", () => {
  const root = "/work/project";
  for (const command of [
    "git push origin main", "git fetch origin", "git -c core.pager=sh log", "git log --output=/tmp/x", "git diff --ext-diff",
    "git log --textconv", "git branch new-name", "git branch -D main", "git remote -v", "git config --list", "git diff --no-index a b",
    "git checkout main", "git stash", "git status && rm -rf .", "ls > out.txt", "cat notes.txt > copy.txt", "ls $(pwd)", "ls `pwd`",
    "echo $HOME", "cat ~/.ssh/id_rsa", "cat /etc/passwd", "cat ../other/file", "cd .. && ls", "cd /tmp && ls", "cat .env",
    "git show HEAD:.env", "git log -- .env", "ls *.ts", "ls && sleep 100 &", "ls || rm x", "find . -delete", "npm test", "grep -r x .",
    "cd src", "head -n 5", "ls | sh", "ls | tee out.txt", "git log | xargs rm", "git status 1>/dev/null", "cat notes.txt # c",
    'cat "a$b"', "ls ;; ls", "&& ls",
    // Output that carries file contents, paths read from the repository root, and signature checks.
    "git show HEAD:private.txt", "git cat-file -e HEAD:notes.txt", "git show HEAD", "git show --format=%h HEAD", "git diff", "git diff HEAD~1",
    "git status -v", "git log -p", "git log --patch", "git log -u", "git log --format=%GG", "git log --pretty=format:%G?", "git branch --format=x",
    "git branch --sort=refname new-branch", "git branch -v new-branch", "git log --follow -- notes.txt",
  ]) assert.equal(readOnlyShellPlan(bash(command), root, "linux"), null, command);
  assert.equal(readOnlyShellPlan({ id: "r", tool: "PowerShell", input: { command: "git status" } }, root, "win32"), null);
  assert.equal(readOnlyShellPlan(bash("git status", { run_in_background: true }), root, "linux"), null);
  assert.equal(readOnlyShellPlan(bash("git status", { unexpected: 1 }), root, "linux"), null);
});

test("patch-free history reads stay served", () => {
  for (const command of ["git show --stat HEAD", "git show -s --format=%h HEAD", "git diff --stat", "git diff --name-only HEAD~1",
    "git log --oneline -- src", "git status -sb", "git branch --show-current", "git branch --contains HEAD", "git --no-pager log -3"]) {
    assert.ok(readOnlyShellPlan(bash(command), "/work/project", "linux"), command);
  }
});

test("git branch with a name is always a listing", () => {
  const plan = readOnlyShellPlan(bash("git branch --contains HEAD feature"), "/work/project", "linux");
  assert.deepEqual(plan?.items[0]!.step, { kind: "git", args: ["--literal-pathspecs", "-c", "log.showSignature=false", "branch", "--list", "--contains", "HEAD", "feature"] });
});

test("the tokenizer keeps quoted words and refuses expansion", () => {
  assert.deepEqual(tokenizeShell(`git log --format='%h %s' -2`), [{ word: "git" }, { word: "log" }, { word: "--format=%h %s" }, { word: "-2" }]);
  assert.equal(tokenizeShell(`echo "$HOME"`), null);
  assert.equal(tokenizeShell("ls 2>err.txt"), null);
});

test("the host runs the plan with project reads and Git, in shell order", async () => {
  const root = project();
  const proj = bindProjectRoot(root);
  writeFileSync(join(root, "partial.txt"), "one\ntwo");
  const command = `cd "${root}" && ls locales/desktopCodeProjects.ts 2>/dev/null; git log --oneline -3; git rev-list --count HEAD 2>/dev/null; ` +
    "head -2 notes.txt; tail -n 1 notes.txt; wc -l notes.txt; wc -l partial.txt; cat partial.txt | wc -l; cat notes.txt | wc -l; git log --oneline | wc -l; git rev-parse --verify nope 2>/dev/null && ls; pwd";
  const plan = readOnlyShellPlan(bash(command), root);
  assert.ok(plan);
  const results = await runReadOnlyShell(plan, { project: proj, workspace: () => new Workspace(root), redact: text => text,
    git: (folder, args, scoped) => readGitInFolder(proj, folder, args, scoped) }, new AbortController().signal);
  const byCommand = Object.fromEntries(results.map(row => [row.command, row]));
  assert.equal(byCommand["ls locales/desktopCodeProjects.ts"]!.output, "locales/desktopCodeProjects.ts");
  assert.match(byCommand["git log --oneline -3"]!.output, /second\n[0-9a-f]+ first$/);
  assert.equal(byCommand["git rev-list --count HEAD"]!.output, "2");
  assert.equal(byCommand["head -2 notes.txt"]!.output, "line 1\nline 2");
  assert.equal(byCommand["tail -n 1 notes.txt"]!.output.trim(), "line 30");
  assert.equal(byCommand["wc -l notes.txt"]!.output, "30 notes.txt");
  assert.equal(byCommand["wc -l partial.txt"]!.output, "1 partial.txt");
  assert.equal(byCommand["cat partial.txt | wc -l"]!.output, "1");
  assert.equal(byCommand["cat notes.txt | wc -l"]!.output, "30");
  assert.equal(byCommand["git log --oneline | wc -l"]!.output, "2");
  assert.deepEqual([byCommand["git rev-parse --verify nope"]!.exitCode, byCommand["git rev-parse --verify nope"]!.output], [128, ""]);
  assert.equal(byCommand["ls"]!.skipped, true);
  assert.equal(byCommand["pwd"]!.output, root);
});

test("a missing folder fails cd, and a nested repository is never read with its own settings", async () => {
  const root = project();
  const proj = bindProjectRoot(root);
  mkdirSync(join(root, "nested"));
  execFileSync("git", ["init", "-q"], { cwd: join(root, "nested"), stdio: "pipe" });
  const run = async (command: string) => {
    const plan = readOnlyShellPlan(bash(command), root);
    assert.ok(plan, command);
    return runReadOnlyShell(plan, { project: proj, workspace: () => new Workspace(root), redact: text => text,
      git: (folder, args, scoped) => readGitInFolder(proj, folder, args, scoped) }, new AbortController().signal);
  };
  const missing = await run("cd missing && pwd");
  assert.deepEqual(missing.map(row => [row.exitCode, row.skipped ?? false]), [[1, false], [null, true]]);
  const [, nested] = await run("cd nested && git status --short");
  assert.equal(nested!.exitCode, 128);
  const [, outer] = await run("cd locales && git status --short");
  assert.equal(outer!.exitCode, 0);
  // The shell would read notes.txt from the old folder; the host stops instead of reading missing/notes.txt.
  const after = await run("cd missing; cat notes.txt");
  assert.deepEqual(after.map(row => [row.exitCode, row.skipped ?? false]), [[1, false], [null, true]]);
});

test("a project inside a larger repository sees only its own files and history", async () => {
  const repo = project();
  mkdirSync(join(repo, "app"));
  writeFileSync(join(repo, "app", "inside.txt"), "x\n");
  writeFileSync(join(repo, "outside.txt"), "y\n");
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.email=t@example.test", "-c", "user.name=t", "-c", "commit.gpgsign=false", ...args], { cwd: repo, stdio: "pipe" });
  git("add", "app", "outside.txt");
  git("commit", "-q", "-m", "both");
  writeFileSync(join(repo, "outside.txt"), "changed\n");
  const root = join(repo, "app");
  const proj = bindProjectRoot(root);
  const plan = readOnlyShellPlan(bash("git status --short; git log --stat --oneline; git diff --stat HEAD~1; git ls-files; git log --stat --oneline --; git status --short --"), root);
  assert.ok(plan);
  const rows = await runReadOnlyShell(plan, { project: proj, workspace: () => new Workspace(root), redact: text => text,
    git: (folder, args, scoped) => readGitInFolder(proj, folder, args, scoped) }, new AbortController().signal);
  for (const row of rows) {
    assert.equal(row.exitCode, 0, row.command + ": " + row.output);
    assert.doesNotMatch(row.output, /outside\.txt|notes\.txt|desktopCodeProjects/, row.command);
  }
  assert.match(rows[3]!.output, /^inside\.txt$/);
});

test("git show never prints a blob: every object is peeled to a commit", async () => {
  const root = project();
  const proj = bindProjectRoot(root);
  const blob = execFileSync("git", ["rev-parse", "HEAD:notes.txt"], { cwd: root, encoding: "utf8" }).trim();
  const plan = readOnlyShellPlan(bash("git show --stat " + blob), root);
  assert.ok(plan);
  const [row] = await runReadOnlyShell(plan, { project: proj, workspace: () => new Workspace(root), redact: text => text,
    git: (folder, args, scoped) => readGitInFolder(proj, folder, args, scoped) }, new AbortController().signal);
  assert.equal(row!.exitCode, 128);
  assert.doesNotMatch(row!.output, /line 1/);
  assert.equal(readOnlyShellPlan(bash("git show --stat HEAD~1..HEAD"), root), null);
});

test("the CLI's view of a host-answered line is a done command with its results, not a failure", () => {
  const parse = claudeParser();
  parse({ type: "assistant", uuid: "u", message: { content: [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "git status" } }] } });
  const note = "Desktop skipped this shell command.\n" + shellReadNote([{ command: "git status --short", exitCode: 0, output: " M a.ts" }]);
  const [event] = parse({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", is_error: true, content: note }] } });
  assert.deepEqual(event, { type: "command", id: "t1", command: "", state: "done", output: "$ git status --short\n M a.ts" });
  // A real command that fails stays failed even if it prints the same words.
  parse({ type: "assistant", uuid: "v", message: { content: [{ type: "tool_use", id: "t2", name: "Bash", input: { command: "npm test" } }] } });
  const [failed] = parse({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t2", is_error: true,
    content: "FAIL\n" + shellReadNote([]) }] } });
  assert.equal((failed as { state: string }).state, "failed");
});

test("the reported git grep line is one host plan, with literal paths and the exclusion kept", () => {
  const root = "H:\\Project\\ai-chat-hub";
  const command = `cd "H:/Project/ai-chat-hub" && git grep -n -i -E "glm[-_ ]?5[.-]?4|minimax[-_ ]?m4" -- . ':!node_modules' | head -80`;
  const plan = readOnlyShellPlan(bash(command), root, "win32");
  assert.ok(plan);
  assert.deepEqual(plan.items[1]!.step, { kind: "git", grep: "lines", args: ["grep", "--no-color", "--no-textconv", "--no-full-name", "-z", "-I", "-n", "-i", "-E",
    "-e", "glm[-_ ]?5[.-]?4|minimax[-_ ]?m4", "--", ":(literal).", ":(exclude)node_modules"] });
  assert.deepEqual(plan.items[1]!.filters, [{ kind: "head", lines: 80 }]);
  for (const served of ["git grep -rn foo", "git grep -C3 -e foo -e bar src", "git grep -l foo -- '*.ts'", "git grep --count foo",
    "git grep -nw foo -- src ':^src/vendor'", "git grep --max-count 2 foo", "git --no-pager grep foo", "sed -n '5,20p' notes.txt", "sed -n 3p notes.txt"]) {
    assert.ok(readOnlyShellPlan(bash(served), "/work/project", "linux"), served);
  }
});

test("git grep that hides file names, reads a pattern file, runs a program or leaves the project keeps the card", () => {
  for (const command of ["git grep -h foo", "git grep --heading foo", "git grep -z foo", "git grep --null foo", "git grep -f .env",
    "git grep -O foo", "git grep --open-files-in-pager=vi foo", "git grep --no-index foo", "git grep --full-name foo", "git grep -q foo",
    "git grep --recurse-submodules foo", "git grep -p foo", "git grep --textconv foo", "git grep foo -- ../other", "git grep foo -- '../*.ts'",
    "git grep foo -- '/etc/*'", "git grep foo -- .env", "git grep foo -- ':(top)src'", "git grep foo -- ':!:(top)x'", "git grep -C x foo", "git grep -e foo --and -e bar", "git grep --not -e foo",
    "git grep", "sed -i 's/a/b/' notes.txt", "sed -n '1,5p' .env", "sed -n '1,5p' ../x", "sed -n '5,1p' notes.txt", "sed -n 1p",
    "sed -n '1,3p;w out' notes.txt"]) {
    assert.equal(readOnlyShellPlan(bash(command), "/work/project", "linux"), null, command);
  }
});

test("git grep runs with Git, drops credential files from lines and names, and sed prints a line range", async () => {
  const root = project();
  const proj = bindProjectRoot(root);
  const run = async (command: string) => {
    const plan = readOnlyShellPlan(bash(command), root);
    assert.ok(plan, command);
    return runReadOnlyShell(plan, { project: proj, workspace: () => new Workspace(root), redact: text => text,
      git: (folder, args, scoped) => readGitInFolder(proj, folder, args, scoped) }, new AbortController().signal);
  };
  const [match] = await run("git grep -n -e 'line 30'");
  assert.deepEqual([match!.exitCode, match!.output], [0, "notes.txt:30:line 30"]);
  // .env is untracked and not ignored, so --untracked searches it; its lines and its name never reach the CLI.
  const [lines] = await run("git grep -n --untracked -e TOKEN -e 'line 1$'");
  assert.deepEqual([lines!.exitCode, lines!.output], [0, "notes.txt:1:line 1"]);
  const [names] = await run("git grep -l --untracked -e TOKEN -e 'line 1$'");
  assert.equal(names!.output, "notes.txt");
  const [onlySecret] = await run("git grep --untracked TOKEN");
  assert.deepEqual([onlySecret!.exitCode, onlySecret!.output], [1, ""]);
  // A group separator stays between groups of one shown file and never marks where a credential file's lines were.
  const [groups] = await run("git grep -n -C1 -e 'line 5$' -e 'line 15$'");
  const rows = (from: number) => [from, from + 1, from + 2].map(n => "notes.txt:" + n + ":line " + n).join("\n");
  assert.equal(groups!.output, rows(4) + "\n--\n" + rows(14));
  const [guess] = await run("git grep --untracked -n -C1 -e 'line 30$' -e TOKEN");
  assert.equal(guess!.output, "notes.txt:29:line 29\nnotes.txt:30:line 30");
  const [none] = await run("git grep nothing-matches-this");
  assert.deepEqual([none!.exitCode, none!.output], [1, ""]);
  const [excluded] = await run("git grep -c line -- . ':!notes.txt'");
  assert.deepEqual([excluded!.exitCode, excluded!.output], [1, ""]);
  assert.equal((await run(`cd locales && git grep -n "export const"`))[1]!.output, "desktopCodeProjects.ts:1:export const a = 1;");
  const [range] = await run("sed -n '2,3p' notes.txt");
  assert.equal(range!.output, "line 2\nline 3");
  const [past] = await run("sed -n '40,50p' notes.txt");
  assert.deepEqual([past!.exitCode, past!.output], [0, ""]);
});

test("git grep never shows a hard link to a credential file, and a name with a line break fails the read", async () => {
  const root = project();
  const proj = bindProjectRoot(root);
  linkSync(join(root, ".env"), join(root, "plain.txt"));
  const host = (git: (folder: string, args: string[], scoped: boolean) => Promise<string>) =>
    ({ project: proj, workspace: () => new Workspace(root), redact: (text: string) => text, git });
  const run = async (command: string, git = (folder: string, args: string[], scoped: boolean) => readGitInFolder(proj, folder, args, scoped)) => {
    const plan = readOnlyShellPlan(bash(command), root);
    assert.ok(plan, command);
    return runReadOnlyShell(plan, host(git), new AbortController().signal);
  };
  const [linked] = await run("git grep -n --untracked TOKEN");
  assert.deepEqual([linked!.exitCode, linked!.output], [1, ""]);
  const [listed] = await run("git grep -l --untracked TOKEN");
  assert.deepEqual([listed!.exitCode, listed!.output], [1, ""]);
  // A name such as "secrets/.env<newline>notes.txt" ends in an ordinary name: the read fails rather than judging that piece.
  const crafted = async (_folder: string, args: string[]) => args.includes("-l") ? "secrets/.env\nnotes.txt\0" : "secrets/.env\nnotes.txt\x001\0TOKEN=abc\n";
  const [broken] = await run("git grep -n TOKEN", crafted);
  assert.equal(broken!.exitCode, 128);
  assert.doesNotMatch(broken!.output, /abc/);
  // A line whose name is not in the listing of the same search is never shown.
  const [stray] = await run("git grep -n TOKEN", async (_folder, args) => args.includes("-l") ? "notes.txt\0" : "notes.txt\x001\0x\nother.txt\x001\0TOKEN=abc\n");
  assert.deepEqual([stray!.exitCode, /abc/.test(stray!.output)], [128, false]);
  assert.equal(readOnlyShellPlan(bash("git grep --cached TOKEN"), root), null);
});

test("git grep hides folders project reads skip, and sed fails on a file the read refuses", async () => {
  const root = project();
  const proj = bindProjectRoot(root);
  mkdirSync(join(root, ".cache"));
  writeFileSync(join(root, ".cache", "kept.txt"), "CACHED value\n");
  writeFileSync(join(root, "visible.txt"), "CACHED value\n");
  writeFileSync(join(root, "data.bin"), Buffer.from([0, 1, 2, 0, 10]));
  execFileSync("git", ["add", ".cache", "visible.txt"], { cwd: root, stdio: "pipe" });
  const run = async (command: string) => {
    const plan = readOnlyShellPlan(bash(command), root);
    assert.ok(plan, command);
    return runReadOnlyShell(plan, { project: proj, workspace: () => new Workspace(root), redact: text => text,
      git: (folder, args, scoped) => readGitInFolder(proj, folder, args, scoped) }, new AbortController().signal);
  };
  const [lines] = await run("git grep -n CACHED");
  assert.deepEqual([lines!.exitCode, lines!.output], [0, "visible.txt:1:CACHED value"]);
  const [inside] = await run("git grep -n CACHED -- . ':!visible.txt'");
  assert.deepEqual([inside!.exitCode, inside!.output], [1, ""]);
  const [binary, after] = await run("sed -n 1p data.bin && pwd");
  assert.equal(binary!.exitCode, 1);
  assert.equal(after!.skipped, true);
  // A range longer than one read, by lines or by bytes, says the file continues.
  writeFileSync(join(root, "long.txt"), Array.from({ length: 900 }, (_, i) => "row " + (i + 1)).join("\n") + "\n");
  writeFileSync(join(root, "wide.txt"), Array.from({ length: 20 }, () => "x".repeat(1_000)).join("\n") + "\n");
  const [long] = await run("sed -n '1,900p' long.txt");
  assert.match(long!.output, /\n\[file continues\]$/);
  const [wide] = await run("sed -n '1,20p' wide.txt");
  // A body at the byte limit plus the mark goes over the output limit, which marks the cut in its own words.
  assert.match(wide!.output, /\n\[(file continues|output truncated)\]$/);
  const [whole] = await run("sed -n '1,3p' long.txt");
  assert.equal(whole!.output, "row 1\nrow 2\nrow 3");
});
