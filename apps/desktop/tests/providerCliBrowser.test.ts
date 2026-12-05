import assert from "node:assert/strict";
import test from "node:test";
import type { ApprovalRequest } from "../src/contract";
import type { PermissionModeId } from "../src/permission-contract";
import { cliPermissionPlan } from "../src/provider-cli-exec-contract";
import { claudeArguments, claudeMcpConfig, claudeSearchGuidance } from "../src/host/provider-cli-exec";
import { cliBrowserAllowedTools, cliBrowserGuidance, createCliBrowserTools } from "../src/host/provider-cli-browser";
import { TaskLanes, type LaneProcess } from "../src/host/task-lanes";
import type { WorkerCommand, WorkerEvent } from "../src/host/messages";
import type { BrowserAgentRequest } from "../../tomverse-cli/src/browser-tools";

type Handler = (input: unknown, extra: { signal: AbortSignal }) => Promise<{ content: Array<{ type: string; text?: string; data?: string }>; isError?: boolean }>;

/** The tools as one request's server would get them. */
function serverOf(tools: ReturnType<typeof createCliBrowserTools>) {
  const handlers = new Map<string, Handler>();
  tools.register({ registerTool: (name: string, _config: unknown, handler: Handler) => { handlers.set(name, handler); } } as never, (extra) => extra.signal);
  const call = async (name: string, input: unknown) => {
    const handler = handlers.get(name);
    assert.ok(handler, "no tool " + name);
    return handler(input, { signal: new AbortController().signal });
  };
  return { names: [...handlers.keys()], call };
}

const CONTROLS = [
  "Title: Admin", "URL: https://tomverse.app/admin/models", "", "Visible text:", "Models", "", "Controls (kind, name, selector):",
  '[a] "MiniMax M4" -> a[href="/admin/models/minimax-m4"]',
  '[button] "Save changes" -> #save',
  '[button] "" -> button:nth-of-type(3)',
  '[input submit] "Go" -> #go',
  '[button] "저장" -> #ko-save',
].join("\n");

type Answer = "once" | "run" | "deny";

function world(options: { mode?: PermissionModeId; web?: boolean; answer?: Answer; deny?: string; onCard?: () => void; refusal?: () => string | null; askHost?: string } = {}) {
  let mode: PermissionModeId = options.mode ?? "allow_all";
  let current = "about:blank";
  const requests: BrowserAgentRequest[] = [];
  const cards: ApprovalRequest[] = [];
  const tools = createCliBrowserTools({
    host: async (request) => {
      requests.push(request);
      if (request.tool === "navigate") current = request.url;
      if (request.tool === "read") return { status: "ok", url: current, title: "Admin", text: CONTROLS };
      if (request.tool === "screenshot") return { status: "ok", url: current, image: { mediaType: "image/png", base64: "AAAA" } };
      return { status: "ok", url: current, title: "Admin" };
    },
    mode: () => mode, web: options.web ?? true, root: "/work", clean: (text) => text,
    siteRule: (_url, host) => {
      const refuse = options.refusal?.() ?? (options.deny === host ? "Denied by your project permission rule: web_fetch(" + host + ")." : null);
      return refuse ? { refuse } : options.askHost === host ? { askEachTime: true as const } : null;
    },
    ask: async (request) => { cards.push(request); options.onCard?.(); return options.answer ?? "once"; },
  });
  return { tools, requests, cards, setMode: (next: PermissionModeId) => { mode = next; } };
}

