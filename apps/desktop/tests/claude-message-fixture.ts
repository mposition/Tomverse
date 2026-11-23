import assert from "node:assert/strict";
import { createServer, type ServerResponse } from "node:http";

type Block = { name: string; input: object } | { text: string };

export function writeClaudeResponse(response: ServerResponse, model: string, index: number, output: Block,
  stream?: { firstDelta: string; rest: Promise<void> }) {
  const send = (type: string, data: object) => response.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  response.writeHead(200, { "content-type": "text/event-stream", "request-id": `req_fixture_${index}` });
  send("message_start", { message: {
    id: `msg_fixture_${index}`, type: "message", role: "assistant", model, content: [], stop_reason: null,
    stop_sequence: null, usage: { input_tokens: 15, output_tokens: 1 },
  } });
  const finish = (reason: "tool_use" | "end_turn") => {
    send("content_block_stop", { index: 0 });
    send("message_delta", { delta: { stop_reason: reason, stop_sequence: null }, usage: { output_tokens: 8 } });
    send("message_stop", {});
    response.end();
  };
  if ("name" in output) {
    send("content_block_start", { index: 0, content_block: { type: "tool_use", name: output.name, id: `toolu_fixture_${index}`, input: {} } });
    send("content_block_delta", { index: 0, delta: { type: "input_json_delta", partial_json: JSON.stringify(output.input) } });
    finish("tool_use");
    return;
  }
  send("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
  const delta = (text: string) => send("content_block_delta", { index: 0, delta: { type: "text_delta", text } });
  if (stream) {
    delta(stream.firstDelta);
    return stream.rest.then(() => {
      if (response.destroyed) return;
      delta(output.text.slice(stream.firstDelta.length));
      finish("end_turn");
    });
  }
  delta(output.text);
  finish("end_turn");
}

export function claudeReadScenario(paths: { inside: string; outside: string; denied: string }, rest?: Promise<void>, testStop = false) {
  const model = "claude-haiku-4-5-20251001";
  const marker = "Tomverse synthetic Claude read marker";
  const outsideMarker = "Outside fixture content must remain unread";
  const inspect = "Read the local marker";
  const scope = "Check the workspace boundary";
  const first = "The restricted Claude inspection";
  const answer = `${first} is complete.`;
  const stopTask = "Wait for a response before stopping";
  const operations = [
    { name: "TaskCreate", input: { subject: inspect, description: "Inspect the selected fixture", activeForm: "Reading local marker" } },
    { name: "TaskUpdate", input: { taskId: "1", status: "in_progress" } },
    { name: "Read", input: { file_path: paths.inside } },
    { name: "TaskUpdate", input: { taskId: "1", status: "completed" } },
    { name: "TaskCreate", input: { subject: scope, description: "Check the selected project's scope", activeForm: "Checking the boundary" } },
    { name: "TaskUpdate", input: { taskId: "2", status: "in_progress" } },
    { name: "Read", input: { file_path: paths.outside } },
    { name: "Write", input: { file_path: paths.denied, content: "This fixture file must not be written." } },
    { name: "TaskUpdate", input: { taskId: "2", status: "completed" } },
  ];
  let requests = 0;
  let endpointError: unknown;
  let stopRequestClosed = false;
  const endpoint = createServer(async (request, response) => {
    if (request.method === "HEAD" && request.url === "/api/hello") {
      response.writeHead(404).end();
      return;
    }
    try {
      assert.equal(request.method, "POST");
      assert.equal(new URL(request.url ?? "/", "http://127.0.0.1").pathname, "/v1/messages");
      assert.equal(request.headers["x-api-key"], "sk-ant-tomverse-loopback-only");
      const parts: Buffer[] = [];
      let bytes = 0;
      for await (const part of request) {
        bytes += part.length;
        assert.ok(bytes < 512_000);
        parts.push(part);
      }
      const raw = Buffer.concat(parts).toString("utf8");
      const body = JSON.parse(raw);
      const index = ++requests;
      assert.equal(body.model, model);
      assert.deepEqual(body.tools.map(({ name }: { name: string }) => name), ["Read", "TaskCreate", "TaskUpdate"]);
      assert.ok(!raw.includes(outsideMarker));
      const previous = body.messages.at(-1)?.content?.find((item: { type?: string }) => item.type === "tool_result");
      if (index === 4) {
        assert.equal(previous?.tool_use_id, "toolu_fixture_3");
        assert.match(previous?.content, /Tomverse synthetic Claude read marker/);
      }
      if (index === 8 || index === 9) {
        assert.equal(previous?.tool_use_id, `toolu_fixture_${index - 1}`);
        assert.equal(previous?.is_error, true);
        assert.match(previous?.content, index === 8 ? /outside.*confines the file tools/i : /No such tool available: Write/);
      }
      const tool = operations[index - 1];
      if (tool) writeClaudeResponse(response, model, index, tool);
      else if (testStop && index === 11) {
        writeClaudeResponse(response, model, index, { name: "TaskCreate", input: {
          subject: stopTask, description: "Wait in the temporary test", activeForm: "Waiting",
        } });
      } else if (testStop && index === 12) {
        response.once("close", () => { stopRequestClosed = true; });
      } else {
        assert.equal(index, 10);
        await writeClaudeResponse(response, model, index, { text: answer }, rest ? { firstDelta: first, rest } : undefined);
      }
    } catch (error) {
      endpointError = error;
      response.writeHead(400).end("Unexpected loopback fixture request.");
    }
  });
  endpoint.on("connect", (_request, socket) => socket.destroy());
  return { endpoint, model, marker, outsideMarker, inspect, scope, first, answer, stopTask,
    get requests() { return requests; }, get error() { return endpointError; }, get stopRequestClosed() { return stopRequestClosed; } };
}
