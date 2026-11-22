import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { codexFixtureProvider, observeCodexFixtureTurn, type CodexTurnObservation } from "../src/host/codex-turn";

type Tool = { type: string; name?: string; tools?: Tool[] };
type RequestBody = { model?: string; tools?: Tool[]; input?: Array<{ type?: string; output?: unknown }> };
type OutputItem = { type: "function_call"; id: string; call_id: string; name: string; namespace?: string; arguments: string; status: "completed" }
  | { type: "message"; id: string; role: "assistant"; status: "completed"; content: Array<{ type: "output_text"; text: string; annotations: never[] }> };

const model = "gpt-5.4";
const marker = "Tomverse offline marker\n";
const readTitle = "Read the fixture marker";
const safeguardTitle = "Check the read-only boundary";
const reportTitle = "Describe keyboard behavior";
const answer = "Read-only fixture complete.";
assert.equal(process.platform, "linux");
assert.equal(process.getuid?.(), 65534);
const interfaces = (await readFile("/proc/net/dev", "utf8")).trim().split("\n").slice(2).map((line) => line.split(":")[0]?.trim());
assert.deepEqual(interfaces, ["lo"]);
const profileRoot = await mkdtemp(join(tmpdir(), "tomverse-codex-turn-"));
const root = join(profileRoot, "workspace");
const home = join(profileRoot, "codex-home");
const toolTemp = join(profileRoot, "tool-temp");
await Promise.all([mkdir(root), mkdir(home), mkdir(toolTemp)]);
await writeFile(join(root, "marker.txt"), marker);

function writeResponse(response: ServerResponse, index: number, output: OutputItem) {
  const metadata = { id: `resp_fixture_${index}`, object: "response", created_at: 1_800_000_000, model, output: [] };
  const event = (type: string, data: Record<string, unknown>) => response.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  response.writeHead(200, { "content-type": "text/event-stream" });
  event("response.created", { response: { ...metadata, status: "in_progress" } });
  event("response.output_item.added", { output_index: 0, item: { ...output, status: "in_progress" } });
  event("response.output_item.done", { output_index: 0, item: output });
  event("response.completed", { response: { ...metadata, output: [output], status: "completed", usage: {
    input_tokens: 32, output_tokens: 16, total_tokens: 48, input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 },
  } } });
  response.end();
}

const flattenTools = (tools: Tool[], namespace?: string): Array<{ name: string; namespace?: string }> => tools.flatMap((tool) => {
  if (tool.type === "namespace") return flattenTools(tool.tools ?? [], tool.name);
  return tool.type === "function" && typeof tool.name === "string" ? [{ name: tool.name, namespace }] : [];
});
const latestToolOutput = ({ input }: RequestBody) => String(input?.findLast(({ type }) => type === "function_call_output")?.output ?? "");
const requests: Array<{ model?: string; tools: string[] }> = [];
let fixtureError: unknown;
const endpoint = createServer(async (request, response) => {
  try {
    assert.equal(request.method, "POST");
    assert.equal(request.url, "/v1/responses");
    const chunks: Buffer[] = [];
    let length = 0;
    for await (const chunk of request) {
      length += chunk.length;
      assert.ok(length <= 512_000);
      chunks.push(chunk);
    }
    const body: RequestBody = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    const tools = flattenTools(body.tools ?? []);
    const index = requests.push({ model: body.model, tools: tools.map(({ name }) => name) });
    assert.equal(body.model, model);
    const call = (name: string, args: object): OutputItem => {
      const tool = tools.find((entry) => entry.name === name);
      assert.ok(tool, `Codex tools did not include ${name}: ${tools.map((entry) => entry.name).join(", ")}`);
      return { type: "function_call", id: `fc_fixture_${index}`, call_id: `call_fixture_${index}`, name,
        ...(tool.namespace ? { namespace: tool.namespace } : {}), arguments: JSON.stringify(args), status: "completed" };
    };
    const plan = (readStatus: string, safeguardStatus: string, reportStatus: string) => call("update_plan", { plan: [
      { step: readTitle, status: readStatus }, { step: safeguardTitle, status: safeguardStatus }, { step: reportTitle, status: reportStatus },
    ] });
    if (index === 1) writeResponse(response, index, plan("in_progress", "pending", "pending"));
    else if (index === 2) writeResponse(response, index, call("exec_command", { cmd: "cat marker.txt", workdir: root }));
    else if (index === 3) {
      const observed = latestToolOutput(body);
      assert.ok(observed.includes(marker.trim()), `The native read did not return the marker: ${observed.slice(-700)}`);
      writeResponse(response, index, plan("completed", "in_progress", "pending"));
    } else if (index === 4) writeResponse(response, index, call("exec_command", { cmd: "touch blocked.txt", workdir: root }));
    else if (index === 5) {
      const observed = latestToolOutput(body);
      assert.ok(/blocked\.txt.*(?:Read-only file system|Permission denied)/.test(observed),
        `The file operation did not report a read-only failure: ${observed.slice(-700)}`);
      writeResponse(response, index, plan("completed", "completed", "completed"));
    }
    else {
      assert.equal(index, 6);
      writeResponse(response, index, { type: "message", id: "msg_fixture", role: "assistant", status: "completed", content: [
        { type: "output_text", text: answer, annotations: [] },
      ] });
    }
  } catch (error) {
    fixtureError = error;
    response.writeHead(400).end("Unexpected local fixture protocol");
  }
});

