// Tomverse for Chrome: lets the agent of Tomverse Desktop's Code use one tab of this Chrome, and lets the person ask the open
// Code task from the side panel. Every rule about what the agent may do (sites, approvals, Read only) is Desktop's; this worker
// only keeps two promises of its own:
//   1. The agent gets one tab, the one this worker opened for it (in a "Tomverse" tab group). Desktop never names a tab, and no
//      tab the person opened is read or touched.
//   2. Only a short list of DevTools commands is run, and an input event goes out only while that tab is still on the page Desktop
//      says the person approved, and not loading.

const HOST = "app.tomverse.desktop";
const VERSION = chrome.runtime.getManifest().version;
const PAGE_COMMANDS = new Set(["Page.captureScreenshot", "Accessibility.getFullAXTree"]);
const INPUT_COMMANDS = new Set(["Input.dispatchMouseEvent", "Input.insertText", "Input.dispatchKeyEvent"]);
const RETRY_STEPS = [2_000, 5_000, 10_000, 30_000, 60_000];

let port = null;
let hostStatus = "disconnected";
let retries = 0;
let retryTimer;
const panels = new Set();
let lastFeed = null;
/** The agent's tab. groupId: the Tomverse tab group the agent's tabs go into. */
const agent = { tabId: null, attached: false, releasing: false, loading: false, mainFrameId: null, groupId: null };

const restored = chrome.storage.session.get(["agentTabId", "groupId"]).then(async (saved) => {
  if (typeof saved.groupId === "number") agent.groupId = saved.groupId;
  if (typeof saved.agentTabId === "number") {
    const tab = await chrome.tabs.get(saved.agentTabId).catch(() => null);
    if (tab) agent.tabId = tab.id;
  }
}).catch(() => undefined);
const save = () => chrome.storage.session.set({ agentTabId: agent.tabId, groupId: agent.groupId }).catch(() => undefined);

// --- The native host ---------------------------------------------------------------------------------------------------------

function post(message) {
  try { port?.postMessage(message); } catch { /* The port closed; the disconnect handler cleans up. */ }
}

function setStatus(status) {
  hostStatus = status;
  for (const panel of panels) panel.postMessage({ t: "status", status, feed: status === "connected" ? lastFeed : null });
}

function connect() {
  if (port) return;
  clearTimeout(retryTimer);
  let current;
  try { current = port = chrome.runtime.connectNative(HOST); }
  catch { setStatus("not-installed"); scheduleRetry(); return; }
  setStatus("connecting");
  // Only the port in use speaks for the host: a late message or disconnect of an earlier port changes nothing.
  current.onMessage.addListener((message) => { if (port === current) onHostMessage(message); });
  current.onDisconnect.addListener(() => {
    const error = chrome.runtime.lastError?.message ?? "";
    if (port !== current) return;
    port = null;
    // Without Desktop nobody decides for the agent: the debugger lets go of its tab at once.
    void detach();
    // The host says why it ended (Desktop not running, closed); Chrome's own error means the switch in Desktop is off.
    setStatus(/not found|forbidden/i.test(error) ? "not-installed" : hostStatus === "connected" || hostStatus === "connecting" ? "desktop-closed" : hostStatus);
    scheduleRetry();
  });
}

function scheduleRetry() {
  clearTimeout(retryTimer);
  const wait = RETRY_STEPS[Math.min(retries, RETRY_STEPS.length - 1)];
  retries += 1;
  retryTimer = setTimeout(connect, wait);
}

function onHostMessage(message) {
  if (!message || typeof message !== "object") return;
  if (message.t === "host") {
    if (message.status === "connected") { retries = 0; post({ t: "hello", version: VERSION }); }
    setStatus(String(message.status));
    return;
  }
  if (message.t === "call" && typeof message.id === "string") {
    run(String(message.cmd), message.args && typeof message.args === "object" ? message.args : {})
      .then((value) => post({ t: "result", id: message.id, ok: true, value }))
      .catch((error) => post({ t: "result", id: message.id, ok: false, error: String(error?.message ?? error).slice(0, 500) }));
    return;
  }
  if (message.t === "feed") {
    lastFeed = message.feed ?? null;
    for (const panel of panels) panel.postMessage({ t: "feed", feed: lastFeed });
    return;
  }
  if (message.t === "asked") for (const panel of panels) panel.postMessage(message);
}

// --- The agent's tab ---------------------------------------------------------------------------------------------------------

const target = () => ({ tabId: agent.tabId });
const send = (method, params = {}) => chrome.debugger.sendCommand(target(), method, params);
const event = (name, extra = {}) => post({ t: "event", event: name, ...extra });

