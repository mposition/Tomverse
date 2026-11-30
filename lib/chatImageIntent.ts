import "server-only";

import { generateText, jsonSchema, Output } from "ai";
import type { JSONSchema7 } from "@ai-sdk/provider";
import { getActiveAiModel } from "@/lib/activeAiModel";
import { reserveRouterCost, settleRouterCost } from "@/lib/autoLlmRouter";
import {
    autoLlmRouterProviderOptions,
    autoLlmRouterWorstCaseMicroUsd,
    resolveAutoLlmRouterModel,
} from "@/lib/autoLlmRouterCore";
import {
    readAutoLlmRouterImageTriage,
    readAutoLlmRouterModelId,
} from "@/lib/autoLlmRouterSettings";
import { callCostMicroUsd } from "@/lib/autoRouterOptimizerCore";
import { readActiveRouterGuidance } from "@/lib/autoLlmRouterGuidance";
import { recordImageRoutingDecision } from "@/lib/imageRoutingDecisions";
import type { ImageRoutingDecisionSource } from "@/lib/imageRoutingCore";
import {
    CHAT_IMAGE_INTENT_FOLLOW_UP_TIMEOUT_MS,
    CHAT_IMAGE_INTENT_MAX_OUTPUT_TOKENS,
    CHAT_IMAGE_INTENT_TIMEOUT_MS,
    buildChatImageIntentSystem,
    chatImageIntentOutputSchema,
    chatImageIntentPrompt,
    chatImageIntentUserMessage,
    chatImageModelCandidates,
    parseChatImageIntentOutput,
    type ChatImageDecision,
    type ChatImageIntentContext,
} from "@/lib/chatImageIntentCore";
import type { AiModel } from "@/lib/models";
import { isImageGenerationEnabledCached } from "@/lib/appSettings";
import { imageEditEnabled } from "@/lib/imageEditSource";
import { IMAGE_QUALITY_BY_PRESET, type ImagePreset } from "@/lib/imageGenerationPricing";
import { imageEditCredits } from "@/lib/imageModelRegistry";
import { planAllowsFeature } from "@/lib/billingEntitlements";
import type { BillingPlanConfig } from "@/lib/billingPlanDefaults";
import { assertUserOperationalAccess } from "@/lib/chatSecurity";
import { CHAT_IMAGE_TURN_CONTENT_PREFIX, chatImageTurnGroupKey } from "@/lib/chatImageTurnCore";
import { hasConversationUnlockGrant } from "@/lib/conversationLock";
import { readImageModelTypicalSeconds } from "@/lib/imageModelSpeed";
import { refreshImageModelCatalog } from "@/lib/modelCatalog";
import { prisma } from "@/lib/prisma";
import { getRuntimeModels } from "@/lib/modelRegistry";
import { resolveModelPricing } from "@/lib/modelPricing";

const NOT_IMAGE: ChatImageDecision = { image: false };

/**
 * The router model id when image triage is on (Admin Console › Routing: a
 * router model and the image triage switch), otherwise null. Never throws.
 */
export async function chatImageTriageModelId(): Promise<string | null> {
    const [on, modelId] = await Promise.all([
        readAutoLlmRouterImageTriage(),
        readAutoLlmRouterModelId(),
    ]);
    return on ? modelId : null;
}

/**
 * Whether a chat message asks for a new image and, if so, which image model
 * and preset it needs -- one call to the Auto router's model, which triages
 * image requests the way it triages chat ones.
 *
 * `{ image: false }` -- and the message goes to chat as before -- when image
 * triage is off or no router model is set, it is unavailable or unpriced, no image model is
 * enabled, the provider's operational budget is spent, or the call fails,
 * times out or answers malformed. Never throws: routing must not be the
 * reason a send fails.
 *
 * The call's worst case is held under the same provider day/month budget as
 * the Auto router before it leaves, and settled to the reported usage after.
 * The log line carries ids, outcome and timing only, never the message.
 */
/** How far back a follow-up may reach for "the previous image". */
const FOLLOW_UP_LOOKBACK_MESSAGES = 6;

/**
 * The prompt that made the latest image in this conversation, when one of
 * its last few messages is an image answer -- what a follow-up such as "make
 * it bluer" changes. Null when there is none or it cannot be read; the call
 * then judges the message on its own. Scoped to the caller's conversation,
 * and to a conversation this request may read: a password-locked one needs
 * the same unlock grant the transcript does, or its prompts are never read.
 */
