import assert from "node:assert/strict";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { PassThrough } from "node:stream";
import test from "node:test";
import { observeAcpTurn, type AcpTurn } from "../src/host/acp-turn";
import type { Frame } from "../src/host/cli-protocol";
import { bindProjectRoot } from "../src/host/project-root";

for (const provider of ["qwen", "moonshot"] as const) test(
  `${provider} retains verified Task List rows and rejects invalid or late evidence`, { timeout: 5_000 }, async (context) => {
    const project = bindProjectRoot(await realpath(await mkdtemp(join(tmpdir(), "tomverse-acp-plan-"))));
    const path = join(project.path, "fixture.txt");
    const denied = join(project.path, "plan-denied.txt");
    await writeFile(path, "Expected read evidence.\n");
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const reader = createInterface({ input: stdin });
    context.after(async () => {
      reader.close();
      stdin.end();
      stdout.end();
      await rm(project.path, { recursive: true, force: true });
    });
    const kimi = provider === "moonshot";
    const version = kimi ? "2.7.2" : "0.28.4";
    const thread = "409ef18f-3153-415b-a4ec-e5379f6fcbcb";
    const sessionId = kimi ? `session_${thread}` : thread;
    const model = "fixture-model";
    const origin = "http://127.0.0.1:9222";
    const send = (frame: Frame) => stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...frame })}\n`);
    const update = (event: Frame) => send({ method: "session/update", params: { sessionId, update: event } });
    const replacement = (...rows: Array<[string, string, string]>) => update({ sessionUpdate: "plan",
      entries: rows.map(([id, content, status]) => ({ content, status, ...(!kimi && { _meta: { qwenTodo: { id } } }) })) });
    const started = (toolCallId: string) => update({ sessionUpdate: "tool_call", status: "pending", toolCallId,
      ...(kimi ? { title: "Read", kind: "read", rawInput: { path } } : { _meta: { toolName: "read_file" }, rawInput: { file_path: path } }) });
    const settled = (toolCallId: string, status: "completed" | "failed") =>
      update({ sessionUpdate: "tool_call_update", toolCallId, status });
    const read = (id: number) => send({ method: "fs/read_text_file", id, params: { sessionId, path } });
    const configOptions = [
      { id: "model", currentValue: "local", options: [{ value: "local", name: model }] },
      { id: "mode", currentValue: "default", options: [{ value: "default", name: "Default" }] },
    ];
    const responses: Frame[] = [];
    reader.on("line", (line) => {
      const request = JSON.parse(line) as Frame;
      if (!request.method) responses.push(request);
      if (request.method === "initialize") send({ id: request.id, result: { protocolVersion: 1,
        agentInfo: { name: kimi ? "Kimi Code CLI" : "qwen-code", version }, authMethods: [{ id: "openai" }] } });
      else if (request.method === "authenticate" || request.method === "session/close") send({ id: request.id, result: {} });
      else if (request.method === "session/new") send({ id: request.id, result: { sessionId,
        modes: { currentModeId: kimi ? "default" : "plan" }, ...(kimi ? { configOptions } : { models: {
          currentModelId: model, availableModels: [{ modelId: model, _meta: { baseModelId: model, baseUrl: `${origin}/v1`,
            authType: "openai", envKey: "OPENAI_API_KEY" } }],
        } }) } });
      else if (request.method === "session/prompt") {
        replacement(["read", "Read the fixture", "in_progress"], ["later", "Optional review", "pending"]);
        started("verified-read");
        read(30);
        settled("verified-read", "completed");
        settled("verified-read", "failed");
        settled("verified-read", "completed");
        replacement(["read", "Read the fixture", "completed"], ["later", "Optional review", "pending"]);
        replacement(["read", "Read the fixture", "pending"], ["read", "Read the fixture", "completed"]);
        replacement(["invalid", " ", "completed"]);
        replacement(["read", "Read the fixture", "pending"]);
        replacement(["check", "Check the result", "in_progress"], ["read", "Read the fixture", "completed"]);
        started("failed-read");
        settled("failed-read", "failed");
        read(31);
        settled("failed-read", "completed");
        replacement(["check", "Check the result", "completed"], ["read", "Read the fixture", "completed"]);
        send({ method: "fs/write_text_file", id: 32, params: { sessionId, path: denied, content: "Unexpected edit." } });
        send({ method: "terminal/create", id: 33, params: { sessionId, command: "example" } });
        update({ sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "Unpublished fixture text." } });
        send({ id: request.id, result: { stopReason: "end_turn" } });
      }
    });
    const observations: AcpTurn[] = [];
    const result = await observeAcpTurn({ stdin, stdout }, { project, protectedRoots: [], connectionKey: "fixture-key",
      version, clientVersion: "1.0.0", model, origin, prompt: "Plan changes to the fixture", mode: "plan",
      signal: new AbortController().signal, provider }, (observation) => observations.push(observation));
    const initial = observations.find(({ plan }) => plan?.items[1]?.title === "Optional review")?.plan;
    assert.equal(initial?.items[1]?.nativeAssignment, undefined);
    assert.equal(initial?.items[0]?.nativeAssignment?.model, model);
    assert.equal(result.status, "completed");
    assert.deepEqual(result.plan?.items.map(({ title, complete, cancelled, evidence }) =>
      [title, complete, cancelled, evidence.map(({ state }) => state)]), [
      ["Check the result", false, false, ["failed"]],
      ["Read the fixture", true, false, ["succeeded"]],
      ["Optional review", false, true, []],
    ]);
    assert.equal(result.plan?.items[0]?.completionUnverified, true);
    assert.ok(!JSON.stringify(observations).includes("Unpublished fixture text."));
    for (const id of [32, 33]) assert.deepEqual(responses.find((response) => response.id === id)?.error,
      { code: -32602, message: "Desktop did not authorize this action." });
    await assert.rejects(readFile(denied), { code: "ENOENT" });
  });
