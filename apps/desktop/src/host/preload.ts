import { contextBridge, ipcRenderer } from "electron";
import type { DesktopApi, Snapshot } from "../contract";

const trustedWindow = location.pathname === "/approval";
if (trustedWindow) {
  contextBridge.exposeInMainWorld("approvalHost", {
    approval: () => ipcRenderer.invoke("approval:read"),
    decide: (input: Parameters<DesktopApi["decide"]>[0]) => ipcRenderer.invoke("approval:decide", input),
  } satisfies Pick<DesktopApi, "approval" | "decide">);
} else {
  contextBridge.exposeInMainWorld("desktop", {
    state: () => ipcRenderer.invoke("desktop:state"),
    subscribe(listener: (snapshot: Snapshot) => void) {
      const onState = (_event: Electron.IpcRendererEvent, snapshot: Snapshot) => listener(snapshot);
      ipcRenderer.on("desktop:changed", onState);
      return () => ipcRenderer.removeListener("desktop:changed", onState);
    },
    chooseRoot: () => ipcRenderer.invoke("desktop:choose-root"),
    newTask: () => ipcRenderer.invoke("desktop:new-task"),
    start: (input: Parameters<DesktopApi["start"]>[0]) => ipcRenderer.invoke("desktop:start", input),
    stop: () => ipcRenderer.invoke("desktop:stop"),
    openHistory: (id: string) => ipcRenderer.invoke("desktop:history", id),
    moreHistory: () => ipcRenderer.invoke("desktop:more-history"),
    readChange: (id: string) => ipcRenderer.invoke("desktop:read-change", id),
    exportDiagnostics: () => ipcRenderer.invoke("desktop:export-diagnostics"),
    openWeb: (destination: Parameters<DesktopApi["openWeb"]>[0]) => ipcRenderer.invoke("desktop:web", destination),
    checkUpdate: () => ipcRenderer.invoke("desktop:check-update"),
    installUpdate: () => ipcRenderer.invoke("desktop:install-update"),
    signIn: () => ipcRenderer.invoke("desktop:sign-in"),
    signOut: () => ipcRenderer.invoke("desktop:sign-out"),
    connectCopiedCodeKey: () => ipcRenderer.invoke("desktop:connect-copied-code-key"),
    cancelSignIn: () => ipcRenderer.invoke("desktop:cancel-sign-in"),
  } satisfies Omit<DesktopApi, "approval" | "decide">);
}
