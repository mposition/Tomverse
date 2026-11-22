import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { _electron as electron, expect } from "@playwright/test";
import { Journal } from "../../tomverse-cli/src/session.js";
import { FakeGateway, TEST_KEY } from "../../tomverse-cli/tests/fakeGateway.js";
import { codeHistoryScope } from "../src/host/history-scope";
import { bindProjectRoot } from "../src/host/project-root";

const electronPath: string = createRequire(import.meta.url)("electron");
const desktopDir = resolve(fileURLToPath(new URL("../", import.meta.url)));

test("Desktop checks interrupted journals through their active key and never replays requests or commands", { timeout: 70_000 }, async (context) => {
  const tmp = await mkdtemp(join(tmpdir(), "tomverse-desktop-recovery-"));
  context.after(() => rm(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  const root = join(tmp, "project");
  const profile = join(tmp, "profile");
  await Promise.all([mkdir(root), mkdir(profile)]);
  await writeFile(join(root, "checkpoint-command.mjs"), `
import { appendFileSync, writeFileSync } from "node:fs";
appendFileSync("invocations.txt", "command ran\\n");
writeFileSync("command.pid", String(process.pid));
setTimeout(() => {}, 2600);
`);
  const gateway = await new FakeGateway({
    script(body) {
      const conversation = JSON.stringify(body.messages);
      if (conversation.includes("Stream cut")) return { fault: "drop_mid_stream", text: "An interrupted answer." };
      if (conversation.includes("Status unavailable")) return { fault: "drop_unrecorded" };
      return { toolCalls: [{ name: "run_command", args: { argv: [process.execPath, "checkpoint-command.mjs"] } }] };
    },
  }).start();
  context.after(() => gateway.stop());
  const descriptor = join(tmp, "fixture.json");
  await writeFile(descriptor, JSON.stringify({ root, profile, endpoint: gateway.base, key: TEST_KEY }));
  const args = [desktopDir, "--desktop-fixture", descriptor];
  const application = await electron.launch({ executablePath: electronPath, args, timeout: 30_000 });
  const { home } = codeHistoryScope(profile, null, bindProjectRoot(root), { endpoint: gateway.base, key: TEST_KEY });
  try {
    const page = await application.firstWindow();
    page.setDefaultTimeout(10_000);
    await page.getByRole("button", { name: "Open local folder" }).click();
    const composer = page.getByRole("textbox", { name: "Code request" });
    const send = page.getByRole("button", { name: "Send Code request" });
    const recovery = page.getByRole("button", { name: "Check recovery" });
    const view = () => page.evaluate(() => window.desktop.state());

    await page.getByLabel("Code mode").selectOption("ask");
    await composer.fill("Stream cut");
    await send.click();
    await expect(recovery).toBeEnabled();
    const stream = (await view()).task!;
    assert.equal(stream.status, "unknown");
    assert.equal(stream.transmission[0]?.receipt.status, "settled");
    await recovery.click();
    await expect(page.getByText("Review the recorded API requests and any file or command evidence above.")).toBeVisible();
    assert.equal((await view()).task?.status, "unknown", "a settled receipt cannot recover a lost answer");
    assert.equal(gateway.completions.length, 1);

    gateway.statusFails = true;
    await composer.fill("Status unavailable");
    await send.click();
    await expect(recovery).toBeEnabled();
    const interrupted = (await view()).task!;
    assert.equal(interrupted.transmission[0]?.receipt.status, "unknown");
    assert.equal(interrupted.transmission[0]?.receiptNotFound, undefined);
    const initialStatusReads = gateway.requests.filter(({ url }) => url.includes("/requests/status")).length;
    assert.ok(initialStatusReads > 0);

    const otherProcess = Journal.open(home, interrupted.id!);
    try {
      // A second Desktop process with the same profile must defer to the existing window.
      const second = spawn(electronPath, args, { windowsHide: true, stdio: "ignore" });
      const deadline = setTimeout(() => second.kill(), 12_000);
      try { assert.deepEqual(await once(second, "exit"), [0, null]); }
      finally { clearTimeout(deadline); }
      await recovery.click();
      await expect(page.getByText("This task is open in another Code process. Try again once it closes.")).toBeVisible();
      assert.equal(gateway.requests.filter(({ url }) => url.includes("/requests/status")).length, initialStatusReads);
    } finally {
      otherProcess.release();
    }
    gateway.statusFails = false;
    await recovery.click();
    await expect(page.getByText("Review the recorded API requests and any file or command evidence above.")).toBeVisible();
    await page.getByText("API requests · 1", { exact: true }).click();
    await expect(page.getByText(/receipt unconfirmed · no matching receipt found/)).toBeVisible();
    await expect(page.getByText("Outcome unconfirmed", { exact: true })).toBeVisible();
    assert.equal(gateway.completions.length, 2);
    assert.ok(gateway.requests.filter(({ url }) => url.includes("/requests/status")).length > initialStatusReads);

    await page.getByLabel("Code mode").selectOption("agent");
    await composer.fill("Interrupted command");
    const [approval] = await Promise.all([application.waitForEvent("window", { timeout: 10_000 }), send.click()]);
    await expect(approval.getByRole("heading", { name: "Exact command" })).toBeVisible();
    const allow = approval.getByRole("button", { name: "Allow once", exact: true });
    await expect(allow).toBeEnabled();
    try { await allow.click(); }
    catch (error) { if (!approval.isClosed()) throw error; }
    const pidPath = join(root, "command.pid");
    await expect.poll(async () => (await readFile(pidPath, "utf8").catch(() => "")).length).toBeGreaterThan(0);
    const commandPid = Number(await readFile(pidPath, "utf8"));
    await application.evaluate(({ app }) => {
      const runtime = app.getAppMetrics().find((item) => item.type === "Utility" && (item.name === "Tomverse Code Runtime" || item.serviceName === "Tomverse Code Runtime"));
      if (!runtime) throw new Error("Code utility worker is missing.");
      process.kill(runtime.pid);
    });
    await expect(recovery).toBeEnabled();
    await recovery.click();
    await expect(page.getByText(/run_command .* had started and its outcome is unknown/)).toBeVisible();
    await expect(page.getByText("Outcome unconfirmed", { exact: true })).toBeVisible();
    assert.equal(await readFile(join(root, "invocations.txt"), "utf8"), "command ran\n");
    assert.equal(gateway.completions.length, 3);
    await expect.poll(() => {
      try { process.kill(commandPid, 0); return true; }
      catch (error) { if ((error as NodeJS.ErrnoException).code === "ESRCH") return false; throw error; }
    }).toBe(false);

    const streamDir = join(home, "sessions", stream.id!);
    const previous = await readFile(join(streamDir, "session.prev.json"));
    await writeFile(join(streamDir, "session.json"), '{"schemaVersion":1,"id":"cut');
    await page.getByRole("button", { name: "Stream cut", exact: true }).click();
    await expect(page.getByRole("list", { name: "Task conversation" }).locator("summary"))
      .toHaveText("The saved checkpoint is unreadable. Check the session folder before retrying.");
    await expect(recovery).toHaveCount(0);
    assert.deepEqual(await readFile(join(streamDir, "session.prev.json")), previous);
    assert.equal(gateway.completions.length, 3);

    await rename(root, join(tmp, "old-project"));
    await mkdir(root);
    await page.getByRole("button", { name: "Open local folder" }).click();
    await expect(page.getByRole("button", { name: "Status unavailable", exact: true })).toHaveCount(0);
    assert.equal((await view()).history.length, 0);
  } finally {
    await application.close();
  }
});
