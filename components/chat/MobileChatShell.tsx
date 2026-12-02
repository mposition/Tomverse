"use client";

import type { ResearchPreviewControls } from "@/components/chat/useResearchPreview";

import type { ChatPanelLocationIntent, RouterLocationTurn } from "@/lib/chatLocationClient";

import type { PendingSendEcho } from "@/components/chat/ChatMessageList";
import type { ReviewWorkspaceControls, WorkspaceAppearanceControls } from "./useReviewWorkspace";
import { ChatCommandBar, ReviewCommandBar } from "./ReviewStudioChrome";
import { useConversationDocumentTitle } from "./useConversationDocumentTitle";
import "./review-studio.css";
import "./answer-math.css";
import { ChatShortcutsHost } from "./ChatShortcutsHost";
import type { ConversationSurface } from "@/lib/continuationRoutes";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useChatConsentSlotRef } from "@/components/analytics/AnalyticsProvider";
import { ANALYTICS_PREFERENCES_OPEN_EVENT } from "@/lib/analyticsPreferencesEvents";
import { ACCOUNT_SETTINGS_OPEN_EVENT } from "@/lib/accountSettingsEvents";
import { parseSettingsDeepLink } from "@/lib/settingsNavigation";
import { AiDisclaimerNotice } from "@/components/chat/AiDisclaimerNotice";
import { ChatApp } from "@/components/chat/ChatApp";
import { ChatInput, type ComposerImageMode } from "@/components/chat/ChatInput";
import { ChatProductSwitcher } from "@/components/chat/ChatProductSwitcher";
import type { AttachmentsChangeHandler } from "@/components/chat/useConversationDrafts";
import type { AiModel } from "@/lib/models";
import { useComposerPortalHost } from "@/components/chat/useComposerPortalHost";
import { ChatWelcomeScreen } from "@/components/chat/ChatWelcomeScreen";
import { ModelLogo } from "@/components/chat/ModelLogo";
import { ChatSidebar } from "@/components/chat/ChatSidebar";
import type { ProjectWorkspaceRoute } from "@/lib/projectWorkspaceRoute";
import { TomverseWordmark } from "@/components/chat/TomverseWordmark";
import { ProviderStatusBanner } from "@/components/chat/ProviderStatusBanner";
import {
  ComparisonActionRail,
  type AiReviewAccess,
} from "@/components/chat/ComparisonActionRail";
import type { ChatAttachmentCapabilities } from "@/lib/guestAttachmentPolicy";
import { GuestVerificationSheet } from "@/components/chat/GuestVerificationSheet";
import { useGuestVerification } from "@/components/chat/GuestVerificationProvider";
import { ModeInfoSheet } from "@/components/chat/ModeInfoSheet";
import { modalOpenedOnTop, registerOpenModal } from "@/components/useModalDialog";
import {
  useCompactBottomDock,
  useKeyboardInset,
  useVisibleViewportHeight,
} from "@/components/chat/useVisualViewport";
import { chatModelSummaryCopy } from "@/components/chat/chatModelSummaryCopy";
import { autoRoutingCopy } from "@/lib/autoRoutingCopy";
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
import { buildChatModelSummary } from "@/lib/chatModelSummary";
import { openChatModelPicker } from "@/lib/chatModelPickerEvents";
import { trackProductEvent } from "@/lib/productAnalyticsClient";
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
import {
  Check,
  ChevronDown,
  Lock,
  Menu,
  Share2,
  Sparkles,
  SquarePen,
  X,
} from "lucide-react";
import { displayConversationTitle } from "@/lib/conversationTitleText";
import { lockBodyScroll } from "@/components/useBodyScrollLock";
import type { PromptRefinerProductChatDecision } from
  "@/lib/promptRefinerProductApiContract";
import type { ChatWorkspaceProduct } from "@/lib/chatProductUiCopy";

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

/**
 * PROV-BANNER-001. The provider outage banner's share of the screen.
 *
 * `MAX_VISIBLE_RATIO` is the policy REAUDIT-P1-04 already approved -- a notice
 * may take up to 45% of the screen and scrolls beyond that -- re-based from the
 * layout viewport onto the viewport the user can actually see, which is the
 * only one that changes when the keyboard rises.
 *
 * `MIN_CONVERSATION_AREA_REM` is what the answer canvas (or, on a new chat, the
 * welcome copy above the composer) keeps no matter how much the banner has to
 * say. In rem, so it grows with the reader's text size instead of collapsing to
 * a sliver at 200%.
 *
 * `MIN_REM` is the banner's own floor: a two-line title plus the 44px action
 * row at the reader's text size. A `max-height` never *adds* height, so this
 * only matters when the banner genuinely has that much to say -- it stops the
 * measured budget from squeezing the notice down to a caption when the shell is
 * short, which would be the "reduce the banner to an icon" outcome the composer
 * contract forbids. It is still clamped by `MAX_VISIBLE_RATIO`.
 */
const PROVIDER_BANNER_MAX_VISIBLE_RATIO = 0.45;
const PROVIDER_BANNER_MIN_REM = 5;
const MIN_CONVERSATION_AREA_REM = 4;