export async function readPreviousImagePrompt(
    userId: string,
    conversationId: string,
    request: Request
): Promise<string | null> {
    try {
        const conversation = await prisma.conversation.findFirst({
            where: { id: conversationId, userId },
            select: { password: true, passwordVersion: true },
        });
        if (
            !conversation ||
            !hasConversationUnlockGrant(request, userId, conversationId, conversation.password == null ? null : conversation.passwordVersion)
        ) {
            return null;
        }
        const recent = await prisma.message.findMany({
            where: { conversationId, conversation: { userId } },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: FOLLOW_UP_LOOKBACK_MESSAGES,
            select: { id: true, role: true, content: true },
        });
        const answer = recent.find(
            (message) =>
                message.role === "assistant" &&
                message.content.startsWith(CHAT_IMAGE_TURN_CONTENT_PREFIX)
        );
        if (!answer) return null;
        const group = await prisma.imageGenerationGroup.findFirst({
            where: { userId, conversationId, groupIdempotencyKey: chatImageTurnGroupKey(answer.id) },
            select: { id: true },
        });
        if (!group) return null;
        const generation = await prisma.imageGeneration.findFirst({
            where: { userId, groupId: group.id },
            orderBy: { createdAt: "asc" },
            select: { prompt: true },
        });
        return generation?.prompt.trim() || null;
    } catch {
        return null;
    }
}

type ChatImageRequestInput = {
    text: string;
    explicitImageRequest?: boolean;
    traceId: string;
    /** The Chat conversation the message is sent in, for follow-ups. */
    userId?: string;
    conversationId?: string | null;
    /** The caller's request, whose unlock grant a locked conversation needs. */
    request?: Request;
    /**
     * The message carries a photo. Then the call only decides whether to edit
     * it, among the models that can, and never asks without the edit switch.
     */
    attachedPhoto?: boolean;
    /** Where the decision is made, for its content-free record (lib/imageRoutingDecisions.ts). */
    source?: ImageRoutingDecisionSource;
};

type PreparedChatImageIntent = ChatImageIntentContext & {
    model: AiModel;
    prices: { inputUsdPerMillionTokens: number; outputUsdPerMillionTokens: number };
    /** The standalone call's instructions, with the criteria in force. */
    system: string;
    /** Who the decision is recorded for, or null when it is not recorded. */
    record: { userId: string; conversationId: string | null; source: ImageRoutingDecisionSource } | null;
};

