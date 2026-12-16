"use client";

import type { ResearchPreviewControls } from "@/components/chat/useResearchPreview";

import type { ChatPanelLocationIntent, RouterLocationTurn } from "@/lib/chatLocationClient";

import type { ReactNode } from "react";
import type { PendingSendEcho } from "@/components/chat/ChatMessageList";
import type { VisibleStarterCard } from "@/lib/chatStarterAvailability";
import type { ReviewWorkspaceControls, WorkspaceAppearanceControls } from "./useReviewWorkspace";
import { ChatCommandBar, ReviewCommandBar, ReviewNavigation, ReviewStudioWelcome, ReviewUnsupportedProviders } from "./ReviewStudioChrome";
import { useConversationDocumentTitle } from "./useConversationDocumentTitle";
import { reviewFocusHint, reviewReorderHint, reviewWorkspaceCopy } from "@/lib/reviewWorkspaceCopy";
import "./review-studio.css";
import "./answer-math.css";
import { ChatShortcutsHost } from "./ChatShortcutsHost";
import type { ConversationSurface } from "@/lib/continuationRoutes";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Sparkles, X } from "lucide-react";
import { useChatConsentSlotRef } from "@/components/analytics/AnalyticsProvider";
import { useSidebarCollapsePreference } from "@/components/chat/useSidebarCollapse";
import { ChatApp } from "@/components/chat/ChatApp";
import { ChatInput, type ComposerImageMode } from "@/components/chat/ChatInput";
import type { AttachmentsChangeHandler } from "@/components/chat/useConversationDrafts";
import type { AiModel } from "@/lib/models";
import { useComposerPortalHost } from "@/components/chat/useComposerPortalHost";
import { ChatWelcomeScreen } from "@/components/chat/ChatWelcomeScreen";
import { ModelLogo } from "@/components/chat/ModelLogo";
import { ChatSidebar } from "@/components/chat/ChatSidebar";
import type { ProjectWorkspaceRoute } from "@/lib/projectWorkspaceRoute";
import { ProviderStatusBanner } from "@/components/chat/ProviderStatusBanner";
import {
  ComparisonActionRail,
  type AiReviewAccess,
} from "@/components/chat/ComparisonActionRail";
import type { ChatAttachmentCapabilities } from "@/lib/guestAttachmentPolicy";
import { GuestVerificationDesktopSlot } from "@/components/chat/GuestVerificationDesktopSlot";
import { deriveComparisonReadiness } from "@/lib/comparisonReadiness";
import {
  deriveDeepResearchSuggestion,
  type DeepResearchAvailability,
  type DeepResearchSuggestionTurn,
} from "@/lib/deepResearchSuggestion";
import { DeepResearchSuggestionCard } from "@/components/chat/DeepResearchSuggestionCard";
import type { DeepResearchSuggestionCopy } from "@/components/chat/deepResearchSuggestionCopy";
import {
  deriveWebSearchSuggestion,
  type WebSearchSuggestionState,
  type WebSearchSuggestionTurn,
  type WebSearchTopicSignal,
} from "@/lib/webSearchRetrySuggestion";
import { WebSearchSuggestionCard } from "@/components/chat/WebSearchSuggestionCard";
import { arbitrateWebSearchOffer } from "@/lib/answerSuggestionArbitration";
import type { WebSearchSuggestionCopy } from "@/components/chat/webSearchSuggestionCopy";
import {
  chatContentStateKey,
  resolveChatContentState,
  shouldRenderWelcomeSurface,
  type ChatContentState,
} from "@/lib/chatContentState";
import {
  chatModelStatusKey,
  isConversationResponding,
  scopeModelStatusesToConversation,
  type ModelRuntimeStatus,
} from "@/lib/chatRuntimeStatus";
import { useGuestChatContentSeed } from "@/components/chat/useGuestChatContentSeed";
import {
  type ChatAttachment,
  type Conversation,
  type Message,
} from "@/components/chat/types";
import { useLanguage } from "@/components/LanguageProvider";
import type {
  ChatAssistantProfile,
  ChatAssistantProfileOption,
} from "@/lib/conversationProfileBinding";
import { useModelCatalog } from "@/components/ModelCatalogProvider";
import type { ConversationMemoryMode } from "@/lib/conversationMemoryMode";
import type { WebSearchMode } from "@/lib/appDefaults";
import type {
  PromptRefinerResolution,
  PromptRefinerUiState,
} from "@/lib/promptRefinerSuggestion";
import { openChatModelPicker } from "@/lib/chatModelPickerEvents";
import type { PromptRefinerProductChatDecision } from
  "@/lib/promptRefinerProductApiContract";
import type { ChatWorkspaceProduct } from "@/lib/chatProductUiCopy";
import { autoRoutingCopy } from "@/lib/autoRoutingCopy";
import { StudioAnswerAnalysis, useStudioAnalysisDesktop } from "./StudioAnswerAnalysis";
import type { GuestReviewSource } from "./ComparisonReviewDialog";
import type { WebSearchExecution } from "@/lib/webSearchExecutionNormalizer";

const interpolate = (template: string, values: Record<string, string | number>) =>
  Object.entries(values).reduce(
    (copy, [key, value]) => copy.replaceAll(`{${key}}`, String(value)),
    template
  );

const FOCUS_DRAG_TYPE = "application/x-tomverse-review-model";

type PromptPayload = {
  submittedAtMonotonicMs?: number;
  preparationTimings?: import("@/lib/responseLatencyCore").ClientLatencyStages;
  preparationReadyAtMonotonicMs?: number;
  sourcePassages?: string;
  preparedLocationIntent?: ChatPanelLocationIntent;
  routerLocationTurn?: RouterLocationTurn;
  id: string;
  text: string;
  chatId: string;
  userMessageId: string;
  messageWasDurablySaved: boolean;
  conversationSelectionTicket: number;
  identityEpoch: number;
  /** The models this send was made for; other panels must not consume it. */
  modelIds: string[];
  attachments: ChatAttachment[];
  researchDurable?: boolean;
    researchMode?: "preview";
  reasoningEffort?: import("@/lib/reasoningEffort").ExplicitReasoningEffort;
  deepResearchDepth?: "quick" | "standard" | "deep";
  admissionToken?: string | null;
  contextBundle?: string | null;
  contextLayout?: "single" | "comparison";
  promptRefinerDecision?: PromptRefinerProductChatDecision;
};

