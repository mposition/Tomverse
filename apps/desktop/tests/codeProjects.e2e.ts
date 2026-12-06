import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import test from "node:test";
import { expect, type ElectronApplication, type Page } from "@playwright/test";
import { DEFAULT_MODELS, FakeGateway, fixtureInitialWorkPlan, fixtureNeedsWorkPlan, TEST_KEY } from "../../tomverse-cli/tests/fakeGateway";
import { Journal } from "../../tomverse-cli/src/session.js";
import { codeHistoryScope } from "../src/host/history-scope";
import { bindProjectRoot } from "../src/host/project-root";
import { selectCodeMode } from "./code-project-fixture";
import { launchNativeFixture, removeNativeFixtureDirectory } from "./launch-native-fixture";

const git = (cwd: string, ...args: string[]) => execFileSync("git",
  ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false", ...args],
  { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], windowsHide: true }).trim();
const hasGit = (() => { try { return git(tmpdir(), "--version").startsWith("git version"); } catch { return false; } })();

async function workspace(prefix: string) {
  const directory = await realpath(await mkdtemp(join(tmpdir(), prefix)));
  const folders = { alpha: join(directory, "alpha"), beta: join(directory, "beta"), repo: join(directory, "repo"), parent: join(directory, "parent") };
  await Promise.all(Object.values(folders).map((folder) => mkdir(folder)));
  const profile = join(directory, "profile");
  await mkdir(profile);
  await writeFile(join(profile, "language.txt"), "en");
  if (hasGit) {
    git(folders.repo, "init", "-b", "main");
    await writeFile(join(folders.repo, "tracked.txt"), "x");
    git(folders.repo, "add", ".");
    git(folders.repo, "commit", "-m", "baseline");
  }
  return { directory, profile, ...folders };
}

const state = (page: Page) => page.evaluate(() => window.desktop.state());
const picker = (page: Page) => page.getByTestId("code-project-picker");
const sidebarProjectNames = (page: Page) => page.locator(".code-sidebar-project-title");
const rows = (page: Page) => page.locator('[data-testid^="environment-project-"]');

async function openPicker(page: Page) {
  await picker(page).click();
  await expect(page.getByTestId("code-project-popover")).toBeVisible();
}

