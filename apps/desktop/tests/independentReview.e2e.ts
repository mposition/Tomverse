import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { expect } from "@playwright/test";
import { FakeGateway, fixtureInitialWorkPlan, fixtureNeedsWorkPlan, fixtureOperationResults, TEST_KEY } from "../../tomverse-cli/tests/fakeGateway";
import { PermissionRuleStore } from "../../tomverse-cli/src/permission-rules";
import { chooseCodeModel } from "./code-model-picker";
import { openCodeProject } from "./code-project-fixture";
import { decideNativePatch, launchNativeFixture, removeNativeFixtureDirectory } from "./launch-native-fixture";

const git = (cwd: string, ...args: string[]) => execFileSync("git",
  ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false", ...args],
  { cwd, stdio: "pipe", windowsHide: true });
const gitAvailable = (() => {
  try { return git(tmpdir(), "--version").toString().startsWith("git version"); } catch { return false; }
})();

test("Desktop reviews a completed change with another API provider and waits for a retry choice", { timeout: 90_000, skip: !gitAvailable }, async (t) => {
  const folder = await realpath(await mkdtemp(join(tmpdir(), "tomverse-desktop-independent-review-")));
  t.after(() => removeNativeFixtureDirectory(folder));
  const root = join(folder, "project");
  const profile = join(folder, "profile");
  const home = join(folder, "tomverse-home");
  await Promise.all([mkdir(join(root, ".tomverse"), { recursive: true }), mkdir(profile), mkdir(home)]);
  await writeFile(join(root, ".tomverse", "permissions.json"),
    JSON.stringify({ version: 1, rules: [{ effect: "allow", tool: "run_command", pattern: "node fixture.test.mjs" }] }));
  const previousHome = process.env.TOMVERSE_HOME;
  process.env.TOMVERSE_HOME = home;
  t.after(() => { if (previousHome === undefined) delete process.env.TOMVERSE_HOME; else process.env.TOMVERSE_HOME = previousHome; });
  new PermissionRuleStore({ root, env: { TOMVERSE_HOME: home } }).trustProject();
  git(root, "init", "-b", "main");
  await writeFile(join(root, "fixture.test.mjs"), 'import { readFileSync } from "node:fs"; if (readFileSync("change.txt", "utf8") !== "edited content") process.exitCode = 1;');
  git(root, "add", ".");
  git(root, "commit", "-m", "Fixture");
  let reviewCalls = 0;
  const gateway = await new FakeGateway({
    script(body) {
      if (body.model === "fake-small" && JSON.stringify(body.messages).includes("independent code reviewer")) {
        reviewCalls++;
        return { text: reviewCalls === 1 ? "Unable to produce structured findings."
          : JSON.stringify({ summary: "The reviewer checked the final diff.", findings: [{ file: "change.txt", line: 1,
            severity: "low", description: "Clarify what the fixture output means." }] }) };
      }
      if (fixtureNeedsWorkPlan(body)) return fixtureInitialWorkPlan;
      const operations = fixtureOperationResults(body);
      if (!operations.length) return { toolCalls: [{ name: "apply_patch", args: { edits: [{ path: "change.txt", action: "create", content: "edited content" }] } }] };
      if (operations.length === 1) return { toolCalls: [{ name: "run_command", args: { argv: ["node", "fixture.test.mjs"] } }] };
      return { text: "The implementation and test are complete." };
    },
  }).start();
  t.after(() => gateway.stop());
  const descriptor = join(folder, "fixture.json");
  await writeFile(descriptor, JSON.stringify({ root, profile, endpoint: gateway.base, key: TEST_KEY }));
  await writeFile(join(profile, "language.txt"), "en");
  const desktop = await launchNativeFixture(descriptor);
  try {
    await desktop.evaluate(({ dialog }) => {
      dialog.showMessageBox = (async () => ({ response: 1, checkboxChecked: false })) as unknown as typeof dialog.showMessageBox;
    });
    const page = await desktop.firstWindow();
    const rail = page.getByRole("navigation", { name: "Workspaces" });
    await rail.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("button", { name: "Execution and limits", exact: true }).click();
    const setting = page.getByRole("combobox", { name: "Review completed Code tasks" });
    await expect(setting).toHaveValue("off");
    await setting.selectOption("api");
    await rail.getByRole("button", { name: "Code", exact: true }).click();
    await openCodeProject(page);
    await chooseCodeModel(page, { model: "fake-coder" });
    const editor = page.getByRole("textbox", { name: "Code request" });
    await editor.fill("Make the fixture edit and test it. PRIVATE_AUTHOR_PROMPT");
    const firstApproval = desktop.waitForEvent("window", { timeout: 15_000 });
    await page.getByRole("button", { name: "Send Code request" }).click();
    await decideNativePatch(await firstApproval);
    const panel = page.getByRole("region", { name: "Independent code review" });
    await expect.poll(() => reviewCalls).toBe(1);
    await expect(panel).toHaveCount(1);
    await expect(panel).toContainText("Desktop could not read", { timeout: 20_000 });
    assert.equal(reviewCalls, 1);
    const reviewer = gateway.completions.find(({ body }) => body.model === "fake-small");
    assert.ok(reviewer);
    assert.match(JSON.stringify(reviewer.body.messages), /change\.txt/);
    assert.doesNotMatch(JSON.stringify(reviewer.body.messages), /PRIVATE_AUTHOR_PROMPT/);
    await expect(panel.getByRole("button", { name: "Don't retry" })).toBeVisible();
    await panel.getByRole("button", { name: "Retry review" }).click();
    await expect(panel).toContainText("The reviewer checked the final diff.");
    await expect(panel).toContainText("change.txt:1");
    await expect(panel).toContainText("Fake Small");
    assert.equal(reviewCalls, 2);
  } finally { await desktop.close(); }
});
