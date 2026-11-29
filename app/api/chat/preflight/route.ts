import { CHAT_MAX_MESSAGE_BODY_BYTES, CHAT_MAX_MESSAGE_CHARACTERS } from "@/lib/chatRequestLimits";
import {
    CHAT_MAX_ATTACHMENTS_PER_MESSAGE,
    CHAT_MAX_ATTACHMENT_BYTES,
} from "@/lib/chatAttachmentLimits";
import { prepareMemoryHistoryContext } from "@/lib/memoryHistorySnapshot";
import { randomUUID } from "node:crypto";
import { resolveChatRouteSession } from "@/lib/chatRouteSession";
import { DESKTOP_APP_ORIGIN, desktopAttachmentEnabled, desktopConversationWriteProduct } from "@/lib/desktopReadApiContract";
import { z } from "zod";
import {
    databaseErrorMetadata,
    isRetryableDatabaseError,
} from "@/lib/databaseError";
import {
    apiSecurityResponse,
    consumeApiRateLimit,
    readLimitedJson,
} from "@/lib/apiSecurity";
import {
    assertModelAccess,
    ChatAccessError,
    chatErrorResponse,
    createChatBudget,
    rollbackChatAdmission,
    identifyChatCaller,
    preflightChatComparisonAccess,
} from "@/lib/chatSecurity";
import {
    conversationLockedResponse,
    hasConversationUnlockGrant,
} from "@/lib/conversationLock";
import {
    effectivePlanModelLimit,
    getUserBillingPlan,
} from "@/lib/billingEntitlements";
import { getRuntimeModels } from "@/lib/modelRegistry";
import { conversationKindNotSupportedResponse, isChatConversationKind } from "@/lib/conversationKindGuard";
import { prisma } from "@/lib/prisma";
import { estimatePreflightAttachmentTokens } from "@/lib/chatAttachmentTokens";
import { splitPreflightImageTokens } from "@/lib/chatImageInputTokens";
import { countableChatErrorDetails } from "@/lib/chatRequestRejectionLog";
import { buildChatTurnSystemBlocks } from "@/lib/chatTurnSystemBlocks";
import { chatUrlReadingEnabled, userLinksFromMessages } from "@/lib/chatUrlReadTool";
import {
    isExternalContinuationEnabledCached,
    isImageGenerationEnabledCached,
} from "@/lib/appSettings";
import { loadContinuationTurnSeed } from "@/lib/externalContinuationService";
import { planAllowsImageGeneration } from "@/lib/imageGenerationAccess";
import { isChatCostSafetyCode } from "@/lib/chatCostSafetyCore";
import { WEB_SEARCH_MODES } from "@/lib/appDefaults";
import {
    getWebSearchCapability,
    nativeSearchIsDispatchable,
} from "@/lib/webSearchCapability";
import { getWebSearchSurchargeCredits } from "@/lib/webSearchCredits";
import { reserveTurnSearchCost } from "@/lib/webSearchNativeCostReservation";
import { appManagedSearchIsDispatchable } from "@/lib/webSearchCapability";
import { resolveWebSearchBackendReadiness } from "@/lib/webSearchBackendRuntime";
import { refreshSearchQueryCeilingBreaches } from "@/lib/webSearchCeilingBreachStore";
import {
    recordWebSearchCostRefusal,
    webSearchCostRefusalError,
} from "@/lib/webSearchCostRefusal";
import {
    atLeastOneToken,
    createTokenEstimateAccumulator,
} from "@/lib/chatTokenEstimate";
import { buildChatTurnContext } from "@/lib/chatTurnContext";
import { resolveProjectScopeById } from "@/lib/projectWorkspaceService";
import { fitChatOutputToContextWindow } from "@/lib/chatContextWindow";
import { issueChatContextBundle } from "@/lib/chatContextBundleService";
import { buildMcpChatTools, MCP_CHAT_MAX_STEPS } from "@/lib/mcpConnectorChatTool";
import { MCP_UNTRUSTED_NOTICE, mcpPreviewEnabled } from "@/lib/mcpConnectorPolicy";
import { desktopReviewPluginEnabled } from "@/lib/nativeBearerGate";

