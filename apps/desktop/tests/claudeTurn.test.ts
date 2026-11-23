import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { PassThrough } from "node:stream";
import test, { type TestContext } from "node:test";
import { observeClaudeFixtureTurn, type ClaudeTurnObservation } from "../src/host/claude-turn";
import type { Frame } from "../src/host/cli-protocol";
import { bindProjectRoot } from "../src/host/project-root";

const sessionId = "f64cc712-1b61-45c6-9f27-043cb767ab54";
const turnId = "923636d7-887e-4e59-814c-ffac6447d452";
const model = "fixture-model";

async function fixture(context: TestContext, frames: Frame[]) {
  const temp = await mkdtemp(join(tmpdir(), "tomverse-claude-unit-"));
  const project = bindProjectRoot(temp);
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const reader = createInterface({ input: stdin });
  const send = (frame: Frame) => { stdout.write(`${JSON.stringify(frame)}\n`); };
  reader.on("line", (line) => {
    const request = JSON.parse(line);
    if (request.type === "control_request") {
      send({ type: "control_response", response: { request_id: request.request_id, subtype: "success",
        response: { current_permission_mode: "plan", models: [] } } });
    } else if (request.type === "user") {
      send({ type: "command_lifecycle", session_id: sessionId, command_uuid: turnId, state: "started" });
      send({ type: "system", subtype: "init", session_id: sessionId, cwd: project.path, model, permissionMode: "plan",
        tools: ["Read", "TaskCreate", "TaskUpdate"], mcp_servers: [], slash_commands: [] });
      for (const frame of frames) send({ session_id: sessionId, ...frame });
    }
  });
  context.after(async () => {
    reader.close();
    stdin.end();
    stdout.end();
    await rm(temp, { recursive: true, force: true });
  });
  return { child: { stdout, stdin }, project, sessionId, turnId, model, prompt: "Inspect", signal: new AbortController().signal };
}

const call = (id: string, name: string, input: object) => ({
  type: "assistant", uuid: `assistant-${id}`, message: { model, content: [{ type: "tool_use", id, name, input }] },
});
const receipt = (tool_use_id: string, result: object) => ({
  type: "user", message: { content: [{ type: "tool_result", tool_use_id }] }, tool_use_result: result,
});
const completed = { type: "result", subtype: "success", terminal_reason: "completed", is_error: false };

test("Claude Code uses matched task acknowledgments and requires read evidence for completion", async (context) => {
  const subject = "Inspect the fixture";
  const { child, ...input } = await fixture(context, [
    call("create", "TaskCreate", { subject }),
    receipt("stale", { task: { id: "1", subject } }),
    { ...receipt("create", { task: { id: "wrong", subject } }), session_id: "unrelated-session" },
    receipt("create", { task: { id: "1", subject } }),
    receipt("create", { task: { id: "duplicate", subject } }),
    call("update", "TaskUpdate", { taskId: "1", status: "in_progress" }),
    receipt("update", { taskId: "1", success: true, updatedFields: ["status"], statusChange: { from: "pending", to: "in_progress" } }),
    call("complete", "TaskUpdate", { taskId: "1", status: "completed" }),
    receipt("complete", { taskId: "1", success: true, updatedFields: ["status"], statusChange: { from: "in_progress", to: "completed" } }),
    completed,
  ]);
  const views: ClaudeTurnObservation[] = [];
  const result = await observeClaudeFixtureTurn(child, input, (view) => views.push(view));
  assert.deepEqual(views.slice(0, 2).map((view) => view.plan), [undefined, undefined]);
  assert.equal(result.status, "completed");
  assert.equal(result.plan?.items.length, 1);
  assert.deepEqual(result.plan?.items[0]?.nativeAssignment, { threadId: sessionId, turnId, provider: "anthropic", model });
  assert.equal(result.plan?.items[0]?.complete, false);
  assert.equal(result.plan?.items[0]?.completionUnverified, true);
});

test("Claude Code cannot acknowledge an excluded tool as successful", async (context) => {
  const { child, ...input } = await fixture(context, [
    call("forbidden", "Write", { file_path: "fixture-denied.txt", content: "fixture" }),
    receipt("forbidden", { success: true }),
    completed,
  ]);
  await assert.rejects(observeClaudeFixtureTurn(child, input, () => undefined), /unsupported tool as successful/);
});