type MobileChatShellProps = {
  workspaceNotice?: import("react").ReactNode;
  continuationNotice?: import("react").ReactNode;
  review?: ReviewWorkspaceControls;
  chatWorkspace?: WorkspaceAppearanceControls;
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
  guestResetsAt?: string | null;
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
  imageWorkspace?: ReactNode;
  /** The Project workspace pane; replaces the chat surface like `imageWorkspace`. */
  projectWorkspace?: ReactNode;
  /** A strip above the composer for a conversation inside a project. */
  projectComposerBar?: ReactNode;
  onOpenProjectWorkspace?: (route: ProjectWorkspaceRoute | null) => void;
  activeProjectWorkspaceId?: string | null;
  /**
   * A read-only block above the panel row -- see DesktopChatShell for why it
   * lives in the shell and not in `ChatApp`. Both shells take it so the two
   * screens cannot disagree about where the imported half appears.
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
  starterGallery?: ReactNode;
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
  onRequestUndoToast: (message: string, undo: () => void) => void;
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
  onCompareSummary: () => void;
  isCompareSummaryLoading: boolean;
  isQuickSummaryCached?: boolean;
  availableCredits?: number | null;
  onComparisonReview: () => void;
  onGuestSignInPrompt: () => void;
  onResponseComplete: (promptId: string | null, modelId: string, responseText: string) => void;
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

const mobileModelTabId = (modelId: string) => `mobile-model-tab-${modelId}`;
const mobileModelTabPanelId = (modelId: string) =>
  `mobile-model-tabpanel-${modelId}`;

export function MobileChatShell({
  workspaceNotice,
  continuationNotice,
  review,
  chatWorkspace,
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
  guestResetsAt,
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
  onRequestUndoToast,
  onSubmit,
  onBeforeModelSend,
  chatLocationIntentEnabled,
  conversationSelectionTicket,
  identityEpoch,
  onSavedQuestionNotSent,
  onDurableUndispatchedAccepted,
  onProviderDispatchStarted,
  onCompareSummary,
  isCompareSummaryLoading,
  isQuickSummaryCached = false,
  availableCredits = null,
  onComparisonReview,
  onGuestSignInPrompt,
  onResponseComplete,
  onTurnError,
  onFollowupSent,
  onContextBundleStale,
}: MobileChatShellProps) {
  const singleTranscript = transcriptScope === "conversation";
  const panelModels = singleTranscript ? selectedModels.slice(0, 1) : selectedModels;
  const statusModels = useMemo(() => singleTranscript ? ["@conversation"] : selectedModels, [singleTranscript, selectedModels]);
  const { models: AVAILABLE_MODELS } = useModelCatalog();
  const { t, lang } = useLanguage();
  const registerChatConsentSlot = useChatConsentSlotRef();
  // The verification bottom sheet is portalled out of this tree, so while it
  // is up the whole shell behind it goes inert: no pointer input, and nothing
  // for a screen reader to wander into.
  const { isChallengeVisible: isGuestVerificationOpen } = useGuestVerification();
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const drawerDialogRef = useRef<HTMLDivElement | null>(null);
  const drawerPanelRef = useRef<HTMLDivElement | null>(null);
  const drawerCloseButtonRef = useRef<HTMLButtonElement | null>(null);
  const recentDisclosureRef = useRef<HTMLButtonElement | null>(null);
  // Whatever opened the drawer gets focus back when it closes -- otherwise a
  // keyboard or screen-reader user who opened it from the welcome screen's
  // recent-chats row lands back at the top of the document.
  const drawerReturnFocusRef = useRef<HTMLElement | null>(null);
  const openDrawer = useCallback((returnFocusTo: HTMLElement | null) => {
    drawerReturnFocusRef.current = returnFocusTo;
    setIsDrawerOpen(true);
  }, []);
  const closeDrawer = useCallback(() => {
    setIsDrawerOpen(false);
    const returnTarget = drawerReturnFocusRef.current;
    drawerReturnFocusRef.current = null;
    if (returnTarget && returnTarget.isConnected) {
      requestAnimationFrame(() => returnTarget.focus());
    }
  }, []);
  // The settings panel lives in the sidebar, which on this shell is the
  // drawer -- so nothing can open settings while the drawer is closed, not
  // even "Back to settings" arriving from a detail page as a deep link
  // (lib/settingsNavigation.ts). Opening the drawer is what mounts the panel;
  // the request itself is held for it in lib/accountSettingsEvents.ts, so the
  // panel claims it as it mounts and the hierarchy matches the desktop one.
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!parseSettingsDeepLink(window.location.search)) return;
    queueMicrotask(() => setIsDrawerOpen(true));
  }, []);
  useEffect(() => {
    const openDrawerForAccountSettings = () => setIsDrawerOpen(true);
    window.addEventListener(
      ACCOUNT_SETTINGS_OPEN_EVENT,
      openDrawerForAccountSettings
    );
    return () =>
      window.removeEventListener(
        ACCOUNT_SETTINGS_OPEN_EVENT,
        openDrawerForAccountSettings
      );
  }, []);
  const touchStartXRef = useRef<number | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const [activeModelId, setActiveModelId] = useState<string | null>(
    selectedModels[0] || null
  );
  const recentConversations = useMemo(
    () =>
      conversations
        // The chat you are already in is not a chat to return to -- a brand
        // new guest conversation exists from the first render, and offering it
        // back to the user was both meaningless and (on mobile) the only thing
        // keeping the recent-chats row on screen for someone with no history.
        .filter(
          (conversation) =>
            !conversation.isLocked && !conversation.archived && conversation.id !== currentChatId
        )
        .slice(0, 3)
        .map((conversation) => ({ id: conversation.id, title: conversation.title })),
    [conversations, currentChatId]
  );
  // Keyed by (conversation, model), never by model alone -- see
  // DesktopChatShell's matching block and lib/chatRuntimeStatus.ts. Both
  // shells read the same derivation so one can never call a conversation busy
  // that the other would call free.
  const [reportedModelStatuses, setReportedModelStatuses] = useState<
    Record<string, ModelRuntimeStatus>
  >({});
  const [modelContentStates, setModelContentStates] = useState<
    Record<string, ChatContentState>
  >({});
  const [modeSheet, setModeSheet] = useState<"guest" | null>(null);

  const handleTabRemoveClick = useCallback(
    (modelId: string) => {
      const model = AVAILABLE_MODELS.find((item) => item.id === modelId);
      onToggleModel(modelId);
      onRequestUndoToast(
        t("chat.modelRemovedUndo").replace("{model}", model?.name || modelId),
        () => onToggleModel(modelId)
      );
    },
    [AVAILABLE_MODELS, onRequestUndoToast, onToggleModel, t]
  );
  const resolvedActiveModelId =
    activeModelId && selectedModels.includes(activeModelId)
      ? activeModelId
      : selectedModels[0] || null;

  // Bumped to abort every currently-responding panel at once ("stop all").
  const [stopSignal, setStopSignal] = useState(0);
  // What every consumer below reads: this conversation's currently selected
  // models and nothing else.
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
  // Only a run this conversation's own, un-paused panels are performing may
  // hold this composer, and only those panels are what the stop button then
  // stops. A background answer in a conversation the user left keeps running
  // and has no say here.
  const isAnyModelResponding = isConversationResponding({
    statuses: modelStatuses,
    selectedModelIds: statusModels,
    disabledModelIds: singleTranscript ? [] : disabledPanels,
  });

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

  const handleContentStateChange = useCallback(
    (modelId: string, state: ChatContentState) => {
      const key = chatContentStateKey(currentChatId, singleTranscript ? "@conversation" : modelId);
      setModelContentStates((current) =>
        current[key] === state ? current : { ...current, [key]: state }
      );
    },
    [currentChatId, singleTranscript]
  );

  const activeModelIndex = resolvedActiveModelId
    ? selectedModels.indexOf(resolvedActiveModelId)
    : -1;

  const switchModelByOffset = useCallback(
    (offset: number) => {
      if (selectedModels.length < 2 || activeModelIndex < 0) return;
      const nextIndex =
        (activeModelIndex + offset + selectedModels.length) %
        selectedModels.length;
      setActiveModelId(selectedModels[nextIndex]);
    },
    [activeModelIndex, selectedModels]
  );

  /**
   * UX-026. The tab strip announced itself as a tablist but behaved like a row
   * of buttons: no arrow-key movement, no Home/End, and every tab in the tab
   * order. Screen-reader and switch users were told to expect one stop with
   * arrow keys inside it and got one stop per model instead. This is the same
   * handler `DesktopChatShell` already carries, kept deliberately identical so
   * the two shells cannot drift into two different keyboard models.
   */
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
        if (selectedModels[0]) setActiveModelId(selectedModels[0]);
      } else if (event.key === "End") {
        event.preventDefault();
        const last = selectedModels[selectedModels.length - 1];
        if (last) setActiveModelId(last);
      }
    },
    [selectedModels, switchModelByOffset]
  );

  useEffect(() => {
    if (!isDrawerOpen) return;

    // Counted rather than set directly: this drawer used to write
    // `body.style.overflow` on open and `""` on close, so closing it behind
    // the settings modal it had opened unlocked the page under that modal --
    // and the modal, restoring the `hidden` it had captured from the drawer,
    // then left the page unable to scroll with nothing open at all.
    const releaseScrollLock = lockBodyScroll();
    // Registered so the dialogs opened from inside the drawer -- the account
    // footer's settings modal, and the delete-account dialog on top of that --
    // can be seen to have opened after it. The frame is then skipped when one
    // did: focus arriving after that would pull the person back out of the
    // dialog they are in and into the drawer, which is inert underneath it.
    // Same rule as `useModalDialog`, which is why it is the same functions.
    const unregister = drawerDialogRef.current
      ? registerOpenModal(drawerDialogRef.current)
      : null;
    const focusFrame = requestAnimationFrame(() => {
      if (modalOpenedOnTop(drawerDialogRef.current)) return;
      drawerCloseButtonRef.current?.focus();
    });

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const eventOwner =
        event.target instanceof Element
          ? event.target.closest('[role="dialog"][aria-modal="true"]')
          : null;
      if (eventOwner && eventOwner !== drawerDialogRef.current) return;
      event.preventDefault();
      closeDrawer();
    };

    document.addEventListener("keydown", handleEscape);
    return () => {
      unregister?.();
      cancelAnimationFrame(focusFrame);
      releaseScrollLock();
      document.removeEventListener("keydown", handleEscape);
    };
  }, [closeDrawer, isDrawerOpen]);

  // The drawer's own analytics-settings entry point (guest-analytics-cookie-settings
  // in AuthButton) opens the analytics preferences notice via this shared event
  // without knowing the drawer is open. The notice portals into a slot in the main
  // chat area, which sits below the drawer's fixed overlay, so without closing the
  // drawer first the notice would render but stay hidden and unreachable behind it.
  useEffect(() => {
    if (!isDrawerOpen) return;
    const closeDrawerForAnalyticsPreferences = () => setIsDrawerOpen(false);
    window.addEventListener(
      ANALYTICS_PREFERENCES_OPEN_EVENT,
      closeDrawerForAnalyticsPreferences
    );
    return () =>
      window.removeEventListener(
        ANALYTICS_PREFERENCES_OPEN_EVENT,
        closeDrawerForAnalyticsPreferences
      );
  }, [isDrawerOpen]);

  const getDrawerFocusableElements = useCallback(() => {
    const panel = drawerPanelRef.current;
    if (!panel) return [];

    return Array.from(
      panel.querySelectorAll<HTMLElement>(
        [
          "button:not([disabled])",
          "input:not([disabled])",
          "select:not([disabled])",
          "textarea:not([disabled])",
          "a[href]",
          '[tabindex]:not([tabindex="-1"])',
        ].join(",")
      )
    ).filter((element) => element.offsetParent !== null);
  }, []);

  useEffect(() => {
    if (!isDrawerOpen) return;

    const handleDrawerKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const eventOwner =
        event.target instanceof Element
          ? event.target.closest('[role="dialog"][aria-modal="true"]')
          : null;
      if (eventOwner && eventOwner !== drawerDialogRef.current) return;

      const focusableElements = getDrawerFocusableElements();
      if (focusableElements.length === 0) {
        event.preventDefault();
        return;
      }

      const firstElement = focusableElements[0];
      const lastElement = focusableElements[focusableElements.length - 1];
      const activeElement = document.activeElement;

      if (event.shiftKey && activeElement === firstElement) {
        event.preventDefault();
        lastElement.focus();
        return;
      }

      if (!event.shiftKey && activeElement === lastElement) {
        event.preventDefault();
        firstElement.focus();
      }
    };

    document.addEventListener("keydown", handleDrawerKeyDown, true);
    return () => document.removeEventListener("keydown", handleDrawerKeyDown, true);
  }, [getDrawerFocusableElements, isDrawerOpen]);

  // One derivation feeds the header summary, its accessible name and (through
  // the same selectedModels/disabledPanels props) the composer's own count, so
  // the two can no longer disagree about how many models are really answering.
  const modelSummary = useMemo(
    () =>
      buildChatModelSummary({
        selectedModels,
        disabledModelIds: disabledPanels,
        primaryModelId: resolvedActiveModelId,
        models: AVAILABLE_MODELS,
      }),
    [AVAILABLE_MODELS, disabledPanels, resolvedActiveModelId, selectedModels]
  );
  const summaryCopy = chatModelSummaryCopy[lang];
  const isAutoMode = selectionMode === "auto";
  const autoCopy = autoRoutingCopy[lang];
  const modelSummaryLabel = isAutoMode
    ? `${t("chat.modelSelect")}. ${autoCopy.activeSummary}.`
    : summaryCopy.accessibleName({
        primaryModelName: modelSummary.primary?.name ?? null,
        extraActiveCount: modelSummary.extraActiveCount,
        activeCount: modelSummary.activeCount,
        pausedCount: modelSummary.pausedCount,
      });
  const handleOpenModelPicker = useCallback(
    (event: ReactMouseEvent<HTMLButtonElement>) => {
      trackProductEvent("chat_tool_menu_opened", modelSummary.activeCount, {
        cta_location: "mobile_header_model_summary",
      });
      openChatModelPicker(event.currentTarget);
    },
    [modelSummary.activeCount]
  );
  // See DesktopChatShell's matching block and lib/chatContentState.ts: "is
  // this conversation empty" has three answers, and only `empty` -- reached
  // from evidence, never from the absence of a report -- renders the welcome
  // surface. `unknown` renders the panel, which shows its own loading state.
  const guestContentSeed = useGuestChatContentSeed(isGuestMode, currentChatId);
  const hasAcceptedSubmission = Boolean(
    promptPayload && currentChatId && promptPayload.chatId === currentChatId
  );
  const contentStateFor = (modelIds: string[]) =>
    resolveChatContentState({
      isConversationSelectionResolved,
      conversationId: currentChatId,
      selectedModelIds: singleTranscript ? statusModels : modelIds,
      reported: modelContentStates,
      hasAcceptedSubmission,
      storedSeed: guestContentSeed,
      pendingSubmission,
    });
  // With no model resolved there is no panel to be in a conversation with, so
  // the header keeps treating that as the new-chat case it always has.
  const isActiveConversationEmpty = resolvedActiveModelId
    ? contentStateFor([resolvedActiveModelId]) === "empty"
    : true;
  const conversationContentState = contentStateFor(selectedModels);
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
  const currentConversation = conversations.find(
    (conversation) => conversation.id === currentChatId
  );
  useConversationDocumentTitle(currentConversation?.title);
  // The answer canvas, handed to the composer as a drop target. State rather
  // than a ref so the composer re-registers its listeners when the section
  // mounts, and loses them when an image conversation replaces it
  // (docs/policy/image-generation.md §1) -- chat attachment drops must not be
  // live in the image workspace.
  const [conversationDropSurface, setConversationDropSurface] =
    useState<HTMLElement | null>(null);
  // The composer lives in the bottom dock in every state, a new chat included
  // (docs/ui-contracts/chat-starter-catalog.md section 6). It used to portal
  // into the welcome screen and move to the dock on the first send; now the
  // welcome screen is only the greeting, the recent-chats row and the starters
  // above the dock, and the first message leaves the composer where it was.
  const [bottomInputSlot, setBottomInputSlot] = useState<HTMLDivElement | null>(null);
  // STG-F003: portal into a host rather than into the slot itself, so a slot
  // that remounts never rebuilds the composer and drops a draft in progress.
  const composerPortalHost = useComposerPortalHost(bottomInputSlot);
  // The consent notice follows the composer and disclaimer in the bottom dock.
  const [bottomConsentSlot, setBottomConsentSlot] = useState<HTMLDivElement | null>(null);
  const consentSlotTarget = bottomConsentSlot;
  useEffect(() => {
    registerChatConsentSlot(consentSlotTarget);
    return () => registerChatConsentSlot(null);
  }, [consentSlotTarget, registerChatConsentSlot]);
  const isCurrentLocked = Boolean(currentConversation?.isLocked);
  const isCurrentShared = Boolean(currentConversation?.shareEnabled);
  const respondingCount = selectedModels.filter((modelId) => {
    const status = modelStatuses[modelId];
    return status === "responding" || status === "loading";
  }).length;
  const errorCount = selectedModels.filter(
    (modelId) => modelStatuses[modelId] === "error"
  ).length;
  const isAnyError = errorCount > 0;
  // Mirrors DesktopChatShell: both shells read comparison readiness (and the
  // sentence that explains it) from the same derivation, so the mobile rail
  // can never enable an action the desktop rail would refuse.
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
  // Whether the new-chat welcome copy is on screen. The composer is not part
  // of it: it stays in the bottom dock in every state.
  const showWelcomeSurface = showsWelcomeSurface && selectedModels.length > 0;
  const starterScrollButton = useRef<HTMLButtonElement>(null);
  const [starterScroll, setStarterScroll] = useState({ overflow: false, more: false });
  useEffect(() => {
    if (!showWelcomeSurface || !conversationDropSurface || !starterGallery) return;
    const surface = conversationDropSurface;
    const update = () => {
      const button = starterScrollButton.current;
      const hintHeight = button ? button.offsetHeight + Number.parseFloat(getComputedStyle(button).marginBottom) : 0;
      const next = {
        overflow: Boolean(surface.querySelector('[data-testid="chat-starter-card"]')) &&
          surface.scrollHeight > surface.clientHeight + hintHeight + 1,
        more: surface.scrollTop + surface.clientHeight < surface.scrollHeight - 1,
      };
      setStarterScroll(previous => previous.overflow === next.overflow && previous.more === next.more ? previous : next);
    };
    const observer = new ResizeObserver(update);
    observer.observe(surface);
    if (surface.firstElementChild) observer.observe(surface.firstElementChild);
    surface.addEventListener("scroll", update, { passive: true });
    const frame = requestAnimationFrame(update);
    return () => { cancelAnimationFrame(frame); observer.disconnect(); surface.removeEventListener("scroll", update); };
  }, [showWelcomeSurface, conversationDropSurface, starterGallery]);
  // UX-026. The single condition the tab strip and its panels both read, so a
  // tab can never be rendered without the panel its `aria-controls` names.
  const showModelTabs = !singleTranscript && !showsWelcomeSurface && selectedModels.length > 1;
  const isCompactBottomDock = useCompactBottomDock();
  // SHORT-VIEWPORT-001: on iOS Safari and Android Chrome's default mode the
  // layout viewport keeps its full height while the keyboard is up, so a
  // `position: fixed` drawer anchored to `inset-y-0` runs underneath the
  // keyboard and takes its own footer with it. This is how many CSS px of the
  // drawer's bottom the user cannot see; 0 whenever there is nothing to
  // compensate for.
  const drawerKeyboardInset = useKeyboardInset();
  // Same number, used for the shell's own scroll region (see <main> below).
  const composerKeyboardInset = drawerKeyboardInset;
  // PROV-BANNER-001. What the user can really see, which is what the outage
  // banner's cap has to be a fraction of.
  const visibleViewportHeight = useVisibleViewportHeight();
  const headerRef = useRef<HTMLElement | null>(null);
  const bottomDockRef = useRef<HTMLDivElement | null>(null);
  // The shell rows the banner may never eat into: the header above it and the
  // bottom dock below it. The composer is inside the dock in every state, a
  // new chat included, so measuring the dock measures the composer too.
  const [reservedShellHeight, setReservedShellHeight] = useState(0);
  const [rootFontSizePx, setRootFontSizePx] = useState(16);

  useEffect(() => {
    if (typeof ResizeObserver === "undefined") return;
    const measured = [headerRef.current, bottomDockRef.current].filter(
      (element): element is HTMLElement => Boolean(element)
    );
    const measure = () => {
      const total = measured.reduce(
        (sum, element) => sum + element.getBoundingClientRect().height,
        0
      );
      // None of these rows is sized by the banner, so this measurement can
      // never chase its own result: the header and the dock are `shrink-0` and
      // the composer keeps its own height whatever the banner does.
      setReservedShellHeight((current) =>
        Math.abs(current - total) < 1 ? current : total
      );
      const rootFontSize =
        parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      setRootFontSizePx((current) =>
        current === rootFontSize ? current : rootFontSize
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    measured.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [showWelcomeSurface, visibleViewportHeight]);

  const providerBannerMaxHeight = useMemo(() => {
    // Not measured yet (SSR, first client render): the banner keeps its own
    // `dvh` fallback rather than being handed a number derived from nothing.
    if (!visibleViewportHeight) return null;
    const ceiling = visibleViewportHeight * PROVIDER_BANNER_MAX_VISIBLE_RATIO;
    const budget =
      visibleViewportHeight -
      reservedShellHeight -
      MIN_CONVERSATION_AREA_REM * rootFontSizePx;
    const floor = PROVIDER_BANNER_MIN_REM * rootFontSizePx;
    return Math.max(1, Math.round(Math.min(ceiling, Math.max(budget, floor))));
  }, [reservedShellHeight, rootFontSizePx, visibleViewportHeight]);
  const isAnyWorkingOrError = selectedModels.some((modelId) => {
    const status = modelStatuses[modelId];
    return status === "responding" || status === "loading" || status === "error";
  });
  // The status row used to render unconditionally, so a signed-in new chat --
  // no guest badge, no lock, no share, nothing responding -- still paid its
  // margin plus min-height (~30px) for an empty strip. One boolean decides
  // whether the row exists at all; hiding it with CSS would keep the same
  // reserved box and leave the badges in the accessibility tree.
  //
  // An empty Chat new chat leaves the guest badge out: the composer already
  // explains the guest trial beside Chat/Review, and at 320x568 the badge's
  // 44px row was what cut the first starter card off. The badge returns with
  // the first message, and Review keeps it on its welcome surface.
  const showGuestBadge = isGuestMode && !(showWelcomeSurface && currentProduct === "chat");
  const hasHeaderStatus =
    showGuestBadge ||
    isCurrentLocked ||
    isCurrentShared ||
    (isAnyWorkingOrError && selectedModels.length > 1);
  // A multi-model conversation renders the full model tab strip immediately
  // below this header -- every model named, the one on screen marked, each with
  // its own live status. Repeating "GPT-5.4 mini +2" plus an avatar stack one
  // row above that is the same information twice, and the duplicate cost a
  // whole header row on the state where vertical space is scarcest.
  //
  // So the header is one row in every state: the title, and a model picker
  // button beside it. With several models that button is a short "3 models"
  // (the tabs below identify which one is on screen); with a single model --
  // where there is no tab strip to fall back on -- it names the model itself.
  // Its accessible name carries the complete selection either way. One layout
  // for every state also means the header never changes height between the
  // hydration placeholder, a single-model chat and a restored comparison.
  const isMultiModelConversation = selectedModels.length > 1;
  // With a status row the badges carry their own padding and end the header;
  // without one the picker button does, and needs a real gap of its own before
  // the divider. Kept as one token instead of two ad-hoc values.
  const headerBottomPadding = hasHeaderStatus ? "pb-1.5" : "pb-2";

  return (
    // REAUDIT-P1-04. `overflow-hidden` on a `100dvh` box meant anything the
    // header, the provider outage banner, the model tabs, the composer and the
    // disclaimer needed beyond the viewport was simply cut off, with no way to
    // reach it.
    // Measured at 320x568 with an outage banner: at root 24px the composer's
    // textarea started at y=593 and its send at y=659 against a 568px viewport
    // (`elementFromPoint` returned null for both), and at root 32px the shell
    // wanted 1280px of content. The document could not scroll either -- the
    // shell's own `overflow: hidden` swallowed the overflow before it ever
    // reached `documentElement`.
    //
    // The height stays exactly `100dvh` -- that is what makes the flex box
    // distribute (and shrink) the rows the way it does today, so no
    // default-text-size layout moves by a pixel. What changes is that the
    // leftover is now *scrollable* instead of discarded: the shell itself
    // becomes the single vertical scroll owner, so a composer that no longer
    // fits is reached by one scroll rather than being unreachable. Horizontal
    // overflow keeps the old `hidden` behaviour, and the specs measure
    // per-element rects rather than the document's `scrollWidth`, so this
    // cannot quietly absorb a real sideways overflow.
    <main
      data-testid="mobile-chat-shell"
      data-review-appearance={review?.appearance ?? chatWorkspace?.appearance}
      data-studio-product={currentProduct}
      // Observable so a regression test can assert on the state machine itself
      // -- "unknown" must never be rendered as the welcome surface -- rather
      // than only on what happened to be painted when it looked.
      data-content-state={conversationContentState}
      inert={isGuestVerificationOpen || undefined}
      // `100dvh` tracks the browser's own chrome, never the on-screen
      // keyboard, so the bottom of this box sits underneath a raised keyboard
      // and the composer with it. Reserving the occluded height as padding
      // inside the shell's own scroll region means the composer can be
      // scrolled clear of the keyboard instead of being pinned under it -- the
      // same compensation the model sheet already makes (see ChatInput's
      // `keyboardInset`). Zero when there is no keyboard, so the plain layout
      // is untouched.
      style={
        composerKeyboardInset
          ? { paddingBottom: composerKeyboardInset }
          : undefined
      }
      className="flex h-[100dvh] w-full max-w-full flex-col overflow-y-auto overflow-x-hidden overscroll-contain bg-white text-[13px] text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100"
    >
      <ChatShortcutsHost onNewChat={onNewChat} />
      {/*
        UX-028. The mobile shell had no <h1> at all. The only one on the page
        lived in ChatSidebar, which on this shell renders inside the drawer --
        so heading navigation found nothing until the user opened a dialog, and
        then found the page's top-level heading inside it. Visually hidden
        because the header already shows the brand mark; this is the structure,
        not a second copy of it.
      */}
      <h1 className="sr-only">tomverse.</h1>
      <header
        ref={headerRef}
        data-testid="mobile-chat-header"
        data-has-status={hasHeaderStatus ? "true" : "false"}
        className={`@container/header min-w-0 shrink-0 overflow-hidden border-b border-zinc-200 bg-white px-3 pt-[calc(0.45rem+env(safe-area-inset-top))] dark:border-zinc-800 dark:bg-zinc-950 ${headerBottomPadding}`}
      >
        {/*
          MOBILE-HEADER-NARROW-01. At 300% page zoom a phone lays out at
          ~137px, leaving 113px inside the padding. The model button was the
          one item that refused to shrink (`shrink-0`), so flex took the room
          from the menu and new-chat buttons instead: 22px and 20px wide at
          137px, 29-32px at 195-206px, and new chat pushed past the edge this
          header clips at.

          Now the two fixed controls never shrink, and the model button is
          the one that does. It gives up its label first and stops at a 44px
          icon (`min-w-11`). Below a 9.75rem content box even three 2.75rem
          controls and their horizontal gaps (3 x 2.75rem + 3 x 0.5rem) no longer fit on one line,
          so only there may the row wrap when New Chat is present. Wrapped rows
          keep a compact 0.125rem vertical gap: all controls retain their full
          44px target while a single viewport-height drag can still reach Send
          at 300% page zoom. It is measured on the header's own
          width, so 320px and wider -- where all three fit at full size --
          lay out exactly as before.
        */}
        <div className={`flex items-center gap-x-2 gap-y-0.5 ${!isActiveConversationEmpty ? "@max-[9.75rem]/header:flex-wrap" : ""}`}>
        <button
          type="button"
          onClick={(event) => openDrawer(event.currentTarget)}
          data-testid="mobile-sidebar-open"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-zinc-200 bg-zinc-50 text-zinc-600 shadow-sm dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
          aria-label={t("chat.openChatMenu")}
        >
          <Menu className="h-5 w-5" />
        </button>
        <p
          data-testid="mobile-header-title"
          title={currentConversation?.title || undefined}
          className={currentConversation?.title
            ? "min-w-0 flex-1 truncate text-[13px] font-bold"
            : "min-w-max flex-1 @max-[14rem]/header:hidden"}
        >
          {currentConversation?.title ? displayConversationTitle(currentConversation.title) : <TomverseWordmark />}
        </p>
        {isModelSelectionReady ? (
          <button
            type="button"
            data-testid="mobile-header-model-summary"
            onClick={handleOpenModelPicker}
            aria-haspopup="dialog"
            aria-label={modelSummaryLabel}
            className="flex h-11 min-w-11 max-w-[52%] shrink items-center gap-1 rounded-xl border border-zinc-200 bg-zinc-50 px-2 text-[11px] font-bold text-zinc-700 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 active:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:active:bg-zinc-800"
          >
            {isAutoMode ? (
              <>
                <span
                  aria-hidden="true"
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-status-switch-on-500 text-white"
                >
                  <Sparkles className="h-3 w-3" />
                </span>
                <span
                  data-testid="mobile-header-auto-mode"
                  className="min-w-0 truncate"
                >
                  {lang === "ko" || lang === "en" ? summaryCopy.openPicker : t("chat.modelSelect")}
                </span>
              </>
            ) : isMultiModelConversation ? (
              <>
                {/*
                  Glyph-sized count drawn inside a 16px badge, already
                  aria-hidden, with the same number spelled out in the label
                  beside it and in the button's accessible name. A deliberate
                  exception to the 11px consumer-text floor (UI-007), marked so
                  the audit can see it rather than infer it.
                */}
                <span
                  aria-hidden="true"
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-600 text-[11px] font-bold text-white"
                >
                  {modelSummary.activeCount}
                </span>
                <span
                  data-testid="mobile-header-model-count"
                  className="min-w-0 truncate"
                >
                  {summaryCopy.compactLabel(modelSummary.activeCount)}
                </span>
              </>
            ) : (
              // With a single model there is no tab strip below to name it, so
              // the picker button carries the name itself.
              <>
                <ModelLogo model={modelSummary.primary?.model} size="xs" />
                <span
                  data-testid="mobile-header-primary-model"
                  className="min-w-0 truncate"
                >
                  {modelSummary.primary?.name || t("chat.modelSelect")}
                </span>
              </>
            )}
            <ChevronDown className="h-3 w-3 shrink-0 text-zinc-400 @max-[10.5rem]/header:hidden" aria-hidden="true" />
          </button>
        ) : (
          // Never paint "1 model" and correct it to "3" a frame later: until
          // the restored selection is known there is no honest number to show.
          // The placeholder is the same 44px row the real button is, so the
          // header never changes height on the way in either.
          <span
            data-testid="mobile-header-model-summary-skeleton"
            className="flex h-11 shrink-0 items-center"
            aria-hidden="true"
          >
            <span className="h-6 w-20 animate-pulse rounded-xl bg-zinc-200 dark:bg-zinc-800" />
          </span>
        )}
        {!isActiveConversationEmpty && (
          <button
            type="button"
            onClick={onNewChat}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm shadow-blue-950/20"
            aria-label={t("sidebar.newChat")}
          >
            <SquarePen className="h-5 w-5" />
          </button>
        )}
        </div>
        {hasHeaderStatus && (
        <div
          data-testid="mobile-header-status-row"
          className="mt-1.5 flex min-h-6 max-w-full gap-1.5 overflow-x-auto overscroll-x-contain"
        >
          {showGuestBadge && (
            <button
              type="button"
              onClick={() => setModeSheet("guest")}
              data-testid="mobile-guest-usage-badge"
              className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full bg-blue-500/10 px-2 text-[11px] font-semibold text-blue-600 dark:text-blue-300"
            >
              <Sparkles className="h-3 w-3" />
              {t("chat.guestCreditsUsed").replace("{used}", String(guestMessageCount)).replace("{limit}", String(maxGuestMessages))}
            </button>
          )}
          {isCurrentLocked && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-500/10 px-2 py-1 text-[11px] font-bold text-amber-600 dark:text-amber-300">
              <Lock className="h-3 w-3" />
              {t("sidebar.lockedBadge")}
            </span>
          )}
          {isCurrentShared && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-300">
              <Share2 className="h-3 w-3" />
              {t("sidebar.sharedBadge")}
            </span>
          )}
          {isAnyWorkingOrError && selectedModels.length > 1 && (
            <span
              className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-[11px] font-bold ${
                isAnyError
                  ? "bg-red-500/10 text-red-600 dark:text-red-300"
                  : "bg-blue-500/10 text-blue-600 dark:text-blue-300"
              }`}
              aria-live="polite"
            >
              {isAnyError
                ? `${errorCount}/${selectedModels.length} error`
                : `${respondingCount}/${selectedModels.length} responding`}
            </span>
          )}
        </div>
        )}
        {workspaceNotice}
        {continuationNotice}
      </header>

      {/*
        An image conversation replaces the whole chat surface below the top
        bar -- model tabs, panels, comparison rail and composer are chat-only
        (docs/policy/image-generation.md §1). The header and the drawer stay,
        so navigation is unchanged.
      */}
      {projectWorkspace ? (
        <div
          data-testid="mobile-project-workspace"
          className="flex min-h-0 w-full flex-1 flex-col overflow-hidden"
        >
          {projectWorkspace}
        </div>
      ) : imageWorkspace ? (
        <div
          data-testid="mobile-image-workspace"
          className="flex min-h-0 w-full flex-1 flex-col overflow-hidden"
        >
          {imageWorkspace}
        </div>
      ) : (
        <>
      {/*
        PROV-BANNER-001. `shrink-0`, so the banner's height is the one this
        shell measured and not whatever the flex algorithm has left over. Left
        shrinkable it was the only elastic row in the column once the welcome
        surface stopped shrinking, so a short viewport at 200% text squeezed the
        outage notice towards zero -- which is the "reduce the banner to an
        icon" outcome the composer contract forbids. It keeps its budgeted
        height and the shell scrolls instead.
      */}
      <div className="shrink-0">
        <ProviderStatusBanner
          selectedModels={selectedModels}
          compact
          onSwapModel={onSwapModel}
          canSelectModel={canSelectModel}
          maxHeight={providerBannerMaxHeight}
        />
      </div>


      {showModelTabs && (
        <div className="shrink-0 border-b border-zinc-200 bg-zinc-50 px-2 py-1.5 dark:border-zinc-800 dark:bg-zinc-900/60">
          <div className="flex min-w-0 gap-1.5" role="tablist" aria-label={t("chat.modelSelect")}>
            {selectedModels.map((modelId) => {
              const model = AVAILABLE_MODELS.find((item) => item.id === modelId);
              const isActive = resolvedActiveModelId === modelId;
              const isDisabled = disabledPanels.includes(modelId);
              const status = isDisabled ? "paused" : modelStatuses[modelId] || "idle";

              return (
                <div
                  key={modelId}
                  /*
                    UX-026. `role="tab"` used to sit here, on a non-focusable
                    wrapper holding *two* buttons. A tab is a single widget: the
                    role belonged on the control the user actually activates,
                    and putting it on the container meant `aria-selected` was
                    announced for something that could never be focused while
                    the button inside it announced nothing. The wrapper is now
                    what it looks like -- a rounded box around a tab and its
                    remove button, matching DesktopChatShell.
                  */
                  className={`relative flex h-11 min-w-0 flex-1 touch-manipulation items-center rounded-full border shadow-sm transition-colors ${
                    isActive
                      ? "border-blue-500 bg-blue-600 text-white"
                      : "border-zinc-200 bg-white text-zinc-600 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300"
                  } ${isDisabled ? "opacity-50" : ""}`}
                >
                  <button
                    type="button"
                    role="tab"
                    id={mobileModelTabId(modelId)}
                    aria-selected={isActive}
                    aria-controls={mobileModelTabPanelId(modelId)}
                    // Roving tab order: one stop for the whole strip, and the
                    // arrow keys move within it.
                    tabIndex={isActive ? 0 : -1}
                    onKeyDown={handleTabKeyDown}
                    data-testid="mobile-model-tab"
                    data-model-id={modelId}
                    onClick={() => setActiveModelId(modelId)}
                    aria-label={`${model?.name || modelId} ${status}`}
                    className="flex min-w-0 flex-1 shrink-0 items-center gap-1 self-stretch py-1 pl-2.5 pr-1 text-left text-[11px] font-semibold"
                  >
                    <ModelLogo model={model} size="xs" />
                    <span className="min-w-0 flex-1 truncate">{model?.name || modelId}</span>
                    {status === "responding" || status === "loading" ? (
                      <span className={`h-2 w-2 shrink-0 animate-pulse rounded-full ${isActive ? "bg-white" : "bg-blue-500"}`} />
                    ) : status === "error" ? (
                      <span className="h-2 w-2 shrink-0 rounded-full bg-red-500" />
                    ) : status === "cancelled" ? (
                      <span className={`h-2 w-2 shrink-0 rounded-full ${isActive ? "bg-white/70" : "bg-zinc-400"}`} />
                    ) : status === "paused" ? (
                      <span className="shrink-0 text-[11px] font-semibold">OFF</span>
                    ) : status === "idle" ? (
                      <Check className={`h-3 w-3 shrink-0 ${isActive ? "text-white" : "text-emerald-500"}`} />
                    ) : null}
                  </button>
                  <button
                    type="button"
                    data-testid="mobile-model-tab-remove"
                    aria-label={t("chat.removeModelFromComparison")}
                    onClick={(event) => {
                      event.stopPropagation();
                      handleTabRemoveClick(modelId);
                    }}
                    className={`relative mr-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors before:absolute before:-inset-1.5 before:content-[''] ${
                      isActive
                        ? "text-white/80 hover:bg-white/20"
                        : "text-zinc-400 hover:bg-zinc-200 dark:hover:bg-zinc-800"
                    }`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <section
        ref={setConversationDropSurface}
        data-testid="mobile-conversation-surface"
        data-surface={showWelcomeSurface ? "welcome" : "conversation"}
        // A conversation with answers in it is still `min-h-0 flex-1`. A
        // rem-based floor there looked like an improvement -- it stops the
        // answer canvas being squeezed -- but it moved the composer 51px down
        // at 320x568 and default text, where the section is the row that
        // absorbs the shell's last few pixels today. The composer is in the
        // bottom dock in that state, so its reachability is bought by the
        // shell's scroll owner, not by reserving space here.
        //
        // A new chat now follows the same rule, for the same reason. The
        // composer used to portal into the welcome screen inside this section,
        // which is what the REFLOW-P1-01 history below was about; it is in the
        // bottom dock in every state now (docs/ui-contracts/chat-starter-catalog.md
        // section 6), so this section holds only the greeting, the recent-chats
        // row and the starters. It takes what the header, banner and dock leave
        // and scrolls inside itself when that is not enough -- a scroller that
        // is *not* an ancestor of the composer, exactly like the answer list
        // in an ongoing conversation. The path to the composer still has one
        // scroll owner, the shell, and a banner that squeezes this section can
        // no longer take the composer with it.
        //
        // History, kept because it is the failure this layout must never
        // recreate. REFLOW-P1-01: while the composer lived in here,
        // `min-h-0 flex-1` let the section shrink to nothing. Measured at 390x844 / ko / 200%
        // text with a no-fallback outage banner and a 320px keyboard, where the
        // user can see 524px:
        //
        //   header    0..215   (215px)
        //   banner  231..471   (240px, capped at 379.8px = 45dvh of 844)
        //   section            (0px -- flexed away)
        //   dock    471..524   (the disclaimer, which is all that fit)
        //   composer 588..822, textarea 601..705, send 721..809
        //
        // Every composer control was below the 524px line, inside a welcome
        // overlay that was itself 0px tall with 586px of content in it.
        // `elementFromPoint` at the textarea's centre returned
        // `mobile-chat-shell`, and after scrolling the overlay -- the nearest
        // scroll owner -- it returned `provider-status-title`: the composer was
        // not painted anywhere the user could reach. The shell could not help
        // either; with the section at 0 it had nothing left to scroll.
        //
        // The fix then was to lay the welcome surface out in normal flow and
        // never let it shrink. That fix is no longer needed because its premise
        // -- a composer inside this section -- is gone.
        //
        // COMPOSER-REFLOW-01. `min-h-0` alone let the section reach 0 when the
        // header and the dock outgrew the screen on their own: 9px at Edge's
        // 200% page zoom (206x370) and 0px at 300% (137x247), where the
        // starters -- and in a conversation, the answers -- had no box to be
        // drawn in and no way to scroll to. It now keeps the floor the banner
        // budget already reserves for it (`MIN_CONVERSATION_AREA_REM`). A
        // `min-height` never adds height, so this changes nothing on a screen
        // with room to spare; on one without, the shell -- the composer's one
        // scroll owner -- scrolls past the section to the dock instead.
        //
        // The floor does not follow focus. Dropping it while the dock held
        // focus moved every dock control on the press that focused it, so on
        // a short screen the release landed somewhere else: the comparison
        // rail's disclosure stopped expanding, and a blur on the way to Send
        // would have moved Send the same way. A focused textarea is scrolled
        // into view by the browser instead.
        style={{ minHeight: `${MIN_CONVERSATION_AREA_REM}rem` }}
        className={`relative flex min-h-0 flex-1 flex-col bg-zinc-50 dark:bg-zinc-950 ${
          showWelcomeSurface ? "overflow-y-auto overscroll-contain scroll-pb-4 [scrollbar-gutter:stable]" : "overflow-hidden"
        }`}
        onTouchStart={(event) => {
          const touch = event.touches[0];
          touchStartXRef.current = touch.clientX;
          touchStartYRef.current = touch.clientY;
        }}
        onTouchEnd={(event) => {
          const startX = touchStartXRef.current;
          const startY = touchStartYRef.current;
          touchStartXRef.current = null;
          touchStartYRef.current = null;
          if (startX === null || startY === null) return;

          const touch = event.changedTouches[0];
          const deltaX = touch.clientX - startX;
          const deltaY = touch.clientY - startY;
          if (Math.abs(deltaX) < 72 || Math.abs(deltaY) > 48) return;
          switchModelByOffset(deltaX < 0 ? 1 : -1);
        }}
      >
        {showWelcomeSurface && (
          // Normal flow inside the section, never an absolute overlay
          // (REAUDIT-P1-04): the section is the one region that scrolls this
          // content, and the composer is not in it.
          <ChatWelcomeScreen product={currentProduct === "chat" ? "chat" : "review"}
            recentConversations={recentConversations}
            starterGallery={starterGallery}
            recentDisclosureRef={(node) => {
              recentDisclosureRef.current = node;
            }}
            onOpenRecentConversations={() => openDrawer(recentDisclosureRef.current)}
          />
        )}
        {selectedModels.length > 0 ? (
          panelModels.map((modelId, panelIndex) => {
            // The panels stay mounted while the welcome surface is up -- they
            // are what reports the conversation empty in the first place -- but
            // they render no transcript in that state (ChatApp's
            // `useCenteredWelcome` branch), so they are laid out only when they
            // have something to lay out.
            const isPanelVisible =
              (singleTranscript || resolvedActiveModelId === modelId) && !showWelcomeSurface;

            return (
              <div
                key={`${currentChatId || "new"}:panel:${panelIndex}`}
                // UX-026. The tabs named a panel that never declared itself one,
                // so `aria-controls` had nothing to resolve to and there was no
                // way to move from a tab to its content. Applied only while the
                // strip is on screen: with one model, or on the welcome
                // surface, there is no tablist and these would be orphans.
                {...(showModelTabs
                  ? {
                      role: "tabpanel",
                      id: mobileModelTabPanelId(modelId),
                      "aria-labelledby": mobileModelTabId(modelId),
                    }
                  : {})}
                className={`min-h-0 flex-1 flex-col overflow-hidden ${
                  isPanelVisible ? "flex" : "hidden"
                }`}
                style={isPanelVisible ? undefined : { contentVisibility: "hidden" }}
                aria-hidden={!isPanelVisible}
              >
                <ChatApp
                  voiceHistoryRevision={singleTranscript ? voiceHistoryRevision : undefined}
                  reviewProvider={review?.mode === "easy" ? AVAILABLE_MODELS.find(model => model.id === modelId)?.provider : undefined}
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
                  isPanelDisabled={!singleTranscript && disabledPanels.includes(modelId)}
                  isGuestMode={isGuestMode}
                  webSearchMode={webSearchMode}
                  onBeforeSend={onBeforeModelSend}
                  chatLocationIntentEnabled={chatLocationIntentEnabled}
                  conversationSelectionTicket={conversationSelectionTicket}
                  identityEpoch={identityEpoch}
                  onSavedQuestionNotSent={onSavedQuestionNotSent}
                  onDurableUndispatchedAccepted={onDurableUndispatchedAccepted}
                  onProviderDispatchStarted={onProviderDispatchStarted}
                  hideModelOnlyInput
                  useCenteredWelcome
                  onContentStateChange={handleContentStateChange}
                  onStatusChange={handleModelStatusChange}
                  onResponseComplete={onResponseComplete}
                  onTurnError={onTurnError}
                  onFollowupSent={onFollowupSent}
                  onContextBundleStale={onContextBundleStale}
                  onRequestCloseModel={(event) => singleTranscript
                    ? openChatModelPicker(event.currentTarget)
                    : onToggleModel(modelId)}
                  hasMultipleActiveModels={!singleTranscript && selectedModels.length > 1}
                  stopSignal={stopSignal}
                />
              </div>
            );
          })
        ) : (
          <div className="flex h-full flex-col items-center justify-center px-6 text-center text-zinc-500">
            <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-3xl bg-blue-500/10 text-blue-500">
              <Sparkles className="h-7 w-7" />
            </div>
            <p className="text-base font-bold text-zinc-800 dark:text-zinc-100">{t("chat.inactivePanel")}</p>
            <p className="mt-2 max-w-xs text-sm leading-6">{t("chat.chooseModel")}</p>
            <button
              type="button"
              onClick={onNewChat}
              className="mt-5 rounded-full bg-blue-600 px-4 py-2 text-sm font-bold text-white shadow-sm shadow-blue-950/20"
            >
              {t("sidebar.newChat")}
            </button>
          </div>
        )}
      </section>

      {/*
        Follow-up tools belong *after* the answers they act on: the rail used
        to render above the answer section, so a screen reader met "summarise
        these differences" before there were any differences to read. It now
        sits directly above the composer inside the same bottom dock, sharing
        the composer's alignment axis without becoming one of its controls.

        The dock is one measured box (PROV-BANNER-001) rather than four
        siblings, so the shell can subtract exactly what it costs from the
        outage banner's budget. It is a plain `shrink-0` column, so every row
        inside it keeps the width, order and flex behaviour it had as a direct
        child of the shell.
      */}
      <div
        ref={bottomDockRef}
        data-testid="mobile-bottom-dock"
        className="flex w-full shrink-0 flex-col pb-[env(safe-area-inset-bottom)]"
      >
      {showWelcomeSurface && starterGallery && starterScroll.overflow && <button
        ref={starterScrollButton}
        type="button"
        data-testid="starter-scroll-more"
        aria-disabled={!starterScroll.more}
        onClick={() => {
          if (starterScroll.more) conversationDropSurface?.scrollTo({ top: conversationDropSurface.scrollHeight,
            behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
        }}
        className="mx-3 mb-1 flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl text-sm font-medium text-zinc-700 hover:bg-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 aria-disabled:text-zinc-400 dark:text-zinc-200 dark:hover:bg-zinc-800 dark:aria-disabled:text-zinc-500"
      ><ChevronDown className="h-4 w-4" aria-hidden="true" />{t("chatStarter.scrollMore")}</button>}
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
      {!singleTranscript && <ComparisonActionRail
        layout="mobile"
        readiness={comparisonReadiness}
        aiReviewAccess={aiReviewAccess}
        isCompactViewport={isCompactBottomDock}
        isCompareSummaryLoading={isCompareSummaryLoading}
        isQuickSummaryCached={isQuickSummaryCached}
        availableCredits={availableCredits}
        onCompareSummary={onCompareSummary}
        onComparisonReview={onComparisonReview}
        onGuestSignInPrompt={onGuestSignInPrompt}
      />}

      {projectComposerBar}
      <div ref={setBottomInputSlot} />
      {composerPortalHost &&
        createPortal(
          <ChatInput
            workspaceAppearance={chatWorkspace?.appearance}
            review={review ? { ...review, ready: review.ready !== false && !isAnyModelResponding && !productSwitchDisabled } : undefined}
            currentProduct={currentProduct}
            showProductSwitcher={!isCompactBottomDock}
            showReviewModelRow={!isCompactBottomDock}
            productSwitchDisabled={productSwitchDisabled}
            onProductSwitch={onProductSwitch}
            singleModelSelection={singleTranscript}
            // See DesktopChatShell: the echoed question is not shown twice.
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
            isNewConversation={isActiveConversationEmpty}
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
            // One variant in every state: a new chat and an ongoing one share
            // the dock, so the first send must not restyle it.
            variant="bar"
            hideTopBorder={!singleTranscript && comparisonReadiness.isVisible}
            hideDisclaimer
            conversationDropSurface={conversationDropSurface}
          />,
          composerPortalHost
        )}

      <AiDisclaimerNotice testId="chat-ai-disclaimer-mobile" readable={currentProduct === "chat"} />
      <div ref={setBottomConsentSlot} data-testid="composer-consent-slot" className="shrink-0 empty:hidden" />
      </div>
      </>
      )}

      {isDrawerOpen && (
        <div
          ref={drawerDialogRef}
          className="fixed inset-0 z-[80] bg-black/50 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={t("sidebar.title")}
        >
          <button
            type="button"
            className="absolute inset-0 h-full w-full cursor-default"
            onClick={closeDrawer}
            aria-label={t("auth.cancel")}
          />
          <div
            ref={drawerPanelRef}
            data-testid="mobile-sidebar-drawer"
            // SHORT-VIEWPORT-001: the bottom inset is padding on the panel, not
            // on the footer inside it, so the sidebar's own scroll region ends
            // above the home indicator instead of scrolling its last control
            // underneath it.
            className="absolute inset-y-0 left-0 z-10 flex w-[min(24rem,92vw)] max-w-full flex-col bg-zinc-50 pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] shadow-2xl dark:bg-zinc-950"
            style={
              drawerKeyboardInset ? { bottom: drawerKeyboardInset } : undefined
            }
          >
            <div className="absolute right-[-0.45rem] top-1/2 h-12 w-1.5 -translate-y-1/2 rounded-full bg-white/70 shadow dark:bg-zinc-700/80" aria-hidden="true" />
            <ChatSidebar
              currentProduct={currentProduct}
              conversations={conversations}
              currentChatId={currentChatId}
              onNewChat={() => {
                setIsDrawerOpen(false);
                drawerReturnFocusRef.current = null;
                onNewChat();
              }}
              onSelectConversation={(id, skipLockCheck, surfaceHint) => {
                setIsDrawerOpen(false);
                drawerReturnFocusRef.current = null;
                onSelectConversation(id, skipLockCheck, surfaceHint);
              }}
              onRename={onRename}
              // These open a page-level confirmation dialog that renders outside
              // the drawer. The drawer must close first or the dialog is painted
              // underneath its overlay and the action looks like it did nothing.
              onDelete={(id) => {
                setIsDrawerOpen(false);
                onDelete(id);
              }}
              isGuestMode={isGuestMode}
              guestMessageCount={guestMessageCount}
              maxGuestMessages={maxGuestMessages}
              onLock={onLock}
              onUnlock={(id) => {
                setIsDrawerOpen(false);
                onUnlock(id);
              }}
              onShare={onShare}
              onRevokeShare={(id) => {
                setIsDrawerOpen(false);
                onRevokeShare(id);
              }}
              onDownload={onDownload}
              currentModelId={resolvedActiveModelId}
              attachmentCount={attachments.length}
              isMobileDrawer
              onOpenProjectWorkspace={
                onOpenProjectWorkspace
                  ? (route) => {
                      setIsDrawerOpen(false);
                      drawerReturnFocusRef.current = null;
                      onOpenProjectWorkspace(route);
                    }
                  : undefined
              }
              activeProjectWorkspaceId={activeProjectWorkspaceId}
              mobileProductSwitcher={currentProduct ? (
                <>
                  <ChatProductSwitcher
                    currentProduct={currentProduct}
                    disabled={productSwitchDisabled || isAnyModelResponding || durableDraftLocked}
                    onProductSwitch={onProductSwitch}
                  />
                  {review && <ReviewCommandBar review={review} conversationTitle={currentConversation?.title} locked={productSwitchDisabled || isAnyModelResponding || durableDraftLocked} />}
                  {chatWorkspace && <ChatCommandBar workspace={chatWorkspace} conversationTitle={currentConversation?.title} locked={productSwitchDisabled || isAnyModelResponding || durableDraftLocked} />}
                </>
              ) : undefined}
            />
            <button
              ref={drawerCloseButtonRef}
              type="button"
              onClick={closeDrawer}
              // Above the sidebar's own sticky header (z-30), which the button
              // deliberately floats over -- the header reserves pr-16 for it.
              //
              // The offset carries the top inset itself. Absolute positioning
              // resolves against the panel's border edge, so the panel's
              // `pt-[env(safe-area-inset-top)]` moves its content but not this
              // button, which otherwise settles under the notch.
              className="absolute right-3 top-[calc(0.75rem+env(safe-area-inset-top))] z-40 flex h-11 w-11 items-center justify-center rounded-xl bg-zinc-900/80 text-white"
              aria-label={t("auth.cancel")}
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>
      )}

      <ModeInfoSheet
        mode={modeSheet}
        onClose={() => setModeSheet(null)}
        guestMessageCount={guestMessageCount}
        guestResetsAt={guestResetsAt}
        maxGuestMessages={maxGuestMessages}
        activeModelCount={selectedModels.length}
      />

      {/*
        Portalled to <body>, so it is neither part of the composer's height
        calculation nor inside the message list -- and, while closed, consumes
        no layout at all.
      */}
      <GuestVerificationSheet />
    </main>
  );
}
