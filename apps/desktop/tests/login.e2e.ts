import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { _electron as electron, chromium, expect } from "@playwright/test";
import { FakeGateway, TEST_KEY } from "../../tomverse-cli/tests/fakeGateway.js";

const require = createRequire(import.meta.url);
const executablePath: string = require("electron");
const desktopDir = resolve(fileURLToPath(new URL("../", import.meta.url)));
const origin = process.env.DESKTOP_E2E_AUTH_ORIGIN;
const email = process.env.DESKTOP_E2E_AUTH_EMAIL;
const emailCode = process.env.DESKTOP_E2E_AUTH_CODE;
const intent = process.env.DESKTOP_E2E_AUTH_INTENT === "signup" ? "signup" : "signin";
const sessionEnd = process.env.DESKTOP_E2E_SESSION_END;
const secondEmail = process.env.DESKTOP_E2E_SECOND_EMAIL;
const secondCode = process.env.DESKTOP_E2E_SECOND_CODE;
const copiedCodeKey = process.env.DESKTOP_E2E_CODE_KEY;

test("Desktop connects the selected web account through Chromium and the local callback", {
  timeout: 90_000, skip: !origin || !email || !emailCode ? "Requires an isolated local Next.js authentication fixture" : false,
}, async () => {
  assert.ok(origin && email && emailCode);
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d{4,5}$/);
  const temporary = await mkdtemp(resolve(tmpdir(), "tomverse-login-e2e-"));
  const profile = join(temporary, "profile");
  const project = join(temporary, "test-project");
  const descriptor = join(temporary, "fixture.json");
  let gateway: FakeGateway | undefined;
  const launch = () => electron.launch({ executablePath,
    args: [desktopDir, ...(gateway ? ["--desktop-fixture", descriptor] : [`--user-data-dir=${profile}`])] });
  let application;
  let browser;
  try {
    if (sessionEnd === "native-revoke") {
      await mkdir(project);
      await mkdir(profile);
      gateway = await new FakeGateway({ script: () => ({ fault: "hang" }) }).start();
      await writeFile(descriptor, JSON.stringify({ profile, root: project, endpoint: gateway.base, key: TEST_KEY }));
    }
    application = await launch();
    browser = await chromium.launch();
    const context = await browser.newContext();
    await context.route("**/*", (route) => {
      const url = new URL(route.request().url());
      return url.protocol === "http:" && url.hostname === "127.0.0.1" ? route.continue() : route.abort();
    });
    const web = await context.newPage();
    const desktop = await application.firstWindow();
    await application.evaluate(({ shell }, localOrigin) => {
      const testHost = globalThis as typeof globalThis & { loginTarget?: string };
      shell.openExternal = async (url) => {
        const target = new URL(url);
        if (target.origin !== localOrigin || target.pathname !== "/auth/desktop") throw new Error("Unexpected Desktop destination.");
        testHost.loginTarget = target.href;
      };
    }, origin);
    await desktop.getByRole("button", { name: "Desktop settings" }).click();
    await desktop.getByRole("button", { name: "Sign in with your browser" }).click();
    await expect(desktop.getByText("Continue sign-in in your browser.")).toBeVisible();
    const login = await application.evaluate(() =>
      (globalThis as typeof globalThis & { loginTarget?: string }).loginTarget);
    assert.ok(login);
    await web.goto(login);
    await expect(web).toHaveURL(/\/auth\/signin\?callbackUrl=/);
    const signup = web.getByTestId("signin-to-signup-link");
    await expect(signup).toBeVisible();
    const signupUrl = new URL((await signup.getAttribute("href"))!, origin);
    assert.equal(signupUrl.pathname, "/auth/signup");
    assert.equal(signupUrl.searchParams.get("callbackUrl"), new URL(login).pathname + new URL(login).search);
    await signup.click();
    const signupConsent = web.getByTestId("signin-terms-notice");
    await expect(signupConsent.locator('a[href="/terms"]')).toBeVisible();
    await expect(signupConsent.locator('a[href="/privacy"]')).toBeVisible();

    const csrf = await context.request.get(new URL("/api/auth/csrf", origin).href);
    assert.equal(csrf.status(), 200);
    const { csrfToken } = await csrf.json();
    const returnUrl = new URL(login);
    if (intent === "signup") returnUrl.searchParams.set("signupConsent", randomUUID());
    const authenticated = await context.request.post(new URL("/api/auth/callback/email-code", origin).href, {
      form: { csrfToken, email, code: emailCode, intent, callbackUrl: returnUrl.href, json: "true" },
      headers: { origin },
    });
    assert.equal(authenticated.status(), 200);
    const destination = (await authenticated.json()).url;
    assert.equal(destination, returnUrl.href);
    await web.goto(destination);
    await expect(web.getByRole("heading", { name: "Connect Tomverse Desktop" })).toBeVisible();
    await expect(web.getByText(email, { exact: true })).toBeVisible();
    await web.getByRole("button", { name: "Continue in Desktop" }).click();
    await expect(web.getByText("Tomverse Desktop is connected. You can return to the app.")).toBeVisible();
    await expect(desktop.getByText(`Connected as ${email}`)).toBeVisible();
    await expect.poll(() => desktop.evaluate(async () =>
      typeof (await window.desktop.state()).capabilities?.autoSelection)).toBe("boolean");
    if (copiedCodeKey) {
      await application.evaluate(({ clipboard }, fixture) => {
        clipboard.readText = async () => fixture.key;
        const original = globalThis.fetch;
        let attempts = 0;
        globalThis.fetch = async (input, init) => {
          if (String(input) === fixture.origin + "/api/auth/desktop/code-key" && attempts++ === 0) {
            return new Response(null, { status: 401 });
          }
          return original(input, init);
        };
      }, { key: copiedCodeKey, origin });
      await desktop.getByRole("button", { name: "Connect copied key" }).click();
      const prefix = copiedCodeKey.split("_").slice(0, 2).join("_");
      await expect(desktop.getByText(`Connected as ${prefix}`)).toBeVisible();
      await expect.poll(() => desktop.evaluate(async () => (await window.desktop.state()).models.length)).toBeGreaterThan(0);
      assert.equal(await desktop.evaluate(async (key) =>
        JSON.stringify(await window.desktop.state()).includes(key), copiedCodeKey), false);
    }
    const account = await desktop.evaluate(async () => (await window.desktop.state()).account);
    assert.equal(account.stage, "connected");
    assert.equal(account.label, email);
    assert.equal(await desktop.evaluate(() => Object.keys(localStorage).some((key) => /auth|token/i.test(key))), false);
    if (process.platform === "win32") {
      assert.equal(account.storage, "device");
      const encrypted = await readFile(join(profile, "desktop-session.dat"));
      assert.equal(encrypted.includes("accessToken"), false);
      const protectedByOs = await application.evaluate(async ({ app, safeStorage }, bytes) => {
        const { result } = await safeStorage.decryptStringAsync(Buffer.from(bytes, "base64"));
        const saved = JSON.parse(result);
        const fs = process.getBuiltinModule("node:fs")!;
        const path = process.getBuiltinModule("node:path")!;
        fs.writeFileSync(path.join(app.getPath("userData"), "desktop-session.dat"),
          await safeStorage.encryptStringAsync(JSON.stringify({ ...saved, expiresAt: 1 })));
        return typeof saved.accessToken === "string" && saved.accessToken.length > 100 && typeof saved.refreshToken === "string";
      }, encrypted.toString("base64"));
      assert.equal(protectedByOs, true);
      await application.close();
      application = undefined;
      application = await launch();
      const restored = await application.firstWindow();
      await restored.getByRole("button", { name: "Desktop settings" }).click();
      await expect(restored.getByText(`Connected as ${email}`)).toBeVisible();
      if (copiedCodeKey) {
        const prefix = copiedCodeKey.split("_").slice(0, 2).join("_");
        await expect(restored.getByText(`Connected as ${prefix}`)).toBeVisible();
      }
      const renewed = await readFile(join(profile, "desktop-session.dat"));
      assert.equal(renewed.includes("refreshToken"), false);
      if (gateway) {
        await restored.getByRole("button", { name: "Code", exact: true }).click();
        await restored.getByRole("button", { name: "Open local folder" }).click();
        await restored.getByRole("textbox", { name: "Code request" }).fill("Keep this fixture task running");
        await restored.getByRole("button", { name: "Send Code request" }).click();
        await expect.poll(() => gateway!.completions.length).toBe(1);
        const firstNamespace = await restored.evaluate(async () => (await window.desktop.state()).draftNamespace);
        await restored.getByRole("textbox", { name: "Code request" }).fill("Unsent draft from the first account");
        const status = await application.evaluate(async ({ safeStorage }, probe) => {
          const { result } = await safeStorage.decryptStringAsync(Buffer.from(probe.bytes, "base64"));
          const { refreshToken } = JSON.parse(result);
          const response = await fetch(probe.origin + "/api/auth/desktop/logout", {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refreshToken }),
          });
          return response.status;
        }, { bytes: renewed.toString("base64"), origin });
        assert.equal(status, 204);
        await expect.poll(async () => restored.evaluate(async () => {
          const state = await window.desktop.state();
          return { stage: state.account.stage, busy: state.busy, root: state.root, task: state.task,
            history: state.history.length, draftNamespace: state.draftNamespace };
        }), { timeout: 25_000 }).toEqual({ stage: "expired", busy: false, root: null, task: null, history: 0, draftNamespace: null });
        await assert.rejects(readFile(join(profile, "desktop-session.dat")), { code: "ENOENT" });
        if (secondEmail && secondCode) {
          await application.evaluate(({ shell }) => {
            const testHost = globalThis as typeof globalThis & { loginTarget?: string };
            shell.openExternal = async (url) => { testHost.loginTarget = url; };
          });
          await restored.getByRole("button", { name: "Desktop settings" }).click();
          await restored.getByRole("button", { name: "Sign in with your browser" }).click();
          await expect(restored.getByText("Continue sign-in in your browser.")).toBeVisible();
          const nextLogin = await application.evaluate(() =>
            (globalThis as typeof globalThis & { loginTarget?: string }).loginTarget);
          assert.ok(nextLogin);
          await web.goto(nextLogin);
          await expect(web.getByText(email, { exact: true })).toBeVisible();
          await web.getByRole("button", { name: "Use another account" }).click();
          await expect(web).toHaveURL(/\/auth\/signin\?callbackUrl=/);
          const { csrfToken } = await (await context.request.get(new URL("/api/auth/csrf", origin).href)).json();
          const switched = await context.request.post(new URL("/api/auth/callback/email-code", origin).href, {
            form: { csrfToken, email: secondEmail, code: secondCode, intent: "signin", callbackUrl: nextLogin, json: "true" },
            headers: { origin },
          });
          assert.equal((await switched.json()).url, nextLogin);
          await web.goto(nextLogin);
          await expect(web.getByText(secondEmail, { exact: true })).toBeVisible();
          await web.getByRole("button", { name: "Continue in Desktop" }).click();
          await expect(restored.getByText(`Connected as ${secondEmail}`)).toBeVisible();
          await restored.getByRole("button", { name: "Code", exact: true }).click();
          await restored.getByRole("button", { name: "Open local folder" }).click();
          await expect(restored.getByText("test-project", { exact: true }).first()).toBeVisible();
          await expect(restored.getByRole("textbox", { name: "Code request" })).toHaveValue("");
          const nextState = await restored.evaluate(() => window.desktop.state());
          assert.ok(nextState.draftNamespace && nextState.draftNamespace !== firstNamespace);
          assert.deepEqual(nextState.history, []);
        }
        return;
      }
      if (sessionEnd === "lost-refresh") {
        await application.evaluate(({ app, BrowserWindow }, localOrigin) => {
          const realNow = Date.now.bind(Date);
          Date.now = () => realNow() + 580_000;
          const realFetch = globalThis.fetch;
          const host = globalThis as typeof globalThis & { lostRefresh?: { status: number; vaultCleared: boolean; attempts: number } };
          let attempts = 0;
          globalThis.fetch = async (input, init) => {
            if (String(input) !== localOrigin + "/api/auth/desktop/refresh") return realFetch(input, init);
            attempts++;
            const fs = process.getBuiltinModule("node:fs")!;
            const path = process.getBuiltinModule("node:path")!;
            const vaultCleared = !fs.existsSync(path.join(app.getPath("userData"), "desktop-session.dat"));
            const response = await realFetch(input, init);
            host.lostRefresh = { status: response.status, vaultCleared, attempts };
            await response.body?.cancel();
            throw new TypeError("Fixture dropped the refresh response");
          };
          const window = BrowserWindow.getAllWindows()[0]!;
          window.emit("focus");
          window.emit("focus");
        }, origin);
        await expect(restored.getByText("Your Desktop session expired.")).toBeVisible({ timeout: 25_000 });
        assert.deepEqual(await application.evaluate(() =>
          (globalThis as typeof globalThis & { lostRefresh?: { status: number; vaultCleared: boolean; attempts: number } }).lostRefresh),
        { status: 200, vaultCleared: true, attempts: 1 });
        await assert.rejects(readFile(join(profile, "desktop-session.dat")), { code: "ENOENT" });
        return;
      }
      await application.evaluate((_electron, localOrigin) => {
        const realFetch = globalThis.fetch;
        globalThis.fetch = (input, init) => {
          if (String(input) === localOrigin + "/api/auth/desktop/logout") throw new TypeError("Fixture disconnected");
          return realFetch(input, init);
        };
      }, origin);
      await restored.getByRole("button", { name: "Sign out of Desktop" }).click();
      await expect(restored.getByText("Signed out locally. Tomverse could not confirm this device was revoked.")).toBeVisible();
      await assert.rejects(readFile(join(profile, "desktop-session.dat")), { code: "ENOENT" });
      await application.close();
      application = undefined;
      application = await launch();
      const signedOut = await application.firstWindow();
      await signedOut.getByRole("button", { name: "Desktop settings" }).click();
      await expect(signedOut.getByRole("button", { name: "Sign in with your browser" })).toBeVisible();
    }
  } finally {
    await browser?.close();
    await application?.close();
    await gateway?.stop();
    await rm(temporary, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
