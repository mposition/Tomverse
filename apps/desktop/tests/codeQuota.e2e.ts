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
import { FakeGateway, TEST_KEY, type ScriptedReply } from "../../tomverse-cli/tests/fakeGateway.js";

const executablePath: string = createRequire(import.meta.url)("electron");
const desktop = resolve(fileURLToPath(new URL("../", import.meta.url)));
const launch = (descriptor: string) => electron.launch({ executablePath, args: [desktop, "--desktop-fixture", descriptor], timeout: 20_000 });

test("Code persists verified API credit limits and does not misclassify ambiguous refusals", { timeout: 75_000 }, async () => {
  const temp = await mkdtemp(join(tmpdir(), "tomverse-code-api-quota-"));
  const root = join(temp, "project");
  const profile = join(temp, "profile");
  const descriptor = join(temp, "fixture.json");
  const resetAt = new Date(Date.now() + 3_600_000).toISOString();
  const cases: Array<{ prompt: string; reply: ScriptedReply; status: string; quota?: string }> = [
    { prompt: "Verify the account-local reset", reply: { fault: "http", status: 429, code: "PLAN_DAILY_CREDIT_LIMIT_REACHED",
      details: { resetAt } }, status: "blocked", quota: "PLAN_DAILY_CREDIT_LIMIT_REACHED" },
    { prompt: "Verify the API key limit", reply: { fault: "http", status: 429, code: "key_credit_cap_reached", releasedReceipt: true },
      status: "blocked", quota: "key_credit_cap_reached" },
    { prompt: "Verify insufficient credits", reply: { fault: "http", status: 402, code: "CREDIT_BALANCE_INSUFFICIENT" },
      status: "blocked", quota: "CREDIT_BALANCE_INSUFFICIENT" },
    { prompt: "Do not infer quota from throttling", reply: { fault: "http", status: 429, code: "rate_limit_exceeded" }, status: "failed" },
    { prompt: "Do not infer quota from operational limits", reply: { fault: "http", status: 429, code: "PROVIDER_BUDGET_EXHAUSTED" }, status: "failed" },
    { prompt: "Do not infer quota from authentication", reply: { fault: "http", status: 401, code: "invalid_api_key" }, status: "failed" },
    { prompt: "Do not infer quota from a full context", reply: { fault: "http", status: 400, code: "context_length_exceeded" }, status: "failed" },
    { prompt: "Keep the outcome with a held receipt unknown", reply: { fault: "http", status: 429, code: "key_credit_cap_reached", heldReceipt: true },
      status: "unknown" },
    { prompt: "Keep the proxy refusal unknown", reply: { fault: "http", status: 429, code: "key_credit_cap_reached", fromProxy: true }, status: "unknown" },
    { prompt: "Keep the disconnected outcome unknown", reply: { fault: "drop_unrecorded" }, status: "unknown" },
  ];
  const gateway = new FakeGateway({ script: (_, index) => {
    assert.ok(cases[index], "A quota pause must not cause a second model request");
    return cases[index].reply;
  } });
  let app: ElectronApplication | undefined;
  let failureCase: string | undefined;
  try {
    await Promise.all([mkdir(root), mkdir(profile), gateway.start()]);
    await writeFile(join(profile, "language.txt"), "en");
    await writeFile(descriptor, JSON.stringify({ root, profile, endpoint: gateway.base, key: TEST_KEY }));
    app = await launch(descriptor);
    const page = await app.firstWindow();
    const state = () => page.evaluate(() => window.desktop.state());
    await page.getByRole("button", { name: "Open local folder" }).click();
    const pause = page.getByRole("region", { name: "Code paused at a usage limit" });
    for (const [index, trial] of cases.entries()) {
      failureCase = trial.prompt;
      await page.evaluate((prompt) => window.desktop.start({ model: "fake-coder", mode: "ask", effort: "default",
        executionMode: "tomverse_api", prompt }), trial.prompt);
      await expect.poll(async () => (await state()).task?.status).toBe(trial.status);
      const task = (await state()).task;
      assert.equal(task?.quota?.reason, trial.quota);
      assert.equal(gateway.completions.length, index + 1);
      if (trial.quota) {
        await expect(pause).toBeVisible();
        await expect(pause.getByText("Remaining allowance unconfirmed")).toBeVisible();
        assert.ok(!task?.canResume);
      } else {
        await expect(pause).toHaveCount(0);
      }
      if (index === 0) {
        assert.equal(task?.quota?.source === "tomverse_api" && task.quota.resetAt, resetAt);
        await expect(pause.getByText(/Reported reset/)).toBeVisible();
      }
      if (index === 1) {
        await expect(pause.getByText("Reset time unavailable")).toBeVisible();
        const qa = process.env.TOMVERSE_CODE_QUOTA_QA;
        if (qa) {
          await pause.screenshot({ path: join(qa, "quota-dark.png") });
          await page.getByRole("button", { name: "Use light theme", exact: true }).click();
          await pause.screenshot({ path: join(qa, "quota-light.png") });
        }
        await pause.getByRole("button", { name: "Open execution settings" }).click();
        await expect(page.getByRole("heading", { name: "Execution and limits" })).toBeVisible();
        await page.getByRole("button", { name: "Code", exact: true }).click();
      }
    }
    await app.close();
    app = await launch(descriptor);
    const reopened = await app.firstWindow();
    await reopened.getByRole("button", { name: "Open local folder" }).click();
    await reopened.getByRole("button", { name: cases[0].prompt }).click();
    await expect(reopened.getByRole("region", { name: "Code paused at a usage limit" })).toBeVisible();
    assert.equal(gateway.completions.length, cases.length);
  } catch (error) {
    const artifact = process.env.TOMVERSE_CODE_QUOTA_QA;
    const page = app?.windows()[0];
    if (artifact && page && !page.isClosed()) {
      const task = await page.evaluate(() => window.desktop.state().then(({ task }) => task));
      await writeFile(join(artifact, "api-quota-failure.json"), JSON.stringify({ case: failureCase, task }, null, 2));
    }
    throw error;
  } finally {
    await app?.close();
    await gateway.stop();
    await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
  }
});

