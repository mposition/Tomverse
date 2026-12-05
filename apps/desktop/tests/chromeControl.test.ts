import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { browserAgentRequest, type BrowserAgentReply } from "../../tomverse-cli/src/browser-tools";
import { browserCommand } from "../src/browser-contract";
import type { Task } from "../src/contract";
import { CHROME_AGENT_TAB, createBrowserAgentBridge, type BridgeDeps, type BridgeRun } from "../src/host/browser-agent-bridge";
import { createChromeDriver } from "../src/host/chrome-driver";
import type { ChromeEvent } from "../src/host/chrome-link";
import { CHROME_EXTENSION_ID, CHROME_HOST_NAME, MAX_TO_CHROME } from "../src/host/chrome-protocol";
import { CHROME_REGISTRY_KEY, chromeHostFiles, hostManifest, launcherText, registerChromeHost, unregisterChromeHost, type RegistrationIo } from "../src/host/chrome-registration";
import { createChromeTarget } from "../src/host/chrome-target";
import { chromeAskText, chromeFeed, copyHostProgram, removeHostPrograms } from "../src/host/chrome-wiring";

const runId = "run-1";
const taskId = "s-20261205-000000-aaaaaa";

/** A fake extension: the commands it was sent, the page its tab is on, and the events it would report. */
function fakeExtension(start = { url: "http://localhost:3000/", title: "Fixture" }) {
  const calls: Array<{ cmd: string; args: Record<string, unknown> }> = [];
  const page = { url: start.url, title: start.title, loading: false };
  let connected = true;
  let onInput: ((args: Record<string, unknown>) => void) | undefined;
  const call = async (cmd: string, args: Record<string, unknown> = {}) => {
    calls.push({ cmd, args });
    if (!connected) throw new Error("not connected");
    if (cmd === "open") { page.url = String(args.url); return { ...page, width: 800, height: 600 }; }
    if (cmd === "where") return { ...page, width: 800, height: 600 };
    if (cmd === "evaluate") {
      const expression = String(args.expression);
      if (expression.includes("controls")) return { title: page.title, text: "Hello from " + page.url, controls: ['[button] "Save" -> #save'] };
      if (expression.includes("scrollIntoView") && expression.includes("elementFromPoint")) return { x: 10, y: 20, matches: 1, tag: "button", name: "Save" };
      return true;
    }
    if (cmd === "input") { onInput?.(args); return true; }
    if (cmd === "cdp") return { data: "iVBORw0KGgo=" };
    if (cmd === "release") return true;
    throw new Error("unknown " + cmd);
  };
  return { calls, page, call, link: { call: (cmd: string, args?: Record<string, unknown>) => call(cmd, args), connected: () => connected },
    disconnect: () => { connected = false; }, onInput: (handler: (args: Record<string, unknown>) => void) => { onInput = handler; } };
}

function harness(options: { chrome?: boolean; web?: boolean; mayAct?: () => boolean } = {}) {
  const extension = fakeExtension();
  let chromeOn = options.chrome ?? true;
  let run: BridgeRun = { runId, taskId, running: true, toolsGiven: true, suspended: false, scope: "scope-a" };
  const replies: Array<{ requestId: string; reply: BrowserAgentReply }> = [];
  const panelOpens: string[] = [];
  const late: { bridge?: ReturnType<typeof createBrowserAgentBridge> } = {};
  const target = createChromeTarget({ link: extension.link, enabled: () => chromeOn, onTakenBack: () => late.bridge?.chromeCommand("stop") });
  const deps: BridgeDeps = {
    enabled: () => true, webEnabled: () => options.web ?? false, run: () => run, tab: () => undefined, tabs: () => [],
    open: async (_tab, url) => { panelOpens.push(url); throw new Error("no panel in this test"); },
    publish: () => undefined, publishPick: () => undefined, reply: (_run, requestId, reply) => { replies.push({ requestId, reply }); },
    clean: (text) => text, ...(options.mayAct ? { mayAct: options.mayAct } : {}), chrome: target,
  };
  const bridge = late.bridge = createBrowserAgentBridge(deps);
  let counter = 0;
  const ask = async (request: unknown) => {
    const requestId = "req-" + counter++;
    await bridge.handle({ runId, requestId, request });
    return replies.find((entry) => entry.requestId === requestId)?.reply;
  };
  return { bridge, extension, target, ask, panelOpens, setChrome: (on: boolean) => { chromeOn = on; }, setRun: (next: Partial<BridgeRun>) => { run = { ...run, ...next }; } };
}

