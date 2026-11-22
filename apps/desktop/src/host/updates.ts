import { app, autoUpdater } from "electron";
import type { UpdateState } from "../contract";

declare const DESKTOP_UPDATE_ORIGIN: string;
const CHECK_INTERVAL = 6 * 60 * 60_000;

export function configureUpdates(isBusy: () => boolean, publish: (state: UpdateState) => void) {
  let stage: UpdateState["stage"] = "unavailable";
  let available = false;
  const set = (next: UpdateState["stage"], detail?: string) => {
    stage = next;
    publish({ stage: next, detail });
  };
  const check = () => {
    if (!available || stage === "ready" || stage === "installing" || stage === "checking" || stage === "downloading") return;
    set("checking");
    try {
      autoUpdater.checkForUpdates();
    } catch {
      set("failed", "The update check failed. Try again later.");
    }
  };
  const install = () => {
    if (!available || stage !== "ready" || isBusy()) return;
    set("installing", "Restarting to install the update.");
    try {
      void Promise.resolve(autoUpdater.quitAndInstall()).catch(() => set("failed", "The update could not be installed."));
    } catch {
      set("failed", "The update could not be installed.");
    }
  };
  if (!app.isPackaged || !DESKTOP_UPDATE_ORIGIN || process.platform === "linux") {
    set("unavailable", process.platform === "linux"
      ? "Install updates through your Linux package installation channel."
      : "This build has no signed update channel configured.");
    return { check, install };
  }

  // Electron selects its native MSIX updater for Windows packaged apps.
  if (process.platform === "win32" && !process.windowsStore) {
    set("unavailable", "Automatic updates require the signed Windows MSIX package.");
    return { check, install };
  }
  try {
    const feed = new URL(`/desktop/updates/${process.platform}/${process.arch}/${app.getVersion()}`, DESKTOP_UPDATE_ORIGIN);
    autoUpdater.setFeedURL({ url: feed.href, ...(process.platform === "darwin" ? { serverType: "json" as const } : { allowAnyVersion: false }) });
    available = true;
    set("idle");
  } catch {
    set("unavailable", "The update channel could not be configured.");
    return { check, install };
  }
  autoUpdater.on("update-available", () => set("downloading"));
  autoUpdater.on("update-not-available", () => set("idle", "You're up to date."));
  autoUpdater.on("update-downloaded", () => set("ready"));
  autoUpdater.on("error", () => set("failed", "The update could not be verified or downloaded."));
  const first = setTimeout(check, 30_000);
  const periodic = setInterval(check, CHECK_INTERVAL);
  app.once("will-quit", () => { clearTimeout(first); clearInterval(periodic); });
  return { check, install };
}
