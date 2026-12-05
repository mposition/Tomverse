import assert from "node:assert/strict";
import test from "node:test";
import type { GhRunner } from "../src/host/github-cli";
import { cliExecEnvironment, runtimeProcessEnvironment, type CliApproval } from "../src/host/provider-cli-exec";
import { githubCliGuidance } from "../src/host/provider-cli-github";
import { githubRead, githubReadArgs, githubReadForShell, githubReadGuidance, readGithubFile } from "../src/host/provider-cli-github-read";
import { splitLocalProposal } from "../src/host/provider-cli-project";

// Made-up values, put together at run time so no credential-shaped literal sits in the source.
const sampleToken = ["gh", "p_", "0123456789abcdef0123456789abcdef0123"].join("");

test("a Code runtime gets the profile folders gh needs, never a token or a Tomverse variable", () => {
  const source = { Path: "C:\\Windows", APPDATA: "C:\\Users\\Ada\\AppData\\Roaming", USERPROFILE: "C:\\Users\\Ada", HOME: "C:\\Users\\Ada",
    LOCALAPPDATA: "C:\\Users\\Ada\\AppData\\Local", GH_CONFIG_DIR: "D:\\gh", CLAUDE_CONFIG_DIR: "D:\\claude", SystemRoot: "C:\\Windows",
    GH_TOKEN: sampleToken, GITHUB_TOKEN: sampleToken, TOMVERSE_SESSION: "session", OPENAI_API_KEY: "sk-test", ELECTRON_RUN_AS_NODE: "1" };
  const runtime = runtimeProcessEnvironment(source);
  for (const name of ["Path", "APPDATA", "USERPROFILE", "HOME", "LOCALAPPDATA", "GH_CONFIG_DIR", "CLAUDE_CONFIG_DIR", "SystemRoot"]) {
    assert.equal(runtime[name], source[name as keyof typeof source], name);
  }
  for (const name of ["GH_TOKEN", "GITHUB_TOKEN", "TOMVERSE_SESSION", "OPENAI_API_KEY", "ELECTRON_RUN_AS_NODE"]) assert.equal(runtime[name], undefined, name);
  // What the runtime holds reaches the CLI: the gh sign-in folders, never a token.
  const cli = cliExecEnvironment(runtime, "anthropic", "win32");
  assert.equal(cli.APPDATA, source.APPDATA);
  assert.equal(cli.GH_CONFIG_DIR, "D:\\gh");
  assert.equal(Object.values(cli).includes(sampleToken), false);
  assert.equal(cliExecEnvironment(source, "openai", "win32").GH_TOKEN, undefined);
});

test("a GitHub read is one GET of a contents path, encoded, with a valid repository, path and ref", () => {
  assert.deepEqual(githubReadArgs({ kind: "github", repo: "mposition/private-docs", path: "docs/product/work items/AEO-03.md", ref: "main" }),
    ["api", "--method", "GET", "repos/mposition/private-docs/contents/docs/product/work%20items/AEO-03.md?ref=main"]);
  assert.equal(githubReadArgs({ kind: "github", repo: "a/b", path: "README.md" }).at(-1), "repos/a/b/contents/README.md");
  // "." is the repository root.
  assert.equal(githubReadArgs({ kind: "github", repo: "a/b", path: ".", ref: "dev" }).at(-1), "repos/a/b/contents?ref=dev");
  const valid = (input: object) => githubRead.safeParse({ kind: "github", ...input }).success;
  assert.equal(valid({ repo: "owner/repo", path: "docs/a.md" }), true);
  assert.equal(valid({ repo: "owner/.github", path: "profile/README.md", ref: "feature/x-1" }), true);
  assert.equal(valid({ repo: "owner/repo/extra", path: "a.md" }), false);
  assert.equal(valid({ repo: "owner/..", path: "a.md" }), false);
  assert.equal(valid({ repo: "owner/repo", path: "../a.md" }), false);
  assert.equal(valid({ repo: "owner/repo", path: "docs//a.md" }), false);
  assert.equal(valid({ repo: "owner/repo", path: "a.md?x=1" }), false);
  assert.equal(valid({ repo: "owner/repo", path: "a.md", ref: "-x" }), false);
  assert.equal(valid({ repo: "owner/repo", path: "a.md", ref: "main..dev" }), false);
  assert.equal(valid({ repo: "owner/repo", path: "a.md", method: "POST" }), false);
  // A credential file by name is refused as it is in the project.
  assert.equal(valid({ repo: "owner/repo", path: "config/.env" }), false);
  assert.equal(valid({ repo: "owner/repo", path: "keys/id_rsa" }), false);
});

