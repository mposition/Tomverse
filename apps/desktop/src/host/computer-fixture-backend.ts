import type { ActOutcome, BackendAction, ComputerBackend, ScreenImage, ScreenWindow } from "./computer-backend";

/**
 * A fake screen for the tests: a picture, the window under every point, and a list of what was done. Only a test descriptor turns
 * it on (the same gate as the other fixtures); it never touches the real desktop.
 */

/** One transparent pixel; the picture's declared size is what the coordinates are measured in. */
const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

export const FIXTURE_APP: ScreenWindow = { app: "fixture-calc", cls: "FixtureWindow", pid: 4242 };
export const FIXTURE_BROWSER: ScreenWindow = { app: "chrome", cls: "Chrome_WidgetWin_1", pid: 4243 };

/** `inputTick`: when the system last saw input, on the same clock as `clock`. `userInput(agoMs)`: the person's input, `agoMs` before now. */
export type FixtureComputer = ComputerBackend & {
  done: BackendAction[];
  /** `under`: the window under a point (the browser on the right half of the screen); `focus`: the window with the keyboard; `shown`: what can be seen. */
  state: { inputTick: number; focus: ScreenWindow | null; under(x: number, y: number): ScreenWindow; shown: ScreenWindow[] };
  userInput(agoMs?: number): void;
};

/** `clock`: the system's millisecond tick; a test passes the one its host clock runs on, so both move together. */
export function createFixtureBackend(clock: () => number = () => Date.now() >>> 0): FixtureComputer {
  const done: BackendAction[] = [];
  const state: FixtureComputer["state"] = { inputTick: (clock() - 60_000) >>> 0, focus: FIXTURE_APP, under: (x) => (x < 800 ? FIXTURE_APP : FIXTURE_BROWSER),
    shown: [FIXTURE_APP, FIXTURE_BROWSER] };
  const denied = (window: ScreenWindow | null, deny: { programs: readonly string[]; classes: readonly string[]; pids: readonly number[] }) =>
    !window || deny.pids.includes(window.pid) || deny.programs.includes(window.app) || deny.classes.includes(window.cls);
  return {
    done, state,
    userInput(agoMs = 0) { state.inputTick = (clock() - agoMs) >>> 0; },
    async capture() {
      const image: ScreenImage = { mediaType: "image/png", base64: PIXEL, imageWidth: 800, imageHeight: 450, width: 1600, height: 900 };
      return { image, foreground: state.focus, shown: [...state.shown] };
    },
    async act(size, action, deny, signal): Promise<ActOutcome> {
      signal?.throwIfAborted();
      if (size.width !== 1600 || size.height !== 900) return { performed: false, reason: "resized" };
      const target = action.kind === "click" || action.kind === "scroll" ? state.under(action.x, action.y) : state.focus;
      if (!target && (action.kind === "key" || action.kind === "type")) return { performed: false, reason: "no-focus" };
      if (denied(target, deny)) return { performed: false, reason: "denied", ...(target ? { window: target } : {}) };
      done.push(action);
      // The agent's own input is input the system sees: it is the last one, and its tick is what the agent reports.
      const sentTick = clock() >>> 0;
      state.inputTick = sentTick;
      return { performed: true, sentTick };
    },
    async lastInput() { return { idleMs: Math.max(0, clock() - state.inputTick), inputTick: state.inputTick }; },
    dispose() { /* Nothing is held. */ },
  };
}
