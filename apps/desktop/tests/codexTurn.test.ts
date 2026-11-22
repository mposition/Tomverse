import assert from "node:assert/strict";
import { createInterface } from "node:readline";
import { PassThrough } from "node:stream";
import test from "node:test";
import { codexFixtureProvider, observeCodexFixtureTurn, type CodexTurnObservation } from "../src/host/codex-turn";
import type { Frame } from "../src/host/cli-protocol";

const profile = "/local/fixture-profile";
const root = "/local/fixture-project";
const model = "fixture-model";
const threadId = "thread-1";
const turnId = "turn-1";
const protocolOs = process.platform === "win32" ? "windows" : process.platform === "darwin" ? "macos" : process.platform;
const target = { threadId, turnId };
const plan = (rows: Array<[string, string]>) => ({ method: "turn/plan/updated", params: { ...target,
  plan: rows.map(([step, status]) => ({ step, status })) } });
const item = (method: "item/started" | "item/completed", item: Frame, scope = target) => ({ method, params: { ...scope, item } });
const terminal = (status: string) => ({ method: "turn/completed", params: { threadId, turn: { id: turnId, status } } });

function fixture(onTurn: (send: (frame: Frame) => void) => void, onOther?: (request: Frame, send: (response: Frame) => void) => void,
    settings: Partial<{ cwd: string; modelProvider: string; sandbox: { type: string } }> = {}) {
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const reader = createInterface({ input: stdin });
  const requests: Frame[] = [];
  const send = (frame: Frame) => { stdout.write(`${JSON.stringify(frame)}\n`); };
  reader.on("line", (line) => {
    const request = JSON.parse(line) as Frame;
    requests.push(request);
    if (request.method === "initialize") send({ id: request.id, result: { codexHome: profile, platformOs: protocolOs } });
    else if (request.method === "thread/start") send({ id: request.id, result: {
      cwd: root, model, modelProvider: codexFixtureProvider, reasoningEffort: "medium", approvalPolicy: "never", sandbox: { type: "readOnly" },
      thread: { id: threadId, cwd: root, ephemeral: true }, ...settings,
    } });
    else if (request.method === "turn/start") {
      send({ id: request.id, result: { turn: { id: turnId, status: "inProgress" } } });
      onTurn(send);
    } else onOther?.(request, send);
  });
  return { stdin, stdout, requests, close: () => { reader.close(); stdin.end(); stdout.end(); } };
}

test("Codex plans keep native model binding and require current-turn read evidence", async (context) => {
  const inspect = "Inspect fixture";
  const review = "Review behavior";
  const changed = "Check keyboard behavior";
  const command = { type: "commandExecution", id: "read-1", cwd: root, command: "cat marker.txt", commandActions: [{ type: "read" }] };
  const child = fixture((send) => {
    send(plan([[inspect, "inProgress"], [review, "pending"]]));
    send(item("item/completed", { ...command, status: "completed", exitCode: 0 }));
    send(item("item/started", { ...command, status: "inProgress" }));
    send(item("item/completed", { ...command, status: "completed", exitCode: 0 }, { ...target, turnId: "older-turn" }));
    send(item("item/completed", { ...command, command: "cat different.txt", status: "completed", exitCode: 0 }));
    send(item("item/completed", { ...command, status: "completed", exitCode: 0 }));
    send(item("item/completed", { ...command, status: "failed", exitCode: 3 }));
    send(plan([[inspect, "completed"], [review, "inProgress"]]));
    send(plan([[inspect, "pending"], [changed, "completed"]]));
    send(plan([[inspect, "completed"], [changed, "completed"], [changed, "pending"]]));
    send(plan([[changed, "completed"], [inspect, "completed"]]));
    send({ method: "item/reasoning/textDelta", params: { ...target, delta: "Internal fixture text" } });
    send(item("item/completed", { type: "agentMessage", id: "answer-1", text: "Public plan summary" }));
    send({ id: "approval-1", method: "item/fileChange/requestApproval", params: { ...target, itemId: "file-1" } });
    send(terminal("completed"));
  });
  context.after(child.close);
  const observations: CodexTurnObservation[] = [];
  const result = await observeCodexFixtureTurn(child, { profile, root, version: "0.1.0", model, prompt: "Inspect only", effort: "high",
    signal: new AbortController().signal }, (observation) => observations.push(observation));
  assert.equal(result.status, "completed");
  assert.deepEqual(result.rows.map(({ title, state }) => [title, state]), [[changed, "unverified"], [inspect, "completed"], [review, "cancelled"]]);
  assert.deepEqual(result.rows[1]?.assignment, { ...target, model });
  assert.deepEqual(result.rows[1]?.evidence, [{ id: "read-1", result: "succeeded", model: { ...target, model } }]);
  assert.equal(result.rows[0]?.assignment, undefined);
  assert.equal(result.threadEffort, "medium");
  assert.equal(result.requestedEffort, "high");
  assert.deepEqual(result.messages, ["Public plan summary"]);
  assert.ok(!JSON.stringify(observations).includes("Internal fixture text"));
  assert.ok(observations[1]?.rows.some(({ state }) => state === "running"));
  assert.deepEqual(child.requests.at(-1), { id: "approval-1", result: { decision: "decline" } });
});

