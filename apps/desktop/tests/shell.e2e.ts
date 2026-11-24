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
const authOrigin = process.env.DESKTOP_E2E_AUTH_ORIGIN;
const accountDevicesFixture = process.env.TOMVERSE_DESKTOP_DEVICE_FIXTURE === "true";
const accountSettingsPreview = process.env.TOMVERSE_DESKTOP_ACCOUNT_SETTINGS_PREVIEW === "true";

test("Desktop settings follow the account tab order and return to the workspace that opened them", { timeout: 60_000 }, async () => {
  const profile = await mkdtemp(join(tmpdir(), "tomverse-settings-"));
  let application: ElectronApplication | undefined;
  try {
    await writeFile(join(profile, "language.txt"), "en");
    application = await electron.launch({ executablePath, args: [desktopDir, `--user-data-dir=${profile}`], timeout: 20_000 });
    const page = await application.firstWindow();
    await application.evaluate(({ shell }) => {
      const host = globalThis as typeof globalThis & { settingsTargets: string[] };
      host.settingsTargets = [];
      shell.openExternal = async (href) => { host.settingsTargets.push(href); };
    });
    const rail = page.getByRole("navigation", { name: "Workspaces" });
    const entry = rail.getByRole("button", { name: "Settings", exact: true });
    const account = page.getByRole("navigation", { name: "Tomverse", exact: true });
    const code = page.getByRole("navigation", { name: "Tomverse Code", exact: true });
    const codeTitle = page.getByRole("heading", { name: "Tomverse Code", exact: true });
    await expect(codeTitle).toHaveCSS("font-family", '"Tomverse Wordmark", sans-serif');
    assert.equal(await page.evaluate(async () => (await document.fonts.load('650 16px "Tomverse Wordmark"')).length), 1);
    await rail.getByRole("button", { name: "Help", exact: true }).click();
    await rail.getByRole("button", { name: "Review", exact: true }).click();
    await entry.click();
    await expect(account.getByRole("button")).toHaveText([
      "Account", "Preferences", "AI assistants", "AI personalization", "Data", "Developer", "Plan",
    ]);
    await expect(code.getByRole("button")).toHaveText(["Execution and limits", "Development CLIs", "Task permissions", "Local task history"]);
    const clis = code.getByRole("button", { name: "Development CLIs", exact: true });
    await expect(clis).toBeDisabled();
    await page.getByRole("button", { name: "Use light theme" }).click();
    await expect(entry).toHaveCSS("background-color", "rgb(41, 57, 100)");
    await page.getByRole("button", { name: "Use dark theme" }).click();
    await code.getByRole("button", { name: "Execution and limits", exact: true }).click();
    await page.getByLabel("Preferred execution mode").selectOption("provider_cli");
    await expect(clis).toBeEnabled();
    await page.getByLabel("Preferred execution mode").selectOption("tomverse_api");
    await expect(clis).toBeDisabled();
    await account.getByRole("button", { name: "Account", exact: true }).click();
    await expect(account.getByRole("button", { name: "Account", exact: true })).toHaveAttribute("aria-current", "page");
    const artifacts = process.env.TOMVERSE_DESKTOP_SETTINGS_QA;
    if (artifacts) {
      await page.screenshot({ path: join(artifacts, "desktop-settings-dark.png"), animations: "disabled" });
      await page.getByRole("button", { name: "Use light theme" }).click();
      await page.screenshot({ path: join(artifacts, "desktop-settings-light.png"), animations: "disabled" });
    }

    const tabs = [
      ["account", "Open Tomverse account"], ["preferences", "Open Preferences"], ["assistants", "Open AI assistants"],
      ["ai", "Open AI personalization"], ["data", "Open Data"], ["developer", "Open Developer"], ["plan", "Open Plan"],
    ];
    for (const [tab, action] of tabs) {
      const button = page.getByTestId(`desktop-settings-${tab}`);
      await button.click();
      await expect(button).toHaveAttribute("aria-current", "page");
      await page.getByRole("button", { name: action, exact: true }).click();
    }
    const targets = await application.evaluate(() =>
      (globalThis as typeof globalThis & { settingsTargets: string[] }).settingsTargets);
    assert.deepEqual(targets, ["https://tomverse.app/support/help-centre", ...tabs.map(([tab]) =>
      `https://tomverse.app/auth/signin?callbackUrl=%2Freview%3Fsettings%3D${tab}`)]);
    await assert.rejects(page.evaluate(() => window.desktop.openSettingsWeb({ tab: "other" as "plan", product: "chat" })));
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await expect(page.getByRole("main").getByRole("heading", { name: "Review", exact: true })).toBeVisible();
    await expect(entry).toBeFocused();
    await entry.click();
    await page.getByTestId("desktop-settings-preferences").press("Escape");
    await expect(account).toHaveCount(0);
    await expect(entry).toHaveAttribute("aria-pressed", "false");
    await expect(entry).toBeFocused();

    await rail.getByRole("button", { name: "Code", exact: true }).click();
    await entry.click();
    await code.getByRole("button", { name: "Task permissions", exact: true }).click();
    await expect(page.getByRole("main").getByText("Manual", { exact: true })).toBeVisible();
    await code.getByRole("button", { name: "Local task history", exact: true }).click();
    const retention = page.getByRole("checkbox", { name: "Save to local history", exact: true });
    await retention.uncheck();
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await expect(retention).not.toBeChecked();
  } finally {
    await application?.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 5 });
  }
});

