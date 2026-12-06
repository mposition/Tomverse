import { parseComputerKey } from "../../../tomverse-cli/src/computer-tools";

/**
 * The decisions the host takes before the agent touches the screen, kept apart from Electron and from the operating system so they
 * can be tested. The agent gets the screen only while its task's run is live and the person has not stopped it.
 */

/** The last picture the agent was given: what the agent's coordinates are measured in, and how that maps to the real display. */
export type ComputerShot = { imageWidth: number; imageHeight: number; width: number; height: number };

export type ComputerGateInput = {
  enabled: boolean;
  supported: boolean;
  eventRunId: string;
  activeRunId: string | null;
  taskId: string | null;
  taskRunning: boolean;
  /** The run was given these tools: the Tomverse API path, or a provider CLI run started with the Desktop tool server. */
  toolsGiven: boolean;
  suspended: boolean;
  scope: string | null;
  tool: "screenshot" | "click" | "type" | "key" | "scroll";
  /** stopped: the person pressed the stop key, took control, or touched the mouse or keyboard; nothing is done until they hand it back. */
  control: "active" | "stopped";
  /** The global stop key is registered. An action is not done without it. */
  stopKey: boolean;
};

/** Why a request is refused, or null when it may go on. */
export function computerRequestRefusal(input: ComputerGateInput): string | null {
  if (!input.supported) return "Operating the screen is not supported on this operating system.";
  if (!input.enabled) return "Screen control is turned off.";
  if (!input.scope || !input.taskId) return "The screen is not available for this task.";
  if (input.eventRunId !== input.activeRunId || !input.taskRunning || !input.toolsGiven || input.suspended) return "The task is not running.";
  if (input.control === "stopped") return "The user stopped the agent's screen control. Ask them before using the screen again.";
  if (input.tool === "screenshot") return null;
  if (!input.stopKey) return "The global stop key could not be registered, so the agent does not act on the screen.";
  return null;
}

/** A point of the agent's picture as a point of the real display, or null when it is outside the picture. */
export function mapPoint(shot: ComputerShot, x: number, y: number): { x: number; y: number } | null {
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= shot.imageWidth || y >= shot.imageHeight) return null;
  return { x: Math.min(shot.width - 1, Math.floor(x * shot.width / shot.imageWidth)), y: Math.min(shot.height - 1, Math.floor(y * shot.height / shot.imageHeight)) };
}

const VIRTUAL_KEYS: Record<string, number> = {
  enter: 0x0d, tab: 0x09, escape: 0x1b, backspace: 0x08, delete: 0x2e, home: 0x24, end: 0x23, pageup: 0x21, pagedown: 0x22,
  left: 0x25, up: 0x26, right: 0x27, down: 0x28, space: 0x20,
};

/** The Windows virtual key and modifiers of a canonical key name from the allowed list, or null for anything else. */
export function keyInput(key: string): { ctrl: boolean; shift: boolean; vk: number } | null {
  const canonical = parseComputerKey(key);
  if (!canonical) return null;
  const parts = canonical.split("+");
  const name = parts.at(-1)!;
  const vk = VIRTUAL_KEYS[name] ?? (/^[a-z]$/.test(name) ? name.toUpperCase().charCodeAt(0) : undefined);
  return vk === undefined ? null : { ctrl: parts.includes("ctrl"), shift: parts.includes("shift"), vk };
}

/**
 * Whether the backend's refusal means the person (or something outside the agent) touched the pointer or the focus while the input
 * was being sent. A display that changed size, or a window the agent never operates at the point, is a standing condition.
 */
export function isUserIntervention(reason: string): boolean {
  // "changed" (another window came under the point) is not: the agent's own first click may have opened it, so it is a refusal to look again.
  return reason === "cursor-moved" || reason === "focus-lost" || reason === "user-input";
}

const INTERRUPTION: Record<string, string> = {
  "cursor-moved": "the mouse pointer was moved away", "focus-lost": "the keyboard focus moved to another window", "user-input": "the user used the mouse or keyboard",
  changed: "another window came under the point", resized: "the display changed size", denied: "the input would have landed in a window the agent never operates",
  "input-failed": "Windows stopped accepting the input",
};

/** What the agent is told when only part of an action went out: how much, and that it must not be repeated before looking again. */
export function partialText(reason: string, part: { typed: number; delivered: number; planned: number }): string {
  const why = INTERRUPTION[reason] ?? "the screen changed";
  if (part.typed > 0) return `Only part of the text was typed: ${part.typed} characters went in before ${why}. Do not type it again; take a screenshot to see what is on the screen first.`;
  return `Only part of the action was done: ${part.delivered} of ${part.planned} inputs went out before ${why}. Do not repeat it; take a screenshot to see what happened first.`;
}

const DENIED: Record<string, string> = {
  self: "Tomverse Desktop", terminal: "a terminal", editor: "a code editor (its terminal would skip the command approvals)", browser: "a browser (use the browser_* tools for web pages)", secrets: "a password manager",
  system: "system settings", prompt: "a system prompt", shell: "the desktop or the taskbar", remote: "a remote-control program",
};

/** What the agent is told when the screen refused an action, by the reason the backend gave; `denied`: why that window is never operated. */
export function refusalText(reason: string, denied?: string | null): string {
  switch (reason) {
    case "denied": return `That input would land in ${DENIED[denied ?? ""] ?? "a window the agent never operates"}, so nothing was done.${denied === "self" ? " Ask the user to move Tomverse out of the way." : ""}`;
    case "resized": return "The display changed size since the last screenshot. Nothing was done; take a new screenshot.";
    case "outside": return "That point is outside the screen. Nothing was done.";
    case "changed": return "Another window came under the point before the input. Nothing more was sent; take a new screenshot to see what happened.";
    case "cursor-moved": return "The mouse pointer was moved away from the target, so the input was stopped. Take a screenshot to see what happened.";
    case "cursor-failed": return "The mouse pointer could not be placed on the target. Nothing was done.";
    case "focus-lost": return "The keyboard focus moved to another window while typing. Typing stopped; take a screenshot to see what was typed.";
    case "no-focus": return "No window has the keyboard focus. Click the field first.";
    default: return "The action was not done.";
  }
}
