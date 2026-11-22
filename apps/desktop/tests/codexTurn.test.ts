import assert from "node:assert/strict";
import { createInterface } from "node:readline";
import { PassThrough } from "node:stream";
import test from "node:test";
import { codexFixtureProvider, observeCodexFixtureTurn, type CodexSteer, type CodexTurnObservation } from "../src/host/codex-turn";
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
  assert.deepEqual(result.messages, [{ role: "assistant", text: "Public plan summary" }]);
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

test("Codex steering binds a delivered user message to its receipt and requires fresh task evidence", async (context) => {
  const initial = "Inspect the first case";
  const open = "Check the original scenario";
  const next = "Check the keyboard scenario";
  const clientId = "248bc46b-3480-4979-9ae2-22f0ce7558d6";
  const text = "Include the keyboard scenario";
  const read = (id: string, send: (frame: Frame) => void) => {
    const command = { type: "commandExecution", id, cwd: root, command: "cat marker.txt", commandActions: [{ type: "read" }] };
    send(item("item/started", { ...command, status: "inProgress" }));
    send(item("item/completed", { ...command, status: "completed", exitCode: 0 }));
  };
  const child = fixture((send) => {
    send(plan([[initial, "inProgress"], [open, "pending"]]));
    read("first", send);
    send(plan([[initial, "completed"], [open, "inProgress"]]));
    read("old-scope", send);
  }, (request, send) => {
    if (request.method !== "turn/steer") return;
    assert.deepEqual(request.params, { threadId, expectedTurnId: turnId, clientUserMessageId: clientId,
      input: [{ type: "text", text, textElements: [] }] });
    const user = { type: "userMessage", id: "user-steer", clientId, content: [{ type: "text", text }] };
    send(item("item/completed", user, { ...target, turnId: "other-turn" }));
    send(item("item/completed", { ...user, clientId: "other-input" }));
    send(item("item/completed", user));
    send({ id: request.id, result: { turnId } });
    send(item("item/completed", user));
    send({ id: request.id, result: { turnId } });
    send(plan([[initial, "completed"], [open, "completed"], [next, "inProgress"]]));
    read("new-scope", send);
    send(plan([[initial, "completed"], [open, "completed"], [next, "completed"]]));
    send(terminal("completed"));
  });
  context.after(child.close);
  let steer: CodexSteer | undefined;
  let accepted: Promise<boolean> | undefined;
  const result = await observeCodexFixtureTurn(child, { profile, root, version: "0.1.0", model, prompt: "Read only",
    signal: new AbortController().signal }, ({ rows }) => {
    if (rows.some((row) => row.title === open && row.evidence[0]?.result === "succeeded")) accepted ??= steer?.(clientId, text);
  }, (ready) => { steer = ready; });
  assert.equal(await accepted, true);
  assert.deepEqual(result.messages, [{ role: "user", text }]);
  assert.deepEqual(result.rows.map(({ state }) => state), ["completed", "unverified", "completed"]);
  assert.equal(result.rows[1]?.evidenceStart, 1);
  assert.equal(result.rows[1]?.evidence[0]?.id, "old-scope");
  assert.equal(result.rows[2]?.evidence[0]?.id, "new-scope");
});

test("Stop with a queued instruction hands termination to the process owner without sending an interrupt", async (context) => {
  const cancel = new AbortController();
  const clientId = "948bc46b-3480-4979-9ae2-22f0ce7558d6";
  const text = "Consider a different marker";
  const child = fixture((send) => send(plan([["Inspect the fixture", "inProgress"]])), (request, send) => {
    if (request.method === "turn/steer") send({ id: request.id, result: { turnId } });
  });
  context.after(child.close);
  let steer: CodexSteer | undefined;
  let accepted: Promise<boolean> | undefined;
  let sawQueue = false;
  const result = observeCodexFixtureTurn(child, { profile, root, version: "0.1.0", model, prompt: "Read only", signal: cancel.signal },
    (observation) => {
      if (observation.pendingFollowUp === text) {
        sawQueue = true;
        cancel.abort();
      } else if (observation.rows[0]?.state === "running") accepted ??= steer?.(clientId, text);
    }, (ready) => { steer = ready; });
  await assert.rejects(result);
  assert.equal(sawQueue, true);
  assert.equal(await accepted, false);
  assert.ok(child.requests.every(({ method }) => method !== "turn/interrupt"));
  assert.equal(await steer?.(clientId, text), false);
});
