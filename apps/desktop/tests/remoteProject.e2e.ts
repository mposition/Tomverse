import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { _electron as electron, expect, type ElectronApplication, type Locator } from "@playwright/test";
import { FakeGateway, fixtureInitialWorkPlan, fixtureNeedsWorkPlan, fixtureOperationResults, TEST_KEY } from "../../tomverse-cli/tests/fakeGateway.js";
import { remotePath } from "../../tomverse-cli/tests/remote-fixture.js";
import { openCodeProject } from "./code-project-fixture";

const executablePath: string = createRequire(import.meta.url)("electron");
const desktop = resolve(fileURLToPath(new URL("../", import.meta.url)));
const fakeSsh = fileURLToPath(new URL("../../tomverse-cli/tests/fake-ssh.mjs", import.meta.url));

async function press(app: ElectronApplication, approval: Locator, name: string) {
  const [decision] = await Promise.all([
    app.waitForEvent("window", { timeout: 20_000 }),
    approval.getByRole("button", { name: "Review Code action", exact: true }).click(),
  ]);
  const button = decision.getByRole("button", { name, exact: true });
  await expect(button).toBeEnabled();
  try { await button.click(); }
  catch (error) { if (!decision.isClosed()) throw error; }
}

test("a remote project over SSH: off until switched on, a connection test names what is wrong, the task reads and edits the other machine after an approval that names it, and what a local folder needs is not offered", { timeout: 180_000 }, async () => {
  const temp = await mkdtemp(join(tmpdir(), "tomverse-desktop-remote-"));
  const root = join(temp, "local-project");
  const profile = join(temp, "profile");
  const machine = join(temp, "the-other-machine", "app");
  const descriptor = join(temp, "fixture.json");
  const control = join(temp, "control.json");
  const log = join(temp, "ssh-log.jsonl");
  await Promise.all([mkdir(root), mkdir(profile), mkdir(join(machine, "src"), { recursive: true })]);
  await writeFile(join(profile, "language.txt"), "en");
  await writeFile(join(machine, "src", "app.ts"), "export const greeting = \"hello\";\n");
  await writeFile(join(machine, "AGENTS.md"), "Remote project rules.\n");
  await writeFile(control, "{}");
  await writeFile(log, "");
  await writeFile(join(root, "local-only.txt"), "this folder is on this computer\n");
  const remoteFolder = remotePath(machine);
  const gateway = await new FakeGateway({
    script(body) {
      if (fixtureNeedsWorkPlan(body)) return fixtureInitialWorkPlan;
      const results = fixtureOperationResults(body).length;
      if (results === 0) return { toolCalls: [{ name: "read_file", args: { path: "src/app.ts" } }] };
      if (results === 1) return { toolCalls: [{ name: "apply_patch", args: { edits: [{ path: "src/app.ts", action: "update", replacements: [{ old: "hello", new: "hello from afar" }] }], explanation: "Change the greeting" } }] };
      if (results === 2) return { toolCalls: [{ name: "run_command", args: { argv: ["sh", "-c", "cat src/app.ts"] } }] };
      return { text: "The greeting now says hello from afar." };
    },
  }).start();
  await writeFile(descriptor, JSON.stringify({
    root, profile, endpoint: gateway.base, key: TEST_KEY,
    sshFixture: { file: process.execPath, args: [fakeSsh, `--fake-control=${control}`, `--fake-log=${log}`] },
  }));
  const app = await electron.launch({ executablePath, args: [desktop, "--desktop-fixture", descriptor], timeout: 25_000 });
  try {
    const page = await app.firstWindow();

    // Off by default: the start screen offers nothing remote.
    await expect(page.getByTestId("remote-picker-button")).toHaveCount(0);
    await page.getByRole("button", { name: "Desktop settings" }).click();
    await page.getByRole("button", { name: "Execution and limits", exact: true }).click();
    const section = page.getByTestId("remote-project");
    await expect(section.getByRole("heading", { name: "Remote project (SSH)" })).toBeVisible();
    await expect(section.getByText("never asks for or stores a password, a passphrase or a key", { exact: false })).toBeVisible();
    await expect(section.getByTestId("remote-switch")).not.toBeChecked();
    await expect(section.getByTestId("remote-destination")).toHaveCount(0);
    // The main process refuses what the switch has not allowed, whatever a window sends.
    const refused = await page.evaluate(() => window.desktop.remoteProject({ action: "test", target: { destination: "devbox", folder: "/srv/app" } }));
    assert.equal(refused.result?.ok, false);
    assert.equal((await readFile(log, "utf8")).trim(), "", "no ssh was started while the switch was off");

    await section.getByTestId("remote-switch").check();
    await expect(section.getByTestId("remote-destination")).toBeVisible();

    // The connection test says what is wrong, in words that say what to do, without asking for a password.
    await section.getByTestId("remote-folder").fill(remoteFolder);
    await section.getByTestId("remote-destination").fill("badauth");
    await section.getByTestId("remote-test").click();
    const result = section.getByTestId("remote-result");
    await expect(result).toHaveAttribute("data-failure", "auth");
    await expect(result).toContainText("The app never asks for them");
    await section.getByTestId("remote-destination").fill("newhost");
    await section.getByTestId("remote-test").click();
    await expect(result).toHaveAttribute("data-failure", "host-key");
    await expect(result).toContainText("never accepts an unknown host");
    await section.getByTestId("remote-destination").fill("nohost");
    await section.getByTestId("remote-test").click();
    await expect(result).toHaveAttribute("data-failure", "name-not-found");
    await section.getByTestId("remote-destination").fill("devbox");
    await section.getByTestId("remote-folder").fill(`${remoteFolder}/missing`);
    await section.getByTestId("remote-test").click();
    await expect(result).toHaveAttribute("data-failure", "folder-missing");
    await section.getByTestId("remote-folder").fill("not/absolute");
    await section.getByTestId("remote-test").click();
    await expect(result).toHaveAttribute("data-failure", "invalid-target");
    await section.getByTestId("remote-destination").fill("-oProxyCommand=calc");
    await section.getByTestId("remote-folder").fill(remoteFolder);
    await section.getByTestId("remote-test").click();
    await expect(result).toHaveAttribute("data-failure", "invalid-target");
    // Nothing that looks like an option ever reached ssh.
    for (const line of (await readFile(log, "utf8")).split("\n").filter(Boolean)) assert.doesNotMatch(JSON.parse(line).destination, /^-/);
    await section.getByTestId("remote-destination").fill("devbox");
    await section.getByTestId("remote-test").click();
    await expect(result).toHaveAttribute("data-ok", "true");

    // The command sandbox is on for this computer: a remote project says its commands are outside it.
    await page.evaluate(() => window.desktop.codeSandbox({ action: "set-mode", mode: "workspace-write" }));
    await page.getByRole("button", { name: "Close", exact: true }).first().click();

    // Open it from the start screen.
    await page.getByTestId("remote-picker-button").click();
    const picker = page.locator(".remote-picker");
    await picker.getByTestId("remote-destination").fill("devbox");
    await picker.getByTestId("remote-folder").fill(remoteFolder);
    await picker.getByTestId("remote-open").click();
    const status = page.getByTestId("remote-status");
    await expect(status).toBeVisible();
    await expect(status.getByTestId("remote-state")).toHaveText("Connected");
    await expect(status).toContainText("devbox");
    await expect(status.getByTestId("remote-sandbox-note")).toContainText("outside it");
    await expect(status.getByTestId("remote-hidden-panels")).toBeVisible();
    // What needs a folder of this computer is not offered.
    const opened = await page.evaluate(() => window.desktop.state());
    assert.equal(opened.remote?.label, "devbox");
    assert.equal(opened.codeTerminal?.available, false);
    await expect(page.locator(".code-attach-menu")).toHaveCount(0);

    // The task works on the other machine.
    await page.getByRole("textbox", { name: "Code request" }).fill("Change the greeting");
    await page.getByRole("button", { name: "Send Code request" }).click();
    const delegation = page.getByRole("region", { name: "Delegate access", exact: true });
    await expect(delegation.getByRole("textbox", { name: "SSH account" })).toBeVisible();
    assert.equal(gateway.completions.length, 0, "opening a remote project does not delegate access for a task");
    await delegation.getByRole("textbox", { name: "SSH account" }).fill("builder");
    await delegation.getByRole("checkbox", { name: "Allow file changes with per-action approval" }).check();
    await delegation.getByRole("checkbox", { name: "Allow commands with per-action approval" }).check();
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false });
    });
    const grant = delegation.getByRole("button", { name: "Grant access", exact: true });
    await grant.click();
    await expect(grant).toBeEnabled();
    assert.deepEqual((await page.evaluate(() => window.desktop.state())).delegations, []);
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false });
    });
    await grant.click();
    await expect(delegation.getByText(/builder@devbox/)).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Code request" })).toHaveValue("Change the greeting");
    await page.getByRole("button", { name: "Send Code request" }).click();
    const approval = page.getByTestId("inline-approval");
    await expect(approval.getByTestId("approval-remote")).toBeVisible();
    await expect(approval.getByTestId("approval-remote-target")).toHaveText("builder@devbox");
    await expect(approval.getByText("outside the command sandbox", { exact: false })).toBeVisible();
    await expect(approval.getByText("hello from afar", { exact: false }).first()).toBeVisible();
    assert.equal(await readFile(join(machine, "src", "app.ts"), "utf8"), "export const greeting = \"hello\";\n", "nothing is written before the approval");
    await press(app, approval, "Allow once");
    const command = approval;
    await expect(command.getByTestId("approval-remote-target")).toHaveText("builder@devbox");
    await expect(command.getByText("cat src/app.ts", { exact: false }).first()).toBeVisible();
    await press(app, command, "Allow once");
    await expect(page.getByText("The greeting now says hello from afar.", { exact: true })).toBeVisible({ timeout: 30_000 });

    assert.equal(await readFile(join(machine, "src", "app.ts"), "utf8"), "export const greeting = \"hello from afar\";\n");
    assert.deepEqual((await readdir(root)).sort(), ["local-only.txt"], "nothing was written to a folder of this computer");
    const seen = JSON.stringify(gateway.completions.at(-1)!.body.messages);
    assert.match(seen, /Remote project rules\./, "the remote AGENTS.md reached the model");
    assert.doesNotMatch(seen, /this folder is on this computer/);

    // The connection goes: it is shown, nothing more is done there, and a reconnect brings it back.
    await writeFile(control, JSON.stringify({ fail: "reset", times: 1 }));
    await status.getByTestId("remote-reconnect").click();
    await expect(status.getByTestId("remote-state")).toHaveText("Connection lost");
    await expect(status.getByTestId("remote-lost")).toContainText("devbox");
    await status.getByTestId("remote-reconnect").click();
    await expect(status.getByTestId("remote-state")).toHaveText("Connected");

    await delegation.getByRole("button", { name: "Revoke", exact: true }).click();
    await expect.poll(async () => (await page.evaluate(() => window.desktop.state())).delegations).toEqual([]);
    const completedCalls = gateway.completions.length;
    await page.getByRole("textbox", { name: "Code request" }).fill("Read after revocation");
    await page.getByRole("button", { name: "Send Code request" }).click();
    await expect(delegation.getByRole("textbox", { name: "SSH account" })).toBeVisible();
    assert.equal(gateway.completions.length, completedCalls);

    // Every ssh call was made without ever being able to ask a question.
    const calls = (await readFile(log, "utf8")).split("\n").filter(Boolean).map((line) => JSON.parse(line) as { options: string[][] });
    assert.ok(calls.length > 5);
    for (const call of calls) assert.ok(call.options.some(([flag, value]) => flag === "-o" && value === "BatchMode=yes"));
  } finally {
    await app.close();
    await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    await gateway.stop();
  }
});