test("Create project registers folders, the picker lists, searches and favourites them, and a new conversation runs in the chosen folder", {
  timeout: 150_000, skip: !hasGit && "needs git",
}, async () => {
  const w = await workspace("tomverse-code-projects-");
  const gateway = await new FakeGateway({ script: (body) => fixtureNeedsWorkPlan(body) ? fixtureInitialWorkPlan : { text: "Done in the chosen folder." } }).start();
  let app: ElectronApplication | undefined;
  try {
    const descriptor = join(w.directory, "fixture.json");
    await writeFile(descriptor, JSON.stringify({
      root: w.alpha, profile: w.profile, endpoint: gateway.base, key: TEST_KEY,
      projectFolders: [w.alpha, w.beta, w.repo], projectParent: w.parent, wslDistributions: ["Ubuntu", "Debian"],
    }));
    app = await launchNativeFixture(descriptor);
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "Code", exact: true }).click();

    // The start screen offers "Create project" from the history column, not "Open folder".
    await expect(page.getByRole("button", { name: /Open (local )?folder/i })).toHaveCount(0);
    await expect(picker(page)).toContainText("Choose a project");
    await page.getByTestId("create-project-sidebar").click();
    await page.getByTestId("project-existing-folder").click();
    await expect(picker(page)).toContainText("alpha");
    assert.equal((await state(page)).root, w.alpha);
    const project = (name: string) => page.getByRole("region", { name, exact: true });
    await expect(project("alpha")).toBeVisible();

    // The history column's button makes the next one; a folder that is already a project is only opened again.
    await page.locator(".open-folder").click();
    await expect(page.getByTestId("project-new-folder")).toBeVisible();
    await page.getByTestId("project-existing-folder").click();
    await expect(picker(page)).toContainText("beta");
    await page.locator(".open-folder").click();
    await page.getByTestId("project-existing-folder").click();
    await expect(picker(page)).toContainText("repo");
    await expect(project("alpha")).toBeVisible();
    await expect(project("beta")).toBeVisible();
    await expect(project("repo").getByRole("button", { name: "repo", exact: true })).toHaveAttribute("aria-current", "true");

    await openPicker(page);
    await expect(rows(page)).toHaveCount(3);
    await expect(page.getByRole("heading", { name: "Local" })).toBeVisible();
    await expect(page.getByTestId(/^environment-project-/).filter({ hasText: "repo" })).toHaveAttribute("aria-selected", "true");

    // Cloud is listed and switched off, with the reason, because this server does not offer it.
    const cloud = page.getByTestId("environment-cloud-auto");
    await expect(cloud).toHaveAttribute("aria-disabled", "true");
    await expect(cloud).toContainText("Cloud tasks are not offered for this account.");
    await expect(page.getByTestId("environment-cloud-default")).toHaveAttribute("aria-disabled", "true");

    // WSL lists the distributions on Windows only, switched off with the SSH hint.
    if (process.platform === "win32") {
      await expect(page.getByRole("heading", { name: "WSL" })).toBeVisible();
      const ubuntu = page.getByTestId("environment-wsl-Ubuntu");
      await expect(ubuntu).toHaveAttribute("aria-disabled", "true");
      await expect(ubuntu).toContainText("SSH remote (localhost)");
      await expect(page.getByTestId("environment-wsl-Debian")).toBeVisible();
    } else await expect(page.getByRole("heading", { name: "WSL" })).toHaveCount(0);

    // Marking a favourite keeps its place in the picker and sidebar.
    const star = (name: string) => page.getByRole("button", { name: `Add ${name} to favorites` });
    await star("beta").click();
    await expect(page.getByRole("button", { name: "Remove beta from favorites" })).toHaveAttribute("aria-pressed", "true");
    await expect(rows(page)).toContainText(["alpha", "beta", "repo"]);
    await expect(sidebarProjectNames(page)).toHaveText(["alpha", "beta", "repo"]);

    // Search filters by name, and typing from a row goes to the search box.
    const search = page.getByTestId("project-search");
    await search.fill("alp");
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText("alpha");
    await expect(page.getByTestId("environment-cloud-auto")).toHaveCount(0);
    await search.fill("zzz");
    await expect(page.getByText("Nothing matches.").first()).toBeVisible();
    await search.fill("");

    // The keyboard: type, arrow, Enter. Escape closes and keeps the open project.
    await search.fill("alp");
    await search.press("Enter");
    await expect(picker(page)).toContainText("alpha");
    assert.equal((await state(page)).root, w.alpha);
    await openPicker(page);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("code-project-popover")).toHaveCount(0);
    await expect(picker(page)).toBeFocused();

    // The project context menu exposes settings actions directly.
    await project("alpha").locator(".code-sidebar-project-header").click({ button: "right" });
    await expect(project("alpha").getByRole("button", { name: "Change folder", exact: true })).toBeVisible();
    await expect(project("alpha").getByRole("button", { name: "Default environment", exact: true })).toBeVisible();
    await expect(project("alpha").getByRole("button", { name: "Remove from list", exact: true })).toBeVisible();
    await project("alpha").getByRole("button", { name: "Rename", exact: true }).click();
    await page.getByTestId("project-settings-name").fill("Alpha app");
    await page.getByTestId("project-settings-done").click();
    await expect(picker(page)).toContainText("Alpha app");
    assert.equal((await state(page)).project, "alpha");
    // Default environment opens on its control, named once; Escape closes it.
    await project("Alpha app").locator(".code-sidebar-project-header").click({ button: "right" });
    await project("Alpha app").getByRole("button", { name: "Default environment", exact: true }).click();
    await expect(page.getByTestId("project-settings-location")).toBeFocused();
    await expect(page.getByTestId("project-settings").getByText("Default environment", { exact: true })).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("project-settings")).toHaveCount(0);
    // Remove from list asks first, with Cancel focused; Cancel keeps the project.
    await project("Alpha app").locator(".code-sidebar-project-header").click({ button: "right" });
    await project("Alpha app").getByRole("button", { name: "Remove from list", exact: true }).click();
    await expect(page.getByTestId("project-remove-confirm")).toBeVisible();
    await expect(page.getByTestId("project-remove-cancel")).toBeFocused();
    await page.getByTestId("project-remove-cancel").click();
    await expect(page.getByTestId("project-remove-confirm")).toHaveCount(0);
    await expect(sidebarProjectNames(page)).toHaveText(["Alpha app", "beta", "repo"]);

    // A new conversation starts in the chosen project, whichever one that is.
    await selectCodeMode(page, "ask");
    const send = async (text: string) => {
      await page.getByRole("textbox", { name: "Code request", exact: true }).fill(text);
      await page.getByRole("button", { name: "Send Code request", exact: true }).click();
      await expect(page.getByText("Done in the chosen folder.", { exact: true }).last()).toBeVisible({ timeout: 30_000 });
    };
    await send("Run in alpha");
    await expect(page.locator(".task-status")).toContainText("OpenAI · Fake Coder · Tomverse API");
    assert.equal((await state(page)).task?.root, w.alpha);
    const alphaTask = (await state(page)).task?.id;
    // The open conversation says which project it belongs to; choosing another starts a new one.
    await openPicker(page);
    await expect(page.getByText("Choosing another project starts a new conversation.")).toBeVisible();
    // Choosing the project that is open already leaves its conversation alone.
    const open = (await state(page)).task?.id;
    const editor = page.getByRole("textbox", { name: "Code request", exact: true });
    const betaPrompt = "Run in beta\nKeep the second line.";
    await editor.fill(betaPrompt);
    await page.getByTestId(/^environment-project-/).filter({ hasText: "Alpha app" }).click();
    await expect(page.getByTestId("code-project-popover")).toHaveCount(0);
    assert.equal((await state(page)).task?.id, open);
    await openPicker(page);
    await page.getByTestId(/^environment-project-/).filter({ hasText: "beta" }).click();
    await expect(picker(page)).toContainText("beta");
    assert.equal((await state(page)).task, null);
    for (const name of ["Alpha app", "beta"]) {
      await expect(editor).toHaveValue(betaPrompt);
      await openPicker(page);
      await page.getByTestId(/^environment-project-/).filter({ hasText: name }).click();
      await expect(picker(page)).toContainText(name);
    }
    await expect(editor).toHaveValue(betaPrompt);
    await page.getByRole("button", { name: "Send Code request", exact: true }).click();
    await expect.poll(async () => (await state(page)).task?.status).toBe("completed");
    await expect(editor).toHaveValue("");
    const betaTask = (await state(page)).task!.id;
    const notes = join(w.beta, "notes.txt");
    await writeFile(notes, "Beta project notes");
    await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }); }, notes);
    await page.getByLabel("Attach project files or folders").click();
    await page.getByRole("button", { name: "Attach files", exact: true }).click();
    await expect(page.getByRole("list", { name: "Project references", exact: true })).toContainText("notes.txt");
    await editor.fill("Continue in beta");
    await page.getByRole("button", { name: "Send follow-up instruction" }).click();
    await expect.poll(async () => (await state(page)).task?.entries.flatMap((entry) => entry.role === "user" ? [entry.text] : [])).toEqual([betaPrompt, "Continue in beta"]);
    await expect.poll(async () => (await state(page)).task?.status).toBe("completed");
    assert.equal((await state(page)).task?.id, betaTask);
    assert.equal((await state(page)).history.length, 1);
    assert.equal((await state(page)).task?.root, w.beta);
    await expect(page.locator(".entry--user").last()).toContainText("notes.txt");
    assert.match(JSON.stringify(gateway.completions.at(-1)!.body.messages), /notes\.txt/);
    const alpha = project("Alpha app");
    const beta = project("beta");
    const alphaDisclosure = alpha.getByRole("button", { name: "Tasks for Alpha app", exact: true });
    if (await alphaDisclosure.getAttribute("aria-expanded") !== "true") await alphaDisclosure.click();
    await expect(alpha.getByRole("button", { name: "Run in alpha", exact: true })).toBeVisible();
    const inactiveBetaTask = beta.getByRole("button", { name: /^Run in beta/ });
    await expect(inactiveBetaTask).toBeVisible();
    const beforePreview = await state(page);
    assert.equal(beforePreview.root, w.beta, "expanding a project only reads the preview");
    assert.equal(beforePreview.task?.root, w.beta);
    await alpha.getByRole("button", { name: "Run in alpha", exact: true }).click();
    await expect.poll(async () => (await state(page)).task?.id).toBe(alphaTask);
    await expect(picker(page)).toContainText("Alpha app");
    await expect(sidebarProjectNames(page)).toHaveText(["Alpha app", "beta", "repo"]);
    await expect(inactiveBetaTask).toBeVisible();
    await expect(alpha.getByRole("button", { name: "Run in beta", exact: true })).toHaveCount(0);
    const calls = gateway.completions.map((completion) => JSON.stringify(completion.body.messages));
    assert.ok(calls.some((call) => call.includes("Run in alpha")) && calls.some((call) => call.includes("Run in beta")));

    await inactiveBetaTask.click();
    await expect.poll(async () => (await state(page)).task?.id).toBe(betaTask);
    await expect(sidebarProjectNames(page)).toHaveText(["Alpha app", "beta", "repo"]);
    await expect(page.locator(".entry--user").last()).toContainText("notes.txt");
    await expect(page.locator(".entry--user").last()).not.toContainText("workspace-relative path identifiers");

    // Worktree: on for a Git project (the first time), off and explained for a folder that is not one.
    await openPicker(page);
    await page.getByTestId(/^environment-project-/).filter({ hasText: "repo" }).click();
    await expect(picker(page)).toContainText("repo");
    await selectCodeMode(page, "agent");
    const box = page.getByTestId("worktree-checkbox");
    await expect(box).toBeChecked();
    await expect(box).toBeEnabled();
    await box.uncheck();
    await openPicker(page);
    await page.getByTestId(/^environment-project-/).filter({ hasText: "Alpha app" }).click();
    await expect(picker(page)).toContainText("Alpha app");
    // Alpha app was last used in Read only, and a project starts with the mode it last had.
    await expect(page.getByTestId("permission-picker")).toHaveAttribute("data-mode", "read_only");
    await selectCodeMode(page, "agent");
    await expect(page.getByTestId("worktree-checkbox")).toBeDisabled();
    await expect(page.getByTestId("worktree-checkbox")).not.toBeChecked();
    await expect(page.getByTestId("worktree-toggle").locator("label")).toHaveAttribute("title", /needs a Git repository/);
    await openPicker(page);
    await page.getByTestId(/^environment-project-/).filter({ hasText: "repo" }).click();
    await expect(box).not.toBeChecked();
    await expect(box).toBeEnabled();
    await selectCodeMode(page, "ask");
    await expect(box).toBeDisabled();
    await expect(page.getByTestId("worktree-toggle").locator("label")).toHaveAttribute("title", /Read only does not change files/);

    // Removing a project removes the entry and nothing else.
    await selectCodeMode(page, "agent");
    await openPicker(page);
    await page.getByTestId(`project-settings-${(await state(page)).codeProjects!.items.find((item) => item.name === "beta")!.id}`).click();
    await page.getByTestId("project-remove").click();
    await expect(page.getByTestId("project-remove-confirm")).toContainText("The folder and its files are not deleted.");
    await page.getByTestId("project-remove-accept").click();
    await expect(page.getByTestId("project-settings")).toHaveCount(0);
    await expect(rows(page)).toHaveCount(2);
    assert.equal(existsSync(w.beta), true);
    await page.keyboard.press("Escape");

    // The register is kept per account on this computer: after a restart the projects and their order are back.
    await app.close();
    app = await launchNativeFixture(descriptor);
    const again = await app.firstWindow();
    await again.getByRole("button", { name: "Code", exact: true }).click();
    await openPicker(again);
    await expect(sidebarProjectNames(again)).toHaveText(["Alpha app", "repo"]);
    await expect(rows(again)).toContainText(["Alpha app", "repo"]);
    await expect(again.getByRole("region", { name: "Alpha app", exact: true })).toBeVisible();
    await expect(again.getByRole("region", { name: "repo", exact: true })).toBeVisible();
    await expect(again.getByRole("region", { name: "beta", exact: true })).toHaveCount(0);
    await expect(rows(again)).toHaveCount(2);
    await expect(again.getByTestId("environment-project-" + (await state(again)).codeProjects!.items.find((item) => item.name === "Alpha app")!.id)).toBeVisible();
  } finally {
    await app?.close().catch(() => undefined);
    await gateway.stop();
    await removeNativeFixtureDirectory(w.directory);
  }
});

