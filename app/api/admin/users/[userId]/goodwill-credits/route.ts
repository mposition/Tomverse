export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { z } from "zod";
import { authOptions } from "@/lib/auth";
import {
  adminApprovalErrorResponse,
  runWithAdminApproval,
} from "@/lib/adminApproval";
import { hasAdminPermission, isAdminSession } from "@/lib/adminAuth";
import {
  apiSecurityResponse,
  consumeApiRateLimit,
  readLimitedJson,
} from "@/lib/apiSecurity";
import { GOODWILL_CREDITS_GRANTED_TEMPLATE } from "@/lib/emailTemplateDefinitions";
import {
  findGoodwillReplay,
  GoodwillGrantError,
  grantGoodwillCredits,
  listGoodwillGrants,
  type GoodwillGrantInput,
} from "@/lib/goodwillCreditGrant";
import {
  GOODWILL_MAX_CREDITS_PER_GRANT,
  GOODWILL_REASON_CODES,
  goodwillApprovalThresholdCredits,
} from "@/lib/goodwillCreditGrantCore";
import { enqueueStandardEmail } from "@/lib/standardEmailLane";

type RouteContext = {
  params: Promise<{ userId: string }>;
};

const grantSchema = z
  .object({
    credits: z.number().int().min(1).max(GOODWILL_MAX_CREDITS_PER_GRANT),
    reasonCode: z.enum(GOODWILL_REASON_CODES),
    reason: z.string().trim().min(5).max(500),
    incidentKey: z.string().trim().min(1).max(120).nullable().optional(),
    idempotencyKey: z.string().uuid(),
    acknowledgeDuplicateOf: z.string().trim().min(1).max(64).nullable().optional(),
    confirmText: z.literal("GRANT CREDITS"),
  })
  .strict();

/** Reading grants needs an administrator, like the user detail it sits in. */
const authorize = async (permission: "billing:write" | null) => {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id || !isAdminSession(session)) {
    return { response: NextResponse.json({ error: "Not found." }, { status: 404 }) };
  }
  if (permission && !hasAdminPermission(session, permission)) {
    return { response: NextResponse.json({ error: "Forbidden." }, { status: 403 }) };
  }
  return { session };
};

export async function GET(_req: Request, context: RouteContext) {
  const auth = await authorize(null);
  if (!auth.session) return auth.response;
  const { userId } = await context.params;
  return NextResponse.json({ grants: await listGoodwillGrants(userId) });
}

export async function POST(req: Request, context: RouteContext) {
  try {
    const auth = await authorize("billing:write");
    if (!auth.session) return auth.response;
    const session = auth.session;

    await consumeApiRateLimit(req, session.user.id, "admin-goodwill-credits", {
      minute: 6,
      day: 60,
    });

    const { userId } = await context.params;
    const body = await readLimitedJson(req, 4 * 1024, grantSchema);
    const input: GoodwillGrantInput = {
      userId,
      credits: body.credits,
      reasonCode: body.reasonCode,
      reason: body.reason,
      incidentKey: body.incidentKey || null,
      idempotencyKey: body.idempotencyKey,
      acknowledgeDuplicateOf: body.acknowledgeDuplicateOf || null,
    };

    const replay = await findGoodwillReplay(input);
    const result =
      replay ??
      (input.credits >=
      goodwillApprovalThresholdCredits(process.env.GOODWILL_CREDIT_APPROVAL_THRESHOLD)
        ? await runWithAdminApproval(
            {
              session,
              request: req,
              action: "goodwill.credits_grant",
              targetType: "User",
              targetId: userId,
              payload: { ...input },
              reason: input.reason,
            },
            (approval) =>
              grantGoodwillCredits({ session, request: req, input, approval })
          )
        : await grantGoodwillCredits({ session, request: req, input }));

    // Queued after the grant commits. A grant without its notice is a
    // smaller fault than a notice for a grant that rolled back.
    if (!result.replayed && result.recipient) {
      await enqueueStandardEmail({
        templateKey: GOODWILL_CREDITS_GRANTED_TEMPLATE,
        emailAddress: result.recipient.email,
        userId,
        language: result.recipient.language,
        payload: {
          credits: result.grant.credits,
          reasonCode: result.grant.reasonCode,
          expiresAt: result.grant.expiresAt,
        },
        referenceType: "CreditLedgerEntry",
        referenceId: result.grant.id,
      }).catch((emailError) => {
        console.error("Goodwill credits email enqueue failed:", emailError);
      });
    }

    return NextResponse.json({
      success: true,
      replayed: result.replayed,
      grant: result.grant,
      grants: await listGoodwillGrants(userId),
    });
  } catch (error) {
    if (error instanceof GoodwillGrantError) {
      return NextResponse.json(
        {
          error: error.message,
          code: error.code,
          ...(error.existingGrant ? { existingGrant: error.existingGrant } : {}),
        },
        { status: error.status }
      );
    }
    const approvalResponse = adminApprovalErrorResponse(error);
    if (approvalResponse) return approvalResponse;
    const securityResponse = apiSecurityResponse(error);
    if (securityResponse) return securityResponse;
    console.error("Admin goodwill credit grant failed:", error);
    return NextResponse.json(
      { error: "Failed to grant credits." },
      { status: 500 }
    );
  }
}
