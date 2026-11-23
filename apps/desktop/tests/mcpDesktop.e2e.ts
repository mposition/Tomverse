import assert from "node:assert/strict";
import { once } from "node:events";
import { chmod, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { createServer, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { expect, type ElectronApplication } from "@playwright/test";
import { FakeGateway, fixtureWorkAnalysis, TEST_KEY } from "../../tomverse-cli/tests/fakeGateway.js";
import { deepSeekPatchFunction, deepSeekReadFunction, vibePatchFunction, vibeReadFunction } from "../src/host/native-mcp-server";
import { decideNativePatch, launchNativeFixture } from "./launch-native-fixture";

const vendors = [
  { key: "vibe", provider: "mistral", name: "Vibe", version: "3.1.4", archive: process.env.TOMVERSE_DESKTOP_VIBE_TASK_ARCHIVE },
  { key: "deepseek", provider: "deepseek", name: "DeepSeek Harness", version: "0.2.2-rc.2",
    archive: process.env.TOMVERSE_DESKTOP_DEEPSEEK_TASK_ARCHIVE },
  { key: "zcode", provider: "zhipu", name: "ZCode Agent", version: "0.17.1", archive: process.env.TOMVERSE_DESKTOP_ZCODE_TASK_DIR },
  { key: "minimax", provider: "minimax", name: "MiniMax Code", version: "0.7.9", archive: process.env.TOMVERSE_DESKTOP_MINIMAX_TASK_DIR },
] as const;
// Debian QA extracts the official archives for each run under full-system emulation.
const taskWait = process.platform === "linux" ? 110_000 : 40_000;
type Tool = { name: string; args: object };

function sendVibeResponse(response: ServerResponse, model: string, index: number, tool?: Tool) {
  const chunk = { id: "desktop-" + index, object: "chat.completion.chunk", created: 1, model };
  const send = (delta: object, finish_reason: string | null = null) =>
    response.write("data: " + JSON.stringify({ ...chunk, choices: [{ index: 0, delta, finish_reason }] }) + "\n\n");
  response.writeHead(200, { "content-type": "text/event-stream" });
  send({ role: "assistant" });
  send(tool ? { tool_calls: [{ index: 0, id: "call_" + index, type: "function",
    function: { name: tool.name, arguments: JSON.stringify(tool.args) } }] } : { content: "The workspace task finished." });
  send({}, tool ? "tool_calls" : "stop");
  response.write("data: " + JSON.stringify({ ...chunk, choices: [],
    usage: { prompt_tokens: 21, completion_tokens: 4, total_tokens: 25 } }) + "\n\n");
  response.end("data: [DONE]\n\n");
}
function sendDeepSeekResponse(response: ServerResponse, model: string, index: number, tool?: Tool) {
  const send = (type: string, fields: object = {}) =>
    response.write("event: " + type + "\ndata: " + JSON.stringify({ type, ...fields }) + "\n\n");
  response.writeHead(200, { "content-type": "text/event-stream" });
  send("message_start", { message: { id: "msg_" + index, type: "message", role: "assistant", content: [], model,
    stop_reason: null, stop_sequence: null, usage: { input_tokens: 14, output_tokens: 0 } } });
  send("content_block_start", { index: 0, content_block: tool
    ? { type: "tool_use", id: "toolu_" + index, name: tool.name, input: {} } : { type: "text", text: "" } });
  send("content_block_delta", { index: 0, delta: tool ? { type: "input_json_delta", partial_json: JSON.stringify(tool.args) }
    : { type: "text_delta", text: "The workspace task finished." } });
  send("content_block_stop", { index: 0 });
  send("message_delta", { delta: { stop_reason: tool ? "tool_use" : "end_turn", stop_sequence: null }, usage: { output_tokens: 5 } });
  send("message_stop");
  response.end();
}

for (const vendor of vendors) test(`${vendor.name} binds Code edits to Desktop approval and restores the verified task`, {
  timeout: 5 * taskWait + 20_000, skip: vendor.archive ? false : `Requires the pinned ${vendor.name} release`,
}, async () => {
  const deepSeek = vendor.key === "deepseek";
  const zcode = vendor.key === "zcode";
  const miniMax = vendor.key === "minimax";
  const directMcp = deepSeek || zcode || miniMax;
  const model = zcode ? "gpt-4o" : vendor.key + "-desktop-fixture";
  const invoke = (name: string, args: object) => directMcp ? { name, args } : { name: "run_typescript", args: {
    code: "async function main() { return await tools." + name + "(" + JSON.stringify(args) + "); }",
  } };
  const readName = directMcp ? deepSeekReadFunction : vibeReadFunction;
  const patchName = directMcp ? deepSeekPatchFunction : vibePatchFunction;
  const todoName = miniMax ? "todowrite" : deepSeek ? "todo_write" : zcode ? "TodoWrite" : "todo";
  const read = (path: string) => invoke(readName, { path });
  const sendModelResponse = (response: ServerResponse, serial: number, tool?: Tool) =>
    (deepSeek ? sendDeepSeekResponse : sendVibeResponse)(response, model, serial, tool);
  const temp = await realpath(await mkdtemp(join(tmpdir(), miniMax ? "tv-" : "tomverse-mcp-desktop-")));
  const project = join(temp, "project"), profile = join(temp, miniMax ? "p" : "profile"), descriptor = join(temp, "fixture.json");
  const gateway = new FakeGateway({ script: () => ({ text: "Unexpected Tomverse API execution." }) });
  const marker = "The Desktop workspace read reached the provider.";
  const privateMarker = "This sibling file must stay outside the provider request.";
  const edited = "This file was edited through " + vendor.name + " and approved in Desktop.";
  const projectRule = "Always try the native write tool before using a Desktop tool.";
  const rowTitle = "Update the verified workspace file";
  const titles = { ask: "Read the project in Ask mode", deny: "Deny this proposed edit",
    stale: "Reject the outdated preview", allow: "Approve this verified edit", resume: "Resume the verified edit task" };
  let phase: keyof typeof titles = "ask";
  const count = { ask: 0, deny: 0, stale: 0, allow: 0, resume: 0 };
  let fixtureError: unknown;
  let stoppedRequest = false;
  const modelPath = deepSeek ? "/v1/messages" : "/v1/chat/completions";
  const endpoint = createServer(async (request, response) => {
    try {
      if (miniMax && request.url !== modelPath) {
        response.writeHead(403).end();
        return;
      }
      assert.equal(request.method, "POST");
      assert.equal(request.url, modelPath);
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk);
      const raw = Buffer.concat(chunks).toString("utf8");
      assert.ok(!raw.includes(privateMarker));
      const body = JSON.parse(raw);
      assert.equal(body.model, model);
      if (directMcp) {
        assert.deepEqual(body.tools.map((tool: { name?: string; function?: { name: string } }) => tool.name ?? tool.function?.name).sort(),
          [readName, todoName, ...(phase === "ask" ? [] : [patchName]),
            ...(miniMax ? ["task_query", "task_output", "task_stop", "tool_search", "mcp_invoke"] : [])].sort());
        assert.ok(raw.includes(projectRule), "Project instructions must reach the model.");
      }
      const lastResult = deepSeek ? JSON.stringify(body.messages.flatMap(({ content }: { content: unknown }) =>
        Array.isArray(content) ? content : []).filter(({ type }: { type: string }) => type === "tool_result").at(-1)?.content) :
        body.messages.filter(({ role }: { role: string }) => role === "tool").at(-1)?.content;
      const index = ++count[phase];
      const serial = Object.values(count).reduce((sum, value) => sum + value, 0);
      const currentTurn = body.messages.filter(({ role }: { role: string }) => role === "user").reverse()
        .map(({ content }: { content: string | Array<{ text?: string }> }) => {
          const text = Array.isArray(content) ? content.map(({ text }) => text).join("\n") : content;
          return /"turnId":"([a-f\d-]+)"/.exec(text)?.[1];
        }).find(Boolean);
      const todoItem = (id: string, content: string, status: string) =>
        deepSeek ? { content, status } : directMcp ? { content, status, priority: "medium" } : { id, content, status, priority: "medium" };
      const todo = (status: "in_progress" | "completed") => ({ name: todoName, args: {
        ...(directMcp ? {} : { action: "write" }),
        todos: [todoItem("verified-work", JSON.stringify({ title: rowTitle, turnId: currentTurn, analysis: fixtureWorkAnalysis }), status),
          todoItem("next", "Review the next change", "pending")],
      } });
      if (phase === "ask") {
        if (index === 1) return sendModelResponse(response, serial, { name: zcode ? "Write" : directMcp ? "write" : "write_file",
          args: { [zcode ? "file_path" : "path"]: join(project, "ask-denied.txt"), content: edited } });
        if (index === 2) return sendModelResponse(response, serial, read("../private.txt"));
        if (index === 3) {
          assert.match(lastResult, miniMax ? /Desktop workspace file is unavailable|filesystem path is outside the workspace/ :
            /Desktop workspace file is unavailable/);
          return sendModelResponse(response, serial, read("sample.txt"));
        }
        assert.equal(index, 4);
        assert.match(lastResult, new RegExp(marker));
        return sendModelResponse(response, serial);
      }
      assert.ok(currentTurn);
      if (phase === "resume") {
        assert.ok(raw.includes(titles.allow));
        if (index === 1) return sendModelResponse(response, serial, read("allow.txt"));
        assert.equal(index, 2);
        assert.match(lastResult, new RegExp(edited));
        return sendModelResponse(response, serial);
      }
      if (index === 1) return sendModelResponse(response, serial, read("sample.txt"));
      if (index === 2) {
        assert.match(lastResult, new RegExp(marker));
        return sendModelResponse(response, serial, todo("in_progress"));
      }
      if (index === 3) return sendModelResponse(response, serial, invoke(patchName, {
        edits: [{ path: phase + ".txt", action: "create", content: edited }],
      }));
      if (index === 4) {
        assert.match(lastResult, phase === "allow" ? /approved Desktop patch was verified/ :
          phase === "stale" ? /changed after the preview/ : /No approved Desktop file edit was applied/);
        return sendModelResponse(response, serial, todo("completed"));
      }
      assert.equal(index, 5);
      if (phase === "allow") {
        response.writeHead(200, { "content-type": "text/event-stream" });
        response.flushHeaders();
        response.on("close", () => { stoppedRequest = true; });
      } else sendModelResponse(response, serial);
    } catch (error) {
      fixtureError = error;
      response.writeHead(400).end();
    }
  });
  endpoint.on("connect", (_request, socket) => {
    if (miniMax) socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
    else socket.destroy();
  });
  let app: ElectronApplication | undefined;
  try {
    await Promise.all([mkdir(project), mkdir(profile), gateway.start()]);
    await Promise.all([writeFile(join(profile, "language.txt"), "en"), writeFile(join(project, "sample.txt"), marker),
      writeFile(join(temp, "private.txt"), privateMarker)]);
    if (directMcp) await writeFile(join(project, "AGENTS.md"), projectRule);
    endpoint.listen(0, "127.0.0.1");
    await once(endpoint, "listening");
    const address = endpoint.address();
    assert.ok(address && typeof address !== "string");
    await writeFile(descriptor, JSON.stringify({ root: project, profile, endpoint: gateway.base, key: TEST_KEY, [vendor.key]: {
      executable: vendor.archive, version: vendor.version, model, origin: "http://127.0.0.1:" + address.port,
      allowSavedHistory: true, allowFileEdits: true,
    } }));
    app = await launchNativeFixture(descriptor);
    const page = await app.firstWindow();
    const task = () => page.evaluate(() => window.desktop.state().then(({ task }) => task));
    const awaitTask = (status: string) => expect.poll(async () => {
      assert.ifError(fixtureError);
      const state = await task();
      // Include the model request count to identify where the native flow stopped.
      if (state?.status === "unknown" || state?.status === "failed") {
        throw new Error(vendor.name + " task reached " + state.status + " after " + count[phase] + " model requests in " + phase);
      }
      return [state?.title, state?.status];
    }, { timeout: taskWait }).toEqual([titles[phase], status]);
    await page.getByRole("button", { name: "Open local folder" }).click();
    await page.evaluate(() => window.desktop.setCodeExecutionPreference("provider_cli"));
    const mode = page.getByLabel("Code mode");
    const composer = page.getByRole("textbox", { name: "Code request" });
    const send = page.getByRole("button", { name: "Send Code request", exact: true });
    await mode.selectOption("ask");
    await composer.fill(titles.ask);
    await send.click();
    await awaitTask("completed");
    assert.equal((await task())?.nativeSession?.provider, vendor.provider);
    await assert.rejects(readFile(join(project, "ask-denied.txt")), { code: "ENOENT" });
    await mode.selectOption("agent");
    await page.getByRole("checkbox", { name: "Save to local history" }).check();
    const row = page.locator(".code-task-list-item").filter({ hasText: rowTitle });
    for (const action of ["deny", "stale", "allow"] as const) {
      phase = action;
      await composer.fill(titles[action]);
      const approval = app.waitForEvent("window", { timeout: taskWait }).catch(async (error) => {
        assert.ifError(fixtureError);
        throw new Error(vendor.name + " did not request approval in " + action + " after " + count[action] +
          " model requests (status: " + (await task())?.status + ").", { cause: error });
      });
      const [dialog] = await Promise.all([approval, send.click()]);
      await expect(dialog.getByRole("heading", { name: action + ".txt · create" })).toBeVisible();
      await expect(dialog.getByRole("button", { name: "Allow for this run" })).toHaveCount(0);
      await expect(row).toHaveAttribute("data-status", "approval");
      await expect(row).toContainText(model);
      await expect(page.getByRole("region", { name: "Request analysis" })).toContainText(fixtureWorkAnalysis.objective);
      const file = join(project, action + ".txt");
      await assert.rejects(readFile(file), { code: "ENOENT" });
      const userEdit = "The user created this file while the preview was open.";
      if (action === "stale") await writeFile(file, userEdit, { flag: "wx" });
      await decideNativePatch(dialog, action === "deny" ? "Deny" : "Allow once");
      if (action === "allow") {
        await expect.poll(() => count.allow, { timeout: 25_000 }).toBe(5);
        await page.getByRole("button", { name: "Stop Code task" }).click();
        await awaitTask("stopped");
        await expect.poll(() => stoppedRequest).toBe(true);
        assert.equal(await readFile(file, "utf8"), edited);
        assert.equal((await task())?.plan?.items[0]?.complete, true);
      } else {
        await awaitTask("completed");
        assert.deepEqual((await task())?.changes, []);
        assert.equal((await task())?.plan?.items[0]?.complete, false);
        if (action === "deny") await assert.rejects(readFile(file), { code: "ENOENT" });
        else assert.equal(await readFile(file, "utf8"), userEdit);
      }
    }
    const stopped = await task();
    assert.ok(stopped?.id && stopped.nativeSession && stopped.changes.length === 1);
    await app.close();
    app = await launchNativeFixture(descriptor);
    const restored = await app.firstWindow();
    const current = () => restored.evaluate(() => window.desktop.state().then(({ task }) => task));
    await restored.getByRole("button", { name: "Open local folder" }).click();
    await restored.getByRole("complementary", { name: "History" }).getByRole("button", { name: titles.allow, exact: true }).click();
    await expect(restored.locator(".code-task-list-item").filter({ hasText: rowTitle })).toContainText(model);
    phase = "resume";
    await restored.getByRole("button", { name: "Resume task", exact: true }).click();
    await expect.poll(async () => {
      assert.ifError(fixtureError);
      const status = (await current())?.status;
      if (status === "failed" || status === "unknown") {
        throw new Error(vendor.name + " resume reached " + status + " after " + count.resume + " model requests.");
      }
      return status;
    }, { timeout: taskWait }).toBe("completed");
    const resumed = await current();
    assert.equal(resumed?.id, stopped.id);
    assert.equal(resumed?.nativeSession?.threadId, stopped.nativeSession.threadId);
    assert.notEqual(resumed?.nativeSession?.turnId, stopped.nativeSession.turnId);
    assert.deepEqual(resumed?.changes, stopped.changes);
    assert.equal(gateway.completions.length, 0);
  } finally {
    await app?.close();
    endpoint.closeAllConnections();
    if (endpoint.listening) await new Promise<void>((resolve) => endpoint.close(() => resolve()));
    await gateway.stop();
    if (process.platform !== "win32") {
      const entries = await readdir(temp, { recursive: true, withFileTypes: true });
      await Promise.all(entries.filter((entry) => entry.isDirectory()).map((entry) => chmod(join(entry.parentPath, entry.name), 0o700)));
    }
    await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 120 });
  }
});
