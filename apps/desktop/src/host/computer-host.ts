import { computerAgentRequest, type ComputerAgentReply, type ComputerAgentRequest } from "../../../tomverse-cli/src/computer-tools";
import { computerCommand, type ComputerCommand, type ComputerNotice, type ComputerResult, type ComputerState } from "../computer-contract";
import type { ActOutcome, BackendAction, ComputerBackend } from "./computer-backend";
import { denyList, windowDenial } from "./computer-deny";
import { computerRequestRefusal, isUserIntervention, keyInput, mapPoint, partialText, refusalText, type ComputerShot } from "./computer-policy";

/**
 * The host side of the computer tools: the screen (the primary display), the screenshot and the input, and every check before the
 * agent touches it. The agent is given the screen while its task's run is live and the person has not stopped it; every request is
 * checked against all of that here, again, before the operating system is asked. There is no window to choose: the windows the agent
 * never operates (computer-deny.ts) are refused at the point of input, in the backend's own call.
 */

/** The longest side of the picture the agent gets. Larger displays are scaled down; its coordinates are pixels of that picture. */
export const COMPUTER_IMAGE_EDGE = 1568;
/** After the person's own click that the host is told of (an approval card, the hand-back, sending the task): their hand leaving the mouse is part of it. */
export const USER_INPUT_GRACE_MS = 400;
/** One timer tick of the system's input clock (about 15.6 ms). Input is stamped in whole ticks, so input within one tick of the agent's own cannot be told from it. */
export const INPUT_TICK_MS = 16;

/** How far `inputTick` is after `sentTick` on the 32-bit tick clock, which wraps around (about every 49.7 days). */
export const tickDistance = (inputTick: number, sentTick: number) => (inputTick - sentTick) | 0;
export const COMPUTER_STOP_KEY = "CommandOrControl+Alt+Shift+X";

export type ComputerRun = { runId: string | null; taskId: string | null; running: boolean; toolsGiven: boolean; suspended: boolean; scope: string | null };

export type ComputerHostDeps = {
  /** The backend of this operating system, or null where there is none (the feature then says it is not supported). */
  createBackend(): ComputerBackend | null;
  /** The person's switch (off by default). */
  enabled(): boolean;
  setEnabled(value: boolean): void;
  run(): ComputerRun;
  /** The processes of Tomverse Desktop itself: the agent never operates their windows. */
  ownPids(): number[];
  publish(state: ComputerState): void;
  reply(runId: string, requestId: string, reply: ComputerAgentReply): void;
  clean(text: string): string;
  /** The key that stops the agent from anywhere. Returns false when it could not be registered. */
  registerStopKey(handler: () => void): boolean;
  unregisterStopKey(): void;
  now(): number;
  /** Moves the Tomverse window out of the agent's display (minimizes it) before the agent looks or acts. */
  stepAside?(): Promise<void>;
  /** Brings the Tomverse window back after it stepped aside (the person stopped the agent); `quiet`: without taking the focus. */
  comeBack?(options?: { quiet?: boolean }): void;
};

const fail = (message: string): ComputerAgentReply => ({ status: "error", message });
/** The windows whose picture is never taken while they have the keyboard: what they show is the person's secret. */
const NEVER_SEEN = new Set(["secrets", "prompt"]);

