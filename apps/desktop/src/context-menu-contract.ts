import { z } from "zod";

/**
 * What the main process tells the workspace after a right-click in Desktop's own window. `link` and `token` are present only when
 * Chromium's hit test found a web link under the pointer: the renderer can ask the system browser to open that link by its one-time
 * token, never by an address of its choosing.
 */
export type ContextMenuEvent = { link: string | null; token: string | null; browser: string | null };

export const contextLinkToken = z.uuid();
const MAX_LINK_LENGTH = 2048;
/** A recorded link can be opened for this long after the right-click that found it. */
export const CONTEXT_LINK_LIFETIME_MS = 120_000;

/** An http or https address, normalised, or null for anything else (javascript:, file:, data:, mailto:, an oversized address). */
export function contextMenuLink(url: string): string | null {
  if (!url || url.length > MAX_LINK_LENGTH) return null;
  try {
    const parsed = new URL(url);
    return (parsed.protocol === "https:" || parsed.protocol === "http:") && parsed.hostname ? parsed.href : null;
  } catch { return null; }
}

/** The link of the newest right-click, kept under a one-time token: a second use, an older token or an expired one opens nothing. */
export function createContextLinks(now: () => number = Date.now) {
  let pending: { token: string; url: string; at: number } | null = null;
  return {
    record(url: string) {
      const token = crypto.randomUUID();
      pending = { token, url, at: now() };
      return token;
    },
    take(token: string) {
      const entry = pending;
      if (!entry || entry.token !== token || now() - entry.at > CONTEXT_LINK_LIFETIME_MS) return null;
      pending = null;
      return entry.url;
    },
  };
}

/** The default browser's name as the system reports it, tidied for a menu label, or null when it is unknown or is Desktop itself. */
export function browserLabel(name: string | null | undefined) {
  const tidy = (name ?? "").replace(/\.desktop$/i, "").replace(/[\u0000-\u001f]/g, "").trim();
  return tidy && !/^(electron|tomverse)/i.test(tidy) ? tidy.slice(0, 60) : null;
}
