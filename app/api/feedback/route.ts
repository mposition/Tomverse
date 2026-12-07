import { resolveDeploymentEnvironment } from "@/lib/deploymentEnvironment";
import { imageFailureRecovery } from "@/lib/imageGenerationStateCore";
import { readImageActionSource } from "@/lib/imageActionSource";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { z } from "zod";
import { CHAT_MAX_ATTACHMENTS_PER_MESSAGE } from "@/lib/chatAttachmentLimits";
import { resolveChatRouteSession } from "@/lib/chatRouteSession";
import { chatErrorResponse } from "@/lib/chatSecurity";
import { getAnonymousClientKey } from "@/lib/clientIp";
import { prisma } from "@/lib/prisma";
import { resolveFeedbackMessageId } from "@/lib/feedbackMessageAttribution";
import {
  apiSecurityResponse,
  consumeApiRateLimit,
  readLimitedJson,
} from "@/lib/apiSecurity";
import { ensureGuestVerified } from "@/lib/turnstile";
import { FEEDBACK_ANSWER_SIGNALS, feedbackReferenceFromId } from "@/lib/feedbackPolicy";
import {
  initialFeedbackLifecycleEvents,
  initialFeedbackStatus,
} from "@/lib/feedbackTraceAutoReview";
import { isLanguage } from "@/lib/language";
import {
  NOTIFICATION_KIND,
  deliverNotificationNow,
  enqueueNotificationDelivery,
} from "@/lib/notificationDeliveries";
import { NOTIFICATION_DELIVERY_STATUS } from "@/lib/notificationRetryCore";
import {
  ERROR_CLASSIFICATION_SOURCE,
  EVIDENCE_AVAILABILITY,
  TOKEN_VERIFICATION_STATUS,
  TRACE_PROVENANCE,
  traceEvidenceRecordability,
  type TraceProvenance,
} from "@/lib/errorReportContract";
import {
  isErrorReportSigningConfigured,
  verifyErrorReportToken,
} from "@/lib/errorReportToken";
import { isAutoFixShadowModeEnabled } from "@/lib/feedbackAutoFixCore";

const feedbackSchema = z
  .object({
    type: z.enum(["bug", "feature", "billing", "support", "other"]),
    email: z.string().trim().email().max(254).optional(),
    message: z.string().trim().min(5).max(2_000),
    messageId: z.string().trim().min(1).max(64).optional(),
    imageGenerationId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/).optional(),
    answerSignal: z.enum(FEEDBACK_ANSWER_SIGNALS).optional(),
    traceId: z.string().trim().max(120).optional(),
    /**
     * Server-issued proof that the trace above belongs to a real server
     * error. Verified and discarded in this request -- never stored, never
     * logged. Its absence only affects the report's verification status,
     * never whether the report is accepted.
     */
    errorReportToken: z.string().trim().max(2_048).optional(),
    /** The client's own unauthenticated claims about the error context. */
    traceProvenance: z.string().trim().max(40).optional(),
    clientErrorCode: z.string().trim().max(80).optional(),
    modelId: z.string().trim().max(120).optional(),
    plan: z.string().trim().max(40).optional(),
    hasAttachments: z.boolean().optional(),
    attachmentCount: z.number().int().min(0).max(CHAT_MAX_ATTACHMENTS_PER_MESSAGE).optional(),
    path: z.string().trim().max(300).optional(),
    userAgent: z.string().trim().max(500).optional(),
    turnstileToken: z.string().trim().min(1).max(2_048).optional(),
    /**
     * Per-report opt-in to lifecycle status emails. Transactional consent for
     * this submission only -- never a account-wide marketing preference.
     */
    emailUpdates: z.boolean().optional(),
    /** The submitter's UI language; validated against lib/language.ts. */
    language: z.string().trim().max(10).optional(),
  })
  .strict();

/**
 * How the guest check was satisfied, for the operational log. Never the token
 * itself, and never the grant cookie -- only which of the three paths was
 * taken.
 */