async function prepareChatImageRequest(input: ChatImageRequestInput): Promise<PreparedChatImageIntent | null> {
    if (!chatImageIntentPrompt(input.text)) return null;
    const attachedPhoto = input.attachedPhoto === true;
    if (attachedPhoto && !imageEditEnabled()) return null;
    const configured = await chatImageTriageModelId();
    if (!configured) return null;

    let model;
    let candidates;
    try {
        const [runtimeModels, imageModels, typicalSeconds] = await Promise.all([
            getRuntimeModels(),
            refreshImageModelCatalog(),
            readImageModelTypicalSeconds(),
        ]);
        model = resolveAutoLlmRouterModel(
            runtimeModels.filter((entry) => entry.enabled && !entry.catalogDeleted),
            configured
        );
        candidates = chatImageModelCandidates(imageModels, typicalSeconds);
        if (attachedPhoto) {
            // Only models that can edit, at the square price an edit charges --
            // the check the reservation makes, applied to the 1024x1024 option
            // these candidates show. A non-square edit is checked again there.
            candidates = candidates.flatMap((candidate) => {
                const model = imageModels.find((entry) => entry.id === candidate.id);
                const credits = Object.fromEntries(
                    (Object.keys(candidate.credits) as ImagePreset[]).flatMap((preset) => {
                        const price = model?.prices.find(
                            (option) =>
                                option.size === "1024x1024" &&
                                option.quality === IMAGE_QUALITY_BY_PRESET[preset]
                        );
                        const editCredits = model && price ? imageEditCredits(model, price) : null;
                        return editCredits === null ? [] : [[preset, editCredits]];
                    })
                );
                return Object.keys(credits).length > 0 ? [{ ...candidate, credits }] : [];
            });
        }
    } catch {
        return null;
    }
    if (!model || candidates.length === 0) return null;

    let prices: { inputUsdPerMillionTokens: number; outputUsdPerMillionTokens: number };
    try {
        const pricing = resolveModelPricing(model);
        prices = {
            inputUsdPerMillionTokens: pricing.inputUsdPerMillionTokens,
            outputUsdPerMillionTokens: pricing.outputUsdPerMillionTokens,
        };
    } catch {
        return null;
    }
    // An attached photo is what the message is about; the previous image is not.
    const previous =
        !attachedPhoto && input.userId && input.conversationId && input.request
            ? await readPreviousImagePrompt(input.userId, input.conversationId, input.request)
            : null;
    const prompt = chatImageIntentUserMessage(input.text, candidates, previous, attachedPhoto);
    // The criteria in force: a promoted image cycle's, or the code default.
    const criteria = (await readActiveRouterGuidance(prisma, "image")).guidance;
    const system = buildChatImageIntentSystem({ criteria, explicitImageRequest: input.explicitImageRequest });
    const record = input.userId && input.source
        ? { userId: input.userId, conversationId: input.conversationId ?? null, source: input.source }
        : null;
    const maxOutputTokens = CHAT_IMAGE_INTENT_MAX_OUTPUT_TOKENS;
    const timeoutMs = previous
        ? CHAT_IMAGE_INTENT_FOLLOW_UP_TIMEOUT_MS
        : CHAT_IMAGE_INTENT_TIMEOUT_MS;
    return { model, modelId: model.id, prices, candidates, previousImagePrompt: previous, attachedPhoto, prompt, message: chatImageIntentPrompt(input.text), maxOutputTokens, timeoutMs, criteria, system, record };
}

export async function detectChatImageRequest(input: ChatImageRequestInput): Promise<ChatImageDecision> {
    const prepared = await prepareChatImageRequest(input);
    return prepared ? runPreparedChatImageRequest(prepared, input.traceId) : NOT_IMAGE;
}

/**
 * `onAnswered` hears the outcome once the call has answered and says whether
 * this call records it. A combined turn's fallback records nothing: the route
 * records the one decision the turn follows (createChatTurnImageRouting).
 */
async function runPreparedChatImageRequest(
    prepared: PreparedChatImageIntent,
    traceId: string,
    onAnswered: (outcome: "image" | "chat" | "error") => boolean = () => true
): Promise<ChatImageDecision> {
    const { model, prices, candidates, previousImagePrompt: previous, attachedPhoto, prompt, maxOutputTokens, timeoutMs, system } = prepared;
    const worstCase = autoLlmRouterWorstCaseMicroUsd({
        system,
        prompt,
        maxOutputTokens,
        ...prices,
    });
    const reservedAt = new Date();
    if (worstCase === null || !(await reserveRouterCost(model.provider, worstCase, reservedAt))) {
        console.info(
            JSON.stringify({
                event: "chat_image_intent_skipped",
                traceId,
                modelId: model.id,
                reason: worstCase === null ? "unpriced" : "provider_budget",
            })
        );
        return NOT_IMAGE;
    }

    const startedAt = Date.now();
    let decision: ChatImageDecision = NOT_IMAGE;
    let outcome: "image" | "chat" | "error" = "error";
    try {
        const generated = await generateText({
            model: getActiveAiModel(model),
            system,
            prompt,
            maxOutputTokens,
            maxRetries: 0,
            abortSignal: AbortSignal.timeout(timeoutMs),
            output: Output.object({
                schema: jsonSchema(
                    chatImageIntentOutputSchema(candidates) as unknown as JSONSchema7
                ),
                name: "chat_image_intent",
            }),
            providerOptions: autoLlmRouterProviderOptions(model.provider),
        });
        decision = parseChatImageIntentOutput(
            generated.output,
            candidates,
            previous !== null,
            attachedPhoto
        );
        outcome = decision.image ? "image" : "chat";
        const usage = generated.usage as
            | { inputTokens?: number; outputTokens?: number }
            | undefined;
        if (usage?.inputTokens !== undefined && usage.outputTokens !== undefined) {
            const actual = callCostMicroUsd({
                inputTokens: usage.inputTokens,
                outputTokens: usage.outputTokens,
                ...prices,
            });
            void settleRouterCost(model.provider, actual - worstCase, reservedAt);
        }
    } catch {
        // A failed or timed-out call keeps its whole hold: it may still have
        // been billed.
        decision = NOT_IMAGE;
        outcome = "error";
    }
    console.info(
        JSON.stringify({
            event: "chat_image_intent",
            traceId,
            modelId: model.id,
            outcome,
            imageModelId: decision.image ? decision.modelId : null,
            preset: decision.image ? decision.preset : null,
            followUp: decision.image ? decision.prompt !== null : false,
            edit: decision.image ? decision.edit : false,
            attachedPhoto,
            candidateCount: candidates.length,
            latencyMs: Date.now() - startedAt,
        })
    );
    if (onAnswered(outcome) && prepared.record) {
        const id = await recordImageRoutingDecision({
            ...prepared.record,
            routerModelId: model.id,
            decision,
            outcome,
            followUp: decision.image ? decision.prompt !== null : false,
            attachedPhoto,
            candidateCount: candidates.length,
            latencyMs: Date.now() - startedAt,
        });
        if (id && decision.image) decision = { ...decision, routingDecisionId: id };
    }
    return decision;
}

