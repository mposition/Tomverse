import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { expect, type ElectronApplication } from "@playwright/test";
import { FakeGateway, TEST_KEY } from "../../tomverse-cli/tests/fakeGateway";
import { openCodeProject } from "./code-project-fixture";
import { launchNativeFixture } from "./launch-native-fixture";

const pullUrl = "https://github.com/example/site/pull/7";

function git(cwd: string, ...args: string[]) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, args.join(" ") + ": " + result.stderr);
  return result.stdout.trim();
}

/** What `gh pr view` answers for the task's pull request (the fixture gh reads this file on each call). */
const view = (state: "OPEN" | "MERGED", isDraft: boolean, checks: object[]) => JSON.stringify({ responses: [
  { args: "auth status", code: 0, stdout: "" },
  { args: "pr create", code: 0, stdout: pullUrl + "\n" },
  { args: "pr view " + pullUrl + " --json number,url,state,isDraft,labels", code: 0,
    stdout: JSON.stringify({ number: 7, url: pullUrl, state, isDraft, labels: [{ name: "ci:hold" }], statusCheckRollup: checks }) },
] });

test("A pull request opened for a task shows on its sidebar row with its GitHub state, opens on GitHub, and stays after a restart", { timeout: 180_000 }, async () => {
  const folder = await mkdtemp(join(tmpdir(), "tomverse-task-pull-badge-"));
  const root = join(folder, "project");
  const bare = join(folder, "remote.git");
  const profile = join(folder, "profile");
  const xdg = join(folder, "xdg");
  const descriptor = join(folder, "fixture.json");
  const gateway = await new FakeGateway({ script: () => ({ text: "Done for this task." }) }).start();
  const previousXdg = process.env.XDG_CONFIG_HOME;
  let app: ElectronApplication | undefined;
  try {
    await Promise.all([mkdir(root), mkdir(bare), mkdir(profile), mkdir(join(xdg, "git"), { recursive: true })]);
    await writeFile(join(profile, "language.txt"), "en");
    git(bare, "init", "-q", "--bare", "-b", "main");
    git(root, "init", "-q", "-b", "main");
    for (const [key, value] of [["user.name", "Test"], ["user.email", "test@example.com"], ["commit.gpgsign", "false"]]) git(root, "config", key!, value!);
    await writeFile(join(root, "a.txt"), "a\n");
    git(root, "add", "-A");
    git(root, "commit", "-q", "-m", "initial");
    git(root, "push", "-q", bare, "main");
    // The remote is named like GitHub, so the Git panel can open a pull request for it; this computer's own Git configuration
    // (XDG_CONFIG_HOME, which Desktop's Git keeps) sends it to the local bare repository.
    git(root, "remote", "add", "origin", "git@github.com:example/site.git");
    const quote = (path: string) => "'" + path.replaceAll("\\", "/") + "'";
    const ssh = fileURLToPath(new URL("./fixtures/fake-git-ssh.mjs", import.meta.url));
    await writeFile(join(xdg, "git", "config"), `[core]\n\tsshCommand = ${quote(process.execPath)} ${quote(ssh)} ${quote(bare)}\n[ssh]\n\tvariant = simple\n`);
    process.env.XDG_CONFIG_HOME = xdg;
    git(root, "fetch", "-q", "origin");
    git(root, "remote", "set-head", "origin", "main");
    git(root, "checkout", "-q", "-b", "feature");
    await writeFile(join(root, "feature.txt"), "feature\n");
    git(root, "add", "-A");
    git(root, "commit", "-q", "-m", "Add feature file");
    await writeFile(join(profile, "gh-fixture.json"), view("OPEN", true, [{ __typename: "CheckRun", status: "IN_PROGRESS", conclusion: "" }]));
    await writeFile(descriptor, JSON.stringify({ root, profile, endpoint: gateway.base, key: TEST_KEY }));
    const open = async () => {
      app = await launchNativeFixture(descriptor);
      // The Git dialog's own evidence is read from GitHub's public API: answered here, so the test reaches no network.
      await app.evaluate(() => {
        const pass = globalThis.fetch;
        globalThis.fetch = async (input, options) => {
          const url = new URL(typeof input === "string" ? input : input instanceof URL ? input : input.url);
          return url.hostname === "api.github.com" ? new Response(null, { status: 404 }) : pass(input, options);
        };
      });
      const page = await app.firstWindow();
      await openCodeProject(page);
      return page;
    };
    const page = await open();
    await page.getByRole("textbox", { name: "Code request" }).fill("First task");
    await page.getByRole("button", { name: "Send Code request" }).click();
    await expect(page.getByText("Done for this task.", { exact: true })).toBeVisible();
    const row = page.locator(".code-history-row").filter({ has: page.getByRole("button", { name: "First task", exact: true }) });
    await expect(row).toBeVisible();
    await expect(row.locator(".code-history-pr")).toHaveCount(0);

    await page.getByRole("button", { name: "Git and pull request", exact: true }).click();
    const panel = page.getByRole("dialog", { name: "Git", exact: true });
    // The task works on its own worktree branch, made from the feature commit.
    await expect(panel.getByText("1 commit(s) are not on the remote yet.")).toBeVisible();
    await panel.getByRole("checkbox", { name: "Also open a pull request" }).check();
    await panel.getByRole("textbox", { name: "Pull request title" }).fill("Fixture PR");
    await panel.getByRole("checkbox", { name: "Open as a draft" }).check();
    const [approval] = await Promise.all([app!.waitForEvent("window", { timeout: 15_000 }), panel.getByRole("button", { name: "Review and push…" }).click()]);
    await expect(approval.getByTestId("git-approval")).toContainText("Fixture PR");
    await approval.getByRole("button", { name: "Allow once", exact: true }).click().catch(() => undefined);
    await expect(panel.getByText(/Pull request created\./)).toBeVisible({ timeout: 30_000 });
    await panel.getByRole("button", { name: "Close", exact: true }).first().click();

    // The row gets a badge at once: a draft, checks running, its labels; the row's own name is unchanged.
    const draft = row.getByRole("button", { name: "Pull request #7 · Draft · Checks running · Labels: ci:hold · Open on GitHub", exact: true });
    await expect(draft).toBeVisible({ timeout: 20_000 });
    await expect(draft).toHaveAttribute("data-state", "draft");
    await expect(draft).toHaveAttribute("data-ci", "pending");
    await expect(draft).toHaveAttribute("title", "Pull request #7 · Draft · Checks running · Labels: ci:hold · Open on GitHub");
    await expect(row.getByRole("button", { name: "First task", exact: true })).toBeVisible();

    // GitHub changes; the window getting focus reads it again.
    await writeFile(join(profile, "gh-fixture.json"), view("MERGED", false, []));
    const merged = row.getByRole("button", { name: "Pull request #7 · Merged · Labels: ci:hold · Open on GitHub", exact: true });
    await expect.poll(async () => {
      await app!.evaluate(({ BrowserWindow }) => { for (const window of BrowserWindow.getAllWindows()) window.emit("focus"); });
      return merged.count();
    }, { timeout: 40_000, intervals: [2_000] }).toBe(1);
    await expect(merged).toHaveAttribute("data-state", "merged");
    // A click opens the pull request in Desktop's link viewer.
    await merged.click();
    const viewer = page.getByTestId("desktop-web-view");
    await expect(viewer).toHaveAttribute("data-kind", "link");
    await expect(viewer.getByLabel("Current address")).toContainText("github.com");
    await page.keyboard.press("Escape");
    await expect(viewer).toHaveCount(0);

    await app!.close();
    const resumed = await open();
    const savedRow = resumed.locator(".code-history-row").filter({ has: resumed.getByRole("button", { name: "First task", exact: true }) });
    await expect(savedRow.getByRole("button", { name: "Pull request #7 · Merged · Labels: ci:hold · Open on GitHub", exact: true })).toBeVisible();
  } finally {
    if (previousXdg === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = previousXdg;
    await app?.close();
    await gateway.stop();
    await rm(folder, { recursive: true, force: true, maxRetries: 5 });
  }
});
