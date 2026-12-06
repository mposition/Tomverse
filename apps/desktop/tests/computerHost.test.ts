import assert from "node:assert/strict";
import test from "node:test";
import type { ComputerAgentReply } from "../../tomverse-cli/src/computer-tools";
import type { ComputerState } from "../src/computer-contract";
import { DENIED_CLASSES, DENIED_PROGRAMS, denyList, windowDenial } from "../src/host/computer-deny";
import { createComputerHost, INPUT_TICK_MS, tickDistance, USER_INPUT_GRACE_MS, type ComputerHostDeps, type ComputerRun } from "../src/host/computer-host";
import { createFixtureBackend, FIXTURE_APP, FIXTURE_BROWSER } from "../src/host/computer-fixture-backend";
import { computerRequestRefusal, keyInput, mapPoint, type ComputerGateInput } from "../src/host/computer-policy";

const OWN = 777;

// ── The deny list ─────────────────────────────────────────────────────────

test("windows the agent never operates: terminals, code editors, browsers, password managers, system, prompts, remote control, the desktop shell and Tomverse itself", () => {
  const denied = (app: string, cls = "Anything", pid = 1) => windowDenial({ app, cls, pid }, [OWN]);
  for (const [app, why] of [
    ["cmd", "terminal"], ["powershell", "terminal"], ["pwsh", "terminal"], ["WindowsTerminal", "terminal"], ["wsl", "terminal"], ["bash.exe", "terminal"],
    ["Code", "editor"], ["Code - Insiders", "editor"], ["Cursor", "editor"], ["Windsurf", "editor"], ["devenv", "editor"], ["idea64", "editor"],
    ["chrome", "browser"], ["msedge", "browser"], ["firefox", "browser"], ["brave", "browser"], ["Opera", "browser"], ["msedgewebview2", "browser"],
    ["1Password", "secrets"], ["Bitwarden", "secrets"], ["KeePassXC", "secrets"], ["lastpass", "secrets"],
    ["SystemSettings", "system"], ["regedit", "system"], ["taskmgr", "system"], ["mmc", "system"], ["ApplicationFrameHost", "system"],
    ["consent", "prompt"], ["LogonUI", "prompt"], ["CredentialUIBroker", "prompt"], ["explorer", "shell"],
    ["mstsc", "remote"], ["AnyDesk", "remote"], ["TeamViewer", "remote"], ["Tomverse", "self"], ["tomverse-desktop", "self"], ["", "system"],
  ] as const) assert.equal(denied(app), why, app);
  assert.equal(denied("anything", "Shell_TrayWnd"), "shell", "the taskbar, by class");
  assert.equal(denied("anything", "Progman"), "shell", "the desktop itself, by class");
  assert.equal(denied("anything", "ConsoleWindowClass"), "terminal");
  assert.equal(denied("anything", "CASCADIA_HOSTING_WINDOW_CLASS"), "terminal");
  assert.equal(denied("renamed", "Chrome_WidgetWin_1", OWN), "self", "Tomverse's own process is refused by process id whatever it is called");
  // Ordinary programs, including Electron apps an agent builds, are allowed.
  for (const [app, cls] of [["fixture-calc", "FixtureWindow"], ["electron", "Chrome_WidgetWin_1"], ["notepad", "Notepad"], ["MyApp", "WindowsForms10.Window.8.app.0.141b42a_r6_ad1"]] as const) {
    assert.equal(denied(app, cls), null, app);
  }
});

test("the deny list is one list with no duplicates, in lower case, and the backend is given exactly that list with Tomverse's own processes", () => {
  const names = DENIED_PROGRAMS.map(([name]) => name);
  assert.equal(new Set(names).size, names.length);
  assert.ok(names.every((name) => name === name.toLowerCase() && !name.endsWith(".exe")));
  assert.equal(new Set(DENIED_CLASSES.map(([cls]) => cls)).size, DENIED_CLASSES.length);
  for (const required of ["cmd", "powershell", "pwsh", "windowsterminal", "code", "cursor", "msedgewebview2", "chrome", "msedge", "firefox", "1password", "bitwarden", "keepass", "systemsettings", "taskmgr", "regedit", "consent", "logonui", "explorer"]) {
    assert.ok(names.includes(required), required);
  }
  const list = denyList([OWN]);
  assert.deepEqual([...list.programs], names);
  assert.deepEqual([...list.classes], DENIED_CLASSES.map(([cls]) => cls));
  assert.deepEqual([...list.pids], [OWN]);
});

