import { z } from "zod";
import { DESKTOP_LIVE_ORIGIN } from "../../../../lib/desktopAuthContract";
import { DESKTOP_APP_ORIGIN, DESKTOP_CHAT_CREATE, DESKTOP_CHAT_HISTORY, DESKTOP_CHAT_SEARCH, DESKTOP_CHAT_TURN } from "../../../../lib/desktopReadApiContract";
import { CHAT_INITIAL_SELECTION_MODE_HEADER } from "../../../../lib/chatWorkspaceEntry";
import { isPubliclySelectableModel } from "../../../../lib/models";
import { createChatLivenessWatchdog } from "../../../../lib/chatStreamLiveness";
import { consumeChatStream } from "../../../../lib/chatStreamConsumer";
import { fitChatRequestTranscript } from "../../../../lib/chatRequestLimits";
import { parseChatStreamTrailer } from "../../../../lib/webSearchStreamTrailer";
import {
  chatConversation, chatHistoryHit, chatHistoryRow, chatId, chatImportedSource, isDesktopChat,
  type ChatConversation, type ChatRenameInput, type ChatPageInput, type ChatSourceInput, type ChatTurnInput,
} from "../chat-contract";
import { DesktopSessionRefused } from "./browser-login";

const catalog = z.object({
  models: z.array(z.object({
    id: z.string(), name: z.string(), publiclyListed: z.boolean().optional(), enabled: z.boolean(),
    status: z.enum(["enabled", "limited", "disabled", "coming-soon"]), catalogDeleted: z.boolean().optional(),
    reasoningEfforts: z.array(z.enum(["low", "high"])).optional(),
  })),
});
const questionReceipt = z.object({ messageMappings: z.array(z.object({ requestId: z.uuid(), messageId: chatId })) });

