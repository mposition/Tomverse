import "server-only";

import type { Session } from "next-auth";
import { prisma } from "@/lib/prisma";
import { takeAuditChainLock, writeAdminAuditLog } from "@/lib/adminAudit";
import { auditSettingChange, REDACTED_SETTING } from "@/lib/adminSettingChanges";
import { isE2EDatabaseDisabled } from "@/lib/e2eTestMode";
import { getRuntimeModels } from "@/lib/modelRegistry";
import { isAiProvider } from "@/lib/modelRegistryShared";
import {
  parseReviewProviderDefaults, REVIEW_DEFAULT_PROVIDERS,
  REVIEW_DEFAULT_PROVIDERS_KEY, reviewProviderOptions,
} from "@/lib/reviewProviderPreferencesCore";

function parseStoredReviewProviders(value: string) {
  try { return parseReviewProviderDefaults(JSON.parse(value)); }
  catch { return null; }
}

export async function getPlatformReviewProviderDefaults(): Promise<string[]> {
  if (isE2EDatabaseDisabled()) return [...REVIEW_DEFAULT_PROVIDERS];
  const row = await prisma.appSetting.findUnique({
    where: { key: REVIEW_DEFAULT_PROVIDERS_KEY }, select: { value: true },
  });
  return (row && parseStoredReviewProviders(row.value)) ?? [...REVIEW_DEFAULT_PROVIDERS];
}

export async function getAdminReviewProviderDefaults() {
  const [providers, models] = await Promise.all([getPlatformReviewProviderDefaults(), getRuntimeModels()]);
  return { reviewEasyDefaultProviders: providers, reviewEasyProviderOptions: reviewProviderOptions(models, "Max") };
}

/** The owning route supplies its existing ops:write and recent-auth admission. */
export async function updatePlatformReviewProviderDefaults(providers: string[], session: Session, request: Request) {
  await prisma.$transaction(async tx => {
    await takeAuditChainLock(tx);
    const row = await tx.appSetting.findUnique({ where: { key: REVIEW_DEFAULT_PROVIDERS_KEY }, select: { value: true } });
    const prior = row ? parseStoredReviewProviders(row.value) : null;
    const before = !row ? null : prior?.every(isAiProvider) ? prior : REDACTED_SETTING;
    const change = auditSettingChange<string[] | typeof REDACTED_SETTING>(before, providers);
    const value = JSON.stringify(providers);
    await tx.appSetting.upsert({
      where: { key: REVIEW_DEFAULT_PROVIDERS_KEY },
      create: { key: REVIEW_DEFAULT_PROVIDERS_KEY, value }, update: { value },
    });
    await writeAdminAuditLog({
      session, request, tx, action: "app_settings.review_defaults.update_completed",
      targetType: "AppSettings", targetId: REVIEW_DEFAULT_PROVIDERS_KEY,
      summary: "Updated the default providers for new Easy Reviews.",
      metadata: { providers, fields: ["reviewEasyDefaultProviders"], changes: change ? { reviewEasyDefaultProviders: change } : {} },
    });
  });
}
