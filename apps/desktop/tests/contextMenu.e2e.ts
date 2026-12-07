import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { expect, type ElectronApplication } from "@playwright/test";
import { openCodeProject } from "./code-project-fixture";
import { FakeGateway, TEST_KEY } from "../../tomverse-cli/tests/fakeGateway.js";
import { launchNativeFixture } from "./launch-native-fixture";

test("A right-click on a Code message or a web link opens Desktop's own menu, and each item does its job", {
  timeout: 120_000,
  skip: !!process.env.TOMVERSE_DESKTOP_TASK_QA_EXECUTABLE,
}, async () => {
  const directory = await mkdtemp(join(tmpdir(), "tomverse-desktop-context-menu-"));
  const root = join(directory, "project");
  const profile = join(directory, "profile");
  const request = "Explain where the search docs live";
  const answer = "## Search docs\n\nThe guide is at [the search docs](https://example.com/docs/search) and covers **ranking**.";
  const gateway = await new FakeGateway({ script: () => ({ text: answer }) }).start();
  let app: ElectronApplication | undefined;
  try {
    await Promise.all([mkdir(root), mkdir(profile)]);
    await writeFile(join(profile, "language.txt"), "en");
    const descriptor = join(directory, "fixture.json");
    await writeFile(descriptor, JSON.stringify({ root, profile, endpoint: gateway.base, key: TEST_KEY }));
    app = await launchNativeFixture(descriptor);
    const page = await app.firstWindow();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await app.evaluate(({ BrowserWindow, shell }) => {
      BrowserWindow.getAllWindows()[0]!.setSize(1440, 960);
      const opened: string[] = [];
      (globalThis as { openedLinks?: string[] }).openedLinks = opened;
      shell.openExternal = async (url: string) => { opened.push(url); };
    });
    const capture = async (name: string) => {
      const artifacts = process.env.TOMVERSE_DESKTOP_CONTEXT_MENU_QA;
      if (!artifacts || !app) return;
      const png = await app.evaluate(async ({ BrowserWindow }) =>
        (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString("base64"));
      await writeFile(join(artifacts, name), Buffer.from(png, "base64"));
    };
    const clipboard = () => app!.evaluate(({ clipboard }) => clipboard.readText());

    await openCodeProject(page);
    await page.getByRole("textbox", { name: "Code request", exact: true }).fill(request);
    await page.getByRole("button", { name: "Send Code request", exact: true }).click();
    const link = page.locator(".code-thread a.chat-answer-link", { hasText: "the search docs" });
    await expect(link).toBeVisible();
    await expect(page.getByRole("button", { name: "Stop Code task" })).toHaveCount(0);

    const menu = page.getByTestId("workspace-context-menu");
    const items = menu.getByRole("menuitem");
    // A web link inside an answer: the link's actions, then the message's.
    await link.click({ button: "right" });
    await expect(menu).toBeVisible();
    await expect(items.first()).toBeFocused();
    const linkItems = await items.allTextContents();
    assert.match(linkItems[0]!, /^Open in .+/);
    assert.deepEqual(linkItems.slice(1, 7), ["Open in browser pane", "Copy link", "Copy message", "Copy message as Markdown",
      "Attach message as context", "Pin as chapter"]);
    await expect(menu.getByRole("separator")).not.toHaveCount(0);
    await capture("link-menu.png");
    await page.keyboard.press("ArrowDown");
    await expect(items.nth(1)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);

    await link.click({ button: "right" });
    await menu.locator('[data-action="open-browser"]').click();
    await expect.poll(() => app!.evaluate(() => (globalThis as { openedLinks?: string[] }).openedLinks)).toEqual(["https://example.com/docs/search"]);

    await link.click({ button: "right" });
    await menu.locator('[data-action="copy-link"]').click();
    await expect.poll(clipboard).toBe("https://example.com/docs/search");

    // The answer itself: copied as shown and as written.
    const reply = page.locator(".code-thread [data-code-message]").filter({ hasText: "covers ranking" });
    await reply.getByText("covers", { exact: false }).click({ button: "right" });
    await expect(menu.locator('[data-action="open-browser"]')).toHaveCount(0);
    await menu.locator('[data-action="copy-markdown"]').click();
    await expect.poll(clipboard).toBe(answer);
    await reply.getByText("covers", { exact: false }).click({ button: "right" });
    await menu.locator('[data-action="copy-message"]').click();
    await expect.poll(clipboard).toMatch(/^Search docs\s+The guide is at the search docs and covers ranking\.$/);

    // Attach as context quotes the answer into the request; pinning marks it and lists it in the task status panel.
    await reply.getByText("covers", { exact: false }).click({ button: "right" });
    await menu.locator('[data-action="attach"]').click();
    await expect(page.getByRole("textbox", { name: "Code request", exact: true })).toHaveValue(/^> ## Search docs\n>\n> The guide is at/);
    await reply.getByText("covers", { exact: false }).click({ button: "right" });
    await menu.locator('[data-action="pin"]').click();
    await expect(reply.getByTestId("code-chapter-mark")).toBeVisible();
    const panel = page.getByTestId("code-task-panel");
    await expect(panel.getByTestId("code-chapter")).toHaveText("Search docs");
    await capture("chapter-pinned.png");
    await reply.getByText("covers", { exact: false }).click({ button: "right" });
    await expect(menu.locator('[data-action="pin"]')).toHaveText("Unpin chapter");
    await page.keyboard.press("Escape");

    // The request: no link actions, and somewhere without a message or a link opens nothing.
    await page.locator(".code-thread .entry--user [data-handoff-content]").first().click({ button: "right" });
    await expect(menu).toBeVisible();
    assert.equal(await menu.locator('[data-action="copy-link"]').count(), 0);
    await menu.locator('[data-action="copy-markdown"]').click();
    await expect.poll(clipboard).toBe(request);
    await page.locator(".task-status").click({ button: "right" });
    await page.waitForTimeout(300);
    await expect(menu).toHaveCount(0);
  } finally {
    await app?.close();
    await gateway.stop();
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