test("New task keeps an API worker running while another project answers and stays in its own conversation", { timeout: 90_000 }, async () => {
  const w = await workspace("tomverse-api-background-");
  let finishAlpha!: () => void;
  let finishBeta!: () => void;
  const first = new Promise<void>((done) => { finishAlpha = done; });
  const second = new Promise<void>((done) => { finishBeta = done; });
  const gateway = await new FakeGateway({ async script(body) {
    if (JSON.stringify(body.messages).includes("Hold alpha")) { await first; return { text: "Alpha finished" }; }
    await second;
    return { text: "Beta finished" };
  } }).start();
  let app: ElectronApplication | undefined;
  try {
    const descriptor = join(w.directory, "fixture.json");
    await writeFile(descriptor, JSON.stringify({ root: w.alpha, profile: w.profile, endpoint: gateway.base, key: TEST_KEY,
      projectFolders: [w.alpha, w.beta] }));
    app = await launchNativeFixture(descriptor);
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "Code", exact: true }).click();
    const editor = page.getByRole("textbox", { name: "Code request", exact: true });
    const addProject = async () => {
      await page.locator(".open-folder").click();
      await page.getByTestId("project-existing-folder").click();
    };
    await addProject();
    await selectCodeMode(page, "ask");
    await editor.fill("Hold alpha");
    await page.getByRole("button", { name: "Send Code request" }).click();
    await expect.poll(() => gateway.completions.length).toBe(1);
    const alpha = (await state(page)).task!.id;
    await page.getByRole("button", { name: "New task", exact: true }).click();
    await expect.poll(async () => (await state(page)).task).toBeNull();
    await addProject();
    await expect(picker(page)).toContainText("beta");
    await selectCodeMode(page, "ask");
    await editor.fill("Hold beta");
    await page.getByRole("button", { name: "Send Code request" }).click();
    await expect.poll(() => gateway.completions.length).toBe(2);
    const runs = (await state(page)).parallel!.rows.filter(({ state }) => state === "running");
    assert.equal(runs.length, 2);
    assert.deepEqual(new Set(runs.map(({ folder }) => folder)), new Set([w.alpha, w.beta]));
    const beta = (await state(page)).task!.id;
    assert.notEqual(alpha, beta);
    const alphaProject = page.getByRole("region", { name: "alpha", exact: true });
    const alphaRow = alphaProject.locator(".code-history-title").filter({ hasText: "Hold alpha" });
    const betaRow = page.getByRole("region", { name: "beta", exact: true }).locator(".code-history-title").filter({ hasText: "Hold beta" });
    // Wait for the inactive project's saved history as well as its running row.
    await expect.poll(async () => (await page.evaluate((id) => window.desktop.codeProjectHistory(id), (await state(page)).codeProjects!.items[0]!.id))?.some((row) => row.id === alpha)).toBe(true);
    await expect(alphaRow).toHaveCount(1);
    await expect(alphaRow.locator(".code-running-spinner")).toBeVisible();
    await alphaRow.click();
    await expect.poll(async () => (await state(page)).task?.id).toBe(alpha);
    await expect(betaRow).toHaveCount(1);
    await betaRow.click();
    await expect.poll(async () => (await state(page)).task?.id).toBe(beta);
    await expect(alphaRow).toHaveCount(1);
    const layout = await alphaProject.evaluate((group) => {
      const folder = group.querySelector(".code-sidebar-project-title span")!;
      const icon = group.querySelector(".code-sidebar-project-title svg")!;
      const task = group.querySelector(".code-history-title span")!;
      // Tasks start just past the folder icon (not the project name) so the title keeps most of the sidebar width.
      return { indent: task.getBoundingClientRect().left - icon.getBoundingClientRect().left,
        folderWeight: Number(getComputedStyle(folder).fontWeight), taskWeight: Number(getComputedStyle(task).fontWeight) };
    });
    assert.ok(layout.indent >= 12 && layout.folderWeight > layout.taskWeight, JSON.stringify(layout));
    finishAlpha();
    await expect.poll(async () => (await state(page)).parallel!.rows.find((row) => row.taskId === alpha)?.outcome).toBe("completed");
    assert.equal((await state(page)).task?.id, beta);
    await expect(alphaRow).toHaveCount(1);
    await expect(alphaRow.locator(".code-running-spinner")).toHaveCount(0);
    assert.equal((await state(page)).busy, true);
    finishBeta();
    await expect(page.getByText("Beta finished", { exact: true }).first()).toBeVisible();
    await expect(page.locator(".thread")).not.toContainText("Alpha finished");
  } finally {
    finishAlpha();
    finishBeta();
    await app?.close().catch(() => undefined);
    await gateway.stop();
    await removeNativeFixtureDirectory(w.directory);
  }
});

