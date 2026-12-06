import assert from "node:assert/strict";
import test from "node:test";
import { hostCommandAction, hostCommandGuidance, hostCommandResult } from "../src/host/host-command";
import { readLocalProposal } from "../src/host/provider-cli-project";

const ran = (overrides: Record<string, unknown> = {}) => ({
  exitCode: 0, signal: null, timedOut: false, cancelled: false, durationMs: 5, stdout: "ok\n", stderr: "", stdoutOmittedBytes: 0,
  stderrOmittedBytes: 0, residualProcesses: [], processTreeChecked: true, ...overrides,
});

test("a CLI asks for one command outside its sandbox with a reason, and nothing else rides along", () => {
  assert.equal(hostCommandAction.safeParse({ kind: "command", command: "npm test", reason: "spawn EPERM in the sandbox" }).success, true);
  assert.equal(hostCommandAction.safeParse({ kind: "command", argv: ["node", "x.mjs"], cwd: "apps/desktop", timeoutSeconds: 600, reason: "r" }).success, true);
  assert.equal(hostCommandAction.safeParse({ kind: "command", command: "npm test", reason: "" }).success, false, "a reason is required");
  assert.equal(hostCommandAction.safeParse({ kind: "command", command: "npm test", reason: "r", remember: true }).success, false, "no extra fields");
  assert.equal(hostCommandAction.safeParse({ kind: "command", command: "npm test", reason: "r", timeoutSeconds: 4000 }).success, false);
  const block = ["The runner hit spawn EPERM.", "", "```tomverse-project", JSON.stringify({ kind: "command", command: "npm test", reason: "EPERM" }), "```"].join("\n");
  assert.deepEqual(readLocalProposal(block), { kind: "command", command: "npm test", reason: "EPERM" });
  assert.match(hostCommandGuidance, /spawn EPERM/);
  assert.match(hostCommandGuidance, /\{"kind":"command","command":"npm test"/);
});

test("the CLI gets the outcome; a declined card says so, and output that looks like a credential is withheld", () => {
  const redact = (text: string) => text;
  const secret = (text: string) => text.includes("ghp_");
  assert.deepEqual(JSON.parse(hostCommandResult("npm test", { status: "refused", reason: "Read only" }, redact, secret)),
    { kind: "command", status: "refused", command: "npm test", reason: "Read only" });
  assert.match(JSON.parse(hostCommandResult("npm test", { status: "declined" }, redact, secret)).note, /declined/);
  const result = JSON.parse(hostCommandResult("npm test", { status: "ran", result: ran({ stderr: "token ghp_abc" }), confirmed: true }, redact, secret));
  assert.equal(result.exitCode, 0);
  assert.equal(result.stdout, "ok\n");
  assert.equal(result.stderr, "[private output withheld]");
  assert.equal(result.note, undefined);
  const uncertain = JSON.parse(hostCommandResult("npm test", { status: "ran", result: ran({ exitCode: null, timedOut: true }), confirmed: false }, redact, secret));
  assert.match(uncertain.note, /not certain/);
  const long = JSON.parse(hostCommandResult("npm test", { status: "ran", result: ran({ stdout: "a".repeat(20_000) + "END" }), confirmed: true }, redact, secret));
  assert.equal(long.stdout.length, 12_000);
  assert.ok(long.stdout.endsWith("END"), "the end of the output, where test runners print the summary, is kept");
});

test("output is redacted whole before it is cut to its end, so a cut never splits a value", () => {
  const value = "s3cret-value";
  const redact = (text: string) => text.split(value).join("[granted value withheld]");
  // Cut to its last 12,000 characters, the raw output would start inside the value ("alue").
  const stdout = "x".repeat(100) + value + "y".repeat(11_996);
  const result = JSON.parse(hostCommandResult("npm test", { status: "ran", result: ran({ stdout }), confirmed: true }, redact, () => false));
  assert.doesNotMatch(result.stdout, /alue/);
});
