import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium, type BrowserContext, type Worker } from "playwright";
import { WebSocketServer, type WebSocket as HostSocket } from "ws";
import type { BrowserAgentReply } from "../../tomverse-cli/src/browser-tools";
import { createBrowserAgentBridge, type BridgeRun } from "../src/host/browser-agent-bridge";
import type { ChromeEvent } from "../src/host/chrome-link";
import { CHROME_EXTENSION_ID } from "../src/host/chrome-protocol";
import { createChromeTarget } from "../src/host/chrome-target";
import { createCliBrowserTools } from "../src/host/provider-cli-browser";
import type { ApprovalRequest } from "../src/contract";

/**
 * The Tomverse Chrome extension, unpacked in Chrome for Testing with a throwaway profile, driven by Desktop's own browser tools, bridge
 * and Chrome driver. Only the native messaging host is replaced: the service worker's native port is pointed at a WebSocket of this
 * test (no registry key, no host manifest, no real Chrome profile is touched).
 */

/** The extension APIs these functions use inside the service worker (they run there, not in Node). */
declare const chrome: { runtime: unknown; tabGroups: { query(filter: object): Promise<Array<{ title?: string }>> } };

const extensionPath = resolve(dirname(fileURLToPath(import.meta.url)), "../../chrome-extension");

const PAGE = `<!doctype html><title>Fixture</title><h1 id="state">Not saved</h1>
<button id="save" onclick="document.getElementById('state').textContent='Saved!';console.error('saved once')">Save</button>`;

async function serve(): Promise<{ server: Server; origin: string }> {
  const server = createServer((_request, response) => { response.writeHead(200, { "content-type": "text/html" }); response.end(PAGE); });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return { server, origin: `http://localhost:${(server.address() as AddressInfo).port}` };
}

/** Points the worker's native port at the test's WebSocket and connects. */
async function plugIn(worker: Worker, url: string) {
  // tsx keeps function names with a __name helper; functions sent to the browser need it there too.
  await worker.evaluate("globalThis.__name = (fn) => fn");
  await worker.evaluate((address) => {
    const runtime = chrome.runtime as unknown as { connectNative: (name: string) => unknown };
    runtime.connectNative = () => {
      const socket = new WebSocket(address);
      const listeners = { message: [] as Array<(message: unknown) => void>, disconnect: [] as Array<() => void> };
      const queue: string[] = [];
      socket.onopen = () => { for (const item of queue.splice(0)) socket.send(item); };
      socket.onmessage = (event) => { for (const listener of listeners.message) listener(JSON.parse(String(event.data))); };
      socket.onclose = () => { for (const listener of listeners.disconnect) listener(); };
      return {
        postMessage: (message: unknown) => { const text = JSON.stringify(message); if (socket.readyState === 1) socket.send(text); else queue.push(text); },
        disconnect: () => socket.close(),
        onMessage: { addListener: (listener: (message: unknown) => void) => listeners.message.push(listener) },
        onDisconnect: { addListener: (listener: () => void) => listeners.disconnect.push(listener) },
      };
    };
    (globalThis as unknown as { tomverse: { connect(): void } }).tomverse.connect();
  }, url);
}

