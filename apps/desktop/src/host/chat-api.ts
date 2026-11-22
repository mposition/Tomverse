import { z } from "zod";
import { DESKTOP_LIVE_ORIGIN } from "../../../../lib/desktopAuthContract";
import {
  DESKTOP_APP_ORIGIN, DESKTOP_CHAT_CREATE, DESKTOP_CHAT_HISTORY, DESKTOP_CHAT_SEARCH, DESKTOP_CHAT_TURN,
  DESKTOP_IMAGE_GENERATIONS, DESKTOP_REVIEW_CREATE, DESKTOP_REVIEW_PREFLIGHT, DESKTOP_REVIEW_ROUTING,
} from "../../../../lib/desktopReadApiContract";
import { CHAT_INITIAL_SELECTION_MODE_HEADER } from "../../../../lib/chatWorkspaceEntry";
import { isPubliclySelectableModel } from "../../../../lib/models";
import { createChatLivenessWatchdog } from "../../../../lib/chatStreamLiveness";
import { consumeChatStream } from "../../../../lib/chatStreamConsumer";
import { fitChatRequestTranscript } from "../../../../lib/chatRequestLimits";
import { parseChatStreamTrailer } from "../../../../lib/webSearchStreamTrailer";
import { askReviewRoute } from "../../../../lib/reviewRoutingClient";
import { detectImageMimeType } from "../../../../lib/imageDimensions";
import { IMAGE_ORIGINAL_MAX_READ_BYTES } from "../../../../lib/imageGenerationStateCore";
import { imageGroup, imageHistory, imageReceipt, type ImageRequest } from "../images-contract";
import {
  chatConversation, chatHistoryHit, chatHistoryRow, chatId, chatImportedSource, isDesktopChat, isDesktopReview,
  type ChatConversation, type ChatRenameInput, type ChatPageInput, type ChatSourceInput, type ChatTurnInput, type DesktopTextProduct, type ReviewTurnInput,
} from "../chat-contract";
import { DesktopSessionRefused } from "./browser-login";