test("Claude Code gets the browser server of its run, pre-approved, in every mode; a diff-only run gets none", () => {
  const mcp = { name: "tomverse_browser", url: "http://127.0.0.1:5000/mcp", headers: [{ name: "Authorization", value: "Bearer abc" }], allow: cliBrowserAllowedTools(true) };
  const pair = (args: string[], flag: string) => args[args.indexOf(flag) + 1];
  for (const mode of ["read_only", "ask", "auto_review", "allow_all"] as const) {
    const args = claudeArguments({ plan: cliPermissionPlan("anthropic", mode), sessionId: "s", platform: "linux", mcp, mcpConfigFile: "/tmp/tomverse-mcp-x/mcp.json" });
    assert.equal(pair(args, "--mcp-config"), "/tmp/tomverse-mcp-x/mcp.json", "the server's bearer is never on the command line");
    assert.ok(!args.join(" ").includes("Bearer"), mode);
    assert.ok(args.includes("--strict-mcp-config"), mode);
    const allowed = pair(args, "--allowedTools")!.split(",");
    for (const name of mcp.allow) assert.ok(allowed.includes(name), mode + " " + name);
    assert.ok(!allowed.includes("Bash"), "a command still needs the person in " + mode);
    assert.ok(!pair(args, "--tools")!.split(",").includes("Grep"), mode);
  }
  assert.deepEqual(JSON.parse(claudeMcpConfig(mcp)), { mcpServers: { tomverse_browser: { type: "http", url: mcp.url, headers: { Authorization: "Bearer abc" } } } });
  assert.equal(pair(claudeArguments({ plan: cliPermissionPlan("anthropic", "ask"), sessionId: "s", mcp, mcpConfigFile: "/x", diffOnly: true }), "--mcp-config"), '{"mcpServers":{}}');
  const noFile = claudeArguments({ plan: cliPermissionPlan("anthropic", "ask"), sessionId: "s", mcp });
  assert.equal(pair(noFile, "--mcp-config"), '{"mcpServers":{}}', "without its private file the server is not offered");
  assert.ok(!noFile.includes("--allowedTools"));
  assert.ok(!claudeArguments({ plan: cliPermissionPlan("anthropic", "read_only"), sessionId: "s" }).includes("--allowedTools"));
  assert.deepEqual(cliBrowserAllowedTools(false), ["browser_navigate", "browser_read", "browser_screenshot", "browser_console"].map((name) => "mcp__tomverse_browser__" + name));
});

test("the prompt tells Claude Code where search is and that the panel holds the user's sign-ins", () => {
  assert.match(claudeSearchGuidance(true), /Grep tool is not available.*tomverse-project search/);
  assert.match(claudeSearchGuidance(false), /Glob/);
  const guidance = cliBrowserGuidance({ web: true, acts: true });
  assert.match(guidance, /signed in/);
  assert.match(guidance, /instead of saying you cannot sign in/);
  assert.match(guidance, /Never type passwords/);
  assert.match(cliBrowserGuidance({ web: false, acts: false }), /Only local development pages/);
});

test("reading needs no card; a public site is asked once per site, and a refusal opens nothing", async () => {
  const w = world({ mode: "allow_all" });
  const s = serverOf(w.tools);
  assert.ok((await s.call("browser_navigate", { url: "http://localhost:3000/" })).isError !== true);
  assert.equal(w.cards.length, 0, "a local page needs no card");
  await s.call("browser_navigate", { url: "https://tomverse.app/admin/models" });
  await s.call("browser_navigate", { url: "https://tomverse.app/admin/settings" });
  assert.equal(w.cards.length, 1, "one card for the site");
  assert.deepEqual(w.cards[0]!.web, { url: "https://tomverse.app/admin/models", host: "tomverse.app" });
  assert.equal(w.cards[0]!.atPcOnly, true);
  const read = await s.call("browser_read", {});
  assert.match(read.content[0]!.text!, /untrusted/);
  assert.match(read.content[0]!.text!, /MiniMax M4/);
  const shot = await s.call("browser_screenshot", {});
  assert.deepEqual(shot.content[0], { type: "image", data: "AAAA", mimeType: "image/png" });
  assert.equal(w.cards.length, 1);

  const declined = world({ answer: "deny" });
  const d = serverOf(declined.tools);
  const result = await d.call("browser_navigate", { url: "https://example.com/" });
  assert.equal(result.isError, true);
  assert.equal(declined.requests.length, 0, "nothing reached the browser");
  const secret = await d.call("browser_navigate", { url: "https://example.com/?token=ghp_" + "a".repeat(36) });
  assert.equal(secret.isError, true);
  assert.equal(declined.cards.length, 1, "an address holding a credential is not even asked about");
});

test("Read only offers no click or typing, and a mode that turns read only refuses them", async () => {
  const readOnly = world({ mode: "read_only" });
  assert.deepEqual(serverOf(readOnly.tools).names.sort(), ["browser_console", "browser_navigate", "browser_read", "browser_screenshot"]);
  const w = world({ mode: "allow_all" });
  const s = serverOf(w.tools);
  await s.call("browser_navigate", { url: "http://localhost:3000/" });
  w.setMode("read_only");
  const result = await s.call("browser_click", { selector: 'a[href="/admin/models/minimax-m4"]' });
  assert.equal(result.isError, true);
  assert.ok(!w.requests.some((request) => request.tool === "click"));
});

