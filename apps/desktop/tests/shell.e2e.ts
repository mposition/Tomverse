import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { _electron as electron, expect, type ElectronApplication } from "@playwright/test";

const require = createRequire(import.meta.url);
const executablePath: string = require("electron");
const desktopDir = resolve(fileURLToPath(new URL("../", import.meta.url)));
const shellUrl = "tomverse://desktop/";

test("Desktop isolates its shell and restores its preferences after a renderer crash and restart", { timeout: 60_000 }, async () => {
  const profile = await mkdtemp(join(tmpdir(), "tomverse-shell-"));
  const launch = () => electron.launch({ executablePath, args: [desktopDir, `--user-data-dir=${profile}`], timeout: 20_000 });
  let application: ElectronApplication | undefined;
  try {
    application = await launch();
    let page = await application.firstWindow();
    await expect(page.getByRole("heading", { name: "What shall we build?" })).toBeVisible();
    assert.equal(await page.title(), "Tomverse Desktop");
    assert.equal((await page.evaluate(() => window.desktop.state())).localFixture, false);
    if (process.platform === "win32") {
      const windowHandle = await application.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0]!.getNativeWindowHandle().reverse().toString("hex"));
      const { stdout } = await promisify(execFile)("powershell.exe", ["-NoProfile", "-NonInteractive",
        "-File", join(desktopDir, "scripts", "read-windows-taskbar.ps1"), "-WindowHandle", windowHandle],
      { timeout: 12_000 });
      const taskbar = JSON.parse(stdout);
      const icon = join(desktopDir, "dist", "host", "tomverse-icon.ico");
      assert.equal(taskbar.appId, "app.tomverse.desktop.dev");
      assert.equal(taskbar.icon.replace(/,0$/, ""), icon);
      assert.equal(taskbar.name, "Tomverse Desktop");
      assert.equal(taskbar.command, `"${executablePath}" "${desktopDir}"`);
      assert.deepEqual(await readFile(icon), await readFile(join(desktopDir, "..", "..", "app", "favicon.ico")));
    }
    await page.getByRole("button", { name: "Desktop settings" }).click();
    await expect(page.getByRole("button", { name: "Check for updates" })).toBeDisabled();

    await application.evaluate(({ shell, dialog }) => {
      const state = globalThis as typeof globalThis & { desktopDestinations: string[]; desktopLoadFailure: string };
      state.desktopDestinations = [];
      shell.openExternal = async (url) => { state.desktopDestinations.push(url); };
      dialog.showMessageBox = async (windowOrOptions: Electron.BaseWindow | Electron.MessageBoxOptions, options?: Electron.MessageBoxOptions) => {
        state.desktopLoadFailure = options?.message ?? ("message" in windowOrOptions ? windowOrOptions.message : "");
        return { response: 0, checkboxChecked: false };
      };
    });
    assert.deepEqual(await page.evaluate(() => [typeof window.require, typeof window.approvalHost]), ["undefined", "undefined"]);
    await assert.rejects(page.evaluate(() => window.desktop.openWeb("https://example.invalid" as "chat")));
    assert.equal(await page.evaluate(() => typeof window.open("https://example.invalid")?.document), "undefined");

    const frame = "desktop-frame-probe";
    await page.evaluate((id) => {
      const iframe = document.createElement("iframe");
      iframe.id = id;
      iframe.src = "/approval";
      document.body.appendChild(iframe);
    }, frame);
    await expect.poll(() => page.frames().map((item) => item.url())).toContain("chrome-error://chromewebdata/");
    await page.locator(`#${frame}`).evaluate((element) => element.remove());
    const foreignWindow = application.waitForEvent("window");
    await application.evaluate(async ({ BrowserWindow }, { url, preload }) => {
      const foreign = new BrowserWindow({
        show: false,
        webPreferences: { preload, sandbox: true, contextIsolation: true, nodeIntegration: false },
      });
      await foreign.loadURL(url);
    }, { url: shellUrl, preload: join(desktopDir, "dist", "host", "preload.cjs") });
    const foreign = await foreignWindow;
    await assert.rejects(foreign.evaluate(() => window.desktop.state()), /Untrusted desktop request/);
    await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((window) => !window.isVisible())?.destroy());

    const tools = page.getByRole("navigation", { name: "Workspaces" });
    await tools.getByRole("button", { name: "Chat", exact: true }).click();
    await page.getByRole("button", { name: "Open Chat", exact: true }).click();
    await page.getByLabel("More Chat actions").click();
    await page.getByRole("button", { name: "Open image workspace on the web" }).click();
    await tools.getByRole("button", { name: "Review", exact: true }).click();
    await page.getByRole("button", { name: "Open Review", exact: true }).click();
    await tools.getByRole("button", { name: "Plugins", exact: true }).click();
    await page.getByRole("button", { name: "Open Plugins", exact: true }).click();
    assert.deepEqual(await application.evaluate(() =>
      (globalThis as typeof globalThis & { desktopDestinations: string[] }).desktopDestinations), [
      "https://tomverse.app/chat", "https://tomverse.app/chat?new=image",
      "https://tomverse.app/review", "https://tomverse.app/plugins",
    ]);
    assert.equal(await tools.getByRole("button", { name: "Image", exact: true }).count(), 0);
    await application.evaluate(({ BrowserWindow }) => {
      const state = globalThis as typeof globalThis & { desktopBlockedNavigation?: boolean };
      BrowserWindow.getAllWindows()[0]!.webContents.once("will-frame-navigate", (event) => {
        state.desktopBlockedNavigation = event.defaultPrevented;
      });
    });
    await page.evaluate(() => { location.href = "https://example.invalid"; });
    await expect.poll(() => application!.evaluate(() =>
      (globalThis as typeof globalThis & { desktopBlockedNavigation?: boolean }).desktopBlockedNavigation)).toBe(true);
    assert.equal(await page.evaluate(() => location.href), shellUrl);
    [page] = await Promise.all([
      application.waitForEvent("window", { timeout: 10_000 }),
      application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.forcefullyCrashRenderer()),
    ]);
    assert.equal(await application.evaluate(() =>
      (globalThis as typeof globalThis & { desktopLoadFailure: string }).desktopLoadFailure), "The Desktop workspace could not open.");
    await expect(page.getByRole("heading", { name: "What shall we build?" })).toBeVisible();
    await page.getByRole("button", { name: "Use light theme" }).click();
    const previousBounds = await application.evaluate(({ BrowserWindow, screen }) => {
      const window = BrowserWindow.getAllWindows()[0]!;
      const area = screen.getPrimaryDisplay().workArea;
      window.setBounds({ x: area.x, y: area.y, width: Math.min(850, area.width), height: Math.min(620, area.height) });
      return window.getNormalBounds();
    });
    await application.close();
    application = undefined;
    const boundsPath = join(profile, "window-bounds.json");
    assert.deepEqual(JSON.parse(await readFile(boundsPath, "utf8")), previousBounds);
    await writeFile(boundsPath, JSON.stringify({ ...previousBounds, x: 100_000, y: 100_000 }));
    application = await launch();
    page = await application.firstWindow();
    await expect(page.getByRole("heading", { name: "What shall we build?" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Use dark theme" })).toBeVisible();
    await expect.poll(() => application!.evaluate(({ BrowserWindow, screen }) => {
      const bounds = BrowserWindow.getAllWindows()[0]!.getNormalBounds();
      return screen.getAllDisplays().some(({ workArea }) => bounds.x >= workArea.x && bounds.y >= workArea.y &&
        bounds.x + bounds.width <= workArea.x + workArea.width && bounds.y + bounds.height <= workArea.y + workArea.height);
    })).toBe(true);
    await page.emulateMedia({ forcedColors: "active" });
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--focus").trim()), "Highlight");
  } finally {
    if (application) await application.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
