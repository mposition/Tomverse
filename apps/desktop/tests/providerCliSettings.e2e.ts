import assert from "node:assert/strict";
import { chmod, copyFile, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { _electron as electron, expect, type ElectronApplication, type Page } from "@playwright/test";
import { cancelWindowsDialog } from "./windows-accessibility";

const executablePath: string = createRequire(import.meta.url)("electron");
const desktopDir = resolve(fileURLToPath(new URL("../", import.meta.url)));

async function openClis(page: Page) {
  await page.getByRole("button", { name: "Desktop settings", exact: true }).click();
  await page.getByRole("button", { name: "Development CLIs", exact: true }).click();
}

test("Development CLIs check typed and selected paths and persist the requested changes", { timeout: 60_000 }, async () => {
  const tmp = await mkdtemp(join(tmpdir(), "tomverse-desktop-cli-settings-"));
  const profile = join(tmp, "profile");
  const firstFolder = join(tmp, "한글 and spaces");
  const secondFolder = join(tmp, "second choice");
  const filename = process.platform === "win32" ? "codex.exe" : "codex";
  const first = join(firstFolder, filename);
  const second = join(secondFolder, filename);
  const claude = join(firstFolder, process.platform === "win32" ? "claude.exe" : "claude");
  const pathsFile = join(profile, "provider-cli-paths.json");
  const launch = () => electron.launch({ executablePath, args: [desktopDir, `--user-data-dir=${profile}`], timeout: 20_000 });
  let app: ElectronApplication | undefined;
  try {
    await Promise.all([mkdir(profile), mkdir(firstFolder), mkdir(secondFolder)]);
    await writeFile(join(profile, "language.txt"), "en");
    await Promise.all([copyFile(process.execPath, first), copyFile(process.execPath, second), copyFile(process.execPath, claude)]);
    await Promise.all([chmod(first, 0o755), chmod(second, 0o755), chmod(claude, 0o755)]);
    app = await launch();
    const page = await app.firstWindow();
    await openClis(page);
    await expect(page.locator(".provider-cli-list li")).toHaveCount(10);
    await expect(page.getByText("DeepSeek Harness · Preview")).toBeVisible();
    await expect(page.getByText("Cursor")).toHaveCount(0);
    const supportedCount = process.arch !== "x64" ? 0 : process.platform === "win32" ? 10 : process.platform === "linux" ? 7 : 0;
    await expect(page.getByText("Unsupported on this platform", { exact: true })).toHaveCount(10 - supportedCount);
    if (!supportedCount) {
      await expect(page.getByRole("button", { name: "Codex · Set path" })).toBeDisabled();
      assert.equal(await page.evaluate(() => window.desktop.chooseCliPath("openai")), null);
      assert.deepEqual(await page.evaluate((path) => window.desktop.saveCliPath({ provider: "openai", path }), first),
        { status: "unsupportedPlatform" });
      return;
    }
    await page.getByRole("button", { name: "Codex · Set path" }).press("Enter");
    await expect(page.getByRole("heading", { name: "Codex", exact: true })).toBeFocused();
    await expect(page.getByText("Commercial integration approval required")).toBeVisible();
    await expect(page.getByText("Unknown", { exact: true })).toBeVisible();
    assert.deepEqual(await page.evaluate(() => window.desktop.checkCliAccount("openai")),
      { status: "accountUnknown", billingSource: "unknown" });
    assert.deepEqual(await page.evaluate(() => window.desktop.checkCliProtocol("openai")), { status: "unavailable" });
    await expect(page.getByRole("button", { name: "Check local protocol" })).toHaveCount(0);
    await app.evaluate(({ shell }) => {
      const check = globalThis as typeof globalThis & { cliAuthGuide?: string };
      shell.openExternal = async (url) => { check.cliAuthGuide = url; };
    });
    await page.getByRole("button", { name: "Official sign-in guide" }).click();
    await expect.poll(() => app!.evaluate(() => (globalThis as typeof globalThis & { cliAuthGuide?: string }).cliAuthGuide))
      .toBe("https://developers.openai.com/codex/auth");
    const path = page.getByLabel("Executable file location");
    const browse = page.getByRole("button", { name: "Browse", exact: true });
    const save = page.getByRole("button", { name: "Check and save", exact: true });
    const stored = async () => JSON.parse(await readFile(pathsFile, "utf8"));
    await path.fill(first);
    await save.click();
    await expect(page.getByRole("status").filter({ hasText: "Version unverified" })).toBeVisible();
    assert.deepEqual(await stored(), { openai: first });

    await path.fill(join(tmp, "missing", filename));
    await save.click();
    await expect(page.getByText("The selected file could not be found.")).toBeVisible();
    await expect(path).toHaveAttribute("aria-invalid", "true");
    await expect(path).toHaveAccessibleDescription(/The selected file could not be found\./);
    assert.deepEqual(await stored(), { openai: first });

    if (process.platform === "win32") {
      const click = browse.click();
      await cancelWindowsDialog(app, "Executable file location", "Cancel");
      await click;
      await expect(browse).toBeEnabled();
      await expect(path).toHaveValue(join(tmp, "missing", filename));
    }

    await app.evaluate(({ dialog }, target) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target], bookmarks: [] });
    }, second);
    await browse.click();
    await expect(path).toHaveValue(second);
    await expect(path).toHaveAttribute("aria-invalid", "false");
    assert.deepEqual(await stored(), { openai: first });
    await save.click();
    await expect(page.getByRole("status").filter({ hasText: "Version unverified" })).toBeVisible();
    assert.deepEqual(await stored(), { openai: second });
    await page.getByRole("button", { name: "Development CLIs", exact: true }).last().click();
    await expect(page.getByRole("button", { name: "Codex · Change path" })).toBeFocused();
    await page.getByRole("button", { name: "Claude Code · Set path" }).click();
    await path.fill(claude);
    await save.click();
    await expect(page.getByRole("status").filter({ hasText: "Version unverified" })).toBeVisible();
    assert.deepEqual(await stored(), { openai: second, anthropic: claude });
    await assert.rejects(page.evaluate(() => window.desktop.saveCliPath({ provider: "cursor" as never, path: "cursor" })), /Error invoking remote method/);
    await app.close();

    app = await launch();
    const restored = await app.firstWindow();
    await openClis(restored);
    await expect(restored.getByText("Check required", { exact: true })).toHaveCount(2);
    await restored.getByRole("button", { name: "Codex · Change path" }).click();
    await expect(restored.getByLabel("Executable file location")).toHaveValue(second);
    await restored.getByRole("button", { name: "Disconnect", exact: true }).click();
    await expect(restored.getByLabel("Executable file location")).toHaveValue("");
    assert.deepEqual(await stored(), { anthropic: claude });
    assert.ok((await stat(second)).isFile());
  } finally {
    await app?.close();
    await rm(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