test("read-only task lists update through real reads, survive reopening and keep Markdown progress compact", { timeout: 60_000 }, async () => {
  const w = await workspace("tomverse-code-message-spacing-");
  await writeFile(join(w.alpha, "marker.txt"), "Fixture file");
  let finish!: () => void;
  const release = new Promise<void>(resolve => { finish = resolve; });
  const list = (first: string, second: string) => ["```tomverse-tasks", `[${first}] Read the marker`, `[${second}] Verify the change`, "```"].join("\n");
  const gateway = await new FakeGateway({ async script(body, index) {
    assert.match(JSON.stringify(body.messages), /tomverse-tasks/);
    if (!index) return { text: list("~", " ") + "\nChecking the folder.", toolCalls: [{ name: "read_file", args: { path: "marker.txt" } }] };
    await release;
    return { text: list("x", "~") + "\nFound the folder.\n\nReady to continue." };
  } }).start();
  let app: ElectronApplication | undefined;
  try {
    const descriptor = join(w.directory, "fixture.json");
    await writeFile(descriptor, JSON.stringify({ root: w.alpha, profile: w.profile, endpoint: gateway.base, key: TEST_KEY }));
    app = await launchNativeFixture(descriptor);
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "Code", exact: true }).click();
    await page.locator(".open-folder").click();
    await page.getByTestId("project-existing-folder").click();
    await selectCodeMode(page, "ask");
    await page.getByRole("textbox", { name: "Code request", exact: true }).fill("Inspect the folder");
    await page.getByRole("button", { name: "Send Code request" }).click();
    const checklist = page.locator(".reported-task-list");
    await expect(checklist).toContainText("0/2 complete");
    await expect(checklist.getByText("Running", { exact: true })).toBeVisible();
    finish();
    await expect.poll(async () => (await state(page)).task?.status).toBe("completed");
    const id = (await state(page)).task!.id!;
    await page.evaluate(async (id) => { await window.desktop.newTask(); await window.desktop.openHistory(id); }, id);
    const lines = page.locator(".code-thread .entry--assistant p");
    await expect(lines).toHaveText(["Checking the folder.", "Found the folder.", "Ready to continue."]);
    await expect(checklist).toHaveCount(1);
    await expect(checklist).toContainText("1/2 complete");
    await expect(checklist).toContainText("In progress when the run ended");
    await expect(page.locator(".task-status")).toContainText("Run ended");
    await expect(page.locator(".code-thread")).not.toContainText("tomverse-tasks");
    await page.locator(".code-read-evidence summary").click();
    await expect(page.locator(".code-read-evidence code")).toHaveText(["marker.txt"]);
    assert.equal(gateway.completions.length, 2);
    const gaps = await lines.evaluateAll((elements) => elements.slice(1).map((el, i) => el.getBoundingClientRect().top - elements[i]!.getBoundingClientRect().bottom));
    assert.ok(gaps.every((gap) => gap >= 0 && gap <= 5), JSON.stringify(gaps));
    const turnGap = await page.locator(".code-thread").evaluate((thread) =>
      thread.querySelector(".entry--assistant")!.getBoundingClientRect().top - thread.querySelector(".entry--user")!.getBoundingClientRect().bottom);
    assert.ok(turnGap >= 12);
  } finally {
    finish();
    await app?.close().catch(() => undefined);
    await gateway.stop();
    await removeNativeFixtureDirectory(w.directory);
  }
});