/** The host's end, as Desktop's link would see it after the handshake. */
function fakeHost() {
  const wss = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  let socket: HostSocket | undefined;
  const pending = new Map<string, { resolve(value: unknown): void; reject(error: Error): void }>();
  const received: Array<Record<string, unknown>> = [];
  let onEvent: (event: ChromeEvent) => void = () => undefined;
  const connected = new Promise<void>((done) => {
    wss.on("connection", (next) => {
      socket = next;
      next.on("message", (data) => {
        const message = JSON.parse(String(data)) as Record<string, unknown>;
        received.push(message);
        if (message.t === "result") {
          const waiter = pending.get(String(message.id));
          pending.delete(String(message.id));
          if (message.ok) waiter?.resolve(message.value); else waiter?.reject(new Error(String(message.error)));
        } else if (message.t === "event") onEvent(message as ChromeEvent);
      });
      next.send(JSON.stringify({ t: "host", status: "connected" }));
      done();
    });
  });
  return {
    url: () => `ws://127.0.0.1:${(wss.address() as AddressInfo).port}`,
    connected, received,
    send: (message: unknown) => socket?.send(JSON.stringify(message)),
    events: (handler: (event: ChromeEvent) => void) => { onEvent = handler; },
    link: {
      connected: () => socket?.readyState === 1,
      call: (cmd: string, args: Record<string, unknown> = {}) => new Promise<unknown>((done, fail) => {
        const id = randomUUID();
        pending.set(id, { resolve: done, reject: fail });
        socket!.send(JSON.stringify({ t: "call", id, cmd, args }));
      }),
    },
    close: () => new Promise<void>((done) => { for (const client of wss.clients) client.terminate(); wss.close(() => done()); }),
  };
}

