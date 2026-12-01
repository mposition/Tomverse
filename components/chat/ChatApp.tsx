"use client";

import { reasoningEffortCopy } from "@/lib/reasoningEffortCopy";
import type { ExplicitReasoningEffort } from "@/lib/reasoningEffort";
import { hasJourneySource, journeyObservationEpoch, observeJourneyDispatch, observeJourneyReply } from "@/lib/connectedJourneyAnalytics";

import { CONTINUATION_RECEIPT_HEADER, receiptForAttempt, type ContinuationReceipt } from "@/lib/continuationReceipt";

import { PASSAGE_HEADER } from "@/lib/continuationPassages";
import type { ChatPanelLocationIntent, RouterLocationTurn } from "@/lib/chatLocationClient";
import { selectedMcpConnection } from "@/lib/mcpConnectorSelection";
import { answerCreditsConversationId, createAnswerCreditWatches } from "@/lib/chatAnswerCreditsClient";

import { reviewProviderTranscript } from "@/lib/reviewProviderTranscript";
import { chatLocationSession, readRouterLocationRequest, requireRouterLocationVersion } from "@/lib/chatLocationClient";
import { ROUTER_LOCATION_ROUTE } from "@/lib/chatRouterLocationProtocol";
import { requestChatLocationIntent } from "@tomverse/api-client";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type MouseEventHandler,
} from "react";
import {
  ChatMessageList,
  SendEchoTurn,
  type SendEcho,
} from "@/components/chat/ChatMessageList";
import { VoiceConversationHistory } from "@/components/chat/VoiceConversationHistory";
import { Message, type ChatAttachment } from "@/components/chat/types";
import { chatReviewHandoffFor } from "@/lib/chatReviewHandoff";
import { useSession } from "next-auth/react";
import { useLanguage } from "@/components/LanguageProvider";
import { useGuestVerification } from "@/components/chat/GuestVerificationProvider";
import { isGuestVerificationError } from "@/components/chat/guestVerificationFailure";
import { guestVerificationFailureKey } from "@/components/chat/guestVerificationCopy";
import { useModelCatalog } from "@/components/ModelCatalogProvider";
import { ArrowUp, PauseCircle } from "lucide-react";
import {
  formatChatCostSafetyDetails,
  isChatCostSafetyCode,
} from "@/lib/chatCostSafetyCore";
import { useIsMobileShell } from "@/components/chat/useIsMobileShell";
import {
  getChatEnterKeyAction,
  isComposingKeydown,
} from "@/lib/chatKeyboardPolicy";
import type { WebSearchMode, WebSearchToggleMode } from "@/lib/appDefaults";
import { prepareChatContextBundle } from "@/lib/chatContextBundleClient";
import { projectReferenceFields } from "@/lib/projectReferences";
import { createClientLatency } from "@/lib/responseLatencyClient";
import { boundedLatencyMs } from "@/lib/responseLatencyStages";
import type { ClientLatencyFailure, ClientLatencyStages } from "@/lib/responseLatencyCore";
import { decideBundleStaleRecovery } from "@/lib/chatContextBundleRecovery";
import { parseChatStreamTrailer } from "@/lib/webSearchStreamTrailer";
import type { WebSearchExecution } from "@/lib/webSearchExecutionNormalizer";
import {
  guestMessagesConversationPrefix,
  guestMessagesStorageKey,
} from "@/lib/guestConversationStorage";
import {
  toChatRequestMessage,
  toGuestPersistableMessage,
} from "@/lib/chatMessageSerialization";
import {
  ERROR_CLASSIFICATION_SOURCE,
  ERROR_REPORT_TOKEN_HEADER,
  TRACE_PROVENANCE,
  type MessageErrorReportContext,
} from "@/lib/errorReportContract";
import { researchRunMessage } from "@/lib/researchPreviewRunClient";
import type { ResearchPreviewRunDto } from "@/lib/researchPreviewRunTypes";
import { discardResponseBody } from "@/lib/discardResponseBody";
import { fitChatRequestTranscript } from "@/lib/chatRequestLimits";
import { readBrowserTimeZone } from "@/lib/chatCurrentDatePrompt";
import {
  armSupersede,
  beginReplacement,
  canResendQuestion,
  lastReplaceableTurn,
  parkReplacement,
  rememberSupersededMessages,
  restoreGuestSuperseded,
  settleParkedReplacement,
  takeArmedSupersede,
  withoutSuperseded,
} from "@/lib/chatSupersededTurns";
import type { ChatContentState } from "@/lib/chatContentState";
import type { ModelRuntimeStatus } from "@/lib/chatRuntimeStatus";
import { consumeChatStream } from "@/lib/chatStreamConsumer";
import { CHAT_REASONING_DISPLAY_HEADER } from "@/lib/chatReasoningDisplay";
import {
  decideChatStreamReattach,
  handOffInterruptedChatAttempt,
  isDurableChatStreamResponse,
  isInterruptedChatAttempt,
  pendingInterruptedChatAttempts,
  recoveredPartialText,
  settleInterruptedChatAttempt,
  shouldApplyPolledPartial,
  watchInterruptedChatAttempts,
  type ChatStreamInterruption,
} from "@/lib/chatStreamReattach";
import {
  imageEditSourceRefusalCode,
  readChatImageTurnRef,
  readChatImageTurnRequest,
  readRefusedReviewPanelAnswer,
} from "@/lib/chatImageTurnCore";
import type { ChatImageTurnRequest } from "@/lib/chatImageTurnCore";
import type { ReviewImageTurns } from "@/lib/reviewImageTurn";
import { reviewWorkspaceCopy } from "@/lib/reviewWorkspaceCopy";
import {
  answeringModelId,
  CHAT_WELCOME_MESSAGE_ID as WELCOME_MESSAGE_ID,
  recoveryPromptForMessage,
  chatSendErrorCopyKey,
  requestTranscriptForScope,
  transcriptMessagesForScope,
  type ChatRecoveryPrompt,
} from "@/lib/chatTranscriptRecovery";
import {
  classifyChatAbort,
  createChatLivenessWatchdog,
  type ChatLivenessExpiry,
  type ChatTimeoutErrorCode,
} from "@/lib/chatStreamLiveness";
import {
  abortChatRuntime,
  abortChatRuntimeRun,
  advanceChatRuntimeRevision,
  beginChatRuntimeRun,
  chatRuntimeIdentityKey,
  chatRuntimeKey,
  captureChatRuntimeCompleteView,
  claimChatRuntimeLoad,
  claimChatRuntimeRefresh,
  endChatRuntimeRun,
  getChatRuntimeLastPrompt,
  getChatRuntimeRevision,
  getChatRuntimeServerSnapshot,
  getChatRuntimeAbortCause,
  getChatRuntimeSnapshot,
  hasResumedChatRuntimeJob,
  isChatRuntimeLoadInFlight,
  isChatRuntimeStreaming,
  isCurrentChatRuntimeLoad,
  markChatRuntimeJobResumed,
  ownsChatRuntimeTranscript,
  releaseChatRuntimeLoad,
  restoreChatRuntimeCompleteViewForSend,
  setChatRuntimeLastPrompt,
  settleChatRuntimeLoad,
  subscribeChatRuntime,
  writeChatRuntimeMessages,
} from "@/lib/chatStreamRuntime";
import {
  isActiveChatResponseAttempt,
  mergeChatResponseAttempts,
  mergeServerTranscriptIntoLocal,
  messageFromChatResponseAttempt,
  parseCompletedChatResponseMessage,
  parseMessageSaveMapping,
  parsePublicChatResponseAttempt,
  replaceAttemptBackedMessage,
  type PublicChatResponseAttempt,
} from "@/components/chat/chatDurableRecoveryClient";
import { dispatchAppToast } from "@/lib/appToast";
import {
  gapFilledModelTranscript,
  mergeGuestTranscripts,
} from "@/lib/chatTranscriptGapFill";
import type { PromptRefinerProductChatDecision } from
  "@/lib/promptRefinerProductApiContract";
import {
  promptRefinerAllowsAutomaticChatRecovery,
} from
  "@/components/chat/promptRefinerProductClient";
import type { ChatWorkspaceProduct } from "@/lib/chatProductUiCopy";
import {
  guestAutoRetryMetadata,
  isGuestAutoRetryBlocked,
  type GuestAutoRetryMetadata,
} from "@/lib/guestAutoRetry";
import {
  CHAT_SEND_LOCALIZED_ATTACHMENT_CODES,
  chatAttachmentErrorCopyKey,
} from "@/lib/chatAttachmentErrorCopy";
import {
  isTransientDatabaseCode,
  transientDatabaseRetryDelayMs,
  waitForTransientRetry,
} from "@/lib/databaseError";

const processedPromptKeys = new Set<string>();
// One image-turn request plus two re-asks under the same answer id.
const CHAT_IMAGE_TURN_ATTEMPTS = 3;
const DURABLE_ATTEMPT_POLL_INTERVAL_MS = 1_000;
const DURABLE_ATTEMPT_MAX_POLL_MS = 5 * 60 * 1_000;
/** How long one tab keeps polling a Deep Research job before it says so and stops. */
const DEEP_RESEARCH_MAX_POLL_MS = 45 * 60 * 1_000;
/**
 * How long the tab must have been away before coming back re-reads the
 * server's transcript. Shorter than this is a click elsewhere, not a day
 * spent on another device.
 */
const TRANSCRIPT_REFRESH_MIN_AWAY_MS = 10_000;
const DURABLE_ATTEMPT_MAX_BACKOFF_MS = 15_000;

type ChatAppRetryPrompt = NonNullable<
  ReturnType<typeof getChatRuntimeLastPrompt>
> & GuestAutoRetryMetadata;

const getChatAppRetryPrompt = (runtimeKey: string) =>
  getChatRuntimeLastPrompt(runtimeKey) as ChatAppRetryPrompt | null;

// The greeting bubble an empty conversation renders. It is UI, not
// transcript: it is never persisted, and it must never be sent to
// /api/chat. Doing so put an assistant turn ahead of the first user turn,
// which Perplexity's async deep-research endpoint rejects outright
// ("user or tool message(s) should alternate with assistant message(s)")
// and every other provider merely pays for as a wasted input turn.
const isTranscriptMessage = (message: Message) =>
  message.id !== WELCOME_MESSAGE_ID;

/**
 * This model's guest transcript with the turns it never answered filled from
 * the conversation's other guest transcripts. `null` when there is nothing to
 * merge, so the caller keeps its ordinary single-transcript path.
 *
 * Only this model's own transcript and those of models no other panel shows
 * are read: a model another panel still shows keeps its questions and
 * answers there, including a follow-up asked of it alone.
 */
function guestTranscriptWithCarriedAnswers(
  conversationId: string,
  modelId: string,
  ownSaved: string | null,
  otherPanelModelIds: readonly string[]
): Message[] | null {
  const shownElsewhere = new Set(otherPanelModelIds);
  const prefix = guestMessagesConversationPrefix(conversationId);
  const parse = (raw: string | null, keyModelId: string): Message[] => {
    if (!raw) return [];
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return (parsed as Message[])
        .filter((message) => message && message.id !== WELCOME_MESSAGE_ID)
        // Older guest answers were stored without a model id; the key says
        // whose they are.
        .map((message) =>
          message.role === "assistant" && !message.modelId
            ? { ...message, modelId: keyModelId }
            : message
        );
    } catch {
      return [];
    }
  };
  const others: Message[][] = [];
  try {
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (!key || !key.startsWith(prefix)) continue;
      const keyModelId = key.slice(prefix.length);
      if (!keyModelId || keyModelId === modelId || shownElsewhere.has(keyModelId)) {
        continue;
      }
      const transcript = parse(localStorage.getItem(key), keyModelId);
      if (transcript.length > 0) others.push(transcript);
    }
  } catch {
    return null;
  }
  if (others.length === 0) return null;
  const own = parse(ownSaved, modelId);
  return gapFilledModelTranscript(
    mergeGuestTranscripts([own, ...others]),
    modelId,
    otherPanelModelIds
  );
}

type ChatAppProps = {
  chatLocationIntentEnabled?: boolean;
  voiceHistoryRevision?: number;
  /** Product chrome that owns this panel's account and purchase returns. */
  currentProduct?: ChatWorkspaceProduct;
  modelId: string;
  transcriptScope?: "model" | "conversation";
  reviewProvider?: string;
  /**
   * The models the other panels of this conversation show. Their answers stay
   * in their own panels; only an answer no panel shows is carried into this
   * one (lib/chatTranscriptGapFill.ts).
   */
  otherPanelModelIds?: readonly string[];
  onRestorePrompt?: (prompt: ChatRecoveryPrompt) => void;
  /** Chat: send a failed reply's question again without touching the draft. */
  onRetryPrompt?: (prompt: ChatRecoveryPrompt) => void;
  /** Chat: open a Review draft prefilled from one answer's question. */
  /** `reattachFile`: the answer's own turn sent one readable document (lib/chatReviewHandoff.ts). */
  onCompareInReview?: (seed: string, options?: { reattachFile: boolean }) => void;
  onCompareContinuationInReview?: (assistantMessageId: string) => void;
  /** Chat: new conversation from an answer; the page leaves on success. */
  onBranchFromAnswer?: (messageId: string) => Promise<void>;
  initialConversationId?: string | null;
  /**
   * The question a composer send is still preparing, drawn at the bottom of
   * this panel until `promptPayload` replaces it with the real turn.
   */
  sendEcho?: SendEcho | null;
  promptPayload?: {
    submittedAtMonotonicMs?: number;
    preparationTimings?: ClientLatencyStages;
    preparationReadyAtMonotonicMs?: number;
    sourcePassages?: string;
    preparedLocationIntent?: ChatPanelLocationIntent;
    routerLocationTurn?: RouterLocationTurn;
    id: string;
    text: string;
    chatId: string;
    userMessageId: string;
    /** True only after the account Message receipt/mapping was accepted. */
    messageWasDurablySaved: boolean;
    /** Conversation-selection epoch at acceptance; independent of identity. */
    conversationSelectionTicket: number;
    /** Identity/session epoch that owned the accepted send. */
    identityEpoch: number;
    /**
     * The models this send was actually made for. A panel only auto-sends a
     * payload that names its own model: the payload outlives the send that
     * created it, so a model swapped into a panel afterwards would otherwise
     * pick it up and replay the previous question -- against a selection the
     * server has not been told about yet (MODEL_NOT_SELECTED), consuming an
     * admission slot the preflight never reserved for it.
     */
    modelIds: string[];
    attachments: ChatAttachment[];
    researchDurable?: boolean;
    researchMode?: "preview";
    reasoningEffort?: import("@/lib/reasoningEffort").ExplicitReasoningEffort;
    /** Study mode was on when this question was sent (lib/chatStudyPrompt.ts). */
    studyMode?: boolean;
    deepResearchDepth?: "quick" | "standard" | "deep";
    /**
     * Web search for this send only, when the send was made by the web-search
     * offer rather than by the composer. Absent on every ordinary send, which
     * then reads the conversation's own mode exactly as before.
     */
    webSearchMode?: WebSearchToggleMode;
    /**
     * Concurrency slot this panel was already admitted for by the aggregate
     * comparison preflight. Opaque, signed and single-use server-side; a panel
     * that has none (a retry, a single-model send) simply takes the ordinary
     * per-request admission path.
     */
    admissionToken?: string | null;
    /** Short-lived server authority for one Guest Chat Smart Adaptive turn. */
    guestAutoCapability?: string;
    /**
     * The §10 context bundle this send was priced against. Opaque and
     * single-use per (bundle, model); absent means the request was priced
     * with no memory context, and the server then sends none.
     */
    contextBundle?: string | null;
    /** Project search-hit refs attached to this question (at most 8). */
    projectReferences?: string[];
    /**
     * Whether that bundle covers this panel alone or a whole comparison.
     * It decides what a stale bundle may do about itself, and only the step
     * that prepared the context knows which it issued.
     */
    contextLayout?: "single" | "comparison";
    /** Opaque reference to a server-held Refiner decision; carries no prompt. */
    promptRefinerDecision?: PromptRefinerProductChatDecision;
    /**
     * Answer this turn with an image instead of text (lib/chatImageTurn.ts):
     * the image-intent triage's models and preset.
     */
    imageTurn?: ChatImageTurnRequest;
    imageTurnsByModel?: ReviewImageTurns;
  } | null;
  /**
   * Asks the shell for a context the whole run can share, after this panel's
   * bundle was refused for drift (§10). The shell prepares once per prompt
   * however many panels ask, so the run ends up on one new snapshot rather
   * than one per panel -- which is the difference between re-preparing the
   * set and the per-panel retry the policy forbids.
   *
   * Resolves to `null` when there is no recovery to offer, and the refusal is
   * then the user's to act on.
   */
  onContextBundleStale?: (input: {
    promptId: string | null;
    modelId: string;
  }) => Promise<string | null>;
  isPanelDisabled?: boolean;
  isGuestMode?: boolean;
  webSearchMode?: WebSearchMode;
  hideModelOnlyInput?: boolean;
  /**
   * The imported half of a continued conversation, for the timeline.
   *
   * Prepended to this panel's own messages rather than drawn beside them:
   * they are the earlier part of the same conversation, and the panel already
   * owns the one scroll container the chat has. Every panel is handed the
   * same transcript, exactly as every panel already shows the same questions
   * -- a comparison shows each model the same history, and an imported
   * history is no different.
   *
   * A view model only. Nothing here is ever saved: the snapshot stays
   * immutable and outside this conversation's storage, and the seed the next
   * turn carries is built server-side from the snapshot, never from what this
   * panel happens to be showing.
   */
  /**
   * Whether this conversation continues an imported one.
   *
   * Separate from `importedTranscript`, and known earlier: the server
   * classified the row before the transcript itself has been read. The panel
   * needs it that early because `useCenteredWelcome` hides an empty panel's
   * message list entirely -- correct for a conversation with nothing in it,
   * and wrong for a continuation, whose imported half is about to arrive and
   * has to arrive *into* the list rather than replace it.
   */
  hasImportedTranscript?: boolean;
  importedMessages?: Message[];
  /** Provenance and paging for that transcript (`ChatMessageList`). */
  importedTranscript?: {
    contextCard?: React.ReactNode;
    status: "available" | "deleted" | "locked";
    provider: string;
    importedAt: string;
    olderCount: number;
    onLoadOlder?: () => void;
    loadingOlder?: boolean;
    /** Imported turns below the loaded window (after opening at a search hit). */
    newerCount?: number;
    onLoadNewer?: () => void;
    loadingNewer?: boolean;
    /** Scroll to and focus this `imported:` message once it is rendered. */
    focusRequest?: { messageId: string; nonce: number } | null;
    /** Called once the requested message has been scrolled to and focused. */
    onFocusApplied?: (nonce: number) => void;
    compareInReview?: { onPress: () => void; pending: boolean; error: string | null };
  };
  useCenteredWelcome?: boolean;
  /**
   * Reports what this panel knows about its own transcript. Three states, not
   * a boolean: "unknown" is what the panel is between mounting and finishing
   * the restore for its current view, and it is the state the shells used to
   * have no way to receive -- so they guessed "empty" and painted the welcome
   * screen over conversations that were still loading. See
   * lib/chatContentState.ts.
   */
  onContentStateChange?: (modelId: string, state: ChatContentState) => void;
  /**
   * Reports this panel's runtime status *and the conversation it belongs to*.
   *
   * The conversation is not decoration: the shells key what they receive by
   * (conversation, model), because a status keyed by model alone let a run
   * started in one conversation disable the composer of another
   * (lib/chatRuntimeStatus.ts).
   */
  onStatusChange?: (
    modelId: string,
    status: ModelRuntimeStatus,
    conversationId: string | null
  ) => void;
  onResponseComplete?: (
    promptId: string | null,
    modelId: string,
    responseText: string,
    searchMetadata?: WebSearchExecution | null
  ) => void;
  /**
   * This panel's turn ended as an error, with the code it ended on.
   *
   * `onResponseComplete` only fires on a turn that produced an answer, so
   * before this the shell could see a run start and never see it stop. The
   * web-search offer needs the difference: a re-run it started that came back
   * `WEB_SEARCH_COST_UNBOUNDED` is a refusal nothing the account can do will
   * change, and one that came back anything else is worth a retry button
   * (`lib/webSearchRetrySuggestion.ts`).
   *
   * Reported for every error status this panel writes, including the ones the
   * user caused (cancelled is not an error and does not fire). The code only
   * -- no message, no trace id, no provider text.
   */
  onTurnError?: (
    promptId: string | null,
    modelId: string,
    errorCode: string
  ) => void;
  onFollowupSent?: (modelId: string) => void;
  onBeforeSend?: (chatId: string) => Promise<boolean>;
  conversationSelectionTicket: number;
  identityEpoch: number;
  /**
   * Reports a durable user Message for which this panel did not start a
   * provider request. The shell owns conversation selection, so it is the
   * only layer that can show the notice on the conversation the Message
   * belongs to instead of leaking it onto whichever conversation is open
   * when an awaited save settles.
   */
  onSavedQuestionNotSent?: (
    identityKey: string,
    identityEpoch: number,
    conversationId: string,
    turnId: string,
    conversationSelectionTicket: number,
    reason: "terminal" | "conversation-left"
  ) => void;
  onDurableUndispatchedAccepted?: (
    identityKey: string,
    identityEpoch: number,
    conversationId: string,
    turnId: string,
    conversationSelectionTicket: number
  ) => boolean;
  onProviderDispatchStarted?: (
    identityKey: string,
    identityEpoch: number,
    conversationId: string,
    promptId: string
  ) => void;
  onRequestCloseModel?: MouseEventHandler<HTMLButtonElement>;
  hasMultipleActiveModels?: boolean;
  currentPlan?: string | null;
  // Bumped by the parent (e.g. a global "stop all" button) to abort this
  // panel's in-flight request, if any. A counter rather than a boolean so
  // every increment reliably re-triggers the effect even if the previous
  // stop request already completed.
  stopSignal?: number;
};