/**
 * The image decision for an Auto Chat turn, made inside /api/chat beside the
 * router call rather than before the send -- the two calls run together, so
 * an Auto turn waits for the longer one instead of both in a row.
 *
 * The same gates as POST /api/chat/image-intent, in the same order, so no
 * paid call is made for someone the image turn would refuse: the plan, the
 * image flag, the account's operational access, then the Admin switch inside
 * detectChatImageRequest. Never throws.
 */
type ChatTurnImageInput = {
    userId: string;
    conversationId: string;
    text: string;
    plan: BillingPlanConfig | null;
    traceId: string;
    /** The chat request, whose unlock grant a locked conversation needs. */
    request: Request;
    /** The message being sent carries a photo (see detectChatImageRequest). */
    attachedPhoto?: boolean;
};

async function prepareChatTurnImage(input: ChatTurnImageInput): Promise<PreparedChatImageIntent | null> {
    try {
        if (!input.plan || !planAllowsFeature(input.plan, "imageGeneration")) return null;
        if (!(await isImageGenerationEnabledCached())) return null;
        await assertUserOperationalAccess(input.userId);
        return await prepareChatImageRequest({
            text: input.text,
            traceId: input.traceId,
            userId: input.userId,
            conversationId: input.conversationId,
            request: input.request,
            attachedPhoto: input.attachedPhoto,
            source: "auto_chat",
        });
    } catch {
        // A routing aid must not fail the turn; the turn is then chat.
        return null;
    }
}

export async function detectChatTurnImage(input: ChatTurnImageInput): Promise<ChatImageDecision> {
    try {
        const prepared = await prepareChatTurnImage(input);
        return prepared ? await runPreparedChatImageRequest(prepared, input.traceId) : NOT_IMAGE;
    } catch {
        return NOT_IMAGE;
    }
}

/** The combined path is opt-in until routing/image quality is measured. */
export const combinedChatImageIntentEnabled = () => process.env.CHAT_AUTO_COMBINED_INTENT_ENABLED === "true";

/**
 * How long a combined router call may run before the separate image
 * classification is started beside it (`hedge` above). Off unless
 * `CHAT_ROUTER_IMAGE_HEDGE_MS` is set (1,000-20,000): the early call is a
 * second paid classification on every slow turn, used only when the router
 * then fails.
 */
export const chatRouterImageHedgeMs = (raw = process.env.CHAT_ROUTER_IMAGE_HEDGE_MS): number | null => {
    const value = Number(raw?.trim());
    return raw && Number.isInteger(value) && value >= 1_000 && value <= 20_000 ? value : null;
};

/**
 * Legacy starts immediately beside routing. Combined prepares the same gated
 * context, then runs the standalone classifier only if routing did not return
 * an image decision (disabled router, budget refusal, invalid output or error).
 */
