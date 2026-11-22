import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { _electron as electron, chromium, expect } from "@playwright/test";

const require = createRequire(import.meta.url);
const executablePath: string = require("electron");
const desktopDir = resolve(fileURLToPath(new URL("../", import.meta.url)));
const origin = process.env.DESKTOP_E2E_AUTH_ORIGIN;
const email = process.env.DESKTOP_E2E_AUTH_EMAIL;
const emailCode = process.env.DESKTOP_E2E_AUTH_CODE;
const intent = process.env.DESKTOP_E2E_AUTH_INTENT === "signup" ? "signup" : "signin";

test("Desktop connects the selected web account through Chromium and the local callback", {
  timeout: 90_000, skip: !origin || !email || !emailCode ? "Requires an isolated local Next.js authentication fixture" : false,
}, async () => {
  assert.ok(origin && email && emailCode);
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d{4,5}$/);
  const profile = await mkdtemp(resolve(tmpdir(), "tomverse-login-e2e-"));
  const launch = () => electron.launch({ executablePath, args: [desktopDir, `--user-data-dir=${profile}`] });
  let application;
  let browser;
  try {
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
    const account = await desktop.evaluate(async () => (await window.desktop.state()).account);
    assert.equal(account.stage, "connected");
    assert.equal(account.label, email);
    assert.equal(await desktop.evaluate(() => Object.keys(localStorage).some((key) => /auth|token/i.test(key))), false);
    if (process.platform === "win32") {
      assert.equal(account.storage, "device");
      const encrypted = await readFile(join(profile, "desktop-session.dat"));
      assert.equal(encrypted.includes("accessToken"), false);
      const protectedByOs = await application.evaluate(async ({ safeStorage }, bytes) => {
        const { result } = await safeStorage.decryptStringAsync(Buffer.from(bytes, "base64"));
        const vault = JSON.parse(result);
        return typeof vault.accessToken === "string" && vault.accessToken.length > 100 && typeof vault.expiresAt === "number";
      }, encrypted.toString("base64"));
      assert.equal(protectedByOs, true);
      await application.close();
      application = undefined;
      application = await launch();
      const restored = await application.firstWindow();
      await restored.getByRole("button", { name: "Desktop settings" }).click();
      await expect(restored.getByText(`Connected as ${email}`)).toBeVisible();
    }
  } finally {
    await browser?.close();
    await application?.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
