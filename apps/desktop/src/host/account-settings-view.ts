import { session, WebContentsView, type BrowserWindow } from "electron";
import { ACCOUNT_SETTINGS_PATH, accountSettingsPageHref, parseSettingsDeepLink } from "../../../../lib/settingsNavigation";
import { PRODUCT_SURFACE_PATH } from "../../../../lib/productSurfaceRoutes";
import type { AccountSettingsPreviewInput, SettingsWebInput } from "../contract";

const partition = "tomverse-account-settings-qa";

export function createAccountSettingsPreview(owner: BrowserWindow, origin: string, exit: () => void) {
  const isolated = session.fromPartition(partition);
  const developmentSocketOrigin = origin.replace(/^http:/, "ws:");
  isolated.setPermissionCheckHandler(() => false);
  isolated.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  isolated.webRequest.onBeforeRequest({ urls: ["<all_urls>"] }, (request, callback) => {
    const url = new URL(request.url);
    const developmentSocket = url.origin === developmentSocketOrigin && url.pathname === "/_next/hmr";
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
    if (webContents.isDestroyed() || url.origin !== origin ||
        !Object.values<string>(PRODUCT_SURFACE_PATH).includes(url.pathname)) return false;
    const link = parseSettingsDeepLink(url.search);
    if (link) {
      // Before hydration, detail links may still point at the workspace modal.
      // Reopen the embedded list with the native workspace as the return target.
      void webContents.loadURL(origin + accountSettingsPageHref(link.tab, product, link.section, true)).catch(exit);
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
  webContents.on("render-process-gone", exit);

  return {
    async show({ tab, product: from, bounds }: AccountSettingsPreviewInput) {
      const zoom = owner.webContents.getZoomFactor();
      const [width, height] = owner.getContentSize();
      const x = Math.min(Math.round(bounds.x * zoom), width);
      const y = Math.min(Math.round(bounds.y * zoom), height);
      view.setBounds({
        x, y, width: Math.min(Math.round(bounds.width * zoom), width - x),
        height: Math.min(Math.round(bounds.height * zoom), height - y),
      });
      const next = origin + accountSettingsPageHref(tab, from, null, true);
      if (target === next) return true;
      target = next;
      product = from;
      try {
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
      if (!owner.isDestroyed()) owner.contentView.removeChildView(view);
      if (!webContents.isDestroyed()) webContents.close();
    },
  };
}
