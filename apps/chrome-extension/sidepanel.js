// The side panel: the person asks the task open in Tomverse Desktop's Code and follows its answers. Approvals stay in Desktop.
const t = (key, ...subs) => chrome.i18n.getMessage(key, subs) || key;
const $ = (id) => document.getElementById(id);
const port = chrome.runtime.connect({ name: "panel" });
let status = "connecting";
let feed = null;
let page = null;
let waiting = null;

for (const [id, key] of [["send", "send"], ["hint", "hint"]]) $(id).textContent = t(key);
$("question").placeholder = t("placeholder");

function render() {
  const connected = status === "connected";
  $("status").textContent = connected ? (feed?.task ? "" : t("noTask")) : t("status_" + status.replace(/-/g, "_"));
  $("task-title").textContent = feed?.task?.title ?? "";
  const list = $("messages");
  list.replaceChildren(...(feed?.task?.messages ?? []).map((message) => {
    const item = document.createElement("div");
    item.className = "message " + (message.role === "user" ? "user" : "assistant");
    item.textContent = message.text;
    return item;
  }));
  if (feed?.task?.streaming) {
    const item = document.createElement("div");
    item.className = "message assistant streaming";
    item.textContent = feed.task.streaming;
    list.append(item);
  }
  list.scrollTop = list.scrollHeight;
  $("approval").hidden = !feed?.task?.approval;
  $("approval").textContent = t("approvalInDesktop");
  const control = feed?.agent ?? null;
  $("agent").hidden = !connected || !control;
  $("agent-text").textContent = control === "stopped" ? t("agentStopped") : t("agentUsing");
  $("agent-button").textContent = control === "stopped" ? t("resume") : t("takeOver");
  $("page-chip").hidden = !page;
  $("page-label").textContent = page ? t("includePage", page.title || page.url) : "";
  const canAsk = connected && feed?.canAsk !== false && !waiting;
  $("send").disabled = !canAsk;
  $("question").disabled = !connected;
}

port.onMessage.addListener((message) => {
  if (message.t === "status") { status = message.status; if (message.feed !== undefined) feed = message.feed; }
  else if (message.t === "feed") feed = message.feed;
  else if (message.t === "page") page = message.page;
  else if (message.t === "asked" && message.id === waiting) {
    waiting = null;
    $("hint").textContent = message.ok ? t("hint") : (message.message || t("notSent"));
  }
  render();
});

$("composer").addEventListener("submit", (event) => {
  event.preventDefault();
  const text = $("question").value.trim();
  if (!text || waiting) return;
  waiting = crypto.randomUUID();
  port.postMessage({ t: "ask", id: waiting, text, includePage: Boolean(page) && $("include-page").checked });
  $("question").value = "";
  $("hint").textContent = t("sending");
  render();
});
$("question").addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) { event.preventDefault(); $("composer").requestSubmit(); }
});
$("agent-button").addEventListener("click", () => {
  port.postMessage({ t: "control", action: feed?.agent === "stopped" ? "resume" : "stop" });
});

// The page the person looks at changes as they move between tabs; the chip follows it.
const askPage = () => port.postMessage({ t: "page" });
chrome.tabs.onActivated.addListener(askPage);
chrome.tabs.onUpdated.addListener((_id, change) => { if (change.url || change.title) askPage(); });
askPage();
render();