// ── Pure decisions ────────────────────────────────────────────────────────

test("a point of the agent's picture maps onto the real display and nothing outside the picture is a point", () => {
  const shot = { imageWidth: 200, imageHeight: 100, width: 400, height: 200 };
  assert.deepEqual(mapPoint(shot, 0, 0), { x: 0, y: 0 });
  assert.deepEqual(mapPoint(shot, 100, 50), { x: 200, y: 100 });
  assert.deepEqual(mapPoint(shot, 199, 99), { x: 398, y: 198 });
  for (const [x, y] of [[-1, 0], [0, -1], [200, 0], [0, 100], [1000, 1000], [1.5, 2], [Number.NaN, 0]]) assert.equal(mapPoint(shot, x!, y!), null, `${x},${y}`);
  assert.deepEqual(mapPoint({ imageWidth: 3, imageHeight: 3, width: 4, height: 4 }, 2, 2), { x: 2, y: 2 });
});

test("a key becomes a virtual key only from the allowed list", () => {
  assert.deepEqual(keyInput("ctrl+a"), { ctrl: true, shift: false, vk: 0x41 });
  assert.deepEqual(keyInput("shift+tab"), { ctrl: false, shift: true, vk: 0x09 });
  assert.deepEqual(keyInput("enter"), { ctrl: false, shift: false, vk: 0x0d });
  assert.deepEqual(keyInput("ctrl+shift+z"), { ctrl: true, shift: true, vk: 0x5a });
  for (const refused of ["alt+f4", "win+r", "ctrl+alt+delete", "f5", "ctrl+v", "ctrl+w", "x"]) assert.equal(keyInput(refused), null, refused);
});

const gate = (over: Partial<ComputerGateInput> = {}): ComputerGateInput => ({
  enabled: true, supported: true, eventRunId: "run", activeRunId: "run", taskId: "task", taskRunning: true, toolsGiven: true, suspended: false, scope: "acct",
  tool: "click", control: "active", stopKey: true, ...over,
});

test("the gate refuses unless the switch, the system, the run, the task, the control and the stop key all agree", () => {
  assert.equal(computerRequestRefusal(gate()), null);
  assert.equal(computerRequestRefusal(gate({ tool: "screenshot", stopKey: false })), null, "looking needs no stop key");
  assert.match(computerRequestRefusal(gate({ enabled: false }))!, /turned off/);
  assert.match(computerRequestRefusal(gate({ supported: false }))!, /not supported/);
  assert.match(computerRequestRefusal(gate({ eventRunId: "other" }))!, /not running/);
  assert.match(computerRequestRefusal(gate({ taskRunning: false }))!, /not running/);
  assert.match(computerRequestRefusal(gate({ toolsGiven: false }))!, /not running/);
  assert.match(computerRequestRefusal(gate({ suspended: true }))!, /not running/);
  assert.match(computerRequestRefusal(gate({ scope: null }))!, /not available/);
  assert.match(computerRequestRefusal(gate({ taskId: null }))!, /not available/);
  assert.match(computerRequestRefusal(gate({ control: "stopped" }))!, /stopped the agent/);
  assert.match(computerRequestRefusal(gate({ control: "stopped", tool: "screenshot" }))!, /stopped the agent/, "a stopped agent cannot even look");
  assert.match(computerRequestRefusal(gate({ stopKey: false }))!, /stop key/);
});

// ── The host, against a fake screen ───────────────────────────────────────