const preflightSchema = z
    .object({
        comparisonId: z.string().regex(/^\d{10,20}$/),
        conversationId: z.string().min(1).max(64),
        modelIds: z.array(z.string().min(1).max(100)).min(2).max(3),
        prompt: z.string().max(CHAT_MAX_MESSAGE_CHARACTERS),
        previousContextBundle: z.string().min(1).max(8_192).optional(),
        /** Project locations the user picked; re-read and re-checked by the server. */
        projectReferences: z.array(z.string().min(3).max(200)).max(8).optional(),
        attachments: z
            .array(
                z
                    .object({
                        mediaType: z.string().min(1).max(160),
                        size: z.number().int().min(0).max(CHAT_MAX_ATTACHMENT_BYTES),
                    })
                    .strict()
            )
            .max(CHAT_MAX_ATTACHMENTS_PER_MESSAGE),
        webSearchMode: z.enum(WEB_SEARCH_MODES).optional(),
        /**
         * The plugin connection a Desktop Review's models will each use. Its tool
         * definitions, result allowance and loop passes are priced into every
         * model's budget, as the chat route prices them, so a comparison the
         * credits cannot carry with its tools is refused here as a whole.
         */
        mcpConnectionId: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/).optional(),
        /** Study mode adds an instruction block to the turn, so the quote counts it. */
        studyMode: z.boolean().optional(),
    })
    .strict();

const parseStoredModelIds = (value: unknown) => {
    let parsed = value;
    for (let index = 0; index < 2 && typeof parsed === "string"; index += 1) {
        try {
            parsed = JSON.parse(parsed);
        } catch {
            return [];
        }
    }
    return Array.isArray(parsed)
        ? parsed.filter((item): item is string => typeof item === "string")
        : [];
};


const comparisonTraceId = (request: Request) => {
    const suppliedTraceId = request.headers
        .get("X-Client-Request-ID")
        ?.trim();
    const parsedTraceId = z.string().uuid().safeParse(suppliedTraceId);
    return parsedTraceId.success ? parsedTraceId.data : randomUUID();
};