export function createChatTurnImageRouting(input: ChatTurnImageInput | null, combined: boolean, savedDecision?: ChatImageDecision) {
    const prepared = input && (combined || savedDecision?.image) ? prepareChatTurnImage(input) : undefined;
    let decision: ChatImageDecision | undefined;
    let fallbackOutcome: "image" | "chat" | "error" | null = null;
    let fallback = !input || savedDecision ? Promise.resolve(NOT_IMAGE)
        : !combined ? detectChatTurnImage(input) : undefined;
    const startFallback = () => fallback ??= prepared!.then(value => value
        ? runPreparedChatImageRequest(value, input!.traceId, (outcome) => {
            fallbackOutcome = outcome;
            return !combined;
        }) : NOT_IMAGE).catch(() => {
            fallbackOutcome = "error";
            return NOT_IMAGE;
        });
    return {
        context: combined ? prepared : undefined,
        accept: (value: ChatImageDecision) => { decision = value; },
        /**
         * On a combined turn not resumed from a saved decision, the outcome the
         * route records for the decision the turn follows (the router's, or the
         * fallback's when the router gave none); null when nothing records here.
         */
        combinedOutcome: (): "image" | "chat" | "error" | null => {
            if (!combined || savedDecision) return null;
            if (decision !== undefined) return decision.image ? "image" : "chat";
            return fallbackOutcome;
        },
        /**
         * Starts the separate image classification now, while the combined
         * router call is still running, so a router that then times out does
         * not add a second serial wait (2026-11-13: 8 s, then 4.7 s more).
         * Only on a combined turn whose router has not decided yet; a decision
         * that arrives later still wins, and the early call's answer is unused.
         */
        hedge: () => {
            if (!combined || savedDecision || decision || !prepared) return;
            void startFallback();
        },
        resolve: (): Promise<ChatImageDecision> => {
            if (savedDecision?.image) {
                return prepared ? prepared.then(context => {
                    if (!context || !context.candidates.some(candidate =>
                        (!savedDecision.modelId || candidate.id === savedDecision.modelId) &&
                        (!savedDecision.preset || candidate.credits[savedDecision.preset] !== undefined))) return NOT_IMAGE;
                    return savedDecision;
                }) : Promise.resolve(NOT_IMAGE);
            }
            if (savedDecision) return Promise.resolve(savedDecision);
            if (decision) return Promise.resolve(decision);
            return startFallback();
        },
    };
}

/**
 * One image routing call as the live router makes it, with the criteria given
 * and nothing recorded: the image optimizer (lib/imageRoutingOptimizer.ts)
 * replays its synthetic messages through it. Same instructions, candidates,
 * output schema and parse as a live call; no previous image, no photo. Paid
 * to the router model's provider; the caller counts the usage. Never throws.
 */
export async function probeChatImageRouting(input: {
    model: AiModel;
    criteria: string;
    text: string;
    candidates: ChatImageIntentContext["candidates"];
    timeoutMs?: number;
}): Promise<{ decision: ChatImageDecision; usage: { inputTokens?: number; outputTokens?: number } | undefined; failed: boolean }> {
    const prompt = chatImageIntentUserMessage(input.text, input.candidates, null, false);
    try {
        const generated = await generateText({
            model: getActiveAiModel(input.model),
            system: buildChatImageIntentSystem({ criteria: input.criteria }),
            prompt,
            maxOutputTokens: CHAT_IMAGE_INTENT_MAX_OUTPUT_TOKENS,
            maxRetries: 0,
            abortSignal: AbortSignal.timeout(input.timeoutMs ?? CHAT_IMAGE_INTENT_TIMEOUT_MS * 2),
            output: Output.object({
                schema: jsonSchema(chatImageIntentOutputSchema(input.candidates) as unknown as JSONSchema7),
                name: "chat_image_intent",
            }),
            providerOptions: autoLlmRouterProviderOptions(input.model.provider),
        });
        return {
            decision: parseChatImageIntentOutput(generated.output, input.candidates, false, false),
            usage: generated.usage as { inputTokens?: number; outputTokens?: number } | undefined,
            failed: false,
        };
    } catch {
        return { decision: NOT_IMAGE, usage: undefined, failed: true };
    }
}

/** The image candidates a plain Chat message (no photo) is routed among now. */
export async function chatImageRoutingCandidates(): Promise<ChatImageIntentContext["candidates"]> {
    const [imageModels, typicalSeconds] = await Promise.all([refreshImageModelCatalog(), readImageModelTypicalSeconds()]);
    return chatImageModelCandidates(imageModels, typicalSeconds);
}
