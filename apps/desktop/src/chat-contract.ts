import { z } from "zod";
import { DEEP_RESEARCH_DEPTHS, DEEP_RESEARCH_MODEL_ID } from "../../../lib/deepResearchModel";
import { parseChatLocation } from "@tomverse/chat-core";
import { CONVERSATION_TITLE_MAX_LENGTH } from "../../../lib/conversationRename";
import { CHAT_MAX_MESSAGE_CHARACTERS } from "../../../lib/chatRequestLimits";
import type { AiModel } from "../../../lib/models";
import type { McpProgressState } from "../../../lib/mcpConnectorProgress";
import { attachmentRead, attachmentUploadIds } from "./attachment-contract";
import type { ChatImageOffer } from "./chat-extras-contract";
import { sanitizeWebSearchCitations } from "../../../lib/webSearchCitations";
import { ARTIFACT_LIMITS, isSupportedArtifactFormat, parseChatStreamArtifacts } from "../../../lib/generatedArtifactCore";

export const chatId = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
export const reviewAnalysisRequest = z.object({
  conversationId: chatId, promptMessageId: z.uuid(),
  assistantMessageIds: z.array(z.uuid()).min(2).max(3).refine((ids) => new Set(ids).size === ids.length),
}).strict();
export type ReviewAnalysisRequest = z.infer<typeof reviewAnalysisRequest>;
export const desktopTextProduct = z.enum(["chat", "review"]);
export const chatSearch = z.string().trim().min(2).max(80);
export const chatHistorySearchInput = z.object({ query: chatSearch, product: desktopTextProduct.optional() }).strict();
export const chatPageInput = z.object({ id: chatId, cursor: chatId.optional(), product: desktopTextProduct.optional() }).strict();
export const chatSourceInput = z.object({ id: chatId, offset: z.number().int().nonnegative().optional() }).strict();
export const chatConversationTarget = z.object({ id: chatId, product: desktopTextProduct.optional() }).strict();
export const chatRenameInput = chatConversationTarget.extend({ title: z.string().trim().min(1).max(CONVERSATION_TITLE_MAX_LENGTH) });
// `medium` is a step only a server that names `desktopReasoningSteps` takes; the host refuses to send it otherwise.
export const chatEffort = z.enum(["low", "medium", "default", "high"]);
export const composerOptions = z.object({
  webSearchMode: z.enum(["off", "always"]).optional(),
  memoryMode: z.enum(["inherit", "on", "off"]).optional(),
  assistantProfileId: chatId.nullable().optional(),
}).strict();
export type ComposerOptions = z.infer<typeof composerOptions>;
export const deepResearchDepth = z.enum(DEEP_RESEARCH_DEPTHS);
export type DeepResearchDepth = z.infer<typeof deepResearchDepth>;
export const chatTurnInput = z.object({
  requestId: z.uuid(),
  conversationId: chatId.optional(),
  prompt: z.string().trim().max(CHAT_MAX_MESSAGE_CHARACTERS),
  modelId: z.string().min(1).max(120),
  selectionMode: z.enum(["auto", "manual"]),
  effort: chatEffort,
  attachmentUploadIds,
  handoffId: z.uuid().optional(),
  currentLocation: z.unknown().transform((value) => parseChatLocation(value)).optional(),
  tools: composerOptions.optional(),
  deepResearchDepth: deepResearchDepth.optional(),
  /** The plugin connection the user chose for this conversation; the server re-checks that it is theirs. */
  mcpConnectionId: chatId.optional(),
  /** Binds a new conversation to a project; the server reads the project from the saved conversation. */
  projectId: chatId.optional(),
}).strict().refine((input) => input.prompt.length > 0 || Boolean(input.attachmentUploadIds?.length || input.handoffId));
export const reviewCapability = z.object({
  easy: z.boolean(), modelLimit: z.number().int().positive(), plan: z.enum(["Free", "Pro", "Max"]),
});
export const reviewTurnInput = z.object({
  requestId: z.uuid(),
  conversationId: chatId.optional(),
  prompt: chatTurnInput.shape.prompt,
  mode: z.enum(["easy", "professional"]),
  choices: z.array(z.string().min(1).max(100)).min(1).max(3).refine((items) => new Set(items).size === items.length),
  effort: chatEffort,
  attachmentUploadIds,
  /** A follow-up for one model of a saved Review: only that model answers and the others keep their transcript. */
  onlyModelId: z.string().min(1).max(100).optional(),
  currentLocation: chatTurnInput.shape.currentLocation,
  /** The "+" menu's choices for the Review; a follow-up for one model changes none of them. */
  tools: composerOptions.optional(),
  /**
   * A Deep Research run of this Review: the model answers alone, as a column of the Review, and the question is put to
   * no other model. `choices` are the models the Review holds; the Deep Research model joins them (a new Review keeps
   * the first of them that fit beside it).
   */
  deepResearchDepth: deepResearchDepth.optional(),
  /** The plugin connection chosen for this Review; each model may use it, as in Chat. Never with Deep Research or a one-model follow-up. */
  mcpConnectionId: chatTurnInput.shape.mcpConnectionId,
}).strict().refine((input) => input.prompt.length > 0 || Boolean(input.attachmentUploadIds?.length))
  .refine((input) => !input.mcpConnectionId || (!input.deepResearchDepth && !input.onlyModelId))
  .refine((input) => !input.onlyModelId || (Boolean(input.conversationId) && !input.tools && input.choices.length === 1 && input.choices[0] === input.onlyModelId))
  .refine((input) => !input.deepResearchDepth || (input.mode === "professional" && !input.onlyModelId && input.effort === "default" &&
    input.prompt.length > 0 && !input.choices.includes(DEEP_RESEARCH_MODEL_ID)));