const codex = process.env.TOMVERSE_DESKTOP_CODEX_TASK_BINARY;
test("Code pauses on the official Codex usage-limit terminal event and leaves generic 429 failed", {
  timeout: 85_000, skip: codex ? false : "Requires the pinned Codex executable",
}, async () => {
  const temp = await mkdtemp(join(tmpdir(), "tomverse-code-native-quota-"));
  const root = join(temp, "project"), profile = join(temp, "profile"), descriptor = join(temp, "fixture.json");
  const vendor = new FakeGateway({ script: () => ({ text: "Unexpected Tomverse generation" }) });
  let requests = 0;
  const endpoint = createServer(async (request, response) => {
    for await (const chunk of request) void chunk;
    if (request.method !== "POST" || request.url !== "/v1/responses") { response.writeHead(404).end(); return; }
    const count = ++requests;
    const code = count === 1 ? "usage_limit_reached" : "rate_limit_exceeded";
    response.writeHead(429, { "content-type": "application/json", "x-request-id": "req_fixture_limit" });
    response.end(JSON.stringify({ error: { type: code, code, message: "Synthetic limit", resets_at: 1_800_000_000 } }));
  });
  let app: ElectronApplication | undefined;
  try {
    await Promise.all([mkdir(root), mkdir(profile), vendor.start()]);
    await writeFile(join(profile, "language.txt"), "en");
    endpoint.listen(0, "127.0.0.1");
    await once(endpoint, "listening");
    const address = endpoint.address();
    assert.ok(address && typeof address !== "string");
    const model = "gpt-5";
    await writeFile(descriptor, JSON.stringify({ root, profile, endpoint: vendor.base, key: TEST_KEY,
      codex: { executable: codex, version: "0.171.0-alpha.13", model, origin: `http://127.0.0.1:${address.port}`, allowSavedHistory: true } }));
    app = await launch(descriptor);
    const page = await app.firstWindow();
    const state = () => page.evaluate(() => window.desktop.state());
    await page.getByRole("button", { name: "Open local folder" }).click();
    await page.evaluate(() => window.desktop.setCodeExecutionPreference("provider_cli"));
    const request = (prompt: string) => page.evaluate(({ prompt, model }) => window.desktop.start({
      model, mode: "ask", effort: "default", executionMode: "provider_cli", prompt, saveHistory: true,
    }), { prompt, model });
    await request("Wait for the confirmed Codex quota");
    await expect.poll(async () => (await state()).task?.status, { timeout: 25_000 }).toBe("blocked");
    const pause = page.getByRole("region", { name: "Code paused at a usage limit" });
    await expect(pause.getByText("Overage unconfirmed")).toBeVisible();
    await expect(pause.getByText("Reset time unavailable")).toBeVisible();
    const codexTask = (await state()).task;
    assert.equal(codexTask?.quota?.source, "codex");
    assert.equal(codexTask.quota.turnId, codexTask.nativeSession?.turnId);
    assert.equal(requests, 1);
    await request("Handle the Codex transient rate error");
    await expect.poll(async () => (await state()).task?.status, { timeout: 25_000 }).toBe("failed");
    await expect(pause).toHaveCount(0);
    assert.equal((await state()).task?.quota, undefined);
    await page.getByRole("button", { name: "Wait for the confirmed Codex quota" }).click();
    await expect(pause).toBeVisible();
    assert.equal(requests, 2);
    assert.equal(vendor.completions.length, 0);
  } finally {
    await app?.close();
    endpoint.closeAllConnections();
    if (endpoint.listening) await new Promise<void>((done) => endpoint.close(() => done()));
    await vendor.stop();
    await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
  }
});
