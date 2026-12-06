import { replayMemoryHistoryContext } from "@/lib/memoryHistorySnapshot";
import { appendRouterSearchEvidence, prepareRouterSearch, withGroundedSourceGuidance } from "@/lib/chatRouterPresearch";
import { createGroundedCitationStream } from "@/lib/groundedCitationLinks";
import { createChatSearchObservation, type ChatSearchObservation } from "@/lib/chatSearchObservation";
import { resolveChatRouteSession } from "@/lib/chatRouteSession";
import { scheduledTaskReservationGuard, scheduledTaskSubjectSlotsKeptFree } from "@/lib/scheduledTaskReservationGuard";
import { desktopChatTurnField, desktopDeepResearchEnabled, desktopDriveEnabled, desktopReviewDeepResearchEnabled, desktopReviewPluginEnabled } from "@/lib/nativeBearerGate";
import { readGooglePickerConfig } from "@/lib/googleDrivePickerConfig";
import { desktopResearchAnswerId } from "@/lib/desktopResearchAnswerId";
import { DEEP_RESEARCH_MODEL_ID } from "@/lib/deepResearchModel";
import { DESKTOP_APP_ORIGIN, desktopAttachmentEnabled, desktopConversationWriteProduct } from "@/lib/desktopReadApiContract";
import { copyGeneratedArtifactForRevision, generatedArtifactCopySchema, GeneratedArtifactRevisionError } from "@/lib/generatedArtifactRevision";
import {
    stepCountIs,
    streamText,
    type FilePart,
    type ModelMessage,
    type StepResult,
    type ToolSet,
} from "ai";
import {
    LongContextToolLoopLimitError,
    longContextToolLoopStep,
} from "@/lib/chatLongContextToolLoop";
import { APP_DEFAULTS } from "@/lib/appDefaults";
import { parseChatLocation } from "@tomverse/chat-core";
import { appendChatLocationContext } from "@/lib/chatLocationPrompt";
import {
    buildAttachmentPromptText,
    inertFilename,
    unavailableAttachmentMarker,
    type ExtractedAttachment,
} from "@/lib/attachmentContextPrompt";
import {
    attachmentKindForFormat,
    chatAttachmentMediaTypeAccepted,
    formatByMediaType,
    providerMediaTypeForFormat,
    resolveChatAttachmentFormat,
    type ChatAttachmentFormat,
} from "@/lib/chatAttachmentFormats";
import {
    chatAudioAttachmentEnabled,
    readStoredAudioTranscript,
    resolveRecordingAttachmentId,
    transcribeAudioAttachmentOnce,
} from "@/lib/chatAudioAttachment";
import { CHAT_AUDIO_ATTACHMENT_MAX_BYTES, inspectAudioAttachment } from "@/lib/chatAudioAttachmentCore";
import { decodeAttachmentText } from "@/lib/chatAttachmentText";
import { ChatArchiveError, expandChatArchive } from "@/lib/chatArchive";
import {
    CHAT_ARCHIVE_ERROR_CODES,
    chatArchiveLimits,
} from "@/lib/chatArchiveLimits";
import { totalArchiveExclusions } from "@/lib/chatArchivePlan";
import {
    ChatAttachmentValidationError,
    validateChatAttachmentUpload,
} from "@/lib/chatAttachmentValidation";
import { createHash, randomUUID } from "node:crypto";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import {
    createR2UploadUrl,
    deleteR2Object,
    probeR2Object,
    readR2Object,
    validateR2ObjectMetadata,
    writeR2Object,
} from "@/lib/r2";
import { conversationKindNotSupportedResponse, isChatConversationKind } from "@/lib/conversationKindGuard";
import { prisma } from "@/lib/prisma";
import { enterPinnedDeploymentChat } from "@/lib/pinnedDeploymentRoute";
import {
    classifyPinnedDeployment,
    pinnedRefusalHttp,
    readPinnedDeploymentConfig,
} from "@/lib/pinnedDeploymentExecution";
import {
    canUseModelWithPlan,
    resolveRetiredModelSuccessor,
    modelSupportsImageInput,
    modelSupportsNativePdfInput,
    resolveReplacementModel,
    type AiModel,
} from "@/lib/models";
import { buildTaskProfile } from "@/lib/taskProfileCore";
import {
    isRouterShadowEnabled,
    scheduleRoutingShadowRun,
} from "@/lib/routingShadow";
import { modelReasoningEfforts, modelReasoningEffortSteps, modelWithReasoningEffort, reasoningEffortEnabled, reasoningEffortStepsEnabled } from "@/lib/reasoningEffort";
import { applyLlmModelPick, selectAutoModel } from "@/lib/autoModelSelection";
import { pickAutoModelWithLlm } from "@/lib/autoLlmRouter";
import { readActiveRouterGuidance } from "@/lib/autoLlmRouterGuidance";
import { chatRouterLocationFusionEnabled, existingChatRouterLocationFusionEnabled } from "@/lib/chatRouterLocationFusionEnabled";
import { consumeChatLocationIntentLimit } from "@/lib/chatLocationIntentRateLimit";
import { openRouterLocation, routerLocationDigest, sealRouterLocation, type RouterLocationContinuation } from "@/lib/chatRouterLocationContinuation";
import { claimRouterLocation, consumeRouterLocation, routerLocationRefused, routerLocationResponse, type RouterLocationClaim } from "@/lib/chatRouterLocationPreparation";
import { chatRouterImageHedgeMs, combinedChatImageIntentEnabled, createChatTurnImageRouting } from "@/lib/chatImageIntent";
import { overrideImageRoutingDecisionAsChat, recordImageRoutingDecision } from "@/lib/imageRoutingDecisions";
import {
    latestUserTurnHasAttachments,
    latestUserTurnHasImageAttachment,
    type ChatImageDecision,
} from "@/lib/chatImageIntentCore";
import { CHAT_IMAGE_TURN_CONTENT_PREFIX } from "@/lib/chatImageTurnCore";
import { autoLlmRouterCandidates, isTrivialAutoRouterPrompt, previousAnswerExcerpt, previousAnswerWasCut, withRouterRewrite } from "@/lib/autoLlmRouterCore";
import {
    consumePreviewedPromptRefinerChatExecution,
    previewPromptRefinerChatExecution,
} from "@/lib/promptRefinerChatExecutionStore";
import {
  PromptRefinerChatExecutionError,
  promptRefinerRefusalReasonOf,
  type PromptRefinerRefusalReason,
} from "@/lib/promptRefinerChatExecutionCore";
import { promptRefinerChatExecutionRelease } from "@/lib/promptRefinerChatExecutionRelease";
import { authorizeChatRecoveryScope } from "@/lib/chatDurableRecoveryAccess";
import {
    autoCohortConfig,
    autoInitialReleaseAuthorityRelevant,
    decideAutoCohort,
} from "@/lib/autoCohort";
import { decideDrillOverride } from "@/lib/autoDrillOverride";
import { autoRolloutReadiness } from "@/lib/autoRolloutReadiness";
import { readChatRefinerInitialAutoRouterAuthority } from
    "@/lib/chatRefinerInitialAutoReleaseStore";
import { stickyStateAfterRoutedTurn } from "@/lib/conversationSelectionMode";
import {
    attachmentTokensForModel,
    measureTurnAttachments,
    preflightInputEstimate,
    profileTextFor,
    turnCarriesAttachments,
} from "@/lib/autoDispatchPreflight";
import { resolveModelPricing, type ProviderCallUsage } from "@/lib/modelPricing";
import {
    authoriseDispatch,
    beginInstrumentedDispatch,
    beginRetryAttempt,
    recordFallbackRecovery,
    completeInstrumentedDispatch,
    recordDispatchStarted,
    recordDispatched,
    recordNotDispatched,
    type DispatchInstrumentation,
} from "@/lib/routingDispatchInstrumentation";
import { logChatTurnTiming } from "@/lib/chatTurnTiming";
import { createServerLatency } from "@/lib/responseLatencyServer";
import { createResponseLatencyToken } from "@/lib/responseLatencyToken";
import type {
    RoutingAttemptErrorClass,
    RoutingAttemptOutcome,
    RoutingFailureLayer,
} from "@/lib/routingAttemptStore";
import { getRuntimeModels } from "@/lib/modelRegistry";
import { getActiveAiModel, QWEN_GROUNDED_THINKING_BUDGET, qwenLookupStep } from "@/lib/activeAiModel";
import { catalogueHostRefusalCode } from "@/lib/modelRegistryShared";
import {
    getModelGenerationSettings,
    hasUnsupportedGeminiPrefill,
} from "@/lib/modelGenerationCompatibility";
import {
    ANTHROPIC_PROMPT_CACHE_TTL,
    anthropicPromptCacheApplies,
    type AnthropicPromptCachePath,
} from "@/lib/anthropicPromptCaching";
import {
    getWebSearchCapability,
    nativeSearchIsDispatchable,
    openAiNativeSearchToolCallCeiling,
} from "@/lib/webSearchCapability";
import { reserveTurnSearchCost } from "@/lib/webSearchNativeCostReservation";
import {
    appManagedSearchIsDispatchable,
    appManagedSearchQueryCeiling,
} from "@/lib/webSearchCapability";
import { resolveWebSearchBackendReadiness } from "@/lib/webSearchBackendRuntime";
import {
    APP_MANAGED_WEB_SEARCH_TOOL_NAME,
    buildAppManagedWebSearchTool,
    withGroundedSearchDescription,
} from "@/lib/appManagedWebSearchTool";
import { APP_MANAGED_SEARCH_MAX_STEPS } from "@/lib/chatAttemptExecution";
import { refreshSearchQueryCeilingBreaches } from "@/lib/webSearchCeilingBreachStore";
import {
    recordWebSearchCostRefusal,
    webSearchCostRefusalError,
} from "@/lib/webSearchCostRefusal";
import {
    estimateRequestCredits,
    getWebSearchSurchargeCredits,
} from "@/lib/webSearchCredits";
import { buildWebSearchToolConfig, WEB_SEARCH_TOOL_NAMES } from "@/lib/webSearchToolConfig";
import {
    decideResearchPreviewAdmission,
    researchPreviewGate,
    type ResearchPreviewAdmission,
} from "@/lib/researchPreviewAdmission";
import { createResearchPreviewBudget } from "@/lib/researchPreviewBudget";
import {
    createResearchPreviewExecution,
    ResearchPreviewBudgetExhaustedError,
    ResearchPreviewMissingReportError,
    ResearchPreviewRunStoppedError,
    ResearchPreviewUsageUnknownError,
    researchPreviewInputEstimate,
    researchPreviewInstructions,
    researchPreviewLocale,
    researchPreviewMessages,
} from "@/lib/researchPreviewExecution";
import { buildResearchPreviewMetadata } from "@/lib/researchPreviewMetadata";
import { researchPreviewFeatures } from "@/lib/researchPreviewFeatures";
import { getResearchPreviewAiModel } from "@/lib/researchPreviewModel";
import { hasSearchPath, resolveAttemptSearchPath } from "@/lib/webSearchPath";
import { getRouterRuntimeSignals } from "@/lib/routerRuntimeSignals";
import { normalizeWebSearchExecution } from "@/lib/webSearchExecutionNormalizer";
import { buildChatStreamTrailerChunk } from "@/lib/webSearchStreamTrailer";
import {
    buildChatTurnPrelude,
    buildChatTurnSystemBlocks,
} from "@/lib/chatTurnSystemBlocks";
import { continuationReceipt, deliveryReceipt, CONTINUATION_RECEIPT_HEADER, type ContinuationReceipt } from "@/lib/continuationReceipt";
import { PASSAGE_HEADER } from "@/lib/continuationPassages";
import { serializeContinuationSourcePlan } from "@/lib/continuationSourceManifest";
import { continuationAutoSourceEnabledFromValue } from "@/lib/externalContinuationAccess";
import { loadContinuationTurnSeed, searchContinuationHistory, type ContinuationTurnSeedResult } from "@/lib/externalContinuationService";
import { continuationHistorySearchEnabledFromValue, HISTORY_SOURCE_MAX_BYTES } from "@/lib/continuationHistorySearch";
import { officeRenderingEnabled } from "@/lib/officeRenderer";
import { recordContinuationSeedOutcome } from "@/lib/externalContinuationMetrics";
import {
    buildGeneratedArtifactToolConfig,
    GeneratedArtifactCollector,
    GENERATED_ARTIFACT_MAX_STEPS,
    type ArtifactRevisionSource,
} from "@/lib/generatedArtifactTool";
import { generatedArtifactRevisionEnabled } from "@/lib/generatedArtifactRevisionCore";
import { parseCanonicalWorkbookSpec } from "@/lib/generatedArtifactWorkbookRevision";
import { ArtifactToolCallTracker } from "@/lib/generatedArtifactTurnTracker";
import { ArtifactToolRejectionLog } from "@/lib/generatedArtifactRejectionLog";
import { persistArtifactRows } from "@/lib/generatedArtifactStorage";
import type { ChatStreamArtifact } from "@/lib/generatedArtifactCore";
import { readPublicCompletedChatMessage } from "@/lib/publicChatMessage";
import { prepareProviderMessages, splitProviderInstructions } from "@/lib/chatProviderPrompt";
import { parseClientTimeZone } from "@/lib/chatCurrentDatePrompt";
import { chatTurnSettlement, resolveChatTurnCompletion } from "@/lib/chatTurnCompletion";
import { ERROR_REPORT_TOKEN_HEADER } from "@/lib/errorReportContract";
import { issueChatErrorReportGrant } from "@/lib/traceErrorEvidence";
import { emptyChatObservation, emptyResponseCause, streamFailureGrantInput } from "@/lib/chatStreamErrorReport";
import {
    consumePerplexityResponseCapture,
    consumePerplexityUsage,
    discardPerplexityUsage,
    perplexityUsageHeaders,
} from "@/lib/perplexityUsageCapture";
import type { PerplexityResponseCapture } from "@/lib/perplexityResponseCore";
import {
    DEEP_RESEARCH_DEPTH_PARAMS,
    describeDeepResearchMessages,
    PerplexityDeepResearchError,
    PerplexityDeepResearchMessageError,
    submitDeepResearchJob,
} from "@/lib/perplexityDeepResearch";
import { assertModelRuntimeAvailable } from "@/lib/modelAvailability";
import { CHAT_MAX_STORED_ANSWER_CHARACTERS, parseOmittedEarlierMessages } from "@/lib/chatRequestLimits";
import { OfficeTextOverflowError, parseOfficeSafely } from "@/lib/officeSecurity";
import {
    CHAT_ATTACHMENT_PARSE_CHARACTERS,
    CHAT_MAX_ATTACHMENTS_PER_MESSAGE,
    CHAT_MAX_ATTACHMENT_BYTES,
    CHAT_MAX_TOTAL_ATTACHMENT_BYTES,
    PAST_ATTACHMENT_OMITTED_KIND,
    PAST_ATTACHMENT_OMITTED_TEXT,
    PAST_IMAGE_OMITTED_TEXT,
    PAST_ATTACHMENT_UNDELIVERABLE_TEXT,
    pastTurnAttachmentTokenBudget,
} from "@/lib/chatAttachmentLimits";
import {
    ATTACHMENT_TEXT_CACHE_CATEGORIES,
    attachmentTextCacheEnabled,
    readAttachmentTextCache,
    writeAttachmentTextCache,
} from "@/lib/attachmentTextCache";
import {
    describeImagePayloadLimit,
    claimInConversationOrder,
    messageReadingOrder,
    oldestAttachmentSlots,
} from "@/lib/chatImageBudget";
import { extractLegacyOfficeText, type LegacyOfficeFormatId } from "@/lib/legacyOfficeText";
import { legacyOfficeValidationCode } from "@/lib/chatAttachmentValidation";
import {
    AnimatedImageError,
    describeUnreadPdfPages,
    pdfReadingOutcome,
    pdfTextCharacterBudget,
    type PdfReadingOutcome,
    extractPdfTextWithPagesSafely,
    normalizeImageSafely,
    validatePdfSafely,
    type NormalizableImageMediaType,
} from "@/lib/mediaSecurity";
import {
    extractPdfTextWithMistralOcr,
    MISTRAL_OCR_COST_MICRO_USD_PER_PAGE,
    type MistralOcrResult,
} from "@/lib/mistralOcr";
import { recordInternalProviderUsage } from "@/lib/providerUsageAccounting";
import {
    parseProviderResponseMessages,
    providerContextText,
    serializeProviderResponseMessages,
} from "@/lib/messageProviderContext";
import {
    BoundedBufferError,
    readResponseToBuffer,
} from "@/lib/boundedBuffer";
import {
    acquireChatAccess,
    assertModelAccess,
    assertChatRequestSize,
    ChatAccessError,
    accountChatMaxInputTokens,
    assertUserOperationalAccess,
    chatErrorResponse,
    createChatBudget,
    getChatBudgetReservedCostMicroUsd,
    guestChatMaxInputTokens,
    identifyChatCaller,
    isChatAccessError,
    linkChatReservationProviderRequest,
    readChatJsonBody,
    chatHeartbeatIntervalMs,
    heartbeatChatAccess,
    releaseChatAccess,
    settleChatUsage,
    releaseAttemptProviderBudget,
    reserveAttemptProviderBudget,
    type ChatUsageReservation,
    type ChatAccess,
    validateChatPayload,
} from "@/lib/chatSecurity";
import {
    verifyGuestChatAutoCapability,
    type GuestChatAutoAuthorityPayload,
} from "@/lib/guestChatAutoAuthority";
import {
    convertGuestAutoCreditPrehold,
    isGuestAutoCreditLedgerError,
    markGuestAutoCreditUnknown,
    readGuestAutoCreditState,
    releaseGuestAutoCreditPrehold,
    reserveGuestAutoCreditPrehold,
    type GuestAutoCreditBinding,
    type GuestAutoCreditReleaseReason,
} from "@/lib/guestChatAutoCreditLedger";
import {
    guestAutoCreditCandidateDigest,
    type GuestAutoCreditPrehold,
} from "@/lib/guestChatAutoQuotaCore";
import { selectGuestChatAutoModel } from "@/lib/guestChatAutoSelection";
import {
    GUEST_CHAT_SMART_ADAPTIVE_AUTHORITY_SECRET_ENV,
} from "@/lib/guestChatSmartAdaptiveRelease";
import { readGuestChatSmartAdaptiveRelease } from
    "@/lib/guestChatSmartAdaptiveReleaseStore";
import { refineGuestChatPrompt } from "@/lib/promptRefinerGuestProductService";
import {
    attemptDispatchOptions,
    planAttemptExecution,
} from "@/lib/chatAttemptExecution";
import {
    autoFallbackScope,
    type FallbackScopeRefusal,
} from "@/lib/autoFallbackGate";
import {
    priceAttempt,
    type AttemptPriceSnapshot,
    type AttemptUsage,
} from "@/lib/chatMultiAttemptSettlement";
import {
    routingFailureLayerForSettlement,
    routingOutcomeForSettlement,
} from "@/lib/chatSettlementOutcome";
import {
    decideFallback,
    recoveryAfterFallback,
} from "@/lib/routingFallbackPolicy";
import {
    classifyStreamFailure,
    type StreamFailureClassification,
} from "@/lib/routingStreamFailure";
import {
    FAULT_INJECTION_HEADER,
    decideFaultInjection,
    faultedReader,
} from "@/lib/routingFaultInjection";
import { resolveDeploymentEnvironment } from "@/lib/deploymentEnvironment";
import { buildRoutingRetryChunk } from "@/lib/routingRetrySignal";
import { buildStreamKeepaliveChunk } from "@/lib/chatStreamKeepalive";
import { CHAT_REASONING_DISPLAY_HEADER, withStoredReasoning } from "@/lib/chatReasoningDisplay";
import { chatReasoningDisplayEnabled, createChatReasoningRelay } from "@/lib/chatReasoningRelay";
import { resolveChatStreamKeepalivePlan, resolveManualApexDelayNoticeMs } from "@/lib/chatStreamKeepalivePlan";
import { buildArtifactProgressChunk } from "@/lib/generatedArtifactProgressSignal";
import {
    conversationLockedResponse,
    hasConversationUnlockGrant,
} from "@/lib/conversationLock";
import {
    notifyProviderBudgetIfNeeded,
    recordModelFailure,
    recordModelSuccess,
    recordProviderFailure,
    recordProviderSuccess,
} from "@/lib/providerMonitoring";
import { observeServedProcessingTier } from "@/lib/servedProcessingTier";
import { z } from "zod";
import { buildMcpChatTools, MCP_CHAT_MAX_STEPS } from "@/lib/mcpConnectorChatTool";
import {
    buildProjectChatTools,
    projectToolsAvailable,
    PROJECT_TOOL_MAX_STEPS,
} from "@/lib/projectChatTools";
import { chatUrlReadOffered, withChatReadTools } from "@/lib/chatReadTools";
import { pastChatCitationsUsed } from "@/lib/chatHistoryReference";
import { refusalSettlementUsage, toolLoopRefusal, type ChatToolSlot } from "@/lib/chatToolLoop";
import { projectReceiptSources } from "@/lib/projectSourceAccess";
import { resolveConversationProjectScope } from "@/lib/projectWorkspaceService";
import { projectContextRequiresBundle, type ProjectTurnScope } from "@/lib/projectWorkspaceCore";
import { enqueueNativeChatExtraction, enqueueNativeProjectExtraction } from "@/lib/projectMemoryExtraction";
import { buildMcpProgressChunk } from "@/lib/mcpConnectorProgress";
import { MCP_UNTRUSTED_NOTICE, mcpPreviewEnabled } from "@/lib/mcpConnectorPolicy";
import { sanitizeWebSearchCitations } from "@/lib/webSearchCitations";
import {
    apiSecurityResponse,
    assertMessageCapacity,
    checkMessageCapacity,
    consumeApiRateLimit,
    readLimitedJson,
    reserveDailyUploadBytes,
    type ApiSecurityError,
} from "@/lib/apiSecurity";
import { ensureGuestVerified } from "@/lib/turnstile";
import {
    effectivePlanModelLimit,
    featureNotIncludedResponse,
    getUserBillingPlan,
} from "@/lib/billingEntitlements";
import {
    getOperationalFeatureFlags,
    isAutoExplorationEnabled,
    isExternalContinuationEnabledCached,
    isImageGenerationEnabledCached,
} from "@/lib/appSettings";
import { planAllowsImageGeneration } from "@/lib/imageGenerationAccess";
import { estimateNativeAttachmentTokens } from "@/lib/chatAttachmentTokens";
import {
    estimateImageInputTokens,
    readImageDimensions,
} from "@/lib/chatImageInputTokens";
import { countableChatErrorDetails } from "@/lib/chatRequestRejectionLog";
import {
    messageAttachmentReferenceSchema,
    turnAttachmentHandle,
    type MessageAttachmentReference,
    type TurnAttachmentDescriptor,
} from "@/lib/messageAttachmentCore";
import {
    MessageAttachmentResolveError,
    accountAttachmentPrefix,
    discardUnboundUpload,
    markMessageAttachmentUnavailable,
    registerFinalizedUpload,
    resolveMessageAttachmentReferences,
    type ResolvedAttachment,
} from "@/lib/messageAttachmentStorage";
import {
    ChatLocalFailure,
    ProviderCallRecord,
    beginProviderCall,
    isChatLocalFailure,
    isProviderRequestFailure,
    localDiagnosticCode,
} from "@/lib/chatFailureLayer";
import {
    classifyStorageError,
    isStorageError,
    storageErrorStatus,
} from "@/lib/storageObjectErrors";
import {
    getGuestAttachmentSecret,
    guestAttachmentPrefix,
    isOwnGuestAttachmentKey,
    GUEST_ATTACHMENT_TYPES,
    GUEST_MAX_ATTACHMENT_BYTES,
    GUEST_MAX_ATTACHMENTS_PER_MESSAGE,
} from "@/lib/guestAttachments";
import {
    attachmentIdentity,
    attachmentReferenceKey,
    collapseRepeatedAttachments,
} from "@/lib/chatRepeatedAttachments";
import { isChatCostSafetyCode } from "@/lib/chatCostSafetyCore";
import {
    chatLeaseAcquired,
    chatLeaseReleased,
    chatLeaseStreamPublished,
    chatLeaseTakenByStream,
    chatLeaseToReleaseOnUnwind,
    NO_CHAT_LEASE,
    type ChatLeaseOwnership,
} from "@/lib/chatLeaseOwnershipCore";
import { estimatePromptTokens } from "@/lib/chatTokenEstimate";
import { fitChatOutputToContextWindow } from "@/lib/chatContextWindow";
import {
    ACTIVE_ESTIMATOR_VERSION,
    createTokenEstimateAccumulator,
    getCalibration,
    toReservedInputTokens,
    TOOL_DEFINITION_INPUT_TOKEN_OVERHEAD,
} from "@/lib/chatTokenEstimate";
import { createShadowAccumulator } from "@/lib/tokenEstimateShadow";
import {
    isTokenEstimateShadowEnabled,
    recordShadowReservation,
    SHADOW_CANDIDATE_ESTIMATOR_VERSION,
} from "@/lib/tokenEstimateShadowRecorder";
import { buildChatTurnContext } from "@/lib/chatTurnContext";
import { readPersonalizationTurnBlock } from "@/lib/chatPersonalization";
import { isTemporaryConversationExpired, TEMPORARY_CHAT_EXPIRED } from "@/lib/temporaryChatAccess";
import { verifyingSemanticModes } from "@/lib/semanticRetrievalCore";
import { latestUserPromptText } from "@/lib/chatMemoryContextCore";
import {
    consumeContextBundle,
    verifyChatContextBundle,
} from "@/lib/chatContextBundleService";
import {
    chatResponseAttemptRequestPayloadDigest,
    publicChatResponseAttempt,
} from "@/lib/chatResponseAttemptCore";
import {
    ChatAttemptCapacityError,
    ChatAttemptCasError,
    ChatAttemptIdentityConflictError,
    ChatAttemptScopeError,
    claimChatResponseAttempt,
    peekChatResponseAttempt,
    terminalChatResponseAttempt,
} from "@/lib/chatResponseAttemptPersistence";
import { markMessagesSuperseded, readSupersedesMessageIds, withoutSupersededChatMessages } from "@/lib/chatSupersededMessages";
import { modelContextTranscript } from "@/lib/chatTranscriptRecovery";
import {
    DatabaseWriteOutcomeUnknownError,
    databaseErrorMetadata,
    isDatabaseError,
    runRetryableDatabaseWrite,
} from "@/lib/databaseError";
import {
    createChatResponseAttemptCheckpointWriter,
    type ChatResponseAttemptCheckpointWriter,
} from "@/lib/chatDurableAttemptStream";
import {
    ChatSourceMessageMismatchError,
    verifyDurableChatSourceMessage,
} from "@/lib/chatDurableSourceMessage";
import { scopedMessageId } from "@/lib/messageRequestIdentity";
import { recordMemoryCounter } from "@/lib/memoryMetrics";
import { injectedTokenBucket } from "@/lib/memoryMetricsCore";
import {
    logStreamErrorWithoutContent,
    providerDiagnosticCode,
    safeErrorMessage,
    safeErrorMetadata,
} from "@/lib/providerErrorClassification";
import {
    ATTACHMENT_STORAGE_UNAVAILABLE_CODE,
    ATTACHMENT_UNAVAILABLE_CODE,
} from "@/lib/chatAttachmentErrorCopy";
import {
    DATABASE_RETRY_AFTER_SECONDS,
    DATABASE_TEMPORARILY_UNAVAILABLE_CODE,
    isRetryableDatabaseError,
} from "@/lib/databaseError";

/**
 * Each provider call of a multi-step turn (a tool loop, Research Preview), from
 * the SDK's per-step usage: every call is its own prompt and is settled at the
 * long-context tier that prompt fell in (lib/modelPricing.ts). Undefined for a
 * one-call turn, or when the steps cannot be read -- settlement then keeps to
 * its rule for a summed input.
 */
const providerCallUsage = async (stream: {
    steps: PromiseLike<
        ReadonlyArray<{
            usage: {
                inputTokens?: number;
                outputTokens?: number;
                inputTokenDetails?: {
                    cacheReadTokens?: number;
                    cacheWriteTokens?: number;
                };
            };
        }>
    >;
}): Promise<ProviderCallUsage[] | undefined> => {
    try {
        const steps = await stream.steps;
        if (steps.length < 2) return undefined;
        // All or nothing: a step without its own counts would price as zero,
        // so the turn then settles on its totals instead.
        const counted = (value: number | undefined) =>
            Number.isSafeInteger(value) && value! >= 0;
        if (
            !steps.every(
                (step) => counted(step.usage.inputTokens) && counted(step.usage.outputTokens)
            )
        ) {
            return undefined;
        }
        // Each call's own cache split too: calls differ in how much of their
        // prompt was cached, and the turn's cost is the sum of each call's.
        return steps.map((step) => ({
            inputTokens: Math.max(0, step.usage.inputTokens ?? 0),
            outputTokens: Math.max(0, step.usage.outputTokens ?? 0),
            cachedInputTokens: Math.max(0, step.usage.inputTokenDetails?.cacheReadTokens ?? 0),
            cacheWriteInputTokens: Math.max(
                0,
                step.usage.inputTokenDetails?.cacheWriteTokens ?? 0
            ),
        }));
    } catch {
        return undefined;
    }
};

/**
 * Paid OCR calls under way in this process, keyed by account, file content and
 * page selection. Review sends one request per panel with the same files; a
 * panel that arrives while another is reading the file waits for that result
 * instead of paying for the pages again. Never shared between accounts.
 */
const pdfOcrInFlight = new Map<string, Promise<MistralOcrResult | null>>();

const MAX_ATTACHMENTS = CHAT_MAX_ATTACHMENTS_PER_MESSAGE;
// Every request resends the full conversation history, so this bounds how many
// earlier files one turn walks. Raised from 30 with the 10-file message limit
// (2026-11-18): an earlier file whose text is cached (lib/attachmentTextCache.ts)
// is one small read, not a fetch and re-parse, and the byte total still bounds
// whatever is read whole. See MAX_ATTACHMENTS for the per-send cap.
const MAX_CONVERSATION_ATTACHMENTS = 100;
// Guests resend their whole local history on every turn too, so this bounds
// how much ephemeral storage one guest chat can force the server to re-read.
// Far below the account ceiling on purpose: a guest chat is a trial, not an
// archive.
const GUEST_MAX_CONVERSATION_ATTACHMENTS = 5;
const MAX_ATTACHMENT_SIZE = CHAT_MAX_ATTACHMENT_BYTES;
const MAX_TOTAL_ATTACHMENT_SIZE = CHAT_MAX_TOTAL_ATTACHMENT_BYTES;
const MAX_STORED_MESSAGE_CHARACTERS = CHAT_MAX_STORED_ANSWER_CHARACTERS;
type IncomingAttachment = {
    name?: unknown;
    mediaType?: unknown;
    /**
     * A guest's own ephemeral object, whose key is derived from their signed
     * guest identity and is therefore self-authorising. Signed-in callers do
     * not send this and are refused if they do -- they name an opaque id and
     * the server resolves the key (docs/policy/user-attachment-persistence.md).
     */
    objectKey?: unknown;
    /** A `MessageAttachment` already bound to one of the caller's messages. */
    attachmentId?: unknown;
    /** A finalised upload that has not been bound to a message yet. */
    uploadId?: unknown;
    data?: unknown;
    kind?: unknown;
};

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

const isClosedStreamControllerError = (error: unknown) => {
    const metadata = safeErrorMetadata(error);
    return (
        metadata.code === "ERR_INVALID_STATE" &&
        safeErrorMessage(error)?.toLowerCase().includes("controller is already closed") ===
            true
    );
};

const logRequestError = (
    event: string,
    traceId: string,
    error: unknown,
    modelId?: string,
    // Non-sensitive request shape only (roles, counts). Never message content.
    details?: Record<string, unknown>
) => {
    console.error(
        JSON.stringify({
            event,
            traceId,
            modelId,
            ...safeErrorMetadata(error),
            ...details,
        })
    );
};

/**
 * Refusals owed a `chat_request_rejected` line, keyed by the response carrying
 * them. `POST` writes the line for the response that actually leaves, so a
 * refusal replaced on its way out is not reported under a code nobody received.
 */
const rejectionsToLog = new WeakMap<
    Response,
    { code: string; status: number; details?: Readonly<Record<string, unknown>> }
>();

/** For a path that already wrote its own line for this trace. */
const withoutRejectionLine = (response: Response) => {
    rejectionsToLog.delete(response);
    return response;
};

/** For a refusal built elsewhere, whose code is only in its body. */
const withRejectionLine = async (response: Response) => {
    const body = (await response.clone().json().catch(() => null)) as { code?: unknown } | null;
    rejectionsToLog.set(response, {
        code: typeof body?.code === "string" ? body.code : "UNKNOWN",
        status: response.status,
    });
    return response;
};

const tracedJsonError = (
    error: string,
    code: string,
    status: number,
    traceId: string,
    details?: Record<string, unknown>,
    grantContext?: {
        phase?: string;
        /** One of CHAT_FAILURE_LAYERS. Absent means "not recorded". */
        failureLayer?: string | null;
        storageStatus?: number | null;
        provider?: string | null;
        modelId?: string | null;
        retryable?: boolean | null;
        error?: unknown;
    }
) => {
    // Central error-report grant issuance for this route's JSON errors. The
    // traceId here is always this route's own randomUUID (server_generated);
    // the grant signs it so the feedback endpoint can tell a genuine server
    // error report from a typed-in trace string. Header-only on purpose: the
    // body contract stays byte-identical for existing consumers.
    const grant = issueChatErrorReportGrant({
        traceId,
        routeClass: "chat",
        errorCode: code,
        httpStatus: status,
        ...(grantContext || {}),
    });
    const response = new Response(JSON.stringify({ error, code, traceId, ...(details ? { details } : {}) }), {
        status,
        headers: {
            "Content-Type": "application/json",
            "Cache-Control": "private, no-store",
            "X-Request-ID": traceId,
            ...(grant.errorReportToken
                ? { [ERROR_REPORT_TOKEN_HEADER]: grant.errorReportToken }
                : {}),
        },
    });
    rejectionsToLog.set(response, { code, status, details });
    return response;
};
/**
 * Everything this route used to answer from four hand-kept literals now comes
 * from `lib/chatAttachmentFormats.ts`. The sets below are views onto that
 * table, not a second copy of it -- adding a format must not require an edit
 * here.
 */
const isImageAttachmentMediaType = (mediaType: string) =>
    formatByMediaType(mediaType)?.category === "image";

const GOOGLE_EXPORT_TYPES: Record<
    string,
    { mediaType: string; extension: string; kind: "file" | "text" }
> = {
    "application/vnd.google-apps.document": {
        mediaType: "text/plain",
        extension: "txt",
        kind: "text",
    },
    "application/vnd.google-apps.spreadsheet": {
        mediaType:
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        extension: "xlsx",
        kind: "file",
    },
    "application/vnd.google-apps.presentation": {
        mediaType:
            "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        extension: "pptx",
        kind: "file",
    },
};
const uploadPreparationSchema = z.union([
    generatedArtifactCopySchema,
    z
        .object({
            action: z.literal("google-drive-import"),
            fileId: z.string().regex(/^[A-Za-z0-9_-]+$/).max(256),
            name: z.string().trim().min(1).max(120),
            mediaType: z.string().refine((value) => Object.hasOwn(GOOGLE_EXPORT_TYPES, value)),
            accessToken: z.string().min(1).max(4096),
        })
        .strict(),
    z
        .object({
            action: z.undefined().optional(),
            name: z.string().trim().min(1).max(120),
            mediaType: z
                .string()
                .refine((value) => chatAttachmentMediaTypeAccepted(value, { audio: chatAudioAttachmentEnabled() })),
            size: z.number().int().positive().max(MAX_ATTACHMENT_SIZE),
        })
        .strict(),
]);
// The composer discards a draft attachment by the id the finalisation step
// gave it, never by a storage key. There is nothing for a caller to guess and
// nothing for one to enumerate.
const deleteAttachmentSchema = z
    .object({
        uploadId: z.string().trim().min(1).max(64),
    })
    .strict();
const finalizeAttachmentSchema = z
    .object({
        key: z.string().min(1).max(512),
        name: z.string().trim().min(1).max(200),
        mediaType: z.string().refine((value) => chatAttachmentMediaTypeAccepted(value, { audio: chatAudioAttachmentEnabled() })),
        size: z.number().int().positive().max(MAX_ATTACHMENT_SIZE),
    })
    .strict();

const sanitizeFilename = (filename: string) => {
    const safe = filename
        .normalize("NFKC")
        .replace(/[^\p{L}\p{N}._-]+/gu, "-")
        .replace(/^-+|-+$/g, "")
        .slice(-120);

    return safe || "attachment";
};

const createAttachmentKey = (email: string, name: string) => {
    const date = new Date().toISOString().slice(0, 10);
    return `${accountAttachmentPrefix(email)}${date}/${randomUUID()}-${sanitizeFilename(name)}`;
};

export async function GET() {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email || !session.user.id) {
        return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!(await getOperationalFeatureFlags()).attachmentsEnabled) {
        return Response.json(
            { error: "Attachments are temporarily disabled for operational maintenance." },
            { status: 503 }
        );
    }
    const billingPlan = await getUserBillingPlan(session.user.id);
    if (!billingPlan.allowAttachments) {
        return featureNotIncludedResponse("attachments");
    }

    const config = readGooglePickerConfig();
    if (!config) {
        return Response.json(
            { error: "Google Picker is not configured." },
            { status: 503 }
        );
    }

    return Response.json(config);
}

export async function PUT(req: Request) {
    const routeAuth = await resolveChatRouteSession(req);
    if (routeAuth.response) return routeAuth.response;
    const session = routeAuth.session;
    const userId = session?.user?.id;
    if (!session?.user?.email || !userId) {
        return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    try {
        if (!(await getOperationalFeatureFlags()).attachmentsEnabled) {
            return Response.json(
                { error: "Attachments are temporarily disabled for operational maintenance." },
                { status: 503 }
            );
        }
        const billingPlan = await getUserBillingPlan(userId);
        if (!billingPlan.allowAttachments) {
            return featureNotIncludedResponse("attachments");
        }
        await consumeApiRateLimit(req, userId, "upload-prepare", {
            minute: 10,
            day: 200,
        });
        const body = await readLimitedJson(
            req,
            16 * 1024,
            uploadPreparationSchema
        );
        if (req.headers.get("origin") === DESKTOP_APP_ORIGIN && body.action !== undefined &&
            (body.action !== "google-drive-import" || !desktopDriveEnabled() || !readGooglePickerConfig())) {
            return Response.json({ error: "This Desktop attachment source is unavailable." }, { status: 400 });
        }
        if (body.action === "generated-artifact-copy") {
            const registered = await copyGeneratedArtifactForRevision({
                ...body,
                userId,
                email: session.user.email,
                request: req,
                maxBytes: MAX_ATTACHMENT_SIZE,
                reserveBytes: (bytes) => reserveDailyUploadBytes(userId, bytes),
            });
            return Response.json(registered, { headers: { "Cache-Control": "private, no-store" } });
        }
        if (body.action === "google-drive-import") {
            const fileId = body.fileId;
            const name = body.name;
            const sourceMediaType = body.mediaType;
            const accessToken = body.accessToken;
            const exportType = GOOGLE_EXPORT_TYPES[sourceMediaType];

            if (
                !exportType ||
                !name ||
                !/^[A-Za-z0-9_-]+$/.test(fileId) ||
                !accessToken ||
                accessToken.length > 4096
            ) {
                return Response.json(
                    { error: "Invalid Google Drive file." },
                    { status: 400 }
                );
            }

            const exportUrl = new URL(
                `https://www.googleapis.com/drive/v3/files/${fileId}/export`
            );
            exportUrl.searchParams.set("mimeType", exportType.mediaType);
            const exportResponse = await fetch(exportUrl, {
                headers: { Authorization: `Bearer ${accessToken}` },
                cache: "no-store",
            });
            if (!exportResponse.ok) {
                return Response.json(
                    { error: "Google Drive export failed." },
                    { status: exportResponse.status === 401 ? 401 : 502 }
                );
            }

            let exportedFile: Buffer;
            try {
                exportedFile = await readResponseToBuffer(
                    exportResponse,
                    MAX_ATTACHMENT_SIZE
                );
            } catch (error) {
                if (error instanceof BoundedBufferError) {
                    return Response.json(
                        { error: "Exported file is too large." },
                        { status: 400 }
                    );
                }
                throw error;
            }
            if (
                exportedFile.byteLength === 0 ||
                exportedFile.byteLength > MAX_ATTACHMENT_SIZE
            ) {
                return Response.json(
                    { error: "Exported file is empty or too large." },
                    { status: 400 }
                );
            }

            const baseName =
                name.replace(/\.(gdoc|gsheet|gslides)$/i, "") || "google-file";
            const exportedName = `${baseName}.${exportType.extension}`;
            const key = createAttachmentKey(
                session.user.email,
                exportedName
            );
            await reserveDailyUploadBytes(userId, exportedFile.byteLength);
            await writeR2Object(
                key,
                exportedFile,
                exportType.mediaType
            );
            await validateR2ObjectMetadata(key, {
                maxBytes: MAX_ATTACHMENT_SIZE,
                expectedContentType: exportType.mediaType,
                expectedSize: exportedFile.byteLength,
            });

            // A Drive import is an upload that happened server-side, so it
            // ends the same way an ordinary one does: with an opaque id, and
            // without the key (docs/policy/user-attachment-persistence.md).
            const registered = await registerFinalizedUpload({
                userId,
                objectKey: key,
                ownPrefix: accountAttachmentPrefix(session.user.email),
                name: exportedName,
                mediaType: exportType.mediaType,
                size: exportedFile.byteLength,
                kind: exportType.kind,
            });

            return Response.json({
                uploadId: registered.uploadId,
                name: registered.name,
                mediaType: registered.mediaType,
                size: registered.size,
                kind: registered.kind,
            }, { headers: { "Cache-Control": "private, no-store" } });
        }

        const name = body.name;
        const mediaType = body.mediaType;
        const size = body.size;

        // The name and the declared type have to agree, here and not only at
        // send: the presigned URL that follows fixes the object's stored
        // Content-Type, so a disagreement accepted now becomes an object that
        // fails its own read later, minutes after the person moved on.
        const preparedFormat = resolveChatAttachmentFormat({
            filename: name,
            declaredMediaType: mediaType,
            audio: chatAudioAttachmentEnabled(),
        });
        if (
            !name ||
            !preparedFormat ||
            preparedFormat.mediaType !== mediaType ||
            // An iWork file is only ever laid out by the renderer, so without
            // it there is nothing to do with one: refused at upload rather
            // than stored and found useless at send.
            (preparedFormat.category === "iwork" && !officeRenderingEnabled())
        ) {
            return Response.json(
                { error: "Unsupported attachment.", code: "UNSUPPORTED_ATTACHMENT_TYPE" },
                { status: 400 }
            );
        }
        if (
            !Number.isFinite(size) || size <= 0 || size > MAX_ATTACHMENT_SIZE ||
            // The transcription provider's own per-file ceiling is lower.
            (preparedFormat.category === "audio" && size > CHAT_AUDIO_ATTACHMENT_MAX_BYTES)
        ) {
            return Response.json(
                { error: "Attachment is too large." },
                { status: 400 }
            );
        }

        const key = createAttachmentKey(session.user.email, name);
        await reserveDailyUploadBytes(userId, size);
        const uploadUrl = await createR2UploadUrl(key, mediaType, size);

        return Response.json({
            key,
            uploadUrl,
            uploadHeaders: {
                "Content-Type": mediaType,
            },
        });
    } catch (error) {
        const securityResponse = apiSecurityResponse(error);
        if (securityResponse) return securityResponse;
        if (error instanceof GeneratedArtifactRevisionError || error instanceof ChatAttachmentValidationError) {
            return Response.json({ error: "Failed to prepare attachment.", code: error.code }, { status: error.status });
        }
        console.error("R2 upload URL creation failed:", { name: error instanceof Error ? error.name : "UnknownError" });
        return Response.json(
            { error: "Failed to prepare attachment upload." },
            { status: 500 }
        );
    }
}

export async function PATCH(req: Request) {
    const routeAuth = await resolveChatRouteSession(req);
    if (routeAuth.response) return routeAuth.response;
    const session = routeAuth.session;
    const userId = session?.user?.id;
    if (!session?.user?.email || !userId) {
        return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    try {
        if (!(await getOperationalFeatureFlags()).attachmentsEnabled) {
            return Response.json(
                { error: "Attachments are temporarily disabled for operational maintenance." },
                { status: 503 }
            );
        }
        const billingPlan = await getUserBillingPlan(userId);
        if (!billingPlan.allowAttachments) {
            return featureNotIncludedResponse("attachments");
        }
        await consumeApiRateLimit(req, userId, "upload-finalize", {
            minute: 20,
            day: 300,
        });
        const { key, name, mediaType, size } = await readLimitedJson(
            req,
            8 * 1024,
            finalizeAttachmentSchema
        );
        const userPrefix = accountAttachmentPrefix(session.user.email);

        if (!key.startsWith(userPrefix)) {
            return Response.json({ error: "Forbidden" }, { status: 403 });
        }

        const validated = await validateR2ObjectMetadata(key, {
            maxBytes: MAX_ATTACHMENT_SIZE,
            expectedContentType: mediaType,
            expectedSize: size,
        });

        // Metadata is a claim the uploader made. This step used to stop here,
        // so the first thing that looked at an actual byte was the send that
        // happened minutes later -- and a corrupt PDF, a renamed executable or
        // an animated GIF surfaced as a failed chat turn rather than a
        // rejected file. The object is read back and put through the same
        // parsers the guest path has always run.
        const format = formatByMediaType(mediaType, { audio: chatAudioAttachmentEnabled() });
        if (!format) {
            return Response.json(
                { error: "Unsupported attachment.", code: "UNSUPPORTED_ATTACHMENT_TYPE" },
                { status: 400 }
            );
        }

        let uploaded: Buffer;
        try {
            uploaded = await readR2Object(key, {
                maxBytes: MAX_ATTACHMENT_SIZE,
                expectedContentType: mediaType,
            });
        } catch (error) {
            await deleteR2Object(key).catch(() => {});
            if (error instanceof BoundedBufferError) {
                return Response.json(
                    { error: "Uploaded attachment failed validation.", code: "ATTACHMENT_TYPE_MISMATCH" },
                    { status: 400 }
                );
            }
            throw error;
        }

        let inspection;
        try {
            inspection = await validateChatAttachmentUpload({
                buffer: uploaded,
                format,
                scope: "account",
            });
        } catch (error) {
            // An object that failed its own contents check is removed rather
            // than left for the sweep: it is unusable, it counts against the
            // account's stored bytes, and leaving it there while telling the
            // person the upload failed is two different answers.
            await deleteR2Object(key).catch((cleanupError) =>
                console.error("Attachment cleanup after failed validation failed:", {
                    cleanupError,
                })
            );
            if (error instanceof ChatAttachmentValidationError) {
                return Response.json(
                    { error: "Uploaded attachment failed validation.", code: error.code },
                    { status: error.status }
                );
            }
            if (error instanceof ChatArchiveError) {
                return Response.json(
                    { error: "The archive could not be read.", code: error.code },
                    { status: error.status }
                );
            }
            throw error;
        }

        /*
          The step that ends the browser's involvement with storage.

          Everything after this names the upload by the opaque id below -- the
          send, the pre-save that binds it to a message, a retry, a template
          lookup. The key is not returned, so nothing downstream has to decide
          whether a key in a request body can be believed
          (docs/policy/user-attachment-persistence.md).

          The size and the kind recorded are the ones this step established --
          storage's measured size and the format table's own reading of the
          file -- not the ones the client declared.
        */
        const registered = await registerFinalizedUpload({
            userId,
            objectKey: key,
            ownPrefix: userPrefix,
            name,
            mediaType,
            size: validated.size,
            kind: attachmentKindForFormat(format),
        });

        return Response.json({
            uploadId: registered.uploadId,
            name: registered.name,
            mediaType: registered.mediaType,
            size: registered.size,
            kind: registered.kind,
            // Counts only -- an entry path is text the uploader chose, and a
            // response is not a place to echo it back.
            ...(inspection.archive ? { archive: inspection.archive } : {}),
        });
    } catch (error) {
        const securityResponse = apiSecurityResponse(error);
        if (securityResponse) return securityResponse;
        if (error instanceof BoundedBufferError) {
            return Response.json(
                { error: "Uploaded attachment failed validation.", code: "ATTACHMENT_TYPE_MISMATCH" },
                { status: 400 }
            );
        }

        console.error("R2 attachment finalization failed:", error);
        return Response.json(
            { error: "Failed to finalize attachment upload." },
            { status: 500 }
        );
    }
}

export async function DELETE(req: Request) {
    const routeAuth = await resolveChatRouteSession(req);
    if (routeAuth.response) return routeAuth.response;
    const session = routeAuth.session;
    const userId = (session?.user as { id?: string } | undefined)?.id;
    if (!session?.user?.email || !userId) {
        return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    try {
        await consumeApiRateLimit(req, userId, "attachment-delete", {
            minute: 30,
            day: 500,
        });
        const { uploadId } = await readLimitedJson(
            req,
            4 * 1024,
            deleteAttachmentSchema
        );

        /*
          Removing a file from the *composer*, which is not the same act as
          removing it from a message that was already sent. An upload a message
          references is kept and reported as such: the user is editing a draft,
          and a stored turn whose attachment card pointed at nothing would be
          the failure this whole feature exists to remove
          (docs/policy/user-attachment-persistence.md).

          Ownership is part of the lookup rather than a comparison afterwards,
          so another account's id is simply not found -- and the 204 says the
          draft no longer has that file either way.
        */
        const outcome = await discardUnboundUpload({ userId, uploadId });
        if (outcome.kept) {
            return Response.json(
                { kept: true, reason: "ATTACHMENT_ALREADY_SENT" },
                { status: 200 }
            );
        }
        return new Response(null, { status: 204 });
    } catch (error) {
        const securityResponse = apiSecurityResponse(error);
        if (securityResponse) return securityResponse;

        console.error("R2 attachment deletion failed:", error);
        return Response.json(
            { error: "Failed to delete attachment." },
            { status: 500 }
        );
    }
}

export async function POST(req: Request) {
    const traceId = randomUUID();
    // Filled in the moment ensureGuestVerified() passes a fresh token. Every
    // response that leaves this handler afterwards -- the streaming success,
    // the deep-research handoff, and every later 4xx/5xx (rate limit,
    // concurrency, credits, provider budget) -- must carry the grant cookie.
    // Appending it here, on whatever Response the inner handler produced, is
    // what guarantees no return path can forget it: a guest whose challenge
    // was accepted must never be asked to solve another one just because the
    // request then failed a different gate. Verification failures never set
    // this (ensureGuestVerified throws before assigning), so a rejected token
    // still earns nothing.
    const verificationGrant: { setCookie?: string } = {};
    const rejectionLogFields: { read?: () => Record<string, unknown> } = {};
    const continuation: { receipt?: ContinuationReceipt } = {};
    const response = await handleChatPost(req, traceId, verificationGrant, rejectionLogFields, continuation);
    if (continuation.receipt) response.headers.set(CONTINUATION_RECEIPT_HEADER, JSON.stringify(deliveryReceipt(continuation.receipt)));
    const rejection = rejectionsToLog.get(response);
    if (rejection) {
        // Every refusal, so a reported trace always has a line to find. Validation
        // refusals -- an over-long context, a malformed transcript -- used to
        // leave nothing at all: they are neither cost-safety codes nor limit
        // decisions, and the trace a person reported pointed at an empty log.
        console.warn(
            JSON.stringify({
                event: "chat_request_rejected",
                phase: "chat_request",
                traceId,
                code: rejection.code,
                status: rejection.status,
                ...rejectionLogFields.read?.(),
                // Numbers and flags only. Some refusals name the files they are
                // about, and a file name is the user's content.
                ...countableChatErrorDetails(rejection.details),
                timestamp: new Date().toISOString(),
            })
        );
    }
    if (verificationGrant.setCookie) {
        try {
            // append, not set: the response may already carry the guest
            // identity cookie (accessGrant.setCookie below), and both must
            // survive.
            response.headers.append("Set-Cookie", verificationGrant.setCookie);
        } catch (error) {
            // This is the last statement standing between a finished response
            // and its caller, and it is outside the handler's try -- so a
            // throw here does not just lose the answer, it drops a stream that
            // is still holding a concurrency slot, with nothing left to
            // release it but the fifteen-minute reconciliation. The grant is
            // built by the server from a signed token, so a value `Headers`
            // refuses is a bug rather than a condition; the cost of that bug
            // must not be the caller's answer and their slot. They solve one
            // more challenge instead, and this line is how anyone finds out.
            logRequestError("chat_verification_grant_cookie_rejected", traceId, error);
        }
    }
    return response;
}

async function handleChatPost(
    req: Request,
    traceId: string,
    verificationGrant: { setCookie?: string },
    rejectionLogFields: { read?: () => Record<string, unknown> },
    continuation: { receipt?: ContinuationReceipt }
): Promise<Response> {
    // CHAT-LATENCY-01. The start of every server-side duration this turn
    // reports (lib/chatTurnTiming.ts).
    const requestReceivedAt = Date.now();
    const latency = createServerLatency(traceId);
    let mcpConnector: Awaited<ReturnType<typeof buildMcpChatTools>> | null = null;
    // Project workspace: project_search / project_read, priced like MCP tools.
    let projectTools: ChatToolSlot | null = null;
    // Pages read and past chats used by read_url / search_past_chats (lib/chatReadTools.ts).
    let chatReadCitations: () => Array<{ url: string; title?: string; sourceProvider?: string }> = () => [];
    // One timing line per turn, whichever path ends it: the stream's
    // settlement or the request failure path below. Shared, so a turn that
    // settled and then threw on its way out is not written twice.
    let turnTimingLogged = false;
    // The provider's finish reason, once the stream reported one: the timing
    // line uses it to say why an empty or failed turn had no answer.
    let turnFinishReason: string | null = null;
    let presearchPreparationArm: "sequential" | "overlap" | undefined;
    // Who holds the concurrency slot right now. The failure path at the bottom
    // asks this rather than a boolean, because "the request no longer holds it"
    // covers both a clean handoff to the stream and a stream that was built and
    // never published -- and only the second is a slot nobody will free.
    let leaseOwnership: ChatLeaseOwnership = NO_CHAT_LEASE;
    // Declared out here so the failure path can stop the renewal timer even
    // when the stream was never built: an interval left running would keep
    // renewing a lease no request owns any more.
    let stopLeaseHeartbeat: (() => void) | null = null;
    let usageReservation: ChatUsageReservation | null = null;
    type GuestAutoRun = {
        access: ChatAccess;
        binding: GuestAutoCreditBinding;
        prehold: GuestAutoCreditPrehold;
        conversionStarted: boolean;
        conversionKnownRolledBack: boolean;
        converted: boolean;
        unknownMarked: boolean;
        unknownDispositionAttempted: boolean;
        unknownReceiptChecked: boolean;
    };
    let guestAutoRun: GuestAutoRun | null = null;
    const retainGuestAutoUnknownOnce = async (
        run: GuestAutoRun,
        boundary: Parameters<typeof markGuestAutoCreditUnknown>[0]["boundary"]
    ): Promise<Awaited<ReturnType<typeof readGuestAutoCreditState>>> => {
        if (run.unknownDispositionAttempted) return null;
        // The local terminal flag closes browser retry immediately. It is not
        // evidence that the durable write committed, so keep a separate
        // single-attempt fence and always follow that one write with one
        // content-free receipt read.
        run.unknownMarked = true;
        run.unknownDispositionAttempted = true;
        try {
            await markGuestAutoCreditUnknown({
                access: run.access,
                binding: run.binding,
                observationId: randomUUID(),
                boundary,
            });
        } catch (unknownError) {
            logRequestError(
                "guest_auto_credit_unknown_mark_failed",
                traceId,
                unknownError,
                dispatchModelIdForLog
            );
        }
        run.unknownReceiptChecked = true;
        try {
            return await readGuestAutoCreditState({
                subjectKey: run.access.subjectKey,
                authorityId: run.binding.authority.authorityId,
            });
        } catch (receiptError) {
            logRequestError(
                "guest_auto_unknown_receipt_read_failed",
                traceId,
                receiptError,
                dispatchModelIdForLog
            );
            return null;
        }
    };
    const retainGuestAutoUnknown = async (
        run: GuestAutoRun,
        boundary: Parameters<typeof markGuestAutoCreditUnknown>[0]["boundary"]
    ): Promise<void> => {
        const receipt = await retainGuestAutoUnknownOnce(run, boundary);
        if (receipt?.status !== "guest_auto_unknown") {
            logRequestError(
                "guest_auto_unknown_receipt_unconfirmed",
                traceId,
                new Error("Guest Auto unknown receipt was not confirmed."),
                dispatchModelIdForLog
            );
        }
    };
    const releaseKnownUndispatchedGuestAutoPrehold = async (
        reason: GuestAutoCreditReleaseReason = "refiner_confirmed_undispatched"
    ): Promise<boolean> => {
        const run = guestAutoRun;
        if (!run || run.converted || run.unknownMarked) return true;
        try {
            await releaseGuestAutoCreditPrehold({
                access: run.access,
                binding: run.binding,
                proofId: randomUUID(),
                reason,
            });
            guestAutoRun = null;
            return true;
        } catch (releaseError) {
            logRequestError(
                "guest_auto_credit_prehold_release_failed",
                traceId,
                releaseError,
                dispatchModelIdForLog
            );
            // The release may have committed even though its response was
            // lost. Never retry it. A distinct idempotent unknown disposition
            // attempt followed by one content-free receipt read covers both
            // outcomes: released stays known; every other outcome keeps the
            // hold terminal and unavailable to a fresh paid turn.
            const receipt = await retainGuestAutoUnknownOnce(run, "settlement");
            if (receipt?.status === "guest_auto_released") {
                guestAutoRun = null;
                return true;
            }
            if (receipt?.status !== "guest_auto_unknown") {
                logRequestError(
                    "guest_auto_credit_release_receipt_unconfirmed",
                    traceId,
                    new Error("Guest Auto release receipt was not confirmed."),
                    dispatchModelIdForLog
                );
            }
            return false;
        }
    };
    const returnKnownUndispatchedGuestAutoRefusal = async (
        response: Response,
        reason: GuestAutoCreditReleaseReason = "refiner_confirmed_undispatched"
    ): Promise<Response> => {
        if (!(await releaseKnownUndispatchedGuestAutoPrehold(reason))) {
            return tracedJsonError(
                "Guest Smart Adaptive could not verify this turn. No retry was attempted.",
                "GUEST_AUTO_OUTCOME_UNKNOWN",
                503,
                traceId
            );
        }
        return response;
    };
    type DurableAttempt = {
        userId: string;
        assistantMessageId: string;
        sourceUserMessageId: string;
        ownerId: string;
        revision: number;
        partialContent: string;
    };
    let durableAttempt: DurableAttempt | null = null;
    let durableCheckpointWriter: ChatResponseAttemptCheckpointWriter | null = null;
    let durableAttemptAdmissionConsumed = false;
    let persistenceSourceUserMessageId: string | undefined;
    // Hoisted so the outer catch can close the attempt. A provider that
    // refuses the call leaves an attempt that was prepared and never
    // dispatched, and an attempt stuck at `pending` is one the reliability
    // numbers cannot classify.
    let dispatchRecord: DispatchInstrumentation = null;
    // The model this request tried to run, for the outer failure path.
    //
    // Set to the requested id as soon as one is parsed, so a failure before
    // routing still names something, then narrowed to the effective model once
    // the Router has decided. Provider health is only meaningful about the
    // model that was actually going to be called: pairing the requested id
    // with the effective provider -- which is what this used to do on a routed
    // turn -- credits an outage to a model nobody dispatched.
    let dispatchModelIdForLog: string | undefined;
    let dispatchProviderForLog: AiModel["provider"] | undefined;
    /**
     * Proof that a request actually left this process for a provider.
     *
     * `dispatchProviderForLog` above says which provider this turn *would*
     * use, and it is set as soon as the model resolves -- hundreds of lines
     * before anything is sent. The outer catch used to read it as if it meant
     * a call had happened, so a storage 404 raised while building the prompt
     * was recorded as that provider's failure, counted against its health, and
     * made every model in the conversation fail with no way to clear it.
     *
     * This is null until `beginProviderCall` constructs the record, and only
     * that wrapper can. A non-null value here is a structural fact, not a flag
     * somebody remembered to set (lib/chatFailureLayer.ts).
     */
    let providerCall: ProviderCallRecord | null = null;
    let presearchForSettlement: ReturnType<typeof buildAppManagedWebSearchTool> | null = null;
    /**
     * Set the moment this request starts a paid external call that a resend
     * must not repeat: a paid OCR page or a Deep Research submission. (A
     * pre-answer web search is tracked by `presearchForSettlement`'s own request
     * count; Auto's router and image classification are deliberately not here,
     * see the catch.) The catch never answers such a request with the
     * retryable DATABASE_TEMPORARILY_UNAVAILABLE.
     */
    let paidExternalWorkStarted = false as boolean;
    let providerBudgetNotice: Promise<void> | undefined;
    let searchObservation: ChatSearchObservation | undefined;
    /**
     * Who this turn was for, hoisted for the catch.
     *
     * `access` is resolved inside the try and a refusal thrown after it has to
     * be recorded from outside, against the subject it was refused for. Left
     * null until identity exists, so a request refused before that records as
     * unknown rather than as somebody.
     */
    type RefusalSubject = {
        subjectKey: string;
        userId: string | null;
        plan: string | null;
    };
    let refusalSubjectForLog: RefusalSubject | null = null;
    /**
     * The request's shape, for the one line every refusal leaves behind.
     * Counts only -- never text, file names or ids -- so the line says how
     * big the turn was without saying what was in it.
     */
    let refinerRefusalReasonForLog: PromptRefinerRefusalReason | null = null;
    let requestShapeForLog: {
        messageCount: number;
        attachmentCount: number;
        imageAttachmentCount: number;
    } | null = null;
    // Log-only: the response cannot say which of stale and expired this was.
    let contextRefusalReasonForLog: "stale" | "expired" | "already_consumed" | null = null;
    rejectionLogFields.read = () => ({
        modelId: dispatchModelIdForLog ?? null,
        plan: refusalSubjectForLog?.plan ?? null,
        ...(requestShapeForLog ?? {}),
        // A closed list, so a refused Refiner decision says why.
        ...(refinerRefusalReasonForLog ? { reason: refinerRefusalReasonForLog } : {}),
        ...(contextRefusalReasonForLog ? { refusalReason: contextRefusalReasonForLog } : {}),
    });
    try {
        assertChatRequestSize(req);
        const routeAuth = await resolveChatRouteSession(req);
        if (routeAuth.response) return routeAuth.response;
        const session = routeAuth.session;
        const body = await readChatJsonBody(req);
        const desktop = req.headers.get("origin") === DESKTOP_APP_ORIGIN;
        if (desktop && (!body || typeof body !== "object" || Object.keys(body).some((key) => !desktopChatTurnField(key)))) {
            return tracedJsonError("Invalid Desktop Chat request.", "INVALID_REQUEST", 400, traceId);
        }
        const currentLocation = parseChatLocation(
            (body as { currentLocation?: unknown } | null)?.currentLocation
        );
        // Hints the client reports about its own request, each validated before it can reach a prompt.
        const clientTurnHints = body as { omittedEarlierMessages?: unknown; clientTimeZone?: unknown } | null;
        const omittedEarlierMessages = parseOmittedEarlierMessages(clientTurnHints?.omittedEarlierMessages);
        const clientTimeZone = parseClientTimeZone(clientTurnHints?.clientTimeZone);
        const {
            messages: requestMessages,
            modelId,
            conversationId,
            assistantMessageId,
            sourceUserMessageId,
            turnstileToken,
            deepResearchDepth,
            reasoningEffort,
            studyMode,
            webSearchMode,
            mcpConnectionId,
            admissionToken,
            contextBundle,
            acknowledgedUnavailableAttachmentIds,
            promptRefinerDecision,
            guestAutoCapability,
            guestClientTurnId,
            researchMode,
        } = validateChatPayload(body);
        if (desktop) {
            const attachmentsAllowed = desktopAttachmentEnabled();
            const invalidAttachments = requestMessages.some((message) => message.attachments?.some((attachment) => {
                const reference = messageAttachmentReferenceSchema.safeParse(attachment);
                return !attachmentsAllowed || message.role !== "user" || !reference.success ||
                    !reference.data.attachmentId || Boolean(reference.data.uploadId);
            }));
            if (!conversationId || !assistantMessageId || !sourceUserMessageId || invalidAttachments) {
                return tracedJsonError("Desktop Chat requires a saved question and saved attachments.", "INVALID_REQUEST", 400, traceId);
            }
            const desktopConversation = conversationId && session?.user?.id
                ? await prisma.conversation.findFirst({
                    where: { id: conversationId, userId: session.user.id },
                    select: { productKey: true, kind: true, password: true },
                })
                : null;
            const desktopProduct = desktopConversationWriteProduct(desktopConversation);
            if (!desktopProduct || (desktopProduct === "chat" && admissionToken) ||
                (mcpConnectionId && desktopProduct !== "chat" && !(desktopProduct === "review" && desktopReviewPluginEnabled()))) {
                return tracedJsonError("This conversation belongs to another workspace.", "CONVERSATION_ACCESS_DENIED", 403, traceId);
            }
            if (desktopConversation?.password != null) return conversationLockedResponse();
            // Chat and Review each have their own switch. A Review run is put to Deep Research alone, so it has no shared admission.
            if ((deepResearchDepth || modelId === DEEP_RESEARCH_MODEL_ID) &&
                (!(desktopProduct === "chat" ? desktopDeepResearchEnabled() : desktopReviewDeepResearchEnabled()) ||
                    (desktopProduct === "review" && admissionToken) || modelId !== DEEP_RESEARCH_MODEL_ID || !deepResearchDepth ||
                    assistantMessageId !== desktopResearchAnswerId(conversationId, sourceUserMessageId))) {
                return tracedJsonError("Desktop Deep Research is unavailable for this request.", "DEEP_RESEARCH_UNAVAILABLE", 403, traceId);
            }
        }
        // `medium` is a Desktop-only step, available while its own switch is on; the web keeps its two presets. A Desktop turn
        // reaching here has passed the Desktop write gate above, and the proxy refuses a cookie on the Desktop origin.
        const effortSteps = desktop && reasoningEffortStepsEnabled();
        if (reasoningEffort && (!reasoningEffortEnabled() || deepResearchDepth || researchMode === "preview" ||
            (reasoningEffort === "medium" && !effortSteps))) {
            return tracedJsonError("Reasoning effort is unavailable for this request.", "REASONING_EFFORT_UNAVAILABLE", 409, traceId);
        }
        const isResearchPreview = researchMode === "preview";
        const requestedProjectReferences = (() => {
            const raw = (body as { projectReferences?: unknown } | null)?.projectReferences;
            if (raw === undefined) return undefined;
            if (!Array.isArray(raw) || raw.length > 8 || raw.some((entry) => typeof entry !== "string" || entry.length < 3 || entry.length > 200)) {
                throw new ChatAccessError(400, "INVALID_PROJECT_REFERENCES", "Invalid project references.");
            }
            return raw as string[];
        })();
        const researchFeatures = researchPreviewFeatures();
        if (isResearchPreview && req.headers.has("authorization") && !researchFeatures.nativeStart) {
            throw new ChatAccessError(503, "RESEARCH_PREVIEW_NATIVE_UNAVAILABLE", "Research Preview is not enabled for this client.");
        }
        const researchPreviewQuestion = isResearchPreview
            ? requestMessages[0]!.content.trim()
            : null;
        const researchPreviewLanguage = isResearchPreview
            ? researchPreviewLocale(req.headers.get("accept-language"))
            : "en";
        const researchPreviewCurrentDate = new Date(requestReceivedAt)
            .toISOString()
            .slice(0, 10);
        const fusionBody = body as Record<string, unknown>;
        const wantsFusion = fusionBody.routerLocationFusion === true;
        const existingFusion = wantsFusion && fusionBody.routerLocationScope === "existing";
        if (!wantsFusion && new URL(req.url).pathname === "/api/chat/router-location") {
            throw new ChatAccessError(400, "INVALID_ROUTER_LOCATION_REQUEST", "A router-location request is required.");
        }
        const resumeToken = fusionBody.routerLocationContinuation;
        const refuseFusion = () => {
            if (resumeToken !== undefined) throw routerLocationRefused();
            return routerLocationResponse(null, traceId);
        };
        if (resumeToken !== undefined && !wantsFusion) throw routerLocationRefused();
        if (wantsFusion && ((existingFusion ? !existingChatRouterLocationFusionEnabled() : !chatRouterLocationFusionEnabled()) ||
            (fusionBody.routerLocationScope !== undefined && !existingFusion) || !process.env.NEXTAUTH_SECRET ||
            !session?.user?.id || !conversationId || !assistantMessageId || !sourceUserMessageId ||
            (!existingFusion && promptRefinerDecision) || deepResearchDepth || admissionToken || mcpConnectionId || turnstileToken || guestAutoCapability ||
            (currentLocation && resumeToken === undefined) || (!existingFusion && requestMessages.length !== 1) ||
            requestMessages.at(-1)?.role !== "user" || turnCarriesAttachments(requestMessages))) return refuseFusion();
        if (mcpConnectionId && (!mcpPreviewEnabled() || !session?.user?.id)) {
            throw new ChatAccessError(403, "MCP_CONNECTOR_UNAVAILABLE", "Sign in and enable the connector preview to use a selected plugin.");
        }
        persistenceSourceUserMessageId = sourceUserMessageId;
        {
            const attachments = requestMessages.flatMap((message) =>
                Array.isArray(message.attachments) ? message.attachments : []
            );
            requestShapeForLog = {
                messageCount: requestMessages.length,
                attachmentCount: attachments.length,
                imageAttachmentCount: attachments.filter((attachment) => {
                    const mediaType = (attachment as { mediaType?: unknown })
                        ?.mediaType;
                    return (
                        typeof mediaType === "string" &&
                        mediaType.startsWith("image/")
                    );
                }).length,
            };
        }
        // The turn this send replaces ("Regenerate" / "edit") and every turn the
        // conversation already replaced leave the context whatever the client
        // sent (lib/chatSupersededMessages.ts).
        const supersedesMessageIds = readSupersedesMessageIds(body);
        // Before anything reads the transcript, so the file a retry repeated is
        // resolved, measured, priced and sent once. The log line above keeps the
        // shape the client sent.
        const { messages: collapsedMessages, removedReferenceCount } =
            collapseRepeatedAttachments(await withoutSupersededChatMessages({
                userId: session?.user?.id, conversationId, messages: requestMessages, replacing: supersedesMessageIds,
            }));
        // What the model reads of the earlier answers: a failed turn is one
        // fixed marker, a stopped partial says it is incomplete, and a search
        // answer keeps the URLs behind its [n] citations. Before anything
        // measures or prices the transcript, so the estimate counts exactly
        // what is sent.
        const messages = modelContextTranscript(collapsedMessages);
        if (removedReferenceCount > 0) {
            console.info(JSON.stringify({
                event: "chat_repeated_attachments_collapsed",
                traceId,
                messageCount: messages.length,
                removedReferenceCount,
                timestamp: new Date().toISOString(),
            }));
        }
        // The durable source remains authored. Only the server's atomic
        // consume may select a different current-turn execution view.
        let executionMessages = isResearchPreview
            ? [{
                  id: sourceUserMessageId,
                  role: "user" as const,
                  content: researchPreviewQuestion!,
              }]
            : messages;
        type RefinerExecution = { mode: "explicit" | "auto"; applied: boolean };
        let refinerExecution: RefinerExecution | null = null;
        let refinerPreview: Awaited<ReturnType<typeof previewPromptRefinerChatExecution>> | null = null;
        const refinerPresearchCandidate = promptRefinerDecision !== undefined &&
            process.env.CHAT_ROUTER_PRESEARCH_ENABLED === "true" &&
            webSearchMode === "always" && !wantsFusion && !isResearchPreview && !deepResearchDepth &&
            modelId !== DEEP_RESEARCH_MODEL_ID && !currentLocation && !mcpConnectionId && !turnCarriesAttachments(messages);
        let preparedExploration: Promise<boolean | undefined> | undefined;
        let preparedRouterGuidance: ReturnType<typeof readActiveRouterGuidance> | undefined;
        const textRefinerTrialCandidate = promptRefinerDecision !== undefined &&
            !desktop && !wantsFusion && !currentLocation &&
            !isResearchPreview && !deepResearchDepth && modelId !== DEEP_RESEARCH_MODEL_ID &&
            !mcpConnectionId && !admissionToken && !turnCarriesAttachments(messages);
        const refuseRefinerDecision = (reason: PromptRefinerRefusalReason, status = 409): never => {
            refinerRefusalReasonForLog = reason;
            throw new ChatAccessError(status, "PROMPT_REFINER_DECISION_UNAVAILABLE", "The Prompt Refiner decision is no longer available.");
        };
        const consumeRefinerPreview = async (): Promise<RefinerExecution | null> => {
            if (!refinerPreview || refinerExecution) return refinerExecution;
            if (!session?.user?.id || !conversationId || !sourceUserMessageId) {
                return refuseRefinerDecision("request_incomplete");
            }
            try {
                const view = await consumePreviewedPromptRefinerChatExecution({
                    userId: session.user.id, conversationId, sourceMessageId: sourceUserMessageId,
                    messages, decision: promptRefinerDecision,
                }, refinerPreview);
                executionMessages = [...view.executionMessages];
                const consumed = { mode: view.mode, applied: view.provenance.decision === "accepted" };
                refinerExecution = consumed;
                return consumed;
            } catch (error) {
                return refuseRefinerDecision(promptRefinerRefusalReasonOf(error),
                    error instanceof PromptRefinerChatExecutionError ? 409 : 503);
            }
        };
        if (promptRefinerDecision !== undefined) {
            if (!session?.user?.id || !conversationId || !sourceUserMessageId || !assistantMessageId) {
                return refuseRefinerDecision("request_incomplete");
            }
            const release = await promptRefinerChatExecutionRelease();
            if (!release.explicitEnabled && !release.autoEnabled) {
                return refuseRefinerDecision("mode_disabled");
            }
            const scopeAccess = await authorizeChatRecoveryScope({ request: req,
                userId: session.user.id, scopeKey: conversationId });
            if (!scopeAccess.ok) return withRejectionLine(scopeAccess.response);
            // Cross-scope probes must not spend this account's admission, but
            // authenticated stale/replay probes remain rate-protected. Keep
            // admission before the one-time consume so a 429 cannot burn a
            // still-valid decision.
            await consumeApiRateLimit(req, session.user.id, "chat-durable-attempt", { minute: 60, day: 5_000 });
            durableAttemptAdmissionConsumed = true;
            if (release.autoEnabled && refinerPresearchCandidate &&
                process.env.CHAT_AUTO_PRESEARCH_PREPARATION_OVERLAP_ENABLED === "true") {
                // This read carries no turn input. A missed read uses the ordinary lookup.
                preparedExploration = isAutoExplorationEnabled().catch(() => undefined);
            }
            const overlapFused = existingFusion && resumeToken === undefined &&
                process.env.CHAT_ROUTER_REFINER_PREPARATION_OVERLAP_ENABLED === "true";
            const overlapText = textRefinerTrialCandidate && release.autoEnabled &&
                process.env.CHAT_ROUTER_TEXT_REFINER_PREPARATION_OVERLAP_ENABLED === "true";
            if (overlapFused || overlapText) {
                // Guidance has no turn input. Leave model settings, budget admission,
                // and provider calls at their ordinary boundaries.
                preparedRouterGuidance = readActiveRouterGuidance();
            }
            try {
                refinerPreview = await previewPromptRefinerChatExecution({
                    userId: session.user.id, conversationId, sourceMessageId: sourceUserMessageId,
                    messages, decision: promptRefinerDecision,
                });
                executionMessages = [...refinerPreview.executionMessages];
            } catch (error) {
                return refuseRefinerDecision(promptRefinerRefusalReasonOf(error),
                    error instanceof PromptRefinerChatExecutionError ? 409 : 503);
            }
        }
        const pinnedDeploymentEntered = classifyPinnedDeployment(
            readPinnedDeploymentConfig({
                PINNED_DEPLOYMENT_EXECUTION: process.env.PINNED_DEPLOYMENT_EXECUTION,
                PINNED_DEPLOYMENT_ACCOUNT_ID: process.env.PINNED_DEPLOYMENT_ACCOUNT_ID,
                PINNED_DEPLOYMENT_ID: process.env.PINNED_DEPLOYMENT_ID,
                PINNED_DEPLOYMENT_EXPERIMENT_ID: process.env.PINNED_DEPLOYMENT_EXPERIMENT_ID,
            }),
            session?.user?.id ?? null,
        ) === "entered";
        if (isResearchPreview && pinnedDeploymentEntered) {
            throw new ChatAccessError(
                409,
                "RESEARCH_PREVIEW_UNAVAILABLE",
                "Research Preview is unavailable for this execution path."
            );
        }
        if (wantsFusion && pinnedDeploymentEntered) return refuseFusion();
        // The pinned experiment owns a separate placement/budget refusal
        // pipeline. It has no preview-before-reserve seam, so a Refiner
        // decision cannot enter it without risking a consumed decision on a
        // deterministic pinned refusal. Keep the held suggestion intact and
        // require an ordinary Chat dispatch instead.
        if (pinnedDeploymentEntered && refinerPreview) {
            return refuseRefinerDecision("pinned_deployment");
        }
        // A pinned internal account either finishes on this path or, when the
        // flag is off or the account is not the configured one, falls through
        // to the ordinary handler. A refusal is not that fall-through: the
        // experiment budget would not cover a second call.
        const pinnedDeployment = await enterPinnedDeploymentChat({
            authenticatedAccountId: session?.user?.id ?? null,
            traceId,
            messages: executionMessages,
            webSearchMode: webSearchMode ?? null,
            deepResearchDepth: deepResearchDepth ?? null,
        });
        if (pinnedDeployment.route === "refused") {
            const http = pinnedRefusalHttp(pinnedDeployment.reason);
            return tracedJsonError(http.message, http.code, http.status, traceId);
        }
        if (pinnedDeployment.route === "dispatched") {
            if (pinnedDeployment.response instanceof Response) {
                return pinnedDeployment.response;
            }
            const http = pinnedRefusalHttp("provider_error");
            return tracedJsonError(http.message, http.code, http.status, traceId);
        }
        // Durable idempotency has to claim before credit reservation, but it
        // must not be a way around request admission. This cheap account+IP
        // bucket runs before source lookup, advisory locks and attempt row
        // creation, and therefore counts both fresh claims and POST reattach
        // probes. The ordinary Chat limiter still applies later; this scope
        // protects only the durable-recovery database boundary.
        if (
            session?.user?.id &&
            conversationId &&
            assistantMessageId &&
            sourceUserMessageId && !durableAttemptAdmissionConsumed
        ) {
            await consumeApiRateLimit(
                req,
                session.user.id,
                "chat-durable-attempt",
                { minute: 60, day: 5_000 }
            );
            durableAttemptAdmissionConsumed = true;
        }
        /*
          Files this request has been told are gone and may proceed without.

          A set of ids, not a flag: the refusal below names exactly which
          attachments are missing, and only those ids can be acknowledged. An
          id that names nothing acknowledges nothing, so a client cannot widen
          its own permission by inventing one.

          Acknowledging never deletes anything. The MessageAttachment row, the
          message and the card all survive it -- the set scopes exactly this
          request (docs/policy/user-attachment-persistence.md section 11).
        */
        const acknowledgedUnavailable = new Set(
            acknowledgedUnavailableAttachmentIds || []
        );
        // `let`, not `const`: a retired model with a live successor is
        // answered by the successor (see the retirement branch below).
        let requestedModelId = modelId || APP_DEFAULTS.defaultModelId;
        // The retired id this request named, when it was answered by its
        // successor instead. The conversation still lists the retired id until
        // the reconciliation script moves it, so the selection check accepts it.
        let retiredModelIdSubstituted: string | null = null;
        // Auto's inputs, gathered before the model is resolved because the
        // model is what Auto decides. The plan is carried forward to the
        // access check below so this is not a second query.
        // Independent reads share a wait; all authorization still precedes dispatch.
        const [accountPlan, runtimeModels] = await Promise.all([
            session?.user?.id ? getUserBillingPlan(session.user.id) : Promise.resolve(null),
            getRuntimeModels({ includeCatalogDeleted: true }),
        ]);
        let earlyAccess: ChatAccess | null = null;
        let guestVerificationComplete = false;
        let guestCapabilityPayload: GuestChatAutoAuthorityPayload | null = null;
        let guestReachableModels: AiModel[] | null = null;
        // §8.1 invariant 1: the conversation's stored mode, read from the row
        // the ownership check loads below. Null for a request with no
        // conversation, which inherits the account default like `inherit`.
        let conversationMemoryMode: string | null = null;
        let conversationProductKey: string | null = null;
        let conversationRecoveryEpoch: number | null = null;
        // Policy: docs/policy/external-conversation-import-and-memory.md.
        // §10: the conversation's bound profile version. Read from the same
        // row as the memory mode so the context this request builds is the
        // one its bundle was priced against.
        let conversationProfileVersionId: string | null = null;
        // Seeded with what was asked, then narrowed to what was dispatched
        // once routing decides. After a fallback the model that answered is
        // not the model that was requested, and the outer catch records
        // provider health about the one that was actually called.
        dispatchModelIdForLog = requestedModelId;
        const runtimeModelMap = new Map(runtimeModels.map((model) => [model.id, model]));
        let catalogModel = runtimeModelMap.get(requestedModelId);
        // An Auto conversation still sends the model id it was created with,
        // but that id is nominal: Auto chooses the model further down. Refusing
        // it here stopped every such conversation the moment that model was
        // switched off (gpt-5-6-luna, 2026-11-11), before Auto could choose. So
        // for an Auto conversation only, a retired nominal model stands aside
        // for its successor -- the operator-named replacement chain first, then
        // the app default -- and everything below (plan access, availability,
        // Auto's own pick, credits) runs as usual. A model the user picked
        // themselves is still refused with the replacement named, below. A
        // Guest Auto turn counts too: its capability is verified further down,
        // and a request that fails that check is refused there either way.
        // One primary-key read, and only on this path.
        const autoConversationWithRetiredModel =
            catalogModel !== undefined &&
            !catalogModel.enabled &&
            (Boolean(guestAutoCapability) ||
                (Boolean(conversationId) &&
                    Boolean(session?.user?.id) &&
                    (
                        await prisma.conversation.findFirst({
                            where: { id: conversationId!, userId: session!.user!.id },
                            select: { selectionMode: true },
                        })
                    )?.selectionMode === "auto"));
        if (catalogModel && autoConversationWithRetiredModel) {
            const retired = catalogModel;
            const standIn = resolveRetiredModelSuccessor(
                retired,
                (candidateId) => runtimeModelMap.get(candidateId),
                APP_DEFAULTS.defaultModelId
            );
            if (standIn) {
                console.info(JSON.stringify({
                    event: "chat_retired_model_substituted",
                    traceId,
                    conversationId: conversationId ?? null,
                    retiredModelId: retired.id,
                    successorModelId: standIn.successor.id,
                    via: standIn.via,
                    timestamp: new Date().toISOString(),
                }));
                retiredModelIdSubstituted = retired.id;
                requestedModelId = standIn.successor.id;
                dispatchModelIdForLog = requestedModelId;
                catalogModel = standIn.successor;
            }
        }
        if (catalogModel && !catalogModel.enabled) {
            // Only name a replacement the user could actually go and pick.
            // A retirement that points at a delisted or disabled model is a
            // dead end, so in that case the message stays generic.
            //
            // Walked, not read one hop: a successor that was itself retired
            // later leaves the first model's link naming something nobody can
            // select, and the next live model in the chain is the answer when
            // there is one (lib/models.ts resolveReplacementModel).
            const replacement = resolveReplacementModel(
                catalogModel,
                (candidateId) => runtimeModelMap.get(candidateId)
            );
            return tracedJsonError(
                replacement
                    ? `${catalogModel.name} is no longer available. Please select ${replacement.name}.`
                    : `${catalogModel.name} is no longer available. Please select another model.`,
                "MODEL_RETIRED",
                410,
                traceId,
                // The client renders its own localized sentence, so it needs
                // the replacement as data rather than inside English prose --
                // the copy used to hard-code one model name for every
                // retirement, which named the wrong model the moment a second
                // model was retired onto a different successor.
                replacement
                    ? {
                          replacementModelId: replacement.id,
                          replacementModelName: replacement.name,
                      }
                    : undefined
            );
        }
        const requestedModelConfig =
            catalogModel?.enabled && !catalogModel.catalogDeleted ? catalogModel : undefined;
        if (!requestedModelConfig) {
            return tracedJsonError(
                "Unknown or disabled model.",
                "MODEL_NOT_AVAILABLE",
                400,
                traceId
            );
        }

        let researchPreviewAdmission: ResearchPreviewAdmission | null = null;
        if (isResearchPreview) {
            if (!session?.user?.id || !conversationId) {
                throw new ChatAccessError(
                    401,
                    "AUTHENTICATION_REQUIRED",
                    "Authentication required."
                );
            }
            await assertUserOperationalAccess(session.user.id);
            const [researchConversation, featureFlags] = await Promise.all([
                prisma.conversation.findFirst({
                    where: { id: conversationId, userId: session.user.id },
                    select: {
                        id: true,
                        password: true,
                        passwordVersion: true,
                        kind: true,
                        productKey: true,
                        selectionMode: true,
                        selectedModels: true,
                        assistantProfileVersionId: true,
                    },
                }),
                getOperationalFeatureFlags(),
            ]);
            let profileTools: {
                webSearch: boolean;
                deepResearch: boolean;
            } | null = null;
            if (researchConversation?.assistantProfileVersionId) {
                // The profile may narrow tools, but its instructions and
                // knowledge never enter this one-shot execution.
                const profile = await prisma.assistantProfileVersion.findFirst({
                    where: {
                        id: researchConversation.assistantProfileVersionId,
                        userId: session.user.id,
                    },
                    select: { toolPolicy: true },
                });
                const policy = profile?.toolPolicy as
                    | Record<string, unknown>
                    | undefined;
                profileTools = {
                    webSearch: policy?.webSearch === true,
                    deepResearch: policy?.deepResearch === true,
                };
            }
            await refreshSearchQueryCeilingBreaches();
            researchPreviewAdmission = decideResearchPreviewAdmission({
                signedIn: true,
                plan: accountPlan?.tier ?? null,
                conversationAvailable: Boolean(researchConversation),
                conversationLocked: Boolean(
                    researchConversation &&
                        !hasConversationUnlockGrant(
                            req,
                            session.user.id,
                            researchConversation.id,
                            researchConversation.password == null ? null : researchConversation.passwordVersion
                        )
                ),
                productKey: researchConversation?.productKey ?? null,
                kind: researchConversation?.kind ?? null,
                selectionMode: researchConversation?.selectionMode ?? null,
                selectedModelIds: parseStoredModelIds(
                    researchConversation?.selectedModels
                ),
                model: requestedModelConfig,
                backendReadiness: resolveWebSearchBackendReadiness(),
                profileTools,
                gateEnabled:
                    featureFlags.aiChatEnabled &&
                    researchPreviewGate(requestedModelConfig),
                modelOutputTokenCap:
                    resolveModelPricing(requestedModelConfig).maxOutputTokens,
            });
            if (!researchPreviewAdmission.offered) {
                throw new ChatAccessError(
                    409,
                    "RESEARCH_PREVIEW_UNAVAILABLE",
                    "Research Preview is unavailable for this conversation."
                );
            }
        }

        // ---- Auto routing (routing policy §5; delivery plan step 4) -------
        //
        // Placed here, after the retirement check on the model the user asked
        // for and before anything downstream binds to a model. Everything past
        // this line -- the Gemini prefill rule, admin availability, the web
        // search capability, the provider-context restore, the attachment
        // shaping, the credit budget, the window fit and the manifest -- then
        // runs against the model that actually answers, with no second pass
        // and nothing checked against a model that was never dispatched.
        //
        // The retirement branch above deliberately still speaks about the
        // requested model: a user whose chosen model was retired is told so,
        // rather than having Auto quietly paper over it.
        // The caller's own attachment scope, derived from their signed identity
        // rather than compared against anything in the request, so a crafted
        // objectKey can only ever resolve inside it. Hoisted above the routing
        // probe below, which measures attachment sizes and must obey the same
        // rule: a probe that measured any key would be an object-size oracle
        // over the whole bucket.
        const ownAttachmentPrefix = session?.user?.email
            ? accountAttachmentPrefix(session.user.email)
            : null;

        /*
          Every attachment this transcript references, resolved once, before
          anything reads a file (docs/policy/user-attachment-persistence.md).

          A signed-in caller names an opaque id -- an upload the finalisation
          step issued, or an attachment already bound to one of their own
          messages -- and this is where that id becomes a storage fact. Both
          lookups scope by `userId` inside the query, so another account's id
          is not found rather than refused, and the prefix is re-checked on
          what comes back.

          Guests are deliberately not here. Their objects are ephemeral, have
          no owner row to hang an id on, and their keys are derived from their
          own signed guest identity -- so the key *is* the authorisation, and
          `isOwnGuestAttachmentKey` below is what checks it.
        */
        const resolvedAttachments = new Map<string, ResolvedAttachment>();
        if (session?.user?.id && ownAttachmentPrefix) {
            const references: MessageAttachmentReference[] = [];
            const referenceKeys: string[] = [];
            for (const message of messages) {
                const attachments = Array.isArray(message.attachments)
                    ? (message.attachments as IncomingAttachment[])
                    : [];
                for (const attachment of attachments) {
                    const key = attachmentReferenceKey(attachment);
                    if (!key || referenceKeys.includes(key)) continue;
                    const parsed =
                        messageAttachmentReferenceSchema.safeParse(attachment);
                    if (!parsed.success) continue;
                    references.push(parsed.data);
                    referenceKeys.push(key);
                }
            }
            if (references.length > 0) {
                try {
                    const resolved = await resolveMessageAttachmentReferences({
                        userId: session.user.id,
                        ownPrefix: ownAttachmentPrefix,
                        conversationId: conversationId ?? null,
                        references,
                    });
                    resolved.forEach((attachment, index) => {
                        resolvedAttachments.set(referenceKeys[index], attachment);
                    });
                } catch (error) {
                    if (error instanceof MessageAttachmentResolveError) {
                        // 404-shaped rather than 403-shaped on purpose: the
                        // lookup never learned whether the id belongs to
                        // somebody else or to nobody, so neither can the
                        // answer.
                        throw new ChatAccessError(400, error.code, error.message);
                    }
                    throw error;
                }
            }
        }
        // Only read when the cohort would admit this account. `decideAutoCohort`
        // costs nothing -- the plan is already in hand and readiness is read
        // from memory -- so while the rollout is off this query never runs and
        // the chat path pays nothing for a feature nobody has.
        // The staging fallback drill remains its own narrow exception and
        // fails closed in production whatever the request carries. The
        // separately audited initial-release authority below is never derived
        // from this header -- see lib/autoDrillOverride.
        const drillOverride = decideDrillOverride({
            faultHeader: req.headers.get(FAULT_INJECTION_HEADER),
            subjectKey: session?.user?.id ?? "",
            isGuest: !session?.user?.id,
        });
        const autoConfig = autoCohortConfig();
        const autoReadiness = autoRolloutReadiness();
        // The initial-release exception is server-owned and exact-deployment
        // bound. Read it once for this request and pass that same opaque object
        // to both cohort decisions; no request field or browser boolean can
        // become authority. Ordinary ready and staging-drill paths need no
        // release read, and a disabled/ineligible rollout keeps the old zero-
        // query behavior.
        const releaseAuthorityRelevant =
            !autoReadiness.ready &&
            !drillOverride.allowed &&
            autoInitialReleaseAuthorityRelevant({
                subjectKey: session?.user?.id ?? "",
                isGuest: !session?.user?.id,
                plan: accountPlan?.tier ?? null,
                config: autoConfig,
                readiness: autoReadiness,
            });
        let initialReleaseAuthority = null;
        if (releaseAuthorityRelevant) {
            try {
                initialReleaseAuthority =
                    await readChatRefinerInitialAutoRouterAuthority();
            } catch (error) {
                // Unknown release state is not a retry condition. The pending
                // readiness register below refuses Auto and the authored turn
                // follows the existing manual-model path once.
                console.error(JSON.stringify({
                    event: "chat_auto_initial_release_authority_unavailable",
                    traceId,
                    conversationId,
                    errorName: error instanceof Error ? error.name : "UnknownError",
                    timestamp: new Date().toISOString(),
                }));
            }
        }
        const autoCohort = decideAutoCohort({
            subjectKey: session?.user?.id ?? "",
            isGuest: !session?.user?.id,
            plan: accountPlan?.tier ?? null,
            config: autoConfig,
            readiness: autoReadiness,
            drillOverride: drillOverride.allowed,
            initialReleaseAuthority,
        });
        // No longer gated on cohort eligibility. Decision record v1.2 §3 puts
        // the product before the cohort, and the product lives on this row --
        // so skipping the read for an account the cohort would refuse would
        // mean deciding the cohort first, which is the ordering that dilutes
        // the rollout percentage with Review traffic.
        //
        // The cost is one primary-key read on a signed-in conversation turn.
        // A guest turn still reads nothing. The ownership check below reads
        // the same row again; merging the two is worth doing and is not this
        // change.
        const fusionHead = { orderBy: [{ createdAt: "desc" as const }, { id: "desc" as const }], take: 2,
            select: { id: true as const, role: true as const } };
        const firstUserMessage = requestMessages.length === 1 && requestMessages[0].role === "user"
            ? requestMessages[0] : null;
        const trivialRouterCandidate = Boolean(
            firstUserMessage && sourceUserMessageId && firstUserMessage.id === sourceUserMessageId &&
            !firstUserMessage.attachments?.length && isTrivialAutoRouterPrompt(firstUserMessage.content) &&
            !wantsFusion && !contextBundle && !promptRefinerDecision && !admissionToken &&
            !isResearchPreview && !deepResearchDepth && modelId !== DEEP_RESEARCH_MODEL_ID &&
            !currentLocation && !mcpConnectionId && webSearchMode !== "always" && !studyMode &&
            !omittedEarlierMessages && supersedesMessageIds.length === 0
        );
        // The stored first message still identifies this turn if its own
        // answer has since been saved. A clipped client transcript cannot
        // turn a follow-up into a fresh prompt.
        const firstStoredMessage = {
            orderBy: [{ createdAt: "asc" as const }, { id: "asc" as const }], take: 1,
            select: { id: true as const, role: true as const },
        };
        const existingAttempt = { where: { OR: [{ assistantMessageId }, { sourceUserMessageId }] },
            take: 1, select: { assistantMessageId: true as const } };
        const conversationRouting =
            conversationId && session?.user?.id
                ? await prisma.conversation.findFirst({
                      // The owner is in the `where`, not checked afterwards,
                      // so this cannot read another account's mode. The real
                      // ownership check still runs below and still answers 403;
                      // a miss here simply reads as "not an Auto conversation".
                      where: { id: conversationId, userId: session.user.id },
                      select: {
                          ...(contextBundle || wantsFusion ? { password: true, passwordVersion: true, kind: true, memoryMode: true, assistantProfileVersionId: true } : {}),
                          ...(wantsFusion ? {
                              selectedModels: true, disabledPanels: true, chatRecoveryEpoch: true,
                              messages: fusionHead,
                              ...(existingFusion ? { responseAttempts: existingAttempt } : {}),
                              routerLocationPreparations: { where: { sourceUserMessageId, assistantMessageId }, select: { requestDigest: true }, take: 1 },
                          } as const : {}),
                           ...(trivialRouterCandidate ? { messages: firstStoredMessage, assistantProfileVersionId: true } as const : {}),
                          selectionMode: true,
                          routerModelId: true,
                          routerChallengerTurns: true,
                          productKey: true,
                          projectId: true,
                          continuationBridge: { select: { id: true, reviewHandoff: true } },
                          temporaryExpiresAt: true,
                      },
                  })
                : null;
        // A temporary Chat takes no answer past its expiry; the sweep deletes it
        // shortly after (lib/temporaryChatAccess.ts).
        if (isTemporaryConversationExpired(conversationRouting?.temporaryExpiresAt, new Date())) {
            throw new ChatAccessError(410, TEMPORARY_CHAT_EXPIRED, "This temporary chat has ended.");
        }
        if (conversationRouting?.continuationBridge) continuation.receipt = continuationReceipt({
            traceId, assistantMessageId: assistantMessageId ?? "", selected: req.headers.has(PASSAGE_HEADER), outcome: "not_prepared" });
        if (guestAutoCapability) {
            if (
                session?.user?.id ||
                conversationId ||
                assistantMessageId ||
                sourceUserMessageId ||
                promptRefinerDecision ||
                deepResearchDepth
            ) {
                throw new ChatAccessError(
                    409,
                    "GUEST_AUTO_SCOPE_INVALID",
                    "Guest Smart Adaptive is available only for a new Guest Chat turn."
                );
            }
            if (turnCarriesAttachments(executionMessages)) {
                throw new ChatAccessError(
                    409,
                    "GUEST_AUTO_ATTACHMENTS_UNSUPPORTED",
                    "Smart Adaptive does not yet support Guest attachments. Choose a model directly to send this attachment."
                );
            }
            earlyAccess = identifyChatCaller(req, null);
            verificationGrant.setCookie = await ensureGuestVerified(
                req,
                turnstileToken,
                "guest_chat",
                { traceId }
            );
            guestVerificationComplete = true;
            const guestRelease = await readGuestChatSmartAdaptiveRelease();
            if (!guestRelease) {
                throw new ChatAccessError(
                    409,
                    "GUEST_AUTO_UNAVAILABLE",
                    "Guest Smart Adaptive is temporarily unavailable."
                );
            }
            const capabilityBinding = {
                subjectKey: earlyAccess.subjectKey as `guest:${string}`,
                sourceCommitSha: guestRelease.binding.runtimeCommitSha,
                runtimeDeploymentId: guestRelease.binding.runtimeDeploymentId,
                activationPairDigest: guestRelease.activationPairDigest,
                configDigest: guestRelease.binding.configDigest,
            } as const;
            const capability = verifyGuestChatAutoCapability(
                guestAutoCapability,
                {
                    secret:
                        process.env[
                            GUEST_CHAT_SMART_ADAPTIVE_AUTHORITY_SECRET_ENV
                        ] ?? "",
                    binding: capabilityBinding,
                    nowMs: Date.now(),
                }
            );
            if (!capability.ok) {
                throw new ChatAccessError(
                    409,
                    "GUEST_AUTO_AUTHORITY_INVALID",
                    "Guest Smart Adaptive authority expired or changed. Try again."
                );
            }
            guestCapabilityPayload = capability.payload;
            const guestCandidateModels = runtimeModels.filter(
                (model) =>
                    model.enabled &&
                    !model.catalogDeleted &&
                    model.publiclyListed !== false &&
                    canUseModelWithPlan("Guest", model)
            );
            const preflight = preflightInputEstimate(executionMessages);
            if (!preflight.exact || guestCandidateModels.length === 0) {
                throw new ChatAccessError(
                    409,
                    "GUEST_AUTO_NO_CANDIDATE",
                    "No Guest Smart Adaptive model is available for this turn."
                );
            }
            // The Refiner may replace the last authored prompt with any valid
            // proposal up to its parser bound. Reserve Guest entitlement at
            // the same input ceiling createChatBudget will enforce, so a
            // longer verified proposal or an input-credit multiplier can
            // never make the exact conversion larger than the prehold. This
            // does not change that ceiling or any model's credit weight.
            const creditEstimate = estimateRequestCredits({
                models: guestCandidateModels,
                estimatedInputTokens: guestChatMaxInputTokens(),
                webSearchMode: webSearchMode ?? "off",
                backendReadiness: resolveWebSearchBackendReadiness(),
            });
            const creditByModelId = new Map(
                creditEstimate.models.map((entry) => [
                    entry.modelId,
                    entry.totalCredits,
                ])
            );
            const candidates = guestCandidateModels.map((model) => ({
                modelId: model.id,
                provider: model.provider,
                usageCredits: creditByModelId.get(model.id) ?? 0,
                guestEligible: true as const,
            }));
            const binding: GuestAutoCreditBinding = {
                authority: capability.payload,
                clientTurnId: guestClientTurnId!,
                candidateDigest: guestAutoCreditCandidateDigest(candidates),
            };
            const reserved = await reserveGuestAutoCreditPrehold({
                access: earlyAccess,
                binding,
                candidates,
                traceId,
            });
            if (reserved.claim !== "new") {
                // A live request already owns this exact subject, authority
                // and logical turn. Reusing its content-free prehold is a
                // receipt, not permission for another Refiner or Chat attempt.
                // Leave the original row untouched so its owner can finish.
                throw new ChatAccessError(
                    409,
                    "GUEST_AUTO_TURN_IN_PROGRESS",
                    "This Guest Smart Adaptive turn is already in progress."
                );
            }
            guestAutoRun = {
                access: earlyAccess,
                binding,
                prehold: reserved.prehold,
                conversionStarted: false,
                conversionKnownRolledBack: false,
                converted: false,
                unknownMarked: false,
                unknownDispositionAttempted: false,
                unknownReceiptChecked: false,
            };
            const sourcePrompt = profileTextFor(executionMessages);
            let refined;
            try {
                refined = await refineGuestChatPrompt({
                    authorityId: capability.payload.authorityId,
                    sourcePrompt,
                });
                latency.checkpoint("guestRefiner");
            } catch {
                await retainGuestAutoUnknown(guestAutoRun, "refiner");
                throw new ChatAccessError(
                    503,
                    "GUEST_AUTO_OUTCOME_UNKNOWN",
                    "Guest Smart Adaptive could not verify this turn. No retry was attempted."
                );
            }
            if (
                refined.outcome === "original_fallback" &&
                refined.billingUnknown
            ) {
                await retainGuestAutoUnknown(guestAutoRun, "refiner");
                throw new ChatAccessError(
                    503,
                    "GUEST_AUTO_OUTCOME_UNKNOWN",
                    "Guest Smart Adaptive could not verify this turn. No retry was attempted."
                );
            }
            refinerExecution = {
                mode: "auto",
                applied: refined.outcome === "refined",
            };
            if (refined.outcome === "refined") {
                let replaced = false;
                executionMessages = executionMessages.map((message, index) => {
                    if (replaced || message.role !== "user") return message;
                    const laterUserMessage = executionMessages
                        .slice(index + 1)
                        .some((candidate) => candidate.role === "user");
                    if (laterUserMessage) return message;
                    replaced = true;
                    return { ...message, content: refined.refinedPrompt };
                });
            }
            guestReachableModels = reserved.prehold.reachableCandidates
                .map((candidate) => runtimeModelMap.get(candidate.modelId))
                .filter((model): model is AiModel => Boolean(model));
            conversationProductKey = "chat";
            latency.dimensions.product = "chat";
        }
        // Router profiling, estimates, shadow and provider formatting all read
        // this same view. Ownership/source verification and storage read messages.
        const autoRoutingMessages = executionMessages;
        // Measured, not declared. A size the client stated is a claim, and an
        // understated one would steer the Router to a model whose window the
        // real content does not fit -- leaving the user with a context-window
        // error for a model they did not choose. Skipped entirely when the
        // cohort would refuse anyway, so a turn nobody routes pays for no HEAD
        // requests.
        const measuredAttachments =
            autoCohort.eligible && turnCarriesAttachments(autoRoutingMessages)
                ? measureTurnAttachments(
                      Array.from(resolvedAttachments.values()),
                      ownAttachmentPrefix
                  )
                : ({ measurable: true, descriptors: [] } as const);
        // Health and the measured tie-break signals, from one cached snapshot.
        // Read only for an account the cohort would actually route: a feature
        // that is off should cost nothing, which is the same reason the
        // attachment measurement above is skipped. The read never throws --
        // an input it could not fetch is unknown, and unknown has a defined
        // meaning in every criterion downstream.
        //
        // Read for a shadow turn too, not only a routable one. Shadow records
        // what Auto *would* have chosen, and today the cohort refuses everyone
        // -- so the turns shadow records are exactly the turns this would
        // otherwise skip, and the recorded decision would be made without the
        // health and signal inputs the real one uses.
        const routerShadowEnabled = isRouterShadowEnabled();
        const routerSignals =
            autoCohort.eligible || guestAutoRun !== null || routerShadowEnabled
                ? await getRouterRuntimeSignals()
                : null;
        /**
         * What the Router decides from, built once.
         *
         * Spread into the live selection and the shadow recorder both. They
         * assembled these separately before, and had drifted: shadow read the
         * static catalogue rather than the runtime registry, so it considered
         * models an operator had disabled; it passed neither the health
         * exclusions nor the tie-break signals; and it derived
         * `webSearchRequested` from whether the *user's* model has a native
         * search tool rather than from what the user asked for, which changes
         * `needsCurrentInformation` and with it the candidate set.
         *
         * A shadow given different inputs measures a different router, and the
         * rollout's exit condition is a comparison of its distribution against
         * the live one. One object is what stops that happening again.
         */
        const routerCandidateInputs = {
            // Runtime models, not the static catalogue: a model an operator has
            // disabled must not be chosen and then refused two lines later by
            // `assertModelRuntimeAvailable`.
            models: runtimeModels.filter(
                (model) => model.enabled && !model.catalogDeleted &&
                    (!desktop || model.usageClass !== "deep-research")
            ),
            // Confirmed unavailable only. `degraded` stays a candidate and
            // loses tie-breaks instead, and `unknown` -- every model nothing
            // probes -- excludes nobody: uncertainty is not a verdict.
            unhealthyModelIds: routerSignals?.unhealthyModelIds,
            signals: routerSignals?.signals,
            // What the user asked for, not what their model happens to support.
            webSearchRequested: webSearchMode === "always",
            // Resolved from the environment, so Auto cannot choose a model
            // *because* it searches on a deployment that holds no credential
            // for that model's backend.
            searchBackendReadiness: resolveWebSearchBackendReadiness(),
        };
        const guestAutoSelection = guestAutoRun
            ? selectGuestChatAutoModel({
                  authorityVerified: guestCapabilityPayload !== null,
                  text: profileTextFor(autoRoutingMessages),
                  attachments: [],
                  attachmentsUnmeasurable: false,
                  webSearchRequested: webSearchMode === "always",
                  searchBackendReadiness:
                      routerCandidateInputs.searchBackendReadiness,
                  models: guestReachableModels ?? [],
                  reservedInputTokens: preflightInputEstimate(
                      autoRoutingMessages
                  ).estimatedInputTokens,
                  requestOutputCapTokens:
                      resolveModelPricing(requestedModelConfig).maxOutputTokens,
                  unhealthyModelIds: routerCandidateInputs.unhealthyModelIds,
                  availableCredits: guestAutoRun.prehold.dayAmount,
                  creditsByModelId: Object.fromEntries(
                      guestAutoRun.prehold.reachableCandidates.map(
                          (candidate) => [
                              candidate.modelId,
                              candidate.usageCredits,
                          ]
                      )
                  ),
                  signals: routerCandidateInputs.signals,
              })
            : null;
        if (guestAutoSelection && !guestAutoSelection.routed) {
            return returnKnownUndispatchedGuestAutoRefusal(
                tracedJsonError(
                    "No Guest Smart Adaptive model is available for this turn.",
                    "GUEST_AUTO_NO_CANDIDATE",
                    409,
                    traceId
                ),
                "router_refused_before_dispatch"
            );
        }
        const matchedPresearchPreparation = refinerPresearchCandidate && refinerPreview?.mode === "auto" &&
            autoCohort.eligible && conversationRouting?.productKey === "chat" &&
            conversationRouting.selectionMode === "auto" && !conversationRouting.continuationBridge;
        if (matchedPresearchPreparation) {
            presearchPreparationArm = preparedExploration ? "overlap" : "sequential";
        }
        const earlyExploration = matchedPresearchPreparation ? await preparedExploration : undefined;
        const deterministicAutoSelection = selectAutoModel({
            explorationEnabled:
                !isResearchPreview && (earlyExploration ?? await isAutoExplorationEnabled()),
            conversationId: conversationId ?? null,
            requestedModelId,
            conversation: isResearchPreview ? null : conversationRouting,
            // The stored product, never the surface the request came from:
            // §6 forbids a surfaceProductKey fallback at dispatch. Null when
            // there is no conversation, which is `no_conversation` further
            // down rather than a product refusal.
            productKey: conversationRouting?.productKey ?? null,
            subjectKey: session?.user?.id ?? "",
            isGuest: !session?.user?.id,
            plan: accountPlan?.tier ?? null,
            attachmentsUnmeasurable: !measuredAttachments.measurable,
            attachmentTokensFor: measuredAttachments.measurable
                ? attachmentTokensForModel(measuredAttachments.descriptors)
                : undefined,
            text: profileTextFor(autoRoutingMessages),
            // The profiler reads these to set hasImageInput / hasDocumentInput,
            // which is what stops an image turn being routed to a model that
            // cannot see one. Media types only -- no name, no bytes.
            attachments: measuredAttachments.measurable
                ? measuredAttachments.descriptors.map((descriptor) => ({
                      mediaType: descriptor.mediaType,
                  }))
                : [],
            ...routerCandidateInputs,
            // The readiness hole, carried to the decision that uses it. The
            // cohort read above is not the one that routes: this function
            // consults the cohort again, and without this the drill's turn was
            // refused on the very gate the override exists to pass.
            drillOverride: drillOverride.allowed,
            initialReleaseAuthority,
            cohortConfig: autoConfig,
            readiness: autoReadiness,
            reservedInputTokens: preflightInputEstimate(autoRoutingMessages).estimatedInputTokens,
            // The unfitted application cap. The filters fit it to each model's
            // own window; a figure already fitted to the requested model's
            // window would bias every other candidate against it.
            requestOutputCapTokens: resolveModelPricing(requestedModelConfig)
                .maxOutputTokens,
        });
        /*
          An Auto Chat turn that asks for a picture is answered with an image
          (lib/chatImageTurn.ts). The decision is made here, beside the router
          call and at the same time, instead of in a call the composer makes
          before sending -- so the turn waits for the longer of the two, not
          both in a row. Every signed-in single-panel turn of a stored Auto Chat
          conversation is asked -- routed or not, since the composer no longer
          asks on Auto turns -- unless it carries an attachment, a Refiner
          proposal or deep research; everything else is a chat turn as before.
        */
        // An answer id an image turn already used is never a text answer: a
        // re-sent request under it would pay a provider for an answer the
        // stored image answer can never become.
        // A failed read is no answer: the guard never fails a turn on its own.
        if (session?.user?.id && assistantMessageId) {
            const answered = await Promise.resolve()
                .then(() =>
                    prisma.message.findUnique({
                        where: { id: assistantMessageId },
                        select: {
                            role: true,
                            content: true,
                            conversation: { select: { userId: true } },
                        },
                    })
                )
                .catch(() => null);
            if (existingFusion && answered?.conversation.userId === session.user.id) throw routerLocationRefused();
            // Only the caller's own answer counts: whether another account's
            // id is an image answer is nobody else's to learn.
            if (
                answered?.conversation.userId === session.user.id &&
                answered.role === "assistant" &&
                answered.content.startsWith(CHAT_IMAGE_TURN_CONTENT_PREFIX)
            ) {
                return tracedJsonError(
                    "This answer is an image.",
                    "ASSISTANT_MESSAGE_CONFLICT",
                    409,
                    traceId
                );
            }
        }
        const autoTextTurnEligible =
            !isResearchPreview &&
            conversationRouting?.selectionMode === "auto" &&
            !guestAutoSelection?.routed &&
            Boolean(session?.user?.id && conversationId && assistantMessageId) &&
            conversationRouting?.productKey === "chat" &&
            // A Chat continuation stays text-only: `startChatImageTurn` refuses
            // a bridged conversation, so an image decision here would leave
            // the question with no answer (docs/policy/external-conversation-continuation.md §5.1).
            !conversationRouting?.continuationBridge &&
            !admissionToken && !deepResearchDepth;
        // A held Refiner decision does not exclude the image turn: in an
        // existing Auto Chat the product Refiner holds one on every send, so
        // excluding it answered every follow-up image request ("make it
        // night") as text. The image turn ends before the decision is
        // consumed, and is judged on the authored message (below).
        const autoImageTurnEligible = autoTextTurnEligible &&
            // This message's own attachments, not the conversation's. A photo
            // is the one attachment the image turn can use: it may be edited.
            (!latestUserTurnHasAttachments(autoRoutingMessages) ||
                latestUserTurnHasImageAttachment(autoRoutingMessages));
        // Per prompt: a small model reads this message and reorders the
        // Router's eligible set. Off unless Admin › Routing names a router
        // model; a missing decision keeps the ordinary Auto choice and recovery.
        const fileRoutingContext = {
            isAuthenticated: Boolean(session?.user?.id),
            canPersist: Boolean(session?.user?.id && conversationId && assistantMessageId),
            webSearchRequested: webSearchMode === "always",
        };
        const fileCapableModelIds = deterministicAutoSelection.routed
            ? autoLlmRouterCandidates(
                deterministicAutoSelection.record.eligibleModelIds,
                routerCandidateInputs.models,
                deterministicAutoSelection.candidateCreditsByModelId,
                fileRoutingContext
            ).filter(candidate => candidate.canCreateFiles).map(candidate => candidate.id)
            : [];
        // The early and final checks both rebuild from the same authored query.
        // A user can revoke memory or change the profile while the Router runs:
        // only the later, freshly rebuilt context may reach the answer model.
        const checkPricedContext = async (token: string, userId: string, profileVersionId: string | null, memoryMode: string | null) => {
            const envelope = verifyChatContextBundle(token, {
                subjectKey: userId, conversationId: conversationId ?? null, modelId: requestedModelId,
            });
            if (!envelope.ok) return { turnContext: null, verification: envelope };
            const query = latestUserPromptText(messages);
            let historyStale = false;
            const memorySemanticContext = async () => {
                const replay = conversationId ? await replayMemoryHistoryContext({
                    request: req, userId, conversationId, query, payload: envelope.payload,
                }) : { queryPolicy: envelope.payload.memoryQueryPolicy ?? "legacy", history: [] } as const;
                historyStale = replay === null;
                return replay ?? { queryPolicy: "full" as const, history: [] };
            };
            // Read now, from the conversation row: a move, archive or settings
            // change between preparation and send makes the bundle stale.
            const project = conversationId && conversationRouting?.projectId
                ? await resolveConversationProjectScope(userId, conversationId)
                : null;
            const turnContext = await buildChatTurnContext({
                userId,
                query,
                project,
                // The same picks the preparation step signed; re-read here.
                projectReferences: requestedProjectReferences,
                memorySemanticContext,
                profileVersionId,
                plan: accountPlan?.tier ?? null,
                conversationMode: memoryMode,
                // This route verifies a bundle another route issued, and never
                // asks the retrieval provider. The bundle says which semantic
                // steps shaped its selection; those are rebuilt from what the
                // issuing route stored and every other step is off.
                semantic: verifyingSemanticModes(envelope.payload.semanticSteps),
            });
            if (historyStale) return { turnContext: null, verification: { ok: false as const, reason: "stale" as const } };
            const verification = verifyChatContextBundle(token, {
                subjectKey: userId, conversationId: conversationId ?? null, modelId: requestedModelId,
                currentFingerprint: turnContext.fingerprint,
            });
            return { turnContext, verification };
        };
        const refuseContext = async (refusalReason: Extract<ReturnType<typeof verifyChatContextBundle>, { ok: false }>["reason"],
            claimedInitialFusion = false) => {
            const drifted =
                refusalReason === "stale" ||
                refusalReason === "expired";
            contextRefusalReasonForLog = drifted ? refusalReason : null;
            // Awaited rather than fired and forgotten: the response is
            // about to be returned, and a refusal that is never counted
            // is exactly the observation §22 wants. One upsert, on a path
            // that is rare by construction.
            await recordMemoryCounter(
                drifted ? "context_bundle_stale" : "context_bundle_rejected"
            );
            return drifted
                ? tracedJsonError(
                      "The conversation context changed while this message was being sent.",
                      "CHAT_CONTEXT_BUNDLE_STALE",
                      409,
                      traceId,
                      { requiresPreflight: true, ...(claimedInitialFusion ? { routerLocationRecovery: "saved" } : {}) }
                  )
                : tracedJsonError(
                      "Invalid chat context.",
                      "INVALID_CONTEXT_BUNDLE",
                      400,
                      traceId
                  );
        };
        let earlyContextRefusal: Response | undefined;
        const ownerIdForContext = session?.user?.id;
        const verifyPreparedContext = contextBundle && ownerIdForContext && conversationId && assistantMessageId && conversationRouting
            ? async () => {
                // The earlier routing row is owner-scoped. Do not inspect memory
                // or profile knowledge for a locked or non-Chat conversation.
                if (!hasConversationUnlockGrant(req, ownerIdForContext, conversationId, conversationRouting.password == null ? null : conversationRouting.passwordVersion)) {
                    earlyContextRefusal = conversationLockedResponse();
                    return false;
                }
                if (!isChatConversationKind(conversationRouting.kind)) {
                    earlyContextRefusal = conversationKindNotSupportedResponse();
                    return false;
                }
                const started = performance.now();
                const { verification } = await checkPricedContext(contextBundle, ownerIdForContext,
                    conversationRouting.assistantProfileVersionId ?? null, conversationRouting.memoryMode ?? null);
                console.info(JSON.stringify({ event: "chat_router_context_precheck", traceId,
                    durationMs: Math.round(performance.now() - started), outcome: verification.ok ? "valid" : verification.reason }));
                if (verification.ok) return true;
                // This rejected turn exits before the usual eligibility counters.
                const [response] = await Promise.all([
                    refuseContext(verification.reason),
                    recordMemoryCounter("chat_memory_eligible"),
                    recordMemoryCounter("context_bundle_presented"),
                ]);
                earlyContextRefusal = response;
                return false;
            } : undefined;
        /*
          Whether a response attempt is already bound to this assistant id in
          this conversation. One owner-scoped primary-key read, for the
          storage check below only: such a POST ends at the durable claim -- a
          reattach to that attempt, or the generic 409 for a different request
          under the same id -- and never writes an answer. It is still routed
          as any turn is, so the turn reaches the claim with the model it would
          have had. Only a Chat conversation can hold one: Review, continuation
          and Deep Research turns never claim an attempt.
        */
        // A failed read is not evidence that no attempt exists: the early
        // storage check is skipped and the durable claim and the write decide.
        let attemptAlreadyBound = false;
        let attemptPeekFailed = false;
        if (session?.user?.id && conversationId && assistantMessageId && conversationRouting?.productKey === "chat") {
            try {
                attemptAlreadyBound =
                    (await peekChatResponseAttempt(session.user.id, assistantMessageId))?.conversationId === conversationId;
            } catch (error) {
                attemptPeekFailed = true;
                logRequestError("chat_attempt_peek_failed", traceId, error, requestedModelId);
            }
        }
        /*
          A turn whose answer certainly could not be stored is refused before
          anything is paid for -- the Auto Router, the image classification
          beside it, the credit reservation, the provider -- instead of being
          routed, charged, streamed and then lost at the Message write
          (docs/policy/credit-and-cost-limits.md, "완료 분기의 정산").
          "Certainly" and nothing more: the message count is already at its
          limit, or the account's bytes are already over theirs. The answer
          row is counted as zero bytes -- a file-only answer or a failed
          artifact card is stored with an empty body -- and this turn's own
          message is already stored and counted, so it is not added again. No answer size is assumed -- the
          model is not chosen yet, and an image turn stores one line -- so a
          long answer that overflows is still the Message write's own locked
          check to refuse, as it always was. The conversation's own count only
          for one the owner-scoped read above found; otherwise the account's
          limits alone. Not for a POST that reattaches to an answer already
          there. Only the storage refusal stops the turn, and if the check
          itself fails, the write decides as it always has. Not for a Deep
          Research turn either: a refused desktop submission retries by
          updating its existing answer row, so it may need no new row at all.
        */
        const deepResearchTurn = modelId === DEEP_RESEARCH_MODEL_ID || Boolean(deepResearchDepth) || isResearchPreview;
        if (session?.user?.id && conversationId && assistantMessageId && !attemptAlreadyBound && !attemptPeekFailed && !deepResearchTurn) {
            try {
                await checkMessageCapacity(
                    prisma,
                    session.user.id,
                    conversationRouting ? conversationId : null,
                    1,
                    0
                );
            } catch (error) {
                if (apiSecurityResponse(error)) throw error;
                logRequestError(
                    "chat_message_capacity_precheck_failed",
                    traceId,
                    error,
                    requestedModelId
                );
            }
        }
        let fusion: { key: RouterLocationClaim; userId: string; requestDigest: string; expiresAt: number; searchUtcDate: string; resume: RouterLocationContinuation | null } | null = null;
        if (wantsFusion && conversationId && sourceUserMessageId && assistantMessageId && session?.user?.id) {
            const userId = session.user.id;
            if (!conversationRouting) throw routerLocationRefused();
            if (!hasConversationUnlockGrant(req, userId, conversationId, conversationRouting.password == null ? null : conversationRouting.passwordVersion)) return conversationLockedResponse();
            if (resumeToken === undefined && conversationRouting.routerLocationPreparations?.length) throw routerLocationRefused();
            if (!deterministicAutoSelection.routed || !(existingFusion ? autoTextTurnEligible : autoImageTurnEligible) ||
                !isChatConversationKind(conversationRouting.kind)) return refuseFusion();
            const head = conversationRouting.messages;
            if (existingFusion) {
                if (head?.length !== 2) return refuseFusion();
                const disabledPanels = parseStoredModelIds(conversationRouting.disabledPanels);
                const activeModels = parseStoredModelIds(conversationRouting.selectedModels).filter(id => !disabledPanels.includes(id));
                if (activeModels.length !== 1 || activeModels[0] !== modelId) return refuseFusion();
                if (head[0].id !== sourceUserMessageId || head[0].role !== "user" || conversationRouting.responseAttempts?.length) {
                    throw routerLocationRefused();
                }
                const previous = messages.at(-2);
                if (!previous?.id || previous.role !== head[1].role ||
                    (previous.id !== head[1].id && scopedMessageId(conversationId, previous.id) !== head[1].id)) {
                    return refuseFusion();
                }
            } else if (head?.length !== 1 || head[0].id !== sourceUserMessageId) return refuseFusion();
            await assertUserOperationalAccess(userId);
            await verifyDurableChatSourceMessage({ userId, conversationId, sourceUserMessageId, messages });
            if (verifyPreparedContext && !(await verifyPreparedContext())) return earlyContextRefusal!;
            const originalRequest = { ...fusionBody };
            delete originalRequest.currentLocation;
            delete originalRequest.routerLocationContinuation;
            const key = { conversationId, sourceUserMessageId, assistantMessageId };
            const requestDigest = routerLocationDigest({
                ...(existingFusion ? { historyHead: head } : {}),
                userId, key, originalRequest, tier: accountPlan?.tier, selectedModels: conversationRouting.selectedModels,
                disabledPanels: conversationRouting.disabledPanels, recoveryEpoch: conversationRouting.chatRecoveryEpoch,
                profile: conversationRouting.assistantProfileVersionId, memory: conversationRouting.memoryMode,
                selection: deterministicAutoSelection.modelId, eligible: deterministicAutoSelection.record.eligibleModelIds,
                prices: deterministicAutoSelection.candidateCreditsByModelId, versions: deterministicAutoSelection.versions,
                cohort: deterministicAutoSelection.cohort, combinedImage: combinedChatImageIntentEnabled(),
                presearch: process.env.CHAT_ROUTER_PRESEARCH_ENABLED === "true",
            });
            const resume = resumeToken === undefined ? null : openRouterLocation(resumeToken, requestDigest, process.env.NEXTAUTH_SECRET!);
            if (resumeToken !== undefined && (!resume || conversationRouting.routerLocationPreparations?.[0]?.requestDigest !== requestDigest)) throw routerLocationRefused();
            const expiresAt = resume?.expiresAt ?? await claimRouterLocation(key, requestDigest);
            if (!resume) {
                try {
                    await consumeChatLocationIntentLimit(req, identifyChatCaller(req, userId).subjectKey);
                } catch (error) {
                    if (apiSecurityResponse(error)?.status !== 429) throw error;
                    // Neither Router nor image classification has started. Keep
                    // ordinary Chat available without another semantic lookup.
                    return routerLocationResponse(null, traceId, { locationRateLimited: true });
                }
            }
            // Consent can cross UTC midnight; reconstruct the dated search
            // prompt the Router actually read when verifying its digest.
            const searchUtcDate = resume?.searchUtcDate ?? new Date().toISOString().slice(0, 10);
            fusion = { key, userId, requestDigest, expiresAt, searchUtcDate, resume };
        }
        const trivialRouterTurn = trivialRouterCandidate && autoTextTurnEligible && deterministicAutoSelection.routed &&
            !conversationRouting?.projectId && !conversationRouting?.assistantProfileVersionId &&
            conversationRouting?.messages?.[0]?.role === "user" &&
            conversationRouting.messages[0].id === sourceUserMessageId;
        const skipTrivialRouter = trivialRouterTurn && process.env.CHAT_TRIVIAL_ROUTER_FAST_PATH_ENABLED !== "false";
        // These first-turn probes request neither an image nor a file. Use
        // the ordinary Auto text selection without a standalone image call.
        const imageRouting = createChatTurnImageRouting(autoImageTurnEligible && !skipTrivialRouter
            ? { userId: session!.user!.id!, conversationId: conversationId!, text: profileTextFor(messages),
                plan: accountPlan, traceId, request: req, attachedPhoto: latestUserTurnHasAttachments(autoRoutingMessages) }
            : null, deterministicAutoSelection.routed && combinedChatImageIntentEnabled(), fusion?.resume?.image);
        let fusionRouterDigest: string | null = null;
        const finishRoutingTiming = latency.stage("routingMs");
        latency.dimensions.mode = deterministicAutoSelection.routed ? "auto" : "manual";
        if (trivialRouterTurn) latency.trivialRouterArm(skipTrivialRouter ? "fast_path" : "control");
        const routerSearchPlanCandidate = deterministicAutoSelection.routed &&
            Boolean(session?.user?.id) && webSearchMode === "always" && !currentLocation &&
            !mcpConnectionId && !turnCarriesAttachments(autoRoutingMessages);
        let historySearchActive = false;
        let preparedContinuation: ContinuationTurnSeedResult = { seed: null, outcome: "no_bridge" };
        const hasContinuation = Boolean(conversationRouting?.continuationBridge);
        const hasReviewHandoff = conversationRouting?.continuationBridge?.reviewHandoff != null;
        if (hasReviewHandoff && (isResearchPreview || deepResearchDepth || requestedModelConfig.usageClass === "deep-research" ||
            turnCarriesAttachments(messages))) {
            throw new ChatAccessError(400, "REVIEW_HANDOFF_TEXT_ONLY", "This comparison supports text questions and text models only.");
        }
        const readContinuation = async (): Promise<ContinuationTurnSeedResult> => {
            if (!session?.user?.id || !conversationId || !hasContinuation) return { seed: null, outcome: "no_bridge" };
            if (isResearchPreview || deepResearchDepth || requestedModelConfig.usageClass === "deep-research") return { seed: null, outcome: "no_bridge" };
            try {
                if (historySearchActive && !continuationHistorySearchEnabledFromValue(process.env.CHAT_CONTINUATION_HISTORY_SEARCH_ENABLED))
                    return { seed: null, outcome: "flag_off" };
                if (!hasReviewHandoff && !(await isExternalContinuationEnabledCached())) return { seed: null, outcome: "flag_off" };
                return await loadContinuationTurnSeed({ userId: session.user.id, conversationId, request: req, prepared: preparedContinuation.seed });
            } catch (error) {
                if (hasReviewHandoff) throw error;
                logRequestError("chat_continuation_seed_failed", traceId, error);
                return { seed: null, outcome: "read_failed" };
            }
        };
        if (hasContinuation) {
            preparedContinuation = await readContinuation();
            continuation.receipt = continuationReceipt({ traceId, assistantMessageId: assistantMessageId ?? "",
                selected: req.headers.has(PASSAGE_HEADER), outcome: isResearchPreview || deepResearchDepth || requestedModelConfig.usageClass === "deep-research"
                    ? "unsupported" : preparedContinuation.outcome, plan: preparedContinuation.seed?.plan });
        }
        // Owner-approved default-on source input; explicit false remains the kill switch.
        let importedSource = deterministicAutoSelection.routed &&
            continuationAutoSourceEnabledFromValue(process.env.CHAT_CONTINUATION_AUTO_SOURCE_ENABLED) && !fusion
            ? preparedContinuation.seed?.prompt.transcriptText ?? undefined : undefined;
        historySearchActive = Boolean(importedSource && continuationHistorySearchEnabledFromValue(process.env.CHAT_CONTINUATION_HISTORY_SEARCH_ENABLED) &&
            new TextEncoder().encode(importedSource).length <= HISTORY_SOURCE_MAX_BYTES);
        const verifyImportedSource = async () => {
            const checked = await readContinuation();
            return Boolean(importedSource && checked.seed?.prompt.transcriptText === importedSource &&
                continuationAutoSourceEnabledFromValue(process.env.CHAT_CONTINUATION_AUTO_SOURCE_ENABLED));
        };
        const presearchFlagEnabled = process.env.CHAT_ROUTER_PRESEARCH_ENABLED === "true";
        const allowRouterSearchPlan = !hasContinuation && routerSearchPlanCandidate && presearchFlagEnabled;
        const textRefinerTrial = textRefinerTrialCandidate && refinerPreview?.mode === "auto" && !hasContinuation;
        // Set only when the router model was actually asked.
        let routerCallOutcome = null as string | null;
        let routerCandidateMismatch: true | undefined;
        let routerOfferedModelIds: readonly string[] | undefined;
        // A combined router call slower than this starts the separate image
        // classification beside it (off unless CHAT_ROUTER_IMAGE_HEDGE_MS).
        const imageHedgeMs = imageRouting.context ? chatRouterImageHedgeMs() : null;
        const imageHedge = imageHedgeMs ? setTimeout(() => imageRouting.hedge(), imageHedgeMs) : null;
        let llmPick = deterministicAutoSelection.routed && !skipTrivialRouter
            ? await pickAutoModelWithLlm({
                      // A client that goes away stops the paid call with it.
                      abortSignal: req.signal,
                      importedSource,
                      ...(importedSource ? { verifyImportedSource } : {}),
                      ...(historySearchActive ? { historySearch: {
                          source: () => importedSource,
                          verify: verifyImportedSource,
                          read: async (queries: string[]) => {
                              if (!preparedContinuation.seed || !session?.user?.id || !conversationId) throw new Error("History access refused");
                              const result = await searchContinuationHistory({ userId: session.user.id, conversationId, request: req,
                                  prepared: preparedContinuation.seed, queries,
                                  enabled: () => continuationHistorySearchEnabledFromValue(process.env.CHAT_CONTINUATION_HISTORY_SEARCH_ENABLED) &&
                                      continuationAutoSourceEnabledFromValue(process.env.CHAT_CONTINUATION_AUTO_SOURCE_ENABLED) });
                              preparedContinuation = result;
                              if (!result.seed) throw new Error("History access refused");
                              importedSource = result.seed.prompt.transcriptText ?? undefined;
                          },
                      } } : {}),
                      prompt: profileTextFor(autoRoutingMessages),
                      previousAnswer: previousAnswerExcerpt(autoRoutingMessages),
                      eligibleModelIds:
                          deterministicAutoSelection.record.eligibleModelIds,
                      models: routerCandidateInputs.models,
                      creditsByModelId:
                          deterministicAutoSelection.candidateCreditsByModelId,
                      ruleModelId: deterministicAutoSelection.modelId,
                      taskKind: deterministicAutoSelection.record.taskKind,
                      userId: session?.user?.id ?? null,
                      conversationId: conversationId ?? null,
                      traceId,
                      preparedGuidance: existingFusion || textRefinerTrial ? preparedRouterGuidance : undefined,
                      // Atomic Refiner consume restores this exact preview
                      // before provider dispatch. A second rewrite would be
                      // discarded, including an explicit keep-original choice.
                      rewriteAllowed: !importedSource && !refinerPreview && !turnCarriesAttachments(autoRoutingMessages) &&
                          !previousAnswerWasCut(autoRoutingMessages),
                      verifyPreparedContext: fusion ? undefined : verifyPreparedContext,
                      ...(fusion ? { locationFusion: { authoredText: latestUserPromptText(messages), scope: existingFusion ? "existing" : undefined,
                          resume: fusion.resume, searchUtcDate: fusion.searchUtcDate,
                          onRouterDigest: (value: string) => { fusionRouterDigest = value; } } } : {}),
                      fileContext: fileRoutingContext,
                      searchPlan: fusion?.resume?.searchPlan ?? allowRouterSearchPlan,
                      imageIntent: imageRouting.context,
                      onImageDecision: imageRouting.accept,
                      onCallOutcome: (outcome, candidateMismatch) => {
                          routerCallOutcome = outcome;
                          routerCandidateMismatch = candidateMismatch;
                      },
                      onCandidatesResolved: (ids) => { routerOfferedModelIds = ids; },
                      // An image turn is not a routing decision a chat model
                      // answered; its row would teach the router the wrong thing.
                      recordDecision: (pick) => importedSource ? Promise.resolve(false) : pick?.requiresFileGeneration
                          ? Promise.resolve(true)
                          : imageRouting.resolve().then((decision) => !decision.image),
                  })
            : null;
        if (imageHedge) clearTimeout(imageHedge);
        finishRoutingTiming();
        if (fusion?.resume && fusion.resume.routerDigest !== fusionRouterDigest) throw routerLocationRefused();
        if (earlyContextRefusal) return earlyContextRefusal;
        const detectedImageDecision = await imageRouting.resolve();
        // A document about images is still a file request, not an image turn.
        let autoImageDecision: ChatImageDecision = llmPick?.requiresFileGeneration
            ? { image: false as const } : detectedImageDecision;
        // Every routing decision is measured, chat outcomes included. The
        // standalone call records its own; the combined router's is recorded
        // here, before the turn branches.
        let imageRoutingDecisionId: string | null = detectedImageDecision.image ? detectedImageDecision.routingDecisionId ?? null : null;
        const combinedImageOutcome = imageRouting.combinedOutcome();
        const combinedImageContext = combinedImageOutcome ? await imageRouting.context?.catch(() => null) : null;
        if (!imageRoutingDecisionId && combinedImageOutcome && combinedImageContext && session?.user?.id) {
            const context = combinedImageContext;
            imageRoutingDecisionId = await recordImageRoutingDecision({
                userId: session.user.id,
                conversationId: conversationId ?? null,
                source: "auto_chat",
                routerModelId: context?.modelId ?? "unknown",
                decision: autoImageDecision,
                outcome: autoImageDecision.image ? "image" : combinedImageOutcome === "error" ? "error" : "chat",
                followUp: autoImageDecision.image ? autoImageDecision.prompt !== null : false,
                attachedPhoto: context?.attachedPhoto ?? false,
                candidateCount: context?.candidates.length ?? 0,
                latencyMs: null,
            });
        } else if (imageRoutingDecisionId && detectedImageDecision.image && !autoImageDecision.image && session?.user?.id) {
            await overrideImageRoutingDecisionAsChat({ decisionId: imageRoutingDecisionId, userId: session.user.id });
        }
        // The id travels with the decision, so a location-consent resume (which
        // replays the sealed decision) links and overrides the same record.
        if (imageRoutingDecisionId && autoImageDecision.image && !autoImageDecision.routingDecisionId) {
            autoImageDecision = { ...autoImageDecision, routingDecisionId: imageRoutingDecisionId };
        }
        // A request that started without an authorised plan cannot acquire a new
        // source after the Router has already decided from the native view.
        let afterRoutingContinuation = preparedContinuation.seed ? await readContinuation() : preparedContinuation;
        if (importedSource && !continuationAutoSourceEnabledFromValue(process.env.CHAT_CONTINUATION_AUTO_SOURCE_ENABLED))
            afterRoutingContinuation = { seed: null, outcome: "flag_off" };
        const continuationRevoked = Boolean(importedSource && (!afterRoutingContinuation.seed ||
            afterRoutingContinuation.seed.prompt.transcriptText !== importedSource));
        if (continuationRevoked) {
            llmPick = null;
            routerCallOutcome = "source_revoked";
        }
        preparedContinuation = afterRoutingContinuation;
        let continuationContextConsumed = false;
        const executeTurn = async (
            llmPick: Awaited<ReturnType<typeof pickAutoModelWithLlm>>,
            routerCallOutcome: string | null,
            preparedContinuation: ContinuationTurnSeedResult,
            replanned = false,
        ): Promise<Response> => {
        const autoSelection = applyLlmModelPick(
            deterministicAutoSelection,
            llmPick?.modelId ?? null,
            {
                // Restrict capabilities only for an identified file request.
                // A missing semantic decision retains ordinary Auto recovery;
                // offering file tools to every turn would disable that recovery.
                required: llmPick?.requiresFileGeneration === true,
                capableModelIds: fileCapableModelIds,
            },
            // A model ID outside this request's menu keeps the rule's choice.
            // Other router failures prefer the requested model, which can
            // supply file tools when the rule could not detect a file request.
            routerCallOutcome !== null && routerCallOutcome !== "picked" &&
                !(routerCallOutcome === "invalid" && routerCandidateMismatch) ? requestedModelId : null,
            routerOfferedModelIds
        );
        const autoRouted = guestAutoSelection?.routed === true ||
            autoSelection.routed;
        const autoRecord = guestAutoSelection?.routed
            ? guestAutoSelection.record
            : autoSelection.routed
              ? autoSelection.record
              : null;
        const autoVersions = guestAutoSelection?.routed
            ? guestAutoSelection.versions
            : autoSelection.routed
              ? autoSelection.versions
              : null;
        const effectiveModelId = guestAutoSelection?.routed
            ? guestAutoSelection.modelId
            : autoSelection.routed
              ? autoSelection.modelId
            : requestedModelId;
        // The router call's rewrite (docs/ui-contracts/prompt-refiner-suggestion.md,
        // "Auto router rewrite"): only on a signed-in turn this router routed,
        // never on top of a Refiner suggestion already applied, and only to the
        // execution view -- the stored user message stays as the user wrote it.
        let autoRewrite: string | null = null;
        if (
            !guestAutoSelection?.routed &&
            autoSelection.routed &&
            llmPick?.rewrite &&
            !refinerPreview
        ) {
            const rewritten = withRouterRewrite(executionMessages, llmPick.rewrite);
            if (rewritten !== executionMessages) {
                executionMessages = [...rewritten];
                autoRewrite = llmPick.rewrite;
            }
        }
        let autoSelectionRecorded = false;
        const recordAutoSelection = () => {
            if (autoSelectionRecorded || !autoRouted || !autoRecord) return;
            autoSelectionRecorded = true;
            console.info(JSON.stringify({
                event: "chat_auto_routed",
                traceId,
                conversationId,
                requestedModelId,
                selectedModelId: effectiveModelId,
                selectionReason: autoRecord.selectionReason,
                routerVersion: autoVersions?.decision ?? "unknown",
                limitedReleaseException:
                    guestAutoSelection?.routed
                        ? null
                        : autoSelection.routed
                          ? autoSelection.cohort.limitedReleaseException ?? null
                          : null,
                timestamp: new Date().toISOString(),
            }));
            // Loud, and every time -- but only about a turn that was actually
            // routed. A routed turn that only routed because a drill said so
            // must be legible as one in the record it produces.
            if (
                !guestAutoSelection?.routed &&
                autoSelection.routed &&
                autoSelection.cohort.drillOverride
            ) {
                console.warn(JSON.stringify({
                    event: "chat_auto_readiness_overridden",
                    traceId,
                    conversationId,
                    reason: autoSelection.cohort.drillOverride,
                    selectedModelId: effectiveModelId,
                    environment: resolveDeploymentEnvironment(),
                    timestamp: new Date().toISOString(),
                }));
            }
            if (
                !guestAutoSelection?.routed &&
                autoSelection.routed &&
                autoSelection.cohort.initialReleaseAuthority
            ) {
                console.warn(JSON.stringify({
                    event: "chat_auto_readiness_exception_used",
                    traceId,
                    conversationId,
                    reason: autoSelection.cohort.initialReleaseAuthority,
                    selectedModelId: effectiveModelId,
                    environment: resolveDeploymentEnvironment(),
                    timestamp: new Date().toISOString(),
                }));
            }
        };
        // A Refiner preview is tentative until the same view is atomically
        // revalidated and consumed after deterministic preflight refusals.
        if (!hasContinuation && !refinerPreview && !fusion) recordAutoSelection();
        const routedCatalogModel = autoRouted
            ? runtimeModelMap.get(effectiveModelId)
            : requestedModelConfig;
        // The Router only ever considers runtime models that are enabled and
        // not catalogue-deleted, so a miss here means the Router returned
        // something outside the list it was given. Falling back to the
        // requested model keeps the answer, and the log says it happened --
        // silently answering from a model nobody chose is the one outcome
        // worse than either.
        if (autoRouted && !routedCatalogModel) {
            console.error(JSON.stringify({
                event: "chat_auto_routed_model_missing",
                traceId,
                selectedModelId: effectiveModelId,
                timestamp: new Date().toISOString(),
            }));
        }
        const dispatchModel = routedCatalogModel?.enabled && !routedCatalogModel.catalogDeleted
            ? routedCatalogModel
            : requestedModelConfig;
        const appliedEffortFor = (model: typeof dispatchModel) =>
            reasoningEffort && (effortSteps ? modelReasoningEffortSteps(model) : modelReasoningEfforts(model)).includes(reasoningEffort)
                ? reasoningEffort : undefined;
        let appliedEffort = appliedEffortFor(dispatchModel);
        const modelConfig = modelWithReasoningEffort(dispatchModel, appliedEffort);
        if (desktop && (modelConfig.usageClass === "deep-research") !== Boolean(deepResearchDepth)) {
            return tracedJsonError("The Desktop research selection changed.", "DEEP_RESEARCH_UNAVAILABLE", 403, traceId);
        }
        if (hasUnsupportedGeminiPrefill(modelConfig, executionMessages)) {
            return returnKnownUndispatchedGuestAutoRefusal(tracedJsonError(
                "Gemini 3.6 and later requests must end with a user message.",
                "GEMINI_PREFILLED_MODEL_TURN_UNSUPPORTED",
                400,
                traceId
            ));
        }
        // The model that will answer, not the one that was asked for: Auto's
        // choice passes the same operational gate as a manual one.
        const adminModelAccess = await assertModelRuntimeAvailable(modelConfig.id);
        if (!adminModelAccess.allowed) {
            return returnKnownUndispatchedGuestAutoRefusal(tracedJsonError(
                adminModelAccess.reason || "This model is temporarily unavailable.",
                "MODEL_TEMPORARILY_UNAVAILABLE",
                503,
                traceId,
                // The same shape the MODEL_RETIRED branch above already uses: a
                // copy key and its parameter, so the sentence is written where
                // the reader's language is known (EM-15). `message` above stays
                // English for logs and for a client that has not learned the
                // key. An operator's own note has no key -- it is their words,
                // in whatever language they wrote them, and it travels as text.
                adminModelAccess.notice
                    ? adminModelAccess.notice.source === "localised"
                        ? {
                              noticeCopyKey: adminModelAccess.notice.copyKey,
                              ...(adminModelAccess.notice.replacementModelName
                                  ? {
                                        replacementModelName:
                                            adminModelAccess.notice
                                                .replacementModelName,
                                    }
                                  : {}),
                          }
                        : { noticeText: adminModelAccess.notice.text }
                    : undefined
            ));
        }
        dispatchProviderForLog = modelConfig.provider;
        dispatchModelIdForLog = modelConfig.id;
        // webSearchMode === "always" only ever enables a model's OWN
        // provider-native search tool when its exact catalog id is
        // confirmed-supported -- it never adds or swaps in a different
        // model (see lib/webSearchCapability.ts for the support matrix).
        const webSearchCapability = getWebSearchCapability(modelConfig);
        const webSearchRequested = webSearchMode === "always";
        // Which search backends this process can actually reach, resolved once
        // and read by everything below. The composer, the picker, preflight and
        // availability all answer from the same function, so a model offered as
        // search-ready here is one every other surface also called search-ready.
        const searchBackendReadiness = resolveWebSearchBackendReadiness();
        // Dispatchability, not declared support -- the same question the
        // composer, the credit estimate, preflight and availability all answer
        // with `nativeSearchIsDispatchable`. A native capability whose
        // per-query cost the request cannot bound is one nothing may attach,
        // and deciding that here rather than at the reservation is what keeps
        // this turn from being the only place that says no.
        const nativeSearchEnabled =
            webSearchRequested &&
            nativeSearchIsDispatchable(webSearchCapability);
        // The other route. Never true at the same time as the one above -- a
        // capability is native or application-managed -- and kept as its own
        // name because the two differ in which budget pays, which tools may
        // coexist with them, and where the citations come from.
        // Which caching path this turn is, decided once here and read by both
        // the budget and the request builder below.
        //
        // A turn that attaches a provider-native server tool is a different
        // path, not the same path with a flag: Anthropic writes the cache again
        // on every iteration of the agentic loop a server tool runs, and only
        // does so because our marker is present. `lib/anthropicPromptCaching.ts`
        // holds the reasoning and the fact that the search variant is off.
        //
        // Computed here rather than at either call site because the two are
        // hundreds of lines apart, and two independent readings of
        // `nativeSearchEnabled` is exactly the drift that would put a marker on
        // a turn whose budget did not authorise it.
        const appManagedSearchEnabled =
            webSearchRequested &&
            appManagedSearchIsDispatchable(
                webSearchCapability,
                searchBackendReadiness
            );
        const promptCachePath: AnthropicPromptCachePath = nativeSearchEnabled
            ? "chat_turn_native_search"
            : "chat_turn";
        const requestAttachments = (isResearchPreview
            ? executionMessages
            : messages
        ).flatMap((message) =>
            Array.isArray(message.attachments)
                ? (message.attachments as IncomingAttachment[])
                : []
        );
        const latestMessage = executionMessages[executionMessages.length - 1];
        const latestMessageAttachmentCount = Array.isArray(
            latestMessage?.attachments
        )
            ? latestMessage.attachments.length
            : 0;
        /*
          The handles the model is given for this turn's own files.

          `att_1`, `att_2`, in the order the composer sent them. Minted per
          request and meaningless outside it: not a row id, not a storage key,
          and it addresses no route -- which is the whole reason it is safe to
          put in a prompt at all. A model that could name a storage location
          could quote one, and a quoted location is a link that looks real.

          Built from the resolved rows for a signed-in caller, so the name and
          the media type the model reads are the ones the server stored rather
          than the ones the request declared.
        */
        const turnAttachmentDescriptors: TurnAttachmentDescriptor[] = (
            Array.isArray(latestMessage?.attachments)
                ? (latestMessage.attachments as IncomingAttachment[])
                : []
        ).map((attachment, index) => {
            const key = attachmentReferenceKey(attachment);
            const resolved = key ? resolvedAttachments.get(key) : undefined;
            return {
                handle: turnAttachmentHandle(index),
                name:
                    resolved?.name ??
                    (typeof attachment.name === "string" ? attachment.name : "file"),
                mediaType:
                    resolved?.mediaType ??
                    (typeof attachment.mediaType === "string"
                        ? attachment.mediaType
                        : "application/octet-stream"),
                byteSize: resolved?.size ?? 0,
            };
        });
        /**
         * The bytes behind those handles, filled in as the message loop reads
         * each file. Only the turn's own attachments, and only in memory for
         * the length of the request -- the batch generator is the single
         * reader.
         */
        const turnAttachmentBytes = new Map<
            string,
            { name: string; mediaType: string; bytes: Uint8Array }
        >();
        const revisionEnabled = generatedArtifactRevisionEnabled() && Boolean(session?.user?.id && conversationId && assistantMessageId);
        const revisionSources = new Map<string, ArtifactRevisionSource>();
        if (latestMessageAttachmentCount > MAX_ATTACHMENTS) {
            throw new ChatAccessError(
                413,
                "TOO_MANY_ATTACHMENTS",
                `A chat request can contain at most ${MAX_ATTACHMENTS} attachments.`
            );
        }
        // No refusal for the conversation's file count: past
        // MAX_CONVERSATION_ATTACHMENTS the oldest earlier files are named to
        // the model and left out (see `olderAttachmentsToOmit`), so a long
        // conversation can always be continued.
        /*
          One attachment is named once per turn, whichever handle names it.

          The set used to be storage keys, which is what the request carried.
          It carries opaque ids now, so the identity being deduplicated is the
          reference -- and the guest path, whose keys are derived from the
          caller's own signed identity, keeps deduplicating on the key because
          that is the only name a guest object has.

          A retry's repeat across messages was collapsed above, so what reaches
          this refusal is a file named twice on one message.
        */
        const attachmentIdentities = new Set<string>();
        for (const attachment of requestAttachments) {
            const hasInlineData = typeof attachment?.data === "string";
            if (hasInlineData) {
                throw new ChatAccessError(
                    400,
                    "INLINE_ATTACHMENT_FORBIDDEN",
                    "Attachments must be uploaded before sending."
                );
            }
            const identity = attachmentIdentity(attachment);
            if (identity) {
                if (attachmentIdentities.has(identity)) {
                    throw new ChatAccessError(
                        400,
                        "DUPLICATE_ATTACHMENT_OBJECT",
                        "Duplicate attachment objects are not allowed."
                    );
                }
                attachmentIdentities.add(identity);
            }
        }
        // Resolved before the model, because Auto needs the plan to decide
        // whether this account is routed at all. Reused here rather than
        // fetched twice.
        const billingPlan = accountPlan;
        const userPlan = billingPlan?.tier;
        const access =
            earlyAccess ??
            identifyChatCaller(
                req,
                session?.user?.id,
                userPlan,
                billingPlan
                    ? {
                          dailyMessageLimit: billingPlan.dailyMessageLimit,
                          monthlyMessageLimit: billingPlan.monthlyMessageLimit,
                      }
                    : undefined
            );
        refusalSubjectForLog = {
            subjectKey: access.subjectKey,
            userId: access.userId ?? null,
            // A signed-in account with no resolved plan reads as Guest rather
            // than as a paid one -- the same rule the shadow router uses.
            plan: access.kind === "guest" ? "Guest" : (access.plan ?? "Free"),
        };
        // Attachments are gated per access kind rather than by "is there a
        // session". A guest may send one ephemeral file per message, uploaded
        // through /api/chat/guest-attachment and already validated and parsed
        // there; an account keeps the durable, plan-gated flow unchanged.
        if (requestAttachments.length > 0) {
            if (!(await getOperationalFeatureFlags()).attachmentsEnabled) {
                return tracedJsonError(
                    "Attachments are temporarily disabled for operational maintenance.",
                    "ATTACHMENTS_DISABLED_BY_ADMIN",
                    503,
                    traceId
                );
            }
            if (access.kind === "guest") {
                if (
                    latestMessageAttachmentCount >
                    GUEST_MAX_ATTACHMENTS_PER_MESSAGE
                ) {
                    throw new ChatAccessError(
                        413,
                        "GUEST_TOO_MANY_ATTACHMENTS",
                        "Guests can attach one file per message. Sign in to send more."
                    );
                }
                if (
                    requestAttachments.length >
                    GUEST_MAX_CONVERSATION_ATTACHMENTS
                ) {
                    throw new ChatAccessError(
                        413,
                        "GUEST_TOO_MANY_CONVERSATION_ATTACHMENTS",
                        "This guest chat has reached its file limit. Sign in to keep attaching files."
                    );
                }
            } else if (!billingPlan?.allowAttachments) {
                return featureNotIncludedResponse("attachments");
            }
        }
        assertModelAccess(access, modelConfig);
        if (access.kind === "guest" && !guestVerificationComplete) {
            verificationGrant.setCookie = await ensureGuestVerified(
                req,
                turnstileToken,
                "guest_chat",
                { traceId }
            );
        }
        if (conversationId && assistantMessageId) {
            if (!session?.user?.id) {
                return tracedJsonError(
                    "Authentication required.",
                    "AUTHENTICATION_REQUIRED",
                    401,
                    traceId
                );
            }
            const conversation = await prisma.conversation.findUnique({
                where: { id: conversationId },
                select: {
                    userId: true,
                    password: true, passwordVersion: true,
                    selectedModels: true,
                    kind: true,
                    memoryMode: true,
                    productKey: true,
                    chatRecoveryEpoch: true,
                    assistantProfileVersionId: true,
                },
            });
            conversationMemoryMode = conversation?.memoryMode ?? null;
            // The stored product, read here because this is where the
            // conversation is already fetched under an ownership check. §6:
            // once the row exists, its own productKey is the only source --
            // never the surface the request came from.
            conversationProductKey = conversation?.productKey ?? null;
            latency.dimensions.product = conversationProductKey === "chat" || conversationProductKey === "review"
                ? conversationProductKey : "unknown";
            conversationRecoveryEpoch = conversation?.chatRecoveryEpoch ?? null;
            conversationProfileVersionId =
                conversation?.assistantProfileVersionId ?? null;
            if (!conversation || conversation.userId !== session.user.id) {
                return tracedJsonError(
                    "Conversation access denied.",
                    "CONVERSATION_FORBIDDEN",
                    403,
                    traceId
                );
            }
            if (
                !hasConversationUnlockGrant(
                    req,
                    session.user.id,
                    conversationId,
                    conversation.password == null ? null : conversation.passwordVersion
                )
            ) {
                return conversationLockedResponse();
            }
            // Image conversations never accept chat messages; their model
            // comes from the image generation layer, not selectedModels.
            // See docs/policy/image-generation.md section 1.
            if (!isChatConversationKind(conversation.kind)) {
                return conversationKindNotSupportedResponse();
            }
            const selectedConversationModels = Array.from(
                new Set(parseStoredModelIds(conversation.selectedModels))
            )
                .filter((selectedModelId) => {
                    const selectedModel = runtimeModelMap.get(selectedModelId);
                    return selectedModel?.enabled && !selectedModel.catalogDeleted;
                })
                .slice(0, APP_DEFAULTS.maxSelectedModels);
            const maxModels = billingPlan
                ? effectivePlanModelLimit(billingPlan)
                : 1;
            if (selectedConversationModels.length > maxModels) {
                return tracedJsonError(
                    `Your plan allows up to ${maxModels} models per conversation.`,
                    "PLAN_MODEL_LIMIT_EXCEEDED",
                    403,
                    traceId
                );
            }
            // Skipped on a routed turn, and only there. The check exists to
            // stop a client asking for a model the conversation does not have
            // selected; in Auto the user selected no model for this turn, the
            // server did, and `selectedModels` is the manual list it is not
            // choosing from.
            if (
                !autoRouted &&
                selectedConversationModels.length > 0 &&
                !selectedConversationModels.includes(requestedModelId) &&
                // The stored list, not the filtered one: the filter above keeps
                // enabled models only, and the retired id is disabled.
                !(
                    retiredModelIdSubstituted !== null &&
                    parseStoredModelIds(conversation.selectedModels).includes(
                        retiredModelIdSubstituted
                    )
                )
            ) {
                console.warn(JSON.stringify({
                    event: "chat_model_selection_denied",
                    code: "MODEL_NOT_SELECTED",
                    status: 403,
                    traceId,
                    conversationId,
                    requestedModelId,
                    selectedModelIds: selectedConversationModels,
                    timestamp: new Date().toISOString(),
                }));
                return withoutRejectionLine(tracedJsonError(
                    "The requested model is not selected for this conversation.",
                    "MODEL_NOT_SELECTED",
                    403,
                    traceId
                ));
            }
        }
        const userObjectPrefix = ownAttachmentPrefix;
        // One guest's storage scope, derived from their own signed identity.
        // Computed here rather than compared against a value from the request,
        // so a crafted objectKey can only ever resolve inside the caller's own
        // prefix -- there is nothing to guess and nothing to enumerate.
        const guestObjectPrefix =
            access.kind === "guest"
                ? guestAttachmentPrefix(
                      access.subjectKey,
                      getGuestAttachmentSecret()
                  )
                : null;

        let activeModel;
        try {
            activeModel = isResearchPreview ? getResearchPreviewAiModel(modelConfig) : getActiveAiModel(modelConfig);
        } catch (error) {
            const code = catalogueHostRefusalCode(error);
            if (!code) throw error;
            return returnKnownUndispatchedGuestAutoRefusal(tracedJsonError(
                "This model cannot be sent through the catalogue route.",
                code,
                409,
                traceId
            ));
        }
        let estimatedInputTokens = 0;
        let totalAttachmentBytes = 0;
        // Earlier messages' files read whole have a byte share of their own, the
        // same size as the turn's: past it they are named to the model and left
        // out, as past the token share, so a conversation's history can never
        // stop a new message from being sent.
        let pastAttachmentBytes = 0;
        // How many of the oldest earlier files this turn walks past without
        // reading: the conversation's count above MAX_CONVERSATION_ATTACHMENTS.
        // The turn's own files (at most MAX_ATTACHMENTS) are never among them.
        // Counted as the loop below reads them: an assistant message's
        // attachments are never read, so they never take a place.
        const readAttachmentCount = (message: (typeof executionMessages)[number]) =>
            message.role !== "assistant" && Array.isArray(message.attachments)
                ? message.attachments.length
                : 0;
        const olderAttachmentsToOmit = Math.max(
            0,
            executionMessages.reduce(
                (count, message) => count + readAttachmentCount(message),
                0
            ) - MAX_CONVERSATION_ATTACHMENTS
        );
        const countOmittedSlots = oldestAttachmentSlots(
            executionMessages.map(readAttachmentCount),
            olderAttachmentsToOmit
        );
        /*
          The files that count leaves out are still asked about: a lost file is
          refused, never silently skipped (docs/policy/user-attachment-persistence.md
          §11.4). Asked all at once, before the loop, so a long conversation
          costs one round of HEADs rather than one per file in turn. A file
          already recorded unavailable needs no question; one storage cannot
          answer for is left out, as on the byte share.
        */
        const countOmittedMissingKeys = new Set<string>();
        if (olderAttachmentsToOmit > 0) {
            const keys: string[] = [];
            let remaining = olderAttachmentsToOmit;
            for (const [index, message] of executionMessages.entries()) {
                if (remaining <= 0 || index === executionMessages.length - 1) break;
                if (readAttachmentCount(message) === 0) continue;
                for (const incoming of message.attachments as IncomingAttachment[]) {
                    if (remaining <= 0) break;
                    remaining -= 1;
                    const referenceKey = attachmentReferenceKey(incoming);
                    const resolved = referenceKey
                        ? resolvedAttachments.get(referenceKey)
                        : undefined;
                    if (resolved?.unavailableAt) continue;
                    // Only a key the caller owns is ever asked about, so this
                    // probe can never tell anyone whether another account's
                    // object exists. The loop below refuses any other key
                    // before reading; a guest chat never reaches this count.
                    const key =
                        resolved?.objectKey ??
                        (typeof incoming?.objectKey === "string" ? incoming.objectKey : null);
                    if (key && userObjectPrefix && key.startsWith(userObjectPrefix)) {
                        keys.push(key);
                    }
                }
            }
            for (let start = 0; start < keys.length; start += 16) {
                const batch = keys.slice(start, start + 16);
                const probes = await Promise.all(batch.map((key) => probeR2Object(key)));
                probes.forEach((probe, offset) => {
                    if (probe.state === "missing") countOmittedMissingKeys.add(batch[offset]);
                });
            }
        }
        let totalExtractedCharacters = 0;
        // Earlier messages' files share half the input allowance; past it they
        // are left out of the turn rather than failing it. See
        // lib/chatAttachmentLimits.ts.
        const pastAttachmentTokenBudget = pastTurnAttachmentTokenBudget(
            access.kind === "guest"
                ? guestChatMaxInputTokens()
                : accountChatMaxInputTokens(modelConfig)
        );
        let pastAttachmentTokens = 0;
        let totalImageCount = 0;
        let totalBase64ImagePayloadBytes = 0;
        // Paid OCR reached from inside an archive, and how much of it this
        // request has been allowed. See `maxOcrPdfs` in lib/chatArchiveLimits.
        let archiveOcrBudget = 0;
        let archiveOcrUsed = 0;
        // Shared with the composer estimate and the comparison preflight so a
        // Korean conversation is not reserved several times too small here and
        // correctly elsewhere -- see lib/chatTokenEstimate.ts.
        //
        // The shadow accumulator hangs off this alias rather than off each call
        // site: every text-derived contribution to estimatedInputTokens already
        // passes through here, so one wrapper captures them all and none can be
        // forgotten later. It only observes -- the returned value is unchanged.
        const shadowAccumulator = isTokenEstimateShadowEnabled()
            ? createShadowAccumulator({
                  controlVersion: ACTIVE_ESTIMATOR_VERSION,
                  candidateVersion: SHADOW_CANDIDATE_ESTIMATOR_VERSION,
              })
            : null;
        // The segment-level companion to `estimatedInputTokens`. The number is
        // what the rest of this handler reads; the breakdown is what the
        // reservation needs, because the calibration widens each character
        // segment by its own margin and a bare total has thrown that mix away.
        // Both are fed from this one alias so neither can drift from the other
        // -- `tests/chatBudgetBreakdown.test.mjs` pins that they agree.
        const inputEstimate = createTokenEstimateAccumulator();
        // The part of each image's flat allowance that its measured size does
        // not account for. Reserved and charged, never counted against the
        // input limit -- see `lib/chatImageInputTokens.ts`.
        let reservationOnlyInputTokens = 0;
        const estimateTextTokens = (text: string) => {
            shadowAccumulator?.add(text);
            const raw = estimatePromptTokens(text);
            // The per-piece floor is a minimum, not a prediction: an empty
            // message still costs the provider its role framing. It is counted
            // as an opaque token so no tokenizer margin is applied to it.
            if (raw > 0) inputEstimate.addText(text);
            else inputEstimate.addTokens(1);
            return Math.max(1, raw);
        };

        const providerContextQueues = new Map<string, ModelMessage[][]>();
        if (
            !isResearchPreview &&
            conversationId &&
            session?.user?.id &&
            modelConfig.reasoning !== undefined
        ) {
            try {
                const storedContexts =
                    await prisma.messageProviderContext.findMany({
                        where: {
                            // Reasoning traces belong to the model that
                            // produced them. On a turn Auto routed elsewhere
                            // there is nothing stored for the new model, so
                            // nothing is restored -- which is correct: another
                            // model's reasoning is not this model's context.
                            modelId: modelConfig.id,
                            message: { conversationId },
                        },
                        orderBy: { createdAt: "asc" },
                        select: {
                            responseMessages: true,
                            message: { select: { content: true } },
                        },
                    });
                for (const stored of storedContexts) {
                    const restored = parseProviderResponseMessages(
                        stored.responseMessages
                    );
                    if (!restored) continue;
                    const queue =
                        providerContextQueues.get(stored.message.content) || [];
                    queue.push(restored);
                    providerContextQueues.set(stored.message.content, queue);
                }
            } catch (error) {
                // Provider context improves reasoning continuity but must not
                // make an otherwise valid conversation unreadable if the
                // private side table is temporarily unavailable.
                logRequestError(
                    "provider_context_load_failed",
                    traceId,
                    error,
                    requestedModelId
                );
            }
        }

        // Policy: docs/policy/external-conversation-import-and-memory.md.
        // The §10 context bundle: what memory this request may carry, and
        // proof that it is the same context the request was priced against.
        //
        // No bundle means no memory, and that is not a degraded fallback: a
        // request whose price did not include a memory block must not send
        // one, or the user is charged for one prompt and shown another. It is
        // also the ordinary path today — injection stays off until §12.4's
        // procedure has been completed, so nothing issues a bundle and this
        // whole branch is skipped.
        //
        // Release C put a profile's instructions and its retrieved knowledge
        // in the same block, under the same rule and for the same reason: they
        // are priced input tokens too. `/api/chat/context` issues a bundle
        // whenever either is non-empty, so a profile turn arrives with one.
        // The §9.1 system block. Named for the context rather than for memory
        // because Release C put three things in it, and only one of them is
        // memory.
        let contextSystemPrompt: string | null = null;
        let memoryData: string | null = null;
        let memoryUsedCount = 0;
        let knowledgeChunkCount = 0;
        // §22 attribution, written onto the answer rather than counted.
        //
        // The day counters beside this already report the injection *ratio*.
        // What they cannot report is which answer carried memory, and the
        // follow-up proxy is a comparison between the answers memory shaped
        // and the ones it did not — so it needs the fact per answer. Null
        // while no bundle accompanies the request, which is what "memory was
        // not possible here" means; §8.1 invariant 4 permits the used count
        // and forbids the context itself, which is never written.
        //
        // Knowledge rides in the same object (§14.3) rather than a second
        // one, because it is the same fact about the same answer and shares
        // the null: no bundle means neither was possible. Keeping them
        // together is also what stops one Message create from being updated
        // for a new column and the other from being missed.
        let contextAttribution: {
            memoryUsedCount: number;
            memoryTokens: number;
            knowledgeChunkCount: number;
        } | null = null;
        let verifiedContext:
            | {
                  bundleId: string;
                  expiresAt: Date;
                  systemPrompt: string | null;
                  memoryData: string | null;
                  memoryUsedCount: number;
                  memoryTokens: number;
                  profileTokens: number;
                  projectTokens: number;
                  preferenceTokens: number;
                  project: ProjectTurnScope | null;
                  projectMaterialSources: Array<{ fileId: string; ordinal: number; fileName: string }>;
                  projectReferenceSources: Array<{ ref: string; status: "included" | "unavailable"; title: string | null }>;
                  knowledgeChunkCount: number;
                  memoryTruncatedByBudget: boolean;
                  requestIdentity: {
                      contextFingerprint: string;
                      memoryTokens: number;
                      profileTokens: number;
                  };
              }
            | null = null;
        if (session?.user?.id && !isResearchPreview) {
            // §22's injection denominator. Recorded before the bundle branch
            // so it counts every authenticated request, including the ones
            // that carry no bundle — the share of requests that had no memory
            // to inject is the thing the ratio is for.
            void recordMemoryCounter("chat_memory_eligible");
        }
        // A conversation in a project with context on is never answered
        // without its prepared project context. Research Preview is its own
        // durable run and never receives project context, so it is exempt.
        if (!contextBundle && session?.user?.id && conversationId && !isResearchPreview && conversationRouting?.projectId) {
            const unpreparedProject = await resolveConversationProjectScope(session.user.id, conversationId);
            if (projectContextRequiresBundle(unpreparedProject)) {
                if (unpreparedProject?.archived) {
                    return tracedJsonError("This project is archived. Restore it to continue here.", "PROJECT_ARCHIVED", 409, traceId);
                }
                return tracedJsonError(
                    "This conversation's project context must be prepared before sending.",
                    "CHAT_CONTEXT_BUNDLE_STALE",
                    409,
                    traceId,
                    { requiresPreflight: true, refusalReason: "project_context_required" }
                );
            }
        }
        if (contextBundle && session?.user?.id) {
            void recordMemoryCounter("context_bundle_presented");
            // Built here rather than trusted from the bundle: staleness is
            // decided by recomputing, and a bundle that asserted its own
            // freshness would be exactly as trustworthy as the client holding
            // it (§10). The query is the raw prompt, the same text the
            // preparation step scored — not the attachment-augmented message
            // assembled below, which would retrieve differently.
            const finishContextTiming = latency.stage("contextMs");
            const { turnContext, verification } = await checkPricedContext(contextBundle, session.user.id,
                conversationProfileVersionId, conversationMemoryMode);
            finishContextTiming();
            if (!verification.ok || !turnContext) return await refuseContext(!verification.ok ? verification.reason : "stale", Boolean(fusion && !fusion.resume));
            verifiedContext = {
                bundleId: verification.payload.bundleId,
                expiresAt: new Date(verification.payload.expiresAtMs),
                systemPrompt: turnContext.systemPrompt,
                memoryData: turnContext.memory.prompt.data,
                memoryUsedCount: turnContext.memory.prompt.usedCount,
                memoryTokens: verification.payload.memoryTokens,
                profileTokens: verification.payload.profileTokens,
                projectTokens: verification.payload.projectTokens ?? 0,
                preferenceTokens: verification.payload.preferenceTokens ?? 0,
                project: turnContext.project?.project ?? null,
                projectMaterialSources: turnContext.project?.materialSources ?? [],
                projectReferenceSources: turnContext.project?.references ?? [],
                knowledgeChunkCount: turnContext.profile.knowledgeChunkCount,
                memoryTruncatedByBudget: turnContext.memory.truncatedByBudget,
                // The retry identity binds what the signed bundle proved, not
                // the opaque one-time bearer token or bundle id. A refreshed
                // token for the same verified context is the same request.
                requestIdentity: {
                    contextFingerprint: turnContext.fingerprint,
                    memoryTokens: verification.payload.memoryTokens,
                    profileTokens: verification.payload.profileTokens,
                },
            };
        }

        // The preview may inform profiling and model-selection preflight, but
        // it cannot authorize shadow work or a provider call. Revalidate the
        // exact view and consume it only after deterministic plan, selection,
        // and recoverable context-bundle refusals have all passed.
        /*
          The image decision ends the request here: after every ownership,
          lock, kind and context check, and before anything is consumed or
          reserved -- no Refiner consumption, no durable attempt, no context
          bundle use, no credit, lease or usage hold -- so there is nothing to
          return. The client makes the image under this turn's answer id.
        */
        if (fusion) {
            // A different tab may have committed a newer question or begun an
            // ordinary answer while the Router was busy. Its result cannot be
            // attached to the displaced source, even on the inline negative path.
            if (existingFusion) {
                const current = await prisma.conversation.findFirst({
                    where: { id: fusion.key.conversationId, userId: fusion.userId, productKey: "chat", selectionMode: "auto",
                        messages: { some: { id: fusion.key.sourceUserMessageId, role: "user", content: latestUserPromptText(messages) },
                            none: { id: fusion.key.assistantMessageId } },
                        continuationBridge: null, kind: conversationRouting?.kind, password: conversationRouting?.password,
                        chatRecoveryEpoch: conversationRouting?.chatRecoveryEpoch, selectedModels: conversationRouting?.selectedModels,
                        disabledPanels: conversationRouting?.disabledPanels, memoryMode: conversationRouting?.memoryMode,
                        assistantProfileVersionId: conversationRouting?.assistantProfileVersionId },
                    select: { messages: fusionHead, responseAttempts: existingAttempt },
                });
                if (!current || current.messages[0]?.id !== fusion.key.sourceUserMessageId ||
                    current.messages[1]?.id !== conversationRouting?.messages?.[1]?.id ||
                    current.responseAttempts.length) {
                    throw routerLocationRefused();
                }
            }
            if (fusion.resume) {
                if (fusion.resume.image.image && !autoImageDecision.image) throw routerLocationRefused();
                await consumeRouterLocation(fusion.key, fusion.requestDigest);
            } else if (llmPick?.requiresLocation !== false) {
                const continuation = sealRouterLocation({ requestDigest: fusion.requestDigest, routerDigest: fusionRouterDigest,
                    traceId, searchPlan: allowRouterSearchPlan, searchUtcDate: fusion.searchUtcDate,
                     pick: llmPick, image: autoImageDecision, expiresAt: fusion.expiresAt,
                     ...(routerCallOutcome === "invalid" && routerCandidateMismatch ? { candidateMismatch: routerCandidateMismatch } : {}),
                    ...(routerCallOutcome === "picked" || routerCallOutcome === "invalid" ||
                        routerCallOutcome === "error" || routerCallOutcome === "timeout"
                        ? { routerOutcome: routerCallOutcome } : {}) }, process.env.NEXTAUTH_SECRET!);
                return routerLocationResponse(llmPick?.requiresLocation === true ? true : null, traceId, { continuation });
            } else if (existingFusion && refinerPreview && routerCallOutcome === "picked") {
                // The paired browser sample and the Router ran on one request.
                latency.setRefinerRouterPreparation(preparedRouterGuidance ? "overlap" : "sequential");
            }
        }
        if (autoImageDecision.image) {
            console.info(JSON.stringify({ event: "chat_auto_image_turn", traceId }));
            const routingDecisionId = imageRoutingDecisionId;
            return new Response(
                JSON.stringify({
                    imageTurn: {
                        modelIds: autoImageDecision.modelId ? [autoImageDecision.modelId] : [],
                        preset: autoImageDecision.preset,
                        ...(autoImageDecision.prompt ? { prompt: autoImageDecision.prompt } : {}),
                        ...(autoImageDecision.edit ? { edit: true } : {}),
                        ...(routingDecisionId ? { routingDecisionId } : {}),
                    },
                }),
                {
                    status: 200,
                    headers: {
                        "Content-Type": "application/json",
                        "Cache-Control": "no-store",
                        "X-Request-ID": traceId,
                        "X-Chat-Response-Mode": "image-turn",
                    },
                }
            );
        }
        if (textRefinerTrial && routerCallOutcome !== null && llmPick?.requiresFileGeneration !== true) {
            latency.setRefinerRouterPreparation(preparedRouterGuidance ? "overlap" : "sequential", "text");
        }
        await consumeRefinerPreview();
        latency.checkpoint("refinerConsumed");
        if (!hasContinuation) recordAutoSelection();

        if (modelConfig.usageClass === "deep-research" && session?.user?.id && conversationId && persistenceSourceUserMessageId) {
            await verifyDurableChatSourceMessage({ userId: session.user.id, conversationId,
                sourceUserMessageId: persistenceSourceUserMessageId, messages });
        }
        const isDurableStoredChat = Boolean(
            session?.user?.id &&
                conversationId &&
                assistantMessageId &&
                conversationProductKey === "chat" &&
                modelConfig.usageClass !== "deep-research"
        );
        if (isDurableStoredChat && !durableAttempt) {
            if (!persistenceSourceUserMessageId) {
                // A browser tab left open across the durable-recovery deploy
                // still names its freshly saved user turn with the old
                // client request id. Derive the same conversation-scoped id
                // as the Message endpoint, then make the ordinary owner/text/
                // ordered-attachment verification prove that row exists.
                // Missing or malformed legacy identity remains fail-closed.
                const legacyRequestId = [...messages]
                    .reverse()
                    .find((message) => message.role === "user")?.id;
                if (!legacyRequestId) {
                    return tracedJsonError(
                        "Incomplete persistence target.",
                        "INVALID_PERSISTENCE_TARGET",
                        400,
                        traceId
                    );
                }
                persistenceSourceUserMessageId = scopedMessageId(
                    conversationId!,
                    legacyRequestId
                );
            }
            if (!durableAttemptAdmissionConsumed) {
                await consumeApiRateLimit(
                    req,
                    session!.user!.id,
                    "chat-durable-attempt",
                    { minute: 60, day: 5_000 }
                );
                durableAttemptAdmissionConsumed = true;
            }
            await verifyDurableChatSourceMessage({
                userId: session!.user!.id,
                conversationId: conversationId!,
                sourceUserMessageId: persistenceSourceUserMessageId,
                messages,
            });
            const ownerId = randomUUID();
            const requestPayloadDigest = chatResponseAttemptRequestPayloadDigest({
                messages: executionMessages,
                requestedModelId,
                webSearchMode: webSearchMode ?? "off",
                researchMode: researchMode ?? null,
                context: verifiedContext?.requestIdentity ?? null,
                acknowledgedUnavailableAttachmentIds:
                    acknowledgedUnavailableAttachmentIds ?? [],
            });
            const claim = await claimChatResponseAttempt({
                userId: session!.user!.id,
                assistantMessageId: assistantMessageId!,
                conversationId: conversationId!,
                sourceUserMessageId: persistenceSourceUserMessageId,
                requestedModelId,
                requestPayloadDigest,
                expectedRecoveryEpoch: conversationRecoveryEpoch!,
                ownerId,
                leaseExpiresAt: new Date(Date.now() + 4 * 60 * 1_000),
            });
            if (claim.disposition === "reattach") {
                const message = claim.attempt.status === "completed"
                    ? await readPublicCompletedChatMessage(
                          session!.user!.id,
                          claim.attempt
                      )
                    : null;
                if (claim.attempt.status === "completed" && !message) {
                    return tracedJsonError(
                        "The completed response could not be recovered.",
                        "CHAT_ATTEMPT_READ_FAILED",
                        500,
                        traceId
                    );
                }
                return Response.json(
                    {
                        attempt: publicChatResponseAttempt(claim.attempt),
                        ...(message ? { message } : {}),
                    },
                    {
                        headers: {
                            "Cache-Control": "private, no-store",
                            "X-Request-ID": traceId,
                            "X-Chat-Response-Mode": "durable-attempt",
                        },
                    }
                );
            }
            durableAttempt = {
                userId: session!.user!.id,
                assistantMessageId: assistantMessageId!,
                sourceUserMessageId: persistenceSourceUserMessageId,
                ownerId,
                revision: claim.attempt.checkpointRevision,
                partialContent: claim.attempt.partialContent,
            };
            durableCheckpointWriter = createChatResponseAttemptCheckpointWriter({
                userId: durableAttempt.userId,
                assistantMessageId: durableAttempt.assistantMessageId,
                ownerId,
                initialRevision: durableAttempt.revision,
                requestedModelId,
            });
        }

        if (verifiedContext && session?.user?.id) {
            const consumption = continuationContextConsumed ? { consumed: true as const } : await consumeContextBundle({
                bundleId: verifiedContext.bundleId,
                modelId: requestedModelId,
                userId: session.user.id,
                expiresAt: verifiedContext.expiresAt,
            });
            if (!consumption.consumed) {
                await recordMemoryCounter("context_bundle_replayed");
                if (durableAttempt) {
                    await terminalChatResponseAttempt({
                        userId: durableAttempt.userId,
                        assistantMessageId: durableAttempt.assistantMessageId,
                        ownerId: durableAttempt.ownerId,
                        expectedRevision: durableAttempt.revision,
                        status: "failed",
                        finalContent: durableAttempt.partialContent,
                        finishReason: "error",
                        failureCode: "request_refused",
                    });
                    durableAttempt = null;
                    durableCheckpointWriter = null;
                }
                contextRefusalReasonForLog = consumption.reason;
                return tracedJsonError(
                    "This prepared conversation context has already been used.",
                    "CHAT_CONTEXT_BUNDLE_STALE",
                    409,
                    traceId,
                    {
                        requiresPreflight: true,
                        refusalReason: "already_consumed",
                        ...(fusion && !fusion.resume ? { routerLocationRecovery: "saved" } : {}),
                    }
                );
            }
            continuationContextConsumed = true;
            latency.checkpoint("contextBundleConsumed");
            contextSystemPrompt = verifiedContext.systemPrompt;
            memoryData = verifiedContext.memoryData;
            memoryUsedCount = verifiedContext.memoryUsedCount;
            knowledgeChunkCount = verifiedContext.knowledgeChunkCount;
            contextAttribution = {
                memoryUsedCount,
                memoryTokens: verifiedContext.memoryTokens,
                knowledgeChunkCount,
            };
            if (verifiedContext.memoryData) {
                void recordMemoryCounter("chat_memory_injected");
                if (verifiedContext.memoryTruncatedByBudget) {
                    void recordMemoryCounter("injected_context_truncated");
                }
                const bucket = injectedTokenBucket(verifiedContext.memoryTokens);
                if (bucket) void recordMemoryCounter(bucket);
            }
            const quotedContextTokens =
                verifiedContext.memoryTokens + verifiedContext.profileTokens + verifiedContext.projectTokens +
                verifiedContext.preferenceTokens;
            estimatedInputTokens += quotedContextTokens;
            inputEstimate.addTokens(quotedContextTokens);
        } else if (
            session?.user?.id && !contextBundle && !isResearchPreview &&
            (conversationProductKey === "chat" || conversationProductKey === "review")
        ) {
            // The client sends without a bundle when preparing one failed ("Failure degrades open").
            // Memory is dropped then, by design; the account's own personal instructions must not be:
            // they are stored, cheap to read, and independent of retrieval. Same builder, same
            // rendered block and hash as the bundle path, priced here like the bundle's share.
            try {
                const personal = await readPersonalizationTurnBlock(session.user.id);
                if (personal.prompt) {
                    contextSystemPrompt = personal.prompt;
                    estimatedInputTokens += personal.tokens;
                    inputEstimate.addTokens(personal.tokens);
                    console.info(JSON.stringify({ event: "chat_personalization_without_bundle", traceId, preferencesHash: personal.hash, tokens: personal.tokens }));
                }
            } catch (error) {
                console.warn(JSON.stringify({ event: "chat_personalization_without_bundle_failed", traceId, error: error instanceof Error ? error.name : "unknown" }));
            }
        }

        /*
          Whether this turn may produce a downloadable file, and what the model
          is told either way (docs/policy/generated-artifacts.md section 2).

          Decided here, above the message loop, for one reason: the decision
          adds a system block, the block is priced input, and the reservation
          is taken further down. Deciding it after the budget would send the
          user a prompt they were not quoted for.

          There is always a block. A turn that cannot make files says so in the
          request, so a model on an unverified adapter refuses out loud instead
          of answering a spreadsheet request with a Markdown table -- the
          silent regression this feature exists to remove.

          Deep research is the one exclusion, and it is excluded entirely
          rather than planned and refused: it is a submit-then-poll job on
          Perplexity that never reaches the streaming path below, and
          `submitDeepResearchJob` validates the message shape it is handed. A
          block about a tool that job cannot call would be priced input on a
          request with no use for it, and a change to a payload whose contract
          is checked elsewhere.
        */
        const isDeepResearchTurn = modelConfig.usageClass === "deep-research";
        /*
          The image-capability block rides in the same object, for the reason
          the paragraph above gives about pricing: both blocks are input, both
          are decided before the reservation, and `/api/chat/preflight` has to
          quote the same two. One builder is what keeps the quote, the
          reservation and the request from disagreeing -- see
          lib/chatTurnSystemBlocks.ts.
        */
        // Cached rather than a per-turn row read (isImageGenerationEnabledCached),
        // and skipped entirely on a deep-research turn, which carries no
        // capability blocks for it to decide.
        const imageGenerationFlagEnabled = isDeepResearchTurn || isResearchPreview
            ? false
            : await isImageGenerationEnabledCached();
        const finalContinuation = preparedContinuation;
        const continuationSeed = !isResearchPreview && !isDeepResearchTurn && finalContinuation.seed?.prompt.rulesText && finalContinuation.seed.prompt.transcriptText
            ? { rulesText: finalContinuation.seed.prompt.rulesText, transcriptText: finalContinuation.seed.prompt.transcriptText } : undefined;
        if (hasContinuation) {
            continuation.receipt = continuationReceipt({ traceId, assistantMessageId: assistantMessageId ?? "",
                selected: req.headers.has(PASSAGE_HEADER), outcome: isResearchPreview || isDeepResearchTurn ? "unsupported" : finalContinuation.outcome,
                plan: continuationSeed ? finalContinuation.seed?.plan : null });
        }
        // Same gate and link scan withChatReadTools applies below, asked first so a turn that
        // can read a pasted link is not also told the web is out of reach.
        const urlReadAvailable = chatUrlReadOffered({
            userId: session?.user?.id,
            conversationId,
            productKey: conversationProductKey,
            model: modelConfig,
            nativeSearch: nativeSearchEnabled,
            otherToolOwner: Boolean(mcpConnectionId),
            researchTurn: isResearchPreview || isDeepResearchTurn,
            userMessages: messages.filter((m) => m.role === "user").map((m) => m.content),
        });
        const turnSystemBlocks = buildChatTurnSystemBlocks({
            currentLocation,
            // Study mode is the reader's own opt-in for this turn; a research
            // preview carries none of the capability blocks.
            studyMode: studyMode === true && !isResearchPreview,
            omittedEarlierMessages,
            clientTimeZone,
            urlReadAvailable,
            modelId: modelConfig.id,
            provider: modelConfig.provider,
            usageClass: modelConfig.usageClass,
            fileToolsOverride: modelConfig.fileToolsOverride ?? null,
            autoRouted,
            isDeepResearchTurn,
            isAuthenticated: Boolean(session?.user?.id),
            canPersist: Boolean(
                session?.user?.id && conversationId && assistantMessageId
            ),
            nativeSearchEnabled,
            // Only OpenAI's tool can be forced, and
            // `buildWebSearchToolConfig` forces it whenever it is enabled.
            // Read from the capability rather than from the provider name so
            // the two cannot drift.
            nativeSearchForced:
                nativeSearchEnabled && webSearchCapability.canForceExecution,
            appManagedSearchEnabled,
            turnAttachments: turnAttachmentDescriptors,
            imageGenerationFlagEnabled,
            planAllowsImageGeneration: Boolean(
                accountPlan && planAllowsImageGeneration(accountPlan.tier)
            ),
            continuationSeed,
        });
        const artifactToolPlan = isResearchPreview
            ? null
            : turnSystemBlocks.artifactPlan;
        if (mcpConnectionId) {
            if ((conversationProductKey !== "chat" && !(conversationProductKey === "review" && desktop && desktopReviewPluginEnabled())) || isDeepResearchTurn) throw new ChatAccessError(400, "MCP_CHAT_REQUIRED", "Plugins are available in Chat with a model that supports tools.");
            try {
                mcpConnector = await buildMcpChatTools({ userId: session!.user.id,
                    connectionId: mcpConnectionId, model: modelConfig, nativeSearch: nativeSearchEnabled,
                    signal: req.signal, onState: state => {
                        try { streamController?.enqueue(buildMcpProgressChunk(state)); } catch { /* The client has closed its stream. */ }
                    } });
            } catch {
                throw new ChatAccessError(400, "MCP_CONNECTION_OR_MODEL_UNAVAILABLE", "The selected connection or model cannot use these tools. Check Plugins, or choose a model with tool support and turn off native web search.");
            }
        }
        // Policy: docs/policy/external-conversation-import-and-memory.md.
        // §9.1 place this block above the conversation and below the
        // safety policy, so it is the first message and the rules that govern
        // reading each part are stated inside it, before the part they govern.
        const formattedMessages: ModelMessage[] = buildChatTurnPrelude({
            contextSystemPrompt,
            memoryData,
            blocks: turnSystemBlocks,
        });
        const projectToolsOnly =
            session?.user?.id && conversationId && verifiedContext?.project &&
            !isResearchPreview && !isDeepResearchTurn &&
            projectToolsAvailable({
                model: modelConfig,
                nativeSearch: nativeSearchEnabled,
                project: verifiedContext.project,
                otherToolOwner: Boolean(mcpConnector),
            })
                ? buildProjectChatTools({
                      userId: session.user.id,
                      conversationId,
                      project: verifiedContext.project,
                      signal: req.signal,
                  })
                : null;
        // read_url / search_past_chats: default-off switches, priced in the same slot.
        const chatRead = await withChatReadTools({
            userId: session?.user?.id,
            conversationId,
            productKey: conversationProductKey,
            model: modelConfig,
            nativeSearch: nativeSearchEnabled,
            otherToolOwner: Boolean(mcpConnector),
            researchTurn: isResearchPreview || isDeepResearchTurn,
            profileActive: Boolean(conversationProfileVersionId),
            // The user's own messages, not executionMessages: the Auto router and the Prompt Refiner can replace
            // those with model-written text, and read_url may fetch only a link the user wrote.
            userMessages: messages.filter((m) => m.role === "user").map((m) => m.content),
            request: req,
            signal: req.signal,
            base: projectToolsOnly,
            onProgress: (state) => {
                try { streamController?.enqueue(buildMcpProgressChunk(state)); } catch { /* The client has closed its stream. */ }
            },
        });
        projectTools = chatRead.tools;
        chatReadCitations = chatRead.citations;
        latency.checkpoint("toolsBuilt");
        if (mcpConnector) {
            formattedMessages.push({ role: "system", content: MCP_UNTRUSTED_NOTICE });
            inputEstimate.addText(MCP_UNTRUSTED_NOTICE);
            estimatedInputTokens += estimateTextTokens(MCP_UNTRUSTED_NOTICE);
        }
        // Priced like any other input, and counted by the same builder that
        // produced the blocks so preflight cannot arrive at a different
        // number. The tool *definitions* are a separate cost the provider adds
        // when the schema is sent, and they are build-time constants rather
        // than a per-request tokenisation -- see
        // ARTIFACT_TOOL_DEFINITION_TOKENS.
        if (turnSystemBlocks.promptTokens > 0) {
            estimatedInputTokens += turnSystemBlocks.promptTokens;
            inputEstimate.addTokens(turnSystemBlocks.promptTokens);
        }
        /*
          Attachments this turn could not read because storage no longer holds
          them.

          Collected across every message rather than thrown on the first one,
          for a reason that is about the person and not the code: a
          conversation that lost two files to the same lifecycle rule would
          otherwise refuse once, be acknowledged once, and refuse again -- one
          round trip per lost file, each looking like a new fault. One refusal
          names all of them.

          The list is drained after the loop and before anything is priced,
          reserved or dispatched, so a missing file costs no credits and
          reaches no provider.
        */
        const unavailableAttachments: Array<{
            attachmentId: string;
            name: string;
            scope: "current_turn" | "past_turn";
        }> = [];
        // User files (images, native PDFs) the provider is sent as file parts.
        let nativeFilePartCount = 0;

        // The message being sent is read FIRST, whatever its files are made of
        // (an archive's images and a guest's unsized images included), then the
        // earlier messages from the nearest to the oldest. Every shared
        // allowance -- images, text, OCR -- is spent in that order, so what is
        // left out is the oldest, and only the message's own overflow is an
        // error (lib/chatImageBudget.ts).
        // The stored reasoning and tool context of an answer belongs to the n-th
        // answer with that text, in conversation order -- claimed here, not in the
        // loop below, which reads the messages in another order.
        const preservedContexts = claimInConversationOrder(
            executionMessages.map((message) =>
                message.role === "assistant" ? String(message.content ?? "") : null
            ),
            providerContextQueues
        );
        // Messages are built in that order but sent in conversation order.
        const builtMessages: ModelMessage[][] = executionMessages.map(() => []);
        for (const messageIndex of messageReadingOrder(executionMessages.length)) {
            const msg = executionMessages[messageIndex];
            if (msg.role === "assistant") {
                const content = String(msg.content ?? "");
                const preserved = preservedContexts.get(messageIndex);
                if (preserved) {
                    estimatedInputTokens += estimateTextTokens(
                        providerContextText(preserved)
                    );
                    builtMessages[messageIndex].push(...preserved);
                    continue;
                }
                estimatedInputTokens += estimateTextTokens(content);
                builtMessages[messageIndex].push({ role: "assistant", content });
                continue;
            }

            const attachments = (
                Array.isArray(msg.attachments) ? msg.attachments : []
            ) as IncomingAttachment[];
            const textAttachments: ExtractedAttachment[] = [];
            const fileParts: FilePart[] = [];
            // Set by a reader whose text must not be stored for the next turn
            // or the next panel: it stands in for pages that were not read.
            let textCacheBlocked = false;
            // One entry per image in `fileParts`, from the bytes sent.
            const imageInputTokenEstimates: number[] = [];
            /*
              By position, not by identity. `latestMessage` was taken before
              `consumeRefinerPreview()` replaced `executionMessages` with the
              consumed view, which is read back from the store as new objects.
              An identity check therefore never matched on a turn carrying a
              Prompt Refiner decision: the turn's own files were never handed
              to the file tools, and every "make these images into a PDF"
              answered SOURCE_UNREAD (traces 0daea561, d937b61b, 2026-11-15).
            */
            const isLatestMessage =
                messageIndex === executionMessages.length - 1;

            /**
             * Reads one file into the turn -- attached directly, or lifted
             * out of an archive.
             *
             * Factored out for the archive, not for tidiness: an entry inside
             * a ZIP has to be treated *exactly* the way the same file would
             * be if it had been dragged in on its own, or a container becomes
             * a way round the image limits, the OCR path and the text budget.
             * One function is how that stays true.
             *
             * Returns `"no-text"` instead of throwing when an archived
             * document turns out to have nothing readable in it: one
             * unreadable entry out of twenty is a line in the exclusion
             * notice, while the same file attached on its own is a failed
             * upload the person needs to hear about.
             */
            const ingestAttachmentFile = async ({
                format,
                name,
                buffer,
                fromArchive,
                transcriptAttachmentId = null,
            }: {
                format: ChatAttachmentFormat;
                name: string;
                buffer: Buffer;
                fromArchive: boolean;
                /** A bound recording's row: its transcript is paid for once. */
                transcriptAttachmentId?: string | null;
            }): Promise<"ok" | "no-text" | "unreadable"> => {
                if (format.category === "image") {
                    if (!modelSupportsImageInput(modelConfig)) {
                        throw new ChatAccessError(
                            400,
                            "ATTACHMENT_MODEL_UNSUPPORTED",
                            `${modelConfig.name} does not support image input. Choose an image-capable model or retry without attachments.`
                        );
                    }
                    const imageCapabilities = modelConfig.inputCapabilities;
                    // Named to the model and left out; an earlier image never
                    // fails the turn for the allowance the new one needs.
                    const leaveOutEarlierImage = () => {
                        // Counted against the earlier files' share like any other
                        // line that goes to the model.
                        totalExtractedCharacters += PAST_IMAGE_OMITTED_TEXT.length;
                        pastAttachmentTokens += estimatePromptTokens(PAST_IMAGE_OMITTED_TEXT);
                        textAttachments.push({
                            name,
                            kind: PAST_ATTACHMENT_OMITTED_KIND,
                            text: PAST_IMAGE_OMITTED_TEXT,
                        });
                        return "ok" as const;
                    };
                    if (!isLatestMessage) {
                        // The message being sent, and the messages after this one,
                        // have already taken their share.
                        if (
                            imageCapabilities?.maxImages &&
                            totalImageCount + 1 > imageCapabilities.maxImages
                        ) {
                            return leaveOutEarlierImage();
                        }
                    }
                    let normalized: Buffer;
                    try {
                        normalized = await normalizeImageSafely(
                            buffer,
                            format.mediaType as NormalizableImageMediaType,
                            MAX_ATTACHMENT_SIZE
                        );
                    } catch (error) {
                        if (error instanceof AnimatedImageError) {
                            throw new ChatAccessError(
                                400,
                                "ATTACHMENT_ANIMATED_IMAGE",
                                "Animated images are not supported. Attach a still image instead."
                            );
                        }
                        if (fromArchive) return "unreadable";
                        throw new ChatAccessError(
                            400,
                            "INVALID_IMAGE_ATTACHMENT",
                            "The attached image is invalid or unsupported."
                        );
                    }

                    const encoded = normalized.toString("base64");
                    const encodedBytes = Buffer.byteLength(encoded, "utf8");
                    if (
                        !isLatestMessage &&
                        imageCapabilities?.maxBase64ImagePayloadBytes &&
                        totalBase64ImagePayloadBytes + encodedBytes >
                            imageCapabilities.maxBase64ImagePayloadBytes
                    ) {
                        return leaveOutEarlierImage();
                    }
                    totalImageCount += 1;
                    totalBase64ImagePayloadBytes += encodedBytes;
                    if (
                        imageCapabilities?.maxImages &&
                        totalImageCount > imageCapabilities.maxImages
                    ) {
                        throw new ChatAccessError(
                            400,
                            "ATTACHMENT_MODEL_IMAGE_LIMIT",
                            `${modelConfig.name} accepts up to ${imageCapabilities.maxImages} images per request.`
                        );
                    }
                    if (
                        imageCapabilities?.maxBase64ImagePayloadBytes &&
                        totalBase64ImagePayloadBytes >
                            imageCapabilities.maxBase64ImagePayloadBytes
                    ) {
                        throw new ChatAccessError(
                            413,
                            "ATTACHMENT_MODEL_IMAGE_PAYLOAD_TOO_LARGE",
                            `${modelConfig.name} accepts up to ${describeImagePayloadLimit(
                                imageCapabilities.maxBase64ImagePayloadBytes
                            )} of base64 image data per request. Use a smaller image.`
                        );
                    }

                    imageInputTokenEstimates.push(
                        estimateImageInputTokens(
                            modelConfig.provider,
                            readImageDimensions(normalized)
                        )
                    );
                    fileParts.push({
                        type: "file",
                        data: { type: "data", data: new Uint8Array(normalized) },
                        // A GIF left this process as a PNG; telling the
                        // provider otherwise would describe bytes that are no
                        // longer there.
                        mediaType: providerMediaTypeForFormat(format),
                        filename: name,
                    });
                    return "ok";
                }

                // An earlier message's file past its share of the allowance is
                // named to the model and left out; it never fails the turn.
                const omitPastAttachment = () => {
                    textAttachments.push({
                        name,
                        kind: PAST_ATTACHMENT_OMITTED_KIND,
                        text: PAST_ATTACHMENT_OMITTED_TEXT,
                    });
                    return "ok" as const;
                };
                if (!isLatestMessage && pastAttachmentTokens >= pastAttachmentTokenBudget) {
                    return omitPastAttachment();
                }

                const remainingCharacters =
                    CHAT_ATTACHMENT_PARSE_CHARACTERS - totalExtractedCharacters;
                const strictLatestText = isLatestMessage &&
                    (format.category === "office" || format.category === "text");
                if (
                    format.category === "pdf"
                        ? pdfTextCharacterBudget(remainingCharacters) <= 0
                        : remainingCharacters <= (strictLatestText ? 0 : 64)
                ) {
                    if (!isLatestMessage) return omitPastAttachment();
                    throw new ChatAccessError(
                        413,
                        "ATTACHMENT_TEXT_TOO_LARGE",
                        "Extracted attachment text exceeds the request limit."
                    );
                }

                // False when an earlier file's text did not fit its share and
                // was named as omitted instead.
                const addExtractedText = (kind: string, text: string): boolean => {
                    if (!isLatestMessage) {
                        const tokens = estimatePromptTokens(text);
                        if (pastAttachmentTokens + tokens > pastAttachmentTokenBudget) {
                            omitPastAttachment();
                            return false;
                        }
                        pastAttachmentTokens += tokens;
                    }
                    totalExtractedCharacters += text.length;
                    if (
                        totalExtractedCharacters > CHAT_ATTACHMENT_PARSE_CHARACTERS
                    ) {
                        throw new ChatAccessError(
                            413,
                            "ATTACHMENT_TEXT_TOO_LARGE",
                            "Extracted attachment text exceeds the request limit."
                        );
                    }
                    textAttachments.push({ name, kind, text });
                    return true;
                };

                if (format.category === "audio") {
                    // docs/policy/chat-attachment-formats.md 2.4. Transcribed
                    // once and cached on the attachment row; an earlier file is
                    // named and left out rather than failing today's turn.
                    if (!chatAudioAttachmentEnabled() || !access.subjectKey) {
                        // A result already paid for -- this row's, or the one it
                        // was copied from -- is still read; only a new
                        // transcription is withheld.
                        if (!isLatestMessage && transcriptAttachmentId) {
                            const stored = await readStoredAudioTranscript(transcriptAttachmentId);
                            if (stored && stored !== "no_text") {
                                for (const entry of stored) addExtractedText(entry.kind, entry.text);
                                return "ok";
                            }
                        }
                        if (!isLatestMessage) return omitPastAttachment();
                        throw new ChatAccessError(400, "UNSUPPORTED_ATTACHMENT_TYPE",
                            "Audio attachments are not available.");
                    }
                    const inspection = inspectAudioAttachment({
                        bytes: new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength),
                        mediaType: format.mediaType,
                    });
                    if (!inspection.ok) {
                        if (!isLatestMessage) return omitPastAttachment();
                        throw new ChatAccessError(inspection.code === "ATTACHMENT_AUDIO_TOO_LONG" ? 413 : 400,
                            inspection.code, "The attached recording cannot be transcribed.");
                    }
                    // Only a recording saved with its message is transcribed:
                    // its row is what the one paid transcription is claimed and
                    // stored on, so every request for it -- another model, a
                    // retry -- reads that one. An upload nothing has bound has
                    // no such row; the composer always saves the message first.
                    if (!transcriptAttachmentId) {
                        if (!isLatestMessage) return omitPastAttachment();
                        throw new ChatAccessError(409, "AUDIO_TRANSCRIPTION_UNAVAILABLE",
                            "A recording is transcribed once it is saved with its message.");
                    }
                    try {
                        const entries = await transcribeAudioAttachmentOnce({
                            bytes: new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength),
                            mediaType: format.mediaType,
                            extension: format.extensions[0],
                            durationSeconds: inspection.durationSeconds,
                            subjectKey: access.subjectKey,
                            traceId,
                            attachmentId: transcriptAttachmentId,
                            signal: req.signal,
                        });
                        for (const entry of entries) addExtractedText(entry.kind, entry.text);
                    } catch (error) {
                        // An earlier message's refusal (no budget, provider
                        // down, no speech) leaves the file out. Anything else
                        // goes to `deliverAttachment`, which leaves it out too
                        // -- except a storage or retryable database fault and a
                        // cancelled request, which stop the turn as they do for
                        // every other file: a seconds-ledger write that failed
                        // that way has an outcome nobody knows yet.
                        if (!isLatestMessage && error instanceof ChatAccessError) return omitPastAttachment();
                        throw error;
                    }
                    return "ok";
                }

                if (format.category === "pdf") {
                    let extractedPdfText = "";
                    // Pages the text layer gave nothing for: scans and pictures.
                    let textlessPdfPages: number[] = [];
                    // 0 when the text pass failed and the count is not known.
                    let pdfPageCount = 0;
                    // What came of OCR for a wholly scanned file (pdfReadingOutcome).
                    let ocrOutcome: PdfReadingOutcome | null = null;
                    // One place decides what the model did not get of this file and
                    // whether its text may be stored: the notice for the pages not
                    // read (or read in part) and the cache block follow from it.
                    const settlePdfReading = (outcome: PdfReadingOutcome) => {
                        if (!outcome.cacheable) textCacheBlocked = true;
                        if (
                            outcome.unreadPages.length > 0 ||
                            outcome.partialPages.length > 0 ||
                            outcome.budgetUnreadPages.length > 0 ||
                            outcome.pageCountUnknown ||
                            outcome.ocrUnmatched
                        ) {
                            // Not put through addExtractedText: the notice is what tells
                            // the model what the text beside it lacks, so it is never
                            // turned down for an earlier file's share (which would also
                            // leave a general "not included" line beside text that was
                            // included). Its room was set aside from the character limit
                            // before the text was read (pdfTextCharacterBudget), and it
                            // is counted against the share here, so it is bounded.
                            const notice = describeUnreadPdfPages(outcome);
                            totalExtractedCharacters += notice.length;
                            if (!isLatestMessage) pastAttachmentTokens += estimatePromptTokens(notice);
                            textAttachments.push({ name, kind: "PDF page notice", text: notice });
                        }
                    };
                    // Pages the text pass never reached, because it ran into the limit.
                    let budgetUnreadPages: number[] = [];
                    let budgetPartialPage: number | null = null;
                    let pdfValidated = false;
                    try {
                        const extraction = await extractPdfTextWithPagesSafely(
                            buffer,
                            pdfTextCharacterBudget(remainingCharacters)
                        );
                        extractedPdfText = extraction.text;
                        textlessPdfPages = extraction.textlessPages;
                        pdfPageCount = extraction.pageCount;
                        budgetUnreadPages = extraction.budgetUnreadPages;
                        budgetPartialPage = extraction.budgetPartialPage;
                    } catch (error) {
                        logRequestError(
                            "pdf_text_extraction_failed",
                            traceId,
                            error,
                            requestedModelId
                        );
                        try {
                            pdfPageCount = (await validatePdfSafely(buffer)).pageCount;
                            pdfValidated = true;
                        } catch {
                            if (fromArchive) return "unreadable";
                            throw new ChatAccessError(
                                400,
                                "INVALID_PDF_ATTACHMENT",
                                "The attached PDF is invalid or unsupported."
                            );
                        }
                    }

                    // One paid OCR read of this file, or of some of its pages.
                    // The usage is recorded by the request that pays; a request
                    // that arrives while the same account is reading the same
                    // file and pages shares that result (`pdfOcrInFlight`).
                    const runPdfOcr = async (
                        maxCharacters: number,
                        pages?: number[]
                    ): Promise<MistralOcrResult | null> => {
                        const flightKey = access.userId
                            ? `${access.userId}:${createHash("sha256").update(buffer).digest("hex")}:${pages?.join(",") ?? "all"}:${maxCharacters}`
                            : null;
                        // The character budget is part of the key: a result cut
                        // for a smaller budget is not the answer for a larger
                        // one, which runs by itself.
                        const shared = flightKey ? pdfOcrInFlight.get(flightKey) : undefined;
                        if (shared) return shared;
                        // Only the request that starts the paid call has started paid work.
                        paidExternalWorkStarted = true;
                        const call = (async () => {
                            const ocrResult = await extractPdfTextWithMistralOcr(
                                buffer,
                                maxCharacters,
                                { pages }
                            );
                            if (ocrResult) {
                                const ocrCostMicroUsd =
                                    ocrResult.pageCount *
                                    MISTRAL_OCR_COST_MICRO_USD_PER_PAGE;
                                await recordInternalProviderUsage({
                                    provider: "mistral",
                                    modelId: ocrResult.modelId,
                                    inputTokens: 0,
                                    cachedInputTokens: 0,
                                    outputTokens: 0,
                                    estimatedCostMicroUsd: ocrCostMicroUsd,
                                    uncachedInputCostMicroUsd: ocrCostMicroUsd,
                                    cachedInputCostMicroUsd: 0,
                                    outputCostMicroUsd: 0,
                                    source: "ocr",
                                }).catch((error) => {
                                    logRequestError(
                                        "mistral_ocr_usage_record_failed",
                                        traceId,
                                        error,
                                        requestedModelId
                                    );
                                });
                                console.info(
                                    JSON.stringify({
                                        event: "mistral_ocr_completed",
                                        traceId,
                                        backendModelId: ocrResult.modelId,
                                        pageCount: ocrResult.pageCount,
                                        partial: Boolean(pages),
                                        attachmentBytes: buffer.byteLength,
                                        fromArchive,
                                        timestamp: new Date().toISOString(),
                                    })
                                );
                            }
                            return ocrResult;
                        })();
                        if (flightKey) {
                            pdfOcrInFlight.set(flightKey, call);
                            const release = () => {
                                if (pdfOcrInFlight.get(flightKey) === call) {
                                    pdfOcrInFlight.delete(flightKey);
                                }
                            };
                            call.then(release, release);
                        }
                        return call;
                    };

                    // Scanned or image-only PDFs have no local text layer.
                    // Validate them before leaving the process, then use OCR 4
                    // as a backend conversion model. It is never exposed in
                    // the Tomverse Review model picker and never consumes user model
                    // credits; its page cost is recorded as internal usage.
                    //
                    // An archived PDF only reaches OCR while the archive's own
                    // allowance lasts (`maxOcrPdfs`): one PDF dragged in is a
                    // deliberate act, twenty arriving inside a container the
                    // person did not enumerate is a bill nothing in the
                    // request asked about.
                    if (!extractedPdfText) {
                        if (!pdfValidated) {
                            try {
                                pdfPageCount = (await validatePdfSafely(buffer)).pageCount;
                                pdfValidated = true;
                            } catch {
                                if (fromArchive) return "unreadable";
                                throw new ChatAccessError(
                                    400,
                                    "INVALID_PDF_ATTACHMENT",
                                    "The attached PDF is invalid or unsupported."
                                );
                            }
                        }

                        const ocrAllowance = fromArchive
                            ? archiveOcrBudget > archiveOcrUsed
                            : true;
                        if (!ocrAllowance) return "no-text";
                        if (fromArchive) archiveOcrUsed += 1;

                        // Paid per page; the result is stored with the file's
                        // other text once the file is bound to a message, so a
                        // resend, another panel or the next turn reads it.
                        try {
                            const ocrResult = await runPdfOcr(pdfTextCharacterBudget(remainingCharacters));
                            if (ocrResult?.text) {
                                extractedPdfText = ocrResult.text;
                                // Text for some pages is not text for all: every page
                                // of the file is checked against the ones answered, and
                                // a cut at the budget is named, by the one rule the
                                // partly scanned file below uses too.
                                // A page count that neither the text pass nor the
                                // validation gave means a skipped page cannot be told:
                                // that is named, and the text is never stored.
                                ocrOutcome = pdfReadingOutcome({
                                    expectedPages: Array.from({ length: pdfPageCount }, (_, index) => index + 1),
                                    ocr: ocrResult,
                                    pageCountUnknown: pdfPageCount === 0,
                                });
                            }
                        } catch (error) {
                            logRequestError(
                                "mistral_ocr_failed",
                                traceId,
                                error,
                                requestedModelId
                            );
                            if (fromArchive) return "no-text";
                            if (!modelSupportsNativePdfInput(modelConfig)) {
                                throw new ChatAccessError(
                                    502,
                                    "PDF_OCR_UNAVAILABLE",
                                    "The document text service is temporarily unavailable. Try again shortly or choose a model with native PDF support."
                                );
                            }
                        }
                    } else if (textlessPdfPages.length > 0 || budgetUnreadPages.length > 0 || budgetPartialPage !== null) {
                        /*
                          Text on some pages and none on others: a report with
                          a scanned appendix, a form with a pasted screenshot.
                          The text layer used to stand for the whole file and
                          the other pages went missing without a word. They are
                          read here, or the model is told they were not:
                          - a model that reads PDFs natively gets the original
                            beside the text (the turn's own file only -- an
                            earlier one is not sent again on every turn);
                          - otherwise the pages are read by OCR, under the same
                            allowance and ledger as a wholly scanned file;
                          - otherwise the pages are named as unread.
                        */
                        if (!addExtractedText(format.promptKind, extractedPdfText)) {
                            return "ok";
                        }
                        // Scanned pages are read (OCR, or the original) when there are
                        // any. Pages the text limit stopped short of are not scans:
                        // they are named, below, and nothing is spent on them.
                        const hasScans = textlessPdfPages.length > 0;
                        if (
                            hasScans &&
                            isLatestMessage &&
                            !fromArchive &&
                            modelSupportsNativePdfInput(modelConfig)
                        ) {
                            fileParts.push({
                                type: "file",
                                data: { type: "data", data: new Uint8Array(buffer) },
                                mediaType: format.mediaType,
                                filename: name,
                            });
                            // The text layer alone is not this file: never stored as it.
                            settlePdfReading(
                                pdfReadingOutcome({
                                    expectedPages: textlessPdfPages,
                                    ocr: null,
                                    budgetUnreadPages,
                                    budgetPartialPage,
                                    originalSentToModel: true,
                                })
                            );
                            return "ok";
                        }
                        let scanned: MistralOcrResult | null = null;
                        const ocrRoom = pdfTextCharacterBudget(
                            CHAT_ATTACHMENT_PARSE_CHARACTERS - totalExtractedCharacters
                        );
                        const ocrAllowance =
                            hasScans &&
                            ocrRoom > 0 &&
                            (fromArchive ? archiveOcrBudget > archiveOcrUsed : true);
                        if (ocrAllowance) {
                            try {
                                if (!pdfValidated) {
                                    await validatePdfSafely(buffer);
                                    pdfValidated = true;
                                }
                                if (fromArchive) archiveOcrUsed += 1;
                                scanned = await runPdfOcr(ocrRoom, textlessPdfPages);
                            } catch (error) {
                                logRequestError(
                                    "mistral_ocr_failed",
                                    traceId,
                                    error,
                                    requestedModelId
                                );
                            }
                        }
                        // Text coming back is not proof the pages were read: the
                        // provider may skip a page, return it empty, or be cut by
                        // the budget. Each page asked for is checked against the
                        // pages it answered.
                        const outcome = pdfReadingOutcome({
                            expectedPages: textlessPdfPages,
                            ocr: scanned,
                            budgetUnreadPages,
                            budgetPartialPage,
                        });
                        if (
                            scanned?.text &&
                            !addExtractedText(`${format.promptKind} (scanned pages)`, scanned.text)
                        ) {
                            // An earlier file's scanned text did not fit its share
                            // and was named as left out: say which pages, too, and
                            // do not store the file's text as if it were whole.
                            settlePdfReading({
                                unreadPages: textlessPdfPages,
                                partialPages: budgetPartialPage === null ? [] : [budgetPartialPage],
                                budgetUnreadPages,
                                pageCountUnknown: false,
                                ocrUnmatched: false,
                                cacheable: false,
                            });
                            return "ok";
                        }
                        settlePdfReading(outcome);
                        return "ok";
                    }

                    if (extractedPdfText) {
                        const added = addExtractedText(format.promptKind, extractedPdfText);
                        if (ocrOutcome) {
                            // An earlier file's OCR text that did not fit its share is
                            // named as left out; the pages and the cache block follow
                            // the same path as when it was included.
                            settlePdfReading(
                                added
                                    ? ocrOutcome
                                    : {
                                          unreadPages: Array.from({ length: pdfPageCount }, (_, index) => index + 1),
                                          partialPages: [],
                                          budgetUnreadPages: [],
                                          pageCountUnknown: pdfPageCount === 0,
                                          ocrUnmatched: false,
                                          cacheable: false,
                                      }
                            );
                        }
                        return "ok";
                    }
                    if (fromArchive) return "no-text";
                    if (modelSupportsNativePdfInput(modelConfig)) {
                        fileParts.push({
                            type: "file",
                            data: { type: "data", data: new Uint8Array(buffer) },
                            mediaType: format.mediaType,
                            filename: name,
                        });
                        return "ok";
                    }
                    throw new ChatAccessError(
                        400,
                        "PDF_TEXT_UNREADABLE",
                        "The attached PDF does not contain readable text."
                    );
                }

                if (format.category === "iwork") {
                    // Pages, Numbers and Keynote are never read here. The
                    // model is told the file is attached and what it can do
                    // with it, so it neither guesses at the contents nor says
                    // the file is missing (generated-artifacts.md section 15).
                    // Said as it is at send time: the renderer can be switched
                    // off after the file was uploaded, and the model must not
                    // be promised a tool this turn will not carry.
                    addExtractedText(
                        format.promptKind,
                        officeRenderingEnabled()
                            ? "[This Apple iWork file is attached, but its contents cannot be read here. " +
                                  "It can be laid out as a PDF with convert_files (to_pdf).]"
                            : "[This Apple iWork file is attached, but its contents cannot be read here, " +
                                  "and it cannot be converted right now. Say so, and suggest exporting it " +
                                  "from Pages or Numbers as a Word, Excel or PDF file.]"
                    );
                    return "ok";
                }

                if (format.category === "legacy-office") {
                    // Word/Excel/PowerPoint 97-2003 and RTF, read by this
                    // repository's own parsers. Bounded by the same remaining
                    // character budget every other extractor answers to, so a
                    // legacy document cannot spend more of the turn than a
                    // modern one.
                    let extractedText: string;
                    try {
                        extractedText = extractLegacyOfficeText(
                            new Uint8Array(
                                buffer.buffer,
                                buffer.byteOffset,
                                buffer.byteLength
                            ),
                            format.id as LegacyOfficeFormatId,
                            { maxCharacters: remainingCharacters - 64 }
                        ).text;
                    } catch (error) {
                        if (fromArchive) return "unreadable";
                        const code = legacyOfficeValidationCode(error);
                        throw new ChatAccessError(
                            code === "ATTACHMENT_TEXT_TOO_LARGE" ? 413 : 400,
                            code,
                            code === "ATTACHMENT_ENCRYPTED"
                                ? "The attached document is password-protected."
                                : "The attached document could not be read."
                        );
                    }
                    addExtractedText(format.promptKind, extractedText);
                    return "ok";
                }

                if (format.category === "office") {
                    let extractedText = "";
                    try {
                        extractedText = await parseOfficeSafely(
                            buffer,
                            format.mediaType,
                            isLatestMessage ? remainingCharacters : remainingCharacters - 64,
                            { strictOverflow: isLatestMessage }
                        );
                    } catch (error) {
                        if (error instanceof OfficeTextOverflowError) {
                            throw new ChatAccessError(
                                413,
                                "ATTACHMENT_TEXT_TOO_LARGE",
                                "Extracted attachment text exceeds the request limit."
                            );
                        }
                        if (fromArchive) return "unreadable";
                        throw error;
                    }
                    if (!extractedText) {
                        if (fromArchive) return "no-text";
                        throw new ChatAccessError(
                            400,
                            "ATTACHMENT_NO_TEXT",
                            "The attached document has no readable text."
                        );
                    }
                    addExtractedText(format.promptKind, extractedText);
                    return "ok";
                }

                // Text. Decoded strictly rather than with
                // `Buffer.toString("utf8")`, which repairs a broken encoding
                // into U+FFFD and hands the damage to the model as content.
                const decoded = decodeAttachmentText(
                    new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength)
                );
                if (!decoded.ok) {
                    if (fromArchive) return "unreadable";
                    throw new ChatAccessError(
                        400,
                        decoded.reason === "binary"
                            ? "ATTACHMENT_TYPE_MISMATCH"
                            : "ATTACHMENT_ENCODING_UNREADABLE",
                        decoded.reason === "binary"
                            ? "The file's contents do not match its type."
                            : "The file's character encoding could not be read."
                    );
                }
                if (!decoded.text) {
                    if (fromArchive) return "no-text";
                }
                addExtractedText(format.promptKind, decoded.text);
                return "ok";
            };

            /**
             * Runs the reading of one stored file and decides what its failure
             * means for the turn.
             *
             * An EARLIER message's file that cannot be delivered -- the model
             * has no image input, the parser failed or timed out, the archive
             * or OCR step refused it -- is named to the model as "not included"
             * and the turn goes on. Those files are re-read on every later
             * turn, so refusing here made one file the person can no longer
             * act on end the whole conversation: switching an image chat to a
             * text-only model answered 400 on every send afterwards.
             *
             * The message being SENT is still refused. A failure with no code
             * (a parser timeout, a worker that died) used to leave as a bare
             * 500; it now leaves as ATTACHMENT_UNREADABLE so the person is told
             * which file to look at. Anything that is not about this file --
             * an aborted request, a storage or database fault -- passes through
             * untouched in both cases: those are not the file's fault and a
             * marker would hide them.
             */
            const deliverAttachment = async (
                name: string,
                read: () => Promise<unknown>
            ): Promise<void> => {
                const before = {
                    textEntries: textAttachments.length,
                    fileParts: fileParts.length,
                    imageEstimates: imageInputTokenEstimates.length,
                    totalImageCount,
                    totalBase64ImagePayloadBytes,
                    totalExtractedCharacters,
                    pastAttachmentTokens,
                    archiveOcrBudget,
                    archiveOcrUsed,
                };
                try {
                    await read();
                } catch (error) {
                    if (
                        req.signal.aborted ||
                        isChatLocalFailure(error) ||
                        isStorageError(error) ||
                        isRetryableDatabaseError(error)
                    ) {
                        throw error;
                    }
                    if (isLatestMessage) {
                        if (isChatAccessError(error)) throw error;
                        logRequestError(
                            "attachment_unreadable",
                            traceId,
                            error,
                            requestedModelId,
                            { phase: "attachment_read", attachmentScope: "current_turn" }
                        );
                        throw new ChatAccessError(
                            400,
                            "ATTACHMENT_UNREADABLE",
                            "The attached file could not be processed."
                        );
                    }
                    logRequestError(
                        "past_attachment_not_delivered",
                        traceId,
                        error,
                        requestedModelId,
                        {
                            phase: "attachment_read",
                            attachmentScope: "past_turn",
                            ...(isChatAccessError(error) ? { code: error.code } : {}),
                        }
                    );
                    // Whatever the failed read had already contributed leaves
                    // with it, counters included: a file that was not sent must
                    // not count against the image, text or OCR allowances.
                    textAttachments.length = before.textEntries;
                    fileParts.length = before.fileParts;
                    imageInputTokenEstimates.length = before.imageEstimates;
                    totalImageCount = before.totalImageCount;
                    totalBase64ImagePayloadBytes = before.totalBase64ImagePayloadBytes;
                    totalExtractedCharacters = before.totalExtractedCharacters;
                    pastAttachmentTokens = before.pastAttachmentTokens;
                    archiveOcrBudget = before.archiveOcrBudget;
                    archiveOcrUsed = before.archiveOcrUsed;
                    textAttachments.push({
                        name,
                        kind: PAST_ATTACHMENT_OMITTED_KIND,
                        text: PAST_ATTACHMENT_UNDELIVERABLE_TEXT,
                    });
                }
            };

            for (const [attachmentIndex, incoming] of attachments.entries()) {
                /*
                  What this file actually is, decided by the server.

                  For a signed-in caller every field comes from the row the
                  opaque id resolved to -- name, media type, kind and key -- so
                  a request that renamed a .docx to a .txt, understated a size
                  or pointed somewhere else changes nothing about how the file
                  is read. For a guest the request is still the source, because
                  a guest object has no row: its key is derived from their own
                  signed identity and checked as such below.
                */
                const referenceKey = attachmentReferenceKey(incoming);
                const resolved = referenceKey
                    ? resolvedAttachments.get(referenceKey)
                    : undefined;
                if (!resolved && typeof incoming?.objectKey !== "string") {
                    throw new ChatAccessError(
                        400,
                        "ATTACHMENT_REFERENCE_REQUIRED",
                        "Attachments must be referenced by the id the upload step issued."
                    );
                }
                const attachment: IncomingAttachment = resolved
                    ? {
                          name: resolved.name,
                          mediaType: resolved.mediaType,
                          kind: resolved.kind,
                          objectKey: resolved.objectKey,
                      }
                    : incoming;
                if (
                    !attachment ||
                    typeof attachment.name !== "string" ||
                    typeof attachment.mediaType !== "string"
                ) {
                    throw new Error("Unsupported attachment.");
                }
                // Read once, here, where the guard above has narrowed it: a
                // closure below does not inherit that narrowing.
                const attachmentName: string = attachment.name;
                // The shared table decides, and the name has to agree with the
                // declared type: a `.png` sent as `application/pdf` is a
                // disagreement, not something to resolve in either direction.
                const format = resolveChatAttachmentFormat({
                    filename: attachment.name,
                    declaredMediaType: attachment.mediaType,
                    // Recognised whatever the switch says, so a conversation
                    // that once carried a recording still opens after it is
                    // turned off; the audio branch decides what to do with it.
                    audio: true,
                });
                if (!format || format.mediaType !== attachment.mediaType) {
                    throw new Error("Unsupported attachment.");
                }
                if (attachment.kind !== attachmentKindForFormat(format)) {
                    throw new ChatAccessError(
                        400,
                        "INVALID_ATTACHMENT_KIND",
                        "The attachment kind does not match its media type."
                    );
                }

                const isGuestObject =
                    typeof attachment.objectKey === "string" &&
                    Boolean(guestObjectPrefix) &&
                    isOwnGuestAttachmentKey(
                        attachment.objectKey,
                        access.subjectKey,
                        getGuestAttachmentSecret()
                    );
                if (isGuestObject && !GUEST_ATTACHMENT_TYPES[attachment.mediaType]) {
                    throw new ChatAccessError(
                        400,
                        "GUEST_ATTACHMENT_UNSUPPORTED_TYPE",
                        "This file type cannot be attached as a guest."
                    );
                }
                const attachmentSizeLimit = isGuestObject
                    ? GUEST_MAX_ATTACHMENT_BYTES
                    : MAX_ATTACHMENT_SIZE;

                if (typeof attachment.objectKey !== "string") {
                    throw new Error("Attachment data is missing.");
                }
                const isOwnUserObject =
                    Boolean(userObjectPrefix) &&
                    attachment.objectKey.startsWith(userObjectPrefix!);
                if (!isOwnUserObject && !isGuestObject) {
                    throw new Error("Attachment access denied.");
                }

                // One of the oldest earlier files past the conversation's count:
                // decided by position, in the order the probe above counted them
                // (the messages are not read in that order).
                const countOmitted = countOmittedSlots.has(`${messageIndex}:${attachmentIndex}`);

                const attachmentScope: "current_turn" | "past_turn" =
                    isLatestMessage ? "current_turn" : "past_turn";
                /*
                  A verdict already reached, honoured without asking again.

                  A previous turn confirmed a 404 for this object and wrote it
                  on the row. Storage keys are written once and never rewritten,
                  so a second HEAD can only re-learn the same answer -- and
                  re-learning it would cost a round trip on every message of
                  every turn for the rest of the conversation's life.
                */
                if (resolved?.attachmentId && resolved.unavailableAt) {
                    if (acknowledgedUnavailable.has(resolved.attachmentId)) {
                        textAttachments.push(
                            unavailableAttachmentMarker(attachment.name)
                        );
                    } else {
                        unavailableAttachments.push({
                            attachmentId: resolved.attachmentId,
                            name: attachment.name,
                            scope: attachmentScope,
                        });
                    }
                    continue;
                }

                // Named to the model and left out unread -- unless storage
                // confirmed it gone, when it takes the ordinary path below,
                // which marks it unavailable and answers 410 (§11.4).
                if (countOmitted && !countOmittedMissingKeys.has(attachment.objectKey)) {
                    textAttachments.push({
                        name: attachment.name,
                        kind: PAST_ATTACHMENT_OMITTED_KIND,
                        text: PAST_ATTACHMENT_OMITTED_TEXT,
                    });
                    continue;
                }

                /*
                  An earlier message's file whose text an earlier turn already
                  extracted is not read or parsed again (lib/attachmentTextCache.ts).
                  It answers to the same past-file share and parse budget as a
                  freshly read one, and does not count towards the request's
                  byte total, because no bytes are read.

                  A recording's stored transcript is read whatever either switch
                  says: it was paid for, and reading it costs nothing. Only a new
                  transcription waits on the audio switch (the audio branch).
                */
                const textCacheEligible =
                    !isGuestObject &&
                    Boolean(resolved?.attachmentId) &&
                    ATTACHMENT_TEXT_CACHE_CATEGORIES.has(format.category) &&
                    !(revisionEnabled && format.id === "xlsx" && resolved?.sourceLineageId) &&
                    // The message being sent is stored too, once its text is
                    // read: a scanned PDF went through paid OCR again for the
                    // next turn, the resend and every Review panel. Its
                    // recording is claimed on its own row, not here.
                    (isLatestMessage
                        ? format.category !== "audio" && attachmentTextCacheEnabled()
                        : attachmentTextCacheEnabled() || format.category === "audio");
                // Read for an earlier message only. The turn's own file is always
                // read from storage: this turn's tools (file creation, conversion,
                // spreadsheet revision) work on its bytes and lineage, which are
                // registered below, and a cache hit would skip that. Its text is
                // still stored once read, for the next turn.
                if (textCacheEligible && !isLatestMessage) {
                    const cached = await readAttachmentTextCache(resolved!.attachmentId!);
                    // The cache stands in for reading the file, not for
                    // knowing it exists: storage is still asked, and a file it
                    // confirms gone takes the ordinary path below, which marks
                    // it unavailable and answers 410 exactly as before. An
                    // unreachable answer is a fact about the connection, not
                    // the file, so the cached text is used.
                    const originalGone =
                        cached !== null &&
                        (await probeR2Object(attachment.objectKey)).state === "missing";
                    if (cached && !originalGone) {
                        // All of the file or none of it: a file whose text came in
                        // two parts (its own and its scanned pages) is not half
                        // included, and is named once, not once per part.
                        const cachedTokens = cached.reduce(
                            (sum, entry) => sum + estimatePromptTokens(entry.text),
                            0
                        );
                        const cachedCharacters = cached.reduce(
                            (sum, entry) => sum + entry.text.length,
                            0
                        );
                        if (
                            pastAttachmentTokens + cachedTokens > pastAttachmentTokenBudget ||
                            totalExtractedCharacters + cachedCharacters >
                                CHAT_ATTACHMENT_PARSE_CHARACTERS
                        ) {
                            textAttachments.push({
                                name: attachment.name,
                                kind: PAST_ATTACHMENT_OMITTED_KIND,
                                text: PAST_ATTACHMENT_OMITTED_TEXT,
                            });
                            continue;
                        }
                        pastAttachmentTokens += cachedTokens;
                        totalExtractedCharacters += cachedCharacters;
                        for (const entry of cached) {
                            textAttachments.push({
                                name: attachment.name,
                                kind: entry.kind,
                                text: entry.text,
                            });
                        }
                        continue;
                    }
                }

                // An earlier file the share cannot take is not even read --
                // but storage is still asked whether it exists, so a file it
                // confirms gone takes the ordinary path below, which marks it
                // unavailable and answers 410, instead of reading as merely
                // over budget.
                if (
                    !isLatestMessage &&
                    typeof resolved?.size === "number" &&
                    pastAttachmentBytes + resolved.size > MAX_TOTAL_ATTACHMENT_SIZE &&
                    (await probeR2Object(attachment.objectKey)).state !== "missing"
                ) {
                    textAttachments.push({
                        name: attachment.name,
                        kind: PAST_ATTACHMENT_OMITTED_KIND,
                        text: PAST_ATTACHMENT_OMITTED_TEXT,
                    });
                    continue;
                }

                let attachmentBuffer: Buffer;
                try {
                    attachmentBuffer = await readR2Object(attachment.objectKey, {
                        maxBytes: attachmentSizeLimit,
                        expectedContentType: attachment.mediaType,
                    });
                } catch (error) {
                    // A guest object is ephemeral by design, so "gone" is
                    // an ordinary outcome (the TTL sweep took it), not a
                    // server fault. Say so instead of returning a 500 the
                    // user cannot act on.
                    if (isGuestObject) {
                        logRequestError(
                            "guest_attachment_unavailable",
                            traceId,
                            error,
                            requestedModelId
                        );
                        // An earlier message's file is named to the model as
                        // gone, exactly as an account's acknowledged missing
                        // file is, and the turn goes on: a guest has no row to
                        // acknowledge, and the question being sent does not
                        // need the file the sweep took. Only the file on the
                        // message being sent is still refused.
                        if (!isLatestMessage) {
                            textAttachments.push(
                                unavailableAttachmentMarker(attachment.name)
                            );
                            continue;
                        }
                        throw new ChatAccessError(
                            410,
                            "GUEST_ATTACHMENT_EXPIRED",
                            "The attached file is no longer available. Attach it again, or sign in to keep files with your chat."
                        );
                    }
                    /*
                      A signed-in account's file, and storage said something
                      about it.

                      Everything below turns on one distinction: did storage
                      *confirm* the object is gone, or did it merely fail to
                      answer? A 404 is a fact about the object. A 403 from a
                      rotated key, a 500 from the bucket and a socket timeout
                      are facts about the connection, and treating them as the
                      first would write permanent data loss into the database
                      during a five-minute outage.

                      Whichever it is, it is a *storage* failure, and the
                      typed error is what stops it travelling up to the
                      handler's outermost catch and being filed there as the
                      provider's -- which is how a lifecycle-deleted JPEG once
                      made two unrelated providers look like they were down.
                    */
                    if (!isStorageError(error)) throw error;
                    const failureKind = classifyStorageError(error);
                    const storageStatus = storageErrorStatus(error);
                    logRequestError(
                        "attachment_object_read_failed",
                        traceId,
                        error,
                        requestedModelId,
                        {
                            // No key, no bucket, no filename, no SDK payload:
                            // an id, a layer and a status are what an operator
                            // needs and all they get
                            // (docs/policy/user-attachment-persistence.md §5).
                            phase: "attachment_read",
                            failureLayer: "storage",
                            storageFailureKind: failureKind,
                            storageStatus,
                            attachmentScope,
                            ...(resolved?.attachmentId
                                ? { attachmentId: resolved.attachmentId }
                                : {}),
                        }
                    );
                    if (failureKind !== "missing") {
                        throw new ChatLocalFailure(
                            "storage",
                            "attachment_read",
                            localDiagnosticCode(
                                "storage",
                                failureKind.toUpperCase(),
                                storageStatus
                            ),
                            { cause: error, storageStatus }
                        );
                    }
                    if (!resolved?.attachmentId) {
                        // A finalised upload that has not been bound yet: there
                        // is no row to mark and nothing to acknowledge, and the
                        // file is by definition on the turn being composed. Ask
                        // for it again.
                        throw new ChatAccessError(
                            410,
                            ATTACHMENT_UNAVAILABLE_CODE,
                            "This file is no longer available. Attach it again to continue.",
                            undefined,
                            {
                                attachmentScope: "current_turn",
                                attachmentName: attachment.name,
                            }
                        );
                    }
                    await markMessageAttachmentUnavailable({
                        attachmentId: resolved.attachmentId,
                        userId: session?.user?.id ?? "",
                        error,
                    });
                    if (acknowledgedUnavailable.has(resolved.attachmentId)) {
                        textAttachments.push(
                            unavailableAttachmentMarker(attachment.name)
                        );
                        continue;
                    }
                    unavailableAttachments.push({
                        attachmentId: resolved.attachmentId,
                        name: attachment.name,
                        scope: attachmentScope,
                    });
                    continue;
                }

                const attachmentBytes = attachmentBuffer.byteLength;
                if (attachmentBytes > attachmentSizeLimit) {
                    throw new ChatAccessError(
                        413,
                        "ATTACHMENT_TOO_LARGE",
                        "An attachment exceeds the per-file size limit."
                    );
                }
                /*
                  The one place a tool can reach this turn's own files.

                  Held only for the attachments of the message being answered,
                  only for the length of this request, and keyed by the opaque
                  handle the model was given. The bytes are already in memory
                  because the prompt needs them; nothing is read twice for this.
                */
                if (isLatestMessage) {
                    if (revisionEnabled && resolved?.sourceLineageId && resolved.sourceConversationId === conversationId) {
                        revisionSources.set(turnAttachmentHandle(attachmentIndex), {
                            sourceArtifactId: resolved.sourceArtifactId ?? null,
                            lineageId: resolved.sourceLineageId,
                            canonicalSpec: resolved.sourceCanonicalSpec,
                        });
                    }
                    turnAttachmentBytes.set(
                        turnAttachmentHandle(attachmentIndex),
                        {
                            name: attachment.name,
                            mediaType: attachment.mediaType,
                            bytes: new Uint8Array(attachmentBuffer),
                        }
                    );
                }
                if (isLatestMessage) {
                    totalAttachmentBytes += attachmentBytes;
                    if (totalAttachmentBytes > MAX_TOTAL_ATTACHMENT_SIZE) {
                        throw new ChatAccessError(
                            413,
                            "ATTACHMENT_TOTAL_TOO_LARGE",
                            "Attachments exceed the total request size limit."
                        );
                    }
                } else {
                    pastAttachmentBytes += attachmentBytes;
                    if (pastAttachmentBytes > MAX_TOTAL_ATTACHMENT_SIZE) {
                        textAttachments.push({
                            name: attachment.name,
                            kind: PAST_ATTACHMENT_OMITTED_KIND,
                            text: PAST_ATTACHMENT_OMITTED_TEXT,
                        });
                        continue;
                    }
                }

                if (format.category !== "archive") {
                    if (revisionEnabled && format.id === "xlsx" && resolved?.sourceLineageId) {
                        const workbook = parseCanonicalWorkbookSpec(resolved.sourceCanonicalSpec);
                        if (!workbook) throw new ChatAccessError(400, "ATTACHMENT_UNREADABLE",
                            "The attached workbook revision source cannot be read completely.");
                        const structured = JSON.stringify(workbook.spec);
                        if (!isLatestMessage) {
                            const tokens = estimatePromptTokens(structured);
                            if (pastAttachmentTokens + tokens > pastAttachmentTokenBudget) {
                                textAttachments.push({ name: attachment.name,
                                    kind: PAST_ATTACHMENT_OMITTED_KIND, text: PAST_ATTACHMENT_OMITTED_TEXT });
                                continue;
                            }
                            pastAttachmentTokens += tokens;
                        }
                        totalExtractedCharacters += structured.length;
                        if (totalExtractedCharacters > CHAT_ATTACHMENT_PARSE_CHARACTERS) {
                            throw new ChatAccessError(413, "ATTACHMENT_TEXT_TOO_LARGE",
                                "Extracted attachment text exceeds the request limit.");
                        }
                        textAttachments.push({ name: attachment.name,
                            kind: workbook.fidelity === "values" ? "spreadsheet typed value grid (original layout unavailable)" : "spreadsheet specification",
                            text: structured });
                        continue;
                    }
                    const textEntriesBefore = textAttachments.length;
                    const filePartsBefore = fileParts.length;
                    const parseRoomBefore =
                        CHAT_ATTACHMENT_PARSE_CHARACTERS - totalExtractedCharacters;
                    // A recording is claimed, transcribed and stored on its own
                    // bound row, whatever the text cache switch says and however
                    // the request named it (docs/policy/chat-attachment-formats.md
                    // 2.4.1); `transcribeAudioAttachmentOnce` writes it.
                    const recordingAttachmentId =
                        format.category === "audio" && !isGuestObject && access.userId
                            ? await resolveRecordingAttachmentId({
                                  userId: access.userId,
                                  attachmentId: resolved?.attachmentId ?? null,
                                  uploadId: resolved?.uploadId ?? null,
                                  objectKey: attachment.objectKey,
                              })
                            : null;
                    textCacheBlocked = false;
                    await deliverAttachment(attachmentName, () =>
                        ingestAttachmentFile({
                            format,
                            name: attachmentName,
                            buffer: attachmentBuffer,
                            fromArchive: false,
                            transcriptAttachmentId: recordingAttachmentId,
                        })
                    );
                    if (textCacheEligible && !textCacheBlocked && format.category !== "audio") {
                        // Stored only when the extraction is whole: text and
                        // nothing else, not omitted, and not stopped by the
                        // parse budget (the extractors stop 64 short of it).
                        const produced = textAttachments.slice(textEntriesBefore);
                        const producedCharacters = produced.reduce(
                            (sum, entry) => sum + entry.text.length,
                            0
                        );
                        if (
                            produced.length > 0 &&
                            fileParts.length === filePartsBefore &&
                            produced.every(
                                (entry) => entry.kind !== PAST_ATTACHMENT_OMITTED_KIND
                            ) &&
                            producedCharacters + 64 < parseRoomBefore
                        ) {
                            // A row cascaded from the attachment: a deletion
                            // removes it in the same transaction, and a write
                            // for a row already gone fails and writes nothing.
                            await writeAttachmentTextCache(
                                resolved!.attachmentId!,
                                produced
                            ).catch((error) => {
                                logRequestError(
                                    "attachment_text_cache_write_failed",
                                    traceId,
                                    error,
                                    requestedModelId,
                                    {
                                        phase: "attachment_text_cache",
                                        failureLayer: "database",
                                        ...(resolved?.attachmentId
                                            ? { attachmentId: resolved.attachmentId }
                                            : {}),
                                    }
                                );
                            });
                        }
                    }
                    continue;
                }

                // An archive is expanded here and its entries go through the
                // same reader as any other attachment, so nothing inside it
                // escapes the image count, the payload ceiling, the text
                // budget or the OCR allowance.
                await deliverAttachment(attachmentName, async () => {
                    const scope = isGuestObject ? "guest" : "account";
                    archiveOcrBudget += chatArchiveLimits(scope).maxOcrPdfs;
                    let expanded;
                    try {
                        expanded = await expandChatArchive(attachmentBuffer, scope);
                    } catch (error) {
                        if (error instanceof ChatArchiveError) {
                            // The code travels; the entry path that produced it
                            // never does.
                            throw new ChatAccessError(
                                error.status,
                                error.code,
                                "The attached archive could not be read."
                            );
                        }
                        throw error;
                    }
                    const archiveName = inertFilename(attachmentName);
                    const readPaths: string[] = [];
                    let unreadableCount = 0;

                    for (const file of expanded.files) {
                        const outcome = await ingestAttachmentFile({
                            format: file.entry.format,
                            name: `${archiveName}/${file.entry.path}`,
                            buffer: file.bytes,
                            fromArchive: true,
                        });
                        if (outcome === "ok") readPaths.push(file.entry.path);
                        else unreadableCount += 1;
                    }

                    if (readPaths.length === 0) {
                        throw new ChatAccessError(
                            400,
                            CHAT_ARCHIVE_ERROR_CODES.noSupportedFiles,
                            "No file inside the archive could be read."
                        );
                    }

                    // Stated to the model rather than left implicit: without it,
                    // an answer about "the files you sent" silently describes a
                    // subset, and neither side knows which one.
                    const skipped =
                        totalArchiveExclusions(expanded.plan.exclusions) + unreadableCount;
                    textAttachments.push({
                        name: attachmentName,
                        kind: "archive listing",
                        text: [
                            `Files read from this archive (${readPaths.length}):`,
                            ...readPaths.map((path) => `- ${path}`),
                            skipped > 0
                                ? `${skipped} other entr${skipped === 1 ? "y" : "ies"} in this archive could not be read by this product and are not included below.`
                                : "",
                        ]
                            .filter(Boolean)
                            .join("\n"),
                    });
                });
            }

            const hasUnsupportedFilePart = fileParts.some((part) =>
                isImageAttachmentMediaType(part.mediaType)
                    ? !modelSupportsImageInput(modelConfig)
                    : part.mediaType === "application/pdf"
                      ? !modelSupportsNativePdfInput(modelConfig)
                      : true
            );
            if (hasUnsupportedFilePart) {
                throw new ChatAccessError(
                    400,
                    "ATTACHMENT_MODEL_UNSUPPORTED",
                    `${modelConfig.name} does not support this attachment type. Choose a compatible model or retry without attachments.`
                );
            }

            if (textAttachments.length === 0 && fileParts.length === 0) {
                const content = String(msg.content ?? "");
                estimatedInputTokens += estimateTextTokens(content);
                builtMessages[messageIndex].push({ role: "user", content });
                continue;
            }

            // Extracted file text is data the user did not write, so it is
            // fenced and the rules are stated once before it -- the same
            // treatment lib/memoryContextPrompt.ts gives account memory, for
            // the same reason. Built before the estimate below so the
            // reservation is taken against the bytes actually sent.
            const text = buildAttachmentPromptText({
                userText: String(msg.content ?? ""),
                attachments: textAttachments,
            });
            // Not text: what the provider will charge for the attachment
            // itself. An image counts at its measured size; a native PDF keeps
            // the flat allowance, since its page count is not read here.
            const imageInputTokens = imageInputTokenEstimates.reduce(
                (sum, tokens) => sum + tokens,
                0
            );
            const nativeAttachmentTokens =
                imageInputTokens +
                estimateNativeAttachmentTokens(
                    fileParts.length - imageInputTokenEstimates.length
                );
            reservationOnlyInputTokens +=
                estimateNativeAttachmentTokens(fileParts.length) -
                nativeAttachmentTokens;
            inputEstimate.addTokens(nativeAttachmentTokens);
            estimatedInputTokens +=
                estimateTextTokens(text) + nativeAttachmentTokens;

            nativeFilePartCount += fileParts.length;
            builtMessages[messageIndex].push({
                role: "user",
                content: [
                    { type: "text", text: text || "Please analyze the attached file." },
                    ...fileParts,
                ],
            });
        }
        for (const built of builtMessages) formattedMessages.push(...built);
        if (isResearchPreview) {
            // Replace every ordinary Chat prelude with the same one-shot
            // payload the offer and reservation helpers measured.
            formattedMessages.splice(
                0,
                formattedMessages.length,
                {
                    role: "system",
                    content: researchPreviewInstructions({
                        locale: researchPreviewLanguage,
                        currentDate: researchPreviewCurrentDate,
                        pageReadingEnabled: researchFeatures.pageReading,
                    }),
                },
                ...researchPreviewMessages(researchPreviewQuestion!)
            );
        }
        const uncachedLocationMessages = [...formattedMessages];
        appendChatLocationContext(uncachedLocationMessages, currentLocation);
        const locationCacheBreakpoint = appendChatLocationContext(
            formattedMessages, currentLocation,
            anthropicPromptCacheApplies(modelConfig, promptCachePath)
        );
        /*
          Fail closed on files that are gone and have not been acknowledged.

          Placed here deliberately: everything below this line costs something.
          The next statements price the turn, reserve credits and dispatch to a
          provider, and none of that may happen because a file the user cannot
          see is missing. Refusing here means a lost attachment costs zero
          credits, issues zero provider requests and moves no health counter --
          which is the difference between a recoverable product error and an
          incident that looks like an outage.

          The refusal names every missing file and its own id, so the client
          can offer "attach it again" for a file on this turn and "continue
          without it" for one from the conversation's past. Nothing is deleted
          and nothing is hidden: the rows, the messages and the cards stay
          exactly as they are (docs/policy/user-attachment-persistence.md §11).
        */
        if (unavailableAttachments.length > 0) {
            const currentTurn = unavailableAttachments.filter(
                (item) => item.scope === "current_turn"
            );
            throw new ChatAccessError(
                410,
                ATTACHMENT_UNAVAILABLE_CODE,
                currentTurn.length > 0
                    ? "A file on this message is no longer available. Attach it again to continue."
                    : "A file from earlier in this conversation is no longer available. Attach it again, or continue without it.",
                undefined,
                {
                    // Ids and display names only. No object key, no bucket, no
                    // signed URL -- the client needs to name the card and offer
                    // an action, and nothing here would help it do more.
                    unavailableAttachmentIds: unavailableAttachments.map(
                        (item) => item.attachmentId
                    ),
                    unavailableAttachmentNames: unavailableAttachments.map(
                        (item) => item.name
                    ),
                    attachmentScope:
                        currentTurn.length > 0 ? "current_turn" : "past_turn",
                    // Only a past file may be continued without. A file the
                    // person is attaching right now has an obvious better
                    // remedy, and offering "continue without it" there invites
                    // them to send a question about a document they just lost.
                    canContinueWithout: currentTurn.length > 0 ? "false" : "true",
                }
            );
        }
        // What the search half of this turn may cost, before anything is sent.
        //
        // A native search is billed per query on top of tokens, and nothing
        // used to reserve it -- the cost was added at settlement, so the
        // provider budget only ever learned about it after the money was
        // gone. Reserving the worst case requires there to be one: a provider
        // whose request cannot bound the query count is refused here rather
        // than dispatched against a reservation that does not cover it.
        // Bring the shared ceiling latch up to date before anything is
        // priced. A breach recorded by another instance, or by this one before
        // a restart, has to be visible here or the refusal it earned lasts
        // only as long as the process that saw it.
        await refreshSearchQueryCeilingBreaches();
        const nativeSearchReservation = reserveTurnSearchCost({
            model: modelConfig,
            capability: webSearchCapability,
            nativeSearchEnabled,
            appManagedSearchEnabled,
        });
        if (!nativeSearchReservation.ok) {
            throw webSearchCostRefusalError(nativeSearchReservation.reason);
        }
        const budget = isResearchPreview
            ? createResearchPreviewBudget({
                  accessKind: access.kind,
                  model: modelConfig,
                  input: researchPreviewInputEstimate({
                      question: researchPreviewQuestion!,
                      locale: researchPreviewLanguage,
                      currentDate: researchPreviewCurrentDate,
                      pageReadingEnabled: researchFeatures.pageReading,
                  }),
                  webSearchSurchargeCredits: getWebSearchSurchargeCredits(
                      "always",
                      webSearchCapability,
                      searchBackendReadiness
                  ),
                  searchReservation: nativeSearchReservation,
                  pageReadingEnabled: researchFeatures.pageReading,
              })
            : createChatBudget(
                  access.kind,
                  modelConfig,
                  inputEstimate.breakdown(),
                  {
                webSearchSurchargeCredits: getWebSearchSurchargeCredits(
                    webSearchMode ?? "off",
                    webSearchCapability,
                    searchBackendReadiness
                ),
                nativeSearchEnabled,
                appManagedSearchEnabled,
                nativeSearch: nativeSearchReservation.native,
                searchBackend: nativeSearchReservation.searchBackend,
                // The same value `getModelGenerationSettings` is given below.
                // One variable rather than two literals: the budget is built
                // hundreds of lines before the generation settings, and two
                // independent readings of `nativeSearchEnabled` would be the
                // drift that puts a marker on a turn whose budget did not
                // authorise it.
                promptCachePath,
                reservationOnlyInputTokens,
                // Project tools are reserved the same way as MCP tools: their
                // definitions and their whole result allowance, on every pass.
                additionalToolInputTokens:
                    (mcpConnector ? mcpConnector.definitionTokens + mcpConnector.resultInputAllowance : 0) +
                    (projectTools ? projectTools.definitionTokens + projectTools.resultInputAllowance : 0),
                // With project tools every pass of the loop carries their
                // definitions and result allowance, so the passes are the
                // loop's own step count (artifact/search steps included).
                toolInputPasses: Math.max(
                    mcpConnector ? MCP_CHAT_MAX_STEPS : 1,
                    projectTools
                        ? Math.max(
                              PROJECT_TOOL_MAX_STEPS,
                              artifactToolPlan?.registerTool ? GENERATED_ARTIFACT_MAX_STEPS : 1,
                              appManagedSearchEnabled && webSearchCapability.searchBackend ? APP_MANAGED_SEARCH_MAX_STEPS : 1
                          )
                        : 1
                ),
                // Reserved only above the flat limit; the loop is then stopped
                // at what was reserved (`toolLoopStepCap` below).
                longContextToolInputPasses: Math.max(
                    artifactToolPlan?.registerTool ? GENERATED_ARTIFACT_MAX_STEPS : 1,
                    appManagedSearchEnabled && webSearchCapability.searchBackend
                        ? APP_MANAGED_SEARCH_MAX_STEPS
                        : 1,
                    projectTools ? PROJECT_TOOL_MAX_STEPS : 1
                ),
                  }
              );
        // On a long-context turn the application tool loop runs no more calls
        // than the reservation holds: each re-sends the whole prompt, and a
        // call past the hold would be one the turn's credits do not cover.
        const toolLoopStepCap =
            budget.longContextSettlement && !isResearchPreview
                ? (budget.providerCallPasses ?? 1)
                : Number.POSITIVE_INFINITY;
        if (
            isResearchPreview &&
            budget.maxOutputTokens !== researchPreviewAdmission?.limits?.totalOutputTokens
        ) {
            throw new ChatAccessError(
                409,
                "RESEARCH_PREVIEW_BUDGET_MISMATCH",
                "Research Preview budget is unavailable."
            );
        }
        // `budget.inputTokens`, not the raw estimate: what this guard has to
        // bound is what the request really sends, and a provider-native search
        // adds 6,400 input tokens on top of the conversation (6,000 of
        // retrieved result text, 400 of tool definition). Comparing the raw
        // estimate let a searching turn sit that far over the very limit this
        // exists to protect, and the request then failed at the provider --
        // after a credit reservation and a dispatched call -- instead of here,
        // for free. It is also the figure the reservation is sized on, so the
        // two now agree about how big this turn is
        // (docs/ops/tomverse-chat-context-window-rollout.md).
        //
        // That figure is clamped to the plan's input ceiling, so a request over
        // *that* limit was already refused by `createChatBudget` with
        // CHAT_INPUT_TOKEN_LIMIT before reaching here.
        const contextInputTokens = budget.contextInputTokens ?? budget.inputTokens;
        // A multi-pass (MCP) reservation sums every pass; the window only has
        // to hold one, so the guard reads the single-pass view of the budget.
        const outputBudget = fitChatOutputToContextWindow({
            contextWindowTokens: modelConfig.contextWindowTokens,
            // What is sent: the image allowance is reserved, never sent, so
            // it takes no room from the answer (lib/chatSecurity.ts windowRoom).
            reservedInputTokens: Math.max(0, contextInputTokens - reservationOnlyInputTokens),
            requestOutputCapTokens: budget.maxOutputTokens,
            providerMaxOutputTokens: budget.providerMaxOutputTokens,
        });
        if (outputBudget.kind === "exceeded") {
            throw new ChatAccessError(
                400,
                "MODEL_CONTEXT_WINDOW_EXCEEDED",
                `${modelConfig.name} holds ${outputBudget.limitTokens.toLocaleString("en-US")} tokens of conversation and answer together, and this conversation already fills it. Start a new conversation or shorten the attachments.`
            );
        }
        // What the request actually asks the model to produce: the application
        // cap, lowered to the provider's own ceiling and to the room the window
        // has left. The credit and cost reservation deliberately keeps the
        // unfitted figure -- over-reserving is refunded at settlement, and
        // reserving less than the answer might cost protects nothing.
        const requestMaxOutputTokens = outputBudget.outputTokens;
        // Reuse the existing reservation: every MCP model step shares this
        // input/output allowance instead of acquiring its own paid budget.
        mcpConnector?.setBudget({ inputTokens: budget.inputTokens, outputTokens: requestMaxOutputTokens,
            instructions: formattedMessages.filter(m => m.role === "system").map(m => m.content).join("\n") });
        projectTools?.setStepCap(Math.max(
            artifactToolPlan?.registerTool ? GENERATED_ARTIFACT_MAX_STEPS : 1,
            appManagedSearchEnabled && webSearchCapability.searchBackend ? APP_MANAGED_SEARCH_MAX_STEPS : 1
        ));
        projectTools?.setBudget({ inputTokens: budget.inputTokens, outputTokens: requestMaxOutputTokens,
            instructions: formattedMessages.filter(m => m.role === "system").map(m => m.content).join("\n") });
        // Shadow routing (docs/policy/tomverse-chat-delivery-plan.md §6 step 3).
        // The Router's rules run on this turn and the decision is recorded; the
        // model the user selected is what executes. Handed to `after()` and
        // never awaited: an experiment that can delay or fail a chat is not an
        // experiment. Off unless TOMVERSE_ROUTER_SHADOW_ENABLED says otherwise.
        // Shadow records what Auto *would* have chosen while the user's model
        // runs. On a turn Auto actually routed there is nothing hypothetical
        // left to record, and a row here would enter the same decision twice
        // -- once as a shadow prediction and once as the real run -- into
        // metrics that read the two as independent.
        if (!autoRouted && !isResearchPreview) scheduleRoutingShadowRun(() => {
            const lastUserTurn = [...formattedMessages]
                .reverse()
                .find((message) => message.role === "user");
            const parts = Array.isArray(lastUserTurn?.content)
                ? lastUserTurn.content
                : [];
            return {
                traceId,
                userId: access.userId ?? null,
                subjectKey: access.subjectKey,
                // The same two the dispatch row carries. A shadow decision is
                // about this turn, so it belongs to this turn's conversation.
                conversationId: conversationId ?? null,
                productKey: conversationProductKey,
                // A signed-in account with no resolved plan reads as Guest
                // rather than as a paid one: the filters use this to decide
                // what the account may reach, and guessing upwards would let a
                // shadow decision consider a model the person cannot use.
                plan: access.kind === "guest" ? "Guest" : (access.plan ?? "Free"),
                profile: buildTaskProfile({
                    text: profileTextFor(autoRoutingMessages),
                    attachments: parts
                        .filter((part) => part.type === "file")
                        .map((part) => ({
                            mediaType:
                                "mediaType" in part ? part.mediaType : undefined,
                        })),
                    webSearchRequested: routerCandidateInputs.webSearchRequested,
                }),
                userSelectedModelId: modelConfig.id,
                estimatedInputTokens,
                reservedInputTokens: budget.inputTokens,
                // The unfitted cap on purpose: the filters fit it to each
                // candidate's own window, and handing them the figure already
                // fitted to the user's model would bias every other candidate.
                requestOutputCapTokens: budget.maxOutputTokens,
                models: routerCandidateInputs.models,
                // The same readiness the live decision would have used. A shadow
                // row computed against a different answer describes a router
                // this deployment does not run, which is worse than no row.
                searchBackendReadiness:
                    routerCandidateInputs.searchBackendReadiness,
                unhealthyModelIds: routerCandidateInputs.unhealthyModelIds,
                signals: routerCandidateInputs.signals,
            };
        });
        const enabledTools =
            nativeSearchEnabled || appManagedSearchEnabled
                ? ["web_search"]
                : [];
        const accessGrant = guestAutoRun
            ? await (async () => {
                  guestAutoRun.conversionStarted = true;
                  try {
                      const converted = await convertGuestAutoCreditPrehold({
                          access: guestAutoRun.access,
                          binding: guestAutoRun.binding,
                          prehold: guestAutoRun.prehold,
                          budget,
                          traceId,
                          enabledTools,
                      });
                      guestAutoRun.converted = true;
                      return converted;
                  } catch (error) {
                      // Both error families are raised only for deterministic
                      // refusals before the conversion transaction commits, or
                      // from inside that transaction so PostgreSQL rolls every
                      // conversion write back. A transport/database error has
                      // no such proof and keeps this flag false, preserving the
                      // hold as unknown in the outer unwind.
                      guestAutoRun.conversionKnownRolledBack =
                          isChatAccessError(error) ||
                          isGuestAutoCreditLedgerError(error);
                      throw error;
                  }
              })()
            : await acquireChatAccess(access, budget, {
                  traceId,
                  source: "chat",
                  enabledTools,
                  // Comparison runs arrive with a slot already reserved for this
                  // model by the aggregate preflight. Without it the three panels of
                  // one comparison would each race for a slot, and a run could be
                  // admitted in part.
                  admissionToken: replanned ? undefined : admissionToken,
                  // Undefined outside a scheduled run; inside one, the per-run credit ceiling.
                  withinReservationTransaction: scheduledTaskReservationGuard(access.userId),
                  // Undefined outside a scheduled run; inside one, the person keeps a slot.
                  subjectSlotsKeptFree: scheduledTaskSubjectSlotsKeptFree(),
                  // The answer this turn is saved as, so it can show what it
                  // cost. Only when the turn is saved: the same condition the
                  // persistence below uses.
                  ...(session?.user?.id && conversationId && assistantMessageId
                      ? { assistantMessageId }
                      : {}),
              });
        leaseOwnership = chatLeaseAcquired(accessGrant.leaseId);
        usageReservation = accessGrant.usageReservation;
        latency.checkpoint("accessAcquired");
        // Shadow only, and awaited so the settlement update cannot race the
        // insert it depends on. The recorder is inert unless the flag is set
        // and swallows its own failures, so this cannot fail a paid request.
        if (shadowAccumulator?.hasText) {
            await recordShadowReservation({
                attemptId: usageReservation.reservationId,
                modelId: modelConfig.id,
                providerId: modelConfig.provider,
                controlRawEstimatedInputTokens: estimatedInputTokens,
                candidateRawEstimatedInputTokens:
                    shadowAccumulator.candidateTotalFrom(estimatedInputTokens),
                reservedInputTokens: budget.inputTokens,
                tokenizerFamily: getCalibration(ACTIVE_ESTIMATOR_VERSION).family,
                ...shadowAccumulator.snapshot(),
            });
        }
        const searchSelectionEligible = access.kind !== "guest" && autoSelection.routed &&
            llmPick?.modelId === modelConfig.id && llmPick.requiresFileGeneration === false;
        const presearchQueries = allowRouterSearchPlan && searchSelectionEligible && !mcpConnector &&
            modelConfig.usageClass !== "deep-research" && appManagedSearchEnabled && webSearchCapability.searchBackend
            ? llmPick?.searchQueries : undefined;
        // The budget has been reserved. Only the admitted presearch can run
        // alongside this alert check; both finish before model dispatch.
        providerBudgetNotice = notifyProviderBudgetIfNeeded(modelConfig.provider).catch((error) => {
            logRequestError(
                "provider_budget_alert_failed",
                traceId,
                error,
                requestedModelId
            );
        });
        if (!presearchQueries?.length) await providerBudgetNotice;
        latency.checkpoint("budgetNoticeStarted");

        // Perplexity's "sonar-deep-research" model doesn't stream like every
        // other model here -- it's a submit-then-poll async job that can run
        // well past 30 minutes. Submit it, persist a "pending" message + job
        // row, and hand off polling to the client (app/api/chat/deep-research/
        // status) instead of holding this request or the 120s concurrency
        // lease open for the job's lifetime.
        if (modelConfig.usageClass === "deep-research") {
            // Ownership of this turn moves to the polling job: the request
            // ends here, so its slot must end here too rather than being held
            // for a job that can outlive any lease.
            leaseOwnership = chatLeaseReleased();
            await releaseChatAccess(accessGrant.leaseId, {
                traceId,
                reason: "deep_research_handoff",
                subjectScope: access.kind,
            });

            if (!conversationId || !assistantMessageId || !session?.user?.id) {
                await settleChatUsage(usageReservation, {
                    inputTokens: 0,
                    outputTokens: 0,
                    outcome: "failed",
                });
                usageReservation = null;
                return tracedJsonError(
                    "Deep research requires a saved conversation.",
                    "CONVERSATION_REQUIRED",
                    400,
                    traceId
                );
            }

            if (desktop) {
                const claimed = await prisma.$transaction(async (tx) => {
                    const previous = await tx.message.findUnique({
                        where: { id: assistantMessageId, conversationId },
                        select: { status: true },
                    });
                    if (previous) {
                        // A known submit refusal may be retried. An accepted job or an
                        // unconfirmed dispatch keeps its claim, even after a restart.
                        if (previous.status !== "error" || await tx.perplexityAsyncJob.findUnique({
                            where: { assistantMessageId }, select: { id: true },
                        })) return false;
                        return (await tx.message.updateMany({
                            where: { id: assistantMessageId, conversationId, status: "error", modelId: requestedModelId,
                                role: "assistant", pendingJobId: null },
                            data: { status: "incomplete", content: "" },
                        })).count === 1;
                    }
                    // Capacity failures are local and use the route's ordinary storage refusal.
                    await assertMessageCapacity(tx, session.user!.id, conversationId, 1, 0);
                    // The answer ID is bound to this saved question. Concurrent replays can only claim it once.
                    return (await tx.message.createMany({ skipDuplicates: true, data: {
                        id: assistantMessageId, conversationId, role: "assistant", content: "",
                        modelId: requestedModelId, status: "incomplete",
                    } })).count === 1;
                });
                if (!claimed) {
                    await settleChatUsage(usageReservation, { inputTokens: 0, outputTokens: 0, outcome: "failed" });
                    usageReservation = null;
                    return tracedJsonError("This research question was already submitted.", "DEEP_RESEARCH_ALREADY_SUBMITTED", 409, traceId);
                }
            }

            // Preserve the provider job id in diagnostics when persistence fails after acceptance.
            let submittedPerplexityJobId: string | null = null;
            // A submitted job is paid for; this block answers its own failures
            // and never reaches the retryable 503, the flag is belt and braces.
            paidExternalWorkStarted = true;
            try {
                const depthParams =
                    DEEP_RESEARCH_DEPTH_PARAMS[deepResearchDepth || "standard"];
                const { perplexityJobId } = await submitDeepResearchJob({
                    messages: formattedMessages,
                    maxOutputTokens: depthParams.maxOutputTokens,
                    reasoningEffort:
                        depthParams.reasoningEffort ||
                        (modelConfig.reasoning === "high" ? "high" : undefined),
                });
                submittedPerplexityJobId = perplexityJobId;

                await linkChatReservationProviderRequest(
                    usageReservation.reservationId,
                    { providerRequestId: perplexityJobId }
                ).catch(() => {});

                await prisma.$transaction(async (tx) => {
                    const researchState = { status: "pending", pendingJobId: perplexityJobId, ...contextAttribution };
                    if (desktop) {
                        await tx.message.update({ where: { id: assistantMessageId, conversationId }, data: researchState });
                    } else {
                        await assertMessageCapacity(tx, session.user!.id, conversationId, 1, 0);
                        await tx.message.create({ data: { id: assistantMessageId, conversationId, role: "assistant",
                            modelId: requestedModelId, content: "", ...researchState } });
                    }
                    await tx.perplexityAsyncJob.create({
                        data: {
                            ...(persistenceSourceUserMessageId ? { sourceUserMessageId: persistenceSourceUserMessageId } : {}),
                            perplexityJobId,
                            conversationId,
                            assistantMessageId,
                            modelId: requestedModelId,
                            reservationId: usageReservation!.reservationId,
                            traceId,
                            status: "submitted",
                        },
                    });
                });

                return Response.json(
                    { deepResearchJobId: assistantMessageId, status: "submitted" },
                    {
                        headers: {
                            "X-Request-ID": traceId,
                            "X-Chat-Response-Mode": "async-job",
                        },
                    }
                );
            } catch (error) {
                // A message-contract rejection is this app's own bug: the
                // request never left the process, so Perplexity must not be
                // marked as failing (and its status page must not react).
                // The credit refund below is unconditional either way.
                const isMessageContractError =
                    error instanceof PerplexityDeepResearchMessageError;
                const definiteSubmitRefusal = error instanceof PerplexityDeepResearchError &&
                    error.status !== undefined && error.status >= 400 && error.status < 500;
                if (desktop && (isMessageContractError || definiteSubmitRefusal)) {
                    await prisma.message.updateMany({
                        where: { id: assistantMessageId, conversationId, status: "incomplete" },
                        data: { status: "error" },
                    }).catch(() => {});
                }
                if (usageReservation) await settleChatUsage(usageReservation, {
                    inputTokens: 0,
                    outputTokens: 0,
                    outcome: "failed",
                }).catch(() => {});
                usageReservation = null;
                if (!isMessageContractError) {
                    // The provider's HTTP status is forwarded as structured
                    // data so recordProviderFailure can tell a request-contract
                    // rejection (400) from an actual Perplexity outage (5xx)
                    // instead of counting both against the provider.
                    const submitMetadata = safeErrorMetadata(error);
                    await recordProviderFailure(
                        modelConfig.provider,
                        "DEEP_RESEARCH_SUBMIT_FAILED",
                        {
                            modelId: modelConfig.id,
                            phase: "request",
                            traceId,
                            errorName: submitMetadata.name,
                            errorCode: submitMetadata.code,
                            httpStatus: submitMetadata.statusCode,
                            retryable: submitMetadata.isRetryable,
                        }
                    ).catch(() => {});
                    await recordModelFailure(
                        modelConfig.id,
                        modelConfig.provider,
                        "DEEP_RESEARCH_SUBMIT_FAILED"
                    ).catch(() => {});
                }
                logRequestError(
                    isMessageContractError
                        ? "deep_research_message_contract_failed"
                        : "deep_research_submit_failed",
                    traceId,
                    error,
                    requestedModelId,
                    {
                        // Shape of the conversation this request carried, so a
                        // recurrence is diagnosable without logging its content.
                        messageShape:
                            describeDeepResearchMessages(formattedMessages),
                        ...(submittedPerplexityJobId
                            ? { submittedPerplexityJobId }
                            : {}),
                    }
                );
                return withoutRejectionLine(isMessageContractError
                    ? tracedJsonError(
                          "This deep research request had no question to research. Reserved credits were refunded.",
                          "DEEP_RESEARCH_INVALID_MESSAGES",
                          400,
                          traceId
                      )
                    : tracedJsonError(
                          "Failed to start the deep research job. Reserved credits were refunded.",
                          "DEEP_RESEARCH_SUBMIT_FAILED",
                          502,
                          traceId
                      ));
            }
        }

        const webSearchToolConfig = nativeSearchEnabled
            ? buildWebSearchToolConfig(webSearchCapability)
            : null;
        /*
          This turn's own search tool, and this turn's own counter.

          Built here, once, and read from here everywhere below -- the same rule
          the native configuration follows, for a sharper reason. The session
          object *is* the ceiling: the fifth backend request is allowed and the
          sixth is refused because this exact object says so. A second one built
          later would start at zero, and the turn would get ten searches against
          a reservation for five.

          `searchAbortSignal` is the request's own signal, so a client that
          disconnects mid-answer does not leave a search running for a turn
          nobody is reading.
        */
        const researchPreviewRunSignal = isResearchPreview
            ? AbortSignal.any([req.signal, AbortSignal.timeout(120_000)])
            : req.signal;
        const recordAppManagedSearchOutcome = (event: {
            status: string;
            reason?: string;
            queryLength: number;
            resultCount: number;
            durationMs: number;
            reused: boolean;
            toolCallIndex: number;
            batchSize: number;
        }) => {
            // Content-free. The query text is deliberately absent.
            console.info(
                JSON.stringify({
                    event: "app_managed_web_search",
                    traceId,
                    modelId: modelConfig.id,
                    backend: webSearchCapability.searchBackend,
                    status: event.status,
                    reason: event.reason ?? null,
                    queryLength: event.queryLength,
                    resultCount: event.resultCount,
                    durationMs: event.durationMs,
                    reused: event.reused,
                    toolCallIndex: event.toolCallIndex,
                    batchSize: event.batchSize,
                    timestamp: new Date().toISOString(),
                })
            );
        };
        const researchPreviewExecution =
            isResearchPreview && webSearchCapability.searchBackend
                ? createResearchPreviewExecution({
                      backend: webSearchCapability.searchBackend,
                      provider: modelConfig.provider,
                      totalOutputTokens: budget.maxOutputTokens,
                      locale: researchPreviewLanguage,
                      signal: researchPreviewRunSignal,
                      pageReadingEnabled: researchFeatures.pageReading,
                      onSearchOutcome: recordAppManagedSearchOutcome,
                  })
                : null;
        const appManagedSearchTool =
            researchPreviewExecution ??
            (appManagedSearchEnabled && webSearchCapability.searchBackend
                ? buildAppManagedWebSearchTool({
                      backend: webSearchCapability.searchBackend,
                      extraSnippets: Boolean(presearchQueries?.length),
                      maxQueries:
                          appManagedSearchQueryCeiling({
                              capability: webSearchCapability,
                              readiness: searchBackendReadiness,
                              webSearchEnabled: true,
                          }) ?? 0,
                      signal: req.signal,
                      onOutcome: recordAppManagedSearchOutcome,
                  })
                : null);
        // Whether this dispatch will actually be able to search, as opposed to
        // being allowed to. The Router's filter answers the second: it keeps a
        // native model for a turn that needs current information because the
        // model *can* search. Whether it *will* depends on the mode, the tool
        // configuration and the surcharge, none of which the filter can see --
        // it runs before there is an attempt to configure or a cost to
        // reserve. See docs/policy/tomverse-chat-router-score-policy.md §8.
        const primarySearchPath = resolveAttemptSearchPath({
            support: webSearchCapability.support,
            nativeSearchDispatchable:
                nativeSearchIsDispatchable(webSearchCapability),
            appManagedSearchDispatchable: appManagedSearchIsDispatchable(
                webSearchCapability,
                searchBackendReadiness
            ),
            webSearchMode: webSearchMode ?? null,
            toolConfigBuilt:
                webSearchToolConfig !== null || appManagedSearchTool !== null,
            surchargeCredits: getWebSearchSurchargeCredits(
                webSearchMode ?? "off",
                webSearchCapability,
                searchBackendReadiness
            ),
        });
        // Recorded, not refused. A routed turn whose profile says it needs the
        // web and whose model will not search is the incoherence this check
        // exists to surface -- but the answer still goes out, because the
        // alternatives are refusing a turn the user would rather have answered
        // imperfectly, or switching search on for a mode they set to `off`.
        // Which of those to do is a product decision; making the case visible
        // is not. Content-free: fixed identifiers and model ids only.
        if (
            autoRouted &&
            autoRecord?.needsCurrentInformation &&
            !hasSearchPath(primarySearchPath)
        ) {
            console.warn(JSON.stringify({
                event: "chat_auto_search_path_missing",
                traceId,
                modelId: modelConfig.id,
                gap: primarySearchPath.kind === "none" ? primarySearchPath.gap : null,
                selectionReason: autoRecord.selectionReason,
                timestamp: new Date().toISOString(),
            }));
        }
        /*
          This turn's generated files (docs/policy/generated-artifacts.md).

          The collector exists because a tool call outlives the certainty that
          its turn will finish. `execute` runs while the stream is open, and
          the assistant message it must hang from is not written until the
          stream closes -- so bytes go to storage now, rows go down with the
          message later, and every ending that does not write a message calls
          `discard()` to reclaim what was stored. That is the whole reason the
          non-atomic write is safe.

          `streamController` is where the "creating the file" chunk is written.
          Captured on the stream's first pull rather than passed in, because
          the collector is built before the ReadableStream exists and the tool
          runs after it does. `enqueue` is legal on a controller at any point
          while the stream is open, which is what lets a status be announced
          from inside a tool call rather than after it.
        */
        let streamController: ReadableStreamDefaultController<string> | null =
            null;
        let artifactToolRejectionLog: ArtifactToolRejectionLog | null = null;
        /*
          Files the system block listed whose bytes were not read above.

          The handles were named to the model before the files were opened, so
          a file that turned out to be gone is still on its list. The tools are
          told which ones, so they answer "it could not be opened" rather than
          "nothing is attached" -- which the model repeats to a user who did
          attach it. Counts go to the log: a gap here is a server-side fault.
        */
        const unreadTurnAttachments = new Map(
            turnAttachmentDescriptors
                .filter((descriptor) => !turnAttachmentBytes.has(descriptor.handle))
                .map((descriptor) => [descriptor.handle, descriptor.name] as const)
        );
        if (unreadTurnAttachments.size > 0) {
            console.warn(JSON.stringify({
                event: "chat_turn_attachments_unread",
                traceId,
                listedAttachments: turnAttachmentDescriptors.length,
                readAttachments: turnAttachmentBytes.size,
            }));
        }
        const artifactCollector =
            artifactToolPlan && artifactToolPlan.registerTool
                ? new GeneratedArtifactCollector({
                      mode: artifactToolPlan.mode,
                      userId: session?.user?.id ?? null,
                      conversationId: conversationId ?? null,
                      modelId: modelConfig.id,
                      traceId,
                      revisionEnabled,
                      revisionSources,
                      noteRejection: (toolCallId, toolName, input, rejectionCode, diagnostics) =>
                          artifactToolRejectionLog?.record(
                              toolCallId,
                              toolName,
                              input,
                              rejectionCode,
                              diagnostics
                          ),
                      emitProgress: (format) => {
                          if (!streamController) return;
                          enqueueSafely(
                              streamController,
                              buildArtifactProgressChunk(format)
                          );
                      },
                      // This turn's own files, by the handles the system block
                      // named. Already read, already ownership-checked; the
                      // batch and conversion tools are the only readers and
                      // neither ever sees a key.
                      turnAttachments: turnAttachmentBytes,
                      unreadTurnAttachments,
                  })
                : null;
        /*
          Which artifact tool calls the model began (lib/generatedArtifactTurnTracker.ts).

          A provider that runs out of output tokens halfway through writing a
          tool call leaves nothing behind except the fact that it started one
          -- and without that fact the turn ends on "I will now create the
          file:" with no file and no card, which is the exact silence
          docs/policy/generated-artifacts.md section 1 forbids.

          Declared before the tools and assigned after them, because the two
          refer to each other: the tracker is built from the names the config
          actually registered, and each tool reports its own execution back
          into the tracker.
        */
        let artifactToolCallTracker: ArtifactToolCallTracker | null = null;
        const artifactToolConfig = artifactCollector
            ? buildGeneratedArtifactToolConfig(artifactCollector, {
                  registerDocumentBatch: Boolean(
                      artifactToolPlan?.registerDocumentBatch
                  ),
                  registerFileConversion: Boolean(
                      artifactToolPlan?.registerFileConversion
                  ),
                  // Read at call time, which is after the assignment below:
                  // a tool cannot execute before the request that carries it
                  // has been assembled.
                  noteExecutionStarted: (toolCallId) =>
                      artifactToolCallTracker?.noteExecutionStarted(toolCallId),
              })
            : null;
        if (artifactToolConfig) {
            // The names this request actually registered, and nothing else.
            // `web_search` and `google_search` are not among them, which is
            // what keeps a truncated native search from being reported as a
            // file the user never got.
            artifactToolCallTracker = new ArtifactToolCallTracker(
                Object.keys(artifactToolConfig.tools)
            );
            artifactToolRejectionLog = new ArtifactToolRejectionLog(
                Object.keys(artifactToolConfig.tools)
            );
        }
        /*
          Tools from both features, merged rather than chosen between.

          The names cannot collide: the native search tools are `web_search`
          and `google_search`, and these are the five `create_*` tools. Where
          the two features genuinely cannot coexist -- a forced search, or
          Google grounding -- `planGeneratedArtifactTool` has already refused,
          so nothing here has to re-derive that.

          `stopWhen` is set only when the artifact tool is registered. Every
          other turn keeps the SDK's single-step default, so a request that
          registers no application tool behaves exactly as it does today.
        */
        let combinedToolConfig =
            webSearchToolConfig || appManagedSearchTool || artifactToolConfig || mcpConnector || projectTools
                ? {
                      ...(webSearchToolConfig ?? {}),
                      tools: {
                          ...(webSearchToolConfig?.tools ?? {}),
                          // This application's own search, on the same footing
                          // as the artifact tools because it is the same kind
                          // of thing: a function declaration this code executes.
                          // That is why it coexists with them where Google's
                          // grounding could not -- there is no built-in
                          // retrieval tool on the request to be exclusive with.
                          ...(appManagedSearchTool?.tools ?? {}),
                          ...(artifactToolConfig?.tools ?? {}),
                          ...(mcpConnector?.tools ?? {}),
                          // project_search / project_read: application tools,
                          // reserved per pass above.
                          ...(projectTools?.tools ?? {}),
                      },
                      // A search tool with no tool loop is a search the model
                      // never gets to read: the SDK stops after one step, and
                      // the answer is written without the results. The larger of
                      // the two step budgets wins when both features are on --
                      // neither is a cost ceiling (the search ceiling is the
                      // session counter, the artifact ceiling is the per-turn
                      // artifact limit), so taking the maximum cannot raise a
                      // spend bound.
                      ...((appManagedSearchTool || projectTools) && !artifactToolConfig
                          ? {
                                stopWhen: stepCountIs(
                                    Math.min(
                                        Math.max(
                                            appManagedSearchTool ? APP_MANAGED_SEARCH_MAX_STEPS : 1,
                                            projectTools ? PROJECT_TOOL_MAX_STEPS : 1
                                        ),
                                        toolLoopStepCap
                                    )
                                ),
                            }
                          : {}),
                      ...(artifactToolConfig
                          ? {
                                stopWhen: stepCountIs(
                                    Math.min(
                                        appManagedSearchTool
                                            ? Math.max(
                                                  GENERATED_ARTIFACT_MAX_STEPS,
                                                  APP_MANAGED_SEARCH_MAX_STEPS,
                                                  projectTools ? PROJECT_TOOL_MAX_STEPS : 1
                                              )
                                            : Math.max(
                                                  GENERATED_ARTIFACT_MAX_STEPS,
                                                  projectTools ? PROJECT_TOOL_MAX_STEPS : 1
                                              ),
                                        toolLoopStepCap
                                    )
                                ),
                                /*
                                  The two halves of "was this file begun, and
                                  did it ever run".

                                  `onChunk` sees `tool-input-start`, which is
                                  the earliest and only point a provider names
                                  a tool call it is about to write. The delta
                                  frames that follow carry the model's partial
                                  specification and are deliberately not read:
                                  a truncated specification is neither logged
                                  nor stored (docs/policy/generated-artifacts.md
                                  section 5).

                                  `onToolExecutionStart` closes the pair. Each
                                  tool's own `execute` reports the same fact,
                                  so an executed call is marked twice and can
                                  never be mistaken for an abandoned one --
                                  which is what keeps a second card off a file
                                  that already failed on its own terms.
                                */
                                onChunk: (event: { chunk: unknown }) => {
                                    try {
                                        const chunk = event.chunk;
                                        artifactToolCallTracker?.noteChunk(chunk);
                                        artifactToolRejectionLog?.noteChunk(chunk);
                                    } catch {
                                        // A malformed SDK callback must not abort the turn.
                                    }
                                },
                                onToolExecutionStart: (event: {
                                    toolCall?: { toolCallId?: string };
                                }) => {
                                    try {
                                        artifactToolCallTracker?.noteExecutionStarted(
                                            event.toolCall?.toolCallId
                                        );
                                    } catch {
                                        // The tool's execute reports its own start independently.
                                    }
                                },
                            }
                          : {}),
                  }
                : null;
        // `max_tool_calls` on a searching OpenAI turn, and nothing at all on
        // any other turn. Read off the capability that sized the reservation
        // above, so the ceiling the request enforces and the ceiling the budget
        // authorized are the same number by construction. Merged into
        // `providerOptions.openai` beside `reasoningEffort` rather than over
        // it -- see `getModelGenerationSettings`.
        // Default OFF (CHAT_REASONING_DISPLAY_ENABLED). When on, the provider
        // is asked for a summary of the reasoning it already does and the
        // relay carries it to the browser (lib/chatReasoningRelay.ts); when
        // off, neither the request nor the response differs from before.
        // Only for a client that says it draws the summary
        // (CHAT_REASONING_DISPLAY_HEADER): an installed app that does not
        // would read the new marker as the start of an unknown control and
        // hide the answer after it.
        const reasoningRelay =
            chatReasoningDisplayEnabled() &&
            req.headers.get(CHAT_REASONING_DISPLAY_HEADER) === "1" &&
            !isResearchPreview
                ? createChatReasoningRelay()
                : null;
        const generationSettings = getModelGenerationSettings(modelConfig, {
            reasoningSummary: reasoningRelay !== null,
            openAiMaxToolCalls: openAiNativeSearchToolCallCeiling({
                capability: webSearchCapability,
                nativeSearchEnabled,
            }),
            // The same value the budget above was given -- see there. A no-op
            // for every provider but Anthropic, and a no-op on a searching turn
            // whatever the provider: see lib/anthropicPromptCaching.ts.
            promptCachePath: locationCacheBreakpoint ? undefined : promptCachePath,
        });
        // Delivery plan §5, applied to the manual path first. The user's own
        // model choice is untouched; what is being measured is whether the
        // §5 records can be produced at all, and what they cost, before Auto
        // is allowed to dispatch anything on that machinery.
        //
        // The shape handed to the manifest is derived from the messages, never
        // the messages: text becomes a keyed digest and a byte count, a file
        // becomes its media type and size. lib/routingManifestContent.ts holds
        // that, and its tests plant a name in a filename to prove it.
        /**
         * The SDK call's two halves.
         *
         * `formattedMessages` keeps carrying its system blocks: the deep
         * research path hands the same array to Perplexity's own API, which
         * does take a system turn (`lib/perplexityDeepResearch.ts`), and the
         * request manifest below describes what was sent. `ai@7` will not take
         * them in `messages`, so the split happens here -- unconditionally,
         * and in one place, because doing it per-source is what broke twice.
         * See lib/chatProviderPrompt.ts.
         */
        // Fallback gets the original execution view and its own admitted tool.
        // Primary presearch must not leak another attempt's sources or budget.
        const fallbackSdkMessagesBase = splitProviderInstructions(
            locationCacheBreakpoint ? uncachedLocationMessages : formattedMessages
        ).messages;
        // File-capable models offer artifact tools on ordinary text turns too.
        // Require an explicit non-file decision and retain those tools for the answer.
        if (routerSearchPlanCandidate && appManagedSearchTool && !mcpConnector) {
            searchObservation = createChatSearchObservation({
                flagEnabled: presearchFlagEnabled, planOffered: allowRouterSearchPlan,
                plannedQueries: allowRouterSearchPlan ? llmPick?.searchQueries?.length ?? 0 : 0,
                selectionEligible: searchSelectionEligible, snapshot: appManagedSearchTool.session.snapshot,
            });
        }
        let lookupStep: ReturnType<typeof qwenLookupStep>;
        let groundedToolDescription: string | undefined;
        let groundedThinkingBudget: number | undefined;
        let citationUrls: readonly string[] = [];
        if (presearchQueries?.length && appManagedSearchTool && llmPick) {
            presearchForSettlement = appManagedSearchTool;
            const finishPresearch = latency.stage("presearchMs");
            try {
                const prepared = await prepareRouterSearch({
                    queries: presearchQueries,
                    tool: appManagedSearchTool,
                    signal: req.signal,
                    compactEvidence: process.env.CHAT_COMPACT_SEARCH_EVIDENCE_ENABLED === "true",
                    groundedAnswer: process.env.CHAT_CONCISE_GROUNDED_ANSWER_ENABLED === "true"
                        ? (llmPick.simpleLookup === true ? "lookup" : "full") : undefined,
                    inputHeadroomTokens: contextInputTokens - reservationOnlyInputTokens -
                        toReservedInputTokens(inputEstimate.breakdown()) - TOOL_DEFINITION_INPUT_TOKEN_OVERHEAD,
                });
                const hasSources = prepared.length > 0 && appManagedSearchTool.session.snapshot().sources.length > 0;
                const fastPath = process.env.CHAT_GROUNDED_ANSWER_FAST_PATH_ENABLED === "true" &&
                    typeof llmPick.simpleLookup === "boolean";
                const fidelity = hasSources && fastPath && process.env.CHAT_GROUNDED_SOURCE_FIDELITY_ENABLED === "true"
                    ? withGroundedSourceGuidance(prepared, llmPick.simpleLookup === true, new Date(requestReceivedAt)) : undefined;
                const evidence = fidelity?.evidence ?? prepared;
                const injected = appendRouterSearchEvidence(formattedMessages, evidence);
                if (injected && hasSources) {
                    citationUrls = fidelity?.urls ?? [];
                    if (fastPath && combinedToolConfig) {
                        const tools = withGroundedSearchDescription(combinedToolConfig.tools, evidence[1].text);
                        combinedToolConfig = { ...combinedToolConfig, tools };
                        const description = tools[APP_MANAGED_WEB_SEARCH_TOOL_NAME]?.description;
                        if (typeof description === "string") groundedToolDescription = description;
                    }
                    const legacyLookup = process.env.CHAT_QWEN_GROUNDED_LOOKUP_ENABLED === "true";
                    const boundedThinking = fastPath && !legacyLookup && !modelConfig.reasoning;
                    if (llmPick.simpleLookup && (boundedThinking || legacyLookup)) {
                        lookupStep = qwenLookupStep(modelConfig, boundedThinking);
                        if (lookupStep && boundedThinking) groundedThinkingBudget = QWEN_GROUNDED_THINKING_BUDGET;
                    }
                }
                searchObservation?.presearch(injected, Boolean(lookupStep));
            } finally {
                const presearchMs = finishPresearch();
                searchObservation?.recordPresearchMs(presearchMs);
            }
            await providerBudgetNotice;
        }
        const { messages: splitSdkMessages, instructions: sdkInstructions } =
            splitProviderInstructions(formattedMessages);
        // Perplexity rejects adjacent same-role turns, and the memory prelude and
        // continuation data blocks are adjacent user messages by construction.
        const sdkMessages = prepareProviderMessages(splitSdkMessages, modelConfig.provider);
        const manifestMessages = formattedMessages.map((message) => ({
            role: message.role,
            parts: Array.isArray(message.content)
                ? message.content.map((part) =>
                      part.type === "text"
                          ? { type: "text" as const, text: part.text }
                          : part.type === "file"
                            ? {
                                  type: "file" as const,
                                  mediaType:
                                      "mediaType" in part
                                          ? part.mediaType
                                          : undefined,
                                  bytes:
                                      "data" in part &&
                                      typeof part.data === "string"
                                          ? part.data.length
                                          : 0,
                                  // The bytes themselves, so two documents of
                                  // the same kind and length do not share one
                                  // reference. Already in memory: this is the
                                  // payload on its way to the provider.
                                  content:
                                      "data" in part &&
                                      typeof part.data === "string"
                                          ? part.data
                                          : undefined,
                              }
                            : { type: "other" as const, label: part.type }
                  )
                : [{ type: "text" as const, text: String(message.content ?? "") }],
        }));
        dispatchRecord = await beginInstrumentedDispatch({
            traceId,
            // Present only on a routed turn, so a manual run cannot be
            // counted in the metrics that grade routing.
            routerDecision: autoRouted && autoRecord && autoVersions
                ? {
                      versions: autoVersions,
                      record: autoRecord,
                      userSelectedModelId: requestedModelId,
                  }
                : null,
            userId: access.userId ?? null,
            subjectKey: access.subjectKey,
            plan: access.kind === "guest" ? "Guest" : (access.plan ?? "Free"),
            modelId: modelConfig.id,
            provider: modelConfig.provider,
            messages: manifestMessages,
            tokenizerVersion: ACTIVE_ESTIMATOR_VERSION,
            tokenCount: contextInputTokens,
            // An unbounded budget means the model declares no window. The
            // manifest still needs a number for its within-window CHECK, and
            // the honest one is the request itself: a request cannot exceed a
            // limit that was never stated, and recording a fabricated ceiling
            // would make the check pass by inventing headroom.
            contextWindowTokens:
                outputBudget.kind === "fitted"
                    ? outputBudget.limitTokens
                    : contextInputTokens + requestMaxOutputTokens,
            estimatedInputTokens,
            reservedInputTokens: budget.inputTokens,
            requestOutputCapTokens: budget.maxOutputTokens,
            reservationId: usageReservation?.reservationId ?? null,
            conversationId: conversationId ?? null,
            // The snapshot, so a failed or not_dispatched run can still be
            // attributed to a product. Null on a turn with no conversation --
            // a guest has no row to read one from.
            productKey: conversationProductKey,
        });
        // §5 step 4: the effective request is only known once the adapter has
        // assembled it, so the manifest is finalized here and not a line
        // earlier -- a hash taken before this would describe something else.
        dispatchRecord = await authoriseDispatch(dispatchRecord, {
            modelId: modelConfig.id,
            provider: modelConfig.provider,
            maxOutputTokens: requestMaxOutputTokens,
            settings: { ...generationSettings, ...(groundedToolDescription ? {
                groundedAnswer: { searchToolDescription: groundedToolDescription, qwenThinkingBudget: groundedThinkingBudget ?? null },
            } : {}), ...(locationCacheBreakpoint?.historyBreakpoint != null ? {
                locationCacheBreakpoint: { position: "stable_history", messageIndex: locationCacheBreakpoint.historyBreakpoint, ttl: ANTHROPIC_PROMPT_CACHE_TTL },
            } : {}) } as Record<string, unknown>,
            // Named rather than embedded when the artifact tool is present:
            // the tool object carries an `execute` closure and a Zod schema,
            // neither of which survives `JSON.stringify`, and one of which can
            // be cyclic. A turn without it hashes exactly as it always has.
            toolConfig: artifactToolConfig
                ? {
                      ...(webSearchToolConfig ?? {}),
                      // The tools this request actually carries, not the full
                      // catalogue of them. `create_document_batch` is
                      // registered only on a turn with a Word template, so a
                      // constant list here would hash two genuinely different
                      // requests the same -- and the manifest exists to
                      // describe the effective request.
                      applicationTools: Object.keys(artifactToolConfig.tools).sort(),
                  }
                : webSearchToolConfig,
            messages: manifestMessages,
            // No Planner yet, and saying so is more honest than a version
            // number for a stage that did not run.
            plannerVersion: "none",
            adapterVersion: "vercel-ai-sdk-streamText-v1",
        });
        // The provider boundary. Everything above it is ours; everything from
        // here on may legitimately be the provider's fault, and the record this
        // mints is what says so to the failure path below.
        if (req.signal.aborted) {
            throw req.signal.reason ?? new DOMException(
                "request aborted before provider dispatch",
                "AbortError"
            );
        }
        if (continuationSeed && !replanned) {
            let checked: ContinuationTurnSeedResult;
            try {
                checked = await readContinuation();
            } catch (error) {
                // A handoff cannot shed its references. This request has not crossed
                // the provider boundary, so close its prepared dispatch as unused.
                if (hasReviewHandoff && dispatchRecord) {
                    await recordNotDispatched(dispatchRecord, "continuation_source_revoked", "application");
                    dispatchRecord = null;
                }
                throw error;
            }
            if (importedSource && !continuationAutoSourceEnabledFromValue(process.env.CHAT_CONTINUATION_AUTO_SOURCE_ENABLED))
                checked = { seed: null, outcome: "flag_off" };
            if (!checked.seed || checked.seed.prompt.transcriptText !== continuationSeed.transcriptText) {
                if (hasReviewHandoff) {
                    if (dispatchRecord) {
                        await recordNotDispatched(dispatchRecord, "continuation_source_revoked", "application");
                        dispatchRecord = null;
                    }
                    throw new ChatAccessError(409, "REVIEW_HANDOFF_CONTEXT_UNAVAILABLE",
                        "This comparison's references changed. Reopen it from the original Chat.");
                }
                // No answer provider has run. Close this unused plan and rerun the ordinary
                // model/capability/token/price/admission path, without another Router call.
                if (dispatchRecord) {
                    await recordNotDispatched(dispatchRecord, "continuation_source_revoked", "application");
                    dispatchRecord = null;
                }
                if (usageReservation) {
                    await settleChatUsage(usageReservation, { inputTokens: 0, outputTokens: 0, outcome: "failed" });
                    usageReservation = null;
                }
                stopLeaseHeartbeat?.();
                const unusedLease = chatLeaseToReleaseOnUnwind(leaseOwnership);
                if (unusedLease) {
                    await releaseChatAccess(unusedLease.leaseId, { traceId, reason: "continuation_replan" });
                    leaseOwnership = chatLeaseReleased();
                }
                mcpConnector?.cancel();
                mcpConnector = null;
                // A transient DB failure also closes the source path for this request.
                return executeTurn(importedSource ? null : llmPick, importedSource ? "source_revoked" : routerCallOutcome,
                    { seed: null, outcome: checked.outcome }, true);
            }
        }
        if (hasContinuation) recordAutoSelection();
        const initialAttemptAbortController = new AbortController();
        /*
          Evidence that the current provider stream is producing parts.

          Bumped by every SDK stream part of whichever attempt is current --
          reasoning, tool input, step boundaries, text -- and read by the
          keepalive tick below. After the first visible token a keepalive goes
          out only when this moved since the previous tick, so a provider that
          stopped producing parts stops vouching for itself
          (lib/chatStreamKeepalive.ts).
        */
        let providerPartsObserved = 0;
        type ProviderPartObserver = (event: {
            chunk: unknown;
        }) => PromiseLike<void> | void;
        const observeProviderParts =
            (forward: ProviderPartObserver | null): ProviderPartObserver =>
            (event) => {
                providerPartsObserved += 1;
                return forward?.(event);
            };
        // The reasoning relay listens to the same parts as the activity count.
        // `attempt()` is a fresh observer each time, so a displaced attempt's
        // late parts never reach the answer that replaced it.
        const withReasoningRelay = (
            forward: ProviderPartObserver | null
        ): ProviderPartObserver | null => {
            const relayed = reasoningRelay?.attempt();
            if (!relayed) return forward;
            return (event) => {
                relayed(event);
                return forward?.(event);
            };
        };
        const forwardedOnChunk = (config: unknown) => {
            const candidate = (config as { onChunk?: unknown } | null | undefined)
                ?.onChunk;
            return typeof candidate === "function"
                ? (candidate as ProviderPartObserver)
                : null;
        };
        // The last error the active provider stream reported through `onError`.
        // Read only by the in-stream error report: an empty answer settles as
        // the SDK's "no output" error, and this is what caused it.
        let observedStreamError: unknown = null;
        const observeStreamError = (context: { traceId: string; modelId: string }) => {
            const log = logStreamErrorWithoutContent(context);
            return (event: { error: unknown }) => {
                observedStreamError = event.error;
                log(event);
            };
        };
        // A long-context turn's application tool loop (not MCP or Research
        // Preview, which keep their own step budgets) shares the reserved
        // output and input across its calls (lib/chatLongContextToolLoop.ts).
        // Only where this application runs a tool loop (artifacts, its own
        // search): a turn whose only tool is a provider-native search makes
        // one call, and is left exactly as it was (its tool choice included).
        const longContextLoopStep =
            combinedToolConfig &&
            (artifactToolConfig || appManagedSearchTool || projectTools) &&
            !researchPreviewExecution &&
            !mcpConnector &&
            Number.isFinite(toolLoopStepCap) &&
            toolLoopStepCap > 1 &&
            Number.isSafeInteger(modelConfig.contextWindowTokens)
                ? longContextToolLoopStep({
                      maxOutputTokens: requestMaxOutputTokens,
                      inputTokens: budget.inputTokens,
                      // What the first call sends: the reservation-only image
                      // allowance is reserved, never sent.
                      firstPromptTokens: Math.max(
                          0,
                          (budget.contextInputTokens ?? budget.inputTokens) -
                              reservationOnlyInputTokens
                      ),
                      callCap: toolLoopStepCap,
                      contextWindowTokens: modelConfig.contextWindowTokens!,
                  })
                : null;
        /*
          An application-managed search turn ends on an answer. Its last
          allowed step may not call the search again -- the rule the project,
          MCP and long-context loops already apply to theirs -- or a model still
          searching when the step budget ran out ended on `tool-calls` with no
          answer written. Only where nothing else shapes the steps: an artifact
          tool's last-step call stores a file, which is an answer
          (docs/policy/generated-artifacts.md section 8), and the other loops
          carry this rule themselves. A one-step budget is left alone, because
          its only step is the one that could search.
        */
        const appManagedSearchStepCap = Math.min(
            APP_MANAGED_SEARCH_MAX_STEPS,
            toolLoopStepCap
        );
        const appManagedSearchFinalStep =
            appManagedSearchTool &&
            !artifactToolConfig &&
            !projectTools &&
            !mcpConnector &&
            !longContextLoopStep &&
            !researchPreviewExecution &&
            appManagedSearchStepCap > 1
                ? ({ steps }: { steps: readonly unknown[] }) =>
                      steps.length === appManagedSearchStepCap - 1
                          ? { toolChoice: "none" as const }
                          : {}
                : null;
        await recordDispatchStarted(dispatchRecord);
        // Checked again at the call itself, after the last await before it:
        // the continuation read and the dispatch write above both wait, and a
        // browser that left during them must reach the failure path as a
        // cancellation before any provider call, not after `beginProviderCall`
        // has marked the turn as dispatched.
        if (req.signal.aborted) {
            throw req.signal.reason ?? new DOMException(
                "request aborted before provider dispatch",
                "AbortError"
            );
        }
        if (hasContinuation) void recordContinuationSeedOutcome(finalContinuation.outcome);
        latency.provider();
        if (continuation.receipt && continuationSeed) continuation.receipt.status = "unknown";
        const result = await beginProviderCall(
            modelConfig.provider,
            modelConfig.id,
            (record) => {
                providerCall = record;
            },
            () =>
                streamText({
                    model: activeModel,
                    messages: sdkMessages,
                    // The request signal closes the provider promptly when the
                    // client goes away. The attempt-local controller is kept
                    // separately so replacing or timing out one attempt never
                    // aborts a later fallback attempt.
                    abortSignal: AbortSignal.any([
                        researchPreviewRunSignal,
                        initialAttemptAbortController.signal,
                    ]),
                    ...(sdkInstructions ? { instructions: sdkInstructions } : {}),
                    maxOutputTokens: requestMaxOutputTokens,
                    maxRetries:
                        isResearchPreview || modelConfig.provider === "zhipu"
                            ? 0
                            : undefined,
                    headers:
                        modelConfig.provider === "perplexity"
                            ? perplexityUsageHeaders(traceId)
                            : undefined,
                    ...generationSettings,
                    ...(researchPreviewExecution
                        ? {
                              tools: researchPreviewExecution.tools,
                              stopWhen: researchPreviewExecution.stopWhen,
                              prepareStep: researchPreviewExecution.prepareStep,
                          }
                        : combinedToolConfig ?? {}),
                    ...searchObservation?.sdk,
                    ...(longContextLoopStep
                        ? {
                              // One output budget across the loop, and an
                              // answer due on the last reserved call.
                              prepareStep: (options: {
                                  stepNumber: number;
                                  steps: Array<StepResult<ToolSet>>;
                                  messages: ModelMessage[];
                              }) => ({
                                  ...(lookupStep?.(options) ?? {}),
                                  ...longContextLoopStep.prepareStep(options),
                              }),
                              // And no call once the reserved output is spent.
                              stopWhen: [
                                  ...[combinedToolConfig?.stopWhen ?? []].flat(),
                                  longContextLoopStep.outputSpent,
                              ],
                          }
                        : appManagedSearchFinalStep
                          ? {
                                prepareStep: (options: {
                                    stepNumber: number;
                                    steps: Array<StepResult<ToolSet>>;
                                    messages: ModelMessage[];
                                }) => ({
                                    ...(lookupStep?.(options) ?? {}),
                                    ...appManagedSearchFinalStep(options),
                                }),
                            }
                          : lookupStep
                            ? { prepareStep: lookupStep }
                            : {}),
                    ...(mcpConnector ? {
                        maxRetries: 0,
                        stopWhen: stepCountIs(MCP_CHAT_MAX_STEPS),
                        prepareStep: mcpConnector.prepareStep,
                    } : {}),
                    // A flat-budget project turn: every call is measured
                    // against the reservation the tool passes were priced on.
                    ...(projectTools && !mcpConnector && !longContextLoopStep ? {
                        maxRetries: 0,
                        prepareStep: (options: {
                            stepNumber: number;
                            steps: Array<StepResult<ToolSet>>;
                            messages: ModelMessage[];
                        }) => ({
                            ...(lookupStep?.(options) ?? {}),
                            ...projectTools!.prepareStep(options),
                        }),
                    } : {}),
                    // After every spread, so it wraps the artifact tool's own
                    // observer (the only other `onChunk` a turn can carry)
                    // rather than replacing it.
                    onChunk: observeProviderParts(
                        researchPreviewExecution
                            ? null
                            : withReasoningRelay(forwardedOnChunk(combinedToolConfig))
                    ),
                    onError: observeStreamError({
                        traceId,
                        modelId: modelConfig.id,
                    }),
                })
        );
        // The fallback drill's deliberate failure, if this request asked for
        // one and may have one (lib/routingFaultInjection.ts: not production,
        // a configured secret, and this request's own header). Off in every
        // other case, and decided once so a retry cannot re-roll it.
        const faultInjection = decideFaultInjection(
            req.headers.get(FAULT_INJECTION_HEADER)
        );
        const injectedFault = faultInjection.inject ? faultInjection.fault : null;
        if (injectedFault) {
            // Loud, and before anything fails: a drill must never be mistaken
            // for an outage in the logs it is about to produce.
            console.warn(JSON.stringify({
                event: "chat_fault_injection_armed",
                traceId,
                conversationId,
                fault: injectedFault,
                environment: resolveDeploymentEnvironment(),
                timestamp: new Date().toISOString(),
            }));
        }
        // The provider call has been made. Recorded after the fact on purpose:
        // the CHECK behind this refuses a dispatch with no finalized manifest,
        // so the order here is the order the constraint enforces.
        await recordDispatched(dispatchRecord);

        // Per-attempt execution state (lib/chatAttemptExecution.ts).
        //
        // Everything below that means "the model that answered" reads from
        // here rather than from the enclosing scope, and the reason is not
        // tidiness. The stream used to log, record health for, and persist the
        // assistant message under `requestedModelId` -- the model the *user
        // asked for*. On a manual turn those are the same id and nothing was
        // wrong. On a routed turn they are different models: provider health
        // was credited to a model that never ran, and MessageProviderContext
        // paired the requested model's id with the effective model's provider,
        // which is the exact record the provider-context restore is keyed on.
        // Auto routes nobody yet, so it was latent -- and a fallback would
        // have made it two models wrong instead of one.
        const dispatched = {
            attemptIndex: 0,
            // Carried by the execution that produced the saved answer, not by preflight.
            continuationSource: finalContinuation.seed ?? finalContinuation.sourceEvidence,
            modelId: modelConfig.id,
            provider: modelConfig.provider,
            reasoning: modelConfig.reasoning,
            usageClass: modelConfig.usageClass as AiModel["usageClass"],
            abortController: initialAttemptAbortController,
            stream: result,
            reader: faultedReader(
                (researchPreviewExecution
                    ? researchPreviewExecution.finalTextStream(
                          result.textStream,
                          result.usage,
                          result.steps
                      )
                    : result.textStream
                ).getReader(),
                injectedFault,
                0
            ),
            // Perplexity buffers response bodies under this key and consuming
            // the capture releases it, so it is per attempt rather than per
            // trace. The primary keeps the bare trace id, which is what the
            // request headers already carried.
            usageCaptureKey: traceId,
            // What this attempt is priced at. Carried per attempt because a
            // fallback runs on another model at another provider's rates, and
            // settling it against the reservation's single snapshot is the
            // thing lib/chatMultiAttemptSettlement.ts exists to prevent.
            price: {
                provider: modelConfig.provider,
                modelId: modelConfig.id,
                inputUsdPerMillionTokens: budget.inputUsdPerMillionTokens,
                outputUsdPerMillionTokens: budget.outputUsdPerMillionTokens,
                cachedInputPriceMultiplier: budget.cachedInputPriceMultiplier,
                // Per attempt for the same reason as everything above it: a
                // fallback caches on its own model at its own write rate, and
                // its writes must not be priced at the primary's.
                cacheWriteUsdPerMillionTokens:
                    budget.cacheWriteUsdPerMillionTokens,
                promptCacheTtl:
                    budget.promptCacheWriteReservedPremiumMicroUsd > 0
                        ? ANTHROPIC_PROMPT_CACHE_TTL
                        : null,
                pricingVersion: budget.pricingVersion ?? null,
                providerCallPasses: budget.providerCallPasses ?? null,
                longContextThresholdTokens: budget.longContextThresholdTokens,
                costSource: budget.costSource ?? null,
            } satisfies AttemptPriceSnapshot,
        };
        durableCheckpointWriter?.setAttribution(
            dispatched.modelId,
            dispatched.provider
        );
        /**
         * Attempts that have already ended, oldest first.
         *
         * Empty for the whole of today's traffic, and `settleSafely` passes
         * nothing to `settleChatUsage` while it stays empty -- so a turn that
         * dispatched once settles exactly as it always has. A swap pushes the
         * attempt it is replacing, and settlement appends the one that ended.
         */
        const endedAttempts: AttemptUsage[] = [];
        let rerouteCount = 0;
        let displacedModelId: string | null = null;
        /**
         * What §7 may try instead, best first.
         *
         * The Router's own eligible set with the chosen model removed, so a
         * candidate here has passed exactly the filters the primary passed.
         * Empty on a manual turn, which the scope gate refuses on its own
         * grounds before this is ever read.
         */
        // A revoked-source rebuild already used the second permitted build.
        const fallbackCandidates = !replanned && !guestAutoRun && autoSelection.routed
            ? autoSelection.fallbackCandidateModelIds
            : [];
        /**
         * The provider hold this turn took, and the periods it was taken in.
         *
         * Read from the reservation rather than recomputed, because a second
         * hold has to go into the same day and month the first one did. A turn
         * that reserved no cost holds nothing and names no periods, so a
         * fallback across providers is refused rather than guessing them.
         */
        const providerHoldEntries = (usageReservation?.entries ?? []).filter(
            (entry) => entry.key === `provider:${modelConfig.provider}`
        );
        const providerHoldDay = providerHoldEntries.find(
            (entry) => entry.period === "provider-cost-day"
        );
        const providerHoldMonth = providerHoldEntries.find(
            (entry) => entry.period === "provider-cost-month"
        );
        /**
         * Why no fallback happened, when it was a decision rather than the
         * feature being off.
         *
         * `flag_off` is deliberately silent: with the flag off it is the
         * answer for every failed turn, and a line per failure saying a
         * disabled feature stayed disabled is noise that would bury the ones
         * that mean something.
         */
        const reportFallbackRefusal = (reason: FallbackScopeRefusal | string) => {
            if (reason === "flag_off") return;
            console.info(JSON.stringify({
                event: "chat_auto_fallback_refused",
                traceId,
                conversationId,
                modelId: dispatched.modelId,
                attemptIndex: dispatched.attemptIndex,
                reason,
                timestamp: new Date().toISOString(),
            }));
        };
        // The stream owns the slot from here, but it cannot release anything
        // until it is pulled, and it is only pulled once the Response below is
        // returned. Until then the failure path is still the owner of record.
        const activeLeaseId = accessGrant.leaseId;
        leaseOwnership = chatLeaseTakenByStream(leaseOwnership);
        const citations = citationUrls.length ? createGroundedCitationStream(citationUrls) : null;
        let generatedText = "";
        let released = false;
        let sourceCancelled = false;
        let usageSettlement: Promise<void> | null = null;
        let turnCancellation: Promise<void> | null = null;
        let completionCommitted = false;
        /**
         * Set by the completion branch when it is about to write the
         * assistant Message. The Message transaction then performs the
         * attempt's terminal CAS itself (and its failure path terminalizes
         * the attempt as failed), so `settleSafely` must not terminalize the
         * attempt first for a non-`completed` settlement.
         */
        let attemptTerminalWithMessage = false;
        /**
         * The provider's text stream reported done. From here every failure
         * is the completion handling's -- checkpoint, settlement, Message
         * write -- and the catch below classifies it as such.
         */
        let providerStreamFinished = false;
        /**
         * The durable Message write failed and whether it committed is still
         * unknown. The stream then ends without a signed failure trailer, so
         * the browser reads the attempt row -- the one record that will say
         * `completed` or `failed` -- instead of being told it failed.
         */
        let messagePersistOutcomeUnknown = false;
        let streamState: "open" | "closed" | "cancelled" = "open";
        let detachRequestAbortListener: () => void = () => {};
        let fallbackTransition: Promise<void> | null = null;
        let pendingFallbackAbortController: AbortController | null = null;
        /**
         * Whether a token the user can see has reached the response stream.
         *
         * The out-of-band chunks do not count -- a routing-retry marker and a
         * keepalive are both stripped before anything is rendered, so a turn
         * that has sent only those has still shown the user nothing.
         */
        let visibleTokenEmitted = false;
        /**
         * CHAT-LATENCY-01. When the first of those visible chunks was handed
         * to the response stream -- a server moment, not the user's render.
         * Set once, by the same line that sets `visibleTokenEmitted`.
         */
        let firstVisibleTokenAt: Date | null = null;
        /**
         * When the latest visible chunk was handed to the response stream.
         * The keepalive tick skips an interval in which text went out: the
         * wire was not silent, so there is nothing to keep alive.
         */
        let lastVisibleWriteAt = 0;
        /**
         * Cancels the keepalive writer and the first-token deadline below.
         *
         * Declared here, assigned once the stream helpers exist, for the same
         * reason `stopLeaseHeartbeat` is: `release()` is defined before them
         * and has to be able to stop them.
         */
        let stopFirstTokenWatch: () => void = () => {};
        // Perplexity's response body is captured once and answers two
        // questions -- what this turn cost, and which sources the answer's
        // "[n]" markers point at. Consuming the capture releases it, so both
        // readers share this one memoized take rather than racing for it.
        let perplexityCapture: Promise<PerplexityResponseCapture | null> | null =
            null;
        const takePerplexityCapture = () => {
            if (dispatched.provider !== "perplexity") return Promise.resolve(null);
            perplexityCapture ??= consumePerplexityResponseCapture(
                dispatched.usageCaptureKey
            );
            return perplexityCapture;
        };
        const estimatedGeneratedOutputTokens = () => {
            const providerBytes = Buffer.byteLength(generatedText, "utf8") +
                (dispatched.attemptIndex === 0 ? citations?.providerByteAdjustment ?? 0 : 0);
            return Math.ceil(providerBytes / 4);
        };
        // Used only by settleSafely("cancelled") call sites that fire before
        // the stream's tool-result content ever resolves (mid-stream abort,
        // client disconnect, transport error) -- a search cannot have been
        // confirmed executed at that point, so treat any reserved surcharge
        // as unearned and let the cancelled-outcome proration exclude it.
        //
        // That is the *user's* ledger and it stays. The provider's ledger is a
        // different question with a different answer: a native search runs
        // before the model writes a word, so by the time a client disconnects
        // mid-answer the provider has already run and billed for it. Nobody
        // counted the queries, which is what `searchQueriesObserved: false`
        // says -- settlement records the frozen authorization as an upper
        // bound rather than pretending the count is zero.
        const earlyCancelSearchFields = {
            ...(isResearchPreview
                ? {
                      inputTokens: budget.inputTokens,
                      outputTokens: budget.reservedOutputTokens,
                      usageFromProvider: false,
                  }
                : {}),
            searchSurchargeCredits: getWebSearchSurchargeCredits(
                webSearchMode ?? "off",
                webSearchCapability,
                searchBackendReadiness
            ),
            searchExecuted: false,
            searchQueriesObserved: false,
            // What the counter saw before the turn ended, which for an
            // application-managed search is not a guess: the requests were made
            // by this process and counted here. `searchQueriesObserved: false`
            // still applies -- settlement takes the authorized ceiling rather
            // than this figure -- and this is carried so the ledger row can say
            // what actually ran beside what was authorized.
            searchBackendRequestCount:
                appManagedSearchTool?.session.snapshot()
                    .succeededRequestCount ?? 0,
        };
        const settleSafely = (
            outcome: "completed" | "cancelled" | "failed" | "empty",
            usage?: {
                inputTokens?: number;
                cachedInputTokens?: number;
                cacheWriteInputTokens?: number;
                outputTokens?: number;
                reasoningTokens?: number;
                usageFromProvider?: boolean;
                providerCalls?: ProviderCallUsage[];
                searchSurchargeCredits?: number;
                searchExecuted?: boolean;
                // The provider's half of a native search, and whether anybody
                // was still there to count it.
                //
                // These two were absent for as long as this function has
                // existed. `searchSettlementFields` has always carried them and
                // has always been spread into this parameter -- and TypeScript
                // does not excess-property-check a spread, so both were dropped
                // here in silence and every completed search settled as zero
                // queries. The settlement arithmetic that prices them was
                // right; it was simply never handed anything to price.
                searchCostMicroUsd?: number;
                searchQueryCount?: number;
                searchQueriesObserved?: boolean;
            },
            /**
             * What the attempt record should say, when the generic mapping
             * below would say something untrue.
             *
             * There is exactly one caller: the first-token deadline. A turn
             * the provider never wrote a token for is not
             * `failed_post_token`, and filing it under the same errorClass as
             * a stream that broke mid-answer would mix a liveness decision
             * this app made into the provider's own failure counts.
             */
            instrumentation?: {
                outcome?: RoutingAttemptOutcome;
                failureLayer?: RoutingFailureLayer;
                errorClass?: RoutingAttemptErrorClass | null;
            }
        ) => {
            // Before the reservation guard: a turn without a reservation still
            // ended, and its timing is still a fact worth one line.
            if (!turnTimingLogged) {
                turnTimingLogged = true;
                latency.finish(outcome, dispatched.modelId, dispatched.provider);
                logChatTurnTiming({
                    search: searchObservation?.summary(outcome === "completed" && dispatched.attemptIndex === 0 ? generatedText : null),
                    presearchPreparationArm,
                    traceId,
                    modelId: dispatched.modelId,
                    provider: dispatched.provider,
                    mode: latency.dimensions.mode,
                    outcome,
                    finishReason: turnFinishReason,
                    requestReceivedAt,
                    firstVisibleChunkAt: firstVisibleTokenAt?.getTime() ?? null,
                    endedAt: Date.now(),
                });
            }
            if (usageSettlement) return usageSettlement;
            const reservation = usageReservation;
            if (!reservation) return Promise.resolve();
            usageSettlement = (async () => {
                try {
                    if (
                        durableAttempt &&
                        outcome !== "completed" &&
                        !attemptTerminalWithMessage
                    ) {
                        try {
                            const checkpoint = durableCheckpointWriter
                                ? await durableCheckpointWriter.flush(generatedText)
                                : {
                                      revision: durableAttempt.revision,
                                      partialContent: durableAttempt.partialContent,
                                  };
                            await terminalChatResponseAttempt({
                                userId: durableAttempt.userId,
                                assistantMessageId: durableAttempt.assistantMessageId,
                                ownerId: durableAttempt.ownerId,
                                expectedRevision: checkpoint.revision,
                                status:
                                    outcome === "cancelled" ? "cancelled" : "failed",
                                finalContent: checkpoint.partialContent,
                                actualModelId: dispatched.modelId,
                                provider: dispatched.provider,
                                finishReason:
                                    outcome === "cancelled" ? "cancelled" : "error",
                                // A provider that never produced a token --
                                // the first-token deadline, or a stream that
                                // failed before its first chunk -- did not
                                // interrupt anything. The attempt says so with
                                // a code the row's CHECK already allows.
                                failureCode:
                                    outcome === "cancelled"
                                        ? null
                                        : outcome === "empty"
                                          ? "internal_error"
                                          : instrumentation?.outcome === "failed_pre_token" &&
                                              instrumentation.failureLayer === "provider"
                                            ? "provider_unavailable"
                                            : "stream_interrupted",
                            });
                            durableAttempt = null;
                            durableCheckpointWriter = null;
                        } catch (attemptError) {
                            // Attempt durability and financial settlement are
                            // independent obligations. A failed checkpoint or
                            // terminal CAS is reconciled by the lease expiry;
                            // it must never skip charging/refunding the provider
                            // request which already ran.
                            logRequestError(
                                "chat_durable_attempt_terminal_failed",
                                traceId,
                                attemptError,
                                dispatched.modelId
                            );
                        }
                    }
                    const providerUsageSnapshot =
                        (await takePerplexityCapture())?.usage ?? null;
                    // Without provider usage (a cancel, a lost total) a
                    // multi-call loop is settled on the input it already sent
                    // -- its finished calls and the one in flight -- not on
                    // every call the reservation held.
                    // A long-context app loop rebuilds that input call by call,
                    // cache split included, so its cache writes and each
                    // call's tier are priced as on a completed turn.
                    const loopUsage =
                        usage?.inputTokens === undefined &&
                        dispatched.attemptIndex === 0 &&
                        longContextLoopStep &&
                        longContextLoopStep.sentInputTokens() > 0
                            ? longContextLoopStep.settlementUsage(
                                  usage?.outputTokens ?? estimatedGeneratedOutputTokens()
                              )
                            : null;
                    const sentMcpInput =
                        !loopUsage && dispatched.attemptIndex === 0
                            ? (mcpConnector?.observedInputTokens() ?? projectTools?.observedInputTokens() ?? 0)
                            : 0;
                    const loopFits =
                        loopUsage !== null && loopUsage.inputTokens <= reservation.inputTokens;
                    const settledInputTokens =
                        usage?.inputTokens ??
                        (loopUsage
                            ? Math.min(loopUsage.inputTokens, reservation.inputTokens)
                            : sentMcpInput > 0
                              ? Math.min(sentMcpInput, reservation.inputTokens)
                              : reservation.inputTokens);
                    const settledOutputTokens =
                        usage?.outputTokens ??
                        loopUsage?.outputTokens ??
                        estimatedGeneratedOutputTokens();
                    const settledCachedInputTokens =
                        usage?.cachedInputTokens ??
                        (loopFits ? loopUsage!.cachedInputTokens : undefined);
                    const settledCacheWriteInputTokens =
                        usage?.cacheWriteInputTokens ??
                        (loopFits ? loopUsage!.cacheWriteInputTokens : undefined);
                    const settledProviderCalls =
                        usage?.providerCalls ?? (loopFits ? loopUsage!.providerCalls : undefined);
                    await settleChatUsage(reservation, {
                        inputTokens: settledInputTokens,
                        cachedInputTokens: settledCachedInputTokens,
                        cacheWriteInputTokens: settledCacheWriteInputTokens,
                        outputTokens: settledOutputTokens,
                        reasoningTokens: usage?.reasoningTokens,
                        // Absent provider usage metadata, the output figure
                        // above is the documented fallback estimate rather
                        // than a measured value -- recorded as such.
                        usageFromProvider: usage?.usageFromProvider === true,
                        providerCalls: settledProviderCalls,
                        outcome,
                        searchSurchargeCredits: usage?.searchSurchargeCredits,
                        searchExecuted: usage?.searchExecuted,
                        searchCostMicroUsd: usage?.searchCostMicroUsd,
                        searchQueryCount: usage?.searchQueryCount,
                        searchQueriesObserved: usage?.searchQueriesObserved,
                    }, {
                        providerUsageSnapshot,
                        // Only when this turn actually dispatched more than
                        // once. Empty leaves settleChatUsage on the path every
                        // turn has always taken, which is the point: a turn
                        // that ran one model settles as one model.
                        attempts: endedAttempts.length
                            ? [
                                  ...endedAttempts,
                                  {
                                      attemptIndex: dispatched.attemptIndex,
                                      price: dispatched.price,
                                      inputTokens: settledInputTokens,
                                      providerCalls: settledProviderCalls,
                                      cachedInputTokens:
                                          settledCachedInputTokens ?? 0,
                                      cacheWriteInputTokens:
                                          settledCacheWriteInputTokens ?? 0,
                                      outputTokens: settledOutputTokens,
                                      reasoningTokens: usage?.reasoningTokens,
                                      usageFromProvider:
                                          usage?.usageFromProvider === true,
                                      outcome,
                                      // The turn's search belongs to the
                                      // attempt that ran it, and a searching
                                      // turn never falls back (autoFallbackGate
                                      // excludes it), so the attempt being
                                      // built here is that one. Passing
                                      // `undefined` unconditionally dropped the
                                      // cost a second time on the multi-attempt
                                      // path.
                                      searchCostMicroUsd:
                                          usage?.searchCostMicroUsd,
                                      searchQueryCount: usage?.searchQueryCount,
                                      providerReportedCostMicroUsd:
                                          providerUsageSnapshot?.totalCostMicroUsd ??
                                          null,
                                  } satisfies AttemptUsage,
                              ]
                            : undefined,
                    });
                    usageReservation = null;
                    // One funnel for every terminal outcome, so cancellation,
                    // stream failure and completion all reach the attempt
                    // record by the same path the settlement takes. Hooking
                    // each call site instead would mean the outcomes that are
                    // hardest to reproduce are the ones most likely to be
                    // missed.
                    await completeInstrumentedDispatch(dispatchRecord, {
                        outcome:
                            instrumentation?.outcome ??
                            routingOutcomeForSettlement(outcome),
                        failureLayer:
                            instrumentation?.failureLayer ??
                            routingFailureLayerForSettlement(outcome),
                        actualInputTokens:
                            usage?.inputTokens ?? reservation.inputTokens,
                        actualOutputTokens:
                            usage?.outputTokens ?? estimatedGeneratedOutputTokens(),
                        errorClass:
                            instrumentation?.errorClass !== undefined
                                ? instrumentation.errorClass
                                : outcome === "empty"
                                  ? "empty_response"
                                  : null,
                        settlementOutcome: outcome,
                        // CHAT-LATENCY-01. The columns existed and no caller
                        // filled them, so every run's first-token time read
                        // as unknown. The run's `firstTokenMs` is derived from
                        // this in lib/routingDispatchInstrumentation.ts.
                        firstVisibleTokenAt,
                    });
                    // Auto's memory of this conversation, written only for a
                    // turn it actually routed and only when that turn
                    // produced an answer. A streak advanced by a cancelled or
                    // failed turn would let hysteresis be decided by turns
                    // that never reached the user.
                    // §8, and only once the answer exists. A recovery
                    // candidate stored for a retry that then failed would send
                    // the next turn back to a model that never worked.
                    if (outcome === "completed") {
                        await recordFallbackRecovery(
                            dispatchRecord,
                            recoveryAfterFallback({
                                succeededModelId: dispatched.modelId,
                                displacedModelId,
                                failureLayer: "provider",
                            })
                        );
                    }
                    if (
                        !guestAutoRun &&
                        autoSelection.routed &&
                        outcome === "completed" &&
                        conversationId
                    ) {
                        try {
                            await prisma.conversation.updateMany({
                                // `updateMany` with the mode in the filter, so
                                // a conversation switched back to manual
                                // mid-stream is not given sticky state the
                                // CHECK forbids it to hold.
                                where: {
                                    id: conversationId,
                                    selectionMode: "auto",
                                },
                                // The model the next turn remembers. A fallback remembers
                                // the model that answered. A session-hash dispatch
                                // remembers the deterministic selection, so turning
                                // exploration off returns to it without rewriting
                                // a past row.
                                data: stickyStateAfterRoutedTurn(
                                    displacedModelId
                                        ? dispatched.modelId
                                        : (autoSelection.stickyMemoryModelId ??
                                            dispatched.modelId),
                                    // A fallback is not evidence about a
                                    // challenger, so the hysteresis streak
                                    // starts again rather than carrying a
                                    // count that was about another comparison.
                                    displacedModelId
                                        ? 0
                                        : autoSelection.sticky.turnsFavouringChallenger
                                ),
                            });
                        } catch (error) {
                            logRequestError(
                                "chat_auto_sticky_persist_failed",
                                traceId,
                                error,
                                dispatched.modelId
                            );
                        }
                    }
                } catch (error) {
                    if (
                        guestAutoRun?.converted &&
                        !guestAutoRun.unknownMarked &&
                        usageReservation
                    ) {
                        await retainGuestAutoUnknown(
                            guestAutoRun,
                            "settlement"
                        );
                        // The exact reservation remains held. A later unwind
                        // must not convert settlement uncertainty into a
                        // refund merely because no local usage snapshot won.
                        usageReservation = null;
                    }
                    logRequestError(
                        "chat_usage_settlement_failed",
                        traceId,
                        error,
                        dispatched.modelId
                    );
                }
            })();
            return usageSettlement;
        };
        // A healthy long response keeps its own slot alive instead of relying
        // on a TTL big enough for the worst case. Production saw a stream still
        // writing at 125s under a flat 120s lease -- with a renewal, a legit
        // ten-minute answer is as safe as a ten-second one, and a process that
        // dies stops renewing so its slot frees within one TTL. The credit
        // reservation is renewed with it while it is still open, so a turn
        // running past the reservation's own TTL is not refunded as abandoned
        // by the expiry sweep (lib/chatSecurity.ts heartbeatChatAccess).
        let heartbeat: ReturnType<typeof setInterval> | null = setInterval(
            () => {
                void heartbeatChatAccess(
                    activeLeaseId,
                    usageReservation?.reservationId ?? null
                ).then((alive) => {
                    if (alive || !heartbeat) return;
                    clearInterval(heartbeat);
                    heartbeat = null;
                }).catch((error) => {
                    logRequestError(
                        "chat_lease_heartbeat_failed",
                        traceId,
                        error,
                        dispatched.modelId
                    );
                });
            },
            chatHeartbeatIntervalMs()
        );
        // Node keeps the process alive for pending timers; this one must never
        // be the reason a worker stays up after its request is done.
        heartbeat.unref?.();
        const stopHeartbeat = () => {
            if (!heartbeat) return;
            clearInterval(heartbeat);
            heartbeat = null;
        };
        stopLeaseHeartbeat = stopHeartbeat;
        const release = async () => {
            if (released) return;
            released = true;
            detachRequestAbortListener();
            stopHeartbeat();
            // Belt and braces: every terminal path already stops these, and
            // every terminal path also funnels through here. A keepalive
            // interval that outlived its request would write into a closed
            // controller forever.
            stopFirstTokenWatch();
            await releaseChatAccess(activeLeaseId, {
                traceId,
                reason: streamState === "cancelled" ? "stream_cancelled" : "stream_finished",
                subjectScope: access.kind,
            });
        };
        /*
          Set only by a message transaction that committed.

          Every terminal path funnels through `releaseSafely`, so this one
          boolean decides whether the objects this turn wrote are kept or
          reclaimed -- and it defaults to "reclaim". A cancelled stream, a
          provider failure, a client that disconnected, a swap to another
          model and a message write that threw all reach the release without
          ever setting it, and all of them leave storage clean.
        */
        let artifactsPersisted = false;
        const releaseSafely = async () => {
            try {
                await release();
            } catch (error) {
                logRequestError(
                    "chat_access_release_failed",
                    traceId,
                    error,
                    dispatched.modelId
                );
            }
            if (artifactCollector && !artifactsPersisted) {
                // Idempotent: `discard` empties its own list, so the several
                // paths that release twice cannot double-delete or throw.
                await artifactCollector.discard();
            }
        };
        const cancelSourceSafely = async (reason?: unknown) => {
            mcpConnector?.cancel();
            // AI SDK text streams are tee branches. Cancelling the reader only
            // cancels that branch; the provider receives cancellation through
            // the signal passed to streamText. Abort it first, then release the
            // branch, so no provider work remains behind a settled turn.
            dispatched.abortController.abort(reason);
            if (sourceCancelled) return;
            sourceCancelled = true;
            try {
                await dispatched.reader.cancel(reason);
            } catch (error) {
                if (!isClosedStreamControllerError(error)) {
                    logRequestError(
                        "ai_source_stream_cancel_failed",
                        traceId,
                        error,
                        dispatched.modelId
                    );
                }
            }
        };
        const cancelTurnSafely = (reason?: unknown) => {
            // This state transition and watchdog stop are deliberately
            // synchronous. A request abort must close the completion path
            // before an in-flight provider read can resolve and persist an
            // assistant Message.
            if (completionCommitted || streamState === "closed") {
                return Promise.resolve();
            }
            streamState = "cancelled";
            stopFirstTokenWatch();
            // Provider abort must not wait for the fallback bookkeeping below.
            // During that transition `dispatched` still names the primary, so
            // abort both the active attempt and the candidate that may already
            // have crossed streamText's provider boundary.
            dispatched.abortController.abort(reason);
            pendingFallbackAbortController?.abort(reason);
            turnCancellation ??= (async () => {
                // Once a fallback provider exists, the primary close and the
                // active-attempt swap are one ownership transition. Let it
                // finish before reader cancellation and settlement choose the
                // attempt they terminalize. The controllers above have already
                // stopped provider work, so this wait delays no provider abort.
                const transition = fallbackTransition;
                if (transition) await transition;
                await cancelSourceSafely(reason);
                await settleSafely("cancelled", earlyCancelSearchFields);
                await releaseSafely();
            })();
            return turnCancellation;
        };
        const finishCancellationBeforeCompletion = async () => {
            if (streamState === "open") return false;
            if (streamState === "cancelled") {
                await cancelTurnSafely(
                    req.signal.reason ?? "response cancelled during completion"
                );
            }
            return true;
        };
        const enqueueSafely = (
            controller: ReadableStreamDefaultController<string>,
            value: string
        ) => {
            if (streamState !== "open") return false;
            try {
                controller.enqueue(value);
                return true;
            } catch (error) {
                streamState = "cancelled";
                if (!isClosedStreamControllerError(error)) {
                    logRequestError(
                        "chat_response_stream_enqueue_failed",
                        traceId,
                        error,
                        dispatched.modelId
                    );
                }
                return false;
            }
        };
        /*
          The error report for a turn the server judged failed after its 200
          stream had started (docs/policy/trace-feedback-automation.md §3.3).

          The JSON error builders put this grant in a response header. Here the
          headers left with the first byte, so the token rides in the stream
          trailer instead. Called only from the two settlement branches that
          decide the turn failed -- never for an answer that completed, and
          never for a turn the user stopped, which leave through
          `cancelTurnSafely` and reach neither.
        */
        const issueStreamErrorReport = (
            root: "AI_EMPTY_RESPONSE" | "AI_STREAM_FAILED",
            diagnosticCode: string,
            error: unknown,
            localLayer: "storage" | "application" | null = null
        ) => {
            const grantInput = streamFailureGrantInput({
                traceId,
                root,
                diagnosticCode,
                provider: dispatched.provider,
                modelId: dispatched.modelId,
                error,
                observedStreamError,
                localLayer,
            });
            const grant = issueChatErrorReportGrant(grantInput);
            return grant.errorReportToken
                ? { token: grant.errorReportToken, code: grantInput.errorCode }
                : null;
        };
        /*
          A stream failure waiting to be raised on the next pull.

          `controller.error()` discards whatever is still queued, so a trailer
          enqueued in the same turn as the error would never be read. The
          failure branch enqueues the trailer and returns; the stream asks for
          more only once that chunk has been taken, and that pull raises the
          error the client was always going to get.
        */
        let pendingStreamError: { error: unknown } | null = null;
        const closeSafely = (
            controller: ReadableStreamDefaultController<string>
        ) => {
            if (streamState !== "open") return false;
            try {
                controller.close();
                streamState = "closed";
                return true;
            } catch (error) {
                streamState = "cancelled";
                if (!isClosedStreamControllerError(error)) {
                    logRequestError(
                        "chat_response_stream_close_failed",
                        traceId,
                        error,
                        dispatched.modelId
                    );
                }
                return false;
            }
        };
        const errorSafely = (
            controller: ReadableStreamDefaultController<string>,
            error: unknown
        ) => {
            if (streamState !== "open") return false;
            try {
                controller.error(error);
                streamState = "cancelled";
                return true;
            } catch (streamError) {
                streamState = "cancelled";
                if (!isClosedStreamControllerError(streamError)) {
                    logRequestError(
                        "chat_response_stream_error_failed",
                        traceId,
                        streamError,
                        dispatched.modelId
                    );
                }
                return false;
            }
        };
        /*
          Keeping the connection alive while the provider works, and giving
          up on it when it never starts.

          lib/chatStreamKeepalive.ts carries the whole rationale. In short:
          this deployment sits behind an edge proxy whose read timeout is far
          shorter than a legitimate high-reasoning first token, so a stream
          that writes nothing for minutes is closed by the edge rather than by
          anyone who can explain it. A NUL-led control chunk every twenty
          seconds keeps the connection legible, and the client strips it before
          anything is rendered. Both that interval and the deadline below are
          read per request from lib/chatStreamKeepalivePlan.ts, so an operator
          can lower either without a deploy.

          The keepalive covers whichever attempt is current -- the primary and
          the automatic fallback of `docs/policy/tomverse-chat-routing.md §7` alike. Before the first visible token it is
          written on the timer, which is precisely the window a fallback is
          allowed to happen in, and the deadline below bounds it: absolute from
          the first pull and not restarted by a swap, because a turn that has
          shown the user nothing for nine minutes is over regardless of how
          many models were tried inside it.

          After the first visible token there is no deadline of the server's
          own, so the timer alone may not vouch for the provider: a tick writes
          only when the provider stream delivered a part since the previous
          tick and no visible text went out in that interval. A provider that
          goes quiet produces no keepalives, and the client's silence watchdog
          ends the turn exactly as it always did.
        */
        const firstTokenWatchStartedAt = Date.now();
        let keepaliveWriter: ReturnType<typeof setInterval> | null = null;
        let firstTokenDeadline: ReturnType<typeof setTimeout> | null = null;
        let firstTokenWatchStarted = false;
        let providerPartsAtLastTick = 0;
        const clearFirstTokenDeadline = () => {
            if (firstTokenDeadline) {
                clearTimeout(firstTokenDeadline);
                firstTokenDeadline = null;
            }
        };
        stopFirstTokenWatch = () => {
            // Every ending that stops the watch ends the reasoning relay with
            // it, so no timer outlives the response stream.
            reasoningRelay?.dispose();
            if (keepaliveWriter) {
                clearInterval(keepaliveWriter);
                keepaliveWriter = null;
            }
            clearFirstTokenDeadline();
        };
        /**
         * Ends a turn whose provider never produced a visible token.
         *
         * Order matters. The stall notice and the close go out first, so the
         * browser is told what happened rather than left to infer it from a
         * stream that ended empty -- which is a different thing (the provider
         * finished and said nothing) with its own copy and its own counters.
         * Closing also flips `streamState` away from "open", which is what
         * makes the in-flight `reader.read()` below return through the
         * already-settled guard instead of running the completion branch.
         */
        const endOnFirstTokenDeadline = async (
            controller: ReadableStreamDefaultController<string>
        ) => {
            stopFirstTokenWatch();
            const elapsedMs = Date.now() - firstTokenWatchStartedAt;
            // Diagnostics only, and deliberately only these fields: no
            // prompt, no attachment name, no document text.
            console.warn(
                JSON.stringify({
                    event: "chat_stream_first_token_timeout",
                    traceId,
                    modelId: dispatched.modelId,
                    provider: dispatched.provider,
                    abortCause: "first_response_timeout",
                    phase: "first_response",
                    mode: latency.dimensions.mode,
                    usageClass: dispatched.usageClass,
                    elapsedMs,
                    timestamp: new Date().toISOString(),
                })
            );
            enqueueSafely(
                controller,
                buildStreamKeepaliveChunk({
                    state: "stalled",
                    elapsedMs,
                    code: "CHAT_FIRST_RESPONSE_TIMEOUT",
                })
            );
            closeSafely(controller);
            await cancelSourceSafely(
                "first token deadline exceeded"
            );
            await settleSafely(
                "failed",
                { searchQueriesObserved: false },
                {
                    outcome: "failed_pre_token",
                    failureLayer: "provider",
                    errorClass: "first_token_deadline_exceeded",
                }
            );
            // Releases the concurrency lease and, because no message
            // transaction ever committed, discards whatever the artifact
            // collector had put in storage.
            await releaseSafely();
        };
        const startFirstTokenWatch = (
            controller: ReadableStreamDefaultController<string>
        ) => {
            // Once per turn. A writer stopped on a terminal path is never
            // restarted by a later pull.
            if (firstTokenWatchStarted || visibleTokenEmitted) return;
            firstTokenWatchStarted = true;
            const plan = resolveChatStreamKeepalivePlan();
            const delayNoticeMs = conversationProductKey === "chat" && conversationRouting?.selectionMode !== "auto" &&
                latency.dimensions.mode === "manual" && dispatched.usageClass === "apex"
                ? resolveManualApexDelayNoticeMs(plan.firstTokenDeadlineMs) : null;
            let delayNoticeLogged = false;
            keepaliveWriter = setInterval(() => {
                if (streamState !== "open") {
                    stopFirstTokenWatch();
                    return;
                }
                // Checkpoints renew the attempt's lease only when text
                // arrives; a first token minutes away -- or minutes of tool
                // input after one -- would otherwise find it expired at the
                // terminal CAS (2026-11-21).
                durableCheckpointWriter?.renewLease();
                const partsArrived =
                    providerPartsObserved !== providerPartsAtLastTick;
                providerPartsAtLastTick = providerPartsObserved;
                if (!visibleTokenEmitted) {
                    const elapsedMs = Date.now() - firstTokenWatchStartedAt;
                    const delayed = delayNoticeMs !== null && elapsedMs >= delayNoticeMs;
                    const written = enqueueSafely(
                        controller,
                        buildStreamKeepaliveChunk({
                            state: "awaiting_first_token",
                            elapsedMs,
                            intervalMs: plan.intervalMs,
                            ...(delayed ? { firstResponseDelayed: true } : {}),
                        })
                    );
                    if (written && delayed && !delayNoticeLogged) {
                        delayNoticeLogged = true;
                        console.info(JSON.stringify({ event: "chat_manual_apex_first_response_delayed",
                            traceId, modelId: dispatched.modelId, provider: dispatched.provider, elapsedMs,
                            noticeThresholdMs: delayNoticeMs, firstTokenDeadlineMs: plan.firstTokenDeadlineMs }));
                    }
                    return;
                }
                // After the first token: on evidence, and only into silence.
                if (
                    !partsArrived ||
                    Date.now() - lastVisibleWriteAt < plan.intervalMs
                ) {
                    return;
                }
                enqueueSafely(
                    controller,
                    buildStreamKeepaliveChunk({
                        state: "provider_active",
                        elapsedMs: Date.now() - firstTokenWatchStartedAt,
                        intervalMs: plan.intervalMs,
                    })
                );
            }, plan.intervalMs);
            // Same reason as the lease heartbeat: a pending timer must never
            // be why a worker stays up after its request is done.
            keepaliveWriter.unref?.();
            firstTokenDeadline = setTimeout(() => {
                firstTokenDeadline = null;
                if (streamState !== "open") {
                    stopFirstTokenWatch();
                    return;
                }
                // Answered in time: the writer carries on, on evidence.
                if (visibleTokenEmitted) return;
                void endOnFirstTokenDeadline(controller);
            }, plan.firstTokenDeadlineMs);
            firstTokenDeadline.unref?.();
        };
        /**
         * §7's automatic fallback, or the named reason there was none.
         *
         * Reached only from the stream's failure path, and only before the
         * first visible token -- both of which `decideFallback` re-checks
         * rather than trusting the call site. Returns whether the response is
         * now being served by another model; `false` means the caller carries
         * on failing the turn exactly as it did before this existed.
         *
         * Everything here is off by default. `autoFallbackScope` reads
         * AUTO_ROUTER_FALLBACK_ENABLED first, so a deployment that sets
         * nothing gets one refusal for every turn and never a second provider
         * call.
         */
        /**
         * The last classification this turn produced, for the settlement.
         *
         * `attemptFallback` computes one for every stream failure and, until
         * this was kept, threw it away unless a fallback actually happened --
         * and fallback is off by default, so on almost every failed turn the
         * attempt row recorded no class at all. The classifier's verdict is
         * the only place a rate limit is told apart from an outage, and a row
         * written without it cannot be reanalysed later.
         *
         * What is recorded is `observedOutcome`, the layer and the class --
         * what happened -- and not `outcome`, which is the fallback verdict.
         *
         * The two were one value, and that was the defect. The verdict is
         * conservative on purpose: a lost connection is called `cancelled` so
         * that no second model is tried. Recording the verdict as the
         * observation then told `lib/routerSignalCore.ts` that the person had
         * changed their mind, which drops the turn from the success rate --
         * true of an abort, false of a dropped connection. Recording the
         * generic mapping instead was wrong the other way: it filed a genuine
         * cancellation as `failed_post_token` and counted it against the
         * model.
         *
         * The layer has to travel too, or the row contradicts itself: a rate
         * limit would carry `errorClass: "provider_rate_limited"` beside the
         * generic mapping's `failureLayer: "stream"`, which says the failure
         * was this process or this connection.
         */
        let lastStreamFailure: StreamFailureClassification | null = null;

        const attemptFallbackWithinTransition = async (
            controller: ReadableStreamDefaultController<string>,
            error: unknown,
            nextAttemptAbortController: AbortController,
            phase: "read" | "completion"
        ): Promise<boolean> => {
            if (isResearchPreview) return false;
            const classified = classifyStreamFailure({
                error,
                phase,
                visibleTokenEmitted: generatedText.length > 0,
                downstreamOpen: streamState === "open",
            });
            lastStreamFailure = classified;
            const scope = autoFallbackScope({
                routed: autoRouted,
                isGuest: access.kind === "guest",
                // Includes the artifact tool, and that is the point:
                // docs/policy/tomverse-chat-routing.md §7's own rationale
                // excludes a turn with a tool result the conversation now
                // refers to, and a generated file is exactly that -- bytes
                // already in storage that a second model's answer would not
                // account for.
                toolsOffered: Boolean(combinedToolConfig),
                nativeSearchEnabled,
                appManagedSearchEnabled,
                // Always false here: a deep-research turn returns from the
                // submit-then-poll branch above and never reaches a stream.
                // Stated anyway, because a gate that lists its exclusions is
                // checkable and one that relies on an earlier return is not.
                deepResearch: modelConfig.usageClass === "deep-research",
                hasAttachments: requestAttachments.length > 0,
                candidateCount: fallbackCandidates.length,
            });
            if (!scope.allowed) {
                reportFallbackRefusal(scope.reason);
                return false;
            }
            const decision = decideFallback({
                attempt: {
                    modelId: dispatched.modelId,
                    outcome: classified.outcome,
                    observedOutcome: classified.observedOutcome,
                    failureLayer: classified.failureLayer,
                    providerRefusal: classified.providerRefusal,
                },
                run: {
                    // The Planner is "none", so no attempt can have taken the
                    // downgrade. See §9.1: pass-through stays held.
                    passThroughUsed: false,
                    rerouteCount,
                    visibleTokenEmitted: generatedText.length > 0,
                },
                nextCandidateModelIds: fallbackCandidates,
            });
            if (decision.action !== "fallback") {
                reportFallbackRefusal(
                    decision.action === "terminate" ? decision.reason : "pass_through"
                );
                return false;
            }

            if (continuationSeed) {
                const checked = await readContinuation();
                if (!checked.seed || checked.seed.prompt.transcriptText !== continuationSeed.transcriptText) {
                    // The primary already ran. Never dispatch a retry with a revoked source
                    // or let its source-derived routing decision grant another call.
                    reportFallbackRefusal("continuation_source_revoked");
                    return false;
                }
            }
            const candidate = runtimeModelMap.get(decision.modelId);
            if (!candidate?.enabled || candidate.catalogDeleted) {
                reportFallbackRefusal("candidate_unavailable");
                return false;
            }
            // §6: the candidate needs its own draft, adapter serialization,
            // actual-token check and manifest. A refusal here is one candidate
            // that did not qualify, not the request failing -- the primary's
            // failure is still what ends the turn.
            const nextEffort = appliedEffortFor(candidate);
            const planned = planAttemptExecution(modelWithReasoningEffort(candidate, nextEffort), {
                accessKind: access.kind,
                inputBreakdown: inputEstimate.breakdown(),
                reservationOnlyInputTokens,
                reasoningSummary: reasoningRelay !== null,
                webSearchMode: webSearchMode ?? null,
                // The same map the primary resolved. A fallback that resolved
                // its own could disagree with the primary only by reading a
                // changed environment mid-request, which is not a thing that
                // should be able to change what this turn was offered.
                searchBackendReadiness,
                searchAbortSignal: req.signal,
                traceId,
                attemptIndex: dispatched.attemptIndex + 1,
                // `docs/policy/tomverse-chat-routing.md` §10, in the
                // direction it is usually read the other way round: a fallback
                // may not silently change what the user was going to get. If
                // the primary was going to search, a candidate that will answer
                // from training data instead is a different answer to the same
                // question, not a substitute for it.
                //
                // In practice this fires for a search-model primary. Once a
                // provider-native tool has been offered, autoFallbackGate has
                // already refused to fall back at all -- a search may have run
                // and been surcharged by then.
                requireSearchPath: hasSearchPath(primarySearchPath),
            });
            if (!planned.ok) {
                reportFallbackRefusal(`candidate_${planned.refusal.kind}`);
                return false;
            }
            const plan = planned.plan;

            // §10: every dispatch is authorized on the server, including this
            // one. Money held at the primary's provider does not make a call
            // to another provider affordable.
            // §10 authorizes every dispatch, and that includes a fallback on
            // the provider the primary is already holding against: the hold is
            // sized for one attempt, and a second call costs more whether or
            // not it shares a bucket.
            let fallbackHoldTaken = false;
            if (!providerHoldDay || !providerHoldMonth) {
                // Nothing was held for this turn, so there is no evidence of
                // which periods a second hold belongs in.
                reportFallbackRefusal("no_provider_hold");
                return false;
            }
            const fallbackAttemptIndex = dispatched.attemptIndex + 1;
            const reserved = await reserveAttemptProviderBudget({
                reservationId: usageReservation!.reservationId,
                userId: usageReservation!.userId ?? null,
                attemptIndex: fallbackAttemptIndex,
                provider: plan.provider,
                reservedMicroUsd: getChatBudgetReservedCostMicroUsd(plan.budget),
                // Written with the hold, before the provider is called: a
                // sweep that finds this attempt crashed has no other way to
                // know what the call was allowed to cost.
                costIntent: {
                    modelId: plan.modelId,
                    provider: plan.provider,
                    estimatedInputTokens: plan.budget.inputTokens,
                    reservedOutputTokens: plan.budget.reservedOutputTokens,
                    inputUsdPerMillionTokens: plan.budget.inputUsdPerMillionTokens,
                    outputUsdPerMillionTokens: plan.budget.outputUsdPerMillionTokens,
                    cachedInputPriceMultiplier:
                        plan.budget.cachedInputPriceMultiplier,
                    pricingVersion: plan.budget.pricingVersion ?? null,
                    // Part of `reservedMicroUsd` above, so the payload's own
                    // consistency check can reconstruct that total from its
                    // components. Omitted when zero, which keeps an uncached
                    // fallback's payload exactly what it has always been.
                    ...(plan.budget.promptCacheWriteReservedPremiumMicroUsd > 0
                        ? {
                              promptCacheWriteReservedPremiumMicroUsd:
                                  plan.budget
                                      .promptCacheWriteReservedPremiumMicroUsd,
                          }
                        : {}),
                },
            }).catch((budgetError: unknown) => {
                logRequestError(
                    "chat_fallback_budget_reserve_failed",
                    traceId,
                    budgetError,
                    plan.modelId
                );
                return { reserved: false as const, reason: "reserve_failed" as const };
            });
            if (!reserved.reserved) {
                reportFallbackRefusal(`budget_${reserved.reason}`);
                return false;
            }
            fallbackHoldTaken = true;
            usageReservation = {
                ...usageReservation!,
                entries: [...usageReservation!.entries, ...reserved.entries],
            };
            // Kept before the dispatch because `beginRetryAttempt` opens the
            // second attempt on this record's run. Closing it is deliberately
            // *after* the dispatch succeeds -- see below.
            const failing = dispatchRecord;
            let nextRecord: DispatchInstrumentation = null;
            let nextStream: Awaited<ReturnType<typeof streamText>> | null = null;
            /**
             * Gives the hold back when the dispatch it authorized never
             * happened.
             *
             * §10 requires the authorization *before* the call, so there is
             * necessarily a window where the money is held and the call has
             * not been made. Every exit from that window has to come through
             * here, or a provider carries a hold for a request that does not
             * exist until the reservation expires.
             */
            const abandonFallback = async (reason: string) => {
                try {
                    if (nextRecord) {
                        await recordNotDispatched(
                            nextRecord,
                            reason,
                            "application"
                        );
                    }
                } finally {
                    if (fallbackHoldTaken) {
                        await releaseAttemptProviderBudget({
                            reservationId: usageReservation!.reservationId,
                            userId: usageReservation!.userId ?? null,
                            attemptIndex: fallbackAttemptIndex,
                        });
                        usageReservation = {
                            ...usageReservation!,
                            entries: usageReservation!.entries.filter(
                                (entry) => !reserved.entries.includes(entry)
                            ),
                        };
                    }
                }
                reportFallbackRefusal(reason);
                return false;
            };
            try {
                // A second attempt on the *same* run, not a second run. One
                // logical response is one RoutingRun with its attempts hanging
                // off it; two runs would read as two responses and the reroute
                // rate would be zero forever. `beginRetryAttempt` also spends
                // §6's build budget itself, so a caller that forgot cannot
                // produce a third.
                nextRecord = await beginRetryAttempt(failing, {
                    attemptIndex: dispatched.attemptIndex + 1,
                    modelId: plan.modelId,
                    provider: plan.provider,
                    plannerMode: "planned",
                    failureLayer: classified.failureLayer,
                    messages: manifestMessages,
                    tokenizerVersion: ACTIVE_ESTIMATOR_VERSION,
                    tokenCount: plan.budget.inputTokens,
                    contextWindowTokens:
                        plan.outputBudget.kind === "fitted"
                            ? plan.outputBudget.limitTokens
                            : plan.budget.inputTokens + plan.maxOutputTokens,
                    userId: access.userId ?? null,
                });
                // §5: its own manifest, finalized against its own effective
                // request. Reusing the primary's would describe a request that
                // was never sent to this model.
                nextRecord = await authoriseDispatch(nextRecord, {
                    modelId: plan.modelId,
                    provider: plan.provider,
                    maxOutputTokens: plan.maxOutputTokens,
                    settings: plan.generationSettings as Record<string, unknown>,
                    toolConfig: plan.webSearchToolConfig,
                    messages: manifestMessages,
                    plannerVersion: "none",
                    adapterVersion: "vercel-ai-sdk-streamText-v1",
                });
                if (req.signal.aborted || streamState !== "open") {
                    await abandonFallback("request_aborted_before_dispatch");
                    // Cancellation owns the primary terminal from here. Tell
                    // the outer failure path the turn was handled so it cannot
                    // race a second, failed settlement against it.
                    return true;
                }
                if (continuationSeed) {
                    const checked = await readContinuation();
                    if (!checked.seed || checked.seed.prompt.transcriptText !== continuationSeed.transcriptText)
                        return abandonFallback("continuation_source_revoked");
                }
                await recordDispatchStarted(nextRecord);
                if (continuation.receipt && continuationSeed) continuation.receipt = { ...continuation.receipt,
                    attempt: dispatched.attemptIndex + 1, status: "unknown" };
                // What the primary reported is not the fallback's failure.
                observedStreamError = null;
                const fallbackSdkMessages = prepareProviderMessages(fallbackSdkMessagesBase, plan.provider);
                nextStream = await streamText({
                    model: plan.activeModel,
                    messages: fallbackSdkMessages,
                    ...(sdkInstructions ? { instructions: sdkInstructions } : {}),
                    abortSignal: AbortSignal.any([
                        req.signal,
                        nextAttemptAbortController.signal,
                    ]),
                    ...attemptDispatchOptions(plan),
                    onChunk: observeProviderParts(withReasoningRelay(null)),
                    onError: observeStreamError({
                        traceId,
                        modelId: plan.modelId,
                    }),
                });
            } catch (dispatchError) {
                nextAttemptAbortController.abort(dispatchError);
                if (nextStream) {
                    try {
                        await nextStream.textStream.cancel(dispatchError);
                    } catch (cancelError) {
                        if (!isClosedStreamControllerError(cancelError)) {
                            logRequestError(
                                "ai_source_stream_cancel_failed",
                                traceId,
                                cancelError,
                                plan.modelId
                            );
                        }
                    }
                }
                // The turn ends on the primary's failure, which is what the
                // caller was already about to do. Nothing has been shown and
                // nothing about the response has changed.
                logRequestError(
                    "chat_fallback_dispatch_failed",
                    traceId,
                    dispatchError,
                    plan.modelId
                );
                await abandonFallback("dispatch_failed");
                return streamState !== "open" || req.signal.aborted;
            }
            if (!nextStream) {
                await abandonFallback("dispatch_failed");
                return streamState !== "open" || req.signal.aborted;
            }

            try {
                await recordDispatched(nextRecord);
            } catch (recordError) {
                // `streamText` has crossed the provider invocation boundary.
                // Its SDK work is scheduled independently of reading the
                // returned stream, so a recording error cannot prove that the
                // provider was never called. Keep the hold and continue the
                // actual fallback: its ordinary two-attempt settlement still
                // accounts for the provider work and charges the user once.
                logRequestError(
                    "chat_fallback_dispatch_record_failed",
                    traceId,
                    recordError,
                    plan.modelId
                );
            }

            // From here the swap is committed, and only from here.
            //
            // Closing the primary attempt and adding it to `endedAttempts`
            // used to happen before the dispatch. If the dispatch then failed,
            // the turn ended on the primary while `endedAttempts` already held
            // attempt 0 and `dispatched` was still attempt 0 -- so settlement
            // built the same index twice and `attemptSetProblems` refused the
            // whole settlement, leaving the money where it was. A fallback
            // that never dispatched must settle as the single attempt it was.
            //
            // No usage metadata exists for a stream that failed before its
            // first chunk, so the input is the reserved estimate and the
            // output is zero, flagged as an estimate. Over-recording provider
            // spend is the safe direction for a ledger whose job is to keep a
            // budget from being exceeded; the user is not charged for it --
            // §7 bills the accepted attempt only.
            const endedAttempt: AttemptUsage = {
                attemptIndex: dispatched.attemptIndex,
                price: dispatched.price,
                inputTokens: budget.inputTokens,
                cachedInputTokens: 0,
                outputTokens: 0,
                usageFromProvider: false,
                outcome: "failed",
            };
            try {
                // The cost is written with the close, not left to settlement
                // at the end of the turn. This attempt is over and the turn is
                // not: from here on it is terminal, so the stale-attempt sweep
                // will never consider it again, and a process that dies during
                // the fallback would otherwise leave a provider call that was
                // made, was paid, and appears in no ledger at all.
                await completeInstrumentedDispatch(failing, {
                    outcome: "failed_pre_token",
                    failureLayer: classified.failureLayer,
                    actualInputTokens: budget.inputTokens,
                    actualOutputTokens: 0,
                    // The classifier's own category, rather than one word for
                    // every provider failure there is. It changes nothing
                    // about this attempt -- the layer and the outcome above
                    // are what decide -- and it is the only place the
                    // difference between a rate limit and an outage can be
                    // kept for later.
                    errorClass: classified.errorClass,
                    settlementOutcome: "failed",
                    cost: usageReservation
                        ? {
                              reservationId: usageReservation.reservationId,
                              attempt: {
                                  ...endedAttempt,
                                  ...priceAttempt(endedAttempt),
                                  userBilled: false,
                              },
                          }
                        : null,
                });
            } catch (recordError) {
                logRequestError(
                    "chat_fallback_attempt_close_failed",
                    traceId,
                    recordError,
                    dispatched.modelId
                );
            }
            endedAttempts.push(endedAttempt);

            // The replaced reader is cancelled here, directly, and not through
            // `cancelSourceSafely`.
            //
            // That helper latches `sourceCancelled`, and the latch means "the
            // current source has been cancelled" -- which stops being true the
            // moment a different source is installed. Latching it here would
            // leave a later disconnect with nothing to cancel, and the
            // *fallback's* provider stream would stay open and billing after
            // the user had gone. The next attempt has its own controller, so
            // aborting this one cannot cancel the replacement.
            dispatched.abortController.abort("replaced by a fallback attempt");
            try {
                await dispatched.reader.cancel(
                    "replaced by a fallback attempt"
                );
            } catch (cancelError) {
                if (!isClosedStreamControllerError(cancelError)) {
                    logRequestError(
                        "ai_source_stream_cancel_failed",
                        traceId,
                        cancelError,
                        dispatched.modelId
                    );
                }
            }

            /*
              Unreachable today, and kept because "today" is a configuration.

              `autoFallbackScope` refuses a turn that offered tools, so a turn
              with an artifact collector never reaches a swap. If that scope
              ever widens, the primary's files must not follow another model's
              answer: they were produced from the displaced attempt's
              reasoning, and the message that will be written is not the one
              they belong to.
            */
            await artifactCollector?.discard();
            // The same reasoning one step earlier: a tool call the displaced
            // model began belongs to an answer that will not be written.
            artifactToolCallTracker?.reset();

            displacedModelId = dispatched.modelId;
            rerouteCount += 1;
            dispatchRecord = nextRecord;
            dispatched.attemptIndex += 1;
            dispatched.modelId = plan.modelId;
            dispatched.provider = plan.provider;
            dispatched.reasoning = plan.modelConfig.reasoning;
            dispatched.usageClass = plan.modelConfig.usageClass;
            appliedEffort = nextEffort;
            dispatched.abortController = nextAttemptAbortController;
            dispatched.stream = nextStream;
            dispatched.reader = faultedReader(
                nextStream.textStream.getReader(),
                injectedFault,
                dispatched.attemptIndex + 1
            );
            // A new source, so the "already cancelled" latch is about a stream
            // that no longer exists. Leaving it set would make a disconnect
            // during the fallback a no-op.
            sourceCancelled = false;
            dispatched.usageCaptureKey = plan.usageCaptureKey;
            dispatched.price = {
                provider: plan.provider,
                modelId: plan.modelId,
                inputUsdPerMillionTokens: plan.budget.inputUsdPerMillionTokens,
                outputUsdPerMillionTokens: plan.budget.outputUsdPerMillionTokens,
                cachedInputPriceMultiplier: plan.budget.cachedInputPriceMultiplier,
                // The fallback's own write rate and TTL, not the primary's.
                // Caches are model-scoped, so these two attempts wrote into
                // different entries at whatever each model's rate is.
                cacheWriteUsdPerMillionTokens:
                    plan.budget.cacheWriteUsdPerMillionTokens,
                promptCacheTtl:
                    plan.budget.promptCacheWriteReservedPremiumMicroUsd > 0
                        ? ANTHROPIC_PROMPT_CACHE_TTL
                        : null,
                pricingVersion: plan.budget.pricingVersion ?? null,
                providerCallPasses: plan.budget.providerCallPasses ?? null,
                // Same as the primary's snapshot: the long-context settlement
                // rule needs both to decide whether a crossed tier is corrected.
                longContextThresholdTokens: plan.budget.longContextThresholdTokens,
                costSource: plan.budget.costSource ?? null,
            };
            durableCheckpointWriter?.setAttribution(
                dispatched.modelId,
                dispatched.provider
            );
            // The next attempt captures under its own key, so the memo from
            // the one it replaced must not answer for it.
            perplexityCapture = null;
            // docs/policy/tomverse-chat-routing.md §7: the client is told before the next model's first token, and
            // told a model id and nothing else. The fallback stream is not read
            // until this function returns, so swapping ownership first cannot
            // let a visible fallback token overtake this signal. If the client
            // left during the swap, cancellation now owns the dispatched
            // fallback attempt and settles it instead of abandoning a hold for
            // a provider call that already happened.
            if (streamState !== "open") return true;
            if (!enqueueSafely(controller, buildRoutingRetryChunk(plan.modelId))) {
                void cancelTurnSafely("client is gone before fallback signal");
                return true;
            }
            console.info(JSON.stringify({
                event: "chat_auto_fallback_dispatched",
                traceId,
                conversationId,
                fromModelId: displacedModelId,
                toModelId: plan.modelId,
                attemptIndex: dispatched.attemptIndex,
                failureLayer: classified.failureLayer,
                timestamp: new Date().toISOString(),
            }));
            return true;
        };
        const attemptFallback = async (
            controller: ReadableStreamDefaultController<string>,
            error: unknown,
            /**
             * `completion` once the provider's stream has finished: whatever
             * failed after that is Tomverse's own handling, never a reason to
             * try another model (lib/routingStreamFailure.ts).
             */
            phase: "read" | "completion"
        ): Promise<boolean> => {
            const nextAttemptAbortController = new AbortController();
            let finishTransition!: () => void;
            const transition = new Promise<void>((resolve) => {
                finishTransition = resolve;
            });
            fallbackTransition = transition;
            pendingFallbackAbortController = nextAttemptAbortController;
            try {
                return await attemptFallbackWithinTransition(
                    controller,
                    error,
                    nextAttemptAbortController,
                    phase
                );
            } finally {
                if (
                    pendingFallbackAbortController ===
                    nextAttemptAbortController
                ) {
                    pendingFallbackAbortController = null;
                }
                finishTransition();
                if (fallbackTransition === transition) {
                    fallbackTransition = null;
                }
            }
        };
        const onRequestAbort = () => {
            const cancellation = cancelTurnSafely(
                req.signal.reason ?? "request aborted"
            );
            // Unlike response.body.cancel(), an aborted request does not ask
            // this userland ReadableStream to close. End it explicitly after
            // the synchronous cancelled transition so a pending downstream
            // read cannot keep pulling an already-terminal turn.
            if (streamController) {
                try {
                    streamController.close();
                } catch (error) {
                    if (!isClosedStreamControllerError(error)) {
                        logRequestError(
                            "chat_response_stream_close_failed",
                            traceId,
                            error,
                            dispatched.modelId
                        );
                    }
                }
            }
            void cancellation.catch((error) => {
                logRequestError(
                    "chat_request_abort_cleanup_failed",
                    traceId,
                    error,
                    dispatched.modelId
                );
            });
        };
        req.signal.addEventListener("abort", onRequestAbort, { once: true });
        detachRequestAbortListener = () => {
            req.signal.removeEventListener("abort", onRequestAbort);
        };
        if (req.signal.aborted) onRequestAbort();
        const protectedStream = new ReadableStream<string>({
            start(controller) {
                streamController = controller;
                // Reasoning the provider sent before this stream existed has
                // been waiting in the relay; it goes out now.
                reasoningRelay?.setSink((chunk) => enqueueSafely(controller, chunk));
                if (streamState !== "open") controller.close();
            },
            async pull(controller) {
                if (streamState !== "open") return;
                if (pendingStreamError) {
                    // The turn is already settled and released; only the
                    // error itself was held back. See `pendingStreamError`.
                    const { error } = pendingStreamError;
                    pendingStreamError = null;
                    errorSafely(controller, error);
                    return;
                }
                streamController = controller;
                // Armed on the first pull rather than at construction: pull
                // is only ever called once the Response has been published,
                // so a request that throws between building this stream and
                // returning it cannot leave a timer behind. Idempotent, so
                // every later pull is a no-op.
                startFirstTokenWatch(controller);

                try {
                    let done: boolean, value: string;
                    do {
                        const read = await dispatched.reader.read();
                        if (streamState !== "open") {
                            await releaseSafely();
                            return;
                        }
                        done = read.done;
                        value = read.value ?? "";
                        if (citations && dispatched.attemptIndex === 0) {
                            value = done ? citations.finish() : citations.write(value);
                            if (done && value) done = false; // Deliver a trailing literal before settlement.
                        }
                    } while (citations && dispatched.attemptIndex === 0 && !done && !value);
                    if (done) {
                        // The provider finished. Whatever it produced, it is
                        // no longer being waited for.
                        providerStreamFinished = true;
                        // The last summary text and the final time, written
                        // before the trailer so the browser has them first.
                        reasoningRelay?.finish();
                        stopFirstTokenWatch();
                        const completionResults = await Promise.allSettled([
                            dispatched.stream.response,
                            dispatched.stream.usage,
                            dispatched.stream.finishReason,
                            dispatched.stream.rawFinishReason,
                            dispatched.stream.content,
                            dispatched.stream.providerMetadata,
                        ] as const);
                        if (await finishCancellationBeforeCompletion()) return;
                        const [
                            responseResult,
                            usageResult,
                            finishReasonResult,
                            rawFinishReasonResult,
                            contentResult,
                            providerMetadataResult,
                        ] = completionResults;
                        // Observation only: the tier a response was actually
                        // served at, checked against the Standard table every
                        // pricing profile claims. Nothing here settles, prices
                        // or reserves -- see lib/servedProcessingTier.ts.
                        const servedTier = observeServedProcessingTier(
                            dispatched.provider,
                            providerMetadataResult.status === "fulfilled"
                                ? providerMetadataResult.value
                                : undefined
                        );
                        if (servedTier.mismatchesAssumedStandard) {
                            console.warn(
                                JSON.stringify({
                                    event: "chat_served_processing_tier_mismatch",
                                    traceId,
                                    provider: servedTier.provider,
                                    modelId: dispatched.modelId,
                                    servedTier: servedTier.servedTier,
                                    classification: servedTier.classification,
                                    timestamp: new Date().toISOString(),
                                })
                            );
                        }
                        const rejectedCompletion = completionResults.find(
                            (item): item is PromiseRejectedResult =>
                                item.status === "rejected"
                        );
                        const completionError = rejectedCompletion?.reason;
                        const finishReason =
                            finishReasonResult.status === "fulfilled"
                                ? finishReasonResult.value
                                : "unknown";
                        const rawFinishReason =
                            rawFinishReasonResult.status === "fulfilled"
                                ? rawFinishReasonResult.value
                                : undefined;
                        turnFinishReason = finishReason;
                        if (responseResult.status === "fulfilled") {
                            try {
                                const responseHeaders = responseResult.value.headers;
                                if (usageReservation) {
                                await linkChatReservationProviderRequest(
                                    usageReservation.reservationId,
                                    {
                                        providerRequestId:
                                            responseHeaders?.["x-request-id"] ||
                                            responseHeaders?.["request-id"] ||
                                            null,
                                        providerResponseId: responseResult.value.id,
                                    }
                                );
                                }
                            } catch (error) {
                                logRequestError(
                                    "chat_provider_request_link_failed",
                                    traceId,
                                    error,
                                    dispatched.modelId
                                );
                            }
                        }
                        if (await finishCancellationBeforeCompletion()) return;

                        if (completionError) {
                            logRequestError(
                                "chat_stream_completion_metadata_failed",
                                traceId,
                                completionError,
                                dispatched.modelId
                            );
                        }

                        // Perplexity publishes its sources as top-level
                        // response fields, which the OpenAI-compatible chat
                        // adapter never turns into AI SDK source parts --
                        // read straight off the captured body instead, so
                        // the "[n]" markers in the answer have a list to
                        // point at. Every other provider is unaffected.
                        const perplexitySearchCitations =
                            (await takePerplexityCapture())?.search?.citations;
                        if (await finishCancellationBeforeCompletion()) return;
                        // What this turn's own executor counted and collected.
                        // Read once, here, so the citations, the executed flag,
                        // the surcharge refund and the settled backend cost all
                        // come from one snapshot and cannot describe different
                        // turns.
                        const appManagedSearchSnapshot =
                            appManagedSearchTool?.session.snapshot() ?? null;
                        const webSearchExecution = normalizeWebSearchExecution({
                            capability: webSearchCapability,
                            searchRequested: webSearchRequested,
                            provider: dispatched.provider,
                            backendReadiness: searchBackendReadiness,
                            appManagedSearch: appManagedSearchSnapshot,
                            toolName: appManagedSearchTool
                                ? APP_MANAGED_WEB_SEARCH_TOOL_NAME
                                : webSearchCapability.provider
                                  ? WEB_SEARCH_TOOL_NAMES[
                                        webSearchCapability.provider
                                    ]
                                  : undefined,
                            content:
                                contentResult.status === "fulfilled"
                                    ? contentResult.value
                                    : undefined,
                            providerCitations: perplexitySearchCitations,
                        });
                        if (researchPreviewExecution) {
                            const report = researchPreviewExecution.finalReport();
                            if (!report) {
                                throw new Error(
                                    "Research Preview completed without an accepted report."
                                );
                            }
                            webSearchExecution.citations = report.citations;
                            webSearchExecution.research =
                                buildResearchPreviewMetadata({
                                    outcome: report.outcome,
                                    startedAt: new Date(
                                        requestReceivedAt
                                    ).toISOString(),
                                    completedAt: new Date().toISOString(),
                                    stopReason: "report_submitted",
                                    citedSources: report.citedSources,
                                });
                        }
                        if (mcpConnector) {
                            webSearchExecution.citations = sanitizeWebSearchCitations([
                                ...webSearchExecution.citations, ...mcpConnector.sources(),
                            ]);
                        }
                        // A past chat the answer never names is not a source of it.
                        const readCitations = pastChatCitationsUsed(chatReadCitations(), generatedText);
                        if (readCitations.length) {
                            webSearchExecution.citations = sanitizeWebSearchCitations([
                                ...webSearchExecution.citations, ...readCitations,
                            ]);
                        }
                        searchObservation?.sourceCards(webSearchExecution.citations.length);
                        // A provider that hit its output ceiling returns HTTP
                        // 200 with real text and a `length` finish reason.
                        // Recorded so the answer is never presented as
                        // finished; settlement, cancellation and the
                        // empty-response path are untouched by it.
                        /*
                          And a provider that broke off mid-answer. The AI
                          SDK does not throw from `textStream` for an error
                          part the provider sent mid-stream: the text stream
                          closes normally and the finish reason resolves as
                          `error` (`interrupted` when the stream ended without
                          its completion signal), and a later step with no
                          output rejects the finish metadata instead. Either
                          way the answer stops short, and is recorded so. A
                          Research Preview answer is its accepted report,
                          checked above, not what the stream did after it.
                        */
                        /*
                          Only the finish reason's own rejection is a broken
                          stream: a `stop` whose `response`, `content` or
                          `providerMetadata` could not be read is a finished
                          answer, and a missing `usage` is settled on the
                          estimate below. A `tool-calls` finish with no file is
                          a turn its step budget stopped (lib/chatTurnCompletion.ts).
                        */
                        const completionOutcome = resolveChatTurnCompletion({
                            finishReason:
                                finishReasonResult.status === "fulfilled"
                                    ? finishReasonResult.value
                                    : undefined,
                            rawFinishReason,
                            isResearchPreview,
                            filesDelivered:
                                Boolean(conversationId && assistantMessageId) &&
                                (artifactCollector?.stored.length ?? 0) > 0,
                        });
                        if (completionOutcome.status === "incomplete") {
                            console.warn(
                                JSON.stringify({
                                    event: "chat_response_incomplete",
                                    traceId,
                                    provider: dispatched.provider,
                                    modelId: dispatched.modelId,
                                    finishReason,
                                    rawFinishReason: rawFinishReason ?? null,
                                    incompleteReason:
                                        completionOutcome.incompleteReason,
                                    timestamp: new Date().toISOString(),
                                })
                            );
                            /*
                              A file the answer began and the output ceiling
                              cut off.

                              Only on an incomplete turn, and only for calls
                              that never reached their tool: a call that ran
                              has already recorded its own outcome, and a
                              length-truncated answer that started no tool call
                              keeps exactly the generic incomplete notice it
                              has today. Recorded here, before the trailer is
                              built and before the message transaction, so the
                              card the user sees while it streams and the row
                              they reload into are the same card
                              (docs/policy/generated-artifacts.md section 9).
                              The output ceiling only, as section 9 states: a
                              stream that broke off is not that card's case.
                            */
                            if (
                                artifactCollector &&
                                artifactToolCallTracker &&
                                completionOutcome.incompleteReason === "length"
                            ) {
                                artifactCollector.recordIncompleteToolCalls(
                                    artifactToolCallTracker.abandonedCalls()
                                );
                            }
                        }
                        const searchSettlementFields = {
                            searchSurchargeCredits: getWebSearchSurchargeCredits(
                                webSearchMode ?? "off",
                                webSearchCapability,
                                searchBackendReadiness
                            ),
                            searchExecuted: webSearchExecution.executed,
                            searchCostMicroUsd:
                                webSearchExecution.costMetadata?.searchCostMicroUsd,
                            searchQueryCount: webSearchExecution.queryCount,
                            // Successes, not attempts: the vendor bills for what
                            // it served. Absent when no application-managed
                            // search ran, which is how a turn that held nothing
                            // on the search budget is told from one that held
                            // and spent nothing.
                            ...(appManagedSearchSnapshot
                                ? {
                                      searchBackendRequestCount:
                                          appManagedSearchSnapshot.succeededRequestCount,
                                  }
                                : {}),
                            // The normalizer read the finished response, so an
                            // absent count here means the search really did not
                            // run -- not that nobody looked. Unless the content
                            // it reads could not be read: a native search is
                            // counted from that content, and a finished answer
                            // whose content rejected is now settled as finished,
                            // so its searches are settled as nobody counted
                            // them (at the authorized ceiling). An application-
                            // managed search is counted in this process and is
                            // observed either way.
                            searchQueriesObserved:
                                contentResult.status === "fulfilled" ||
                                appManagedSearchSnapshot !== null,
                        };

                        const durableFinalCheckpoint = durableCheckpointWriter
                            ? await durableCheckpointWriter.flush(generatedText)
                            : null;
                        if (await finishCancellationBeforeCompletion()) return;
                        if (durableAttempt && durableFinalCheckpoint) {
                            durableAttempt.revision = durableFinalCheckpoint.revision;
                            durableAttempt.partialContent =
                                durableFinalCheckpoint.partialContent;
                        }

                        // From this point the completed settlement owns the
                        // turn. The provider has ended and the durable final
                        // checkpoint is fixed; a later transport close must not
                        // race that atomic settlement into `cancelled` or cause
                        // a second terminal writer. Abort accepted before this
                        // line is handled by the guards above.
                        completionCommitted = true;
                        detachRequestAbortListener();

                        /*
                          A generated file is an answer
                          (docs/policy/generated-artifacts.md section 8).

                          A turn whose tool stored a file and whose model then
                          wrote no prose -- or ran out of steps before it could
                          -- delivered what was asked for. It keeps the file,
                          its message and its charge, exactly as an answer
                          with a sentence above the card would. Only a file
                          that reached storage counts, and only where there is
                          a conversation to write the message into: a turn
                          with nowhere to persist keeps the old empty path,
                          because its file would be unreachable the moment it
                          was written. The body stays empty; the sentence
                          above the card is the screen's own, in its language.

                          A failure card alone (a call cut off by the output
                          ceiling, `turn_incomplete`, or a generation that
                          failed) is kept too, because section 9 promises the
                          card survives a reload -- but nothing was delivered,
                          so the turn still settles as the empty answer it is.
                        */
                        const answerHasText = Boolean(generatedText.trim());
                        const canPersistAnswer = Boolean(
                            conversationId && assistantMessageId
                        );
                        const deliveredFiles =
                            canPersistAnswer &&
                            (artifactCollector?.stored.length ?? 0) > 0;
                        const failureCardsOnly =
                            canPersistAnswer &&
                            !answerHasText &&
                            !deliveredFiles &&
                            (artifactCollector?.failed.length ?? 0) > 0;
                        const persistAnswer =
                            canPersistAnswer &&
                            (answerHasText || deliveredFiles || failureCardsOnly);
                        const answerDelivered = answerHasText || deliveredFiles;
                        // The Message transaction owns this turn's attempt
                        // terminal whenever it will write one -- including an
                        // `empty` settlement that keeps a failure card -- so
                        // the attempt and the Message agree on reload.
                        attemptTerminalWithMessage = persistAnswer;

                        /*
                          A provider that broke off after delivering something
                          -- visible text, or a file that reached storage --
                          did not complete an answer (see `completionOutcome`).
                          It is settled the way a stop is -- prorated on what
                          was used, never the flat completed charge: on the
                          provider's own usage when it reported any, otherwise
                          on the estimate a cancelled turn uses. A file-only
                          answer is no exception: the file is kept, but the
                          provider still broke off, so the delivered file does
                          not turn the interruption into a completion. The
                          attempt record says what it was, a post-token
                          provider failure, rather than a cancellation.
                        */
                        /*
                          A turn its own step budget stopped (`tool-calls`,
                          no file) is settled the same way, but it is not a
                          provider failure: the provider answered every call
                          it was sent.
                        */
                        const { settledAs, providerInterrupted } = chatTurnSettlement({
                            completion: completionOutcome,
                            answerDelivered,
                        });
                        const interruptionCause = observedStreamError ?? completionError;
                        // A tool-loop step guard stopped the turn before a
                        // call was sent (lib/chatToolLoop.ts refusedBeforeSend).
                        const localRefusal =
                            toolLoopRefusal(observedStreamError) ??
                            toolLoopRefusal(completionError);
                        const interruption = providerInterrupted
                            ? classifyStreamFailure({
                                  error: interruptionCause,
                                  phase: "read",
                                  visibleTokenEmitted: true,
                                  downstreamOpen: true,
                              })
                            : null;
                        const interruptionInstrumentation = interruption
                            ? {
                                  outcome: interruption.observedOutcome,
                                  failureLayer: interruption.failureLayer,
                                  errorClass: interruption.errorClass,
                              }
                            : undefined;
                        // A stream that ended on an error part usually
                        // resolves usage with no counts at all; that is not
                        // a measurement, and the estimate is used instead.
                        const reportedUsage =
                            usageResult.status === "fulfilled" &&
                            (!providerInterrupted ||
                                Number.isFinite(usageResult.value.outputTokens))
                                ? usageResult.value
                                : null;

                        /*
                          When this turn is charged.

                          Text the user has already read is delivered whether
                          or not its Message is saved, so it settles now, as it
                          always has. A file-only answer delivers nothing until
                          its Message and file rows exist: a known rollback
                          discards the file, and the user then received
                          neither text nor file. It settles once the save
                          outcome is known -- as `settledAs` when the rows
                          committed (or may have: an unknown outcome keeps the
                          file for a reload to show), as `empty` when they are
                          known not to have. `settleSafely` settles once; the
                          first call wins.
                        */
                        const fileOnlyAnswer = deliveredFiles && !answerHasText;
                        const settleAnswer = async (
                            outcome: typeof settledAs
                        ) => {
                            if (reportedUsage) {
                                const usage = reportedUsage;
                                const providerCalls = await providerCallUsage(dispatched.stream);
                                await settleSafely(
                                    outcome,
                                    {
                                        inputTokens: usage.inputTokens,
                                        cachedInputTokens:
                                            usage.inputTokenDetails.cacheReadTokens,
                                        // `usage.inputTokens` is the *total* --
                                        // the SDK builds it as noCache + cacheRead
                                        // + cacheWrite, unlike the Anthropic API's
                                        // own `input_tokens`, which is the
                                        // uncached remainder. So the write count
                                        // is carved out of that total rather than
                                        // added to it; settlement prices it at
                                        // 1.25x instead of the 1.0x it was
                                        // silently getting as part of the
                                        // "uncached" remainder.
                                        cacheWriteInputTokens:
                                            usage.inputTokenDetails.cacheWriteTokens,
                                        outputTokens: usage.outputTokens,
                                        reasoningTokens:
                                            usage.outputTokenDetails
                                                .reasoningTokens,
                                        usageFromProvider: true,
                                        providerCalls,
                                        ...searchSettlementFields,
                                    },
                                    interruptionInstrumentation
                                );
                            } else {
                                // No usage arrived. When a step guard refused
                                // the next call, the finished calls are the
                                // provider's whole cost; otherwise the
                                // reservation stands in for the unknown.
                                const refused = refusalSettlementUsage(localRefusal);
                                await settleSafely(
                                    outcome,
                                    refused
                                        ? { ...refused, ...searchSettlementFields }
                                        : searchSettlementFields,
                                    interruptionInstrumentation
                                );
                            }
                        };
                        if (!fileOnlyAnswer) await settleAnswer(settledAs);
                        /*
                          The files this turn produced, as the client will be
                          told about them.

                          Reassigned below once the rows exist, so a failed
                          artifact's card gets the id of its own row and
                          survives a reload. A turn that persists nothing
                          keeps the collector's synthetic ids, which address
                          nothing and are only ever attached to cards that
                          have no download button.
                        */
                        let artifactsForTrailer: ChatStreamArtifact[] =
                            artifactCollector?.toStreamArtifacts() ?? [];
                        /** The Message transaction committed (or was found to have). */
                        let messageCommitted = false;
                        /**
                         * For a non-durable answer the browser is showing:
                         * known not saved, or not known to be saved.
                         */
                        let answerPersistence: "not_saved" | "unknown" | null = null;
                        if (persistAnswer && conversationId && assistantMessageId) {
                            try {
                                // A file-only answer is stored with no body,
                                // not with whitespace a model happened to emit.
                                const storedContent = !answerHasText
                                    ? ""
                                    : generatedText.length >
                                        MAX_STORED_MESSAGE_CHARACTERS
                                      ? `${generatedText.slice(
                                            0,
                                            MAX_STORED_MESSAGE_CHARACTERS
                                        )}\n\n[Response truncated for storage]`
                                      : generatedText;
                                /*
                                  Provider-private state for replaying a
                                  reasoning model exactly -- and not stored at
                                  all on a turn that called the artifact tool
                                  or received an ephemeral device location.
                                  Private reasoning and tool inputs can echo
                                  that fix; keeping them would replay it after
                                  location is disabled or the tab reloads.

                                  `response.messages` carries that turn's tool
                                  call and its result verbatim. Replaying them
                                  on a later turn that does not register
                                  `create_spreadsheet` sends a provider a
                                  tool_use naming a tool the request never
                                  declared, which several providers reject
                                  outright -- and whether the tool is
                                  registered is decided per turn (a model
                                  change, web search switched on). The
                                  reasoning replay is an optimisation; a turn
                                  the provider refuses is a broken answer, so
                                  the optimisation is the half that gives way.
                                */
                                const providerContext =
                                    dispatched.reasoning !== undefined &&
                                    responseResult.status === "fulfilled" &&
                                    !artifactCollector?.wasInvoked &&
                                    !mcpConnector &&
                                    !currentLocation
                                        ? serializeProviderResponseMessages(
                                              responseResult.value.messages
                                          )
                                        : null;
                                /*
                                  One transaction, safe to run again: a
                                  rollback undoes the Message, its receipt,
                                  provider context and artifact rows (which
                                  are `skipDuplicates` besides) and the
                                  attempt's terminal CAS, whose expected
                                  revision is the final checkpoint's and does
                                  not move. Nothing outside it changes. See
                                  `runRetryableDatabaseWrite` below.
                                */
                                const writeAssistantMessage = () => prisma.$transaction(async (tx) => {
                                    await assertMessageCapacity(
                                        tx,
                                        session!.user!.id,
                                        conversationId,
                                        1,
                                        Buffer.byteLength(storedContent, "utf8") +
                                            (providerContext?.byteLength || 0)
                                    );
                                    const sourcePrompt = await tx.message.findFirst({
                                        where: {
                                            ...(persistenceSourceUserMessageId
                                                ? { id: persistenceSourceUserMessageId }
                                                : {}),
                                            conversationId,
                                            role: "user",
                                        },
                                        ...(persistenceSourceUserMessageId
                                            ? {}
                                            : {
                                                  orderBy: [
                                                      { createdAt: "desc" as const },
                                                      { id: "desc" as const },
                                                  ],
                                              }),
                                        select: { id: true },
                                    });
                                    if (sourcePrompt) {
                                        await tx.comparisonReview.updateMany({
                                            where: {
                                                conversationId,
                                                promptMessageId: sourcePrompt.id,
                                                isStale: false,
                                            },
                                            data: { isStale: true },
                                        });
                                    }
                                    await tx.message.create({
                                        data: {
                                            id: assistantMessageId,
                                            conversationId,
                                            role: "assistant",
                                            content: storedContent,
                                            status: completionOutcome.status,
                                            modelId: dispatched.modelId,
                                            // The reasoning summary rides in the
                                            // answer's own JSON metadata so a
                                            // reload still shows "Thought for N
                                            // seconds"; no migration, and no
                                            // reader of this column sends it on
                                            // (lib/chatReasoningDisplay.ts).
                                            searchMetadata: withStoredReasoning(
                                                reasoningEffort
                                                    ? { ...webSearchExecution, reasoningEffort: { requested: reasoningEffort, applied: appliedEffort ?? "default" } }
                                                    : webSearchExecution,
                                                reasoningRelay?.snapshot() ?? null
                                            ),
                                            // Spread, so an answer with no
                                            // bundle writes neither column
                                            // and both stay NULL (§22).
                                            ...contextAttribution,
                                        },
                                    });
                                    // Owner-only: which project sources this
                                    // answer was given (excerpts and tool reads).
                                    // Not in share snapshots or exports; opening
                                    // one re-checks access.
                                    if (verifiedContext?.project) {
                                        const receiptSources = projectReceiptSources({
                                            references: verifiedContext.projectReferenceSources,
                                            materials: verifiedContext.projectMaterialSources,
                                            tools: projectTools?.sources() ?? [],
                                        });
                                        if (receiptSources.length > 0) {
                                            await tx.projectAnswerReceipt.create({
                                                data: {
                                                    messageId: assistantMessageId,
                                                    userId: session!.user!.id,
                                                    projectId: verifiedContext.project.projectId,
                                                    sources: receiptSources.slice(0, 40),
                                                },
                                            });
                                        }
                                    }
                                    if (providerContext) {
                                        await tx.messageProviderContext.create({
                                            data: {
                                                messageId: assistantMessageId,
                                                modelId: dispatched.modelId,
                                                provider: dispatched.provider,
                                                responseMessages:
                                                    providerContext.messages,
                                            },
                                        });
                                    }
                                    /*
                                      The artifact rows, in the same
                                      transaction as the message they belong
                                      to. Either the answer and its files are
                                      both there or neither is -- there is no
                                      state in which a download card points at
                                      a message that was never written.

                                      The bytes are already in storage. That
                                      order is the one this domain chose (see
                                      lib/generatedArtifactStorage.ts): an
                                      object with no row is reclaimable by a
                                      sweep, a row with no object is a broken
                                      download button.
                                    */
                                    if (artifactCollector && !artifactCollector.isEmpty) {
                                        await persistArtifactRows(tx, {
                                            messageId: assistantMessageId,
                                            conversationId,
                                            userId: session!.user!.id,
                                            stored: artifactCollector.stored,
                                            failed: artifactCollector.failed,
                                        });
                                    }
                                    // With the answer, so a regeneration that
                                    // finishes after a reload is still recorded.
                                    await markMessagesSuperseded(tx, conversationId, supersedesMessageIds);
                                    if (durableAttempt && durableFinalCheckpoint) {
                                        /*
                                          `length` is the attempt's only
                                          "incomplete" marker: the
                                          ChatResponseAttempt CHECK allows a
                                          completed row stop, length,
                                          content_filter or tool_call, and the
                                          recovery client binds a completed
                                          attempt's `length` to the Message's
                                          `incomplete` status. It therefore
                                          also stands for a provider that broke
                                          off. Neither row records *why* an
                                          answer is incomplete, so a reloaded
                                          one says only that it did not finish
                                          (chat.responseUnfinishedNotice); the
                                          live stream's trailer carries the
                                          precise reason.
                                        */
                                        const normalizedFinishReason =
                                            completionOutcome.status === "incomplete"
                                                ? "length"
                                                : finishReason === "content-filter"
                                                  ? "content_filter"
                                                  : finishReason === "tool-calls"
                                                    ? "tool_call"
                                                    : "stop";
                                        await terminalChatResponseAttempt(
                                            {
                                                userId: durableAttempt.userId,
                                                assistantMessageId:
                                                    durableAttempt.assistantMessageId,
                                                ownerId: durableAttempt.ownerId,
                                                expectedRevision:
                                                    durableFinalCheckpoint.revision,
                                                status: "completed",
                                                finalContent:
                                                    durableFinalCheckpoint.partialContent,
                                                actualModelId: dispatched.modelId,
                                                provider: dispatched.provider,
                                                finishReason: normalizedFinishReason,
                                                ...(completionOutcome.status === "normal" && dispatched.continuationSource?.sourceId &&
                                                    dispatched.continuationSource.sourceConversationDigest &&
                                                    dispatched.continuationSource.sourceDigestVersion !== undefined ? {
                                                    continuationSourcePlan: serializeContinuationSourcePlan({
                                                        plan: dispatched.continuationSource.plan,
                                                        sourceId: dispatched.continuationSource.sourceId,
                                                        sourceConversationDigest: dispatched.continuationSource.sourceConversationDigest,
                                                        sourceDigestVersion: dispatched.continuationSource.sourceDigestVersion,
                                                        attempt: {
                                                            assistantMessageId: durableAttempt.assistantMessageId,
                                                            sourceUserMessageId: durableAttempt.sourceUserMessageId,
                                                            attemptIndex: dispatched.attemptIndex,
                                                            actualModelId: dispatched.modelId,
                                                            provider: dispatched.provider,
                                                        },
                                                    }),
                                                } : {}),
                                            },
                                            tx
                                        );
                                    }
                                });
                                /*
                                  A transient database failure here used to
                                  lose an answer the user had already read
                                  (and paid for). It is run again, up to twice
                                  -- but a failed COMMIT leaves its outcome
                                  unknown, so before each re-run the Message is
                                  looked up: this turn's own row, with this
                                  turn's own body and model, means the earlier
                                  try landed and nothing is written twice.
                                */
                                await runRetryableDatabaseWrite({
                                    write: writeAssistantMessage,
                                    committed: async () => {
                                        const landed = await prisma.message.findFirst({
                                            where: {
                                                id: assistantMessageId,
                                                conversationId,
                                                role: "assistant",
                                            },
                                            select: { content: true, modelId: true },
                                        });
                                        return (
                                            landed !== null &&
                                            landed.content === storedContent &&
                                            landed.modelId === dispatched.modelId
                                        );
                                    },
                                    onRetry: ({ attempt, error }) => {
                                        const metadata = databaseErrorMetadata(error);
                                        console.warn(
                                            JSON.stringify({
                                                event: "assistant_message_persist_retry",
                                                traceId,
                                                modelId: dispatched.modelId,
                                                attempt,
                                                errorName: metadata.errorName,
                                                errorCode: metadata.errorCode ?? null,
                                                driverKind: metadata.driverKind ?? null,
                                                driverCode: metadata.driverCode ?? null,
                                                timestamp: new Date().toISOString(),
                                            })
                                        );
                                    },
                                });
                                messageCommitted = true;
                                durableAttempt = null;
                                durableCheckpointWriter = null;
                                if (artifactCollector && !artifactCollector.isEmpty) {
                                    // Read back rather than assumed: the
                                    // failed rows were created without
                                    // caller-supplied ids, and the card the
                                    // user reloads into has to be addressable
                                    // by the same id the card they are looking
                                    // at already carries.
                                    const persistedRows =
                                        await prisma.messageArtifact.findMany({
                                            where: { messageId: assistantMessageId },
                                            select: { id: true, ordinal: true, parentArtifactId: true, lineageId: true },
                                        });
                                    artifactsForTrailer =
                                        artifactCollector.withPersistedIds(persistedRows);
                                }
                                // The rows are committed, so the objects they
                                // point at must survive the release below.
                                artifactsPersisted = true;
                                // Memory from this conversation's new
                                // messages: queued after the commit, never
                                // awaited, so the answer is not held for it.
                                // A project conversation and an ordinary Chat
                                // one each have their own operator switch, off
                                // by default; the Chat path decides everything
                                // else (locks, temporary, memory off) itself.
                                if (session?.user?.id && conversationId) {
                                    const ownerId = session.user.id;
                                    if (verifiedContext?.project) {
                                        void enqueueNativeProjectExtraction({ userId: ownerId, conversationId })
                                            .catch((error) => logRequestError("project_memory_enqueue_failed", traceId, error));
                                    } else {
                                        void enqueueNativeChatExtraction({ userId: ownerId, conversationId })
                                            .catch((error) => logRequestError("chat_memory_enqueue_failed", traceId, error));
                                    }
                                }
                            } catch (error) {
                                logRequestError(
                                    "assistant_message_persist_failed",
                                    traceId,
                                    error,
                                    dispatched.modelId
                                );
                                /*
                                  Three outcomes, and only one of them may
                                  delete anything: committed (only the
                                  read-back after it failed), known not
                                  committed (the commit check found no row),
                                  and unknown (the check itself failed --
                                  `DatabaseWriteOutcomeUnknownError`).
                                */
                                const outcomeUnknown =
                                    !messageCommitted &&
                                    error instanceof DatabaseWriteOutcomeUnknownError;
                                if (messageCommitted) {
                                    // The Message and its rows exist, so their
                                    // objects stay and the answer is saved;
                                    // the cards keep the ids they had.
                                    artifactsPersisted = true;
                                } else if (outcomeUnknown) {
                                    /*
                                      The transaction may have committed, and
                                      its rows may point at these objects:
                                      nothing is deleted on a guess. If it did
                                      not commit, the orphan sweep removes
                                      them later -- it deletes only objects
                                      older than ARTIFACT_ORPHAN_TTL_MS that no
                                      MessageArtifact row references
                                      (lib/generatedArtifactStorage.ts). The
                                      cards are still dropped: a download
                                      button for a row that may not exist is
                                      worse than none, and a reload shows them
                                      if it does.
                                    */
                                    artifactsPersisted = true;
                                    artifactsForTrailer = [];
                                    messagePersistOutcomeUnknown = true;
                                    if (!durableAttempt) answerPersistence = "unknown";
                                } else {
                                    /*
                                      The message did not land, so nothing can
                                      ever reach these objects: no row
                                      references them and no route accepts a
                                      key. Reclaimed now, and swept later if
                                      this fails too.

                                      The cards are dropped from the trailer in
                                      the same breath. Showing a download
                                      button for a file whose row does not
                                      exist would be the one failure this
                                      feature must not have.
                                    */
                                    await artifactCollector?.discard();
                                    artifactsForTrailer = [];
                                    // A turn without an attempt row has no
                                    // other way to tell the browser: the
                                    // answer it is showing will be gone on
                                    // reload.
                                    if (!durableAttempt) answerPersistence = "not_saved";
                                }
                                // A file-only answer whose save outcome is
                                // known: committed keeps its charge, a
                                // rollback delivered nothing. An unknown
                                // outcome is decided below.
                                if (fileOnlyAnswer && !outcomeUnknown) {
                                    await settleAnswer(messageCommitted ? settledAs : "empty");
                                }
                                if (durableAttempt && durableFinalCheckpoint) {
                                    // Billing has already settled above and is
                                    // intentionally not rolled back with the
                                    // local Message transaction. Persist the
                                    // failure immediately outside that aborted
                                    // transaction so recovery never advertises
                                    // an active attempt until lease expiry.
                                    //
                                    // For an unknown outcome this CAS also
                                    // decides it. The Message transaction
                                    // carries this attempt's own terminal CAS,
                                    // so the attempt can still take `failed`
                                    // only if that transaction did not commit;
                                    // if it did, the row is `completed` and
                                    // this is refused, and the attempt row --
                                    // which the browser reads when the stream
                                    // breaks without a signed failure -- tells
                                    // the truth either way.
                                    try {
                                        await terminalChatResponseAttempt({
                                            userId: durableAttempt.userId,
                                            assistantMessageId:
                                                durableAttempt.assistantMessageId,
                                            ownerId: durableAttempt.ownerId,
                                            expectedRevision:
                                                durableFinalCheckpoint.revision,
                                            status: "failed",
                                            finalContent:
                                                durableFinalCheckpoint.partialContent,
                                            actualModelId: dispatched.modelId,
                                            provider: dispatched.provider,
                                            finishReason: "error",
                                            failureCode: "internal_error",
                                        });
                                    } catch (casError) {
                                        // Refused: the Message transaction
                                        // committed and closed the attempt, so
                                        // the file was delivered (or the CAS
                                        // itself failed, and the outcome stays
                                        // unknown with the file kept).
                                        if (fileOnlyAnswer) await settleAnswer(settledAs);
                                        throw casError;
                                    }
                                    if (outcomeUnknown) {
                                        // Not committed after all: known now.
                                        messagePersistOutcomeUnknown = false;
                                        artifactsPersisted = false;
                                        await artifactCollector?.discard();
                                    }
                                    // The attempt is failed: a file-only
                                    // answer delivered nothing.
                                    if (fileOnlyAnswer) await settleAnswer("empty");
                                    durableAttempt = null;
                                    durableCheckpointWriter = null;
                                    throw error;
                                }
                            }
                        } else if (artifactCollector?.stored.length) {
                            /*
                              A turn that stored a file and has no
                              conversation to write it to.

                              Reported as empty by the branch below, and it
                              keeps no file: there is no message for the row
                              to reference, so the object would be
                              unreachable from the moment it was written. A
                              turn that has a conversation keeps its file even
                              with no text (`deliveredFiles` above). The event
                              is logged separately because it is the one shape
                              where a successful generation is deliberately
                              thrown away.
                            */
                            console.warn(
                                JSON.stringify({
                                    event: "generated_artifact_discarded_empty_answer",
                                    traceId,
                                    conversationId,
                                    modelId: dispatched.modelId,
                                    artifacts: artifactCollector.stored.length,
                                    timestamp: new Date().toISOString(),
                                })
                            );
                            await artifactCollector.discard();
                            artifactsForTrailer = [];
                        }
                        // A file-only answer that reached here was saved, or
                        // its outcome is unknown and its file is kept for a
                        // reload to show; a rollback settled above as empty.
                        if (fileOnlyAnswer) await settleAnswer(settledAs);
                        // A delivered file is not an empty answer: no
                        // provider failure, no error report, no failed
                        // attempt.
                        const isEmptyResponse = !answerDelivered;
                        let streamErrorReport: ReturnType<
                            typeof issueStreamErrorReport
                        > = null;
                        let attachmentRejected = false;
                        /*
                          One terminal transition per attempt. When this turn
                          wrote a Message (`attemptTerminalWithMessage`) -- a
                          failure card with no text included -- the Message
                          transaction closed the attempt, or its failure path
                          did; nothing here may close it again. This is only
                          for an empty turn with nothing to save whose
                          settlement could not write its own `failed`.
                        */
                        if (
                            isEmptyResponse &&
                            !attemptTerminalWithMessage &&
                            durableAttempt &&
                            durableFinalCheckpoint
                        ) {
                            await terminalChatResponseAttempt({
                                userId: durableAttempt.userId,
                                assistantMessageId:
                                    durableAttempt.assistantMessageId,
                                ownerId: durableAttempt.ownerId,
                                expectedRevision: durableFinalCheckpoint.revision,
                                status: "failed",
                                finalContent: durableFinalCheckpoint.partialContent,
                                actualModelId: dispatched.modelId,
                                provider: dispatched.provider,
                                finishReason: "error",
                                failureCode: completionError
                                    ? "provider_unavailable"
                                    : "internal_error",
                            });
                            durableAttempt = null;
                            durableCheckpointWriter = null;
                        }
                        if (isEmptyResponse) {
                            const finishReasonCode = String(
                                rawFinishReason || finishReason || "unknown"
                            )
                                .replace(/[^A-Za-z0-9_.-]/g, "_")
                                .toUpperCase()
                                .slice(0, 40);
                            // The provider's own HTTP error, when it sent one,
                            // is the cause; the SDK's "no output" is the symptom.
                            const emptyCause = emptyResponseCause({
                                completionError,
                                observedStreamError,
                                finishReasonCode,
                                carriedFiles: nativeFilePartCount > 0,
                            });
                            if (latency.dimensions.mode === "manual" && latency.dimensions.product === "chat") {
                                console.info(JSON.stringify({
                                    event: "chat_manual_empty_response",
                                    traceId,
                                    provider: dispatched.provider,
                                    modelId: dispatched.modelId,
                                    ...emptyChatObservation({ cause: emptyCause, observedStreamError, finishReason }),
                                }));
                            }
                            const diagnosticCode = emptyCause.diagnosticCode;
                            const completionMetadata = safeErrorMetadata(
                                emptyCause.cause
                            );
                            attachmentRejected = emptyCause.attachmentRejected;
                            if (attachmentRejected) {
                                console.warn(
                                    JSON.stringify({
                                        event: "chat_attachment_rejected_by_provider",
                                        traceId,
                                        provider: dispatched.provider,
                                        modelId: dispatched.modelId,
                                        httpStatus: completionMetadata.statusCode,
                                        filePartCount: nativeFilePartCount,
                                        timestamp: new Date().toISOString(),
                                    })
                                );
                            }
                            // The server has just judged this turn failed, so a
                            // report of it can be verified like any other
                            // server error (operator decision 2026-11-16).
                            streamErrorReport = issueStreamErrorReport(
                                emptyCause.root,
                                diagnosticCode,
                                emptyCause.cause
                            );
                            // A step guard's own refusal sent nothing to the
                            // provider, so it says nothing about the provider's
                            // or the model's health.
                            if (!localRefusal) try {
                                await recordProviderFailure(
                                    dispatched.provider,
                                    diagnosticCode,
                                    {
                                        modelId: dispatched.modelId,
                                        phase: "stream",
                                        traceId,
                                        errorName:
                                            completionMetadata.name ||
                                            "EmptyResponse",
                                        errorCode:
                                            completionMetadata.code ||
                                            finishReasonCode,
                                        httpStatus:
                                            completionMetadata.statusCode,
                                        retryable:
                                            completionMetadata.isRetryable,
                                    }
                                );
                                // A file the provider would not read says
                                // nothing about the model's health.
                                if (!attachmentRejected) {
                                    await recordModelFailure(
                                        dispatched.modelId,
                                        dispatched.provider,
                                        diagnosticCode
                                    );
                                }
                            } catch (error) {
                                logRequestError(
                                    "provider_empty_response_record_failed",
                                    traceId,
                                    error,
                                    dispatched.modelId
                                );
                            }
                        } else if (providerInterrupted && !localRefusal) {
                            // The same record a provider stream that threw
                            // mid-answer gets in the catch below: it is that
                            // event, reported through the finish reason.
                            const interruptionMetadata = safeErrorMetadata(
                                interruptionCause
                            );
                            const interruptionCode = interruptionCause
                                ? providerDiagnosticCode(
                                      "AI_STREAM_FAILED",
                                      interruptionCause
                                  )
                                : "AI_STREAM_FAILED.INTERRUPTED";
                            try {
                                await recordProviderFailure(
                                    dispatched.provider,
                                    interruptionCode,
                                    {
                                        modelId: dispatched.modelId,
                                        phase: "stream",
                                        traceId,
                                        errorName: interruptionMetadata.name,
                                        errorCode: interruptionMetadata.code,
                                        httpStatus: interruptionMetadata.statusCode,
                                        retryable: interruptionMetadata.isRetryable,
                                    }
                                );
                                await recordModelFailure(
                                    dispatched.modelId,
                                    dispatched.provider,
                                    interruptionCode
                                );
                            } catch (error) {
                                logRequestError(
                                    "provider_failure_record_failed",
                                    traceId,
                                    error,
                                    dispatched.modelId
                                );
                            }
                        } else {
                            try {
                                await recordProviderSuccess(
                                    dispatched.provider
                                );
                                await recordModelSuccess(dispatched.modelId);
                            } catch (error) {
                                logRequestError(
                                    "provider_success_record_failed",
                                    traceId,
                                    error,
                                    dispatched.modelId
                                );
                            }
                        }
                        // Sent as one final out-of-band chunk rather than a
                        // second request or a response header -- the tool
                        // result/source parts this depends on only resolve
                        // once the whole turn settles, and this is the only
                        // delivery path that also reaches guest sessions
                        // (their messages are never persisted for a re-fetch).
                        enqueueSafely(
                            controller,
                            buildChatStreamTrailerChunk({
                                searchMetadata: webSearchExecution,
                                ...(reasoningEffort ? { appliedReasoningEffort: appliedEffort ?? "default" } : {}),
                                ...(continuation.receipt ? { continuationReceipt: deliveryReceipt({ ...continuation.receipt, attempt: dispatched.attemptIndex }) } : {}),
                                completion: completionOutcome,
                                // Absent, not empty, on a turn with no files:
                                // an older client ignores the key and a turn
                                // that made nothing says nothing.
                                ...(artifactsForTrailer.length
                                    ? { artifacts: artifactsForTrailer }
                                    : {}),
                                ...(streamErrorReport
                                    ? { errorReport: streamErrorReport }
                                    : {}),
                                ...(attachmentRejected
                                    ? { failure: { kind: "attachment_rejected" as const } }
                                    : {}),
                                ...(answerPersistence ? { persistence: answerPersistence } : {}),
                            })
                        );
                        closeSafely(controller);
                        await releaseSafely();
                        return;
                    }
                    // An empty delta shows nothing and changes nothing. Return
                    // before it can stop the first-token watchdog: a provider
                    // that sends one and then stalls must still meet the
                    // deadline instead of hanging with the keepalive stopped.
                    // `pull` is called again for the next chunk.
                    if (value.length === 0) return;
                    generatedText += value;
                    if (continuation.receipt?.status === "unknown") continuation.receipt.status = "dispatched";
                    // The user is about to see something, so the first-token
                    // deadline is over -- for this attempt and for the turn:
                    // §7 forbids a fallback once a visible token has gone
                    // out, so nothing can put this turn back into the wait.
                    // The keepalive writer stays, and from here writes only
                    // on provider evidence (see `startFirstTokenWatch`).
                    visibleTokenEmitted = true;
                    clearFirstTokenDeadline();
                    if (!enqueueSafely(controller, value)) {
                        await cancelTurnSafely("response stream is no longer open");
                        return;
                    }
                    lastVisibleWriteAt = Date.now();
                    // After the enqueue, not before it: a chunk the closed
                    // response refused never reached the stream, and a first
                    // token recorded for it would feed the Router's TTFT
                    // signal a time for an answer nobody was sent.
                    firstVisibleTokenAt ??= new Date();
                    latency.content();
                    // Checkpoint only bytes the browser was successfully
                    // offered. The writer coalesces chunks and applies owner,
                    // revision and database-clock lease CAS.
                    durableCheckpointWriter?.observe(generatedText);
                } catch (error) {
                    const wasAlreadyCancelled = streamState !== "open";
                    if (
                        wasAlreadyCancelled ||
                        isClosedStreamControllerError(error)
                    ) {
                        if (!wasAlreadyCancelled) {
                            logRequestError(
                                "ai_stream_lifecycle_closed",
                                traceId,
                                error,
                                dispatched.modelId
                            );
                        }
                        await cancelTurnSafely(error);
                        return;
                    }
                    const errorMetadata = safeErrorMetadata(error);
                    const diagnosticCode = providerDiagnosticCode(
                        "AI_STREAM_FAILED",
                        error
                    );
                    logRequestError(
                        "ai_stream_failed",
                        traceId,
                        error,
                        dispatched.modelId
                    );
                    /*
                      An open provider stream is not proof that everything that
                      fails during it is the provider's.

                      A tool running inside the stream writes generated files to
                      object storage, and a bucket failure there arrives here
                      looking exactly like a mid-stream provider fault. Rooted
                      as `AI_STREAM_FAILED` it would count against the provider
                      -- the same misattribution the outer catch was fixed for,
                      one layer down. The typed error is what tells them apart.

                      The same goes for the completion handling that runs
                      after the provider's stream reported done: a refused
                      attempt CAS or a database error in the final
                      checkpoint, the settlement or the Message write is this
                      application's, and was being filed as a provider and a
                      model failure (always `phase: "read"`).
                    */
                    /*
                      A storage refusal at the Message write
                      (`MESSAGE_STORAGE_QUOTA_EXCEEDED`) is this application's
                      too: the provider finished and was paid, and only the
                      save was refused (chat-durable-draft-and-attempt-recovery.md
                      section 7: a local persistence refusal is never provider
                      evidence). `apiSecurityResponse` is the module's own test
                      for its error class.
                    */
                    const completionFailureIsLocal =
                        providerStreamFinished &&
                        (error instanceof ChatAttemptCasError ||
                            error instanceof DatabaseWriteOutcomeUnknownError ||
                            isDatabaseError(error) ||
                            apiSecurityResponse(error) !== null);
                    const streamFailureIsLocal =
                        isStorageError(error) ||
                        isChatLocalFailure(error) ||
                        toolLoopRefusal(error) !== null ||
                        completionFailureIsLocal ||
                        error instanceof ResearchPreviewBudgetExhaustedError ||
                        error instanceof ResearchPreviewUsageUnknownError ||
                        error instanceof ResearchPreviewMissingReportError ||
                        error instanceof ResearchPreviewRunStoppedError;
                    const researchStopReason =
                        error instanceof ResearchPreviewBudgetExhaustedError
                            ? "budget_exhausted"
                            : error instanceof ResearchPreviewUsageUnknownError
                              ? "usage_unknown"
                              : error instanceof ResearchPreviewMissingReportError
                                ? error.stopReason
                                : error instanceof ResearchPreviewRunStoppedError
                                  ? error.stopReason
                                : null;
                    if (researchStopReason) {
                        console.info(
                            JSON.stringify({
                                event: "research_preview_stopped",
                                traceId,
                                modelId: dispatched.modelId,
                                stopReason: researchStopReason,
                                timestamp: new Date().toISOString(),
                            })
                        );
                    }
                    if (streamFailureIsLocal) {
                        logRequestError(
                            "chat_local_failure",
                            traceId,
                            error,
                            dispatched.modelId,
                            {
                                failureLayer: isStorageError(error)
                                    ? "storage"
                                    : "application",
                                phase: completionFailureIsLocal
                                    ? "persistence"
                                    : "stream",
                                storageStatus: storageErrorStatus(error),
                            }
                        );
                    }
                    try {
                        if (!streamFailureIsLocal) {
                            await recordProviderFailure(
                                dispatched.provider,
                                diagnosticCode,
                                {
                                    modelId: dispatched.modelId,
                                    phase: "stream",
                                    traceId,
                                    errorName: errorMetadata.name,
                                    errorCode: errorMetadata.code,
                                    httpStatus: errorMetadata.statusCode,
                                    retryable: errorMetadata.isRetryable,
                                }
                            );
                            await recordModelFailure(
                                dispatched.modelId,
                                dispatched.provider,
                                diagnosticCode
                            );
                        }
                    } catch (recordError) {
                        logRequestError(
                            "provider_failure_record_failed",
                            traceId,
                            recordError,
                            dispatched.modelId
                        );
                    }
                    // §7's automatic fallback, and the last thing tried
                    // before the turn ends. After the health records, so a
                    // provider that failed is counted as having failed
                    // whether or not another model rescued the answer -- the
                    // fallback is a recovery for the user, not an amnesty for
                    // the provider. Off by default; see lib/autoFallbackGate.
                    if (
                        await attemptFallback(
                            controller,
                            error,
                            providerStreamFinished ? "completion" : "read"
                        )
                    ) {
                        // The response is now being served by another model.
                        // The next pull() reads from its stream.
                        return;
                    }
                    // Same reason as the cancelled paths: the provider errored
                    // mid-stream, so the normalizer never ran and nobody
                    // counted the searches it may already have executed. The
                    // user-ledger fields are left alone -- only the provider
                    // ledger is told that the count is unknown rather than
                    // zero.
                    const refusedUsage = refusalSettlementUsage(toolLoopRefusal(error));
                    let researchFailureUsage: NonNullable<
                        Parameters<typeof settleSafely>[1]
                    > = {};
                    if (isResearchPreview) {
                        if (error instanceof ResearchPreviewUsageUnknownError) {
                            researchFailureUsage = {
                                inputTokens: budget.inputTokens,
                                outputTokens: budget.reservedOutputTokens,
                                usageFromProvider: false,
                            };
                        } else {
                            try {
                                const usage = await dispatched.stream.usage;
                                researchFailureUsage = {
                                    providerCalls: await providerCallUsage(dispatched.stream),
                                    inputTokens: usage.inputTokens,
                                    cachedInputTokens:
                                        usage.inputTokenDetails.cacheReadTokens,
                                    cacheWriteInputTokens:
                                        usage.inputTokenDetails.cacheWriteTokens,
                                    outputTokens: usage.outputTokens,
                                    reasoningTokens:
                                        usage.outputTokenDetails.reasoningTokens,
                                    usageFromProvider: true,
                                };
                            } catch {
                                researchFailureUsage = {
                                    inputTokens: budget.inputTokens,
                                    outputTokens: budget.reservedOutputTokens,
                                    usageFromProvider: false,
                                };
                            }
                        }
                    } else if (
                        (error instanceof LongContextToolLoopLimitError ||
                            (error as { cause?: unknown } | null)?.cause instanceof
                                LongContextToolLoopLimitError) &&
                        longContextLoopStep &&
                        dispatched.attemptIndex === 0 &&
                        longContextLoopStep.spent().steps > 0
                    ) {
                        // A long-context tool loop stopped before a call that
                        // would not fit: that call was never sent, so the
                        // finished calls are the provider's whole cost,
                        // recorded as such. The failed turn's credits follow
                        // the failure rule. Any other failure may have a call
                        // in flight and takes the general path in settleSafely.
                        const spent = longContextLoopStep.settlementUsage(
                            longContextLoopStep.spent().outputTokens
                        );
                        researchFailureUsage = {
                            inputTokens: spent.inputTokens,
                            cachedInputTokens: spent.cachedInputTokens,
                            cacheWriteInputTokens: spent.cacheWriteInputTokens,
                            outputTokens: spent.outputTokens,
                            providerCalls: spent.providerCalls,
                            // An unreported call filled in at its allowance is
                            // an estimate, recorded as one.
                            usageFromProvider: spent.measured,
                        };
                    } else if (refusedUsage) {
                        // A flat-budget tool loop refused its next call before
                        // sending it: the finished calls are the provider cost.
                        researchFailureUsage = refusedUsage;
                    }
                    await settleSafely(
                        "failed",
                        {
                            ...researchFailureUsage,
                            searchQueriesObserved: false,
                        },
                        // What was observed, not what was decided. See
                        // `lastStreamFailure`.
                        lastStreamFailure
                            ? {
                                  outcome: lastStreamFailure.observedOutcome,
                                  failureLayer: lastStreamFailure.failureLayer,
                                  errorClass: lastStreamFailure.errorClass,
                              }
                            : undefined
                    );
                    // The failed turn's error report, on the same terms as the
                    // empty answer's. A Research Preview stop is a limit doing
                    // its job, not a failure to report.
                    // No signed failure for a durable answer whose save is
                    // still unknown: the stream breaks bare, so the browser
                    // reads the attempt row (lib/chatStreamReattach.ts), which
                    // ends `completed` with the Message or `failed` without.
                    const streamErrorReport = researchStopReason || messagePersistOutcomeUnknown
                        ? null
                        : issueStreamErrorReport(
                              "AI_STREAM_FAILED",
                              diagnosticCode,
                              error,
                              streamFailureIsLocal
                                  ? isStorageError(error)
                                      ? "storage"
                                      : "application"
                                  : null
                          );
                    if (
                        streamErrorReport &&
                        enqueueSafely(
                            controller,
                            buildChatStreamTrailerChunk({
                                searchMetadata: null,
                                errorReport: streamErrorReport,
                            })
                        )
                    ) {
                        // Nothing may write after the trailer, and the error
                        // waits for the pull that follows it.
                        stopFirstTokenWatch();
                        pendingStreamError = { error };
                        await releaseSafely();
                        return;
                    }
                    errorSafely(controller, error);
                    await releaseSafely();
                }
            },

            async cancel(reason) {
                await cancelTurnSafely(reason);
            },
        });

        const headers = new Headers({
            "Content-Type": "text/plain; charset=utf-8",
            // Keep both policy branches literal. The repository cache audit
            // deliberately reads route source without executing it, so a
            // conditional expression here hid both declarations from the
            // guard even though runtime behavior was correct.
            "Cache-Control": "private, no-store, no-transform",
            "X-Request-ID": traceId,
            ...(durableAttempt ? { "X-Chat-Response-Mode": "stream" } : {}),
        });
        if (!durableAttempt) {
            headers.set("Cache-Control", "no-cache, no-transform");
        }
        const latencyToken = createResponseLatencyToken(traceId, latency.dimensions.product,
            latency.dimensions.mode === "auto" ? "auto" : latency.dimensions.mode === "manual" ? "manual" : "unknown");
        if (latencyToken) headers.set("X-Response-Latency-Token", latencyToken);
        // §13.4: how many memories this answer was given, counted by the
        // server. A header rather than something in the stream, because the
        // stream is the answer itself and the count has to be available
        // before the first token — and because a count folded into the body
        // is a count the client could be talked into computing. Absent, not
        // zero, when memory played no part: §13.4 forbids a misleading
        // indication, and "0 memories used" on a request that never had any
        // is one.
        if (memoryUsedCount > 0) {
            headers.set("X-Chat-Memory-Used", String(memoryUsedCount));
        }
        // §14.3, on exactly the memory header's terms: sent only above zero,
        // so the renderer is never handed a number it must know not to show.
        // A separate header rather than a combined one because the two are
        // separate facts -- an answer can carry either, both or neither, and
        // one field would have to encode "absent" twice.
        if (knowledgeChunkCount > 0) {
            headers.set("X-Chat-Knowledge-Used", String(knowledgeChunkCount));
        }
        // Which model answered, on a turn Auto routed. A header rather than
        // something in the body for the same reason as the memory count: the
        // client needs it before the first token, and the badge on the reply
        // is what makes the toggle's promise -- "the one that answered is
        // shown on the reply" -- keepable.
        //
        // Absent on a manual turn, and absent on an Auto turn that fell back:
        // a header there would claim a routing decision that did not happen.
        // The reason is the Router's own fixed identifier, so the client
        // localises it and nothing derived from the turn crosses the wire.
        if (autoRouted && autoRecord) {
            headers.set("X-Chat-Routed-Model", effectiveModelId);
            headers.set("X-Chat-Routed-Reason", autoRecord.selectionReason);
            if (autoRewrite) {
                // The user's own words restated, back to the same user, so the
                // reply can say how Auto read the message. base64url: a header
                // carries no raw non-ASCII text.
                headers.set(
                    "X-Chat-Auto-Rewrite",
                    Buffer.from(autoRewrite, "utf8").toString("base64url")
                );
            }
        }
        // These content-free facts describe the server-consumed decision.
        // They carry no proposal text and grant no authority to a later send.
        if (refinerExecution) {
            headers.set("X-Prompt-Refiner-Execution", refinerExecution.applied ? "applied" : "original");
            headers.set("X-Prompt-Refiner-Mode", refinerExecution.mode);
        }
        if (accessGrant.setCookie) {
            headers.append("Set-Cookie", accessGrant.setCookie);
        }
        // The Turnstile grant cookie is appended by POST() on every return
        // path, success and failure alike -- adding it here as well would
        // send it twice.

        const response = new Response(
            protectedStream.pipeThrough(new TextEncoderStream()),
            { headers }
        );
        // Only once the Response exists, because everything above it can still
        // throw and an unpublished stream is never pulled. After this the
        // stream's own release paths are the ones that free the slot.
        leaseOwnership = chatLeaseStreamPublished(leaseOwnership);
        return response;
        };
        return await executeTurn(llmPick, routerCallOutcome, preparedContinuation);
    } catch (error: unknown) {
        // executeTurn owns these mutations; TypeScript does not propagate closure
        // assignments into the caller's catch control-flow graph.
        mcpConnector = mcpConnector as Awaited<ReturnType<typeof buildMcpChatTools>> | null;
        stopLeaseHeartbeat = stopLeaseHeartbeat as (() => void) | null;
        durableAttempt = durableAttempt as DurableAttempt | null;
        presearchForSettlement = presearchForSettlement as ReturnType<typeof buildAppManagedWebSearchTool> | null;
        refusalSubjectForLog = refusalSubjectForLog as RefusalSubject | null;
        // A setup failure still drains the check before releasing its reservation.
        if (providerBudgetNotice) await providerBudgetNotice;
        mcpConnector?.cancel();
        /*
          The last catch, and the one that used to get this wrong.

          Three questions, in this order, and only the third may touch provider
          health:

            1. Was this raised on our side of the provider boundary? A
               `ChatLocalFailure` says so by its type. Storage, database and
               application faults answer here and go no further -- a 404 from a
               bucket is not evidence about a model.
            2. Did a provider call actually start? `providerCall` is null until
               `beginProviderCall` constructs the record, so this is a fact
               about what ran rather than about which fields happen to be set.
            3. Only then: record the failure the way this route always has.

          `dispatchProviderForLog` is deliberately no longer consulted for the
          decision. It names the provider this turn *would have* used and is
          set the moment the model resolves, which is why reading it as
          "a provider was called" turned every pre-dispatch fault into that
          provider's outage.
        */
        const localFailure = isChatLocalFailure(error)
            ? error
            : isStorageError(error)
              ? new ChatLocalFailure(
                    "storage",
                    "attachment_read",
                    localDiagnosticCode(
                        "storage",
                        classifyStorageError(error).toUpperCase(),
                        storageErrorStatus(error)
                    ),
                    { cause: error, storageStatus: storageErrorStatus(error) }
                )
              : null;
        // The browser left before any provider call: the user stopped a turn
        // that had not started, which is a cancellation, not an application
        // fault. Recording it as `application/request_failed` filed every
        // early Stop as a failed turn in the attempt record and the daily
        // failed-settlement review. Nothing is charged either way: a
        // cancelled turn with no output settles at zero credits.
        const clientGaveUp =
            req.signal.aborted && !providerCall && !localFailure;
        stopLeaseHeartbeat?.();
        const orphanedLease = chatLeaseToReleaseOnUnwind(leaseOwnership);
        if (orphanedLease) {
            leaseOwnership = chatLeaseReleased();
            await releaseChatAccess(orphanedLease.leaseId, {
                traceId,
                reason: orphanedLease.reason,
            });
        }
        if (guestAutoRun && !guestAutoRun.unknownMarked) {
            if (
                guestAutoRun.conversionStarted &&
                !guestAutoRun.converted &&
                !guestAutoRun.conversionKnownRolledBack
            ) {
                // A lost conversion response may already have replaced the
                // prehold with an exact reservation. Expiry or this unwind is
                // not proof that it did not, so retain the hold for read-only
                // reconciliation and never retry the paid path.
                await retainGuestAutoUnknown(
                    guestAutoRun,
                    "conversion"
                );
                usageReservation = null;
            } else if (guestAutoRun.converted && providerCall) {
                // Once a provider call starts, a thrown request cannot prove
                // whether the provider accepted it. Preserve the converted
                // exact hold and stop; a second authority cannot reopen this
                // logical Guest turn.
                await retainGuestAutoUnknown(
                    guestAutoRun,
                    "provider_dispatch"
                );
                usageReservation = null;
            } else if (!guestAutoRun.converted) {
                // Every paid boundary is still known and undispatched here.
                // The Refiner may have settled independently; only the Guest
                // Chat credit hold is returned. A release failure is not proof
                // that the write did not commit, so the shared helper performs
                // one content-free receipt read and converts an unconfirmed
                // result into the terminal unknown response below.
                await releaseKnownUndispatchedGuestAutoPrehold();
            }
        }
        if (durableAttempt) {
            try {
                const checkpoint = durableCheckpointWriter
                    ? await durableCheckpointWriter.flush("")
                    : {
                          revision: durableAttempt.revision,
                          partialContent: durableAttempt.partialContent,
                      };
                await terminalChatResponseAttempt({
                    userId: durableAttempt.userId,
                    assistantMessageId: durableAttempt.assistantMessageId,
                    ownerId: durableAttempt.ownerId,
                    expectedRevision: checkpoint.revision,
                    // An early Stop ends the saved attempt as cancelled too,
                    // matching its reservation and routing attempt.
                    status: clientGaveUp ? "cancelled" : "failed",
                    finalContent: checkpoint.partialContent,
                    actualModelId: dispatchModelIdForLog ?? null,
                    provider: dispatchProviderForLog ?? null,
                    finishReason: clientGaveUp ? "cancelled" : "error",
                    failureCode: clientGaveUp
                        ? null
                        : providerCall
                          ? "provider_unavailable"
                          : "request_refused",
                });
            } catch (attemptError) {
                logRequestError(
                    "chat_durable_attempt_terminal_failed",
                    traceId,
                    attemptError,
                    dispatchModelIdForLog
                );
            } finally {
                durableAttempt = null;
                durableCheckpointWriter = null;
            }
        }
        // The request failed before the stream owned it, so the attempt was
        // prepared and never produced an answer. `failed_pre_token` rather
        // than `not_dispatched`: this path is reached both before and after
        // the provider call, and claiming nothing was sent when it may have
        // been is the misrepresentation §5 forbids. Left `pending` it would be
        // an attempt the reliability numbers cannot classify at all.
        //
        // CHAT-LATENCY-01. A turn that got as far as a reservation or a
        // dispatch record and then failed before a response stream existed
        // still has a duration. A request refused earlier (auth, rate limit,
        // credits) is not a turn and writes no timing line.
        // A client that gives up before any header arrives is a 499 in the platform logs and, with no
        // reservation yet, used to leave nothing here. Say how far the turn got and which step it was in,
        // whether or not a reservation exists. Not a turn timing line: it never records a latency sample.
        if (req.signal.aborted && !turnTimingLogged) {
            try {
                console.info(JSON.stringify({
                    event: "chat_prestream_abort_timing",
                    traceId,
                    modelId: dispatchModelIdForLog ?? null,
                    ...latency.prestream(),
                    timestamp: new Date().toISOString(),
                }));
            } catch {
                // Diagnostics only.
            }
        }
        if ((dispatchRecord || usageReservation) && !turnTimingLogged) {
            turnTimingLogged = true;
            // An early Stop is a cancelled turn, not a failed one, in the
            // latency samples as everywhere else.
            const beforeStreamOutcome = clientGaveUp ? "cancelled" : "failed_before_stream";
            latency.finish(beforeStreamOutcome, dispatchModelIdForLog ?? null, dispatchProviderForLog ?? null);
            logChatTurnTiming({
                search: searchObservation?.summary(null),
                presearchPreparationArm,
                traceId,
                modelId: dispatchModelIdForLog ?? null,
                provider: dispatchProviderForLog ?? null,
                mode: latency.dimensions.mode,
                outcome: beforeStreamOutcome,
                requestReceivedAt,
                firstVisibleChunkAt: null,
                endedAt: Date.now(),
            });
        }
        if (dispatchRecord && clientGaveUp) {
            await completeInstrumentedDispatch(dispatchRecord, {
                outcome: "cancelled",
                settlementOutcome: "cancelled",
            });
            dispatchRecord = null;
        }
        if (dispatchRecord) {
            await completeInstrumentedDispatch(dispatchRecord, {
                outcome: "failed_pre_token",
                // `provider` only when a provider was actually called. A turn
                // that failed reading an attachment out of object storage was
                // filed here as a provider failure, and
                // docs/policy/tomverse-chat-routing.md §8's recovery reads
                // this column to decide which model to move conversations to
                // -- so a bucket's 404 was moving traffic off a model that had
                // done nothing.
                failureLayer: localFailure
                    ? localFailure.layer === "storage"
                        ? "storage"
                        : "application"
                    : providerCall
                      ? "provider"
                      : "application",
                errorClass: "request_failed",
                settlementOutcome: "failed",
            });
            dispatchRecord = null;
        }
        if (usageReservation && !guestAutoRun?.unknownMarked) {
            try {
                const providerUsageSnapshot =
                    dispatchProviderForLog === "perplexity"
                        ? await consumePerplexityUsage(traceId)
                        : null;
                const presearchSnapshot = presearchForSettlement?.session.snapshot();
                await settleChatUsage(usageReservation, {
                    inputTokens: 0,
                    outputTokens: 0,
                    outcome: clientGaveUp ? "cancelled" : "failed",
                    ...(presearchSnapshot && presearchSnapshot.backendRequestCount > 0 ? {
                        searchBackendRequestCount: presearchSnapshot.succeededRequestCount,
                        // Successful responses have exact cost. A thrown/aborted
                        // backend response may have been served: retain its hold.
                        searchQueriesObserved: presearchSnapshot.succeededRequestCount === presearchSnapshot.backendRequestCount,
                    } : {}),
                }, {
                    providerUsageSnapshot,
                });
                usageReservation = null;
            } catch (settlementError) {
                logRequestError(
                    "chat_usage_refund_failed",
                    traceId,
                    settlementError,
                    dispatchModelIdForLog
                );
            }
        }
        if (dispatchProviderForLog === "perplexity") {
            discardPerplexityUsage(traceId);
        }
        if (error instanceof ChatAttemptIdentityConflictError) {
            return tracedJsonError(
                "This response identity is already bound to another request.",
                error.code,
                409,
                traceId
            );
        }
        if (error instanceof ChatAttemptCapacityError) {
            return tracedJsonError(
                error.message,
                error.code,
                error.status,
                traceId
            );
        }
        if (error instanceof ChatSourceMessageMismatchError) {
            return tracedJsonError(
                "The persisted source message does not match this Chat request.",
                error.code,
                error.status,
                traceId
            );
        }
        if (error instanceof ChatAttemptScopeError) {
            return tracedJsonError(
                "The persisted Chat turn could not be found.",
                error.code,
                409,
                traceId
            );
        }
        if (error instanceof ChatAttemptCasError) {
            return tracedJsonError(
                "The response attempt changed before dispatch.",
                error.code,
                409,
                traceId
            );
        }
        if (guestAutoRun?.unknownMarked) {
            // The error response is the browser's stop signal. Confirm the
            // content-free durable receipt once before returning it; absence
            // or a read failure is still unknown and must never turn into a
            // retryable refusal. A later reconciliation owns that decision.
            if (!guestAutoRun.unknownReceiptChecked) {
                try {
                    const receipt = await readGuestAutoCreditState({
                        subjectKey: guestAutoRun.access.subjectKey,
                        authorityId:
                            guestAutoRun.binding.authority.authorityId,
                    });
                    if (receipt?.status !== "guest_auto_unknown") {
                        logRequestError(
                            "guest_auto_unknown_receipt_unconfirmed",
                            traceId,
                            new Error("Guest Auto unknown receipt was not confirmed."),
                            dispatchModelIdForLog
                        );
                    }
                } catch (receiptError) {
                    logRequestError(
                        "guest_auto_unknown_receipt_read_failed",
                        traceId,
                        receiptError,
                        dispatchModelIdForLog
                    );
                }
            }
            return tracedJsonError(
                "Guest Smart Adaptive could not verify this turn. No retry was attempted.",
                "GUEST_AUTO_OUTCOME_UNKNOWN",
                503,
                traceId
            );
        }
        const securityResponse = apiSecurityResponse(error);
        if (securityResponse) {
            securityResponse.headers.set("X-Request-ID", traceId);
            securityResponse.headers.set("Cache-Control", "private, no-store");
            rejectionsToLog.set(securityResponse, {
                code: (error as ApiSecurityError).code,
                status: securityResponse.status,
            });
            return securityResponse;
        }
        const accessError = chatErrorResponse(error);
        if (accessError) {
            // Its own record, because it qualifies for neither of the two this
            // route already writes: the code is not a cost-safety code, so the
            // log below skips it, and the throw is before `acquireChatAccess`,
            // so no limit-decision row exists for it either. Awaited so the row
            // is written before the response goes out, and never throwing, so
            // recording a refusal cannot become a second one.
            await recordWebSearchCostRefusal(error, {
                traceId,
                phase: "chat_reservation",
                subjectKey: refusalSubjectForLog?.subjectKey ?? null,
                userId: refusalSubjectForLog?.userId ?? null,
                plan: refusalSubjectForLog?.plan ?? null,
                models: dispatchModelIdForLog
                    ? [
                          {
                              modelId: dispatchModelIdForLog,
                              provider: dispatchProviderForLog ?? "",
                          },
                      ]
                    : [],
            });
            if (
                error instanceof ChatAccessError &&
                isChatCostSafetyCode(error.code)
            ) {
                console.warn(
                    JSON.stringify({
                        event: "chat_cost_safety_rejected",
                        phase: "chat_request",
                        traceId,
                        code: error.code,
                        status: error.status,
                        modelId: dispatchModelIdForLog,
                        ...(error.details || {}),
                        timestamp: new Date().toISOString(),
                    })
                );
            } else if (error instanceof ChatAccessError) {
                rejectionsToLog.set(accessError, {
                    code: error.code,
                    status: error.status,
                    details: error.details,
                });
            }
            accessError.headers.set("X-Request-ID", traceId);
            // Chat errors can contain account-scoped quota and recovery
            // state. They are never reusable by a shared cache.
            accessError.headers.set("Cache-Control", "private, no-store");
            if (error instanceof ChatAccessError) {
                // Limit/entitlement rejections are reportable too; the grant
                // signs the trace but records no new evidence row -- the
                // existing limit-decision events are the record for these.
                const grant = issueChatErrorReportGrant({
                    traceId,
                    routeClass: "chat",
                    errorCode: error.code,
                    httpStatus: error.status,
                    /*
                      An attachment refusal is a storage fact, and the evidence
                      row has to say so.

                      This is the row a person reads after reporting the trace.
                      Left without a layer it reads as an unclassified chat
                      failure beside a provider and a model id, which is how
                      `AI_REQUEST_FAILED.NotFound` was read as two providers
                      being down. `retryable: false` for the same reason: the
                      object is gone, and re-sending the identical request
                      re-reads the identical 404.
                    */
                    ...(error.code === ATTACHMENT_UNAVAILABLE_CODE
                        ? {
                              phase: "attachment_read",
                              failureLayer: "storage",
                              storageStatus: 404,
                              retryable: false,
                          }
                        : error.code === "GUEST_ATTACHMENT_EXPIRED"
                          ? {
                                phase: "attachment_read",
                                failureLayer: "storage",
                                storageStatus: 404,
                                retryable: false,
                            }
                          : error.code === "ATTACHMENT_TEXT_TOO_LARGE" ||
                              error.code === "CHAT_INPUT_TOKEN_LIMIT"
                            ? {
                                  // Ours, and the same request is refused again.
                                  phase: "request_size",
                                  failureLayer: "application",
                                  retryable: false,
                              }
                            : {}),
                });
                if (grant.errorReportToken) {
                    accessError.headers.set(
                        ERROR_REPORT_TOKEN_HEADER,
                        grant.errorReportToken
                    );
                }
            }
            return accessError;
        }

        /*
          A transient database refusal before any provider was called.

          This used to fall into the unclassified branch below and answer 500
          CHAT_APPLICATION_ERROR with `retryable: false`, in Korean, for what
          was a connection that did not open or a deadlock Postgres broke. The
          request is safe to send again here, and only here:

            * `providerCall` is null, so nothing left this process for a
              provider and nothing can be paid for twice;
            * the usage reservation, lease and durable attempt of this request
              were unwound above (a settle that itself failed is logged and
              left to the reservation sweeper, as before).

          After a provider call began, a database error keeps its old shape: the
          outcome of that turn is not known, so it is never advertised as
          retryable. The browser sends the request once more with a new answer
          id, because the attempt unwound above is terminal.

          What the request spent before the answer model decides whether a
          resend is allowed. `costlyWorkStarted` excludes it for work that is
          settled, billed per page or submitted outside: the pre-answer web
          search (its own request count, the same one failure settlement
          charges), a paid OCR page and a Deep Research submission
          (`paidExternalWorkStarted`).

          Auto's router, its image-intent classification and the location
          decision riding on the router are NOT in that set, on purpose. They
          are small internal calls that are never billed to the user, and the
          browser resends once, so the most a resend adds is one more router
          call. Excluding them would drop nearly every Auto turn (the default)
          from the fix, since the reservation and durable-attempt steps where
          the database blinks come after the router. Prompt Refiner
          consumption, MCP connector setup, storage reads and the context
          bundle are database or free calls: a resend repeats no spend.
        */
        const costlyWorkStarted =
            (paidExternalWorkStarted as boolean) ||
            (presearchForSettlement?.session.snapshot().backendRequestCount ?? 0) > 0;
        const transientDatabaseError = providerCall || costlyWorkStarted
            ? null
            : isRetryableDatabaseError(error)
              ? error
              : localFailure &&
                  localFailure.layer !== "storage" &&
                  isRetryableDatabaseError(localFailure.cause)
                ? localFailure.cause
                : null;
        if (transientDatabaseError) {
            logRequestError(
                "chat_database_temporarily_unavailable",
                traceId,
                transientDatabaseError,
                dispatchModelIdForLog,
                { failureLayer: "application", phase: "request" }
            );
            const unavailable = tracedJsonError(
                "The service is temporarily unavailable. Please try again shortly.",
                DATABASE_TEMPORARILY_UNAVAILABLE_CODE,
                503,
                traceId,
                { retryAfterSeconds: DATABASE_RETRY_AFTER_SECONDS },
                {
                    phase: "request",
                    failureLayer: "application",
                    provider: dispatchProviderForLog,
                    modelId: dispatchModelIdForLog,
                    error: transientDatabaseError,
                    retryable: true,
                }
            );
            unavailable.headers.set(
                "Retry-After",
                String(DATABASE_RETRY_AFTER_SECONDS)
            );
            return withoutRejectionLine(unavailable);
        }

        if (localFailure) {
            logRequestError(
                "chat_local_failure",
                traceId,
                localFailure.cause ?? localFailure,
                dispatchModelIdForLog,
                {
                    failureLayer: localFailure.layer,
                    phase: localFailure.phase,
                    diagnosticCode: localFailure.diagnosticCode,
                    storageStatus: localFailure.storageStatus,
                }
            );
            return withoutRejectionLine(tracedJsonError(
                localFailure.layer === "storage"
                    ? "The attachment storage could not be read. Please try again shortly."
                    : "The request could not be processed.",
                localFailure.layer === "storage"
                    ? ATTACHMENT_STORAGE_UNAVAILABLE_CODE
                    : "CHAT_APPLICATION_ERROR",
                localFailure.layer === "storage" ? 503 : 500,
                traceId,
                undefined,
                {
                    phase: localFailure.phase,
                    failureLayer: localFailure.layer,
                    storageStatus: localFailure.storageStatus,
                    // Named, but never as the subject: an operator reading the
                    // evidence row has to be able to see which model the turn
                    // was for without the row claiming that model failed.
                    provider: dispatchProviderForLog,
                    modelId: dispatchModelIdForLog,
                    error: localFailure.cause ?? localFailure,
                    retryable: localFailure.layer === "storage" ? null : false,
                }
            ));
        }

        const providerError = isProviderRequestFailure(error) ? error.reason : error;
        // An early Stop writes only its own `chat_cancelled_before_dispatch`
        // line below; it is not an AI request failure.
        if (!clientGaveUp) {
            logRequestError(
                "ai_request_failed",
                traceId,
                providerError,
                dispatchModelIdForLog
            );
        }
        if (providerCall) {
            try {
                const errorMetadata = safeErrorMetadata(providerError);
                const diagnosticCode =
                    providerError instanceof ChatAccessError
                        ? providerError.code
                        : providerDiagnosticCode("AI_REQUEST_FAILED", providerError);
                await recordProviderFailure(
                    dispatchProviderForLog,
                    diagnosticCode,
                    {
                        modelId: dispatchModelIdForLog,
                        phase: "request",
                        traceId,
                        errorName: errorMetadata.name,
                        errorCode: errorMetadata.code,
                        httpStatus: errorMetadata.statusCode,
                        retryable: errorMetadata.isRetryable,
                    }
                );
                await recordModelFailure(
                    dispatchModelIdForLog,
                    dispatchProviderForLog,
                    diagnosticCode
                );
            } catch (recordError) {
                logRequestError(
                    "provider_failure_record_failed",
                    traceId,
                    recordError,
                    dispatchModelIdForLog
                );
            }
        } else {
            /*
              Nothing was dispatched, so nothing about a provider was learned.

              This is the branch that catches a fault nobody wrapped -- a bug
              in preparation, a library that throws a plain Error. It is
              recorded as application-layer rather than left to the provider
              path, because "we do not know what this was" and "the provider is
              down" are different claims and only one of them is true here.
            */
            logRequestError(
                clientGaveUp ? "chat_cancelled_before_dispatch" : "chat_unclassified_local_failure",
                traceId,
                providerError,
                dispatchModelIdForLog,
                { failureLayer: clientGaveUp ? "none" : "application", phase: "request" }
            );
            if (clientGaveUp) {
                // Nobody is reading this; it exists so the trace does not
                // claim an application fault. A 499 code outside the
                // recordable set writes no TraceErrorEvidence or Sentry event.
                return withoutRejectionLine(tracedJsonError(
                    "The request was cancelled.",
                    "CHAT_REQUEST_CANCELLED",
                    499,
                    traceId,
                    undefined,
                    {
                        phase: "request",
                        failureLayer: null,
                        provider: dispatchProviderForLog,
                        modelId: dispatchModelIdForLog,
                        retryable: false,
                    }
                ));
            }
            return withoutRejectionLine(tracedJsonError(
                "The request could not be processed.",
                "CHAT_APPLICATION_ERROR",
                500,
                traceId,
                undefined,
                {
                    phase: "request",
                    failureLayer: "application",
                    provider: dispatchProviderForLog,
                    modelId: dispatchModelIdForLog,
                    error: providerError,
                    retryable: false,
                }
            ));
        }

        return withoutRejectionLine(tracedJsonError(
            "The AI response could not be generated.",
            "AI_PROVIDER_ERROR",
            500,
            traceId,
            undefined,
            {
                phase: "request",
                failureLayer: "provider_request",
                provider: dispatchProviderForLog,
                modelId: dispatchModelIdForLog,
                error: providerError,
            }
        ));
    }
}