test("Account settings preserve the signed-in Chat conversation and draft", { timeout: 60_000, skip: !authOrigin }, async () => {
  assert.ok(authOrigin);
  assert.match(authOrigin, /^http:\/\/127\.0\.0\.1:\d{4,5}$/);
  const profile = await mkdtemp(join(tmpdir(), "tomverse-account-settings-"));
  const conversation = { id: "account-settings-chat", title: "Chat before opening settings", kind: "chat",
    surface: "chat", productKey: "chat", updatedAt: new Date().toISOString(), selectedModels: ["gpt-6-luna"] };
  let application: ElectronApplication | undefined;
  try {
    await writeFile(join(profile, "language.txt"), "en");
    application = await electron.launch({
      executablePath, args: [desktopDir, `--user-data-dir=${profile}`, "--use-fake-device-for-media-stream"], timeout: 20_000,
    });
    await application.evaluate(async ({ shell, dialog, session }, { origin, chat, preview }) => {
      if (preview) {
        const partition = session.fromPartition("tomverse-account-settings-qa");
        partition.protocol.handle("http", (request) => {
          const url = new URL(request.url);
          if (url.origin !== origin) return new Response(null, { status: 403 });
          if (url.pathname === "/api/auth/session") {
            return Response.json({
              user: { id: "qa-user", name: "QA User", email: "qa@tomverse.app", plan: "Free" },
              expires: "2099-01-01T00:00:00.000Z",
            });
          }
          if (url.pathname === "/api/memories/settings") {
            return Response.json({ masterEnabled: true, styleEnabled: true, defaultConversationMode: "on" });
          }
          if (url.pathname === "/api/memories") {
            return Response.json({ total: 0, offset: 0, limit: 100, memories: [] });
          }
          if (url.pathname === "/api/user/usage") {
            return Response.json({
              plan: "Free", timeZone: "UTC", usage: { creditsDay: 7, creditsMonth: 37 },
              limits: { creditsDay: 10, creditsMonth: 100 },
              balances: { planRemainingCredits: 63, purchasedRemainingCredits: 3 },
              recommendation: { primary: "upgrade_pro", secondary: null },
              creditDebt: { credits: 0 },
            });
          }
          return partition.fetch(request, { bypassCustomProtocolHandlers: true });
        });
        await partition.cookies.set({
          url: origin, name: "__tomverse_e2e_auth", value: "1", httpOnly: true,
        });
      }
      const host = globalThis as typeof globalThis & { approved?: boolean; detail?: string; settingsTarget?: string;
        clips?: number; sent?: number };
      const realFetch = globalThis.fetch;
      shell.openExternal = async (href) => {
        const target = new URL(href);
        if (target.origin === "https://tomverse.app" && target.pathname === "/auth/signin") {
          host.settingsTarget = href;
          return;
        }
        if (target.origin !== origin || target.pathname !== "/auth/desktop") throw new Error("Unexpected browser destination.");
        const callback = new URL(target.searchParams.get("redirect_uri")!);
        if (callback.hostname !== "127.0.0.1" || callback.pathname !== "/desktop-login/callback") {
          throw new Error("Unexpected test callback.");
        }
        callback.search = new URLSearchParams({ state: target.searchParams.get("state")!, grant: "a".repeat(43) }).toString();
        if (!(await realFetch(callback)).ok) throw new Error("Unable to connect the test account.");
      };
      dialog.showMessageBox = async (_window: unknown, options?: Electron.MessageBoxOptions) => {
        if (options?.title !== "AI assistants") throw new Error("Unexpected settings dialog.");
        host.detail = options.detail;
        return { response: host.approved ? 1 : 0, checkboxChecked: false };
      };
      globalThis.fetch = async (url, options) => {
        const target = new URL(String(url));
        if (target.origin !== origin) throw new Error("Unexpected Desktop request.");
        if (target.pathname === "/api/auth/desktop/exchange") {
          return Response.json({ ok: true, accessToken: "fixture-access", refreshToken: "fixture-refresh", expiresIn: 600 });
        }
        if (target.pathname === "/api/auth/desktop/session") {
          const account = preview ? { id: "qa-user", name: "QA User", email: "qa@tomverse.app" }
            : { id: "fixture-account", name: "Settings Fixture", email: null };
          return Response.json({ ok: true, account });
        }
        if (target.pathname === "/api/auth/desktop/settings-session") {
          if (options?.method !== "POST" || new Headers(options.headers).get("authorization") !== "Bearer fixture-access") {
            return Response.json({}, { status: 401 });
          }
          return Response.json({ token: "fixture..settings.web.session", expiresAt: Date.now() + 300_000 });
        }
        if (target.pathname === "/api/products/chat/capabilities") return Response.json({
          autoSelection: { offered: false }, desktopWrite: true, desktopPlugins: true,
        });
        if (target.pathname === "/api/chat/voice-transcription") {
          const headers = new Headers(options?.headers);
          if (options?.method !== "POST" || headers.get("origin") !== "tomverse://desktop" ||
              headers.get("authorization") !== "Bearer fixture-access" ||
              !headers.get("content-type")?.startsWith("audio/") ||
              !(options.body instanceof Uint8Array) || options.body.length < 2_048) {
            return Response.json({ code: "VOICE_TRANSCRIPTION_FAILED" }, { status: 400 });
          }
          host.clips = (host.clips ?? 0) + 1;
          return Response.json({ transcript: "fixture transcript" });
        }
        if (target.pathname === "/api/chat" && options?.method === "POST") host.sent = (host.sent ?? 0) + 1;
        if (target.pathname === "/api/mcp/connections") return Response.json({ enabled: true,
          servers: [{ id: "github", name: "GitHub", custom: false }, { id: "custom-1", name: "Custom GitHub", custom: true }],
          connections: [{ id: "test-connection", serverId: "github", name: "GitHub", status: "connected", tools: 3, granted: 1 }],
        });
        if (target.pathname === "/api/conversations") return Response.json([chat, {
          ...chat, id: "older-shared-chat", title: "An older shared chat", updatedAt: "2025-01-01T09:00:00Z",
          shareEnabled: true, selectedModels: ["gpt-5-4-mini"],
        }]);
        if (target.pathname === `/api/conversations/${chat.id}`) return Response.json({ ...chat, messages: Array.from({ length: 48 }, (_, index) => ({
          id: `message-${index + 1}`, role: index % 2 === 0 ? "user" : "assistant", content: `Saved transcript message ${index + 1}.`, artifacts: [],
        })),
          messagePage: { nextCursor: null }, selectionMode: "manual", selectedModels: [], autoSelection: { offered: false },
        });
        return Response.json({}, { status: 404 });
      };
    }, { origin: authOrigin, chat: conversation, preview: accountSettingsPreview });
    const page = await application.firstWindow();
    const rail = page.getByRole("navigation", { name: "Workspaces" });
    const settings = rail.getByRole("button", { name: "Settings", exact: true });
    await rail.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByRole("button", { name: "Sign in with your browser", exact: true }).click();
    await expect.poll(() => page.evaluate(async () => (await window.desktop.state()).account))
      .toMatchObject({ stage: "connected", label: accountSettingsPreview ? "qa@tomverse.app" : "Settings Fixture" });
    await expect(rail.locator(".rail-footer button")).toHaveText(["Help", "Settings", accountSettingsPreview ? "Q" : "S"]);
    await rail.getByRole("button", { name: "Chat", exact: true }).click();
    const chat = page.getByRole("button", { name: conversation.title, exact: true });
    const older = page.getByRole("button", { name: "An older shared chat", exact: true });
    await expect(page.getByRole("region", { name: "Today", exact: true }).getByRole("button", { name: conversation.title })).toBeVisible();
    await expect(page.getByRole("region", { name: "Older", exact: true }).getByRole("button", { name: "An older shared chat" })).toBeVisible();
    await page.getByRole("button", { name: /Organizer tools/ }).click();
    const shared = page.getByRole("group", { name: "Conversation states" }).getByRole("button", { name: "Share link active" });
    await shared.click();
    await expect(older).toBeVisible();
    await expect(chat).toHaveCount(0);
    const modelFilter = page.getByRole("group", { name: "Models", exact: true }).getByRole("button", { name: "GPT 6 Luna", exact: true });
    await modelFilter.click();
    await expect(chat).toBeVisible();
    await expect(older).toHaveCount(0);
    await modelFilter.click();
    await expect(older).toBeVisible();
    await page.getByRole("button", { name: /Organizer tools/ }).click();
    await page.getByRole("button", { name: "New chat", exact: true }).click();
    await expect(page.getByRole("textbox", { name: "Chat message", exact: true })).toBeFocused();
    await chat.click();
    const transcript = page.locator(".long-thread");
    await expect(transcript.getByRole("listitem")).toHaveCount(48);
    await expect(transcript.getByRole("listitem").last()).toHaveCSS("content-visibility", "auto");
    await expect(transcript.getByText("Saved transcript message 48.", { exact: true })).toBeVisible();
    const message = page.getByRole("textbox", { name: "Chat message", exact: true });
    await message.fill("A draft for the selected conversation");
    if (accountDevicesFixture) {
      const startDictation = page.getByRole("button", { name: "Record voice input", exact: true });
      await expect(startDictation).toBeVisible();
      await assert.rejects(page.evaluate(async () => {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((track) => track.stop());
      }), /NotAllowedError|Permission denied/);
      const longDraft = "x".repeat(24_005);
      await message.fill(longDraft);
      await startDictation.click();
      await expect(page.getByRole("status").filter({ hasText: /^Recording [1-9][0-9]*s$/ })).toBeVisible();
      await page.getByRole("button", { name: "Use recording as text", exact: true }).click();
      await expect(message).toHaveValue(longDraft + " fixture transcript");
      await startDictation.click();
      await expect(page.getByRole("button", { name: "Use recording as text", exact: true })).toBeVisible();
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(startDictation).toBeEnabled();
      assert.deepEqual(await application.evaluate(() => {
        const host = globalThis as typeof globalThis & { clips?: number; sent?: number };
        return [host.clips ?? 0, host.sent ?? 0];
      }), [1, 0]);
      await message.fill("A draft for the selected conversation");
      const location = page.getByRole("button", { name: "Use current location", exact: true });
      await page.evaluate(`Object.defineProperty(navigator.geolocation, "getCurrentPosition", {
        configurable: true, value: (_success, failure) => failure({ code: 1 }),
      })`);
      await location.click();
      const locationDialog = page.getByRole("dialog", { name: "Use current location", exact: true });
      await locationDialog.getByRole("button", { name: "Attach current location" }).click();
      await expect(locationDialog.getByRole("alert")).toHaveText("Location permission was denied.");
      await locationDialog.getByRole("button", { name: "Enter a place manually" }).click();
      await locationDialog.getByRole("textbox", { name: "City or area" }).fill("Brisbane");
      await locationDialog.getByRole("button", { name: "Add place to draft" }).click();
      await expect(message).toHaveValue("A draft for the selected conversation\n\nMy location: Brisbane");
      await page.evaluate(`Object.defineProperty(navigator.geolocation, "getCurrentPosition", {
        configurable: true, value: (success) => success({
          coords: { latitude: -27.46551, longitude: 153.025879, accuracy: 23 }, timestamp: Date.now(),
        }),
      })`);
      await location.click();
      await locationDialog.getByRole("button", { name: "Attach current location" }).click();
      const removeLocation = page.getByRole("button", { name: "Remove location" });
      await expect(removeLocation).toBeVisible();
      await removeLocation.click();
      await expect(removeLocation).toHaveCount(0);
    } else {
      await expect(page.getByRole("button", { name: "Record voice input" })).toHaveCount(0);
      await page.getByRole("button", { name: "Add a place", exact: true }).click();
      const placeDialog = page.getByRole("dialog", { name: "Add a place", exact: true });
      await expect(placeDialog.getByRole("button", { name: "Attach current location" })).toHaveCount(0);
      await placeDialog.getByRole("textbox", { name: "City or area" }).fill("Brisbane");
      await placeDialog.getByRole("button", { name: "Add place to draft" }).click();
      await expect(message).toHaveValue("A draft for the selected conversation\n\nMy location: Brisbane");
    }
    await message.fill("A draft for the selected conversation");
    await settings.click();
    if (accountSettingsPreview) {
      const settingsView = async (click?: string) => application!.evaluate(async ({ BrowserWindow, WebContentsView }, testId) => {
        const owner = BrowserWindow.getAllWindows()[0];
        const panel = owner.contentView.children.find((view): view is Electron.WebContentsView =>
          view instanceof WebContentsView && view.webContents !== owner.webContents);
        if (!panel || panel.webContents.isLoadingMainFrame()) return null;
        const contents = panel.webContents;
        const web = await contents.executeJavaScript(`({
          accountAction: !!document.querySelector('[data-testid="settings-account-delete-action"]'),
          accountDialog: !!document.querySelector('[data-testid="delete-account-dialog"]'),
          settingsEntry: sessionStorage.getItem("tomverse.settings.returnEntry"),
          canOpenMemory: !!document.querySelector('[data-testid="memory-entry-link"]'),
          memoryBack: document.querySelector('[data-testid="memory-back"]')?.getAttribute("href"),
            privileged: typeof window.desktop !== "undefined" || typeof window.require !== "undefined",
            usage: document.body.textContent?.includes("37/100"),
            canReadSessionCookie: document.cookie.includes("next-auth.session-token"),
        })`);
        const details = { web, href: contents.getURL(), bounds: panel.getBounds() };
        if (testId) {
          try {
            await contents.executeJavaScript(`document.querySelector('[data-testid="' + ${JSON.stringify(testId)} + '"]')?.click()`);
          } catch (error) {
            if (testId !== "settings-return-to-chat" || !contents.isDestroyed()) throw error;
          }
        }
        return details;
      }, click);
      await expect.poll(async () => (await settingsView())?.web, { timeout: 25_000 })
        .toMatchObject({ accountAction: true, settingsEntry: "desktop" });
      await page.getByTestId("desktop-settings-plan").click();
      await expect.poll(async () => (await settingsView())?.web, { timeout: 25_000 })
        .toMatchObject({ usage: true, canReadSessionCookie: false, privileged: false });
      await page.getByTestId("desktop-settings-account").click();
      await expect.poll(async () => (await settingsView())?.web.accountAction).toBe(true);
      await settingsView("settings-account-delete-action");
      await expect.poll(async () => (await settingsView())?.web.accountDialog, { timeout: 20_000 }).toBe(true);
      await page.getByTestId("desktop-settings-ai").click();
      await expect.poll(async () => (await settingsView())?.web, { timeout: 30_000 })
        .toMatchObject({ canOpenMemory: true, privileged: false });
      const shown = await settingsView();
      assert.match(shown!.href, /\/settings\?settings=ai&from=chat&desktop=1$/);
      assert.ok(shown!.bounds.x > 0 && shown!.bounds.y > 0 && shown!.bounds.width > 0 && shown!.bounds.height > 0);
      await settingsView("memory-entry-link");
      await expect.poll(async () => (await settingsView())?.web.memoryBack, { timeout: 30_000 })
        .toBe("/settings?settings=ai&settingsSection=memory&from=chat&desktop=1");
      await settingsView("memory-back");
      await expect.poll(async () => (await settingsView())?.href, { timeout: 30_000 })
        .toMatch(/\/settings\?settings=ai&settingsSection=memory&from=chat&desktop=1$/);
      await settingsView("settings-return-to-chat");
      await expect.poll(settingsView, { timeout: 20_000 }).toBeNull();
    } else {
      await page.getByTestId("desktop-settings-assistants").click();
      const launch = page.getByRole("button", { name: "Open AI assistants", exact: true });
      const handoff = () => application!.evaluate(() => {
        const host = globalThis as typeof globalThis & { detail?: string; settingsTarget?: string };
        return { detail: host.detail, target: host.settingsTarget };
      });
      await launch.click();
      await expect.poll(async () => (await handoff()).detail).toContain("Settings Fixture");
      assert.equal((await handoff()).target, undefined);
      await application.evaluate(() => { (globalThis as typeof globalThis & { approved?: boolean }).approved = true; });
      await launch.click();
      await expect.poll(async () => (await handoff()).target).toBe("https://tomverse.app/auth/signin?callbackUrl=%2Fchat%3Fsettings%3Dassistants");
      await page.getByRole("button", { name: "Close", exact: true }).click();
    }
    await expect(chat).toHaveAttribute("aria-current", "page");
    await expect(message).toHaveValue("A draft for the selected conversation");
    await rail.getByRole("button", { name: "Plugins", exact: true }).click();
    const plugins = page.getByRole("region", { name: "Plugins", exact: true });
    const connected = plugins.getByRole("listitem").filter({ hasText: /1\/3/ });
    await expect(connected).toContainText("GitHub");
    await expect.poll(() => connected.locator("img").evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0);
    const custom = plugins.getByRole("listitem").filter({ hasText: "Custom GitHub" });
    await expect(custom).toBeVisible();
    await expect(custom.locator("img")).toHaveCount(0);
    await plugins.getByRole("searchbox", { name: "Search plugins" }).fill("custom");
    await expect(connected).toHaveCount(0);
    await expect(custom).toBeVisible();
  } finally {
    await application?.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 5 });
  }
});

test("Desktop keeps the compact history drawer reachable at 200 percent zoom", { timeout: 90_000 }, async () => {
  const profile = await mkdtemp(join(tmpdir(), "tomverse-compact-history-"));
  let application: ElectronApplication | undefined;
  try {
    await writeFile(join(profile, "language.txt"), "en");
    application = await electron.launch({ executablePath, args: [desktopDir, `--user-data-dir=${profile}`], timeout: 20_000 });
    const page = await application.firstWindow();
    await expect(page.getByRole("heading", { name: "What shall we build?" })).toBeVisible({ timeout: 20_000 });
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
    await page.getByTestId("desktop-settings-preferences").click();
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
    await page.getByTestId("desktop-settings-ai").click();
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
      await page.getByTestId("desktop-settings-preferences").click();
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