test("a local Code task approves the card's Permit change and refuses a stale revision", { timeout: 120_000 }, async () => {
  const temp = await mkdtemp(join(tmpdir(), "tomverse-task-ssh-"));
  const root = join(temp, "project");
  const profile = join(temp, "profile");
  const remote = join(temp, "remote");
  const descriptor = join(temp, "fixture.json");
  const log = join(temp, "ssh-log.jsonl");
  await Promise.all([mkdir(root), mkdir(profile), mkdir(remote), writeFile(log, "")]);
  await writeFile(join(profile, "language.txt"), "en");
  const original = { context: "Keep this context.", options: [{ id: "review", label: "Review", effect: "other" }], context_paths: ["README.md"] };
  const changed = { ...original, context_paths: ["README.md", "docs/brief.md"] };
  let ask = original;
  let writes = 0;
  let revision = 15;
  let seenRevision = revision;
  const board = createServer(async (req, res) => {
    if (req.method === "PATCH" && req.url === "/api/board/AMUX-TEST-1") {
      let body = "";
      for await (const chunk of req) body += chunk;
      const payload = JSON.parse(body);
      if (payload.expect_rev !== revision) {
        res.writeHead(409).end(JSON.stringify({ error: "rev conflict" }));
        return;
      }
      writes++;
      revision++;
      ask = payload.typed_ask;
      res.end(JSON.stringify({ id: "AMUX-TEST-1" }));
    } else if (req.method === "GET" && req.url === "/api/board/AMUX-TEST-1") {
      seenRevision = revision;
      res.end(JSON.stringify({ id: "AMUX-TEST-1", rev: revision }));
    } else if (req.method === "GET" && req.url === "/api/board/AMUX-TEST-1/typed-ask") {
      res.end(JSON.stringify({ card_id: "AMUX-TEST-1", current_revision: { question_revision: 1 + writes }, typed_ask: ask }));
    } else {
      res.writeHead(404).end();
    }
  });
  board.listen(0, "127.0.0.1");
  await once(board, "listening");
  const address = board.address();
  assert.ok(address && typeof address === "object");
  const card = `http://127.0.0.1:${address.port}/api/board/AMUX-TEST-1`;
  const get = ["curl", "-fsS", `${card}/typed-ask`];
  const gateway = await new FakeGateway({ script(body) {
    if (fixtureNeedsWorkPlan(body)) return fixtureInitialWorkPlan;
    const results = fixtureOperationResults(body);
    if (results.some(({ content }: { content: string }) => content.includes("error: 409"))) {
      return { text: "The card changed while the request was pending. Review its current Permit before trying again." };
    }
    const index = results.length;
    const patch = ["curl", "-fsS", "-X", "PATCH", "--json", JSON.stringify({ expect_rev: seenRevision, typed_ask: changed }), card];
    const steps = [
      { argv: ["curl", "-fsS", card], reason: "Read the card's revision", expectedOutput: "The card revision." },
      { argv: get, reason: "Read the card's typed ask", expectedOutput: "The card's question revision and context paths." },
      { argv: patch, reason: "Add docs/brief.md to the card's existing Permit", expectedOutput: "The card ID or the revision conflict." },
      { argv: get, reason: "Verify the updated Permit", expectedOutput: "The updated context paths." },
    ];
    if (index >= steps.length) return { text: "Verified the card now permits docs/brief.md." };
    return { toolCalls: [{ name: "run_ssh_command", args: {
      destination: "builder@devbox", folder: remotePath(remote), ...steps[index]!,
    } }] };
  } }).start();
  await writeFile(descriptor, JSON.stringify({ root, profile, endpoint: gateway.base, key: TEST_KEY,
    sshFixture: { file: process.execPath, args: [fakeSsh, `--fake-log=${log}`] } }));
  let app: Awaited<ReturnType<typeof electron.launch>> | undefined;
  try {
    app = await electron.launch({ executablePath, args: [desktop, "--desktop-fixture", descriptor], timeout: 25_000 });
    const page = await app.firstWindow();
    await page.evaluate(() => window.desktop.remoteProject({ action: "set-enabled", enabled: true }));
    await openCodeProject(page);
    const send = async () => {
      await page.getByRole("textbox", { name: "Code request" }).fill("On builder@devbox add docs/brief.md to the AMUX-TEST-1 Permit and verify it.");
      await page.getByRole("button", { name: "Send Code request" }).click();
    };
    await send();
    const approval = page.getByTestId("inline-approval");
    await expect(approval.getByTestId("approval-remote-target")).toHaveText("builder@devbox");
    await expect(approval.getByText("Read the card's revision", { exact: true })).toBeVisible();
    assert.equal((await readFile(log, "utf8")).trim(), "", "SSH is not contacted before the user's decision");
    assert.equal(await page.evaluate(() => window.desktop.reviewTaskApproval("00000000-0000-4000-8000-000000000000")), false);
    assert.equal(await page.evaluate(() => typeof window.approvalHost), "undefined");
    await expect(approval.getByRole("button", { name: "Allow once", exact: true })).toHaveCount(0);
    await press(app, approval, "Allow once");
    await expect(approval.getByText("Read the card's typed ask", { exact: true })).toBeVisible();
    await press(app, approval, "Allow once");
    await expect(approval.getByText("Add docs/brief.md to the card's existing Permit", { exact: true })).toBeVisible();
    await expect(approval).toContainText("PATCH");
    await expect(approval).toContainText(/expect_rev.{1,3}:15/);
    await expect(approval).toContainText("docs/brief.md");
    assert.equal(writes, 0);
    await press(app, approval, "Allow once");
    await expect(approval.getByText("Verify the updated Permit", { exact: true })).toBeVisible();
    assert.equal(writes, 1);
    assert.deepEqual(ask, changed);
    await press(app, approval, "Allow once");
    await expect(page.getByText("Verified the card now permits docs/brief.md.", { exact: true })).toBeVisible();
    await expect(approval).toHaveCount(0);
    assert.equal(app.windows().length, 1, "the decision surface closed and the same conversation continued");

    await expect.poll(() => page.evaluate(async () => (await window.desktop.state()).busy)).toBe(false);
    await page.evaluate(() => window.desktop.newTask());
    await send();
    await expect(approval.getByText("Read the card's revision", { exact: true })).toBeVisible();
    await press(app, approval, "Allow once");
    await expect(approval.getByText("Read the card's typed ask", { exact: true })).toBeVisible();
    await press(app, approval, "Allow once");
    await expect(approval).toContainText(/expect_rev.{1,3}:16/);
    revision++;
    const concurrentAsk = { ...ask, context_paths: [...ask.context_paths, "docs/another-edit.md"] };
    ask = concurrentAsk;
    await press(app, approval, "Allow once");
    await expect(page.getByText("The card changed while the request was pending. Review its current Permit before trying again.")).toBeVisible();
    assert.equal(writes, 1);
    assert.deepEqual(ask, concurrentAsk);
  } finally {
    await app?.close();
    await gateway.stop();
    board.close();
    await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