export async function POST(request: Request) {
    const traceId = comparisonTraceId(request);
    let modelIdsForLog: string[] = [];
    /**
     * Set once the aggregate admission has reserved this subject's slots.
     *
     * The concurrency policy (§3 step 4) requires the unclaimed slots back the
     * moment an approved comparison stops, by name: `rollbackChatAdmission()`.
     * Nothing called it. The admission TTL is the backstop, not the plan --
     * a preflight that reserves and then fails to answer leaves the client
     * retrying (§3 step 6 tells it to, once) into a subject whose slots are
     * still held, so the retry is refused for concurrency on a subject that is
     * running nothing at all.
     */
    let grantedAdmissionId: string | null = null;
    const inputTokensByModelForLog: Array<{
        modelId: string;
        inputTokens: number;
        attachmentTokens: number;
    }> = [];
    /** The comparison's models and caller, hoisted for the catch. */
    let refusalModelsForLog: Array<{ modelId: string; provider: string }> = [];
    let refusalSubjectForLog: {
        subjectKey: string;
        userId: string | null;
        plan: string | null;
    } | null = null;
    try {
        const authentication = await resolveChatRouteSession(request);
        if (authentication.response) return authentication.response;
        const session = authentication.session;
        // Guests reach this route too, and must: a three-model comparison is
        // three POST /api/chat requests for them exactly as it is for an
        // account, so its concurrency has to be admitted as a whole here or the
        // panels race each other for slots. What a guest does *not* get from
        // this route is a credit or plan verdict -- they have neither, and
        // every per-model check still runs on each /api/chat request.
        const guestAccess = session?.user?.id
            ? null
            : identifyChatCaller(request, null);

        await consumeApiRateLimit(
            request,
            session?.user?.id ?? guestAccess!.subjectKey,
            "chat-comparison-preflight",
            { minute: 30, day: 1_000 }
        );
        const payload = await readLimitedJson(
            request,
            CHAT_MAX_MESSAGE_BODY_BYTES,
            preflightSchema
        );
        // A plugin in a comparison is a Desktop Review feature behind its own switch; nothing else sends one here.
        const desktopOrigin = request.headers.get("origin") === DESKTOP_APP_ORIGIN;
        if (payload.mcpConnectionId !== undefined &&
            (!desktopOrigin || !session?.user?.id || !desktopReviewPluginEnabled() || !mcpPreviewEnabled())) {
            throw new ChatAccessError(403, "MCP_CONNECTOR_UNAVAILABLE", "Plugins are unavailable for this Review.");
        }
        if (desktopOrigin) {
            const review = payload.conversationId && session?.user?.id
                ? await prisma.conversation.findFirst({ where: { id: payload.conversationId, userId: session.user.id },
                    select: { kind: true, productKey: true, password: true } }) : null;
            if (desktopConversationWriteProduct(review) !== "review" || (!desktopAttachmentEnabled() && payload.attachments?.length)) {
                throw new ChatAccessError(403, "CONVERSATION_ACCESS_DENIED", "A Desktop Review conversation and supported attachments are required.");
            }
            if (review?.password != null) return conversationLockedResponse();
        }
        const uniqueModelIds = Array.from(new Set(payload.modelIds));
        if (payload.previousContextBundle !== undefined && !session?.user?.id) {
            throw new ChatAccessError(400, "INVALID_CONTEXT_BUNDLE", "Invalid chat context.");
        }
        if (uniqueModelIds.length !== payload.modelIds.length) {
            return Response.json(
                {
                    error: "Comparison models must be unique.",
                    code: "DUPLICATE_COMPARISON_MODELS",
                    traceId,
                },
                { status: 400, headers: { "X-Request-ID": traceId } }
            );
        }

        const billingPlan = session?.user?.id
            ? await getUserBillingPlan(session.user.id)
            : null;
        if (billingPlan) {
            const maxModels = effectivePlanModelLimit(billingPlan);
            if (uniqueModelIds.length > maxModels) {
                return Response.json(
                    {
                        error: `Your plan allows up to ${maxModels} models per comparison.`,
                        code: "PLAN_MODEL_LIMIT_EXCEEDED",
                        traceId,
                    },
                    { status: 403, headers: { "X-Request-ID": traceId } }
                );
            }
        }

        const access =
            guestAccess ??
            identifyChatCaller(
                request,
                session!.user!.id!,
                billingPlan!.tier,
                {
                    dailyMessageLimit: billingPlan!.dailyMessageLimit,
                    monthlyMessageLimit: billingPlan!.monthlyMessageLimit,
                }
            );
        refusalSubjectForLog = {
            subjectKey: access.subjectKey,
            userId: access.userId ?? null,
            plan: access.kind === "guest" ? "Guest" : (access.plan ?? "Free"),
        };
        const runtimeModels = await getRuntimeModels();
        const runtimeModelMap = new Map(runtimeModels.map((model) => [model.id, model]));
        const models = uniqueModelIds.map((modelId) => {
            const candidate = runtimeModelMap.get(modelId);
            const model = candidate?.enabled && !candidate.catalogDeleted ? candidate : undefined;
            if (!model) {
                throw new ChatAccessError(
                    400,
                    "MODEL_NOT_AVAILABLE",
                    "One or more selected models are unavailable."
                );
            }
            assertModelAccess(access, model);
            return model;
        });
        refusalModelsForLog = models.map((model) => ({
            modelId: model.id,
            provider: model.provider,
        }));

        let history: Array<{
            role: string;
            content: string;
            modelId: string | null;
        }> = [];
        // §8.1 invariant 1: null until the conversation row is read, which is
        // also the "no conversation" case — both inherit the account default.
        let conversationMemoryMode: string | null = null;
        // Policy: docs/policy/external-conversation-import-and-memory.md.
        // §10: the conversation's bound profile version, read here so the
        // priced context is the one the chat route will build.
        let profileVersionId: string | null = null;
        // Whether this turn could persist an assistant message, which is what
        // the artifact tool needs to attach a file to. The chat route reads
        // the assistant message id straight from its payload; preflight is one
        // step earlier and has the pair the client always sends with it -- a
        // signed-in caller and a real conversation row.
        let canPersistTurn = false;
        let hasReviewHandoff = false;
        let conversationProjectId: string | null = null;
        // A guest's transcript lives in their browser, so there is no server
        // conversation to read history from -- and no ownership question to
        // answer. Signed-in callers keep the full check below unchanged.
        if (session?.user?.id && payload.conversationId !== "private-chat") {
            const conversation = await prisma.conversation.findUnique({
                where: { id: payload.conversationId },
                select: {
                    userId: true,
                    password: true, passwordVersion: true,
                    selectedModels: true,
                    kind: true,
                    memoryMode: true,
                    assistantProfileVersionId: true,
                    projectId: true,
                    continuationBridge: { select: { reviewHandoff: true } },
                    messages: {
                        orderBy: { createdAt: "desc" },
                        take: 100,
                        select: {
                            role: true,
                            content: true,
                            modelId: true,
                        },
                    },
                },
            });
            if (!conversation || conversation.userId !== session.user.id) {
                return Response.json(
                    {
                        error: "Conversation access denied.",
                        code: "CONVERSATION_FORBIDDEN",
                        traceId,
                    },
                    { status: 403, headers: { "X-Request-ID": traceId } }
                );
            }
            if (
                !hasConversationUnlockGrant(
                    request,
                    session.user.id,
                    payload.conversationId,
                    conversation.password == null ? null : conversation.passwordVersion
                )
            ) {
                return conversationLockedResponse();
            }
            // Image conversations never admit chat requests -- same gate as
            // the chat route itself (docs/policy/image-generation.md §1).
            if (!isChatConversationKind(conversation.kind)) {
                return conversationKindNotSupportedResponse();
            }
            const selectedModels = new Set(
                parseStoredModelIds(conversation.selectedModels)
            );
            if (uniqueModelIds.some((modelId) => !selectedModels.has(modelId))) {
                return Response.json(
                    {
                        error: "One or more comparison models are not selected for this conversation.",
                        code: "MODEL_NOT_SELECTED",
                        traceId,
                    },
                    { status: 403, headers: { "X-Request-ID": traceId } }
                );
            }
            history = conversation.messages.reverse();
            conversationMemoryMode = conversation.memoryMode;
            profileVersionId = conversation.assistantProfileVersionId;
            conversationProjectId = conversation.projectId ?? null;
            canPersistTurn = true;
            hasReviewHandoff = conversation.continuationBridge?.reviewHandoff != null;
            if (hasReviewHandoff && (payload.attachments.length > 0 || models.some(model => model.usageClass === "deep-research"))) {
                throw new ChatAccessError(400, "REVIEW_HANDOFF_TEXT_ONLY", "This comparison supports text questions and text models only.");
            }
        }

        // §10: the priced context and the sent context must be the same one,
        // so the tokens the memory block contributes are part of every
        // model's input estimate here — the figure the credit reservation and
        // the context-window check are built on. A guest gets an empty
        // context and the arithmetic below is unchanged for them.
        // The comparison runs in the conversation's project context, read here.
        const turnProject = session?.user?.id && canPersistTurn && conversationProjectId
            ? await resolveProjectScopeById(session.user.id, conversationProjectId)
            : null;
        if (turnProject?.contextEnabled && turnProject.archived) {
            throw new ChatAccessError(409, "PROJECT_ARCHIVED", "This project is archived. Restore it to continue here.");
        }
        const turnContext = await buildChatTurnContext({
            userId: session?.user?.id ?? null,
            query: payload.prompt,
            memorySemanticContext: session?.user?.id ? prepareMemoryHistoryContext({
                request, userId: session.user.id, conversationId: canPersistTurn ? payload.conversationId : null,
                query: payload.prompt, modelIds: uniqueModelIds, previousContextBundle: payload.previousContextBundle,
            }) : undefined,
            profileVersionId,
            plan: access.plan ?? null,
            // Priced under the same mode the chat route will send under. If
            // only one side read it, a conversation with memory off would be
            // charged for a memory block it never receives, or the reverse.
            conversationMode: conversationMemoryMode,
            project: turnProject,
            projectReferences: payload.projectReferences,
        });

        // The capability blocks the chat route will send, priced here so the
        // quote and the request are the same request. Both blocks used to be
        // absent from this estimate entirely, which made every comparison
        // quote lower than what the chat route then built
        // (`.github/audits/image-intent-auto-switch-2026-08-24.md` B-3).
        const imageGenerationFlagEnabled = await isImageGenerationEnabledCached();
        const planAllowsImages = Boolean(
            access.plan && planAllowsImageGeneration(access.plan)
        );

        /*
          The imported excerpt, priced here for exactly the reason the two
          capability blocks are: this route quotes the credits and the chat
          route sends the prompt, and a block counted on one side only is a
          quote that does not describe the request
          (docs/policy/external-conversation-continuation.md §5).

          A continuation is a Review conversation
          (docs/policy/external-conversation-continuation.md §3.1), so a
          comparison of a bridged conversation is the ordinary shape rather
          than an impossible one: this route takes two or three models and the
          seed is priced into each of their budgets below. §4.4 -- the seed
          costs one input block per model request, and the quote has to say so
          before the requests go out.

          The seed itself is read once, here. It is deterministic in the
          snapshot and the seed version, so every model in the turn is priced
          against the same excerpt they will each be sent
          (docs/policy/external-conversation-continuation.md §5.1); reading it
          per model would cost three identical queries to reach the same
          answer.
        */
        let continuationSeed:
            | { rulesText: string; transcriptText: string }
            | undefined;
        if (session?.user?.id && payload.conversationId !== "private-chat") {
            try {
                if (hasReviewHandoff || await isExternalContinuationEnabledCached()) {
                    const { seed } = await loadContinuationTurnSeed({
                        userId: session.user.id,
                        conversationId: payload.conversationId,
                        request,
                    });
                    // The outcome is deliberately NOT recorded here. This route
                    // quotes a turn the chat route then sends, and counting
                    // both would double every figure in
                    // docs/policy/external-conversation-continuation.md §12 --
                    // with the comparison shape counting three times.
                    continuationSeed =
                        seed?.prompt.rulesText && seed.prompt.transcriptText
                            ? {
                                  rulesText: seed.prompt.rulesText,
                                  transcriptText: seed.prompt.transcriptText,
                              }
                            : undefined;
                }
            } catch (error) {
                if (hasReviewHandoff) throw error;
                // Quote without it rather than refuse the preparation. The
                // chat route's own read fails the same way and sends the same
                // prompt, so the two stay in agreement.
                continuationSeed = undefined;
            }
        }

        // Bring the shared ceiling latch up to date before anything is
        // priced. A breach recorded by another instance, or by this one before
        // a restart, has to be visible here or the refusal it earned lasts
        // only as long as the process that saw it.
        await refreshSearchQueryCeilingBreaches();
        // Resolved once for the whole quote, from the same function the chat
        // route reads. A quote that answered "search-capable" differently from
        // the dispatch would admit a comparison the dispatch then refuses.
        const searchBackendReadiness = resolveWebSearchBackendReadiness();
        const urlReadCandidate =
            chatUrlReadingEnabled() && userLinksFromMessages([
                ...history.filter((message) => message.role === "user").map((message) => message.content),
                payload.prompt,
            ]).length > 0;
        // The chosen plugin's tools, per model, from the same builder the chat
        // route uses. A model that cannot take them refuses the whole
        // comparison here, before anything is reserved: admitting the rest
        // would be the partial run this route exists to prevent.
        const mcpConnectionId = payload.mcpConnectionId;
        const mcpTools = await Promise.all(models.map(async (model) => {
            if (!mcpConnectionId) return null;
            if (model.usageClass === "deep-research") {
                throw new ChatAccessError(400, "MCP_CHAT_REQUIRED", "Plugins are available with a model that supports tools.");
            }
            const controller = new AbortController();
            try {
                const connector = await buildMcpChatTools({ userId: session!.user!.id!, connectionId: mcpConnectionId, model,
                    nativeSearch: payload.webSearchMode === "always" && nativeSearchIsDispatchable(getWebSearchCapability(model)),
                    signal: controller.signal });
                return { definitionTokens: connector.definitionTokens, resultInputAllowance: connector.resultInputAllowance };
            } catch {
                throw new ChatAccessError(400, "MCP_CONNECTION_OR_MODEL_UNAVAILABLE", "The selected connection or model cannot use these tools. Check Plugins, or choose a model with tool support and turn off native web search.");
            } finally {
                // Only the definitions are needed to price the turn; no tool runs here.
                controller.abort();
            }
        }));
        const budgets = models.map((model, modelIndex) => {
            const mcp = mcpTools[modelIndex];
            // Per model, because history is filtered per model: a comparison
            // turn charges each model for the branch it can actually see.
            const estimate = createTokenEstimateAccumulator()
                .addText(payload.prompt)
                // Policy: docs/policy/external-conversation-import-and-memory.md.
                // The memory block's own text, not its token count -- counting
                // the text is what lets a Hangul recalibration reach it.
                // The whole §9.1 system block, not memory's share of it: a
                // profile's instructions and its knowledge excerpts are input
                // tokens too, and pricing one without the others reserves
                // against a prompt that is not the one being sent.
                .addText(turnContext.systemPrompt ?? "");
            // Same builder the chat route uses, so the artifact and image
            // capability blocks are counted identically on both sides. Per
            // model, because the artifact tool's availability is per model.
            // Derived exactly as the chat route derives them, in the same
            // order: `nativeSearchForced` is a narrowing of
            // `nativeSearchEnabled`, so computing it from the raw mode would
            // report a forced search on a model whose search is not native --
            // and the artifact tool is refused on precisely that combination.
            const modelSearchCapability = getWebSearchCapability(model);
            // `nativeSearchIsDispatchable`, exactly as the chat route derives
            // it: a native capability with no enforceable per-request cost
            // ceiling attaches no tool, so priced as though it did this quote
            // would count 6,400 tool-overhead tokens the request never sends.
            const modelNativeSearchEnabled =
                payload.webSearchMode === "always" &&
                nativeSearchIsDispatchable(modelSearchCapability);
            // The other route, derived from the same readiness map the chat
            // route resolves. Priced here for the same reason the native one
            // is: this turn carries a tool schema and feeds retrieved text back
            // into the prompt, and a quote that missed it would admit a
            // comparison against a smaller input reservation than the requests
            // it admits then send.
            const modelAppManagedSearchEnabled =
                payload.webSearchMode === "always" &&
                appManagedSearchIsDispatchable(
                    modelSearchCapability,
                    searchBackendReadiness
                );
            const turnSystemBlocks = buildChatTurnSystemBlocks({
                // Consent may change while preflight is pending. Reserve the
                // bounded optional context regardless; settlement uses actual input.
                reserveLocationInput: true,
                studyMode: payload.studyMode === true,
                modelId: model.id,
                provider: model.provider,
                usageClass: model.usageClass,
                fileToolsOverride: model.fileToolsOverride ?? null,
                isDeepResearchTurn: model.usageClass === "deep-research",
                isAuthenticated: Boolean(session?.user?.id),
                canPersist: canPersistTurn,
                nativeSearchEnabled: modelNativeSearchEnabled,
                nativeSearchForced:
                    modelNativeSearchEnabled &&
                    modelSearchCapability.canForceExecution,
                appManagedSearchEnabled: modelAppManagedSearchEnabled,
                // The upper bound of the chat route's decision (it also needs a signed-in Chat
                // turn on a verified model), so the quote is never the smaller one.
                urlReadAvailable: urlReadCandidate,
                turnAttachments: payload.attachments.map((attachment, index) => ({
                    handle: `att_${index + 1}`,
                    name: "",
                    mediaType: attachment.mediaType,
                    byteSize: attachment.size,
                })),
                imageGenerationFlagEnabled,
                planAllowsImageGeneration: planAllowsImages,
                continuationSeed,
            });
            estimate.addTokens(turnSystemBlocks.promptTokens);
            // The chat route adds this notice to a plugin turn's prompt.
            if (mcp) estimate.addText(MCP_UNTRUSTED_NOTICE);
            for (const message of history) {
                const belongsToModel =
                    message.role === "user"
                        ? !message.modelId || message.modelId === model.id
                        : message.role === "assistant" && message.modelId === model.id;
                if (belongsToModel) estimate.addText(message.content);
            }
            // Images count against the limit at their provider's ceiling --
            // never below what the chat route will compute from the real
            // pixels, so this stays the stricter of the two -- and reserve the
            // rest of the flat allowance, so the quote is unchanged.
            const imageTokens = splitPreflightImageTokens(
                model.provider,
                payload.attachments
            );
            const attachmentTokens =
                estimatePreflightAttachmentTokens(model, payload.attachments) -
                imageTokens.reservationOnlyInputTokens;
            // Attachment cost is a per-model estimate, not text.
            estimate.addTokens(attachmentTokens);
            const breakdown = atLeastOneToken(estimate.breakdown());
            inputTokensByModelForLog.push({
                modelId: model.id,
                inputTokens: breakdown.rawTotal,
                attachmentTokens,
            });
            // The provider cost the chat route will reserve for this model's
            // search, reserved here too. Without it this quote covered the
            // token half of a searching turn and none of the per-query half,
            // so a comparison was admitted against a smaller provider cost
            // than the requests it admits then spend -- and the guardrail this
            // route exists to check ahead of time was checked against the
            // wrong number.
            const nativeSearchReservation = reserveTurnSearchCost({
                model,
                capability: modelSearchCapability,
                nativeSearchEnabled: modelNativeSearchEnabled,
                appManagedSearchEnabled: modelAppManagedSearchEnabled,
            });
            if (!nativeSearchReservation.ok) {
                // The same refusal the chat route raises, for the same reason
                // and with the same code: a quote that said yes to a request
                // the dispatch will refuse is the defect, not the refusal.
                throw webSearchCostRefusalError(
                    nativeSearchReservation.reason
                );
            }
            return createChatBudget(
                access.kind,
                model,
                breakdown,
                {
                    webSearchSurchargeCredits: getWebSearchSurchargeCredits(
                        payload.webSearchMode ?? "off",
                        modelSearchCapability,
                        searchBackendReadiness
                    ),
                    nativeSearchEnabled: modelNativeSearchEnabled,
                    appManagedSearchEnabled: modelAppManagedSearchEnabled,
                    nativeSearch: nativeSearchReservation.native,
                    searchBackend: nativeSearchReservation.searchBackend,
                    reservationOnlyInputTokens:
                        imageTokens.reservationOnlyInputTokens,
                    // As the chat route reserves a plugin turn: the tool
                    // definitions and the whole result allowance, on every
                    // pass of the tool loop.
                    ...(mcp ? {
                        additionalToolInputTokens: mcp.definitionTokens + mcp.resultInputAllowance,
                        toolInputPasses: MCP_CHAT_MAX_STEPS,
                    } : {}),
                }
            );
        });
        modelIdsForLog = models.map((model) => model.id);

        // The same context check the chat route applies, on the same shared
        // rule, and applied here for the reason §10 gives for sharing a
        // context builder at all: preflight prices what chat sends. Without
        // it, preflight quoted credits and reserved a concurrency slot for a
        // model the chat route was always going to refuse -- and on a
        // comparison that is the partial execution the aggregate admission
        // exists to prevent, arrived at after admission rather than before it.
        //
        // A whole-request refusal, matching every other per-model check above
        // (MODEL_NOT_AVAILABLE, MODEL_NOT_SELECTED, MODEL_ACCESS_FORBIDDEN):
        // admitting the subset that fits is exactly what all-or-nothing
        // forbids. Thrown before preflightChatComparisonAccess, so a refused
        // comparison reserves nothing.
        models.forEach((model, index) => {
            const budget = budgets[index];
            const outputBudget = fitChatOutputToContextWindow({
                contextWindowTokens: model.contextWindowTokens,
                // A plugin's multi-pass reservation sums every pass; the window
                // holds one, so this reads the single-pass view, as the chat route does.
                reservedInputTokens: budget.contextInputTokens ?? budget.inputTokens,
                requestOutputCapTokens: budget.maxOutputTokens,
                providerMaxOutputTokens: budget.providerMaxOutputTokens,
            });
            if (outputBudget.kind === "exceeded") {
                throw new ChatAccessError(
                    400,
                    "MODEL_CONTEXT_WINDOW_EXCEEDED",
                    `${model.name} holds ${outputBudget.limitTokens.toLocaleString("en-US")} tokens of conversation and answer together, and this conversation already fills it. Start a new conversation or shorten the attachments.`
                );
            }
        });
        const result = await preflightChatComparisonAccess(access, budgets, {
            traceId,
            comparisonId: payload.comparisonId,
            enabledTools:
                payload.webSearchMode === "always" ? ["web_search"] : [],
        });
        // From here the subject's slots are held. Anything that throws below
        // means the client never receives the token that would claim them, so
        // the catch gives them back rather than leaving the allowance spent on
        // a comparison that was never admitted to the client.
        grantedAdmissionId = result.admission.admissionId;

        const headers = new Headers({
            "Cache-Control": "no-store",
            "X-Request-ID": traceId,
        });
        // A first-time guest gets their signed cookie here rather than on the
        // first /api/chat request: the admission is bound to the guest subject
        // that cookie names, so the browser has to be holding it before the
        // model requests arrive.
        if (access.setCookie) headers.append("Set-Cookie", access.setCookie);

        // One bundle for the whole comparison, carrying every model in the
        // set: the panels are supposed to see one snapshot, and consumption
        // is per (bundle, model) so each still spends its own (§10).
        const contextBundle =
            session?.user?.id &&
            (turnContext.memory.decision.allowed ||
                turnContext.profileTokens > 0 ||
                (turnContext.preferenceTokens ?? 0) > 0 ||
                (turnContext.project?.project ?? null) !== null)
                ? issueChatContextBundle({
                      subjectKey: session.user.id,
                      conversationId:
                          payload.conversationId === "private-chat"
                              ? null
                              : payload.conversationId,
                      modelIds: uniqueModelIds,
                      context: turnContext,
                  })
                : null;

        return Response.json(
            {
                ok: true,
                comparisonId: payload.comparisonId,
                modelCount: result.modelCount,
                requiredCredits: result.requiredCredits,
                // Opaque to the client: it is signed, subject-bound and
                // short-lived, and it only decides which concurrency slot each
                // model request occupies.
                admissionToken: result.admission.token,
                admissionExpiresAt: result.admission.expiresAt,
                // A second opaque token with a different job entirely: this
                // one attests which context snapshot was priced. Neither
                // stands in for the other, and they are signed under
                // different domains so neither can (§10).
                contextBundle: contextBundle?.token ?? null,
                contextBundleExpiresAt: contextBundle?.expiresAt ?? null,
                memoryUsedCount: contextBundle?.memoryUsedCount ?? 0,
            },
            { headers }
        );
    } catch (error) {
        // Best-effort and never rethrown: this runs while another failure is
        // already being reported, and turning a 500 into a different 500
        // would only lose the original reason.
        if (grantedAdmissionId) {
            await rollbackChatAdmission(grantedAdmissionId, { traceId }).catch(
                () => undefined
            );
        }
        const securityResponse = apiSecurityResponse(error);
        if (securityResponse) {
            securityResponse.headers.set("X-Request-ID", traceId);
            return securityResponse;
        }
        const accessResponse = chatErrorResponse(error);
        if (accessResponse) {
            // Raised inside the synchronous budgets map, so it is recorded
            // here rather than at the throw. Every model in the comparison is
            // named: an all-or-nothing preflight refused the whole set, and a
            // row naming only the one that tripped would misdescribe what was
            // blocked.
            await recordWebSearchCostRefusal(error, {
                traceId,
                phase: "comparison_preflight",
                subjectKey: refusalSubjectForLog?.subjectKey ?? null,
                userId: refusalSubjectForLog?.userId ?? null,
                plan: refusalSubjectForLog?.plan ?? null,
                models: refusalModelsForLog,
            });
            if (
                error instanceof ChatAccessError &&
                isChatCostSafetyCode(error.code)
            ) {
                console.warn(
                    JSON.stringify({
                        event: "chat_cost_safety_rejected",
                        phase: "comparison_preflight",
                        traceId,
                        code: error.code,
                        status: error.status,
                        modelIds: modelIdsForLog,
                        inputTokensByModel: inputTokensByModelForLog,
                        ...(error.details || {}),
                        timestamp: new Date().toISOString(),
                    })
                );
            }
            if (
                error instanceof ChatAccessError &&
                (error.code === "MODEL_NOT_SELECTED" ||
                    error.code === "MODEL_NOT_AVAILABLE" ||
                    error.code === "MODEL_ACCESS_FORBIDDEN" ||
                    error.code === "MODEL_CONTEXT_WINDOW_EXCEEDED")
            ) {
                console.warn(
                    JSON.stringify({
                        event: "chat_comparison_preflight_denied",
                        traceId,
                        code: error.code,
                        status: error.status,
                        timestamp: new Date().toISOString(),
                    })
                );
            } else if (
                error instanceof ChatAccessError &&
                !isChatCostSafetyCode(error.code)
            ) {
                // Every other refusal, the same line the chat route writes,
                // so a trace from a refused comparison is never an empty log.
                console.warn(
                    JSON.stringify({
                        event: "chat_request_rejected",
                        phase: "comparison_preflight",
                        traceId,
                        code: error.code,
                        status: error.status,
                        modelIds: modelIdsForLog,
                        inputTokensByModel: inputTokensByModelForLog,
                        plan: refusalSubjectForLog?.plan ?? null,
                        ...countableChatErrorDetails(error.details),
                        timestamp: new Date().toISOString(),
                    })
                );
            }
            accessResponse.headers.set("X-Request-ID", traceId);
            return accessResponse;
        }
        const databaseDiagnostic = databaseErrorMetadata(error);
        console.error(
            JSON.stringify({
                event: "chat_comparison_preflight_failed",
                traceId,
                ...databaseDiagnostic,
                timestamp: new Date().toISOString(),
            })
        );
        if (isRetryableDatabaseError(error)) {
            return Response.json(
                {
                    error: "The model comparison check is temporarily unavailable.",
                    code: "COMPARISON_PREFLIGHT_TEMPORARILY_UNAVAILABLE",
                    traceId,
                },
                {
                    status: 503,
                    headers: {
                        "Cache-Control": "no-store",
                        "Retry-After": "1",
                        "X-Request-ID": traceId,
                    },
                }
            );
        }
        return Response.json(
            {
                error: "The model comparison could not be checked before sending.",
                code: "COMPARISON_PREFLIGHT_FAILED",
                traceId,
            },
            { status: 500, headers: { "X-Request-ID": traceId } }
        );
    }
}