test("Codex does not receive a prompt before confirming the read-only fixture settings", async (context) => {
  for (const settings of [{ cwd: "/foreign-project" }, { modelProvider: "openai" }, { sandbox: { type: "workspaceWrite" } }]) {
    const child = fixture(() => assert.fail("Turn started against an unsafe thread"), undefined, settings);
    context.after(child.close);
    await assert.rejects(observeCodexFixtureTurn(child, { profile, root, version: "0.1.0", model, prompt: "Read only",
      signal: new AbortController().signal }, () => assert.fail("Unexpected native task")));
    assert.ok(child.requests.every(({ method }) => method !== "turn/start"));
  }
});

test("Codex cancellation is bound to a native turn and confirmed by its terminal event", async (context) => {
  const cancel = new AbortController();
  const child = fixture((send) => send(plan([["Read the fixture", "inProgress"]])), (request, send) => {
    if (request.method !== "turn/interrupt") return;
    assert.deepEqual(request.params, target);
    send({ id: request.id, result: {} });
    send(terminal("interrupted"));
  });
  context.after(child.close);
  const result = await observeCodexFixtureTurn(child, { profile, root, version: "0.1.0", model, prompt: "Read only", signal: cancel.signal },
    ({ rows }) => { if (rows.some(({ state }) => state === "running")) cancel.abort(); });
  assert.equal(result.status, "interrupted");
  assert.equal(result.rows[0]?.state, "cancelled");
});

test("A failed native turn does not leave a plan item running or verify an unfinished command", async (context) => {
  const child = fixture((send) => {
    send(plan([["Read the fixture", "inProgress"]]));
    send(item("item/started", { type: "commandExecution", id: "read-1", cwd: root,
      command: "cat marker.txt", source: "unifiedExecStartup", commandActions: [{ type: "read" }], status: "inProgress" }));
    send(terminal("failed"));
  });
  context.after(child.close);
  const result = await observeCodexFixtureTurn(child, { profile, root, version: "0.1.0", model, prompt: "Read only",
    signal: new AbortController().signal }, () => undefined);
  assert.equal(result.status, "failed");
  assert.equal(result.rows[0]?.state, "unverified");
  assert.equal(result.rows[0]?.evidence[0]?.result, "unconfirmed");
  assert.equal(result.hasUnconfirmedCommand, true);
});

test("An unplanned command still requires confirmation before reporting Stop", async (context) => {
  const child = fixture((send) => {
    send(item("item/started", { type: "commandExecution", id: "read-1", cwd: root,
      command: "cat marker.txt", source: "unifiedExecStartup", commandActions: [{ type: "read" }], status: "inProgress" }));
    send(terminal("interrupted"));
  });
  context.after(child.close);
  const result = await observeCodexFixtureTurn(child, { profile, root, version: "0.1.0", model, prompt: "Read only",
    signal: new AbortController().signal }, () => undefined);
  assert.deepEqual(result.rows, []);
  assert.equal(result.hasUnconfirmedCommand, true);
});
