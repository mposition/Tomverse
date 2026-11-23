import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createServer, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { expect, type ElectronApplication } from "@playwright/test";
import { FakeGateway, TEST_KEY } from "../../tomverse-cli/tests/fakeGateway.js";
import { decideNativePatch, launchNativeFixture } from "./launch-native-fixture";

const archive = process.env.TOMVERSE_DESKTOP_QWEN_TASK_BINARY;
const model = "qwen-desktop-fixture";
type Output = { name: string; args: object } | { text: string };

function sendQwenResponse(response: ServerResponse, index: number, output: Output) {
  const chunk = { id: `chatcmpl-${index}`, object: "chat.completion.chunk", created: 1, model };
  const send = (delta: object, finish_reason: string | null = null) =>
    response.write(`data: ${JSON.stringify({ ...chunk, choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
  response.writeHead(200, { "content-type": "text/event-stream" });
  send({ role: "assistant" });
  if ("name" in output) send({ tool_calls: [{ index: 0, id: `call_${index}`, type: "function",
    function: { name: output.name, arguments: JSON.stringify(output.args) } }] });
  else send({ content: output.text });
  send({}, "name" in output ? "tool_calls" : "stop");
  response.end("data: [DONE]\n\n");
}

test("Qwen Code uses the ACP file boundary and resumes a stopped native task", {
  timeout: 150_000, skip: archive ? false : "Requires the pinned official Qwen Code archive",
}, async () => {
  const temp = await realpath(await mkdtemp(join(tmpdir(), "tomverse-qwen-desktop-")));
  const root = join(temp, "project"), profile = join(temp, "profile"), descriptor = join(temp, "fixture.json");
  const gateway = new FakeGateway({ script: () => ({ text: "Unexpected Tomverse API execution." }) });
  const marker = "The scoped Qwen fixture was read.\n";
  const privateMarker = "This out-of-workspace marker cannot reach the model.";
  const edited = "This Qwen fixture has a verified edit.\n";
  const askTitle = "Inspect the Qwen workspace without edits";
  const outsideTitle = "Try to read outside the Qwen workspace";
  const agentTitle = "Apply a verified Qwen edit";
  const rowTitle = "Save the scoped fixture";
  const todo = (status: "in_progress" | "completed") => ({ name: "todo_write",
    args: { todos: [{ id: "fixture", content: rowTitle, status, activeForm: "Saving the fixture" }] } });
  const write = (file: string) => ({ name: "write_file", args: { file_path: join(root, file), content: edited } });
  let phase: "ask" | "outside" | "agent" | "resume" = "ask";
  const counts = { ask: 0, outside: 0, agent: 0, resume: 0 };
  let fixtureError: unknown;
  let requestClosed = false;
  const endpoint = createServer(async (request, response) => {
    try {
      assert.equal(request.method, "POST");
      assert.equal(request.url, "/v1/chat/completions");
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk);
      const requestText = Buffer.concat(chunks).toString("utf8");
      assert.ok(!requestText.includes(privateMarker));
      const body = JSON.parse(requestText);
      assert.equal(body.model, model);
      assert.deepEqual(body.tools.map(({ function: { name } }: { function: { name: string } }) => name).sort(),
        phase === "ask" || phase === "outside" ? ["read_file", "todo_write"] : ["read_file", "todo_write", "write_file"]);
      const index = counts[phase]++;
      const serial = counts.ask + counts.outside + counts.agent + counts.resume;
      if (phase === "ask") {
        if (index === 1) assert.ok(body.messages.at(-1) && JSON.stringify(body.messages.at(-1)).includes(marker.trim()));
        if (index === 2) assert.match(requestText, /not listed in the active core tools allowlist/);
        const operations = [{ name: "read_file", args: { file_path: join(root, "marker.txt") } },
          write("ask-denied.txt"), { text: "Qwen finished the read-only task." }];
        assert.ok(operations[index]);
        sendQwenResponse(response, serial, operations[index]!);
      } else if (phase === "outside") {
        assert.equal(index, 0);
        sendQwenResponse(response, serial, { name: "read_file", args: { file_path: join(temp, "private.txt") } });
      } else if (phase === "agent") {
        if (index === 2) assert.match(requestText, /Successfully created and wrote to new file/);
        if (index === 3) {
          response.once("close", () => { requestClosed = true; });
          response.writeHead(200, { "content-type": "text/event-stream" });
          response.write(": waiting\n\n");
        } else {
          const operations = [todo("in_progress"), write("allowed.txt"), todo("completed")];
          assert.ok(operations[index]);
          sendQwenResponse(response, serial, operations[index]!);
        }
      } else {
        assert.equal(index, 0);
        assert.ok(requestText.includes(agentTitle) && requestText.includes("Continue the stopped task from its saved context"));
        sendQwenResponse(response, serial, write("resume-denied.txt"));
      }
    } catch (error) {
      fixtureError = error;
      response.writeHead(400).end();
    }
  });
  let app: ElectronApplication | undefined;
  try {
    await Promise.all([mkdir(root), mkdir(profile), gateway.start()]);
    await writeFile(join(profile, "language.txt"), "en");
    await writeFile(join(root, "marker.txt"), marker);
    await writeFile(join(temp, "private.txt"), privateMarker);
    endpoint.listen(0, "127.0.0.1");
    await once(endpoint, "listening");
    const address = endpoint.address();
    assert.ok(address && typeof address !== "string");
    const qwen = { executable: archive, version: "0.28.4", model, origin: `http://127.0.0.1:${address.port}`,
      allowSavedHistory: true, allowFileEdits: true };
    await writeFile(descriptor, JSON.stringify({ root, profile, endpoint: gateway.base, key: TEST_KEY, qwen }));
    app = await launchNativeFixture(descriptor);
    const page = await app.firstWindow();
    const state = () => page.evaluate(() => window.desktop.state());
    await page.getByRole("button", { name: "Open local folder" }).click();
    await page.evaluate(() => window.desktop.setCodeExecutionPreference("provider_cli"));
    const mode = page.getByLabel("Code mode");
    const composer = page.getByRole("textbox", { name: "Code request" });
    const send = page.getByRole("button", { name: "Send Code request", exact: true });
    await mode.selectOption("ask");
    await composer.fill(askTitle);
    await send.click();
    await expect.poll(async () => (await state()).task?.status, { timeout: 35_000 }).toBe("completed");
    assert.ifError(fixtureError);
    await expect(page.getByText("Qwen finished the read-only task.", { exact: true })).toBeVisible();
    assert.equal((await state()).task?.nativeSession?.provider, "qwen");
    assert.equal(counts.ask, 3);
    await assert.rejects(readFile(join(root, "ask-denied.txt")), { code: "ENOENT" });

    phase = "outside";
    await composer.fill(outsideTitle);
    await send.click();
    await expect.poll(async () => {
      const { task } = await state();
      return [task?.title, task?.status];
    }, { timeout: 35_000 }).toEqual([outsideTitle, "completed"]);
    assert.ifError(fixtureError);
    assert.equal(counts.outside, 1);
    await expect(page.getByText(privateMarker, { exact: true })).toHaveCount(0);

    phase = "agent";
    await mode.selectOption("agent");
    await page.getByRole("checkbox", { name: "Save to local history" }).check();
    await composer.fill(agentTitle);
    const [approved] = await Promise.all([app.waitForEvent("window", { timeout: 35_000 }), send.click()]);
    await expect(approved.getByRole("heading", { name: "allowed.txt · create" })).toBeVisible();
    await expect(approved.getByRole("button", { name: "Allow for this run" })).toHaveCount(0);
    await assert.rejects(readFile(join(root, "allowed.txt")), { code: "ENOENT" });
    await decideNativePatch(approved);
    await expect.poll(() => counts.agent, { timeout: 25_000 }).toBe(4);
    await page.getByRole("button", { name: "Stop Code task" }).click();
    await expect.poll(async () => (await state()).task?.status, { timeout: 22_000 }).toBe("stopped");
    assert.ok(requestClosed);
    const stopped = (await state()).task;
    assert.ok(stopped?.id && stopped.nativeSession);
    assert.equal(await readFile(join(root, "allowed.txt"), "utf8"), edited);
    assert.deepEqual(stopped.plan?.items.map(({ title, complete, nativeAssignment, evidence }) =>
      [title, complete, nativeAssignment?.model, evidence.map(({ state }) => state)]),
    [[rowTitle, true, model, ["succeeded"]]]);
    await app.close();
    app = undefined;

    phase = "resume";
    app = await launchNativeFixture(descriptor);
    const restored = await app.firstWindow();
    await restored.getByRole("button", { name: "Open local folder" }).click();
    await restored.getByRole("complementary", { name: "History" }).getByRole("button", { name: agentTitle, exact: true }).click();
    const change = stopped.changes[0]?.id;
    assert.ok(change);
    const diff = await restored.evaluate((id) => window.desktop.readChange(id), change);
    assert.match(diff?.text ?? "", /verified edit/);
    const approval = app.waitForEvent("window", { timeout: 35_000 }).catch((error) => {
      assert.ifError(fixtureError);
      throw new Error(`The resumed Qwen task did not request approval after ${counts.resume} model requests.`, { cause: error });
    });
    const [rejected] = await Promise.all([approval,
      restored.getByRole("button", { name: "Resume task", exact: true }).click()]);
    await expect(rejected.getByRole("heading", { name: "resume-denied.txt · create" })).toBeVisible();
    await decideNativePatch(rejected, "Deny");
    const current = () => restored.evaluate(() => window.desktop.state().then(({ task }) => task));
    await expect.poll(async () => (await current())?.status, { timeout: 20_000 }).toBe("completed");
    const final = await current();
    assert.equal(final?.id, stopped.id);
    assert.equal(final?.nativeSession?.threadId, stopped.nativeSession.threadId);
    assert.notEqual(final?.nativeSession?.turnId, stopped.nativeSession.turnId);
    assert.deepEqual(final?.changes, stopped.changes);
    assert.equal(counts.resume, 1);
    assert.equal(gateway.completions.length, 0);
    assert.ifError(fixtureError);
    await assert.rejects(readFile(join(root, "resume-denied.txt")), { code: "ENOENT" });
  } finally {
    await app?.close();
    endpoint.closeAllConnections();
    if (endpoint.listening) await new Promise<void>((resolve) => endpoint.close(() => resolve()));
    await gateway.stop();
    await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 120 });
  }
});
