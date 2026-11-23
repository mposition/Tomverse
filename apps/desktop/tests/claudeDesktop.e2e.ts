import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { _electron as electron, expect, type ElectronApplication } from "@playwright/test";
import { FakeGateway, TEST_KEY } from "../../tomverse-cli/tests/fakeGateway.js";
import { claudeReadScenario } from "./claude-message-fixture";

const executablePath: string = createRequire(import.meta.url)("electron");
const desktopDir = resolve(fileURLToPath(new URL("../", import.meta.url)));
const binary = process.env.TOMVERSE_DESKTOP_CLAUDE_TASK_BINARY;

test("Desktop tracks restricted Claude Code work, follow-up delivery, fresh evidence and queued instruction cancellation", {
  timeout: 135_000,
  skip: binary ? false : "Requires the pinned Claude Code executable and a development fixture",
}, async () => {
  const temp = await mkdtemp(join(tmpdir(), "tomverse-desktop-claude-code-"));
  const root = join(temp, "project");
  const profile = join(temp, "profile");
  const inside = join(root, "marker.txt");
  const revisedFile = join(root, "revised.txt");
  const outside = join(temp, "outside.txt");
  const denied = join(root, "forbidden.txt");
  const vendor = new FakeGateway({ script: () => ({ text: "Unexpected Tomverse API execution." }) });
  let finish!: () => void;
  const rest = new Promise<void>((resolve) => { finish = resolve; });
  let releaseRecheck!: () => void;
  const recheck = new Promise<void>((resolve) => { releaseRecheck = resolve; });
  const scenario = claudeReadScenario({ inside, outside, denied }, rest, { read: revisedFile, ready: recheck });
  const { endpoint, model, marker, outsideMarker, inspect, scope, first, answer } = scenario;
  let app: ElectronApplication | undefined;
  try {
    await Promise.all([mkdir(root), mkdir(profile), vendor.start()]);
    await Promise.all([writeFile(inside, marker), writeFile(revisedFile, scenario.revisedMarker), writeFile(outside, outsideMarker),
      writeFile(join(profile, "language.txt"), "en")]);
    endpoint.listen(0, "127.0.0.1");
    await once(endpoint, "listening");
    const address = endpoint.address();
    assert.ok(address && typeof address !== "string");
    const descriptor = join(temp, "fixture.json");
    await writeFile(descriptor, JSON.stringify({ root, profile, endpoint: vendor.base, key: TEST_KEY,
      claude: { executable: binary, version: "2.1.278", model, origin: `http://127.0.0.1:${address.port}` } }));
    app = await electron.launch({ executablePath, args: [desktopDir, "--desktop-fixture", descriptor], timeout: 20_000 });
    const page = await app.firstWindow();
    const state = () => page.evaluate(() => window.desktop.state());
    await page.getByRole("button", { name: "Open local folder" }).click();
    await page.getByRole("button", { name: "Desktop settings" }).click();
    await page.getByLabel("Preferred execution mode").selectOption("provider_cli");
    await page.getByRole("button", { name: "Code", exact: true }).click();
    await expect(page.getByText("Claude Code · Local test", { exact: true })).toBeVisible();
    const mode = page.getByLabel("Code mode");
    await expect(mode).toHaveValue("ask");
    assert.equal(await mode.locator('option[value="agent"]').isDisabled(), true);
    await expect(page.getByRole("checkbox", { name: "Save to local history" })).toBeDisabled();
    await assert.rejects(page.evaluate((model) => window.desktop.start({
      model, prompt: "Reject a Claude write-capable session", mode: "agent", effort: "default",
      executionMode: "provider_cli", saveHistory: false,
    }), model), /read-only request/);
    assert.equal(scenario.requests, 0);
    await mode.selectOption("plan");
    await page.getByRole("textbox", { name: "Code request", exact: true }).fill("Analyze search behavior and show the steps");
    await page.getByRole("button", { name: "Send Code request", exact: true }).click();
    await expect(page.getByText(first, { exact: true })).toBeVisible({ timeout: 30_000 });
    const draft = (await state()).task;
    assert.equal(draft?.status, "running");
    assert.equal(draft.streamingAnswer, first);
    const list = page.locator(".code-task-list");
    const confirmed = list.locator(".code-task-list-item").filter({ hasText: inspect });
    const unverified = list.locator(".code-task-list-item").filter({ hasText: scope });
    await expect(confirmed).toHaveAttribute("data-status", "completed");
    await expect(confirmed).toContainText(model);
    await expect(unverified).toContainText(model);
    await expect(unverified).toContainText("Completion unverified");
    await expect(list.getByText("1/2 complete", { exact: true })).toBeVisible();
    const composer = page.getByRole("textbox", { name: "Code request", exact: true });
    const steer = page.getByRole("button", { name: "Send follow-up instruction", exact: true });
    const queued = page.getByText("Queued for the next model request.");
    assert.ok(draft.nativeSession);
    await composer.fill(scenario.followUp);
    await steer.click();
    await expect(queued).toBeVisible();
    await expect(composer).toHaveValue(scenario.followUp);
    assert.equal(scenario.requests, 10);
    const beforeDelivery = (await state()).task;
    assert.equal(beforeDelivery?.entries.some((entry) => entry.role === "user" && entry.text === scenario.followUp), false);
    finish();
    await expect.poll(() => scenario.requests, { timeout: 30_000 }).toBe(12);
    await expect(page.getByText(answer, { exact: true })).toBeVisible();
    await expect(page.getByText(scenario.followUp, { exact: true })).toHaveCount(1);
    await expect(composer).toBeEmpty();
    const reopened = (await state()).task!;
    assert.equal(reopened.nativeSession?.threadId, draft.nativeSession.threadId);
    assert.notEqual(reopened.nativeSession?.turnId, draft.nativeSession.turnId);
    assert.equal(reopened.plan?.items[0]?.complete, false);
    assert.equal(reopened.plan?.items[0]?.evidenceStart, 1);
    await expect(list.locator(".code-task-list-item").filter({ hasText: scenario.revised })).toContainText(model);
    assert.equal(await page.evaluate(({ threadId, turnId }) => window.desktop.followUp({ threadId, turnId }, "Stale Claude instruction"), draft.nativeSession), false);
    await composer.fill(scenario.steer);
    await steer.click();
    await expect(queued).toBeVisible();
    releaseRecheck();
    await expect.poll(async () => (await state()).task?.status, { timeout: 30_000 }).toBe("completed");
    await expect(page.getByText(scenario.revisedAnswer, { exact: true })).toBeVisible();
    await expect(page.getByText(scenario.steer, { exact: true })).toHaveCount(1);
    await expect(queued).toHaveCount(0);
    const completed = (await state()).task!;
    assert.equal(completed.nativeSession?.provider, "anthropic");
    assert.equal(completed.nativeSession.threadId, reopened.nativeSession?.threadId);
    assert.notEqual(completed.nativeSession.turnId, reopened.nativeSession?.turnId);
    const revised = completed.plan?.items[0];
    assert.ok(revised?.complete);
    assert.equal(revised.evidenceStart, 2);
    assert.deepEqual(revised.evidence.map(({ state }) => state), ["succeeded", "failed", "succeeded"]);
    assert.deepEqual(revised.evidence.map(({ assignment }) => assignment && "turnId" in assignment && assignment.turnId),
      [draft.nativeSession.turnId, reopened.nativeSession?.turnId, completed.nativeSession.turnId]);
    assert.equal(completed.plan?.items[1]?.completionUnverified, true);
    assert.deepEqual(completed.transmission, []);
    assert.equal(completed.execution?.billingSource, "unknown");
    assert.equal(await readFile(inside, "utf8"), marker);
    assert.equal(await readFile(outside, "utf8"), outsideMarker);
    await assert.rejects(readFile(denied), { code: "ENOENT" });
    assert.equal(scenario.requests, 15);
    assert.equal(vendor.completions.length, 0);
    assert.equal(scenario.error, undefined);
    const artifact = process.env.TOMVERSE_CLAUDE_DESKTOP_QA;
    if (artifact) {
      await list.screenshot({ path: join(artifact, "claude-task-list-dark.png") });
      await page.getByRole("button", { name: "Use light theme" }).click();
      await list.screenshot({ path: join(artifact, "claude-task-list-light.png") });
    }
    await composer.fill("Prepare a plan and stop while waiting");
    await page.getByRole("button", { name: "Send Code request", exact: true }).click();
    await expect.poll(() => scenario.requests, { timeout: 30_000 }).toBe(17);
    await composer.fill(scenario.cancelled);
    await steer.click();
    await expect(queued).toBeVisible();
    await page.getByRole("button", { name: "Stop Code task", exact: true }).click();
    await expect.poll(async () => (await state()).task?.status, { timeout: 20_000 }).toBe("stopped");
    await expect.poll(() => scenario.stopRequestClosed).toBe(true);
    await expect(list.locator('[data-status="cancelled"]')).toContainText(scenario.stopTask);
    await expect(composer).toHaveValue(scenario.cancelled);
    await expect(queued).toHaveCount(0);
    assert.equal((await state()).task?.entries.some((entry) => entry.role === "user" && entry.text === scenario.cancelled), false);
    assert.equal(scenario.requests, 17);
    assert.equal(vendor.completions.length, 0);
    assert.equal(scenario.error, undefined);
  } catch (error) {
    const artifact = process.env.TOMVERSE_CLAUDE_DESKTOP_QA;
    const page = app?.windows()[0];
    if (artifact && page && !page.isClosed()) {
      const task = await page.evaluate(() => window.desktop.state().then(({ task }) => task));
      await writeFile(join(artifact, "claude-e2e-failure.json"), JSON.stringify({ task, requests: scenario.requests, endpointError: String(scenario.error ?? "") }, null, 2));
    }
    throw error;
  } finally {
    finish();
    releaseRecheck();
    if (app) await app.close();
    endpoint.closeAllConnections();
    await new Promise<void>((resolve) => endpoint.close(() => resolve()));
    await vendor.stop();
    await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