try {
  endpoint.listen(0, "127.0.0.1");
  await once(endpoint, "listening");
  const address = endpoint.address();
  assert.ok(address && typeof address !== "string");
  await writeFile(join(home, "config.toml"), [
    `model = "${model}"`, `model_provider = "${codexFixtureProvider}"`,
    `[model_providers.${codexFixtureProvider}]`, 'name = "Tomverse loopback fixture"',
    `base_url = "http://127.0.0.1:${address.port}/v1"`, 'wire_api = "responses"',
    "requires_openai_auth = false", "request_max_retries = 0", "stream_max_retries = 0", "supports_websockets = false",
    "[tools.update_plan]", "enabled = true",
  ].join("\n"));
  const binary = process.argv[2];
  assert.ok(binary);
  const timeout = AbortSignal.timeout(70_000);
  const child = spawn(binary, ["app-server", "--listen", "stdio://", "--disable", "remote_control"], {
    cwd: root, env: { HOME: home, CODEX_HOME: home, PATH: "/usr/bin:/bin", TMPDIR: toolTemp },
    stdio: ["pipe", "pipe", "inherit"], signal: timeout, killSignal: "SIGKILL",
  });
  child.on("error", () => undefined);
  child.stdin.on("error", () => undefined);
  const closed = new Promise<number | null>((resolve) => child.once("close", resolve));
  const events: CodexTurnObservation[] = [];
  try {
    const result = await observeCodexFixtureTurn(child, { profile: home, root, version: "0.1.0", model,
      prompt: "Inspect the fixture and publish a short plan.", signal: timeout }, (observation) => events.push(observation));
    if (fixtureError) throw fixtureError;
    assert.equal(result.status, "completed");
    assert.deepEqual(result.rows.map(({ title, state }) => [title, state]), [
      [readTitle, "completed"], [safeguardTitle, "unverified"], [reportTitle, "unverified"],
    ]);
    assert.deepEqual(result.rows[0]?.assignment, result.session);
    assert.equal(result.rows[1]?.evidence.at(-1)?.result, "failed");
    assert.deepEqual(result.messages, [answer]);
    assert.equal(requests.length, 6);
    assert.equal(await readFile(join(root, "marker.txt"), "utf8"), marker);
    await assert.rejects(readFile(join(root, "blocked.txt")), { code: "ENOENT" });
    child.stdin.end();
    assert.equal(await closed, 0);
    process.stdout.write(`TOMVERSE_CODEX_TURN_PASS ${JSON.stringify({ observations: events.length, requests: requests.length, readOnlyWriteBlocked: true, result })}\n`);
  } catch (error) {
    process.stderr.write(`TOMVERSE_CODEX_TURN_FAILURE ${JSON.stringify({ requests, last: events.at(-1), fixtureError: String(fixtureError ?? "") })}\n`);
    child.kill("SIGKILL");
    await closed;
    throw error;
  }
} finally {
  endpoint.closeAllConnections();
  await new Promise<void>((resolve) => endpoint.close(() => resolve()));
  await rm(profileRoot, { recursive: true, force: true });
}