async function agentTab() {
  await restored;
  if (agent.tabId === null) throw new Error("The agent has no Chrome tab. Open a page with browser_navigate first.");
  const tab = await chrome.tabs.get(agent.tabId).catch(() => null);
  if (!tab) { agent.tabId = null; agent.attached = false; save(); throw new Error("The agent's Chrome tab was closed. Open the page again with browser_navigate."); }
  return tab;
}

async function attach() {
  if (agent.attached) return;
  await chrome.debugger.attach(target(), "1.3");
  agent.attached = true;
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Log.enable").catch(() => undefined);
  await send("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => undefined);
  const { frameTree } = await send("Page.getFrameTree");
  agent.mainFrameId = frameTree.frame.id;
}

async function group(tabId) {
  if (agent.groupId !== null) {
    try { await chrome.tabs.group({ groupId: agent.groupId, tabIds: [tabId] }); return; } catch { agent.groupId = null; }
  }
  agent.groupId = await chrome.tabs.group({ tabIds: [tabId] });
  await chrome.tabGroups.update(agent.groupId, { title: "Tomverse", color: "blue" }).catch(() => undefined);
}

async function open(url) {
  let parsed;
  try { parsed = new URL(url); } catch { throw new Error("The address is not valid."); }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new Error("Only http and https pages are opened.");
  await restored;
  let tab = agent.tabId === null ? null : await chrome.tabs.get(agent.tabId).catch(() => null);
  if (!tab) {
    tab = await chrome.tabs.create({ url: "about:blank", active: true });
    agent.tabId = tab.id;
    agent.attached = false;
    await group(tab.id).catch(() => undefined);
    save();
  } else {
    await chrome.tabs.update(tab.id, { active: true }).catch(() => undefined);
  }
  await attach();
  agent.loading = true;
  const result = await send("Page.navigate", { url: parsed.href });
  if (result?.errorText) event("load-failed");
  return where();
}

async function where() {
  const tab = await agentTab();
  return { url: tab.url ?? "", title: tab.title ?? "", loading: tab.status === "loading" || agent.loading, width: tab.width ?? 0, height: tab.height ?? 0 };
}

/** The tab is on the page the person approved, and not loading, right now; otherwise nothing is sent. */
async function checkExpect(expect) {
  if (!expect || typeof expect.origin !== "string") throw new Error("MOVED: no approved page was given.");
  const tab = await agentTab();
  if (tab.status === "loading" || agent.loading) throw new Error("MOVED: the page is loading.");
  let current;
  try { current = new URL(tab.url); } catch { throw new Error("MOVED: the page has no address."); }
  if (current.origin !== expect.origin) throw new Error("MOVED: another site.");
  if (typeof expect.url === "string" && new URL(expect.url).href !== current.href) throw new Error("MOVED: another page.");
}

async function evaluate(expression, expect) {
  if (typeof expression !== "string" || expression.length > 200_000) throw new Error("The page script is not valid.");
  await agentTab();
  await attach();
  const { frameTree } = await send("Page.getFrameTree");
  // An isolated world: the page's own scripts cannot see or change what runs here.
  const { executionContextId } = await send("Page.createIsolatedWorld", { frameId: frameTree.frame.id, worldName: "tomverse-agent" });
  if (expect) await checkExpect(expect);
  const result = await send("Runtime.evaluate", { expression, contextId: executionContextId, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error("The page script failed.");
  return result.result?.value ?? null;
}

async function run(cmd, args) {
  if (cmd === "open") return open(String(args.url ?? ""));
  if (cmd === "where") return where();
  if (cmd === "evaluate") return evaluate(args.expression, args.expect);
  if (cmd === "cdp") {
    if (!PAGE_COMMANDS.has(args.method)) throw new Error("That browser command is not allowed.");
    await agentTab();
    await attach();
    return send(args.method, args.params && typeof args.params === "object" ? args.params : {});
  }
  if (cmd === "input") {
    if (!INPUT_COMMANDS.has(args.method)) throw new Error("That browser command is not allowed.");
    await agentTab();
    await attach();
    await checkExpect(args.expect);
    await send(args.method, args.params && typeof args.params === "object" ? args.params : {});
    return true;
  }
  if (cmd === "release") { await release(); return true; }
  throw new Error("Unknown command.");
}

/** Lets go of the debugger; the tab stays the agent's (in the group) until release. */
async function detach() {
  if (agent.tabId !== null && agent.attached) {
    agent.releasing = true;
    await chrome.debugger.detach(target()).catch(() => undefined);
    agent.releasing = false;
  }
  agent.attached = false;
}

/** The agent is done with the tab: it stays open for the person, and the next page opens in a new one. */
async function release() {
  await detach();
  agent.tabId = null;
  save();
}

chrome.debugger.onEvent.addListener((source, method, params) => {
  if (source.tabId !== agent.tabId || !params) return;
  const main = (frameId) => frameId === agent.mainFrameId;
  if (method === "Page.frameStartedNavigating" && main(params.frameId)) {
    agent.loading = true;
    event("navigating", { url: params.url });
  } else if (method === "Page.frameStartedLoading" && main(params.frameId)) {
    if (!agent.loading) event("navigating");
    agent.loading = true;
  } else if (method === "Page.navigatedWithinDocument" && main(params.frameId)) {
    event("navigating", { url: params.url });
    event("navigated", { url: params.url });
  } else if (method === "Page.frameNavigated" && params.frame && !params.frame.parentId) {
    agent.mainFrameId = params.frame.id;
    if (String(params.frame.url).startsWith("chrome-error://")) event("load-failed");
    else event("navigated", { url: params.frame.url });
  } else if ((method === "Page.frameStoppedLoading" && main(params.frameId)) || method === "Page.loadEventFired") {
    agent.loading = false;
    chrome.tabs.get(agent.tabId).then((tab) => event("loaded", { url: tab.url ?? "", title: tab.title ?? "" })).catch(() => undefined);
  } else if (method === "Runtime.consoleAPICalled" && (params.type === "error" || params.type === "warning")) {
    const text = (params.args ?? []).map((arg) => arg.value ?? arg.description ?? "").join(" ");
    event("console", { level: params.type, text: String(text).slice(0, 1000) });
  } else if (method === "Runtime.exceptionThrown") {
    const details = params.exceptionDetails ?? {};
    event("console", { level: "error", text: String(details.exception?.description ?? details.text ?? "Uncaught error").slice(0, 1000) });
  } else if (method === "Log.entryAdded" && params.entry && (params.entry.level === "error" || params.entry.level === "warning")) {
    event("console", { level: params.entry.level, text: String(params.entry.text ?? "").slice(0, 1000) });
  }
});

chrome.debugger.onDetach.addListener((source, reason) => {
  if (source.tabId !== agent.tabId) return;
  agent.attached = false;
  // The person pressed Cancel on Chrome's debugging bar (or opened DevTools on the tab): the agent stops until they resume.
  if (!agent.releasing) event("detached", { reason: String(reason) });
});

chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabId !== agent.tabId) return;
  agent.tabId = null;
  agent.attached = false;
  save();
  event("closed");
});