export function createComputerHost(deps: ComputerHostDeps) {
  let backend: ComputerBackend | null | undefined;
  let shot: ComputerShot | undefined;
  let control: "active" | "stopped" = "active";
  let notice: ComputerNotice | null = null;
  let stopKeyReady = false;
  let busy = 0;
  /** The run the agent last served: a new run starts with control handed back and the person's own input as the baseline. */
  let servedRun: string | null = null;
  /**
   * What the person's own input is measured from. After something the person did (and the host is told of), it is the host's clock
   * plus a grace for the hand leaving the mouse. After the agent's own input it is the system's input tick of that input, and the
   * comparison is made on the system's clock, never on the host's.
   */
  let reference: { by: "person"; at: number } | { by: "agent"; sentTick: number } = { by: "person", at: deps.now() };
  /** The person did something the host is told of, now. */
  const personActed = () => { reference = { by: "person", at: deps.now() }; };
  const inflight = new Set<AbortController>();

  const getBackend = () => (backend === undefined ? (backend = deps.createBackend()) : backend);
  const supported = () => getBackend() !== null;

  function state(): ComputerState {
    return {
      supported: supported(), enabled: deps.enabled(),
      control: control === "stopped" ? "stopped" : busy > 0 ? "working" : "idle",
      stopKey: stopKeyReady ? COMPUTER_STOP_KEY.replace("CommandOrControl", "Ctrl") : null, notice,
    };
  }
  const publish = () => deps.publish(state());

  /** `except`: the request that is deciding this itself; it answers with its own reason instead of being cut off. */
  function stopAgent(why: ComputerNotice, except?: AbortController) {
    control = "stopped";
    notice = why;
    for (const item of inflight) if (item !== except) item.abort();
    publish();
  }

  function releaseStopKey() {
    if (stopKeyReady) deps.unregisterStopKey();
    stopKeyReady = false;
  }

  /** The stop key is held while screen control is on and an agent has used it: registered at the first request. */
  function holdStopKey() {
    if (stopKeyReady) return;
    stopKeyReady = deps.registerStopKey(() => { stopAgent("stop-key"); deps.comeBack?.(); });
    notice = stopKeyReady ? (notice === "stop-key-unavailable" ? null : notice) : "stop-key-unavailable";
  }

  /** `phase.sending`: the backend was asked to send input, so a request that ends early may already have done part of it. */
  async function execute(request: ComputerAgentRequest, signal: AbortSignal, self: AbortController, phase: { sending: boolean }): Promise<ComputerAgentReply> {
    const os = getBackend()!;
    // A picture sends no input, so it leaves the baseline alone: what the person did before it still stops the next action.
    if (request.tool === "screenshot") {
      await deps.stepAside?.();
      signal.throwIfAborted();
      const { image, foreground, shown } = await os.capture(COMPUTER_IMAGE_EDGE);
      signal.throwIfAborted();
      // Anywhere on the screen, with the keyboard or not: those pixels would leave the computer with the picture.
      const secret = [foreground, ...shown].some((window) => {
        const denied = window && windowDenial(window, deps.ownPids());
        return !!denied && NEVER_SEEN.has(denied);
      });
      if (secret) {
        shot = undefined;
        return fail("A password manager or a system sign-in prompt is on the screen, so the picture was not used. Ask the user to close or minimize it first.");
      }
      shot = { imageWidth: image.imageWidth, imageHeight: image.imageHeight, width: image.width, height: image.height };
      return { status: "ok", width: image.imageWidth, height: image.imageHeight, image: { mediaType: image.mediaType, base64: image.base64 } };
    }

    // An action: look at the screen and at the person's own input first.
    if (!shot) return fail("Take a screenshot first; coordinates are pixels of the latest picture.");
    let action: BackendAction;
    if (request.tool === "type") {
      if (deps.clean(request.text) !== request.text) return fail("That text looks like a credential and is never typed.");
      action = { kind: "type", text: request.text };
    } else if (request.tool === "key") {
      const keys = keyInput(request.key);
      if (!keys) return fail("That key is not allowed.");
      action = { kind: "key", ...keys };
    } else {
      const point = mapPoint(shot, request.x, request.y);
      if (!point) return fail("That point is outside the screenshot. Nothing was done.");
      action = request.tool === "click"
        ? { kind: "click", ...point, button: request.button, double: request.double }
        : { kind: "scroll", ...point, dx: request.dx, dy: request.dy };
    }
    await deps.stepAside?.();
    signal.throwIfAborted();
    const last = await os.lastInput();
    signal.throwIfAborted();
    // An input tick that cannot be read counts as the person's: the agent stops rather than go on blind.
    const personInput = reference.by === "person"
      ? deps.now() - last.idleMs > reference.at + USER_INPUT_GRACE_MS
      : !Number.isFinite(last.inputTick) || tickDistance(last.inputTick, reference.sentTick) > INPUT_TICK_MS;
    if (personInput) {
      stopAgent("user-input", self);
      deps.comeBack?.({ quiet: true });
      return fail("The user used the mouse or keyboard, so the agent stopped. Wait for the user to hand control back.");
    }
    signal.throwIfAborted();
    phase.sending = true;
    const outcome: ActOutcome = await os.act({ width: shot.width, height: shot.height }, action, denyList(deps.ownPids()), signal);
    signal.throwIfAborted();
    const reason = outcome.reason ?? "";
    const part = { typed: outcome.typed ?? 0, delivered: outcome.delivered ?? 0, planned: outcome.planned ?? 0 };
    const partial = !outcome.performed && (part.typed > 0 || part.delivered > 0);
    // Only input the agent really sent moves the reference: a refusal that sent nothing must not hide what the person did meanwhile.
    // The backend reports the system's tick of the agent's own last input; input after that tick is the person's. Without a tick the
    // reference stays where it was, which stops the agent too early rather than too late.
    if (outcome.sentTick !== undefined && Number.isFinite(outcome.sentTick)) reference = { by: "agent", sentTick: outcome.sentTick };
    if (outcome.performed) return { status: "ok", note: "Done." };
    // The pointer or the focus was changed under the input: that was the person, so it ends like any other use of the mouse.
    if (isUserIntervention(reason)) {
      stopAgent("user-input", self);
      deps.comeBack?.({ quiet: true });
      const stopped = "The user used the mouse or keyboard, so the agent stopped. Wait for the user to hand control back.";
      return fail(partial ? `${stopped} ${partialText(reason, part)}`.slice(0, 500) : `${stopped} Nothing was done.`);
    }
    if (partial) return fail(partialText(reason, part));
    return fail(refusalText(reason, outcome.window ? windowDenial(outcome.window, deps.ownPids()) : null));
  }

  return {
    state,

    /** Whether a run gets the computer tools: the switch is on and the system is supported. */
    toolsAvailable() { return deps.enabled() && supported(); },

    /**
     * One request of the running task's agent. Always answers, with the reason when it does not do what was asked. `respond`: where
     * the answer goes (a provider CLI lane answers its own process); the open task's worker by default.
     */
    async handle(event: { runId: string; requestId: string; request: unknown }, respond_?: (runId: string, requestId: string, reply: ComputerAgentReply) => void) {
      const respond = (reply: ComputerAgentReply) => {
        const clean: ComputerAgentReply = reply.status === "error" ? { ...reply, message: deps.clean(reply.message) } : { ...reply, ...(reply.note ? { note: deps.clean(reply.note) } : {}) };
        try { (respond_ ?? deps.reply)(event.runId, event.requestId, clean); } catch { /* The task ended before the reply. */ }
      };
      const parsed = computerAgentRequest.safeParse(event.request);
      if (!parsed.success) { respond(fail("The screen request was not valid.")); return; }
      const request = parsed.data;
      const run = deps.run();
      // A new run of the live task: the person just sent it, so their stop of an earlier run does not carry over, and their own
      // input until now is not counted against the agent.
      if (run.runId === event.runId && servedRun !== event.runId && deps.enabled() && supported()) {
        servedRun = event.runId;
        shot = undefined;
        control = "active";
        notice = notice === "stop-key-unavailable" ? notice : null;
        personActed();
      }
      if (deps.enabled() && supported()) holdStopKey();
      const refusal = computerRequestRefusal({
        enabled: deps.enabled(), supported: supported(), eventRunId: event.runId, activeRunId: run.runId, taskId: run.taskId, taskRunning: run.running,
        toolsGiven: run.toolsGiven, suspended: run.suspended, scope: run.scope, tool: request.tool, control, stopKey: stopKeyReady,
      });
      if (refusal) { respond(fail(refusal)); return; }
      const controller = new AbortController();
      inflight.add(controller);
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(request.tool === "screenshot" ? 30_000 : 20_000)]);
      busy += 1;
      publish();
      let reply: ComputerAgentReply;
      const phase = { sending: false };
      const mayHaveActed = () => phase.sending ? " Part of the action may already have been done: take a screenshot before doing it again." : "";
      try { reply = await execute(request, signal, controller, phase); }
      catch { reply = fail((controller.signal.aborted ? "The user stopped the agent." : signal.aborted ? "The screen did not answer in time." : "The screen request could not be completed.") + mayHaveActed()); }
      finally {
        inflight.delete(controller);
        busy -= 1;
      }
      publish();
      // A reply to a run that has ended, or to a task that is no longer this one, is dropped.
      const after = deps.run();
      if (after.runId === event.runId && after.scope === run.scope) respond(controller.signal.aborted ? fail("The user stopped the agent." + mayHaveActed()) : reply);
    },

    /** The person's own commands. */
    async command(value: unknown): Promise<ComputerResult> {
      const command: ComputerCommand = computerCommand.parse(value);
      if (command.type === "enable") {
        if (command.enabled && !command.confirmed) throw new Error("Confirm that the agent may see and operate your screen.");
        if (command.enabled && !supported()) throw new Error("Operating the screen is not supported on this operating system.");
        deps.setEnabled(command.enabled);
        if (!command.enabled) {
          for (const item of inflight) item.abort();
          shot = undefined;
          control = "active";
          notice = null;
          releaseStopKey();
          backend?.dispose();
          backend = undefined;
        }
      } else if (command.type === "take") stopAgent("taken");
      else if (command.type === "give") { control = "active"; notice = stopKeyReady ? null : notice; personActed(); }
      publish();
      return { state: state() };
    },

    /** The person answered an approval card: their click is not interference. */
    noteApprovalAnswered() { personActed(); },

    /** The run was stopped or ended: whatever the agent was doing on the screen ends. */
    abortAll() { for (const item of inflight) item.abort(); },

    dispose() {
      for (const item of inflight) item.abort();
      releaseStopKey();
      backend?.dispose();
      backend = undefined;
    },
  };
}
