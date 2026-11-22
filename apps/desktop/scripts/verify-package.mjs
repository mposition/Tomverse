import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { _electron as electron, expect } from "@playwright/test";

const name = "Tomverse Desktop";
const bundle = resolve("dist/package", `${name}-${process.platform}-${process.arch}`);
const binary = process.platform === "darwin" ? join(name + ".app", "Contents", "MacOS", name)
  : process.platform === "win32" ? name + ".exe" : name;
const profile = await mkdtemp(join(tmpdir(), "tomverse-package-smoke-"));
let app;
try {
  app = await electron.launch({
    executablePath: join(bundle, binary),
    args: [`--user-data-dir=${profile}`, "--desktop-fixture", join(profile, "must-not-be-opened.json")],
    timeout: 20_000,
  });
  let page = await app.firstWindow();
  await expect(page.getByRole("heading", { name: "What shall we build?" })).toBeVisible();
  assert.equal(await page.title(), name);
  const evidence = await app.evaluate(({ app: desktop, nativeImage }) => {
    const asar = desktop.getAppPath();
    const { readFileSync } = process.getBuiltinModule("node:fs");
    const { join } = process.getBuiltinModule("node:path");
    const asset = join(asar, "dist", "host", "tomverse-icon.png");
    return {
      packaged: desktop.isPackaged,
      name: desktop.getName(),
      profile: desktop.getPath("userData"),
      icon: { dimensions: nativeImage.createFromPath(asset).getSize(), bytes: readFileSync(asset).toString("base64") },
      fixture: readFileSync(join(asar, "dist", "host", "main.cjs"), "utf8").includes("--desktop-fixture"),
    };
  });
  assert.equal(evidence.packaged, true);
  assert.equal(evidence.name, name);
  assert.equal(evidence.fixture, false);
  assert.deepEqual(evidence.icon.dimensions, { width: 192, height: 192 });
  assert.deepEqual(Buffer.from(evidence.icon.bytes, "base64"), await readFile("../../public/tomverse-logo.png"));
  const snapshot = await page.evaluate(() => globalThis.desktop.state());
  assert.equal(snapshot.localFixture, false);
  await page.getByRole("button", { name: "Desktop settings" }).click();
  await expect(page.getByRole("button", { name: "Check for updates" })).toBeDisabled();
  await app.evaluate(({ shell, dialog }) => {
    globalThis.desktopDestinations = [];
    shell.openExternal = async (url) => { globalThis.desktopDestinations.push(url); };
    dialog.showMessageBox = async (options) => {
      globalThis.desktopLoadFailure = options.message;
      return { response: 0, checkboxChecked: false };
    };
  });
  const tools = page.getByRole("navigation", { name: "Workspaces" });
  await tools.getByRole("button", { name: "Chat", exact: true }).click();
  await page.getByRole("button", { name: "Open Chat", exact: true }).click();
  await page.getByLabel("More Chat actions").click();
  await page.getByRole("button", { name: "Open image workspace on the web" }).click();
  await tools.getByRole("button", { name: "Review", exact: true }).click();
  await page.getByRole("button", { name: "Open Review", exact: true }).click();
  await tools.getByRole("button", { name: "Plugins", exact: true }).click();
  await page.getByRole("button", { name: "Open Plugins", exact: true }).click();
  assert.deepEqual(await app.evaluate(() => globalThis.desktopDestinations), [
    "https://tomverse.app/chat", "https://tomverse.app/chat?new=image",
    "https://tomverse.app/review", "https://tomverse.app/plugins",
  ]);
  assert.equal(await tools.getByRole("button", { name: "Image", exact: true }).count(), 0);
  [page] = await Promise.all([
    app.waitForEvent("window", { timeout: 10_000 }),
    app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.forcefullyCrashRenderer()),
  ]);
  assert.equal(await app.evaluate(() => globalThis.desktopLoadFailure), "The Desktop workspace could not open.");
  await expect(page.getByRole("heading", { name: "What shall we build?" })).toBeVisible();
  await page.getByRole("button", { name: "Use light theme" }).click();
  await app.close();
  app = undefined;
  app = await electron.launch({ executablePath: join(bundle, binary), args: [`--user-data-dir=${profile}`], timeout: 20_000 });
  page = await app.firstWindow();
  await expect(page.getByRole("heading", { name: "What shall we build?" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Use dark theme" })).toBeVisible();
  console.log(JSON.stringify({
    platform: process.platform, arch: process.arch, fixtureExcluded: true, title: evidence.name, webHandoffs: true, recoveredRenderer: true, restarted: true,
    iconSha256: createHash("sha256").update(Buffer.from(evidence.icon.bytes, "base64")).digest("hex"),
    isolatedProfile: resolve(evidence.profile).toLowerCase() === resolve(profile).toLowerCase(),
  }));
} finally {
  if (app) await app.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