const catalog = z.object({
  models: z.array(z.object({
    id: z.string(), name: z.string(), provider: z.string(), minimumPlan: z.enum(["Guest", "Free", "Pro"]),
    publiclyListed: z.boolean().optional(), enabled: z.boolean(),
    status: z.enum(["enabled", "limited", "disabled", "coming-soon"]), catalogDeleted: z.boolean().optional(),
    reasoningEfforts: z.array(z.enum(["low", "high"])).optional(),
  })),
});
const questionReceipt = z.object({ messageMappings: z.array(z.object({ requestId: z.uuid(), messageId: chatId })) });
const reviewAdmission = z.object({ ok: z.literal(true), admissionToken: z.string().min(1), contextBundle: z.string().nullish() });
const matchesProduct = (product: DesktopTextProduct) => product === "review" ? isDesktopReview : isDesktopChat;
type StreamSelection = Pick<ChatTurnInput, "modelId" | "selectionMode" | "effort"> & {
  review?: true;
  admission?: { admissionToken: string; contextBundle?: string | null };
};
class DesktopApiError extends Error {
  constructor(readonly status: number) { super("Tomverse refused the Desktop request."); }
}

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
    throw new DesktopApiError(response.status);
  }

  async function conversation({ id, cursor, product = "chat" }: ChatPageInput, tail = false, turn?: AbortSignal) {
    const query = tail ? "?tail=1" : cursor ? "?cursor=" + encodeURIComponent(cursor) : "";
    const result = await request(pathFor(id) + query, chatConversation, "GET", undefined, { turn });
    if (!matchesProduct(product)(result)) throw new Error("This conversation opens in its original workspace.");
    return result;
  }

  return {
    async history(product: DesktopTextProduct = "chat") {
      const rows = await request(DESKTOP_CHAT_HISTORY, z.array(chatHistoryRow));
      return rows.filter(matchesProduct(product));
    },
    async imageConversations() {
      const rows = await request(DESKTOP_CHAT_HISTORY, z.array(chatHistoryRow));
      return rows.filter((row) => row.kind === "image");
    },
    async imageHistory(id: string) {
      return request(pathFor(id) + "/generations", imageHistory);
    },
    async imageGroup(id: string) {
      return request("/api/images/groups/" + encodeURIComponent(id), imageGroup);
    },
    async generateImages(input: ImageRequest) {
      try {
        return await request(DESKTOP_IMAGE_GENERATIONS, imageReceipt, "POST", {
          prompt: input.prompt, size: input.size, quality: input.quality,
          idempotencyKey: input.idempotencyKey, conversationId: input.conversationId,
          modelIds: input.models, expectedPricingVersions: input.pricing,
        });
      } catch (error) {
        if (error instanceof DesktopSessionRefused || (error instanceof DesktopApiError && error.status < 500)) throw error;
        return request(DESKTOP_IMAGE_GENERATIONS + "?requestKey=" + encodeURIComponent(input.idempotencyKey), imageReceipt);
      }
    },
    async imageBytes(id: string, preview: boolean) {
      const operation = AbortSignal.any([signal, AbortSignal.timeout(20_000)]);
      const response = await send(DESKTOP_IMAGE_GENERATIONS + "/" + encodeURIComponent(id) + "/download" + (preview ? "?preview=1" : ""),
        "GET", undefined, { signal: operation });
      const size = Number(response.headers.get("content-length"));
      if (!response.ok || !response.body || !Number.isSafeInteger(size) || size < 1 || size > IMAGE_ORIGINAL_MAX_READ_BYTES) {
        await response.body?.cancel().catch(() => {});
        if (response.status === 401) throw new DesktopSessionRefused();
        throw new Error("The generated image is unavailable.");
      }
      const reader = response.body.getReader();
      const bytes = new Uint8Array(size);
      let offset = 0;
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          if (offset + value.byteLength > size) {
            void reader.cancel().catch(() => {});
            throw new Error("The image size did not match the response.");
          }
          bytes.set(value, offset);
          offset += value.byteLength;
        }
      } finally {
        reader.releaseLock();
      }
      const mimeType = detectImageMimeType(Buffer.from(bytes.buffer));
      if (offset !== size || !mimeType || mimeType !== response.headers.get("content-type")) {
        throw new Error("Tomverse did not return a complete image.");
      }
      return { mimeType, bytes };
    },
    async search(query: string, product: DesktopTextProduct = "chat") {
      const { results } = await request(DESKTOP_CHAT_SEARCH + "?q=" + encodeURIComponent(query), z.object({
        results: z.array(chatHistoryHit),
      }));
      return results.filter((row) => row.surface !== (product === "review" ? "chat" : "workspace"));
    },
    conversation,
    async importedSource({ id, offset }: ChatSourceInput) {
      return request(pathFor(id) + "/continuation?offset=" + (offset ?? "end") + "&limit=50", chatImportedSource);
    },
    async models() {
      const { models } = await request("/api/models/catalog", catalog, "GET", undefined, { publicRead: true });
      return models.filter(isPubliclySelectableModel).map(({ id, name, provider, minimumPlan, reasoningEfforts }) =>
        ({ id, name, provider, minimumPlan, reasoningEfforts }));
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
    async routeReview(input: ReviewTurnInput, context: string, turn: AbortSignal) {
      return askReviewRoute({ text: input.prompt, providers: input.choices, hasImages: false, context }, (path, init) => {
        if (path !== DESKTOP_REVIEW_ROUTING || init?.method !== "POST" || typeof init.body !== "string") {
          throw new Error("Invalid Review routing request.");
        }
        return send(DESKTOP_REVIEW_ROUTING, "POST", JSON.parse(init.body), {
          signal: AbortSignal.any([turnSignal(turn), ...(init.signal ? [init.signal] : [])]),
        });
      });
    },
    async createReview(models: string[], prompt: string, turn: AbortSignal) {
      const { id } = await request(DESKTOP_REVIEW_CREATE, z.object({ id: chatId }), "POST",
        { title: Array.from(prompt.replace(/\s+/g, " ").trim()).slice(0, 80).join(""), selectedModels: models }, { turn });
      return id;
    },
    async configureReview(current: ChatConversation, models: string[], turn: AbortSignal) {
      if (current.selectedModels.join("\n") === models.join("\n")) return;
      await request(pathFor(current.id), z.object({ id: chatId }), "PATCH",
        { selectedModels: models, selectionMode: "manual" }, { turn });
    },
    async admitReview(current: ChatConversation, input: ReviewTurnInput, modelIds: string[], turn: AbortSignal) {
      return request(DESKTOP_REVIEW_PREFLIGHT, reviewAdmission, "POST", {
        comparisonId: Date.now().toString(), conversationId: current.id, modelIds,
        prompt: input.prompt, attachments: [], webSearchMode: current.webSearchMode,
      }, { turn });
    },
    async saveQuestion(id: string, input: Pick<ChatTurnInput, "requestId" | "prompt">, turn: AbortSignal) {
      const receipt = await request(pathFor(id) + "/messages", questionReceipt, "POST", {
        messages: [{ clientRequestId: input.requestId, role: "user", content: input.prompt }],
      }, { turn });
      const sourceId = receipt.messageMappings.find((mapping) => mapping.requestId === input.requestId)?.messageId;
      if (!sourceId) throw new Error("Tomverse did not confirm the saved question.");
      return sourceId;
    },
    async stream(current: ChatConversation, input: StreamSelection, sourceId: string, assistantId: string,
      turn: AbortSignal, progress: (text: string) => void) {
      const at = current.messages.findIndex((message) => message.id === sourceId && message.role === "user");
      if (at < 0 || !current.selectedModels[0]) throw new Error("Tomverse could not confirm the source question and model.");
      const modelId = input.review ? input.modelId : current.selectedModels[0];
      if (current.selectionMode !== input.selectionMode || !current.selectedModels.includes(modelId) ||
          (input.selectionMode === "manual" && modelId !== input.modelId)) {
        throw new Error("The model selection changed in Tomverse.");
      }
      const messages = fitChatRequestTranscript(current.messages.slice(0, at + 1).filter((message) =>
        message.role === "user" || (message.role === "assistant" && (!input.review || message.modelId === modelId) &&
          (!message.status || ["normal", "incomplete"].includes(message.status))))
        .map(({ id, role, content }) => ({ id, role, content })));
      const timeout = new AbortController();
      const watchdog = createChatLivenessWatchdog({ onExpire: () => timeout.abort() });
      try {
        const response = await send(DESKTOP_CHAT_TURN, "POST", {
          conversationId: current.id, assistantMessageId: assistantId, sourceUserMessageId: sourceId,
          messages, modelId, webSearchMode: current.webSearchMode,
          ...(input.admission ? { admissionToken: input.admission.admissionToken,
            ...(input.admission.contextBundle ? { contextBundle: input.admission.contextBundle } : {}) } : {}),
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