type TurnstileOutcome =
  /** Signed-in caller: no challenge is required at all. */
  | "not_required"
  /** A recent pass was still valid, so no challenge was run. */
  | "existing_grant"
  /** A fresh token was verified and a new grant issued. */
  | "verified";

const KNOWN_PROVENANCE = new Set<string>(Object.values(TRACE_PROVENANCE));

/**
 * Resolves how much of the reporter's trace claim the server can vouch for.
 * Verification, classification source and evidence availability are three
 * independent observations (docs/policy/trace-feedback-automation.md); a
 * failed verification never blocks the submission itself.
 */
const resolveTraceReport = async (body: {
  traceId?: string;
  errorReportToken?: string;
  traceProvenance?: string;
  clientErrorCode?: string;
}) => {
  const claimedProvenance: TraceProvenance =
    body.traceProvenance && KNOWN_PROVENANCE.has(body.traceProvenance)
      ? (body.traceProvenance as TraceProvenance)
      : TRACE_PROVENANCE.unknown;
  const base = {
    verification: null as string | null,
    traceProvenance: body.traceId ? (claimedProvenance as string) : null,
    errorClassificationSource: body.clientErrorCode
      ? (ERROR_CLASSIFICATION_SOURCE.client as string)
      : null,
    clientErrorCode: body.clientErrorCode || null,
    evidenceAvailability: null as string | null,
    traceEvidenceId: null as string | null,
    /** Authenticated facts from the verified token payload; null otherwise. */
    occurrenceId: null as string | null,
    serverErrorCode: null as string | null,
    sourceRelease: null as string | null,
  };
  if (!body.traceId) return base;
  if (!body.errorReportToken || !isErrorReportSigningConfigured()) {
    return { ...base, verification: TOKEN_VERIFICATION_STATUS.missingToken };
  }

  const outcome = verifyErrorReportToken(body.errorReportToken);
  if (outcome.status !== TOKEN_VERIFICATION_STATUS.verified) {
    return { ...base, verification: outcome.status };
  }
  if (outcome.payload.traceId !== body.traceId) {
    return {
      ...base,
      verification: TOKEN_VERIFICATION_STATUS.payloadMismatch,
    };
  }

  // Verified: the trace and the server-classified code inside the payload
  // are authenticated facts. Evidence is a separate observation -- the link
  // is exact (by the occurrence identity the token carries) or not made at
  // all; the newest row for a trace string is never guessed at.
  const verified = {
    ...base,
    verification: TOKEN_VERIFICATION_STATUS.verified as string,
    traceProvenance: TRACE_PROVENANCE.serverGenerated as string,
    errorClassificationSource: outcome.payload.errorCode
      ? (ERROR_CLASSIFICATION_SOURCE.server as string)
      : base.errorClassificationSource,
    occurrenceId: outcome.payload.occurrenceId ?? null,
    serverErrorCode: outcome.payload.errorCode ?? null,
    sourceRelease: outcome.payload.release ?? null,
  };
  if (!outcome.payload.occurrenceId) {
    // No occurrence identity: either the issuing policy chose not to record
    // a row for this class (limit-style errors keep their existing limit
    // decision records), or the write budget was exhausted at issuance.
    const recordability = traceEvidenceRecordability(
      outcome.payload.errorCode || "",
      0
    );
    return {
      ...verified,
      evidenceAvailability: recordability.record
        ? EVIDENCE_AVAILABILITY.notYetAvailable
        : recordability.availability,
    };
  }
  const evidence = await prisma.traceErrorEvidence.findUnique({
    where: { occurrenceId: outcome.payload.occurrenceId },
    select: { id: true },
  });
  return evidence
    ? {
        ...verified,
        evidenceAvailability: EVIDENCE_AVAILABILITY.recorded,
        traceEvidenceId: evidence.id,
      }
    : {
        ...verified,
        evidenceAvailability: EVIDENCE_AVAILABILITY.notYetAvailable,
      };
};