export const chatHistoryRow = z.object({
  id: chatId,
  title: z.string(),
  kind: z.string(),
  surface: z.enum(["chat", "continuation", "workspace"]),
  productKey: z.string().nullish(),
  pinned: z.boolean().optional(),
  pinSeq: z.number().optional(),
  updatedAt: z.string().nullish(),
  isLocked: z.boolean().optional(),
  shareEnabled: z.boolean().optional(),
  projectId: chatId.nullish(),
  selectedModels: z.array(z.string()).optional(),
  sourceTitle: z.string().nullish(),
  sourceState: z.string().nullish(),
});
export const chatHistoryHit = z.object({
  id: z.string(),
  conversationId: chatId,
  conversationTitle: z.string(),
  snippet: z.string(),
  surface: chatHistoryRow.shape.surface,
});

export const saveArtifactInput = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
  format: z.string().refine(isSupportedArtifactFormat),
  filename: z.string().min(1).max(ARTIFACT_LIMITS.maxFilenameLength),
  byteSize: z.number().int().min(1).max(ARTIFACT_LIMITS.maxConvertedOutputBytes),
}).strict();
export type SaveArtifactInput = z.infer<typeof saveArtifactInput>;

export const chatMessage = z.object({
  id: chatId, role: z.string(), content: z.string(), status: z.string().optional(), modelId: z.string().nullish(), createdAt: z.string().optional(),
  pendingJobId: z.string().nullish(),
  memoryUsedCount: z.int().positive().nullish().catch(undefined),
  searchMetadata: z.object({
    reasoningEffort: z.object({ requested: chatEffort, applied: chatEffort.optional() }).optional(),
    // Web search sources: only http(s) URLs survive the shared sanitizer, so the renderer never sees another scheme.
    citations: z.unknown().optional().transform((value) => Array.isArray(value)
      ? sanitizeWebSearchCitations(value.filter((entry) => entry && typeof entry === "object")).slice(0, 50) : []),
    // What the web badge reads to say whether this answer used web search.
    requested: z.boolean().optional().catch(undefined),
    supported: z.boolean().optional().catch(undefined),
    executed: z.boolean().optional().catch(undefined),
    failureCode: z.string().max(100).optional().catch(undefined),
    // Only the source URLs a Research report already lists in its body, so the list under it can leave them out.
    research: z.object({ sources: z.array(z.object({ url: z.string() })).max(50).optional() }).optional().catch(undefined),
  }).nullish(),
  attachments: z.array(attachmentRead).optional(),
  artifacts: z.unknown().optional().transform((value) => parseChatStreamArtifacts(value) ?? []),
  imageTurn: z.object({ groupId: chatId, modelIds: z.array(z.string()) }).optional(),
});
export const chatConversation = chatHistoryRow.extend({
  desktopReviewWritable: z.boolean().optional(),
  messages: z.array(chatMessage),
  responseAttempts: z.array(z.object({
    assistantMessageId: chatId, actualModelId: z.string().nullish(), provider: z.string().nullish(),
  })).optional(),
  messagePage: z.object({ nextCursor: chatId.nullable() }),
  selectionMode: z.enum(["auto", "manual"]),
  selectedModels: z.array(z.string()),
  storedSelectedModels: z.array(z.string()).optional(),
  autoSelection: z.object({ offered: z.boolean() }),
  webSearchMode: z.enum(["off", "always"]).catch("off"),
  memoryMode: composerOptions.shape.memoryMode.catch(undefined),
  assistantProfile: z.object({ profileId: chatId, name: z.string() }).nullish(),
});

