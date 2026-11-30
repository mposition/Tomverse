import { z } from "zod";
import { MAX_SHARE_SNAPSHOT_BYTES, shareSnapshotSchema } from "./shareSnapshot";

export const CODE_TASK_SHARE_BYTES = MAX_SHARE_SNAPSHOT_BYTES;
export const CODE_TASK_SHARE_TTL_DAYS = 30;
export const CODE_TASK_SHARE_IMAGE_LENGTH = 2_000_000;
export const CODE_TASK_SHARE_DIFF_LENGTH = 100_000;

export const codeTaskShareSnapshot = shareSnapshotSchema.omit({ contentKind: true, personalizationPossible: true }).extend({
  messages: z.array(shareSnapshotSchema.shape.messages.element.extend({
    images: z.array(z.string().max(CODE_TASK_SHARE_IMAGE_LENGTH)
      .regex(/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/)).max(8).optional(),
  })).min(1).max(500),
  diffs: z.array(z.string().min(1).max(CODE_TASK_SHARE_DIFF_LENGTH)).max(30),
}).strict();

export type CodeTaskShareSnapshot = z.infer<typeof codeTaskShareSnapshot>;
const taskKey = z.string().regex(/^[a-f0-9]{64}$/);
const linkToken = z.string().regex(/^[A-Za-z0-9_-]{32}$/);
export const codeTaskShareManagement = z.discriminatedUnion("action", [
  z.object({ action: z.literal("list") }).strict(),
  z.object({ action: z.literal("revokeLink"), token: linkToken }).strict(),
]);
export const codeTaskShareInput = z.discriminatedUnion("action", [
  ...codeTaskShareManagement.options,
  z.object({ action: z.literal("status"), taskKey }).strict(),
  z.object({ action: z.literal("publish"), taskKey, snapshot: codeTaskShareSnapshot }).strict(),
  z.object({ action: z.literal("revoke"), taskKey }).strict(),
]);
export const codeTaskShareLink = z.object({
  token: linkToken, url: z.url(), expiresAt: z.string().datetime(), title: z.string().min(1).max(500),
});
export const codeTaskShareReply = z.object({
  url: z.url().nullable(), expiresAt: z.string().datetime().nullable(), shares: z.array(codeTaskShareLink).max(1000).optional(),
});
