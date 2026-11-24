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
import { expectWindowsAccessibleNames } from "./windows-accessibility";

const require = createRequire(import.meta.url);
const executablePath: string = process.env.TOMVERSE_DESKTOP_TEST_ELECTRON ?? require("electron");
const desktopDir = resolve(fileURLToPath(new URL("../", import.meta.url)));
const shellUrl = "tomverse://desktop/";

test("Desktop keeps the compact history drawer reachable at 200 percent zoom", { timeout: 90_000 }, async () => {
  const profile = await mkdtemp(join(tmpdir(), "tomverse-compact-history-"));
  let application: ElectronApplication | undefined;
  try {
    await writeFile(join(profile, "language.txt"), "en");
    application = await electron.launch({ executablePath, args: [desktopDir, `--user-data-dir=${profile}`], timeout: 20_000 });
    const page = await application.firstWindow();
    await application.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0]!;
      window.setSize(690, 560);
      window.webContents.setZoomFactor(2);
    });
    const history = page.getByRole("complementary", { name: "History", exact: true });
    const toggle = page.getByRole("button", { name: /^(Show|Hide) history$/ });
    const captures = process.env.TOMVERSE_DESKTOP_COMPACT_HISTORY_QA;
    async function capture(name: string) {
      if (!captures || !application) return;
      await page.evaluate(() => new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }));
      const png = await application.evaluate(async ({ BrowserWindow }) => {
        const contents = BrowserWindow.getAllWindows()[0]!.webContents;
        return (await contents.capturePage()).toPNG().toString("base64");
      });
      await writeFile(join(captures, name), Buffer.from(png, "base64"));
    }
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await toggle.press("Enter");
    const heading = history.getByRole("heading", { name: "Tomverse Code" });
    await expect(heading).toBeFocused();
    await expectWindowsAccessibleNames(application, page, {
      "Hide history": "ControlType.Button", "Search history": "ControlType.Button", "Open local folder": "ControlType.Button",
    });
    await capture("history-zoom-dark.png");
    await page.keyboard.press("Tab");
    const search = history.getByRole("button", { name: "Search history" });
    await expect(search).toBeFocused();
    await page.keyboard.press("Enter");
    const field = history.getByRole("textbox", { name: "Filter task history" });
    await expect(field).toBeFocused();
    await field.dispatchEvent("keydown", { key: "Escape", isComposing: true, bubbles: true });
    await expect(field).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(search).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(toggle).toBeFocused();
    await expect(history).toHaveCount(0);

    await page.getByRole("button", { name: "Use light theme" }).click();
    await toggle.click();
    await expect(heading).toBeFocused();
    await capture("history-zoom-light.png");
    await toggle.click();
    await expect(history).toHaveCount(0);
    await toggle.press("Enter");
    await expect(heading).toBeFocused();
    await history.getByRole("button", { name: "Open local folder" }).focus();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Use dark theme" })).toBeFocused();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByRole("button", { name: "Send Code request" })).toBeInViewport({ ratio: 1 });
    assert.ok(await page.getByRole("navigation", { name: "Workspaces" })
      .evaluate((rail) => rail.scrollWidth <= rail.clientWidth + 1), "The workspace rail fits beside the composer");
  } finally {
    if (application) await application.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});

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
    await page.getByRole("button", { name: "Desktop settings" }).click();
    await page.getByRole("button", { name: "Memory and privacy" }).click();
    await expect(page.getByRole("heading", { name: "Memory and privacy" })).toBeVisible();
    await expect(page.getByText("Selected context only", { exact: true })).toBeVisible();
    const privacyArtifacts = process.env.TOMVERSE_DESKTOP_PRIVACY_QA;
    if (privacyArtifacts) await page.screenshot({ path: join(privacyArtifacts, "memory-privacy-dark.png"), animations: "disabled" });
    await page.getByRole("button", { name: "Use light theme" }).click();
    if (privacyArtifacts) await page.screenshot({ path: join(privacyArtifacts, "memory-privacy-light.png"), animations: "disabled" });
    await page.getByRole("button", { name: "Use dark theme" }).click();
    await page.getByRole("button", { name: "Account settings", exact: true }).click();
    await page.getByRole("button", { name: "View policy", exact: true }).click();
    await page.getByRole("button", { name: "Manage history", exact: true }).click();
    await expect(page.getByRole("heading", { name: "What shall we build?" })).toBeVisible();
    assert.deepEqual(await application.evaluate(() =>
      (globalThis as typeof globalThis & { desktopDestinations: string[] }).desktopDestinations), [
      "https://tomverse.app/chat", "https://tomverse.app/chat?new=image",
      "https://tomverse.app/review", "https://tomverse.app/plugins",
      "https://tomverse.app/chat?settings=ai&settingsSection=memory", "https://tomverse.app/privacy",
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
    await page.emulateMedia({ forcedColors: "none" });
    await application.evaluate(({ BrowserWindow, Menu }) => {
      const zoomRoles = Menu.getApplicationMenu()?.items.flatMap((entry) => entry.submenu?.items.map((item) => item.role?.toLowerCase()) ?? []);
      if (!zoomRoles?.includes("zoomin") || !zoomRoles.includes("zoomout") || !zoomRoles.includes("resetzoom")) {
        throw new Error("The native scale controls are unavailable.");
      }
      const window = BrowserWindow.getAllWindows()[0]!;
      window.setSize(690, 560);
      window.webContents.setZoomFactor(2);
    });
    await expect(page.getByRole("complementary", { name: "History", exact: true })).toHaveCount(0);
    const historyToggle = page.getByRole("button", { name: "Show history", exact: true });
    await expect(historyToggle).toHaveAttribute("aria-expanded", "false");
    await historyToggle.focus();
    await page.keyboard.press("Enter");
    const openHistory = page.getByRole("complementary", { name: "History", exact: true });
    await expect(openHistory).toBeVisible();
    await openHistory.getByRole("button", { name: "Open local folder" }).focus();
    await page.keyboard.press("Escape");
    await expect(historyToggle).toBeFocused();
    const composer = page.getByRole("form", { name: "Code composer" });
    await expect(composer.getByRole("textbox", { name: "Code request" })).toBeVisible();
    await expect(composer.getByRole("button", { name: "Send Code request" })).toBeInViewport({ ratio: 1 });
    assert.ok(await page.evaluate(() => {
      const work = document.querySelector("main.work")!;
      return work.scrollWidth <= work.clientWidth + 1;
    }));
  } finally {
    if (application) await application.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});