test("navigate takes target chrome; any other target is not a request", () => {
  assert.equal(browserAgentRequest.safeParse({ tool: "navigate", url: "http://localhost:3000/", target: "chrome" }).success, true);
  assert.equal(browserAgentRequest.safeParse({ tool: "navigate", url: "http://localhost:3000/", target: "panel" }).success, false);
  assert.equal(browserAgentRequest.safeParse({ tool: "read", mode: "text", target: "chrome" }).success, false, "only navigate chooses the browser");
  assert.equal(browserCommand.safeParse({ type: "agent-chrome", enabled: true }).success, true);
  assert.equal(browserCommand.safeParse({ type: "agent-chrome" }).success, false);
});

test("with Chrome on, browser_navigate in chrome opens the agent's own Chrome tab and the other tools follow it there", async () => {
  const h = harness();
  const opened = await h.ask({ tool: "navigate", url: "http://localhost:3000/", target: "chrome" });
  assert.equal(opened?.status, "ok");
  assert.deepEqual(h.panelOpens, [], "the panel is not used");
  assert.equal(h.extension.calls[0]!.cmd, "open");
  assert.equal(h.bridge.agentTab(), CHROME_AGENT_TAB);
  const read = await h.ask({ tool: "read", mode: "text" });
  assert.equal(read?.status, "ok");
  assert.match((read as { text: string }).text, /Hello from http:\/\/localhost:3000\//);
  assert.equal(h.bridge.chromeControl(), "active");
});

test("with Chrome off, a request for Chrome is refused and nothing reaches the extension", async () => {
  const h = harness({ chrome: false });
  const reply = await h.ask({ tool: "navigate", url: "http://localhost:3000/", target: "chrome" });
  assert.equal(reply?.status, "error");
  assert.match((reply as { message: string }).message, /not turned on/);
  assert.deepEqual(h.extension.calls, []);
});

test("Chrome follows the same address rules: public sites only with the web switch, nothing else at all", async () => {
  const h = harness();
  for (const url of ["https://example.com/", "file:///etc/hosts", "http://192.168.0.2:3000/", "chrome://settings/"]) {
    const reply = await h.ask({ tool: "navigate", url, target: "chrome" });
    assert.equal(reply?.status, "error", url);
  }
  assert.deepEqual(h.extension.calls, []);
  const web = harness({ web: true });
  assert.equal((await web.ask({ tool: "navigate", url: "https://example.com/", target: "chrome" }))?.status, "ok");
});

test("a local Chrome tab stays on the origin it opened; a page that moved elsewhere is not read", async () => {
  const h = harness();
  await h.ask({ tool: "navigate", url: "http://localhost:3000/", target: "chrome" });
  h.extension.page.url = "http://localhost:4000/";
  const reply = await h.ask({ tool: "read", mode: "text" });
  assert.equal(reply?.status, "error");
  assert.match((reply as { message: string }).message, /no longer on a site/);
});

test("clicking in Chrome carries the approved page to the extension and stops in Read only", async () => {
  let acting = true;
  const h = harness({ mayAct: () => acting });
  await h.ask({ tool: "navigate", url: "http://localhost:3000/", target: "chrome" });
  const clicked = await h.ask({ tool: "click", selector: "#save", origin: "http://localhost:3000", url: "http://localhost:3000/" });
  assert.equal(clicked?.status, "ok");
  const inputs = h.extension.calls.filter((entry) => entry.cmd === "input");
  assert.equal(inputs.length, 3, "move, press, release");
  for (const input of inputs) assert.deepEqual(input.args.expect, { origin: "http://localhost:3000", url: "http://localhost:3000/" });
  acting = false;
  const before = h.extension.calls.length;
  const refused = await h.ask({ tool: "click", selector: "#save", origin: "http://localhost:3000", url: "http://localhost:3000/" });
  assert.equal(refused?.status, "error");
  assert.match((refused as { message: string }).message, /Read only/);
  assert.equal(h.extension.calls.slice(before).filter((entry) => entry.cmd === "input").length, 0);
});

test("a navigation the extension reports during a click stops the rest of it", async () => {
  const extension = fakeExtension();
  const driver = createChromeDriver((cmd, args) => extension.call(cmd, args));
  await driver.open("http://localhost:3000/", AbortSignal.timeout(5_000));
  let presses = 0;
  extension.onInput((args) => {
    const params = args.params as { type: string };
    if (params.type === "mousePressed") { presses += 1; driver.onEvent({ t: "event", event: "navigating", url: "http://localhost:3000/other" } as ChromeEvent); }
  });
  const reply = await driver.click("#save", "http://localhost:3000", AbortSignal.timeout(5_000), "http://localhost:3000/");
  assert.equal(presses, 1);
  assert.equal(reply.status, "error");
  assert.match((reply as { message: string }).message, /started moving/);
  assert.equal(extension.calls.filter((entry) => entry.cmd === "input").length, 2, "the release is not sent to the next page");
});

test("the extension's own MOVED refusal is reported as a moved page, not as success", async () => {
  const extension = fakeExtension();
  const driver = createChromeDriver(async (cmd, args) => {
    if (cmd === "input") throw new Error("MOVED: another page.");
    return extension.call(cmd, args);
  });
  await driver.open("http://localhost:3000/", AbortSignal.timeout(5_000));
  const reply = await driver.click("#save", "http://localhost:3000", AbortSignal.timeout(5_000), "http://localhost:3000/");
  assert.equal(reply.status, "error");
  assert.match((reply as { message: string }).message, /another page than the one the user approved/);
});

test("the person taking the Chrome tab back stops the agent until they resume", async () => {
  const h = harness();
  await h.ask({ tool: "navigate", url: "http://localhost:3000/", target: "chrome" });
  h.target.onEvent({ t: "event", event: "detached", reason: "canceled_by_user" });
  assert.equal(h.bridge.chromeControl(), "stopped");
  const reply = await h.ask({ tool: "read", mode: "text" });
  assert.match((reply as { message: string }).message, /took control/);
  h.bridge.chromeCommand("resume");
  assert.equal((await h.ask({ tool: "read", mode: "text" }))?.status, "ok");
});

test("an extension that is not connected is named in the reply, so the agent can tell the person", async () => {
  const h = harness();
  h.extension.disconnect();
  const reply = await h.ask({ tool: "navigate", url: "http://localhost:3000/", target: "chrome" });
  assert.equal(reply?.status, "error");
  assert.match((reply as { message: string }).message, /Chrome extension is not connected/);
});

test("browser_navigate without chrome moves the agent back to the panel and lets go of its Chrome tab", async () => {
  const h = harness();
  await h.ask({ tool: "navigate", url: "http://localhost:3000/", target: "chrome" });
  await h.ask({ tool: "navigate", url: "http://localhost:3000/" });
  assert.deepEqual(h.panelOpens, ["http://localhost:3000/"]);
  assert.ok(h.extension.calls.some((entry) => entry.cmd === "release"));
  assert.equal(h.bridge.chromeControl(), null);
});

test("a stale task drops its Chrome tab without closing a panel tab", async () => {
  const h = harness();
  await h.ask({ tool: "navigate", url: "http://localhost:3000/", target: "chrome" });
  h.setRun({ taskId: "s-20261205-000000-bbbbbb" });
  assert.equal(h.bridge.dropStale(), undefined);
  assert.ok(h.extension.calls.some((entry) => entry.cmd === "release"));
});

function fakeIo(platform: NodeJS.Platform) {
  const files = new Map<string, string>();
  const removed: string[] = [];
  const reg: string[][] = [];
  const io: RegistrationIo = {
    platform, userData: platform === "win32" ? "C:\\Users\\t\\AppData\\Roaming\\Tomverse" : "/home/t/.config/Tomverse", home: platform === "win32" ? "C:\\Users\\t" : "/home/t",
    mkdir: () => undefined, writeFile: (path, text) => { files.set(path, text); }, remove: (path) => { removed.push(path); },
    reg: async (args) => { reg.push(args); },
  };
  return { io, files, removed, reg };
}

test("turning Chrome on registers one host for this user only, allowing only the Tomverse extension", async () => {
  const fake = fakeIo("win32");
  const command = { file: "C:\\Program Files\\Tomverse\\electron.exe", args: ["C:\\Program Files\\Tomverse\\chrome-host.cjs"], env: { ELECTRON_RUN_AS_NODE: "1" } };
  const files = await registerChromeHost(fake.io, command, CHROME_EXTENSION_ID);
  assert.equal(fake.reg.length, 1);
  assert.deepEqual(fake.reg[0], ["add", CHROME_REGISTRY_KEY, "/ve", "/t", "REG_SZ", "/d", files.manifest, "/f"]);
  assert.match(CHROME_REGISTRY_KEY, /^HKCU\\/, "never the machine-wide hive");
  const manifest = JSON.parse(fake.files.get(files.manifest)!);
  assert.deepEqual(manifest, hostManifest(files.launcher, CHROME_EXTENSION_ID));
  assert.deepEqual(manifest.allowed_origins, [`chrome-extension://${CHROME_EXTENSION_ID}/`]);
  assert.equal(manifest.name, CHROME_HOST_NAME);
  const launcher = fake.files.get(files.launcher)!;
  assert.match(launcher, /set "ELECTRON_RUN_AS_NODE=1"/);
  assert.match(launcher, /"C:\\Program Files\\Tomverse\\electron\.exe" "C:\\Program Files\\Tomverse\\chrome-host\.cjs" "--session" ".*session\.json" %\*/);

  await unregisterChromeHost(fake.io);
  assert.deepEqual(fake.reg[1], ["delete", CHROME_REGISTRY_KEY, "/f"]);
  assert.deepEqual(new Set(fake.removed), new Set([files.manifest, files.launcher, files.session]));
});

test("on macOS and Linux the manifest goes to Chrome's own per-user folder", async () => {
  for (const platform of ["darwin", "linux"] as const) {
    const fake = fakeIo(platform);
    const files = chromeHostFiles(fake.io);
    assert.ok(files.manifest.includes(platform === "darwin" ? "Library" : ".config"), platform);
    await registerChromeHost(fake.io, { file: "/opt/tomverse/host", args: [] }, CHROME_EXTENSION_ID);
    assert.deepEqual(fake.reg, []);
    assert.match(fake.files.get(files.launcher)!, /^#!\/bin\/sh\nexec "\/opt\/tomverse\/host" "--session" ".*" "\$@"/);
  }
});

test("a packaged (MSIX) Windows Desktop keeps the host files where Chrome can see them and runs its own host program", async () => {
  const fake = fakeIo("win32");
  const hostDir = "C:\\Users\\person\\.tomverse\\desktop-chrome-host";
  const copies: string[] = [];
  const copy = hostDir + "\\tomverse-chrome-host-0123456789abcdef.exe";
  const io: RegistrationIo = {
    ...fake.io, hostDir,
    copyProgram: (file) => { copies.push(file); return copy; },
    removePrograms: (dir, keep) => { fake.removed.push(dir + "\\*.exe except " + (keep ?? "none")); },
  };
  const files = chromeHostFiles(io);
  for (const path of [files.launcher, files.session, files.manifest]) assert.ok(path.startsWith(hostDir + "\\"), path);
  const exe = "C:\\Program Files\\WindowsApps\\Tomverse.Desktop_0.1.175.0_x64__abc\\resources\\tomverse-chrome-host.exe";
  await registerChromeHost(io, { file: exe, args: [], copy: true }, CHROME_EXTENSION_ID);
  assert.deepEqual(copies, [exe], "Windows refuses to start a program in the install folder for Chrome: a copy runs");
  const launcher = fake.files.get(files.launcher)!;
  assert.equal(launcher, `@echo off\r\n"${copy}" "--session" "${files.session}" %*\r\n`, "no Electron, no ELECTRON_RUN_AS_NODE");
  assert.deepEqual(fake.reg[0], ["add", CHROME_REGISTRY_KEY, "/ve", "/t", "REG_SZ", "/d", files.manifest, "/f"]);
  assert.deepEqual(fake.removed, [hostDir + "\\*.exe except tomverse-chrome-host-0123456789abcdef.exe"], "earlier copies go once the new one is registered");
  await unregisterChromeHost(io);
  assert.deepEqual(new Set(fake.removed.slice(1)), new Set([files.manifest, files.launcher, files.session, hostDir + "\\*.exe except none"]));
  // A registration that fails leaves the earlier copies, which the earlier registration may still name.
  fake.removed.length = 0;
  await assert.rejects(registerChromeHost({ ...io, reg: async () => { throw new Error("reg failed"); } }, { file: exe, args: [], copy: true }, CHROME_EXTENSION_ID));
  assert.deepEqual(fake.removed, []);
  await assert.rejects(registerChromeHost({ ...fake.io, hostDir }, { file: exe, args: [], copy: true }, CHROME_EXTENSION_ID), /cannot be copied/);
});

test("the host program is copied under a name made from its content, and earlier or half-written copies can be removed", () => {
  const dir = mkdtempSync(join(tmpdir(), "tomverse-chrome-copy-"));
  try {
    const source = join(dir, "source.exe");
    writeFileSync(source, "version one");
    const first = copyHostProgram(source, dir);
    assert.match(first, /tomverse-chrome-host-[0-9a-f]{16}\.exe$/);
    assert.equal(copyHostProgram(source, dir), first, "the same program is not copied again");
    writeFileSync(source, "version two");
    const second = copyHostProgram(source, dir);
    assert.notEqual(second, first);
    assert.equal(readFileSync(second, "utf8"), "version two");
    assert.ok(existsSync(first), "copying alone never removes the copy the current registration names");
    writeFileSync(join(dir, "tomverse-chrome-host-ffffffffffffffff.exe.partial"), "interrupted");
    writeFileSync(join(dir, "tomverse-chrome-host-other.txt"), "not ours");
    removeHostPrograms(dir, second.slice(dir.length + 1));
    assert.deepEqual(readdirSync(dir).filter((name) => name.startsWith("tomverse-chrome-host-")).sort(),
      [second.slice(dir.length + 1), "tomverse-chrome-host-other.txt"].sort());
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a path a launcher cannot quote safely is refused instead of written", () => {
  for (const file of ["C:\\a\"b\\host.exe", "C:\\100%\\host.exe", "C:\\a&b\\host.exe"]) {
    assert.throws(() => launcherText("win32", { file, args: [] }, "C:\\s.json"), /cannot be written/, file);
  }
  for (const file of ["/a/$(x)/host", "/a/`x`/host", "/a\"b/host"]) {
    assert.throws(() => launcherText("linux", { file, args: [] }, "/s.json"), /cannot be written/, file);
  }
});

test("the side panel's feed carries the newest messages of the open task and stays well under Chrome's 1 MB", () => {
  const entries = Array.from({ length: 80 }, (_, index) => ({ role: index % 2 ? "assistant" as const : "user" as const, text: "x".repeat(50_000) + index }));
  const task = { title: "Task", status: "running", entries: [{ role: "plan" as const }, ...entries], streamingAnswer: "partial" } as unknown as Task;
  const feed = chromeFeed({ task, busy: true, approval: true, agent: "active", canAsk: true });
  assert.ok(JSON.stringify(feed).length <= MAX_TO_CHROME / 2);
  assert.ok(feed.task!.messages.length > 0 && feed.task!.messages.length <= 30);
  assert.equal(feed.task!.approval, true);
  assert.equal(feed.task!.streaming, "partial");
  assert.equal(chromeFeed({ task: null, busy: false, approval: false, agent: null, canAsk: false }).task, null);
});

test("a question from Chrome names the person's tab only when they sent it, and never a credential in its address", () => {
  assert.equal(chromeAskText({ text: "Why is this slow?" }), "Why is this slow?");
  const withPage = chromeAskText({ text: "Fix this", page: { url: "https://app.example.com/orders?id=5", title: "Orders" } });
  assert.match(withPage, /Orders — https:\/\/app\.example\.com\/orders\?id=5/);
  const secret = chromeAskText({ text: "Fix this", page: { url: "https://app.example.com/cb?token=ghp_" + "a".repeat(36), title: "Callback" } });
  assert.doesNotMatch(secret, /ghp_/);
  assert.match(secret, /https:\/\/app\.example\.com\/cb/);
  assert.equal(chromeAskText({ text: "Hi", page: { url: "chrome://settings", title: "Settings" } }), "Hi");
});

test("a provider CLI's browser_navigate offers in: chrome only when the person turned Chrome on, and asks the same card", async () => {
  const { createCliBrowserTools } = await import("../src/host/provider-cli-browser");
  const run = async (chrome: boolean) => {
    const requests: unknown[] = [];
    const cards: unknown[] = [];
    const schemas = new Map<string, Record<string, unknown>>();
    const handlers = new Map<string, (input: unknown, extra: { signal: AbortSignal }) => Promise<{ isError?: boolean; content: Array<{ text?: string }> }>>();
    const tools = createCliBrowserTools({
      host: async (request) => { requests.push(request); return { status: "ok", url: (request as { url?: string }).url ?? "https://example.com/", title: "Example" }; },
      mode: () => "ask", web: true, chrome, root: "/work", clean: (text) => text, siteRule: () => null,
      ask: async (request) => { cards.push(request); return "once"; },
    });
    tools.register({ registerTool: (name: string, config: { inputSchema: Record<string, unknown> }, handler: never) => { schemas.set(name, config.inputSchema); handlers.set(name, handler); } } as never, (extra) => extra.signal);
    const result = await handlers.get("browser_navigate")!({ url: "https://example.com/", in: "chrome" }, { signal: new AbortController().signal });
    return { requests, cards, schema: schemas.get("browser_navigate")!, result };
  };
  const on = await run(true);
  assert.ok("in" in on.schema);
  assert.equal(on.cards.length, 1, "the per-site card is the same as for the panel");
  assert.deepEqual(on.requests, [{ tool: "navigate", url: "https://example.com/", target: "chrome" }]);
  const off = await run(false);
  assert.equal("in" in off.schema, false);
  assert.equal(off.result.isError, true);
  assert.deepEqual(off.requests, []);
});
