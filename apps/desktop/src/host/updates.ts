import { app, autoUpdater } from "electron";
import type { UpdateState } from "../contract";

declare const DESKTOP_UPDATE_ORIGIN: string;
const CHECK_INTERVAL = 6 * 60 * 60_000;

export function configureUpdates(isBusy: () => boolean, publish: (state: UpdateState) => void) {
  let stage: UpdateState["stage"] = "unavailable";
  let available = false;
  const set = (next: UpdateState["stage"], detail?: UpdateState["detail"]) => {
    stage = next;
    publish({ stage: next, detail });
  };
  const check = () => {
    if (!available || stage === "ready" || stage === "installing" || stage === "checking" || stage === "downloading") return;
    set("checking");
    try {
      autoUpdater.checkForUpdates();
    } catch {
      set("failed", "updateCheckFailure");
    }
  };
  const install = () => {
    if (!available || stage !== "ready" || isBusy()) return;
    set("installing", "updateInstalling");
    try {
      void Promise.resolve(autoUpdater.quitAndInstall()).catch(() => set("failed", "updateInstallFailure"));
    } catch {
      set("failed", "updateInstallFailure");
    }
  };
  if (!app.isPackaged || !DESKTOP_UPDATE_ORIGIN || process.platform === "linux") {
    set("unavailable", process.platform === "linux" ? "updateLinux" : "updateNoFeed");
    return { check, install };
  }

  // Electron selects its native MSIX updater for Windows packaged apps.
  if (process.platform === "win32" && !process.windowsStore) {
    set("unavailable", "updateMSIX");
    return { check, install };
  }
  try {
    const feed = new URL(`/desktop/updates/${process.platform}/${process.arch}/${app.getVersion()}`, DESKTOP_UPDATE_ORIGIN);
    autoUpdater.setFeedURL({ url: feed.href, ...(process.platform === "darwin" ? { serverType: "json" as const } : { allowAnyVersion: false }) });
    available = true;
    set("idle");
  } catch {
    set("unavailable", "updateConfigFailure");
    return { check, install };
  }
  autoUpdater.on("update-available", () => set("downloading"));
  autoUpdater.on("update-not-available", () => set("idle", "updateCurrent"));
  autoUpdater.on("update-downloaded", () => set("ready"));
  autoUpdater.on("error", () => set("failed", "updateFailure"));
  const first = setTimeout(check, 30_000);
  const periodic = setInterval(check, CHECK_INTERVAL);
  app.once("will-quit", () => { clearTimeout(first); clearInterval(periodic); });
  return { check, install };
}