export type DesktopChatShellProps = {
  getGuestReviewSource?: () => GuestReviewSource | null;
  onAnalysisCompleted?: () => void;
  workspaceNotice?: import("react").ReactNode;
  continuationNotice?: import("react").ReactNode;
  review?: ReviewWorkspaceControls;
  chatWorkspace?: WorkspaceAppearanceControls;
  studioStarterCards?: readonly VisibleStarterCard[];
  onStudioStarter?: (id: string) => void;
  /** Current product chrome; switching routes never rewrites this conversation. */
  currentProduct?: ChatWorkspaceProduct;
  productSwitchDisabled?: boolean;
  onProductSwitch?: (nextProduct: ChatWorkspaceProduct) => boolean;
  transcriptScope?: "model" | "conversation";
  onRestorePrompt?: (prompt: { text: string; attachments: ChatAttachment[]; targetChatId: string }) => void;
  onRetryPrompt?: (prompt: { text: string; attachments: ChatAttachment[]; targetChatId: string }) => void;
  onCompareInReview?: (seed: string, options?: { reattachFile: boolean }) => void;
  onCompareContinuationInReview?: (assistantMessageId: string) => void;
  /** Chat: new conversation from an answer; the page leaves on success. */
  onBranchFromAnswer?: (messageId: string) => Promise<void>;
  conversations: Conversation[];
  currentChatId: string | null;
  selectedModels: string[];
  disabledPanels: string[];
  promptPayload: PromptPayload | null;
  /** See ChatApp `sendEcho`: the question a send is still preparing. */
  sendEcho?: PendingSendEcho | null;
  inputValue: string;
  setInputValue: (value: string) => void;
  personalizedPrompt?: string | null;
  attachments: ChatAttachment[];
  setAttachments: AttachmentsChangeHandler;
  focusToken: number;
  isGuestMode: boolean;
  /** What this caller may do with the AI cross-review. */
  aiReviewAccess: AiReviewAccess;
  /** What this caller may do with file attachments. */
  attachmentCapabilities: ChatAttachmentCapabilities;
  /** Passed straight through to the composer; see ChatInput's own prop. */
  voiceInputEnabled?: boolean;
  voiceConversationControl?: ReactNode;
  voiceHistoryRevision?: number;
  /** Server-owned final offer, passed unchanged to the composer. */
  promptRefinerOffered?: boolean;
  promptRefinerState?: PromptRefinerUiState;
  promptRefinerProductMode?: boolean;
  onPromptRefinerRequest?: (sourcePrompt: string) => void;
  onPromptRefinerDecision?: (resolution: PromptRefinerResolution) => void;
  onPromptRefinerDismiss?: (requestId: string) => boolean;
  /** Passed straight through to the composer; see ChatInput's own prop. */
  onVoiceTranscript?: (transcript: string, scopeId: string | null) => void;
  /** Passed straight through to the composer; see ChatInput's own prop. */
  /** Who this tab is; see ChatInput's prop of the same name. */
  identityKey: string | null;
  guestPreviewMode?: boolean;
  guestMessageCount: number;
  maxGuestMessages: number;
  isModelSelectionReady: boolean;
  /**
   * Whether the page has finished deciding which conversation is active.
   * Distinct from `isModelSelectionReady`, which is unconditionally true for
   * guests: a guest conversation is restored from localStorage after mount,
   * so until this flips there is no conversation to call empty or not.
   */
  isConversationSelectionResolved: boolean;
  /**
   * A send this page has started but not yet handed to the panels, and the
   * conversation it started from. Only the content-state derivation reads
   * it; it decides nothing about credits, preflight or admission.
   */
  pendingSubmission: { originConversationId: string | null } | null;
  /** Locks durable Chat draft bytes until its Message transaction accepts. */
  durableDraftLocked: boolean;
  /** ChatInput `fileReattachPrompt`: this Review draft needs its Chat question's document again. */
  fileReattachPrompt?: boolean;
  /** Refuses submit while a durable Chat voice transcript is unfinished. */
  blockSubmitWhileVoiceBusy: boolean;
  /** Authenticated durable Chat may compose its next turn during a response. */
  allowEditingWhileSending: boolean;
  onNewChat: () => void;
  /** Set when image generation is visible to this viewer but not usable. */
  imageLock?: "sign_in" | "upgrade" | null;
  onLockedImageClick?: (lock: "sign_in" | "upgrade") => void;
  onSelectImageModel?: (modelId: string) => void;
  onImageAutoChange?: (enabled: boolean) => void;
  composerImageMode?: ComposerImageMode | null;
  imageWorkspace?: React.ReactNode;
  /**
   * The Project workspace pane. Like `imageWorkspace` it replaces the chat
   * surface while the sidebar stays; the transcript survives in the chat
   * runtime store, so closing the pane returns to the same conversation.
   */
  projectWorkspace?: React.ReactNode;
  /** A strip above the composer for a conversation inside a project. */
  projectComposerBar?: React.ReactNode;
  onOpenProjectWorkspace?: (route: ProjectWorkspaceRoute | null) => void;
  activeProjectWorkspaceId?: string | null;
  /**
   * A read-only block above the panel row, for a conversation that has one.
   *
   * The imported transcript of a continuation is the only user today
   * (docs/policy/external-conversation-continuation.md §8.2). It sits here
   * rather than inside `ChatApp` because this shell mounts one `ChatApp` per
   * selected model, and §5.1 says the source is drawn once for the
   * conversation -- not once per column.
   */
  /**
   * The imported half of a continued conversation, handed to every panel.
   *
   * Replaces the `conversationPrelude` slot this shell used to render above
   * the panel row. That slot was a second conversation on the page: its own
   * heading, its own disclosure and its own capped scroller, on a screen
   * whose whole purpose was the transcript inside it. These are the same
   * turns as ordinary timeline messages, so each panel prepends them to its
   * own list and the chat keeps the one scroll container it has always had.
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
  /**
   * Whether this conversation has content the panels cannot see.
   *
   * The prelude node itself is not evidence: it renders `null` until its own
   * read resolves, and forever for a conversation with no bridge. This is the
   * server's answer -- the conversation row's `surface`, which
   * `conversationSurface()` derives from the bridge -- so a hand-typed
   * `/continuations/<an ordinary id>` still gets the ordinary welcome screen.
   */
  hasConversationPrelude?: boolean;
  /** The hint is a search result's server-decided surface, for a row the list has not loaded. */
  onSelectConversation: (id: string, skipLockCheck?: boolean, surfaceHint?: ConversationSurface) => void;
  /**
   * The Chat starter catalogue, already resolved for this viewer.
   *
   * A node, not a flag: `ChatPageClient` owns the plan, the deployment flags
   * and this request's capabilities, and the shells own layout. `undefined`
   * renders nothing, which is the whole of the flag-off state
   * (docs/ui-contracts/chat-starter-catalog.md).
   */
  starterGallery?: React.ReactNode;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
  onLock: (id: string, password: string) => void;
  onUnlock: (id: string) => void;
  onShare: (id: string, title: string) => void;
  onRevokeShare: (id: string) => void;
  onDownload: (id: string, title: string, options?: { includeSource?: boolean; format?: "markdown" | "pdf" }) => void;
  onToggleModel: (modelId: string) => boolean;
  onSwapModel: (removeModelId: string, addModelId: string) => boolean;
  /** Threaded to the composer; see `ChatInput`'s own prop docs. */
  modelSwapRequest?: AiModel | null;
  onModelSwapRequestResolved?: (swapped: boolean) => void;
  /** Plan/guest entitlement check, so the outage banner never offers a swap this viewer cannot run. */
  canSelectModel?: (modelId: string) => boolean;
  webSearchMode: WebSearchMode;
  onWebSearchModeChange: (mode: WebSearchMode) => void;
  memoryMode?: ConversationMemoryMode;
  /**
   * Auto model selection (UI contract auto-model-selection.md §1). Passed
   * straight through to the composer's model picker; this shell makes no
   * decision about it, because `offered` already folds the flag, the
   * conversation's product and cohort eligibility together on the server.
   */
  autoSelectionOffered?: boolean;
  selectionMode?: "manual" | "auto";
  selectionModePending?: boolean;
  onSelectionModeChange?: (next: boolean) => Promise<boolean>;
  /** §14. Passed straight through to the composer's tools menu. */
  assistantProfile?: ChatAssistantProfile | null;
  /** ISO time this conversation's assistant was deleted, if it was. */
  assistantProfileRemovedAt?: string | null;
  assistantProfileOptions?: ChatAssistantProfileOption[];
  onAssistantProfileChange?: (profileId: string | null) => void;
  onMemoryModeChange?: (mode: ConversationMemoryMode) => void;
  accountMemoryDefault?: "on" | "off" | null;
  accountMemoryMasterEnabled?: boolean | null;
  onMemorySettingsRefresh?: () => void;
  researchPreview?: ResearchPreviewControls;
  /** Study mode for this conversation (Chat only), and its switch. */
  studyMode?: boolean;
  onStudyModeChange?: (on: boolean) => void;
  onOpenDeepResearchSetup: () => void;
  isDeepResearchPending: boolean;
  onDismissDeepResearchChip: () => void;
  /*
    The Deep Research expansion offer (lib/deepResearchSuggestion.ts).

    The page supplies the question, the viewer's access and what has already
    been settled; the *statuses* are this shell's, because the panels report
    here. So the decision is made below with `deriveDeepResearchSuggestion`,
    exactly as `deriveComparisonReadiness` is -- one rule module, two shells,
    no chance of the card appearing on one and not the other.
  */
  deepResearchSuggestionTurn: DeepResearchSuggestionTurn | null;
  deepResearchAvailability: DeepResearchAvailability;
  deepResearchResolvedTopicKeys: readonly string[];
  deepResearchOfferedTopics: readonly { topicKey: string; promptId: string }[];
  onDeepResearchSuggestionShown: (offer: {
    topicKey: string;
    promptId: string;
  }) => void;
  deepResearchSuggestionCopy: DeepResearchSuggestionCopy;
  isDeepResearchExpanding: boolean;
  onDeepResearchSuggestionExpand: (turn: {
    conversationId: string;
    text: string;
  }) => void;
  onDeepResearchSuggestionDismiss: (turn: {
    conversationId: string;
    text: string;
  }) => void;
  /*
    The web-search offer (lib/webSearchRetrySuggestion.ts).

    Same division of labour as the Deep Research offer directly above: the page
    holds the question, the access and the bookkeeping; this shell holds the
    panel status map that says whether the answers are finished. So the page
    passes what it knows and `deriveWebSearchSuggestion` below decides, which
    is what stops desktop and mobile drifting into different rules for the same
    card.
  */
  webSearchSuggestionTurn: WebSearchSuggestionTurn | null;
  webSearchAvailability: "available" | "unsupported" | "blocked";
  /** A re-run of this question failed, and how. Null when none has. */
  webSearchRetryFailure: "error" | "blocked" | null;
  webSearchResolvedTopicKeys: readonly string[];
  webSearchOfferedTopics: readonly { topicKey: string; promptId: string }[];
  isWebSearchRetrying: boolean;
  onWebSearchSuggestionShown: (offer: {
    topicKey: string;
    promptId: string;
    state: WebSearchSuggestionState;
    reason: WebSearchTopicSignal | null;
  }) => void;
  /** The card's strings for one state; see ChatPageClient for why it is a function. */
  webSearchSuggestionCopyFor: (
    state: WebSearchSuggestionState
  ) => WebSearchSuggestionCopy;
  onWebSearchSuggestionConfirm: (turn: {
    conversationId: string;
    text: string;
    state: WebSearchSuggestionState;
    reason: WebSearchTopicSignal | null;
  }) => void;
  onWebSearchSuggestionDismiss: (turn: {
    conversationId: string;
    text: string;
    state: WebSearchSuggestionState;
    reason: WebSearchTopicSignal | null;
  }) => void;
  onSubmit: (effort?: import("@/lib/reasoningEffort").ExplicitReasoningEffort) => void;
  onBeforeModelSend: (chatId: string) => Promise<boolean>;
  chatLocationIntentEnabled?: boolean;
  conversationSelectionTicket: number;
  identityEpoch: number;
  onSavedQuestionNotSent: (
    identityKey: string,
    identityEpoch: number,
    conversationId: string,
    turnId: string,
    conversationSelectionTicket: number,
    reason: "terminal" | "conversation-left"
  ) => void;
  onDurableUndispatchedAccepted: (
    identityKey: string,
    identityEpoch: number,
    conversationId: string,
    turnId: string,
    conversationSelectionTicket: number
  ) => boolean;
  onProviderDispatchStarted: (
    identityKey: string,
    identityEpoch: number,
    conversationId: string,
    promptId: string
  ) => void;
  onChangePanelModel: (oldModelId: string, newModelId: string) => void;
  onTogglePanelDisable: (modelId: string) => void;
  onRemoveModel: (modelId: string) => void;
  onCompareSummary: () => void;
  isCompareSummaryLoading: boolean;
  isQuickSummaryCached?: boolean;
  availableCredits?: number | null;
  onComparisonReview: () => void;
  onGuestSignInPrompt: () => void;
  onResponseComplete: (promptId: string | null, modelId: string, responseText: string, searchMetadata?: WebSearchExecution | null) => void;
  /** A panel's turn ended in an error. Forwarded straight to the page. */
  onTurnError: (
    promptId: string | null,
    modelId: string,
    errorCode: string
  ) => void;
  onFollowupSent: (modelId: string) => void;
  /**
   * Re-prepares the §10 context for a whole run after a panel's bundle was
   * refused for drift. Passed straight through: the shell knows which models
   * are in the run, and the coordination that keeps them on one snapshot
   * belongs to whoever owns the send.
   */
  onContextBundleStale?: (input: {
    promptId: string | null;
    modelId: string;
  }) => Promise<string | null>;
};

