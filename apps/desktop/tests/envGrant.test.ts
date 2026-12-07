import assert from "node:assert/strict";
import test from "node:test";
import { envGrantGuidance, envGrantRequest, envGrantResult, grantableNames, planEnvGrant, readGrantedValues, redactableValues, withoutGrantedCuts, withoutGrantedEdges, withoutGrantedValues } from "../src/host/env-grant";
import { readLocalProposal } from "../src/host/provider-cli-project";

test("only plain variable names are asked for, and names that change how programs start are never granted", () => {
  assert.equal(envGrantRequest.safeParse({ names: ["TOMVERSE_AMUX_SESSION_INTAKE_CLIENT_SECRET"], reason: "submit an idea" }).success, true);
  for (const names of [[], ["A=B"], ["1ABC"], ["X Y"], Array.from({ length: 9 }, (_, index) => "N" + index)]) {
    assert.equal(envGrantRequest.safeParse({ names, reason: "r" }).success, false, JSON.stringify(names));
  }
  assert.equal(envGrantRequest.safeParse({ names: ["A"], reason: "" }).success, false);
  assert.equal(envGrantRequest.safeParse({ names: ["A"], reason: "r", value: "x" }).success, false, "a request cannot carry a value");
  assert.deepEqual(grantableNames(["NODE_OPTIONS", "ELECTRON_RUN_AS_NODE", "PATH", "LD_PRELOAD", "GIT_SSH_COMMAND", "MY_TOKEN", "my_token", "API_KEY"], "win32"),
    ["MY_TOKEN", "API_KEY"]);
  assert.deepEqual(grantableNames(["MY_TOKEN", "my_token"], "linux"), ["MY_TOKEN", "my_token"]);
  // Only names the command environment withholds as secrets or Tomverse settings, and never one that steers a program, a provider CLI, Git or gh.
  assert.deepEqual(grantableNames(["PLAIN_NAME", "JAVA_TOOL_OPTIONS", "DOTNET_STARTUP_HOOKS", "ANTHROPIC_AUTH_TOKEN", "OPENAI_API_KEY", "GH_TOKEN", "GITHUB_TOKEN", "TOMVERSE_DESKTOP_AUTH_ENABLED", "TOMVERSE_AMUX_SECRET"], "linux"),
    ["TOMVERSE_AMUX_SECRET"]);
});

test("values come from the given environment, case-insensitively on Windows, and unset names are reported by name only", () => {
  const env = { Tomverse_Intake_Secret: "s3cret-value", EMPTY_SECRET: "", SHORT_SECRET: "abc" };
  // A value shorter than six characters is not handed over: it could not be kept out of what the task shows.
  assert.deepEqual(readGrantedValues(["TOMVERSE_INTAKE_SECRET", "EMPTY_SECRET", "SHORT_SECRET", "MISSING_SECRET", "NODE_OPTIONS"], env, "win32"),
    { values: { TOMVERSE_INTAKE_SECRET: "s3cret-value" }, missing: ["EMPTY_SECRET", "SHORT_SECRET", "MISSING_SECRET"] });
  assert.deepEqual(readGrantedValues(["TOMVERSE_INTAKE_SECRET"], env, "linux"), { values: {}, missing: ["TOMVERSE_INTAKE_SECRET"] });
});

test("granted values are removed from shown text, short values are left alone, and the model is told names only", () => {
  const values = { A: "s3cret-value", B: "abc" };
  assert.deepEqual(redactableValues(values), ["s3cret-value"]);
  assert.equal(withoutGrantedValues("token=s3cret-value; abc", redactableValues(values)), "token=[granted value withheld]; abc");
  // A value split across two output windows shows in neither.
  assert.equal(withoutGrantedEdges("cret-value; next line", ["s3cret-value"]), "; next line");
  assert.equal(withoutGrantedEdges("output then s3cr", ["s3cret-value"]), "output then ");
  assert.equal(withoutGrantedEdges("plain text", ["s3cret-value"]), "plain text");
  const request = { names: ["A", "C"], reason: "r" };
  const granted = envGrantResult(request, { approved: true, values: { A: "" } });
  const parsed = JSON.parse(granted);
  assert.deepEqual([parsed.status, parsed.granted, parsed.notSet], ["granted", ["A"], ["C"]]);
  assert.match(parsed.notSetReason, /Not set/);
  assert.match(parsed.note, /foreground commands.*never a background command/);
  assert.match(JSON.parse(envGrantResult(request, { approved: true, values: { A: "" }, hostOnly: true })).note, /only for the commands it runs for you/);
  assert.doesNotMatch(envGrantResult(request, { approved: true, values: { A: "s3cret-value" } }), /s3cret-value/);
  assert.equal(JSON.parse(envGrantResult(request, { approved: false })).status, "declined");
  assert.equal(JSON.parse(envGrantResult(request, { approved: false, refused: "remote" })).status, "refused");
});