test("a refunded upstream failure can continue in the same saved conversation after restart", { timeout: 90_000 }, async () => {
  const w = await workspace("tomverse-refunded-follow-up-");
  const gateway = await new FakeGateway({ models: DEFAULT_MODELS.map((m) => ({ ...m, tomverse: { ...m.tomverse, context_window_tokens: 200_000 } })),
    beforeStatus: () => {
      if (holdReceipt) for (const receipt of gateway.receipts.values()) Object.assign(receipt, { status: "held", chargedCredits: null, heldCredits: 1 });
    },
    script: (_body, index) => index < 2
    ? { fault: "refunded_stream" } : { text: index === 2 ? "Resumed on another model" : "Continued after failure" } }).start();
  let holdReceipt = true;
  let app: ElectronApplication | undefined;
  try {
    const descriptor = join(w.directory, "fixture.json");
    await writeFile(descriptor, JSON.stringify({ root: w.alpha, profile: w.profile, endpoint: gateway.base, key: TEST_KEY }));
    app = await launchNativeFixture(descriptor);
    let page = await app.firstWindow();
    await page.getByRole("button", { name: "Code", exact: true }).click();
    await page.locator(".open-folder").click();
    await page.getByTestId("project-existing-folder").click();
    await selectCodeMode(page, "ask");
    await page.getByRole("textbox", { name: "Code request", exact: true }).fill("Investigate this project");
    await page.getByRole("button", { name: "Send Code request" }).click();
    const unknownCard = page.getByTestId("code-recovery");
    await expect.poll(async () => (await state(page)).busy).toBe(false);
    await expect(unknownCard.getByRole("button", { name: "Check execution results" })).toBeEnabled({ timeout: 25_000 });
    assert.equal(await unknownCard.getByRole("button", { name: "Continue with the same model" }).count(), 0);
    holdReceipt = false;
    for (const receipt of gateway.receipts.values()) Object.assign(receipt, { status: "refunded", chargedCredits: 0, heldCredits: 0 });
    await unknownCard.getByRole("button", { name: "Check execution results" }).click();
    await expect(unknownCard.getByText("Provider request failed", { exact: true })).toBeVisible();
    assert.equal(gateway.completions.length, 1);
    await unknownCard.getByText("Details", { exact: true }).click();
    await expect(page.getByText("upstream_error", { exact: true })).toBeVisible();
    const id = (await state(page)).task!.id;
    await app.close();
    app = await launchNativeFixture(descriptor);
    page = await app.firstWindow();
    await page.getByRole("button", { name: "Code", exact: true }).click();
    await openPicker(page);
    await page.getByTestId(/^environment-project-/).filter({ hasText: "alpha" }).click();
    await page.getByRole("button", { name: "Investigate this project", exact: true }).click();
    await expect(page.getByTestId("code-recovery").getByText("Provider request failed", { exact: true })).toBeVisible();
    assert.equal(gateway.completions.length, 1);
    const card = page.getByTestId("code-recovery");
    assert.equal(await page.evaluate((id) => window.desktop.recoverCode({ id: id!, seq: 99, model: "fake-small" }), id).then((r) => r.accepted), undefined);
    await card.getByRole("button", { name: "Continue with the same model" }).click();
    await expect(card.getByText(/Request #2 failed/)).toBeVisible();
    assert.equal(gateway.completions[1]!.body.model, "fake-coder");
    await card.getByRole("button", { name: "Continue with another model" }).click();
    await card.getByRole("combobox").selectOption("fake-small");
    assert.equal(gateway.completions.length, 2);
    await card.getByRole("button", { name: "Continue with Fake Small" }).click();
    await expect(page.getByText("Resumed on another model", { exact: true }).first()).toBeVisible({ timeout: 20_000 });
    await expect.poll(async () => (await state(page)).busy).toBe(false);
    assert.equal(gateway.completions[2]!.body.model, "fake-small");
    assert.equal((await state(page)).task?.id, id);
    await page.getByRole("textbox", { name: "Code request", exact: true }).fill("Explain what happened");
    await page.getByRole("button", { name: "Send follow-up instruction" }).click();
    await expect(page.getByText("Continued after failure", { exact: true }).first()).toBeVisible();
    await expect.poll(async () => (await state(page)).task?.status).toBe("completed");
    assert.equal((await state(page)).task?.id, id);
    assert.equal((await state(page)).history.length, 1);
    assert.equal(gateway.completions.length, 4);
    assert.equal(gateway.completions[3]!.body.model, "fake-small");
    assert.match(JSON.stringify(gateway.completions[3]!.body.messages), /Investigate this project/);
  } finally {
    await app?.close().catch(() => undefined);
    await gateway.stop();
    await removeNativeFixtureDirectory(w.directory);
  }
});

test("a new folder is made inside the chosen parent with git init, and an earlier folder of this account's history becomes a project once", {
  timeout: 120_000, skip: !hasGit && "needs git",
}, async () => {
  const w = await workspace("tomverse-code-projects-new-");
  const gateway = await new FakeGateway({ script: () => ({ text: "ok" }) }).start();
  let app: ElectronApplication | undefined;
  try {
    // A folder this account opened before projects existed: its history sits in the account's namespace for that folder.
    const connection = { endpoint: gateway.base, key: TEST_KEY };
    const scope = codeHistoryScope(w.profile, null, bindProjectRoot(w.beta), connection);
    Journal.create(scope.home, {
      workspace: { root: w.beta }, endpointOrigin: new URL(gateway.base).origin, keyPrefix: TEST_KEY.slice(0, 12), readOnly: true,
      model: { requested: "m", pinned: "m", pinnedFrom: "user", contextWindowTokens: 1000, maxOutputTokens: 100 },
      limits: { maxRequests: 5, timeoutMs: 60_000, commandTimeoutMs: 60_000 },
    });
    const descriptor = join(w.directory, "fixture.json");
    await writeFile(descriptor, JSON.stringify({ root: w.alpha, profile: w.profile, endpoint: gateway.base, key: TEST_KEY, projectParent: w.parent }));
    app = await launchNativeFixture(descriptor);
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "Code", exact: true }).click();
    await expect.poll(async () => (await state(page)).codeProjects?.items.map((item) => item.folder)).toEqual([w.beta]);

    await page.getByTestId("create-project-sidebar").click();
    await page.getByTestId("project-new-folder").click();
    await expect(page.getByTestId("project-new-form")).toContainText("You pick the parent folder next.");
    await page.getByTestId("project-new-name").fill("a/b");
    await page.getByTestId("project-new-submit").click();
    await expect(page.getByTestId("project-message")).toContainText("plain folder name");
    assert.equal(existsSync(join(w.parent, "a")), false);
    await page.getByTestId("project-new-name").fill("fresh app");
    await expect(page.getByTestId("project-new-git")).toBeChecked();
    await page.getByTestId("project-new-submit").click();
    await expect(picker(page)).toContainText("fresh app");
    assert.equal((await state(page)).root, join(w.parent, "fresh app"));
    assert.equal(existsSync(join(w.parent, "fresh app", ".git")), true);
    assert.equal(git(join(w.parent, "fresh app"), "rev-parse", "--is-inside-work-tree"), "true");

    // The same name again, and no git init when it is turned off.
    await page.locator(".open-folder").click();
    await page.getByTestId("project-new-folder").click();
    await page.getByTestId("project-new-name").fill("fresh app");
    await page.getByTestId("project-new-submit").click();
    await expect(page.getByTestId("project-message")).toContainText("already exists");
    await page.getByTestId("project-new-name").fill("plain");
    await page.getByTestId("project-new-git").uncheck();
    await page.getByTestId("project-new-submit").click();
    await expect(picker(page)).toContainText("plain");
    assert.equal(existsSync(join(w.parent, "plain", ".git")), false);
    await expect(page.getByTestId("worktree-checkbox")).toBeDisabled();

    // The list: the moved folder, and the two new ones. A project removed from the list stays out after a restart.
    await openPicker(page);
    await expect(rows(page)).toHaveCount(3);
    const betaId = (await state(page)).codeProjects!.items.find((item) => item.folder === w.beta)!.id;
    await page.getByTestId(`project-settings-${betaId}`).click();
    await page.getByTestId("project-remove").click();
    await page.getByTestId("project-remove-accept").click();
    await expect(rows(page)).toHaveCount(2);
    await app.close();
    app = await launchNativeFixture(descriptor);
    const again = await app.firstWindow();
    await again.getByRole("button", { name: "Code", exact: true }).click();
    await expect.poll(async () => (await state(again)).codeProjects?.items.map((item) => basename(item.folder)).sort()).toEqual(["fresh app", "plain"]);
    assert.match(await readFile(join(w.profile, "language.txt"), "utf8"), /en/);
  } finally {
    await app?.close().catch(() => undefined);
    await gateway.stop();
    await removeNativeFixtureDirectory(w.directory);
  }
});
