import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { existsSync } from "node:fs";
import { chmod, copyFile, mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { expect as playwrightExpect, type ElectronApplication } from "@playwright/test";
import { DEFAULT_MODELS, FakeGateway, TEST_KEY } from "../../tomverse-cli/tests/fakeGateway.js";
import { remotePath } from "../../tomverse-cli/tests/remote-fixture.js";
import { openCodeProject } from "./code-project-fixture";
import { launchNativeFixture } from "./launch-native-fixture";
import type { Page } from "@playwright/test";
import { chooseCodeModel, codeModelControl, codeModelPicker } from "./code-model-picker";
import { codexFixtureExecution } from "../src/code-execution";
import { nativeSessionDirectory, saveNativeHistory } from "../src/host/native-history";

// A made-up Z.ai key, put together at run time so no credential-shaped literal sits in the source.
const sampleZai = ["zai", "e2e", "key", "0123456789"].join("-");

/**
 * Code runs a task with the person's own Codex and Claude Code (the server's desktopProviderCliExec route). The CLIs are a
 * stand-in script run through a copy of the Node binary saved and trusted as the CLI file; the fake Tomverse coding API is a
 * tripwire that must see no request. Requires a build with TOMVERSE_DESKTOP_AUTH_TEST_ORIGIN and the Desktop auth switch.
 */
const expect = playwrightExpect.configure({ timeout: 25_000 });
const authOrigin = process.env.DESKTOP_E2E_AUTH_ORIGIN;
const fake = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "fake-provider-cli.mjs");
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
/** The approval window closes on the answer, so the click may end with the page gone. */
async function decide(window: Page, name: "Allow once" | "Deny") {
  try { await window.getByRole("button", { name, exact: true }).click(); }
  catch (error) { if (!window.isClosed()) throw error; }
}
async function dead(pid: number) {
  for (let attempt = 0; attempt < 80 && alive(pid); attempt += 1) await new Promise((resolve) => setTimeout(resolve, 100));
  return !alive(pid);
}

const cliFixture = { timeout: 300_000, skip: !authOrigin && "Requires a Desktop build with TOMVERSE_DESKTOP_AUTH_TEST_ORIGIN" };
test("Code refreshes live CLI models and Smart Adaptive routes to an exact CLI or API model", cliFixture, () => exerciseProviderCli("routing"));
test("a refunded request continues through a recommended trusted CLI in the original task", cliFixture, () => exerciseProviderCli("recovery"));

test("a waiting CLI stays visible while a second CLI starts with two images in a linked project", cliFixture, () => exerciseProviderCli("parallel"));

test("consecutive Claude tools collapse without hiding replies, failures or command output", cliFixture, () => exerciseProviderCli("activity"));

test("an existing task switches trusted CLI channels and uses the API only after selection and send", cliFixture, () => exerciseProviderCli("handoff"));

test("Claude Code, Codex and an ACP CLI read and click in the Desktop browser panel through their run's browser server, only with the switch on", cliFixture, () => exerciseProviderCli("browser"));

test("Claude Code, Codex and an ACP CLI see the screen and act on it through their run's server, with the same card and the same host checks", cliFixture, () => exerciseProviderCli("computer"));

test("a message sent while a CLI turn runs waits in an editable queue and continues the same task in order", cliFixture, () => exerciseProviderCli("queue"));

test("Code acknowledges a delayed send immediately and reports the host GitHub sign-in without another shell approval", cliFixture, () => exerciseProviderCli("github"));

