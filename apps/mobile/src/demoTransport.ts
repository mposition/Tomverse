import type { ContinuationReceipt } from "../../../lib/continuationReceipt";
import { createDemoWorkspace } from "./demoWorkspace";
import { createDemoReviewHandoff } from "./demoReviewHandoff";
import { createDemoProjects } from "./demoProjects";
import { isPreviewableAttachmentMediaType } from "../../../lib/messageAttachmentPreview";
import type { ChatTransport, Conversation, UserPreferences, MemoryPreferences, ChatSummary, MobileAttachment, MobileMessageAttachment } from "./chatTransport";

/** Synthetic transport. Imported only by the explicitly selected development demo. */
export function createDemoTransport(): ChatTransport {
  const key = "tomverse-native-synthetic-demo";
  let signedIn = localStorage.getItem(key + ":session") === "signed-in";
  const sourceReceipts = new Map<string, ContinuationReceipt>();
  const imageFiles = new Map<string, Blob>();
  const savedFiles = (files: MobileAttachment[]): MobileMessageAttachment[] => files.map(file => ({
    id: file.uploadId, attachmentId: file.uploadId, name: file.name, mediaType: file.mediaType, size: file.size, kind: "file",
  }));
  const read = (): Conversation[] => (JSON.parse(localStorage.getItem(key) ?? "[]") as Conversation[]).map(item => ({ ...item,
    messages: item.messages.map(message => ({ ...message, ...(sourceReceipts.has(message.id) ? { continuationReceipt: sourceReceipts.get(message.id) } : {}) })) }));
  const write = (items: Conversation[]) => localStorage.setItem(key, JSON.stringify(items.map(item => ({ ...item,
    messages: item.messages.map(message => { const value = { ...message }; delete value.continuationReceipt; return value; }) }))));
  const passwords = new Map<string, string>(); const unlocked = new Set<string>();
  const patch = async (id: string, data: object) => { write(read().map(item => item.id === id ? { ...item, ...data } : item)); };
  const catalog = [
    { id: "demo", name: "Local demo A", provider: "Synthetic A", minimumPlan: "Free" as const },
    { id: "demo-b", name: "Local demo B", provider: "Synthetic B", minimumPlan: "Free" as const },
    { id: "demo-c", name: "Local demo C", provider: "Synthetic C", minimumPlan: "Free" as const },
  ];
  const preferences = (): UserPreferences => JSON.parse(localStorage.getItem(key + ":preferences") ?? JSON.stringify({ theme: "system", language: "en", defaultModel: "demo", timeZone: "UTC", imageHandoffAutoGenerate: false, reviewEasyEffectiveProviders: ["Synthetic A", "Synthetic B", "Synthetic C"], reviewEasyProviderOptions: ["Synthetic A", "Synthetic B", "Synthetic C"], reviewEasyMaxProviders: 3 }));
  const memory = (): MemoryPreferences => JSON.parse(localStorage.getItem(key + ":memory") ?? JSON.stringify({ masterEnabled: true, styleEnabled: true, defaultConversationMode: "on" }));
  const workspaceFixture = createDemoWorkspace(key, item => write([item, ...read()]));
  const reviewHandoff = createDemoReviewHandoff(key, read, write);
  const demoProjects = createDemoProjects(key, read, write);
  return {
    workspace: workspaceFixture.workspace,
    projects: demoProjects.client,
    history: {
      projects: async () => demoProjects.history(),
      saveProject: async (id, name) => demoProjects.saveFolder(id, name),
      deleteProject: async id => { await demoProjects.client.remove(id); },
      search: async query => ({ results: read().filter(item => !(item as ChatSummary).isLocked || unlocked.has(item.id)).flatMap(item => item.messages.filter(message => message.content.toLowerCase().includes(query.toLowerCase())).map(message => ({ id: message.id, kind: 'native', conversationId: item.id, conversationTitle: item.title, snippet: message.content.slice(0, 180) }))), sourceSearch: 'ok' }),
      rename: (id, title) => patch(id, { title }), pin: (chat, pinned) => patch(chat.id, { pinned, pinSeq: Date.now() }), move: (id, projectId) => patch(id, { projectId }),
      share: async id => { await patch(id, { shareEnabled: true }); return { url: `https://tomverse.app/share/fixture-${id}` }; }, revokeShare: id => patch(id, { shareEnabled: false }),
      export: async (id, title, includeSource) => { const { saveMobileResponse } = await import('./fileSave'); await saveMobileResponse(new Response((includeSource ? 'Original fixture\n' : '') + read().find(item => item.id === id)!.messages.map(message => message.content).join('\n\n')), `${title}.txt`); },
      remove: async id => { write(read().filter(item => item.id !== id)); passwords.delete(id); unlocked.delete(id); },
      password: async (id, password, currentPassword) => { if (password === null && passwords.get(id) !== currentPassword) throw { status: 403 }; if (password) passwords.set(id, password); else passwords.delete(id); unlocked.delete(id); await patch(id, { isLocked: password !== null }); },
      unlock: async (id, password) => { if (passwords.get(id) !== password) throw { status: 403 }; unlocked.add(id); }, unlocked: id => unlocked.has(id),
    },
    mobileCapabilities: async () => ({ reviewAnalysis: { crossReview: true, quickSummary: true }, chatImageTurns: true, images: { enabled: true, maxModels: 1, models: [] }, workspace: { assistantEditing: true, assistantKnowledge: true, externalImport: true }, historyActions: true, historyFeatures: { sharing: true, downloads: true }, projectWorkspace: localStorage.getItem(key + ":projects-unavailable") !== "1", reviewEasy: true, maxModels: 3, assistants: true, plan: "Max" }),
    preferences: async () => preferences(),
    savePreferences: async input => { localStorage.setItem(key + ":preferences", JSON.stringify({ ...preferences(), ...input })); },
    reportAnswer: async input => { const reports = [...JSON.parse(localStorage.getItem(key + ":reports") ?? "[]"), input]; localStorage.setItem(key + ":reports", JSON.stringify(reports)); return { reference: `TV-DEMO-${reports.length}` }; },
    memoryPreferences: async () => memory(),
    saveMemoryPreferences: async input => { localStorage.setItem(key + ":memory", JSON.stringify(input)); },
    assistants: async () => workspaceFixture.profiles().map(row => ({ id: row.id, name: row.name })),
    configureTools: async (id, input) => { const items = read(); const item = items.find(value => value.id === id)!; Object.assign(item, input); write(items); return item; },
    listReview: async () => read().filter(item => item.surface === "workspace" || (item.surface === "continuation" && item.productKey === "review")),
    createReview: async (models, assistantProfileId) => { const item: Conversation = { id: crypto.randomUUID(), title: "New Review", assistantProfileId, selectedModels: models, selectionMode: "manual", webSearchMode: "always", surface: "workspace", messages: [] }; write([item, ...read()]); return item; },
    prepareReviewHandoff: reviewHandoff.prepare,
    reviewHandoffDraft: reviewHandoff.draft,
    configureReview: async (id, models) => { const items = read(); const item = items.find(value => value.id === id)!; item.selectedModels = models; write(items); return item; },
    // Counted so the synthetic UI suite can prove a route was or was not asked for.
    routeReview: async input => (localStorage.setItem("tomverse-native-synthetic-demo:review-routes", String(Number(localStorage.getItem("tomverse-native-synthetic-demo:review-routes") ?? "0") + 1)), { kind: "text", preset: "standard", choices: input.providers.map(provider => ({ provider, modelId: catalog.find(model => model.provider === provider)?.id ?? null })) }),
    sendReview: async (conversation, text, files, signal, progress, draft) => {
      const item = read().find(value => value.id === conversation.id)!;
      if (draft) await reviewHandoff.consume(item.id, text, draft.revision);
      item.title = text.slice(0,48); item.messages.push({ id: crypto.randomUUID(), role: "user", content: text, attachments: savedFiles(files) }); write(read().map(value => value.id === item.id ? item : value));
      if (localStorage.getItem(`${key}:review-send-unknown`) === "true") {
        localStorage.removeItem(`${key}:review-send-unknown`);
        throw Error("Synthetic connection loss after saving the question");
      }
      await Promise.all(item.selectedModels.map(async modelId => {
        const answer = `## ${catalog.find(model => model.id === modelId)?.name}\n\nA synthetic perspective on “${text}”.\n\n- One saved question\n- An independent response\n- Restore this comparison after reopening the app`;
        for (let index=0;index<answer.length;index+=12) { if(signal.aborted) throw new DOMException("Stopped", "AbortError"); progress(modelId,answer.slice(0,index)); await new Promise(resolve=>setTimeout(resolve,15)); }
        progress(modelId,answer); item.messages.push({ id: crypto.randomUUID(), role: "assistant", modelId, content: answer, status: "normal" });
        write(read().map(value=>value.id===item.id?item:value));
      }));
      return { failedModelIds: [] };
    },
    usage: async () => ({ plan: "Max", usage: { creditsMonth: 25 }, limits: { creditsMonth: 100 } }),
    account: async () => ({ name: "Demo User", id: "synthetic-demo", email: "demo@example.invalid", actionsEnabled: false }),
    exportAccount: async () => { throw Error("Demo only"); },
    deleteAccount: async () => { throw Error("Demo only"); },
    downloadArtifact: async () => {},
    session: async () => signedIn,
    signIn: async () => { signedIn = true; localStorage.setItem(key + ":session", "signed-in"); },
    signOut: async () => { sourceReceipts.clear(); imageFiles.clear(); signedIn = false; localStorage.removeItem(key + ":session"); localStorage.removeItem(key); demoProjects.clear(); },
    list: async () => read().filter(item => item.surface !== "workspace" && !(item.surface === "continuation" && item.productKey === "review")),
    // A fixture continuation stores its end page as `imported` and earlier pages
    // by offset, so the older-messages button can be exercised without a server.
    continuationSource: async (id, offset) => { const item = read().find(value => value.id === id) as (Conversation & { importedPages?: Record<string, NonNullable<Conversation["imported"]>> }) | undefined; const page = offset === undefined ? item && reviewHandoff.imported(item) : item?.importedPages?.[String(offset)]; if (!page) throw Error("Conversation unavailable"); return page; },
    load: async (id) => { const item = read().find((c) => c.id === id); if (!item) throw Error("Conversation unavailable"); return { ...item, imported: reviewHandoff.imported(item) }; },
    create: async (title, assistantProfileId, projectId) => {
      if (projectId) demoProjects.assertUsable(projectId);
      const item: Conversation = { id: crypto.randomUUID(), title: title ?? "New chat", assistantProfileId, selectedModels: ["demo"], selectionMode: "auto", autoSelection: { offered: true }, webSearchMode: "always", surface: "chat", messages: [], projectId: projectId ?? null };
      write([item, ...read()]); return item;
    },
    models: async () => catalog,
    capabilities: async () => ({ offered: true }),
    configure: async (id, modelId, auto) => {
      const items = read(); const item = items.find((c) => c.id === id)!;
      item.selectedModels = [modelId]; item.selectionMode = auto ? "auto" : "manual"; write(items); return item;
    },
    send: async (conversation, text, files, signal, progress, continuation) => {
      const item = read().find((c) => c.id === conversation.id)!;
      if (item.projectId) demoProjects.assertUsable(item.projectId);
      item.messages.push({ id: crypto.randomUUID(), role: "user", content: text, attachments: savedFiles(files) });
      item.title = text.slice(0, 48) || files[0]?.name || item.title;
      write(read().map((c) => c.id === item.id ? item : c));
      const answer = text === "브랜드 소개 문구를 더 짧고 선명하게 다듬어 줘."
        ? "## 핵심부터, 선명하게.\n\n복잡한 설명을 덜고, 고객이 얻는 변화를 먼저 말해보세요.\n\n> 아이디어를 꺼내고, 다음 일을 시작하세요.\n\n### 이렇게 바꿨어요\n\n1. 얻는 결과를 먼저\n2. 추상적인 표현은 줄이고\n3. 다음 행동이 떠오르게"
        : `This is a local demo response to “${text}”.\n\nYour conversation is saved. You can ask a follow-up or reopen this app to continue.${files.length ? " A synthetic attachment was included." : ""}`;
      for (let i = 0; i <= answer.length; i += 8) {
        if (signal.aborted) throw new DOMException("Stopped", "AbortError");
        progress(answer.slice(0, i));
        await new Promise((resolve) => setTimeout(resolve, 18));
      }
      progress(answer);
      const answerId = crypto.randomUUID();
      if (item.surface === "continuation") {
        const selected = continuation?.sourcePassages ?? [];
        const recent = item.imported?.messages.slice(-2) ?? [];
        const receipt: ContinuationReceipt = { traceId: crypto.randomUUID(), assistantMessageId: answerId, attempt: 0,
          mode: selected.length ? "selected_recent" : "automatic", status: item.imported?.status === "available" ? "dispatched" : "not_sent",
          outcome: item.imported?.status === "available" ? "seeded" : item.imported?.status ?? "source_deleted",
          plannerVersion: selected.length ? "ext-seed-v3-selected-recent" : "ext-seed-v2", selectedCount: selected.length,
          recentCount: recent.length, uniqueMessageCount: new Set([...selected.map(part => part.ordinal), ...recent.map(message => message.ordinal)]).size,
          partial: selected.length > 0, omitted: (item.imported?.offset ?? 0) > 0 };
        sourceReceipts.set(answerId, receipt); continuation?.onReceipt?.(receipt);
      }
      item.messages.push({ id: answerId, role: "assistant", modelId: item.selectedModels[0], content: answer });
      if (item.projectId) demoProjects.recordReceipt(item.projectId, answerId, continuation?.projectReferences ?? []);
      write(read().map((c) => c.id === item.id ? item : c));
    },
    upload: async (file) => {
      const uploadId = crypto.randomUUID();
      if (isPreviewableAttachmentMediaType(file.type)) imageFiles.set(uploadId, file);
      return { uploadId, name: file.name, mediaType: file.type, size: file.size };
    },
    attachmentImage: async (id) => {
      const image = imageFiles.get(id);
      if (!image) throw Error("ATTACHMENT_IMAGE_UNAVAILABLE");
      return image;
    },
    transcribe: async () => "Hello, 안녕하세요. This is a synthetic voice transcript.",
  };
}