test("every click and typing is a card in every mode that acts, local pages included; a local origin can be allowed for the run", async () => {
  for (const mode of ["ask", "auto_review", "allow_all"] as const) {
    const w = world({ mode });
    const s = serverOf(w.tools);
    await s.call("browser_navigate", { url: "http://localhost:3000/" });
    await s.call("browser_click", { selector: 'a[href="/admin/models/minimax-m4"]' });
    await s.call("browser_type", { selector: "#q", text: "m4" });
    assert.deepEqual(w.cards.map((card) => [card.tool, card.browser?.selector, card.browser?.origin, card.canRemember]),
      [["browser_click", 'a[href="/admin/models/minimax-m4"]', "http://localhost:3000", true], ["browser_type", "#q", "http://localhost:3000", true]], mode);
    assert.ok(!w.requests.some((request) => request.tool === "read"), "no page name decides a card");
    assert.deepEqual(w.requests.filter((request) => request.tool === "click").map((request) => "url" in request && request.url), ["http://localhost:3000/"],
      "the click names the page the card showed, so a tab that moved on the same site does nothing");
  }

  const run = world({ mode: "allow_all", answer: "run" });
  const s = serverOf(run.tools);
  await s.call("browser_navigate", { url: "http://localhost:3000/" });
  await s.call("browser_click", { selector: "#save" });
  await s.call("browser_type", { selector: "#q", text: "m4", submit: true });
  assert.equal(run.cards.length, 1, "Allow for this run covers the rest of the run on that local origin");
  assert.equal(run.requests.filter((request) => request.tool === "click" || request.tool === "type").length, 2);
  await s.call("browser_navigate", { url: "http://localhost:4000/" });
  await s.call("browser_click", { selector: "#save" });
  assert.equal(run.cards.length, 2, "another local origin is asked again");

  const typed = await s.call("browser_type", { selector: "#q", text: "ghp_" + "b".repeat(36) });
  assert.equal(typed.isError, true, "a credential is never typed");
  const declined = world({ mode: "allow_all", answer: "deny" });
  const d = serverOf(declined.tools);
  await d.call("browser_navigate", { url: "http://localhost:3000/" });
  assert.equal((await d.call("browser_click", { selector: "#save" })).isError, true);
  assert.ok(!declined.requests.some((request) => request.tool === "click"));
});

test("the mode is read again after the card: turning read only while it is open touches nothing", async () => {
  let flip: () => void = () => undefined;
  const w = world({ mode: "ask", onCard: () => flip() });
  flip = () => w.setMode("read_only");
  const s = serverOf(w.tools);
  await s.call("browser_navigate", { url: "http://localhost:3000/" });
  const result = await s.call("browser_click", { selector: "#save" });
  assert.equal(result.isError, true);
  assert.match(result.content[0]!.text!, /Read-only/);
  assert.equal(w.cards.length, 1);
  assert.ok(!w.requests.some((request) => request.tool === "click"));
});

