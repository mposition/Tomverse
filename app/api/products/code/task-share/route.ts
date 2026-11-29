import { apiSecurityResponse, consumeApiRateLimit, readLimitedJson } from "@/lib/apiSecurity";
import { getOperationalFeatureFlags } from "@/lib/appSettings";
import { featureNotIncludedResponse, getUserBillingPlan } from "@/lib/billingEntitlements";
import { resolveChatRouteSession } from "@/lib/chatRouteSession";
import { CODE_TASK_SHARE_BYTES, CODE_TASK_SHARE_TTL_DAYS, codeTaskShareInput } from "@/lib/codeTaskShareContract";
import { DESKTOP_APP_ORIGIN, desktopCodeTaskShareEnabled } from "@/lib/nativeBearerGate";
import { prisma } from "@/lib/prisma";
import { getPublicAppOrigin } from "@/lib/publicUrl";
import { logSecurityAuditEvent } from "@/lib/securityAudit";
import { createShareToken } from "@/lib/shareTokens";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
const noLink = () => Response.json({ url: null, expiresAt: null }, { headers });
const linkFields = { token: true, expiresAt: true } as const;

export async function POST(request: Request) {
  if (!desktopCodeTaskShareEnabled() || request.headers.get("origin") !== DESKTOP_APP_ORIGIN) {
    return Response.json({ error: "Not found." }, { status: 404, headers });
  }
  const authentication = await resolveChatRouteSession(request);
  if (authentication.response) return authentication.response;
  const userId = authentication.session?.user?.id;
  if (!userId) return Response.json({ error: "Authentication required." }, { status: 401, headers });

  try {
    await consumeApiRateLimit(request, userId, "code-task-share", { minute: 30, day: 200 });
    const input = await readLimitedJson(request, CODE_TASK_SHARE_BYTES, codeTaskShareInput);
    const ownerTask = { userId, taskKey: input.taskKey };
    const now = new Date();
    if (input.action === "revoke") {
      await prisma.codeTaskShare.deleteMany({ where: ownerTask });
      logSecurityAuditEvent("code_task.share.revoke", { userId, request, outcome: "success" });
      return noLink();
    }

    let row = await prisma.codeTaskShare.findUnique({ where: { userId_taskKey: ownerTask }, select: linkFields });
    if (input.action === "publish" && (!row || row.expiresAt <= now)) {
      if (!(await getOperationalFeatureFlags()).publicSharingEnabled) {
        return Response.json({ error: "Public sharing is unavailable." }, { status: 503, headers });
      }
      if (!(await getUserBillingPlan(userId)).allowSharing) return featureNotIncludedResponse("sharing");
      await consumeApiRateLimit(request, userId, "code-task-share-publish", { minute: 10, day: 30 });
      row = await prisma.$transaction(async (tx) => {
        await tx.codeTaskShare.deleteMany({ where: { ...ownerTask, expiresAt: { lte: now } } });
        const expiresAt = new Date(now.getTime() + CODE_TASK_SHARE_TTL_DAYS * 86_400_000);
        await tx.codeTaskShare.createMany({ skipDuplicates: true, data: {
          ...ownerTask, token: createShareToken(), expiresAt,
          snapshot: { ...input.snapshot, sharedAt: now.toISOString() },
        } });
        return tx.codeTaskShare.findUnique({ where: { userId_taskKey: ownerTask }, select: linkFields });
      });
      if (row) logSecurityAuditEvent("code_task.share.create", { userId, request, outcome: "success" });
    }

    if (!row || row.expiresAt <= now) return noLink();
    const url = new URL(`/share/${row.token}`, getPublicAppOrigin(request));
    url.searchParams.set("product", "code");
    return Response.json({ url: url.href, expiresAt: row.expiresAt.toISOString() }, { headers });
  } catch (error) {
    const security = apiSecurityResponse(error);
    if (security) return security;
    console.error("Code task sharing could not be confirmed.");
    return Response.json({ error: "The share could not be confirmed." }, { status: 503, headers });
  }
}