/**
 * UX-021. The follow-up field's accessible name. Kept as an interpolation so
 * the copy stays in `locales/*.ts` -- the model name is the only part that
 * varies, and it is not translated.
 */
const interpolateModelOnlyLabel = (template: string, modelName: string) =>
    template.replace("{model}", modelName);

function ChatAppComponent({
  chatLocationIntentEnabled = true,
  voiceHistoryRevision,
  currentProduct = "review",
  modelId,
  transcriptScope = "model",
  reviewProvider,
  otherPanelModelIds,
  onRestorePrompt,
  onRetryPrompt,
  onCompareInReview,
  onCompareContinuationInReview,
  onBranchFromAnswer,
  initialConversationId = null,
  sendEcho = null,
  promptPayload,
  onContextBundleStale,
  isPanelDisabled = false,
  isGuestMode = false,
  webSearchMode,
  hideModelOnlyInput = false,
  hasImportedTranscript = false,
  importedMessages,
  importedTranscript,
  useCenteredWelcome = false,
  onContentStateChange,
  onStatusChange,
  onResponseComplete,
  onTurnError,
  onFollowupSent,
  onBeforeSend,
  conversationSelectionTicket,
  identityEpoch,
  onSavedQuestionNotSent,
  onDurableUndispatchedAccepted,
  onProviderDispatchStarted,
  onRequestCloseModel,
  hasMultipleActiveModels = false,
  currentPlan,
  stopSignal,
}: ChatAppProps) {
  const { data: session, status } = useSession();
  const sessionUserId = session?.user?.id || null;
  const panelIdentityKey = chatRuntimeIdentityKey(
    isGuestMode
      ? { kind: "guest" }
      : { kind: "account", userId: sessionUserId }
  );
    const { t, lang } = useLanguage();
    // UX-021. Only used to name this panel's follow-up field. Three panels
    // render three of these, so a name that does not say *which* model is the
    // same as no name at all for anyone navigating by form field.
    const { getModel } = useModelCatalog();
  // No panel owns a Turnstile widget any more: verification is a property of
  // the guest session, so the chat shell's single coordinator runs it (and
  // shows it, once, in the shell's own verification surface).
  const { runGuestChatRequest } = useGuestVerification();

  /**
   * This panel's runtime identity: (identity namespace, conversation, model).
   *
   * Everything that has to survive the user walking away -- the transcript, an
   * answer still streaming into it, the controller that stops it -- is held
   * against this key in lib/chatStreamRuntime.ts rather than in this
   * component, because both shells unmount every panel when the conversation
   * changes. Remounting on the same key adopts the run that is already going
   * instead of starting over with nothing.
  */
  const runtimeKey = chatRuntimeKey({
    identityKey: panelIdentityKey,
    conversationId: initialConversationId,
    modelId: reviewProvider ? `@provider:${reviewProvider}` : modelId,
    transcriptScope,
  });
  const subscribeRuntime = useCallback(
    (listener: () => void) => subscribeChatRuntime(runtimeKey, listener),
    [runtimeKey]
  );
  const readRuntime = useCallback(
    () => getChatRuntimeSnapshot(runtimeKey),
    [runtimeKey]
  );
  const runtime = useSyncExternalStore(
    subscribeRuntime,
    readRuntime,
    getChatRuntimeServerSnapshot
  );
  const messages = runtime.messages;
  const sendPreparationsRef = useRef(new Map<string, symbol>());
  const [sendPreparationKeys, setSendPreparationKeys] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const beginSendPreparation = useCallback((key: string) => {
    const preparations = sendPreparationsRef.current;
    if (preparations.has(key) || isChatRuntimeStreaming(key)) return null;
    const token = Symbol("chat-send-preparation");
    preparations.set(key, token);
    setSendPreparationKeys(new Set(preparations.keys()));
    return token;
  }, []);
  const endSendPreparation = useCallback((key: string, token: symbol) => {
    const preparations = sendPreparationsRef.current;
    if (preparations.get(key) !== token) return;
    preparations.delete(key);
    setSendPreparationKeys(new Set(preparations.keys()));
  }, []);
  const [durableAttemptIds, setDurableAttemptIds] = useState<string[]>([]);
  const durableAttemptRevisionsRef = useRef(new Map<string, number>());
  const durableAttemptPollStartedRef = useRef(new Map<string, number>());
  const durableAttemptIdentityRef = useRef(
    new Map<string, {
      conversationId: string;
      sourceUserMessageId: string;
      /**
       * Null for a stream this panel reattached to after it broke: the
       * server may have substituted the model it recorded (a retired model's
       * successor), so the first poll's value is adopted and then held.
       */
      requestedModelId: string | null;
      analyticsPromptId: string | null;
    }>()
  );
  const attemptBackedMessageIdsRef = useRef(new Set<string>());
  const isSending = runtime.isStreaming || durableAttemptIds.length > 0;
  const isSendPreparing = sendPreparationKeys.has(runtimeKey);
  /**
   * The key the *current* view writes to.
   *
   * A run captures its own key when it starts and keeps writing to it, so an
   * answer keeps arriving in the conversation it was sent in even after this
   * panel has been rebuilt for a different one. This ref is only for the
   * handlers that act on whatever is on screen right now.
   */
  const runtimeKeyRef = useRef(runtimeKey);
  useLayoutEffect(() => {
    runtimeKeyRef.current = runtimeKey;
  });
  // Read by the history load, which is keyed on the view and deliberately not
  // re-run when another panel changes model.
  const otherPanelModelIdsRef = useRef(otherPanelModelIds);
  useLayoutEffect(() => {
    otherPanelModelIdsRef.current = otherPanelModelIds;
  });

  useEffect(() => {
    durableAttemptRevisionsRef.current = new Map();
    durableAttemptPollStartedRef.current = new Map();
    durableAttemptIdentityRef.current = new Map();
    attemptBackedMessageIdsRef.current = new Set();
    queueMicrotask(() => setDurableAttemptIds([]));
  }, [runtimeKey]);

  /*
    Streams that broke on this key and were handed to the attempt poller
    instead of ending as an error (lib/chatStreamReattach.ts). Adopted on a
    microtask so the reset above has already run, and again on every
    hand-off. Only an account Chat panel polls; anywhere else the hand-off
    finds no watcher and the turn ends exactly as it did before.
  */
  useEffect(() => {
    if (isGuestMode || transcriptScope !== "conversation") return;
    let active = true;
    const adopt = () => {
      if (!active) return;
      const pending = pendingInterruptedChatAttempts(runtimeKey);
      if (pending.length === 0) return;
      for (const attempt of pending) {
        const id = attempt.assistantMessageId;
        attemptBackedMessageIdsRef.current.add(id);
        if (!durableAttemptIdentityRef.current.has(id)) {
          durableAttemptIdentityRef.current.set(id, {
            conversationId: attempt.conversationId,
            sourceUserMessageId: attempt.sourceUserMessageId,
            requestedModelId: null,
            analyticsPromptId: attempt.analyticsPromptId,
          });
        }
        if (!durableAttemptRevisionsRef.current.has(id)) {
          durableAttemptRevisionsRef.current.set(id, -1);
        }
        if (!durableAttemptPollStartedRef.current.has(id)) {
          durableAttemptPollStartedRef.current.set(id, Date.now());
        }
      }
      setDurableAttemptIds((current) => {
        const missing = pending
          .map((attempt) => attempt.assistantMessageId)
          .filter((id) => !current.includes(id));
        return missing.length > 0 ? [...current, ...missing] : current;
      });
    };
    queueMicrotask(adopt);
    const unwatch = watchInterruptedChatAttempts(runtimeKey, adopt);
    return () => {
      active = false;
      unwatch();
    };
  }, [isGuestMode, runtimeKey, transcriptScope]);
    const isMobileShell = useIsMobileShell();
    const [modelInputs, setModelInputs] = useState<Record<string, string>>({});
    const modelInput = modelInputs[modelId] || "";
    const setModelInput = (value: string) => {
      setModelInputs((current) => ({ ...current, [modelId]: value }));
    };
  
  /** True while an IME composition is in progress in the model-only composer. */
  const isModelInputComposingRef = useRef(false);
  /**
   * Dedupes repeat loads *within this component instance*.
   *
   * The cross-instance half of the same job lives on the runtime record
   * (`isChatRuntimeLoadInFlight`), because a panel that remounts while its
   * history request is still on the wire must not start a second one -- the
   * first will settle the record either way.
   */
  const settledViewKeyRef = useRef<string | null>(null);
  const previousReviewProjectionRef = useRef(reviewProvider);
  const [historyLoadRetry, setHistoryLoadRetry] = useState(0);
  /*
    Bumped when the tab comes back after being away: the next run of the
    history effect re-reads the server's transcript into this key without
    disturbing what is on screen.
  */
  const [transcriptRefreshNonce, setTranscriptRefreshNonce] = useState(0);
  const lastRefreshKeyRef = useRef<string | null>(null);
  const silentRefreshInFlightRef = useRef(false);
  const promptPendingRef = useRef(false);
  /**
   * The send barrier and this panel's current model, read through refs by the
   * auto-send effect below.
   *
   * `onBeforeSend` is redefined on every render of the page component, so
   * depending on it directly would re-run (and therefore cancel) that effect
   * on every parent render -- including while it is waiting on the barrier,
   * which would drop the send it had already claimed. The model ref is how
   * the send re-checks, after the wait, that this panel is still the one the
   * payload was claimed for.
   */
  const onBeforeSendRef = useRef(onBeforeSend);
  const panelModelIdRef = useRef(modelId);
  /*
    Read through a ref for the same reason `onBeforeSend` is: `handleSendPrompt`
    is a `useCallback` whose identity gates the send effect below, and taking a
    dependency on a parent handler that is rebuilt every render would re-arm
    that effect on every render of the page.
  */
  const onTurnErrorRef = useRef(onTurnError);
  const onResponseCompleteRef = useRef(onResponseComplete);
  useLayoutEffect(() => {
    onBeforeSendRef.current = onBeforeSend;
    panelModelIdRef.current = modelId;
    onTurnErrorRef.current = onTurnError;
    onResponseCompleteRef.current = onResponseComplete;
    promptPendingRef.current = Boolean(promptPayload);
  });

  /*
    What a finished answer was charged, asked after once its settlement lands
    (lib/chatAnswerCreditsClient.ts). Read-only; it never touches the charge.

    Only for the conversation this panel shows: the asks stop when the panel
    unmounts or moves to another conversation, and an answer that finishes
    after it has moved on starts none. Through a ref for the same reason as
    the handlers above -- the send callback and the attempt poll read it
    without taking it as a dependency.
  */
  const shownConversationIdRef = useRef(initialConversationId);
  const answerCreditWatchesRef = useRef<ReturnType<typeof createAnswerCreditWatches> | null>(null);
  const followAnswerCreditsRef = useRef<
    (key: string, conversationId: string | null | undefined, answerId: string) => void
  >(() => undefined);
  useLayoutEffect(() => {
    shownConversationIdRef.current = initialConversationId;
    followAnswerCreditsRef.current = (key, conversationId, answerId) => {
      const savedConversationId = answerCreditsConversationId({
        transcriptScope,
        currentProduct,
        isGuestMode,
        conversationId,
      });
      if (!savedConversationId || savedConversationId !== shownConversationIdRef.current) return;
      answerCreditWatchesRef.current ??= createAnswerCreditWatches();
      answerCreditWatchesRef.current.follow({
        conversationId: savedConversationId,
        messageId: answerId,
        onSettled: (settledCredits) =>
          writeChatRuntimeMessages(key, (current) =>
            current.map((message) =>
              message.id === answerId ? { ...message, settledCredits } : message
            )
          ),
      });
    };
  });
  useEffect(() => {
    answerCreditWatchesRef.current ??= createAnswerCreditWatches();
    const watches = answerCreditWatchesRef.current;
    return () => watches.stopAll();
  }, [initialConversationId]);

  // `runtime.isLoaded` is already per (identity, conversation, model): the
  // snapshot a panel reads can only describe the key it asked for, so there is
  // no separate "which view is this?" comparison to get wrong.
  const isCurrentMessageViewLoaded = runtime.isLoaded;

  // Reported in a layout effect, like the content state below and for the same
  // reason: a panel that mounts on a conversation whose answer finished while
  // it was unmounted has to correct the shell's last report *before* the
  // browser paints, or the composer it comes back to is briefly disabled by a
  // run that is no longer happening.
  useLayoutEffect(() => {
    if (isPanelDisabled) {
      onStatusChange?.(modelId, "paused", initialConversationId);
      return;
    }

    if (isSending) {
      onStatusChange?.(modelId, "responding", initialConversationId);
      return;
    }

    // Only the most recent assistant reply should count -- otherwise a
    // successful retry after an earlier failure could never clear the
    // "error"/"cancelled" status, since that old reply never leaves history.
    const lastAssistantMessage = [...messages]
      .reverse()
      .find((message) => message.role === "assistant");
    // A user-stopped response must not read as "idle"/ready: it's what lets
    // a comparison-summary or AI Review request wrongly treat a stopped
    // panel as a real, completed answer.
    const status =
      lastAssistantMessage?.status === "error"
        ? "error"
        : lastAssistantMessage?.status === "cancelled"
          ? "cancelled"
          : "idle";
    onStatusChange?.(modelId, status, initialConversationId);
  }, [
    initialConversationId,
    isPanelDisabled,
    isSending,
    messages,
    modelId,
    onStatusChange,
  ]);

  // Bumped by the parent to request an abort of this panel's in-flight
  // request, if any. `abortChatRuntime` on a key with nothing running (or an
  // already-settled controller) is a safe no-op, so this stays correct even if
  // clicked repeatedly or after this panel already finished on its own.
  //
  // The last value seen is remembered, and a mount that merely *inherits* the
  // shell's current counter aborts nothing: the shell's counter is one number
  // for the whole page, so returning to a conversation that is still streaming
  // would otherwise stop it on arrival with a "stop all" nobody pressed here.
  const lastStopSignalRef = useRef(stopSignal);
  useEffect(() => {
    if (stopSignal === undefined) return;
    if (lastStopSignalRef.current === stopSignal) return;
    lastStopSignalRef.current = stopSignal;
    abortChatRuntime(runtimeKeyRef.current, "user_stop_all");
  }, [stopSignal]);

  // Lets the message list offer a per-panel stop button, distinct from the
  // shell's "stop all" button which drives every panel via stopSignal. Both
  // stop the run belonging to the conversation on screen, never one left
  // running in a conversation the user walked away from.
  const stopThisPanel = useCallback(() => {
    abortChatRuntime(runtimeKeyRef.current, "user_stop");
  }, []);

  const isConversationEmpty =
    messages.length === 0 ||
    (messages.length === 1 && messages[0]?.id === WELCOME_MESSAGE_ID);

  // Reported in a layout effect so the shell has it before the browser paints
  // the commit that produced it. "unknown" is reported explicitly rather than
  // by staying silent: a view that goes back to loading (a different
  // conversation, a different model) has to retract what it said about the
  // previous one, and a missing report is exactly what the shells used to fill
  // in with a guess.
  useLayoutEffect(() => {
    onContentStateChange?.(
      modelId,
      !isCurrentMessageViewLoaded
        ? "unknown"
        : isConversationEmpty
          ? "empty"
          : "non-empty"
    );
  }, [isCurrentMessageViewLoaded, isConversationEmpty, modelId, onContentStateChange]);

  /**
   * A writer bound to one runtime key.
   *
   * A run has to keep writing into the conversation it was sent in, whatever
   * the user is looking at by the time the next chunk arrives, so every path
   * that streams (the send, the deep-research poll) takes the key it started
   * with and writes through this rather than through the panel's current view.
   */
  const assistantMessageWriter = useCallback(
    (key: string) =>
      (
        id: string,
        content: string,
        status?: Message["status"],
        errorMeta?: {
          errorCode?: string;
          errorHadAttachments?: boolean;
          errorReport?: MessageErrorReportContext;
        },
        extraFields?: Partial<Message>
      ) => {
        writeChatRuntimeMessages(key, (prev) =>
          prev.map((message) =>
            message.id === id
              ? { ...message, content, status, ...errorMeta, ...extraFields }
              : message
          )
        );
      },
    []
  );

  const deepResearchPhaseText = useCallback(
    (elapsedMs: number) => {
      if (elapsedMs < 30_000) return t("chat.deepResearchRequestingStatus");
      if (elapsedMs < 120_000) return t("chat.deepResearchSearchingStatus");
      return t("chat.deepResearchWritingStatus");
    },
    [t]
  );

  // Perplexity's sonar-deep-research model can't stream -- app/api/chat/route.ts
  // submits it as an async job and returns immediately, so this polls the
  // dedicated status endpoint until Perplexity reports a terminal state, or
  // DEEP_RESEARCH_MAX_POLL_MS passes and the panel says so and stops asking.
  // Each poll is a short, independent request, so there's no single
  // long-held connection that can stall. `signal` only stops this loop
  // client-side (the job keeps running server-side either way); it is also
  // passed into the fetch, so a stop does not wait on a request in flight.
  const pollDeepResearchJob = useCallback(
    async (
      // The conversation this job belongs to. The poll outlives the panel that
      // started it -- that is the point -- so every write names the key rather
      // than whatever this component is showing when the tick lands.
      key: string,
      jobAssistantMessageId: string,
      submittedAtMs: number,
      signal: AbortSignal,
      analyticsPromptId: string | null = null
    ) => {
      const POLL_INTERVAL_MS = 5_000;
      const TAKING_LONGER_THRESHOLD_MS = 5 * 60 * 1000;
      // The client stops asking, not the job: it keeps running on the server
      // and settles into the conversation, so this only bounds how long one
      // tab keeps a request loop alive for it.
      const MAX_POLL_MS = DEEP_RESEARCH_MAX_POLL_MS;
      const setAssistantMessage = assistantMessageWriter(key);

      while (true) {
        if (signal.aborted) {
          setAssistantMessage(jobAssistantMessageId, t("chat.responseCancelled"), "cancelled");
          return;
        }

        const elapsedMs = Date.now() - submittedAtMs;
        if (elapsedMs > MAX_POLL_MS) {
          // Not an error and not a retry offer: the report may still arrive,
          // and sending the question again would pay for a second one.
          setAssistantMessage(jobAssistantMessageId, t("chat.deepResearchPollTimeout"), "normal");
          return;
        }
        const phaseText =
          elapsedMs > TAKING_LONGER_THRESHOLD_MS
            ? `${deepResearchPhaseText(elapsedMs)}\n${t("chat.deepResearchTakingLonger")}`
            : deepResearchPhaseText(elapsedMs);
        setAssistantMessage(jobAssistantMessageId, phaseText, "normal");

        let poll: { status?: string; content?: string; error?: string } | null = null;
        let pollTraceId: string | null = null;
        let pollErrorReportToken: string | null = null;
        try {
          const res = await fetch("/api/chat/deep-research/status", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ assistantMessageId: jobAssistantMessageId }),
            signal,
          });
          if (res.ok) {
            poll = await res.json();
            pollTraceId = res.headers.get("X-Request-ID");
            pollErrorReportToken = res.headers.get(ERROR_REPORT_TOKEN_HEADER);
          } else {
            await discardResponseBody(res);
          }
        } catch {
          // Transient network error talking to our own status endpoint --
          // just retry on the next tick instead of failing the job.
        }

        if (poll?.status === "completed") {
          const content = poll.content || "";
          setAssistantMessage(jobAssistantMessageId, content, "normal");
          const answeringModel = getChatRuntimeSnapshot(key).messages.find(
            (message) => message.id === jobAssistantMessageId
          )?.modelId ?? modelId;
          onResponseComplete?.(analyticsPromptId, answeringModel, content);
          return;
        }
        if (poll?.status === "failed") {
          setAssistantMessage(
            jobAssistantMessageId,
            poll.error || t("chat.responseError"),
            "error",
            {
              errorCode: "DEEP_RESEARCH_FAILED",
              errorReport: pollTraceId
                ? {
                    traceId: pollTraceId,
                    traceProvenance: TRACE_PROVENANCE.serverGenerated,
                    ...(pollErrorReportToken
                      ? { errorReportToken: pollErrorReportToken }
                      : {}),
                    errorCode: "DEEP_RESEARCH_FAILED",
                    errorClassificationSource:
                      ERROR_CLASSIFICATION_SOURCE.server,
                    occurredAt: new Date().toISOString(),
                  }
                : undefined,
            }
          );
          return;
        }

        await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
      }
    },
    [assistantMessageWriter, deepResearchPhaseText, modelId, onResponseComplete, t]
  );

  // Resumes polling for a deep-research job that was still pending when this
  // panel (re)mounted -- e.g. the user refreshed mid-research. The job keeps
  // running server-side regardless of whether any tab is open, so this just
  // reattaches the UI to it using the persisted pendingJobId instead of
  // losing track of an in-flight request on every reload.
  //
  // Which jobs have already been re-attached to is recorded on the runtime key
  // rather than in a ref, so switching away from a deep-research conversation
  // and back does not start a second poll for the job the first one is still
  // watching.
  useEffect(() => {
    if (!isCurrentMessageViewLoaded || isChatRuntimeStreaming(runtimeKey)) return;
    const pendingMessage = messages.find(
      (message) =>
        message.role === "assistant" &&
        message.status === "pending" &&
        Boolean(message.pendingJobId)
    );
    if (!pendingMessage || hasResumedChatRuntimeJob(runtimeKey, pendingMessage.id)) {
      return;
    }
    markChatRuntimeJobResumed(runtimeKey, pendingMessage.id);

    const controller = beginChatRuntimeRun(runtimeKey);
    const submittedAtMs = pendingMessage.createdAt
      ? new Date(pendingMessage.createdAt).getTime()
      : Date.now();

    pollDeepResearchJob(
      runtimeKey,
      pendingMessage.id,
      submittedAtMs,
      controller.signal
    ).finally(() => {
      endChatRuntimeRun(runtimeKey, controller);
    });
  }, [isCurrentMessageViewLoaded, messages, pollDeepResearchJob, runtimeKey]);

  // Loads the message view for the current (identity, conversation, model)
  // triple. Four rules keep it deterministic:
  //
  //  * Only the newest load may settle the view, tracked by a load ticket on
  //    the runtime record rather than by invalidating the in-flight load from
  //    the effect cleanup. The old cleanup-based version combined with a dedup
  //    guard that returned *before* settling, so an effect re-run while a
  //    fetch was in flight left the view permanently unloaded: the previous
  //    run could no longer settle it and the new run returned early without
  //    settling it either. The panel then rendered its loading placeholder
  //    forever, which is why a send could clear the composer and create the
  //    sidebar conversation while the main panel showed no user message at
  //    all.
  //  * The current load always settles, including when it bails out because
  //    this key started streaming in the meantime.
  //  * A key whose transcript this session already owns -- streaming, or
  //    advanced by a send -- is never *replaced* by a re-read. Coming back to
  //    a conversation mid-answer must show the answer that is arriving, and
  //    coming back just after one finished must not replace it with a server
  //    copy written before it landed. This is what makes the completed answer
  //    appear exactly once. A key that is not streaming is still re-read, on a
  //    remount and when the tab comes back after being away, but as a silent
  //    merge by message id (mergeServerTranscriptIntoLocal): the next request
  //    is built from this transcript, so a turn another tab or device added
  //    must be in it, and an answer the server finished while the user was
  //    away must replace the error a broken stream left behind.
  //  * The ticket lives on the runtime record, so a panel that remounts while
  //    its own history request is still on the wire waits for that request
  //    instead of starting a second one.
  useEffect(() => {
    if (!isGuestMode && !sessionUserId) return;
    const projectionChanged = previousReviewProjectionRef.current !== reviewProvider;
    previousReviewProjectionRef.current = reviewProvider;
    const owned = ownsChatRuntimeTranscript(runtimeKey);
    const refreshKey = `${runtimeKey}#${transcriptRefreshNonce}`;
    const silentRefresh =
      !isGuestMode &&
      transcriptScope === "conversation" &&
      !reviewProvider &&
      !projectionChanged &&
      Boolean(initialConversationId) &&
      initialConversationId !== "guest-chat" &&
      lastRefreshKeyRef.current !== refreshKey &&
      (owned || transcriptRefreshNonce > 0) &&
      getChatRuntimeSnapshot(runtimeKey).isLoaded &&
      !isChatRuntimeStreaming(runtimeKey) &&
      !silentRefreshInFlightRef.current &&
      !sendPreparationsRef.current.has(runtimeKey) &&
      !promptPendingRef.current;
    if (!silentRefresh && owned && (!projectionChanged || isChatRuntimeStreaming(runtimeKey))) return;
    if (!silentRefresh && settledViewKeyRef.current === runtimeKey && !projectionChanged) return;
    if (isChatRuntimeLoadInFlight(runtimeKey)) return;
    lastRefreshKeyRef.current = refreshKey;

    const loadKey = runtimeKey;

    if (isGuestMode) {
      // Resolves synchronously from localStorage, so no interim "loading"
      // state is needed: the runtime snapshot already reads as not loaded for
      // this key until the microtask below settles it. Bookkeeping stays
      // synchronous so a second effect run in the same tick cannot start a
      // competing load; only the state writes are deferred.
      const requestId = claimChatRuntimeLoad(loadKey);

      queueMicrotask(() => {
        if (!isCurrentChatRuntimeLoad(loadKey, requestId)) return;

        if (initialConversationId) {
          // The replaced-turn note of a guest conversation is kept beside its transcript.
          restoreGuestSuperseded(initialConversationId);
          const storageKey = guestMessagesStorageKey(initialConversationId, modelId);
          const savedMessages = localStorage.getItem(storageKey);
          const carried = transcriptScope === "model"
            ? guestTranscriptWithCarriedAnswers(
                initialConversationId,
                modelId,
                savedMessages,
                otherPanelModelIdsRef.current ?? []
              )
            : null;
          if (carried && carried.length > 0) {
            writeChatRuntimeMessages(loadKey, carried);
          } else if (savedMessages) {
            try {
              writeChatRuntimeMessages(loadKey, JSON.parse(savedMessages));
            } catch (e) {
              console.error("Failed to load guest messages:", e);
              writeChatRuntimeMessages(loadKey, []);
            }
          } else {
            writeChatRuntimeMessages(loadKey, [
              { id: WELCOME_MESSAGE_ID, role: "assistant", content: t("chat.guestWelcome"), status: "normal" },
            ]);
          }
        } else {
          writeChatRuntimeMessages(loadKey, []);
        }

        settleChatRuntimeLoad(loadKey, requestId, { loaded: true });
      });
      return;
    }

    if (initialConversationId && initialConversationId !== "guest-chat") {
      // Only the account branch is deduped per instance: the two synchronous
      // branches cost nothing to re-run, and re-running them is how a language
      // change reaches the welcome copy they render.
      settledViewKeyRef.current = loadKey;
      const requestId = silentRefresh
        ? claimChatRuntimeRefresh(loadKey)
        : claimChatRuntimeLoad(loadKey);
      if (silentRefresh) silentRefreshInFlightRef.current = true;
      const isCurrentLoad = () => isCurrentChatRuntimeLoad(loadKey, requestId);
      const revisionAtStart = getChatRuntimeRevision(loadKey);
      let loadFailed = false;

      const fetchPastMessages = async () => {
        try {
          // Every model's answers, not this model's slice. The panel still
          // shows only its own, but a turn its model never answered is filled
          // from the model that did, and the per-model filter would have
          // removed exactly those answers.
          const modelQuery = transcriptScope === "conversation" || reviewProvider
            ? "answers=all"
            : `modelId=${encodeURIComponent(modelId)}&answers=all`;
          const hydrationJourneyEpoch = journeyObservationEpoch();
          const response = await fetch(`/api/conversations/${initialConversationId}?${modelQuery}`, {
            cache: "no-store",
            headers: { 'Cache-Control': 'no-cache' }
          });
          if (response.ok) {
            const data = await response.json();
            if (!Array.isArray(data.messages) || !data.messagePage ||
                typeof data.messagePage.hasMore !== "boolean") {
              throw new Error("Conversation history first page is incomplete.");
            }
            let nextCursor = data.messagePage?.nextCursor;
            const visitedCursors = new Set<string>();
            while (data.messagePage?.hasMore && isCurrentLoad()) {
              if (typeof nextCursor !== "string" || !nextCursor || visitedCursors.has(nextCursor)) {
                throw new Error("Conversation history cursor is missing or repeated.");
              }
              visitedCursors.add(nextCursor);
              const pageResponse = await fetch(
                `/api/conversations/${initialConversationId}?${modelQuery}&cursor=${encodeURIComponent(nextCursor)}`,
                {
                  cache: "no-store",
                  headers: { "Cache-Control": "no-cache" },
                }
              );
              if (!pageResponse.ok) {
                await discardResponseBody(pageResponse);
                throw new Error(`Conversation history page failed: ${pageResponse.status}`);
              }
              const pageData = await pageResponse.json();
              if (!Array.isArray(pageData.messages) || !pageData.messagePage ||
                  typeof pageData.messagePage.hasMore !== "boolean") {
                throw new Error("Conversation history page is incomplete.");
              }
              data.messages.push(...pageData.messages);
              data.messagePage = pageData.messagePage;
              nextCursor = pageData.messagePage?.nextCursor;
            }
            if (transcriptScope === "conversation" && !isGuestMode) {
              try {
              const runsResponse = await fetch(`/api/chat/research-preview/runs?conversationId=${encodeURIComponent(initialConversationId)}`, { cache: "no-store" });
              const runsValue = await runsResponse.json().catch(() => null);
              if (runsResponse.ok && Array.isArray(runsValue?.runs)) {
                for (const run of runsValue.runs as ResearchPreviewRunDto[]) {
                  if (run.conversationId !== initialConversationId || typeof run.id !== "string" || typeof run.assistantMessageId !== "string") continue;
                  const index = data.messages.findIndex((message: Message) => message.id === run.assistantMessageId);
                  if (index >= 0) data.messages[index] = { ...data.messages[index], researchRunId: run.id };
                  else data.messages.push(researchRunMessage(run));
                }
              }
              } catch { /* Optional run discovery never hides the stored transcript or starts work. */ }
            }
            if (!isCurrentLoad()) return;
            // This key sent something while the history request was in
            // flight, so the response describes the conversation as it was
            // before that send. Applying it would replace the optimistic user
            // message and the reply with pre-send history -- which is exactly
            // how a completed send could end up showing an empty panel when
            // the two responses landed in the wrong order. Checking a
            // revision counter rather than a "still sending" flag also covers
            // the window just *after* streaming finishes, where the old guard
            // had already been released.
            if (getChatRuntimeRevision(loadKey) !== revisionAtStart) return;
            if (isChatRuntimeStreaming(loadKey)) return;

          // The server's note of replaced turns (lib/chatSupersededTurns.ts).
          rememberSupersededMessages(initialConversationId, data.messages);
          if (data.messages && data.messages.length > 0) {
            const filteredMessages = reviewProvider
              ? reviewProviderTranscript<Message>(data.messages, reviewProvider, id => getModel(id)?.provider)
              : transcriptScope === "conversation"
              ? transcriptMessagesForScope(data.messages, modelId, transcriptScope)
              : gapFilledModelTranscript(
                  data.messages,
                  modelId,
                  otherPanelModelIdsRef.current ?? []
                );
            const parsedAttempts: PublicChatResponseAttempt[] = transcriptScope === "conversation" &&
              Array.isArray(data.responseAttempts)
              ? (data.responseAttempts as unknown[])
                  .map(parsePublicChatResponseAttempt)
                  .filter((attempt: PublicChatResponseAttempt | null): attempt is PublicChatResponseAttempt => Boolean(attempt))
              : [];
            // Only a canonical completed Message for this exact first source.
            // No nearest-turn inference and no additional history scan.
            for (const attempt of parsedAttempts) {
              if (attempt.conversationId !== initialConversationId || !hasJourneySource(panelIdentityKey, initialConversationId, attempt.sourceUserMessageId) ||
                !data.messages.some((message: Message) => message.role === "user" && message.id === attempt.sourceUserMessageId)) continue;
              const completed = parseCompletedChatResponseMessage(data.messages.find((message: Message) => message.id === attempt.assistantMessageId), attempt);
              if (completed) settleParkedReplacement(attempt.assistantMessageId, completed.status);
              if (completed) observeJourneyReply({ owner: panelIdentityKey, epoch: hydrationJourneyEpoch,
                conversationId: initialConversationId, sourceUserMessageId: attempt.sourceUserMessageId,
                status: completed.status === "incomplete" ? "incomplete" : "normal", nonempty: Boolean(completed.content.trim()) });
            }
            const merged = mergeChatResponseAttempts(
              filteredMessages,
              parsedAttempts,
              modelId,
              t("chat.responseError"),
              transcriptScope
            );
            // A panel that has moved to another key since this read began
            // (a model change keeps the instance) owns different attempt
            // state now. The transcript below is written to the key the read
            // was for either way.
            let transcript = merged.messages;
            if (runtimeKeyRef.current === loadKey) {
              const priorIdentity = durableAttemptIdentityRef.current;
              attemptBackedMessageIdsRef.current = merged.attemptBackedIds;
              durableAttemptRevisionsRef.current = new Map(
                parsedAttempts
                  .filter((attempt) => merged.attemptBackedIds.has(attempt.assistantMessageId))
                  .map((attempt) => [attempt.assistantMessageId, attempt.checkpointRevision])
              );
              durableAttemptIdentityRef.current = new Map(
                parsedAttempts
                  .filter((attempt) => merged.attemptBackedIds.has(attempt.assistantMessageId))
                  .map((attempt) => [attempt.assistantMessageId, {
                    conversationId: attempt.conversationId,
                    sourceUserMessageId: attempt.sourceUserMessageId,
                    requestedModelId: attempt.requestedModelId,
                    // A reload can recover the answer, but it cannot recreate
                    // the page-local comparison id from the earlier send; a
                    // refresh keeps the one the tab already holds.
                    analyticsPromptId: priorIdentity.get(attempt.assistantMessageId)?.analyticsPromptId ?? null,
                  }])
              );
              const activeAttemptIds = parsedAttempts
                .filter(
                  (attempt) =>
                    merged.attemptBackedIds.has(attempt.assistantMessageId) &&
                    isActiveChatResponseAttempt(attempt)
                )
                .map((attempt) => attempt.assistantMessageId);
              // A stream that broke here and is still waiting for the poller
              // (lib/chatStreamReattach.ts) keeps being read until the
              // server's answer settles it, whatever this read shows.
              for (const pendingAttempt of pendingInterruptedChatAttempts(loadKey)) {
                const pendingId = pendingAttempt.assistantMessageId;
                attemptBackedMessageIdsRef.current.add(pendingId);
                const known = durableAttemptIdentityRef.current.get(pendingId);
                durableAttemptIdentityRef.current.set(pendingId, {
                  conversationId: pendingAttempt.conversationId,
                  sourceUserMessageId: pendingAttempt.sourceUserMessageId,
                  requestedModelId: known?.requestedModelId ?? null,
                  analyticsPromptId: pendingAttempt.analyticsPromptId,
                });
                if (!durableAttemptRevisionsRef.current.has(pendingId)) {
                  durableAttemptRevisionsRef.current.set(pendingId, -1);
                }
                if (!activeAttemptIds.includes(pendingId)) activeAttemptIds.push(pendingId);
              }
              const discoveredAt = Date.now();
              activeAttemptIds.forEach((id) => {
                if (!durableAttemptPollStartedRef.current.has(id)) {
                  durableAttemptPollStartedRef.current.set(id, discoveredAt);
                }
              });
              setDurableAttemptIds(activeAttemptIds);
            }

            if (silentRefresh) {
              // Merge, never replace: what only this tab holds stays, and a
              // message that already matches the server's keeps its
              // runtime-only context (error report, routing badge).
              const current = getChatRuntimeSnapshot(loadKey).messages;
              const folded = mergeServerTranscriptIntoLocal(
                current,
                merged.messages,
                merged.attemptBackedIds,
                new Set([WELCOME_MESSAGE_ID])
              );
              transcript = folded.length === current.length &&
                folded.every((message, index) => message === current[index])
                ? current
                : folded;
            }
            writeChatRuntimeMessages(loadKey, transcript.length > 0 ? transcript : [{ id: WELCOME_MESSAGE_ID, role: "assistant", content: t("chat.welcome"), status: "normal" }]);
          } else if (!silentRefresh) {
              writeChatRuntimeMessages(loadKey, [{ id: WELCOME_MESSAGE_ID, role: "assistant", content: t("chat.welcome"), status: "normal" }]);
          }
        } else {
          await discardResponseBody(response);
          throw new Error(`Conversation message load failed: ${response.status}`);
        }
      } catch (error) {
        console.error("Failed to load conversation messages:", error);
        loadFailed = true;
      } finally {
        if (silentRefresh) {
          // Nothing was claimed on the view: no placeholder to take down, and
          // a failed read leaves the transcript on screen exactly as it was.
          silentRefreshInFlightRef.current = false;
        } else if (isCurrentLoad()) {
        // The current load always settles, including when it bailed out above
        // because a send advanced this key while the request was in flight:
        // the transcript on screen is then the send's, and it is loaded.
          if (getChatRuntimeRevision(loadKey) !== revisionAtStart || isChatRuntimeStreaming(loadKey)) {
            settleChatRuntimeLoad(loadKey, requestId, { loaded: true });
          } else if (loadFailed) {
            // The panel shows the load error with a retry button, and only
            // that button (or a different key) starts the next load. Clearing
            // settledViewKeyRef here let any unrelated dependency change --
            // getModel after /api/models/status, for one -- re-read the
            // history silently, so the error could vanish before it was ever
            // shown and a send could run against a history the user never saw
            // fail.
            releaseChatRuntimeLoad(loadKey, requestId);
          } else {
            settleChatRuntimeLoad(loadKey, requestId, { loaded: true });
          }
        }
      }
    };

      fetchPastMessages();
      return;
    }

    // No conversation selected yet: nothing to fetch, just the welcome view.
    const requestId = claimChatRuntimeLoad(loadKey);

    queueMicrotask(() => {
      if (!isCurrentChatRuntimeLoad(loadKey, requestId)) return;
      writeChatRuntimeMessages(loadKey, [
        {
          id: WELCOME_MESSAGE_ID,
          role: "assistant",
          content: t("chat.welcome"),
          status: "normal",
        },
      ]);
      settleChatRuntimeLoad(loadKey, requestId, { loaded: true });
    });
  }, [
    initialConversationId,
    isGuestMode,
    modelId,
    sessionUserId,
    t,
    runtimeKey,
    transcriptScope,
    historyLoadRetry,
    transcriptRefreshNonce,
    panelIdentityKey,
    reviewProvider,
    getModel,
  ]);

  // The tab coming back after being away: another tab or device may have
  // continued this conversation, and the next request is built from what this
  // transcript holds. Only the nonce is bumped here; the effect above decides
  // whether a read is due (not while streaming, not mid-send).
  useEffect(() => {
    if (isGuestMode || transcriptScope !== "conversation" || reviewProvider || !initialConversationId) return;
    let awayAt: number | null = null;
    const markAway = () => {
      if (awayAt === null) awayAt = Date.now();
    };
    const comeBack = () => {
      if (document.visibilityState === "hidden") return;
      const left = awayAt;
      awayAt = null;
      if (left === null || Date.now() - left < TRANSCRIPT_REFRESH_MIN_AWAY_MS) return;
      setTranscriptRefreshNonce((current) => current + 1);
    };
    const onVisibility = () => (document.visibilityState === "hidden" ? markAway() : comeBack());
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", markAway);
    window.addEventListener("focus", comeBack);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", markAway);
      window.removeEventListener("focus", comeBack);
    };
  }, [initialConversationId, isGuestMode, reviewProvider, transcriptScope]);

  // A reload never resubmits /api/chat. The history read above discovers
  // active durable attempts and this effect only reads their public
  // checkpoints until each becomes terminal. Revision monotonicity prevents a
  // slow poll response from rolling visible text backwards.
  useEffect(() => {
    if (
      isGuestMode ||
      transcriptScope !== "conversation" ||
      durableAttemptIds.length === 0
    ) {
      return;
    }
    const key = runtimeKey;
    const controller = new AbortController();
    const terminal = new Set<string>();
    const transientFailures = new Map<string, number>();
    const nextPollAt = new Map<string, number>();

    const makeTerminalRecovery = (assistantMessageId: string, errorCode: string) => {
      terminal.add(assistantMessageId);
      durableAttemptPollStartedRef.current.delete(assistantMessageId);
      durableAttemptIdentityRef.current.delete(assistantMessageId);
      const interrupted = settleInterruptedChatAttempt(key, assistantMessageId);
      if (interrupted) {
        // Polling could not settle a stream that broke in this panel: it
        // ends with the error it would have ended with before reattaching.
        interrupted.finish(null);
        return;
      }
      writeChatRuntimeMessages(key, (current) =>
        current.map((message) =>
          message.id === assistantMessageId &&
          attemptBackedMessageIdsRef.current.has(assistantMessageId)
            ? {
                ...message,
                status: "error",
                errorCode,
                recoveryNotice: t("chat.responseError"),
              }
            : message
        )
      );
    };

    const retryAfterMs = (value: string | null) => {
      if (!value) return null;
      const seconds = Number(value);
      if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1_000;
      const at = Date.parse(value);
      return Number.isFinite(at) ? Math.max(0, at - Date.now()) : null;
    };

    const scheduleTransientRetry = (
      assistantMessageId: string,
      requestedDelayMs?: number | null
    ) => {
      const failures = (transientFailures.get(assistantMessageId) ?? 0) + 1;
      transientFailures.set(assistantMessageId, failures);
      const exponential = Math.min(
        DURABLE_ATTEMPT_MAX_BACKOFF_MS,
        DURABLE_ATTEMPT_POLL_INTERVAL_MS * 2 ** Math.min(failures - 1, 4)
      );
      nextPollAt.set(
        assistantMessageId,
        Date.now() + Math.min(
          DURABLE_ATTEMPT_MAX_BACKOFF_MS,
          Math.max(DURABLE_ATTEMPT_POLL_INTERVAL_MS, requestedDelayMs ?? exponential)
        )
      );
    };

    const pollOne = async (assistantMessageId: string) => {
      const startedAt =
        durableAttemptPollStartedRef.current.get(assistantMessageId) ?? Date.now();
      durableAttemptPollStartedRef.current.set(assistantMessageId, startedAt);
      if (Date.now() - startedAt >= DURABLE_ATTEMPT_MAX_POLL_MS) {
        makeTerminalRecovery(assistantMessageId, "CHAT_ATTEMPT_POLL_EXPIRED");
        return;
      }
      try {
        const pollingJourneyEpoch = journeyObservationEpoch();
        const response = await fetch(
          `/api/products/chat/attempts/${encodeURIComponent(assistantMessageId)}`,
          { cache: "no-store", signal: controller.signal }
        );
        if (response.status === 429) {
          await discardResponseBody(response);
          scheduleTransientRetry(
            assistantMessageId,
            retryAfterMs(response.headers.get("Retry-After"))
          );
          return;
        }
        if ([401, 403, 404, 410].includes(response.status)) {
          await discardResponseBody(response);
          makeTerminalRecovery(
            assistantMessageId,
            `CHAT_ATTEMPT_POLL_${response.status}`
          );
          return;
        }
        if (!response.ok) {
          await discardResponseBody(response);
          scheduleTransientRetry(assistantMessageId);
          return;
        }
        const payload = await response.json().catch(() => null);
        const attempt = parsePublicChatResponseAttempt(payload?.attempt);
        const expectedIdentity =
          durableAttemptIdentityRef.current.get(assistantMessageId);
        if (
          !attempt ||
          !expectedIdentity ||
          attempt.assistantMessageId !== assistantMessageId ||
          attempt.conversationId !== expectedIdentity.conversationId ||
          attempt.sourceUserMessageId !== expectedIdentity.sourceUserMessageId ||
          (expectedIdentity.requestedModelId !== null &&
            attempt.requestedModelId !== expectedIdentity.requestedModelId)
        ) {
          makeTerminalRecovery(assistantMessageId, "CHAT_ATTEMPT_POLL_INVALID");
          return;
        }
        if (expectedIdentity.requestedModelId === null) {
          // Adopted once, then held like any other identity field.
          expectedIdentity.requestedModelId = attempt.requestedModelId;
        }
        const priorRevision =
          durableAttemptRevisionsRef.current.get(assistantMessageId) ?? -1;
        const completedMessage = attempt.status === "completed"
          ? parseCompletedChatResponseMessage(payload?.message, attempt)
          : null;
        if (attempt.status === "completed" && !completedMessage) {
          scheduleTransientRetry(assistantMessageId);
          return;
        }
        transientFailures.delete(assistantMessageId);
        nextPollAt.set(
          assistantMessageId,
          Date.now() + DURABLE_ATTEMPT_POLL_INTERVAL_MS
        );
        const interrupted = isInterruptedChatAttempt(key, assistantMessageId);
        if (
          interrupted &&
          !isActiveChatResponseAttempt(attempt) &&
          attempt.status !== "completed"
        ) {
          // The server ended the turn without an answer -- including a
          // cancellation it made because the connection went away, which the
          // user did not ask for. The panel ends it the way it ended before
          // reattaching existed, keeping the longer of the two partials.
          terminal.add(assistantMessageId);
          durableAttemptPollStartedRef.current.delete(assistantMessageId);
          durableAttemptIdentityRef.current.delete(assistantMessageId);
          settleInterruptedChatAttempt(key, assistantMessageId)?.finish(
            attempt.partialContent
          );
          return;
        }
        if (attempt.checkpointRevision > priorRevision) {
          durableAttemptRevisionsRef.current.set(
            assistantMessageId,
            attempt.checkpointRevision
          );
          writeChatRuntimeMessages(key, (current) => {
            if (interrupted && isActiveChatResponseAttempt(attempt)) {
              const shown = current.find(
                (message) => message.id === assistantMessageId
              )?.content;
              if (
                typeof shown === "string" &&
                !shouldApplyPolledPartial(shown, attempt.partialContent)
              ) {
                return current;
              }
            }
            return replaceAttemptBackedMessage(
              current,
              attempt,
              attemptBackedMessageIdsRef.current,
              t("chat.responseError")
            );
          });
        }
        // A regenerated answer that finished while polled is the replacement.
        if (completedMessage) settleParkedReplacement(assistantMessageId, completedMessage.status);
        else if (!isActiveChatResponseAttempt(attempt)) settleParkedReplacement(assistantMessageId, null);
        if (completedMessage) {
          settleInterruptedChatAttempt(key, assistantMessageId)?.completed?.();
          writeChatRuntimeMessages(key, (current) => {
            if (!attemptBackedMessageIdsRef.current.has(assistantMessageId)) {
              return current;
            }
            return current.map((message) =>
              message.id === assistantMessageId ? completedMessage : message
            );
          });
          // A reattached or reloaded answer that finished while polled shows
          // its charge as a streamed one does.
          if (!controller.signal.aborted) followAnswerCreditsRef.current(key, attempt.conversationId, assistantMessageId);
          if (!controller.signal.aborted) observeJourneyReply({ owner: panelIdentityKey, epoch: pollingJourneyEpoch,
            conversationId: attempt.conversationId, sourceUserMessageId: attempt.sourceUserMessageId,
            status: completedMessage.status === "incomplete" ? "incomplete" : "normal", nonempty: Boolean(completedMessage.content.trim()) });
          onResponseCompleteRef.current?.(
            expectedIdentity.analyticsPromptId,
            attempt.actualModelId ?? attempt.requestedModelId,
            completedMessage.content,
            completedMessage.searchMetadata
          );
        }
        if (!isActiveChatResponseAttempt(attempt)) {
          terminal.add(assistantMessageId);
          durableAttemptPollStartedRef.current.delete(assistantMessageId);
          durableAttemptIdentityRef.current.delete(assistantMessageId);
        }
      } catch (error) {
        if ((error as { name?: string })?.name !== "AbortError") {
          // A transient read failure is retried. It never becomes a provider
          // resend and never replaces the last durable checkpoint.
          scheduleTransientRetry(assistantMessageId);
        }
      }
    };

    const loop = async () => {
      while (!controller.signal.aborted) {
        const now = Date.now();
        await Promise.all(
          durableAttemptIds
            .filter(
              (id) =>
                !terminal.has(id) && (nextPollAt.get(id) ?? 0) <= now
            )
            .map(pollOne)
        );
        if (terminal.size > 0) {
          setDurableAttemptIds((current) =>
            current.filter((id) => !terminal.has(id))
          );
          return;
        }
        await new Promise<void>((resolve) => {
          const dueIn = durableAttemptIds.reduce(
            (soonest, id) =>
              Math.min(soonest, Math.max(0, (nextPollAt.get(id) ?? 0) - Date.now())),
            DURABLE_ATTEMPT_POLL_INTERVAL_MS
          );
          let settled = false;
          let timer: number | null = null;
          const finish = () => {
            if (settled) return;
            settled = true;
            if (timer !== null) window.clearTimeout(timer);
            controller.signal.removeEventListener("abort", finish);
            resolve();
          };
          timer = window.setTimeout(finish, Math.max(50, dueIn));
          controller.signal.addEventListener("abort", finish, { once: true });
          if (controller.signal.aborted) finish();
        });
      }
    };
    void loop();
    return () => controller.abort();
  }, [durableAttemptIds, isGuestMode, runtimeKey, t, transcriptScope, panelIdentityKey]);
  
  /**
   * Writes a guest's transcript back to localStorage.
   *
   * Kept as a plain function rather than only an effect because a guest answer
   * can now finish while no panel is mounted on it: the run writes its last
   * chunk into the runtime key of a conversation the user has left, and an
   * effect on `messages` of an unmounted component never fires. The send path
   * calls this as it settles, with the key it ran under.
   */
  const persistGuestTranscript = useCallback(
    (key: string, conversationId: string | null) => {
      if (!isGuestMode || !conversationId) return;
      const transcript = getChatRuntimeSnapshot(key).messages;
      if (transcript.length === 0) return;
      const storageKey = guestMessagesStorageKey(conversationId, modelId);
      try {
        // The same `data` strip the request already does. A guest image
        // attachment carries a multi-megabyte data URL for its preview, and
        // writing that into localStorage would blow the origin's quota --
        // taking the whole guest transcript with it. The bytes live in
        // ephemeral object storage, keyed by objectKey; the preview is worth
        // less than the history.
        // A carried answer is another model's, and already stored under
        // that model's key; writing it here would make it this model's.
        localStorage.setItem(
          storageKey,
          JSON.stringify(
            transcript
              .filter((message) => !message.carriedAnswer)
              .map(toGuestPersistableMessage)
          )
        );
      } catch (error) {
        console.error("Failed to persist guest messages:", error);
      }
    },
    [isGuestMode, modelId]
  );

  useEffect(() => {
    if (!isCurrentMessageViewLoaded) return;
    persistGuestTranscript(runtimeKey, initialConversationId);
  }, [
    initialConversationId,
    isCurrentMessageViewLoaded,
    messages,
    persistGuestTranscript,
    runtimeKey,
  ]);

  const handleSendPrompt = useCallback(async (
    text: string,
    targetChatId: string,
    userMsgId: string,
    attachments: ChatAttachment[] = [],
    analyticsPromptId: string | null = null,
    deepResearchDepth?: "quick" | "standard" | "deep",
    admissionToken?: string | null,
    contextBundle?: string | null,
    contextLayout: "single" | "comparison" = "single",
    /**
     * Web search for this one request, overriding the conversation's stored
     * mode.
     *
     * The web-search offer re-runs a question with search on *without*
     * changing what the conversation is set to: the switch is a setting the
     * user owns, and answering "yes, check this one" is not a standing
     * instruction to search everything after it. So the override rides on the
     * request rather than through `updateWebSearchMode`, and the next send
     * from the composer is back on whatever the switch says.
     */
    requestOptions?: {
      webSearchMode?: WebSearchToggleMode;
      reasoningEffort?: ExplicitReasoningEffort;
      studyMode?: boolean;
      /** Project search-hit refs the user attached to this one question. */
      projectReferences?: readonly string[];
    },
    /*
      Stored files this send has been told are gone and may proceed without.

      Empty on every ordinary send. It is only ever populated by the "continue
      without it" action, which can pass back exactly the ids the server named
      in its refusal -- so the acknowledgement is a reply to a specific
      refusal rather than a standing permission. Nothing is deleted either
      way: the message and its attachment cards stay as they are
      (docs/policy/user-attachment-persistence.md section 11).
    */
    acknowledgedUnavailableAttachmentIds: string[] = [],
    /** Persisted identity used by authenticated durable Chat verification. */
    sourceUserMessageId: string = userMsgId,
    /** Fires at the exact boundary where a provider-facing fetch is attempted. */
    onDispatchStarted?: () => void,
    /** One server-held Refiner decision. Never reused by a recovery send. */
    promptRefinerDecision?: PromptRefinerProductChatDecision,
    guestAutoCapability?: string,
    /** Answer with an image instead of text; see the branch below. */
    imageTurn?: ChatImageTurnRequest | null,
    submittedAtMonotonicMs?: number,
    preparationTimings?: ClientLatencyStages,
    preparationReadyAtMonotonicMs?: number,
    preparedLocationIntent?: ChatPanelLocationIntent,
    routerLocationTurn?: RouterLocationTurn,
    sourcePassages?: string,
    researchMode?: "preview",
    researchDurable = false,
  ) => {
    // The key this run owns for its whole life. `targetChatId` is the
    // conversation the send was made in, and every write below names this key
    // rather than the panel's current view: the user may open another
    // conversation a chunk later, and the answer still belongs here.
    const observedJourneyEpoch = journeyObservationEpoch();
    const runKey = chatRuntimeKey({
      identityKey: chatRuntimeIdentityKey(
        isGuestMode ? { kind: "guest" } : { kind: "account", userId: sessionUserId }
      ),
      conversationId: targetChatId,
      modelId: reviewProvider ? `@provider:${reviewProvider}` : modelId,
      transcriptScope,
    });
    if ((!text && attachments.length === 0) || isChatRuntimeStreaming(runKey)) {
      return;
    }

    /*
      Wrapped rather than reported at each of the four places this turn can end
      in an error (the request's own catch, the empty-response branch, the
      timeout path, the verification failure). A report added to three of them
      is a report missing from the fourth -- which is how a shell learns about
      some failures and silently waits forever on the rest. One wrapper, one
      place, every error status this send writes.

      A deep research job's own failure is not among them: it is polled by
      `pollDeepResearchJob`, which holds its own writer, and no offer here
      re-runs deep research.

      `cancelled` deliberately does not fire: the user stopping their own run
      is not a failure of the run, and offering to retry it would be arguing
      with them.
    */
    let sourceReceipt: ContinuationReceipt | undefined;
    // The turn this send replaces ("Regenerate" / "edit"). It is excluded from
    // this request's context at once but is recorded as replaced only when the
    // new answer is reported finished (`replacement.complete`, at each place a
    // finished answer is known): a refused, failed or stopped send leaves the
    // earlier answer as it was (lib/chatSupersededTurns.ts).
    let replacement = beginReplacement(targetChatId, null);
    const writeAssistantMessage = assistantMessageWriter(runKey);
    const setAssistantMessage: typeof writeAssistantMessage = (
      id,
      content,
      status,
      errorMeta,
      extraFields
    ) => {
      if (status === "error") {
        onTurnErrorRef.current?.(
          analyticsPromptId,
          modelId,
          errorMeta?.errorCode ?? "UNKNOWN_ERROR"
        );
      }
      // In Chat a transport failure does not turn a partial answer into an
      // error title. Review retains its existing rendering contract.
      writeAssistantMessage(
        id,
        status === "error" && transcriptScope === "conversation" ? assistantText : content,
        status,
        errorMeta,
        {
          ...extraFields,
          firstResponseDelayed: extraFields?.firstResponseDelayed,
          continuationReceipt: sourceReceipt,
          ...(status === "error" && transcriptScope === "conversation"
            ? { recoveryNotice: content, isGeneratingArtifact: false }
            : {}),
        }
      );
    };
    /*
      What this one request searches with. The override wins where it is given
      and the conversation's own mode is used everywhere else, so an ordinary
      send is identical to what it was before the override existed.
    */
    // "Regenerate" / "edit" armed a replacement of the newest turn; the send
    // that carries that exact question takes it up, so a send that never
    // starts leaves the earlier answer untouched.
    replacement = beginReplacement(targetChatId, takeArmedSupersede(targetChatId, text), !isGuestMode);
    const replacedIds = replacement.excludedIds();
    const { webSearchMode: webSearchModeOverride, reasoningEffort, projectReferences } = requestOptions ?? {};
    const studyMode = requestOptions?.studyMode === true && !researchMode;
    const effectiveWebSearchMode: WebSearchMode | undefined =
      researchMode ? "always" : webSearchModeOverride ?? webSearchMode;
    const mcpConnectionId = !researchMode && currentProduct === "chat" ? selectedMcpConnection(initialConversationId) : undefined;
    const previous = getChatRuntimeLastPrompt(runKey);
    const turnPassages = researchMode ? undefined : sourcePassages ?? (previous?.sourceUserMessageId === sourceUserMessageId ? previous.sourcePassages : undefined);
    setChatRuntimeLastPrompt(runKey, {
      ...(turnPassages ? {sourcePassages: turnPassages} : {}),
      text,
      targetChatId,
      attachments,
      sourceUserMessageId,
      // Only when this send carried one; a composer send records nothing here
      // and its retry reads the conversation's mode exactly as before.
      ...(webSearchModeOverride ? { webSearchMode: webSearchModeOverride } : {}),
      ...(reasoningEffort ? { reasoningEffort } : {}),
      ...(studyMode ? { studyMode } : {}),
      // A Guest Auto authority and logical turn are one-shot. Keeping this
      // content-free marker with the retry source lets a remounted panel hide
      // and reject the generic manual retry rather than silently sending the
      // same question through the fallback model without Auto authority.
      ...guestAutoRetryMetadata(isGuestMode, guestAutoCapability),
    });
    // Marks this conversation's history as locally advanced. A history load
    // that was already in flight when this send started describes the
    // conversation as it was *before* the send, so it must not be applied
    // afterwards.
    advanceChatRuntimeRevision(runKey);

    const userMessage: Message = {
      id: userMsgId,
      role: "user",
      content: text,
      attachments,
	  status: "normal",
	  createdAt: new Date().toISOString(),
    };

    // A retried image turn keeps its first answer id: it is the image
    // group's idempotency key (lib/chatImageTurn.ts).
    let assistantMessageId =
      imageTurn?.assistantMessageId ?? (imageTurn?.comparison
        ? `${imageTurn.comparison.id}_${imageTurn.comparison.index}` : crypto.randomUUID());
    const assistantMessage: Message = {
		id: assistantMessageId,
		role: "assistant",
		content: "",
		status: "normal",
		modelId: modelId,
		createdAt: new Date().toISOString(),
	};
	
    writeChatRuntimeMessages(runKey, (prev) => [
      // A refresh that completed after the durable Message POST may already
      // include this user row. The accepted turn must appear once, in order.
      // A retried image turn reuses its answer id, so its failed bubble is
      // replaced rather than duplicated.
      ...prev.filter(
        (message) => message.id !== userMsgId && message.id !== assistantMessageId
      ),
      userMessage,
      assistantMessage,
    ]);

    // Opening the run here, on the key, is what lets a panel that mounts later
    // for this same conversation show it as still generating and stop it.
    const controller = beginChatRuntimeRun(runKey);
    const latency = createClientLatency(submittedAtMonotonicMs, {
      ...preparationTimings,
      ...(preparationReadyAtMonotonicMs === undefined ? {} : {
        panelHandoffMs: boundedLatencyMs(performance.now() - preparationReadyAtMonotonicMs),
      }),
    });
    let latencyCompleted = false;
    let latencyFailure: ClientLatencyFailure | undefined;
    let latencyHandedOff = false;

    let requestTraceId: string | null = null;
    /*
      The staged liveness policy (lib/chatStreamLiveness.ts) that replaced the
      single 90s timer this used to hold.

      The old timer covered three different waits at once -- the server
      extracting an attachment, the provider thinking, and a stalled stream --
      and it aborted through the same controller the stop button uses, so a
      model that was still working was reported as something the user had
      done. It now aborts with a *reason*, recorded on the run itself, and the
      catch block below reads that reason rather than guessing.
    */
    const onLivenessExpiry = (expiry: ChatLivenessExpiry) => {
      // Diagnostics only, and only these fields: no prompt, no attachment
      // name, no document text. Warn rather than error because a timeout is
      // not, on its own, evidence that anything failed.
      console.warn(
        JSON.stringify({
          event: "chat_client_stream_timeout",
          traceId: requestTraceId,
          modelId,
          abortCause: expiry.cause,
          phase: expiry.phase,
          elapsedMs: expiry.elapsedMs,
          idleMs: expiry.idleMs,
        })
      );
      // Scoped to this controller: a retry that started while this run was
      // settling owns the key now, and this watchdog must not end it.
      abortChatRuntimeRun(runKey, controller, expiry.cause);
    };
    let liveness = createChatLivenessWatchdog({ onExpire: onLivenessExpiry });
    // The signed error report token from the response headers, when the
    // server issued one. Lives only in this closure and in the error
    // message's runtime `errorReport` context -- never persisted.
    let requestErrorReportToken: string | null = null;
    // The server's own code for a turn it judged failed after the 200 stream
    // had started. Arrives with the token in the stream trailer, and the
    // token signs it -- so a report carrying both is a server classification
    // (docs/policy/trace-feedback-automation.md section 3.3).
    let streamErrorReportCode: string | null = null;
    const adoptStreamErrorReport = (
      trailer: ReturnType<typeof parseChatStreamTrailer>
    ) => {
      if (!trailer?.errorReport) return;
      requestErrorReportToken = trailer.errorReport.token;
      streamErrorReportCode = trailer.errorReport.code;
    };
    // Declared here (not inside the try block below) so a stop mid-stream
    // can still show whatever was generated before the abort, instead of
    // discarding it -- the catch block needs to read it too.
    let assistantText = "";
    // What the catch block needs to decide whether a broken stream is handed
    // to attempt polling (lib/chatStreamReattach.ts) instead of ending here.
    let durableStream = false;
    let streamReadFailed = false;
    let serverReportedFailure = false;
    let detachPageLivenessListeners = () => {};
    const buildErrorReport = (
      traceId: string | null,
      errorCode: string,
      classificationSource: MessageErrorReportContext["errorClassificationSource"]
    ): MessageErrorReportContext | undefined =>
      traceId
        ? {
            traceId,
            // Every trace this closure sees arrived in a server response
            // (header or body); the token is what proves it, so a missing
            // token simply verifies as unverified later.
            traceProvenance: TRACE_PROVENANCE.serverGenerated,
            ...(requestErrorReportToken
              ? { errorReportToken: requestErrorReportToken }
              : {}),
            // What the panel calls the failure (`EMPTY_RESPONSE`) is this
            // client's word for it. When the server signed its own code for
            // the same turn, the report says that one.
            errorCode: streamErrorReportCode ?? errorCode,
            errorClassificationSource: streamErrorReportCode
              ? ERROR_CLASSIFICATION_SOURCE.server
              : classificationSource,
            occurredAt: new Date().toISOString(),
          }
        : undefined;

    /**
     * Ends this turn as an automatic timeout rather than as a stop.
     *
     * Three rules, all of them things the single 90s abort got wrong:
     *
     *  * it is an `error`, never `cancelled` -- nobody stopped anything, and
     *    a stopped panel is a state comparison and AI Review read;
     *  * whatever had already streamed is kept and the notice is appended to
     *    it, so a stream that died two paragraphs in leaves two paragraphs
     *    rather than one sentence about being stopped;
     *  * `error` rather than `incomplete`, because `incomplete` means the
     *    provider finished at its output-token ceiling. That is a completed
     *    answer with a withheld claim; this is a connection this app closed.
     *
     * The trace and the response's error-report token are preserved whenever
     * the headers had already arrived, so a report filed from here carries
     * the same context every other server error does.
     */
    const endAsTimeout = (
      errorCode: ChatTimeoutErrorCode,
      classificationSource: MessageErrorReportContext["errorClassificationSource"],
      partialText: string
    ) => {
      if (requestTraceId && typeof window !== "undefined") {
        window.localStorage.setItem(
          "tomverse_last_error_trace_id",
          requestTraceId
        );
      }
      const notice =
        errorCode === "CHAT_FIRST_RESPONSE_TIMEOUT"
          ? t("chat.firstResponseTimeout")
          : t("chat.streamIdleTimeout");
      const kept = partialText.trim();
      setAssistantMessage(
        assistantMessageId,
        `${kept && transcriptScope !== "conversation" ? `${kept}\n\n` : ""}${notice}${
          requestTraceId ? `\n${t("chat.traceId")}: ${requestTraceId}` : ""
        }`,
        "error",
        {
          errorCode,
          errorHadAttachments: attachments.length > 0,
          errorReport: buildErrorReport(
            requestTraceId,
            errorCode,
            classificationSource
          ),
        }
      );
    };

    /**
     * Ends a reattached turn that the server did not finish, exactly as the
     * catch block below would have ended it before reattaching existed: a
     * client timeout through `endAsTimeout`, and a body read that rejected
     * with no server code as the request-failure branch's generic error.
     *
     * The partial answer is not lost by either: only an account Chat panel
     * (transcriptScope "conversation") takes a hand-off, and there
     * `setAssistantMessage` writes an error turn's body from `assistantText`
     * -- which the hand-off's `finish` has just set to the longer of what was
     * shown and what the server checkpointed -- and the error sentence into
     * `recoveryNotice` beside it.
     */
    const endAsInterrupted = (interruption: ChatStreamInterruption) => {
      if (targetChatId) observeJourneyReply({ owner: panelIdentityKey, epoch: observedJourneyEpoch,
        conversationId: targetChatId, sourceUserMessageId,
        status: interruption.kind === "timeout" ? "cancelled" : "error", nonempty: false });
      if (interruption.kind === "timeout") {
        endAsTimeout(
          interruption.errorCode,
          ERROR_CLASSIFICATION_SOURCE.client,
          assistantText
        );
        return;
      }
      console.error("Chat request failed", {
        traceId: requestTraceId || undefined,
      });
      if (requestTraceId && typeof window !== "undefined") {
        window.localStorage.setItem("tomverse_last_error_trace_id", requestTraceId);
      }
      setAssistantMessage(
        assistantMessageId,
        `${t("chat.responseError")}${
          requestTraceId ? `\n${t("chat.traceId")}: ${requestTraceId}` : ""
        }`,
        "error",
        {
          errorCode: "UNKNOWN_ERROR",
          errorHadAttachments: attachments.length > 0,
          errorReport: buildErrorReport(
            requestTraceId,
            "UNKNOWN_ERROR",
            ERROR_CLASSIFICATION_SOURCE.client
          ),
        }
      );
    };

    /**
     * Hands a broken durable stream to the attempt poller of whichever panel
     * shows this conversation now, instead of ending it. The server's
     * checkpoint carries the answer on from wherever the connection dropped;
     * the panel keeps what it already showed until a checkpoint is at least
     * as long, and shows the server's final state. Accepted even when the user
     * has left the conversation: the record waits on the key for the next panel
     * that mounts on it, so a turn the server finishes meanwhile is shown as the
     * answer it became rather than frozen as an error.
     */
    const handOffInterruptedStream = (
      interruption: ChatStreamInterruption,
      conversationId: string
    ) => {
      const handedOff = handOffInterruptedChatAttempt(runKey, {
        assistantMessageId,
        conversationId,
        sourceUserMessageId,
        analyticsPromptId,
        finish: (checkpointed) => {
          assistantText = recoveredPartialText(assistantText, checkpointed);
          endAsInterrupted(interruption);
          latency.finish("failed", interruption.kind === "timeout" ? "client_deadline" : undefined);
        },
        // The poller showed the server's completed answer: the turn the user
        // sees is a completion, and its latency is recorded as one.
        completed: () => latency.finish("completed"),
      });
      if (!handedOff) return false;
      // The send's own `finally` must not record the hand-off as the turn's
      // end: the turn ends when the poller settles it, through one of the two
      // callbacks above.
      latencyHandedOff = true;
      // Diagnostics only, and only these fields.
      console.warn(
        JSON.stringify({
          event: "chat_client_stream_reattach",
          traceId: requestTraceId,
          modelId,
          interruption: interruption.kind,
          ...(interruption.kind === "timeout"
            ? { errorCode: interruption.errorCode }
            : {}),
        })
      );
      return true;
    };

    // The bundle actually presented, which a stale-recovery retry replaces.
    // `contextBundle` is what this send was prepared with; after one refusal
    // for drift the request is re-prepared and this becomes the new one.
    let activeContextBundle = researchMode ? null : contextBundle ?? null;
    let contextBundleRetries = 0;
    let contextBundleCollisionRetries = 0;
    // The one automatic resend a transient database refusal earns.
    let transientDatabaseRetries = 0;
    let memoryUsedCount = 0;
    // Set only on a turn the Router actually chose the model for. The server
    // omits both headers on a manual turn and on an Auto turn that fell back,
    // so "absent" already means "no routing decision to show".
    let routedModelId: string | null = null;
    let routedReason: string | null = null;
    let autoRewrite: string | null = null;
    let knowledgeChunkCount = 0;
    // Once a Guest Auto POST is attempted, a transport failure cannot prove
    // whether the server stopped before or after its durable financial claim.
    // Keep that uncertainty scoped to this exact logical turn; ordinary Guest
    // manual and pre-POST verification failures retain their existing retry.
    let guestAutoRequestStarted = false;

    /*
      An image turn: the saved question is answered by an image in this same
      conversation (POST .../image-turn), not by /api/chat. The route reserves
      and starts the image and writes the answer; the card on the answer polls
      the group for the pictures. Account Chat only -- a Guest has no saved
      question to answer.

      Two ways in: the composer's own image-intent call decided before the
      send (`imageTurn`), or -- on an Auto turn -- /api/chat decided it beside
      its router call and answered `X-Chat-Response-Mode: image-turn` before
      reserving anything (see the response-mode branches below).
    */
    const runImageTurn = async (request: ChatImageTurnRequest) => {
      const sentPrompt = getChatRuntimeLastPrompt(runKey);
      if (sentPrompt) {
        setChatRuntimeLastPrompt(runKey, {
          ...sentPrompt,
          imageTurn: {
            modelIds: request.modelIds,
            preset: request.preset,
            ...(request.prompt ? { prompt: request.prompt } : {}),
            ...(request.edit ? { edit: true as const } : {}),
            // A retry after a failed first try links the same routing decision.
            ...(request.routingDecisionId ? { routingDecisionId: request.routingDecisionId } : {}),
            assistantMessageId,
            ...(request.comparison ? { comparison: request.comparison } : {}),
          },
        });
      }
      try {
        /*
          The request is idempotent on the answer id, so an outcome this
          client could not read -- a dropped connection, a 5xx, a body that
          did not parse -- is asked again under the same id rather than shown
          as a failure: the image may already be reserved, and asking again
          recovers that group instead of leaving the user to send the
          question a second time (and pay a second time). A readable refusal
          (4xx) is final.
        */
        const postImageTurn = async () => {
          const res = await fetch(
            `/api/conversations/${encodeURIComponent(targetChatId)}/image-turn`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                sourceUserMessageId,
                assistantMessageId,
                modelId,
                imageModelIds: request.modelIds,
                ...(request.comparison ? { imageGroupModelIds: request.comparison.modelIds } : {}),
                // Every panel's chat model, so the first request to reserve
                // the group also writes every panel's answer.
                ...(request.comparison?.panelModelIds
                  ? { imageGroupPanelModelIds: request.comparison.panelModelIds }
                  : {}),
                preset: request.preset,
                ...(request.prompt ? { prompt: request.prompt } : {}),
                // The photo is the one saved with the question; this only
                // says to edit it.
                ...(request.edit ? { edit: true } : {}),
                // Links the routing decision to the group it starts (content-free).
                ...(request.routingDecisionId ? { routingDecisionId: request.routingDecisionId } : {}),
              }),
              signal: controller.signal,
            }
          );
          const data: unknown = await res.json().catch(() => null);
          return { res, data };
        };
        let outcome: { res: Response; data: unknown } | null = null;
        for (let attempt = 0; attempt < CHAT_IMAGE_TURN_ATTEMPTS; attempt += 1) {
          if (attempt > 0) {
            await new Promise((resolve) => setTimeout(resolve, attempt * 1_500));
          }
          if (controller.signal.aborted) break;
          try {
            outcome = await postImageTurn();
            if (outcome.res.status < 500 && outcome.data !== null) break;
          } catch (error) {
            if (controller.signal.aborted) throw error;
            outcome = null;
          }
        }
        if (!outcome) throw new Error("Chat image turn outcome unknown.");
        const { res, data } = outcome;
        const body = (data ?? {}) as { content?: unknown; imageTurn?: unknown; error?: unknown; code?: unknown };
        let imageTurnRef = res.ok ? readChatImageTurnRef(body.imageTurn) : null;
        // A Review panel the image allowance refused may still have its paid
        // image: the panel that reserved the group wrote this panel's answer
        // too. Read it rather than show a refusal for an image that exists.
        if (!imageTurnRef && res.status === 429 && request.comparison) {
          const saved = await readRefusedReviewPanelAnswer({
            conversationId: targetChatId,
            assistantMessageId,
            signal: controller.signal,
          });
          if (saved) {
            imageTurnRef = saved.imageTurn;
            body.content = saved.content;
          }
        }
        if (!imageTurnRef) {
          const errorCode =
            typeof body.code === "string" ? body.code : "CHAT_IMAGE_TURN_FAILED";
          // A photo the edit refuses before reserving anything is explained in
          // the person's language, not by the server's English sentence.
          const editSourceCopyKey = imageEditSourceRefusalCode(errorCode)
            ? chatAttachmentErrorCopyKey(errorCode)
            : null;
          setAssistantMessage(
            assistantMessageId,
            editSourceCopyKey
              ? t(editSourceCopyKey)
              : typeof body.error === "string" ? body.error : t("chat.responseError"),
            "error",
            { errorCode }
          );
          return;
        }
        const content = typeof body.content === "string" ? body.content : "";
        setAssistantMessage(assistantMessageId, content, "normal", undefined, {
          imageTurn: imageTurnRef,
        });
        onResponseComplete?.(analyticsPromptId, modelId, content);
      } catch {
        setAssistantMessage(
          assistantMessageId,
          controller.signal.aborted ? t("chat.responseCancelled") : t("chat.responseError"),
          controller.signal.aborted ? "cancelled" : "error",
          controller.signal.aborted ? undefined : { errorCode: "CHAT_IMAGE_TURN_FAILED" }
        );
      }
    };
    if (imageTurn === null && !isGuestMode) {
      setAssistantMessage(assistantMessageId, reviewWorkspaceCopy[lang].unsupported, "normal");
      liveness.stop();
      endChatRuntimeRun(runKey, controller);
      return;
    }
    if (imageTurn && !isGuestMode) {
      try {
        onDispatchStarted?.();
        await runImageTurn(imageTurn);
      } finally {
        liveness.stop();
        endChatRuntimeRun(runKey, controller);
      }
      return;
    }

    let hasRouterLocationContinuation = false;
    try {
      if (researchMode === "preview" && researchDurable && !isGuestMode) {
        try {
        onDispatchStarted?.();
        const response = await fetch("/api/chat/research-preview/runs", {
          method: "POST", headers: { "Content-Type": "application/json", "Accept-Language": lang },
          body: JSON.stringify({ conversationId: targetChatId, sourceUserMessageId, assistantMessageId, modelId, locale: lang }),
          signal: controller.signal,
        });
        const value = await response.json().catch(() => null) as { run?: ResearchPreviewRunDto } | null;
        const run = value?.run;
        if (!response.ok || !run || run.conversationId !== targetChatId || run.assistantMessageId !== assistantMessageId) throw new Error("RESEARCH_RUN_OUTCOME_UNCONFIRMED");
        writeChatRuntimeMessages(runKey, current => current.map(message => message.id === assistantMessageId ? researchRunMessage(run) : message));
        } catch {
          // An interrupted create may already have queued a run. Only saved
          // status discovery can confirm it; never claim that a worker stopped.
          setAssistantMessage(assistantMessageId, t("chat.researchRunReadError"), "error", { errorCode: "RESEARCH_RUN_OUTCOME_UNCONFIRMED" });
        }
        return;
      }
      const sendChatRequest = async (turnstileToken?: string, recoverWithSavedLocation = false) => {
        // Human permission and guest verification happen before provider wait
        // time starts. The same source turn is continued after either prompt.
        liveness.stop();
        const fuseLocation = !researchMode && !turnPassages && !recoverWithSavedLocation && routerLocationTurn && !preparedLocationIntent && !mcpConnectionId && !admissionToken &&
          !deepResearchDepth && !reviewProvider && !isGuestMode && chatLocationIntentEnabled &&
          chatLocationSession.canPrepareIntent(panelIdentityKey);
        const checkLocationTurn = () => {
          if ((fuseLocation || recoverWithSavedLocation) && routerLocationTurn && !routerLocationTurn.isCurrent()) controller.abort();
          controller.signal.throwIfAborted();
        };
        checkLocationTurn();
        const readLocation = (routerDecision: boolean | null = null) => {
          const finishLocation = latency.stage("locationMs");
          return chatLocationSession.readForTurn(panelIdentityKey, controller.signal, chatLocationIntentEnabled && routerDecision !== false ? {
            turnId: sourceUserMessageId,
            requiresLocation: async () => {
              if (routerDecision === true) return true;
              const source = String(userMessage.content ?? "");
              const prepared = preparedLocationIntent && "readForSavedTurn" in preparedLocationIntent
                ? await preparedLocationIntent.readForSavedTurn(panelIdentityKey, source, controller.signal, latency.freshLocation)
                : preparedLocationIntent?.read(panelIdentityKey, source);
              if (typeof prepared === "boolean") return prepared;
              controller.signal.throwIfAborted();
              const finishIntent = latency.stage("locationIntentMs");
              try { return await requestChatLocationIntent(source, fetch, { turnstileToken }); }
              finally { finishIntent(); }
            },
          } : undefined).finally(finishLocation);
        };
        const locationFields = (fix: Awaited<ReturnType<typeof readLocation>>) =>
          fix && chatLocationSession.canShare(fix, panelIdentityKey) ? { currentLocation: fix } : {};
        const turnLocation = researchMode || fuseLocation ? null : await readLocation();
        checkLocationTurn();
        liveness = createChatLivenessWatchdog({ onExpire: onLivenessExpiry });
        onDispatchStarted?.();
        if (isGuestMode && guestAutoCapability) {
          guestAutoRequestStarted = true;
        }
        latency.dispatched();
        let omittedEarlierMessages = 0;
        const clientTimeZone = readBrowserTimeZone();
        const requestBody = {
          // UI-only turns never go to a provider, and this turn's own user
          // message is appended exactly once -- `messages` is the pre-send
          // snapshot, and the id filter keeps a re-render or a resend from
          // duplicating it.
          // The newest part that fits the request limits: a conversation
          // has no length limit, and one sent whole could not be continued
          // past them (lib/chatRequestLimits.ts).
          messages: researchMode ? [{ ...toChatRequestMessage(userMessage), id: sourceUserMessageId }] : fitChatRequestTranscript(
            requestTranscriptForScope(
              // A turn the person replaced is not shown to the model again.
              withoutSuperseded(messages, replacedIds),
              userMessage,
              transcriptScope
            )
              // A retry is a new visible turn but is still verified against
              // the original durable question. Preserve the earlier
              // user/error ordering, and change only the newly appended
              // request copy to the persisted source identity.
              .map((message) => message === userMessage
                ? { ...message, id: sourceUserMessageId }
                : message)
              .map(toChatRequestMessage),
            undefined,
            (omitted) => { omittedEarlierMessages = omitted; }
          ),
          // So the model is told when its history starts mid-conversation, and the date can be local.
          ...(omittedEarlierMessages > 0 ? { omittedEarlierMessages } : {}),
          ...(clientTimeZone ? { clientTimeZone } : {}),
          modelId: modelId,
          ...(turnstileToken ? { turnstileToken } : {}),
          ...(!isGuestMode
            ? {
                conversationId: targetChatId,
                assistantMessageId,
                // The saved user turn this response attempt is bound to.
                // The server fingerprints the attempt with it, so a reused
                // assistant id cannot be attached to a different question.
                sourceUserMessageId,
                // The turn this send replaces: recorded by the server with the
                // finished answer, even if this page is gone by then.
                ...(replacement.replacing() && !researchMode ? { supersedesMessageIds: replacement.replacing() } : {}),
              }
            : {}),
          ...(researchMode ? { researchMode } : {}),
          ...(deepResearchDepth ? { deepResearchDepth } : {}),
          ...(reasoningEffort ? { reasoningEffort } : {}),
          ...(studyMode ? { studyMode } : {}),
          ...(mcpConnectionId ? { mcpConnectionId } : {}),
          ...(admissionToken ? { admissionToken } : {}),
          ...(activeContextBundle ? { contextBundle: activeContextBundle } : {}),
          // Explicit references ride on the send itself, beside the signed
          // bundle: the server re-validates every ref against the project.
          ...projectReferenceFields(projectReferences),
          ...(effectiveWebSearchMode && effectiveWebSearchMode !== "off"
            ? { webSearchMode: effectiveWebSearchMode }
            : {}),
          ...(acknowledgedUnavailableAttachmentIds.length > 0
            ? { acknowledgedUnavailableAttachmentIds }
            : {}),
          ...(promptRefinerDecision ? { promptRefinerDecision } : {}),
          ...(isGuestMode && guestAutoCapability
            ? { guestAutoCapability, guestClientTurnId: sourceUserMessageId }
            : {}),
        };
        const post = (path: string, fields: Record<string, unknown>) => {
          const body = JSON.stringify({ ...requestBody, ...fields });
          controller.signal.throwIfAborted();
          if (!isGuestMode && !researchMode) observeJourneyDispatch(panelIdentityKey, targetChatId, sourceUserMessageId);
          return fetch(path, {
          method: "POST", headers: { "Content-Type": "application/json", ...(researchMode ? { "Accept-Language": lang } : {}), ...(turnPassages ? {[PASSAGE_HEADER]:turnPassages} : {}), ...(transcriptScope === "conversation" ? { [CHAT_REASONING_DISPLAY_HEADER]: "1" } : {}) },
          body,
          signal: controller.signal,
        });
        };
        const fusionFields = { routerLocationFusion: true, ...(routerLocationTurn?.scope === "existing" ? { routerLocationScope: "existing" } : {}) };
        let res = fuseLocation
          ? await post(ROUTER_LOCATION_ROUTE, fusionFields)
          : await post("/api/chat", locationFields(turnLocation));
        const locationRequest = fuseLocation ? await readRouterLocationRequest(res) : null;
        if (locationRequest) {
          hasRouterLocationContinuation = Boolean(locationRequest.continuation);
          checkLocationTurn();
          liveness.stop();
          const fix = await readLocation(locationRequest.requiresLocation);
          checkLocationTurn();
          liveness = createChatLivenessWatchdog({ onExpire: onLivenessExpiry });
          if (locationRequest.continuation) {
            res = await post(ROUTER_LOCATION_ROUTE, { ...locationFields(fix),
              ...fusionFields, routerLocationContinuation: locationRequest.continuation });
            await requireRouterLocationVersion(res);
          } else {
            res = await post("/api/chat", locationFields(fix));
          }
          if (res.headers.get("X-Chat-Response-Mode") === "router-location") {
            await res.body?.cancel();
            throw new Error("Unexpected second router location request");
          }
        }
        // Headers move the phase and deliberately do not extend the deadline:
        // the first-response budget is absolute from the moment the request
        // was issued, so server-side attachment extraction and the provider's
        // own thinking time share it instead of chaining two full budgets.
        latency.headers(res);
        liveness.noteHeaders();
        requestTraceId = res.headers.get("X-Request-ID");
        sourceReceipt = receiptForAttempt(res.headers.get(CONTINUATION_RECEIPT_HEADER), requestTraceId, assistantMessageId);
        if (sourceReceipt) setAssistantMessage(assistantMessageId, assistantText, "pending");
        // §13.4: the server's own count, taken from the response rather than
        // derived here. Absent means memory played no part -- which is not
        // the same as zero, and must not be shown as one.
        const reportedMemoryUsed = Number(
          res.headers.get("X-Chat-Memory-Used")
        );
        memoryUsedCount =
          Number.isSafeInteger(reportedMemoryUsed) && reportedMemoryUsed > 0
            ? reportedMemoryUsed
            : 0;
        // docs/policy/external-conversation-import-and-memory.md §14.3, read exactly as the line
        // above: a missing header is not a
        // zero, and both collapse to 0 here because the renderer states
        // neither.
        const reportedKnowledgeUsed = Number(
          res.headers.get("X-Chat-Knowledge-Used")
        );
        knowledgeChunkCount =
          Number.isSafeInteger(reportedKnowledgeUsed) &&
          reportedKnowledgeUsed > 0
            ? reportedKnowledgeUsed
            : 0;
        // Always this response's own header (or null): the token must never
        // outlive the trace it was signed for, or a retried request would
        // pair a stale token with a fresh trace and verify as a mismatch.
        // The badge on the reply is what makes the Auto toggle's promise --
        // "the one that answered is shown on the reply" -- keepable. Read from
        // this response rather than remembered, so a retry cannot pair a stale
        // routing decision with a fresh answer.
        routedModelId = res.headers.get("X-Chat-Routed-Model");
        routedReason = res.headers.get("X-Chat-Routed-Reason");
        autoRewrite = decodeAutoRewriteHeader(res.headers.get("X-Chat-Auto-Rewrite"));
        requestErrorReportToken = res.headers.get(ERROR_REPORT_TOKEN_HEADER);
        streamErrorReportCode = null;

        if (!res.ok) {
          const errorBody = await res.json().catch(() => null);
          requestTraceId =
            typeof errorBody?.traceId === "string"
              ? errorBody.traceId
              : requestTraceId;
          const requestError = new Error(`Chat request failed: ${res.status}`);
          (requestError as Error & { traceId?: string }).traceId =
            requestTraceId || undefined;
          (requestError as Error & { code?: string }).code =
            typeof errorBody?.code === "string" ? errorBody.code : undefined;
          (requestError as Error & { publicMessage?: string }).publicMessage =
            typeof errorBody?.error === "string" ? errorBody.error : undefined;
          (requestError as Error & { details?: unknown }).details =
            errorBody?.details;
          (requestError as Error & { retryAfter?: string }).retryAfter =
            res.headers.get("Retry-After") ?? undefined;
          throw requestError;
        }

        return res;
      };

      // Guests no longer solve Turnstile proactively on every send (each
      // panel independently doing so was tripping Cloudflare's risk engine
      // into showing a checkbox on nearly every message). Try without a
      // token first; the server only asks for one when its short-lived
      // "already verified" grant is missing or has expired.
      let response: Response;
      try {
        response = await sendChatRequest();
      } catch (error) {
        const code =
          error && typeof error === "object"
            ? (error as { code?: string }).code
            : undefined;
        const refusalDetails =
          error && typeof error === "object" &&
          (error as { details?: unknown }).details &&
          typeof (error as { details?: unknown }).details === "object"
            ? (error as { details: Record<string, unknown> }).details
            : undefined;
        const refusalReason = refusalDetails?.refusalReason;
        const recoverWithSavedLocation = refusalDetails?.routerLocationRecovery === "saved";
        if (isGuestMode && code === "TURNSTILE_REQUIRED") {
          // The coordinator guarantees only one panel actually runs the
          // challenge; the rest wait for that panel's verified retry to finish
          // and then retry without a token, because the grant cookie it
          // received already covers them. One widget, one token, one challenge.
          response = await runGuestChatRequest({
            sendWithToken: (turnstileToken) => sendChatRequest(turnstileToken),
            sendAfterGrant: () => sendChatRequest(),
          });
        } else if (
          !researchMode && !hasRouterLocationContinuation && promptRefinerAllowsAutomaticChatRecovery(promptRefinerDecision) &&
          code === "CHAT_CONTEXT_BUNDLE_STALE" &&
          refusalReason !== "already_consumed"
        ) {
          // The user changed their memory while this send was in flight, so
          // the context that was priced is not the context that would be
          // sent. §10 decides what may be done about it, and the decision is
          // a pure function rather than an `if` written twice.
          //
          // `streamStarted: false` is a fact about where this code sits, not
          // an assumption: this catch runs before the response body is read,
          // so nothing has reached the user yet.
          const recovery = decideBundleStaleRecovery({
            layout: contextLayout,
            priorAutomaticRetries: contextBundleRetries,
            streamStarted: false,
          });
          if (recovery.action === "surface_to_user") throw error;

          // Both surviving actions re-prepare; they differ in *whose* context
          // is prepared. A comparison must not put this panel on a snapshot
          // its siblings are not on, so the shell prepares one context for the
          // whole run and hands the same bundle to every panel that asks --
          // which is re-preparing the set, not retrying a panel. A
          // single-model send has no set, so the two collapse to the same
          // call.
          const refreshed = onContextBundleStale
            ? await onContextBundleStale({
                promptId: analyticsPromptId,
                modelId,
              })
            : recovery.action === "retry_after_preflight"
              ? await prepareChatContextBundle({
                  conversationId: isGuestMode ? null : targetChatId,
                  modelIds: [modelId],
                  prompt: text,
                  ...(activeContextBundle ? { previousContextBundle: activeContextBundle } : {}),
                  projectReferences,
                })
              : null;
          // Nothing to retry with. Re-sending the bundle that was just
          // refused would be a replay, and the server would refuse it again.
          if (!refreshed) throw error;

          contextBundleRetries += 1;
          activeContextBundle = refreshed;
          // Same assistant message id, same user message, same admission
          // token: the retry replaces the refused request rather than adding a
          // second turn or taking a second concurrency slot. The refused
          // request never reached `acquireChatAccess`, so its slot is still
          // this panel's to spend.
          response = await sendChatRequest(undefined, recoverWithSavedLocation);
        } else if (
          !researchMode && !hasRouterLocationContinuation && promptRefinerAllowsAutomaticChatRecovery(promptRefinerDecision) &&
          code === "CHAT_CONTEXT_BUNDLE_STALE" &&
          refusalReason === "already_consumed" &&
          !isGuestMode &&
          contextBundleCollisionRetries < 1
        ) {
          // This refusal happened after the server claimed and terminalized
          // the old durable attempt. Reusing its assistant id would reattach
          // to that failed attempt forever, so the one permitted recovery is
          // a fresh context preparation bound to a fresh assistant id.
          const refreshed = onContextBundleStale
            ? await onContextBundleStale({
                promptId: analyticsPromptId,
                modelId,
              })
            : contextLayout === "single"
              ? await prepareChatContextBundle({
                  conversationId: targetChatId,
                  modelIds: [modelId],
                  prompt: text,
                  ...(activeContextBundle ? { previousContextBundle: activeContextBundle } : {}),
                  projectReferences,
                })
              : null;
          if (!refreshed) throw error;

          const refusedAssistantMessageId = assistantMessageId;
          const freshAssistantMessageId = crypto.randomUUID();
          const pending = getChatRuntimeSnapshot(runKey).messages.find(
            (message) => message.id === refusedAssistantMessageId
          );
          if (!pending || pending.role !== "assistant" || pending.content) {
            throw error;
          }
          writeChatRuntimeMessages(runKey, (current) =>
            current.map((message) =>
              message.id === refusedAssistantMessageId
                ? {
                    ...message,
                    id: freshAssistantMessageId,
                    createdAt: new Date().toISOString(),
                  }
                : message
            )
          );
          assistantMessageId = freshAssistantMessageId;
          activeContextBundle = refreshed;
          contextBundleCollisionRetries += 1;
          response = await sendChatRequest(undefined, recoverWithSavedLocation);
        } else if (
          !researchMode && !hasRouterLocationContinuation && promptRefinerAllowsAutomaticChatRecovery(promptRefinerDecision) &&
          isTransientDatabaseCode(code) &&
          transientDatabaseRetries < 1 &&
          // A Guest Auto turn is one-shot by design; every other guest send
          // is the same request again, as before.
          !(isGuestMode && guestAutoCapability) &&
          !controller.signal.aborted
        ) {
          // The server refused before any provider call, because a database
          // connection did not open in time (503 DATABASE_TEMPORARILY_UNAVAILABLE
          // with Retry-After). Nothing was answered and nothing was paid for, so
          // the same question is sent once more after the pause the server
          // asked for. A second refusal falls through to the localized
          // "try again shortly" sentence below.
          //
          // Everything that makes a resend safe is the machinery the
          // `already_consumed` recovery above already relies on:
          //   * the saved question keeps its id, so it is not saved or shown
          //     twice -- only the request is repeated;
          //   * the answer gets a fresh id, because the server ended the first
          //     attempt as failed and the old id would reattach to it;
          //   * a prepared context bundle is single-use and may already have
          //     been consumed, so it is prepared again.
          transientDatabaseRetries += 1;
          liveness.stop();
          await waitForTransientRetry(
            transientDatabaseRetryDelayMs(
              (error as { retryAfter?: string } | null)?.retryAfter
            ),
            controller.signal
          );
          controller.signal.throwIfAborted();

          if (activeContextBundle) {
            let refreshed: string | null = null;
            try {
              refreshed = onContextBundleStale
                ? await onContextBundleStale({
                    promptId: analyticsPromptId,
                    modelId,
                  })
                : contextLayout === "single"
                  ? await prepareChatContextBundle({
                      conversationId: isGuestMode ? null : targetChatId,
                      modelIds: [modelId],
                      prompt: text,
                      previousContextBundle: activeContextBundle,
                      projectReferences,
                    })
                  : null;
            } catch {
              // The database is still not answering; the refusal below is
              // the honest result, not a failed refresh.
              refreshed = null;
            }
            if (!refreshed) throw error;
            activeContextBundle = refreshed;
          }
          controller.signal.throwIfAborted();

          if (!isGuestMode) {
            const refusedAssistantMessageId = assistantMessageId;
            const freshAssistantMessageId = crypto.randomUUID();
            const pending = getChatRuntimeSnapshot(runKey).messages.find(
              (message) => message.id === refusedAssistantMessageId
            );
            if (!pending || pending.role !== "assistant" || pending.content) {
              throw error;
            }
            writeChatRuntimeMessages(runKey, (current) =>
              current.map((message) =>
                message.id === refusedAssistantMessageId
                  ? {
                      ...message,
                      id: freshAssistantMessageId,
                      createdAt: new Date().toISOString(),
                    }
                  : message
              )
            );
            assistantMessageId = freshAssistantMessageId;
          }
          response = await sendChatRequest(undefined, recoverWithSavedLocation);
        } else {
          throw error;
        }
      }

      // Capture the successful dispatch's attribution before a first chunk:
      // an async job, a missing body or an early transport failure must not
      // inherit a model the user selected after this request began.
      writeChatRuntimeMessages(runKey, (previous) => previous.map((message) =>
        message.id === assistantMessageId
          ? { ...message, modelId: answeringModelId({ requestedModelId: modelId, routedModelId }) }
          : message
      ));

      if (response.headers.get("X-Chat-Response-Mode") === "image-turn") {
        // The server's Auto turn found an image request and stopped before
        // reserving anything; the same answer id makes the image.
        liveness.stop();
        const decision = readChatImageTurnRequest(
          ((await response.json().catch(() => null)) as { imageTurn?: unknown } | null)
            ?.imageTurn
        );
        if (!decision) throw new Error(t("chat.responseError"));
        await runImageTurn(decision);
        return;
      }

      if (response.headers.get("X-Chat-Response-Mode") === "async-job") {
        // Deep research doesn't stream -- the idle-timeout watchdog is
        // meaningless here (there's no single connection for it to guard),
        // and pollDeepResearchJob checks the abort signal itself instead.
        liveness.stop();
        await pollDeepResearchJob(
          runKey,
          assistantMessageId,
          Date.now(),
          controller.signal,
          analyticsPromptId
        );
        return;
      }

      if (response.headers.get("X-Chat-Response-Mode") === "durable-attempt") {
        liveness.stop();
        const payload = await response.json().catch(() => null);
        const attempt = parsePublicChatResponseAttempt(payload?.attempt);
        if (
          !attempt ||
          attempt.assistantMessageId !== assistantMessageId ||
          attempt.conversationId !== targetChatId ||
          attempt.sourceUserMessageId !== sourceUserMessageId
        ) {
          throw new Error(t("chat.responseBodyMissing"));
        }
        attemptBackedMessageIdsRef.current.add(assistantMessageId);
        durableAttemptIdentityRef.current.set(assistantMessageId, {
          conversationId: attempt.conversationId,
          sourceUserMessageId: attempt.sourceUserMessageId,
          requestedModelId: attempt.requestedModelId,
          analyticsPromptId,
        });
        durableAttemptRevisionsRef.current.set(
          assistantMessageId,
          attempt.checkpointRevision
        );
        const completedMessage = attempt.status === "completed"
          ? parseCompletedChatResponseMessage(payload?.message, attempt)
          : null;
        if (attempt.status === "completed" && !completedMessage) {
          throw new Error(t("chat.responseBodyMissing"));
        }
        writeChatRuntimeMessages(runKey, (current) =>
          current.map((message) =>
            message.id === assistantMessageId
              ? completedMessage ?? messageFromChatResponseAttempt(
                attempt,
                t("chat.responseError")
              )
              : message
          )
        );
        if (completedMessage) replacement.complete(completedMessage.status);
        else if (isActiveChatResponseAttempt(attempt)) parkReplacement(assistantMessageId, replacement);
        if (isActiveChatResponseAttempt(attempt)) {
          durableAttemptPollStartedRef.current.set(
            assistantMessageId,
            Date.now()
          );
          setDurableAttemptIds((current) =>
            current.includes(assistantMessageId)
              ? current
              : [...current, assistantMessageId]
          );
        }
        if (completedMessage) {
          // The attempt had already finished: its answer is saved and settled.
          followAnswerCreditsRef.current(runKey, attempt.conversationId, assistantMessageId);
          observeJourneyReply({ owner: panelIdentityKey, epoch: observedJourneyEpoch, conversationId: attempt.conversationId,
            sourceUserMessageId: attempt.sourceUserMessageId, status: completedMessage.status === "incomplete" ? "incomplete" : "normal", nonempty: Boolean(completedMessage.content.trim()) });
          onResponseComplete?.(
            analyticsPromptId,
            attempt.actualModelId ?? attempt.requestedModelId,
            completedMessage.content,
            completedMessage.searchMetadata
          );
        }
        return;
      }

      if (!response.body) {
        latencyFailure = "missing_response_body";
        throw new Error(t("chat.responseBodyMissing"));
      }

      durableStream = isDurableChatStreamResponse({
        responseMode: response.headers.get("X-Chat-Response-Mode"),
        transcriptScope,
        isGuest: isGuestMode,
        isReviewProjection: Boolean(reviewProvider),
        conversationId: targetChatId,
      });
      if (durableStream && typeof document !== "undefined") {
        // A frozen page runs no timers, so a connection that died while the
        // phone was locked or the app was in the background is checked the
        // moment the page is back, rather than whenever the watchdog's timer
        // next gets to run.
        const recheckLiveness = () => {
          if (document.visibilityState === "visible") liveness.checkNow();
        };
        document.addEventListener("visibilitychange", recheckLiveness);
        window.addEventListener("online", recheckLiveness);
        detachPageLivenessListeners = () => {
          document.removeEventListener("visibilitychange", recheckLiveness);
          window.removeEventListener("online", recheckLiveness);
        };
      }

      /*
        The read loop lives in lib/chatStreamConsumer.ts.

        It is out of this component so the liveness contract it implements can
        actually be executed: the required regressions are about *when* a turn
        is given up on, the unit lane cannot mount a client component, and a
        test that re-implemented this loop would only prove it agrees with
        itself. What it hands back is what this panel renders.
      */
      const streamed = await consumeChatStream({
        reader: response.body.getReader(),
        liveness,
        // A stream the server failed part way carries its error report in a
        // trailer written just before the break. A connection that simply
        // dropped has none, and that report stays unverified.
        onInterrupted: (json) => {
          const trailer = parseChatStreamTrailer(json);
          streamReadFailed = true;
          serverReportedFailure = Boolean(trailer?.errorReport);
          adoptStreamErrorReport(trailer);
        },
        onProgress: (progress) => {
          if (progress.displayText.trim() && sourceReceipt?.status === "unknown") sourceReceipt = { ...sourceReceipt, status: "dispatched" };
          if (progress.retryingWithModelId && sourceReceipt?.attempt === 0) sourceReceipt = { ...sourceReceipt, attempt: 1, status: "unknown" };
          latency.content(progress.displayText);
          assistantText = progress.displayText;
          setAssistantMessage(
            assistantMessageId,
            progress.displayText,
            "normal",
            undefined,
            {
                  modelId: answeringModelId({ requestedModelId: modelId, routedModelId,
                    retryingWithModelId: progress.retryingWithModelId }),
                  routedModelId: routedModelId && !progress.retryingWithModelId
                    ? routedModelId : undefined,
                  routedReason: routedModelId && !progress.retryingWithModelId
                    ? routedReason : undefined,
                  autoRewrite: routedModelId && !progress.retryingWithModelId
                    ? autoRewrite : undefined,
                  isGeneratingArtifact: progress.isGeneratingArtifact,
                  firstResponseDelayed: progress.firstResponseDelayed,
                  mcpProgress: progress.mcpProgress,
                  ...(progress.reasoning ? { reasoning: progress.reasoning } : {}),
                  ...(progress.generatingArtifactFormat
                    ? {
                        generatingArtifactFormat:
                          progress.generatingArtifactFormat,
                      }
                    : {}),
            }
          );
        },
      });
      latency.streamEnded();
      assistantText = streamed.displayText;
      // Set when the server announced a model change mid-response. Kept so the
      // finished message can say which model actually answered -- the routed
      // header named the model that was asked first, and it is no longer true.
      const retryingWithModelId = streamed.retryingWithModelId;
      const serverStallCode = streamed.serverStallCode;
      const searchMetadataJson = streamed.searchMetadataJson;
      const trailer = parseChatStreamTrailer(searchMetadataJson);
      adoptStreamErrorReport(trailer);
      sourceReceipt = receiptForAttempt(trailer?.continuationReceipt, requestTraceId, assistantMessageId, sourceReceipt) ?? sourceReceipt;
      const searchMetadata =
        (trailer?.searchMetadata as WebSearchExecution | null | undefined) ??
        null;
      // A `length` finish reason means the provider stopped at its output
      // ceiling: the text is real and stays exactly as streamed, but the
      // answer must not read as finished. No follow-up request is sent from
      // here -- continuing costs credits and is the user's decision.
      const completionStatus = trailer?.completion?.status ?? "normal";
      /*
        The files this turn produced, as the server recorded them.

        `?? []` rather than `?? undefined`: a turn that announced it was
        generating and then sent no artifacts in the trailer failed somewhere
        the collector could not name, and the honest end state is no card at
        all rather than a spinner that never resolves.
      */
      const artifacts = trailer?.artifacts ?? [];
      // A file the server kept is the answer even with no prose above it
      // (docs/policy/generated-artifacts.md section 8): the card is shown,
      // with this screen's own sentence, instead of "empty response". A
      // failure card alone is kept the same way -- it is what the server
      // stored, and what a reload will show -- but it is not a reply.
      const fileOnlyAnswer =
        !assistantText.trim() &&
        artifacts.some((artifact) => artifact.status === "ready");
      const cardOnlyAnswer = !assistantText.trim() && artifacts.length > 0;
      latencyFailure = serverStallCode ? "server_deadline"
        : trailer?.errorReport ? "server_reported_failure"
        : trailer?.persistence ? "response_persistence"
        : undefined;
      latencyCompleted = !latencyFailure && (Boolean(assistantText.trim()) || fileOnlyAnswer);

      // The server stopped waiting for the provider and said so. Checked
      // before the empty-response branch below, and that order is the whole
      // point: a stall reaches this code as a stream that closed with no
      // text, which is exactly what an empty response looks like -- and the
      // two are different events with different copy, different codes and
      // different counters.
      if (serverStallCode) {
        if (targetChatId) observeJourneyReply({ owner: panelIdentityKey, epoch: observedJourneyEpoch,
          conversationId: targetChatId, sourceUserMessageId, status: "timeout", nonempty: false });
        endAsTimeout(
          serverStallCode,
          ERROR_CLASSIFICATION_SOURCE.server,
          assistantText
        );
      } else if (!assistantText.trim() && !cardOnlyAnswer) {
        if (targetChatId) observeJourneyReply({ owner: panelIdentityKey, epoch: observedJourneyEpoch,
          conversationId: targetChatId, sourceUserMessageId, status: "normal", nonempty: false });
        if (requestTraceId && typeof window !== "undefined") {
          window.localStorage.setItem(
            "tomverse_last_error_trace_id",
            requestTraceId
          );
        }
        setAssistantMessage(
          assistantMessageId,
          // The server knows when the provider refused the user's own file;
          // "pick another model" is the wrong advice then (2026-11-21).
          `${t(trailer?.failure?.kind === "attachment_rejected"
            ? "chat.responseAttachmentRejected"
            : trailer?.persistence === "not_saved"
              ? "chat.responseNotSavedNotice"
              : trailer?.persistence === "unknown"
                ? "chat.responseSaveUnknownNotice"
                : "chat.responseEmpty")}${
            requestTraceId
              ? `\n${t("chat.traceId")}: ${requestTraceId}`
              : ""
          }`,
          "error",
          {
            errorCode: "EMPTY_RESPONSE",
            errorHadAttachments: attachments.length > 0,
            // EMPTY_RESPONSE is this client's name for a 200 stream that
            // ended with no text. The server judges the same turn itself and
            // signs its own code into the trailer (operator decision
            // 2026-11-16), which `buildErrorReport` then reports in place of
            // this one. Without that trailer -- an older server, signing not
            // configured -- the report is client-classified and unverified.
            // See docs/policy/trace-feedback-automation.md section 3.3.
            errorReport: buildErrorReport(
              requestTraceId,
              "EMPTY_RESPONSE",
              ERROR_CLASSIFICATION_SOURCE.client
            ),
          }
        );
      } else {
        setAssistantMessage(
          assistantMessageId,
          assistantText,
          completionStatus,
          undefined,
          {
            searchMetadata,
            // The summary streamed beside the answer, folded once it ends.
            ...(streamed.reasoning ? { reasoning: { ...streamed.reasoning, done: true } } : {}),
            // `medium` is a Desktop-only step; the web composer has no label for it.
            appliedReasoningEffort: trailer?.appliedReasoningEffort === "medium" ? undefined : trailer?.appliedReasoningEffort,
            // Always written, so a retry that produces no file clears the
            // cards the previous attempt left behind.
            artifacts,
            isGeneratingArtifact: false,
            generatingArtifactFormat: undefined,
            // The server did not (or could not confirm it did) save this
            // answer; say so under it.
            ...(trailer?.persistence ? { persistence: trailer.persistence } : {}),
            // Which notice an incomplete answer gets: the output ceiling, or
            // a provider stream that broke off.
            ...(completionStatus === "incomplete" && trailer?.completion?.incompleteReason
              ? { incompleteReason: trailer.completion.incompleteReason }
              : {}),
            ...(memoryUsedCount > 0 ? { memoryUsedCount } : {}),
            // Only when the Router chose it, and only when the answer did not
            // then fall back to something else: `retryingWithModelId` means a
            // different model produced the text, so a badge naming the routed
            // one would attribute the answer to a model that wrote none of it.
            ...(routedModelId && !retryingWithModelId
              ? { routedModelId, routedReason, ...(autoRewrite ? { autoRewrite } : {}) }
              : {}),
            ...(knowledgeChunkCount > 0 ? { knowledgeChunkCount } : {}),
            // §7: when the server fell back mid-response, the model that
            // answered is not the one this request was sent to. Recording the
            // request's model here would attribute the answer to a model that
            // produced none of it.
            modelId: answeringModelId({ requestedModelId: modelId, routedModelId, retryingWithModelId }),
          }
        );
        // Only an answer the server stored replaces the turn before it.
        replacement.complete(completionStatus, { saved: !trailer?.persistence });
        // Only a saved answer is linked to its charge.
        if (!trailer?.persistence) followAnswerCreditsRef.current(runKey, targetChatId, assistantMessageId);
        if (targetChatId) observeJourneyReply({ owner: panelIdentityKey, epoch: observedJourneyEpoch,
          conversationId: targetChatId, sourceUserMessageId, status: completionStatus,
          nonempty: Boolean(assistantText.trim()) || fileOnlyAnswer });
        onResponseComplete?.(
          analyticsPromptId,
          answeringModelId({ requestedModelId: modelId, routedModelId, retryingWithModelId }),
          assistantText,
          searchMetadata
        );
      }
    } catch (error: unknown) {
      // A durable stream that broke -- a client timeout, or a body read that
      // rejected with nothing the server signed -- is read from its attempt
      // row instead of ending here. Everything else takes the paths below,
      // unchanged; so does this turn, if the attempt ends without an answer.
      const interruption = decideChatStreamReattach({
        durableStream,
        aborted: controller.signal.aborted,
        abortCause: getChatRuntimeAbortCause(runKey, controller),
        streamReadFailed,
        serverReportedFailure,
      });
      // To the key the run belongs to, whether or not a panel shows it right
      // now: a conversation the user walked away from is polled when they
      // come back (lib/chatStreamReattach.ts).
      if (
        interruption &&
        targetChatId &&
        handOffInterruptedStream(interruption, targetChatId)
      ) {
        return;
      }
      latencyCompleted = false;
      if (serverReportedFailure) latencyFailure = "server_reported_failure";
      const requestError =
        error && typeof error === "object"
          ? (error as {
              name?: unknown;
              code?: unknown;
              traceId?: unknown;
              publicMessage?: unknown;
              details?: unknown;
            })
          : {};
      if (targetChatId) observeJourneyReply({ owner: panelIdentityKey, epoch: observedJourneyEpoch,
        conversationId: targetChatId, sourceUserMessageId,
        status: requestError.name === "AbortError" ? "cancelled" : "error", nonempty: false });
      const reportedErrorCode =
        typeof requestError.code === "string" ? requestError.code : "";
      const guestAutoTransportOutcomeUnknown =
        isGuestMode &&
        Boolean(guestAutoCapability) &&
        guestAutoRequestStarted &&
        !isGuestVerificationError(error) &&
        (requestError.name === "AbortError" || reportedErrorCode.length === 0);
      if (guestAutoTransportOutcomeUnknown) {
        // The browser has no positive evidence that the durable Guest hold or
        // provider dispatch did not happen. Persist a terminal error code in
        // the local transcript and remove every in-memory retry source. On a
        // reload the recovery index reads the same code and offers no replay.
        setChatRuntimeLastPrompt(runKey, null);
        setAssistantMessage(
          assistantMessageId,
          t("chat.responseError"),
          "error",
          {
            errorCode: "GUEST_AUTO_OUTCOME_UNKNOWN",
            errorHadAttachments: attachments.length > 0,
            errorReport: buildErrorReport(
              requestTraceId,
              "GUEST_AUTO_OUTCOME_UNKNOWN",
              ERROR_CLASSIFICATION_SOURCE.client
            ),
          }
        );
      } else if (requestError.name === "AbortError") {
        // Every abort raises the same `AbortError`, so the reason has to come
        // from the run rather than from the exception. A stop stays exactly
        // what it was; a liveness deadline is a different event and gets its
        // own code and its own sentence.
        const outcome = classifyChatAbort(
          getChatRuntimeAbortCause(runKey, controller)
        );
        if (outcome.kind === "timeout") {
          endAsTimeout(
            outcome.errorCode,
            // The client watched the clock, so the client classified it.
            // docs/policy/trace-feedback-automation.md: a client
            // classification is never promoted to a server fact, and the
            // report simply verifies as unverified.
            ERROR_CLASSIFICATION_SOURCE.client,
            assistantText
          );
        } else {
          // Keep whatever was already generated -- a stop mid-answer
          // shouldn't throw away useful partial content, only mark it as
          // stopped. Only fall back to the placeholder text if nothing had
          // streamed in yet (e.g. aborted before the first token).
          setAssistantMessage(
            assistantMessageId,
            assistantText.trim() ? assistantText : t("chat.responseCancelled"),
            "cancelled"
          );
          // A stop after some text is charged for what was written. Only a
          // turn of a saved conversation has a charge to show; the ref
          // refuses any other (answerCreditsConversationId).
          if (assistantText.trim()) followAnswerCreditsRef.current(runKey, targetChatId, assistantMessageId);
        }
      } else if (isGuestVerificationError(error)) {
        // The challenge itself ended without a token (failed / cancelled /
        // timeout / expired / unavailable) -- either in this panel or in the
        // verifying panel this one was waiting on. The panel gets the same
        // localized sentence every verification surface uses; the draft and
        // attachments live in the optimistic user turn, which stays.
        const failureTraceId = requestTraceId;
        if (failureTraceId && typeof window !== "undefined") {
          window.localStorage.setItem(
            "tomverse_last_error_trace_id",
            failureTraceId
          );
        }
        setAssistantMessage(
          assistantMessageId,
          `${t(guestVerificationFailureKey(error.kind))}${
            failureTraceId ? `\n${t("chat.traceId")}: ${failureTraceId}` : ""
          }`,
          "error",
          {
            errorCode: `GUEST_VERIFICATION_${error.kind.toUpperCase()}`,
            errorHadAttachments: attachments.length > 0,
            errorReport: buildErrorReport(
              failureTraceId,
              `GUEST_VERIFICATION_${error.kind.toUpperCase()}`,
              ERROR_CLASSIFICATION_SOURCE.client
            ),
          }
        );
      } else {
        const traceId =
          typeof requestError.traceId === "string"
            ? requestError.traceId
            : requestTraceId;
        console.error("Chat request failed", {
          traceId: traceId || undefined,
        });
        if (traceId && typeof window !== "undefined") {
          window.localStorage.setItem("tomverse_last_error_trace_id", traceId);
        }
        const errorCode = reportedErrorCode;
        if (errorCode === "GUEST_AUTO_OUTCOME_UNKNOWN") {
          // The authority and its logical turn have an unknown durable
          // receipt. Remove the in-memory retry source as well as withholding
          // the Chat restore action below; a fresh capability or UUID must not
          // silently buy the same failed turn again.
          setChatRuntimeLastPrompt(runKey, null);
        }
        const retryAfterSeconds =
          requestError.details &&
          typeof requestError.details === "object" &&
          typeof (requestError.details as Record<string, unknown>).retryAfterSeconds === "number"
            ? (requestError.details as Record<string, number>).retryAfterSeconds
            : null;
        const localizedRequestError =
          // A verification code surfacing here means the recovery flow itself
          // was refused again (e.g. the grant cookie was not honoured). The
          // server's English sentence must never reach the panel raw -- the
          // guest reads the same localized verification copy as everywhere
          // else, and the trace id below keeps it diagnosable.
          errorCode === "REASONING_EFFORT_UNAVAILABLE"
            ? reasoningEffortCopy[lang].unavailable
          : errorCode === "TURNSTILE_REQUIRED" || errorCode === "TURNSTILE_FAILED"
            ? t("chat.guestVerificationFailed")
          : errorCode === "TURNSTILE_UNAVAILABLE" ||
              errorCode === "TURNSTILE_NOT_CONFIGURED" ||
              errorCode === "SECURITY_NOT_CONFIGURED"
            ? t("chat.guestVerificationUnavailable")
          : isTransientDatabaseCode(errorCode)
            // Raised by the chat route and by the shared rate limiter alike.
            // Reaching here means the one automatic resend was already spent
            // (or never applied), so the person is asked to try again.
            ? t("chat.databaseTemporarilyUnavailable")
          : errorCode === "CHAT_APPLICATION_ERROR"
            // The server's sentence for this code is a fixed Korean one. A
            // database fault after paid work began (a search, a router call, a
            // scanned page) ends here instead of as a resend, so it reads as
            // the generic failure in the person's own language.
            ? t("chat.responseError")
          : CHAT_SEND_LOCALIZED_ATTACHMENT_CODES.has(errorCode) &&
              chatAttachmentErrorCopyKey(errorCode)
            ? t(chatAttachmentErrorCopyKey(errorCode) as string)
          : errorCode === "CHAT_RATE_LIMITED"
            ? t("chat.tooManyRequestsRetry").replace(
                "{seconds}",
                String(Math.max(1, retryAfterSeconds ?? 5))
              )
            : errorCode === "CHAT_CONTEXT_BUNDLE_STALE"
              // The terminal state of §10: this send was priced against a
              // memory context that no longer matches, and the recovery was
              // either already spent (a single-model retry) or is not this
              // panel's to take (a comparison). The server's English sentence
              // never reaches the panel -- the user is told what happened in
              // their own language, and that sending again is what fixes it.
              ? t("chat.contextBundleStale")
            : errorCode === "PLAN_ENTITLEMENT_EXHAUSTED"
              ? t("chat.planEntitlementExhausted")
            : errorCode === "CONCURRENT_RESERVATION_CONFLICT"
              ? t("chat.concurrentReservationConflict")
            : errorCode === "CREDIT_BALANCE_INSUFFICIENT" ||
          errorCode === "CREDIT_COST_ALLOWANCE_INSUFFICIENT"
            ? t("chat.comparisonCreditsInsufficient")
            : errorCode === "OPERATIONAL_COST_GUARDRAIL_TRIGGERED"
              ? t("chat.operationalCostGuardrail")
              : errorCode === "INTERNAL_DAILY_COST_SAFETY_LIMIT"
              ? t("chat.internalDailyCostSafetyLimit")
              : errorCode === "INTERNAL_MONTHLY_COST_SAFETY_LIMIT"
                ? t("chat.internalMonthlyCostSafetyLimit")
                : errorCode === "PROVIDER_BUDGET_EXHAUSTED" ||
                    errorCode === "PROVIDER_DAILY_SPEND_LIMIT_REACHED" ||
                    errorCode === "PROVIDER_SPEND_LIMIT_REACHED"
                  ? t("chat.providerCostSafetyLimit")
                  : errorCode === "PLAN_DAILY_CREDIT_LIMIT_REACHED"
                    ? t("chat.dailyPlanCreditsUnavailable")
                    : errorCode === "CHAT_CONCURRENCY_EXCEEDED"
                    ? t("chat.comparisonConcurrencyLimit")
                    : errorCode === "CHAT_IP_CONCURRENCY_EXCEEDED"
                    ? t("chat.networkConcurrencyLimit")
                    : errorCode === "FREE_PRO_MODEL_QUOTA_EXCEEDED"
                      ? t("chat.comparisonHigherCostQuotaExceeded")
                  : errorCode === "CHAT_QUOTA_EXCEEDED"
                    ? t("chat.comparisonDailyCreditsInsufficient")
                    : chatSendErrorCopyKey(errorCode)
                      // The remaining refusals the server words in English (or a
                      // fixed Korean sentence): said in the person's language.
                      ? t(chatSendErrorCopyKey(errorCode) as string)
                    : null;
        const costSafetyDetails = isChatCostSafetyCode(errorCode)
          ? formatChatCostSafetyDetails(requestError.details)
          : "";
        // The replacement travels as data (see the MODEL_RETIRED branch in
        // app/api/chat/route.ts) so the sentence stays in the user's language
        // and still names the model that actually took over. Without a
        // replacement the copy stays generic rather than naming a model that
        // has nothing to do with the one that was retired.
        const replacementModelName =
          requestError.details &&
          typeof requestError.details === "object" &&
          typeof (requestError.details as Record<string, unknown>)
            .replacementModelName === "string"
            ? ((requestError.details as Record<string, string>)
                .replacementModelName)
            : null;
        const retiredMessage = replacementModelName
          ? t("chat.modelRetiredWithReplacement").replace(
              "{model}",
              replacementModelName
            )
          : t("chat.modelRetired");
        // MODEL_TEMPORARILY_UNAVAILABLE carries the same kind of payload
        // (EM-15). Two fields rather than one, because they are not the same
        // thing: a copy key is a fact this app knows how to say in seven
        // languages, while an operator's note is their words in whatever
        // language they wrote them, and rendering the second as if it were the
        // first is how one English sentence reached every locale.
        const details =
          requestError.details && typeof requestError.details === "object"
            ? (requestError.details as Record<string, unknown>)
            : null;
        const noticeCopyKey =
          typeof details?.noticeCopyKey === "string" ? details.noticeCopyKey : null;
        const noticeText =
          typeof details?.noticeText === "string" ? details.noticeText : null;
        const unavailableMessage = noticeCopyKey
          ? replacementModelName
            ? t(noticeCopyKey).replace("{model}", replacementModelName)
            : t(noticeCopyKey)
          : noticeText;
        setAssistantMessage(
          assistantMessageId,
          `${errorCode === "MODEL_RETIRED"
            ? retiredMessage
            : errorCode === "MODEL_TEMPORARILY_UNAVAILABLE" && unavailableMessage
            ? unavailableMessage
            : localizedRequestError || typeof requestError.publicMessage === "string"
              ? localizedRequestError || requestError.publicMessage
              : t("chat.responseError")}${
            costSafetyDetails ? `\n${costSafetyDetails}` : ""
          }${
            traceId ? `\n${t("chat.traceId")}: ${traceId}` : ""
          }`,
          "error",
          {
            errorCode: errorCode || "UNKNOWN_ERROR",
            errorHadAttachments: attachments.length > 0,
            errorReport: buildErrorReport(
              traceId,
              errorCode || "UNKNOWN_ERROR",
              errorCode
                ? ERROR_CLASSIFICATION_SOURCE.server
                : ERROR_CLASSIFICATION_SOURCE.client
            ),
          },
          /*
            The recovery this refusal offers, carried on the message itself.

            Held here rather than in a component-level "last error" so that a
            comparison with three panels shows the offer on the panel that was
            actually refused, and so re-rendering cannot move it. Absent for
            every other error code.
          */
          errorCode === "ATTACHMENT_UNAVAILABLE"
            ? {
                unavailableAttachmentIds: Array.isArray(
                  details?.unavailableAttachmentIds
                )
                  ? (details.unavailableAttachmentIds as unknown[]).filter(
                      (id): id is string => typeof id === "string"
                    )
                  : [],
                canContinueWithoutUnavailableAttachments:
                  details?.canContinueWithout === "true",
              }
            : undefined
        );
      }	
    } finally {
	  liveness.stop();
      detachPageLivenessListeners();
      if (!latencyHandedOff) {
        const abort = controller.signal.aborted ? classifyChatAbort(getChatRuntimeAbortCause(runKey, controller)) : null;
        const failure = abort?.kind === "timeout" ? "client_deadline" : latencyFailure;
        latency.finish(latencyCompleted ? "completed" : abort?.kind === "cancelled" ? "cancelled" : "failed", failure);
      }

      endChatRuntimeRun(runKey, controller);
      // A guest answer can finish while no panel is mounted on this
      // conversation, and an effect on `messages` of an unmounted component
      // never fires. Written here so the transcript localStorage holds is the
      // finished one, not the last frame the user happened to be looking at.
      persistGuestTranscript(runKey, targetChatId);
    }
  }, [
    assistantMessageWriter,
    panelIdentityKey,
    isGuestMode,
    onContextBundleStale,
    messages,
    modelId,
    onResponseComplete,
    persistGuestTranscript,
    chatLocationIntentEnabled,
    pollDeepResearchJob,
    runGuestChatRequest,
    sessionUserId,
    t,
    lang,
    webSearchMode,
    transcriptScope,
    reviewProvider,
    currentProduct,
    initialConversationId,
  ]);

  const handleRestoreQuestion = useCallback((assistantMessageId: string) => {
    if (transcriptScope !== "conversation" || !onRestorePrompt ||
        isChatRuntimeStreaming(runtimeKeyRef.current)) return;
    const prompt = recoveryPromptForMessage(
      getChatRuntimeSnapshot(runtimeKeyRef.current).messages,
      assistantMessageId,
      initialConversationId
    );
    if (prompt) onRestorePrompt(prompt);
  }, [initialConversationId, onRestorePrompt, transcriptScope]);

  const handleRetryQuestion = useCallback((assistantMessageId: string) => {
    if (transcriptScope !== "conversation" || !onRetryPrompt ||
        isChatRuntimeStreaming(runtimeKeyRef.current)) return;
    const prompt = recoveryPromptForMessage(
      getChatRuntimeSnapshot(runtimeKeyRef.current).messages,
      assistantMessageId,
      initialConversationId
    );
    if (prompt && prompt.attachments.length === 0) onRetryPrompt(prompt);
  }, [initialConversationId, onRetryPrompt, transcriptScope]);

  /**
   * Asks the newest finished answer's question again ("Regenerate", "Try
   * another model" once a model is chosen) or sends an edited copy of it.
   *
   * Both go through the shell's ordinary retry send, so the turn is validated,
   * priced and charged like any question typed into the composer. Nothing is
   * deleted: the replaced question and answer are noted as replaced
   * (lib/chatSupersededTurns.ts) when the new send actually starts.
   */
  const handleReplaceLastTurn = useCallback((editedText?: string) => {
    if (transcriptScope !== "conversation" || !onRetryPrompt || !initialConversationId ||
        isChatRuntimeStreaming(runtimeKeyRef.current)) return;
    const turn = lastReplaceableTurn(getChatRuntimeSnapshot(runtimeKeyRef.current).messages);
    if (!turn || !canResendQuestion(turn)) return;
    const text = (editedText ?? turn.question.content).trim();
    if (!text) return;
    armSupersede(initialConversationId, text, [turn.question.id, turn.answer.id]);
    onRetryPrompt({ text, attachments: [], targetChatId: initialConversationId });
  }, [initialConversationId, onRetryPrompt, transcriptScope]);
  const handleRegenerateAnswer = useCallback(() => handleReplaceLastTurn(), [handleReplaceLastTurn]);

  /**
   * Sends a concurrency-refused question again, in place of the refused turn.
   *
   * The refusal came before any provider call or reservation, so the turn
   * left nothing behind: the refused card is dropped and the question is sent
   * again under the bubble already on screen (its id is reused, so it is not
   * shown twice) and bound to the same saved question as before.
   */
  const handleRetryConcurrency = useCallback((assistantMessageId: string) => {
    const key = runtimeKeyRef.current;
    const lastPrompt = getChatAppRetryPrompt(key);
    if (!lastPrompt || isGuestAutoRetryBlocked(isGuestMode, lastPrompt)) return;
    const snapshot = getChatRuntimeSnapshot(key).messages;
    const failedIndex = snapshot.findIndex((message) => message.id === assistantMessageId);
    const question = snapshot[failedIndex - 1];
    if (failedIndex !== snapshot.length - 1 || question?.role !== "user") return;
    const preparationToken = beginSendPreparation(key);
    if (!preparationToken) return;

    void (async () => {
      try {
        const settingsReady = (await onBeforeSend?.(lastPrompt.targetChatId)) ?? true;
        if (!settingsReady || isChatRuntimeStreaming(key)) return;
        writeChatRuntimeMessages(key, (prev) =>
          prev.filter((message) => message.id !== assistantMessageId)
        );
        await handleSendPrompt(
          lastPrompt.text,
          lastPrompt.targetChatId,
          question.id,
          lastPrompt.attachments,
          null,
          undefined,
          undefined,
          undefined,
          "single",
          lastPrompt,
          [],
          lastPrompt.sourceUserMessageId
        );
      } finally {
        endSendPreparation(key, preparationToken);
      }
    })();
  }, [beginSendPreparation, endSendPreparation, handleSendPrompt, isGuestMode, onBeforeSend]);

  const handleRetryLast = useCallback(() => {
    const lastPrompt = getChatAppRetryPrompt(runtimeKeyRef.current);
    if (!lastPrompt || isGuestAutoRetryBlocked(isGuestMode, lastPrompt)) return;
    const preparationKey = runtimeKeyRef.current;
    const preparationToken = beginSendPreparation(preparationKey);
    if (!preparationToken) return;

    // Unlike a fresh send, a retry doesn't go through handleGlobalSubmit or
    // handleModelOnlySubmit -- both of which flush any pending model-list
    // sync via onBeforeSend first. Skipping that here means a request that
    // failed because the server hadn't yet seen a just-added model would
    // keep failing on every retry, since nothing ever re-flushes the sync.
    void (async () => {
      try {
        const settingsReady = (await onBeforeSend?.(lastPrompt.targetChatId)) ?? true;
        if (!settingsReady) return;

        await handleSendPrompt(
          lastPrompt.text,
          lastPrompt.targetChatId,
          // An image retry answers the same saved question in place, so the
          // question keeps its own id instead of showing a second copy.
          lastPrompt.imageTurn ? lastPrompt.sourceUserMessageId : crypto.randomUUID(),
          lastPrompt.attachments,
          null,
          undefined,
          undefined,
          undefined,
          "single",
          // Repeats the request that was made. A turn the web-search offer sent
          // searched without changing the conversation's switch, so retrying it
          // through the stored mode would quietly send it with search off.
          lastPrompt,
          [],
          lastPrompt.sourceUserMessageId,
          undefined,
          undefined,
          undefined,
          // An image turn is retried as the same image request.
          lastPrompt.imageTurn
        );
      } finally {
        endSendPreparation(preparationKey, preparationToken);
      }
    })();
  }, [beginSendPreparation, endSendPreparation, handleSendPrompt, isGuestMode, onBeforeSend]);

  /**
   * Re-sends the last prompt, acknowledging files the server said are gone.
   *
   * Deliberately *not* `handleRetryWithoutAttachments` below. That one drops
   * this turn's own attachments and is the answer to "the file could not be
   * parsed"; this one keeps every attachment reference exactly as it is and
   * tells the server that a specific set of already-missing files may be
   * skipped for this request. The stored messages, the attachment rows and
   * the cards are untouched either way -- what changes is one request.
   */
  const handleContinueWithoutUnavailableAttachments = useCallback(
    (attachmentIds: string[]) => {
      const lastPrompt = getChatRuntimeLastPrompt(runtimeKeyRef.current);
      if (!lastPrompt) return;
      if (attachmentIds.length === 0) return;
      const preparationKey = runtimeKeyRef.current;
      const preparationToken = beginSendPreparation(preparationKey);
      if (!preparationToken) return;

      void (async () => {
        try {
          const settingsReady =
            (await onBeforeSend?.(lastPrompt.targetChatId)) ?? true;
          if (!settingsReady) return;

          await handleSendPrompt(
            lastPrompt.text,
            lastPrompt.targetChatId,
            crypto.randomUUID(),
            lastPrompt.attachments,
            null,
            undefined,
            null,
            null,
            "single",
            { reasoningEffort: lastPrompt.reasoningEffort, studyMode: lastPrompt.studyMode },
            attachmentIds,
            lastPrompt.sourceUserMessageId
          );
        } finally {
          endSendPreparation(preparationKey, preparationToken);
        }
      })();
    },
    [beginSendPreparation, endSendPreparation, handleSendPrompt, onBeforeSend]
  );

  const handleRetryWithoutAttachments = useCallback(() => {
    const lastPrompt = getChatRuntimeLastPrompt(runtimeKeyRef.current);
    if (!lastPrompt) return;
    const preparationKey = runtimeKeyRef.current;
    const preparationToken = beginSendPreparation(preparationKey);
    if (!preparationToken) return;

    void (async () => {
      try {
        const settingsReady = (await onBeforeSend?.(lastPrompt.targetChatId)) ?? true;
        if (!settingsReady) return;

        const retryRequestId = crypto.randomUUID();
        let retrySourceUserMessageId = retryRequestId;
        if (!isGuestMode) {
          const response = await fetch(
            `/api/conversations/${lastPrompt.targetChatId}/messages`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                messages: [{
                  clientRequestId: retryRequestId,
                  role: "user",
                  content: lastPrompt.text,
                  modelId,
                }],
              }),
            }
          );
          const body = await response.json().catch(() => null);
          if (!response.ok) {
            throw new Error(`Attachment-free retry save failed: ${response.status}`);
          }
          const mapping = parseMessageSaveMapping(body, retryRequestId);
          if (!mapping) {
            throw new Error("Attachment-free retry save returned no valid id mapping.");
          }
          retrySourceUserMessageId = mapping.messageId;
        }

        await handleSendPrompt(
          lastPrompt.text,
          lastPrompt.targetChatId,
          retrySourceUserMessageId,
          [],
          null,
          undefined,
          undefined,
          undefined,
          "single",
          lastPrompt,
          [],
          retrySourceUserMessageId
        );
      } catch (error) {
        console.error("attachment-free retry user message save failed:", error);
        dispatchAppToast(t("chat.retryQuestionSaveFailed"), "error");
      } finally {
        endSendPreparation(preparationKey, preparationToken);
      }
    })();
  }, [
    beginSendPreparation,
    endSendPreparation,
    handleSendPrompt,
    isGuestMode,
    modelId,
    onBeforeSend,
    t,
  ]);

  useEffect(() => {
    if (!isGuestMode && status === "loading") return;
    if (!isGuestMode && !session?.user) return;
    if (!promptPayload || promptPayload.chatId !== initialConversationId) return;
    // The payload is not cleared once its panels have consumed it, so this
    // effect re-runs for whatever model the panel is showing later. Only the
    // models the send was made for may answer it -- a model swapped in
    // afterwards was not part of this run and has no answer to give here.
    if (!promptPayload.modelIds.includes(modelId)) return;
    if (transcriptScope === "conversation" && !runtime.isLoaded) {
      // Only the explicit receipt provenance makes this a durable Message.
      // Guest and legacy non-durable payloads must never receive "saved" copy.
      if (!promptPayload.messageWasDurablySaved) return;
      // If this
      // incomplete panel is merely remounted (responsive shell change or a
      // successful retry), the parent still points at the same conversation
      // and ignores this cleanup. If the user actually leaves, the parent
      // records one conversation-scoped disposition and shows it only when
      // that originating conversation is selected again. Never retain the
      // payload for an automatic provider call after navigation.
      return () => {
        onSavedQuestionNotSent?.(
          panelIdentityKey,
          promptPayload.identityEpoch,
          promptPayload.chatId,
          promptPayload.id,
          promptPayload.conversationSelectionTicket,
          "conversation-left"
        );
      };
    }

    const promptKey = `${promptPayload.id}:${promptPayload.chatId}:${modelId}`;
    if (processedPromptKeys.has(promptKey)) return;

    let cancelled = false;
    let claimed = false;
    let retainClaim = false;
    let providerStarted = false;
    let dispositionReported = false;
    const reportDisposition = (reason: "terminal" | "conversation-left") => {
      if (dispositionReported || transcriptScope !== "conversation" ||
          !promptPayload.messageWasDurablySaved) return;
      dispositionReported = true;
      onSavedQuestionNotSent?.(
        panelIdentityKey,
        promptPayload.identityEpoch,
        promptPayload.chatId,
        promptPayload.id,
        promptPayload.conversationSelectionTicket,
        reason
      );
    };
    queueMicrotask(() => {
      if (cancelled || isPanelDisabled) return;
      if (processedPromptKeys.has(promptKey)) return;
      // Claimed before the barrier is awaited, not after: a re-render during
      // the await must not let a second pass start the same send.
      processedPromptKeys.add(promptKey);
      claimed = true;
      void (async () => {
        // Every other send path (global submit, per-panel follow-up, both
        // retries) flushes the model-settings sync before it sends. This one
        // did not, which made it the one way a request could reach /api/chat
        // ahead of the PATCH that puts its model into the conversation's
        // stored selection. Normally the flush is already satisfied and
        // resolves without a request; when it is not, the send waits for the
        // server rather than racing it.
        const settingsReady =
          (await onBeforeSendRef.current?.(promptPayload.chatId)) ?? true;
        if (cancelled) return;
        // Abandoned stays abandoned, exactly like the other send paths: a
        // refused flush has already told the user and put the screen back on
        // the selection the server confirmed, so re-sending behind that would
        // contradict it. The claim is deliberately kept so nothing picks the
        // payload up again. The model check catches the panel having moved on
        // while the flush was running -- sending then would file this answer
        // under a model the panel is no longer showing.
        if (!settingsReady || panelModelIdRef.current !== modelId) {
          retainClaim = true;
          reportDisposition("terminal");
          return;
        }
        if (transcriptScope === "conversation" &&
            !getChatRuntimeSnapshot(runtimeKey).isLoaded) {
          // A remount claimed a fresh history load while settings were being
          // confirmed. Keep the durable user Message but wait for the full
          // transcript (or its manual retry) before contacting a provider.
          processedPromptKeys.delete(promptKey);
          return;
        }
        retainClaim = true;
        void handleSendPrompt(
          promptPayload.text,
          promptPayload.chatId,
          promptPayload.userMessageId,
          promptPayload.attachments,
          promptPayload.id,
          modelId === "perplexity/sonar-deep-research"
            ? promptPayload.deepResearchDepth
            : undefined,
          promptPayload.admissionToken,
          promptPayload.contextBundle,
          promptPayload.contextLayout,
          promptPayload,
          [],
          promptPayload.userMessageId,
          () => {
            providerStarted = true;
            onProviderDispatchStarted?.(
              panelIdentityKey,
              promptPayload.identityEpoch,
              promptPayload.chatId,
              promptPayload.id
            );
          },
          promptPayload.promptRefinerDecision,
          promptPayload.guestAutoCapability,
          promptPayload.imageTurnsByModel
            ? promptPayload.imageTurnsByModel[modelId]
            : promptPayload.imageTurn,
          promptPayload.submittedAtMonotonicMs,
          promptPayload.preparationTimings,
          promptPayload.preparationReadyAtMonotonicMs,
          promptPayload.preparedLocationIntent,
          promptPayload.routerLocationTurn,
          promptPayload.sourcePassages,
          promptPayload.researchMode,
          promptPayload.researchDurable,
        ).then(() => {
          if (!providerStarted) reportDisposition("terminal");
        });
      })();
    });
    return () => {
      cancelled = true;
      if (claimed && !retainClaim) processedPromptKeys.delete(promptKey);
      if (!providerStarted) reportDisposition("conversation-left");
    };
  }, [
    handleSendPrompt,
    initialConversationId,
    isGuestMode,
    isPanelDisabled,
    modelId,
    onSavedQuestionNotSent,
    onProviderDispatchStarted,
    panelIdentityKey,
    promptPayload,
    runtime.isLoaded,
    runtimeKey,
    session?.user,
    status,
    transcriptScope,
  ]);

    const handleModelOnlySubmit = async () => {
        const trimmed = modelInput.trim();
        if (!trimmed || isSending || isPanelDisabled || !initialConversationId ||
            !getChatRuntimeSnapshot(runtimeKey).isLoaded) return;
        const preparationToken = beginSendPreparation(runtimeKey);
        if (!preparationToken) return;
        const originSelectionTicket = conversationSelectionTicket;
        const originIdentityEpoch = identityEpoch;

        try {
          const settingsReady = await onBeforeSend?.(initialConversationId) ?? true;
          if (!settingsReady) return;
          // Settings preparation can outlive this view's history load claim.
          // Do not persist or dispatch a follow-up against an incomplete page.
          if (!getChatRuntimeSnapshot(runtimeKey).isLoaded) return;
          const completeView = !isGuestMode
            ? captureChatRuntimeCompleteView(runtimeKey)
            : null;
          if (!isGuestMode && !completeView) return;

          const userRequestId = crypto.randomUUID();
          let userMsgId = userRequestId;

          if (!isGuestMode) {
            try {
                const response = await fetch(`/api/conversations/${initialConversationId}/messages`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        messages: [{ clientRequestId: userRequestId, role: "user", content: trimmed, modelId }],
                    }),
                });
                const body = await response.json().catch(() => null);
                if (!response.ok) {
                  throw new Error(`Model-only user message save failed: ${response.status}`);
                }
                const mapping = parseMessageSaveMapping(body, userRequestId);
                if (!mapping) {
                  throw new Error("Model-only user message save returned no valid id mapping.");
                }
                userMsgId = mapping.messageId;
                const retainsDispatchAuthority = onDurableUndispatchedAccepted?.(
                  panelIdentityKey,
                  originIdentityEpoch,
                  initialConversationId,
                  userMsgId,
                  originSelectionTicket
                ) === true;
                if (!retainsDispatchAuthority) return;
            } catch (error) {
                console.error("model-only user message save failed:", error);
                dispatchAppToast(t("chat.retryQuestionSaveFailed"), "error");
                return;
            }
          }

          if (completeView && !restoreChatRuntimeCompleteViewForSend(completeView)) {
            // A newer local turn owns this panel now. The Message is durable,
            // but this stale continuation has no authority to dispatch it.
            // Do not ask for a blind resend: that could duplicate the saved
            // question. The provider was never contacted for this turn.
            onSavedQuestionNotSent?.(
              panelIdentityKey,
              originIdentityEpoch,
              initialConversationId,
              userMsgId,
              originSelectionTicket,
              "terminal"
            );
            return;
          }
          setModelInput("");
          onFollowupSent?.(modelId);
          await handleSendPrompt(
            trimmed,
            initialConversationId,
            userMsgId,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            [],
            userMsgId,
            () => onProviderDispatchStarted?.(
              panelIdentityKey,
              originIdentityEpoch,
              initialConversationId,
              userMsgId
            )
          );
        } finally {
          endSendPreparation(runtimeKey, preparationToken);
        }
    };

  return (
      <div className="flex flex-1 min-h-0 flex-col overflow-hidden bg-white text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      {!isPanelDisabled ? (
              <div className="flex flex-1 min-h-0 flex-col overflow-hidden">
                  <div className="min-h-0 flex-1 overflow-hidden">
      {!isCurrentMessageViewLoaded && sendEcho && !runtime.loadFailed ? (
        // A first send adopts its new conversation mid-flight, and that
        // conversation's history loads behind it; the question stays on
        // screen rather than turning into a loading line.
        <div className="flex h-full flex-col justify-end overflow-y-auto px-3 py-4 md:px-6">
          <SendEchoTurn echo={sendEcho} />
        </div>
      ) : !isCurrentMessageViewLoaded ? (
        <div
          data-testid={runtime.loadFailed
            ? "chat-history-load-error" : "chat-panel-loading"}
          role={runtime.loadFailed ? "alert" : undefined}
          aria-busy={!runtime.loadFailed}
          className={runtime.loadFailed
            ? "flex h-full flex-col items-center justify-center gap-3 px-4 text-center text-xs text-zinc-500"
            : "flex h-full items-center justify-center text-xs text-zinc-500"}
        >
          {runtime.loadFailed ? (
            <>
              <p>{t("chat.workspaceError.title")}</p>
              <p>{t("chat.workspaceError.body")}</p>
              <button
                type="button"
                data-testid="chat-history-load-retry"
                onClick={() => {
                  settledViewKeyRef.current = null;
                  setHistoryLoadRetry((current) => current + 1);
                }}
                className="min-h-11 rounded-lg border border-zinc-300 px-4 text-sm text-zinc-800 dark:border-zinc-700 dark:text-zinc-100"
              >
                {t("chat.workspaceError.retry")}
              </button>
            </>
          ) : t("auth.loading")}
        </div>
      ) : useCenteredWelcome &&
        isConversationEmpty &&
        !sendEcho &&
        // A continuation is not an empty conversation: the imported half is
        // its earlier turns, and they render inside this list.
        !hasImportedTranscript ? null : <ChatMessageList
        onResearchMessage={(message) => writeChatRuntimeMessages(runtimeKey, current => current.map(existing => existing.id === message.id ? { ...existing, ...message } : existing))}
        transcriptFooter={voiceHistoryRevision !== undefined && initialConversationId && !isGuestMode ? <VoiceConversationHistory conversationId={initialConversationId} revision={voiceHistoryRevision} /> : undefined}
        messages={
          // The imported half first, always: it is what this conversation
          // continues from. `useCenteredWelcome` drops the panel's own
          // non-transcript rows (the greeting) and never the imported ones,
          // which are transcript by definition.
          [
            ...(importedMessages ?? []),
            ...(useCenteredWelcome
              ? messages.filter(isTranscriptMessage)
              : messages),
          ]
        }
        importedTranscript={importedTranscript}
        onRetryLast={
          transcriptScope === "model" &&
          !isGuestAutoRetryBlocked(
            isGuestMode,
            getChatAppRetryPrompt(runtimeKey)
          )
            ? handleRetryLast
            : undefined
        }
        onRestoreQuestion={transcriptScope === "conversation" && onRestorePrompt
          ? handleRestoreQuestion : undefined}
        onRetryQuestion={transcriptScope === "conversation" && onRetryPrompt
          ? handleRetryQuestion : undefined}
        // In Chat the shell's close-model handler opens the model picker.
        onChooseAnotherModel={transcriptScope === "conversation" ? onRequestCloseModel : undefined}
        onRegenerateAnswer={transcriptScope === "conversation" && onRetryPrompt ? handleRegenerateAnswer : undefined}
        onEditLastQuestion={transcriptScope === "conversation" && onRetryPrompt ? handleReplaceLastTurn : undefined}
        enableQuote={transcriptScope === "conversation" && currentProduct === "chat"}
        // Built from this transcript, which is the one on screen.
        onCompareInReview={transcriptScope === "conversation" && (onCompareContinuationInReview || onCompareInReview)
          ? (messageId) => {
              if (onCompareContinuationInReview) { onCompareContinuationInReview(messageId); return; }
              const handoff = chatReviewHandoffFor(messages, messageId, t("chat.compareInReviewContext"));
              // A file-only turn has no question of its own; an earlier one
              // would be compared against a document it was never asked about.
              if (handoff?.kind === "no-question") dispatchAppToast(t("chat.compareInReviewNeedsQuestion"), "info");
              else if (handoff) onCompareInReview?.(handoff.seed, { reattachFile: handoff.reattachFile });
            }
          : undefined}
        compareRequiresCompleted={Boolean(onCompareContinuationInReview)}
        onBranchFromAnswer={transcriptScope === "conversation" && currentProduct === "chat" ? onBranchFromAnswer : undefined}
        showAnswerCredits={transcriptScope === "conversation" && currentProduct === "chat" && !isGuestMode}
        // Both scopes: a concurrency refusal is the one failure Chat may
        // resend, since nothing of the refused turn ever ran (see the handler).
        // Without a held retry prompt (after a reload) Chat falls back to
        // restoring the question instead.
        onRetryConcurrency={
          getChatAppRetryPrompt(runtimeKey) &&
          !isGuestAutoRetryBlocked(isGuestMode, getChatAppRetryPrompt(runtimeKey))
            ? handleRetryConcurrency
            : undefined
        }
        onRetryWithoutAttachments={transcriptScope === "model" ? handleRetryWithoutAttachments : undefined}
        onContinueWithoutUnavailableAttachments={
          transcriptScope === "model" ? handleContinueWithoutUnavailableAttachments : undefined
        }
        onRequestCloseModel={onRequestCloseModel}
        hasMultipleActiveModels={hasMultipleActiveModels}
        currentModelId={modelId}
        currentPlan={currentPlan}
        isGuestMode={isGuestMode}
        currentProduct={currentProduct}
        guestImportAvailable={transcriptScope === "model"}
        currentChatId={initialConversationId}
        isSending={isSending}
        isSendPreparing={isSendPreparing}
        sendEcho={sendEcho}
        // A durable recovery poll is read-only. Without a server cancellation
        // contract, presenting the local AbortController as "stop" would lie:
        // it would only hide the poll while the provider kept running.
        onStopGenerating={runtime.isStreaming ? stopThisPanel : undefined}
      />}
                  </div>

                  {!hideModelOnlyInput && (
                  <form
                      onSubmit={(event) => {
                          event.preventDefault();
                          handleModelOnlySubmit();
                      }}
                      data-testid="model-only-form"
                      data-model-id={modelId}
                      className="flex shrink-0 items-end gap-2 border-t border-zinc-200 bg-zinc-50/80 p-3 dark:border-zinc-800 dark:bg-zinc-950/95"
                  >
                      <div className="flex min-w-0 flex-1 items-end gap-2 rounded-xl border border-zinc-200 bg-white px-3 py-2 shadow-sm focus-within:border-blue-500 dark:border-zinc-800 dark:bg-zinc-900">
                          <textarea
                              value={modelInput}
                              onChange={(event) => setModelInput(event.target.value)}
                              onKeyDown={(event) => {
                                  const action = getChatEnterKeyAction(
                                      event,
                                      isComposingKeydown(event),
                                      isMobileShell
                                  );
                                  if (action !== "submit") return;

                                  event.preventDefault();
                                  handleModelOnlySubmit();
                              }}
                              onCompositionStart={() => {
                                  isModelInputComposingRef.current = true;
                              }}
                              onCompositionEnd={() => {
                                  requestAnimationFrame(() => {
                                      isModelInputComposingRef.current = false;
                                  });
                              }}
                              disabled={isSending || isSendPreparing || !initialConversationId}
                              enterKeyHint={isMobileShell ? "enter" : undefined}
                              rows={1}
                              data-testid="model-only-input"
                              data-model-id={modelId}
                              placeholder={t("chat.modelOnlyPlaceholder")}
                              aria-label={interpolateModelOnlyLabel(
                                  t("chat.modelOnlyInputLabel"),
                                  getModel(modelId)?.name || modelId
                              )}
                              className="max-h-28 min-h-7 flex-1 resize-none border-0 bg-transparent py-1 text-sm leading-5 text-zinc-900 outline-none placeholder:text-zinc-400 disabled:opacity-50 dark:text-zinc-100 dark:placeholder:text-zinc-500"
                          />
                      </div>
                      <button
                          type="submit"
                          data-testid="model-only-send"
                          data-model-id={modelId}
                          disabled={!modelInput.trim() || isSending || isSendPreparing ||
                            !initialConversationId || !isCurrentMessageViewLoaded}
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-blue-600 text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:bg-zinc-300 disabled:text-zinc-500 dark:disabled:bg-zinc-800 dark:disabled:text-zinc-500"
                          title={t("chat.modelOnlySendTitle")}
                          aria-label={t("chat.modelOnlySendTitle")}
                      >
                          <ArrowUp className="h-5 w-5" />
                      </button>
                  </form>
                  )}
              </div>
      ) : (
        <div className="flex-1 flex flex-col items-center justify-center p-4 select-none">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-100 text-zinc-400 dark:bg-zinc-900 dark:text-zinc-600">
            <PauseCircle className="h-6 w-6" />
          </div>
          <div className="text-xs text-zinc-600 font-medium text-center break-keep dark:text-zinc-400">
            {t("chat.panelPaused")}
          </div>
        </div>
      )}
    </div>
  );
}


/** The X-Chat-Auto-Rewrite header (base64url UTF-8), or null when absent or unreadable. */
const decodeAutoRewriteHeader = (value: string | null): string | null => {
  if (!value) return null;
  try {
    const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes).trim();
    return text ? text.slice(0, 2_000) : null;
  } catch {
    return null;
  }
};

export const ChatApp = memo(ChatAppComponent);