test("on a public site every click and typing is a card, in Allow all too; a deny rule refuses the site without one", async () => {
  const w = world({ mode: "allow_all" });
  const s = serverOf(w.tools);
  await s.call("browser_navigate", { url: "https://tomverse.app/admin/models" });
  await s.call("browser_click", { selector: 'a[href="/admin/models/minimax-m4"]' });
  await s.call("browser_type", { selector: "#q", text: "m4" });
  assert.deepEqual(w.cards.map((card) => [card.tool, card.browser?.origin ?? card.web?.host]),
    [["browser_navigate", "tomverse.app"], ["browser_click", "https://tomverse.app"], ["browser_type", "https://tomverse.app"]]);
  assert.ok(!w.requests.some((request) => request.tool === "read"), "no read decides a public click");
  assert.ok(w.cards.every((card) => card.canRemember === false), "a public site is never allowed for the run");
  const once = world({ mode: "allow_all" });
  const o = serverOf(once.tools);
  await o.call("browser_navigate", { url: "https://tomverse.app/admin/models" });
  once.cards.length = 0;
  for (const selector of ["#a", "#b"]) await o.call("browser_click", { selector });
  assert.equal(once.cards.length, 2, "each act on a public site is its own card");

  const denied = world({ mode: "allow_all", deny: "tomverse.app" });
  const d = serverOf(denied.tools);
  const result = await d.call("browser_navigate", { url: "https://tomverse.app/admin" });
  assert.equal(result.isError, true);
  assert.match(result.content[0]!.text!, /Denied by your project permission rule/);
  assert.equal(denied.cards.length, 0);
  assert.equal(denied.requests.length, 0);

  // The rules are checked at every open, a site approved earlier in the run included: unreadable rules refuse it.
  let refusal: string | null = null;
  const later = world({ mode: "allow_all", refusal: () => refusal });
  const l = serverOf(later.tools);
  await l.call("browser_navigate", { url: "https://tomverse.app/admin" });
  refusal = "The permission rules could not be read, so no public site is opened.";
  const again = await l.call("browser_navigate", { url: "https://tomverse.app/admin/models" });
  assert.equal(again.isError, true);
  assert.match(again.content[0]!.text!, /could not be read/);
  assert.equal(later.cards.length, 1);
  assert.equal(later.requests.filter((request) => request.tool === "navigate").length, 1);

  // An ask rule for the site asks at every open: no approval of the run skips it.
  const asks = world({ mode: "allow_all", askHost: "tomverse.app" });
  const a = serverOf(asks.tools);
  await a.call("browser_navigate", { url: "https://tomverse.app/admin" });
  await a.call("browser_navigate", { url: "https://tomverse.app/admin/models" });
  await a.call("browser_navigate", { url: "https://example.com/" });
  await a.call("browser_navigate", { url: "https://example.com/docs" });
  assert.deepEqual(asks.cards.map((card) => card.web?.host), ["tomverse.app", "tomverse.app", "example.com"]);
});

class FakeProcess implements LaneProcess {
  readonly sent: WorkerCommand[] = [];
  private message: (event: WorkerEvent) => void = () => undefined;
  postMessage(message: WorkerCommand) { this.sent.push(message); }
  onMessage(listener: (event: WorkerEvent) => void) { this.message = listener; }
  onExit() { /* Not used. */ }
  kill() { /* Not used. */ }
  emit(event: WorkerEvent) { this.message(event); }
}

test("a CLI lane's browser request goes to the main process and its answer back to that lane; an API lane is refused", async () => {
  const processes: FakeProcess[] = [];
  const asked: string[] = [];
  const lanes = new TaskLanes({
    spawn: () => { const child = new FakeProcess(); processes.push(child); return child; },
    now: () => 0, limit: () => 3, external: () => [], permissionMessage: () => undefined, changed: () => undefined,
    async browserAgent(lane) { asked.push(lane.key); return { status: "ok", url: "http://localhost:3000/" }; },
  });
  const project = (path: string) => ({ path, identity: "1:" + path });
  const cli = { kind: "parallel" as const, title: "CLI", folder: "/cli", isolated: false, start: { type: "start-provider-cli" as const, runId: "00000000-0000-4000-8000-0000000000c1",
    project: project("/cli"), provider: "anthropic" as const, file: "/bin/claude", prompt: "p", permission: "allow_all" as const, protectedRoot: "/data", selection: "provider-cli:anthropic" } };
  const api = { kind: "parallel" as const, title: "API", folder: "/api", isolated: false, start: { type: "start" as const, runId: "00000000-0000-4000-8000-0000000000a1",
    project: project("/api"), scope: {} as never, protectedRoot: "/data", connection: { endpoint: "http://x", key: "k" }, input: {} as never, references: [], preference: "tomverse_api" } } as never;
  lanes.submit(cli);
  lanes.submit(api);
  const [pc, pa] = processes as [FakeProcess, FakeProcess];
  const request = { tool: "read", mode: "text" } as const;
  pc.emit({ type: "browser-agent", runId: cli.start.runId, requestId: "rc", request });
  pa.emit({ type: "browser-agent", runId: "00000000-0000-4000-8000-0000000000a1", requestId: "ra", request });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(asked, [cli.start.runId]);
  assert.deepEqual(pc.sent.filter((message) => message.type === "browser-agent-result"),
    [{ type: "browser-agent-result", runId: cli.start.runId, requestId: "rc", reply: { status: "ok", url: "http://localhost:3000/" } }]);
  const refused = pa.sent.filter((message) => message.type === "browser-agent-result");
  assert.equal(refused.length, 1);
  assert.equal((refused[0] as { reply: { status: string } }).reply.status, "error");
});
