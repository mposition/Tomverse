import type { Prisma } from "@prisma/client";

export const REDACTED_SETTING = { redacted: true } as const;

export const auditSettingChange = <T extends Prisma.InputJsonValue>(before: T | null, after: T) =>
  JSON.stringify(before) === JSON.stringify(after) ? undefined : { before, after };
