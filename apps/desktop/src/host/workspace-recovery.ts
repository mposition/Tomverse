/**
 * Whether a renderer that went away should bring up the workspace recovery dialog. Only one that ended while its window and the app
 * were meant to stay open does: closing the window or quitting ends the renderer too, and an error dialog then (with its system
 * sound) would report a failure that did not happen.
 */
export function workspaceRendererLost(reason: string, ending: { windowClosing: boolean; appQuitting: boolean }) {
  return reason !== "clean-exit" && !ending.windowClosing && !ending.appQuitting;
}
