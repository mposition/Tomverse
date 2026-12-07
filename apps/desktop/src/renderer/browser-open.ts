/**
 * A web link the person chose to open in Desktop's browser panel. The panel may not be mounted yet when the link is chosen
 * (opening it is part of the same click): the address then waits here until the panel subscribes.
 */
let pending: string | null = null;
const listeners = new Set<(url: string) => void>();

export function requestBrowserOpen(url: string) {
  if (!listeners.size) { pending = url; return; }
  for (const listener of listeners) listener(url);
}

export function subscribeBrowserOpen(listener: (url: string) => void) {
  listeners.add(listener);
  if (pending !== null) {
    const url = pending;
    pending = null;
    queueMicrotask(() => { if (listeners.has(listener)) listener(url); });
  }
  return () => { listeners.delete(listener); };
}