test("a CLI asks with an env block, and the guidance tells every provider to ask instead of handing the command to the person", () => {
  const block = ["Needs a variable.", "", "```tomverse-project", JSON.stringify({ kind: "env", names: ["TOMVERSE_X"], reason: "submit" }), "```"].join("\n");
  assert.deepEqual(readLocalProposal(block), { kind: "env", names: ["TOMVERSE_X"], reason: "submit" });
  assert.equal(readLocalProposal(block.replace('"reason":"submit"', '"reason":"submit","value":"x"')), null);
  assert.match(envGrantGuidance(true), /\{"kind":"env","names":\["VARIABLE_NAME"\]/);
  assert.match(envGrantGuidance(false), /request_environment/);
  for (const guidance of [envGrantGuidance(true), envGrantGuidance(false)]) {
    assert.match(guidance, /do not tell the person to run it themselves/);
    assert.match(guidance, /Never print a granted value/);
  }
});

test("a value cut by the omission in bounded output shows on neither side, and repeat or never-passed names are reported, not asked again", () => {
  const value = "s3cret-value";
  const bounded = "start output s3cr\n[... 5000 bytes omitted ...]\net-value end";
  assert.equal(withoutGrantedCuts(bounded, [value]), "start output \n[... 5000 bytes omitted ...]\n end");
  assert.equal(withoutGrantedCuts("ok s3cret-value ok", [value]), "ok [granted value withheld] ok");
  assert.equal(withoutGrantedCuts("no values here", []), "no values here");
  assert.deepEqual(planEnvGrant(["my_secret", "OTHER_SECRET", "GIT_ASKPASS", "PLAIN"], { MY_SECRET: value }, "win32"),
    { names: ["OTHER_SECRET"], already: ["my_secret"], blocked: ["GIT_ASKPASS", "PLAIN"] });
  assert.deepEqual(planEnvGrant(["my_secret"], { MY_SECRET: value }, "linux").names, ["my_secret"]);
  const result = JSON.parse(envGrantResult({ names: ["OTHER_SECRET"], reason: "r" }, { approved: true, values: { OTHER_SECRET: "" }, already: ["my_secret"], blocked: ["GIT_ASKPASS"] }));
  assert.deepEqual(result.alreadySet, ["my_secret"]);
  assert.deepEqual(result.neverPassed, ["GIT_ASKPASS"]);
  assert.match(result.neverPassedReason, /never passes/);
});

test("Under Allow all the variables are handed over without a card, and only when both the runner and the main process see Allow all", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = (name: string) => readFile(new URL(`../src/host/${name}`, import.meta.url), "utf8");
  const runner = await source("runner-process.ts");
  // The runner marks the request only when its own Allow all check passes; the request still goes through the answer path.
  assert.match(runner, /envGrant: \{ names, reason: clean\(action\.reason\) \}, \.\.\.\(canInspect\("script"\) \? \{ envGrantAuto: true as const \} : \{\}\)/);
  // Each answer path checks its own record of the mode before answering without the card; otherwise the card is shown.
  const main = await source("main.ts");
  assert.match(main, /if \(event\.request\.envGrant && event\.request\.envGrantAuto && permissionHost\.current === "allow_all"\) \{\s*send\(\{ type: "answer", runId: event\.runId, decision: \{ id: event\.request\.id, action: "once" \}, envValues: readGrantedValues\(event\.request\.envGrant\.names\)\.values \}\);\s*return;/);
  const lanes = await source("task-lanes.ts");
  assert.match(lanes, /if \(request\.envGrant && request\.envGrantAuto && lane\.permission\?\.mode === "allow_all"\) \{/);
});
