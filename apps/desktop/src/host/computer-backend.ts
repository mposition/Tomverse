/**
 * What the host needs from the operating system to see and operate the screen. Windows has an implementation
 * (computer-backend-windows.ts); a fake one serves the tests. Another platform has none, and the feature says so instead of pretending.
 */

/** A top-level window as the operating system names it: what the deny list (computer-deny.ts) is checked against. */
export type ScreenWindow = { app: string; cls: string; pid: number };

/** The picture of the primary display, scaled so its longer side is at most the size asked for; `width`/`height` are the display's own pixels. */
export type ScreenImage = { mediaType: "image/png" | "image/jpeg"; base64: string; imageWidth: number; imageHeight: number; width: number; height: number };

export type BackendAction =
  | { kind: "click"; x: number; y: number; button: "left" | "right"; double: boolean }
  | { kind: "scroll"; x: number; y: number; dx: number; dy: number }
  | { kind: "key"; ctrl: boolean; shift: boolean; vk: number }
  | { kind: "type"; text: string };

/** The windows input never lands in: program names (lower case, no extension), window classes, and the processes of Tomverse itself. */
export type DenyList = { programs: readonly string[]; classes: readonly string[]; pids: readonly number[] };

/**
 * `performed: false` with `reason` means the action stopped. Whatever had already gone out is not undone: `typed` is the characters
 * typed, and `delivered` of `planned` is the clicks or wheel inputs of a double click or a two-axis scroll (both absent when nothing went out).
 * `window`: the window the input would have landed in, when that is why it was refused (`reason` "denied").
 */
export type ActOutcome = {
  performed: boolean; reason?: string; typed?: number; delivered?: number; planned?: number; window?: ScreenWindow;
  /** The operating system's input clock (a 32-bit millisecond tick) right after the agent's own last input went out. Absent when none did. */
  sentTick?: number;
};

/** The system's last mouse or keyboard input, by anyone: how long ago, and when on the same 32-bit tick clock that `sentTick` is read from. */
export type LastInput = { idleMs: number; inputTick: number };

export interface ComputerBackend {
  /**
   * The primary display, the window that has the keyboard (null when none does), and every window that can be seen on the display,
   * read after the picture (`shown`, with the window that had the keyboard by then): the host keeps a picture from leaving while a
   * password manager or a sign-in prompt is anywhere on it.
   */
  capture(maxEdge: number): Promise<{ image: ScreenImage; foreground: ScreenWindow | null; shown: ScreenWindow[] }>;
  /**
   * Does the action only if, at that moment and in the same call, the display is the size of the last picture (`size`) and the
   * window the input lands in (the one under the point, or the one with the keyboard) is not on `deny`; the pointer and that window
   * are checked again right before every input. `signal`: when it aborts, the backend stops what it is sending at once (no further
   * input goes out) and the call rejects.
   */
  act(size: { width: number; height: number }, action: BackendAction, deny: DenyList, signal?: AbortSignal): Promise<ActOutcome>;
  /** The last mouse or keyboard input of the person (or of any program, the agent's own included). */
  lastInput(): Promise<LastInput>;
  dispose(): void;
}