function rig(over: { enabled?: boolean; backend?: boolean; stopKey?: boolean; clean?: (text: string) => string } = {}) {
  let clock = 1_000_000;
  // The fake system input clock runs on the host's fake clock, so the tests move both with one `tick`.
  const backend = createFixtureBackend(() => clock);
  let enabled = over.enabled ?? true;
  let runNow: ComputerRun = { runId: "run", taskId: "task", running: true, toolsGiven: true, suspended: false, scope: "acct" };
  const replies: ComputerAgentReply[] = [];
  const states: ComputerState[] = [];
  const moves: string[] = [];
  let stopHandler: (() => void) | undefined;
  const deps: ComputerHostDeps = {
    createBackend: () => (over.backend === false ? null : backend),
    enabled: () => enabled, setEnabled: (value) => { enabled = value; },
    run: () => runNow, ownPids: () => [OWN], publish: (state) => states.push(state),
    reply: (_run, _request, reply) => replies.push(reply), clean: over.clean ?? ((text) => text),
    registerStopKey: (handler) => { if (over.stopKey === false) return false; stopHandler = handler; return true; },
    unregisterStopKey: () => { stopHandler = undefined; }, now: () => clock,
    stepAside: async () => { moves.push("aside"); }, comeBack: (options) => { moves.push(options?.quiet ? "back-quiet" : "back"); },
  };
  const host = createComputerHost(deps);
  const ask = async (request: unknown, runId = "run") => { const before = replies.length; await host.handle({ runId, requestId: "r" + before, request }); return replies.slice(before); };
  return { host, backend, replies, states, moves, ask, tick: (ms: number) => { clock += ms; }, stop: () => stopHandler?.(), setRun: (next: Partial<ComputerRun>) => { runNow = { ...runNow, ...next }; },
    hasStopHandler: () => stopHandler !== undefined };
}
const errorOf = (replies: ComputerAgentReply[]) => (replies.length === 0 ? "no reply" : replies[0]!.status === "error" ? replies[0]!.message : "ok");
const click = (x: number, y: number, double = false) => ({ tool: "click", x, y, button: "left", double });
const CLICK = click(10, 10, true);
const ENTER = { tool: "key", key: "enter" } as const;

test("turning the tools on needs the confirmation, and nothing works while they are off or on a system without a backend", async () => {
  const off = rig({ enabled: false });
  assert.equal(off.host.toolsAvailable(), false, "a run gets no computer tools while the switch is off");
  assert.match(errorOf(await off.ask({ tool: "screenshot" })), /turned off/);
  await assert.rejects(() => off.host.command({ type: "enable", enabled: true, confirmed: false }), /Confirm/);
  assert.equal(off.host.toolsAvailable(), false);
  await off.host.command({ type: "enable", enabled: true, confirmed: true });
  assert.equal(off.host.toolsAvailable(), true);
  const none = rig({ backend: false });
  assert.equal(none.host.state().supported, false);
  assert.equal(none.host.toolsAvailable(), false);
  await assert.rejects(() => none.host.command({ type: "enable", enabled: true, confirmed: true }), /not supported/);
  assert.match(errorOf(await none.ask({ tool: "screenshot" })), /not supported/);
  for (const removed of ["list", "select", "revoke"]) await assert.rejects(() => off.host.command({ type: removed }), Error, `${removed} is no longer a command`);
});

test("a screenshot is the whole screen with no window to choose; a click is mapped onto the display and done; a point outside the picture is not", async () => {
  const r = rig();
  const [shot] = await r.ask({ tool: "screenshot" });
  assert.ok(shot!.status === "ok" && shot.image && shot.width === 800 && shot.height === 450);
  assert.deepEqual(Object.keys(shot!).sort(), ["height", "image", "status", "width"], "nothing about a window");
  assert.equal(r.host.state().control, "idle");
  assert.equal((await r.ask(click(100, 60)))[0]!.status, "ok");
  assert.deepEqual(r.backend.done.at(-1), { kind: "click", x: 200, y: 120, button: "left", double: false }, "the point is in the display's own pixels");
  for (const [x, y] of [[800, 10], [10, 450], [5000, 5000]]) assert.match(errorOf(await r.ask(click(x!, y!))), /outside/);
  assert.equal(r.backend.done.length, 1, "nothing outside the picture was clicked");
});

test("Tomverse steps aside before the agent looks or acts, and comes back when the stop key is pressed", async () => {
  const r = rig();
  await r.ask({ tool: "screenshot" });
  await r.ask(ENTER);
  assert.deepEqual(r.moves, ["aside", "aside"]);
  r.stop();
  assert.equal(r.moves.at(-1), "back");
});

