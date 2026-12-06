import type { ComputerBackend } from "./computer-backend";
import { createWindowsBackend } from "./computer-backend-windows";

/**
 * Which operating systems can see and operate the screen: Windows has the implementation that was run and checked. Elsewhere the
 * feature says "not supported" and its switch cannot be turned on. (The unverified Linux X11 backend was removed with the move to
 * whole-screen control; macOS, with its Screen Recording and Accessibility permissions, has none.)
 */
export function createBackendFor(platform: NodeJS.Platform): ComputerBackend | null {
  return platform === "win32" ? createWindowsBackend() : null;
}
