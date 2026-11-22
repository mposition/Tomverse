import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { _electron as electron, expect, type ElectronApplication } from "@playwright/test";
import { FakeGateway, TEST_KEY } from "../../tomverse-cli/tests/fakeGateway.js";
import { codexFixtureAnswer, codexFixtureCall, flattenCodexTools, writeCodexResponse, type CodexRequest } from "./codex-response-fixture";

const executablePath: string = createRequire(import.meta.url)("electron");
const desktopDir = resolve(fileURLToPath(new URL("../", import.meta.url)));
const binary = process.env.TOMVERSE_DESKTOP_CODEX_TASK_BINARY;

test("Code revises the native Codex plan after steering and confirms Stop through app-server", {
  timeout: 120_000,
  skip: binary ? false : "Requires the pinned Codex executable and a development fixture",
}, async () => {
  const temp = await mkdtemp(join(tmpdir(), "tomverse-desktop-native-code-"));
  const root = join(temp, "project");
  const profile = join(temp, "profile");
  const model = "gpt-5.4";
  const vendor = new FakeGateway({ script: () => ({ text: "Unexpected Tomverse API execution." }) });
  const followUp = "Check keyboard navigation before concluding";
  const stopFollowUp = "Consider another scenario before concluding";
  const revisedTitle = "Verify keyboard navigation";
  const requests: CodexRequest[] = [];
  let requestError: unknown;
  const held = new Set<number>();
  const heldClosed = new Set<number>();
  let resumeCurrentResponse!: () => void;
  const currentResponse = new Promise<void>((resolve) => { resumeCurrentResponse = resolve; });
  const endpoint = createServer(async (request, response) => {
    if (request.method !== "POST" || request.url !== "/v1/responses") {
      response.writeHead(404).end();
      return;
    }
    try {
      assert.equal(request.headers.authorization, undefined);
      const parts: Buffer[] = [];
      let bytes = 0;
      for await (const chunk of request) {
        bytes += chunk.length;
        assert.ok(bytes <= 512_000);
        parts.push(chunk);
      }
      const body: CodexRequest = JSON.parse(Buffer.concat(parts).toString());
      const index = requests.push(body);
      assert.equal(body.model, model);
      const plan = (firstStatus: string, secondTitle = "Check keyboard search", secondStatus = "pending") =>
        codexFixtureCall(flattenCodexTools(body.tools ?? []), index, "update_plan", {
          plan: [
            { step: "Inspect search behavior", status: firstStatus },
            { step: secondTitle, status: secondStatus },
          ],
        });
      if (index === 1) writeCodexResponse(response, model, index, plan("in_progress"));
      else if (index === 2) {
        await currentResponse;
        writeCodexResponse(response, model, index, plan("completed"));
      } else if (index === 3) {
        assert.ok(JSON.stringify(body.input).includes(followUp));
        writeCodexResponse(response, model, index, plan("completed", revisedTitle, "in_progress"));
      } else if (index === 4) writeCodexResponse(response, model, index, codexFixtureAnswer(index, "The revised Codex plan is ready."));
      else if (index === 5 || index === 7) writeCodexResponse(response, model, index, plan("in_progress"));
      else {
        assert.ok(index === 6 || index === 8);
        response.once("close", () => { heldClosed.add(index); });
        if (index === 8) {
          response.writeHead(200, { "content-type": "text/event-stream" });
          response.write(": waiting for the native interrupt\n\n");
        }
        held.add(index);
      }
    } catch (error) {
      requestError = error;
      response.writeHead(400).end("Unexpected fixture request");
    }
  });
  endpoint.on("connect", (_request, socket) => socket.destroy());
  let app: ElectronApplication | undefined;
  try {
    await Promise.all([mkdir(root), mkdir(profile), vendor.start()]);
    await writeFile(join(profile, "language.txt"), "en");
    endpoint.listen(0, "127.0.0.1");
    await once(endpoint, "listening");
    const address = endpoint.address();
    assert.ok(address && typeof address !== "string");
    const descriptor = join(temp, "fixture.json");
    await writeFile(descriptor, JSON.stringify({ root, profile, endpoint: vendor.base, key: TEST_KEY,
      codex: { executable: binary, version: "0.171.0-alpha.13", model, origin: `http://127.0.0.1:${address.port}` } }));
    app = await electron.launch({ executablePath, args: [desktopDir, "--desktop-fixture", descriptor], timeout: 20_000 });
    const page = await app.firstWindow();
    const state = () => page.evaluate(() => window.desktop.state());
    assert.equal((await state()).codexFixtureModel, model);
    await page.getByRole("button", { name: "Open local folder" }).click();
    await page.getByRole("button", { name: "Desktop settings" }).click();
    await page.getByLabel("Preferred execution mode").selectOption("provider_cli");
    await page.getByRole("button", { name: "Code", exact: true }).click();
    await expect(page.getByText("Codex · Local test", { exact: true })).toBeVisible();
    const mode = page.getByLabel("Code mode");
    await expect(mode).toHaveValue("ask");
    assert.equal(await mode.locator('option[value="agent"]').isDisabled(), true);
    const retention = page.getByRole("checkbox", { name: "Save to local history" });
    await expect(retention).toBeDisabled();
    await expect(retention).not.toBeChecked();
    await assert.rejects(page.evaluate((model) => window.desktop.start({ model, prompt: "Rejected fixture mode", mode: "agent", effort: "default",
      executionMode: "provider_cli", saveHistory: false }), model), /read-only, session-only/);
    assert.equal(requests.length, 0);

    const send = page.getByRole("button", { name: "Send Code request", exact: true });
    const steer = page.getByRole("button", { name: "Send follow-up instruction", exact: true });
    const request = page.getByRole("textbox", { name: "Code request", exact: true });
    await mode.selectOption("plan");
    await request.fill("Inspect the search plan only");
    await send.click();
    await expect.poll(() => requests.length, { timeout: 30_000 }).toBe(2);
    const inFlight = (await state()).task?.nativeSession;
    assert.ok(inFlight);
    assert.equal(await page.evaluate(({ threadId }) => window.desktop.followUp({ threadId, turnId: "stale-turn" }, "Foreign turn"), inFlight), false);
    await request.fill(followUp);
    await steer.click();
    await expect(page.getByText("Queued for the next model request.")).toBeVisible();
    await expect(request).toHaveValue(followUp);
    assert.ok(requests.every(({ input }) => !JSON.stringify(input).includes(followUp)));
    resumeCurrentResponse();
    await expect.poll(async () => (await state()).task?.status, { timeout: 30_000 }).toBe("completed");
    await expect(page.getByText("The revised Codex plan is ready.", { exact: true })).toBeVisible();
    await expect(request).toBeEmpty();
    await expect(page.getByText(followUp, { exact: true })).toHaveCount(1);
    await expect(page.getByText("Queued for the next model request.")).toHaveCount(0);
    const list = page.locator(".code-task-list");
    const planRow = list.locator(".code-task-list-item").filter({ hasText: "Inspect search behavior" });
    const revisedRow = list.locator(".code-task-list-item").filter({ hasText: revisedTitle });
    await expect(list.getByText(revisedTitle, { exact: true })).toBeVisible();
    await expect(list.getByText("0/3 complete", { exact: true })).toBeVisible();
    await expect(planRow).toContainText("Completion unverified");
    await expect(revisedRow).toContainText(model);
    await expect(list.locator('[data-status="cancelled"]')).toContainText("Check keyboard search");
    const planTask = (await state()).task!;
    assert.ok(planTask.nativeSession?.threadId && planTask.nativeSession.turnId);
    assert.deepEqual(planTask.nativeSession, inFlight);
    assert.equal(planTask.execution?.billingSource, "unknown");
    assert.deepEqual(planTask.transmission, []);
    assert.equal(vendor.completions.length, 0);
    const artifact = process.env.TOMVERSE_CODEX_DESKTOP_QA;
    if (artifact) {
      await list.screenshot({ path: join(artifact, "codex-task-list-dark.png") });
      await page.getByRole("button", { name: "Use light theme" }).click();
      await expect(list.getByText(revisedTitle, { exact: true })).toBeVisible();
      await list.screenshot({ path: join(artifact, "codex-task-list-light.png") });
    }

    await mode.selectOption("ask");
    await request.fill("Stop the next Codex plan");
    await send.click();
    await expect.poll(() => held.has(6), { timeout: 30_000 }).toBe(true);
    await expect(list.locator('[data-status="running"]')).toContainText("Inspect search behavior");
    await expect(list.locator('[data-status="running"]')).toContainText(model);
    await request.fill(stopFollowUp);
    await steer.click();
    await expect(page.getByText("Queued for the next model request.")).toBeVisible();
    await page.getByRole("button", { name: "Stop Code task", exact: true }).click();
    await expect.poll(async () => (await state()).task?.status, { timeout: 25_000 }).toBe("unknown");
    await expect.poll(() => heldClosed.has(6)).toBe(true);
    const unconfirmed = (await state()).task;
    assert.notEqual(unconfirmed?.nativeSession?.turnId, planTask.nativeSession.turnId);
    await expect(request).toHaveValue(stopFollowUp);
    await expect(page.getByText("Queued for the next model request.")).toHaveCount(0);
    assert.ok(unconfirmed?.entries.every((entry) => entry.role !== "user" || entry.text !== stopFollowUp));
    assert.equal(requests.length, 6);
    assert.ok(requests.every(({ input }) => !JSON.stringify(input ?? []).includes(stopFollowUp)));

    await request.fill("Stop Codex without a queued instruction");
    await send.click();
    await expect.poll(() => held.has(8), { timeout: 30_000 }).toBe(true);
    await page.getByRole("button", { name: "Stop Code task", exact: true }).click();
    await expect.poll(async () => (await state()).task?.status, { timeout: 20_000 }).toBe("stopped");
    await expect.poll(() => heldClosed.has(8)).toBe(true);
    await expect(list.locator('[data-status="cancelled"]')).toHaveCount(2);
    const stopped = await state();
    assert.deepEqual(stopped.history, []);
    assert.equal(vendor.completions.length, 0);
    assert.equal(requestError, undefined);
  } catch (error) {
    const artifact = process.env.TOMVERSE_CODEX_DESKTOP_QA;
    const page = app?.windows()[0];
    if (artifact && page && !page.isClosed()) {
      const snapshot = await page.evaluate(() => window.desktop.state());
      await writeFile(join(artifact, "codex-steer-failure.json"), JSON.stringify({ task: snapshot.task,
        requestError: String(requestError ?? ""), held: [...held], heldClosed: [...heldClosed], requests: requests.map(({ input }) => ({
          revised: JSON.stringify(input ?? []).includes(followUp), second: JSON.stringify(input ?? []).includes(stopFollowUp),
        })),
      }, null, 2));
    }
    throw error;
  } finally {
    resumeCurrentResponse();
    if (app) await app.close();
    endpoint.closeAllConnections();
    await new Promise<void>((resolve) => endpoint.close(() => resolve()));
    await vendor.stop();
    await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
