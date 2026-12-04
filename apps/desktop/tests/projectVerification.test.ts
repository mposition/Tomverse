import assert from "node:assert/strict";
import { linkSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { planCommand } from "../../tomverse-cli/src/commands.js";
import { Workspace } from "../../tomverse-cli/src/workspace.js";
import { captureProjectScripts, managedScriptPlan, runProjectScript, trustedScriptPlan } from "../src/host/project-scripts";
import { localActionForShell, ordinaryFileRequest, projectFileResult, readLocalProposal, searchProject, splitLocalProposal } from "../src/host/provider-cli-project";
import { bindProjectRoot } from "../src/host/project-root";

const makeRoot = () => mkdtempSync(join(tmpdir(), "desktop-verification-"));
const script = { kind: "script" as const, name: "test", folder: "apps/sample" };

test("only an explicitly trusted npm package runs, from its own folder, with its saved script definitions", async () => {
  const root = makeRoot();
  const pkg = join(root, "apps", "sample");
  mkdirSync(pkg, { recursive: true });
  writeFileSync(join(root, "package.json"), JSON.stringify({ workspaces: ["apps/*"] }));
  writeFileSync(join(pkg, "package.json"), JSON.stringify({ scripts: { test: "node check.cjs" } }));
  writeFileSync(join(pkg, "check.cjs"), "require('node:fs').writeFileSync('proof', 'verified'); console.log('local-only output');");
  const grant = captureProjectScripts(root);
  assert.deepEqual(grant.map(item => item.folder), [script.folder]);
  assert.equal(trustedScriptPlan(root, script, []), null);
  for (const bad of ["--help", "deploy", "test:publish", "test && echo more"]) {
    assert.equal(trustedScriptPlan(root, { ...script, name: bad }, grant), null);
  }
  const plan = managedScriptPlan(root, planCommand({ command: "npm run test", timeoutSeconds: 10 }, pkg, 30000), grant);
  assert.ok(plan);
  assert.equal(plan.timeoutMs, 10000);
  const proof = await runProjectScript(plan, new AbortController().signal);
  assert.equal(proof.exitCode, 0);
  assert.equal(proof.stdout, "");
  assert.equal(readFileSync(join(pkg, "proof"), "utf8"), "verified");
  assert.equal(managedScriptPlan(root, planCommand({ command: "npm test && npm publish" }, pkg, 30000), grant), null);
  writeFileSync(join(pkg, "package.json"), JSON.stringify({ scripts: { test: "node check.cjs", posttest: "node extra.cjs" } }));
  assert.equal(trustedScriptPlan(root, script, grant), null);
  assert.notEqual((await runProjectScript(plan, new AbortController().signal)).exitCode, 0, "a manifest changed after planning cannot run");
  await assert.rejects(runProjectScript(plan, AbortSignal.abort()));
});

test("host inspection accepts concrete reads and Git views without authorizing arbitrary shell text", async () => {
  const root = makeRoot();
  writeFileSync(join(root, "source.ts"), "first\nsecond\n");
  writeFileSync(join(root, ".env"), "do not read");
  const project = bindProjectRoot(root);
  const ws = new Workspace(root);
  const request = (tool: string, input: Record<string, unknown>) => ({ id: "call", tool, input });
  assert.equal(ordinaryFileRequest(request("Edit", { file_path: "source.ts", old_string: "a", new_string: "b", replace_all: false }), project, ws), true);
  assert.equal(ordinaryFileRequest(request("Read", { file_path: ".env" }), project, ws), false);
  assert.equal(ordinaryFileRequest(request("Write", { file_path: "../outside", content: "" }), project, ws), false);
  assert.equal(ordinaryFileRequest(request("Read", { file_path: "source.ts", command: "also run this" }), project, ws), false);
  assert.equal(ordinaryFileRequest(request("Read file", { kind: "read", paths: ["source.ts"], rawInput: { filePath: "source.ts" } }), project, ws), true);
  assert.equal(ordinaryFileRequest(request("Read file", { kind: "read", paths: ["source.ts"], rawInput: { filePath: "different" } }), project, ws), false);
  assert.deepEqual(projectFileResult(project, ws, { kind: "list" }, text => text), { entries: ["source.ts"], truncated: false });
  assert.throws(() => projectFileResult(project, ws, { kind: "read", path: ".env" }, text => text));
  assert.deepEqual((await searchProject(project, ws, { kind: "search", text: "second" }, new AbortController().signal)).matches,
    [{ path: "source.ts", line: 2 }]);
  assert.deepEqual((await searchProject(project, ws, { kind: "search", text: "do not read" }, new AbortController().signal)).matches, []);
  linkSync(join(root, "source.ts"), join(root, "alias.ts"));
  assert.equal(ordinaryFileRequest(request("Write", { file_path: "alias.ts", content: "x" }), project, ws), false);
  assert.deepEqual(localActionForShell(request("Bash", { command: "git status --short", description: "check status" })), { kind: "git", view: "status" });
  for (const extra of [{ command: "npm test | cat" }, { command: "npm test", env: {} }, { command: "npm test", run_in_background: true }]) {
    assert.equal(localActionForShell(request("Bash", extra)), null);
  }
  assert.equal(readLocalProposal('plain text {"kind":"script","name":"test"}'), null);
  const fence = "\x60\x60\x60";
  // The explanation before a closing block stays as prose; the block is still a request (the run used to end here).
  assert.deepEqual(splitLocalProposal("Checking the tree.\n\n" + fence + 'tomverse-project\n{"kind":"git","view":"status"}\n' + fence),
    { proposal: { kind: "git", view: "status" }, prose: "Checking the tree." });
  assert.deepEqual(splitLocalProposal(fence + 'tomverse-project\n{"kind":"list"}\n' + fence), { proposal: { kind: "list" }, prose: "" });
  for (const text of [
    "Text " + fence + 'tomverse-project\n{"kind":"list"}\n' + fence,
    fence + 'tomverse-project\n{"kind":"list"}\n' + fence + "\nMore text after the block.",
    fence + 'tomverse-project\n{"kind":"list"}\n' + fence + "\n" + fence + 'tomverse-project\n{"kind":"list"}\n' + fence,
    "Intro\n" + fence + 'tomverse-project\n{"kind":"git","view":"push"}\n' + fence,
  ]) assert.equal(splitLocalProposal(text), null, text);
});
