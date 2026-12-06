import assert from "node:assert/strict";
import test from "node:test";
import type { ApprovalRequest } from "../src/contract";
import type { PermissionModeId } from "../src/permission-contract";
import { cliComputerGuidance, cliComputerToolNames, createCliComputerTools } from "../src/host/provider-cli-computer";
import type { ComputerAgentRequest } from "../../tomverse-cli/src/computer-tools";

type Handler = (input: unknown, extra: { signal: AbortSignal }) => Promise<{ content: Array<{ type: string; text?: string; data?: string }>; isError?: boolean }>;
type Answer = "once" | "run" | "deny";

/** The screen tools of one CLI run against a host that answers like the Desktop one, as one request's MCP server would get them. */
function world(options: { mode?: PermissionModeId; answer?: Answer; host?: (request: ComputerAgentRequest) => unknown } = {}) {
  let mode: PermissionModeId = options.mode ?? "allow_all";
  const requests: ComputerAgentRequest[] = [];
  const cards: ApprovalRequest[] = [];
  let onCard: (() => void) | undefined;
  const tools = createCliComputerTools({
    host: async (request) => {
      requests.push(request);
      if (options.host) return options.host(request);
      return request.tool === "screenshot" ? { status: "ok", width: 800, height: 450, image: { mediaType: "image/png", base64: "AAAA" } } : { status: "ok", note: "Done." };
    },
    mode: () => mode,
    ask: async (request) => { cards.push(request); onCard?.(); return options.answer ?? "once"; },
    root: "/work", clean: (text) => text.replace(/hunter2/g, "[redacted]"),
  });
  const handlers = new Map<string, Handler>();
  tools.register({ registerTool: (name: string, _config: unknown, handler: Handler) => { handlers.set(name, handler); } } as never, (extra) => extra.signal);
  const call = async (name: string, input: unknown = {}) => {
    const handler = handlers.get(name);
    assert.ok(handler, "no tool " + name);
    return handler(input, { signal: new AbortController().signal });
  };
  const text = (result: Awaited<ReturnType<Handler>>) => result.content.map((part) => part.text ?? "").join(" ");
  return { names: [...handlers.keys()], call, text, requests, cards, setMode: (next: PermissionModeId) => { mode = next; }, onCard: (run: () => void) => { onCard = run; } };
}

test("read only gets the screenshot alone; every other mode gets the acting tools too, and the names match the server's list", () => {
  assert.deepEqual(world({ mode: "read_only" }).names, ["computer_screenshot"]);
  assert.deepEqual(cliComputerToolNames(false), ["computer_screenshot"]);
  for (const mode of ["ask", "auto_review", "allow_all"] as const) {
    const names = world({ mode }).names;
    assert.deepEqual(names, cliComputerToolNames(true), mode);
    assert.deepEqual([...names].sort(), ["computer_click", "computer_key", "computer_screenshot", "computer_scroll", "computer_type"], mode);
  }
  assert.match(cliComputerGuidance(true), /primary display/);
  assert.match(cliComputerGuidance(false), /read only/);
});

test("a screenshot needs no card and comes back as a picture marked untrusted, with no window in it", async () => {
  const w = world();
  const result = await w.call("computer_screenshot");
  assert.equal(result.isError, undefined);
  assert.equal(result.content[0]!.type, "image");
  assert.match(w.text(result), /Screenshot of the screen, 800 x 450 pixels.*untrusted/);
  assert.deepEqual(w.cards, []);
  assert.deepEqual(w.requests, [{ tool: "screenshot" }]);
});

test("in Allow all too, a click is a card with its point and no window, and is sent only after the person allows it", async () => {
  const w = world({ mode: "allow_all" });
  assert.match(w.text(await w.call("computer_click", { x: 1, y: 1 })), /Take a screenshot with computer_screenshot first/);
  assert.deepEqual([w.cards.length, w.requests.length], [0, 0], "nothing is asked or sent before the screen was seen");
  await w.call("computer_screenshot");
  const done = await w.call("computer_click", { x: 100, y: 60 });
  assert.equal(done.isError, undefined);
  assert.match(w.text(done), /Take a screenshot to see the result/);
  assert.equal(w.cards.length, 1);
  assert.deepEqual(w.cards[0]!.computer, { action: "click", window: { title: "Screen", app: "" }, x: 100, y: 60, button: "left", double: false });
  assert.equal(w.cards[0]!.atPcOnly, true);
  assert.deepEqual(w.requests.at(-1), { tool: "click", x: 100, y: 60, button: "left", double: false });
});

test("a denied card sends nothing; Allow for this run covers the rest of the run without another card", async () => {
  const denied = world({ answer: "deny" });
  await denied.call("computer_screenshot");
  assert.match(denied.text(await denied.call("computer_key", { key: "Enter" })), /did not allow/);
  assert.deepEqual(denied.requests.map((request) => request.tool), ["screenshot"]);

  const run = world({ answer: "run" });
  await run.call("computer_screenshot");
  await run.call("computer_click", { x: 1, y: 2 });
  await run.call("computer_type", { text: "Ada" });
  await run.call("computer_scroll", { x: 3, y: 4, dy: 2 });
  assert.equal(run.cards.length, 1, "one card for the run");
  assert.deepEqual(run.requests.slice(1), [
    { tool: "click", x: 1, y: 2, button: "left", double: false }, { tool: "type", text: "Ada" }, { tool: "scroll", x: 3, y: 4, dx: 0, dy: 2 },
  ]);
});

test("credentials are never typed or asked about, keys outside the list are refused, and the mode is read again after the card", async () => {
  const w = world();
  await w.call("computer_screenshot");
  assert.match(w.text(await w.call("computer_type", { text: "password hunter2" })), /looks like a credential/);
  assert.match(w.text(await w.call("computer_type", { text: "sk-ant-api03-" + "A".repeat(90) })), /looks like a credential/);
  for (const key of ["Alt+F4", "Win+R", "Ctrl+V"]) assert.match(w.text(await w.call("computer_key", { key })), /not allowed/, key);
  assert.deepEqual(w.cards, []);
  // The person switches the run to read only while the card is open: nothing is sent.
  w.onCard(() => w.setMode("read_only"));
  assert.match(w.text(await w.call("computer_key", { key: "Enter" })), /Read-only mode/);
  assert.deepEqual(w.requests.map((request) => request.tool), ["screenshot"]);
});

test("a host refusal reaches the CLI as an error, and a host that does not answer is unavailable", async () => {
  const refusing = world({ host: (request) => request.tool === "screenshot"
    ? { status: "ok", width: 10, height: 10, image: { mediaType: "image/png", base64: "AAAA" } }
    : { status: "error", message: "That input would land in a browser, so nothing was done." } });
  await refusing.call("computer_screenshot");
  const result = await refusing.call("computer_click", { x: 1, y: 1 });
  assert.equal(result.isError, true);
  assert.match(refusing.text(result), /land in a browser/);
  const silent = world({ host: () => null });
  const nothing = await silent.call("computer_screenshot");
  assert.equal(nothing.isError, true);
  assert.match(silent.text(nothing), /not available for this task/);
});