test("Desktop loads all supported workspace languages and restores the selection after restart", { timeout: 60_000 }, async () => {
  const profile = await mkdtemp(join(tmpdir(), "tomverse-shell-language-"));
  const launch = () => electron.launch({ executablePath, args: [desktopDir, `--user-data-dir=${profile}`], timeout: 20_000 });
  let application: ElectronApplication | undefined;
  try {
    application = await launch();
    let page = await application.firstWindow();
    const options = [
      { id: "en", settings: "Settings", language: "Language", heading: "What shall we build?", request: "Code request" },
      { id: "de", settings: "Einstellungen", language: "Sprache", heading: "Was wollen wir erstellen?", request: "Code-Anfrage" },
      { id: "es", settings: "Ajustes", language: "Idioma", heading: "¿Qué vamos a crear?", request: "Solicitud de Code" },
      { id: "fr", settings: "Paramètres", language: "Langue", heading: "Que souhaitons-nous créer ?", request: "Demande Code" },
      { id: "pt", settings: "Definições", language: "Idioma", heading: "O que vamos criar?", request: "Pedido de Code" },
      { id: "zh", settings: "设置", language: "语言", heading: "我们要构建什么？", request: "Code 请求", font: "Noto Sans SC" },
      { id: "ko", settings: "설정", language: "언어", heading: "무엇을 만들어 볼까요?", request: "Code 요청", font: "Noto Sans KR" },
      { id: "zh-Hant", settings: "設定", language: "語言", heading: "我們要打造什麼？", request: "Code 請求", font: "Noto Sans TC" },
    ] as const;
    await expect(page.getByRole("textbox", { name: "Code request", exact: true })).toBeVisible();
    await page.evaluate(() => localStorage.setItem("tomverse.language", "ko"));
    await page.reload();
    await expect(page.getByRole("textbox", { name: "Code 요청", exact: true })).toBeVisible();
    await expect.poll(() => readFile(join(profile, "language.txt"), "utf8").catch(() => "")).toBe("ko");
    await assert.rejects(page.evaluate(() => window.desktop.setLanguage("ja" as "en")));
    assert.equal(await page.evaluate(async () => (await window.desktop.state()).language), "ko");
    let current: typeof options[number] = options[6];
    for (const next of options) {
      await page.getByRole("button", { name: current.settings, exact: true }).click();
      const languages = page.getByRole("combobox", { name: current.language, exact: true });
      await expect(languages.getByRole("option")).toHaveCount(8);
      await languages.selectOption(next.id);
      await page.getByRole("button", { name: "Code", exact: true }).click();
      await expect(page.locator("html")).toHaveAttribute("lang", next.id);
      await expect(page.getByRole("heading", { name: next.heading, exact: true })).toBeVisible();
      await expect(page.getByRole("textbox", { name: next.request, exact: true })).toBeVisible();
      if ("font" in next) await expect(page.locator("body")).toHaveCSS("font-family", new RegExp(next.font));
      current = next;
    }
    await application.close();
    application = undefined;
    application = await launch();
    page = await application.firstWindow();
    assert.equal(await readFile(join(profile, "language.txt"), "utf8"), current.id);
    assert.equal(await page.evaluate(async () => (await window.desktop.state()).language), current.id);
    await expect(page.locator("html")).toHaveAttribute("lang", current.id);
    await expect(page.getByRole("heading", { name: current.heading, exact: true })).toBeVisible();
  } finally {
    if (application) await application.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
