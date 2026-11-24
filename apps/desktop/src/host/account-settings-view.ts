import { randomUUID } from "node:crypto";
import { session, WebContentsView, type BrowserWindow } from "electron";
import { ACCOUNT_SETTINGS_PATH, accountSettingsPageHref, parseSettingsDeepLink } from "../../../../lib/settingsNavigation";
import { CONTINUATION_SURFACE_PATH } from "../../../../lib/continuationRoutes";
import { PRODUCT_SURFACE_PATH } from "../../../../lib/productSurfaceRoutes";
import { chatId } from "../chat-contract";
import type { AccountSettingsPreviewInput, SettingsWebInput } from "../contract";

type SettingsCredential = { token: string; expiresAt: number };

export function createAccountSettingsPreview(owner: BrowserWindow, origin: string, exit: (continuationId?: string) => void,
  credential: (signal: AbortSignal) => Promise<SettingsCredential>, fixture: boolean) {
  const isolated = session.fromPartition(fixture ? "tomverse-account-settings-qa" : "tomverse-account-settings-" + randomUUID());
  const lifetime = new AbortController();
  const secure = new URL(origin).protocol === "https:";
  let expiresAt = 0;
  let renewal: ReturnType<typeof setTimeout> | undefined;
  let inFlight: Promise<void> | undefined;
  const developmentSocketOrigin = origin.replace(/^http:/, "ws:");
  isolated.setPermissionCheckHandler(() => false);
  isolated.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  isolated.webRequest.onBeforeRequest({ urls: ["<all_urls>"] }, (request, callback) => {
    const url = new URL(request.url);
    const developmentSocket = fixture && url.origin === developmentSocketOrigin && url.pathname === "/_next/hmr";
    callback({ cancel: url.origin !== origin && !developmentSocket });
  });
  const view = new WebContentsView({
    webPreferences: {
      session: isolated, sandbox: true, contextIsolation: true, nodeIntegration: false,
    },
  });
  const { webContents } = view;
  webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  owner.contentView.addChildView(view);

  let target = "";
  let product: SettingsWebInput["product"] = "chat";
  const canNavigate = (url: URL) => url.origin === origin &&
    (url.pathname === ACCOUNT_SETTINGS_PATH || url.pathname.startsWith(`${ACCOUNT_SETTINGS_PATH}/`));
  const routeWorkspace = (url: URL) => {
    if (webContents.isDestroyed() || url.origin !== origin) return false;
    if (url.pathname.startsWith(`${CONTINUATION_SURFACE_PATH}/`)) {
      const id = chatId.safeParse(url.pathname.slice(CONTINUATION_SURFACE_PATH.length + 1));
      if (!id.success) return false;
      exit(id.data);
      return true;
    }
    if (!Object.values<string>(PRODUCT_SURFACE_PATH).includes(url.pathname)) return false;
    const link = parseSettingsDeepLink(url.search);
    if (link) {
      // Before hydration, detail links may still point at the workspace modal.
      // Reopen the embedded list with the native workspace as the return target.
      void webContents.loadURL(origin + accountSettingsPageHref(link.tab, product, link.section, true)).catch(() => exit());
      return true;
    }
    if (url.search) return false;
    exit();
    return true;
  };
  const guard = (event: { url: string; isMainFrame: boolean; preventDefault(): void }) => {
    const url = new URL(event.url);
    if (event.isMainFrame && canNavigate(url)) return;
    event.preventDefault();
    if (event.isMainFrame) queueMicrotask(() => routeWorkspace(url));
  };
  webContents.on("will-frame-navigate", guard);
  webContents.on("will-redirect", guard);
  webContents.on("did-navigate-in-page", (_event, url, mainFrame) => {
    const location = new URL(url);
    if (mainFrame && !canNavigate(location) && !routeWorkspace(location)) exit();
  });
  webContents.on("render-process-gone", () => exit());

  async function authenticate() {
    const next = await credential(lifetime.signal);
    lifetime.signal.throwIfAborted();
    await isolated.cookies.set({
      url: origin, name: secure ? "__Secure-next-auth.session-token" : "next-auth.session-token",
      value: next.token, expirationDate: next.expiresAt / 1_000, secure, httpOnly: true, sameSite: "lax", path: "/",
    });
    if (lifetime.signal.aborted) {
      await isolated.clearStorageData({ storages: ["cookies"] });
      lifetime.signal.throwIfAborted();
    }
    expiresAt = next.expiresAt;
    clearTimeout(renewal);
    renewal = setTimeout(renewCredential, Math.max(1_000, expiresAt - Date.now() - 45_000));
  }

  function ensureCredential() {
    inFlight ??= authenticate().finally(() => { inFlight = undefined; });
    return inFlight;
  }

  function renewCredential() {
    void ensureCredential().catch(() => {
      if (lifetime.signal.aborted) return;
      if (expiresAt <= Date.now()) exit();
      else renewal = setTimeout(renewCredential, Math.min(8_000, expiresAt - Date.now()));
    });
  }

  return {
    async show({ tab, product: from, entry, bounds }: AccountSettingsPreviewInput) {
      const zoom = owner.webContents.getZoomFactor();
      const [width, height] = owner.getContentSize();
      const x = Math.min(Math.round(bounds.x * zoom), width);
      const y = Math.min(Math.round(bounds.y * zoom), height);
      view.setBounds({
        x, y, width: Math.min(Math.round(bounds.width * zoom), width - x),
        height: Math.min(Math.round(bounds.height * zoom), height - y),
      });
      const next = origin + (entry === "imports" ? `${ACCOUNT_SETTINGS_PATH}/imports` : accountSettingsPageHref(tab, from, null, true));
      if (target === next) return true;
      target = next;
      product = from;
      try {
        if (expiresAt <= Date.now() + 30_000) await ensureCredential();
        if (target !== next || webContents.isDestroyed()) return true;
        await webContents.loadURL(next);
        return true;
      } catch {
        if (target !== next || webContents.isDestroyed()) return true;
        target = "";
        return false;
      }
    },
    close() {
      target = "";
      lifetime.abort();
      clearTimeout(renewal);
      if (!owner.isDestroyed()) owner.contentView.removeChildView(view);
      if (!webContents.isDestroyed()) webContents.close();
      if (!fixture) void isolated.clearStorageData().catch(() => {});
    },
  };
}
