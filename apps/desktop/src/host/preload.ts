import { contextBridge, ipcRenderer } from "electron";
import type { DesktopApi, Snapshot } from "../contract";
import type { ChatTurnProgress } from "../chat-contract";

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
    chatHistory: () => ipcRenderer.invoke("chat:history"),
    chatSearch: (query: string) => ipcRenderer.invoke("chat:search", query),
    chatConversation: (input: Parameters<DesktopApi["chatConversation"]>[0]) => ipcRenderer.invoke("chat:conversation", input),
    chatImportedSource: (input: Parameters<DesktopApi["chatImportedSource"]>[0]) => ipcRenderer.invoke("chat:imported-source", input),
    openReviewDraft: (prompt: string) => ipcRenderer.invoke("chat:review-draft", prompt),
    openChatContinuation: (id: string) => ipcRenderer.invoke("chat:open-continuation", id),
    renameChat: (input: Parameters<DesktopApi["renameChat"]>[0]) => ipcRenderer.invoke("chat:rename", input),
    removeChat: (id: string) => ipcRenderer.invoke("chat:remove", id),
    chatModels: () => ipcRenderer.invoke("chat:models"),
    sendChat: (input: Parameters<DesktopApi["sendChat"]>[0]) => ipcRenderer.invoke("chat:send", input),
    stopChat: () => ipcRenderer.invoke("chat:stop"),
    subscribeChat(listener: (progress: ChatTurnProgress) => void) {
      const onProgress = (_event: Electron.IpcRendererEvent, progress: ChatTurnProgress) => listener(progress);
      ipcRenderer.on("chat:progress", onProgress);
      return () => ipcRenderer.removeListener("chat:progress", onProgress);
    },
  } satisfies Omit<DesktopApi, "approval" | "decide">);
}
