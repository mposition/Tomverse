export const dynamic = "force-dynamic";

/**
 * The executor budget `after()` gets, as for POST /api/images/generations:
 * `IMAGE_EXECUTOR_MAX_DURATION_SECONDS`, kept in step by
 * `npm run check:image-executor-budget`.
 */
export const maxDuration = 968;

import { after, NextResponse } from "next/server";
import { z } from "zod";
import {
  apiSecurityResponse,
  consumeApiRateLimit,
  readLimitedJson,
} from "@/lib/apiSecurity";
import { resolveChatRouteSession } from "@/lib/chatRouteSession";
import { chatErrorResponse } from "@/lib/chatSecurity";
import { startChatImageTurn } from "@/lib/chatImageTurn";
import { readChatImageTurnAnswer } from "@/lib/chatImageTurnRead";
import { processImageGenerationGroup } from "@/lib/imageGenerationService";
import {
  IMAGE_ROUTING_DECISION_ID_PATTERN,
  linkImageRoutingDecision,
  logImageRoutingDecisionTurnFailed,
} from "@/lib/imageRoutingDecisions";

// POST /api/conversations/[conversationId]/image-turn -- answers a saved
// Tomverse Chat question with an image in the same conversation, instead of
// a text answer from /api/chat. The image is reserved and charged through
// requestImageGeneration exactly as the image workspace's is; the response
// names the group the transcript card polls (GET /api/images/groups/[id]).

const imageTurnSchema = z
  .object({
    sourceUserMessageId: z.string().trim().min(1).max(100),
    assistantMessageId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
    modelId: z.string().trim().min(1).max(120),
    imageModelIds: z.array(z.string().trim().min(1).max(120)).max(8),
    imageGroupModelIds: z.array(z.string().trim().min(1).max(120)).min(1).max(8).optional(),
    // Each Review panel's chat model, in imageGroupModelIds order: the
    // request that reserves the group writes every panel's answer with it.
    imageGroupPanelModelIds: z.array(z.string().trim().min(1).max(120)).min(1).max(8).optional(),
    preset: z.enum(["draft", "standard", "final"]).nullable(),
    // A follow-up's prompt, rewritten by the image-intent call from the
    // previous image ("make it bluer"). The user's own text either way --
    // the image workspace takes any prompt they type -- so nothing is
    // widened by accepting it here.
    prompt: z.string().trim().min(1).max(4_000).optional(),
    // Edit the photo attached to the saved question. Only a flag: the server
    // finds the photo from the question itself.
    edit: z.boolean().optional(),
    // The routing decision this turn answers (content-free); linked to the
    // group only when it is this person's own image decision.
    routingDecisionId: z.string().regex(IMAGE_ROUTING_DECISION_ID_PATTERN).optional(),
  })
  .strict();

type Params = { params: Promise<{ conversationId: string }> };

const ANSWER_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

/**
 * GET /api/conversations/[conversationId]/image-turn?assistantMessageId=...
 * -- the saved image answer, read only. A Review panel whose own POST the
 * image allowance refused (429) reads here the answer the panel that reserved
 * the group wrote for it, so its paid image is shown without a second send.
 * Nothing is reserved, started or exempted: it takes the transcript read's
 * allowance and the same owner and unlock checks.
 */
export async function GET(req: Request, { params }: Params) {
  try {
    const authentication = await resolveChatRouteSession(req);
    if (authentication.response) return authentication.response;
    const session = authentication.session;
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }
    const userId = session.user.id;
    await consumeApiRateLimit(req, userId, "conversation-detail", {
      minute: 300,
      day: 20_000,
    });
    const assistantMessageId = new URL(req.url).searchParams.get("assistantMessageId") ?? "";
    if (!ANSWER_ID_PATTERN.test(assistantMessageId)) {
      return NextResponse.json({ error: "Invalid answer id.", code: "INVALID_REQUEST" }, { status: 400 });
    }
    const { conversationId } = await params;
    const answer = await readChatImageTurnAnswer({ userId, conversationId, assistantMessageId, request: req });
    if (answer === "locked") {
      return NextResponse.json({ error: "Unlock this conversation first.", code: "CONVERSATION_LOCKED" }, { status: 403 });
    }
    if (!answer) {
      return NextResponse.json({ error: "The image answer was not found.", code: "IMAGE_ANSWER_NOT_FOUND" }, { status: 404 });
    }
    const response = NextResponse.json(answer);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    const securityResponse = apiSecurityResponse(error);
    if (securityResponse) return securityResponse;
    console.error("Chat image answer read failed:", error);
    return NextResponse.json({ error: "Failed to read the image answer." }, { status: 500 });
  }
}

export async function POST(req: Request, { params }: Params) {
  let routingDecisionId: string | undefined;
  try {
    const authentication = await resolveChatRouteSession(req);
    if (authentication.response) return authentication.response;
    const session = authentication.session;
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }
    const userId = session.user.id;
    // The same allowance as the image workspace's own submit.
    await consumeApiRateLimit(req, userId, "image-generation", {
      minute: 6,
      day: 500,
    });
    // Room for a follow-up prompt of 4,000 characters in any script.
    const body = await readLimitedJson(req, 16 * 1024, imageTurnSchema);
    const { conversationId } = await params;
    routingDecisionId = body.routingDecisionId;

    const turn = await startChatImageTurn({
      userId,
      conversationId,
      sourceUserMessageId: body.sourceUserMessageId,
      assistantMessageId: body.assistantMessageId,
      modelId: body.modelId,
      imageModelIds: body.imageModelIds,
      ...(body.imageGroupModelIds ? { imageGroupModelIds: body.imageGroupModelIds } : {}),
      ...(body.imageGroupPanelModelIds ? { imageGroupPanelModelIds: body.imageGroupPanelModelIds } : {}),
      preset: body.preset,
      prompt: body.prompt,
      ...(body.edit ? { edit: true } : {}),
      request: req,
    });

    if (body.routingDecisionId) {
      await linkImageRoutingDecision({ decisionId: body.routingDecisionId, userId, groupId: turn.groupId });
    }

    // Post-response execution, as in POST /api/images/generations: a process
    // death here is the stale case the reconciliation sweep refunds.
    if (turn.pendingGenerationIds.length > 0) {
      after(() =>
        processImageGenerationGroup(turn.pendingGenerationIds).catch((error) =>
          console.error("Chat image turn processing failed:", error)
        )
      );
    }

    return NextResponse.json(
      {
        content: turn.content,
        imageTurn: { groupId: turn.groupId, modelIds: turn.imageModelIds },
      },
      { status: 202 }
    );
  } catch (error) {
    // The decision stays unlinked; say why, so the routing report's linkage
    // gap reads as refusals rather than lost writes.
    if (routingDecisionId) logImageRoutingDecisionTurnFailed({ decisionId: routingDecisionId, error });
    const chatResponse = chatErrorResponse(error);
    if (chatResponse) return chatResponse;
    const securityResponse = apiSecurityResponse(error);
    if (securityResponse) return securityResponse;
    console.error("Chat image turn failed:", error);
    return NextResponse.json({ error: "Failed to start the image." }, { status: 500 });
  }
}