export async function POST(req: Request) {
  try {
    // The web sends its cookie session; the mobile app sends its bearer, which
    // resolveChatRouteSession verifies against the native parity allowlist
    // (lib/nativeBearerGate.ts). Without either, the caller is a guest and
    // passes the Turnstile check below.
    const routeAuth = await resolveChatRouteSession(req);
    if (routeAuth.response) return routeAuth.response;
    const session = routeAuth.session;
    // Per-caller, not a single shared "guest" bucket: one anonymous client must
    // not be able to exhaust the daily allowance for every other visitor.
    const subject = session?.user?.id || `guest:${getAnonymousClientKey(req)}`;
    await consumeApiRateLimit(req, subject, "feedback-submit", {
      minute: 5,
      day: 30,
    });
    const body = await readLimitedJson(req, 8 * 1024, feedbackSchema);
    let turnstileGrantCookie: string | undefined;
    let turnstileOutcome: TurnstileOutcome = "not_required";
    if (!session?.user?.id) {
      turnstileGrantCookie = await ensureGuestVerified(
        req,
        body.turnstileToken,
        "support_request"
      );
      // A returned cookie means a fresh token was verified; nothing back means
      // an existing grant already covered this caller.
      turnstileOutcome = turnstileGrantCookie ? "verified" : "existing_grant";
    }
    // The server-verified account address always wins: a signed-in caller's
    // client-sent email must never override it, or a compromised client could
    // point another account's receipts at an arbitrary inbox.
    const email = session?.user?.email || body.email || null;
    const emailUpdatesConsent = Boolean(body.emailUpdates) && Boolean(email);
    if (!session?.user?.id && emailUpdatesConsent && body.email) {
      // A guest asking us to mail an address they typed is the one place this
      // endpoint fans out to an arbitrary recipient, so the address itself gets
      // its own budget on top of the per-caller one above (same pattern as
      // lib/emailLogin.ts). Checked only after Turnstile passed, so a token-less
      // bot cannot burn a victim address's budget and lock them out of receipts.
      await consumeApiRateLimit(
        req,
        `feedback-recipient:${body.email.toLowerCase()}`,
        "feedback-recipient",
        { minute: 2, day: 5 }
      );
    }
    // The submitter's language, captured once so every later lifecycle email
    // renders in the language the report was made in. For accounts it comes
    // from the server-side setting, never from the client payload.
    let language = "en";
    if (session?.user?.id) {
      const settings = await prisma.userSettings.findUnique({
        where: { userId: session.user.id },
        select: { language: true },
      });
      if (isLanguage(settings?.language)) language = settings.language;
    } else if (isLanguage(body.language)) {
      language = body.language;
    }
    // The report and every promise attached to it commit together: the
    // operator notification, the received lifecycle event, and (when consented)
    // the submitter's receipt email. Enqueuing after the write would leave a
    // window where a crash loses a notification with no record one was owed.
    // Verified (or not) before the write so the outcome commits atomically
    // with the report. The raw token is read here once and never persisted;
    // a verification failure of any kind still stores the feedback.
    const image = body.imageGenerationId && body.type === "bug" && session?.user?.id
      ? await readImageActionSource(req, session.user.id, body.imageGenerationId)
      : null;
    if (body.imageGenerationId && (!image || image.status !== "failed")) {
      return NextResponse.json({ error: "Image failure not found.", code: "NOT_FOUND" }, { status: 404 });
    }
    const imageTraceId = image ? `image:${image.id}` : null;
    const traceReport = await resolveTraceReport(image ? {} : body);
    // A report backed by a server-verified trace arrives already in review:
    // there is a recorded server failure to look at, and the operator mail
    // below says so (lib/feedbackTraceAutoReview.ts).
    const autoReviewInput = {
      verification: traceReport.verification,
      traceId: body.traceId,
    };
    const { feedback, delivery, userDelivery } = await prisma.$transaction(async (tx) => {
      const messageId = await resolveFeedbackMessageId(tx, session?.user?.id ?? null, body.messageId);
      const imageEvidence = image && imageTraceId ? await tx.traceErrorEvidence.upsert({
        where: { occurrenceId: imageTraceId },
        update: {},
        create: {
          occurrenceId: imageTraceId,
          traceId: imageTraceId,
          routeClass: "image_generation",
          environment: resolveDeploymentEnvironment(),
          traceProvenance: TRACE_PROVENANCE.serverGenerated,
          phase: image.failurePhase,
          errorCode: image.publicErrorCode,
          provider: image.provider,
          modelId: image.modelId,
          retryable: imageFailureRecovery(image.failurePhase, image.attemptNumber).retry,
          occurredAt: image.failedAt ?? image.createdAt,
        },
        select: { id: true },
      }) : null;
      const feedback = await tx.feedback.create({
        data: {
          status: initialFeedbackStatus(autoReviewInput),
          userId: session?.user?.id || null,
          messageId,
          answerSignal: messageId ? body.answerSignal ?? null : null,
          email,
          type: body.type,
          message: body.message,
          traceId: imageTraceId ?? (body.traceId || null),
          modelId: image?.modelId ?? (body.modelId || null),
          plan: body.plan || null,
          hasAttachments: Boolean(body.hasAttachments),
          attachmentCount: body.attachmentCount || 0,
          path: body.path || null,
          userAgent: body.userAgent || null,
          language,
          emailUpdatesConsent,
          errorReportVerification: traceReport.verification,
          traceProvenance: imageEvidence ? TRACE_PROVENANCE.serverGenerated : traceReport.traceProvenance,
          errorClassificationSource: imageEvidence ? ERROR_CLASSIFICATION_SOURCE.server : traceReport.errorClassificationSource,
          clientErrorCode: traceReport.clientErrorCode,
          evidenceAvailability: imageEvidence ? EVIDENCE_AVAILABILITY.recorded : traceReport.evidenceAvailability,
          traceEvidenceId: imageEvidence?.id ?? traceReport.traceEvidenceId,
        },
      });
      // Phase 2 shadow mode: a verified bug report queues a diagnosis-only
      // case in the same transaction. Fail-closed behind the env flag; the
      // case never modifies code and never blocks the submission -- the
      // worker on the maintenance cadence does the rest.
      if (
        isAutoFixShadowModeEnabled() &&
        body.type === "bug" &&
        traceReport.verification === TOKEN_VERIFICATION_STATUS.verified &&
        body.traceId
      ) {
        await tx.feedbackAutoFixCase.create({
          data: {
            feedbackId: feedback.id,
            traceId: body.traceId,
            occurrenceId: traceReport.occurrenceId,
            sourceRelease: traceReport.sourceRelease,
            fingerprint: [
              traceReport.serverErrorCode || "unclassified",
              traceReport.sourceRelease || "unknown-release",
            ].join("|"),
          },
        });
      }
      // The immutable snapshot the receipt email renders from -- and the
      // record that each stage was announced at most once. An auto-reviewed
      // report also records its reviewing stage, with no actor, but queues no
      // second submitter email: the receipt going out in the same second is
      // the only mail that moment warrants.
      for (const event of initialFeedbackLifecycleEvents(autoReviewInput)) {
        await tx.feedbackLifecycleEvent.create({
          data: { feedbackId: feedback.id, ...event },
        });
      }
      const delivery = await enqueueNotificationDelivery(tx, {
        kind: NOTIFICATION_KIND.supportFeedback,
        referenceId: feedback.id,
      });
      const userDelivery = emailUpdatesConsent
        ? await enqueueNotificationDelivery(tx, {
            kind: NOTIFICATION_KIND.feedbackUserReceived,
            referenceId: feedback.id,
          })
        : null;
      return { feedback, delivery, userDelivery };
    });

    // From here on the submission is stored. Nothing below may turn this into
    // a failure for the user: a notification that cannot be delivered is an
    // operations problem, not a rejected report. The first attempts happen
    // inline so the common case still notifies immediately; anything else is
    // left to the retry queue, which drains on the maintenance cron.
    const supportOutcome = await deliverNotificationNow({
      deliveryId: delivery.id,
      kind: NOTIFICATION_KIND.supportFeedback,
      referenceId: feedback.id,
    });
    if (!supportOutcome.delivered) {
      console.warn(
        JSON.stringify({
          event: "support_notification_failed",
          feedbackId: feedback.id,
          deliveryId: delivery.id,
          // The delivery outcome's *class*, not a provider message: that
          // body echoes the request, which here is the reporter's words.
          reason: supportOutcome.errorKind,
          queued: supportOutcome.status === NOTIFICATION_DELIVERY_STATUS.pending,
        })
      );
    }
    let userReceiptDelivered = false;
    if (userDelivery) {
      const receiptOutcome = await deliverNotificationNow({
        deliveryId: userDelivery.id,
        kind: NOTIFICATION_KIND.feedbackUserReceived,
        referenceId: feedback.id,
      });
      userReceiptDelivered = receiptOutcome.delivered;
      if (!receiptOutcome.delivered) {
        console.warn(
          JSON.stringify({
            event: "feedback_user_receipt_failed",
            feedbackId: feedback.id,
            deliveryId: userDelivery.id,
            reason: receiptOutcome.errorKind,
            queued:
              receiptOutcome.status === NOTIFICATION_DELIVERY_STATUS.pending,
          })
        );
      }
    }

    // The operational record of one submission. Deliberately made of
    // presence flags and classifications only: no message body, no trace ID
    // value, no email address, no Turnstile token, no cookie, no user agent.
    console.info(
      JSON.stringify({
        event: "user_feedback",
        feedbackId: feedback.id,
        subject: session?.user?.id ? "user" : "guest",
        userId: session?.user?.id || null,
        type: body.type,
        status: 200,
        turnstile: turnstileOutcome,
        notificationDelivered: supportOutcome.delivered,
        notificationDeliveryId: delivery.id,
        emailUpdatesConsent,
        userReceiptDeliveryId: userDelivery?.id || null,
        userReceiptDelivered,
        language,
        hasTraceId: Boolean(body.traceId),
        // Classifications only -- never the trace value or the token itself.
        errorReportVerification: traceReport.verification,
        traceProvenance: traceReport.traceProvenance,
        errorClassificationSource: traceReport.errorClassificationSource,
        evidenceAvailability: traceReport.evidenceAvailability,
        hasEvidenceLink: Boolean(traceReport.traceEvidenceId),
        hasModelId: Boolean(body.modelId),
        hasAttachments: Boolean(body.hasAttachments),
        attachmentCount: body.attachmentCount || 0,
        at: new Date().toISOString(),
      })
    );
    const response = NextResponse.json({
      success: true,
      // Returned so the submitter can be told, in concrete terms, that the
      // report was stored -- and can quote something back to support.
      feedbackId: feedback.id,
      reference: feedbackReferenceFromId(feedback.id),
      // Whether lifecycle status emails are on for this report, so the UI can
      // say a receipt is on its way -- never whether the send succeeded, which
      // is the queue's business, not the submitter's problem.
      emailUpdatesEnabled: emailUpdatesConsent,
    });
    if (turnstileGrantCookie) {
      response.headers.append("Set-Cookie", turnstileGrantCookie);
    }
    return response;
  } catch (error) {
    const securityResponse = apiSecurityResponse(error);
    if (securityResponse) return securityResponse;
    const chatSecurityResponse = chatErrorResponse(error);
    if (chatSecurityResponse) return chatSecurityResponse;
    // Name and code only: a database error message can carry the parameters it
    // was called with, which here would be the feedback body itself.
    console.error(
      JSON.stringify({
        event: "user_feedback_failed",
        status: 500,
        reason: error instanceof Error ? error.name : "unknown",
        code:
          error && typeof error === "object" && "code" in error
            ? String((error as { code: unknown }).code).slice(0, 40)
            : null,
        at: new Date().toISOString(),
      })
    );
    return NextResponse.json(
      { error: "Failed to submit feedback.", code: "FEEDBACK_SUBMIT_FAILED" },
      { status: 500 }
    );
  }
}