test("a plain gh api contents read in a shell request becomes a host read; anything else keeps its approval", () => {
  const shell = (command: string, tool = "Bash"): CliApproval => ({ id: "a", tool, input: { command } }) as CliApproval;
  assert.deepEqual(githubReadForShell(shell('gh api repos/mposition/tomverse-private-docs/contents/docs/product/work-items/AEO-03.md?ref=main -H "Accept: application/vnd.github.raw"')),
    { kind: "github", repo: "mposition/tomverse-private-docs", path: "docs/product/work-items/AEO-03.md", ref: "main" });
  assert.deepEqual(githubReadForShell(shell("gh.exe api -X GET /repos/a/b/contents/docs/x%20y.md", "PowerShell")),
    { kind: "github", repo: "a/b", path: "docs/x y.md" });
  assert.deepEqual(githubReadForShell(shell("gh api repos/a/b/contents?ref=main")), { kind: "github", repo: "a/b", path: ".", ref: "main" });
  assert.deepEqual(githubReadForShell(shell("gh api repos/a/b/contents/")), { kind: "github", repo: "a/b", path: "." });
  for (const command of [
    "gh api repos/a/b/contents/docs/",
    "gh api repos/a/b/contents/./x.md",
    "gh api repos/a/b/contents/x.md --method POST",
    "gh api repos/a/b/contents/x.md -f message=hi",
    "gh api repos/a/b/contents/x.md -H 'Authorization: token abc'",
    "gh api repos/a/b/pulls",
    "gh api graphql -f query=x",
    "gh api repos/a/b/contents/x.md | head",
    "gh api repos/a/b/contents/x.md; rm -rf .",
    "gh api repos/a/b/contents/$(whoami)",
    "gh api repos/a/b/contents/x.md repos/a/b/contents/y.md",
    "gh api repos/a/b/contents/.env",
    "gh auth token",
    "gh repo clone a/b",
  ]) assert.equal(githubReadForShell(shell(command)), null, command);
  assert.equal(githubReadForShell({ id: "a", tool: "Read", input: { file_path: "x" } } as CliApproval), null);
});

