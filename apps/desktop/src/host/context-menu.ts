import { app, shell } from "electron";
import { browserLabel, contextMenuLink } from "../context-menu-contract";

/** The name of the system's default browser for the "Open in …" menu item, or null when the system does not say. */
export function defaultBrowserName() {
  try { return browserLabel(app.getApplicationNameForProtocol("https://example.com/")); }
  catch { return null; }
}

/**
 * The one way a web page leaves Desktop's window for the system browser: the person right-clicked a link in Desktop's own window and
 * chose "Open in <browser>". The address is the one Chromium's hit test reported for that right-click, kept by the main process under
 * a one-time token; the renderer sends only the token. Anything but http and https is refused. False when the system did not open it.
 */
export async function openLinkInSystemBrowser(url: string) {
  const href = contextMenuLink(url);
  if (!href) return false;
  try { await shell.openExternal(href); return true; }
  catch { return false; }
}
