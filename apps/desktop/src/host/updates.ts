import { app, autoUpdater, net } from "electron";
import type { UpdateState } from "../contract";
import { prepareWindowsUpdate } from "./windows-update";

declare const DESKTOP_UPDATE_ORIGIN: string;
const CHECK_INTERVAL = 6 * 60 * 60_000;

export function configureUpdates(isBusy: () => boolean, publish: (state: UpdateState) => void) {
  let stage: UpdateState["stage"] = "unavailable";
  let feed: URL | undefined;
  let checking = false;
  const windows = process.platform === "win32";
  const set = (next: UpdateState["stage"], detail?: UpdateState["detail"]) => {
    stage = next;
    publish({ stage: next, detail });
  };
  const check = async () => {
    if (!feed || checking || stage === "ready" || stage === "installing" || stage === "checking" || stage === "downloading") return;
    checking = true;
    set("checking");
    let staged: Awaited<ReturnType<typeof prepareWindowsUpdate>> = null;
    try {
      if (windows) {
        staged = await prepareWindowsUpdate(net.fetch, feed, app.getVersion(), app.getPath("userData"), () => set("downloading"));
        if (!staged) { set("idle", "updateCurrent"); return; }
        autoUpdater.setFeedURL({ url: staged.url, allowAnyVersion: false });
      }
      await autoUpdater.checkForUpdates();
    } catch {
      set("failed", "updateCheckFailure");
    } finally {
      await staged?.remove();
      checking = false;
    }
  };
  const install = () => {
    if (!feed || stage !== "ready" || isBusy()) return;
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
  if (windows && (!process.windowsStore || process.arch !== "x64")) {
    set("unavailable", "updateMSIX");
    return { check, install };
  }
  try {
    const configured = new URL(`/desktop/updates/${process.platform}/${process.arch}/${app.getVersion()}`, DESKTOP_UPDATE_ORIGIN);
    if (!windows) autoUpdater.setFeedURL({ url: configured.href, serverType: "json" });
    feed = configured;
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