test("a GitHub read returns the content, or a fixed reason that never repeats gh's own output", async () => {
  const read = { kind: "github", repo: "a/b", path: "docs/x.md", ref: "main" } as const;
  const calls: string[][] = [];
  const answer = (code: number | null, stdout: string, stderr = ""): GhRunner => async (args) => { calls.push([...args]); return { code, stdout, stderr }; };
  const metadata = (text: string, more: object = {}) => JSON.stringify({ type: "file", name: "x.md", path: "docs/x.md", encoding: "base64",
    content: Buffer.from(text).toString("base64").replace(/(.{60})/g, "$1\n"), ...more });
  assert.deepEqual(JSON.parse(await readGithubFile(answer(0, metadata("# Title\nbody")), read)), { repo: "a/b", path: "docs/x.md", ref: "main", content: "# Title\nbody" });
  assert.deepEqual(calls[0], githubReadArgs(read));
  const large = JSON.parse(await readGithubFile(answer(0, metadata("x".repeat(70_000))), read));
  assert.equal(large.content.length, 64 * 1024);
  assert.equal(large.truncated, true);
  // A symlink (or a path GitHub resolved to another file) is never followed to its target, a credential file included.
  assert.match(JSON.parse(await readGithubFile(answer(0, metadata("SECRET=1", { path: ".env", name: ".env" })), read)).error, /not a plain file/);
  assert.match(JSON.parse(await readGithubFile(answer(0, JSON.stringify({ type: "symlink", name: "x.md", path: "docs/x.md", target: "../.env" })), read)).error, /not a plain file/);
  assert.match(JSON.parse(await readGithubFile(answer(0, JSON.stringify({ type: "submodule", name: "x.md", path: "docs/x.md" })), read)).error, /not a plain file/);
  assert.match(JSON.parse(await readGithubFile(answer(0, metadata("", { encoding: "none", content: "" })), read)).error, /too large/);
  assert.match(JSON.parse(await readGithubFile(answer(0, "not json"), read)).error, /could not read/);
  // The withhold check sees the decoded text, so a quoted assignment is not hidden by JSON escaping.
  const seen: string[] = [];
  const withheld = JSON.parse(await readGithubFile(answer(0, metadata('API_KEY="abc"\n')), read, { withhold: (text) => { seen.push(text); return text.includes('"abc"'); } }));
  assert.deepEqual(seen, ['API_KEY="abc"\n']);
  assert.match(withheld.error, /withheld/);
  assert.equal(withheld.content, undefined);
  // A folder lists names only, never a credential file's.
  assert.deepEqual(JSON.parse(await readGithubFile(answer(0, JSON.stringify([{ type: "file", name: "a.md", path: "docs/a.md" },
    { type: "file", name: ".env", path: "docs/.env" }, { type: "dir", name: "sub", path: "docs/sub" }])), read)).entries,
    [{ name: "a.md", type: "file" }, { name: "sub", type: "dir" }]);
  // Stopping the task stops the read.
  const stop = new AbortController();
  stop.abort();
  await assert.rejects(readGithubFile(async (_args, options) => { assert.equal(options?.signal, stop.signal); return { code: null, stdout: "", stderr: "" }; }, read, { signal: stop.signal }));
  const unsigned = await readGithubFile(answer(1, "", "To get started with GitHub CLI, please run: gh auth login private-detail"), read);
  assert.match(JSON.parse(unsigned).error, /not signed in/);
  assert.doesNotMatch(unsigned, /private-detail/);
  assert.match(JSON.parse(await readGithubFile(answer(1, "", "gh: Not Found (HTTP 404)"), read)).error, /Not found/);
  assert.match(JSON.parse(await readGithubFile(answer(null, ""), read)).error, /could not start/);
  assert.match(JSON.parse(await readGithubFile(null, read)).error, /not installed/);
});

test("every CLI can ask for a GitHub read with the project block, and is told its sign-in is the computer's own", () => {
  const block = (input: object) => "Reading the work item.\n```tomverse-project\n" + JSON.stringify(input) + "\n```";
  assert.deepEqual(splitLocalProposal(block({ kind: "github", repo: "a/b", path: "docs/x.md", ref: "main" })),
    { proposal: { kind: "github", repo: "a/b", path: "docs/x.md", ref: "main" }, prose: "Reading the work item." });
  assert.equal(splitLocalProposal(block({ kind: "github", repo: "a/b", path: "../x.md" })), null);
  assert.match(githubReadGuidance, /"kind":"github"/);
  const guidance = githubCliGuidance("ready");
  assert.match(guidance, /this computer's own gh sign-in/);
  assert.doesNotMatch(guidance, /separate environment/);
  assert.match(guidance, /never ask the person to supply credentials/);
  // A remote project has no host GitHub reads, so it is not pointed at a block it cannot use.
  assert.doesNotMatch(githubCliGuidance("ready", false), /tomverse-project/);
});