/** A function with a fixed identity that always runs the latest closure given to it. */
function useLatestCallback<Args extends unknown[], Result>(callback: (...args: Args) => Result) {
  const latest = useRef(callback);
  useEffect(() => {
    latest.current = callback;
  });
  return useCallback((...args: Args) => latest.current(...args), []);
}

export function DesktopChatShell({
  workspaceNotice,
  continuationNotice,
  review,
  chatWorkspace,
  studioStarterCards,
  onStudioStarter,
  currentProduct,
  productSwitchDisabled = false,
  onProductSwitch,
  transcriptScope = "model",
  onRestorePrompt,
  onRetryPrompt,
  onCompareInReview,
  onCompareContinuationInReview,
  onBranchFromAnswer,
  conversations,
  currentChatId,
  selectedModels,
  disabledPanels,
  promptPayload,
  sendEcho: pendingSendEcho = null,
  inputValue,
  setInputValue,
  personalizedPrompt,
  attachments,
  setAttachments,
  focusToken,
  isGuestMode,
  aiReviewAccess,
  attachmentCapabilities,
  voiceInputEnabled = false,
  voiceConversationControl,
  voiceHistoryRevision,
  promptRefinerOffered = false,
  promptRefinerState,
  promptRefinerProductMode = false,
  onPromptRefinerRequest,
  onPromptRefinerDecision,
  onPromptRefinerDismiss,
  onVoiceTranscript,
  identityKey,
  guestPreviewMode = false,
  guestMessageCount,
  maxGuestMessages,
  isModelSelectionReady,
  isConversationSelectionResolved,
  pendingSubmission,
  durableDraftLocked,
  fileReattachPrompt = false,
  blockSubmitWhileVoiceBusy,
  allowEditingWhileSending,
  onNewChat,
  imageLock,
  onLockedImageClick,
  onSelectImageModel,
  onImageAutoChange,
  composerImageMode,
  imageWorkspace,
  projectWorkspace,
  projectComposerBar,
  onOpenProjectWorkspace,
  activeProjectWorkspaceId,
  hasImportedTranscript = false,
  importedMessages,
  importedTranscript,
  hasConversationPrelude = false,
  onSelectConversation,
  starterGallery,
  onRename,
  onDelete,
  onLock,
  onUnlock,
  onShare,
  onRevokeShare,
  onDownload,
  onToggleModel,
  onSwapModel,
  modelSwapRequest = null,
  onModelSwapRequestResolved,
  canSelectModel,
  webSearchMode,
  onWebSearchModeChange,
  memoryMode,
  autoSelectionOffered,
  selectionMode,
  selectionModePending,
  onSelectionModeChange,
  assistantProfile,
  assistantProfileRemovedAt,
  assistantProfileOptions,
  onAssistantProfileChange,
  onMemoryModeChange,
  accountMemoryDefault,
  accountMemoryMasterEnabled,
  onMemorySettingsRefresh,
  researchPreview,
  studyMode,
  onStudyModeChange,
  onOpenDeepResearchSetup,
  isDeepResearchPending,
  onDismissDeepResearchChip,
  deepResearchSuggestionTurn,
  deepResearchAvailability,
  deepResearchResolvedTopicKeys,
  deepResearchOfferedTopics,
  onDeepResearchSuggestionShown,
  deepResearchSuggestionCopy,
  isDeepResearchExpanding,
  onDeepResearchSuggestionExpand,
  onDeepResearchSuggestionDismiss,
  webSearchSuggestionTurn,
  webSearchAvailability,
  webSearchRetryFailure,
  webSearchResolvedTopicKeys,
  webSearchOfferedTopics,
  isWebSearchRetrying,
  onWebSearchSuggestionShown,
  webSearchSuggestionCopyFor,
  onWebSearchSuggestionConfirm,
  onWebSearchSuggestionDismiss,
  onSubmit,
  onBeforeModelSend,
  chatLocationIntentEnabled,
  conversationSelectionTicket,
  identityEpoch,
  onSavedQuestionNotSent,
  onDurableUndispatchedAccepted,
  onProviderDispatchStarted,
  onChangePanelModel,
  onTogglePanelDisable,
  onRemoveModel,
  onCompareSummary,
  isCompareSummaryLoading,
  isQuickSummaryCached = false,
  availableCredits = null,
  onComparisonReview,
  getGuestReviewSource,
  onAnalysisCompleted,
  onGuestSignInPrompt,
  onResponseComplete,
  onTurnError,
  onFollowupSent,
  onContextBundleStale,
}: DesktopChatShellProps) {
  const studio = (review?.appearance ?? chatWorkspace?.appearance) === "studio";
  const [studioView, setStudioView] = useState<"write" | "results">("write");
  const [studioComparison, setStudioComparison] = useState<"focus" | "compare">("focus");
  const [draggingFocusModel, setDraggingFocusModel] = useState<string | null>(null);
  useEffect(() => { if (promptPayload || imageWorkspace || review?.imageRequest) queueMicrotask(() => setStudioView("results")); }, [promptPayload, imageWorkspace, review?.imageRequest]);
  const singleTranscript = transcriptScope === "conversation";
  const analysisDesktop = useStudioAnalysisDesktop();
  const useStudioAnalysis = studio && Boolean(review) && !singleTranscript && analysisDesktop;
  const [answerRevisions, setAnswerRevisions] = useState<Record<string, number>>({});
  const handleAnalysisResponseComplete = useCallback((...args: Parameters<DesktopChatShellProps["onResponseComplete"]>) => {
    onResponseComplete(...args);
    if (currentChatId) setAnswerRevisions((values) => ({ ...values, [currentChatId]: (values[currentChatId] ?? 0) + 1 }));
  }, [onResponseComplete, currentChatId]);
  const canFocusStudioModels = studio && !singleTranscript && selectedModels.length === 3;
  const resolvedStudioComparison = studio && !singleTranscript && selectedModels.length !== 3 ? "compare" : studioComparison;
  const canReorderStudioModels = studio && !singleTranscript && selectedModels.length > 1;
  const statusModels = useMemo(() => singleTranscript ? ["@conversation"] : selectedModels, [singleTranscript, selectedModels]);
  const {
    models: AVAILABLE_MODELS,
    enabledModels: ENABLED_MODELS,
  } = useModelCatalog();
  // Providers the Review welcome illustration shows, matching the composer's participants.
  const studioWelcomeProviders = review?.mode === "easy" && review.providers.length ? review.providers
    : [...new Set(selectedModels.map(id => AVAILABLE_MODELS.find(model => model.id === id)?.provider).filter((p): p is NonNullable<typeof p> => Boolean(p)))];
  const { t, lang } = useLanguage();
  const autoCopy = autoRoutingCopy[lang];
  const isAutoMode = singleTranscript && selectionMode === "auto";
  // Identity of the conversation currently on screen, used to scope
  // per-conversation UI state (the active tab below).
  const conversationStateKey = currentChatId || "new";
  const conversationTitle = conversations.find((conversation) => conversation.id === currentChatId)?.title?.trim() || null;
  useConversationDocumentTitle(conversationTitle);
  const [studioPanelOrder, setStudioPanelOrder] = useState<{ chatKey: string; slots: number[] } | null>(null);
  // Keep each panel's original slot key so moving it preserves its live ChatApp.
  const panelEntries = useMemo(() => {
    const models = singleTranscript ? selectedModels.slice(0, 1) : selectedModels;
    const entries = models.map((modelId, slot) => ({ modelId, slot }));
    if (studio && studioPanelOrder?.chatKey === conversationStateKey) {
      const order = studioPanelOrder.slots;
      const position = (slot: number) => order.includes(slot) ? order.indexOf(slot) : order.length + slot;
      entries.sort((a, b) => position(a.slot) - position(b.slot));
    }
    return entries;
  }, [conversationStateKey, selectedModels, singleTranscript, studio, studioPanelOrder]);
  // A panel's close/choose-model handler is created once per panel, not once
  // per render: an inline arrow here is a new prop every keystroke (the
  // composer text is a prop of this shell), which defeats the memo on ChatApp
  // and re-renders every transcript. The current props are read at click time.
  const closeModel = useLatestCallback((panelModelId: string, event: React.MouseEvent<HTMLButtonElement>) => {
    if (singleTranscript) openChatModelPicker(event.currentTarget);
    else onToggleModel(panelModelId);
  });
  const closeModelHandlers = useMemo(() => {
    const handlers = new Map<string, React.MouseEventHandler<HTMLButtonElement>>();
    for (const { modelId: panelModelId } of panelEntries) {
      handlers.set(panelModelId, (event) => closeModel(panelModelId, event));
    }
    return handlers;
  }, [panelEntries, closeModel]);
  const [modelContentStates, setModelContentStates] = useState<
    Record<string, ChatContentState>
  >({});
  const handleContentStateChange = useCallback(
    (modelId: string, state: ChatContentState) => {
      const key = chatContentStateKey(currentChatId, singleTranscript ? "@conversation" : modelId);
      setModelContentStates((current) =>
        current[key] === state ? current : { ...current, [key]: state }
      );
    },
    [currentChatId, singleTranscript]
  );
  // "Is this conversation empty" has three answers, not two, and only one of
  // them may render the welcome screen. See lib/chatContentState.ts: the
  // shell used to default an unreported panel to "empty", which flashed the
  // welcome screen over every conversation that was still loading and over
  // every send that adopted a new conversation id.
  const guestContentSeed = useGuestChatContentSeed(isGuestMode, currentChatId);
  const conversationContentState = resolveChatContentState({
    isConversationSelectionResolved,
    conversationId: currentChatId,
    selectedModelIds: statusModels,
    reported: modelContentStates,
    // An accepted send has put a user turn in this conversation, so it can
    // never read as empty again -- not even in the window before its panels
    // have re-reported under the new conversation id.
    hasAcceptedSubmission: Boolean(
      promptPayload && currentChatId && promptPayload.chatId === currentChatId
    ),
    storedSeed: guestContentSeed,
    pendingSubmission,
  });
  const isConversationEmpty = conversationContentState === "empty";
  /*
    Whether the welcome surface renders, which is a narrower question.

    A continuation opens with a read-only imported transcript above the
    timeline and no native `Message`, so every panel reports `empty` --
    truthfully -- and this screen used to greet its owner with "welcome back",
    offer them other recent conversations, and float the composer in the middle
    of a conversation that already had something in it.

    `isConversationEmpty` still means "no native turn" and still drives the
    comparison rail, because a conversation with no answers has nothing to
    compare whatever else is on screen. Only the welcome surface asks the
    narrower question, and `lib/chatContentState.ts` owns the answer.
  */
  // Only in the selection it was pressed in: leaving that conversation hides it.
  const sendEcho =
    pendingSendEcho?.ticket === conversationSelectionTicket ? pendingSendEcho.echo : null;
  const showsWelcomeSurface = shouldRenderWelcomeSurface({
    contentState: conversationContentState,
    hasConversationPrelude,
  }) &&
    // A send being prepared already has a question on screen.
    !sendEcho;
  useEffect(() => {
    if (!showsWelcomeSurface) queueMicrotask(() => setStudioView("results"));
  }, [showsWelcomeSurface]);
  // Keyed by (conversation, model), never by model alone: a run started in one
  // conversation used to disable the composer of every other one, because a
  // model id says nothing about where it was running. See
  // lib/chatRuntimeStatus.ts -- the report keeps its own conversation, and the
  // run itself keeps going (lib/chatStreamRuntime.ts).
  const [reportedModelStatuses, setReportedModelStatuses] = useState<
    Record<string, ModelRuntimeStatus>
  >({});
  const handleModelStatusChange = useCallback(
    (
      modelId: string,
      nextStatus: ModelRuntimeStatus,
      conversationId: string | null
    ) => {
      const key = chatModelStatusKey(conversationId, singleTranscript ? "@conversation" : modelId);
      setReportedModelStatuses((current) =>
        current[key] === nextStatus ? current : { ...current, [key]: nextStatus }
      );
    },
    [singleTranscript]
  );
  // What every consumer below reads: this conversation's currently selected
  // models and nothing else. A model dropped from the selection stops counting
  // immediately rather than when it next reports, and a model still answering
  // in another conversation is simply not in here.
  const modelStatuses = useMemo(
    () => {
      const scoped = scopeModelStatusesToConversation({
        statuses: reportedModelStatuses,
        conversationId: currentChatId,
        selectedModelIds: statusModels,
      });
      // Consumers that label a model still use its id; busy ownership stays
      // on the conversation key even while the next model is being selected.
      return singleTranscript
        ? { ...scoped, ...Object.fromEntries(selectedModels.map((id) => [id, scoped["@conversation"]])) }
        : scoped;
    },
    [currentChatId, reportedModelStatuses, selectedModels, singleTranscript, statusModels]
  );
  // Bumped to abort every currently-responding panel at once ("stop all").
  // A counter, not a boolean, so a second click still re-triggers each
  // ChatApp panel's abort effect even though the value it flips from/to
  // would otherwise look unchanged.
  const [stopSignal, setStopSignal] = useState(0);
  // Only a run this conversation's own, un-paused panels are performing may
  // hold this composer -- and only those panels are what the stop button then
  // stops. A background answer in a conversation the user left keeps running,
  // shows its own state when they return, and has no say here.
  const isAnyModelResponding = isConversationResponding({
    statuses: modelStatuses,
    selectedModelIds: statusModels,
    disabledModelIds: singleTranscript ? [] : disabledPanels,
  });
  // A quick-comparison summary needs at least two models that have actually
  // finished responding (not still streaming, not paused/off) -- the
  // request only ever counted selectedModels.length > 1 and an otherwise
  // non-empty conversation, so the button was clickable the instant a
  // message was sent, well before any model had a real answer to compare.
  // Both shells now read that from the same derivation, which also supplies
  // the sentence explaining the state.
  const comparisonReadiness = deriveComparisonReadiness({
    selectedModelIds: selectedModels,
    disabledModelIds: disabledPanels,
    modelStatuses,
    hasComparableConversation: !isConversationEmpty && Boolean(currentChatId),
    isBusy: isCompareSummaryLoading,
  });
  // The expansion offer, decided from the same status map the rail reads.
  const deepResearchSuggestion = deriveDeepResearchSuggestion({
    conversationId: currentChatId,
    turn: review?.mode === "easy" ? null : deepResearchSuggestionTurn,
    autoSelection: isAutoMode,
    selectedModelIds: selectedModels,
    disabledModelIds: disabledPanels,
    modelStatuses,
    availability: deepResearchAvailability,
    isDeepResearchRunning: isDeepResearchPending,
    resolvedTopicKeys: deepResearchResolvedTopicKeys,
    offeredTopics: deepResearchOfferedTopics,
  });
  /*
    Reported the moment the card is on screen, so "already offered" is a fact
    about what was shown rather than about what was sent. The page records it
    against this question's own id, which is what keeps the entry from
    refusing the card that wrote it.
  */
  const offeredTopicKey = deepResearchSuggestion.offered
    ? deepResearchSuggestion.topicKey
    : null;
  const offeredPromptId = deepResearchSuggestion.offered
    ? deepResearchSuggestion.promptId
    : null;
  useEffect(() => {
    if (!offeredTopicKey || !offeredPromptId) return;
    onDeepResearchSuggestionShown({
      topicKey: offeredTopicKey,
      promptId: offeredPromptId,
    });
  }, [offeredPromptId, offeredTopicKey, onDeepResearchSuggestionShown]);
  /*
    The web-search offer, decided from the same status map the rail and the
    expansion offer read.
  */
  const webSearchSuggestionForTurn = deriveWebSearchSuggestion({
    conversationId: currentChatId,
    turn: webSearchSuggestionTurn,
    selectedModelIds: selectedModels,
    disabledModelIds: disabledPanels,
    modelStatuses,
    availability: webSearchAvailability,
    retryFailure: webSearchRetryFailure,
    resolvedTopicKeys: webSearchResolvedTopicKeys,
    offeredTopics: webSearchOfferedTopics,
  });
  /*
    A question can satisfy both offers -- recency and a depth signal together --
    and Deep Research outranks this one when it does
    (lib/answerSuggestionArbitration.ts).

    Applied here and not at the render site: the impression effect below writes
    `offeredTopics`, and a card that was never drawn must not be recorded as
    having been offered, or a later turn refuses the offer for a question nobody
    was asked about.
  */
  const webSearchSuggestion = arbitrateWebSearchOffer({
    webSearch: webSearchSuggestionForTurn,
    deepResearch: deepResearchSuggestion,
    retryFailure: webSearchRetryFailure,
  });
  /*
    The strongest signal, and only that one. The classifier reports every
    signal that fired; the impression event carries one, because a set of fixed
    identifiers beside a timestamp is closer to an identifier than a single one
    is (lib/productAnalyticsShared.ts). Ordered as the classifier lists them --
    what the person said, then what the wording implies, then the category.
  */
  const webSearchOfferReason: WebSearchTopicSignal | null =
    webSearchSuggestion.signals.find(
      (signal) => signal === "explicit_search_request"
    ) ??
    webSearchSuggestion.signals.find((signal) => signal === "recency") ??
    webSearchSuggestion.signals[0] ??
    null;
  const webSearchOfferedTopicKey = webSearchSuggestion.offered
    ? webSearchSuggestion.topicKey
    : null;
  const webSearchOfferedPromptId = webSearchSuggestion.offered
    ? webSearchSuggestion.promptId
    : null;
  const webSearchOfferedState = webSearchSuggestion.state;
  useEffect(() => {
    if (!webSearchOfferedTopicKey || !webSearchOfferedPromptId) return;
    if (!webSearchOfferedState) return;
    onWebSearchSuggestionShown({
      topicKey: webSearchOfferedTopicKey,
      promptId: webSearchOfferedPromptId,
      state: webSearchOfferedState,
      reason: webSearchOfferReason,
    });
  }, [
    onWebSearchSuggestionShown,
    webSearchOfferReason,
    webSearchOfferedPromptId,
    webSearchOfferedState,
    webSearchOfferedTopicKey,
  ]);
  // The answer canvas, handed to the composer as a drop target. Held in state
  // rather than in a ref so the composer re-registers its listeners when the
  // element appears, and loses them when an image conversation replaces the
  // whole chat surface (docs/policy/image-generation.md §1) and this branch
  // stops rendering.
  const [conversationDropSurface, setConversationDropSurface] =
    useState<HTMLDivElement | null>(null);
  // The composer lives in the bottom dock in every state, a new chat included
  // (docs/ui-contracts/chat-starter-catalog.md section 6). It used to portal
  // into the welcome screen and move to the dock on the first send; now the
  // welcome screen is only the greeting and the starters above the dock, and
  // the first message leaves the composer where it was.
  useEffect(() => {
    if (conversationContentState === "non-empty") queueMicrotask(() => setStudioView("results"));
    if (conversationContentState === "empty" && !review?.imageRequest) queueMicrotask(() => setStudioView("write"));
  }, [currentChatId, conversationContentState, review?.imageRequest]);
  const [bottomInputSlot, setBottomInputSlot] = useState<HTMLDivElement | null>(null);
  // STG-F003: portal into a host rather than into the slot itself, so a slot
  // that remounts never rebuilds the composer and drops a draft in progress.
  const composerPortalHost = useComposerPortalHost(bottomInputSlot);
  // The consent notice follows the composer at the bottom of its section.
  const [bottomConsentSlot, setBottomConsentSlot] = useState<HTMLDivElement | null>(null);
  const consentSlotTarget = bottomConsentSlot;
  const registerChatConsentSlot = useChatConsentSlotRef();
  useEffect(() => {
    registerChatConsentSlot(consentSlotTarget);
    return () => registerChatConsentSlot(null);
  }, [consentSlotTarget, registerChatConsentSlot]);

  // STG-F002: at tablet/split-screen widths, an always-expanded 320px
  // sidebar plus N side-by-side panels can leave each panel with nowhere
  // near enough room for its model name/controls. Both layout decisions
  // below are driven by content width (viewport width, minus the sidebar's
  // own known fixed widths, minus chrome padding/gaps, divided by the
  // selected model count) rather than a single breakpoint -- so the same
  // math that decides collapsing the sidebar also decides falling back to
  // tabs, and both react correctly to browser zoom (window.innerWidth
  // shrinks in CSS px as zoom increases) as well as to the model count
  // changing. Auto-collapsing the sidebar is tried first (recovering
  // SIDEBAR_EXPANDED_WIDTH - SIDEBAR_COLLAPSED_WIDTH of extra room); tabs
  // only kick in if that alone still isn't enough, matching the requested
  // priority order.
  const SIDEBAR_EXPANDED_WIDTH = 320;
  const SIDEBAR_COLLAPSED_WIDTH = 64;
  const CONTENT_PADDING = 32; // px-4 on both the sidebar's sibling section and the panel row
  const PANEL_GAP = 16; // gap-4 between panels
  const MIN_PANEL_WIDTH = 310; // keeps the model name/select area >= 120px usable

  const [viewportWidth, setViewportWidth] = useState<number>(
    () => window.innerWidth
  );
  useEffect(() => {
    const updateViewportWidth = () => setViewportWidth(window.innerWidth);
    window.addEventListener("resize", updateViewportWidth);
    return () => window.removeEventListener("resize", updateViewportWidth);
  }, []);

  const [sidebarCollapsePreference] = useSidebarCollapsePreference();
  const perModelWidth = useCallback(
    (sidebarWidth: number) => {
      if (selectedModels.length === 0) return Infinity;
      const contentWidth = viewportWidth - sidebarWidth - CONTENT_PADDING;
      return (
        (contentWidth - PANEL_GAP * (selectedModels.length - 1)) /
        selectedModels.length
      );
    },
    [viewportWidth, selectedModels.length]
  );
  const autoCollapseSuggested =
    selectedModels.length > 1 &&
    perModelWidth(SIDEBAR_EXPANDED_WIDTH) < MIN_PANEL_WIDTH;
  const isSidebarCollapsed =
    sidebarCollapsePreference === "collapsed" ||
    (sidebarCollapsePreference === "auto" && autoCollapseSuggested);
  const useTabsLayout =
    !singleTranscript && selectedModels.length > 1 &&
    (studio ? viewportWidth < 900 : perModelWidth(isSidebarCollapsed ? SIDEBAR_COLLAPSED_WIDTH : SIDEBAR_EXPANDED_WIDTH) < MIN_PANEL_WIDTH);

  const [activeModelId, setActiveModelId] = useState<string | null>(
    selectedModels[0] || null
  );
  // The active tab is scoped to the current conversation: switching to a
  // different conversation (even one that happens to share a model with
  // whatever tab was active before) must re-anchor to that conversation's
  // first model rather than silently keeping the previous tab selected just
  // because that model id still happens to be a member of the new list.
  const [activeModelChatKey, setActiveModelChatKey] = useState(conversationStateKey);
  if (activeModelChatKey !== conversationStateKey) {
    setActiveModelChatKey(conversationStateKey);
    setActiveModelId(selectedModels[0] || null);
  }
  const resolvedActiveModelId =
    activeModelId && selectedModels.includes(activeModelId)
      ? activeModelId
      : selectedModels[0] || null;
  const activeModelIndex = resolvedActiveModelId
    ? panelEntries.findIndex(entry => entry.modelId === resolvedActiveModelId)
    : -1;
  // Roving tabindex per the WAI-ARIA tabs pattern: only the active tab is
  // in the Tab order, and arrow keys move both selection and focus. Focus
  // is moved imperatively inside these handlers (not via an effect keyed
  // on the active id) so it only happens in response to an actual
  // keyboard/click interaction, never on mount or on an ambient re-render
  // (e.g. resizing into tabs layout for the first time).
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const activateModel = useCallback((modelId: string, focus: boolean) => {
    setActiveModelId(modelId);
    if (focus) tabRefs.current[modelId]?.focus();
  }, []);
  const focusModel = (modelId: string) => {
    if (!canFocusStudioModels || !selectedModels.includes(modelId)) return;
    activateModel(modelId, false);
    setStudioComparison("focus");
  };
  const switchModelByOffset = useCallback(
    (offset: number) => {
      if (panelEntries.length < 2 || activeModelIndex < 0) return;
      const nextIndex =
        (activeModelIndex + offset + panelEntries.length) %
        panelEntries.length;
      activateModel(panelEntries[nextIndex].modelId, true);
    },
    [activateModel, activeModelIndex, panelEntries]
  );
  const handleTabKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLButtonElement>) => {
      if (event.key === "ArrowRight") {
        event.preventDefault();
        switchModelByOffset(1);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        switchModelByOffset(-1);
      } else if (event.key === "Home") {
        event.preventDefault();
        if (panelEntries[0]) activateModel(panelEntries[0].modelId, true);
      } else if (event.key === "End") {
        event.preventDefault();
        const last = panelEntries[panelEntries.length - 1];
        if (last) activateModel(last.modelId, true);
      }
    },
    [activateModel, panelEntries, switchModelByOffset]
  );

  const sidebarElement = (
      <ChatSidebar
        currentProduct={currentProduct}
        conversations={conversations}
        currentChatId={currentChatId}
        onNewChat={onNewChat}
        onSelectConversation={onSelectConversation}
        onRename={onRename}
        onDelete={onDelete}
        isGuestMode={isGuestMode}
        guestMessageCount={guestMessageCount}
        maxGuestMessages={maxGuestMessages}
        onLock={onLock}
        onUnlock={onUnlock}
        onShare={onShare}
        onRevokeShare={onRevokeShare}
        onDownload={onDownload}
        currentModelId={selectedModels[0]}
        attachmentCount={attachments.length}
        autoCollapseSuggested={autoCollapseSuggested}
        isMobileDrawer={studio}
        onOpenProjectWorkspace={onOpenProjectWorkspace}
        activeProjectWorkspaceId={activeProjectWorkspaceId}
      />
  );

  return (
    <main
      data-testid="desktop-chat-shell"
      data-review-appearance={review?.appearance ?? chatWorkspace?.appearance}
      data-studio-product={currentProduct}
      data-studio-view={studioView}
      data-studio-comparison={resolvedStudioComparison}
      data-studio-has-results={!showsWelcomeSurface || Boolean(review?.imageRequest)}
      // Observable so a regression test can assert on the state machine itself
      // -- "unknown" must never be rendered as the welcome screen -- rather
      // than only on what happened to be painted when it looked.
      data-content-state={conversationContentState}
      className="flex h-screen overflow-hidden bg-white text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100"
    >
      <ChatShortcutsHost onNewChat={onNewChat} />
      {studio ? <ReviewNavigation sidebar={sidebarElement} onNewChat={onNewChat}
        locked={productSwitchDisabled || isAnyModelResponding || review?.pending}
        product={currentProduct}
        onChat={() => onProductSwitch?.("chat") ?? false}
        onReview={() => onProductSwitch?.("review") ?? false} /> : sidebarElement}

      <section className="review-workspace-section flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {review && <ReviewCommandBar review={review} showModeSwitcher={false} conversationTitle={conversationTitle} locked={productSwitchDisabled || isAnyModelResponding}
          view={studioView} setView={studio ? setStudioView : undefined} />}
        {chatWorkspace && <ChatCommandBar workspace={chatWorkspace} conversationTitle={conversationTitle} locked={productSwitchDisabled || isAnyModelResponding || durableDraftLocked} />}
        {continuationNotice}
        <div className={studio ? "review-studio-body" : "contents"}>

        {/*
          An image conversation replaces the entire chat surface -- panels,
          welcome overlay, comparison rail and composer are all chat-only
          (docs/policy/image-generation.md §1). The sidebar above stays, so
          navigation between chat and image conversations is one list.
        */}
        {projectWorkspace ? (
          <div
            data-testid="desktop-project-workspace"
            className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
          >
            {projectWorkspace}
          </div>
        ) : imageWorkspace ? (
          <div
            data-testid="desktop-image-workspace"
            className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
          >
            {imageWorkspace}
          </div>
        ) : (
          <>
        <div className={studio ? "review-studio-results" : "contents"}>
        {review?.imageRequest && review.unsupportedProviders.length > 0 && <ReviewUnsupportedProviders providers={review.unsupportedProviders} />}
        {canReorderStudioModels && !showsWelcomeSurface && <div className="review-focus-controls">
          <div className="review-result-toolbar">
          <div className="review-model-chips" role="group" aria-label={reviewWorkspaceCopy[lang][resolvedStudioComparison === "focus" ? "focus" : "sideBySide"]} aria-describedby="review-layout-instructions">
            {panelEntries.map(({ modelId }) => {
              const model = AVAILABLE_MODELS.find(item => item.id === modelId);
              return <button key={modelId} type="button" data-testid="review-focus-model" data-model-id={modelId}
                aria-pressed={modelId === resolvedActiveModelId} draggable
                onClick={() => resolvedStudioComparison === "focus" ? focusModel(modelId) : activateModel(modelId, false)}
                onDragStart={event => { event.dataTransfer.setData(FOCUS_DRAG_TYPE, modelId); event.dataTransfer.effectAllowed = "move"; setDraggingFocusModel(modelId); }}
                onDragEnd={() => setDraggingFocusModel(null)}>
                <ModelLogo model={model} size="sm" /><span>{model?.name ?? modelId}</span><span aria-hidden="true">⠿</span>
              </button>;
            })}
          </div>
          {canFocusStudioModels && <div className="review-comparison-switch" role="group" aria-label={reviewWorkspaceCopy[lang].results}>
            <button type="button" aria-pressed={resolvedStudioComparison === "focus"} onClick={() => setStudioComparison("focus")}>{reviewWorkspaceCopy[lang].focus}</button>
            <button type="button" aria-pressed={resolvedStudioComparison === "compare"} onClick={() => setStudioComparison("compare")}>{reviewWorkspaceCopy[lang].sideBySide}</button>
          </div>}
          </div>
          <p id="review-layout-instructions">{resolvedStudioComparison === "focus" ? reviewFocusHint[lang] : reviewReorderHint[lang]}</p>
        </div>}
        <ProviderStatusBanner
          selectedModels={selectedModels}
          compact
          onSwapModel={onSwapModel}
          canSelectModel={canSelectModel}
        />
        {/*
          UI-P1-05. The tab bar used to be suppressed while the conversation
          was empty, on the reasoning that the welcome screen covers the panels
          anyway so there is nothing to switch between. But panel visibility is
          decided by `useTabsLayout` alone: at 768-1024px two of the three
          panels are already `display:none` and `aria-hidden` before a single
          message exists. With the tab bar hidden as well, nothing on screen
          named them -- the composer said "3 models" while two of the three
          were neither identifiable nor reachable, by pointer or by keyboard.
          At >=1058px all three panels render side by side, so the same empty
          state never had the problem there, which is why it went unnoticed.

          The tab bar is the thing that already names every selected model,
          carries the WAI-ARIA roving tabindex, and offers per-model removal.
          Showing it whenever the tabs layout is in force -- empty or not --
          is the smallest change that makes the selection legible, and it
          costs nothing at the widths that render all three panels.
        */}
        {useTabsLayout && (
          <div
            role="tablist"
            aria-label={t("chat.compareTabsLabel")}
            data-testid="model-compare-tablist"
            className="flex shrink-0 snap-x snap-mandatory gap-1.5 overflow-x-auto border-b border-zinc-200 bg-white px-4 py-2 dark:border-zinc-800 dark:bg-zinc-950"
          >
            {panelEntries.map(({ modelId }) => {
              const model = AVAILABLE_MODELS.find((item) => item.id === modelId);
              const isActive = modelId === resolvedActiveModelId;
            const isPanelDisabled = !singleTranscript && disabledPanels.includes(modelId);
              const status = isPanelDisabled
                ? "paused"
                : modelStatuses[modelId] || "idle";
              return (
                <div
                  key={modelId}
                  className={`flex min-w-[228px] shrink-0 snap-start items-center rounded-xl border transition ${
                    isActive
                      ? "border-blue-400 bg-blue-50 dark:border-blue-700 dark:bg-blue-950/30"
                      : "border-zinc-200 bg-white hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-950 dark:hover:bg-zinc-900"
                  } ${isPanelDisabled ? "opacity-50" : ""}`}
                >
                  <button
                    ref={(node) => {
                      tabRefs.current[modelId] = node;
                    }}
                    type="button"
                    role="tab"
                    id={`model-tab-${modelId}`}
                    aria-selected={isActive}
                    aria-controls={`model-tabpanel-${modelId}`}
                    tabIndex={isActive ? 0 : -1}
                    data-testid="model-compare-tab"
                    data-model-id={modelId}
                    onClick={() => activateModel(modelId, false)}
                    onKeyDown={handleTabKeyDown}
                    className="flex min-w-0 flex-1 items-center gap-2 px-3 py-2 text-left"
                  >
                    <ModelLogo model={model} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-bold text-zinc-800 dark:text-zinc-100">
                        {model?.name || modelId}
                      </span>
                      <span className="block truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                        {model?.provider}
                      </span>
                    </span>
                    {status === "responding" || status === "loading" ? (
                      <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-blue-500" aria-hidden="true" />
                    ) : status === "error" ? (
                      <span className="h-2 w-2 shrink-0 rounded-full bg-red-500" aria-hidden="true" />
                    ) : status === "paused" ? (
                      <span className="shrink-0 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">OFF</span>
                    ) : status === "idle" ? (
                      <Check className="h-3 w-3 shrink-0 text-emerald-500" aria-hidden="true" />
                    ) : null}
                  </button>
                  {selectedModels.length > 1 && (
                    <button
                      type="button"
                      data-testid="model-compare-tab-remove"
                      aria-label={t("chat.removeModelFromComparison")}
                      onClick={() => onRemoveModel(modelId)}
                      className="mr-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-200 dark:hover:bg-zinc-800"
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
        {workspaceNotice}
        <div
          ref={setConversationDropSurface}
          data-testid="desktop-conversation-surface"
          className="relative flex min-h-0 flex-1 gap-4 overflow-hidden bg-zinc-100/80 px-4 pb-4 pt-3 dark:bg-zinc-950"
        >
          {showsWelcomeSurface && !review?.imageRequest && (
            // UI-EMPTY-001. The light overlay has always been translucent, so
            // the three comparison panels stay legible behind the welcome
            // screen and the first screen still reads as a comparison
            // product. Dark was opaque, which erased that structure entirely.
            // Matching the light alpha is the smallest change that restores
            // it; the welcome text sits on its own surfaces inside
            // ChatWelcomeScreen, so its contrast is unaffected either way.
            // `overflow-y-auto`: the overlay is `inset-0`, so its height is
            // the surface's and nothing inside it could scroll. At 200% text
            // scaling on a short desktop window the starters outgrow it. The
            // composer is in the bottom dock, outside this overlay, so this
            // scroller is never on the way to it.
            //
            // No recent-conversation cards here: the sidebar next to this
            // screen already lists the same conversations.
            <div className="absolute inset-0 z-10 overflow-y-auto bg-zinc-100/80 dark:bg-zinc-950/80">
              {studio && !singleTranscript ? <ReviewStudioWelcome providers={studioWelcomeProviders} cards={studioStarterCards} onStarter={onStudioStarter} starterGallery={starterGallery} onSeed={text => setInputValue(inputValue.trim() ? `${inputValue}\n\n${text}` : text)} /> : <ChatWelcomeScreen product={currentProduct === "chat" ? "chat" : "review"} starterGallery={starterGallery} />}
            </div>
          )}
          {selectedModels.length === 0 && (
            <div className="flex flex-1 select-none flex-col items-center justify-center text-zinc-500">
              <div className="mb-4 text-4xl opacity-50">AI</div>
              <p className="text-sm font-medium">{t("chat.inactivePanel")}</p>
              <p className="mt-1 text-xs opacity-70">{t("chat.chooseModel")}</p>
            </div>
          )}

          {panelEntries.map(({ modelId, slot }, panelIndex) => {
            const modelInfo = AVAILABLE_MODELS.find((model) => model.id === modelId);
            const isPanelDisabled = !singleTranscript && disabledPanels.includes(modelId);
            const isPanelVisible = !review?.imageRequest && (!useTabsLayout || modelId === resolvedActiveModelId);
            const canDropModel = Boolean(draggingFocusModel && draggingFocusModel !== modelId && selectedModels.includes(draggingFocusModel) && (
              resolvedStudioComparison === "compare" ? canReorderStudioModels : canFocusStudioModels && modelId === resolvedActiveModelId
            ));

            return (
              <div
                key={`${currentChatId || "new"}:panel:${slot}`}
                data-testid="desktop-model-panel"
                data-model-id={modelId}
                data-studio-focused={modelId === resolvedActiveModelId}
                data-focus-drop-target={canFocusStudioModels && resolvedStudioComparison === "focus" && modelId === resolvedActiveModelId && Boolean(draggingFocusModel)}
                data-model-reorder-target={resolvedStudioComparison === "compare" && canDropModel}
                onDragOver={event => {
                  if (canDropModel && event.dataTransfer.types.includes(FOCUS_DRAG_TYPE)) {
                    event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = "move";
                  }
                }}
                onDrop={event => {
                  if (!canDropModel) return;
                  const droppedModel = event.dataTransfer.getData(FOCUS_DRAG_TYPE);
                  if (droppedModel !== draggingFocusModel || !selectedModels.includes(droppedModel)) return;
                  event.preventDefault(); event.stopPropagation();
                  if (resolvedStudioComparison === "compare") {
                    const slots = panelEntries.map(entry => entry.slot);
                    const sourceIndex = panelEntries.findIndex(entry => entry.modelId === droppedModel);
                    const [sourceSlot] = slots.splice(sourceIndex, 1);
                    slots.splice(panelIndex, 0, sourceSlot);
                    setStudioPanelOrder({ chatKey: conversationStateKey, slots });
                  } else {
                    focusModel(droppedModel);
                  }
                  setDraggingFocusModel(null);
                }}
                {...(useTabsLayout
                  ? {
                      role: "tabpanel",
                      id: `model-tabpanel-${modelId}`,
                      "aria-labelledby": `model-tab-${modelId}`,
                    }
                  : {})}
                // `aria-hidden` states the exclusion the empty state needs, and
                // `inert` below enforces it. Both, because they are not
                // interchangeable: `inert` alone is invisible to tooling that
                // derives the accessibility tree from the DOM rather than from
                // the platform (Playwright's `ariaSnapshot()` still listed
                // every panel control), while `aria-hidden` alone would leave
                // them focusable -- a focusable node hidden from assistive tech
                // is worse than either. Together they are safe: nothing in here
                // can take focus, so nothing can be focused-but-unannounced.
                aria-hidden={!isPanelVisible || showsWelcomeSurface}
                // UI-EMPTY-001. While the welcome screen is up these panels are
                // decoration: they are painted through its translucent surface
                // so the first screen still reads as a three-model comparison,
                // but nothing in them is a control the user can act on yet.
                // Without this they stayed in the tab order and in the
                // accessibility tree, so a keyboard user reached 24 stops a
                // mouse user could not -- every one of them covered on screen.
                //
                // The start screen carries the pre-chat controls itself: the
                // composer, and with it the model picker, sits in the bottom
                // dock below this surface (see composerPortalHost above), so
                // choosing models and discovering locked ones before the first
                // question goes through a control on screen rather than through
                // a selector hidden behind it. That is what makes this safe to
                // close -- an earlier attempt inerted the panels while that
                // front path was the only thing keeping the capability, and it
                // broke a real one. The capability is not in the panels.
                //
                // Deliberately not `hidden`: the panels have to keep painting.
                inert={showsWelcomeSurface || undefined}
                style={isPanelVisible ? undefined : { contentVisibility: "hidden" }}
                className={`relative flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm shadow-zinc-200/60 transition-all duration-300 ease-in-out dark:border-zinc-800 dark:bg-zinc-950 dark:shadow-black/20 ${
                  !isPanelVisible ? "hidden" : isPanelDisabled ? "flex w-44 shrink-0" : "flex min-w-0 flex-1"
                }`}
              >
                <div data-testid="review-model-drag-handle" draggable={canReorderStudioModels && !showsWelcomeSurface}
                  onDragStart={event => {
                    if (!canReorderStudioModels) return;
                    event.dataTransfer.setData(FOCUS_DRAG_TYPE, modelId); event.dataTransfer.effectAllowed = "move"; setDraggingFocusModel(modelId);
                  }}
                  onDragEnd={() => setDraggingFocusModel(null)}
                  title={canReorderStudioModels ? (resolvedStudioComparison === "compare" ? reviewReorderHint[lang] : reviewFocusHint[lang]) : undefined}
                  className={`flex min-h-12 shrink-0 items-center justify-between border-b border-zinc-200 bg-white px-3 py-2 text-xs font-semibold text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/70 dark:text-zinc-400 ${canReorderStudioModels ? "cursor-grab active:cursor-grabbing" : ""}`}>
                  <div className={`flex min-w-0 flex-1 items-center gap-2 transition-opacity ${isPanelDisabled ? "opacity-50" : ""}`}>
                    {isAutoMode ? (
                      <>
                        <span
                          aria-hidden="true"
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-status-switch-on-500 text-white"
                        >
                          <Sparkles className="h-4 w-4" />
                        </span>
                        <span
                          data-testid="desktop-auto-panel-summary"
                          className="flex min-w-0 flex-col"
                        >
                          <span className="truncate text-sm font-semibold text-zinc-800 dark:text-zinc-100">
                            {autoCopy.label}
                          </span>
                          <span className="line-clamp-2 text-[11px] font-medium leading-4 text-zinc-500 dark:text-zinc-400">
                            {autoCopy.description}
                          </span>
                        </span>
                      </>
                    ) : (
                      <>
                        <ModelLogo model={modelInfo} size="md" />
                        {isPanelDisabled ? (
                      <span className="flex min-w-0 select-none flex-col truncate">
                        <span className="truncate text-sm font-semibold text-zinc-600 dark:text-zinc-300">{modelInfo?.name}</span>
                        <span className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                          <span className="truncate">{modelInfo?.provider}</span>
                        </span>
                      </span>
                        ) : (
                      <span className="flex min-w-0 flex-col">
                        {/*
                          RECON-A11Y-001: the selected model name is this
                          control's only visible text, so a screen reader
                          announced three identical "combo box"es and gave no
                          way to tell which panel was about to change models
                          -- and changing the wrong panel spends credits.
                          Named by panel position rather than by model, so the
                          name stays stable across a selection change and the
                          three names stay unique.
                        */}
                        {review?.mode === "easy" ? <span className="text-sm font-semibold">{modelInfo?.name ?? modelId}</span> : (
                        <select
                          value={modelId}
                          onChange={(event) => onChangePanelModel(modelId, event.target.value)}
                          disabled={isPanelDisabled || !isModelSelectionReady}
                          aria-busy={!isModelSelectionReady}
                          aria-label={interpolate(t("chat.panelModelSelectLabel"), {
                            position: panelIndex + 1,
                          })}
                          // UI-014. This was borderless, background-less text with no focus ring, so
                          // the primary way to change a panel's model read as a static
                          // label. It keeps the native select (and its own arrow, and
                          // its unique aria-label) and only gains the field affordance:
                          // a border, a hover and focus-visible state, and a disabled
                          // treatment. Padding stays tight so three panels at 200% text
                          // still truncate rather than overflow.
                          className="min-w-0 cursor-pointer truncate rounded-md border border-zinc-300 bg-white px-1.5 py-0.5 text-sm font-semibold text-zinc-800 outline-none transition-colors hover:border-zinc-400 hover:text-zinc-950 focus-visible:border-blue-500 focus-visible:ring-2 focus-visible:ring-blue-500/30 disabled:cursor-not-allowed disabled:opacity-60 aria-busy:opacity-70 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:border-zinc-500 dark:hover:text-white"
                        >
                          {ENABLED_MODELS.map((model) => {
                            const isAlreadyUsed = !singleTranscript && selectedModels.includes(model.id) && model.id !== modelId;
                            return (
                              <option
                                key={model.id}
                                value={model.id}
                                disabled={isAlreadyUsed}
                                className="bg-zinc-900 text-zinc-100"
                              >
                                {model.name} {isAlreadyUsed ? t("chat.inUsed") : ""}
                              </option>
                            );
                          })}
                        </select>) }
                        <span className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                          <span className="truncate">{modelInfo?.provider}</span>
                        </span>
                      </span>
                        )}
                      </>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    {!singleTranscript && selectedModels.length > 1 && (
                      <>
                        <button
                          type="button"
                          onClick={() => onTogglePanelDisable(modelId)}
                          className="flex cursor-pointer items-center gap-2 rounded-full px-2 py-1 transition-colors hover:bg-zinc-100 dark:hover:bg-zinc-800"
                          title={isPanelDisabled ? t("chat.resumePanel") : t("chat.pausePanel")}
                          // UX-013. Text content wins over `title` when a name is
                          // computed, so all three of these buttons were announced as
                          // "ON" -- identical, and silent about which model they
                          // control. The visible ON/OFF is decorative once the name
                          // carries the state.
                          aria-label={interpolate(
                            isPanelDisabled
                              ? t("chat.panelResumeLabel")
                              : t("chat.panelPauseLabel"),
                            {
                              position: panelIndex + 1,
                              model: modelInfo?.name || modelId,
                            }
                          )}
                          aria-pressed={!isPanelDisabled}
                        >
                          <span
                            aria-hidden="true"
                            className="text-[11px] font-bold text-zinc-500 dark:text-zinc-400"
                          >
                            {isPanelDisabled ? "OFF" : "ON"}
                          </span>
                          <div className={`h-4 w-8 rounded-full p-0.5 transition-colors ${!isPanelDisabled ? "bg-blue-500" : "bg-zinc-700"}`}>
                            <div className={`h-3 w-3 rounded-full bg-white transition-transform ${!isPanelDisabled ? "translate-x-4" : "translate-x-0"}`} />
                          </div>
                        </button>

                        <div className="h-4 w-px bg-zinc-200 dark:bg-zinc-700/50" />

                        <button
                          type="button"
                          onClick={() => onRemoveModel(modelId)}
                          className="flex cursor-pointer items-center justify-center rounded-full p-1.5 text-zinc-500 transition-colors hover:bg-red-500/10 hover:text-red-500"
                          title={t("chat.closeModelPanel")}
                          // Destructive and repeated once per panel: the name has to
                          // say which comparison column it discards.
                          aria-label={interpolate(t("chat.panelCloseLabel"), {
                            position: panelIndex + 1,
                            model: modelInfo?.name || modelId,
                          })}
                        >
                          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                            <line x1="18" y1="6" x2="6" y2="18" />
                            <line x1="6" y1="6" x2="18" y2="18" />
                          </svg>
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <ChatApp
                  voiceHistoryRevision={singleTranscript ? voiceHistoryRevision : undefined}
                  reviewProvider={review?.mode === "easy" ? modelInfo?.provider : undefined}
                  currentProduct={currentProduct}
                  transcriptScope={transcriptScope}
                  otherPanelModelIds={selectedModels}
                  onRestorePrompt={onRestorePrompt}
                  onRetryPrompt={onRetryPrompt}
                  onCompareInReview={onCompareInReview}
                  onCompareContinuationInReview={onCompareContinuationInReview}
                  onBranchFromAnswer={onBranchFromAnswer}
                  hasImportedTranscript={hasImportedTranscript}
                  importedMessages={importedMessages}
                  importedTranscript={importedTranscript}
                  modelId={modelId}
                  initialConversationId={currentChatId}
                  sendEcho={sendEcho}
                  promptPayload={promptPayload}
                  isPanelDisabled={isPanelDisabled}
                  isGuestMode={isGuestMode}
                  webSearchMode={webSearchMode}
                  onBeforeSend={onBeforeModelSend}
                  chatLocationIntentEnabled={chatLocationIntentEnabled}
                  conversationSelectionTicket={conversationSelectionTicket}
                  identityEpoch={identityEpoch}
                  onSavedQuestionNotSent={onSavedQuestionNotSent}
                  onDurableUndispatchedAccepted={onDurableUndispatchedAccepted}
                  onProviderDispatchStarted={onProviderDispatchStarted}
                  onResponseComplete={handleAnalysisResponseComplete}
                  onTurnError={onTurnError}
                  onFollowupSent={onFollowupSent}
                  onContextBundleStale={onContextBundleStale}
                  hideModelOnlyInput={singleTranscript || selectedModels.length <= 1}
                  useCenteredWelcome
                  onContentStateChange={handleContentStateChange}
                  onStatusChange={handleModelStatusChange}
                  onRequestCloseModel={closeModelHandlers.get(modelId)}
                  hasMultipleActiveModels={!singleTranscript && selectedModels.length > 1}
                  stopSignal={stopSignal}
                />
              </div>
            );
          })}
        </div>

        {/*
          The bottom workflow dock. The comparison rail and the composer are
          separate sections semantically -- one acts on finished answers, the
          other configures the next request -- but they share one alignment
          axis (`max-w-5xl mx-auto`, same horizontal padding) and one boundary
          against the answer canvas, so a wide screen no longer strands the
          actions on the far left of a centred composer.
        */}
        {/*
          The Deep Research expansion offer, above the comparison rail and
          directly under the answers it is about. One card for the whole
          question -- a comparison's three panels answered one question, and
          three offers to expand it would be three ways to start one run.

          It is in the dock rather than inside a panel's message list for the
          same reason the rail is: the dock exists once, and it is the only
          place in this layout where "under the answer" and "once" are the
          same position.
        */}
        {/*
          The web-search offer, directly above the expansion offer and under the
          answers both are about. One card for the whole question, in the dock,
          for the same reason the expansion is: the dock exists once however
          many panels are on screen.

          The two are never on screen together, and `arbitrateWebSearchOffer`
          above is what makes that true. It used to be argued from the rules --
          this offer needs only recency and `classifyDeepResearchTopic` refuses
          recency alone -- but needing only recency is not firing only on it: a
          question carrying recency *and* a depth signal satisfied both, and drew
          both cards. Deep Research wins that question, as the deeper of the two
          answers; a failed re-run's own report is the one thing the arbitration
          does not take away.
        */}
        {webSearchSuggestion.offered &&
          webSearchSuggestion.state &&
          webSearchSuggestionTurn && (
            <WebSearchSuggestionCard
              state={webSearchSuggestion.state}
              copy={webSearchSuggestionCopyFor(webSearchSuggestion.state)}
              isStarting={isWebSearchRetrying}
              onConfirm={() =>
                onWebSearchSuggestionConfirm({
                  conversationId: webSearchSuggestionTurn.conversationId,
                  text: webSearchSuggestionTurn.text,
                  state: webSearchSuggestion.state!,
                  reason: webSearchOfferReason,
                })
              }
              onDismiss={() =>
                onWebSearchSuggestionDismiss({
                  conversationId: webSearchSuggestionTurn.conversationId,
                  text: webSearchSuggestionTurn.text,
                  state: webSearchSuggestion.state!,
                  reason: webSearchOfferReason,
                })
              }
            />
          )}
        {deepResearchSuggestion.offered && deepResearchSuggestionTurn && (
          <DeepResearchSuggestionCard
            copy={deepResearchSuggestionCopy}
            isStarting={isDeepResearchExpanding}
            onExpand={() =>
              onDeepResearchSuggestionExpand({
                conversationId: deepResearchSuggestionTurn.conversationId,
                text: deepResearchSuggestionTurn.text,
              })
            }
            onDismiss={() =>
              onDeepResearchSuggestionDismiss({
                conversationId: deepResearchSuggestionTurn.conversationId,
                text: deepResearchSuggestionTurn.text,
              })
            }
          />
        )}
        {!singleTranscript && !useStudioAnalysis && <ComparisonActionRail
          layout="desktop"
          readiness={comparisonReadiness}
          aiReviewAccess={aiReviewAccess}
          isCompareSummaryLoading={isCompareSummaryLoading}
          isQuickSummaryCached={isQuickSummaryCached}
          availableCredits={availableCredits}
          verificationSlot={<GuestVerificationDesktopSlot variant="rail" />}
          onCompareSummary={onCompareSummary}
          onComparisonReview={onComparisonReview}
          onGuestSignInPrompt={onGuestSignInPrompt}
        />}

        {/*
          The shared fallback: with a single model there is no comparison rail
          to host the widget, but the verification surface still has to exist
          somewhere predictable -- a full-width row of its own directly above
          the composer, never inside a model panel.
        */}
        {(singleTranscript || !comparisonReadiness.isVisible || useStudioAnalysis) && (
          <GuestVerificationDesktopSlot variant="fallback" />
        )}

        </div>
        <div className={studio ? "review-studio-task" : "contents"}>
        {studio && <h2>{singleTranscript ? t("chat.inputPlaceholder") : reviewWorkspaceCopy[lang].question}</h2>}
        {projectComposerBar}
        <div ref={setBottomInputSlot} className={studio ? "review-studio-composer-slot" : undefined} />
        {composerPortalHost &&
          createPortal(
            <ChatInput
              workspaceAppearance={chatWorkspace?.appearance}
              review={review ? { ...review, ready: review.ready !== false && !isAnyModelResponding && !productSwitchDisabled } : undefined}
              currentProduct={currentProduct}
              productSwitchDisabled={productSwitchDisabled}
              onProductSwitch={onProductSwitch}
              singleModelSelection={singleTranscript}
              // The question is already drawn above while its send prepares
              // (image intent, Refiner, saving -- many seconds), and the draft
              // is read-only until it is consumed. Showing it in the composer
              // as well looked unsent. A send that ends without a payload
              // drops the echo, and the kept draft reappears.
              value={sendEcho && durableDraftLocked ? "" : inputValue}
              onChange={setInputValue}
              personalizedPrompt={personalizedPrompt}
              onSubmit={onSubmit}
              onCancel={() => setStopSignal((current) => current + 1)}
              draftLocked={durableDraftLocked}
              fileReattachPrompt={fileReattachPrompt}
              blockSubmitWhileVoiceBusy={blockSubmitWhileVoiceBusy}
              isSending={isAnyModelResponding}
              allowEditingWhileSending={allowEditingWhileSending}
              focusToken={focusToken}
              currentChatId={currentChatId}
              selectedModels={selectedModels}
              disabledModelIds={disabledPanels}
              onToggleModel={onToggleModel}
              onSwapModel={onSwapModel}
              modelSwapRequest={modelSwapRequest}
              onModelSwapRequestResolved={onModelSwapRequestResolved}
              webSearchMode={webSearchMode}
              onWebSearchModeChange={onWebSearchModeChange}
              memoryMode={memoryMode}
              autoSelectionOffered={autoSelectionOffered}
              selectionMode={selectionMode}
              selectionModePending={selectionModePending}
              onSelectionModeChange={onSelectionModeChange}
              assistantProfile={assistantProfile}
              assistantProfileRemovedAt={assistantProfileRemovedAt}
              assistantProfileOptions={assistantProfileOptions}
              onAssistantProfileChange={onAssistantProfileChange}
              onMemoryModeChange={onMemoryModeChange}
              accountMemoryDefault={accountMemoryDefault}
              accountMemoryMasterEnabled={accountMemoryMasterEnabled}
              onMemorySettingsRefresh={onMemorySettingsRefresh}
              researchPreview={researchPreview}
              studyMode={studyMode}
              onStudyModeChange={onStudyModeChange}
              onOpenDeepResearchSetup={onOpenDeepResearchSetup}
              isDeepResearchPending={isDeepResearchPending}
              onDismissDeepResearchChip={onDismissDeepResearchChip}
              onSelectImageModel={onSelectImageModel}
              onImageAutoChange={onImageAutoChange}
              composerImageMode={composerImageMode}
              imageGenerationLock={imageLock ?? null}
              onLockedImageGenerationClick={onLockedImageClick}
              attachments={attachments}
              onAttachmentsChange={setAttachments}
              attachmentCapabilities={attachmentCapabilities}
              voiceInputEnabled={voiceInputEnabled}
              voiceConversationControl={voiceConversationControl}
              onVoiceTranscript={onVoiceTranscript}
              promptRefinerOffered={promptRefinerOffered}
              promptRefinerState={promptRefinerState}
              promptRefinerProductMode={promptRefinerProductMode}
              onPromptRefinerRequest={onPromptRefinerRequest}
              onPromptRefinerDecision={onPromptRefinerDecision}
              onPromptRefinerDismiss={onPromptRefinerDismiss}
              identityKey={identityKey}
              onGuestSignInPrompt={onGuestSignInPrompt}
              isGuestMode={isGuestMode}
              guestPreviewMode={guestPreviewMode}
              guestMessageCount={guestMessageCount}
              maxGuestMessages={maxGuestMessages}
              // One variant in every state: a new chat and an ongoing one
              // share the dock, so the first send must not restyle it.
              variant="bar"
              hideTopBorder={!singleTranscript && comparisonReadiness.isVisible}
              conversationDropSurface={conversationDropSurface}
            />,
            composerPortalHost
          )}
        <StudioAnswerAnalysis
          enabled={useStudioAnalysis && comparisonReadiness.isVisible}
          ready={comparisonReadiness.canRun && !isAnyModelResponding}
          scope={JSON.stringify([identityKey, currentChatId, promptPayload?.chatId === currentChatId ? promptPayload?.id : null, answerRevisions[currentChatId ?? ""] ?? 0])}
          conversationId={currentChatId} identityKey={identityKey} isGuest={isGuestMode}
          access={aiReviewAccess} getGuestSource={getGuestReviewSource}
          onCompleted={onAnalysisCompleted} onSignIn={onGuestSignInPrompt}
        />
        {studio && !singleTranscript && <div className="review-mobile-starters"><ReviewStudioWelcome cards={studioStarterCards} onStarter={onStudioStarter} onSeed={text => setInputValue(inputValue.trim() ? `${inputValue}\n\n${text}` : text)} /></div>}
        <div
          ref={setBottomConsentSlot}
          data-testid="composer-consent-slot"
          className="mx-auto w-full max-w-5xl shrink-0 px-4 empty:hidden md:px-6"
        />
        </div>
          </>
        )}
        </div>
      </section>
    </main>
  );
}