test("an agent drives its own Chrome tab: navigate, read, a click after its card, read again; the person's tab is untouched", { timeout: 120_000 }, async () => {
  const site = await serve();
  const host = fakeHost();
  const profile = mkdtempSync(join(tmpdir(), "tomverse-chrome-e2e-"));
  let context: BrowserContext | undefined;
  try {
    context = await chromium.launchPersistentContext(profile, {
      channel: "chromium", args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
    });
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
    assert.equal(new URL(worker.url()).host, CHROME_EXTENSION_ID, "the manifest key pins the id the host allows");

    // The person's own tab, open before the agent starts.
    const personal = await context.newPage();
    await personal.goto(site.origin + "/");
    const tabsBefore = context.pages().length;

    await plugIn(worker, host.url());
    await host.connected;
    for (let waited = 0; !host.received.some((message) => message.t === "hello"); waited += 50) {
      assert.ok(waited < 10_000, "the extension greets the host");
      await new Promise((done) => setTimeout(done, 50));
    }

    // Desktop's side: the bridge with the Chrome target, and the provider CLI's tools that put the cards to the person.
    const late: { bridge?: ReturnType<typeof createBrowserAgentBridge> } = {};
    const target = createChromeTarget({ link: host.link, enabled: () => true, onTakenBack: () => late.bridge?.chromeCommand("stop") });
    host.events((event) => target.onEvent(event));
    const run: BridgeRun = { runId: "run-1", taskId: "s-20261205-000000-aaaaaa", running: true, toolsGiven: true, suspended: false, scope: "scope" };
    const replies = new Map<string, BrowserAgentReply>();
    const bridge = late.bridge = createBrowserAgentBridge({
      enabled: () => true, webEnabled: () => false, run: () => run, tab: () => undefined, tabs: () => [],
      open: async () => { throw new Error("the panel is not used"); }, publish: () => undefined, publishPick: () => undefined,
      reply: (_run, requestId, reply) => { replies.set(requestId, reply); }, clean: (text) => text, mayAct: () => true, chrome: target,
    });
    const cards: ApprovalRequest[] = [];
    const tools = createCliBrowserTools({
      host: async (request) => {
        const requestId = randomUUID();
        await bridge.handle({ runId: "run-1", requestId, request });
        return replies.get(requestId) ?? null;
      },
      mode: () => "ask", web: false, chrome: true, root: profile, clean: (text) => text, siteRule: () => null,
      ask: async (request) => { cards.push(request); return "once"; },
    });
    type Result = { isError?: boolean; content: Array<{ type: string; text?: string }> };
    const handlers = new Map<string, (input: unknown, extra: { signal: AbortSignal }) => Promise<Result>>();
    tools.register({ registerTool: (name: string, _config: unknown, handler: never) => { handlers.set(name, handler); } } as never, (extra) => extra.signal);
    const callTool = async (name: string, input: unknown) => {
      const result = await handlers.get(name)!(input, { signal: AbortSignal.timeout(60_000) });
      const text = result.content.map((part) => part.text ?? "").join("\n");
      assert.ok(!result.isError, name + ": " + text);
      return text;
    };

    assert.match(await callTool("browser_navigate", { url: site.origin + "/", in: "chrome" }), /Opened http:\/\/localhost:\d+\/ \(Fixture\)/);
    assert.equal(context.pages().length, tabsBefore + 1, "one new tab, the agent's own");
    const groups = await worker.evaluate(async () => (await chrome.tabGroups.query({})).map((group) => group.title));
    assert.deepEqual(groups, ["Tomverse"]);

    const first = await callTool("browser_read", {});
    assert.match(first, /Not saved/);
    assert.match(first, /#save/);

    assert.match(await callTool("browser_click", { selector: "#save" }), /Done/);
    assert.equal(cards.length, 1, "the click was put to the person first");
    assert.equal(cards[0]!.browser?.action, "click");
    assert.equal(cards[0]!.browser?.selector, "#save");

    assert.match(await callTool("browser_read", {}), /Saved!/);
    assert.match(await callTool("browser_console", {}), /saved once/);

    // The person's tab, on the same site, was never clicked.
    assert.equal(await personal.locator("#state").textContent(), "Not saved");

    // Read only, chosen while the agent works: nothing more is clicked.
    const readOnly = createCliBrowserTools({
      host: async () => null, mode: () => "read_only", web: false, chrome: true, root: profile, clean: (text) => text, siteRule: () => null,
      ask: async () => "once",
    });
    const readOnlyNames: string[] = [];
    readOnly.register({ registerTool: (name: string) => { readOnlyNames.push(name); } } as never, (extra) => extra.signal);
    assert.equal(readOnlyNames.includes("browser_click"), false);
  } finally {
    await context?.close();
    await host.close();
    await new Promise<void>((done) => site.server.close(() => done()));
    rmSync(profile, { recursive: true, force: true });
  }
});

test("the side panel asks the open task and shows its answer; approvals stay in Desktop", { timeout: 120_000 }, async () => {
  const host = fakeHost();
  const profile = mkdtempSync(join(tmpdir(), "tomverse-chrome-panel-"));
  let context: BrowserContext | undefined;
  try {
    context = await chromium.launchPersistentContext(profile, {
      channel: "chromium", args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
    });
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
    await plugIn(worker, host.url());
    await host.connected;
    const panel = await context.newPage();
    await panel.addInitScript("globalThis.__name = (fn) => fn");
    await panel.goto(`chrome-extension://${CHROME_EXTENSION_ID}/sidepanel.html`);
    host.send({ t: "feed", feed: { agent: null, canAsk: true, task: { title: "Fix the orders page", status: "running", busy: true, approval: true,
      messages: [{ role: "user", text: "Look at the orders page" }, { role: "assistant", text: "The total is computed twice." }] } } });
    await panel.getByTestId("messages").getByText("The total is computed twice.").waitFor();
    assert.equal(await panel.getByTestId("task-title").textContent(), "Fix the orders page");
    assert.equal(await panel.getByTestId("approval").isVisible(), true);

    await panel.getByTestId("question").fill("Can you also check the tax line?");
    await panel.getByTestId("send").click();
    for (let waited = 0; !host.received.some((message) => message.t === "ask"); waited += 50) {
      assert.ok(waited < 10_000, "the question reaches the host");
      await new Promise((done) => setTimeout(done, 50));
    }
    const ask = host.received.find((message) => message.t === "ask")!;
    assert.equal(ask.text, "Can you also check the tax line?");
    host.send({ t: "asked", id: ask.id, ok: true });
    await panel.waitForFunction(() => !(document.getElementById("send") as HTMLButtonElement).disabled);
  } finally {
    await context?.close();
    await host.close();
    rmSync(profile, { recursive: true, force: true });
  }
});
