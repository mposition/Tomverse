import { z } from "zod";
import { CONVERSATION_TITLE_MAX_LENGTH } from "../../../lib/conversationRename";
import { CHAT_MAX_MESSAGE_CHARACTERS } from "../../../lib/chatRequestLimits";

export const chatId = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
export const chatSearch = z.string().trim().min(2).max(80);
export const chatPageInput = z.object({ id: chatId, cursor: chatId.optional() }).strict();
export const chatSourceInput = z.object({ id: chatId, offset: z.number().int().nonnegative().optional() }).strict();
export const chatRenameInput = z.object({ id: chatId, title: z.string().trim().min(1).max(CONVERSATION_TITLE_MAX_LENGTH) }).strict();
export const chatEffort = z.enum(["low", "default", "high"]);
export const chatTurnInput = z.object({
  requestId: z.uuid(),
  conversationId: chatId.optional(),
  prompt: z.string().trim().min(1).max(CHAT_MAX_MESSAGE_CHARACTERS),
  modelId: z.string().min(1).max(120),
  selectionMode: z.enum(["auto", "manual"]),
  effort: chatEffort,
}).strict();
export const chatHistoryRow = z.object({
  id: chatId,
  title: z.string(),
  kind: z.string(),
  surface: z.enum(["chat", "continuation", "workspace"]),
  productKey: z.string().nullish(),
  pinned: z.boolean().optional(),
  pinSeq: z.number().optional(),
  isLocked: z.boolean().optional(),
  sourceTitle: z.string().nullish(),
});
export const chatHistoryHit = z.object({
  id: z.string(),
  conversationId: chatId,
  conversationTitle: z.string(),
  snippet: z.string(),
  surface: chatHistoryRow.shape.surface,
});

export const chatMessage = z.object({
  id: chatId, role: z.string(), content: z.string(), status: z.string().optional(), modelId: z.string().nullish(), createdAt: z.string().optional(),
  searchMetadata: z.object({
    reasoningEffort: z.object({ requested: chatEffort, applied: chatEffort.optional() }).optional(),
  }).nullish(),
});
export const chatConversation = chatHistoryRow.extend({
  messages: z.array(chatMessage),
  messagePage: z.object({ nextCursor: chatId.nullable() }),
  selectionMode: z.enum(["auto", "manual"]),
  selectedModels: z.array(z.string()),
  autoSelection: z.object({ offered: z.boolean() }),
  webSearchMode: z.enum(["off", "always"]).catch("off"),
});

export type ChatHistoryRow = z.infer<typeof chatHistoryRow>;
export type ChatHistoryHit = z.infer<typeof chatHistoryHit>;
export type ChatConversation = z.infer<typeof chatConversation>;
export type ChatPageInput = z.infer<typeof chatPageInput>;
export const chatImportedSource = z.object({
  provider: z.string(),
  source: z.object({
    status: z.enum(["available", "locked", "deleted"]),
    messages: z.array(z.object({ id: chatId, role: z.string(), content: z.string() })).optional(),
    offset: z.number().optional(),
    messageTotal: z.number().optional(),
  }),
});
export type ChatSourceInput = z.infer<typeof chatSourceInput>;
export type ChatImportedSource = z.infer<typeof chatImportedSource>;
export type ChatRenameInput = z.infer<typeof chatRenameInput>;
export type ChatTurnInput = z.infer<typeof chatTurnInput>;
export type ChatModel = {
  id: string;
  name: string;
  reasoningEfforts?: Array<"low" | "high">;
};
export type ChatStarter = { id: string; label: string; outcome: string; seed: string };
export type ChatTurnProgress = {
  requestId: string;
  conversationId: string;
  savedPrompt?: string;
  text?: string;
  applied?: z.infer<typeof chatEffort>;
};
export type ChatTurnResult = {
  conversation: ChatConversation | null;
  savedQuestion: boolean;
  status: "saved" | "partial" | "stopped" | "failed" | "unconfirmed";
  partial: string;
  applied?: z.infer<typeof chatEffort>;
};

export function isDesktopChat(row: ChatHistoryRow) {
  return row.kind === "chat" && (row.surface === "chat" || (row.surface === "continuation" && row.productKey === "chat"));
}