// --- The side panel ----------------------------------------------------------------------------------------------------------

async function personTab() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }).catch(() => []);
  if (!tab || tab.id === agent.tabId || !/^https?:/.test(tab.url ?? "")) return undefined;
  return { url: tab.url, title: tab.title ?? "" };
}

chrome.runtime.onConnect.addListener((panel) => {
  if (panel.name !== "panel" || panel.sender?.id !== chrome.runtime.id) return;
  panels.add(panel);
  panel.postMessage({ t: "status", status: hostStatus, feed: hostStatus === "connected" ? lastFeed : null });
  if (!port) { retries = 0; connect(); }
  panel.onDisconnect.addListener(() => panels.delete(panel));
  panel.onMessage.addListener(async (message) => {
    if (message?.t === "ask" && typeof message.text === "string" && message.text.trim()) {
      // The address of the tab the person is looking at goes only when they left "Include this tab" on.
      const page = message.includePage ? await personTab() : undefined;
      post({ t: "ask", id: String(message.id).slice(0, 64), text: message.text.slice(0, 20_000), ...(page ? { page } : {}) });
    } else if (message?.t === "control" && (message.action === "stop" || message.action === "resume")) {
      if (message.action === "stop") await detach().catch(() => undefined);
      post({ t: "control", action: message.action });
    } else if (message?.t === "page") {
      panel.postMessage({ t: "page", page: (await personTab()) ?? null });
    }
  });
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => undefined);
});
chrome.runtime.onStartup.addListener(() => connect());
chrome.alarms.create("tomverse-reconnect", { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener((alarm) => { if (alarm.name === "tomverse-reconnect" && !port) connect(); });

// The end-to-end test replaces the native port with its own; nothing else uses this.
globalThis.tomverse = { connect, state: () => ({ hostStatus, agent: { ...agent } }) };
connect();
