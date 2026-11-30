import "server-only";

import type { Prisma } from "@prisma/client";
import { auditSettingChange, REDACTED_SETTING } from "@/lib/adminSettingChanges";
import { parseGuestBrandTrio } from "@/lib/appDefaults";
import { ASSISTANT_KNOWLEDGE_FLAG_KEY, ASSISTANT_PROFILES_FLAG_KEY } from "@/lib/assistantProfileAccess";
import { ARTIFACT_SHARING_FLAG_KEY } from "@/lib/artifactShareAccess";
import { CHAT_STARTER_FLAG_KEY } from "@/lib/chatStarterAccess";
import { EXTERNAL_CONTINUATION_FLAG_KEY } from "@/lib/externalContinuationAccess";
import { EXTERNAL_IMPORT_FLAG_KEY } from "@/lib/externalImportAccess";
import { HELP_ASSISTANT_FLAG_KEY } from "@/lib/helpAssistantAccess";
import { IMAGE_GENERATION_FLAG_KEY } from "@/lib/imageGenerationAccess";
import { invalidatePublicSnapshot } from "@/lib/publicSnapshotCache";
import { SCHEDULED_TASKS_FLAG_KEY } from "@/lib/scheduledTaskAccess";
import { TEMPORARY_CHAT_FLAG_KEY } from "@/lib/temporaryChatAccess";

const FLAG_KEYS = {
  aiChatEnabled: "feature.aiChatEnabled",
  attachmentsEnabled: "feature.attachmentsEnabled",
  publicSharingEnabled: "feature.publicSharingEnabled",
  imageGenerationEnabled: IMAGE_GENERATION_FLAG_KEY,
  externalConversationImportEnabled: EXTERNAL_IMPORT_FLAG_KEY,
  externalConversationContinuationEnabled: EXTERNAL_CONTINUATION_FLAG_KEY,
  assistantProfilesEnabled: ASSISTANT_PROFILES_FLAG_KEY,
  assistantKnowledgeEnabled: ASSISTANT_KNOWLEDGE_FLAG_KEY,
  chatStarterEnabled: CHAT_STARTER_FLAG_KEY,
  helpAssistantEnabled: HELP_ASSISTANT_FLAG_KEY,
  scheduledTasksEnabled: SCHEDULED_TASKS_FLAG_KEY,
  artifactSharingEnabled: ARTIFACT_SHARING_FLAG_KEY,
  temporaryChatEnabled: TEMPORARY_CHAT_FLAG_KEY,
} as const;

const SETTINGS = {
  ...FLAG_KEYS,
  guestDefaultModelId: "guestDefaultModelId",
  guestBrandTrioModelIds: "guestBrandTrioModelIds",
} as const;

export type PlatformSettingsPatch = Partial<{
  [K in keyof typeof FLAG_KEYS]: boolean;
} & {
  guestDefaultModelId: string;
  guestBrandTrioModelIds: string[];
}>;

const settingFields = Object.keys(SETTINGS) as Array<keyof typeof SETTINGS>;
export const platformSettingsFields = (patch: PlatformSettingsPatch) =>
  settingFields.filter((field) => patch[field] !== undefined);

export async function readGuestSettingsRevision(database: Pick<Prisma.TransactionClient, "appSetting">) {
  const rows = await database.appSetting.findMany({
    where: { key: { in: [SETTINGS.guestDefaultModelId, SETTINGS.guestBrandTrioModelIds] } },
    orderBy: { key: "asc" },
    select: { key: true, value: true, updatedAt: true },
  });
  return JSON.stringify(rows.map(({ key, value, updatedAt }) => [key, value, updatedAt]));
}

const parseStoredLineup = (raw: string | undefined) => {
  if (raw === undefined) return null;
  try { return parseGuestBrandTrio(JSON.parse(raw)); }
  catch { return null; }
};

/** The caller validates the patch and takes the audit chain lock before writing. */
export async function saveAdminPlatformSettings(tx: Prisma.TransactionClient, patch: PlatformSettingsPatch) {
  const fields = platformSettingsFields(patch);
  const rows = await tx.appSetting.findMany({
    where: { key: { in: fields.map((field) => SETTINGS[field]) } },
    select: { key: true, value: true },
  });
  const stored = new Map(rows.map(({ key, value }) => [key, value]));
  const priorLead = stored.get(SETTINGS.guestDefaultModelId);
  const priorLineup = parseStoredLineup(stored.get(SETTINGS.guestBrandTrioModelIds));
  const priorModelIds = [...(priorLead ? [priorLead] : []), ...(priorLineup ?? [])];
  const known = new Set(priorModelIds.length ? (await tx.modelRegistryEntry.findMany({
    where: { id: { in: priorModelIds } }, select: { id: true },
  })).map(({ id }) => id) : []);

  const changes: Record<string, { before: Prisma.InputJsonValue | null; after: Prisma.InputJsonValue }> = {};
  for (const field of fields) {
    const key = SETTINGS[field];
    const after = patch[field]!;
    const raw = stored.get(key);
    let before: Prisma.InputJsonValue | null = null;
    if (raw !== undefined) {
      if (field === "guestDefaultModelId") before = known.has(raw) ? raw : REDACTED_SETTING;
      else if (field === "guestBrandTrioModelIds") {
        before = priorLineup?.every((id) => known.has(id)) ? priorLineup : REDACTED_SETTING;
      } else before = raw === "true" || raw === "false" ? raw === "true" : REDACTED_SETTING;
    }
    const change = auditSettingChange(before, after);
    if (change) changes[field] = change;

    const value = Array.isArray(after) ? JSON.stringify(after) : String(after);
    await tx.appSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
  }
  return changes;
}

export function invalidateAdminPlatformSettings(patch: PlatformSettingsPatch) {
  if (patch.guestDefaultModelId !== undefined || patch.guestBrandTrioModelIds !== undefined || patch.aiChatEnabled !== undefined) {
    invalidatePublicSnapshot("app-settings");
  }
  if (patch.imageGenerationEnabled !== undefined) invalidatePublicSnapshot("image-generation-flag");
  if (patch.externalConversationContinuationEnabled !== undefined) invalidatePublicSnapshot("external-continuation-flag");
}