test("an action before any screenshot has no coordinates to map and is refused, a key included", async () => {
  const r = rig();
  assert.match(errorOf(await r.ask(click(1, 1))), /screenshot first/);
  assert.match(errorOf(await r.ask({ tool: "scroll", x: 1, y: 1, dx: 0, dy: 1 })), /screenshot first/);
  assert.match(errorOf(await r.ask(ENTER)), /screenshot first/);
  assert.deepEqual(r.backend.done, []);
});

test("input that would land in a window the agent never operates is refused at the point, says why, and does not stop the agent", async () => {
  const r = rig();
  await r.ask({ tool: "screenshot" });
  // The right half of the fake screen is a browser.
  assert.match(errorOf(await r.ask(click(600, 100))), /a browser \(use the browser_\* tools/);
  assert.match(errorOf(await r.ask({ tool: "scroll", x: 600, y: 100, dx: 0, dy: 3 })), /a browser/);
  assert.deepEqual(r.backend.done, []);
  assert.equal(r.host.state().control, "idle");
  // The keyboard of a denied window is refused the same way.
  r.backend.state.focus = FIXTURE_BROWSER;
  assert.match(errorOf(await r.ask({ tool: "type", text: "hello" })), /a browser/);
  // Tomverse's own window, by its process id: the agent is told to ask the person to move it.
  r.backend.state.focus = { app: "renamed", cls: "Chrome_WidgetWin_1", pid: OWN };
  assert.match(errorOf(await r.ask(ENTER)), /Tomverse Desktop.*Ask the user to move Tomverse out of the way/);
  // No focus at all.
  r.backend.state.focus = null;
  assert.match(errorOf(await r.ask(ENTER)), /Click the field first/);
  assert.deepEqual(r.backend.done, []);
  r.backend.state.focus = FIXTURE_APP;
  assert.equal(errorOf(await r.ask(ENTER)), "ok");
});

test("no picture is used while a password manager or a system sign-in prompt is on the screen, with the keyboard or not", async () => {
  for (const secret of [{ app: "1Password", cls: "X", pid: 9 }, { app: "CredentialUIBroker", cls: "X", pid: 9 }, { app: "LogonUI", cls: "X", pid: 9 }]) {
    for (const where of ["focus", "shown"] as const) {
      const r = rig();
      await r.ask({ tool: "screenshot" });
      if (where === "focus") r.backend.state.focus = secret;
      else r.backend.state.shown = [FIXTURE_APP, secret, FIXTURE_BROWSER];
      assert.match(errorOf(await r.ask({ tool: "screenshot" })), /is on the screen, so the picture was not used/, `${secret.app} ${where}`);
      // The earlier picture is forgotten too: nothing can be acted on until a picture is taken again.
      assert.match(errorOf(await r.ask(click(1, 1))), /screenshot first/, secret.app);
      // Once it is closed or minimized, the screen can be seen again.
      r.backend.state.focus = FIXTURE_APP;
      r.backend.state.shown = [FIXTURE_APP, FIXTURE_BROWSER];
      assert.equal((await r.ask({ tool: "screenshot" }))[0]!.status, "ok");
    }
  }
  // A browser in front is only refused for input; its picture may be taken.
  const r = rig();
  r.backend.state.focus = FIXTURE_BROWSER;
  assert.equal((await r.ask({ tool: "screenshot" }))[0]!.status, "ok");
});

test("text that looks like a credential is not typed, whatever the CLI did", async () => {
  const r = rig({ clean: (text) => text.replace(/sk-[A-Za-z0-9]{16,}/g, "[redacted]") });
  await r.ask({ tool: "screenshot" });
  assert.match(errorOf(await r.ask({ tool: "type", text: "sk-ABCDEFGHIJKLMNOPQRSTUV" })), /credential/);
  assert.deepEqual(r.backend.done, []);
});

test("a key outside the allowed list, and a request that still names a window, are refused", async () => {
  const r = rig();
  await r.ask({ tool: "screenshot" });
  assert.equal((await r.ask({ tool: "key", key: "alt+f4" }))[0]!.status, "error", "the contract itself does not accept it");
  assert.equal((await r.ask({ tool: "key", key: "ctrl+v" }))[0]!.status, "error", "no pasting");
  assert.equal((await r.ask({ tool: "key", window: "3c4d:4243", key: "enter" }))[0]!.status, "error", "the old shape is not accepted");
  assert.deepEqual(r.backend.done, []);
});

test("the person touching the mouse or keyboard stops the agent; their approval click does not; handing back resumes", async () => {
  const r = rig();
  await r.ask({ tool: "screenshot" });
  // The person's last input was a minute ago: fine.
  assert.equal((await r.ask(ENTER))[0]!.status, "ok");
  // They click the approval card, which the host is told about: not interference.
  r.backend.userInput(5);
  r.host.noteApprovalAnswered();
  assert.equal((await r.ask(ENTER))[0]!.status, "ok");
  // They move the mouse while the agent thinks.
  r.tick(2_000);
  r.backend.userInput(300);
  const [stopped] = await r.ask(ENTER);
  assert.match(errorOf([stopped!]), /used the mouse or keyboard/);
  assert.equal(r.host.state().control, "stopped");
  assert.equal(r.host.state().notice, "user-input");
  assert.equal(r.backend.done.length, 2);
  // Tomverse comes back where the person can hand control back, without taking the keyboard from what they are doing.
  assert.equal(r.moves.at(-1), "back-quiet");
  // Even when the person is idle again, the agent stays stopped until they hand control back.
  r.backend.userInput(60_000);
  assert.match(errorOf(await r.ask(ENTER)), /stopped the agent/);
  assert.match(errorOf(await r.ask({ tool: "screenshot" })), /stopped the agent/, "it cannot even look");
  await r.host.command({ type: "give" });
  assert.equal(r.host.state().control, "idle");
  assert.equal((await r.ask(ENTER))[0]!.status, "ok");
  assert.ok(USER_INPUT_GRACE_MS > 0);
});

test("a new run of the task starts with control handed back; a stop and the old picture do not carry over", async () => {
  const r = rig();
  await r.ask({ tool: "screenshot" });
  await r.host.command({ type: "take" });
  assert.match(errorOf(await r.ask({ tool: "screenshot" })), /stopped the agent/);
  r.setRun({ runId: "run-2" });
  assert.equal((await r.ask({ tool: "screenshot" }, "run-2"))[0]!.status, "ok");
  assert.equal(r.host.state().control, "idle");
  assert.equal(r.host.state().notice, null);
  r.setRun({ runId: "run-3" });
  assert.match(errorOf(await r.ask(ENTER, "run-3")), /screenshot first/);
});

test("Take control stops the agent, and so does the global stop key, which is registered at the first request", async () => {
  const r = rig();
  assert.equal(r.hasStopHandler(), false, "nothing is registered before an agent uses the screen");
  await r.ask({ tool: "screenshot" });
  assert.ok(r.hasStopHandler());
  assert.equal(r.host.state().stopKey, "Ctrl+Alt+Shift+X");
  await r.host.command({ type: "take" });
  assert.equal(r.host.state().control, "stopped");
  assert.match(errorOf(await r.ask(ENTER)), /stopped the agent/);
  await r.host.command({ type: "give" });
  r.stop();
  assert.equal(r.host.state().control, "stopped");
  assert.equal(r.host.state().notice, "stop-key");
  assert.deepEqual(r.backend.done, []);
});

test("without the global stop key the agent can look but does not act", async () => {
  const r = rig({ stopKey: false });
  assert.equal((await r.ask({ tool: "screenshot" }))[0]!.status, "ok");
  assert.equal(r.host.state().stopKey, null);
  assert.equal(r.host.state().notice, "stop-key-unavailable");
  assert.match(errorOf(await r.ask(ENTER)), /stop key/);
  assert.deepEqual(r.backend.done, []);
});

test("a request of a run that is not the live one, a stopped task or a run without the tools is refused", async () => {
  const r = rig();
  assert.match(errorOf(await r.ask({ tool: "screenshot" }, "old-run")), /not running/);
  r.setRun({ toolsGiven: false });
  assert.match(errorOf(await r.ask({ tool: "screenshot" })), /not running/);
  r.setRun({ toolsGiven: true, running: false });
  assert.match(errorOf(await r.ask({ tool: "screenshot" })), /not running/);
  r.setRun({ running: true, taskId: null });
  assert.match(errorOf(await r.ask({ tool: "screenshot" })), /not available/);
  r.setRun({ taskId: "task" });
  assert.equal((await r.ask({ tool: "screenshot" }))[0]!.status, "ok");
  assert.equal((await r.ask({ nonsense: true }))[0]!.status, "error");
});

test("a reply to a run that ended while the request was in flight is dropped", async () => {
  const r = rig();
  await r.ask({ tool: "screenshot" });
  const send = r.backend.act.bind(r.backend);
  r.backend.act = async (...args) => { r.setRun({ runId: "next" }); return send(...args); };
  assert.deepEqual(await r.ask(ENTER), []);
});

test("turning the switch off releases the stop key and refuses everything after", async () => {
  const r = rig();
  await r.ask({ tool: "screenshot" });
  await r.host.command({ type: "enable", enabled: false, confirmed: false });
  assert.equal(r.hasStopHandler(), false);
  assert.match(errorOf(await r.ask({ tool: "screenshot" })), /turned off/);
});

test("the stop key, Take control, the end of the run and turning the switch off abort the input that is being sent", async () => {
  for (const how of ["stop-key", "take", "abort", "off"] as const) {
    const r = rig();
    await r.ask({ tool: "screenshot" });
    let seen: AbortSignal | undefined;
    let entered!: () => void;
    const started = new Promise<void>((resolve) => { entered = resolve; });
    // A backend that is in the middle of sending input and ends only when it is told to stop.
    r.backend.act = (_size, _action, _deny, signal) => {
      seen = signal;
      entered();
      return new Promise((_resolve, reject) => signal!.addEventListener("abort", () => reject(signal!.reason), { once: true }));
    };
    const pending = r.ask(CLICK);
    await started;
    assert.ok(seen, `${how}: the backend is given the abort signal`);
    assert.equal(seen.aborted, false);
    if (how === "stop-key") r.stop();
    else if (how === "take") await r.host.command({ type: "take" });
    else if (how === "abort") r.host.abortAll();
    else await r.host.command({ type: "enable", enabled: false, confirmed: false });
    assert.equal(seen.aborted, true, `${how}: the signal is aborted at once`);
    assert.match(errorOf(await pending), /stopped.*Part of the action may already have been done/, how);
  }
});

test("a request that is already stopped never reaches the backend's input", async () => {
  const r = rig();
  await r.ask({ tool: "screenshot" });
  let called = 0;
  r.backend.act = async () => { called += 1; return { performed: true }; };
  const last = r.backend.lastInput.bind(r.backend);
  // The stop key is pressed while the host is still reading the person's last input.
  r.backend.lastInput = async () => { r.stop(); return last(); };
  const replies = await r.ask(ENTER);
  assert.equal(replies[0]!.status, "error");
  assert.equal(called, 0);
});

// ── A refusal that the person caused, and an action that went out only in part ──

test("a refusal that sent nothing does not move the baseline, so the person's input during the refused call still stops the agent", async () => {
  const r = rig();
  await r.ask({ tool: "screenshot" });
  r.backend.act = async () => {
    // The person grabs the mouse a second into the call; the backend then refuses for a standing reason.
    r.tick(1_200);
    r.backend.userInput(200);
    return { performed: false, reason: "resized" };
  };
  assert.match(errorOf(await r.ask(CLICK)), /changed size/);
  assert.equal(r.host.state().control, "idle", "a standing condition is not the person");
  r.tick(500);
  r.backend.userInput(700);
  assert.match(errorOf(await r.ask(ENTER)), /used the mouse or keyboard/);
  assert.equal(r.host.state().control, "stopped");
});

test("a refusal because the pointer or the focus changed under the input is the person's: the agent stops", async () => {
  for (const reason of ["cursor-moved", "focus-lost", "user-input"]) {
    const r = rig();
    await r.ask({ tool: "screenshot" });
    r.backend.act = async () => ({ performed: false, reason });
    const [reply] = await r.ask(CLICK);
    assert.match(errorOf([reply!]), /used the mouse or keyboard, so the agent stopped/, reason);
    assert.match(errorOf([reply!]), /Nothing was done/, reason);
    assert.equal(r.host.state().control, "stopped", reason);
    assert.equal(r.host.state().notice, "user-input", reason);
    assert.match(errorOf(await r.ask(ENTER)), /stopped the agent/, `${reason}: it stays stopped`);
  }
});

test("standing refusals do not stop the agent", async () => {
  // "changed": another window came under the point, which the agent's own first click may have opened.
  for (const reason of ["denied", "resized", "outside", "cursor-failed", "no-focus", "changed", "something-new"]) {
    const r = rig();
    await r.ask({ tool: "screenshot" });
    r.backend.act = async () => ({ performed: false, reason });
    assert.equal((await r.ask(CLICK))[0]!.status, "error", reason);
    assert.equal(r.host.state().control, "idle", reason);
  }
});

test("a double click or a two-axis scroll that went out in part is reported as partial and is not to be repeated", async () => {
  const r = rig();
  await r.ask({ tool: "screenshot" });
  r.backend.act = async () => ({ performed: false, reason: "resized", delivered: 1, planned: 2 });
  const message = errorOf(await r.ask(CLICK));
  assert.match(message, /Only part of the action was done: 1 of 2 inputs/);
  assert.match(message, /Do not repeat it; take a screenshot/);
  assert.doesNotMatch(message, /nothing was done/i, "it never says that nothing happened");
  assert.equal(r.host.state().control, "idle");
  // The same for a scroll, and the person's hand in it still stops the agent while telling what went out.
  r.backend.act = async () => ({ performed: false, reason: "cursor-moved", delivered: 1, planned: 2 });
  const scrolled = errorOf(await r.ask({ tool: "scroll", x: 10, y: 10, dx: 3, dy: 3 }));
  assert.match(scrolled, /used the mouse or keyboard, so the agent stopped/);
  assert.match(scrolled, /1 of 2 inputs went out before the mouse pointer was moved away/);
  assert.equal(r.host.state().control, "stopped");
});

test("typing that stopped part-way says how much was typed, whether the focus left or Windows stopped taking the input", async () => {
  for (const [reason, stops] of [["focus-lost", true], ["input-failed", false]] as const) {
    const r = rig();
    await r.ask({ tool: "screenshot" });
    r.backend.act = async () => ({ performed: false, reason, typed: 32 });
    const message = errorOf(await r.ask({ tool: "type", text: "x".repeat(100) }));
    assert.match(message, /Only part of the text was typed: 32 characters went in before/, reason);
    assert.match(message, /Do not type it again/, reason);
    assert.equal(r.host.state().control, stops ? "stopped" : "idle", reason);
  }
});

test("a request that ends while input may be going out tells the agent part of it may be done; one that was only looking does not", async () => {
  const r = rig();
  await r.ask({ tool: "screenshot" });
  r.backend.act = async () => { throw new Error("PowerShell ended."); };
  assert.match(errorOf(await r.ask(CLICK)), /could not be completed\. Part of the action may already have been done/);
  r.backend.capture = async () => { throw new Error("no picture"); };
  const looked = errorOf(await r.ask({ tool: "screenshot" }));
  assert.match(looked, /could not be completed/);
  assert.doesNotMatch(looked, /already have been done/);
});

test("a screenshot does not move the baseline: what the person did before it still stops the next action", async () => {
  const r = rig();
  await r.ask({ tool: "screenshot" });
  r.tick(2_000);
  r.backend.userInput(300);
  await r.ask({ tool: "screenshot" });
  r.tick(200);
  let sent = false;
  r.backend.act = async () => { sent = true; return { performed: true }; };
  assert.match(errorOf(await r.ask(CLICK)), /used the mouse or keyboard/);
  assert.equal(sent, false);
});

// ── The agent's own input is compared on the system's input clock ─────────

/** A rig whose first action has gone out, so the reference is the agent's own input tick. */
async function afterAgentInput() {
  const r = rig();
  await r.ask({ tool: "screenshot" });
  r.tick(USER_INPUT_GRACE_MS + 100);
  assert.equal(errorOf(await r.ask(ENTER)), "ok");
  return r;
}

test("after the agent's own input the person's input counts at once; the long grace is only for the person's own click", async () => {
  const r = await afterAgentInput();
  r.tick(150);
  r.backend.userInput(0);
  let sent = false;
  r.backend.act = async () => { sent = true; return { performed: true }; };
  assert.match(errorOf(await r.ask(ENTER)), /used the mouse or keyboard/);
  assert.equal(sent, false);
});

test("the person typing after the agent's last input but before the backend finished is caught on the next action", async () => {
  const r = await afterAgentInput();
  const send = r.backend.act.bind(r.backend);
  r.backend.act = async (...args) => {
    const outcome = await send(...args);
    r.tick(40);
    r.backend.userInput(0);
    r.tick(30);
    return outcome;
  };
  assert.equal(errorOf(await r.ask(CLICK)), "ok");
  const doneBefore = r.backend.done.length;
  r.backend.act = send;
  assert.match(errorOf(await r.ask(ENTER)), /used the mouse or keyboard/);
  assert.equal(r.backend.done.length, doneBefore, "nothing more was sent");
});

test("input that is only the agent's own, or within one timer tick of it, never stops the agent", async () => {
  const r = await afterAgentInput();
  for (let n = 0; n < 3; n += 1) {
    r.tick(300);
    assert.equal(errorOf(await r.ask(ENTER)), "ok", "the agent's own earlier input is not the person's");
  }
  const sentTick = (await r.backend.lastInput()).inputTick;
  for (const offset of [-500, -1, 0, 1, INPUT_TICK_MS]) {
    r.backend.state.inputTick = (sentTick + offset) >>> 0;
    r.backend.act = async () => ({ performed: true, sentTick });
    assert.equal(errorOf(await r.ask(ENTER)), "ok", `input ${offset} ms from the agent's tick`);
  }
  r.backend.state.inputTick = (sentTick + INPUT_TICK_MS + 1) >>> 0;
  assert.match(errorOf(await r.ask(ENTER)), /used the mouse or keyboard/, "one millisecond past the tick is the person's");
});

test("the tick clock wraps around: a small input tick just after a large sent tick is later, not earlier", async () => {
  const r = rig();
  await r.ask({ tool: "screenshot" });
  r.backend.act = async () => ({ performed: true, sentTick: 4_294_967_290 });
  assert.equal(errorOf(await r.ask(ENTER)), "ok");
  r.backend.lastInput = async () => ({ idleMs: 1_000, inputTick: 5 });
  assert.equal(errorOf(await r.ask(ENTER)), "ok");
  r.backend.lastInput = async () => ({ idleMs: 1_000, inputTick: 30 });
  assert.match(errorOf(await r.ask(ENTER)), /used the mouse or keyboard/);
  assert.equal(tickDistance(5, 4_294_967_290), 11);
  assert.equal(tickDistance(4_294_967_290, 5), -11);
});

test("an input tick that cannot be read counts as the person's", async () => {
  const r = await afterAgentInput();
  r.backend.lastInput = async () => ({ idleMs: 1_000, inputTick: Number.NaN });
  assert.match(errorOf(await r.ask(ENTER)), /used the mouse or keyboard/);
});

test("after the person's own click the agent is not stopped by input inside the grace, and is by input after it", async () => {
  for (const [later, stops] of [[USER_INPUT_GRACE_MS - 1, false], [USER_INPUT_GRACE_MS, false], [USER_INPUT_GRACE_MS + 1, true]] as const) {
    const r = await afterAgentInput();
    r.host.noteApprovalAnswered();
    r.tick(later);
    r.backend.userInput(0);
    const reply = await r.ask(ENTER);
    if (stops) assert.match(errorOf(reply), /used the mouse or keyboard/, `${later} ms after the click`);
    else assert.equal(errorOf(reply), "ok", `${later} ms after the click`);
  }
});