export function desktopChatApi(token: string, signal: AbortSignal, origin = DESKTOP_LIVE_ORIGIN) {
  const turnSignal = (turn?: AbortSignal) => turn ? AbortSignal.any([signal, turn]) : signal;
  const pathFor = (id: string) => DESKTOP_CHAT_HISTORY + "/" + encodeURIComponent(id);
  function send(path: string, method: string, body: object | undefined, opts: {
    signal: AbortSignal; headers?: Record<string, string>; publicRead?: boolean;
  }) {
    return fetch(new URL(path, origin), {
      method, ...(body ? { body: JSON.stringify(body) } : {}),
      headers: { ...(opts.publicRead ? {} : { Authorization: "Bearer " + token, Origin: DESKTOP_APP_ORIGIN }),
        ...(body ? { "Content-Type": "application/json" } : {}), ...opts.headers },
      credentials: "omit", redirect: "error", cache: "no-store", signal: opts.signal,
    });
  }

  async function request<T>(path: string, schema: z.ZodType<T>, method = "GET", body?: object, options: {
    turn?: AbortSignal; headers?: Record<string, string>; publicRead?: boolean;
  } = {}): Promise<T> {
    const response = await send(path, method, body, { ...options, signal: AbortSignal.any([turnSignal(options.turn), AbortSignal.timeout(15_000)]) });
    if (response.ok) return schema.parse(await response.json());
    await response.body?.cancel().catch(() => {});
    if (response.status === 401) throw new DesktopSessionRefused();
    throw new Error("Tomverse could not open this Chat history.");
  }

  async function conversation({ id, cursor }: ChatPageInput, tail = false, turn?: AbortSignal) {
    const query = tail ? "?tail=1" : cursor ? "?cursor=" + encodeURIComponent(cursor) : "";
    const result = await request(pathFor(id) + query, chatConversation, "GET", undefined, { turn });
    if (!isDesktopChat(result)) throw new Error("This conversation opens in its original workspace.");
    return result;
  }

  return {
    async history() {
      const rows = await request(DESKTOP_CHAT_HISTORY, z.array(chatHistoryRow));
      return rows.filter(isDesktopChat);
    },
    async search(query: string) {
      const { results } = await request(DESKTOP_CHAT_SEARCH + "?q=" + encodeURIComponent(query), z.object({
        results: z.array(chatHistoryHit),
      }));
      return results.filter((row) => row.surface !== "workspace");
    },
    conversation,
    async importedSource({ id, offset }: ChatSourceInput) {
      return request(pathFor(id) + "/continuation?offset=" + (offset ?? "end") + "&limit=50", chatImportedSource);
    },
    async models() {
      const { models } = await request("/api/models/catalog", catalog, "GET", undefined, { publicRead: true });
      return models.filter(isPubliclySelectableModel).map(({ id, name, reasoningEfforts }) => ({ id, name, reasoningEfforts }));
    },
    async rename({ id, title }: ChatRenameInput) {
      return request(pathFor(id), z.object({ title: z.string() }), "PATCH", { title });
    },
    async remove(id: string) {
      await request(pathFor(id), z.object({ success: z.literal(true) }), "DELETE");
    },
    async create(input: ChatTurnInput, turn: AbortSignal) {
      const { id } = await request(DESKTOP_CHAT_CREATE, z.object({ id: chatId }), "POST", { selectedModels: [input.modelId] },
        { turn, headers: { [CHAT_INITIAL_SELECTION_MODE_HEADER]: input.selectionMode } });
      return id;
    },
    async configure(current: ChatConversation, input: ChatTurnInput, turn: AbortSignal) {
      if (current.selectionMode !== input.selectionMode ||
          (input.selectionMode === "manual" && current.selectedModels[0] !== input.modelId)) {
        await request(pathFor(current.id), z.object({ id: chatId }), "PATCH", {
          selectionMode: input.selectionMode, ...(input.selectionMode === "manual" ? { selectedModels: [input.modelId] } : {}),
        }, { turn });
      }
    },
    async saveQuestion(id: string, input: ChatTurnInput, turn: AbortSignal) {
      const receipt = await request(pathFor(id) + "/messages", questionReceipt, "POST", {
        messages: [{ clientRequestId: input.requestId, role: "user", content: input.prompt }],
      }, { turn });
      const sourceId = receipt.messageMappings.find((mapping) => mapping.requestId === input.requestId)?.messageId;
      if (!sourceId) throw new Error("Tomverse did not confirm the saved question.");
      return sourceId;
    },
    async stream(current: ChatConversation, input: ChatTurnInput, sourceId: string, assistantId: string,
      turn: AbortSignal, progress: (text: string) => void) {
      const at = current.messages.findIndex((message) => message.id === sourceId && message.role === "user");
      if (at < 0 || !current.selectedModels[0]) throw new Error("Tomverse could not confirm the source question and model.");
      if (current.selectionMode !== input.selectionMode ||
          (input.selectionMode === "manual" && current.selectedModels[0] !== input.modelId)) {
        throw new Error("The model selection changed in Tomverse.");
      }
      const messages = fitChatRequestTranscript(current.messages.slice(0, at + 1).filter((message) =>
        message.role === "user" || (message.role === "assistant" && (!message.status || ["normal", "incomplete"].includes(message.status))))
        .map(({ id, role, content }) => ({ id, role, content })));
      const timeout = new AbortController();
      const watchdog = createChatLivenessWatchdog({ onExpire: () => timeout.abort() });
      try {
        const response = await send(DESKTOP_CHAT_TURN, "POST", {
          conversationId: current.id, assistantMessageId: assistantId, sourceUserMessageId: sourceId,
          messages, modelId: current.selectedModels[0], webSearchMode: current.webSearchMode,
          ...(input.effort === "default" ? {} : { reasoningEffort: input.effort }),
        }, { signal: AbortSignal.any([turnSignal(turn), timeout.signal]) });
        watchdog.noteHeaders();
        if (!response.ok || !response.body || response.headers.get("content-type")?.includes("application/json")) {
          await response.body?.cancel().catch(() => {});
          throw new Error("Tomverse could not start this Chat response.");
        }
        const reader = response.body.getReader();
        try {
          const result = await consumeChatStream({ reader, liveness: watchdog, onProgress: ({ displayText }) => progress(displayText) });
          if (result.serverStallCode) throw new Error("Tomverse stopped waiting for the model.");
          return parseChatStreamTrailer(result.searchMetadataJson);
        } finally {
          reader.releaseLock();
        }
      } finally {
        watchdog.stop();
      }
    },
  };
}