export type ChatHistoryRow = z.infer<typeof chatHistoryRow>;
export type ChatHistoryHit = z.infer<typeof chatHistoryHit>;
export type ChatConversation = z.infer<typeof chatConversation>;
export type ChatPageInput = z.infer<typeof chatPageInput>;
export type DesktopTextProduct = z.infer<typeof desktopTextProduct>;
const importedSourceBody = z.object({
  status: z.enum(["available", "locked", "deleted"]),
  messages: z.array(z.object({ id: chatId, role: z.string(), content: z.string() })).optional(),
  offset: z.number().optional(),
  messageTotal: z.number().optional(),
});
/** What the renderer gets. A locked original says only whether a password can open it here. */
export const chatImportedSource = z.object({
  provider: z.string(),
  source: importedSourceBody.extend({ unlockable: z.boolean().optional() }),
});
/** What the server sends: the snapshot id stays in the main process and never reaches the renderer. */
export const chatImportedSourceWire = z.object({
  provider: z.string(),
  source: importedSourceBody.extend({ externalConversationId: chatId.optional() }),
});
export const chatUnlockImportedInput = z.object({ id: chatId, password: z.string().min(1).max(128) }).strict();
export const chatUnlockImportedResult = z.object({
  status: z.enum(["unlocked", "wrong", "limited", "unavailable", "failed"]),
  retryAfterSeconds: z.number().int().positive().max(86_400).optional(),
}).strict();
export type ChatUnlockImportedInput = z.infer<typeof chatUnlockImportedInput>;
export type ChatUnlockImportedResult = z.infer<typeof chatUnlockImportedResult>;
export type ChatImportedSourceWire = z.infer<typeof chatImportedSourceWire>;
export type ChatSourceInput = z.infer<typeof chatSourceInput>;
export type ChatImportedSource = z.infer<typeof chatImportedSource>;
export type ChatRenameInput = z.infer<typeof chatRenameInput>;
export type ChatTurnInput = z.infer<typeof chatTurnInput>;
export type ChatModel = AiModel;
export type ChatStarter = { id: string; label: string; outcome: string; seed: string };
export type ChatTurnProgress = {
  requestId: string;
  conversationId: string;
  savedPrompt?: string;
  text?: string;
  modelId?: string;
  applied?: z.infer<typeof chatEffort>;
  /** Where the selected plugin stands in this turn, as the server reports it in the stream. */
  mcpProgress?: McpProgressState;
};
export type ChatTurnResult = {
  conversation: ChatConversation | null;
  savedQuestion: boolean;
  status: "saved" | "researching" | "partial" | "stopped" | "failed" | "unconfirmed";
  partial: string;
  modelId?: string;
  applied?: z.infer<typeof chatEffort>;
  contextChanged?: boolean;
  /** The server judged this saved question an image request; Desktop asks before anything is charged. */
  imageOffer?: ChatImageOffer;
  /** The saved question's id: the voice conversation names it when it asks the server to read the answer aloud. */
  sourceUserMessageId?: string;
};
export type ReviewCapability = z.infer<typeof reviewCapability>;
export type ReviewTurnInput = z.infer<typeof reviewTurnInput>;
export type ReviewTurnProgress = ChatTurnProgress;
export type ReviewImageOffer = {
  prompt: string;
  models: string[];
  quality: "low" | "medium" | "high";
  unavailable: string[];
};
export type ReviewTurnResult = {
  conversation: ChatConversation | null;
  savedQuestion: boolean;
  status: Exclude<ChatTurnResult["status"], "researching">;
  partial: Array<{ modelId: string; text: string }>;
  imageOffer?: ReviewImageOffer;
};

export function isDesktopChat(row: ChatHistoryRow) {
  return row.kind === "chat" && (row.surface === "chat" || (row.surface === "continuation" && row.productKey === "chat"));
}

export function isDesktopReview(row: ChatHistoryRow) {
  return row.kind === "chat" && ((row.surface === "workspace" && (row.productKey === "review" || row.productKey == null)) ||
    (row.surface === "continuation" && row.productKey === "review"));
}
