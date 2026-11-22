import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { _electron as electron, expect, type ElectronApplication } from "@playwright/test";
import { DEFAULT_MODELS, FakeGateway, TEST_KEY } from "../../tomverse-cli/tests/fakeGateway.js";

const executablePath: string = createRequire(import.meta.url)("electron");
const desktopDir = resolve(fileURLToPath(new URL("../", import.meta.url)));

test("Code saves its execution preference and only sends requests through the shown route", { timeout: 60_000 }, async () => {
  const tmp = await mkdtemp(join(tmpdir(), "tomverse-desktop-execution-"));
  const root = join(tmp, "project");
  const profile = join(tmp, "profile");
  const descriptor = join(tmp, "fixture.json");
  const providerModel = { ...DEFAULT_MODELS[0], id: "api-only", tomverse: { ...DEFAULT_MODELS[0]!.tomverse, name: "API-only fixture", provider: "groq" } };
  const imageModel = { ...DEFAULT_MODELS[0], id: "image-only", tomverse: { ...DEFAULT_MODELS[0]!.tomverse, provider: "bfl", protocols: ["images"] } };
  const gateway = new FakeGateway({ models: [...DEFAULT_MODELS, providerModel, imageModel], script: () => ({ text: "Route verified." }) });
  let app: ElectronApplication | undefined;
  const launch = () => electron.launch({ executablePath, args: [desktopDir, "--desktop-fixture", descriptor], timeout: 20_000 });
  try {
    await Promise.all([mkdir(root), mkdir(profile)]);
    await gateway.start();
    await writeFile(descriptor, JSON.stringify({ root, profile, endpoint: gateway.base, key: TEST_KEY }));
    app = await launch();
    const page = await app.firstWindow();
    const state = () => page.evaluate(() => window.desktop.state());
    const modelMenu = page.getByLabel("Model and reasoning effort");
    const model = page.getByLabel("Model", { exact: true });
    const send = page.getByRole("button", { name: "Send Code request" });
    const request = page.getByRole("textbox", { name: "Code request", exact: true });
    const settings = page.getByRole("button", { name: "Desktop settings" });
    const preference = page.getByLabel("Preferred execution mode");
    await page.getByRole("button", { name: "Open local folder" }).click();
    await settings.click();
    await expect(preference).toHaveValue("tomverse_api");
    await preference.selectOption("provider_cli");
    await expect.poll(async () => (await state()).codeExecutionPreference).toBe("provider_cli");
    await page.getByRole("button", { name: "Code", exact: true }).click();
    await request.fill("Check the selected route");
    await expect(page.getByText("Choose Tomverse API in settings to use this model.")).toBeVisible();
    await expect(send).toBeDisabled();
    await modelMenu.click();
    await expect(model.locator('option[value="image-only"]')).toHaveCount(0);
    await model.selectOption("fake-coder");
    await expect(page.getByText("Codex · Commercial integration approval required")).toBeVisible();
    await expect(send).toBeDisabled();
    await assert.rejects(page.evaluate(() => window.desktop.start({ prompt: "Bypass UI", model: "fake-coder", mode: "ask", effort: "default",
      executionMode: "tomverse_api" })), /execution route is unavailable/);
    assert.equal(gateway.completions.length, 0);

    await model.selectOption("api-only");
    await modelMenu.click();
    await expect(page.getByRole("status").filter({ hasText: /^Tomverse API$/ })).toBeVisible();
    await page.getByLabel("Code mode").selectOption("ask");
    await send.click();
    await expect(page.getByText("Route verified.", { exact: true })).toBeVisible();
    await expect.poll(async () => (await state()).task?.status).toBe("completed");
    assert.deepEqual(gateway.completions.map(({ body }) => body.model), ["api-only"]);
    assert.deepEqual((await state()).task?.execution, { executionMode: "tomverse_api", billingSource: "tomverse_credits" });

    providerModel.tomverse.provider = "openai";
    await request.fill("Check a changed catalog provider");
    await send.click();
    await expect.poll(async () => {
      const task = (await state()).task;
      return task?.title === "Check a changed catalog provider" && task.status;
    }).toBe("failed");
    assert.equal(gateway.completions.length, 1);
    assert.equal((await state()).task?.execution, undefined);

    await settings.click();
    await preference.selectOption("tomverse_api");
    await expect.poll(async () => (await state()).codeExecutionPreference).toBe("tomverse_api");
    await page.getByRole("button", { name: "Code", exact: true }).click();
    await modelMenu.click();
    await model.selectOption("fake-coder");
    await modelMenu.click();
    await request.fill("Use the vendor model through the API");
    await send.click();
    await expect.poll(async () => (await state()).task?.status).toBe("completed");
    assert.deepEqual(gateway.completions.map(({ body }) => body.model), ["api-only", "fake-coder"]);

    await settings.click();
    await preference.selectOption("provider_cli");
    await expect.poll(async () => (await state()).codeExecutionPreference).toBe("provider_cli");
    await app.close();
    app = await launch();
    const restarted = await app.firstWindow();
    await restarted.getByRole("button", { name: "Desktop settings" }).click();
    await expect(restarted.getByLabel("Preferred execution mode")).toHaveValue("provider_cli");
  } finally {
    await app?.close();
    await gateway.stop();
    await rm(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