async function exerciseProviderCli(scenario: "routing" | "recovery" | "parallel" | "activity" | "handoff" | "github" | "browser" | "queue" | "computer") {
  assert.ok(authOrigin);
  const folder = await mkdtemp(join(tmpdir(), "tomverse-provider-cli-e2e-"));
  const root = join(folder, "project");
  const otherProject = join(folder, "other-project");
  const profile = join(folder, "profile");
  const bin = join(folder, "bin");
  const record = join(folder, "record.json");
  const pidFile = join(folder, "pids.json");
  const descriptor = join(folder, "fixture.json");
  const legacyId = "s-20260101-010000-000001";
  const owner = createHash("sha256").update("provider-cli-account").digest("hex").slice(0, 32);
  const legacyHome = join(profile, "provider-cli-tasks", owner, "openai");
  const sshLog = join(folder, "ssh-log.jsonl");
  const fakeSsh = fileURLToPath(new URL("../../tomverse-cli/tests/fake-ssh.mjs", import.meta.url));
  const exe = process.platform === "win32" ? ".exe" : "";
  const codex = join(bin, `codex${exe}`);
  const claude = join(bin, `claude${exe}`);
  const vibe = join(bin, `vibe-acp${exe}`);
  // The Code catalogue has one Anthropic entry. The trusted CLI also advertises Fable and Codex advertises Astra.
  const opus = { id: "claude-fixture-opus", object: "model", tomverse: { name: "Claude Fixture Opus", provider: "anthropic", reasoning_efforts: [],
    capabilities: { tools: true, vision: true, reasoning: true }, protocols: ["chat_completions"], context_window_tokens: 200_000, max_output_tokens: 8_000,
    credits_per_request: 9, provider_model_id: "claude-fixture-opus-upstream" } };
  const routedCodex = { id: "fixture-codex", object: "model", tomverse: { ...opus.tomverse, name: "Fixture Codex", provider: "openai", provider_model_id: "fixture-codex" } };
  const vibeModel = { id: "vibe-large", object: "model", tomverse: { ...opus.tomverse, name: "Vibe Large", provider: "mistral", provider_model_id: "vibe/large" } };
  const absentModel = { ...vibeModel, id: "vibe-newer", tomverse: { ...vibeModel.tomverse, name: "Vibe Newer", provider_model_id: "vibe/newer" } };
  const catalogueAlias = { ...opus, id: "claude-fable-fixture", tomverse: { ...opus.tomverse, name: "Fable 5.2", provider_model_id: "claude-fable-5-2" } };
  let releaseParallelRoute: () => void = () => undefined;
  const parallelRoute = new Promise<void>((resolve) => { releaseParallelRoute = resolve; });
  const gateway = await new FakeGateway({
    models: [...DEFAULT_MODELS, opus, routedCodex, vibeModel, absentModel, catalogueAlias],
    codeRoute: async ({ body }) => {
      const prompt = JSON.stringify((body.messages as unknown[]).at(-1));
      if (body.excludeModelId === "fake-coder") return { model: catalogueAlias.id, provider: "anthropic", providerModel: catalogueAlias.tomverse.provider_model_id, execution: "cli" };
      if (prompt.includes("Route to a Claude catalogue alias [hang]") || prompt.includes("Route to a Claude catalogue alias [github-status]")) await parallelRoute;
      const model = prompt.includes("Route to Vibe") ? vibeModel : prompt.includes("Route to a Claude catalogue alias")
        ? catalogueAlias : (body.messages as unknown[]).length > 1 ? routedCodex : prompt.includes("Route to a model missing from the CLI") ? absentModel : undefined;
      // Like the server, a pick outside the models the connected CLIs can run is never offered for the CLI.
      const runnable = model && (body.localModelIds as string[] | undefined)?.includes(model.id);
      return runnable
        ? { model: model.id, provider: model.tomverse.provider, providerModel: model.tomverse.provider_model_id, execution: "cli", routedBy: "router" }
        : { model: "fake-coder", provider: "openai", execution: "api", routedBy: "router" };
    },
    script: (body) => JSON.stringify(body.messages).includes("Recover this failed API request") ? { fault: "refunded_stream" } : { text: "Executed through the API." },
  }).start();
  let app: ElectronApplication | undefined;
  let closed = false;
  try {
    await Promise.all([mkdir(root), mkdir(otherProject), mkdir(profile), mkdir(bin)]);
    await writeFile(join(profile, "language.txt"), "en");
    await writeFile(join(root, "notes.txt"), "Project notes\n");
    await writeFile(join(root, "other.txt"), "Other notes\n");
    saveNativeHistory(legacyHome, {
      id: legacyId, root: await realpath(root), title: "Legacy Codex task", status: "completed", execution: codexFixtureExecution,
      entries: [{ role: "user", text: "Inspect the project." }, { role: "assistant", text: "I inspected the project." }],
      changes: [], checks: [], transmission: [], liveCli: true, liveCliSelection: "provider-cli:openai", liveCliModel: null, readOnly: true,
    }, "agent");
    for (const file of [codex, claude, vibe]) {
      await copyFile(process.execPath, file);
      await chmod(file, 0o755);
    }
    await writeFile(sshLog, "");
    await writeFile(descriptor, JSON.stringify({ root, profile, endpoint: gateway.base, key: TEST_KEY, projectFolders: [root, otherProject],
      sshFixture: { file: process.execPath, args: [fakeSsh, `--fake-log=${sshLog}`] },
      providerCliExec: { argsPrefix: [fake, JSON.stringify({ scenario: "auto", record, pidFile, catalogue: true, taskSshFolder: remotePath(root), mcpHttp: true })] },
      ...(scenario === "computer" ? { computerUse: true } : {}) }));
    app = await launchNativeFixture(descriptor, 30_000);
    await app.evaluate(({ shell, dialog, clipboard }, origin) => {
      const realFetch = globalThis.fetch;
      const shared = globalThis as typeof globalThis & { testShare?: string; copiedCodeShare?: string };
      clipboard.writeText = async (value) => { shared.copiedCodeShare = value; };
      // The person's own answer to "trust this file" is a native dialog; the test is that person.
      dialog.showMessageBox = (async () => ({ response: 0, checkboxChecked: false })) as unknown as typeof dialog.showMessageBox;
      shell.openExternal = async (href) => {
        const target = new URL(href);
        const callback = new URL(target.searchParams.get("redirect_uri")!);
        callback.search = new URLSearchParams({ state: target.searchParams.get("state")!, grant: "a".repeat(43) }).toString();
        if (!(await realFetch(callback)).ok) throw new Error("Unable to connect the test account.");
      };
      globalThis.fetch = async (payload, options) => {
        const target = new URL(String(payload));
        if (target.origin !== origin) return realFetch(payload, options);
        if (target.pathname === "/api/auth/desktop/exchange") return Response.json({ ok: true, accessToken: "cli-access", refreshToken: "cli-refresh", expiresIn: 600 });
        if (target.pathname === "/api/auth/desktop/session") return Response.json({ ok: true, account: { id: "provider-cli-account", name: "CLI fixture", email: null } });
        if (target.pathname === "/api/products/chat/capabilities") return Response.json({
          autoSelection: { offered: false }, desktopProviderCliExec: true, desktopCodeRouteOnly: true,
          desktopCodeTaskTitle: true, desktopCodeTaskShare: true, desktopCodeTaskShareManagement: true });
        if (target.pathname === "/api/products/code/task-title") {
          const { message } = JSON.parse(String(options?.body));
          return Response.json({ title: message === "Read the project" ? "Project inspection" : null });
        }
        if (target.pathname === "/api/products/code/task-share") {
          const request = JSON.parse(String(options?.body));
          const token = "f".repeat(32);
          const url = `https://tomverse.app/share/${token}?product=code`;
          const expiresAt = "2030-01-01T00:00:00.000Z";
          if (request.action === "publish") shared.testShare = JSON.stringify(request.snapshot);
          if (request.action === "revoke" || (request.action === "revokeLink" && request.token === token)) delete shared.testShare;
          if (request.action === "list") return Response.json({ url: null, expiresAt: null, shares: shared.testShare
            ? [{ token, url, expiresAt, title: JSON.parse(shared.testShare).title }] : [] });
          return Response.json(shared.testShare
            ? { url, expiresAt }
            : { url: null, expiresAt: null });
        }
        return Response.json({}, { status: 404 });
      };
    }, authOrigin);
    const page = await app.firstWindow();
    const state = () => page.evaluate(() => window.desktop.state());
    const rail = page.getByRole("navigation", { name: "Workspaces" });
    await rail.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("button", { name: "Sign in with your browser", exact: true }).click();
    await expect.poll(async () => (await state()).account.stage).toBe("connected");
    await expect.poll(async () => (await state()).capabilities?.providerCliExec).toBe(true);
    // Automatic titles are on until the person turns them off; the choice is kept per account.
    assert.equal((await state()).codeTaskTitles, true);
    await page.evaluate(() => window.desktop.setCodeTaskTitles(false));
    await expect.poll(async () => (await state()).codeTaskTitles).toBe(false);
    await page.evaluate(() => window.desktop.setCodeTaskTitles(true));
    await expect.poll(async () => (await state()).codeTaskTitles).toBe(true);

    // With no saved CLI the route has nothing to run and says what to do; once the person trusts and saves the two files, both are offered.
    assert.deepEqual((await state()).providerCliExec, []);
    await page.evaluate(() => window.desktop.setCodeExecutionPreference("provider_cli"));
    await rail.getByRole("button", { name: "Code", exact: true }).click();
    await expect(page.getByText("Connect Codex / Claude Code to use this model.")).toBeVisible();
    for (const [provider, path] of [["openai", codex], ["anthropic", claude]] as const) {
      assert.deepEqual(await page.evaluate((input) => window.desktop.trustCliPath(input), { provider, path }), { status: "userTrusted" });
    }
    await expect.poll(async () => (await state()).providerCliExec).toEqual(["openai", "anthropic"]);
    await expect.poll(async () => (await state()).providerCliModels?.openai?.map(({ id }) => id)).toContain("gpt-6.2-astra");
    assert.equal((await state()).providerCliModels?.openai?.find(({ isDefault }) => isDefault)?.id, "gpt-6-luna");
    await expect.poll(async () => (await state()).providerCliModels?.anthropic?.map(({ id }) => id)).toContain("claude-fable-5-2[1m]");
    await expect(page.getByText("Connect Codex / Claude Code to use this model.")).toHaveCount(0);
    await expect(codeModelControl(page)).toContainText("Smart Adaptive");
    await openCodeProject(page);
    await expect.poll(async () => (await state()).root).toBeTruthy();

    const picker = page.getByTestId("permission-picker");
    const setPermission = async (mode: "read_only" | "ask" | "auto_review" | "allow_all") => {
      if ((await picker.getAttribute("data-mode")) === mode) return;
      await picker.click();
      await expect(page.getByTestId(`permission-item-${mode}`)).not.toHaveAttribute("aria-disabled", "true");
      await page.getByTestId(`permission-item-${mode}`).click();
      if (mode === "allow_all") await page.getByTestId("permission-allow-all-accept").click();
      await expect(picker).toHaveAttribute("data-mode", mode);
    };
    const chooseCli = async (name: "GPT 6.2 Astra" | "Claude Fixture Opus") => {
      // A provider CLI runs on the person's own subscription: its row shows no Tomverse credit usage and no estimate.
      await codeModelControl(page).click();
      await expect(codeModelPicker(page).locator('[data-testid="model-option"][data-model-id^="provider-cli:"]').first()).toBeVisible();
      await expect(codeModelPicker(page).getByTestId("model-credit-badge")).toHaveCount(0);
      await expect(codeModelPicker(page).getByTestId("model-selection-summary")).not.toContainText(/estimate/i);
      await page.keyboard.press("Escape");
      await chooseCodeModel(page, { model: name === "GPT 6.2 Astra" ? "provider-cli:openai:local:gpt-6.2-astra" : "provider-cli:anthropic:claude-fixture-opus" });
      await expect(codeModelControl(page)).toContainText(name);
    };
    const send = async (prompt: string) => {
      await page.getByRole("textbox", { name: "Code request" }).fill(prompt);
      await page.getByRole("button", { name: "Send Code request" }).click();
    };
    const newTask = async () => {
      await expect.poll(async () => (await state()).busy, { timeout: 30_000 }).toBe(false);
      await page.evaluate(() => window.desktop.newTask());
    };
    const seen = async () => JSON.parse(await readFile(record, "utf8")) as { args: string[]; env: string[]; cwd: string; prompt: string; wirePrompt: string; response?: { response: { response: Record<string, unknown> } } };
    const sandbox = (args: string[]) => args[args.indexOf("--sandbox") + 1];

    if (scenario === "browser") {
      const site = createServer((request, reply) => {
        reply.setHeader("Content-Type", "text/html; charset=utf-8");
        reply.end(request.url === "/more" ? "<title>More</title><p>Second page</p>"
          : '<title>Fixture admin</title><p>Fixture page marker 42</p><p><a id="more" href="/more">More details</a></p>');
      });
      site.listen(0, "127.0.0.1");
      await once(site, "listening");
      const address = `http://127.0.0.1:${(site.address() as AddressInfo).port}/`;
      try {
        await page.evaluate(() => window.desktop.codeBrowser({ type: "agent-tools", enabled: true }));
        await expect.poll(async () => (await state()).codeBrowserAgent).toBe(true);
        await setPermission("allow_all");
        await chooseCli("Claude Fixture Opus");
        await send("Check the admin page [browser-panel] " + address);
        // Reading and opening the local page need no card; the click is a card in Allow all too, offering the run for this origin.
        const click = await openCard();
        await expect(click.getByRole("heading", { name: "Click in the browser tab" })).toBeVisible({ timeout: 40_000 });
        await expect(click.getByText("#more", { exact: true })).toBeVisible();
        await answerCard("Allow for this run");
        await expect(page.getByText("Browser page says: Fixture page marker 42; after the click: Second page")).toBeVisible({ timeout: 40_000 });
        const run = await seen() as Awaited<ReturnType<typeof seen>> & { tools: string[]; opened: { isError?: boolean }; clicked: { isError?: boolean } };
        assert.deepEqual(run.tools, ["browser_click", "browser_console", "browser_navigate", "browser_read", "browser_screenshot", "browser_type"]);
        assert.notEqual(run.opened.isError, true);
        assert.notEqual(run.clicked.isError, true, "the approved click ran");
        const allowed = run.args[run.args.indexOf("--allowedTools") + 1]!.split(",");
        assert.ok(allowed.includes("mcp__tomverse_browser__browser_click"));
        assert.ok(!allowed.includes("Bash"));
        assert.match(run.wirePrompt, /keeps its own sign-ins/);
        assert.match(run.wirePrompt, /Grep tool is not available/);
        // The server's bearer reaches Claude Code in a private file of the run, never on its command line, and the file goes with the run.
        assert.ok(!run.args.join(" ").includes("Bearer"));
        const configFile = (run as unknown as { configFile: string }).configFile;
        assert.match(configFile, /tomverse-mcp-[^\\/]+[\\/]mcp\.json$/);
        await expect.poll(() => existsSync(configFile)).toBe(false);
        await expect(page.getByTestId("code-approval-slot")).toHaveCount(0);
        // The tab moves to another page of the same site while the card is open: the approved click does nothing there.
        await newTask();
        await chooseCli("Claude Fixture Opus");
        await send("Check the admin page once more [browser-panel] " + address);
        const moved = await openCard();
        await expect(moved.getByRole("heading", { name: "Click in the browser tab" })).toBeVisible({ timeout: 40_000 });
        const tab = app!.windows().find((window) => !window.isClosed() && window.url() === address);
        assert.ok(tab, "the panel's tab is a page of the app");
        await tab.evaluate(() => { location.assign(new URL("/more", location.href).href); });
        await expect.poll(() => tab.url()).toBe(address + "more");
        await answerCard("Allow once");
        await expect(page.getByText("after the click: Second page").last()).toBeVisible({ timeout: 40_000 });
        const refused = await seen() as Awaited<ReturnType<typeof seen>> & { clicked: { isError?: boolean; content: Array<{ text?: string }> } };
        assert.equal(refused.clicked.isError, true);
        assert.match(refused.clicked.content.map((part) => part.text ?? "").join(" "), /moved to another page/);
        type PanelRun = Awaited<ReturnType<typeof seen>> & { tools: string[]; clicked: { isError?: boolean } };
        // Codex gets the same server, as `-c` settings with its bearer in the environment; its click is the same card.
        await newTask();
        await chooseCli("GPT 6.2 Astra");
        await send("Check the admin page with Codex [browser-panel] " + address);
        const codexClick = await openCard();
        await expect(codexClick.getByRole("heading", { name: "Click in the browser tab" })).toBeVisible({ timeout: 40_000 });
        await answerCard("Allow once");
        await expect(page.getByText("Browser page says: Fixture page marker 42; after the click: Second page").last()).toBeVisible({ timeout: 40_000 });
        const codexRun = await seen() as PanelRun;
        assert.deepEqual(codexRun.tools, ["browser_click", "browser_console", "browser_navigate", "browser_read", "browser_screenshot", "browser_type"]);
        assert.notEqual(codexRun.clicked.isError, true);
        assert.ok(codexRun.args.some((arg) => arg.startsWith("mcp_servers.tomverse_browser.url=")));
        assert.ok(!codexRun.args.join(" ").includes("Bearer"), "the bearer is never on Codex's command line");
        assert.ok(codexRun.env.includes("TOMVERSE_BROWSER_MCP_TOKEN"));
        assert.match(codexRun.wirePrompt, /keeps its own sign-ins/);
        // An ACP CLI (Mistral Vibe's stand-in, which reports HTTP MCP servers) gets it in session/new.
        await newTask();
        assert.deepEqual(await page.evaluate(path => window.desktop.trustCliPath({ provider: "mistral", path }), vibe), { status: "userTrusted" });
        await expect.poll(async () => (await state()).providerCliExec).toContain("mistral");
        await chooseCodeModel(page, { model: "provider-cli:mistral:local:vibe/large" });
        await setPermission("ask");
        await send("Check the admin page with Vibe [browser-panel] " + address);
        const vibeClick = await openCard();
        await expect(vibeClick.getByRole("heading", { name: "Click in the browser tab" })).toBeVisible({ timeout: 40_000 });
        await answerCard("Allow once");
        await expect(page.getByText("Browser page says: Fixture page marker 42; after the click: Second page").last()).toBeVisible({ timeout: 40_000 });
        const vibeRun = await seen() as PanelRun & { sessionNew: { mcpServers: Array<{ type: string; name: string }> } };
        assert.deepEqual(vibeRun.sessionNew.mcpServers.map(({ type, name }) => ({ type, name })), [{ type: "http", name: "tomverse_browser" }]);
        assert.deepEqual(vibeRun.tools, ["browser_click", "browser_console", "browser_navigate", "browser_read", "browser_screenshot", "browser_type"]);
        assert.notEqual(vibeRun.clicked.isError, true);
        assert.ok(!vibeRun.args.join(" ").includes("Bearer"));
        assert.match(vibeRun.prompt, /keeps its own sign-ins/);
        await setPermission("allow_all");
        // With the person's switch off, the next run has no browser server at all.
        await newTask();
        await page.evaluate(() => window.desktop.codeBrowser({ type: "agent-tools", enabled: false }));
        await expect.poll(async () => (await state()).codeBrowserAgent).toBe(false);
        await chooseCli("Claude Fixture Opus");
        await send("Check the admin page again [browser-panel] " + address);
        await expect(page.getByText("No browser server.")).toBeVisible({ timeout: 30_000 });
        const off = await seen();
        assert.equal(off.args[off.args.indexOf("--mcp-config") + 1], '{"mcpServers":{}}');
        assert.doesNotMatch(off.wirePrompt, /tomverse_browser/);
      } finally { site.close(); }
      return;
    }
    if (scenario === "computer") {
      // The fixture's fake screen (an app on the left, a browser on the right) stands in for the switch: every CLI gets the same
      // screen tools on its run's server, the same card for an action, and the same refusal at the point from the host.
      type ScreenRun = Awaited<ReturnType<typeof seen>> & { tools: string[]; looked: { isError?: boolean; types: string[] };
        clicked: { isError?: boolean; text: string }; refused: { isError?: boolean; text: string } };
      const SCREEN_TOOLS = ["computer_click", "computer_key", "computer_screenshot", "computer_scroll", "computer_type"];
      const check = (run: ScreenRun, who: string) => {
        assert.deepEqual(run.tools, SCREEN_TOOLS, who);
        assert.notEqual(run.looked.isError, true, `${who}: the screenshot needed no card`);
        assert.deepEqual(run.looked.types, ["image", "text"], who);
        assert.notEqual(run.clicked.isError, true, `${who}: the approved click ran`);
        assert.equal(run.refused.isError, true, `${who}: the click over the browser was refused`);
        assert.match(run.refused.text, /a browser \(use the browser_\* tools/, who);
      };
      const clickCard = async () => {
        const card = await openCard();
        await expect(card.getByRole("heading", { name: "Click on the screen" })).toBeVisible({ timeout: 40_000 });
        await expect(card.getByText("100, 60", { exact: true })).toBeVisible();
        // "Allow for this run" covers the second click: the host, not a card, refuses it.
        await answerCard("Allow for this run");
      };
      await setPermission("allow_all");
      await chooseCli("Claude Fixture Opus");
      await send("Press the app's button [computer-panel]");
      await clickCard();
      await expect(page.getByText("Screen: seen; app click: done; browser click: refused")).toBeVisible({ timeout: 40_000 });
      const claudeRun = await seen() as ScreenRun;
      check(claudeRun, "Claude Code");
      const allowed = claudeRun.args[claudeRun.args.indexOf("--allowedTools") + 1]!.split(",");
      assert.ok(allowed.includes("mcp__tomverse_browser__computer_click"));
      await expect(page.getByTestId("code-computer")).toHaveCount(0);

      await newTask();
      await chooseCli("GPT 6.2 Astra");
      await send("Press the app's button with Codex [computer-panel]");
      await clickCard();
      await expect(page.getByText("Screen: seen; app click: done; browser click: refused").last()).toBeVisible({ timeout: 40_000 });
      const codexRun = await seen() as ScreenRun;
      check(codexRun, "Codex");
      assert.ok(codexRun.args.some((arg) => arg.startsWith("mcp_servers.tomverse_browser.url=")));

      await newTask();
      assert.deepEqual(await page.evaluate(path => window.desktop.trustCliPath({ provider: "mistral", path }), vibe), { status: "userTrusted" });
      await expect.poll(async () => (await state()).providerCliExec).toContain("mistral");
      await chooseCodeModel(page, { model: "provider-cli:mistral:local:vibe/large" });
      await setPermission("ask");
      await send("Press the app's button with Vibe [computer-panel]");
      await clickCard();
      await expect(page.getByText("Screen: seen; app click: done; browser click: refused").last()).toBeVisible({ timeout: 40_000 });
      check(await seen() as ScreenRun, "ACP");
      await setPermission("allow_all");

      // Read only: the screenshot alone, no acting tool at all.
      await newTask();
      await chooseCli("Claude Fixture Opus");
      await setPermission("read_only");
      await send("Look at the screen [computer-panel]");
      await expect(page.getByText(/Screen: seen; app click: refused/).last()).toBeVisible({ timeout: 40_000 });
      const readOnly = await seen() as ScreenRun;
      assert.deepEqual(readOnly.tools, ["computer_screenshot"]);
      await setPermission("allow_all");
      return;
    }
    if (scenario === "queue") {
      // A CLI reads one prompt per run, so a message written while it works waits in the window's queue and goes out as the
      // next turn of the same task, in order, once the turn completes. "Send now" stops the turn and sends that message first.
      const release = () => writeFile(`${record}.release`, "");
      const editor = page.getByRole("textbox", { name: "Code request" });
      const queue = page.getByTestId("code-queue");
      const users = async () => (await state()).task?.entries.flatMap((entry) => entry.role === "user" ? [entry.text] : []) ?? [];
      const current = async () => { try { return (await seen()).prompt.split("\n\nCurrent user request:\n").at(-1) ?? ""; } catch { return ""; } };
      const enqueue = async (text: string) => {
        await editor.fill(text);
        await page.getByRole("button", { name: "Queue", exact: true }).click();
        await expect(editor).toHaveValue("");
        await expect(queue.getByText(text, { exact: true })).toBeVisible();
      };
      await setPermission("allow_all");
      await chooseCli("GPT 6.2 Astra");
      await send("First turn [hold]");
      await expect.poll(current, { timeout: 30_000 }).toContain("First turn [hold]");
      assert.equal((await state()).busy, true);
      await expect(page.getByRole("button", { name: "Stop Code task", exact: true })).toBeVisible();
      await enqueue("Queued one");
      await enqueue("Queued two [hold]");
      await expect(queue).toContainText("Queued · 2");
      await expect(queue).toContainText("The CLI reads one message per turn.");
      await queue.getByRole("button", { name: "Edit queued message" }).first().click();
      await queue.getByRole("textbox", { name: "Edit queued message" }).fill("Queued one, edited");
      await queue.getByRole("button", { name: "Save", exact: true }).click();
      await expect(queue.getByText("Queued one, edited", { exact: true })).toBeVisible();
      // Nothing reached the CLI while its turn ran.
      assert.match(await current(), /First turn \[hold\]/);
      assert.deepEqual(await users(), ["First turn [hold]"]);
      // The queue survives a reload of the window while the turn still runs.
      await page.reload();
      await expect(queue).toContainText("Queued · 2");
      await release();
      await expect.poll(users, { timeout: 60_000 }).toEqual(["First turn [hold]", "Queued one, edited", "Queued two [hold]"]);
      await expect.poll(current, { timeout: 30_000 }).toContain("Queued two [hold]");
      await expect(queue).toHaveCount(0);
      const taskId = (await state()).task?.id;
      assert.ok(taskId);

      // Stop the running turn and send the chosen message first; the other one follows when that turn completes.
      await enqueue("Queued three");
      await enqueue("Queued four");
      await queue.locator("li").filter({ hasText: "Queued four" }).getByRole("button", { name: "Stop the turn and send this now" }).click();
      await expect.poll(users, { timeout: 60_000 }).toEqual(["First turn [hold]", "Queued one, edited", "Queued two [hold]", "Queued four", "Queued three"]);
      await expect.poll(async () => (await state()).busy, { timeout: 30_000 }).toBe(false);
      assert.equal((await state()).task?.status, "completed");
      assert.equal((await state()).task?.id, taskId, "every queued message continued the same task");
      assert.match(await current(), /Queued three/);
      await expect(queue).toHaveCount(0);

      // A turn the person stops keeps the queue: nothing is sent until they send or remove it.
      await send("Last turn [hold]");
      await expect.poll(current, { timeout: 30_000 }).toContain("Last turn [hold]");
      await enqueue("Held message");
      await page.getByRole("button", { name: "Stop Code task", exact: true }).click();
      await expect.poll(async () => (await state()).task?.status, { timeout: 60_000 }).toBe("stopped");
      await expect(queue).toContainText("The turn did not finish, so these were not sent.");
      await new Promise((resolve) => setTimeout(resolve, 1_500));
      assert.equal((await users()).at(-1), "Last turn [hold]");
      assert.match(await current(), /Last turn \[hold\]/);
      await queue.getByRole("button", { name: "Remove queued message" }).click();
      await expect(queue).toHaveCount(0);
      assert.equal((await state()).busy, false);
      return;
    }
    if (scenario === "github") {
      const check = "Route to a Claude catalogue alias [github-status] and check the GitHub login";
      const editor = page.getByRole("textbox", { name: "Code request" });
      const pending = page.getByTestId("pending-code-send");
      await writeFile(join(profile, "gh-fixture.json"), JSON.stringify({ responses: [
        { args: "auth status", code: 0, stdout: "private-gh-account-detail", stderr: "private-gh-status-output" },
        { args: "api graphql", code: 0, stdout: JSON.stringify({ data: { repository: {
          target: { __typename: "Blob", text: "# AEO-03 fixture body", isBinary: false, isTruncated: false },
          parent: { entries: [{ name: "AEO-03.md", mode: 0o100644 }] } } } }) },
      ] }));
      await setPermission("allow_all");
      await send(check);
      try {
        await expect(editor).toHaveValue("");
        await expect(pending.getByRole("status")).toHaveText("Starting");
        await expect(pending.locator(".entry--user")).toHaveText(check);
        assert.equal((await state()).busy, false, "the route has not returned");
      } finally { releaseParallelRoute(); }
      await expect(page.getByText(/denied: Desktop skipped this shell command/).last()).toBeVisible({ timeout: 30_000 });
      await expect(pending).toHaveCount(0);
      await expect(page.locator(".code-thread .entry--user").filter({ hasText: check })).toHaveCount(1);
      const command = await seen();
      assert.match(command.wirePrompt, /Desktop verified an active github.com login/);
      assert.doesNotMatch(command.wirePrompt, /private-gh-/);
      assert.equal(command.response?.response.response.behavior, "deny");
      await expect(page.getByTestId("code-approval-slot")).toHaveCount(0);
      const git = (...args: string[]) => execFileSync("git", ["-C", root, ...args], { windowsHide: true, stdio: "ignore" });
      git("init", "-b", "feature");
      git("add", "notes.txt");
      git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.com", "-c", "commit.gpgsign=false", "commit", "-m", "Fixture");
      git("update-ref", "refs/remotes/origin/develop", "HEAD");
      git("remote", "add", "origin", "https://github.com/example/fixture.git");
      await newTask();
      await chooseCli("Claude Fixture Opus");
      await send("Inspect this commit [git-metadata]");
      await expect.poll(async () => (await seen()).response?.response.response.message).toContain('"path":"missing.txt","exists":false');
      assert.match(String((await seen()).response?.response.response.message), /"path":"notes.txt","exists":true/);
      await expect(page.getByTestId("code-approval-slot")).toHaveCount(0);
      // A read-only compound line (cd into the project, ls, git log piped to head) is answered by the host without a card.
      await newTask();
      await chooseCli("Claude Fixture Opus");
      await send("Check the branch [shell-read]");
      await expect.poll(async () => (await seen()).response?.response.response.message).toContain("Desktop answered this read-only command itself");
      assert.match(String((await seen()).response?.response.response.message), /"command":"git rev-list --count HEAD","exitCode":0,"output":"1"/);
      await expect(page.getByText(/[$] git rev-list --count HEAD/).first()).toBeAttached();
      await expect(page.getByTestId("code-approval-slot")).toHaveCount(0);
      // A private GitHub file is read by the host with this computer's gh sign-in: the CLI's `gh api` never runs in its shell,
      // Allow all needs no card, and the prompt tells every CLI how to ask for one.
      await newTask();
      await chooseCli("Claude Fixture Opus");
      await send("Read https://github.com/example/private-docs/blob/main/docs/AEO-03.md [github-read]");
      await expect.poll(async () => (await seen()).response?.response.response.message).toContain("# AEO-03 fixture body");
      assert.match((await seen()).wirePrompt, /\{"kind":"github","repo":"OWNER\/REPO"/);
      assert.doesNotMatch((await seen()).wirePrompt, /provider shell has a separate environment/);
      await expect(page.getByText("GitHub read · github.com/example/private-docs/docs/AEO-03.md@main").first()).toBeAttached();
      await expect(page.getByTestId("code-approval-slot")).toHaveCount(0);
      // A command that needs a variable the command environment withholds: the CLI asks with an env block, Desktop shows the names
      // and the reason on a card even in Allow all. After the person allows it, only the commands Desktop runs for the CLI get the value
      // (here the command card that follows: a command that gets a granted value is shown even in Allow all); the CLI process itself
      // never does, so its model cannot read it.
      // The value itself never shows: not on the cards, and not when the command prints it.
      await app!.evaluate(() => { process.env.TOMVERSE_FIXTURE_GRANTED = "granted-fixture-value"; });
      await newTask();
      await chooseCli("Claude Fixture Opus");
      await send("Submit the idea [env-request]");
      const envCard = (await openCard()).getByTestId("approval-env-grant");
      await expect(envCard).toContainText("TOMVERSE_FIXTURE_GRANTED");
      await expect(envCard).toContainText("npm run amux:idea needs the intake secret");
      await expect(envCard).not.toContainText("granted-fixture-value");
      await answerCard("Allow once");
      const grantedCommand = await openCard();
      await expect(grantedCommand.getByTestId("approval-outside-sandbox")).toBeVisible();
      await expect(grantedCommand.locator("body")).toContainText("TOMVERSE_FIXTURE_GRANTED");
      await expect(grantedCommand.locator("body")).not.toContainText("granted-fixture-value");
      await answerCard("Allow once");
      await expect(page.getByText(/Env result: .*"status":"ran".*variable present \[granted value withheld\].*\| cli shell lacks it/).first()).toBeVisible({ timeout: 30_000 });
      await expect(page.getByText("Environment · TOMVERSE_FIXTURE_GRANTED").first()).toBeAttached();
      await expect(page.getByText(/granted-fixture-value/)).toHaveCount(0);
      assert.match((await seen()).wirePrompt, /\{"kind":"env","names":\["VARIABLE_NAME"\]/);
      // Declined: nothing is passed.
      await newTask();
      await chooseCli("Claude Fixture Opus");
      await send("Submit again [env-request]");
      await expect((await openCard()).getByTestId("approval-env-grant")).toContainText("TOMVERSE_FIXTURE_GRANTED");
      await answerCard("Deny");
      await expect(page.getByText(/Env result: .*"status":"declined".*\| cli shell lacks it/).first()).toBeVisible({ timeout: 30_000 });
      // A verification command the CLI's sandbox stopped (spawn EPERM): the CLI asks with a command block. Allow all runs that one
      // command here without a card (owner decision 2026-12-06) and gives the exit code and output back; Ask shows it on a card first.
      await newTask();
      await chooseCli("Claude Fixture Opus");
      await send("Run the e2e check [sandbox-command]");
      await expect(page.getByText(/Command result: .*"status":"ran".*"exitCode":0.*ran outside the sandbox/).first()).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId("code-approval-slot")).toHaveCount(0);
      await expect(page.getByText(/Outside the sandbox · .* · exit 0/).first()).toBeAttached();
      assert.match((await seen()).wirePrompt, /\{"kind":"command","command":"npm test"/);
      await newTask();
      await chooseCli("Claude Fixture Opus");
      await setPermission("ask");
      await send("Run the e2e check again [sandbox-command]");
      const commandCard = await openCard();
      await expect(commandCard.getByTestId("approval-outside-sandbox")).toBeVisible();
      await expect(commandCard.locator("body")).toContainText("ran outside the sandbox");
      await answerCard("Deny");
      await expect(page.getByText(/Command result: .*"status":"declined"/).first()).toBeVisible({ timeout: 30_000 });
      await expect.poll(async () => (await state()).busy, { timeout: 30_000 }).toBe(false);
      await setPermission("allow_all");
      await newTask();
      await chooseCli("Claude Fixture Opus");
      await writeFile(join(root, "package.json"), JSON.stringify({ name: "desktop-trust-fixture", scripts: { test: "node verify.cjs" } }));
      await writeFile(join(root, "verify.cjs"), "require('node:fs').appendFileSync('verified.txt', 'once');");
      await picker.click();
      const trust = page.getByRole("checkbox", { name: /Trust this project.*npm verification scripts/ });
      await expect(trust).not.toBeChecked();
      await trust.check();
      await expect.poll(async () => (await state()).permissions?.projectScripts?.enabled).toBe(true);
      await page.keyboard.press("Escape");
      await send("Run the trusted test [project-verification]");
      await expect(page.getByText(/Host verification received:/).first()).toBeVisible();
      // The explanation before the closing block stays; the block itself never ends the run as code.
      await expect(page.getByText("Running the trusted verification script.").first()).toBeVisible();
      await expect(page.locator("pre").filter({ hasText: /"kind":"script"/ })).toHaveCount(0);
      assert.equal(await readFile(join(root, "verified.txt"), "utf8"), "once");
      await expect(page.getByTestId("code-approval-slot")).toHaveCount(0);
      await newTask();
      await chooseCli("GPT 6.2 Astra");
      await send("Verify via Codex [project-verification]");
      await expect(page.getByText(/Host verification received:/).first()).toBeVisible();
      assert.equal(await readFile(join(root, "verified.txt"), "utf8"), "onceonce");
      await newTask();
      await picker.click();
      await trust.uncheck();
      await expect.poll(async () => (await state()).permissions?.projectScripts?.enabled).toBe(false);
      await page.keyboard.press("Escape");
      await chooseCli("GPT 6.2 Astra");
      await send("Verify after revocation [project-verification]");
      await expect(page.getByText(/Host verification received:.*needs project trust/).first()).toBeVisible();
      assert.equal(await readFile(join(root, "verified.txt"), "utf8"), "onceonce");
      await newTask();
      assert.deepEqual(await page.evaluate(path => window.desktop.trustCliPath({ provider: "mistral", path }), vibe), { status: "userTrusted" });
      await expect.poll(async () => (await state()).providerCliExec).toContain("mistral");
      await chooseCodeModel(page, { model: "provider-cli:mistral:local:vibe/large" });
      await picker.click();
      await trust.check();
      await expect.poll(async () => (await state()).permissions?.projectScripts?.enabled).toBe(true);
      await page.keyboard.press("Escape");
      await writeFile(join(root, "verify.cjs"), [
        "const fs = require('node:fs');",
        "const deadline = Date.now() + 10000;",
        "const timer = setInterval(() => {",
        "  if (fs.existsSync('acp-returned')) { fs.writeFileSync('acp-verified', 'ok'); clearInterval(timer); }",
        "  else if (Date.now() > deadline) process.exit(1);",
        "}, 30);",
      ].join("\n"));
      await send("Verify through ACP [verify-acp]");
      await expect((await openCard()).getByTestId("approval-credential-start")).toContainText(".git/**");
      await answerCard("Allow once");
      await expect(page.getByText(/Received host check\./).first()).toBeVisible({ timeout: 30_000 });
      assert.equal(await readFile(join(root, "acp-verified"), "utf8"), "ok");
      await expect(page.getByTestId("code-approval-slot")).toHaveCount(0);
      // Allow all approves an agent's draft PR without a card (gitIntegration tests); the card is checked under "ask each time".
      await setPermission("ask");
      await newTask();
      await chooseCli("Claude Fixture Opus");
      await send("Create a draft PR [pr-proposal]");
      await expect(page.getByTestId("code-approval-slot")).toBeVisible();
      await answerCard("Enable for all future tasks");
      await expect.poll(async () => (await state()).taskApproval?.git?.publish?.pullRequest?.title).toBe("Fixture PR");
      const card = await openCard();
      await expect(card.getByText("ci:hold", { exact: true })).toBeVisible();
      await answerCard("Skip action");
      await expect(page.getByText("Desktop reported the PR was declined.", { exact: true })).toBeVisible();
      await expect(page.getByTestId("code-approval-slot")).toHaveCount(0);
      await newTask();
      await chooseCli("Claude Fixture Opus");
      await send("Push the base branch for a PR [push-only]");
      await expect(page.locator("summary").filter({ hasText: /^Git · invalid-proposal · A push is accepted only/ })).toBeVisible();
      await expect(page.getByText("Desktop needs a draft PR, so nothing was pushed.", { exact: true })).toBeVisible();
      await expect(page.getByText("Pushing the base branch first.", { exact: true })).toBeVisible();
      // The Git result line follows the message that proposed it, not the top of the turn.
      const explanationY = (await page.getByText("Pushing the base branch first.", { exact: true }).boundingBox())!.y;
      const resultY = (await page.locator("summary").filter({ hasText: /^Git · invalid-proposal/ }).boundingBox())!.y;
      assert.ok(resultY > explanationY, `Git result at ${resultY} should follow its proposal at ${explanationY}`);
      await expect(page.getByTestId("code-approval-slot")).toHaveCount(0);
      // A commit asked for in a later turn of the same task opens its card; it is never answered without one.
      await expect.poll(async () => (await state()).busy, { timeout: 30_000 }).toBe(false);
      await writeFile(join(root, "commit-note.txt"), "note");
      await send("Commit this change [commit-proposal]");
      await expect.poll(async () => (await state()).taskApproval?.git?.commit?.message, { timeout: 30_000 }).toBe("Add fixture note");
      await expect(page.getByText("Verified. Please approve the commit below.", { exact: true })).toBeVisible();
      await answerCard("Skip action");
      await expect(page.getByText(/^Commit outcome: \{"status":"denied"/)).toBeVisible();
      await expect(page.getByTestId("code-approval-slot")).toHaveCount(0);
      await newTask();
      await chooseCli("Claude Fixture Opus");
      await send("Finish and suggest a follow-up [new-task]");
      assert.match((await seen()).wirePrompt, /fenced tomverse-task JSON block/);
      const proposed = page.getByTestId("proposed-task");
      await expect(proposed).toContainText("Fixture follow-up");
      await expect(page.getByText("Done here. One follow-up can run on its own.", { exact: true })).toBeVisible();
      await expect(page.getByText("tomverse-task")).toHaveCount(0);
      await expect.poll(async () => (await state()).busy, { timeout: 30_000 }).toBe(false);
      const suggesting = (await state()).task?.id;
      await proposed.getByTestId("proposed-task-open").click();
      // One click starts the suggested task on the same CLI: a new task, its brief sent, the instruction box empty.
      await expect.poll(async () => (await seen()).prompt, { timeout: 30_000 }).toContain("Fix the fixture sidebar width and add its test. [follow-up]");
      await expect(page.getByText("Follow-up started from the suggestion.", { exact: true })).toBeVisible({ timeout: 30_000 });
      await expect(page.getByRole("textbox", { name: "Code request" })).toHaveValue("");
      await expect(page.getByTestId("proposed-task")).toHaveCount(0);
      const started = (await state()).task;
      assert.notEqual(started?.id, suggesting);
      assert.equal(started?.execution?.executionMode, "provider_cli");
      assert.equal(started?.execution?.provider, "anthropic");
      assert.deepEqual(started?.entries.flatMap((entry) => entry.role === "user" ? [entry.text] : []), ["Fix the fixture sidebar width and add its test. [follow-up]"]);
      await expect.poll(async () => (await state()).busy, { timeout: 30_000 }).toBe(false);
      // Project memory: a CLI keeps a fact at the end of its answer; the block is not shown, and the next task starts with it.
      await newTask();
      await chooseCli("Claude Fixture Opus");
      await send("Where are chat models configured? [memory-keep]");
      assert.match((await seen()).wirePrompt, /--- Tomverse Code project memory ---[\s\S]*fenced tomverse-memory block/);
      await expect(page.getByText("Chat models live in the Admin Console registry.", { exact: true })).toBeVisible({ timeout: 30_000 });
      await expect.poll(async () => (await state()).busy, { timeout: 30_000 }).toBe(false);
      await expect(page.getByText("tomverse-memory")).toHaveCount(0);
      assert.ok((await state()).task?.entries.some((entry) => entry.role === "event" && /^Memory · Chat models are added in Admin Console/.test(entry.text)));
      await newTask();
      await chooseCli("Claude Fixture Opus");
      await send("Which file holds the chat model list? [memory-search]");
      await expect(page.getByText("From memory: Chat models are added in Admin Console (model registry), not in lib/models.ts.", { exact: true }))
        .toBeVisible({ timeout: 30_000 });
      assert.match((await seen()).wirePrompt, /<project-memory>\n- Chat models are added in Admin Console/, "a new task starts with the kept note");
      await expect.poll(async () => (await state()).busy, { timeout: 30_000 }).toBe(false);
      await newTask();
      await chooseCli("GPT 6.2 Astra");
      await send("Check the gh sign-in");
      await expect.poll(async () => (await seen()).prompt).toContain("Check the gh sign-in");
      assert.match((await seen()).wirePrompt, /Desktop verified an active github.com login/);
      return;
    }
    if (scenario === "handoff") {
      await page.evaluate((id) => window.desktop.openHistory(id), legacyId);
      await setPermission("ask");
      await chooseCli("Claude Fixture Opus");
      await send("Continue with Claude");
      await openCard();
      await answerCard("Allow once");
      await expect.poll(async () => (await state()).busy).toBe(false);
      assert.equal((await state()).task?.id, legacyId);
      assert.match((await seen()).prompt, /I inspected the project/);
      assert.equal(gateway.completions.length, 0);
      await page.getByRole("button", { name: "Use Tomverse API", exact: true }).click();
      await chooseCodeModel(page, { model: "fake-coder" });
      assert.equal(gateway.completions.length, 0);
      await send("Continue with the selected API model");
      await expect.poll(() => gateway.completions.length).toBe(1);
      await expect.poll(async () => (await state()).busy).toBe(false);
      assert.equal((await state()).task?.id, legacyId);
      assert.match(JSON.stringify(gateway.completions[0]!.body), /I inspected the project/);
      assert.match(JSON.stringify(gateway.completions[0]!.body), /docs\/new\.md/);
      await newTask();
      await page.evaluate((id) => window.desktop.openHistory(id), legacyId);
      let saved = (await state()).task!;
      assert.equal(saved.execution?.executionMode, "tomverse_api");
      assert.ok(saved.entries.some((entry) => entry.role === "assistant" && entry.text === "I inspected the project."));
      assert.ok(saved.entries.some((entry) => entry.role === "assistant" && entry.text === "Executed through the API."));
      assert.equal((await state()).history.filter((row) => row.id === legacyId).length, 1);
      await page.getByRole("button", { name: "Provider CLI", exact: true }).click();
      await chooseCli("GPT 6.2 Astra");
      await send("Return to the local CLI");
      await expect.poll(async () => (await state()).task?.entries.some((entry) => entry.role === "user" && entry.text === "Return to the local CLI")).toBe(true);
      await expect.poll(async () => (await state()).busy).toBe(false);
      saved = (await state()).task!;
      assert.equal(saved.id, legacyId);
      assert.equal(saved.execution?.executionMode, "provider_cli");
      assert.match((await seen()).prompt, /Executed through the API/);
      assert.match((await seen()).prompt, /docs\/new\.md/);
      await page.evaluate((path) => window.desktop.trustCliPath({ provider: "mistral", path }), vibe);
      await expect.poll(async () => (await state()).providerCliModels?.mistral?.map(({ id }) => id)).toContain("vibe/large");
      await chooseCodeModel(page, { model: "provider-cli:mistral:local:vibe/large" });
      await send("Continue through ACP [simple]");
      await openCard();
      await answerCard("Skip action");
      await expect.poll(async () => (await state()).busy).toBe(false);
      assert.equal((await state()).task?.id, legacyId);
      assert.equal((await state()).task?.liveCliSelection, "provider-cli:mistral:local:vibe/large");
      assert.equal(gateway.completions.length, 1);
      await newTask();
      await page.evaluate((id) => window.desktop.openHistory(id), legacyId);
      assert.equal((await state()).task?.liveCliSelection, "provider-cli:mistral:local:vibe/large");
      await page.getByRole("button", { name: "Use Tomverse API", exact: true }).click();
      await chooseCodeModel(page, { model: "fake-coder" });
      await send("Finish the ACP task in the API");
      await expect.poll(() => gateway.completions.length).toBe(2);
      await expect.poll(async () => (await state()).busy).toBe(false);
      assert.match(JSON.stringify(gateway.completions.at(-1)!.body), /Continue through ACP/);
      const original = nativeSessionDirectory(legacyHome, legacyId);
      const firstApi = join(nativeSessionDirectory(join(original, "api-1"), legacyId), "session.json");
      const secondApi = join(nativeSessionDirectory(join(original, "api-2"), legacyId), "session.json");
      assert.equal(JSON.parse(await readFile(secondApi, "utf8")).id, legacyId);
      const originalBytes = await readFile(firstApi, "utf8");
      await writeFile(firstApi, JSON.stringify({ ...JSON.parse(originalBytes), keyIdentity: "0".repeat(64) }));
      try {
        await newTask();
        await page.evaluate((id) => window.desktop.openHistory(id), legacyId);
        assert.equal((await state()).task, null, "a different API identity cannot open or branch from the older CLI checkpoint");
        assert.equal(gateway.completions.length, 2);
      } finally { await writeFile(firstApi, originalBytes); }
      await newTask();
      await page.evaluate((id) => window.desktop.openHistory(id), legacyId);
      assert.equal((await state()).task?.id, legacyId);
      assert.equal((await state()).history.filter(({ id }) => id === legacyId).length, 1);
      return;
    }
    if (scenario === "activity") {
      await chooseCli("Claude Fixture Opus");
      await send("Inspect the tool activity [group-tools]");
      await openCard();
      const group = page.locator(".tool-activity-group");
      const summary = group.locator(":scope > summary");
      const counts = summary.locator(".tool-activity-count");
      await expect(counts).toHaveText("Tools · 2 · Failed · 1");
      // Collapsed, the group still names its latest step.
      await expect(summary.locator(".tool-activity-latest")).toHaveText(/Read.*✓/);
      await expect(group.locator("ol")).toBeHidden();
      await summary.focus();
      await page.keyboard.press("Enter");
      await expect(group.locator("li > details > summary")).toHaveText([/Grep.*✗/, /Read.*✓/]);
      await answerCard("Allow once");
      await expect(page.getByText("ran it", { exact: false }).last()).toBeVisible();
      await expect(group).toHaveAttribute("open", "");
      await expect(page.getByText("I will run a command.", { exact: true })).toBeVisible();
      await summary.click();
      await expect(group.locator("ol")).toBeHidden();
      await expect(page.locator(".code-thread summary").filter({ hasText: "$ echo hi" })).toBeVisible();
      await newTask();
      await chooseCli("GPT 6.2 Astra");
      await send("Run the checks [test-handoff]");
      await expect(counts).toHaveText("Commands · 2 · Failed · 1");
      await summary.click();
      await group.locator("summary").filter({ hasText: /^[$] npm test/ }).click();
      await expect(group.locator("pre").filter({ hasText: "private tool output" })).toBeVisible();
      await page.evaluate(() => window.desktop.setLanguage("ko"));
      await expect(counts).toHaveText("명령 2개 · 실패 1개");
      if (process.env.DESKTOP_QA_ARTIFACT_DIR) {
        await mkdir(process.env.DESKTOP_QA_ARTIFACT_DIR, { recursive: true });
        await group.screenshot({ path: join(process.env.DESKTOP_QA_ARTIFACT_DIR, "tools-expanded.png") });
      }
      await summary.click();
      await expect(group.locator("ol")).toBeHidden();
      if (process.env.DESKTOP_QA_ARTIFACT_DIR) await group.screenshot({ path: join(process.env.DESKTOP_QA_ARTIFACT_DIR, "tools-collapsed.png") });
      return;
    }
    if (scenario === "parallel") {
      const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { windowsHide: true, stdio: "ignore" });
      const source = join(folder, "main-checkout");
      await mkdir(source);
      git(source, "init");
      git(source, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.com", "-c", "commit.gpgsign=false", "commit", "--allow-empty", "-m", "baseline");
      git(source, "config", "extensions.worktreeConfig", "true");
      // The selected project already has fixture files. Attach it to the repository as a linked checkout.
      const linked = join(folder, "linked-project");
      git(source, "worktree", "add", "-b", "studio", linked);
      await rename(join(linked, ".git"), join(root, ".git"));
      git(source, "worktree", "repair", root);
      await newTask();
      await chooseCli("Claude Fixture Opus");
      const first = "1. Tomverse Desktop에서 승인 대기 중인 긴 제목의 작업을 이어서 확인해주세요";
      await send(first);
      await openCard();
      await page.getByRole("button", { name: "New task", exact: true }).click();
      await page.evaluate(() => window.desktop.setLanguage("ko"));
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w => !w.getParentWindow())!.setContentSize(728, 550));
      const row = page.locator(".code-history-title").filter({ hasText: first });
      const status = row.locator("small");
      await expect(status).toHaveText("승인 대기 중");
      await page.evaluate(() => document.fonts.ready.then(() => true));
      if (process.env.DESKTOP_QA_ARTIFACT_DIR) {
        await mkdir(process.env.DESKTOP_QA_ARTIFACT_DIR, { recursive: true });
        await page.locator(".history").screenshot({ path: join(process.env.DESKTOP_QA_ARTIFACT_DIR, "parallel-sidebar.png") });
      }
      const layout = await status.evaluate(el => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const label = el.getBoundingClientRect();
        const button = el.closest("button")!.getBoundingClientRect();
        return { lines: range.getClientRects().length, inside: label.top >= button.top && label.bottom <= button.bottom };
      });
      await page.evaluate(() => window.desktop.setLanguage("en"));
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w => !w.getParentWindow())!.setContentSize(1200, 800));
      await chooseCli("GPT 6.2 Astra");
      const editor = page.getByRole("textbox", { name: "Code request" });
      for (const name of ["first.png", "second.png"]) {
        await editor.evaluate((textarea, name) => {
          const png = atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==");
          const transfer = new DataTransfer();
          transfer.items.add(new File([Uint8Array.from(png, c => c.charCodeAt(0))], name, { type: "image/png" }));
          textarea.dispatchEvent(new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }));
        }, name);
        await expect(page.locator(".attachment-draft .code-reference-thumb")).toHaveCount(name === "first.png" ? 1 : 2);
      }
      // Naming GitHub makes the start read the GitHub sign-in, which this fixture answers slowly.
      await writeFile(join(profile, "gh-fixture.json"), JSON.stringify({ responses: [{ args: "auth status", code: 0, stdout: "", delayMs: 2500 }] }));
      await send("Inspect these two images for GitHub [hang]");
      // While the second task is still being prepared, the waiting first task can be opened.
      await expect.poll(async () => (await state()).codeTaskPreparing).toBe(true);
      await expect(page.locator(".code-history-title").filter({ hasText: "Inspect these two images" })).toBeDisabled();
      await row.click();
      await expect.poll(async () => (await state()).task?.status).toBe("approval");
      const opened = (await state()).task!;
      assert.equal(opened.entries.flatMap(e => e.role === "user" ? [e.text] : [])[0], first);
      const issue = page.getByText("The parallel task could not open its Git worktree.", { exact: false });
      await expect.poll(async () => (await state()).parallel?.rows.find(r => r.title.startsWith("Inspect these two images"))?.state === "running" ||
        await issue.isVisible(), { timeout: 30_000 }).toBe(true);
      assert.equal(await issue.isVisible(), false, JSON.stringify(layout));
      // The second task started in the background: the task the user opened stays in front.
      assert.equal((await state()).task?.id, opened.id);
      assert.equal((await state()).codeTaskPreparing, undefined);
      const secondRow = page.locator(".code-history-title").filter({ hasText: "Inspect these two images" });
      await secondRow.click();
      await expect.poll(async () => (await state()).task?.entries.flatMap(e => e.role === "user" ? [e.text] : [])[0]).toMatch(/^Inspect these two images/);
      const second = (await state()).task!;
      assert.ok(second.worktree);
      assert.equal((await state()).parallel?.rows.find(r => r.title === first)?.state, "approval");
      await expect.poll(async () => (await state()).task?.status).toBe("running");
      const user = second.entries.find(e => e.role === "user");
      const references = (user?.role === "user" && user.references) || second.references;
      assert.equal(references?.length, 2);
      for (const ref of references!) {
        assert.deepEqual(await readFile(join(second.root, ref.path)), await readFile(join(root, ref.path)));
      }
      // An image pasted on a new task stays in the draft when a running task is opened from the sidebar, and can be taken off there.
      await page.evaluate(() => window.desktop.newTask());
      await expect.poll(async () => (await state()).busy).toBe(false);
      await editor.evaluate((textarea) => {
        const png = atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==");
        const transfer = new DataTransfer();
        transfer.items.add(new File([Uint8Array.from(png, c => c.charCodeAt(0))], "later.png", { type: "image/png" }));
        textarea.dispatchEvent(new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }));
      });
      await expect(page.locator(".attachment-draft .code-reference-thumb")).toHaveCount(1);
      const running = (await state()).parallel?.rows.find(r => r.state === "running");
      assert.ok(running);
      await page.evaluate((key) => window.desktop.openCodeRun(key), running.key);
      await expect.poll(async () => (await state()).busy).toBe(true);
      const draft = page.locator(".attachment-draft");
      await expect(draft.locator(".code-reference-thumb")).toHaveCount(1);
      // The generated name is not printed under the picture; clicking it opens a larger view that copies and saves the image.
      await expect(draft).not.toContainText(".tomverse-attachments/");
      const openImage = draft.getByRole("button", { name: /^Open \.tomverse-attachments\/\d{8}-\d{6}-later\.png$/ });
      await openImage.click();
      const viewer = page.getByTestId("code-image-viewer");
      await expect(viewer).toBeVisible();
      await expect.poll(() => viewer.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1);
      await app.evaluate(({ clipboard }) => clipboard.clear());
      await viewer.getByRole("button", { name: "Copy image", exact: true }).click();
      await expect(viewer.getByRole("status")).toHaveText("Image copied.");
      assert.equal(await app.evaluate(({ clipboard }) => clipboard.has("image/png")), true);
      const savedImage = join(await mkdtemp(join(tmpdir(), "tomverse-saved-image-")), "later-copy.png");
      await app.evaluate(({ dialog }, filePath) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath }); }, savedImage);
      await viewer.getByRole("button", { name: "Save image", exact: true }).click();
      await expect(viewer.getByRole("status")).toHaveText("Image saved.");
      const pasted = (await readdir(join(root, ".tomverse-attachments"))).find(name => name.endsWith("-later.png"))!;
      assert.deepEqual(await readFile(savedImage), await readFile(join(root, ".tomverse-attachments", pasted)));
      await page.keyboard.press("Escape");
      await expect(viewer).toBeHidden();
      await expect(openImage).toBeFocused();
      await draft.getByRole("button", { name: /^Remove \.tomverse-attachments\// }).click();
      await expect(page.locator(".attachment-draft .code-reference-thumb")).toHaveCount(0);
      assert.equal((await state()).task?.status, "running");
      assert.deepEqual(layout, { lines: 1, inside: true });
      return;
    }
    if (scenario === "recovery") {
      await page.evaluate(() => window.desktop.setCodeExecutionPreference("tomverse_api"));
      await setPermission("ask");
      // A confirmed API failure can be recovered by a trusted CLI under the original history row.
      await newTask();
      await chooseCodeModel(page, { model: "smart-adaptive" });
      await send("Recover this failed API request");
      const card = page.getByTestId("code-recovery");
      await expect(card).toBeVisible({ timeout: 30_000 });
      await page.evaluate(() => window.desktop.setCodeExecutionPreference("provider_cli"));
      const recoveryId = (await state()).task!.id!;
      await card.getByRole("button", { name: "Continue with another model" }).click();
      await expect(card.getByRole("combobox")).toHaveValue("provider-cli:anthropic:claude-fable-fixture", { timeout: 15_000 });
      const countBeforeCli = gateway.completions.length;
      await card.getByRole("button", { name: "Continue with Fable 5.2" }).click();
      await expect.poll(async () => (await state()).task?.liveCliModel, { timeout: 30_000 }).toBe("Fable 5.2");
      const pending = await openCard();
      await expect(pending.getByText("Current run · Ask each time", { exact: true })).toBeVisible();
      await setPermission("allow_all");
      await expect(picker).toHaveText(/Current run · Ask each time · Project · Allow all/);
      await picker.click();
      await expect(page.getByTestId("permission-item-allow_all")).toHaveAttribute("aria-checked", "true");
      await expect(page.getByTestId("permission-popover")).toContainText("next request in this conversation");
      await picker.click();
      await expect(pending.getByText("Current run · Ask each time", { exact: true })).toBeVisible();
      await answerCard("Allow once");
      await expect.poll(async () => (await state()).busy, { timeout: 30_000 }).toBe(false);
      assert.match((await seen()).prompt, /Recover this failed API request/);
      assert.equal((await seen()).args.includes("--allowedTools"), false);
      assert.equal(gateway.completions.length, countBeforeCli);
      await newTask();
      await page.evaluate((id) => window.desktop.openHistory(id), recoveryId);
      await expect.poll(async () => (await state()).task?.liveCliModel).toBe("Fable 5.2");
      assert.equal((await state()).task?.transmission.at(-1)?.receipt.status, "refunded");
      await expect(page.locator(".reported-task-list").filter({ hasText: "Inspect the files" })).toContainText("1/2 complete");
      await page.locator(".code-read-evidence summary").click();
      await expect(page.locator(".code-read-evidence code")).toHaveText(["notes.txt"]);
      assert.equal((await state()).history.filter((row) => row.id === recoveryId).length, 1);
      await chooseCodeModel(page, { model: "provider-cli:anthropic:claude-fable-fixture" });
      await picker.click();
      await expect(page.getByTestId("permission-item-auto_review")).toContainText("This CLI asks you to review each approval");
      await expect(page.getByTestId("permission-item-allow_all")).toContainText("Allow all runs commands, network access and file changes without asking");
      await picker.click();
      await send("Continue this recovered task");
      await expect.poll(async () => (await state()).task?.entries.some((e) => e.role === "user" && e.text === "Continue this recovered task")).toBe(true);
      await expect(picker).toHaveText("Allow all is on");
      await expect.poll(async () => (await state()).busy, { timeout: 30_000 }).toBe(false);
      await expect(page.getByTestId("code-approval-slot")).toHaveCount(0);
      assert.equal((await seen()).response?.response.response.behavior, "allow");
      assert.equal((await state()).task?.id, recoveryId);
      assert.ok((await seen()).args.includes("--allowedTools"));
      return;
    }

    const legacy = page.getByRole("complementary", { name: "History" }).getByRole("button", { name: "Legacy Codex task", exact: true });
    await legacy.click();
    await expect(codeModelControl(page)).toHaveText("Smart Adaptive");
    await setPermission("allow_all");
    await send("Format a reply in this task [markdown-reply]");
    const answer = page.getByRole("group", { name: "Model response" }).filter({ hasText: "Permit summary" });
    await expect(answer.getByRole("heading", { name: "Permit summary" })).toBeVisible({ timeout: 30_000 });
    await expect(answer.locator("strong")).toHaveText("Ready");
    await expect(answer.getByRole("table").getByRole("cell", { name: "Approved" })).toBeVisible();
    await expect(answer.locator("code").filter({ hasText: "context_paths" })).toBeVisible();
    await expect(answer.locator("pre code")).toContainText("const permit = true;");
    await expect(answer.getByRole("link", { name: "Documentation" })).toHaveAttribute("href", "https://example.com/docs");
    await expect(answer.getByRole("link", { name: "https://example.org/permit", exact: true })).toHaveAttribute("href", "https://example.org/permit");
    await expect(answer).toContainText("을 참고");
    const progress = page.locator(".reported-task-list").filter({ hasText: "Inspect the permit" });
    await expect(progress).toHaveCount(1);
    await expect(progress).toContainText("1/2 complete");
    await expect(progress).toContainText("Publish the change");
    await expect(answer.getByRole("link", { name: "Local path" })).toHaveCount(0);
    await expect.poll(async () => (await state()).busy).toBe(false);
    assert.equal((await state()).task?.id, legacyId);
    assert.equal((await state()).task?.readOnly, false);
    assert.ok((await seen()).args.includes('default_permissions="tomverse"'));
    assert.equal(gateway.requests.filter(({ url }) => url === "/api/code/v1/route").length, 1);

    const legacyCheckpoint = join(nativeSessionDirectory(legacyHome, legacyId), "session.json");
    await rename(legacyCheckpoint, legacyCheckpoint + ".bak");
    try {
      await send("Keep this draft when the checkpoint is unavailable");
      await expect(page.getByText("The saved CLI task could not be opened or updated. Reopen the task from its project and try again.")).toBeVisible();
      await expect(page.getByRole("textbox", { name: "Code request" })).toHaveValue("Keep this draft when the checkpoint is unavailable");
      assert.equal((await state()).task?.id, legacyId);
    } finally {
      await rename(legacyCheckpoint + ".bak", legacyCheckpoint);
    }
    await page.getByRole("textbox", { name: "Code request" }).fill("");
    await newTask();

    // Codex, Read only: the sandbox is read-only, its messages, command and file changes show as the task, and it is saved to history.
    await chooseCli("GPT 6.2 Astra");
    await expect(page.getByText("Codex · Runs on this computer with your own sign-in")).toBeVisible();
    await expect(page.getByTestId("permission-item-auto_review")).toHaveCount(0);
    await setPermission("read_only");
    await send("Read the project");
    await expect(page.getByText("done: Read the project", { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("$ git status ✓", { exact: true })).toBeAttached();
    await expect(page.locator("code", { hasText: "src/a.ts" })).toBeAttached();
    await expect(page.locator(".task-status")).toContainText("Runs on this computer with your own sign-in");
    let run = await seen();
    assert.equal(sandbox(run.args), "read-only");
    assert.equal(run.prompt, "Read the project");
    assert.equal(run.args[run.args.indexOf("--model") + 1], "gpt-6.2-astra");
    assert.ok(run.env.every((name) => !/^TOMVERSE_|^ELECTRON|TOKEN|KEY/i.test(name)), "no Tomverse or secret variable reaches the CLI");
    // The task is saved when the run has ended, which includes the wait for the CLI's process tree to be gone.
    await expect.poll(async () => (await state()).history.map(({ title }) => title), { timeout: 30_000 }).toContain("Project inspection");
    assert.equal((await state()).task?.liveCli, true);
    const savedRow = page.getByRole("button", { name: "Project inspection", exact: true });
    const share = async () => {
      await savedRow.click({ button: "right" });
      await page.locator(".history-action-popover:popover-open").getByRole("button", { name: "Share", exact: true }).click();
    };
    await share();
    await expect(page.locator(".history-action-popover:popover-open").getByRole("button", { name: "Share", exact: true })).toBeEnabled();
    assert.equal(await app.evaluate(() => (globalThis as typeof globalThis & { testShare?: string }).testShare), undefined,
      "cancel does not upload");
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false });
    });
    await share();
    await expect.poll(() => app!.evaluate(() => (globalThis as typeof globalThis & { copiedCodeShare?: string }).copiedCodeShare))
      .toBe(`https://tomverse.app/share/${"f".repeat(32)}?product=code`);
    const shared = await app.evaluate(() => (globalThis as typeof globalThis & { testShare?: string }).testShare);
    assert.deepEqual(JSON.parse(shared!).messages.map(({ role, content }: { role: string; content: string }) => [role, content]), [
      ["user", "Read the project"], ["assistant", "done: Read the project"],
    ]);
    const links = await page.evaluate(() => window.desktop.manageCodeShares({ action: "list" }));
    assert.equal(links?.[0]?.title, "Project inspection");
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false });
    });
    assert.deepEqual(await page.evaluate((token) => window.desktop.manageCodeShares({ action: "revokeLink", token }), links![0].token), []);
    await page.keyboard.press("Escape");
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false });
    });

    // Ask starts Codex read-only. It can request scoped writes in the conversation.
    await page.getByRole("button", { name: "New task", exact: true }).click();
    await expect(codeModelControl(page)).toContainText("Smart Adaptive");
    await chooseCli("GPT 6.2 Astra");
    await setPermission("ask");
    await send("Change the project");
    await expect(page.getByText("done: Change the project", { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(page.locator("summary", { hasText: "Codex starts in read-only mode and can request permission to write in this project." })).toBeAttached();
    assert.equal(sandbox((await seen()).args), "read-only");
    await expect.poll(async () => (await state()).busy).toBe(false);
    const writeCard = page.getByTestId("inline-approval");
    const decideProjectWrite = async (decision: "Allow once" | "Deny") => {
      await expect(writeCard.getByText("Allow project writes for this request?")).toBeVisible({ timeout: 30_000 });
      await expect(writeCard.getByText("Write write-approved.txt for this request.")).toBeVisible();
      await expect(writeCard.getByRole("button", { name: "Allow once", exact: true })).toHaveCount(0);
      const [decisionWindow] = await Promise.all([app!.waitForEvent("window"),
        writeCard.getByRole("button", { name: "Review Code action", exact: true }).click()]);
      await decide(decisionWindow, decision);
    };
    await send("Change the project [write-approval]");
    await decideProjectWrite("Deny");
    await expect(page.locator("summary", { hasText: "Project writes were not approved." })).toBeAttached();
    await assert.rejects(readFile(join(root, "write-approved.txt")), { code: "ENOENT" });
    await newTask();
    await chooseCli("GPT 6.2 Astra");
    await send("Change the project [write-approval]");
    await expect(writeCard).toBeVisible({ timeout: 30_000 });
    const beforeApproval = (await state()).task?.id;
    assert.ok(beforeApproval);
    await decideProjectWrite("Allow once");
    await expect(page.getByText("Wrote the file in this request.", { exact: true })).toBeVisible();
    assert.equal(await readFile(join(root, "write-approved.txt"), "utf8"), "Approved write fixture\n");
    assert.equal((await state()).task?.id, beforeApproval);
    assert.equal((await state()).permissions?.mode, "ask");
    assert.equal((await state()).task?.readOnly, false);
    await rm(join(root, "write-approved.txt"));
    await newTask();
    await chooseCli("GPT 6.2 Astra");
    await send("Change the project [write-approval]");
    await expect(writeCard).toBeVisible();
    assert.deepEqual(await page.evaluate(() => window.desktop.permissions({ action: "set-mode", mode: "read_only" })), { ok: true });
    await decideProjectWrite("Allow once");
    await expect(page.locator("summary", { hasText: "Project writes were not approved." })).toBeAttached();
    await assert.rejects(readFile(join(root, "write-approved.txt")), { code: "ENOENT" });

    await newTask();
    await page.evaluate(() => window.desktop.start({
      model: "provider-cli:openai", prompt: "Use the Codex default", mode: "ask",
      effort: "default", executionMode: "provider_cli", saveHistory: true,
    }));
    await expect(page.getByText("done: Use the Codex default", { exact: true })).toBeVisible();
    await expect(page.locator(".task-status")).toContainText("Codex · GPT 6 Luna");
    const defaultRun = (await seen()).args;
    assert.equal(defaultRun[defaultRun.indexOf("--model") + 1], "gpt-6-luna");
    assert.equal((await state()).task?.liveCliSelection, "provider-cli:openai");
    await newTask();
    await setPermission("auto_review");
    await send("Change the project with review");
    await expect(page.getByText("done: Change the project with review", { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(page.locator("summary", { hasText: "Auto review runs in Codex's project sandbox" })).toBeAttached();
    // The write modes run in a permission profile (the project writable, its credential files read-only), not --sandbox.
    assert.ok(!(await seen()).args.includes("--sandbox") && (await seen()).args.includes('default_permissions="tomverse"'));
    assert.ok(!(await seen()).args.includes("--approve-for-me"), "Codex's own reviewer is never used");

    await newTask();
    await chooseCli("GPT 6.2 Astra");
    await setPermission("read_only");
    await page.evaluate(() => window.desktop.remoteProject({ action: "set-enabled", enabled: true }));
    const sshApproval = page.getByTestId("inline-approval");
    await send("Check builder@devbox [ssh-task]");
    await expect(page.getByText("Read-only mode does not allow remote commands.", { exact: true })).toBeVisible();
    await expect(sshApproval).toHaveCount(0);
    assert.equal((await readFile(sshLog, "utf8")).trim(), "", "read-only mode cannot route SSH through the desktop");

    await newTask();
    await chooseCli("GPT 6.2 Astra");
    await setPermission("ask");
    const decideSsh = async (decision: "Allow once" | "Deny") => {
      const [window] = await Promise.all([
        app!.waitForEvent("window"),
        sshApproval.getByRole("button", { name: "Review Code action", exact: true }).click(),
      ]);
      await decide(window, decision);
    };
    await send("Check builder@devbox [ssh-task]");
    await expect(sshApproval.getByTestId("approval-remote-target")).toHaveText("builder@devbox");
    await decideSsh("Deny");
    await expect(page.getByText("The user declined the remote operation.", { exact: true })).toBeVisible();
    await expect(sshApproval).toHaveCount(0);
    assert.equal((await readFile(sshLog, "utf8")).trim(), "", "a denied action never connects to SSH");

    await newTask();
    await chooseCli("GPT 6.2 Astra");
    await send("Check builder@devbox [ssh-task]");
    await expect(sshApproval.getByTestId("approval-remote-target")).toHaveText("builder@devbox");
    await expect(sshApproval).toContainText("SSH fixture ready");
    assert.equal((await readFile(sshLog, "utf8")).trim(), "", "the CLI cannot start SSH before approval");
    await decideSsh("Allow once");
    await expect(page.getByText("Verified over SSH in the same Code task.", { exact: true })).toBeVisible();
    await expect(page.getByText(/```tomverse-ssh/)).toHaveCount(0);
    await newTask();
    await chooseCli("GPT 6.2 Astra");
    await send("Check the SSH server badauth [ssh-manual]");
    await expect(sshApproval.getByTestId("approval-remote-target")).toHaveText("badauth");
    await decideSsh("Allow once");
    await expect.poll(async () => (await state()).busy).toBe(false);
    const manualEntry = (await state()).task?.entries.findLast((entry) => entry.role === "assistant");
    const manual = manualEntry && "text" in manualEntry ? manualEntry.text : "";
    assert.match(manual, /ssh -- badauth/);
    assert.match(manual, /Send only the printed readiness line\./);
    await expect(page.locator(".entry--assistant").last()).toContainText("ssh -- badauth");

    // A saved task reopens from history with its messages, and reads as a provider CLI task.
    await newTask();
    await expect(page.getByText("done: Read the project", { exact: true })).toHaveCount(0);
    await page.getByRole("complementary", { name: "History" }).getByRole("button", { name: "Project inspection", exact: true }).click();
    await expect(page.getByText("done: Read the project", { exact: true })).toBeVisible();
    await expect(page.locator(".task-status")).toContainText("Runs on this computer with your own sign-in");
    const original = (await state()).task!;
    const originalHistory = (await state()).history.map(({ id }) => id);
    await setPermission("read_only");
    await page.getByRole("textbox", { name: "Code request" }).evaluate((textarea, encoded) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0))], "follow-up.png", { type: "image/png" }));
      textarea.dispatchEvent(new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }));
    }, "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==");
    await expect(page.locator(".attachment-draft .code-reference-thumb")).toBeVisible();
    await send("Explain the earlier answer with the image");
    await expect.poll(async () => (await state()).task?.entries.filter(({ role }) => role === "user").length).toBe(2);
    await expect.poll(async () => (await state()).busy, { timeout: 30_000 }).toBe(false);
    const continued = (await state()).task!;
    assert.equal(continued.id, original.id);
    assert.deepEqual((await state()).history.map(({ id }) => id), originalHistory);
    assert.match((await seen()).prompt, /"role":"assistant","text":"done: Read the project"/);
    assert.match((await seen()).prompt, /Current user request:\s*Explain the earlier answer with the image/);
    await expect(page.locator(".saved-attachments .code-reference-thumb")).toBeVisible();
    await newTask();
    await page.getByRole("complementary", { name: "History" }).getByRole("button", { name: "Project inspection", exact: true }).click();
    await expect(page.locator(".saved-attachments .code-reference-thumb")).toBeVisible();
    assert.equal((await state()).task?.id, original.id);

    // Claude Code in Allow all runs a command without the card (owner decision 2026-12-06), as Codex's full access does.
    await setPermission("allow_all");
    // Claude Code lists the catalogue's Anthropic model by its Tomverse name, with the CLI that runs it, not the CLI itself.
    await codeModelControl(page).click();
    await expect(codeModelPicker(page).locator('[data-model-id="provider-cli:anthropic"]')).toHaveCount(0);
    await expect(codeModelPicker(page).locator('[data-model-id="provider-cli:anthropic:claude-fixture-opus"]')).toContainText("Claude Code");
    await expect(codeModelPicker(page).locator('[data-model-id="provider-cli:anthropic:local:claude-fable-5-2[1m]"]')).toContainText("Fable 5.2");
    await page.keyboard.press("Escape");
    await chooseCli("Claude Fixture Opus");
    await send("Run the build");
    await expect(page.getByText("ran it", { exact: true }).last()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("code-approval-slot")).toBeHidden();
    run = await seen();
    assert.equal(run.response?.response.response.behavior, "allow");
    // The model runs by its provider's own id, read from the catalogue by the host.
    assert.equal(run.args[run.args.indexOf("--model") + 1], "claude-fixture-opus-upstream");
    assert.ok(run.args.includes("--restricted") && run.args.includes("--no-session-persistence"));
    assert.equal(run.args[run.args.indexOf("--tools") + 1], "Read,Glob,TodoWrite,Edit,Write,Bash,PowerShell".split(",").filter((tool) => tool !== "PowerShell" || process.platform === "win32").join(","));
    const allowed = run.args[run.args.indexOf("--allowedTools") + 1]?.split(",") ?? [];
    assert.ok(allowed.includes("Edit") && !allowed.includes("Bash") && !allowed.includes("PowerShell"));
    await expect.poll(async () => (await state()).busy).toBe(false);
    // Ask: the command comes to the card above the composer, which has its own WebContents.
    await setPermission("ask");
    const cardSlot = page.getByTestId("code-approval-slot");
    async function openCard() {
      const card = () => app!.windows().find((window) => !window.isClosed() && window.url().endsWith("/approval"));
      await expect.poll(() => !!card()).toBe(true);
      return card()!;
    }
    async function answerCard(label: string, note?: string) {
      const card = await openCard();
      if (note) await card.getByRole("textbox", { name: "Note to the model (optional)" }).fill(note);
      try { await card.getByRole("button", { name: label, exact: true }).click(); }
      catch (error) { if (!card.isClosed()) throw error; }
    }
    await send("Run the build again");
    await expect(cardSlot).toBeVisible();
    assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1, "the approval does not open another native window");
    assert.equal(await page.evaluate(() => typeof window.approvalHost), "undefined", "the main renderer cannot answer approvals");
    await expect((await openCard()).getByText("echo hi", { exact: true })).toBeVisible();
    const approvalBounds = () => app!.evaluate(({ BrowserWindow, WebContentsView }) => {
      const owner = BrowserWindow.getAllWindows()[0];
      return owner?.contentView.children.find((view) => view instanceof WebContentsView &&
        view.webContents.getURL().endsWith("/approval"))?.getBounds();
    });
    const pinned = await approvalBounds();
    assert.ok(pinned && pinned.width >= 400 && pinned.height >= 220, "the approval has room to review the command");
    const approvalId = (await state()).taskApproval!.id;
    await page.evaluate((id) => window.desktop.layoutCodeApproval(id, { x: 10, y: 10, width: 480, height: 230 }), approvalId);
    assert.deepEqual(await approvalBounds(), pinned, "the main renderer cannot move an already placed approval");
    await page.evaluate((id) => window.desktop.layoutCodeApproval(id, { x: 10, y: 10, width: 50, height: 40 }), approvalId);
    assert.deepEqual(await approvalBounds(), pinned, "the main renderer cannot crop an already placed approval");
    await expect(page.locator(".task-status")).toContainText("Claude Code · Claude Fixture Opus");
    assert.equal((await state()).taskApproval?.canRemember, false, "a shell command cannot be remembered");
    await answerCard("Skip and send note", "Continue with project files instead.");
    await expect(page.getByText(/denied: The person declined this action in Tomverse Desktop/)).toBeVisible({ timeout: 30_000 });
    // The note about a CLI's own rules is for the ACP CLIs that have some; Claude Code has none.
    await expect(page.locator("summary", { hasText: "under its own rules" })).toHaveCount(0);
    run = await seen();
    assert.equal(run.response?.response.response.behavior, "deny");
    assert.match(String(run.response?.response.response.message), /Continue with project files instead/);
    await expect.poll(async () => (await state()).busy).toBe(false);
    await send("Run the build once more");
    await answerCard("Allow once");
    await expect(page.getByText("ran it", { exact: true }).last()).toBeVisible({ timeout: 30_000 });
    await expect(page.locator("code", { hasText: "docs/new.md" }).last()).toBeAttached();
    assert.equal((await seen()).response?.response.response.behavior, "allow");

    await expect.poll(async () => (await state()).busy).toBe(false);
    await send("Read exactly the same project file twice [repeat-read]");
    await expect.poll(async () => (await state()).taskApproval?.explanation).toContain("notes.txt");
    await answerCard("Auto-allow this file for this run");
    await expect.poll(async () => (await state()).taskApproval?.explanation).toContain("other.txt");
    await answerCard("Skip action");
    await expect(page.getByText("Read checks complete.", { exact: true })).toBeVisible({ timeout: 30_000 });
    const reads = JSON.parse(await readFile(record, "utf8")).reads;
    assert.deepEqual(reads, ["allow", "allow", "deny"]);

    // Claude Code, Read only: no tool but the three readers, and no approvals at all.
    await newTask();
    await setPermission("read_only");
    await chooseCodeModel(page, { model: "provider-cli:anthropic:local:claude-fable-5-2[1m]" });
    await expect(codeModelControl(page)).toContainText("Fable 5.2");
    await rm(record, { force: true });
    await send("Read the project with Claude");
    await expect.poll(async () => { try { return (await seen()).prompt; } catch { return ""; } }, { timeout: 30_000 }).toBe("Read the project with Claude");
    const readOnly = await seen();
    assert.equal(readOnly.args[readOnly.args.indexOf("--model") + 1], "claude-fable-5-2[1m]");
    assert.equal(readOnly.args[readOnly.args.indexOf("--tools") + 1], "Read,Glob,TodoWrite");
    assert.equal(readOnly.args[readOnly.args.indexOf("--permission-prompts") + 1], "none");
    // The fake still asks; with no approver and no prompts allowed, the answer is a denial.
    assert.equal(readOnly.response?.response.response.behavior, "deny");

    // Z.ai CLI (via Claude Code): offered once the Coding Plan key is saved in Settings. It runs the same Claude Code file with Z.ai's
    // endpoint, the key and a settings folder of its own in its environment; the key is never shown again or on the command line.
    await expect.poll(async () => (await state()).busy, { timeout: 30_000 }).toBe(false);
    await rail.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("button", { name: "Development CLIs", exact: true }).click();
    const zaiSection = page.getByRole("region", { name: "Z.ai CLI (via Claude Code)" });
    await zaiSection.getByLabel("Z.ai API key").fill(sampleZai);
    await zaiSection.getByRole("button", { name: "Save key" }).click();
    await expect(zaiSection.getByRole("status")).toHaveText(/Key saved on this device, encrypted\.|Key kept for this session only/);
    await expect(zaiSection.getByLabel("Z.ai API key")).toHaveValue("");
    await expect.poll(async () => (await state()).providerCliExec).toEqual(["openai", "anthropic", "zai"]);
    assert.ok(!JSON.stringify(await state()).includes(sampleZai), "the window never holds the key");
    await rail.getByRole("button", { name: "Code", exact: true }).click();
    await chooseCodeModel(page, { model: "provider-cli:zai" });
    await expect(codeModelControl(page)).toContainText("Z.ai CLI (via Claude Code)");
    await rm(record, { force: true });
    await send("Read the project on Z.ai");
    await expect.poll(async () => { try { return (await seen()).prompt; } catch { return ""; } }, { timeout: 30_000 }).toContain("Current user request:\nRead the project on Z.ai");
    const zaiRun = await seen();
    for (const name of ["ANTHROPIC_BASE_URL", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CONFIG_DIR"]) assert.ok(zaiRun.env.includes(name), name);
    assert.ok(!zaiRun.args.some((arg) => arg.includes(sampleZai)));
    assert.equal(zaiRun.args[zaiRun.args.indexOf("--tools") + 1], "Read,Glob,TodoWrite");
    await expect.poll(async () => (await state()).busy, { timeout: 30_000 }).toBe(false);
    await page.evaluate(() => window.desktop.removeZaiKey());
    await expect.poll(async () => (await state()).providerCliExec).toEqual(["openai", "anthropic"]);

    // Stop ends the CLI and its child.
    await newTask();
    await chooseCli("GPT 6.2 Astra");
    await picker.click();
    await page.getByTestId("permission-item-allow_all").click();
    await page.getByTestId("permission-allow-all-accept").click();
    await expect(picker).toHaveAttribute("data-mode", "allow_all");
    await send("Wait for a long time [hang]");
    await expect.poll(async () => { try { return JSON.parse(await readFile(pidFile, "utf8")).child as number; } catch { return 0; } }, { timeout: 30_000 }).toBeGreaterThan(0);
    await expect(page.locator(".task-status")).toContainText("Codex · GPT 6.2 Astra");
    await expect(page.locator("summary", { hasText: /^The CLI runs in the project sandbox/ })).toBeVisible();
    const pids = JSON.parse(await readFile(pidFile, "utf8")) as { parent: number; child: number };
    assert.ok(alive(pids.parent) && alive(pids.child));
    await page.getByRole("button", { name: "Stop Code task", exact: true }).click();
    await expect.poll(async () => (await state()).task?.status, { timeout: 60_000 }).toBe("stopped");
    assert.ok(await dead(pids.parent), "the CLI stopped");
    assert.ok(await dead(pids.child), "its child stopped");
    await rm(pidFile);

    // Mistral Vibe (an ACP CLI): its own installed executable, trusted by the person, runs a task in the project. Ask puts the CLI's
    // request on the same approval card, a denial reaches the CLI, and Read only denies without a card.
    await newTask();
    assert.deepEqual(await page.evaluate((input) => window.desktop.trustCliPath(input), { provider: "mistral" as const, path: vibe }), { status: "userTrusted" });
    await expect.poll(async () => (await state()).providerCliExec).toEqual(["openai", "anthropic", "mistral"]);
    await expect.poll(async () => (await state()).providerCliModels?.mistral?.map(({ id }) => id)).toContain("vibe/large");
    await chooseCodeModel(page, { model: "provider-cli:mistral:local:vibe/large" });
    await expect(codeModelControl(page)).toContainText("Vibe Large");
    const outcomes = async () => (JSON.parse(await readFile(record, "utf8")) as { args: string[]; env: string[]; cwd: string; outcomes: Array<{ outcome: { optionId?: string } }>;
      initialize: { clientCapabilities: unknown }; configSets: Array<{ configId: string; value: string }> });
    await setPermission("ask");
    await rm(record, { force: true });
    await send("Run the tool [simple]");
    const vibeCard = await openCard();
    await expect(vibeCard.getByText("echo hi", { exact: true })).toBeVisible();
    assert.equal((await state()).taskApproval?.canRemember, false);
    await answerCard("Skip action");
    await expect(page.getByText("I will work. denied it", { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(page.locator("summary", { hasText: "under its own rules" })).toBeAttached();
    const vibeRun = await outcomes();
    assert.equal(vibeRun.outcomes[0]!.outcome.optionId, "reject");
    assert.deepEqual(vibeRun.configSets, [{ configId: "model", value: "vibe/large" }]);
    assert.deepEqual(vibeRun.args, []);
    assert.ok(vibeRun.env.every((name) => !/^TOMVERSE_|^ELECTRON|TOKEN|KEY/i.test(name)), "no Tomverse or secret variable reaches the CLI");
    assert.deepEqual(vibeRun.initialize.clientCapabilities, { fs: { readTextFile: false, writeTextFile: false }, terminal: false });
    await expect.poll(async () => (await state()).busy, { timeout: 30_000 }).toBe(false);
    await send("Run the tool again [simple]");
    await answerCard("Allow once");
    await expect(page.getByText("I will work. ran it", { exact: true })).toBeVisible({ timeout: 30_000 });
    assert.equal((await outcomes()).outcomes[0]!.outcome.optionId, "allow");
    await expect.poll(async () => (await state()).busy, { timeout: 30_000 }).toBe(false);
    await setPermission("read_only");
    await send("Run the tool in read only [simple]");
    await expect.poll(async () => (await state()).task?.entries.filter(({ role }) => role === "user").length).toBe(3);
    await expect.poll(async () => (await state()).busy, { timeout: 30_000 }).toBe(false);
    await expect(page.getByText("I will work. denied it", { exact: true }).last()).toBeVisible({ timeout: 30_000 });
    assert.equal((await outcomes()).outcomes[0]!.outcome.optionId, "reject");
    await expect.poll(async () => (await state()).busy, { timeout: 30_000 }).toBe(false);

    // The one route was the legacy Smart Adaptive follow-up. Manual CLI turns never call it.
    assert.equal(gateway.requests.filter(({ url }) => url === "/api/code/v1/route").length, 1);
    assert.equal(gateway.completions.length, 0);
    assert.deepEqual(gateway.requests.filter(({ url }) => !url.startsWith("/api/code/v1/models") && url !== "/api/code/v1/route").map(({ url }) => url), []);
    await newTask();
    await chooseCodeModel(page, { model: "smart-adaptive" });
    await expect(codeModelControl(page)).toContainText("Smart Adaptive");
    await send("Route to Vibe [simple]");
    await expect.poll(async () => (await state()).task?.title, { timeout: 30_000 }).toBe("Route to Vibe [simple]");
    await expect(page.getByText("I will work. denied it", { exact: true }).last()).toBeVisible({ timeout: 30_000 });
    await expect.poll(async () => (await state()).busy, { timeout: 30_000 }).toBe(false);
    assert.deepEqual((await outcomes()).configSets, [{ configId: "model", value: "vibe/large" }]);
    await expect(page.locator(".task-status")).toContainText("Mistral Vibe · Vibe Large");
    await expect(codeModelControl(page)).toHaveText("Smart Adaptive");
    await codeModelControl(page).click();
    await expect(codeModelPicker(page).getByRole("switch", { name: "Smart Adaptive", exact: true })).toBeChecked();
    await codeModelPicker(page).getByTestId("model-picker-done").click();
    assert.equal(gateway.completions.length, 0);
    const routedTaskId = (await state()).task?.id;
    await setPermission("allow_all");
    await send("Run the regression [test-handoff]");
    await expect.poll(async () => (await state()).task?.entries.filter(({ role }) => role === "user").length).toBe(2);
    await expect.poll(async () => (await state()).busy, { timeout: 30_000 }).toBe(false);
    assert.equal((await state()).task?.id, routedTaskId);
    assert.equal(gateway.requests.filter(({ url }) => url === "/api/code/v1/route").length, 3);
    assert.equal((await seen()).args.includes("fixture-codex"), true);
    await expect(page.locator(".answer-source").first()).toContainText("Mistral Vibe · Vibe Large");
    await expect(page.locator(".answer-source").last()).toHaveText("Codex · Fixture Codex");
    await newTask();
    await page.evaluate((id) => window.desktop.openHistory(id!), routedTaskId);
    await expect(page.locator(".answer-source").last()).toHaveText("Codex · Fixture Codex");
    await setPermission("read_only");
    await send("Route to a Claude catalogue alias");
    await expect.poll(async () => (await state()).task?.entries.filter(({ role }) => role === "user").length).toBe(3);
    await expect.poll(async () => (await state()).busy, { timeout: 30_000 }).toBe(false);
    assert.equal((await state()).task?.id, routedTaskId);
    assert.equal((await state()).history.filter(({ id }) => id === routedTaskId).length, 1);
    assert.match((await seen()).prompt, /Run the regression/);
    assert.match((await seen()).prompt, /src\/a\.ts/);
    assert.match((await seen()).prompt, /"command":"npm test","state":"failed","exitCode":1/);
    await expect(page.locator(".answer-source").last()).toHaveText("Claude Code · Fable 5.2");
    await newTask();
    await page.evaluate((id) => window.desktop.openHistory(id!), routedTaskId);
    await expect(page.locator(".answer-source").first()).toContainText("Mistral Vibe · Vibe Large");
    await expect(page.locator(".answer-source").last()).toHaveText("Claude Code · Fable 5.2");
    await expect(codeModelControl(page)).toHaveText("Smart Adaptive");
    await newTask();
    await send("Route to the API");
    await expect(page.getByText(/No connected CLI model can run this request/)).toBeVisible();
    assert.equal(gateway.completions.length, 0);
    await page.getByRole("button", { name: "Use Tomverse API", exact: true }).click();
    await chooseCodeModel(page, { model: "fake-coder" });
    await send("Route to the API");
    await expect(page.getByText("Executed through the API.", { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect.poll(async () => (await state()).busy, { timeout: 30_000 }).toBe(false);
    assert.deepEqual(gateway.completions.map(({ body }) => body.model), ["fake-coder"]);
    const choices = gateway.requests.filter(({ url }) => url === "/api/code/v1/route");
    assert.equal(choices.length, 5);
    const { localModelIds, ...vibeChoice } = choices[1]?.body as { localModelIds?: string[] };
    assert.deepEqual(vibeChoice, { messages: [{ role: "user", content: "Route to Vibe [simple]" }],
      localClis: ["openai", "anthropic", "mistral"], nameableOnly: true });
    // A new task is routed only among the models the connected CLIs can run: Vibe lists vibe/large, not vibe/newer.
    assert.ok(localModelIds?.includes(vibeModel.id) && localModelIds.includes(catalogueAlias.id) && !localModelIds.includes(absentModel.id));
    await newTask();
    await page.evaluate(() => window.desktop.setCodeExecutionPreference("provider_cli"));
    await chooseCodeModel(page, { model: "smart-adaptive" });
    await send("Route to a Claude catalogue alias");
    await expect.poll(async () => (await state()).task?.title).toBe("Route to a Claude catalogue alias");
    await expect.poll(async () => (await state()).busy, { timeout: 30_000 }).toBe(false);
    assert.equal((await state()).task?.liveCli, true);
    const aliasArgs = (await seen()).args;
    assert.equal(aliasArgs[aliasArgs.indexOf("--model") + 1], "claude-fable-5-2");
    assert.deepEqual(gateway.completions.map(({ body }) => body.model), ["fake-coder"]);
    await newTask();
    await send("Route to a model missing from the CLI");
    await expect(page.getByText(/No connected CLI model can run this request/)).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Code request" })).toHaveValue("Route to a model missing from the CLI");
    assert.deepEqual(gateway.completions.map(({ body }) => body.model), ["fake-coder"]);

    // Adding a project rule creates a protected .tomverse directory. Do this after checking the other CLI adapters.
    await newTask();
    await chooseCli("GPT 6.2 Astra");
    await setPermission("ask");
    const denyPatch = { effect: "deny", tool: "apply_patch" } as const;
    assert.deepEqual(await page.evaluate((rule) => window.desktop.permissions({ action: "add-rule", scope: "project", rule }), denyPatch), { ok: true });
    await send("Change the project [write-approval]");
    await expect(page.locator("summary", { hasText: "Project writes were not approved." })).toBeAttached();
    await expect(writeCard).toHaveCount(0);
    await assert.rejects(readFile(join(root, "write-approved.txt")), { code: "ENOENT" });

    // A new task is independently routed while the earlier CLI is still running, even in the same project.
    const git = (...args: string[]) => execFileSync("git", ["-C", root, ...args], { stdio: "ignore", windowsHide: true });
    git("init");
    git("add", "--", "notes.txt");
    git("-c", "user.name=Desktop fixture", "-c", "user.email=desktop@example.com", "-c", "commit.gpgsign=false", "commit", "-m", "Initial notes");
    await newTask();
    await chooseCli("GPT 6.2 Astra");
    await setPermission("allow_all");
    const first = "Keep Codex running [hang]";
    const second = "Route to a Claude catalogue alias [hang]";
    const readPids = async () => { try {
      return JSON.parse(await readFile(pidFile, "utf8")) as { parent: number; child: number };
    } catch { return null; } };
    const sidebar = page.getByRole("complementary", { name: "History" });
    const firstRow = sidebar.locator("button.code-history-title").filter({ hasText: first });
    const secondRow = sidebar.locator("button.code-history-title").filter({ hasText: second });
    const startNew = page.getByRole("button", { name: "New task", exact: true });
    const stopCurrent = page.getByRole("button", { name: "Stop Code task", exact: true });
    await send(first);
    await expect.poll(async () => (await readPids())?.parent ?? 0).toBeGreaterThan(0);
    const firstProcess = (await readPids())!;
    assert.equal((await state()).task?.root, await realpath(root));
    await expect(firstRow).toBeVisible();
    await expect(startNew).toBeEnabled();
    await startNew.click();
    await expect(codeModelControl(page)).toHaveText("Smart Adaptive");
    await send(second);
    try {
      await expect(secondRow).toBeVisible();
      await expect(secondRow).toBeDisabled();
      await expect(page.getByRole("textbox", { name: "Code request" })).toHaveValue("");
      await expect(page.getByTestId("pending-code-send").getByRole("status")).toHaveText("Starting");
      await expect.poll(async () => (await state()).activeCodeRuns?.length).toBe(1);
      assert.equal((await readPids())?.parent, firstProcess.parent);
    } finally {
      releaseParallelRoute();
    }
    await expect.poll(async () => (await readPids())?.parent ?? firstProcess.parent).not.toBe(firstProcess.parent);
    const secondProcess = (await readPids())!;
    await expect.poll(async () => (await state()).activeCodeRuns?.length).toBe(2);
    const other = (await state()).task!;
    assert.equal(other.liveCliModel, "Fable 5.2");
    assert.ok(other.worktree && other.root === other.worktree.path && other.root !== await realpath(root));
    assert.equal((await seen()).cwd, other.root);
    assert.equal(await readFile(join(other.root, "notes.txt"), "utf8"), "Project notes\n");
    assert.ok(alive(firstProcess.parent) && alive(secondProcess.parent), "both CLI processes are live");
    assert.deepEqual(gateway.requests.filter(({ url }) => url === "/api/code/v1/route").at(-1)?.body.messages,
      [{ role: "user", content: second }]);
    await expect(secondRow).toHaveAttribute("aria-current", "page");
    await firstRow.click();
    await expect(firstRow).toHaveAttribute("aria-current", "page");
    await stopCurrent.click();
    await expect.poll(async () => (await state()).task?.status).toBe("stopped");
    assert.ok(await dead(firstProcess.parent) && await dead(firstProcess.child), "stop only ends the selected task's process tree");
    assert.ok(alive(secondProcess.parent) && alive(secondProcess.child), "the other task keeps running");
    await secondRow.click();
    await stopCurrent.click();
    await expect.poll(async () => (await state()).task?.status).toBe("stopped");
    assert.ok(await dead(secondProcess.parent) && await dead(secondProcess.child));
    await expect.poll(async () => (await state()).history.find(({ id }) => id === other.id)?.status).toBe("stopped");
    await newTask();
    await secondRow.click();
    await expect.poll(async () => (await state()).task?.id).toBe(other.id);
    assert.equal((await state()).task?.worktree?.path, other.root);
    await rm(pidFile);

    // Closing the app while a task runs ends the CLI tree too.
    await newTask();
    await chooseCli("GPT 6.2 Astra");
    await send("Wait again [hang]");
    await expect.poll(async () => { try { return JSON.parse(await readFile(pidFile, "utf8")).child as number; } catch { return 0; } }, { timeout: 30_000 }).toBeGreaterThan(0);
    const open = JSON.parse(await readFile(pidFile, "utf8")) as { parent: number; child: number };
    assert.ok(alive(open.parent) && alive(open.child));
    const activeId = (await state()).task?.id;
    await page.getByTestId("create-project-sidebar").click();
    await page.getByTestId("project-existing-folder").click();
    await expect.poll(async () => (await state()).root).toBe(await realpath(otherProject));
    await expect(page.getByRole("region", { name: "other-project", exact: true })).toBeVisible();
    const running = page.getByRole("region", { name: "project", exact: true }).locator("button.code-history-title")
      .filter({ hasText: "Wait again [hang]" });
    await expect(running).toBeVisible();
    assert.ok(alive(open.parent) && alive(open.child), "changing project does not stop the CLI or its child");
    await running.click();
    await expect.poll(async () => (await state()).task?.id).toBe(activeId);
    await expect.poll(async () => (await state()).busy).toBe(true);
    await app.close().catch(() => undefined);
    closed = true;
    assert.ok(await dead(open.parent), "the CLI stopped with the app");
    assert.ok(await dead(open.child), "its child stopped with the app");

    assert.equal(gateway.completions.length, 1, "Only the explicitly submitted API request sends a completion");
  } finally {
    releaseParallelRoute();
    if (!closed) await app?.close().catch(() => undefined);
    await gateway.stop().catch(() => undefined);
    await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 120 }).catch(() => undefined);
  }
}

