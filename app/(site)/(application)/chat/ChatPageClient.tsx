"use client";

import { estimateDeepResearchInputTokens } from "@/lib/deepResearchModel";
import { bindJourneyFirstSource, captureJourneyDraft, connectedDraftScope, invalidateJourneyDraft, observeJourneyWorkspace, type ConnectedJourney } from "@/lib/connectedJourneyAnalytics";
import { ReviewChatHandoffProvider, ReviewChatAction } from "@/components/chat/ReviewChatHandoff";
import { AvailableCreditsProvider } from "@/components/credits/UsageMeter";
import { autoRoutingCopy } from "@/lib/autoRoutingCopy";
import { ReviewAnalysisActions } from "@/components/chat/ReviewAnalysisActions";
import { ReviewChatDraftReceiver } from "@/components/chat/ReviewChatDraftReceiver";
import { REVIEW_CHAT_PARAM, type ReviewChatSource } from "@/lib/reviewToChat";

import { useResearchPreview } from "@/components/chat/useResearchPreview";

import { requestChatLocationIntent } from "@tomverse/api-client";
import { projectReferenceFields } from "@/lib/projectReferences";
import {
  CONVERSATION_PROJECT_CHANGED_EVENT,
  announceProjectChanged,
  withProjectAttribution,
  type ConversationProjectChangedDetail,
} from "@/lib/projectWorkspaceUi";
import { CONVERSATIONS_CHANGED_EVENT, type ConversationsChangedDetail } from "@/lib/conversationBulkActions";
import { conversationToolsCopy } from "@/locales/conversationTools";
import { parseProjectWorkspaceRoute, projectWorkspaceSearch, type ProjectWorkspaceRoute } from "@/lib/projectWorkspaceRoute";
import { ProjectChatScopeProvider, useProjectChatScopeState } from "@/components/projects/ProjectChatScope";
import { ProjectComposerBar } from "@/components/projects/ProjectComposerBar";
import { ProjectCreateScreen } from "@/components/projects/ProjectCreateScreen";
import { ProjectWorkspaceScreen } from "@/components/projects/ProjectWorkspaceScreen";
import { chatLocationSession, prepareFreshChatLocationIntent, type ChatPanelLocationIntent, type FreshChatLocationPreparation, type RouterLocationTurn } from "@/lib/chatLocationClient";
import { selectedMcpConnection } from "@/lib/mcpConnectorSelection";

import { ChatPwaControls } from "@/components/chat/ChatPwaControls";
import { TemporaryChatNotice } from "@/components/chat/TemporaryChatNotice";
import { useTemporaryChat } from "@/components/chat/useTemporaryChat";
import type { PendingSendEcho } from "@/components/chat/ChatMessageList";
import { GeneratedArtifactRevisionContext, useGeneratedArtifactRevision } from "@/components/chat/GeneratedArtifactRevisionContext";
import { ChatArtifactWorkspaceProvider } from "@/components/chat/ChatArtifactWorkspaceContext";

import { ReviewUnsupportedProviders } from "@/components/chat/ReviewStudioChrome";
import { useReviewWorkspace, useWorkspaceAppearance } from "@/components/chat/useReviewWorkspace";
import { askReviewRoute } from "@/lib/reviewRoutingClient";
import { reviewWorkspaceCopy } from "@/lib/reviewWorkspaceCopy";
import { reviewProviderPanels } from "@/lib/reviewProviderTranscript";
import { REVIEW_PROVIDER_PREFERENCES_UPDATED } from "@/lib/reviewProviderPreferencesCore";
import { flushSync } from "react-dom";
import React, {
  useState,
  useEffect,
  useEffectEvent,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from "react";
import { AlertCircle, ArrowRight, CheckCircle2, Info, Loader2, Sparkles, X } from "lucide-react";
import { useModalDialog } from "@/components/useModalDialog";
import { DesktopChatShell } from "@/components/chat/DesktopChatShell";
import { MobileChatShell } from "@/components/chat/MobileChatShell";
import { VoiceConversationControl } from "@/components/chat/VoiceConversationControl";
import type { VoiceAnswerReceipt } from "@/components/chat/voiceConversationClient";
import { TomverseWordmark } from "@/components/chat/TomverseWordmark";
import { prepareChatContextBundle, type ChatContextPreparationInput } from "@/lib/chatContextBundleClient";
import { prepareChatSendInputs } from "@/lib/chatSendPreparation";
import { boundedLatencyMs, createLatencyStages } from "@/lib/responseLatencyStages";
import type { ClientLatencyStages } from "@/lib/responseLatencyCore";
import { consumePendingChatProfile } from "@/lib/assistantProfileReturn";
import { useAccountMemorySettings } from "@/components/chat/useAccountMemorySettings";
import { discardResponseBody } from "@/lib/discardResponseBody";
import { chatAttachmentErrorCopyKey } from "@/lib/chatAttachmentErrorCopy";
import { saveResponseAsFile, saveVerifiedResponseAsFile } from "@/lib/browserDownload";
import { createSharedPendingRequest } from "@/lib/sharedPendingRequest";
import {
  ComparisonReviewDialog,
  QuoteBadge,
  VerifyItemButton,
  type GuestReviewSource,
} from "@/components/chat/ComparisonReviewDialog";
import type { AiReviewAccess } from "@/components/chat/ComparisonActionRail";
import {
  GUEST_MAX_ATTACHMENTS_PER_MESSAGE,
  GUEST_MAX_ATTACHMENT_BYTES,
  type ChatAttachmentCapabilities,
} from "@/lib/guestAttachmentPolicy";
import {
  CHAT_MAX_ATTACHMENTS_PER_MESSAGE,
  CHAT_MAX_ATTACHMENT_BYTES,
} from "@/lib/chatAttachmentLimits";
import { SourceGroundingBadge } from "@/components/chat/SourceGroundingBadge";
import { dispatchAppToast } from "@/lib/appToast";
import { toSourceGrounding } from "@/lib/sourceGrounding";
import { UpgradeCtaLink } from "@/components/billing/UpgradeCtaLink";
import { purchaseCtaCopy } from "@/components/billing/purchaseCopy";
import { normalizeCreditPackId } from "@/lib/purchaseIntent";
import { ModelFinder } from "@/components/onboarding/ModelFinder";
import { DeepResearchSetupSheet } from "@/components/chat/DeepResearchSetupSheet";
import {
  DEEP_RESEARCH_DEFAULT_DEPTH,
  DEEP_RESEARCH_MODEL_ID,
  deepResearchTopicKey,
  type DeepResearchAvailability,
  type DeepResearchSuggestionTurn,
} from "@/lib/deepResearchSuggestion";
import {
  anySelectedModelCanSearch,
  webSearchTopicKey,
  type WebSearchAvailability,
  type WebSearchSuggestionState,
  type WebSearchSuggestionTurn,
  type WebSearchTopicSignal,
} from "@/lib/webSearchRetrySuggestion";
import { resolveWebSearchSuggestionCopy } from "@/components/chat/webSearchSuggestionCopy";
import { deriveWebSearchComposerState } from "@/lib/webSearchComposerState";
import { WEB_SEARCH_COST_UNBOUNDED } from "@/lib/webSearchCostRefusalCode";
import { Conversation, type ChatAttachment } from "@/components/chat/types";
import {
  useConversationDrafts,
  type PreparedDraftSend,
} from "@/components/chat/useConversationDrafts";
import { appendQuoteToDraft, subscribeChatDraftText, subscribeChatQuote } from "@/lib/chatQuote";
import { readStudyMode, writeStudyMode } from "@/lib/chatStudyMode";
import {
  parseChatDraftMessageReceipt,
  parseChatMessageSaveResponse,
  parseMessageSaveMapping,
} from "@/components/chat/chatDurableRecoveryClient";
import { appendVoiceTranscript } from "@/lib/voiceTranscript";
import {
  bindPromptRefinerSuggestion,
  promptRefinerResponseSchema,
  resolvePromptRefinerDecision,
  validatePromptRefinerFixtureHandoff,
  type BoundPromptRefinerSuggestion,
  type PromptRefinerDraftScope,
  type PromptRefinerRequest,
  type PromptRefinerResolution,
  type PromptRefinerUiState,
} from "@/lib/promptRefinerSuggestion";
import {
  parsePromptRefinerProductAutoPrepare,
  parsePromptRefinerProductProposal,
  promptRefinerChatDecision,
  promptRefinerAuthoredPromptForSend,
  resolvePromptRefinerExplicitSend,
  type PromptRefinerProductProposal,
} from "@/components/chat/promptRefinerProductClient";
import {
  promptRefinerProductProposalRequestSchema,
  promptRefinerProductScopeRequestSchema,
  promptRefinerProductScopeResponseSchema,
  type PromptRefinerProductChatDecision,
  type PromptRefinerProductScope,
} from "@/lib/promptRefinerProductApiContract";
import { useModelCatalog } from "@/components/ModelCatalogProvider";
import { useSession } from "next-auth/react";
import { usePathname, useSearchParams, useRouter } from "next/navigation";
import {
  CONVERSATION_HANDOFF_PARAM,
  conversationHandoffHref,
  conversationSurface,
  conversationSurfaceHref,
  surfaceHasContinuationBridge,
  type ConversationSurface,
} from "@/lib/continuationRoutes";
import {
  CONTINUATION_SHARE_REFUSAL_CODE,
  continuationShareRefusal,
} from "@/lib/continuationSharingPolicy";
import { isDerivedContinuationTitle } from "@/lib/continuationDisplayTitle";
import {
  continuationRowTitle,
  displayTimeZoneHeaders,
  exportNamingHeaders,
  type ContinuationRowNaming,
} from "@/lib/continuationTitleContext";
import { continuationTitleCopy } from "@/components/chat/continuationTitleCopy";
import { ContinuationPassageCard } from "@/components/continuations/ContinuationPassageCard";
import { encodePassages, type Passage } from "@/lib/continuationPassages";
import { useContinuationSource } from "@/components/continuations/useContinuationSource";
import { useReviewContinuationDraftAccess, useReviewContinuationHandoff } from "@/components/continuations/useReviewContinuationHandoff";
import { reviewHandoffReferencesAvailable } from "@/lib/reviewContinuationHandoffClient";
import { reviewContinuationHandoffCopy } from "@/locales/reviewContinuationHandoff";
import { chatAnswerSurfaceCopy } from "@/locales/chatAnswerSurface";
import { useContinuationLauncher } from "@/components/imports/useContinuationLauncher";
import {
  REVIEW_FILE_HANDOFF_PARAM,
  beginReviewFileHandoff,
  clearReviewFileHandoffs,
  reviewPrefillHref,
  takeReviewFileHandoff,
} from "@/lib/chatReviewHandoff";
import {
  clearContinuationFocus,
  continuationFocusSnapshot,
  noteContinuationFocusConversation,
  serverContinuationFocusSnapshot,
  subscribeContinuationFocus,
} from "@/lib/continuationFocusHandoff";
import { continuationTimelineMessages } from "@/lib/continuationTimelineMessages";
import { CHAT_WORKSPACE_PATH, REVIEW_WORKSPACE_PATH } from "@/lib/productSurfaceRoutes";
import { guestAutoClientExecutionState } from "@/lib/guestAutoClientExecution";
import { chatRuntimeKey, getChatRuntimeSnapshot, isChatRuntimeStreaming } from "@/lib/chatStreamRuntime";
import { CHAT_INITIAL_SELECTION_MODE_HEADER, chatCreateRefusalCopyKey, chatDraftMatchesSubmission, chatPreparedSendIsCurrent, newWorkspaceDraftModels } from "@/lib/chatWorkspaceEntry";
import { ImageGenerationWorkspace } from "@/components/images/ImageGenerationWorkspace";
import { IMAGE_GROUP_MAX_MODELS_BOUNDS } from "@/lib/imageGroupLimits";
import { planAllowsImageGeneration } from "@/lib/imageGenerationAccess";
import { askChatImageTurn } from "@/lib/chatImageIntentClient";
import { IMAGE_EDIT_SOURCE_MEDIA_TYPES } from "@/lib/imageGenerationPricing";
import type { ChatImageTurnRequest } from "@/lib/chatImageTurnCore";
import type { ComposerImageMode } from "@/components/chat/ChatInput";
import {
  reviewImageDraftModelId,
  reviewImageProviders,
  reviewImageModelSelection,
  reviewImageTurnPlan,
  type ReviewImageTurns,
} from "@/lib/reviewImageTurn";
import { useImageModelCatalog } from "@/components/images/ImageModelCatalogProvider";
import { imageModelOwner } from "@/lib/imageModelRegistry";
import type { ImagePreset } from "@/lib/imageGenerationPricing";
import { ChatStarterGallery } from "@/components/chat/ChatStarterGallery";
import {
  chatStarterCatalogFor,
  type ChatStarterEntry,
  type StarterCapability,
} from "@/lib/chatStarterCatalog";
import {
  CHAT_STARTER_MAX_VISIBLE,
  selectVisibleStarterCards,
  STARTER_ORDER_COOKIE,
  type StarterLockReason,
} from "@/lib/chatStarterAvailability";
import {
  applyStarterSeed,
  EMPTY_STARTER_SEED_MEMORIES,
  type StarterSeedMemories,
} from "@/lib/chatStarterSeed";
import {
  useLanguage,
  type Language,
} from "@/components/LanguageProvider";
import type {
  ChatAssistantProfile,
  ChatAssistantProfileOption,
} from "@/lib/conversationProfileBinding";
import {
  APP_DEFAULTS,
  createDefaultLineupEligibilityCheck,
  createGuestEligibilityCheck,
  createReplacementResolver,
  GUEST_BRAND_TRIO_MODEL_IDS,
  isWebSearchEnabled,
  normalizeWebSearchMode,
  resolveGuestDefaultSelectedModels,
  type WebSearchMode,
  type WebSearchToggleMode,
} from "@/lib/appDefaults";
import {
  DEFAULT_CONVERSATION_MEMORY_MODE,
  isConversationMemoryMode,
  type ConversationMemoryMode,
} from "@/lib/conversationMemoryMode";
import type { WebSearchExecution } from "@/lib/webSearchExecutionNormalizer";
import {
  createGuestSelectionClamp,
  GUEST_ACTIVE_CHAT_STORAGE_KEY,
  guestWorkspaceStorageKeys,
  newGuestConversationId,
  readGuestInitialModelEnvironment,
  resolveGuestInitialWebSearchMode,
  resolveGuestInitialSelectedModels,
} from "@/lib/guestChatInitialModels";
import {
  canUseModelWithPlan,
  getModel as getStaticModel,
  getModelUsageProfile,
  getWeightedUsageCredits,
  resolveSelectableModelId,
  type AiModel,
} from "@/lib/models";
import { resolveDeepResearchSuggestionCopy } from "@/components/chat/deepResearchSuggestionCopy";
import { estimateRequestCredits } from "@/lib/webSearchCredits";
import {
  USER_SETTINGS_UPDATED_EVENT,
  type UserSettingsUpdatedDetail,
} from "@/lib/userSettingsEvents";
import {
  APP_TOAST_EVENT,
  type AppToastEventDetail,
  type AppToastTone,
} from "@/lib/appToast";
import {
  notifyUserUsageChanged,
  useUserUsage,
} from "@/components/chat/useUserUsage";
import { getChatCreditAllocation } from "@/lib/chatCreditAllocation";
import {
  createModelSettingsSyncQueue,
  type ModelSettingsSnapshot,
} from "@/lib/modelSettingsSyncQueue";
import {
  trackProductEvent,
  trackProductEventOnce,
} from "@/lib/productAnalyticsClient";

const TRACKED_SEARCH_PROVIDERS = [
  "openai",
  "anthropic",
  "google",
  "perplexity",
] as const;
type TrackedSearchProvider = (typeof TRACKED_SEARCH_PROVIDERS)[number];
const isTrackedSearchProvider = (
  value: string
): value is TrackedSearchProvider =>
  (TRACKED_SEARCH_PROVIDERS as readonly string[]).includes(value);
import {
  isThemePreference,
  storeAndApplyThemePreference,
} from "@/lib/theme";
import { detectBrowserTimeZone } from "@/lib/userTimeZone";
import {
  formatChatCostSafetyDetails,
  isChatCostSafetyCode,
} from "@/lib/chatCostSafetyCore";
import { retryAfterSecondsFromResponse } from "@/lib/chatRateLimitCore";
import {
  buildGuestImportPayload,
  consumePendingGuestImportIntent,
  GUEST_IMPORT_SEEN_KEY,
  importGuestConversation,
  isGuestConversationEmpty,
  listImportableGuestConversations,
  removeGuestConversationStorage,
  writePendingGuestImportIntent,
  type GuestConversationSummary,
} from "@/lib/guestImport";
import {
  conversationIdBelongsToIdentity,
  describeIdentityTransition,
  identityNamespaceKey,
  isGuestConversationId,
  resolveIdentityNamespace,
  selectionAfterIdentityTransition,
  type IdentityNamespace,
} from "@/lib/chatIdentityNamespace";
import {
  chatRuntimeIdentityKey,
  releaseChatRuntimeForOtherIdentities,
} from "@/lib/chatStreamRuntime";
import { GuestImportModal } from "@/components/chat/GuestImportModal";
import { GUEST_IMPORT_MODAL_OPEN_EVENT } from "@/lib/guestImportModalEvents";
import { useGuestVerification } from "@/components/chat/GuestVerificationProvider";
import { WebSearchBackendReadinessProvider } from "@/components/chat/WebSearchBackendReadinessProvider";
import {
  NO_WEB_SEARCH_BACKENDS,
  type WebSearchBackendReadiness,
} from "@/lib/webSearchBackends";
import {
  SAVED_QUESTION_NOT_SENT_CHANGE_EVENT,
  addSavedQuestionNotSentKey,
  addSavedQuestionNotSentKeys,
  bindSavedQuestionNotSentOwner,
  clearSavedQuestionNotSentKeys,
  consumeSavedQuestionNotSentPrefix,
  removeSavedQuestionNotSentKey,
  setBoundedMapEntry,
} from "@/lib/chatSavedQuestionDisposition";
import {
  activeChatIdentityIs,
  adoptActiveChatIdentity,
  chatIdentityCallbackIsCurrent,
} from "@/lib/chatIdentityEpoch";

// Persists which conversation is open in *this tab* so an F5 / crash
// recovery restores it instead of falling back to the welcome screen --
// while a brand-new tab (no sessionStorage) still lands on welcome as
// intended. Deliberately sessionStorage, not localStorage: closing the
// browser and coming back should still default to welcome.
// Defined in lib/guestChatInitialModels so the first-render guest model
// decision reads the same key this file writes.
let conversationSelectionTicketSequence = 0;
const allocateConversationSelectionTicket = (): number => {
  conversationSelectionTicketSequence += 1;
  return conversationSelectionTicketSequence;
};
let conversationNavigationAttemptSequence = 0;
const allocateConversationNavigationAttempt = (): number => {
  conversationNavigationAttemptSequence += 1;
  return conversationNavigationAttemptSequence;
};
/**
 * Where the draft and message-receipt recovery notices float: under the
 * header, never at the bottom of the screen.
 *
 * They used to sit at `bottom-4`, which is where the composer's dock is. That
 * covered the composer's action row -- the microphone and send included --
 * whenever a conversation had answers, and since the composer stays in the
 * dock on a new chat too (docs/ui-contracts/chat-starter-catalog.md section 6)
 * it would have covered it on every screen. The mobile composer contract
 * forbids anything floating over the composer; a notice that needs a decision
 * can cover conversation text for a moment instead. The height cap keeps a
 * 200% text notice from running off the screen.
 */
const RECOVERY_NOTICE_PLACEMENT =
  "fixed inset-x-3 top-[calc(4.5rem+env(safe-area-inset-top))] max-h-[calc(100dvh-6rem)] overflow-y-auto";

// Private Mode has been removed as a product concept. This key is kept only
// so a one-time effect below can clear it out of any browser that still has
// it set from before the removal -- it must never be read to restore state.
const PRIVATE_MODE_STORAGE_KEY = "tomverse_private_mode_active";

const normalizeStringArray = (value: unknown, fallback: string[]) => {
  let parsed = value;
  for (let i = 0; i < 2 && typeof parsed === "string"; i++) {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      return fallback;
    }
  }
  return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : fallback;
};

const uniqueStrings = (values: string[]) => Array.from(new Set(values));

/**
 * Ordered comparison, not set comparison: the model list is also the panel
 * order, so two lists with the same members in a different order are two
 * different screens and re-rendering for that is correct.
 */
const sameStringList = (a: string[], b: string[]) =>
  a.length === b.length && a.every((value, index) => value === b[index]);

const CHAT_MESSAGE_SAVE_TIMEOUT_MS = 30_000;
const CHAT_MESSAGE_RECEIPT_TIMEOUT_MS = 20_000;

declare global {
  interface Window {
    /** Loopback E2E-only deadline seam; deployed hosts use the constants. */
    __tomverseChatMessageDeadlineMs?: number;
  }
}

const chatMessageDeadlineMs = (productionMs: number) =>
  window.location.hostname === "127.0.0.1" &&
  Number.isFinite(window.__tomverseChatMessageDeadlineMs) &&
  (window.__tomverseChatMessageDeadlineMs ?? 0) >= 10
    ? window.__tomverseChatMessageDeadlineMs!
    : productionMs;

const fetchJsonWithTimeout = async (
  input: RequestInfo | URL,
  init: RequestInit,
  timeoutMs: number
) => {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(input, { ...init, signal: controller.signal });
    try {
      return {
        response,
        body: await response.json() as unknown,
        bodyValid: true as const,
      };
    } catch (error) {
      // Invalid/empty JSON is a completed but unusable response. A body that
      // stalls until the shared deadline remains a transport ambiguity.
      if (controller.signal.aborted || !(error instanceof SyntaxError)) throw error;
      return { response, body: null, bodyValid: false as const };
    }
  } finally {
    window.clearTimeout(timeout);
  }
};

/**
 * PATCHes one conversation's model settings and reports the server's
 * normalized answer back as the confirmed state. Module-level because it
 * closes over nothing from the component -- which is also what lets the
 * identity-transition effect replace the whole queue without re-wiring it.
 */
const createConversationModelSettingsSyncQueue = () =>
  createModelSettingsSyncQueue({
    debounceMs: 250,
    persist: async (conversationId, snapshot) => {
      const response = await fetch(`/api/conversations/${conversationId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          selectedModels: snapshot.models,
          disabledPanels: snapshot.disabled,
        }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        return {
          ok: false,
          retryable: response.status >= 500 || response.status === 429,
          traceId:
            typeof body?.traceId === "string"
              ? body.traceId
              : response.headers.get("X-Request-ID") || undefined,
        };
      }
      const data = await response.json().catch(() => null);
      // The server's normalized answer is the confirmed state -- what it
      // actually stored, not what was sent.
      return {
        ok: true,
        confirmed: {
          models: normalizeStringArray(data?.selectedModels, snapshot.models),
          disabled: normalizeStringArray(
            data?.disabledPanels,
            snapshot.disabled
          ),
        },
      };
    },
  });
const isLanguage = (value: unknown): value is Language =>
  value === "en" ||
  value === "ko" ||
  value === "zh" ||
  value === "zh-Hant" ||
  value === "fr" ||
  value === "de" ||
  value === "es" ||
  value === "pt";

const guestTrialCopy: Record<
  Language,
  { title: string; body: string; action: string; cancel: string }
> = {
  en: {
    title: "Want more model choices and saved work?",
    body: "Create a free account to access a broader model catalogue, save conversations, and unlock signed-in features.",
    action: "Create a free account",
    cancel: "Continue as guest",
  },
  ko: {
    title: "더 다양한 모델과 저장 기능이 필요하신가요?",
    body: "무료 계정을 만들면 더 넓은 모델 카탈로그, 대화 저장 및 로그인 전용 기능을 사용할 수 있습니다.",
    action: "무료 계정 만들기",
    cancel: "게스트로 계속하기",
  },
  zh: {
    title: "想要更多模型选择和保存功能吗？",
    body: "创建免费账户即可解锁更广泛的模型库、保存对话记录，并使用登录专属功能。",
    action: "创建免费账户",
    cancel: "以访客身份继续",
  },
  "zh-Hant": {
    title: "想要更多模型選擇和儲存功能嗎？",
    body: "建立免費帳戶即可解鎖更廣泛的模型庫、儲存對話紀錄，並使用登入專屬功能。",
    action: "建立免費帳戶",
    cancel: "以訪客身分繼續",
  },
  fr: {
    title: "Envie de plus de modèles et de sauvegarder votre travail ?",
    body: "Créez un compte gratuit pour accéder à un catalogue de modèles plus large, sauvegarder vos conversations et débloquer les fonctionnalités réservées aux comptes connectés.",
    action: "Créer un compte gratuit",
    cancel: "Continuer en tant qu’invité",
  },
  de: {
    title: "Mehr Modellauswahl und gespeicherte Arbeit gewünscht?",
    body: "Erstellen Sie ein kostenloses Konto, um auf einen breiteren Modellkatalog zuzugreifen, Unterhaltungen zu speichern und Funktionen für angemeldete Nutzer freizuschalten.",
    action: "Kostenloses Konto erstellen",
    cancel: "Als Gast fortfahren",
  },
  es: {
    title: "¿Quieres más opciones de modelos y guardar tu trabajo?",
    body: "Crea una cuenta gratuita para acceder a un catálogo de modelos más amplio, guardar conversaciones y desbloquear funciones exclusivas para usuarios con sesión iniciada.",
    action: "Crear una cuenta gratuita",
    cancel: "Continuar como invitado",
  },
  pt: {
    title: "Quer mais opções de modelos e salvar seu trabalho?",
    body: "Crie uma conta grátis para acessar um catálogo de modelos mais amplo, salvar conversas e desbloquear recursos exclusivos para quem está conectado.",
    action: "Criar uma conta grátis",
    cancel: "Continuar como convidado",
  },
};

const cloneAttachmentPreviews = async (
  items: ChatAttachment[]
): Promise<ChatAttachment[]> =>
  Promise.all(
    items.map(async (attachment) => {
      if (!attachment.data) return attachment;
      if (attachment.data.startsWith("data:")) return { ...attachment };

      try {
        const blob = await fetch(attachment.data).then((response) =>
          response.blob()
        );
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () =>
            typeof reader.result === "string"
              ? resolve(reader.result)
              : reject(new Error("Attachment preview is not readable."));
          reader.onerror = () =>
            reject(reader.error || new Error("Attachment preview failed."));
          reader.readAsDataURL(blob);
        });
        return { ...attachment, data: dataUrl };
      } catch {
        return attachment;
      }
    })
  );

type AppToast = {
  id: string;
  message: string;
  tone: AppToastTone;
  action?: { label: string; onClick: () => void };
};

type BillingSuccessState = {
  plan: string | null;
  interval: "monthly" | "annual";
  accessType: "subscription" | "founding_tester_pass";
};

const normalizeBillingPlanLabel = (value: string | null) => {
  const normalized = (value || "").trim().toLowerCase();
  if (normalized === "max") return "Max";
  if (normalized === "pro") return "Pro";
  if (normalized === "free") return "Free";
  return null;
};

function ConfirmDialog({
  title,
  description,
  detail,
  confirmLabel,
  cancelLabel,
  danger = false,
  onCancel,
  onConfirm,
}: {
  title: string;
  description: string;
  detail?: string;
  confirmLabel: string;
  cancelLabel: string;
  danger?: boolean;
  onCancel: () => void;
  onConfirm: () => void | Promise<void>;
}) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cancelButtonRef = useRef<HTMLButtonElement | null>(null);
  // UX-010. This is the confirmation for every destructive action in the
  // workspace -- delete conversation, close panel, revoke share. It rendered
  // with aria-modal and no focus management at all, so Escape did nothing,
  // focus stayed on the row behind the overlay, and Tab walked the page under
  // it. Cancel takes initial focus: the safe option should be the default for a
  // keyboard user who is about to confirm a deletion.
  useModalDialog({
    open: true,
    onClose: onCancel,
    dialogRef,
    panelRef: dialogRef,
    initialFocusRef: cancelButtonRef,
  });

  return (
    <div className="fixed inset-0 z-[130] flex items-center justify-center bg-black/60 p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="w-full max-w-sm rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900"
      >
        <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-100">{title}</h2>
        {detail && (
          <p className="mt-2 rounded-xl bg-zinc-100 px-3 py-2 text-sm font-semibold text-zinc-700 dark:bg-zinc-950 dark:text-zinc-200">
            {detail}
          </p>
        )}
        <p className="mt-3 whitespace-pre-line text-sm leading-6 text-zinc-500 dark:text-zinc-400">
          {description}
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            ref={cancelButtonRef}
            type="button"
            onClick={onCancel}
            className="rounded-lg px-4 py-2 text-sm font-semibold text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={() => void onConfirm()}
            className={`rounded-lg px-4 py-2 text-sm font-semibold text-white ${
              danger ? "bg-red-600 hover:bg-red-500" : "bg-blue-600 hover:bg-blue-500"
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

function ChatShellSkeleton({ label }: { label: string }) {
  return (
    <main
      data-testid="chat-shell-skeleton"
      aria-busy="true"
      aria-label={label}
      className="flex h-screen overflow-hidden bg-white text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100"
    >
      <aside className="hidden w-80 shrink-0 flex-col border-r border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950 md:flex">
        <div className="flex items-center gap-3">
          <div className="h-12 w-12 rounded-2xl bg-gradient-to-br from-cyan-400 via-blue-500 to-purple-500" />
          <div>
            <div><TomverseWordmark /></div>
            <div className="mt-1 h-2 w-20 animate-pulse rounded-full bg-zinc-200 dark:bg-zinc-800" />
          </div>
        </div>
        <div className="mt-6 h-12 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-900" />
        <div className="mt-3 h-12 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-900" />
        <div className="mt-7 h-11 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-900" />
        <div className="mt-4 flex-1 animate-pulse rounded-2xl bg-zinc-50 dark:bg-zinc-900/60" />
        <div className="mt-4 h-24 animate-pulse rounded-2xl bg-zinc-100 dark:bg-zinc-900" />
      </aside>
      <section className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 shrink-0 items-center gap-3 border-b border-zinc-200 px-4 dark:border-zinc-800 md:hidden">
          <div className="h-9 w-9 animate-pulse rounded-xl bg-zinc-200 dark:bg-zinc-800" />
          <TomverseWordmark />
        </header>
        <div className="flex min-h-0 flex-1 flex-col p-3 sm:p-4">
          <div className="h-11 w-56 max-w-[70vw] animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-900" />
          <div className="mt-4 min-h-0 flex-1 animate-pulse rounded-2xl border border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/50" />
          <div className="mt-4 h-28 animate-pulse rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900" />
        </div>
        <span className="sr-only">{label}</span>
      </section>
    </main>
  );
}

/**
 * What a global send may be told beyond the composer's own contents.
 *
 * `overrideText` is what lets a send carry a question this page already holds
 * instead of the draft. It exists so the Deep Research expansion under a
 * finished answer runs the send path every other question runs, rather than
 * a parallel one that would have to re-derive preflight, admission, context
 * and persistence for itself.
 */
type GlobalSubmitOptions = {
  reasoningEffort?: import("@/lib/reasoningEffort").ExplicitReasoningEffort;
  researchDurable?: boolean;
  researchMode?: "preview";
  submittedAtMonotonicMs?: number;
  /** The image-intent call already answered for this exact draft. */
  imageIntentChecked?: boolean;
  /** Answer this send with an image in the conversation (lib/chatImageTurn.ts). */
  imageTurn?: ChatImageTurnRequest;
  /** The image-intent answer still on its way: read just before the preflight. */
  imageTurnDecision?: Promise<ChatImageTurnRequest | undefined>;
  imageTurnsByModel?: ReviewImageTurns;
  reviewRouteChecked?: boolean;
  deepResearchDepth?: "quick" | "standard" | "deep";
  overrideText?: string;
  /**
   * Web search for this send only, leaving the conversation's own switch
   * exactly where the user left it.
   *
   * The web-search offer under a finished answer uses it: answering "yes,
   * check this one" is consent for one question, not a standing instruction to
   * search everything after it, and `Conversation.webSearchMode` is a stored
   * setting the user owns. It rides the request instead -- through the
   * preflight so the surcharge is priced, and through the payload so the
   * dispatch attaches the tool.
   */
  webSearchOverride?: WebSearchToggleMode;
  /**
   * Authority carried only by the recursive first-send handoff after a blank
   * Chat has been created and its Auto mode has been read back and committed.
   *
   * That row has no transcript to hydrate yet. Treating it as an ordinary
   * stored conversation would start the runtime GET and then drop the user's
   * one send while the empty snapshot is still loading. The id and selection
   * ticket keep this exemption bound to that exact preparation; normal stored
   * conversations still wait for their runtime before sending.
   */
  preparedBlankChat?: {
    conversationId: string;
    selectionTicket: number;
    draft: {
      text: string;
      attachments: ChatAttachment[];
    };
    preparedDraftSend?: PreparedDraftSend;
    draftSettlement?: { settled: boolean };
    freshLocation?: FreshChatLocationPreparation;
  };
  /**
   * The models this one send is for, when that is not the whole selection.
   *
   * The expansion offered under a finished answer is the case this exists for:
   * the user already has the ordinary answers and asked for a deeper pass, so
   * sending their question to the other panels again would re-run work they
   * have, and bill for it -- the card quotes Deep Research's price, not that
   * plus everyone else's. `promptPayload.modelIds` already contracts that a
   * panel outside the list "was not part of this send and must not answer it".
   *
   * The composer's setup sheet does NOT pass this. There the user typed a new
   * question, so every selected model answering it is the point.
   */
  overrideModelIds?: readonly string[];
};

type BlankChatAutoSendAuthority = {
  identityKey: string;
  identityEpoch: number;
  selectionTicket: number;
  modelIds: string[];
  disabledIds: string[];
  webSearchMode: WebSearchMode;
  profileId: string | null;
  preparedDraftSend: PreparedDraftSend;
  draftSettlement: { settled: boolean };
  freshLocation?: FreshChatLocationPreparation;
};

export function ChatPageClient({
  // Resolved on the server (see page.tsx) rather than fetched after mount, so
  // this component's very first render already knows the guest default.
  guestDefaultModelId,
  guestBrandTrioModelIds = GUEST_BRAND_TRIO_MODEL_IDS,
  imageGenerationEnabled = false,
  generatedArtifactRevisionEnabled = false,
  chatImageIntentEnabled = false,
  chatLocationIntentEnabled = true,
  chatArtifactWorkspaceEnabled = false,
  chatCodeRunEnabled = false,
  chatParallelPreparationEnabled = false,
  chatRouterLocationFusion = false,
  existingChatRouterLocationFusion = false,
  chatFreshLocationPreparationEnabled = false,
  chatImageEditEnabled = false,
  reviewEasyAvailable = false,
  voiceInputEnabled = false,
  voiceConversationEnabled = false,
  voiceConversationMaxSeconds = 300,
  promptRefinerMode = "off",
  promptRefinerProductRelease = { explicitEnabled: false, autoEnabled: false },
  imageGroupMaxModels: imageGroupMaxModelsProp = IMAGE_GROUP_MAX_MODELS_BOUNDS.fallback,
  webSearchBackendReadiness = NO_WEB_SEARCH_BACKENDS,
  chatStarterEnabled = false,
  chatStarterKnownFlagKeys = [],
  chatStarterEnabledFlagKeys = [],
  chatStarterCapabilities = [],
  chatStarterOrderSeed = null,
  initialConversationId = null,
  mountedSurface: routeSurface = "workspace",
  continuationProduct,
}: {
  guestDefaultModelId: string;
  /**
   * The effective default lineup (lib/appSettings PublicAppSettings), resolved
   * on the server like the lead so the first render and the server agree.
   */
  guestBrandTrioModelIds?: readonly string[];
  /** The image generation opt-in flag, resolved server-side in page.tsx. */
  imageGenerationEnabled?: boolean;
  generatedArtifactRevisionEnabled?: boolean;
  /** TOMVERSE_CHAT_ARTIFACT_WORKSPACE_ENABLED, resolved server-side: Preview on code blocks, React previews, "change this screen". */
  chatArtifactWorkspaceEnabled?: boolean;
  /** TOMVERSE_CHAT_CODE_RUN_ENABLED, resolved server-side: the Run button on a Python code block (lib/chatCodeRun.ts). */
  chatCodeRunEnabled?: boolean;
  /**
   * Whether a chat send first asks the Auto router's model (POST
   * /api/chat/image-intent) and hands an image request to the image
   * workspace with the triaged model and preset. Resolved server-side; off
   * unless Admin Console › Routing names a router model and turns image
   * triage on.
   */
  chatImageIntentEnabled?: boolean;
  chatLocationIntentEnabled?: boolean;
  chatParallelPreparationEnabled?: boolean;
  chatRouterLocationFusion?: boolean;
  existingChatRouterLocationFusion?: boolean;
  chatFreshLocationPreparationEnabled?: boolean;
  /** A send with a photo may be an edit of it (IMAGE_EDIT_ENABLED). */
  chatImageEditEnabled?: boolean;
  reviewEasyAvailable?: boolean;
  /**
   * The voice input opt-in flag AND its kill switch AND the signed-in
   * requirement, already folded into one boolean on the server
   * (docs/policy/voice-input.md §3). Resolved there rather than here for the
   * reason `imageGroupMaxModels` is: a Client Component cannot read the
   * process environment, so a local copy would keep offering a microphone
   * after an operator pulled the kill switch.
   */
  voiceInputEnabled?: boolean;
  voiceConversationEnabled?: boolean;
  voiceConversationMaxSeconds?: number | null;
  /**
   * The server's final Prompt Refiner mode. The only active value today is a
   * deterministic, no-cost loopback fixture; there is no product adapter.
   * Keeping mode and adapter inseparable makes an offered-but-inert state
   * unrepresentable at this boundary.
   */
  promptRefinerMode?: "off" | "e2e_fixture";
  /** Exact-deployment product authorities resolved on the server. */
  promptRefinerProductRelease?: Readonly<{
    explicitEnabled: boolean;
    autoEnabled: boolean;
  }>;
  /**
   * How many models one image comparison may fan out to, read from the running
   * server in page.tsx. Passed rather than resolved here: `process.env` in a
   * Client Component is a build-time substitution, so a local copy would drift
   * from admission the moment a deployment changed the variable.
   */
  imageGroupMaxModels?: number;
  /**
   * Which application-managed search backends the running server can reach,
   * resolved in the shell for the same reason `imageGroupMaxModels` is: the
   * only client-visible alternative would be a public environment variable,
   * and a public variable saying whether an API key is set is a public
   * variable saying whether an API key is set.
   *
   * Defaulted to "none reachable" so a caller that has not been wired to it
   * offers no search rather than promising one -- the conservative direction,
   * and the same default the context itself carries.
   */
  webSearchBackendReadiness?: WebSearchBackendReadiness;
  /**
   * Whether this deployment offers the Chat starter catalogue at all: the
   * rollout flag AND its kill switch, folded on the server
   * (docs/ui-contracts/chat-starter-catalog.md section 5).
   *
   * Defaulted to `false` so a caller that has not been wired to it renders no
   * gallery rather than one built on a guess. `false` renders nothing at all,
   * never a disabled teaser.
   */
  chatStarterEnabled?: boolean;
  /**
   * Which of the catalogue's flag keys this deployment can answer, and which
   * of those are on.
   *
   * Two lists, because "off" and "nobody reads that flag" are different
   * answers and only the first is a rollout state. A key in neither is a
   * wiring gap, and its cards stay hidden instead of quietly reading as off.
   */
  chatStarterKnownFlagKeys?: readonly string[];
  chatStarterEnabledFlagKeys?: readonly string[];
  /**
   * Which starter capabilities resolved on this request, as ids.
   *
   * Resolved on the server (`resolveChatStarterCapabilities`) for the reason
   * `webSearchBackendReadiness` is: the client cannot answer it, and what
   * crosses is a list of ids, never a key, a backend name or a budget.
   */
  chatStarterCapabilities?: readonly StarterCapability[];
  /**
   * Chat's starter order for this browser session, chosen by the server
   * (`STARTER_ORDER_COOKIE`). Null keeps registry order.
   */
  chatStarterOrderSeed?: number | null;
  /**
   * The conversation this mount opens with, when the URL named one.
   *
   * `/continuations/[conversationId]` is the only caller today: a continuation
   * opens at its own path (docs/policy/external-conversation-continuation.md
   * §8.2), so the workspace arrives already knowing which row to show instead
   * of restoring whatever was last open in this tab.
   *
   * It does not bypass anything. The id goes through
   * `handleSelectConversation`, so ownership, the lock prompt and the surface
   * check all still apply; a conversation that is not this account's simply
   * does not appear in the list it is matched against.
   */
  initialConversationId?: string | null;
  /**
   * Which surface this mount *is*.
   *
   * Selecting a conversation whose own surface differs from this one has to
   * navigate rather than swap in place. Without it, opening an ordinary
   * conversation from the sidebar of `/continuations/[id]` would leave the URL
   * -- and the imported prelude beside it -- describing a different
   * conversation than the one on screen.
   */
  mountedSurface?: ConversationSurface;
  /**
   * The stored product of a continuation mount (its route reads the owned
   * row). Ignored on every other surface.
   */
  continuationProduct?: "chat" | "review";
}) {
  /*
    Two surfaces, kept apart on purpose.

    `routeSurface` is the URL this mount is at, and it is what navigation
    compares a row's server-owned surface against. `mountedSurface` is the
    workspace it renders: a continuation is the Chat or the Review product with
    an imported transcript above it, never a third workspace of its own. Before
    2026-10-25 the two were one value, and a continuation rendered neither
    product's workspace -- the legacy comparison screen.
  */
  const mountedSurface: ConversationSurface =
    routeSurface === "continuation"
      ? continuationProduct === "chat" ? "chat" : "workspace"
      : routeSurface;
  /*
    A continuation stays text-only (docs/policy/external-conversation-continuation.md §5.1): the server
    refuses an image turn on a bridged conversation after the question is
    saved, so no in-conversation image path may start here. The separate image
    draft, which carries no imported transcript, is unaffected.
  */
  const inConversationImagesAllowed = routeSurface !== "continuation";
  const {
    models: AVAILABLE_MODELS,
    getModel,
    isEnabledModelId,
  } = useModelCatalog();
  const imageCatalog = useImageModelCatalog();
  /*
    Image models picked in the catalogue's image tab. Chat answers the next
    send with one of them in this conversation; Review turns every answering
    panel into one. Empty means the conversation models answer (owner
    direction 2026-11-25: no separate image mode).
  */
  const [composerImageSelection, setComposerImageModelIds] = useState<string[] | "auto">([]);
  const composerImageAuto = composerImageSelection === "auto";
  const composerImageModelIds = composerImageSelection === "auto" ? [] : composerImageSelection;
  const router = useRouter();
  // Which URL this mount is actually at, so a selection that already has the
  // right one does not push it again (a repeated push of the current path is
  // a history entry that goes nowhere, and Back then appears broken).
  const pathname = usePathname();
  const reviewChatMarker = useSearchParams().get(REVIEW_CHAT_PARAM);
  const reviewChatFreshIntentRef = useRef(false);
  useLayoutEffect(() => { if (reviewChatMarker && mountedSurface === "chat") reviewChatFreshIntentRef.current = true; }, [reviewChatMarker, mountedSurface]);
    const { t, setLang, lang } = useLanguage();
  const formatCopy = (key: string, values: Record<string, string>) =>
    Object.entries(values).reduce(
      (text, [name, value]) => text.replaceAll(`{${name}}`, value),
      t(key)
    );
  const [isConversationsLoaded, setIsConversationsLoaded] = useState(false);  
  const [isInitialConversationResolved, setIsInitialConversationResolved] =
    useState(false);
  /**
   * Whether the URL's conversation has already been opened.
   *
   * A ref rather than state: the effect below re-runs whenever the list
   * changes, and without this a rename or a delete elsewhere in the list would
   * re-open the URL's conversation on top of whatever the user had since
   * chosen.
   */
  // App Router can preserve this client tree while changing between routed
  // surfaces. Track the particular URL-named conversation that was applied,
  // rather than a once-per-component boolean: A -> B -> A must honour the
  // second A handoff even when the same component instance survives.
  const initialConversationAppliedRef = useRef<string | null>(null);
  const [currentChatId, setCurrentChatId] = useState<string | null>(null);
  // A server-provided conversation id is a handoff, not a permanent allow
  // list for which conversation may consume a saved-undispatched notice.
  // App Router can retain this client tree after the handoff query is removed,
  // leaving the prop frozen at A while the user later works in B. Suppress a
  // notice only until this tree has actually reached the requested id; after
  // that, every committed selection owns its own conversation-scoped notice.
  const initialConversationHandoffRef = useRef<{
    requestedId: string | null;
    settled: boolean;
  }>({
    requestedId: initialConversationId ?? null,
    settled: !initialConversationId,
  });
  const [initialConversationHandoffRevision, setInitialConversationHandoffRevision] =
    useState(0);
  const settleInitialConversationHandoff = useCallback((requestedId?: string | null) => {
    const handoff = initialConversationHandoffRef.current;
    if (handoff.settled ||
        (requestedId !== undefined && handoff.requestedId !== requestedId)) return false;
    handoff.settled = true;
    setInitialConversationHandoffRevision((value) => value + 1);
    return true;
  }, []);
  useLayoutEffect(() => {
    const requestedId = initialConversationId ?? null;
    if (initialConversationHandoffRef.current.requestedId !== requestedId) {
      initialConversationHandoffRef.current = {
        requestedId,
        settled: requestedId === null,
      };
    }
    if (requestedId === null || currentChatId === requestedId) {
      settleInitialConversationHandoff(requestedId);
    }
  }, [currentChatId, initialConversationId, settleInitialConversationHandoff]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  // The image workspace's remount identity: an image conversation from the
  // history still opens there, and a switch must not carry its poll loop over.
  const [imageWorkspaceKey, setImageWorkspaceKey] = useState("image-conversation");
  /*
    The account's "stop asking me" choice, and whether this particular landing
    is allowed to act on it.

    Two values rather than one, because they answer different questions. The
    preference belongs to the account and survives; the second is true only for
    a landing that began with the user asking for a picture in words, and is
    spent by the workspace on arrival. Opening the workspace from the launcher
    or the tools menu is someone going there to compose, not someone
    submitting a request they already wrote, and must never spend credits on
    its own.
  */
  const [imageHandoffAutoGenerate, setImageHandoffAutoGenerate] = useState(false);
  const { data: session, status } = useSession();
  const sessionUserId = session?.user?.id || null;
  // Which identity this tab is operating as. A conversation id belongs to
  // exactly one of them (see lib/chatIdentityNamespace.ts), and crossing the
  // boundary with one is what sent /api/conversations/guest_* to the account
  // API and got CONVERSATION_FORBIDDEN back -- once for the detail request,
  // once for the model-settings sync, and once per comparison panel.
  const identityNamespace = useMemo(
    () => resolveIdentityNamespace(status, sessionUserId),
    [sessionUserId, status]
  );
  /*
    Who this tab is, as one string, for everything below that has to notice the
    person changing rather than merely the conversation.

    `identityNamespaceKey` yields `account:` and the user id, so account A
    becoming account B is visible; a two-valued guest/account flag was not, and
    that is the transition that matters most. `unresolved` is reported as
    `null` — "not known yet" — and every consumer decides for itself what that
    means: the composer's drafts give it a namespace of its own
    (docs/policy/conversation-draft-identity-scope.md), and a running voice
    session treats it as no change so the session provider settling cannot
    cancel a recording that just started (docs/policy/voice-input.md §8.4).
  */
  const identityKey =
    identityNamespace.kind === "unresolved"
      ? null
      : identityNamespaceKey(identityNamespace);
  // Declared before any model state below because the initial selected models
  // depend on it. The session is server-resolved and handed to
  // SessionProviderWrapper, so this is already final on the first render --
  // guest mode is never "unknown and then guest".
  const isGuestMode = status !== "loading" && !sessionUserId;
  // Temporary Chat (lib/temporaryChatAccess.ts): signed-in Chat only.
  const temporaryChat = useTemporaryChat({ enabled: mountedSurface === "chat" && !isGuestMode, ownerKey: sessionUserId, currentChatId });
  const guestWorkspaceProduct = mountedSurface === "chat" ? "chat" : "review";
  const {
    activeChatKey: guestActiveChatStorageKey,
    conversationsKey: guestConversationsStorageKey,
  } = guestWorkspaceStorageKeys(guestWorkspaceProduct);
  const activeConversationStorageKey = isGuestMode
    ? guestActiveChatStorageKey
    : GUEST_ACTIVE_CHAT_STORAGE_KEY;
  const reviewWorkspace = useReviewWorkspace(identityKey, reviewEasyAvailable && !isGuestMode, currentChatId);
  const reviewDefaultProvidersRef = useRef<{ userId: string; providers: string[] } | null>(null);
  const reviewDefaultsOwnerRef = useRef(sessionUserId);
  useLayoutEffect(() => { reviewDefaultsOwnerRef.current = sessionUserId; }, [sessionUserId]);
  useEffect(() => {
    const remember = (event: Event) => {
      const detail = (event as CustomEvent<{ userId: string; providers: string[] }>).detail;
      if (detail?.userId === sessionUserId && Array.isArray(detail.providers) && detail.providers.length <= 3 && detail.providers.every(provider => typeof provider === "string")) {
        reviewDefaultProvidersRef.current = { userId: detail.userId, providers: detail.providers };
      }
    };
    window.addEventListener(REVIEW_PROVIDER_PREFERENCES_UPDATED, remember);
    return () => window.removeEventListener(REVIEW_PROVIDER_PREFERENCES_UPDATED, remember);
  }, [sessionUserId]);
  const chatWorkspace = useWorkspaceAppearance("chat");
  const reviewWorkspaceRef = useRef(reviewWorkspace);
  useLayoutEffect(() => { reviewWorkspaceRef.current = reviewWorkspace; }, [reviewWorkspace]);
  const reviewRoutingPendingRef = useRef(false);
  const reviewProfessionalSelectionRef = useRef<{
    identityKey: string | null; ticket: number; models: string[]; disabled: string[];
  } | null>(null);
  const reviewImageSeedRouteRef = useRef<{ text: string; modelIds: string[]; preset: ImagePreset } | null>(null);
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const [isViewportReady, setIsViewportReady] = useState(false);

  const pendingCreatedChatRef = useRef<{
    id: string;
    title: string;
    identityKey: string;
    modelIds: string[];
    disabledIds: string[];
  } | null>(null);
  const [pendingCreatedDraftScope, setPendingCreatedDraftScope] = useState<{
    id: string;
    identityKey: string;
  } | null>(null);

  const [focusToken, setFocusToken] = useState(0);

    // The account's saved new-conversation combination (lead first). This is
    // what a new chat starts with; the representative model is always
    // userDefaultModelIds[0].
    const [userDefaultModelIds, setUserDefaultModelIds] = useState<string[]>([
        APP_DEFAULTS.defaultModelId,
    ]);
  const [isUserSettingsLoaded, setIsUserSettingsLoaded] = useState(false);
  // Both shells gate their model UI on this: a signed-in tab only knows its
  // real selection once settings, the conversation list and the initial
  // conversation have all resolved. Guests are decided on the first frame.
  const isModelSelectionReady =
    isGuestMode ||
    (isUserSettingsLoaded && isConversationsLoaded && isInitialConversationResolved);

  // The composer's in-progress question belongs to the conversation it was
  // typed in, not to the tab: a single shared `inputValue` used to follow the
  // user into whatever conversation they opened next. Both shells read this
  // one store, so switching between desktop and mobile is not a draft
  // boundary either. In-memory for this tab only -- see the hook's docstring.
  // Creating a blank Chat for Smart Adaptive binds its server-owned mode
  // before the first Message exists. Until that Message atomically consumes
  // the `new` server draft, the composer must keep reading and writing that
  // original scope even though the URL/current conversation already names the
  // created row. Otherwise a deterministic Message refusal switches the
  // textarea to an empty conversation-scoped draft and the retry loses the
  // exact revision it is required to consume.
  const composerDraftConversationId =
    currentChatId &&
    pendingCreatedDraftScope?.id === currentChatId &&
    pendingCreatedDraftScope.identityKey === identityKey
      ? null
      : currentChatId;
  const [confirmedReviewHandoff, setConfirmedReviewHandoff] = useState<{ identityKey: string | null; conversationId: string } | null>(null);
  const hasReviewHandoffMarker = routeSurface === "continuation" && mountedSurface === "workspace" && (
    (confirmedReviewHandoff?.identityKey === identityKey && confirmedReviewHandoff?.conversationId === currentChatId) ||
    conversations.some(conversation => conversation.id === currentChatId && conversation.reviewHandoff === true));
  const reviewHandoffAccess = useReviewContinuationDraftAccess(
    identityKey,
    hasReviewHandoffMarker ? currentChatId : null,
    hasReviewHandoffMarker
  );
  const isReviewHandoff = Boolean(reviewHandoffAccess.preview) || hasReviewHandoffMarker;
  const durableComposerEnabled = (mountedSurface === "chat" || isReviewHandoff) &&
    identityKey?.startsWith("account:") === true;
  const {
    activeDraftKey,
    draftText: inputValue,
    draftHydrated,
    draftAttachments: attachments,
    setDraftText: setInputValue,
    setDraftAttachments,
    updateDraft,
    readDraft,
    hasDraft,
    discardDraft,
    migrateDraft,
    draftConflict,
    resolveDraftConflict,
    draftSyncFailed,
    retryDraftSync,
    preserveDraftsForProductSwitch,
    captureDraftSend,
    prepareDraftSend,
    commitDraftSend,
    abortDraftSend,
    reconcileDraftSend,
  } = useConversationDrafts(
    composerDraftConversationId,
    identityKey,
    durableComposerEnabled,
    mountedSurface === "chat" ? "chat" : "review",
    isReviewHandoff ? "review-handoff" : "chat"
  );
  /*
    Compare in Review from a Chat question sent with one document: the one draft
    (account + draft key) whose question arrived that way. Keyed, not a flag,
    so it can only ever describe that draft -- any move to another draft
    (an account switch, the send creating its conversation, another
    conversation) retires it for good.
  */
  const [fileReattachDraftKey, setFileReattachDraftKey] = useState<string | null>(null);
  if (fileReattachDraftKey !== null && fileReattachDraftKey !== activeDraftKey) {
    setFileReattachDraftKey(null);
  }
  const fileHandoffContextRef = useRef({ identityKey, activeDraftKey, readDraft, isReview: mountedSurface !== "chat" && !isGuestMode });
  useLayoutEffect(() => {
    fileHandoffContextRef.current = { identityKey, activeDraftKey, readDraft, isReview: mountedSurface !== "chat" && !isGuestMode };
  });
  useEffect(() => {
    observeJourneyWorkspace(connectedDraftScope(mountedSurface, activeDraftKey), currentChatId, identityKey,
      isInitialConversationResolved && (mountedSurface !== "chat" || draftHydrated));
  }, [mountedSurface, activeDraftKey, currentChatId, identityKey, isInitialConversationResolved, draftHydrated]);
  /*
    The first real ChatInput caller is deliberately fixture-only. It proves
    state ownership, exact-draft binding and decision focus in the complete
    composer without creating a provider, billing or Router path. The server
    can only send `e2e_fixture` mode inside loopback fixture mode, so production
    keeps rendering no Refiner surface even if a rollout row is accidentally
    added.
  */
  const [promptRefinerState, setPromptRefinerState] =
    useState<PromptRefinerUiState>({ status: "idle" });
  const [promptRefinerFixtureSettledSequence, setPromptRefinerFixtureSettledSequence] =
    useState<number | null>(null);
  const promptRefinerRequestSequenceRef = useRef(0);
  const promptRefinerAbortControllerRef = useRef<AbortController | null>(null);
  const promptRefinerDraftRef = useRef(inputValue);
  const promptRefinerBoundDraftRef = useRef<string | null>(null);
  const promptRefinerResolutionRef = useRef<PromptRefinerResolution | null>(null);
  const promptRefinerReadySuggestionRef = useRef<BoundPromptRefinerSuggestion | null>(null);
  const promptRefinerReadyScopeRef = useRef<PromptRefinerDraftScope | null>(null);
  const promptRefinerConsumedKeysRef = useRef(new Set<string>());
  const promptRefinerFixtureOffered = promptRefinerMode === "e2e_fixture";
  const [promptRefinerProductScope, setPromptRefinerProductScope] =
    useState<PromptRefinerProductScope | null>(null);
  const [promptRefinerProductSelection, setPromptRefinerProductSelection] =
    useState<"none" | "accepted" | "kept_original">("none");
  const [promptRefinerMountId] = useState(() => crypto.randomUUID());
  const promptRefinerScopeSequenceRef = useRef(0);
  const promptRefinerScopeAbortRef = useRef<AbortController | null>(null);
  const promptRefinerProductProposalRef =
    useRef<PromptRefinerProductProposal | null>(null);
  const promptRefinerProductDecisionRef =
    useRef<PromptRefinerProductChatDecision | null>(null);
  const promptRefinerProductPreparationRef = useRef<Promise<void> | null>(null);
  const promptRefinerAttachmentKey = useMemo(
    () => attachments.map((attachment) =>
      attachment.attachmentId
        ? `attachment:${attachment.attachmentId}`
        : attachment.uploadId
          ? `upload:${attachment.uploadId}`
          : `local:${attachment.id}`
    ).join("\0"),
    [attachments]
  );
  const promptRefinerBoundAttachmentKeyRef = useRef<string | null>(null);
  const promptRefinerCurrentAttachmentKeyRef = useRef(promptRefinerAttachmentKey);
  const promptRefinerScopeKey = JSON.stringify([
    identityKey ?? null,
    mountedSurface,
    currentChatId ?? null,
    promptRefinerMode,
    promptRefinerProductRelease.explicitEnabled,
    promptRefinerProductRelease.autoEnabled,
  ]);
  const promptRefinerScopeKeyRef = useRef(promptRefinerScopeKey);

  const resetPromptRefinerState = useCallback(() => {
    promptRefinerRequestSequenceRef.current += 1;
    promptRefinerAbortControllerRef.current?.abort();
    promptRefinerAbortControllerRef.current = null;
    promptRefinerBoundDraftRef.current = null;
    promptRefinerResolutionRef.current = null;
    promptRefinerReadySuggestionRef.current = null;
    promptRefinerReadyScopeRef.current = null;
    promptRefinerProductProposalRef.current = null;
    promptRefinerProductDecisionRef.current = null;
    promptRefinerBoundAttachmentKeyRef.current = null;
    setPromptRefinerProductSelection("none");
    setPromptRefinerState({ status: "idle" });
  }, []);

  useLayoutEffect(() => {
    promptRefinerDraftRef.current = inputValue;
    promptRefinerCurrentAttachmentKeyRef.current = promptRefinerAttachmentKey;
    const boundDraft = promptRefinerBoundDraftRef.current;
    const boundAttachmentKey = promptRefinerBoundAttachmentKeyRef.current;
    if (boundDraft !== null &&
        (boundDraft !== inputValue ||
          (boundAttachmentKey !== null &&
            boundAttachmentKey !== promptRefinerAttachmentKey))) {
      resetPromptRefinerState();
    }
    const resolution = promptRefinerResolutionRef.current;
    if (resolution &&
        (resolution.persistedUserPrompt !== inputValue ||
          promptRefinerBoundAttachmentKeyRef.current !== promptRefinerAttachmentKey)) {
      // The preview belongs only to the exact authored source bytes. An edit
      // starts a new draft; no old execution prompt may follow it.
      resetPromptRefinerState();
    }
  }, [inputValue, promptRefinerAttachmentKey, resetPromptRefinerState]);

  useEffect(
    () => () => {
      promptRefinerAbortControllerRef.current?.abort();
      promptRefinerScopeAbortRef.current?.abort();
    },
    []
  );

  useEffect(() => {
    if (
      promptRefinerMode !== "e2e_fixture" ||
      promptRefinerFixtureSettledSequence === null
    ) {
      return;
    }
    // Test-only positive synchronization point. This effect runs after React
    // committed the same fetch continuation's state update, so an absence
    // assertion made after the event cannot win a race against that update.
    document.documentElement.dataset.promptRefinerFixtureSettled = String(
      promptRefinerFixtureSettledSequence
    );
  }, [promptRefinerFixtureSettledSequence, promptRefinerMode]);

  useLayoutEffect(() => {
    if (promptRefinerScopeKeyRef.current === promptRefinerScopeKey) return;
    promptRefinerScopeKeyRef.current = promptRefinerScopeKey;
    // Conversation, identity and the server-owned offer mode bind this
    // fixture epoch. A same-text draft or late response cannot survive a
    // scope change or an off/on transition.
    setPromptRefinerProductScope(null);
    resetPromptRefinerState();
  }, [promptRefinerScopeKey, resetPromptRefinerState]);

  useEffect(() => {
    const productEnabled =
      promptRefinerProductRelease.explicitEnabled ||
      promptRefinerProductRelease.autoEnabled;
    const eligible = productEnabled && mountedSurface === "chat" &&
      identityKey?.startsWith("account:") === true && Boolean(currentChatId);
    const sequence = ++promptRefinerScopeSequenceRef.current;
    const requestedScopeKey = promptRefinerScopeKey;
    promptRefinerScopeAbortRef.current?.abort();
    if (!eligible || !currentChatId) return;

    const controller = new AbortController();
    promptRefinerScopeAbortRef.current = controller;
    const body = promptRefinerProductScopeRequestSchema.parse({
      mountId: promptRefinerMountId,
      conversationId: currentChatId,
      surface: mountedSurface,
    });
    void fetch("/api/chat/prompt-refiner/scope", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
      body: JSON.stringify(body),
      signal: controller.signal,
    }).then(async (response) => {
      const parsed = promptRefinerProductScopeResponseSchema.safeParse(
        await response.json().catch(() => null)
      );
      if (!response.ok || !parsed.success ||
          sequence !== promptRefinerScopeSequenceRef.current ||
          requestedScopeKey !== promptRefinerScopeKeyRef.current ||
          controller.signal.aborted) return;
      setPromptRefinerProductScope(parsed.data);
    }).catch((error: unknown) => {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        console.error("Prompt Refiner scope request failed.");
      }
    }).finally(() => {
      if (promptRefinerScopeAbortRef.current === controller) {
        promptRefinerScopeAbortRef.current = null;
      }
    });
    return () => controller.abort();
  }, [
    currentChatId,
    identityKey,
    mountedSurface,
    promptRefinerMountId,
    promptRefinerProductRelease.autoEnabled,
    promptRefinerProductRelease.explicitEnabled,
    promptRefinerScopeKey,
  ]);

  const handlePromptRefinerRequest = useCallback(
    (sourcePrompt: string) => {
      if (promptRefinerMode !== "e2e_fixture") {
        const productScope = promptRefinerProductScope;
        if (!promptRefinerProductRelease.explicitEnabled || !productScope ||
            mountedSurface !== "chat" || !currentChatId || isGuestMode ||
            promptRefinerProductPreparationRef.current ||
            promptRefinerProductSelection !== "none") return;

        const requestSequence = ++promptRefinerRequestSequenceRef.current;
        const request: PromptRefinerRequest = {
          requestId: crypto.randomUUID(),
          prompt: sourcePrompt,
        };
        const requestScopeKey = promptRefinerScopeKeyRef.current;
        const attachmentKey = promptRefinerAttachmentKey;
        const controller = new AbortController();
        promptRefinerAbortControllerRef.current = controller;
        promptRefinerBoundDraftRef.current = sourcePrompt;
        promptRefinerBoundAttachmentKeyRef.current = attachmentKey;
        promptRefinerResolutionRef.current = null;
        promptRefinerProductProposalRef.current = null;
        promptRefinerProductDecisionRef.current = null;
        promptRefinerReadySuggestionRef.current = null;
        setPromptRefinerState({ status: "requesting", request });

        const task = (async () => {
          let preparedDraft: Awaited<ReturnType<typeof prepareDraftSend>> = null;
          try {
            const capture = captureDraftSend(
              { text: sourcePrompt, attachments },
              currentChatId
            );
            preparedDraft = await prepareDraftSend(capture);
            if (!preparedDraft || controller.signal.aborted ||
                requestSequence !== promptRefinerRequestSequenceRef.current ||
                requestScopeKey !== promptRefinerScopeKeyRef.current ||
                promptRefinerDraftRef.current !== sourcePrompt ||
                promptRefinerCurrentAttachmentKeyRef.current !== attachmentKey) return;

            const body = promptRefinerProductProposalRequestSchema.parse({
              conversationId: currentChatId,
              scopeId: productScope.scopeId,
              epoch: productScope.epoch,
              draftRevision: preparedDraft.revision,
            });
            const response = await fetch("/api/chat/prompt-refiner/proposal", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              cache: "no-store",
              body: JSON.stringify(body),
              signal: controller.signal,
            });
            const value = await response.json().catch(() => null);
            if (controller.signal.aborted ||
                requestSequence !== promptRefinerRequestSequenceRef.current ||
                requestScopeKey !== promptRefinerScopeKeyRef.current ||
                promptRefinerDraftRef.current !== sourcePrompt ||
                promptRefinerCurrentAttachmentKeyRef.current !== attachmentKey) return;
            const parsed = parsePromptRefinerProductProposal({
              value,
              expectedScope: productScope,
              sourcePrompt,
            });
            if (response.ok && parsed?.outcome === "ready") {
              promptRefinerProductProposalRef.current = parsed.proposal;
              promptRefinerReadySuggestionRef.current = parsed.proposal.suggestion;
              setPromptRefinerState({
                status: "ready",
                suggestion: parsed.proposal.suggestion,
              });
              return;
            }
            promptRefinerProductProposalRef.current = null;
            promptRefinerReadySuggestionRef.current = null;
            setPromptRefinerState(response.status === 409 ||
              parsed?.outcome === "fallback_original"
              ? { status: "idle" }
              : {
                  status: "failed",
                  request,
                  failureCode: "product_response_unavailable",
                });
          } catch (error) {
            if (error instanceof DOMException && error.name === "AbortError") return;
            if (requestSequence !== promptRefinerRequestSequenceRef.current ||
                requestScopeKey !== promptRefinerScopeKeyRef.current) return;
            promptRefinerProductProposalRef.current = null;
            promptRefinerReadySuggestionRef.current = null;
            setPromptRefinerState(
              promptRefinerDraftRef.current === sourcePrompt &&
              promptRefinerCurrentAttachmentKeyRef.current === attachmentKey
                ? {
                    status: "failed",
                    request,
                    failureCode: "product_request_failed",
                  }
                : { status: "idle" }
            );
          } finally {
            if (preparedDraft) abortDraftSend(preparedDraft);
            if (promptRefinerAbortControllerRef.current === controller) {
              promptRefinerAbortControllerRef.current = null;
            }
          }
        })();
        promptRefinerProductPreparationRef.current = task;
        void task.finally(() => {
          if (promptRefinerProductPreparationRef.current === task) {
            promptRefinerProductPreparationRef.current = null;
          }
        });
        return;
      }
      // A validated acceptance is a read-only preview until the authored
      // draft changes. Do not clear its provenance for a second request.
      if (promptRefinerResolutionRef.current?.decision === "accepted") return;
      // Two clicks can reach this callback before React commits requesting.
      if (promptRefinerAbortControllerRef.current) return;
      const requestSequence = ++promptRefinerRequestSequenceRef.current;
      const request: PromptRefinerRequest = {
        requestId: `fixture_${requestSequence}`,
        prompt: sourcePrompt,
      };
      const requestScopeKey = promptRefinerScopeKeyRef.current;
      const requestScope: PromptRefinerDraftScope = {
        identityKey: identityKey ?? null,
        mountedSurface,
        conversationId: currentChatId ?? null,
      };
      const controller = new AbortController();
      promptRefinerAbortControllerRef.current = controller;
      promptRefinerBoundDraftRef.current = request.prompt;
      promptRefinerResolutionRef.current = null;
      promptRefinerReadySuggestionRef.current = null;
      promptRefinerReadyScopeRef.current = null;
      setPromptRefinerState({ status: "requesting", request });
      void fetch("/e2e/prompt-refiner-adapter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request),
        cache: "no-store",
        signal: controller.signal,
      })
        .then(async (response) => {
          if (!response.ok) throw new Error("prompt_refiner_fixture_failed");
          const payload = promptRefinerResponseSchema.parse(await response.json());
          if (
            requestSequence !== promptRefinerRequestSequenceRef.current ||
            requestScopeKey !== promptRefinerScopeKeyRef.current
          ) {
            return;
          }
          const suggestion = bindPromptRefinerSuggestion({
            request,
            currentPrompt: promptRefinerDraftRef.current,
            response: payload,
          });
          promptRefinerReadySuggestionRef.current = suggestion;
          promptRefinerReadyScopeRef.current = suggestion ? requestScope : null;
          setPromptRefinerState(
            suggestion ? { status: "ready", suggestion } : { status: "idle" }
          );
        })
        .catch((error: unknown) => {
          if (error instanceof DOMException && error.name === "AbortError") return;
          if (
            requestSequence !== promptRefinerRequestSequenceRef.current ||
            requestScopeKey !== promptRefinerScopeKeyRef.current
          ) {
            return;
          }
          promptRefinerReadySuggestionRef.current = null;
          promptRefinerReadyScopeRef.current = null;
          setPromptRefinerState(
            promptRefinerDraftRef.current === request.prompt
              ? { status: "failed", request, failureCode: "fixture_response_invalid" }
              : { status: "idle" }
          );
        })
        .finally(() => {
          if (promptRefinerAbortControllerRef.current === controller) {
            promptRefinerAbortControllerRef.current = null;
          }
          setPromptRefinerFixtureSettledSequence(requestSequence);
        });
    }, [
      abortDraftSend,
      attachments,
      captureDraftSend,
      currentChatId,
      identityKey,
      isGuestMode,
      mountedSurface,
      prepareDraftSend,
      promptRefinerAttachmentKey,
      promptRefinerMode,
      promptRefinerProductRelease.explicitEnabled,
      promptRefinerProductScope,
      promptRefinerProductSelection,
    ]
  );

  const handlePromptRefinerDecision = useCallback((resolution: PromptRefinerResolution) => {
    if (promptRefinerMode !== "e2e_fixture") {
      const proposal = promptRefinerProductProposalRef.current;
      const changingAcceptedToOriginal =
        promptRefinerProductSelection === "accepted" &&
        resolution.decision === "kept_original";
      const readySuggestion = promptRefinerReadySuggestionRef.current ??
        (changingAcceptedToOriginal ? proposal?.suggestion ?? null : null);
      const productScope = promptRefinerProductScope;
      if (!promptRefinerProductRelease.explicitEnabled || !proposal ||
          !readySuggestion || !productScope || !currentChatId ||
          mountedSurface !== "chat" || isGuestMode ||
          (promptRefinerProductSelection !== "none" &&
            !changingAcceptedToOriginal) ||
          proposal.scope.scopeId !== productScope.scopeId ||
          proposal.scope.epoch !== productScope.epoch ||
          proposal.suggestion.suggestionId !== readySuggestion.suggestionId ||
          promptRefinerCurrentAttachmentKeyRef.current !==
            promptRefinerBoundAttachmentKeyRef.current) return;
      try {
        const expected = resolvePromptRefinerDecision({
          suggestion: readySuggestion,
          currentPrompt: inputValue,
          decision: resolution.decision,
        });
        if (JSON.stringify(expected) !== JSON.stringify(resolution)) {
          throw new Error("prompt_refiner_product_resolution_forged");
        }
        // Consume the rendered choice synchronously. A second click from the
        // same React frame cannot mint another browser decision for this hold.
        promptRefinerReadySuggestionRef.current = null;
        promptRefinerProductDecisionRef.current = promptRefinerChatDecision(
          proposal,
          expected.decision
        );
        promptRefinerResolutionRef.current = expected;
        promptRefinerBoundDraftRef.current = null;
        setPromptRefinerProductSelection(expected.decision);
        setPromptRefinerState(expected.decision === "accepted"
          ? { status: "accepted_preview", suggestion: readySuggestion }
          : { status: "idle" });
      } catch {
        resetPromptRefinerState();
      }
      return;
    }
    const readySuggestion = promptRefinerReadySuggestionRef.current;
    const readyScope = promptRefinerReadyScopeRef.current;
    if (!readySuggestion || !readyScope) {
      // A second click cannot consume the same fixture suggestion twice.
      return;
    }
    try {
      const handoff = validatePromptRefinerFixtureHandoff({
        readySuggestion,
        resolution,
        readyScope,
        currentScope: {
          identityKey: identityKey ?? null,
          mountedSurface,
          conversationId: currentChatId ?? null,
        },
        currentDraft: inputValue,
        consumedKeys: promptRefinerConsumedKeysRef.current,
      });
      // Consume before changing React state: two callbacks from the same
      // rendered button cannot both hand off this suggestion.
      promptRefinerConsumedKeysRef.current.add(handoff.consumptionKey);
      promptRefinerBoundDraftRef.current = null;
      // Retain this consumed pair until the next request or scope reset.
      // A second callback from the same render then reaches the duplicate
      // guard instead of consuming the suggestion again.
      // The accepted proposal stays outside the controlled composer and its
      // durable draft writer. Product execution needs a separate server handoff.
      promptRefinerResolutionRef.current =
        handoff.resolution.decision === "accepted" ? handoff.resolution : null;
      setPromptRefinerState(handoff.resolution.decision === "accepted"
        ? { status: "accepted_preview", suggestion: readySuggestion }
        : { status: "idle" });
      return;
    } catch (error) {
      if (error instanceof Error && error.message === "prompt_refiner_handoff_duplicate") {
        return;
      }
      resetPromptRefinerState();
      return;
    }
  }, [
    currentChatId,
    identityKey,
    inputValue,
    isGuestMode,
    mountedSurface,
    promptRefinerMode,
    promptRefinerProductRelease.explicitEnabled,
    promptRefinerProductScope,
    promptRefinerProductSelection,
    resetPromptRefinerState,
  ]);

  const handlePromptRefinerDismiss = useCallback((requestId: string) => {
    if (promptRefinerMode !== "e2e_fixture") {
      if (promptRefinerState.status !== "failed" ||
          promptRefinerState.request.requestId !== requestId ||
          promptRefinerDraftRef.current !== promptRefinerState.request.prompt ||
          promptRefinerCurrentAttachmentKeyRef.current !==
            promptRefinerBoundAttachmentKeyRef.current) return false;
      resetPromptRefinerState();
      return true;
    }
    const dismissable = promptRefinerState.status === "failed"
      ? promptRefinerState.request
      : promptRefinerState.status === "ready" ||
          promptRefinerState.status === "accepted_preview"
        ? promptRefinerState.suggestion
        : null;
    const sourcePrompt = promptRefinerState.status === "failed"
      ? promptRefinerState.request.prompt
      : promptRefinerState.status === "ready" ||
          promptRefinerState.status === "accepted_preview"
        ? promptRefinerState.suggestion.sourcePrompt
        : null;
    if (!dismissable || dismissable.requestId !== requestId) return false;
    if (promptRefinerDraftRef.current !== sourcePrompt) return false;
    // Dismissal discards only fixture state. The controlled composer and
    // durable authored draft have never received the synthetic proposal.
    resetPromptRefinerState();
    return true;
  }, [promptRefinerMode, promptRefinerState, resetPromptRefinerState]);
  const [personalizedPrompt, setPersonalizedPrompt] = useState<string | null>(null);
  const [isGuestPreviewEntry] = useState(
    () =>
      typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).get("entry") ===
        "guest-preview"
  );
  const [showGuestSignInPrompt, setShowGuestSignInPrompt] = useState(false);
  /**
   * The starter card whose lock opened the guest sign-in prompt, as its
   * `labelKey`. Set only by a locked starter click and cleared when the prompt
   * closes, so the prompt can name the outcome the person chose and say that
   * sign-in is the requirement, instead of the generic catalogue pitch.
   */
  const [guestSignInStarterLabelKey, setGuestSignInStarterLabelKey] = useState<string | null>(null);
  /**
   * A send that has been started but not yet handed to the panels, and the
   * conversation it started from. Read only by the shells' content-state
   * derivation; it changes nothing about credits, preflight, admission,
   * concurrency or message storage.
   */
  type PendingSubmissionOwner = {
    token: string;
    identityKey: string | null;
    identityEpoch: number;
    selectionModeRequest: number;
    originConversationId: string | null;
    recovery?: "message-receipt-unknown";
  };
  const pendingSubmissionOwnersRef = useRef(
    new Map<string, PendingSubmissionOwner>()
  );
  const [pendingSubmissionOwners, setPendingSubmissionOwners] = useState(
    () => new Map<string, PendingSubmissionOwner>()
  );
  // Browser-realm monotonic allocation also fences a preserved async closure
  // when App Router replaces the page tree during A→B→A. A component-local
  // counter would restart at zero and make the returning A indistinguishable
  // from the old A epoch that owns the late Message response.
  // The browser-realm fence is adopted in the layout effect below. Rendering
  // (including SSR) never reads or mutates module-global identity state.
  const [identityEpoch, setIdentityEpoch] = useState(0);
  const workspaceMountedRef = useRef(false);
  useLayoutEffect(() => {
    workspaceMountedRef.current = true;
    return () => { workspaceMountedRef.current = false; };
  }, []);
  const submitIdentityFenceRef = useRef({ identityKey, epoch: identityEpoch });
  useLayoutEffect(() => {
    const adopted = adoptActiveChatIdentity(identityKey);
    const nextFence = {
      identityKey,
      epoch: adopted.epoch,
    };
    const current = submitIdentityFenceRef.current;
    if (current.identityKey === nextFence.identityKey &&
        current.epoch === nextFence.epoch) return;
    submitIdentityFenceRef.current = nextFence;
    // Publish the ref-owned fence to panels. The ref is the async authority;
    // state only ensures the committed child tree captures the new epoch.
    setIdentityEpoch(nextFence.epoch);
  }, [identityKey]);
  const pendingSubmissionOwnerKey = identityKey ?? "unresolved";
  const pendingSubmission =
    pendingSubmissionOwners.get(pendingSubmissionOwnerKey) ?? null;
  /*
    The composer send being prepared, drawn in the panels at once
    (`SendEchoTurn`). Bound to the selection it was pressed in, so leaving that
    conversation hides it and frees the composer, and cleared when the send
    either hands its payload to the panels or ends without one.
  */
  const sendEchoRef = useRef<PendingSendEcho | null>(null);
  const [sendEcho, setSendEcho] = useState<PendingSendEcho | null>(null);
  const [promptPayload, setPromptPayload] = useState<{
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
    /** True only after an account Message receipt/mapping was accepted. */
    messageWasDurablySaved: boolean;
    /** Conversation-selection epoch at acceptance; independent of identity. */
    conversationSelectionTicket: number;
    /** Identity/session epoch that originally owned this accepted send. */
    identityEpoch: number;
    /**
     * The models this send was actually made for -- the set the preflight
     * priced, reserved admission slots for, and the send barrier confirmed
     * with the server.
     *
     * A payload stays set after its panels have consumed it (nothing clears
     * it until the conversation changes), so without this a model swapped
     * into a panel afterwards saw an unprocessed payload for its own new
     * model id and replayed the previous question against it -- a send
     * nobody asked for, against a model the server's `selectedModels` did
     * not contain yet. That is trace 2b8e03fc-4a58-44ff-8e96-346c331a67b8's
     * MODEL_NOT_SELECTED.
     */
    modelIds: string[];
    attachments: ChatAttachment[];
    reasoningEffort?: GlobalSubmitOptions["reasoningEffort"];
    researchDurable?: boolean;
    researchMode?: "preview";
    deepResearchDepth?: "quick" | "standard" | "deep";
    /**
     * Web search for this send only, when the web-search offer made it. Absent
     * on every composer send, which then reads the conversation's own mode.
     */
    webSearchMode?: WebSearchToggleMode;
    admissionToken?: string | null;
    /** Short-lived server authority for one Guest Chat Smart Adaptive turn. */
    guestAutoCapability?: string;
    contextBundle?: string | null;
    /** Project search-hit refs attached to this one question. */
    projectReferences?: string[];
    contextLayout?: "single" | "comparison";
    promptRefinerDecision?: PromptRefinerProductChatDecision;
  } | null>(null);
  const providerDispatchedPromptIdsRef = useRef<Set<string>>(new Set());
  const pendingDurableUndispatchedTurnsRef = useRef(new Map<string, {
    identityKey: string;
    identityEpoch: number;
    conversationId: string;
    turnId: string;
    selectionTicket: number;
  }>());
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [pendingRemoveModelId, setPendingRemoveModelId] = useState<string | null>(null);
  const [pendingRevokeShareId, setPendingRevokeShareId] = useState<string | null>(null);
  const [billingSuccess, setBillingSuccess] = useState<BillingSuccessState | null>(null);
  const billingSuccessDialogRef = useRef<HTMLDivElement | null>(null);
  const billingSuccessCloseRef = useRef<HTMLButtonElement | null>(null);
  const closeBillingSuccess = useCallback(() => setBillingSuccess(null), []);
  useModalDialog({
    open: Boolean(billingSuccess),
    onClose: closeBillingSuccess,
    dialogRef: billingSuccessDialogRef,
    panelRef: billingSuccessDialogRef,
    initialFocusRef: billingSuccessCloseRef,
  });
  const [reviewResultRevision, setReviewResultRevision] = useState(0);
  const [compareSummarySource, setCompareSummarySource] = useState<ReviewChatSource | null>(null);
  const [compareSummary, setCompareSummary] = useState<{
    id: string;
    title: string;
    result: {
      commonConclusions: Array<{
        text: string;
        citations: Array<{ responseId: "A" | "B" | "C"; quote: string; verified: boolean }>;
        verified: boolean;
      }>;
      importantDifferences: Array<{
        text: string;
        citations: Array<{ responseId: "A" | "B" | "C"; quote: string; verified: boolean }>;
        verified: boolean;
      }>;
      modelKeyClaims: Array<{
        responseId: "A" | "B" | "C";
        claims: Array<{ claim: string; quote: string; verified: boolean }>;
      }>;
      verificationNeeded: string[];
      confidence: "low" | "medium" | "high";
      groundingStats: { totalCitations: number; verifiedCitations: number };
    };
    responseMap: Array<{
      responseId: "A" | "B" | "C";
      messageId: string;
      modelId: string;
      modelName: string;
    }>;
    reviewerModelId: string;
    usageCredits: number;
    originalUsageCredits?: number;
    cached: boolean;
  } | null>(null);
  const [isCompareSummaryLoading, setIsCompareSummaryLoading] = useState(false);
  // A summary the server has already produced for this turn replays from cache
  // at zero credits. Tracking which conversation that applies to lets the
  // comparison rail show 0 up front instead of quoting a cost the user will
  // not actually pay. A new question invalidates it.
  const [cachedCompareSummaryChatId, setCachedCompareSummaryChatId] = useState<
    string | null
  >(null);
  // The comparison summary is one non-streaming request, so there's no real
  // per-step progress to report -- but it does genuinely read the responses
  // before it can summarize their differences, so swapping the loading text
  // once partway through reflects that real (if coarse) sequencing instead
  // of a single static line for however long the request takes.
  const [compareSummaryStage, setCompareSummaryStage] = useState(0);
  useEffect(() => {
    if (!isCompareSummaryLoading) {
      queueMicrotask(() => setCompareSummaryStage(0));
      return;
    }
    const timer = window.setTimeout(() => setCompareSummaryStage(1), 2500);
    return () => window.clearTimeout(timer);
  }, [isCompareSummaryLoading]);
  const [showComparisonReview, setShowComparisonReview] = useState(false);
  // Captured when a guest opens the review, never read during render: a
  // guest has no saved conversation, so the answers themselves are what the
  // dialog reviews.
  const [guestReviewSource, setGuestReviewSource] =
    useState<GuestReviewSource | null>(null);
  const [upgradeModelPrompt, setUpgradeModelPrompt] = useState<AiModel | null>(null);
  const [valueUpgradeSource, setValueUpgradeSource] = useState<
    "comparison" | "ai_review" | null
  >(null);
  // Guest-only equivalent of valueUpgradeSource: shown at most once per
  // browser, only for guests who entered via the guided preview flow, at
  // the two moments they've actually seen Tomverse's value -- a full
  // multi-model comparison finishing, and (for the guest-accessible Quick
  // Difference Summary) a completed review -- rather than after a single
  // model's first reply (the removed auto-popup this replaces).
  const [showGuestSaveCompareCard, setShowGuestSaveCompareCard] = useState(false);
  const [showGuestSaveReviewCard, setShowGuestSaveReviewCard] = useState(false);
  const [unlockDialog, setUnlockDialog] = useState<{ id: string; password: string; error: string } | null>(null);
  const [lockedSelectDialog, setLockedSelectDialog] = useState<{ id: string; password: string; error: string } | null>(null);
  const [toast, setToast] = useState<AppToast | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  
  // One catalogue-bound accessor pair, used by the first-render model
  // decision immediately below *and* by every clamp further down, so a
  // guest's model set is resolved by identical rules at every point in the
  // lifecycle. The catalogue itself arrives as an initial prop from the
  // server (components/ModelCatalogProvider), so this is already populated on
  // the first render rather than after a client fetch.
  const guestCatalogue = useMemo(() => {
    const isGuestEligible = createGuestEligibilityCheck(getModel);
    return {
      isEnabledModelId,
      isGuestEligible,
      isDefaultEligible: createDefaultLineupEligibilityCheck(getModel, isGuestEligible),
      resolveReplacement: createReplacementResolver(getModel),
    };
  }, [getModel, isEnabledModelId]);

  // Lazy initializer, not a post-mount effect: the model count is what the
  // estimated credits, panel count, Send label and conversation summary are
  // all derived from, so it has to be final before the first paint. Guests
  // used to start on a single model here and get upgraded to the brand trio
  // by an effect that waited on a network response, which is what made the
  // composer show "1 credit" and then "3 credits" (STG-F006).
  //
  // The resolved `source` is kept because the guest bootstrap effect below
  // has to know whether this decision came from something it outranks.
  const [initialGuestModels] = useState(() =>
    isGuestMode
      ? resolveGuestInitialSelectedModels({
          catalogue: guestCatalogue,
          leadModelId: guestDefaultModelId,
          trio: guestBrandTrioModelIds,
          environment: readGuestInitialModelEnvironment(),
          product: guestWorkspaceProduct,
        })
      : null
  );
  const [selectedModels, setSelectedModels] = useState<string[]>(
    initialGuestModels?.models ?? [APP_DEFAULTS.defaultModelId]
  );

  const [disabledPanels, setDisabledPanels] = useState<string[]>([]);
  // Per-conversation, reset/restored on chat switch the same way
  // selectedModels/disabledPanels are -- must never leak between
  // conversations (see components/chat/ChatInput.tsx's tools sheet).
  //
  // A guest's first value comes from the conversation this tab restores, for
  // the same reason as `initialGuestModels`: the search reservation is part of
  // the estimate, and a restored conversation with search off must not be
  // priced as a new one (search on) for a frame before the restore effect.
  const [webSearchMode, setWebSearchMode] = useState<WebSearchMode>(() =>
    isGuestMode
      ? resolveGuestInitialWebSearchMode(
          readGuestInitialModelEnvironment(),
          guestWorkspaceProduct
        )
      : APP_DEFAULTS.defaultWebSearchMode
  );
  // §8.1 invariant 1, per conversation exactly like webSearchMode above. The
  // stored value, not the resolved one: `inherit` has to survive so the
  // conversation keeps following a later change to the account default.
  const [memoryMode, setMemoryMode] = useState<ConversationMemoryMode>(
    DEFAULT_CONVERSATION_MEMORY_MODE
  );
  // Study mode (lib/chatStudyPrompt.ts): per conversation, remembered in this
  // browser only (lib/chatStudyMode.ts) and sent with each turn. Nothing is
  // stored on the server, so there is no column to keep in step.
  const [studyMode, setStudyMode] = useState(false);
  const studyModeRef = useRef(false);
  // The conversation a sidebar click is opening, so the effect below loads
  // that conversation's own switch instead of carrying a blank chat's into it.
  const studyNavigationTargetRef = useRef<string | null>(null);
  const studyPreviousChatIdRef = useRef<string | null>(null);
  // Whether the last starter card is what turned study mode on.
  const starterStudyArmedRef = useRef(false);
  /**
   * The conversation's stored Auto state, and whether this account is offered
   * Auto at all (UI contract auto-model-selection.md §1).
   *
   * `autoSelectionOffered` starts false and is only ever set from a confirmed
   * server decision: a conversation detail for a stored Chat, or the read-only
   * blank-Chat capability endpoint before the first turn.
   *
   *  - the conversation list's optimistic seeding does not carry it, so a
   *    default of anything but false would show a control on a guess;
   * A blank screen never derives this from a flag or a client-side product.
   * Turning Auto on first creates an owned Chat and stores the mode before the
   * UI adopts it, so the first Send cannot outrun the authority it displays.
   */
  const [selectionMode, setSelectionMode] = useState<"manual" | "auto">("manual");
  const selectionModeRef = useRef<"manual" | "auto">("manual");
  const [autoSelectionOffered, setAutoSelectionOffered] = useState(false);
  // Request-memory only. A Guest authority is never persisted in localStorage,
  // a draft, or a conversation summary, and is refreshed immediately before
  // the one Send that presents it to the server.
  const guestAutoCapabilityRef = useRef<string | null>(null);
  const [guestAutoCapabilityReady, setGuestAutoCapabilityReady] = useState(false);
  const [blankChatCapabilityRevision, setBlankChatCapabilityRevision] = useState(0);
  const [selectionModePending, setSelectionModePending] = useState(false);
  const storeGuestAutoCapability = useCallback((authority: string | null) => {
    guestAutoCapabilityRef.current = authority;
    setGuestAutoCapabilityReady(Boolean(authority));
  }, []);
  const invalidateGuestAutoCapability = useCallback((refresh = false) => {
    storeGuestAutoCapability(null);
    setAutoSelectionOffered(false);
    if (refresh) {
      setBlankChatCapabilityRevision((revision) => revision + 1);
    }
  }, [storeGuestAutoCapability]);
  const guestAutoExecutionState = guestAutoClientExecutionState({
    isGuestMode,
    surface: mountedSurface === "chat" ? "chat" : "review",
    selectionMode,
    offered: autoSelectionOffered,
    hasCapability: guestAutoCapabilityReady,
  });
  const guestAutoCapabilityPending =
    guestAutoExecutionState === "awaiting_capability";
  // Owner decision 2026-11-23: Refiner is automatic. The composer no longer
  // offers the manual "Improve wording" row in product Chat; only the E2E
  // fixture mounts the suggestion panel. Auto conversations still prepare and
  // apply a suggestion without this row.
  const promptRefinerOffered = promptRefinerFixtureOffered;
  const promptRefinerProductMode = false;
  const { settings: accountMemorySettings, refresh: refreshAccountMemorySettings } =
    useAccountMemorySettings(sessionUserId);
  // §14. Two pieces of state, because a profile can be chosen before the
  // conversation that will carry it exists: `assistantProfile` is what the
  // server says this conversation is bound to, and `pendingProfileId` is what
  // a not-yet-created conversation will be created with. The composer shows
  // one thing either way -- which is why the summary below is derived rather
  // than a third piece of state that could disagree with both.
  const [assistantProfile, setAssistantProfile] =
    useState<ChatAssistantProfile | null>(null);
  /**
   * When this conversation's assistant was deleted, if it was.
   *
   * Separate state rather than a field on `assistantProfile`, because it is
   * only ever meaningful while that one is null: the profile row is gone and
   * `assistantProfileVersionId` was set to null with it. Without this the
   * composer cannot tell a conversation whose assistant was removed from one
   * that never had an assistant, and it showed the same sentence for both
   * (staging §G-2, 2026-08-25).
   */
  const [assistantProfileRemovedAt, setAssistantProfileRemovedAt] = useState<
    string | null
  >(null);
  const [pendingProfileId, setPendingProfileId] = useState<string | null>(null);
  const [assistantProfileOptions, setAssistantProfileOptions] = useState<
    ChatAssistantProfileOption[] | null
  >(null);
  /**
   * Staleness guards for the assistant-profile PATCH, whose response arrives
   * long after the click that sent it.
   *
   * `assistantProfileRequestSeqRef` is bumped per request, so a response that
   * a newer profile change has already superseded is dropped instead of
   * winning by arriving last. `conversationSettingsRevisionRef` is bumped
   * every time a server read re-seeds the open conversation's settings, which
   * is what catches leaving a conversation and coming back to it -- the id is
   * the same on return, so an id comparison alone cannot tell the returning
   * state from the state the request was made against.
   */
  const assistantProfileRequestSeqRef = useRef(0);
  const conversationSettingsRevisionRef = useRef(0);
  const [isDeepResearchSetupOpen, setIsDeepResearchSetupOpen] = useState(false);
  // Per-conversation, like webSearchMode -- reset on New Chat/conversation
  // switch so a job's status chip never appears to follow the user into a
  // different chat. Cleared on completion via handleResponseComplete below;
  // on failure it stays visible until the user dismisses it (no failure
  // callback is threaded up from ChatApp today), which is disclosed in the
  // chip's own copy rather than silently claimed as a real cancel.
  const [pickedSource, setPickedSource] = useState<{owner:string;chat:string;parts:Passage[]}|null>(null);
  const pickedRef = useRef<typeof pickedSource>(null);
  const [isDeepResearchPending, setIsDeepResearchPending] = useState(false);
  // The model the cap dialog is open for, or null. Set only when a Deep
  // Research run needs a slot the selection has no room for.
  const [deepResearchSwapRequest, setDeepResearchSwapRequest] =
    useState<AiModel | null>(null);
  /**
   * The last ordinary question asked in this conversation, kept so a finished
   * answer can be offered an expansion into Deep Research
   * (`lib/deepResearchSuggestion.ts`).
   *
   * One record, not one per panel: a three-model comparison answers *one*
   * question, and the offer is about the question. It carries the
   * conversation it belongs to so the shells can ignore it after a switch,
   * rather than every conversation-change path having to remember to clear it.
   *
   * Never set for a send that was already deep research -- there is nothing to
   * expand -- which is also what keeps the offer away from its own result.
   */
  const [deepResearchSuggestionTurn, setDeepResearchSuggestionTurn] =
    useState<DeepResearchSuggestionTurn | null>(null);
  /**
   * Topics this conversation has already settled, as `conversationId::topic`.
   *
   * Dismissal and acceptance both land here, because both are an answer to
   * the offer: re-asking after either would be the app not listening. Held in
   * component state rather than storage on purpose -- the rule is "at least
   * for this conversation", and a durable record of what somebody declined is
   * more than this feature needs to know about them.
   */
  const [deepResearchResolvedTopics, setDeepResearchResolvedTopics] = useState<
    readonly string[]
  >([]);
  /**
   * Topics this page has already put the card on screen for, as
   * `conversationId::topicKey::promptId`.
   *
   * Written by the shells the moment the card appears, because that is the
   * only place that knows it did: the page holds the question and the access,
   * the shell holds the panel statuses that decide whether the answer is
   * finished. Carrying the promptId is what lets the same question asked
   * twice be told from the same question being looked at twice.
   */
  const [deepResearchOfferedTopics, setDeepResearchOfferedTopics] = useState<
    readonly string[]
  >([]);
  /**
   * Held from the press on "expand" until the send has been accepted or
   * refused, so the card's buttons are disabled for exactly that window and a
   * second click (or a re-render) cannot start a second run.
   */
  const [isDeepResearchExpanding, setIsDeepResearchExpanding] = useState(false);
  /* ------------------------------------------------------------------- */
  /* The web-search offer (lib/webSearchRetrySuggestion.ts)               */
  /* ------------------------------------------------------------------- */
  /**
   * The last question asked in this conversation, kept so an answer that could
   * not be current can be offered a re-run with web search on.
   *
   * Deliberately a *second* record beside `deepResearchSuggestionTurn` rather
   * than one shared one, because the two offers do not want the same turns:
   * this one is recorded for every ordinary send including the ones that had
   * search switched on (so the card can refuse them by name rather than by
   * having never heard of them), while the Deep Research record is skipped
   * entirely for a send that was already deep research.
   *
   * `searchExecuted` starts false and is corrected by `handleResponseComplete`
   * from the stream trailer's own metadata. False here therefore means "not
   * yet known to have searched", which is the safe direction: the offer is
   * withheld only on evidence that a search really ran, never on the switch
   * having been on.
   */
  const [webSearchSuggestionTurn, setWebSearchSuggestionTurn] =
    useState<WebSearchSuggestionTurn | null>(null);
  /**
   * Questions this conversation has settled, as `conversationId::topicKey`.
   *
   * Acceptance and dismissal both land here, for the same reason they do in
   * the Deep Research offer: both are an answer, and asking again after either
   * is the app not listening. Component state rather than storage -- the rule
   * is "at least for this conversation", and a durable record of what somebody
   * declined is more than this feature needs to know about them.
   */
  const [webSearchResolvedTopics, setWebSearchResolvedTopics] = useState<
    readonly string[]
  >([]);
  /** Questions this page has shown the card for, as `conversationId::topicKey::promptId`. */
  const [webSearchOfferedTopics, setWebSearchOfferedTopics] = useState<
    readonly string[]
  >([]);
  /**
   * Questions whose re-run failed, as `conversationId::topicKey`, each with
   * the reason the card has to distinguish.
   *
   * `blocked` is only ever reached from an observed refusal. There is no
   * workspace or administrator policy over web search in this deployment and
   * no endpoint that answers "would a search be allowed" without running one,
   * so the honest way to know is to have been refused: the server's own
   * `WEB_SEARCH_COST_UNBOUNDED` says the search cannot be authorized at all,
   * and anything else is a failure worth a retry button. Guessing it in
   * advance would mean either a probe on every offered question or a claim the
   * product cannot support.
   */
  const [webSearchFailedTopics, setWebSearchFailedTopics] = useState<
    readonly { key: string; reason: "error" | "blocked" }[]
  >([]);
  /**
   * Held from the press on the offer until the send has been accepted or
   * refused, so the card's buttons are disabled for exactly that window and a
   * second click (or a re-render) cannot start a second run.
   */
  const [isWebSearchRetrying, setIsWebSearchRetrying] = useState(false);
  /**
   * The same guard, readable synchronously.
   *
   * The state above is what disables the buttons; this is what makes the
   * handler refuse a second entry that arrives between the press and the
   * re-render. A disabled button is a rendering, and two clicks in the same
   * frame both see the old one.
   */
  const isWebSearchRetryingRef = useRef(false);
  /**
   * The send id the accepted offer produced, or null if it never got one.
   *
   * Cleared by the handler before it submits and written where a send is
   * accepted, so reading it straight after the await answers exactly one
   * question: did this press reach a payload at all? A send refused before
   * that point (preflight, credits, the model-settings barrier) leaves it
   * null, which is how the handler knows to show the retry state instead of
   * waiting forever for a completion that is not coming.
   *
   * Deliberately *not* cleared when the run finishes. It did that once, and
   * the result was that a fast refusal -- the server answering
   * `WEB_SEARCH_COST_UNBOUNDED` before the submit's promise settled -- looked
   * to the handler exactly like a send that had never happened, so the precise
   * `blocked` state the error path had just recorded was overwritten with a
   * generic `error` and the card offered a retry that could only be refused
   * again. The outcome record below is what tracks the run; this only records
   * that there was one.
   */
  const webSearchRetryPromptIdRef = useRef<string | null>(null);
  /**
   * Which models have reported back on the re-run, and what they reported.
   *
   * Three outcomes rather than a boolean, because "no model searched" and "no
   * model said whether it searched" are different facts. A turn reports
   * `WebSearchExecution` in its stream trailer; a turn that carries no trailer
   * at all -- an older server on a rolling deploy, a path that does not append
   * one -- has told us nothing, and reporting that as a failed search would
   * put an error card over an answer that may be perfectly good. So `searched`
   * and `refused` are recorded separately and silence is neither.
   */
  const webSearchRetryOutcomeRef = useRef<{
    promptId: string;
    conversationId: string;
    text: string;
    expected: number;
    reported: Set<string>;
    /** At least one model really ran a search. */
    searched: boolean;
    /** At least one model said, in so many words, that it did not. */
    refused: boolean;
    /** The server refused the search itself; see `WEB_SEARCH_COST_UNBOUNDED`. */
    blocked: boolean;
  } | null>(null);
  // The latest committed selection, readable synchronously by the send
  // barrier (state values close over stale renders inside async handlers).
  // Written by the central mutation below and kept aligned with React state
  // by the effect right after it.
  const latestModelSettingsRef = useRef<ModelSettingsSnapshot>({
    models: [],
    disabled: [],
  });
  const webSearchModeRef = useRef(webSearchMode);
  const pendingProfileIdRef = useRef(pendingProfileId);
  // A second press while the image-intent call is out is the same send.
  const imageIntentCheckPendingRef = useRef(false);
  // One serialized, coalescing PATCH queue per conversation. Never aborts an
  // in-flight write (an aborted fetch still commits server-side, which is
  // exactly the out-of-order overwrite this replaces) -- a newer change is
  // coalesced and written as the immediately next request instead. Replaced
  // wholesale on identity transitions so nothing queued by the previous
  // identity is ever written under the next one.
  const modelSettingsSyncQueueRef = useRef(
    createConversationModelSettingsSyncQueue()
  );
  useEffect(() => {
    latestModelSettingsRef.current = {
      models: selectedModels,
      disabled: disabledPanels,
    };
  }, [selectedModels, disabledPanels]);
  useEffect(() => {
    webSearchModeRef.current = webSearchMode;
  }, [webSearchMode]);
  useEffect(() => {
    pendingProfileIdRef.current = pendingProfileId;
  }, [pendingProfileId]);

  // ---- Project workspace -------------------------------------------------
  // The project a not-yet-created Chat will be created in. Sent in the create
  // request, so the conversation belongs to its project before its first
  // answer; product and Assistant pin are untouched.
  const [pendingProjectId, setPendingProjectId] = useState<string | null>(null);
  const pendingProjectIdRef = useRef(pendingProjectId);
  useEffect(() => {
    pendingProjectIdRef.current = pendingProjectId;
  }, [pendingProjectId]);
  // What the server last said about the open conversation's project. The list
  // row and the URL are hints; this (read with the conversation) wins.
  const [serverConversationProject, setServerConversationProject] = useState<{
    conversationId: string;
    projectId: string | null;
  } | null>(null);
  const workspaceSearchParams = useSearchParams();
  const projectRoute = useMemo(
    () => parseProjectWorkspaceRoute(workspaceSearchParams),
    [workspaceSearchParams]
  );
  const projectsAvailable = !isGuestMode && Boolean(sessionUserId);
  // The pane lives on the Chat route; the project id in the URL is a request
  // that the pane's own owner-checked reads answer, never a grant.
  const activeProjectRoute = projectsAvailable && mountedSurface === "chat" && routeSurface === "chat" ? projectRoute : null;
  const openProjectWorkspace = useCallback(
    (route: ProjectWorkspaceRoute | null, mode: "push" | "replace" = "push") => {
      if (route && routeSurface !== "chat") {
        // From Review or a continuation the workspace opens on the Chat route.
        router.push(`${CHAT_WORKSPACE_PATH}${projectWorkspaceSearch(route, "")}`);
        return;
      }
      const search = projectWorkspaceSearch(route, window.location.search);
      const href = `${window.location.pathname}${search}${window.location.hash}`;
      if (mode === "replace") window.history.replaceState(window.history.state, "", href);
      else window.history.pushState(window.history.state, "", href);
    },
    [router, routeSurface]
  );
  const projectChatId = currentChatId ?? pendingCreatedDraftScope?.id ?? null;
  const effectiveProjectId = !projectsAvailable
    ? null
    : projectChatId
      ? serverConversationProject?.conversationId === projectChatId
        ? serverConversationProject.projectId
        : conversations.find((conversation) => conversation.id === projectChatId)?.projectId ?? null
      : pendingProjectId;
  const projectScope = useProjectChatScopeState({
    enabled: projectsAvailable,
    projectId: effectiveProjectId,
    openWorkspace: openProjectWorkspace,
  });
  const projectReferenceRefsRef = useRef<string[]>([]);
  useEffect(() => {
    projectReferenceRefsRef.current = projectScope.references.map((hit) => hit.ref);
  }, [projectScope.references]);
  useEffect(() => {
    const onMoved = (event: Event) => {
      const detail = (event as CustomEvent<ConversationProjectChangedDetail>).detail;
      if (!detail?.conversationId) return;
      setConversations((rows) =>
        rows.map((row) => (row.id === detail.conversationId ? { ...row, projectId: detail.projectId } : row))
      );
      setServerConversationProject({ conversationId: detail.conversationId, projectId: detail.projectId });
    };
    window.addEventListener(CONVERSATION_PROJECT_CHANGED_EVENT, onMoved);
    return () => window.removeEventListener(CONVERSATION_PROJECT_CHANGED_EVENT, onMoved);
  }, []);
  const comparisonCompletionsRef = useRef<Map<string, Set<string>>>(new Map());
  const comparisonTrackedRef = useRef<Set<string>>(new Set());
  const localComparisonResponsesRef = useRef<
    Map<string, Map<string, string>>
  >(new Map());
  const latestLocalComparisonPromptRef = useRef<string | null>(null);
  const localComparisonQuestionsRef = useRef<Map<string, string>>(new Map());
  const promptCountsRef = useRef<Map<string, number>>(new Map());
  const comparisonPresetAppliedRef = useRef(false);
  const comparisonPresetRequestedRef = useRef(false);
  const comparisonPreflightInFlightRef = useRef(false);
  /**
   * What each run would need in order to re-prepare its §10 context, keyed by
   * prompt id. A panel that is refused for drift knows only its own model, and
   * the whole point of the recovery is that the run moves to one new snapshot
   * together -- so the set, the conversation and the prompt live here, where
   * the send that created them is.
   */
  const contextRepreflightInputsRef = useRef(
    new Map<
      string,
      ChatContextPreparationInput
    >()
  );
  /**
   * One re-preparation per run, however many of its panels ask. Three
   * concurrent preparations would hand the three panels three snapshots,
   * which is precisely what sharing a bundle exists to prevent.
   */
  const contextRepreflightRef = useRef(
    createSharedPendingRequest<string | null>()
  );

  /**
   * §10's `repreflight_all`, and the single-model `retry_after_preflight`
   * alongside it -- they are the same call once the set is known.
   *
   * This never re-runs the *admission* preflight. The refused request never
   * reached `acquireChatAccess`, so the slot the aggregate preflight reserved
   * for that panel is still unspent; asking for a fresh admission would
   * reserve a second set of slots for a run that already has one. Only the
   * context is prepared again.
   */
  const handleContextBundleStale = useCallback(
    async ({ promptId }: { promptId: string | null; modelId: string }) => {
      if (!promptId) return null;
      const inputs = contextRepreflightInputsRef.current.get(promptId);
      if (!inputs) return null;
      return contextRepreflightRef.current.run(promptId, () =>
        prepareChatContextBundle(inputs)
      );
    },
    []
  );
  // Auto-title generation: keyed by comparisonId (the promptId ChatApp
  // instances report back on completion) so handleResponseComplete can look
  // up which chat a first-turn response belongs to without needing its own
  // chatId parameter. titleRequestSentRef guarantees exactly one generation
  // request per conversation even when several model panels each report
  // completion for the same first-turn promptId.
  const firstTurnTitleTrackingRef = useRef<
    Map<string, { chatId: string; interimTitle: string; firstPromptText: string }>
  >(new Map());
  const titleRequestSentRef = useRef<Set<string>>(new Set());

  // One shared verification surface for the whole page: the shells decide
  // *where* it appears (rail slot on desktop, modal bottom sheet on mobile),
  // this page only ever asks for a token for a user-initiated action.
  const { requestToken: requestGuestVerificationToken } = useGuestVerification();
  const accountUsage = useUserUsage(!isGuestMode);

  // The refs above are only ever written live by handleResponseComplete, so
  // a page reload restores the visible messages (and re-enables the button,
  // since panel status is derived from the restored message status) but
  // leaves these refs empty -- clicking Quick difference summary right
  // after a refresh then silently no-ops instead of sending a request.
  // Rebuild the latest turn from the same guest_messages_* localStorage the
  // panels themselves load from, whenever the active guest chat (re)loads.
  useEffect(() => {
    if (!isGuestMode || !currentChatId) return;
    if (typeof window === "undefined") return;

    let latestUserMessage: { id: string; content: string } | null = null;
    const responses = new Map<string, string>();

    for (const modelId of selectedModels) {
      const raw = window.localStorage.getItem(
        `guest_messages_${currentChatId}_${modelId}`
      );
      if (!raw) continue;
      let stored: unknown;
      try {
        stored = JSON.parse(raw);
      } catch {
        continue;
      }
      if (!Array.isArray(stored) || stored.length < 2) continue;

      const lastMessage = stored[stored.length - 1] as
        | { role?: unknown; status?: unknown; content?: unknown }
        | undefined;
      const secondLastMessage = stored[stored.length - 2] as
        | { id?: unknown; role?: unknown; content?: unknown }
        | undefined;

      if (
        lastMessage?.role === "assistant" &&
        lastMessage.status === "normal" &&
        typeof lastMessage.content === "string" &&
        lastMessage.content.trim() &&
        secondLastMessage?.role === "user" &&
        typeof secondLastMessage.id === "string" &&
        typeof secondLastMessage.content === "string"
      ) {
        responses.set(modelId, lastMessage.content);
        latestUserMessage = { id: secondLastMessage.id, content: secondLastMessage.content };
      }
    }

    if (!latestUserMessage || responses.size < 2) return;
    localComparisonQuestionsRef.current.set(latestUserMessage.id, latestUserMessage.content);
    localComparisonResponsesRef.current.set(latestUserMessage.id, responses);
    latestLocalComparisonPromptRef.current = latestUserMessage.id;
  }, [currentChatId, isGuestMode, selectedModels]);
  const maxSelectableModels = isGuestMode
    ? APP_DEFAULTS.maxGuestSelectedModels
    : accountUsage?.limits.maxModels || APP_DEFAULTS.maxSelectedModels;
  // Server-authoritative: mirrors the exact day-bucket acquireChatAccess
  // enforces, refreshed after every completed response (see
  // refreshGuestUsage below) instead of a client-only counter that could
  // show "plenty left" while the server's real bucket was already spent.
  const [guestUsage, setGuestUsage] = useState<{
    used: number;
    limit: number;
    resetsAt?: string | null;
    // Spendable guest credits and the monthly AI Review trial, both read from
    // the same server buckets that will actually be enforced -- so the rail
    // can distinguish "out of credits" from "trial already used" instead of
    // guessing, and can never offer a run the server would refuse.
    creditsAvailable: number | null;
    aiReviewTrial: { limit: number; used: number; remaining: number } | null;
  } | null>(null);
  const guestMessageCount = guestUsage?.used ?? 0;
  const MAX_GUEST_MESSAGES = guestUsage?.limit ?? APP_DEFAULTS.maxGuestMessages;
  const refreshGuestUsage = useCallback(() => {
    if (!isGuestMode) return;
    fetch("/api/user/guest-usage", { cache: "no-store" })
      .then((res) =>
        // The error body is read and discarded rather than left unread; see
        // lib/discardResponseBody.ts. This is the call that made it visible:
        // with the database unreachable this endpoint answers 500, and /chat
        // then never reached network idle again.
        res.ok ? res.json() : discardResponseBody(res).then(() => null)
      )
      .then((data) => {
        if (data && typeof data.used === "number" && typeof data.limit === "number") {
          setGuestUsage({
            used: data.used,
            limit: data.limit,
            resetsAt: typeof data.resetsAt === "string" ? data.resetsAt : null,
            creditsAvailable:
              typeof data.creditsAvailable === "number"
                ? data.creditsAvailable
                : null,
            aiReviewTrial:
              data.aiReviewTrial &&
              typeof data.aiReviewTrial.limit === "number" &&
              typeof data.aiReviewTrial.remaining === "number"
                ? data.aiReviewTrial
                : null,
          });
        }
      })
      .catch(() => {
        // Keep the last known snapshot; the next successful refresh (after
        // the next response, or the periodic one below) will correct it.
      });
  }, [isGuestMode]);
  const currentAccessPlan = isGuestMode ? "Guest" : accountUsage?.plan ?? "Free";
  // Whether a composer send here asks the image-intent model first and hands
  // an image request to the image workspace (lib/chatImageIntent.ts). The
  // send gate in `handleGlobalSubmit` reads this answer.
  const imageIntentRoutedOnSend =
    inConversationImagesAllowed &&
    chatImageIntentEnabled &&
    !isGuestMode &&
    imageGenerationEnabled &&
    planAllowsImageGeneration(accountUsage?.plan ?? "Free") &&
    mountedSurface === "chat";
  const imageAutoOffered = imageIntentRoutedOnSend && imageCatalog.models.some(model => !model.disabledReason);
  const imageAutoScopeRef = useRef<object>(null);
  useLayoutEffect(() => {
    imageAutoScopeRef.current = composerImageAuto && imageAutoOffered ? {} : null;
    return () => { imageAutoScopeRef.current = null; };
  }, [composerImageAuto, imageAutoOffered, identityKey, currentChatId, inputValue, attachments]);
  const changeComposerImageAuto = (enabled: boolean) => {
    setComposerImageModelIds(enabled ? "auto" : []);
  };
  const planLockedModelIds = useMemo(
    () =>
      selectedModels.filter((modelId) => {
        const model = getModel(modelId);
        return Boolean(model && !canUseModelWithPlan(currentAccessPlan, model));
      }),
    [currentAccessPlan, getModel, selectedModels]
  );
  const effectiveDisabledPanels = useMemo(
    () => uniqueStrings([...disabledPanels, ...planLockedModelIds]),
    [disabledPanels, planLockedModelIds]
  );
  const activeModelCount = selectedModels.filter(
    (modelId) => !effectiveDisabledPanels.includes(modelId)
  ).length;

  // Mirrors ChatInput's own estimate (via the shared lib/webSearchCredits.ts
  // helper) so the guest daily-credit gate and display reflect each selected
  // model's real weighted cost (Standard=1, Advanced=4, Premium=8, ...) plus
  // any native-web-search surcharge, instead of a flat 1-per-model count,
  // which let combinations of higher-tier/search-surcharged models pass this
  // client-side check while the server's weighted day-credit bucket still
  // rejected them.
  const estimateWeightedRequestCredits = useCallback(
    (text: string, attachments: ChatAttachment[]) => {
      const textParts = [
        text,
        ...attachments
          .filter((attachment) => attachment.kind === "text" && attachment.data)
          .map((attachment) => attachment.data || ""),
      ];
      const textBytes = new TextEncoder().encode(textParts.join("\n\n")).byteLength;
      const binaryAttachmentTokens =
        attachments.filter((attachment) => attachment.kind === "file").length * 16_000;
      const estimatedInputTokens = Math.max(
        1,
        Math.ceil(textBytes / 4) + binaryAttachmentTokens
      );
      const activeModels = selectedModels
        .filter((modelId) => !effectiveDisabledPanels.includes(modelId))
        .map((modelId) => AVAILABLE_MODELS.find((item) => item.id === modelId))
        .filter((model): model is AiModel => Boolean(model));
      return estimateRequestCredits({
        models: activeModels,
        estimatedInputTokens,
        webSearchMode,
        backendReadiness: webSearchBackendReadiness,
      }).totalEstimatedCredits;
    },
    [
      AVAILABLE_MODELS,
      effectiveDisabledPanels,
      selectedModels,
      webSearchMode,
      webSearchBackendReadiness,
    ]
  );

  const isInitialSelectedRef = useRef(false);
  const guestCarryoverAppliedRef = useRef(false);
  const guestBootstrapAppliedRef = useRef(false);
  const currentChatIdRef = useRef(currentChatId);
  // Only the newest selection intent may apply an asynchronous surface read.
  // A new blank/image intent also invalidates reads when the id stays null.
  const conversationSelectionTicketRef = useRef(0);
  const conversationNavigationAttemptRef = useRef(0);
  const blankChatCapabilityRequestRef = useRef(0);
  const blankChatDefaultModeOverrideRef = useRef<{
    identityKey: string;
    selectionTicket: number;
    mode: "manual" | "auto";
  } | null>(null);
  const newChatAutoPreparationRef = useRef<{
    identityKey: string;
    selectionTicket: number;
    requestSeq: number;
    draft: {
      text: string;
      attachments: ChatAttachment[];
    };
    sendAuthority?: BlankChatAutoSendAuthority;
    promise: Promise<boolean>;
  } | null>(null);
  const newChatAutoDraftSendRef = useRef<{
    identityKey: string;
    selectionTicket: number;
    promise: Promise<BlankChatAutoSendAuthority | null>;
  } | null>(null);
  const newChatAutoUnknownRef = useRef<{
    identityKey: string;
    selectionTicket: number;
  } | null>(null);
  const storedSelectionModeUnknownRef = useRef<{
    identityKey: string;
    selectionTicket: number;
    conversationId: string;
  } | null>(null);
  const [selectionModeUnknown, setSelectionModeUnknown] = useState<{
    identityKey: string;
    conversationId: string | null;
  } | null>(null);
  const selectionModeRequestSeqRef = useRef(0);
  const selectionModeChangeRef = useRef<
    (next: boolean, sendAuthority?: BlankChatAutoSendAuthority) => Promise<boolean>
  >(async () => false);
  const committedAutoSendScopeRef = useRef<{
    identityKey: string | null;
    conversationId: string | null;
    selectionMode: "manual" | "auto";
    selectionTicket: number;
    mountedSurface: "workspace" | "continuation" | "chat";
  } | null>(null);
  useLayoutEffect(() => {
    const owner = newChatAutoPreparationRef.current?.sendAuthority;
    if (owner?.freshLocation && (
      owner.selectionTicket !== conversationSelectionTicketRef.current ||
      !sameStringList(owner.modelIds, latestModelSettingsRef.current.models) ||
      !sameStringList(owner.disabledIds, latestModelSettingsRef.current.disabled)
    )) owner.freshLocation.cancelUnlessHandedOff();
    committedAutoSendScopeRef.current = {
      identityKey,
      conversationId: currentChatId,
      selectionMode,
      selectionTicket: conversationSelectionTicketRef.current,
      mountedSurface,
    };
  });
  const clearPendingCreatedChatIfOwned = useCallback(
    (conversationId: string, ownerIdentityKey: string | null) => {
      const pending = pendingCreatedChatRef.current;
      if (pending?.id === conversationId &&
          pending.identityKey === ownerIdentityKey) {
        pendingCreatedChatRef.current = null;
        setPendingCreatedDraftScope((current) =>
          current?.id === conversationId && current.identityKey === ownerIdentityKey
            ? null
            : current
        );
      }
    },
    [setPendingCreatedDraftScope]
  );

  useLayoutEffect(() => {
    conversationNavigationAttemptRef.current = allocateConversationNavigationAttempt();
    pendingCreatedChatRef.current = null;
    newChatAutoPreparationRef.current = null;
    newChatAutoDraftSendRef.current = null;
    newChatAutoUnknownRef.current = null;
    guestAutoCapabilityRef.current = null;
    blankChatDefaultModeOverrideRef.current = null;
    storedSelectionModeUnknownRef.current = null;
    selectionModeRequestSeqRef.current += 1;
    blankChatCapabilityRequestRef.current += 1;
    return () => {
      conversationNavigationAttemptRef.current = allocateConversationNavigationAttempt();
      pendingCreatedChatRef.current = null;
      newChatAutoPreparationRef.current?.sendAuthority?.freshLocation?.cancelUnlessHandedOff();
      newChatAutoPreparationRef.current = null;
      newChatAutoDraftSendRef.current = null;
      newChatAutoUnknownRef.current = null;
      guestAutoCapabilityRef.current = null;
      blankChatDefaultModeOverrideRef.current = null;
      storedSelectionModeUnknownRef.current = null;
      selectionModeRequestSeqRef.current += 1;
      blankChatCapabilityRequestRef.current += 1;
    };
  }, [identityKey]);

  useEffect(() => {
    currentChatIdRef.current = currentChatId;
  }, [currentChatId]);

  useEffect(() => {
    const request = (blankChatCapabilityRequestRef.current += 1);
    const selectionTicket = conversationSelectionTicketRef.current;
    if (
      mountedSurface !== "chat" ||
      !identityKey ||
      (!isGuestMode && currentChatId !== null) ||
      (isGuestMode && currentChatId !== null &&
        !isGuestConversationId(currentChatId)) ||
      !isInitialConversationResolved
    ) {
      return;
    }

    void fetch("/api/products/chat/capabilities", { cache: "no-store" })
      .then(async (response) => {
        const data = response.ok
          ? await response.json().catch(() => null)
          : await discardResponseBody(response).then(() => null);
        if (
          request !== blankChatCapabilityRequestRef.current ||
          selectionTicket !== conversationSelectionTicketRef.current ||
          (!isGuestMode && currentChatIdRef.current !== null) ||
          (isGuestMode && currentChatIdRef.current !== null &&
            !isGuestConversationId(currentChatIdRef.current))
        ) return;
        const guestAuthority = isGuestMode &&
          typeof data?.guestAutoCapability === "string"
          ? data.guestAutoCapability
          : null;
        const guestAutoContract = !isGuestMode ||
          data?.guestAuto?.attachmentSupport === "manual_only";
        const offered = data?.autoSelection?.offered === true &&
          guestAutoContract &&
          (!isGuestMode || Boolean(guestAuthority));
        storeGuestAutoCapability(isGuestMode && offered ? guestAuthority : null);
        setAutoSelectionOffered(offered);
        // A blank Tomverse Chat defaults to Smart Adaptive when the server
        // confirms the current account is eligible. This is display intent,
        // not routing authority: first Send still has to create the owned Chat
        // with its confirmed canonical selectionMode before routing an answer.
        const explicitOverride = blankChatDefaultModeOverrideRef.current;
        const preferredMode = explicitOverride?.identityKey === identityKey &&
          explicitOverride.selectionTicket === selectionTicket
            ? explicitOverride.mode
            : offered
              ? "auto"
              : "manual";
        const nextMode = preferredMode === "auto" && !offered
          ? "manual"
          : preferredMode;
        selectionModeRef.current = nextMode;
        setSelectionMode(nextMode);
        const targetGuestConversationId = currentChatIdRef.current;
        if (
          isGuestMode &&
          targetGuestConversationId &&
          isGuestConversationId(targetGuestConversationId) &&
          // A temporarily unavailable capability must not erase a stored Auto
          // preference. It remains inactive until a later exact read offers it.
          (offered || preferredMode === "manual")
        ) {
          setConversations((current) => current.map((conversation) =>
            conversation.id === targetGuestConversationId
              ? { ...conversation, selectionMode: nextMode }
              : conversation
          ));
        }
      })
      .catch(() => {
        if (
          request === blankChatCapabilityRequestRef.current &&
          selectionTicket === conversationSelectionTicketRef.current &&
          ((!isGuestMode && currentChatIdRef.current === null) ||
            (isGuestMode && (currentChatIdRef.current === null ||
              isGuestConversationId(currentChatIdRef.current))))
        ) {
          invalidateGuestAutoCapability();
          selectionModeRef.current = "manual";
          setSelectionMode("manual");
        }
      });
  }, [
    currentChatId,
    blankChatCapabilityRevision,
    identityKey,
    isInitialConversationResolved,
    mountedSurface,
    isGuestMode,
    invalidateGuestAutoCapability,
    storeGuestAutoCapability,
  ]);

  /* --------------------------------------------------------------------- */
  /* Identity namespace                                                     */
  /* --------------------------------------------------------------------- */
  // `identityNamespace` and `identityKey` are declared with the session above:
  // the composer's drafts are scoped by identity, and that hook runs long
  // before this point in the file.
  const identityNamespaceRef = useRef<IdentityNamespace>(identityNamespace);
  const appliedIdentityKeyRef = useRef<string | null>(null);
  // Ids this identity has already been refused. Kept so a stale selection is
  // recovered from once instead of being retried by every panel forever.
  const staleConversationIdsRef = useRef<Set<string>>(new Set());
  // The guest conversation that was open at sign-in. Only the *selection* is
  // released by the transition below; the guest transcript itself stays in
  // localStorage so the import modal can still offer it.
  const guestSelectionAtSignInRef = useRef<string | null>(null);
  // showToast is declared further down (it needs the toast timer state), and
  // the recovery path above has to be declared before the effects that call
  // it, so it reaches the notifier through this ref rather than by ordering.
  const showToastRef = useRef<
    ((message: string, tone: AppToast["tone"]) => void) | null
  >(null);
  // A durable Message can lose dispatch authority after it is saved. Keep
  // only the opaque (identity, conversation, turn id) disposition here -- never the
  // prompt, admission token or context bundle -- so returning to that exact
  // conversation can explain what happened without replaying a provider
  // request. This state is tab-local and cleared at every identity boundary.
  const savedQuestionNotSentKeysRef = useRef<Set<string>>(new Set());
  const [savedQuestionNotSentRevision, setSavedQuestionNotSentRevision] = useState(0);

  const belongsToCurrentIdentity = useCallback(
    (id: string | null | undefined) =>
      conversationIdBelongsToIdentity(id, identityNamespaceRef.current) &&
      !staleConversationIdsRef.current.has(id as string),
    []
  );

  /**
   * The only id an account API may be given.
   *
   * Returns null -- and the caller skips the request -- whenever the id does
   * not belong to the identity in effect. The server's ownership check is
   * untouched and remains the actual boundary; this is the client refusing to
   * send a request it already knows is wrong.
   */
  const accountConversationId = useCallback(
    (id: string | null | undefined) => {
      if (identityNamespaceRef.current.kind !== "account") return null;
      if (belongsToCurrentIdentity(id)) return id as string;
      if (id) {
        console.warn(
          JSON.stringify({
            event: "chat_conversation_id_namespace_violation",
            reason: isGuestConversationId(id) ? "guest_id" : "stale_id",
          })
        );
      }
      return null;
    },
    [belongsToCurrentIdentity]
  );

  // Runs before every passive effect in the same commit -- including the
  // session bootstrap and the conversation restore further down -- so the
  // stale id is gone before anything can call an account API with it.
  useLayoutEffect(() => {
    const nextKey = identityNamespaceKey(identityNamespace);
    if (identityNamespace.kind === "unresolved") return;
    if (appliedIdentityKeyRef.current === nextKey) return;

    const transition = describeIdentityTransition(
      appliedIdentityKeyRef.current === null
        ? null
        : identityNamespaceRef.current,
      identityNamespace
    );
    identityNamespaceRef.current = identityNamespace;
    appliedIdentityKeyRef.current = nextKey;
    bindSavedQuestionNotSentOwner(
      savedQuestionNotSentKeysRef.current,
      typeof window === "undefined" ? null : window.sessionStorage,
      nextKey
    );
    // First resolution of a freshly mounted tab: there is no previous identity
    // to have carried anything over from, and the restore effect below still
    // validates the saved id against this account's own conversation list.
    if (transition.initial) return;

    // Auto authority belongs to the authenticated account and conversation.
    // Never display the previous identity's stored mode or blank capability
    // while the new identity is still resolving its own server decision.
    selectionModeRef.current = "manual";
    setSelectionMode("manual");
    setAutoSelectionOffered(false);
    setGuestAutoCapabilityReady(false);
    setSelectionModePending(false);

    // Anything the previous identity had in flight or queued belongs to that
    // identity. A queued model-settings PATCH fired after this point would
    // aim the old conversation at the new account's API, so the whole sync
    // queue is replaced. A request already on the wire is left to finish --
    // it was authorized under the identity that issued it, and abandoning
    // its result here cannot make it un-happen server-side.
    modelSettingsSyncQueueRef.current =
      createConversationModelSettingsSyncQueue();
    staleConversationIdsRef.current.clear();
    clearSavedQuestionNotSentKeys(
      savedQuestionNotSentKeysRef.current,
      typeof window === "undefined" ? null : window.sessionStorage
    );
    pendingDurableUndispatchedTurnsRef.current.clear();
    // Panel transcripts and their in-flight runs are held per (identity,
    // conversation, model) so they survive a conversation switch
    // (lib/chatStreamRuntime.ts). Surviving an *identity* change is a
    // different thing entirely: nothing in this tab may still be writing the
    // previous identity's answer into memory, so those keys are dropped and
    // their runs aborted. Guest transcripts in localStorage are untouched --
    // the import modal still needs them.
    releaseChatRuntimeForOtherIdentities(
      chatRuntimeIdentityKey(
        identityNamespace.kind === "guest"
          ? { kind: "guest" }
          : { kind: "account", userId: identityNamespace.userId }
      )
    );

    const carriedId = currentChatIdRef.current;
    if (transition.guestToAccount && typeof window !== "undefined") {
      // The account import endpoint creates Review conversations. Guest Chat
      // has its own local namespace and must never be silently converted into
      // Review merely because the user signed in from `/chat`.
      guestSelectionAtSignInRef.current =
        guestWorkspaceProduct === "review"
          ? carriedId ??
            window.sessionStorage.getItem(GUEST_ACTIVE_CHAT_STORAGE_KEY)
          : window.sessionStorage.getItem(GUEST_ACTIVE_CHAT_STORAGE_KEY);
    }

    const retainedId = selectionAfterIdentityTransition(carriedId, transition);
    if (retainedId !== carriedId) {
      conversationSelectionTicketRef.current = allocateConversationSelectionTicket();
      currentChatIdRef.current = retainedId;
      setCurrentChatId(retainedId);
      setPromptPayload(null);
      // The saved id is written for *this* tab's restore. It belongs to the
      // identity that wrote it, so it must not survive into the next one --
      // the guest transcript it points at is untouched in localStorage.
      if (!retainedId && typeof window !== "undefined") {
        window.sessionStorage.removeItem(guestActiveChatStorageKey);
      }
    }
  }, [guestActiveChatStorageKey, guestWorkspaceProduct, identityNamespace]);

  /**
   * Releases a selection the current identity turned out not to be able to
   * open, without destroying anything the user might still want.
   *
   * The server's 403 stands: a conversation that genuinely belongs to someone
   * else is never opened by this path, and nothing is retried. What changes is
   * only the client's own selection -- drafts, guest transcripts and the guest
   * import snapshot are all left alone.
   */
  // Neither shell may be handed an id from another identity: each comparison
  // panel loads its own history from it, so one stale id becomes one 403 per
  // panel. Derived from the reactive namespace rather than the ref so it is
  // already null on the render that follows an identity change.
  const shellConversationId = useMemo(
    () =>
      conversationIdBelongsToIdentity(currentChatId, identityNamespace)
        ? currentChatId
        : null,
    [currentChatId, identityNamespace]
  );

  const recoverFromStaleConversation = useCallback(
    (conversationId: string, options?: { silent?: boolean }) => {
      if (staleConversationIdsRef.current.has(conversationId)) return;
      staleConversationIdsRef.current.add(conversationId);
      console.warn(
        JSON.stringify({
          event: "chat_stale_conversation_released",
          reason: isGuestConversationId(conversationId)
            ? "guest_id_in_account_namespace"
            : "conversation_forbidden",
        })
      );
      setConversations((previous) =>
        previous.filter((conversation) => conversation.id !== conversationId)
      );
      if (currentChatIdRef.current === conversationId) {
        conversationSelectionTicketRef.current = allocateConversationSelectionTicket();
        currentChatIdRef.current = null;
        setCurrentChatId(null);
        // A new chat starts with no assistant. Carrying the last one over
        // would make a profile sticky without anyone choosing that, and the
        // user would not see which conversation it followed them into.
        setAssistantProfile(null);
        setPendingProfileId(null);
        setPromptPayload(null);
      }
      // Readiness must resolve on every path out of here, or the model
      // selector and the mobile summary skeleton stay stuck forever.
      setIsInitialConversationResolved(true);
      if (!options?.silent) {
        showToastRef.current?.(t("chat.conversationUnavailableSwitched"), "info");
      }
    },
    [t]
  );

  /**
   * True when a failed account request means "this id is not openable by the
   * identity in effect". Only 403 CONVERSATION_FORBIDDEN counts: a locked
   * conversation (423) and a rate limit are different answers with different
   * ways out, and neither releases the selection.
   */
  const isStaleConversationResponse = (
    status: number,
    code: unknown
  ) => status === 403 && code === "CONVERSATION_FORBIDDEN";

  // One-time cleanup for browsers that still have the old Private Mode flag
  // set from before the feature was removed -- must never be restored from.
  useEffect(() => {
    if (typeof window === "undefined") return;
    window.sessionStorage.removeItem(PRIVATE_MODE_STORAGE_KEY);
  }, []);

  // Consumes the "log in and continue this conversation" CTA's intent flag
  // (see lib/guestImport.ts) after a fresh, full-page login redirect lands
  // back here. The effect itself is defined further down (right after
  // handleSelectConversation, which it calls, is declared -- referencing it
  // from up here would be a forward reference the React Compiler rejects).
  // This ref still lives here so the guest-bootstrap/carryover effects
  // below, which only read it, can bail out without needing to know
  // anything else about the import flow.
  const pendingGuestImportRef = useRef(false);

  // Generic (non-CTA) login: if this browser has any guest conversation
  // data at all, offer the one-time import choice modal. Skipped entirely
  // when the CTA-path effect (further down) already claimed this mount (it
  // either already imported, or found nothing to import for that one
  // specific conversation -- either way, offering the broader "import
  // everything" modal on the same login would be a confusing double
  // prompt).
  const [isGuestImportModalOpen, setIsGuestImportModalOpen] = useState(false);
  const [guestImportCandidates, setGuestImportCandidates] = useState<GuestConversationSummary[]>([]);
  const [guestImportDefaultId, setGuestImportDefaultId] = useState<string | null>(null);

  useEffect(() => {
    if (isGuestMode || !sessionUserId || !isUserSettingsLoaded) return;
    if (pendingGuestImportRef.current) return;
    if (typeof window === "undefined") return;
    if (window.localStorage.getItem(GUEST_IMPORT_SEEN_KEY) === "1") return;

    const importable = listImportableGuestConversations();
    if (importable.length === 0) return;

    queueMicrotask(() => {
      setGuestImportCandidates(importable);
      // The identity transition released the *selection* but stashed which
      // guest conversation it was, precisely so this modal can still default
      // to it. The transcript itself was never touched.
      setGuestImportDefaultId(
        guestSelectionAtSignInRef.current ??
          window.sessionStorage.getItem(GUEST_ACTIVE_CHAT_STORAGE_KEY)
      );
      setIsGuestImportModalOpen(true);
    });
  }, [isGuestMode, sessionUserId, isUserSettingsLoaded]);

  const openGuestImportPicker = useCallback(() => {
    const importable = listImportableGuestConversations();
    setGuestImportCandidates(importable);
    setGuestImportDefaultId(
      guestSelectionAtSignInRef.current ??
        (typeof window !== "undefined"
          ? window.sessionStorage.getItem(GUEST_ACTIVE_CHAT_STORAGE_KEY)
          : null)
    );
    setIsGuestImportModalOpen(true);
  }, []);

  const closeGuestImportModal = useCallback((markSeen: boolean) => {
    if (markSeen && typeof window !== "undefined") {
      window.localStorage.setItem(GUEST_IMPORT_SEEN_KEY, "1");
    }
    setIsGuestImportModalOpen(false);
    // Skipping or dismissing the import is a decision, so the tab must end up
    // somewhere: with no account conversation selected that is the welcome
    // screen, and readiness has to resolve or the model selector and the
    // mobile summary skeleton stay disabled for the rest of the session.
    setIsInitialConversationResolved(true);
  }, []);

  // Gated on isInitialConversationResolved so this doesn't run before the
  // welcome-vs-restore decision below has had a chance to read the saved
  // id: currentChatId starts out null on every mount (restored or not)
  // until that decision resolves it, and this effect would otherwise wipe
  // the very value that decision needs to read.
  useEffect(() => {
    if (typeof window === "undefined" || !isInitialConversationResolved) return;
    if (!currentChatId) {
      window.sessionStorage.removeItem(activeConversationStorageKey);
      return;
    }
    window.sessionStorage.setItem(activeConversationStorageKey, currentChatId);
  }, [activeConversationStorageKey, currentChatId, isInitialConversationResolved]);

  useEffect(() => {
    if (!isGuestPreviewEntry) return;

    localStorage.setItem("tomverse_sidebar_organizer_v1", "collapsed");
    window.dispatchEvent(new Event("tomverse-sidebar-organizer-change"));
  }, [isGuestPreviewEntry]);

  const clampSelectedModels = useCallback(
    (models: string[]) =>
      Array.from(new Set(models))
        .map((modelId) =>
          resolveSelectableModelId(
            modelId,
            (candidateId) => getModel(candidateId) ?? getStaticModel(candidateId)
          )
        )
        .filter((modelId): modelId is string => Boolean(modelId))
        .filter((modelId, index, resolved) => resolved.indexOf(modelId) === index)
        .filter(isEnabledModelId)
        .slice(0, APP_DEFAULTS.maxSelectedModels),
    [getModel, isEnabledModelId]
  );

  const clampGuestSelectedModels = useMemo(
    () => createGuestSelectionClamp(guestCatalogue),
    [guestCatalogue]
  );
  const clampGuestWorkspaceSelectedModels = useCallback(
    (models: string[]) => {
      const clamped = clampGuestSelectedModels(models);
      return guestWorkspaceProduct === "chat" ? clamped.slice(0, 1) : clamped;
    },
    [clampGuestSelectedModels, guestWorkspaceProduct]
  );

  // Same resolver, same lead model and same catalogue the first render used,
  // so re-deriving this here can only ever reproduce the value already on
  // screen -- never replace it with a different model count.
  const guestDefaultSelectedModels = useMemo(
    () => {
      return clampGuestWorkspaceSelectedModels(
        resolveGuestDefaultSelectedModels({
          isEligible: guestCatalogue.isDefaultEligible,
          leadModelId: guestDefaultModelId,
          resolveReplacement: guestCatalogue.resolveReplacement,
          trio: guestBrandTrioModelIds,
        })
      );
    },
    [
      clampGuestWorkspaceSelectedModels,
      guestBrandTrioModelIds,
      guestCatalogue,
      guestDefaultModelId,
    ]
  );

  const isNewAccountEligibleModel = useCallback(
    (modelId: string) => {
      const model = getModel(modelId);
      return Boolean(
        model?.enabled &&
          canUseModelWithPlan("Free", model) &&
          getModelUsageProfile(model).category === "Standard"
      );
    },
    [getModel]
  );

  // Shown the first time a freshly created account loads chat, so a new
  // signed-in user starts with the same 3-model side-by-side comparison a
  // guest already sees instead of a single panel. The same resolver, lineup
  // and lead as guestDefaultSelectedModels above -- including a retired
  // member's successor -- just checked against "Free" (every guest-eligible
  // model is Free-eligible too).
  const newAccountDefaultSelectedModels = useMemo(
    () =>
      clampSelectedModels(
        resolveGuestDefaultSelectedModels({
          isEligible: createDefaultLineupEligibilityCheck(getModel, isNewAccountEligibleModel),
          leadModelId: guestDefaultModelId,
          maxModels: APP_DEFAULTS.maxSelectedModels,
          resolveReplacement: guestCatalogue.resolveReplacement,
          trio: guestBrandTrioModelIds,
        })
      ),
    [clampSelectedModels, getModel, guestBrandTrioModelIds, guestCatalogue, guestDefaultModelId, isNewAccountEligibleModel]
  );

  // The guest default lead model used to be fetched here after mount, which
  // is why the guest bootstrap effect below had to wait on a network response
  // before it could apply the 3-model default -- and why the composer painted
  // a single-model estimate first. It now arrives as a server-resolved prop,
  // so there is nothing left to load and nothing left to gate on.

  useEffect(() => {
    const mediaQuery = window.matchMedia("(max-width: 767px)");
    const updateViewport = () => {
      setIsMobileViewport(mediaQuery.matches);
      setIsViewportReady(true);
    };

    updateViewport();
    mediaQuery.addEventListener("change", updateViewport);
    return () => mediaQuery.removeEventListener("change", updateViewport);
  }, []);

  const showToast = useCallback(
    (message: string, tone: AppToast["tone"] = "info", action?: AppToast["action"]) => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }

      setToast({
        id: crypto.randomUUID(),
        message,
        tone,
        action,
      });

      toastTimerRef.current = setTimeout(() => {
        setToast(null);
        toastTimerRef.current = null;
      }, action ? 5000 : 3200);
    },
    []
  );

  useEffect(() => {
    showToastRef.current = showToast;
  }, [showToast]);

  const signalSavedQuestionNotSentChange = useCallback(() => {
    if (typeof window === "undefined") return;
    window.dispatchEvent(new Event(SAVED_QUESTION_NOT_SENT_CHANGE_EVENT));
  }, []);

  const persistSavedQuestionNotSent = useCallback((dispositionKey: string) => {
    const ownerIdentityKey = dispositionKey.split("\0", 1)[0] ?? "";
    bindSavedQuestionNotSentOwner(
      savedQuestionNotSentKeysRef.current,
      typeof window === "undefined" ? null : window.sessionStorage,
      ownerIdentityKey
    );
    addSavedQuestionNotSentKey(
      savedQuestionNotSentKeysRef.current,
      typeof window === "undefined" ? null : window.sessionStorage,
      dispositionKey
    );
    // `storage` is not emitted to the same window. This prompt-free event lets
    // a newer App Router tree consume a receipt written by an older closure.
    signalSavedQuestionNotSentChange();
  }, [signalSavedQuestionNotSentChange]);

  const promoteCurrentUndispatchedTurns = useCallback((
    selectionIdentityKey: string
  ) => {
    const originConversationId = currentChatIdRef.current;
    if (!originConversationId) return;
    const dispositions: string[] = [];
    for (const [promptId, pending] of pendingDurableUndispatchedTurnsRef.current) {
      if (pending.identityKey !== selectionIdentityKey ||
          pending.identityEpoch !== submitIdentityFenceRef.current.epoch ||
          pending.conversationId !== originConversationId ||
          providerDispatchedPromptIdsRef.current.has(promptId)) continue;
      dispositions.push(
        `${pending.identityKey}\0${pending.conversationId}\0${pending.turnId}`
      );
      pendingDurableUndispatchedTurnsRef.current.delete(promptId);
    }
    if (dispositions.length === 0) return;
    bindSavedQuestionNotSentOwner(
      savedQuestionNotSentKeysRef.current,
      typeof window === "undefined" ? null : window.sessionStorage,
      selectionIdentityKey
    );
    addSavedQuestionNotSentKeys(
      savedQuestionNotSentKeysRef.current,
      typeof window === "undefined" ? null : window.sessionStorage,
      dispositions
    );
    signalSavedQuestionNotSentChange();
  }, [signalSavedQuestionNotSentChange]);

  const handleSavedQuestionNotSent = useCallback((
    originIdentityKey: string,
    originIdentityEpoch: number,
    conversationId: string,
    turnId: string,
    originSelectionTicket: number,
    reason: "terminal" | "conversation-left"
  ) => {
    const currentIdentityKey = identityNamespaceKey(identityNamespaceRef.current);
    if (!chatIdentityCallbackIsCurrent({
      originIdentityKey,
      originIdentityEpoch,
      currentNamespaceKey: currentIdentityKey,
      submitFence: submitIdentityFenceRef.current,
    })) return;

    const dispositionKey = `${originIdentityKey}\0${conversationId}\0${turnId}`;
    pendingDurableUndispatchedTurnsRef.current.delete(turnId);
    if (providerDispatchedPromptIdsRef.current.has(turnId)) {
      // Provider-start is monotonic across sibling panels. One panel can cross
      // the provider boundary while another is still waiting on preparation;
      // that sibling's later cleanup must not recreate an "undispatched"
      // receipt for the exact turn the provider has already received.
      removeSavedQuestionNotSentKey(
        savedQuestionNotSentKeysRef.current,
        typeof window === "undefined" ? null : window.sessionStorage,
        dispositionKey
      );
      return;
    }
    if (currentChatIdRef.current === conversationId) {
      if (reason === "conversation-left") {
        // Conversation cleanup can be a responsive shell remount, a full page
        // unmount, or an explicit re-click/new-chat departure. Persist first;
        // the consumer below protects the exact still-mounted payload during
        // a responsive remount and consumes it once that payload is gone.
        persistSavedQuestionNotSent(dispositionKey);
        return;
      }
      removeSavedQuestionNotSentKey(
        savedQuestionNotSentKeysRef.current,
        typeof window === "undefined" ? null : window.sessionStorage,
        dispositionKey
      );
      // A responsive-shell remount also cleans up an incomplete panel. It is
      // not abandonment while the originating conversation and selection
      // epoch are still current. Identity handoff is fenced separately by the
      // monotonic identity epoch above; this ticket only describes a committed
      // conversation transition within that identity epoch.
      if (reason === "terminal" ||
          conversationSelectionTicketRef.current !== originSelectionTicket) {
        showToast(t("chat.savedQuestionNotSent"), "info");
      }
      return;
    }

    persistSavedQuestionNotSent(dispositionKey);
  }, [persistSavedQuestionNotSent, showToast, t]);

  const handleDurableUndispatchedAccepted = useCallback((
    originIdentityKey: string,
    originIdentityEpoch: number,
    conversationId: string,
    turnId: string,
    originSelectionTicket: number
  ): boolean => {
    if (!chatIdentityCallbackIsCurrent({
      originIdentityKey,
      originIdentityEpoch,
      currentNamespaceKey: identityNamespaceKey(identityNamespaceRef.current),
      submitFence: submitIdentityFenceRef.current,
    })) return false;
    // Cross-surface navigation unmounts this workspace before a held Message
    // save can settle.  In that case there will be no later selection cleanup
    // in this component tree to promote the accepted receipt into a
    // conversation-scoped disposition.  The accepted receipt is already the
    // exact durable boundary, and leaving the origin invalidates this panel's
    // dispatch authority, so persist the opaque key immediately.  The prompt,
    // admission token and context never cross the surface boundary.
    if (currentChatIdRef.current !== conversationId ||
        conversationSelectionTicketRef.current !== originSelectionTicket) {
      const dispositionKey = `${originIdentityKey}\0${conversationId}\0${turnId}`;
      persistSavedQuestionNotSent(dispositionKey);
      return false;
    }
    setBoundedMapEntry(pendingDurableUndispatchedTurnsRef.current, turnId, {
      identityKey: originIdentityKey,
      identityEpoch: originIdentityEpoch,
      conversationId,
      turnId,
      selectionTicket: originSelectionTicket,
    });
    return true;
  }, [persistSavedQuestionNotSent]);

  const handleProviderDispatchStarted = useCallback((
    originIdentityKey: string,
    originIdentityEpoch: number,
    conversationId: string,
    promptId: string
  ) => {
    if (!chatIdentityCallbackIsCurrent({
      originIdentityKey,
      originIdentityEpoch,
      currentNamespaceKey: identityNamespaceKey(identityNamespaceRef.current),
      submitFence: submitIdentityFenceRef.current,
    })) return;
    providerDispatchedPromptIdsRef.current.add(promptId);
    pendingDurableUndispatchedTurnsRef.current.delete(promptId);
    // A held model-only receipt can settle after a surface switch and record
    // its opaque disposition before the continuation reaches the exact
    // provider-fetch boundary. If that boundary is reached, it is not an
    // undispatched turn: retract both the in-memory and tab-persistent key.
    // Turn ids are server-issued/UUID opaque ids, so no prompt or execution
    // authority is needed to cancel the notice.
    removeSavedQuestionNotSentKey(
      savedQuestionNotSentKeysRef.current,
      typeof window === "undefined" ? null : window.sessionStorage,
      `${originIdentityKey}\0${conversationId}\0${promptId}`
    );
    if (providerDispatchedPromptIdsRef.current.size > 64) {
      const oldest = providerDispatchedPromptIdsRef.current.values().next().value;
      if (typeof oldest === "string") {
        providerDispatchedPromptIdsRef.current.delete(oldest);
      }
    }
  }, []);

  const consumeSavedQuestionNotSent = useCallback((
    targetIdentityKey: string,
    conversationId: string,
    preserveKey: string | null = null
  ) => {
    const found = consumeSavedQuestionNotSentPrefix(
      savedQuestionNotSentKeysRef.current,
      typeof window === "undefined" ? null : window.sessionStorage,
      targetIdentityKey,
      conversationId,
      preserveKey
    );
    if (!found) return false;
    // Consumption runs during surface arrival. Dispatch through the shared
    // event after the queued effect boundary so the newly mounted workspace's
    // toast listener owns the notice; setting this mount's local state directly
    // can be discarded by the App Router handoff that is still settling.
    dispatchAppToast(t("chat.savedQuestionNotSent"), "info");
    return true;
  }, [t]);

  useEffect(() => {
    const handleChange = () => {
      setSavedQuestionNotSentRevision((value) => value + 1);
    };
    window.addEventListener(SAVED_QUESTION_NOT_SENT_CHANGE_EVENT, handleChange);
    return () => {
      window.removeEventListener(SAVED_QUESTION_NOT_SENT_CHANGE_EVENT, handleChange);
    };
  }, []);

  useEffect(() => {
    if (!isInitialConversationResolved || !identityKey || !currentChatId) return;
    // A committed navigation updates the ref synchronously before React can
    // commit the next conversation state. A same-window disposition event in
    // that gap belongs to the destination tree, not the stale origin render.
    if (currentChatIdRef.current !== currentChatId) return;
    // A routed surface can mount with the tab's previously active id before
    // it applies the conversation named by the URL. Do not consume an origin
    // notice against that transient id: it would render on the wrong surface
    // and disappear when the route selection finishes.
    const handoff = initialConversationHandoffRef.current;
    if (handoff.requestedId === initialConversationId && !handoff.settled) return;
    const protectedDispositionKey = promptPayload?.messageWasDurablySaved &&
      promptPayload.chatId === currentChatId &&
      promptPayload.identityEpoch === submitIdentityFenceRef.current.epoch &&
      !providerDispatchedPromptIdsRef.current.has(promptPayload.id)
        ? `${identityKey}\0${currentChatId}\0${promptPayload.id}`
        : null;
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) {
        consumeSavedQuestionNotSent(
          identityKey,
          currentChatId,
          protectedDispositionKey
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [consumeSavedQuestionNotSent, currentChatId, identityKey, initialConversationId,
    initialConversationHandoffRevision, isInitialConversationResolved,
    promptPayload, savedQuestionNotSentRevision]);

  const restoreChatPrompt = useCallback((prompt: {
    text: string;
    attachments: ChatAttachment[];
    targetChatId: string;
  }) => {
    if (mountedSurface !== "chat" || !identityKey ||
        identityKey !== identityNamespaceKey(identityNamespaceRef.current) ||
        prompt.targetChatId !== currentChatIdRef.current) return;
    const draft = readDraft(prompt.targetChatId);
    if (draft.text.length > 0 || draft.attachments.length > 0) {
      showToast(t("chat.restoreDraftNotEmpty"), "info");
      return;
    }
    setInputValue(prompt.text, prompt.targetChatId);
    setDraftAttachments(prompt.attachments, prompt.targetChatId);
    setFocusToken((value) => value + 1);
  }, [identityKey, mountedSurface, readDraft, setDraftAttachments, setFocusToken, setInputValue, showToast, t]);

  // "Quote" on selected answer text: the quote is appended to the composer's
  // draft through the same draft state typing uses, so the saved draft, the
  // mobile composer and the send path see an ordinary edit (lib/chatQuote.ts).
  useEffect(() => {
    if (mountedSurface !== "chat") return;
    return subscribeChatQuote((quote) => {
      setInputValue((current) => appendQuoteToDraft(current, quote));
      setFocusToken((value) => value + 1);
    });
  }, [mountedSurface, setInputValue]);

  // "Explain the ones I missed" under a quiz puts its follow-up in the draft the
  // same way, and sends nothing.
  useEffect(() => {
    if (mountedSurface !== "chat") return;
    return subscribeChatDraftText((text) => {
      setInputValue((current) => appendQuoteToDraft(current, text));
      setFocusToken((value) => value + 1);
    });
  }, [mountedSurface, setInputValue]);

  // Study mode follows the conversation on screen. A blank chat that becomes a
  // conversation (its first send, or Auto creating it first) keeps the switch
  // the reader set; opening another conversation reads that one's own.
  useEffect(() => {
    const previous = studyPreviousChatIdRef.current;
    studyPreviousChatIdRef.current = currentChatId;
    if (previous === null && currentChatId && studyModeRef.current && studyNavigationTargetRef.current !== currentChatId) {
      writeStudyMode(currentChatId, true);
      return;
    }
    studyNavigationTargetRef.current = null;
    const stored = readStudyMode(currentChatId);
    studyModeRef.current = stored;
    setStudyMode(stored);
  }, [currentChatId]);

  const handleStudyModeChange = useCallback(
    (on: boolean) => {
      studyModeRef.current = on;
      setStudyMode(on);
      writeStudyMode(currentChatId, on);
    },
    [currentChatId]
  );

  useEffect(() => {
    // The /chat URL names its conversation; a continuation route already does.
    if (routeSurface !== "chat" || isGuestMode ||
        !isInitialConversationResolved || !currentChatId) return;
    const url = new URL(window.location.href);
    // A not-yet-resolved owned read must not erase the id needed for reload.
    // New-chat navigation removes it explicitly by navigating to the bare route.
    // Guest Chat ids are browser-local and deliberately fail closed at the
    // server entry. Keep their selection in the product-specific session key;
    // putting one in the URL would turn a later reload into an account-row
    // probe and the server would correctly answer 404.
    url.searchParams.set(CONVERSATION_HANDOFF_PARAM, currentChatId);
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  }, [currentChatId, isGuestMode, isInitialConversationResolved, routeSurface]);

  const runComparisonPreflight = useCallback(
    async ({
      comparisonId,
      conversationId,
      prompt,
      promptAttachments,
      modelIds: requestedModelIds,
      webSearchMode: requestedWebSearchMode,
      projectReferences,
    }: {
      comparisonId: string;
      conversationId: string;
      prompt: string;
      promptAttachments: ChatAttachment[];
      /**
       * What this send searches with, when it is not what the conversation is
       * set to.
       *
       * The preflight is where a searching turn's surcharge is priced and its
       * admission reserved, so a re-run that will carry `always` has to be
       * priced as `always` here. Passing the screen's stored mode instead
       * would reserve for a turn nobody is about to send, and the dispatch
       * would then meet a reservation that is short by the surcharge.
       */
      webSearchMode?: WebSearchToggleMode;
      /**
       * The set this send is actually for, when the caller already knows it.
       *
       * A create that carries an assistant comes back with the profile's
       * models rather than the caller's (§14.0), and the screen's own list has
       * not caught up by the time this runs. Reading state here priced -- and
       * asked admission for -- models the conversation no longer had, which
       * `/api/chat/preflight` refuses with "One or more comparison models are
       * not selected for this conversation." Trace
       * 9219480c-6ad3-49ae-8120-8a31ee18513e.
       */
      modelIds?: string[];
      /** Project search-hit refs attached to this question, priced into the shared bundle. */
      projectReferences?: readonly string[];
    }) => {
      const modelIds =
        requestedModelIds ??
        selectedModels.filter(
          (modelId) => !effectiveDisabledPanels.includes(modelId)
        );
      // Guests run this too. A guest comparison is the same three requests an
      // account's is, so its concurrency has to be admitted once for the whole
      // run -- otherwise the panels race each other and some are refused after
      // others have already started.
      if (modelIds.length < 2) return { allowed: true, admissionToken: null, contextBundle: null };
      if (comparisonPreflightInFlightRef.current) {
        return { allowed: false, admissionToken: null, contextBundle: null };
      }

      comparisonPreflightInFlightRef.current = true;
      const clientTraceId = crypto.randomUUID();
      try {
        const requestBody = JSON.stringify({
          comparisonId,
          conversationId,
          modelIds,
          prompt,
          attachments: promptAttachments.map((attachment) => ({
            mediaType: attachment.mediaType,
            size: attachment.size,
          })),
          webSearchMode: requestedWebSearchMode ?? webSearchMode,
          ...(mountedSurface === "chat" && studyModeRef.current ? { studyMode: true } : {}),
          ...projectReferenceFields(projectReferences),
        });
        const requestPreflight = () =>
          fetch("/api/chat/preflight", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-Client-Request-ID": clientTraceId,
            },
            body: requestBody,
          });

        let response: Response | null = null;
        let errorBody: {
          code?: unknown;
          error?: unknown;
          traceId?: unknown;
          details?: unknown;
        } | null = null;
        let code = "";
        for (let attempt = 0; attempt < 2; attempt += 1) {
          try {
            response = await requestPreflight();
          } catch (error) {
            if (attempt === 0) {
              await new Promise((resolve) => window.setTimeout(resolve, 500));
              continue;
            }
            console.error(
              JSON.stringify({
                event: "chat_comparison_preflight_request_failed",
                traceId: clientTraceId,
                errorName: error instanceof Error ? error.name : "UnknownError",
              })
            );
            showToast(
              `${t("chat.comparisonPreflightFailed")} (${t("chat.traceId")}: ${clientTraceId})`,
              "error"
            );
            return { allowed: false, admissionToken: null, contextBundle: null };
          }

          if (response.ok) {
            const grant = await response.json().catch(() => null);
            return {
              allowed: true,
              admissionToken:
                typeof grant?.admissionToken === "string"
                  ? grant.admissionToken
                  : null,
              // A second opaque token with an unrelated job: the admission
              // decides which concurrency slot each panel occupies, this one
              // attests which context snapshot the whole comparison was
              // priced against. Absent whenever the request had no memory
              // context to price, which is every request while injection is
              // off.
              contextBundle:
                typeof grant?.contextBundle === "string"
                  ? grant.contextBundle
                  : null,
            };
          }
          errorBody = await response.json().catch(() => null);
          code = typeof errorBody?.code === "string" ? errorBody.code : "";

          const retryableResponse =
            response.status === 502 ||
            response.status === 504 ||
            (response.status === 503 &&
              code === "COMPARISON_PREFLIGHT_TEMPORARILY_UNAVAILABLE") ||
            (response.status === 500 &&
              code === "COMPARISON_PREFLIGHT_FAILED");
          if (attempt === 0 && retryableResponse) {
            const retryAfterSeconds = Number(
              response.headers.get("Retry-After")
            );
            const retryDelayMs = Number.isFinite(retryAfterSeconds)
              ? Math.min(2_000, Math.max(250, retryAfterSeconds * 1_000))
              : 500;
            await new Promise((resolve) =>
              window.setTimeout(resolve, retryDelayMs)
            );
            continue;
          }
          break;
        }

        if (!response) {
          showToast(
            `${t("chat.comparisonPreflightFailed")} (${t("chat.traceId")}: ${clientTraceId})`,
            "error"
          );
          return { allowed: false, admissionToken: null, contextBundle: null };
        }
        if (
          (response.status === 500 &&
            code === "COMPARISON_PREFLIGHT_FAILED") ||
          (response.status === 503 &&
            code === "COMPARISON_PREFLIGHT_TEMPORARILY_UNAVAILABLE")
        ) {
          const traceId =
            typeof errorBody?.traceId === "string"
              ? errorBody.traceId
              : response.headers.get("X-Request-ID") || clientTraceId;
          // The comparison preflight is an all-or-nothing UX guard, not the
          // security boundary. Every /api/chat request revalidates the model,
          // conversation ownership, plan, credits, cost limits and its own
          // concurrency slot before a provider call. If only this aggregate
          // check is unavailable -- after its one retry -- continue through
          // those authoritative per-model checks rather than refusing to send
          // at all. A real verdict (429, 403) still blocks; only an
          // infrastructure failure of the check itself degrades open.
          console.warn(
            JSON.stringify({
              event: "chat_comparison_preflight_degraded",
              traceId,
            })
          );
          window.localStorage.setItem(
            "tomverse_last_preflight_trace_id",
            traceId
          );
          return { allowed: true, admissionToken: null, contextBundle: null };
        }
        // A rate rejection is the one refusal here that resolves by itself, so
        // it is the one that has to say when. The server sends the wait twice
        // -- `Retry-After` and `details.retryAfterSeconds` -- and this reads
        // either into the current language's sentence.
        //
        // Deliberately not retried: `CHAT_RATE_LIMITED` is a real verdict, not
        // an infrastructure failure of the check, and an automatic resend is
        // exactly the traffic the limit exists to shed. The draft and its
        // attachments survive because this returns before the composer is
        // cleared, so the user re-sends when they choose to.
        const localizedMessage =
          code === "CHAT_RATE_LIMITED"
            ? t("chat.tooManyRequestsRetry").replace(
                "{seconds}",
                String(
                  retryAfterSecondsFromResponse(
                    response.headers.get("Retry-After"),
                    errorBody?.details
                  )
                )
              )
          : code === "PLAN_ENTITLEMENT_EXHAUSTED"
            ? t("chat.planEntitlementExhausted")
          : code === "CONCURRENT_RESERVATION_CONFLICT"
            ? t("chat.concurrentReservationConflict")
          : code === "CREDIT_BALANCE_INSUFFICIENT" ||
          code === "CREDIT_COST_ALLOWANCE_INSUFFICIENT"
            ? t("chat.comparisonCreditsInsufficient")
            : code === "OPERATIONAL_COST_GUARDRAIL_TRIGGERED"
              ? t("chat.operationalCostGuardrail")
              : code === "INTERNAL_DAILY_COST_SAFETY_LIMIT"
              ? t("chat.internalDailyCostSafetyLimit")
              : code === "INTERNAL_MONTHLY_COST_SAFETY_LIMIT"
                ? t("chat.internalMonthlyCostSafetyLimit")
                : code === "PROVIDER_BUDGET_EXHAUSTED" ||
                    code === "PROVIDER_DAILY_SPEND_LIMIT_REACHED" ||
                    code === "PROVIDER_SPEND_LIMIT_REACHED"
                  ? t("chat.providerCostSafetyLimit")
                  : code === "PLAN_DAILY_CREDIT_LIMIT_REACHED"
                    ? t("chat.dailyPlanCreditsUnavailable")
                    : code === "CHAT_QUOTA_EXCEEDED"
                    ? t("chat.comparisonDailyCreditsInsufficient")
                    : code === "CHAT_CONCURRENCY_EXCEEDED"
                      ? t("chat.comparisonConcurrencyLimit")
                      : code === "CHAT_IP_CONCURRENCY_EXCEEDED"
                        ? t("chat.networkConcurrencyLimit")
                      : code === "FREE_PRO_MODEL_QUOTA_EXCEEDED"
                        ? t("chat.comparisonHigherCostQuotaExceeded")
                        : typeof errorBody?.error === "string" &&
                            errorBody.error.trim()
                          ? errorBody.error.trim()
                          : t("chat.comparisonPreflightFailed");
        const traceId =
          typeof errorBody?.traceId === "string"
            ? errorBody.traceId
            : response.headers.get("X-Request-ID") || clientTraceId;
        const costSafetyDetails = isChatCostSafetyCode(code)
          ? formatChatCostSafetyDetails(errorBody?.details)
          : "";
        showToast(
          `${localizedMessage}${
            costSafetyDetails ? ` ${costSafetyDetails}` : ""
          }${
            traceId ? ` (${t("chat.traceId")}: ${traceId})` : ""
          }`,
          "error"
        );
        return { allowed: false, admissionToken: null, contextBundle: null };
      } catch (error) {
        console.error(
          JSON.stringify({
            event: "chat_comparison_preflight_client_failed",
            traceId: clientTraceId,
            errorName: error instanceof Error ? error.name : "UnknownError",
          })
        );
        showToast(
          `${t("chat.comparisonPreflightFailed")} (${t("chat.traceId")}: ${clientTraceId})`,
          "error"
        );
        return { allowed: false, admissionToken: null, contextBundle: null };
      } finally {
        comparisonPreflightInFlightRef.current = false;
      }
    }, [effectiveDisabledPanels, mountedSurface, selectedModels, showToast, t, webSearchMode]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // A credit-pack purchase that started in chat now returns to chat with an
  // outcome. Previously `billing=credits-success` was written into the URL by
  // the checkout route and read by nothing at all: the visitor landed back on
  // their conversation with no confirmation that anything had been bought, and
  // a cancelled purchase was indistinguishable from a successful one.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const billing = params.get("billing");
    if (billing !== "credits-success" && billing !== "credits-cancelled") return;

    const packId = normalizeCreditPackId(params.get("pack"));
    const urlLanguage = params.get("lang");
    const copyLanguage = isLanguage(urlLanguage) ? urlLanguage : lang;
    const purchaseCopy = purchaseCtaCopy[copyLanguage] || purchaseCtaCopy.en;
    const packLabel = packId
      ? packId
          .split("_")[0]
          .replace(/^./, (character) => character.toUpperCase())
      : purchaseCopy.buyCredits;

    queueMicrotask(() => {
      if (billing === "credits-success") {
        showToast(purchaseCopy.purchaseSuccessBody(packLabel), "success");
        // The balance the usage widget is showing predates the purchase.
        notifyUserUsageChanged();
      } else {
        showToast(purchaseCopy.purchaseCancelledBody(packLabel), "info");
      }
    });

    params.delete("billing");
    params.delete("pack");
    const nextSearch = params.toString();
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}${window.location.hash}`
    );
  }, [lang, showToast]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("billing") !== "success") return;

    const plan = params.get("plan");
    const interval = params.get("interval");
    const accessType =
      params.get("access") === "founding-tester-pass"
        ? "founding_tester_pass"
        : "subscription";
    const urlLanguage = params.get("lang");
    if (isLanguage(urlLanguage)) {
      setLang(urlLanguage);
    }
    queueMicrotask(() => {
      setBillingSuccess({
        plan: normalizeBillingPlanLabel(plan),
        interval: interval === "annual" ? "annual" : "monthly",
        accessType,
      });
    });

    if (!normalizeBillingPlanLabel(plan)) {
      fetch("/api/user/usage", { cache: "no-store" })
        .then((response) =>
          response.ok
            ? response.json()
            : discardResponseBody(response).then(() => null)
        )
        .then((usage) => {
          const accountPlan = normalizeBillingPlanLabel(usage?.plan);
          if (accountPlan && accountPlan !== "Free") {
            setBillingSuccess((current) =>
              current ? { ...current, plan: accountPlan } : current
            );
          }
        })
        .catch(() => undefined);
    }

    params.delete("billing");
    params.delete("plan");
    params.delete("interval");
    params.delete("access");
    const nextSearch = params.toString();
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}${window.location.hash}`
    );
  }, [setLang]);

  useEffect(() => {
    const handleToast = (event: Event) => {
      const detail = (event as CustomEvent<AppToastEventDetail>).detail;
      if (!detail?.message) return;
      showToast(detail.message, detail.tone ?? "info");
    };

    window.addEventListener(APP_TOAST_EVENT, handleToast);
    return () => window.removeEventListener(APP_TOAST_EVENT, handleToast);
  }, [showToast]);

  useEffect(() => {
    window.addEventListener(GUEST_IMPORT_MODAL_OPEN_EVENT, openGuestImportPicker);
    return () => window.removeEventListener(GUEST_IMPORT_MODAL_OPEN_EVENT, openGuestImportPicker);
  }, [openGuestImportPicker]);

    const applyConversationSettings = useCallback((data: {
        reviewHandoff?: boolean;
        selectedModels?: unknown;
        storedSelectedModels?: unknown;
        disabledPanels?: unknown;
        webSearchMode?: unknown;
        memoryMode?: unknown;
        selectionMode?: unknown;
        autoSelection?: { offered?: unknown } | null;
        assistantProfile?: ChatAssistantProfile | null;
        assistantProfileRemovedAt?: string | null;
        /** The server's own record of the conversation's project. */
        projectId?: string | null;
        messages?: Array<{ role?: string; modelId?: string | null }>;
    }, targetChatId?: string) => {
        // A server *confirmation* is re-seeding this conversation's settings,
        // so anything still in flight that was started against the previous
        // seeding now describes a state that has been superseded. Only the
        // confirmed read counts (`targetChatId` is what tells the two apart):
        // the optimistic seeding from the conversation list is this client's
        // own guess and must not invalidate a request made against it.
        if (targetChatId) {
          conversationSettingsRevisionRef.current += 1;
          setConfirmedReviewHandoff(data.reviewHandoff === true
            ? { identityKey: identityNamespaceKey(identityNamespaceRef.current), conversationId: targetChatId }
            : null);
          if (data.reviewHandoff === true) {
            setConversations(rows => rows.map(row => row.id === targetChatId ? { ...row, reviewHandoff: true as const } : row));
          }
        }
        const storedModeUnknown = storedSelectionModeUnknownRef.current;
        if (
          targetChatId &&
          storedModeUnknown?.conversationId === targetChatId &&
          storedModeUnknown.identityKey ===
            identityNamespaceKey(identityNamespaceRef.current) &&
          storedModeUnknown.selectionTicket ===
            conversationSelectionTicketRef.current
        ) {
          storedSelectionModeUnknownRef.current = null;
          setSelectionModeUnknown(null);
        }
        const savedModels = normalizeStringArray(data.selectedModels, userDefaultModelIds);
        const nextModels = clampSelectedModels(uniqueStrings(savedModels));
        const nextDisabled = normalizeStringArray(data.disabledPanels, []).filter(
            (modelId) => nextModels.includes(modelId)
        );
        // The empty-conversation fallback is the account's saved
        // new-conversation combination, not just the representative model.
        const appliedModels =
            nextModels.length > 0 ? nextModels : userDefaultModelIds;

        setSelectedModels(appliedModels);
        setDisabledPanels(nextDisabled);
        latestModelSettingsRef.current = {
            models: appliedModels,
            disabled: nextDisabled,
        };
        // Normalized, not just validated. A row saved before web search
        // became a switch may still say "auto" -- a request to be *asked*
        // before searching, which no longer has a control that can honour it.
        // Reading it as off is what keeps the switch from claiming a consent
        // the account never gave; nothing is written back, so the row keeps
        // its value until the switch is touched.
        const nextWebSearchMode = normalizeWebSearchMode(data.webSearchMode);
        setWebSearchMode(nextWebSearchMode);
        webSearchModeRef.current = nextWebSearchMode;
        setMemoryMode(
            isConversationMemoryMode(data.memoryMode)
                ? data.memoryMode
                : DEFAULT_CONVERSATION_MEMORY_MODE
        );
        // Anything the server did not say is `manual`, which is also what an
        // unrecognised stored value reads as on the server
        // (`storedSelectionMode`). The two agreeing is the point: a screen
        // that guessed differently would show Auto for a conversation every
        // turn answers manually.
        setSelectionMode(data.selectionMode === "auto" ? "auto" : "manual");
        // Only a confirmed read may set this. `targetChatId` is what tells a
        // server confirmation from the list's optimistic seeding, and the
        // seeding carries no `autoSelection` at all -- so without this guard
        // opening a conversation from the sidebar would clear a `true` the
        // detail read had just established, and the control would flicker.
        if (targetChatId) {
            setAutoSelectionOffered(
                typeof data.autoSelection?.offered === "boolean"
                    ? data.autoSelection.offered
                    : false
            );
        }
        // §14. Server-computed, including whether the profile has published
        // past this conversation -- a screen that worked the revision out for
        // itself would be a second implementation of the pinning rule.
        setAssistantProfile(data.assistantProfile ?? null);
        setAssistantProfileRemovedAt(data.assistantProfileRemovedAt ?? null);
        // Opening a real conversation ends whatever a not-yet-created one was
        // going to be created with; leaving it set would apply that choice to
        // the *next* new chat without the user asking again.
        setPendingProfileId(null);
        pendingProfileIdRef.current = null;
        setPendingProjectId(null);
        pendingProjectIdRef.current = null;
        if (targetChatId) {
          setServerConversationProject({
            conversationId: targetChatId,
            projectId: typeof data.projectId === "string" ? data.projectId : null,
          });
          // A server read seeds the queue's confirmed state; markConfirmed
          // refuses while local changes are unconfirmed, so a stale read can
          // never masquerade as the server's latest word.
          //
          // Seeded with the row's literal lists, not `appliedModels`: the
          // fallback and the clamp are this screen's own repair, and recording
          // them as confirmed let the send barrier skip the PATCH when a later
          // selection (Review's Auto pick) matched the repair -- the preflight
          // then refused models the row never held (MODEL_NOT_SELECTED,
          // trace b3ad49ca-7e79-4a54-9380-9bdcdf69d104). The detail read's
          // `selectedModels` is itself clamped on the server, so the row's
          // own list comes from `storedSelectedModels` when the read has it
          // (trace d51032a1-ffe7-4e3a-a274-15d4274b461f).
          modelSettingsSyncQueueRef.current.markConfirmed(targetChatId, {
            models: normalizeStringArray(
              Array.isArray(data.storedSelectedModels)
                ? data.storedSelectedModels
                : data.selectedModels,
              []
            ),
            disabled: normalizeStringArray(data.disabledPanels, []),
          });
        }
    }, [clampSelectedModels, userDefaultModelIds]);

  useEffect(() => {
    if (!isGuestMode) {
      // Signing out in the same tab must be able to bootstrap again.
      guestBootstrapAppliedRef.current = false;
      return;
    }
    // Runs once per guest session. Without this, a later model-catalogue
    // refresh (ModelCatalogProvider re-fetches on mount) changes
    // guestDefaultSelectedModels' identity and re-runs the whole bootstrap,
    // which would overwrite a restored conversation, a ?models= preset, or a
    // selection the guest had already changed -- each of them a visible model
    // count and price change after the first paint.
    if (guestBootstrapAppliedRef.current) return;
    // A ?models= comparison link outranks both the guest default and the
    // restored conversation, and the first render already applied it. Leaving
    // it alone here is what stops the composer bouncing preset -> default ->
    // preset once the preset effect further down re-asserts it.
    const hasUrlModelPreset = initialGuestModels?.source === "url_models_param";
    {
      let cancelled = false;
      queueMicrotask(() => {
      if (cancelled) return;
      guestBootstrapAppliedRef.current = true;
      setUserDefaultModelIds([guestDefaultModelId]);
      // Decided once and written once. selectedModels already holds this same
      // value from the first render, so this cannot change what is on screen;
      // it exists so the restore path below can refine it in the same commit
      // rather than after a visible default-then-restore step.
      let nextSelectedModels =
        hasUrlModelPreset && initialGuestModels
          ? initialGuestModels.models
          : guestDefaultSelectedModels;
      refreshGuestUsage();

      const savedConversations = localStorage.getItem(guestConversationsStorageKey);
      if (savedConversations) {
        try {
          const parsed = JSON.parse(savedConversations);
          const savedChatId = window.sessionStorage.getItem(guestActiveChatStorageKey);

          // Repeatedly clicking "New Chat" used to pile up empty guest
          // conversations forever (each one written straight to
          // localStorage, none ever cleaned up). Sweep them here on every
          // load/refresh -- except the one this tab is about to restore
          // (if it happens to itself be an empty draft, F5-restoring the
          // user onto it is still correct; only the *other*, abandoned
          // empty ones are stale).
          const keepEmptyId = savedChatId;
          let keptOneEmpty = false;
          const cleaned = Array.isArray(parsed)
            ? parsed.filter((conversation) => {
                if (!conversation || typeof conversation.id !== "string") return false;
                if (!isGuestConversationEmpty(conversation)) return true;
                if (!keptOneEmpty && conversation.id === keepEmptyId) {
                  keptOneEmpty = true;
                  return true;
                }
                removeGuestConversationStorage(conversation.id);
                return false;
              })
            : parsed;
          if (Array.isArray(parsed) && cleaned.length !== parsed.length) {
            localStorage.setItem(
              guestConversationsStorageKey,
              JSON.stringify(cleaned)
            );
          }
          setConversations(cleaned);

          // Restore the tab's previously open conversation (F5, crash
          // recovery) if it's still there -- inlined rather than calling
          // handleSelectConversation because `conversations` state from
          // setConversations above hasn't committed yet in this closure.
          const restoredConversation = savedChatId && Array.isArray(cleaned)
            ? cleaned.find((conversation) => conversation?.id === savedChatId)
            : null;
          if (restoredConversation) {
            setCurrentChatId(restoredConversation.id);
            const restoredSelectionMode =
              restoredConversation.selectionMode === "manual" ||
              restoredConversation.selectionMode === "auto"
                ? restoredConversation.selectionMode
                : null;
            blankChatDefaultModeOverrideRef.current =
              restoredSelectionMode && identityKey
                ? {
                    identityKey,
                    selectionTicket: conversationSelectionTicketRef.current,
                    mode: restoredSelectionMode,
                  }
                : null;
            selectionModeRef.current = restoredSelectionMode ?? "manual";
            setSelectionMode(restoredSelectionMode ?? "manual");
            const restoredModels = clampGuestWorkspaceSelectedModels(
              normalizeStringArray(
                restoredConversation.selectedModels,
                guestDefaultSelectedModels
              )
            );
            if (!hasUrlModelPreset) {
              nextSelectedModels = restoredModels.length
                ? restoredModels
                : guestDefaultSelectedModels;
            }
            setDisabledPanels(
              normalizeStringArray(restoredConversation.disabledPanels, []).filter(
                (modelId: string) => restoredModels.includes(modelId)
              )
            );
            setWebSearchMode(
              normalizeWebSearchMode(restoredConversation.webSearchMode)
            );
          }
        } catch (e) {
          console.error("Failed to parse guest conversations:", e);
        }
      } else {
        const initialChatId = newGuestConversationId(guestWorkspaceProduct);
        const initialChat = {
          id: initialChatId,
          title: t("sidebar.newChat"),
            selectedModels: guestDefaultSelectedModels,
          disabledPanels: [],
          webSearchMode: APP_DEFAULTS.defaultWebSearchMode,
          createdAt: new Date().toISOString(),
          // A guest row starts its life as its own last activity, so the
          // sidebar can date it before any answer arrives.
          updatedAt: new Date().toISOString(),
        };
        setConversations([initialChat]);
        setCurrentChatId(initialChatId);
        localStorage.setItem(
          guestConversationsStorageKey,
          JSON.stringify([initialChat])
        );
      }

      setSelectedModels(nextSelectedModels);
      setIsConversationsLoaded(true);
      setIsInitialConversationResolved(true);
      });
      return () => {
        cancelled = true;
      };
    }
  }, [
    clampGuestWorkspaceSelectedModels,
    guestActiveChatStorageKey,
    guestConversationsStorageKey,
    guestDefaultModelId,
    guestDefaultSelectedModels,
    guestWorkspaceProduct,
    identityKey,
    initialGuestModels,
    isGuestMode,
    refreshGuestUsage,
    t,
  ]);

  useEffect(() => {
    if (isGuestMode && isConversationsLoaded && conversations.length > 0) {
      localStorage.setItem(guestConversationsStorageKey, JSON.stringify(conversations));
    }
  }, [
    conversations,
    guestConversationsStorageKey,
    isGuestMode,
    isConversationsLoaded,
  ]);

    useEffect(() => {
        if (
            isGuestMode ||
            !isUserSettingsLoaded ||
            !isConversationsLoaded ||
            conversations.length > 0 ||
            pendingGuestImportRef.current
        ) {
            return;
        }

        // A brand-new account (never had a conversation) inherits whatever
        // model configuration this browser's guest session was using, so
        // signing up doesn't feel like a downgrade from a 3-model comparison
        // back to a single default model. Only ever applied once.
        if (!guestCarryoverAppliedRef.current) {
            guestCarryoverAppliedRef.current = true;
            try {
                const savedGuestConversations = localStorage.getItem(guestConversationsStorageKey);
                const parsedGuestConversations = savedGuestConversations
                    ? JSON.parse(savedGuestConversations)
                    : null;
                const lastGuestModels = Array.isArray(parsedGuestConversations)
                    ? parsedGuestConversations[0]?.selectedModels
                    : null;
                const carriedOverModels = Array.isArray(lastGuestModels)
                    ? clampSelectedModels(lastGuestModels.filter((id): id is string => typeof id === "string"))
                    : [];
                if (carriedOverModels.length > 0) {
                    queueMicrotask(() => {
                        if (mountedSurface === "chat" && currentChatIdRef.current) return;
                        setSelectedModels(newWorkspaceDraftModels({
                            surface: mountedSurface, models: carriedOverModels,
                            fallbackModelId: APP_DEFAULTS.defaultModelId,
                        }));
                    });
                }
            } catch (error) {
                console.error("Failed to read guest model configuration for carryover:", error);
            }
        }

        queueMicrotask(() => setIsInitialConversationResolved(true));
    }, [
        clampSelectedModels,
        conversations.length,
        isConversationsLoaded,
        isGuestMode,
        isUserSettingsLoaded,
        mountedSurface,
        guestConversationsStorageKey,
    ]);

    useEffect(() => {
        const handleSettingsUpdated = (event: Event) => {
            const detail = (event as CustomEvent<UserSettingsUpdatedDetail>).detail;
            if (!detail || !isEnabledModelId(detail.defaultModel)) return;

            // A legacy dispatch without a combination means [defaultModel].
            const combination = (
                detail.newConversationModelIds ?? [detail.defaultModel]
            ).filter(isEnabledModelId);
            const nextDefaultModels =
                combination.length > 0 ? combination : [detail.defaultModel];

            setUserDefaultModelIds(nextDefaultModels);
            if (!currentChatId) {
                setSelectedModels(newWorkspaceDraftModels({
                    surface: mountedSurface, models: nextDefaultModels,
                    fallbackModelId: APP_DEFAULTS.defaultModelId,
                }));
                setDisabledPanels([]);
            }
        };

        window.addEventListener(
            USER_SETTINGS_UPDATED_EVENT,
            handleSettingsUpdated
        );
        return () => {
            window.removeEventListener(
                USER_SETTINGS_UPDATED_EVENT,
                handleSettingsUpdated
            );
        };
    }, [currentChatId, isEnabledModelId, mountedSurface]);

  const fetchConversations = useCallback(async () => {
    if (!sessionUserId) return;

    try {
	  // The archived rows are asked for beside the default list rather than in
	  // it: the sidebar files them under its "Archived" filter, and a link to
	  // one still has to find it here. A failed archived read keeps the rows
	  // already held instead of making them look deleted.
	  const [res, archivedRows] = await Promise.all([
	    fetch(`/api/conversations`, {
        cache: "no-store",
        // The fallback name's date is computed on the server, in this zone
        // (lib/continuationTitleContext.ts).
        headers: displayTimeZoneHeaders(),
      }),
	    fetch(`/api/conversations?archived=only`, { cache: "no-store", headers: displayTimeZoneHeaders() })
	      .then(async (response) => {
	        if (!response.ok) {
	          await discardResponseBody(response);
	          return null;
	        }
	        const body: unknown = await response.json();
	        return Array.isArray(body) ? (body as (Conversation & ContinuationRowNaming)[]) : null;
	      })
	      .catch(() => null),
	  ]);
      if (res.ok) {
        /*
          Resolve each continuation's displayed name once, here, rather than
          at the dozen places a title is rendered.

          A continuation's row carries the writer's placeholder rather than
          the imported conversation's name, because
          docs/policy/external-conversation-continuation.md §3 keeps the
          source's words out of tables its deletion does not reach. The name is
          therefore resolved when it is shown, from the snapshot -- and when
          the snapshot is deleted or locked the server sends no
          `sourceTitle`, so the row falls back to a name built from the
          provider and the day the continuation was made. That is the deletion
          contract working, not a gap.

          Doing it at the boundary means the sidebar row, its accessible name,
          the mobile header and the rename field agree without any of them
          knowing about continuations. Message search fetches separately and
          resolves its hits through the same `continuationRowTitle()`.
        */
        const activeRows = (await res.json()) as (Conversation & ContinuationRowNaming)[];
        const titleCopy = continuationTitleCopy(t);
        const nameRows = (rows: (Conversation & ContinuationRowNaming)[]) =>
          rows.map(({ sourceTitle, fallbackTitleDate, ...conversation }) => {
            const isContinuation = surfaceHasContinuationBridge(conversation.surface);
            return {
              ...conversation,
              title: continuationRowTitle(
                {
                  storedTitle: conversation.title,
                  isContinuation,
                  sourceTitle,
                  sourceProvider: conversation.sourceProvider,
                  fallbackTitleDate,
                },
                titleCopy
              ),
              titleIsDerived: isDerivedContinuationTitle({
                storedTitle: conversation.title,
                isContinuation,
              }),
            };
          });
        const active = nameRows(activeRows);
        const activeIds = new Set(active.map((conversation) => conversation.id));
        setConversations((previous) => [
          ...active,
          ...(archivedRows
            ? nameRows(archivedRows).map((conversation) => ({ ...conversation, archived: true }))
            : previous.filter((conversation) => conversation.archived === true))
            .filter((conversation) => !activeIds.has(conversation.id)),
        ]);
      } else await discardResponseBody(res);
    } catch (error) {
      console.error("Failed to load conversations:", error);
    } finally {
      setIsConversationsLoaded(true);
    }
    // `t` is in here because the fallback name it returns is language
    // dependent: without it, switching language left every unnamed
    // continuation on the previous locale's placeholder until the next reload.
    }, [sessionUserId, t]);

    // The session bootstrap below only *reads* these; it must not re-run when
    // their identity changes. ModelCatalogProvider refreshes the catalog once
    // after mount, which rebuilds isEnabledModelId (and every memo derived
    // from it, including newAccountDefaultSelectedModels). While those sat in
    // the bootstrap's dependency array, that refresh re-ran the bootstrap and
    // reset isInitialConversationResolved to false *after* the initial
    // conversation had already been restored. Nothing set it back -- the
    // restore effect below had already consumed isInitialSelectedRef and
    // currentChatId -- so isModelSelectionReady, the mobile header's
    // model-summary skeleton and the desktop model selector's disabled state
    // stayed stuck until the tab was reloaded.
    const isEnabledModelIdRef = useRef(isEnabledModelId);
    const newAccountDefaultSelectedModelsRef = useRef(newAccountDefaultSelectedModels);
    const tRef = useRef(t);
    useEffect(() => {
        isEnabledModelIdRef.current = isEnabledModelId;
        newAccountDefaultSelectedModelsRef.current = newAccountDefaultSelectedModels;
        tRef.current = t;
    }, [isEnabledModelId, newAccountDefaultSelectedModels, t]);

    useEffect(() => {
        if (sessionUserId) {
            queueMicrotask(() => setIsUserSettingsLoaded(false));
            queueMicrotask(() => setIsConversationsLoaded(false));
            queueMicrotask(() => setIsInitialConversationResolved(false));
            // Re-arm the restore path in lockstep with the flags it feeds.
            // This branch now only runs on a genuine identity change (sign-in,
            // sign-out, account switch), where re-restoring is exactly right;
            // leaving the ref latched was what made a reset unrecoverable.
            isInitialSelectedRef.current = false;
            queueMicrotask(() => {
                void fetchConversations();
            });

            const urlLanguage = new URLSearchParams(window.location.search).get("lang");
            const settingsUrl = isLanguage(urlLanguage)
                ? `/api/user/settings?lang=${encodeURIComponent(urlLanguage)}`
                : "/api/user/settings";

            fetch(settingsUrl)
                .then(async (res) => {
                    if (!res.ok) {
                        await discardResponseBody(res);
                        throw new Error(`Settings load failed: ${res.status}`);
                    }
                    return res.json();
                })
                .then((data) => {
                    if (reviewDefaultsOwnerRef.current === sessionUserId && Array.isArray(data?.reviewEasyEffectiveProviders)) {
                        const providers = data.reviewEasyEffectiveProviders.filter((provider: unknown): provider is string => typeof provider === "string").slice(0, 3);
                        reviewDefaultProvidersRef.current = { userId: sessionUserId, providers };
                        if (mountedSurface === "workspace" && !currentChatIdRef.current && !reviewWorkspaceRef.current.providersConfigured) reviewWorkspaceRef.current.setProviders(providers);
                    }
                    if (typeof data?.imageHandoffAutoGenerate === "boolean") {
                        setImageHandoffAutoGenerate(data.imageHandoffAutoGenerate);
                    }
                    if (data && isEnabledModelIdRef.current(data.defaultModel)) {
                        // The saved new-conversation combination (effective,
                        // resolved server-side); [defaultModel] when none.
                        const combination = Array.isArray(data.newConversationModelIds)
                            ? (data.newConversationModelIds as unknown[]).filter(
                                  (modelId): modelId is string =>
                                      typeof modelId === "string" &&
                                      isEnabledModelIdRef.current(modelId)
                              )
                            : [];
                        const nextDefaultModels =
                            combination.length > 0
                                ? combination
                                : [data.defaultModel];
                        setUserDefaultModelIds(nextDefaultModels);
                        if (!currentChatIdRef.current) {
                            setSelectedModels(newWorkspaceDraftModels({
                                surface: mountedSurface,
                                models: data.isNewAccount
                                    ? newAccountDefaultSelectedModelsRef.current
                                    : nextDefaultModels,
                                fallbackModelId: APP_DEFAULTS.defaultModelId,
                            }));
                        }
                    }

                    // Stored/effective drift: tell the user once per session
                    // per distinct notice; the read path never rewrites the
                    // stored combination, so re-saving in Settings is the way
                    // to confirm the replacement.
                    if (data?.modelSelectionNotice) {
                        const signature = JSON.stringify([
                            data.modelSelectionNotice.reasons ?? null,
                            data.modelSelectionNotice.storedModelIds ?? null,
                            data.modelSelectionNotice.effectiveModelIds ?? null,
                        ]);
                        const storageKey = "tomverse:model-selection-notice";
                        let alreadyShown = false;
                        try {
                            alreadyShown =
                                window.sessionStorage.getItem(storageKey) ===
                                signature;
                            if (!alreadyShown) {
                                window.sessionStorage.setItem(
                                    storageKey,
                                    signature
                                );
                            }
                        } catch {
                            // Storage unavailable: fall through and show it.
                        }
                        if (!alreadyShown) {
                            showToastRef.current?.(
                                tRef.current("chat.modelSelectionNotice"),
                                "info"
                            );
                        }
                    }

                    if (data && isThemePreference(data.theme)) {
                        storeAndApplyThemePreference(data.theme);
                    }

                    // The account's saved language always wins once we know it --
                    // ?lang= only ever seeds a brand-new account's row (see
                    // /api/user/settings), it never overrides an existing one, so
                    // there's no case where deferring to the URL here is correct.
                    // (A guest signing in from an English session used to get
                    // stuck in English even with a Korean account preference,
                    // because ?lang=en carried over from the guest callback URL
                    // suppressed this entirely.)
                    if (data && isLanguage(data.language)) {
                        setLang(data.language);
                        if (
                            isLanguage(urlLanguage) &&
                            urlLanguage !== data.language &&
                            typeof window !== "undefined"
                        ) {
                            const url = new URL(window.location.href);
                            url.searchParams.delete("lang");
                            window.history.replaceState(null, "", url.toString());
                        }
                    }

                    const detectedTimeZone = detectBrowserTimeZone();
                    if (detectedTimeZone && !data?.timeZoneInitializedAt) {
                        void fetch("/api/user/settings", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                                timeZone: detectedTimeZone,
                                timeZoneSource: "browser",
                            }),
                        })
                            .then(async (response) => {
                                await discardResponseBody(response);
                                if (response.ok) notifyUserUsageChanged();
                            })
                            .catch((error) => {
                                console.error("Failed to initialize account time zone:", error);
                            });
                    }
                })
                .catch((err) => {
                    console.error("Failed to load user settings:", err);
                    setUserDefaultModelIds([APP_DEFAULTS.defaultModelId]);
                    if (!currentChatIdRef.current) {
                        setSelectedModels([APP_DEFAULTS.defaultModelId]);
                    }
                })
                .finally(() => setIsUserSettingsLoaded(true));
        } else if (status !== "loading") {
            queueMicrotask(() => setIsUserSettingsLoaded(true));
        }
    }, [fetchConversations, mountedSurface, sessionUserId, setLang, status]);

    const handleNewChat = () => {
        // A plain new chat is not inside a project; "new chat in project"
        // sets this again right after.
        setPendingProjectId(null);
        pendingProjectIdRef.current = null;
        setServerConversationProject(null);
        resetPromptRefinerState();
        const defaults = reviewDefaultProvidersRef.current;
        if (defaults?.userId === sessionUserId) reviewWorkspace.setProviders(defaults.providers.slice(0, Math.min(3, maxSelectableModels)));
        else reviewWorkspace.clearProviders();
        if (routeSurface === "continuation" && identityKey) {
            // This route transition unmounts the continuation tree. Promote
            // accepted turns before changing the selection ticket so their
            // prompt-free receipt survives into the next mount.
            promoteCurrentUndispatchedTurns(identityKey);
        }
        conversationSelectionTicketRef.current = allocateConversationSelectionTicket();
        pendingCreatedChatRef.current = null;
        setPendingCreatedDraftScope(null);
        newChatAutoPreparationRef.current?.sendAuthority?.freshLocation?.cancelUnlessHandedOff();
        newChatAutoPreparationRef.current = null;
        newChatAutoDraftSendRef.current = null;
        newChatAutoUnknownRef.current = null;
        blankChatDefaultModeOverrideRef.current = null;
        storedSelectionModeUnknownRef.current = null;
        setSelectionModeUnknown(null);
        selectionModeRequestSeqRef.current += 1;
        selectionModeRef.current = "manual";
        invalidateGuestAutoCapability();
        setSelectionMode("manual");
        setBlankChatCapabilityRevision((revision) => revision + 1);
        setSelectionModePending(false);
        /*
          A new chat on a continuation's URL has to leave that URL.

          The same reasoning as the surface check in
          `handleSelectConversation`: `/continuations/[id]` names one
          conversation and carries its imported prelude, so starting a blank
          one in place would leave both describing a conversation that is no
          longer on screen. The workspace path is where a new chat belongs, and
          arriving there with no conversation open is exactly its own new-chat
          state.
        */
        if (routeSurface === "continuation") {
            // A fresh Chat entry re-runs the server's current offered gate.
            // Existing owned Chat remains readable independently of that gate.
            router.push(mountedSurface === "chat" ? CHAT_WORKSPACE_PATH : REVIEW_WORKSPACE_PATH);
            return;
        }
        if (mountedSurface === "chat") {
            router.push(CHAT_WORKSPACE_PATH);
            router.refresh();
        }
        localComparisonResponsesRef.current.clear();
        latestLocalComparisonPromptRef.current = null;
    // Coming back to the new-chat screen from another conversation is a
    // navigation, not a reset: the question (and attachments) left unsent
    // there is restored, exactly like any other conversation's draft. Only
    // pressing "new" while already on that blank screen asks for it to be
    // emptied. `undefined` means nothing is blanked; `null` is the new-chat
    // draft itself.
    let blankedDraftScope: string | null | undefined = undefined;
    if (isGuestMode) {
      const existingCurrent = conversations.find((c) => c.id === currentChatIdRef.current);
      if (
        currentChatIdRef.current &&
        existingCurrent &&
        isGuestConversationEmpty(existingCurrent)
      ) {
        // Already sitting on an empty draft -- reset it in place instead of
        // piling up another empty conversation (repeatedly clicking "New
        // Chat" used to create one every time, with no cap).
        removeGuestConversationStorage(existingCurrent.id);
        blankedDraftScope = existingCurrent.id;
        const resetChat = {
          ...existingCurrent,
          title: t("sidebar.autoGeneratedNewRoom"),
          selectedModels: guestDefaultSelectedModels,
          disabledPanels: [],
          webSearchMode: APP_DEFAULTS.defaultWebSearchMode,
          selectionMode: undefined,
        };
        setConversations((prev) => prev.map((c) => (c.id === resetChat.id ? resetChat : c)));
      } else {
        const newGuestChat = {
          id: newGuestConversationId(guestWorkspaceProduct),
            title: t("sidebar.autoGeneratedNewRoom"),
            selectedModels: guestDefaultSelectedModels,
          disabledPanels: [],
          webSearchMode: APP_DEFAULTS.defaultWebSearchMode,
          createdAt: new Date().toISOString(),
          // A guest row starts its life as its own last activity, so the
          // sidebar can date it before any answer arrives.
          updatedAt: new Date().toISOString(),
        };
          setConversations((prev) => [newGuestChat, ...prev]);
        setCurrentChatId(newGuestChat.id);
        currentChatIdRef.current = newGuestChat.id;
      }
    } else {
        if (currentChatIdRef.current === null) blankedDraftScope = null;
        currentChatIdRef.current = null;
        setCurrentChatId(null);
        // A new chat starts from the saved new-conversation combination, not
        // just the representative model.
        setSelectedModels(newWorkspaceDraftModels({
            surface: mountedSurface,
            models: clampSelectedModels(uniqueStrings(userDefaultModelIds)),
            fallbackModelId: APP_DEFAULTS.defaultModelId,
        }));
    }

    setDisabledPanels([]);
    setWebSearchMode(APP_DEFAULTS.defaultWebSearchMode);
    setMemoryMode(DEFAULT_CONVERSATION_MEMORY_MODE);
    setIsDeepResearchPending(false);
    setComposerImageModelIds([]);
    if (blankedDraftScope !== undefined) discardDraft(blankedDraftScope);
      setPromptPayload(null);
      setIsInitialConversationResolved(true);

      setFocusToken((prev) => prev + 1);
  };

    // An image model picked in the catalogue's image tab. The composer and
    // its draft stay; only the models that answer the next send change.
    const selectComposerImageModel = (modelId: string) => {
        if (!inConversationImagesAllowed) return;
        if (mountedSurface === "chat") {
            setComposerImageModelIds([modelId]);
        } else if (reviewWorkspace.mode === "easy") {
            // Easy picks the image models per question; it only asks for an image.
            reviewWorkspace.setImagePromptMode(true);
        } else {
            const answering = selectedModels.filter(id => !disabledPanels.includes(id));
            setComposerImageModelIds(current => reviewImageModelSelection({
                imageModels: imageCatalog.models,
                current: current === "auto" ? [] : current,
                picked: modelId,
                providers: [...new Set(answering.flatMap(id => {
                    const model = getModel(id); return model ? [model.provider] : [];
                }))],
                slots: answering.length,
                max: Math.min(3, maxSelectableModels, imageGroupMaxModelsProp),
            }));
        }
        setFocusToken(value => value + 1);
    };

    // A Review starter card's image sentence: the same composer, asking for images.
    const handleStartImageDraft = (draftText: string, modelId?: string) => {
        setInputValue(draftText);
        setFocusToken(value => value + 1);
        // A Review continuation has no in-conversation image mode
        // (docs/policy/external-conversation-continuation.md §5.1).
        if (mountedSurface !== "workspace" || !inConversationImagesAllowed) return;
        if (reviewWorkspace.mode === "easy") {
            reviewWorkspace.setImagePromptMode(true);
            return;
        }
        // A fixed default model outlived its catalogue row: GPT Image 2 was
        // disabled and the image mode it armed could never send. The fallback
        // is an active model, preferably of a provider already answering here.
        const draftModelId = modelId ?? reviewImageDraftModelId(imageCatalog.models,
            [...new Set(selectedModels.flatMap(id => {
                const model = getModel(id); return model ? [model.provider] : [];
            }))]);
        if (!draftModelId) return;
        setComposerImageModelIds([]);
        selectComposerImageModel(draftModelId);
    };

    /*
      Turning "stop asking me" on or off, from beside the price.

      Optimistic, and deliberately so in both directions: the control has to
      answer immediately or a person cannot tell whether their click landed,
      and the value it writes is a preference rather than a fact about money
      already spent. A failed save is put back rather than left showing a
      choice the account does not hold -- silently keeping a failed "on" is
      how an account ends up generating on a press it never agreed to.
    */
    const handleImageAutoGeneratePreferenceChange = (next: boolean) => {
        const previous = imageHandoffAutoGenerate;
        setImageHandoffAutoGenerate(next);
        void fetch("/api/user/settings", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ imageHandoffAutoGenerate: next }),
        })
            .then(async (response) => {
                await discardResponseBody(response);
                if (!response.ok) setImageHandoffAutoGenerate(previous);
            })
            .catch(() => setImageHandoffAutoGenerate(previous));
    };

    // The first successful generation request created the conversation row
    // atomically server-side; adopt it so the sidebar shows it immediately.
    const handleImageConversationCreated = (conversation: {
        id: string;
        title: string;
    }) => {
        setConversations((prev) => [
            {
                id: conversation.id,
                title: conversation.title,
                kind: "image" as const,
                messageCount: 0,
            },
            ...prev,
        ]);
        // Deliberately NOT touching imageWorkspaceKey: this is the same
        // workspace continuing, so its composer settings survive.
        currentChatIdRef.current = conversation.id;
        setCurrentChatId(conversation.id);
    };

    // UX-024. Switching conversations while a response is still streaming is
    // allowed, deliberately. This used to open with `if (isSending) return;`
    // against a `const isSending = false`, so the guard never ran once -- the
    // behaviour below is what the product has always done, and the constant
    // only made it look otherwise.
    //
    // Allowing it is also the right answer, not merely the incumbent one.
    // Nothing is lost by leaving: the panel's request is not aborted here (only
    // "stop all" and the per-panel stop button abort), and app/api/chat/route.ts
    // persists the assistant message against the `conversationId` captured when
    // the send started -- never the one on screen when it finishes. The client
    // never writes an assistant message itself, so a stream cannot follow the
    // user into the conversation they switched to; tests/e2e/
    // conversation-switch-during-stream.spec.ts holds that invariant.
    //
    // Blocking would cost far more than it buys: a Deep Research run answers in
    // minutes, and refusing every sidebar click for its duration would strand
    // the user in one conversation with no indication why the click did nothing.
    const handleSelectConversation = async (
        id: string,
        skipLockCheck = false,
        surfaceHint?: ConversationSurface
    ) => {
        studyNavigationTargetRef.current = id;
        const outstandingHandoff = initialConversationHandoffRef.current;
        if (!outstandingHandoff.settled &&
            outstandingHandoff.requestedId !== id) {
            // An explicit selection of another conversation replaces the URL
            // handoff. From this point the frozen server prop is historical,
            // not a reason to suppress this selection's future notices.
            settleInitialConversationHandoff();
        }
        const navigationAttempt = allocateConversationNavigationAttempt();
        conversationNavigationAttemptRef.current = navigationAttempt;
        const selectionIdentityKey = identityNamespaceKey(identityNamespaceRef.current);
        /*
          A continuation opens at its own URL
          (docs/policy/external-conversation-continuation.md §8.2).

          First, and before any workspace state is touched: this workspace has
          no idea an imported half exists, so opening a continuation in it
          showed the Tomverse turns alone -- correct at creation time and wrong
          on every later visit, which is the worst shape a defect can have.

          The hint is what a search result carries, because a hit can name a
          conversation this list never loaded. Otherwise the row the sidebar is
          already holding answers it. Both come from the server; nothing here
          derives a surface from an id or a kind.
        */
        let targetSurface =
            surfaceHint ?? conversations.find((c) => c.id === id)?.surface;
        if (mountedSurface === "chat" && !targetSurface && !isGuestMode) {
            // A URL/list miss is not product authority. Resolve the owned row
            // before mounting a Chat transcript for an unclassified id.
            const accountId = accountConversationId(id);
            if (!accountId) {
                settleInitialConversationHandoff(id);
                return;
            }
            const originConversationId = currentChatIdRef.current;
            const lookupIsCurrent = () => Boolean(identityKey) &&
                navigationAttempt === conversationNavigationAttemptRef.current &&
                identityKey === identityNamespaceKey(identityNamespaceRef.current) &&
                originConversationId === currentChatIdRef.current;
            if (!lookupIsCurrent()) return;
            try {
                const response = await fetch(`/api/conversations/${accountId}`, { cache: "no-store" });
                if (!lookupIsCurrent()) {
                    await discardResponseBody(response);
                    return;
                }
                if (!response.ok) {
                    await discardResponseBody(response);
                    if (lookupIsCurrent()) {
                        settleInitialConversationHandoff(id);
                        showToast(t("chat.conversationOpenFailed"), "info");
                    }
                    return;
                }
                const detail = await response.json();
                if (!lookupIsCurrent()) return;
                if (!["chat", "workspace", "continuation"].includes(detail.surface)) {
                    settleInitialConversationHandoff(id);
                    return;
                }
                targetSurface = detail.surface;
            } catch {
                if (lookupIsCurrent()) {
                    settleInitialConversationHandoff(id);
                    showToast(t("chat.conversationOpenFailed"), "info");
                }
                return;
            }
        }

        // A refused click is not a departure. In particular, opening the lock
        // prompt must not turn the current conversation's pending receipt into
        // a saved-but-undispatched disposition. Promote only after all lookup
        // and lock checks have accepted the target, immediately before the
        // actual route or selection transition below.
        if (!isGuestMode && !skipLockCheck) {
            const targetConv = conversations.find((c) => c.id === id);
            if (targetConv?.isLocked) {
                setLockedSelectDialog({ id, password: "", error: "" });
                return;
            }
        }
        const commitConversationSelection = (forceRouteTransition = false) => {
            if (!forceRouteTransition && id === currentChatIdRef.current) {
              settleInitialConversationHandoff();
              return false;
            }
            if (forceRouteTransition || id !== currentChatIdRef.current) {
              promoteCurrentUndispatchedTurns(selectionIdentityKey);
            }
            conversationSelectionTicketRef.current =
              allocateConversationSelectionTicket();
            currentChatIdRef.current = id;
            settleInitialConversationHandoff();
            return true;
        };
        /*
          Navigate whenever the target's surface is not the one this mount is.

          The rule used to be "a continuation navigates", which was right while
          this workspace only ever ran at `/chat`. Now the same component also
          runs at `/continuations/[id]`, and there the *other* direction needs
          the same treatment: selecting an ordinary conversation in place would
          leave the continuation's URL and its imported prelude on screen
          beside a conversation they do not describe.

          Chat resolves unclassified rows through the owned server read above.
          Legacy Review retains its existing in-place read path.
        */
        if (targetSurface) {
            /*
              Where this row belongs, decided from this row alone.

              Two different questions, and conflating them was the bug. The
              first is whether the target's surface has a URL of its own:
              `conversationSurfaceHref` says `/continuations/[id]` for a
              continuation and `null` for the workspace, which selects in
              place. The second is whether *this mount* is that surface.

              Asking only the second one got both directions wrong. Leaving a
              continuation for an ordinary conversation dropped the id --
              `null` fell back to a bare Review workspace path
              opened naming nothing, its session restore found the
              continuation the user had just left still recorded as active,
              selected it, and this branch sent them back: a click that
              appeared to do nothing. And moving between two continuations
              matched surfaces, so it navigated nowhere at all and left
              `/continuations/[a]` in the address bar above conversation `[b]`.

              So: a surface with a per-conversation URL must be *at* that URL,
              and nothing else navigates unless the surface itself differs.
              Neither branch consults the surface this mount happens to be
              showing, the row's title, its icon, or its `kind`.
            */
            const ownPath = conversationSurfaceHref(targetSurface, id);
            if (ownPath) {
                // Already there (the arrival selection, or a re-click on the
                // open row): pushing the current path again is a history entry
                // that goes nowhere.
                if (pathname !== ownPath) {
                    // Record the departure before navigation unmounts this
                    // workspace. A late durable model-only save otherwise sees
                    // the conversation being left as "current" and emits its
                    // notice into a component tree that no longer exists.
                    commitConversationSelection(true);
                    router.push(ownPath);
                    return;
                }
            } else if (targetSurface !== routeSurface) {
                // The workspace has no per-conversation URL, so the id travels
                // as a parameter the workspace spends on arrival.
                // Review has its own canonical workspace after the product
                // cutover. The stored row, never this URL, supplies authority.
                commitConversationSelection(true);
                router.push(
                    conversationHandoffHref(targetSurface, id, REVIEW_WORKSPACE_PATH)
                );
                return;
            }
        }

        // Re-selecting the row that is already open is a semantic no-op. In
        // particular, it must not discard the request-memory Guest Auto
        // authority without advancing the selection ticket that triggers a
        // replacement capability read.
        if (
          isGuestMode &&
          isInitialConversationResolved &&
          id === currentChatIdRef.current
        ) {
          settleInitialConversationHandoff();
          return;
        }

        // Keep the continuation routing prefix closure-independent: its
        // contract is executed in isolation by the surface-boundary tests.
        // Cross-surface navigation unmounts this workspace and the identity
        // cleanup clears the pending create; in-place selection clears it here.
        localComparisonResponsesRef.current.clear();
        if (id !== currentChatIdRef.current) reviewWorkspace.clearProviders();
        pendingCreatedChatRef.current = null;
        setPendingCreatedDraftScope(null);
        latestLocalComparisonPromptRef.current = null;

        // An image conversation swaps the whole surface for the image
        // workspace: no chat drafts, model settings or panels to restore,
        // and the workspace loads its own generation history.
        const selectedTarget = conversations.find((c) => c.id === id);
        if (selectedTarget?.kind === "image") {
            // A real switch, so a new workspace instance: the timeline and the
            // poll loop of the conversation being left must not follow.
            setImageWorkspaceKey(id);
            commitConversationSelection();
            setCurrentChatId(id);
            setPromptPayload(null);
            setIsDeepResearchPending(false);
            setIsInitialConversationResolved(true);
            return;
        }

        if (isGuestMode) {
          const previousId = currentChatIdRef.current;
          if (previousId && previousId !== id) {
            const previousConv = conversations.find((c) => c.id === previousId);
            // A conversation with an unsent draft is not abandoned, even
            // though it has no messages yet: sweeping it here would delete
            // the sidebar entry the draft is meant to be restored from.
            if (
              previousConv &&
              isGuestConversationEmpty(previousConv) &&
              !hasDraft(previousId)
            ) {
              setConversations((prev) => prev.filter((c) => c.id !== previousId));
              removeGuestConversationStorage(previousId);
            }
          }
        }

      commitConversationSelection();
      setCurrentChatId(id);
	  setPromptPayload(null);
      setIsDeepResearchPending(false);

    if (isGuestMode) {
      const targetConv = conversations.find((c) => c.id === id);
      if (targetConv) {
          const restoredSelectionMode =
            targetConv.selectionMode === "manual" ||
            targetConv.selectionMode === "auto"
              ? targetConv.selectionMode
              : null;
          blankChatDefaultModeOverrideRef.current =
            restoredSelectionMode && identityKey
              ? {
                  identityKey,
                  selectionTicket: conversationSelectionTicketRef.current,
                  mode: restoredSelectionMode,
                }
              : null;
          invalidateGuestAutoCapability();
          selectionModeRef.current = restoredSelectionMode ?? "manual";
          setSelectionMode(restoredSelectionMode ?? "manual");
          const restoredModels = clampGuestWorkspaceSelectedModels(
            normalizeStringArray(
              targetConv.selectedModels,
              guestDefaultSelectedModels
            )
          );
          setSelectedModels(
            restoredModels.length
              ? restoredModels
              : guestDefaultSelectedModels
          );
          setDisabledPanels(
            normalizeStringArray(targetConv.disabledPanels, []).filter(
              (modelId) => restoredModels.includes(modelId)
            )
          );
          setWebSearchMode(normalizeWebSearchMode(targetConv.webSearchMode));
          setMemoryMode(DEFAULT_CONVERSATION_MEMORY_MODE);
        } else {
          setWebSearchMode(APP_DEFAULTS.defaultWebSearchMode);
          setMemoryMode(DEFAULT_CONVERSATION_MEMORY_MODE);
        }
      return;
    }

    if (!sessionUserId) return;

    // UI-STATE-001. The comparison shell is built from selectedModels, so
    // until this conversation's models are known the workspace renders the
    // single bootstrap default: one wide panel, "1 model" in the composer,
    // and a credit estimate priced for one request -- then jumps to three
    // panels and a three-model price the moment the detail response lands.
    // The conversation list already carries selectedModels/disabledPanels/
    // webSearchMode (GET /api/conversations returns them per row), so the
    // shell can be assembled from what is already known and the detail
    // response only refines it. This mirrors what the guest branch above
    // has always done; the authenticated branch was the one waiting.
    const knownConversation = conversations.find((c) => c.id === id);
    if (knownConversation) {
      applyConversationSettings(
        {
          selectedModels: knownConversation.selectedModels,
          disabledPanels: knownConversation.disabledPanels,
          webSearchMode: knownConversation.webSearchMode,
        },
        // No targetChatId: this is an optimistic read of the list, not the
        // server's confirmation of what this conversation is saved as, so it
        // must not seed the sync queue's confirmed state and suppress the
        // real sync.
        undefined
      );
    }

    // State invariant, checked before the request rather than after the 403:
    // only an id this account can own is ever put on an account URL. The
    // server still decides ownership -- this only stops a request that is
    // already known to be wrong from being made at all.
    const accountId = accountConversationId(id);
    if (!accountId) {
      recoverFromStaleConversation(id);
      return;
    }

	try {
	  const revisionBeforeDetailFetch =
	    modelSettingsSyncQueueRef.current.localRevision(accountId);
	  const res = await fetch(`/api/conversations/${accountId}`, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        if (navigationAttempt === conversationNavigationAttemptRef.current &&
            currentChatIdRef.current === id &&
            ["chat", "workspace", "continuation"].includes(data.surface) &&
            data.surface !== routeSurface) {
          // The in-place selection above already made `id` current, but this
          // late server-owned surface answer still leaves the mounted tree.
          // Re-run the departure barrier so durable-but-undispatched turns are
          // promoted and late receipts cannot disappear with the unmount.
          commitConversationSelection(true);
          router.push(conversationHandoffHref(data.surface, id, REVIEW_WORKSPACE_PATH));
          return;
        }
        // A detail response that lands late must not clobber newer local
        // state: neither another conversation the user has since switched
        // to, nor a model change made while this request was in flight.
        // The revision compare also covers a change that was already
        // *confirmed* during the read -- the response still predates it.
        if (
          currentChatIdRef.current === id &&
          modelSettingsSyncQueueRef.current.localRevision(accountId) ===
            revisionBeforeDetailFetch &&
          !modelSettingsSyncQueueRef.current.hasUnconfirmedChanges(accountId)
        ) {
          applyConversationSettings(data, id);
        }
      } else {
        const body = await res.json().catch(() => null);
        // A genuine 403 on someone else's conversation stays a 403 and is
        // never opened. All that happens here is that this client stops
        // holding a selection it cannot use, once, without retrying.
        if (isStaleConversationResponse(res.status, body?.code)) {
          recoverFromStaleConversation(id);
          return;
        }
	  }
    } catch (error) {
      console.error("Failed to load conversation settings:", error);
    }	

        setFocusToken((prev) => prev + 1);

    };

  // Consumes the "log in and continue this conversation" CTA's intent flag
  // (see lib/guestImport.ts) after a fresh, full-page login redirect lands
  // back here. Declared here (after handleSelectConversation/
  // fetchConversations/showToast) rather than up near the other early
  // effects because it calls all three. Still runs before the F5-restore
  // effect right below -- both fire in the same post-login render pass, and
  // this one is declared first, so it wins the race for currentChatId /
  // isInitialConversationResolved. Absence of the pending-intent flag means
  // either a plain guest session or a generic (non-CTA) login -- the latter
  // is handled by the modal-trigger effect declared further up.
  useEffect(() => {
    if (isGuestMode || !sessionUserId || !isUserSettingsLoaded) return;
    if (pendingGuestImportRef.current) return;

    const pending = consumePendingGuestImportIntent();
    if (!pending) return;

    const payload = buildGuestImportPayload(pending.conversationId);
    if (!payload || payload.messages.length === 0) return;

    pendingGuestImportRef.current = true;
    isInitialSelectedRef.current = true;

    queueMicrotask(async () => {
      const result = await importGuestConversation(payload);
      if (result.success) {
        await fetchConversations();
        void handleSelectConversation(result.conversationId);
        showToast(t("chat.guestImportCurrentSuccess"), "success");
      } else {
        showToast(t("chat.guestImportFailed"), "error");
      }
      setIsInitialConversationResolved(true);
      pendingGuestImportRef.current = false;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isGuestMode, sessionUserId, isUserSettingsLoaded]);

  const handleGuestImportComplete = useCallback(
    async (conversationIdToOpen: string | null) => {
      if (typeof window !== "undefined") {
        window.localStorage.setItem(GUEST_IMPORT_SEEN_KEY, "1");
      }
      await fetchConversations();
      if (conversationIdToOpen) {
        // The server's id for the imported conversation -- an account id, in
        // this account's namespace. The guest id it came from is never
        // selected again.
        void handleSelectConversation(conversationIdToOpen);
      }
      setIsGuestImportModalOpen(false);
      setIsInitialConversationResolved(true);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

    useEffect(() => {
        // Anything below this point decides the initial conversation one way
        // or another, so every path must end with
        // isInitialConversationResolved true. Only genuinely
        // not-yet-knowable states may return without resolving it -- an
        // early return that resolves nothing is what previously stranded
        // isModelSelectionReady (and the mobile model-summary skeleton) for
        // the whole session.
        if (isGuestMode || !isUserSettingsLoaded || !isConversationsLoaded) return;
        // conversations.length === 0 is only meaningful once the list has
        // actually loaded; the new-account carryover effect above owns that
        // case (and its guest-import handoff).
        if (conversations.length === 0 || pendingGuestImportRef.current) return;

        if (reviewChatFreshIntentRef.current || (mountedSurface === "chat" && new URLSearchParams(window.location.search).has(REVIEW_CHAT_PARAM))) {
          isInitialSelectedRef.current = true;
          setIsInitialConversationResolved(true);
          return;
        }
        const params = new URLSearchParams(window.location.search);
        const hasUrlSelectionPreset = params.has("models") || params.has("prompt");
        // A ?models=/?prompt= landing takes its selection from the URL rather
        // than from a restore, so the comparison-preset effect owns the first
        // resolution. After it has applied (or declined) the preset, a later
        // pass -- e.g. an account switch re-running the bootstrap -- resolves
        // here instead, because that effect never runs twice.
        if (hasUrlSelectionPreset && !comparisonPresetAppliedRef.current) return;

        /*
          A URL that names a conversation wins over both the open client state
          and the tab's last conversation.

          This must run before the `currentChatId` early return below. App
          Router may retain this client tree when crossing Chat and Review, so
          the state can still name B while the new URL explicitly hands Review
          conversation A back to this workspace. Treating B as "already open"
          would leave the URL handoff unspent and would also prevent A-bound
          durable dispositions from being consumed.

          The applied value is the id, not a component-lifetime boolean. A ->
          B -> A is therefore two distinct handoffs even when React preserves
          the component. Routed through `handleSelectConversation` like any
          other selection, so ownership, lock and surface checks remain intact.
        */
        if (
            initialConversationId &&
            initialConversationAppliedRef.current !== initialConversationId &&
            conversations.some(
                (conversation) => conversation.id === initialConversationId
            )
        ) {
            initialConversationAppliedRef.current = initialConversationId;
            /*
              The handoff parameter is spent the moment it is honoured.

              `/chat?conversation=[id]` is how a click on another surface hands
              this workspace the conversation it named. Once applied it would
              only be a claim about which conversation is open, and the
              workspace changes that in place on every subsequent sidebar
              click -- so within seconds the address bar would be naming a
              conversation the user is no longer in, and a reload or a shared
              link would reopen it.

              `replaceState`, never a pushed entry: Back must return to the
              screen the user came from, not replay this selection. The
              continuation's own path carries no parameter and is left alone.
            */
            if (routeSurface !== "chat" && window.location.search.includes(CONVERSATION_HANDOFF_PARAM)) {
                const url = new URL(window.location.href);
                url.searchParams.delete(CONVERSATION_HANDOFF_PARAM);
                window.history.replaceState(
                    window.history.state,
                    "",
                    `${url.pathname}${url.search}${url.hash}`
                );
            }
            queueMicrotask(() => {
                void handleSelectConversation(initialConversationId);
                setIsInitialConversationResolved(true);
            });
            return;
        }

        if (
            initialConversationId &&
            initialConversationAppliedRef.current !== initialConversationId &&
            !conversations.some(
                (conversation) => conversation.id === initialConversationId
            )
        ) {
            // The owned first-page list is authoritative for this bootstrap.
            // A missing/unowned URL id cannot remain an eternal in-flight
            // handoff: remember that it was handled and allow the user's
            // fallback selection to consume its own future disposition.
            initialConversationAppliedRef.current = initialConversationId;
            settleInitialConversationHandoff(initialConversationId);
        }

        // A route without a named conversation re-arms a future handoff of the
        // same id. This matters when the URL sequence is A -> unnamed -> A and
        // the App Router retains the client component throughout.
        if (!initialConversationId) {
            initialConversationAppliedRef.current = null;
        }

        if (
            currentChatId ||
            isInitialSelectedRef.current ||
            comparisonPresetRequestedRef.current ||
            hasUrlSelectionPreset
        ) {
            // A conversation is already open, an initial selection already
            // ran, or the URL already decided the models. No restore will
            // happen, so the selection is final and readiness must resolve.
            queueMicrotask(() => setIsInitialConversationResolved(true));
            return;
        }

        isInitialSelectedRef.current = true;

        // A same-tab reload (F5, crash recovery) should return to whatever
        // conversation was open, not send the user back through the welcome
        // screen the way an actual new tab/session does. Only restore if the
        // saved id still belongs to this user's just-loaded conversation
        // list -- covers a deleted conversation, another user's leftover id
        // after a sign-out/sign-in in the same tab, etc. -- and
        // handleSelectConversation itself still re-prompts for a locked
        // conversation's password rather than silently opening it.
        const savedChatId = window.sessionStorage.getItem(activeConversationStorageKey);
        /*
          A restore reopens what was on screen; it never navigates.

          The saved id belongs to whichever surface last wrote it, and this
          mount is one particular surface. Restoring one that belongs to
          another would send the browser somewhere the user did not ask to go
          -- and when the user got here *by leaving* that very conversation,
          the destination is the screen they just left. That was the second
          half of the redirect defect: `/chat` reopened the continuation whose
          sidebar had just sent them away.

          So a saved conversation from another surface is simply not restored.
          It is not forgotten either: the id stays in session storage, so
          returning to its own surface still finds it. A row this list has not
          classified (`undefined`) reads as the workspace, which is what every
          conversation was before continuations existed.
        */
        const savedRow = savedChatId
            ? conversations.find((conversation) => conversation.id === savedChatId)
            : undefined;
        const restorableChatId =
            savedRow && (savedRow.surface ?? "workspace") === routeSurface
                ? savedRow.id
                : null;

        // Returning users with nothing to restore land on the welcome-home
        // screen instead of having their most recent conversation
        // auto-opened (privacy + lets them choose continue-vs-new rather
        // than deciding for them). Existing conversations remain one tap
        // away via the sidebar / recent cards.
        queueMicrotask(() => {
            if (restorableChatId) {
                void handleSelectConversation(restorableChatId);
            }
            setIsInitialConversationResolved(true);
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
        conversations,
        currentChatId,
        initialConversationId,
        isConversationsLoaded,
        isGuestMode,
        isUserSettingsLoaded,
        mountedSurface,
        settleInitialConversationHandoff,
    ]);

    const handleLock = async (id: string, password: string) => {
        try {
            const response = await fetch(`/api/conversations/${id}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ password }),
            });
            if (!response.ok) {
                const data = await response.json().catch(() => null);
                showToast(
                    data?.code === "INVALID_LOCK_PASSWORD"
                        ? t("sidebar.passwordLength")
                        : t("sidebar.wrongPassword"),
                    "error"
                );
                return;
            }
            await discardResponseBody(response);
            setConversations((prev) =>
                prev.map((c) => (c.id === id ? { ...c, isLocked: true } : c))
            );
        } catch (e) {
            console.error("Failed to lock conversation:", e);
            dispatchAppToast(t("chat.chatLockFailed"), "error");
        }
    };

    const submitUnlock = async (id: string, currentPassword: string) => {
        const targetConv = conversations.find((c) => c.id === id);
        if (!targetConv?.isLocked) return;

        try {
            const response = await fetch(`/api/conversations/${id}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ password: null, currentPassword }),
            });
            if (!response.ok) {
                const data = await response.json().catch(() => null);
                setUnlockDialog({
                    id,
                    password: "",
                    error: data?.code === "LOCK_RATE_LIMITED"
                        ? t("sidebar.lockRateLimited")
                        : t("sidebar.wrongPassword"),
                });
                return;
            }
            await discardResponseBody(response);
            setConversations((prev) =>
                prev.map((c) => (c.id === id ? { ...c, isLocked: false } : c))
            );
            setUnlockDialog(null);
        } catch (e) {
            console.error("Failed to unlock conversation:", e);
            dispatchAppToast(t("chat.chatUnlockFailed"), "error");
        }
    };

    const handleUnlock = async (id: string) => {
        const targetConv = conversations.find((c) => c.id === id);
        if (!targetConv?.isLocked) return;
        setUnlockDialog({ id, password: "", error: "" });
    };

  const handleRename = async (id: string, newTitle: string) => {
    if (isGuestMode) {
        setConversations((prev) =>
        prev.map((c) => (c.id === id ? { ...c, title: newTitle } : c))
      );
    } else {      
      try {
        // UX-015. `fetch` resolves for a 4xx or 5xx, so without this check a
        // rejected rename refetched the list and put the old title back with
        // no explanation -- indistinguishable from the rename never having
        // been typed.
        const response = await fetch(`/api/conversations/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title: newTitle }),
        });
        if (!response.ok) {
          // A reserved name is the owner's to change, not a transient failure,
          // so it gets its own sentence (lib/continuationTitlePreservation.ts).
          const code = await response
            .json()
            .then((body: { code?: unknown }) => body?.code)
            .catch(() => undefined);
          dispatchAppToast(
            t(
              code === "CONVERSATION_TITLE_RESERVED"
                ? "chat.chatRenameReserved"
                : "chat.chatRenameFailed"
            ),
            "error"
          );
          return;
        }
        await discardResponseBody(response);
        fetchConversations();
      } catch (error) {
        console.error("Failed to rename conversation:", error);
        dispatchAppToast(t("chat.chatRenameFailed"), "error");
      }
    }
  };

  const executeDelete = async (id: string) => {
    // A deleted conversation can never be returned to, so its draft has
    // nowhere left to be restored into: drop it (and release its previews)
    // rather than leak an entry nothing can reach. Other conversations'
    // drafts are untouched.
    discardDraft(id);
    if (isGuestMode) {
      const updated = conversations.filter((c) => c.id !== id);
      setConversations(updated);
      removeGuestConversationStorage(id);

      if (currentChatId === id) {
        const nextId = updated.length > 0 ? updated[0].id : null;
        setCurrentChatId(nextId);
        currentChatIdRef.current = nextId;
      }
      if (updated.length === 0) {
        localStorage.removeItem(guestConversationsStorageKey);
      }
    } else {    
      try {
        const response = await fetch(`/api/conversations/${id}`, {
          method: "DELETE",
        });
        // UX-015. Same reason as the rename above, and worse here: a refused
        // delete left the conversation in the list, which reads as the click
        // having missed rather than as the server saying no.
        await discardResponseBody(response);
        if (!response.ok) throw new Error(`Delete failed: ${response.status}`);

        // A deleted conversation can never be PATCHed again -- drop any
        // queued or confirmed sync state it still holds.
        modelSettingsSyncQueueRef.current.reset(id);
        // Gone from the list now, not when the refetch lands: anything keyed
        // on the list -- a search answer that quotes this conversation among
        // them -- must not outlive the delete by a network round trip.
        setConversations((prev) => prev.filter((conversation) => conversation.id !== id));
        // The ref, not the closure: the confirmation closes before the request,
        // so the reader may have opened another conversation while it ran.
        if (currentChatIdRef.current === id) {
          handleNewChat();
        }
        fetchConversations();
      } catch (error) {
        console.error("Failed to delete conversation:", error);
        dispatchAppToast(t("chat.chatDeleteFailed"), "error");
      }
    }
  };

  const handleDelete = async (id: string) => {
    setPendingDeleteId(id);
  };

  /*
    The sidebar archives, restores and deletes a selection through its own
    request (lib/conversationBulkActions.ts) and says so here. A deleted id
    gets what a single delete gives it -- its draft and model-sync state
    dropped, and a new chat if it was open -- and the list is read again.
  */
  const conversationsChangedRef = useRef<(detail: ConversationsChangedDetail) => void>(() => {});
  useEffect(() => {
    conversationsChangedRef.current = (detail) => {
      const deleted = new Set(detail.deletedIds ?? []);
      if (deleted.size > 0) {
        for (const id of deleted) {
          discardDraft(id);
          modelSettingsSyncQueueRef.current.reset(id);
        }
        setConversations((prev) => prev.filter((conversation) => !deleted.has(conversation.id)));
        if (currentChatIdRef.current && deleted.has(currentChatIdRef.current)) handleNewChat();
      }
      void fetchConversations();
    };
  });
  useEffect(() => {
    const onChanged = (event: Event) =>
      conversationsChangedRef.current((event as CustomEvent<ConversationsChangedDetail>).detail ?? {});
    window.addEventListener(CONVERSATIONS_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(CONVERSATIONS_CHANGED_EVENT, onChanged);
  }, []);

  // ---- Project workspace handlers ----------------------------------------
  /** "New chat in project": the create request will carry the project id. */
  const startProjectChat = (projectId: string) => {
    // Already on the blank new-chat screen with nothing pre-created: keep that
    // screen (and its draft) and only bind the project. Anywhere else, go
    // through the ordinary new-chat path so nothing stale is reused.
    if (currentChatId !== null || pendingCreatedChatRef.current) handleNewChat();
    else openProjectWorkspace(null, "replace");
    setPendingProjectId(projectId);
    pendingProjectIdRef.current = projectId;
    setFocusToken((value) => value + 1);
  };
  const openProjectConversation = (
    conversationId: string,
    hint: { continuation: boolean; productKey: string | null } | null
  ) => {
    openProjectWorkspace(null);
    void handleSelectConversation(
      conversationId,
      false,
      hint ? conversationSurface({ hasContinuationBridge: hint.continuation, productKey: hint.productKey }) : undefined
    );
  };
  const handleProjectWorkspaceDeleted = (projectId: string) => {
    setConversations((rows) => rows.map((row) => (row.projectId === projectId ? { ...row, projectId: null } : row)));
    setServerConversationProject((current) => (current?.projectId === projectId ? { ...current, projectId: null } : current));
    if (pendingProjectIdRef.current === projectId) {
      setPendingProjectId(null);
      pendingProjectIdRef.current = null;
    }
    projectScope.clearReferences();
    announceProjectChanged();
    openProjectWorkspace(null, "replace");
  };
  const projectWorkspaceNode = activeProjectRoute ? (
    activeProjectRoute.kind === "new" ? (
      <ProjectCreateScreen
        key="project-create"
        onCancel={() => openProjectWorkspace(null)}
        onCreated={(project) => openProjectWorkspace({ kind: "project", projectId: project.id, tab: "overview" }, "replace")}
      />
    ) : (
      <ProjectWorkspaceScreen
        key={activeProjectRoute.projectId}
        projectId={activeProjectRoute.projectId}
        tab={activeProjectRoute.tab}
        onNavigate={openProjectWorkspace}
        onOpenConversation={openProjectConversation}
        onNewChat={startProjectChat}
        onDeleted={handleProjectWorkspaceDeleted}
        // An archived conversation is put away here too; the sidebar's
        // "Archived" filter is where it is found.
        conversations={conversations.filter((conversation) => !conversation.archived).map((conversation) => ({
          id: conversation.id,
          title: conversation.title,
          projectId: conversation.projectId ?? null,
          surface: conversation.surface,
          isLocked: conversation.isLocked,
          kind: conversation.kind,
        }))}
      />
    )
  ) : undefined;
  const projectComposerBarNode = projectsAvailable && effectiveProjectId && !activeProjectRoute ? <ProjectComposerBar /> : undefined;
  const temporaryChatNotice = <TemporaryChatNotice controller={temporaryChat} currentChatId={currentChatId} inProject={Boolean(effectiveProjectId)} onEnd={handleNewChat} />;
  
  /**
   * The single mutation path for a conversation's model selection. Every
   * change -- user toggles, panel swaps, ?models= presets, programmatic
   * updates -- goes through here so the screen state and the per-conversation
   * sync queue can never disagree about what the latest selection is.
   */
  const mutateModelSettings = useCallback(
    (
      targetChatId: string | null,
      nextModels: string[],
      nextDisabled: string[]
    ) => {
      if (mountedSurface === "chat" && nextModels.length !== 1) {
        showToast(t("chat.singleModelRequired"), "info");
        return;
      }
      const models = uniqueStrings(nextModels);
      const disabled = uniqueStrings(nextDisabled).filter((modelId) =>
        models.includes(modelId)
      );
      setSelectedModels(models);
      setDisabledPanels(disabled);
      // Written synchronously (not only via the state-mirroring effect) so a
      // send barrier that runs before React commits still captures this
      // change.
      latestModelSettingsRef.current = { models, disabled };
      if (isGuestMode && targetChatId) {
        // Guest rows exist only in this product's local namespace. Persist the
        // exact one-model Chat replacement (or Review comparison edit) there
        // so a reload cannot resurrect the model selection the user replaced.
        setConversations((current) =>
          current.map((conversation) =>
            conversation.id === targetChatId
              ? {
                  ...conversation,
                  selectedModels: models,
                  disabledPanels: disabled,
                }
              : conversation
          )
        );
      }
      const syncTargetId = accountConversationId(targetChatId);
      if (!syncTargetId || !sessionUserId) return;
      const syncModels = clampSelectedModels(models);
      modelSettingsSyncQueueRef.current.enqueue(syncTargetId, {
        models: syncModels,
        disabled: disabled.filter((modelId) => syncModels.includes(modelId)),
      });
    },
    [accountConversationId, clampSelectedModels, isGuestMode, mountedSurface, sessionUserId, showToast, t]
  );

  // Deliberate user action (picked from the tools sheet), not the frequent
  // rapid-toggle case selectedModels' debounced sync guards against -- an
  // immediate PATCH is simpler and correct here. Guests have no server
  // record to PATCH; their conversations array (already localStorage-backed
  // by the effect below) is updated directly instead.
  const updateWebSearchMode = (mode: WebSearchMode) => {
    setWebSearchMode(mode);
    webSearchModeRef.current = mode;
    if (isGuestMode) {
      if (currentChatId) {
        setConversations((prev) =>
          prev.map((conversation) =>
            conversation.id === currentChatId
              ? { ...conversation, webSearchMode: mode }
              : conversation
          )
        );
      }
      return;
    }
    const webSearchTargetId = accountConversationId(currentChatId);
    if (!webSearchTargetId || !sessionUserId) return;
    void fetch(`/api/conversations/${webSearchTargetId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ webSearchMode: mode }),
    })
      .then(discardResponseBody)
      .catch((error) => {
        console.error("Failed to sync web search mode:", error);
      });
  };

  /**
   * The send barrier every send path runs before /api/chat or the comparison
   * preflight: full comparison sends, single-model sends, per-panel
   * follow-ups, both retry paths and the deep-research auto-send. It captures
   * the selection this send is being made with and resolves only once the
   * server has confirmed that exact snapshot -- "no pending request" is not
   * treated as success, so a selection the server never saw can no longer be
   * sent against.
   */
  const ensureModelSettingsReady = async (targetChatId: string) => {
    if (mountedSurface === "chat" && latestModelSettingsRef.current.models.length !== 1) {
      showToast(t("chat.singleModelRequired"), "info");
      return false;
    }
    if (isGuestMode || !sessionUserId) {
      return true;
    }
    const accountId = accountConversationId(targetChatId);
    if (!accountId) {
      recoverFromStaleConversation(targetChatId);
      return false;
    }
    const capturedModels = clampSelectedModels(
      latestModelSettingsRef.current.models
    );
    const captured: ModelSettingsSnapshot = {
      models: capturedModels,
      disabled: uniqueStrings(latestModelSettingsRef.current.disabled).filter(
        (modelId) => capturedModels.includes(modelId)
      ),
    };
    const outcome = await modelSettingsSyncQueueRef.current.ensureConfirmed(
      accountId,
      captured
    );
    if (
      outcome.status === "confirmed" &&
      captured.models.every((modelId) =>
        outcome.confirmed.models.includes(modelId)
      )
    ) {
      return true;
    }

    const traceId =
      outcome.status === "failed" ? outcome.traceId : crypto.randomUUID();
    console.error(JSON.stringify({
      event: "chat_model_settings_flush_failed",
      traceId,
      conversationId: targetChatId,
      outcome: outcome.status,
      capturedModelIds: captured.models,
      confirmedModelIds: outcome.confirmed?.models ?? null,
    }));
    // The send is abandoned; the screen recovers to the last state the
    // server actually confirmed so what is shown is what a retry would be
    // allowed to use.
    const confirmed = outcome.confirmed;
    if (confirmed && currentChatIdRef.current === targetChatId) {
      setSelectedModels(confirmed.models);
      setDisabledPanels(confirmed.disabled);
      latestModelSettingsRef.current = confirmed;
    }
    showToast(
      `${t("chat.modelSettingsSyncFailed")} (${t("chat.traceId")}: ${traceId})`,
      "error"
    );
    return false;
  };

  // ChatApp retries, follow-ups and payload sends bypass handleGlobalSubmit,
  // but each crosses onBeforeModelSend. A fixture must refuse that barrier
  // before any Message write or provider-facing request can start.
  const ensureModelSettingsReadyForChatApp = async (targetChatId: string) => {
    const loopbackGate = window as typeof window & {
      __tomverseChatBeforeModelSendGate?: Promise<void>;
      __tomverseChatBeforeModelSendStarted?: boolean;
      __tomverseChatBeforeModelSendCallCount?: number;
      __tomverseChatBeforeModelSendHoldOnCall?: number;
    };
    if (window.location.hostname === "127.0.0.1" &&
        loopbackGate.__tomverseChatBeforeModelSendGate) {
      const callCount = (loopbackGate.__tomverseChatBeforeModelSendCallCount ?? 0) + 1;
      loopbackGate.__tomverseChatBeforeModelSendCallCount = callCount;
      if (loopbackGate.__tomverseChatBeforeModelSendHoldOnCall === undefined ||
          loopbackGate.__tomverseChatBeforeModelSendHoldOnCall === callCount) {
        loopbackGate.__tomverseChatBeforeModelSendStarted = true;
        await loopbackGate.__tomverseChatBeforeModelSendGate;
      }
    }
    return promptRefinerMode === "e2e_fixture"
      ? false
      : ensureModelSettingsReady(targetChatId);
  };

  useEffect(() => {
    if (
      comparisonPresetAppliedRef.current ||
      status === "loading" ||
      !isUserSettingsLoaded
    ) {
      return;
    }

    const params = new URLSearchParams(window.location.search);
    const requestedModels = uniqueStrings(
      (params.get("models") || "")
        .split(",")
        .map((modelId) => modelId.trim())
        .filter(isEnabledModelId)
    ).slice(0, APP_DEFAULTS.maxSelectedModels);
    const requestedPrompt = (params.get("prompt") || "").trim().slice(0, 1200);
    const fileHandoffToken = params.get(REVIEW_FILE_HANDOFF_PARAM);
    // Captured before the params are stripped below: the restore effect keys
    // its stand-down on the raw presence of these keys, so readiness has to be
    // handed back on exactly the same condition.
    const hadUrlSelectionPreset = params.has("models") || params.has("prompt");

    if (requestedModels.length === 0 && !requestedPrompt) {
      comparisonPresetAppliedRef.current = true;
      // A ?models=/?prompt= URL that carries nothing usable still makes the
      // restore effect above stand down, so this effect has to hand
      // readiness back rather than leave it unresolved. Deferred like every
      // other bootstrap transition in this file so it never cascades a
      // render from inside the effect body.
      if (hadUrlSelectionPreset) {
        queueMicrotask(() => setIsInitialConversationResolved(true));
      }
      return;
    }

    comparisonPresetRequestedRef.current = true;
    let cancelled = false;
    // Preserve the common Guest allowlist clamp as the first boundary. Chat
    // may narrow that already-authorized selection to one model, while Review
    // keeps the existing comparison width.
    const guestPresetModels = isGuestMode
      ? clampGuestSelectedModels(requestedModels)
      : [];
    const presetModels = isGuestMode
      ? guestWorkspaceProduct === "chat"
        ? guestPresetModels.slice(0, 1)
        : guestPresetModels
      : clampSelectedModels(requestedModels).slice(0, maxSelectableModels);

    queueMicrotask(() => {
      if (cancelled) return;
      comparisonPresetAppliedRef.current = true;
      if (presetModels.length > 0) {
        // Through the central mutation so a preset applied onto an already
        // open account conversation is also written to the server -- a
        // preset that only changed the screen left the very next send to be
        // refused with MODEL_NOT_SELECTED.
        mutateModelSettings(currentChatId, presetModels, []);
        if (currentChatId) {
          setConversations((current) =>
            current.map((conversation) =>
              conversation.id === currentChatId
                ? {
                    ...conversation,
                    selectedModels: presetModels,
                    disabledPanels: [],
                  }
                : conversation
            )
          );
        }
      }
      // Taken whether or not it matches, so no later arrival can reuse it.
      const fileContext = fileHandoffContextRef.current;
      const fileHandoff = takeReviewFileHandoff(fileHandoffToken, fileContext.identityKey) &&
        fileContext.isReview;
      if (requestedPrompt && fileHandoff) {
        // Draft restore has already run (useConversationDrafts adopts the
        // staged product-switch snapshot in a layout effect). A draft the
        // person was writing -- text or files -- is theirs: it is kept as it
        // is, never merged with the Chat question, and no file prompt is
        // attached to it.
        const draft = fileContext.readDraft();
        if (draft.text.trim() || draft.attachments.length > 0) {
          showToast(t("chat.compareInReviewDraftKept"), "info");
        } else {
          setInputValue(requestedPrompt);
          setFileReattachDraftKey(fileContext.activeDraftKey);
        }
      } else if (requestedPrompt) {
        setInputValue((current) => current || requestedPrompt);
      }
      // The models are applied in this same microtask, so resolving here
      // never paints a stale count before correcting it -- which is the whole
      // reason the model-summary skeleton exists.
      if (hadUrlSelectionPreset) setIsInitialConversationResolved(true);

      params.delete("models");
      params.delete("prompt");
      params.delete("source");
      params.delete(REVIEW_FILE_HANDOFF_PARAM);
      const nextSearch = params.toString();
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}${window.location.hash}`
      );
    });

    return () => {
      cancelled = true;
    };
  }, [
    currentChatId,
    clampGuestSelectedModels,
    guestWorkspaceProduct,
    clampSelectedModels,
    isGuestMode,
    mutateModelSettings,
    setInputValue,
    isUserSettingsLoaded,
    maxSelectableModels,
    isEnabledModelId,
    showToast,
    status,
    t,
  ]);

  const researchPreview = useResearchPreview({
    identityKey, conversationId: currentChatId, modelId: selectedModels[0], question: inputValue.trim(), locale: lang, assistantProfileId: currentChatId ? undefined : pendingProfileId,
    revision: JSON.stringify([assistantProfile, assistantProfileRemovedAt, accountUsage?.plan]),
    enabled: mountedSurface === "chat" && !isGuestMode && selectionMode === "manual" &&
      selectedModels.length === 1 && activeModelCount === 1,
  });

  // STG-F003: nothing marks the composer busy until well after the submit
  // path has awaited a conversation create, the model-settings flush and the
  // preflight, so a second Enter -- or an Enter racing the send button --
  // inside that window used to start a second, fully independent comparison:
  // two preflights, two saved user messages, two charges for one intent. One
  // submit at a time, and the flag is released in `finally` so a rejected or
  // aborted attempt can never wedge the composer shut.
  const handleGlobalSubmit = async (
    options?: GlobalSubmitOptions,
    inheritedJourney?: ConnectedJourney | null,
  ): Promise<void> => {
    // Carry the original click through routing/preparation and recursive re-entry.
    const submitJourney = inheritedJourney === undefined
      ? !isGuestMode && typeof options?.overrideText !== "string"
        ? captureJourneyDraft(connectedDraftScope(mountedSurface, activeDraftKey)) : null
      : inheritedJourney;
    if (reviewHandoffAccess.pending || reviewHandoffAccess.failed ||
        (isReviewHandoff && (!draftHydrated || draftConflict || draftSyncFailed))) {
      showToast(reviewContinuationHandoffCopy.draftFailed, "info");
      return;
    }
    if (isReviewHandoff && (attachments.length > 0 || options?.researchMode || options?.deepResearchDepth || options?.imageTurnsByModel)) {
      showToast(attachments.length > 0 ? reviewContinuationHandoffCopy.attachmentsUnsupported : reviewContinuationHandoffCopy.unsupported, "info");
      return;
    }
    const submittedAtMonotonicMs = options?.submittedAtMonotonicMs ?? performance.now();
    const ordinaryComposerSend = options === undefined || (options.reasoningEffort !== undefined && Object.keys(options).length === 1);
    if (promptRefinerMode === "e2e_fixture") {
      // This mode only exercises a no-cost pre-send proposal. It cannot
      // authorize any Chat dispatch, including after conversation switches,
      // draft restoration or an overrideText caller. A browser-local accepted
      // marker would not survive every restore/remount path safely.
      return;
    }
    if (mountedSurface === "workspace" && inConversationImagesAllowed &&
      reviewWorkspace.mode === "professional" &&
      ordinaryComposerSend && composerImageModelIds.length > 0) {
      const models = composerImageModelIds.map(id => imageCatalog.getModel(id));
      if (models.some(model => !model || model.disabledReason) || isGuestMode || !imageGenerationEnabled ||
        !planAllowsImageGeneration(accountUsage?.plan ?? "Free")) return;
      if (!inputValue.trim()) return;
      const textModels = AVAILABLE_MODELS.filter(item => item.enabled && canUseModelWithPlan(currentAccessPlan, item));
      const answering = selectedModels.filter(id => !disabledPanels.includes(id));
      // Every answering panel is an image model now: one image per panel,
      // hosted by the selected panels first so the chat models come back.
      const plan = reviewImageTurnPlan({
        choices: models.flatMap(model => model ? [{ provider: imageModelOwner(model) as string, modelId: model.id }] : []),
        panels: [...answering, ...textModels.map(item => item.id).filter(id => !answering.includes(id))],
        models: textModels, preset: "standard", comparisonId: crypto.randomUUID(),
      });
      if (!plan) { reviewWorkspace.setError(reviewWorkspaceCopy[lang].failed); return; }
      // The chat models stay selected for the way back; only hosts send.
      let panels = [...selectedModels, ...plan.panelIds.filter(id => !selectedModels.includes(id))];
      while (panels.length > maxSelectableModels) {
        const drop = [...panels].reverse().find(id => !plan.panelIds.includes(id));
        if (!drop) break;
        panels = panels.filter(id => id !== drop);
      }
      flushSync(() => mutateModelSettings(currentChatIdRef.current, panels,
        disabledPanels.filter(id => panels.includes(id) && !plan.panelIds.includes(id))));
      return handleGlobalSubmitRef.current({ submittedAtMonotonicMs, reviewRouteChecked: true,
        imageIntentChecked: true, imageTurnsByModel: plan.turns, overrideModelIds: plan.panelIds }, submitJourney);
    }
    const professionalImageRouting = mountedSurface === "workspace" &&
      inConversationImagesAllowed &&
      ordinaryComposerSend &&
      reviewWorkspace.mode === "professional" && chatImageIntentEnabled && imageGenerationEnabled &&
      !isGuestMode && attachments.length === 0 && planAllowsImageGeneration(accountUsage?.plan ?? "Free");
    if (mountedSurface === "workspace" && (reviewWorkspace.mode === "easy" || professionalImageRouting) &&
      !options?.reviewRouteChecked) {
      if (!isModelSelectionReady || !isInitialConversationResolved) return;
      if ((!reviewEasyAvailable && !professionalImageRouting) || isGuestMode) {
        reviewWorkspace.setError(reviewWorkspaceCopy[lang].unavailable);
        return;
      }
      if (reviewRoutingPendingRef.current) return;
      const routeText = options?.overrideText ?? inputValue;
      if (!routeText.trim()) return;
      const routeMode = reviewWorkspace.mode;
      const providers = (routeMode === "easy" && reviewWorkspace.providersConfigured ? reviewWorkspace.providers :
        [...new Set(selectedModels.filter(id => !disabledPanels.includes(id)).flatMap(id => {
          const model = getModel(id); return model ? [model.provider] : [];
        }))]).slice(0, Math.min(3, maxSelectableModels));
      if (!providers.length) return;
      const scope = composerDraftConversationId;
      const routeRequestedKind = reviewWorkspace.imagePromptMode;
      const ticket = conversationSelectionTicketRef.current;
      const epoch = submitIdentityFenceRef.current.epoch;
      const owner = identityKey;
      const draft = readDraft(scope);
      const attachmentIds = draft.attachments.map(attachment => attachment.id);
      reviewRoutingPendingRef.current = true;
      reviewWorkspace.setPending(true);
      reviewWorkspace.setError(null);
      let decision;
      try {
        const previous = latestLocalComparisonPromptRef.current
          ? localComparisonResponsesRef.current.get(latestLocalComparisonPromptRef.current)?.values().next().value : undefined;
        decision = await askReviewRoute({ text: routeText, providers, context: previous?.slice(0, 600),
          ...(professionalImageRouting ? { imageOnly: true } : {}),
          requestedKind: routeRequestedKind ? "image" : undefined,
          hasImages: draft.attachments.some(attachment => attachment.mediaType.startsWith("image/")) });
      } finally {
        reviewRoutingPendingRef.current = false;
        reviewWorkspaceRef.current.setPending(false);
      }
      const live = readDraft(scope);
      const liveProviders = routeMode === "easy" && reviewWorkspaceRef.current.providersConfigured ? reviewWorkspaceRef.current.providers :
        [...new Set(latestModelSettingsRef.current.models.filter(id => !latestModelSettingsRef.current.disabled.includes(id)).flatMap(id => {
          const model = getModel(id); return model ? [model.provider] : [];
        }))];
      if (!owner || owner !== identityNamespaceKey(identityNamespaceRef.current) ||
        epoch !== submitIdentityFenceRef.current.epoch || ticket !== conversationSelectionTicketRef.current ||
        live.text !== draft.text || !sameStringList(attachmentIds, live.attachments.map(a => a.id)) ||
        reviewWorkspaceRef.current.mode !== routeMode ||
        reviewWorkspaceRef.current.imagePromptMode !== routeRequestedKind ||
        (liveProviders.length > 0 && !sameStringList(providers, liveProviders))) return;
      if (!decision) {
        if (professionalImageRouting) return handleGlobalSubmitRef.current({ ...options, submittedAtMonotonicMs, reviewRouteChecked: true, imageIntentChecked: true }, submitJourney);
        reviewWorkspace.setError(reviewWorkspaceCopy[lang].failed); return;
      }
      if (decision.kind === "blocked") {
        reviewWorkspace.setError(t(imageGenerationEnabled ? "chat.imageGenerationPlanGateBody" : "chat.imageGenerationDisabledNotice")); return;
      }
      if (professionalImageRouting && decision.kind === "text") {
        return handleGlobalSubmitRef.current({ ...options, submittedAtMonotonicMs, reviewRouteChecked: true, imageIntentChecked: true }, submitJourney);
      }
      const chosen = decision.choices.flatMap(choice => choice.modelId ? [choice.modelId] : []);
      if (decision.kind === "image") {
        if (!inConversationImagesAllowed) {
          // Easy still picks text models per question on a continuation; an
          // image answer is refused before anything is saved
          // (docs/policy/external-conversation-continuation.md §5.1).
          reviewWorkspace.setError(t("continuation.imagesUnavailable")); return;
        }
        if (chosen.length > imageGroupMaxModelsProp) {
          reviewWorkspace.setError(t("chat.imageGenerationModelLimitNotice").replace("{max}", String(imageGroupMaxModelsProp))); return;
        }
        const plan = reviewImageTurnPlan({ choices: decision.choices, panels: selectedModels,
          models: AVAILABLE_MODELS.filter(model => model.enabled && canUseModelWithPlan(currentAccessPlan, model)),
          preset: decision.preset, comparisonId: crypto.randomUUID() });
        if (!plan) { reviewWorkspace.setError(reviewWorkspaceCopy[lang].failed); return; }
        reviewWorkspace.setImageRequest(false);
        reviewWorkspace.setUnsupportedProviders([]);
        flushSync(() => mutateModelSettings(currentChatIdRef.current, plan.panelIds, []));
        return handleGlobalSubmitRef.current({ ...options, submittedAtMonotonicMs, reviewRouteChecked: true,
          imageIntentChecked: true, imageTurnsByModel: plan.turns }, submitJourney);
      }
      if (!chosen.length || decision.choices.some(choice => !choice.modelId)) {
        reviewWorkspace.setError(reviewWorkspaceCopy[lang].noText); return;
      }
      reviewWorkspace.setImageRequest(false);
      reviewWorkspace.setUnsupportedProviders([]);
      const manualSelection = reviewProfessionalSelectionRef.current;
      if (manualSelection?.identityKey !== owner || manualSelection.ticket !== ticket) {
        reviewProfessionalSelectionRef.current = {
          identityKey: owner, ticket, models: [...latestModelSettingsRef.current.models],
          disabled: [...latestModelSettingsRef.current.disabled],
        };
      }
      // Commit both the panels and the submit closure before ordinary dispatch.
      flushSync(() => mutateModelSettings(currentChatIdRef.current, chosen, []));
      if (owner !== identityNamespaceKey(identityNamespaceRef.current) ||
        epoch !== submitIdentityFenceRef.current.epoch || ticket !== conversationSelectionTicketRef.current ||
        !sameStringList(chosen, latestModelSettingsRef.current.models)) return;
      return handleGlobalSubmitRef.current({ ...options, submittedAtMonotonicMs, reviewRouteChecked: true, imageIntentChecked: true }, submitJourney);
    }
    // A restored Guest `auto` value is an intent, not routing authority. The
    // background capability read will either confirm it or return the UI to
    // manual; until then every submit entry point stays closed instead of
    // silently spending the turn on the fallback model.
    if (
      guestAutoClientExecutionState({
        isGuestMode,
        surface: mountedSurface === "chat" ? "chat" : "review",
        selectionMode: selectionModeRef.current,
        offered: autoSelectionOffered,
        hasCapability: Boolean(guestAutoCapabilityRef.current),
      }) === "awaiting_capability"
    ) {
      return;
    }
    if (ordinaryComposerSend && mountedSurface === "chat" && composerImageAuto) {
      const scope = imageAutoScopeRef.current;
      if (!scope) {
        showToast(t("chat.imagePickerAutoUnavailable"), "info");
        return;
      }
      if (imageIntentCheckPendingRef.current || !inputValue.trim()) return;
      const conversationId = currentChatIdRef.current;
      const attachedPhoto = chatImageEditEnabled && attachments.some(attachment =>
        IMAGE_EDIT_SOURCE_MEDIA_TYPES.includes(attachment.mediaType.toLowerCase()));
      imageIntentCheckPendingRef.current = true;
      // The existing image router receives the explicit generation intent even
      // when the prompt is a subject rather than a sentence asking for an image.
      const decision = await askChatImageTurn(inputValue, {
        conversationId, explicit: true,
        ...(attachedPhoto ? { attachedPhoto: true } : {}),
      }).finally(() => { imageIntentCheckPendingRef.current = false; });
      if (imageAutoScopeRef.current !== scope || conversationId !== currentChatIdRef.current) return;
      if (!decision?.modelIds[0] || decision.modelIds.some(id => {
        const model = imageCatalog.getModel(id);
        return !model || Boolean(model.disabledReason);
      })) {
        showToast(t("chat.imagePickerAutoUnavailable"), "info");
        return;
      }
      return handleGlobalSubmitRef.current({
        ...options, imageIntentChecked: true, submittedAtMonotonicMs,
        imageTurnDecision: Promise.resolve(decision),
      }, submitJourney);
    }
    /*
      An image model picked in Chat answers this send with an image in the
      conversation, whatever the text asks. The image-intent call still runs
      for what only it knows -- a follow-up's rewritten prompt, an edit of the
      attached photo -- and its model choice is replaced by the picked one.
    */
    if (mountedSurface === "chat" && ordinaryComposerSend && composerImageModelIds.length > 0 &&
      inputValue.trim().length > 0) {
      const model = imageCatalog.getModel(composerImageModelIds[0]);
      if (!model || model.disabledReason || isGuestMode || !imageGenerationEnabled || !inConversationImagesAllowed ||
        !planAllowsImageGeneration(accountUsage?.plan ?? "Free")) return;
      if (imageIntentCheckPendingRef.current) return;
      imageIntentCheckPendingRef.current = true;
      const attachedPhoto = chatImageEditEnabled && attachments.some(attachment =>
        IMAGE_EDIT_SOURCE_MEDIA_TYPES.includes(attachment.mediaType.toLowerCase()));
      const imageTurnDecision = askChatImageTurn(inputValue, {
        conversationId: currentChatIdRef.current,
        ...(attachedPhoto ? { attachedPhoto: true } : {}),
      }).then((decision): ChatImageTurnRequest => ({
        modelIds: [model.id],
        preset: decision?.preset ?? "standard",
        ...(decision?.prompt ? { prompt: decision.prompt } : {}),
        ...(decision?.edit && attachedPhoto ? { edit: true as const } : {}),
      })).finally(() => {
        imageIntentCheckPendingRef.current = false;
      });
      return handleGlobalSubmitRef.current({
        ...options,
        imageIntentChecked: true,
        submittedAtMonotonicMs,
        imageTurnDecision,
      }, submitJourney);
    }
    /*
      A composer send that asks for a picture is answered with an image in
      this conversation instead of text, decided by one small model call
      before the question is saved (lib/chatImageIntent.ts). Any failure or "no"
      falls through to the ordinary text send.
    */
    if (
      ordinaryComposerSend &&
      imageIntentRoutedOnSend &&
      // An Auto turn is asked on the server, beside its router call
      // (app/api/chat/route.ts), so it does not wait for this call first.
      selectionModeRef.current !== "auto" &&
      // A photo is the one attachment the image turn uses: it may be edited.
      (attachments.length === 0 ||
        (chatImageEditEnabled &&
          attachments.some((attachment) =>
            IMAGE_EDIT_SOURCE_MEDIA_TYPES.includes(attachment.mediaType.toLowerCase())
          ))) &&
      inputValue.trim().length > 0
    ) {
      if (imageIntentCheckPendingRef.current) return;
      imageIntentCheckPendingRef.current = true;
      // The conversation lets a follow-up ("make it bluer") find the image it
      // changes. Asked about the text as pressed -- the same draft the send
      // below captures -- and never rejects.
      const imageTurnDecision = askChatImageTurn(inputValue, {
        conversationId: currentChatIdRef.current,
        ...(attachments.length > 0 ? { attachedPhoto: true } : {}),
      }).finally(() => {
        imageIntentCheckPendingRef.current = false;
      });
      // The send starts now, beside the question: the conversation create and
      // the model-settings flush every answer needs run while it is out, and
      // the send reads the answer just before the preflight, the first step
      // that differs between a text and an image turn. An image request is
      // still an ordinary send -- the question is saved and the conversation
      // created exactly as for text -- and only its answer differs: an image
      // in the conversation, made by the triage's model and preset (owner
      // decision 2026-10-20: Chat needs no image workspace and asks no
      // confirmation).
      return handleGlobalSubmitRef.current({
        ...options,
        imageIntentChecked: true,
        submittedAtMonotonicMs,
        imageTurnDecision,
      }, submitJourney);
    }
    const waitForCommittedAutoScope = async (
      expectedConversationId: string,
      expectedSelectionTicket: number
    ) => {
      const matches = () => {
        const committed = committedAutoSendScopeRef.current;
        return committed?.identityKey === identityKey &&
          committed.conversationId === expectedConversationId &&
          committed.selectionMode === "auto" &&
          committed.selectionTicket === expectedSelectionTicket &&
          committed.mountedSurface === "chat";
      };
      for (let attempt = 0; attempt < 3 && !matches(); attempt += 1) {
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      }
      return matches();
    };
    const abortBlankAutoSend = (authority: BlankChatAutoSendAuthority) => {
      authority.freshLocation?.cancelUnlessHandedOff();
      if (authority.draftSettlement.settled) return;
      abortDraftSend(authority.preparedDraftSend);
      authority.draftSettlement.settled = true;
    };
    if (
      currentChatIdRef.current === null &&
      selectionMode === "auto" &&
      autoSelectionOffered &&
      mountedSurface === "chat" &&
      !isGuestMode &&
      !newChatAutoPreparationRef.current
    ) {
      if (!identityKey) return;
      const expectedSelectionTicket = conversationSelectionTicketRef.current;
      let draftPreparation = newChatAutoDraftSendRef.current;
      if (
        draftPreparation?.identityKey !== identityKey ||
        draftPreparation.selectionTicket !== expectedSelectionTicket
      ) {
        const capturedIdentityEpoch = submitIdentityFenceRef.current.epoch;
        const capturedModels = [...latestModelSettingsRef.current.models];
        const capturedDisabled = [...latestModelSettingsRef.current.disabled];
        const capturedWebSearchMode = webSearchModeRef.current;
        const capturedProfileId = pendingProfileIdRef.current;
        const capturedDraft = readDraft(null);
        const capturedAttachmentIds = capturedDraft.attachments.map(
          (attachment) => attachment.id
        );
        // Frozen in the same whitespace-canonical form an ordinary send uses,
        // so draft, Message and provider carry one snapshot.
        const draftSendCapture = captureDraftSend(
          { ...capturedDraft, text: capturedDraft.text.trim() },
          null
        );
        const promise = (async (): Promise<BlankChatAutoSendAuthority | null> => {
          const preparedDraftSend = await prepareDraftSend(draftSendCapture);
          if (!preparedDraftSend) {
            if (
              identityKey === identityNamespaceKey(identityNamespaceRef.current) &&
              expectedSelectionTicket === conversationSelectionTicketRef.current &&
              currentChatIdRef.current === null
            ) {
              showToast(t("chat.questionSaveFailed"), "info");
            }
            return null;
          }
          const currentDraft = readDraft(null);
          const stillCurrent =
            identityKey === identityNamespaceKey(identityNamespaceRef.current) &&
            capturedIdentityEpoch === submitIdentityFenceRef.current.epoch &&
            expectedSelectionTicket === conversationSelectionTicketRef.current &&
            currentChatIdRef.current === null &&
            mountedSurface === "chat" &&
            sameStringList(capturedModels, latestModelSettingsRef.current.models) &&
            sameStringList(capturedDisabled, latestModelSettingsRef.current.disabled) &&
            capturedWebSearchMode === webSearchModeRef.current &&
            capturedProfileId === pendingProfileIdRef.current &&
            sameStringList(
              capturedAttachmentIds,
              currentDraft.attachments.map((attachment) => attachment.id)
            );
          if (!stillCurrent) {
            abortDraftSend(preparedDraftSend);
            return null;
          }
          const freshLocation = chatFreshLocationPreparationEnabled && chatLocationIntentEnabled &&
            status === "authenticated" && sessionUserId && identityKey === `account:${sessionUserId}` &&
            ordinaryComposerSend && selectionModeRef.current === "auto" &&
            preparedDraftSend.draft.text && preparedDraftSend.draft.attachments.length === 0 &&
            capturedModels.length === 1 && !capturedDisabled.includes(capturedModels[0]) &&
            !(newChatAutoUnknownRef.current?.identityKey === identityKey && newChatAutoUnknownRef.current.selectionTicket === expectedSelectionTicket) &&
            !pendingSubmissionOwnersRef.current.has(identityKey)
            ? prepareFreshChatLocationIntent(identityKey, sessionUserId, preparedDraftSend.draft.text)
            : undefined;
          return {
            identityKey,
            identityEpoch: capturedIdentityEpoch,
            selectionTicket: expectedSelectionTicket,
            modelIds: capturedModels,
            disabledIds: capturedDisabled,
            webSearchMode: capturedWebSearchMode,
            profileId: capturedProfileId,
            preparedDraftSend,
            draftSettlement: { settled: false },
            freshLocation,
          };
        })();
        draftPreparation = {
          identityKey,
          selectionTicket: expectedSelectionTicket,
          promise,
        };
        newChatAutoDraftSendRef.current = draftPreparation;
      }
      const sendAuthority = await draftPreparation.promise;
      if (!sendAuthority) {
        if (newChatAutoDraftSendRef.current === draftPreparation) {
          newChatAutoDraftSendRef.current = null;
        }
        return;
      }
      const prepared = await selectionModeChangeRef.current(true, sendAuthority);
      if (!prepared) {
        abortBlankAutoSend(sendAuthority);
        if (newChatAutoDraftSendRef.current === draftPreparation) {
          newChatAutoDraftSendRef.current = null;
        }
        return;
      }
      const preparedConversationId = currentChatIdRef.current;
      if (!preparedConversationId ||
          !(await waitForCommittedAutoScope(
            preparedConversationId,
            expectedSelectionTicket
          ))) {
        abortBlankAutoSend(sendAuthority);
        if (newChatAutoDraftSendRef.current === draftPreparation) {
          newChatAutoDraftSendRef.current = null;
        }
        return;
      }
      if (newChatAutoDraftSendRef.current === draftPreparation) {
        newChatAutoDraftSendRef.current = null;
      }
      return handleGlobalSubmitRef.current({
        ...options,
        submittedAtMonotonicMs,
        preparedBlankChat: {
          conversationId: preparedConversationId,
          selectionTicket: expectedSelectionTicket,
          draft: sendAuthority.preparedDraftSend.draft,
          preparedDraftSend: sendAuthority.preparedDraftSend,
          draftSettlement: sendAuthority.draftSettlement,
          freshLocation: sendAuthority.freshLocation,
        },
      }, submitJourney);
    }
    const blankAutoPreparation = newChatAutoPreparationRef.current;
    if (
      blankAutoPreparation &&
      blankAutoPreparation.identityKey === identityKey &&
      blankAutoPreparation.selectionTicket ===
        conversationSelectionTicketRef.current
    ) {
      const prepared = await blankAutoPreparation.promise;
      if (!prepared) {
        if (blankAutoPreparation.sendAuthority) {
          abortBlankAutoSend(blankAutoPreparation.sendAuthority);
        }
        return;
      }
      const preparedConversationId = currentChatIdRef.current;
      if (!preparedConversationId ||
          !(await waitForCommittedAutoScope(
            preparedConversationId,
            blankAutoPreparation.selectionTicket
          ))) {
        if (blankAutoPreparation.sendAuthority) {
          abortBlankAutoSend(blankAutoPreparation.sendAuthority);
        }
        return;
      }
      const sendAuthority = blankAutoPreparation.sendAuthority;
      return handleGlobalSubmitRef.current({
        ...options,
        submittedAtMonotonicMs,
        preparedBlankChat: {
          conversationId: preparedConversationId,
          selectionTicket: blankAutoPreparation.selectionTicket,
          draft: blankAutoPreparation.draft,
          ...(sendAuthority
            ? {
                preparedDraftSend: sendAuthority.preparedDraftSend,
                draftSettlement: sendAuthority.draftSettlement,
                freshLocation: sendAuthority.freshLocation,
              }
            : {}),
        },
      }, submitJourney);
    }
    if (
      currentChatIdRef.current === null &&
      newChatAutoUnknownRef.current?.identityKey === identityKey &&
      newChatAutoUnknownRef.current.selectionTicket ===
        conversationSelectionTicketRef.current
    ) {
      showToast(t("chat.autoSelectionFailed"), "error");
      return;
    }
    const storedSelectionModeUnknown = storedSelectionModeUnknownRef.current;
    if (
      storedSelectionModeUnknown?.identityKey === identityKey &&
      storedSelectionModeUnknown.selectionTicket ===
        conversationSelectionTicketRef.current &&
      storedSelectionModeUnknown.conversationId ===
        accountConversationId(currentChatIdRef.current)
    ) {
      showToast(t("chat.autoSelectionFailed"), "error");
      return;
    }
    const submitFence = submitIdentityFenceRef.current;
    const ownerKey = identityKey ?? "unresolved";
    if (pendingSubmissionOwnersRef.current.has(ownerKey)) return;
    const preparedBlankChat = options?.preparedBlankChat;
    const pendingCreatedChat = pendingCreatedChatRef.current;
    const maySendPreparedBlankChat = Boolean(
      preparedBlankChat &&
      preparedBlankChat.conversationId === currentChatIdRef.current &&
      preparedBlankChat.selectionTicket === conversationSelectionTicketRef.current &&
      pendingCreatedChat?.id === preparedBlankChat.conversationId &&
      pendingCreatedChat.identityKey === identityKey
    );
    const existingChatRuntimeKey = mountedSurface === "chat" &&
      currentChatIdRef.current &&
      !maySendPreparedBlankChat
      ? chatRuntimeKey({
      identityKey: identityKey ?? "account",
      conversationId: currentChatIdRef.current,
      modelId: latestModelSettingsRef.current.models[0] ?? "",
      transcriptScope: "conversation",
    }) : null;
    if (existingChatRuntimeKey && !getChatRuntimeSnapshot(existingChatRuntimeKey).isLoaded) {
      if (getChatRuntimeSnapshot(existingChatRuntimeKey).loadFailed) {
        showToast(t("chat.workspaceError.body"), "error");
      }
      return;
    }
    if (existingChatRuntimeKey && isChatRuntimeStreaming(existingChatRuntimeKey)) return;
    const owner: PendingSubmissionOwner = {
      token: crypto.randomUUID(),
      identityKey,
      identityEpoch: submitFence.epoch,
      selectionModeRequest: selectionModeRequestSeqRef.current,
      // Preparing Smart Adaptive creates and selects the owned Chat before
      // this recursive submit starts, but the user's send still originated
      // from the blank workspace. Treating that just-created id as an
      // existing transcript makes the runtime-read guard reject the send
      // while its first empty-history GET is still loading. The exact
      // prepared id/ticket/pending-created-row checks above are the authority
      // for this one first turn; every ordinary stored conversation keeps the
      // runtime-read barrier.
      originConversationId: maySendPreparedBlankChat
        ? null
        : currentChatIdRef.current,
    };
    pendingSubmissionOwnersRef.current.set(ownerKey, owner);
    // Which conversation this send started from, published for the shells.
    // A first send on a brand-new chat creates a conversation and the shell
    // adopts its id mid-flight, so between those two moments the panels'
    // reports are all filed under the id the send started from. Without
    // knowing that, the shell reads the new id as "nothing reported", and a
    // panel that then loads the still-empty new conversation reports it empty
    // -- which used to send the user back to the welcome screen they had just
    // left. See lib/chatContentState.ts.
    setPendingSubmissionOwners(new Map(pendingSubmissionOwnersRef.current));
    try {
      const pendingRefinerPreparation = promptRefinerProductPreparationRef.current;
      if (pendingRefinerPreparation) {
        // Send means "use my original now" while an explicit proposal is
        // pending. Abort the single paid attempt and wait for its durable draft
        // freeze to be released before the ordinary send prepares that draft.
        promptRefinerRequestSequenceRef.current += 1;
        promptRefinerAbortControllerRef.current?.abort();
        await pendingRefinerPreparation;
        if (promptRefinerProductPreparationRef.current === pendingRefinerPreparation) {
          promptRefinerProductPreparationRef.current = null;
        }
        resetPromptRefinerState();
      }
      await runGlobalSubmit(options, owner, submittedAtMonotonicMs, submitJourney);
    } finally {
      const preparedBlank = options?.preparedBlankChat;
      preparedBlank?.freshLocation?.cancelUnlessHandedOff();
      if (
        preparedBlank?.preparedDraftSend &&
        preparedBlank.draftSettlement &&
        !preparedBlank.draftSettlement.settled
      ) {
        abortDraftSend(preparedBlank.preparedDraftSend);
        preparedBlank.draftSettlement.settled = true;
      }
      // Compare-and-delete, never plain clear: A may finish after B has
      // acquired its own submit token, and A has no authority to unlock B.
      const finalOwner = pendingSubmissionOwnersRef.current.get(ownerKey);
      if (finalOwner?.token === owner.token && !finalOwner.recovery) {
        pendingSubmissionOwnersRef.current.delete(ownerKey);
        setPendingSubmissionOwners(new Map(pendingSubmissionOwnersRef.current));
      }
      // Whatever this send was, the expansion offer is no longer waiting on
      // it: accepted, refused or thrown, the card's buttons come back. The
      // run's own progress is the deep research chip's to report from here.
      const currentFence = submitIdentityFenceRef.current;
      if (currentFence.identityKey === owner.identityKey &&
          currentFence.epoch === owner.identityEpoch) {
        setIsDeepResearchExpanding(false);
      }
      // Cleared in the same commit as the promptPayload a successful send
      // sets, so there is no frame between "no longer pending" and "accepted".
      // A refused send clears it with no payload, and the conversation goes
      // back to being described by its own panels -- which is correct: it
      // really is still empty.
    }
  };

  const runGlobalSubmit = async (
    options: GlobalSubmitOptions | undefined,
    submitOwner: PendingSubmissionOwner,
    submittedAtMonotonicMs: number,
    journeyDraft: ConnectedJourney | null,
  ) => {
    const preparation = createLatencyStages({ submitHandoffMs: boundedLatencyMs(performance.now() - submittedAtMonotonicMs) });
    const submitOwnerIsCurrent = () => {
      const current = submitIdentityFenceRef.current;
      const ownerKey = submitOwner.identityKey ?? "unresolved";
      return Boolean(submitOwner.identityKey) &&
        activeChatIdentityIs(submitOwner.identityKey!, submitOwner.identityEpoch) &&
        current.identityKey === submitOwner.identityKey &&
        current.epoch === submitOwner.identityEpoch &&
        pendingSubmissionOwnersRef.current.get(ownerKey)?.token ===
          submitOwner.token;
    };
    const holdSubmitForReceiptRecovery = () => {
      const ownerKey = submitOwner.identityKey ?? "unresolved";
      const current = pendingSubmissionOwnersRef.current.get(ownerKey);
      if (current?.token !== submitOwner.token) return;
      pendingSubmissionOwnersRef.current.set(ownerKey, {
        ...current,
        recovery: "message-receipt-unknown",
      });
      setPendingSubmissionOwners(new Map(pendingSubmissionOwnersRef.current));
    };
    /*
      `overrideText` is a question this page already has, re-sent on the user's
      behalf -- today, the Deep Research expansion under a finished answer. It
      deliberately does not touch the composer: the draft the user may be part
      way through typing is theirs, so an override send carries no attachments
      from it and does not clear it on the way out. Everything after this line
      is the ordinary send path, which is the point -- the expansion runs the
      workflow that already exists rather than a second one beside it.
    */
    const preparedBlankDraft = options?.preparedBlankChat?.draft;
    const suppliedPreparedDraft = options?.preparedBlankChat?.preparedDraftSend ?? null;
    const freshLocation = suppliedPreparedDraft && submitOwner.originConversationId === null &&
      options?.preparedBlankChat?.conversationId === currentChatId
      ? options?.preparedBlankChat?.freshLocation : undefined;
    const suppliedDraftSettlement = options?.preparedBlankChat?.draftSettlement ?? null;
    const markSuppliedDraftSettled = (prepared: PreparedDraftSend) => {
      if (prepared.token === suppliedPreparedDraft?.token && suppliedDraftSettlement) {
        suppliedDraftSettlement.settled = true;
      }
    };
    const abortPreparedDraft = (prepared: PreparedDraftSend) => {
      abortDraftSend(prepared);
      markSuppliedDraftSettled(prepared);
    };
    const reconcilePreparedDraft = (
      prepared: PreparedDraftSend,
      outcome: "unchanged" | "ambiguous"
    ) => {
      reconcileDraftSend(prepared, outcome);
      markSuppliedDraftSettled(prepared);
    };
    const sendInputValue = preparedBlankDraft?.text ?? inputValue;
    const sendInputAttachments = preparedBlankDraft?.attachments ?? attachments;
    const trimmed = (options?.overrideText ?? sendInputValue).trim();
    const isOverrideSend = typeof options?.overrideText === "string";
    if (!trimmed && isOverrideSend) return;
    if ((!trimmed && sendInputAttachments.length === 0) || selectedModels.length === 0) return;
    let guestAutoCapabilityForSend: string | null = null;
    if (
      isGuestMode &&
      mountedSurface === "chat" &&
      selectionMode === "auto" &&
      autoSelectionOffered
    ) {
      const authorityIdentity = submitOwner.identityKey;
      const authorityTicket = conversationSelectionTicketRef.current;
      try {
        const response = await fetch("/api/products/chat/capabilities", {
          cache: "no-store",
        });
        const data = response.ok
          ? await response.json().catch(() => null)
          : await discardResponseBody(response).then(() => null);
        if (
          !submitOwnerIsCurrent() ||
          authorityIdentity !== identityNamespaceKey(identityNamespaceRef.current) ||
          authorityTicket !== conversationSelectionTicketRef.current ||
          selectionModeRef.current !== "auto"
        ) return;
        const authority = typeof data?.guestAutoCapability === "string"
          ? data.guestAutoCapability
          : null;
        if (
          data?.autoSelection?.offered !== true ||
          data?.guestAuto?.attachmentSupport !== "manual_only" ||
          !authority
        ) {
          invalidateGuestAutoCapability(true);
          showToast(t("chat.autoSelectionFailed"), "error");
          return;
        }
        storeGuestAutoCapability(authority);
        guestAutoCapabilityForSend = authority;
      } catch {
        if (submitOwnerIsCurrent()) {
          invalidateGuestAutoCapability(true);
          showToast(t("chat.autoSelectionFailed"), "error");
        }
        return;
      }
    }
    const productResolution = !isOverrideSend && !options?.researchMode
      ? promptRefinerResolutionRef.current
      : null;
    const productProposal = !isOverrideSend && !options?.researchMode
      ? promptRefinerProductProposalRef.current
      : null;
    const productDecision = !isOverrideSend && !options?.researchMode
      ? promptRefinerProductDecisionRef.current
      : null;
    const explicitProductSend = !options?.researchMode && promptRefinerProductSelection !== "none"
      ? resolvePromptRefinerExplicitSend({
          proposal: productProposal,
          resolution: productResolution,
          decision: productDecision,
          currentScope: promptRefinerProductScope,
          currentPrompt: sendInputValue,
          boundAttachmentKey: promptRefinerBoundAttachmentKeyRef.current,
          currentAttachmentKey: promptRefinerAttachmentKey,
        })
      : null;
    const explicitProductDecisionIsCurrent = Boolean(explicitProductSend);
    if ((productDecision || productResolution || productProposal) &&
        !explicitProductDecisionIsCurrent) {
      resetPromptRefinerState();
    }
    const explicitPromptRefinerDecision = explicitProductDecisionIsCurrent
      ? explicitProductSend!.decision
      : null;
    const explicitPromptRefinerClientRequestId = explicitProductDecisionIsCurrent
      ? explicitProductSend!.clientRequestId
      : null;
    const autoProductConversationEligible = !options?.researchMode && !isOverrideSend &&
      mountedSurface === "chat" && !isGuestMode && Boolean(currentChatId) &&
      selectionMode === "auto" && promptRefinerProductRelease.autoEnabled &&
      Boolean(promptRefinerProductScope) && !explicitPromptRefinerDecision;
    const requestAutoPrepare = autoProductConversationEligible;
    // Product turns retain exact authored bytes. The browser never substitutes
    // the proposed execution text into the Message or durable draft.
    //
    // A new Auto Chat froze its durable draft before the conversation existed.
    // The Message must carry exactly those bytes: the server consumes a draft
    // only on a byte-equal match, and the raw-versus-trimmed difference (a
    // trailing IME newline is enough) was refused with 409 and left every such
    // send in receipt recovery.
    const authoredPrompt = explicitPromptRefinerDecision
      ? explicitProductSend!.authoredPrompt
      : suppliedPreparedDraft
        ? suppliedPreparedDraft.draft.text
        : promptRefinerAuthoredPromptForSend({
            rawPrompt: sendInputValue,
            ordinaryPrompt: trimmed,
            productTurn: requestAutoPrepare,
          });
    if (mountedSurface === "chat" && latestModelSettingsRef.current.models.length !== 1) {
      showToast(t("chat.singleModelRequired"), "info");
      return;
    }
    if (activeModelCount === 0) {
      showToast(t("chat.chooseModel"), "error");
      return;
    }
    // Captured before the first await: everything below may run while the
    // user is looking somewhere else, and this draft must only ever be
    // cleared once this send has actually been accepted.
    const originConversationId = currentChatId;
    const pendingCreatedDraft = pendingCreatedChatRef.current;
    const continuesPendingCreatedDraft = Boolean(
      currentChatId &&
      pendingCreatedDraft?.id === currentChatId &&
      pendingCreatedDraft.identityKey === identityKey
    );
    const originDraftScopeId =
      preparedBlankDraft || continuesPendingCreatedDraft ? null : currentChatId;
    const draftSendCapture = !isGuestMode && !isOverrideSend && durableComposerEnabled
      ? suppliedPreparedDraft ? null : captureDraftSend(
          { text: authoredPrompt, attachments: sendInputAttachments },
          originDraftScopeId
        )
      : null;
    // A new blank draft is a new intent even when its id and model stay equal.
    const preparedSelectionTicket = conversationSelectionTicketRef.current;
    const preparedModels = [...latestModelSettingsRef.current.models];
    const preparedDisabled = [...latestModelSettingsRef.current.disabled];
    const chatOriginStillCurrent = () => submitOwnerIsCurrent() &&
      (mountedSurface !== "chat" || (
      Boolean(identityKey) && identityKey === identityNamespaceKey(identityNamespaceRef.current) &&
      preparedSelectionTicket === conversationSelectionTicketRef.current &&
      currentChatIdRef.current === originConversationId &&
      sameStringList(preparedModels, latestModelSettingsRef.current.models) &&
      sameStringList(preparedDisabled, latestModelSettingsRef.current.disabled)
    ));
    const promptAttachments = isOverrideSend
      ? []
      : await preparation.measure("attachmentPrepareMs", () => cloneAttachmentPreviews(sendInputAttachments));
	if (!chatOriginStillCurrent()) return;
	
	// Manual Guest sends have one known model and retain the client-side hint.
	// Smart Adaptive has no selected model yet: its server-side reachable-pool
	// prehold must decide whether a cheaper eligible candidate still fits.
	if (isGuestMode && !guestAutoCapabilityForSend) {
      const requestCredits = estimateWeightedRequestCredits(trimmed, promptAttachments);
      if (guestMessageCount + requestCredits > MAX_GUEST_MESSAGES) {
          showToast(t("sidebar.exceedDailyLimit"), "error");
        return;
      }
    }

    const finishConversationPreparation = preparation.stage("conversationPrepareMs");
	let activeChatId = currentChatId;
    let pendingCreatedConversationAdoption = Boolean(
      suppliedPreparedDraft || continuesPendingCreatedDraft
    );
    // Captured only when a brand-new conversation is created below, so the
    // first-turn title tracking further down knows the exact interim title
    // string without re-deriving it from state that may not have committed
    // yet (setConversations is async).
    let justCreatedTitle: string | null = null;
    // A conversation the Auto selection created for this draft is already the
    // current one, so the branches below never set `justCreatedTitle`, and the
    // pending record is cleared when the Message saves -- before the
    // first-turn tracking reads it. Without this the generate-title request
    // carried "New chat" and its compare-and-set never matched.
    {
      const preparedForThisSend = pendingCreatedChatRef.current;
      if (
        activeChatId &&
        preparedForThisSend?.id === activeChatId &&
        preparedForThisSend.identityKey === identityKey
      ) {
        justCreatedTitle = preparedForThisSend.title;
      }
    }
    // What this send will name. Ordinarily the screen's own selection, but a
    // create can come back with a different one (see the profile branch
    // below), and the rest of this function runs in the same closure -- a
    // `setState` alone would not reach it.
    let sendSelectedModels = mountedSurface === "chat"
      ? preparedModels : selectedModels;
    let sendDisabledPanels = mountedSurface === "chat"
      ? preparedDisabled : effectiveDisabledPanels;
    // Set only when a create came back with something else; applied in the
    // same batch as the prompt payload, never before it.
    let pendingScreenModels: string[] | null = null;
    let pendingScreenDisabled: string[] | null = null;

    const pendingCreatedChat = !activeChatId && identityKey
      ? pendingCreatedChatRef.current
      : null;
    if (
      pendingCreatedChat &&
      pendingCreatedChat.identityKey === identityKey &&
      sameStringList(pendingCreatedChat.modelIds, sendSelectedModels) &&
      sameStringList(pendingCreatedChat.disabledIds, sendDisabledPanels) &&
      temporaryChat.matchesPending(pendingCreatedChat.id)
    ) {
      // A previous Message transaction may have failed after conversation
      // creation. Reuse that still-empty conversation while the composer stays
      // on `new`; creating another row would turn a network retry into a second
      // conversation for the same draft.
      activeChatId = pendingCreatedChat.id;
      justCreatedTitle = pendingCreatedChat.title;
      pendingCreatedConversationAdoption = true;
    }

    if (!activeChatId) {
      if (isGuestMode) {
        // Reuse the conversation the guest-bootstrap effect already created
        // (and put in the sidebar's `conversations`/`guest_conversations`)
        // instead of a hardcoded id disconnected from it -- otherwise this
        // send saves its messages under a different key than the sidebar
        // entry points at, so clicking that entry after a refresh only ever
        // finds the placeholder welcome message.
        activeChatId = conversations[0]?.id;
        if (!activeChatId) {
          activeChatId = newGuestConversationId(guestWorkspaceProduct);
          const initialChat = {
            id: activeChatId,
            title: t("sidebar.newChat"),
            selectedModels,
            disabledPanels,
            webSearchMode,
            createdAt: new Date().toISOString(),
            // A guest row starts its life as its own last activity, so the
            // sidebar can date it before any answer arrives.
            updatedAt: new Date().toISOString(),
          };
          justCreatedTitle = initialChat.title;
          setConversations([initialChat]);
          localStorage.setItem(guestConversationsStorageKey, JSON.stringify([initialChat]));
        }
        setCurrentChatId(activeChatId);
        currentChatIdRef.current = activeChatId;
        // The composer was writing into the not-yet-created-conversation
        // draft; hand it to the real id so an abort further down (preflight,
        // credits, network) leaves the text under the conversation that is
        // now on screen instead of stranding it behind a key nothing reads.
        migrateDraft(originDraftScopeId, activeChatId);
      } else {
      try {
        // Trimmed after the cut: the server stores the title trimmed, and the
        // generated-title swap only applies while the row still equals this
        // exact string, so a cut that ends on a space would never be replaced.
        const newConversationTitle =
          (trimmed || sendInputAttachments[0]?.name || t("sidebar.newChat"))
            .slice(0, 30)
            .trim() || t("sidebar.newChat");
        const res = await fetch(mountedSurface === "chat" ? "/api/products/chat/conversations" : "/api/conversations", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: newConversationTitle,
            selectedModels: sendSelectedModels,
            disabledPanels: sendDisabledPanels,
            webSearchMode,
            // §14. The choice made before this conversation existed. Omitted
            // rather than sent as null when there is none, so a create says
            // nothing about a profile it was never asked about.
            ...(pendingProfileId ? { assistantProfileId: pendingProfileId } : {}),
            ...(mountedSurface === "chat" ? withProjectAttribution({}, pendingProjectIdRef.current) : {}),
            ...(mountedSurface === "chat" && !pendingProjectIdRef.current ? temporaryChat.createFields() : {}),
          }),
        });

        if (res.ok) {
          const data = await res.json();
          temporaryChat.adoptCreated(data);
          // Creation is durable, but its late response has no authority to
          // take over a different account, conversation or model selection.
          if (!chatOriginStillCurrent()) {
            if (identityKey === identityNamespaceKey(identityNamespaceRef.current)) {
              showToast(t("chat.sendPreparationChanged"), "info");
            }
            return;
          }
          activeChatId = data.id;
          justCreatedTitle = newConversationTitle;
          // The server pinned a revision; the pending choice has become a
          // binding and stops being pending.
          setAssistantProfile(data.assistantProfile ?? null);
          setAssistantProfileRemovedAt(data.assistantProfileRemovedAt ?? null);
          setPendingProfileId(null);
          // The create carried the project; it is bound now and stops being pending.
          setPendingProjectId(null);
          pendingProjectIdRef.current = null;
          setServerConversationProject({
            conversationId: data.id,
            projectId: typeof data.projectId === "string" ? data.projectId : null,
          });
          /**
           * The created conversation's own models, read back rather than
           * assumed.
           *
           * A create that carries a profile does not keep the caller's list:
           * `docs/policy/external-conversation-import-and-memory.md` §14.0 has
           * the new conversation *adopt* the profile's models, and
           * `app/api/conversations/route.ts` lets `profileModels` win over
           * `body.selectedModels`. Seeding the queue with what was sent
           * therefore marked a list the server had already replaced as
           * "server-confirmed", so the barrier found nothing to reconcile and
           * this turn's `POST /api/chat` named a model the conversation did
           * not have -- a 403 `MODEL_NOT_SELECTED` on the first turn of every
           * conversation started with an assistant, which retrying could not
           * clear because the screen never learned the real list.
           *
           * Trace 627e9859-c57d-42e1-9928-c973278636c3.
           */
          const createdModels = clampSelectedModels(
            Array.isArray(data.selectedModels) && data.selectedModels.length > 0
              ? data.selectedModels
              : selectedModels
          );
          const createdDisabled = uniqueStrings(
            Array.isArray(data.disabledPanels) ? data.disabledPanels : disabledPanels
          ).filter((modelId) => createdModels.includes(modelId));
          if (mountedSurface === "chat" && createdModels.length !== 1) {
            showToast(t("chat.singleModelRequired"), "error");
            return;
          }
          // Only what the create response itself stored counts as confirmed;
          // a local fallback is left for the send barrier to PATCH.
          if (Array.isArray(data.selectedModels)) {
            modelSettingsSyncQueueRef.current.markConfirmed(data.id, {
              models: normalizeStringArray(data.selectedModels, []),
              disabled: normalizeStringArray(data.disabledPanels, []),
            });
          }
          // This send follows the answer immediately.
          sendSelectedModels = createdModels;
          sendDisabledPanels = createdDisabled;
          // Written here as well as through state, the same way loading a
          // conversation does it: the send barrier a few lines below reads
          // this ref, and React has not committed a setState by then. Left to
          // the effect, the barrier would capture the replaced list and PATCH
          // the conversation back onto it -- undoing the adoption instead of
          // failing loudly, which is worse than the bug this fixes.
          latestModelSettingsRef.current = {
            models: createdModels,
            disabled: createdDisabled,
          };
          // The *screen* waits, and is applied with `setPromptPayload` below.
          // Swapping panels here instead put a frame on screen in which the
          // new panel had mounted, reported "empty" for a conversation id it
          // had no turn under yet, and no accepted submission had been
          // recorded -- so the welcome screen came back mid-send
          // (`tests/e2e/chat-welcome-flicker.spec.ts`). Batched with the
          // payload, `hasAcceptedSubmission` is already true on the render
          // that first shows the new panel.
          if (!sameStringList(createdModels, selectedModels)) {
            pendingScreenModels = createdModels;
          }
          if (!sameStringList(createdDisabled, disabledPanels)) {
            pendingScreenDisabled = createdDisabled;
          }
          if (mountedSurface === "chat") {
            // Keep the composer on its original `new` scope until the Message
            // transaction consumes that exact server revision. Moving it now
            // used to copy the draft to the conversation and best-effort
            // delete the source, allowing a failed delete to resurrect it.
            pendingCreatedConversationAdoption = true;
            if (identityKey) {
              pendingCreatedChatRef.current = {
                id: data.id,
                title: newConversationTitle,
                identityKey,
                modelIds: [...createdModels],
                disabledIds: [...createdDisabled],
              };
              setPendingCreatedDraftScope({ id: data.id, identityKey });
            }
          } else {
            setCurrentChatId(activeChatId);
            currentChatIdRef.current = activeChatId;
            migrateDraft(originDraftScopeId, activeChatId);
          }
          fetchConversations();
        } else {
          const refusal = await res.json().catch(() => null);
          showToast(t(chatCreateRefusalCopyKey(refusal?.code) ?? "chat.chatCreateFailed"), "error");
          return;
        }
      } catch (error) {
        console.error("Failed to create conversation:", error);
        // UX-015. This `return` abandons the send. Without a message the
        // question simply vanished from the composer with nothing sent and
        // nothing said.
        dispatchAppToast(t("chat.chatCreateFailed"), "error");
        return;
      }
    }
    }
    
    finishConversationPreparation();
    if (activeChatId) {
      if (!isGuestMode) {
        const modelSettingsReady = await preparation.measure("modelSyncMs", () => ensureModelSettingsReady(activeChatId!));
        if (!modelSettingsReady) return;
      }
      const comparisonId = Date.now().toString();
      const picked = pickedRef.current;
      const sourcePassages = !options?.researchMode && mountedSurface === "chat" && picked && picked.owner === identityKey && picked.chat === activeChatId && picked.parts.length
        ? encodePassages(picked.parts) : undefined;
      // Resolved before the preflight, not after it: the preflight prices this
      // set and hands back the admission slots for it, so it has to be asked
      // about the same models the send will name.
      // Narrowed to the caller's set when there is one, and still filtered by
      // the paused panels and by what is actually selected -- an override may
      // name only models this conversation holds, never add one to the send
      // that the selection, the plan check and the model settings barrier did
      // not already agree on.
      const requestedModelIds = options?.overrideModelIds
        ? sendSelectedModels.filter((modelId) =>
            options.overrideModelIds!.includes(modelId)
          )
        : sendSelectedModels;
      const activeModelIds = requestedModelIds.filter(
        (modelId) => !sendDisabledPanels.includes(modelId)
      );
      if (mountedSurface === "chat" && (activeModelIds.length !== 1 ||
          !sameStringList(sendSelectedModels, latestModelSettingsRef.current.models))) {
        showToast(t("chat.singleModelRequired"), "info");
        return;
      }
      // An override that matched nothing would otherwise send to no model at
      // all: the preflight would price an empty set and the turn would sit
      // unanswered. Abandon instead, leaving the answers already on screen.
      if (!activeModelIds.length) return;
      const chatSendIsCurrent = (requireLoaded = true, notifyChanged = true) => {
        if (!submitOwnerIsCurrent()) return false;
        const currentIdentityKey = identityNamespaceKey(identityNamespaceRef.current);
        const preparedConversationId = pendingCreatedConversationAdoption
          ? originConversationId
          : activeChatId!;
        const preparedSelectionIsCurrent = Boolean(identityKey) &&
          identityKey === currentIdentityKey &&
          preparedSelectionTicket === conversationSelectionTicketRef.current &&
          preparedConversationId === currentChatIdRef.current;
        if (!preparedSelectionIsCurrent) {
          if (notifyChanged && identityKey === currentIdentityKey) {
            showToast(t("chat.sendPreparationChanged"), "info");
          }
          return false;
        }
        // Review and every other surface still share the global composer.
        // They must honour the captured conversation and committed selection
        // ticket, but their multi-model selection is not Chat's single-model
        // contract and must not be rejected by the helper below.
        if (mountedSurface !== "chat") return true;
        const current = chatPreparedSendIsCurrent({
          identityKey, currentIdentityKey,
          conversationId: preparedConversationId,
          currentConversationId: currentChatIdRef.current,
          selectionTicket: preparedSelectionTicket,
          currentSelectionTicket: conversationSelectionTicketRef.current,
          modelIds: activeModelIds, currentModelIds: latestModelSettingsRef.current.models,
          currentDisabledIds: latestModelSettingsRef.current.disabled,
        });
        if (!current && identityKey === currentIdentityKey) {
          showToast(t("chat.sendPreparationChanged"), "info");
        }
        if (!current) return false;
        // A viewport remount can begin a fresh history load without changing
        // the conversation or selection ticket. The initial submit check is
        // no longer evidence after an awaited preflight/context/draft step.
        // Fresh Chat has no origin transcript to reload and keeps its first
        // send path unchanged.
        const currentRuntime = requireLoaded && submitOwner.originConversationId
          ? getChatRuntimeSnapshot(chatRuntimeKey({
          identityKey: identityKey ?? "account",
          conversationId: submitOwner.originConversationId,
          modelId: activeModelIds[0] ?? "",
          transcriptScope: "conversation",
        })) : null;
        if (currentRuntime && !currentRuntime.isLoaded) {
          if (currentRuntime.loadFailed) showToast(t("chat.workspaceError.body"), "error");
          return false;
        }
        return true;
      };
      if (!chatSendIsCurrent()) return;
      const imageTurn = options?.imageTurnDecision
        ? await options.imageTurnDecision
        : options?.imageTurn;
      if (options?.imageTurnDecision && !chatSendIsCurrent()) return;
      /*
        An image turn never reaches /api/chat (lib/chatImageTurn.ts), so it
        takes none of the text path's preparation: the preflight would reserve
        a Chat concurrency slot and request capacity that nothing claims or
        returns (chat-concurrency-and-identity.md §3), and a memory context
        bundle would be prepared for a prompt no text model reads. The image
        reservation applies its own gates.
      */
      const imageTurnSend = (Boolean(imageTurn) && activeModelIds.length === 1) ||
        (Boolean(options?.imageTurnsByModel) && activeModelIds.every(id => Object.hasOwn(options!.imageTurnsByModel!, id)));
      if (isReviewHandoff && activeModelIds.length === 1) {
        const referencesAvailable = await reviewHandoffReferencesAvailable(activeChatId);
        if (!chatSendIsCurrent()) return;
        if (!referencesAvailable) {
          showToast(reviewContinuationHandoffCopy.unavailable, "error");
          return;
        }
      }
      // References belong to this one question: a re-run of a finished turn, an
      // image turn and a research preview never read project context.
      const sendProjectReferences: string[] =
        isOverrideSend || imageTurnSend || options?.researchMode
          ? []
          : projectReferenceRefsRef.current;
      const finishPreflight = preparation.stage("preflightMs");
      const preflight = (imageTurnSend || options?.researchMode === "preview")
        ? { allowed: true as const, admissionToken: null, contextBundle: null }
        : await runComparisonPreflight({
            comparisonId,
            conversationId: activeChatId,
            prompt: authoredPrompt,
            promptAttachments,
            modelIds: activeModelIds,
            ...(options?.webSearchOverride
              ? { webSearchMode: options.webSearchOverride }
              : {}),
            projectReferences: sendProjectReferences,
          });
      finishPreflight();
      if (!preflight.allowed || !chatSendIsCurrent()) return;
      // The comparison preflight prices the whole set and hands back one
      // bundle for it. A single-model send never had a preparation step, so
      // this is where it gets one -- §10 requires the context to be priced
      // before the request that sends it, whichever shape the send is.
      const contextLayout =
        activeModelIds.length >= 2
          ? ("comparison" as const)
          : ("single" as const);
      // Context pricing does not depend on the draft revision. Flush the draft
      // alongside that read; message consumption and paid Refiner/Chat work
      // remain behind both results and the unchanged identity/selection fence.
      const preparedInputs = await prepareChatSendInputs({
        context: () => (imageTurnSend || options?.researchMode === "preview") ? Promise.resolve(null)
          : contextLayout === "comparison" ? Promise.resolve(preflight.contextBundle)
          : preparation.measure("contextPrepareMs", () => prepareChatContextBundle({
              conversationId: isGuestMode ? null : activeChatId,
              modelIds: activeModelIds,
              prompt: authoredPrompt,
              projectReferences: sendProjectReferences,
            })),
        draft: () => draftSendCapture
          ? preparation.measure("draftPrepareMs", () => prepareDraftSend(draftSendCapture))
          : Promise.resolve(suppliedPreparedDraft),
        isCurrent: chatSendIsCurrent,
        abortDraft: abortPreparedDraft,
      });
      if (!preparedInputs) return;
      const { contextBundle, preparedDraft } = preparedInputs;
      if (draftSendCapture && !preparedDraft) {
        showToast(t("chat.questionSaveFailed"), "info");
        return;
      }

      // Only the semantic call overlaps Refiner. Device permission and GPS
      // stay in ChatApp, after the question is durably saved. Guests retain
      // their existing single-use verification sequence.
      const canFuseLocation = !options?.researchMode && !freshLocation && chatLocationIntentEnabled && identityKey && status === "authenticated" &&
        mountedSurface === "chat" && selectionMode === "auto" && !isOverrideSend && !imageTurnSend &&
        promptAttachments.length === 0 && activeModelIds.length === 1;
      const existingFusion = canFuseLocation && existingChatRouterLocationFusion && autoSelectionOffered && submitOwner.originConversationId === activeChatId &&
        !preflight.admissionToken && !options?.deepResearchDepth && activeModelIds[0] !== DEEP_RESEARCH_MODEL_ID &&
        !selectedMcpConnection(activeChatId) && chatLocationSession.canPrepareIntent(identityKey);
      const historyForFusion = existingFusion && identityKey ? getChatRuntimeSnapshot(chatRuntimeKey({
        identityKey, conversationId: activeChatId, modelId: activeModelIds[0], transcriptScope: "conversation",
      })).messages : [];
      // The held Refiner decision still controls the execution view. Location
      // is decided on the saved authored message, once, in the ordinary Router.
      const fuseExistingTurn = existingFusion && historyForFusion.some(message => message.role === "user") &&
        !historyForFusion.some(message => message.attachments?.length);
      const fusionScope = fuseExistingTurn ? "existing" : canFuseLocation && chatRouterLocationFusion &&
        submitOwner.originConversationId === null && suppliedPreparedDraft && !requestAutoPrepare && !explicitPromptRefinerDecision ? "fresh" : null;
      const locationPreparation = !freshLocation && !fuseExistingTurn && chatParallelPreparationEnabled && chatLocationIntentEnabled &&
        requestAutoPrepare && preparedDraft && promptRefinerProductScope && !imageTurnSend
        ? chatLocationSession.prepareIntent(identityKey, authoredPrompt,
            () => preparation.measure("locationIntentMs", () => requestChatLocationIntent(authoredPrompt, fetch)))
        : undefined;

      let promptRefinerDecisionForSend = explicitPromptRefinerDecision;
      let userRequestId = explicitPromptRefinerClientRequestId ??
        crypto.randomUUID();
      if (requestAutoPrepare && preparedDraft && promptRefinerProductScope) {
        const finishRefinerPreparation = preparation.stage("refinerPrepareMs");
        try {
          const response = await fetch("/api/chat/prompt-refiner/prepare", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            cache: "no-store",
            body: JSON.stringify(promptRefinerProductProposalRequestSchema.parse({
              conversationId: activeChatId,
              scopeId: promptRefinerProductScope.scopeId,
              epoch: promptRefinerProductScope.epoch,
              draftRevision: preparedDraft.revision,
            })),
          });
          const value = await response.json().catch(() => null);
          const prepared = response.ok
            ? parsePromptRefinerProductAutoPrepare(
                value,
                promptRefinerProductScope
              )
            : null;
          if (prepared?.outcome === "auto_held") {
            promptRefinerDecisionForSend = prepared.decision;
            userRequestId = prepared.clientRequestId;
          }
        } catch {
          // One attempt only. Transport and malformed responses fall back to
          // the authored original and never trigger another Refiner or Chat
          // request from this send path.
        } finally { finishRefinerPreparation(); }
        if (!chatSendIsCurrent()) {
          abortPreparedDraft(preparedDraft);
          return;
        }
      }
      if (!chatSendIsCurrent()) {
        if (preparedDraft) abortPreparedDraft(preparedDraft);
        return;
      }
      let userMsgId = userRequestId;

      /*
        The user's turn is saved with its files, not with their names.

        `content` used to fall back to the file names joined with commas when
        the user sent files and no text, because the save endpoint demanded a
        non-empty string. That is what made a file-only turn come back from a
        reload as "a.docx, b.xlsx": the message said it *was* those words. It
        is sent empty now, and the attachments travel as the opaque upload ids
        the finalisation step issued -- the server binds them to this message
        in the same transaction that writes it
        (docs/policy/user-attachment-persistence.md).
      */
      const promptUploadIds = promptAttachments
        .map((attachment) => attachment.uploadId)
        .filter((uploadId): uploadId is string => Boolean(uploadId));
      const carriesStoredAttachments = promptAttachments.some((attachment) => Boolean(attachment.attachmentId));
      const promptAttachmentReferences = promptAttachments.flatMap<{ attachmentId: string } | { uploadId: string }>((attachment) =>
        attachment.attachmentId ? [{ attachmentId: attachment.attachmentId }]
          : attachment.uploadId ? [{ uploadId: attachment.uploadId }] : []
      );
      if (carriesStoredAttachments && promptAttachmentReferences.length !== promptAttachments.length) {
        if (preparedDraft) abortPreparedDraft(preparedDraft);
        showToast(t("chat.questionSaveFailed"), "info");
        return;
      }
      let savedAttachments: ChatAttachment[] = promptAttachments;
      const finishMessageSave = preparation.stage("messageSaveMs");
      let sendCurrentAfterMessageSave = true;
      let messageWasSaved = false;
      if (!isGuestMode) {
        const messageToSave: {
          clientRequestId: string;
          role: "user";
          content: string;
          attachmentReferences?: Array<{ attachmentId: string } | { uploadId: string }>;
          attachmentUploadIds?: string[];
        } = {
          clientRequestId: userRequestId,
          role: "user" as const,
          content: authoredPrompt,
          ...(carriesStoredAttachments
            ? { attachmentReferences: promptAttachmentReferences }
            : promptUploadIds.length
              ? { attachmentUploadIds: promptUploadIds }
              : {}),
        };
        const draftConsume = preparedDraft
          ? {
              scopeKey: preparedDraft.scopeKey,
              expectedRevision: preparedDraft.revision,
              requestId: userRequestId,
            }
          : null;
        let saved: Record<string, unknown> | null = null;
        let deterministicFailure: { code?: string } | null = null;
        let indeterminate:
          | "completed-refusal"
          | "server-5xx"
          | "invalid-success"
          | "transport"
          | null = null;
        let indeterminateFailureCode: string | undefined;
        if (!chatSendIsCurrent()) {
          if (preparedDraft) abortPreparedDraft(preparedDraft);
          return;
        }
        try {
          const { response: saveResponse, body: saveBody, bodyValid } =
            await fetchJsonWithTimeout(
            `/api/conversations/${activeChatId}/messages`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                messages: [messageToSave],
                ...(draftConsume ? { draftConsume } : {}),
              }),
            },
            chatMessageDeadlineMs(CHAT_MESSAGE_SAVE_TIMEOUT_MS)
          );
          const saveRecord = saveBody && typeof saveBody === "object" &&
            !Array.isArray(saveBody) ? saveBody as Record<string, unknown> : null;
          if (saveResponse.ok) {
            // The server brought an archived conversation back with this
            // message (lib/conversationArchive.ts); the list says so now.
            const savedChatId = activeChatId;
            setConversations((rows) =>
              rows.some((row) => row.id === savedChatId && row.archived)
                ? rows.map((row) => (row.id === savedChatId ? { ...row, archived: false } : row))
                : rows
            );
          }
          if (saveResponse.ok && preparedDraft) {
            const parsed = bodyValid
              ? parseChatMessageSaveResponse(saveBody, {
                  requestId: userRequestId,
                  expectedAttachmentCount: promptAttachments.length,
                })
              : null;
            if (parsed) {
              userMsgId = parsed.messageId;
              saved = parsed as unknown as Record<string, unknown>;
            }
            else indeterminate = "invalid-success";
          } else if (saveResponse.ok) {
            const mapping = bodyValid
              ? parseMessageSaveMapping(saveBody, userRequestId)
              : null;
            if (mapping && saveRecord) {
              userMsgId = mapping.messageId;
              saved = saveRecord;
            } else {
              deterministicFailure = {};
            }
          } else if (preparedDraft) {
            // Every prepared non-2xx is reconciled against the fresh server
            // state. A completed 4xx may prove unchanged; an unmarked 5xx
            // never may, because a gateway can reply while upstream work is
            // still waiting to take the advisory lock.
            indeterminate = saveResponse.status >= 500
              ? "server-5xx"
              : "completed-refusal";
            if (typeof saveRecord?.code === "string") {
              indeterminateFailureCode = saveRecord.code;
            }
          } else {
            deterministicFailure = saveRecord ?? {};
            if (!preparedDraft && !carriesStoredAttachments) {
              // Review and continuation preserve their historical text-only
              // best-effort behavior.
              console.error("Failed to pre-save user message:", saveResponse.status);
            }
          }
        } catch (error) {
          console.error("Failed to pre-save user message:", error);
          indeterminate = preparedDraft ? "transport" : null;
          if (!preparedDraft && carriesStoredAttachments) {
            deterministicFailure = {};
          }
        }

        if (indeterminate && preparedDraft && draftConsume) {
          let receipt: ReturnType<typeof parseChatDraftMessageReceipt> = null;
          try {
            const { response, body, bodyValid } = await fetchJsonWithTimeout(
              `/api/conversations/${activeChatId}/messages/receipt`,
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  draftConsume,
                  message: {
                    clientRequestId: messageToSave.clientRequestId,
                    content: messageToSave.content,
                    ...(messageToSave.attachmentReferences
                      ? { attachmentReferences: messageToSave.attachmentReferences }
                      : messageToSave.attachmentUploadIds
                        ? { attachmentUploadIds: messageToSave.attachmentUploadIds }
                        : {}),
                  },
                }),
              },
              chatMessageDeadlineMs(CHAT_MESSAGE_RECEIPT_TIMEOUT_MS)
            );
            if (response.ok && bodyValid) {
              receipt = parseChatDraftMessageReceipt(
                body,
                {
                  requestId: userRequestId,
                  expectedAttachmentCount: promptAttachments.length,
                }
              );
            }
          } catch (error) {
            console.error("Failed to reconcile user message receipt:", error);
          }
          if (receipt?.outcome === "committed") {
            userMsgId = receipt.messageId;
            saved = {
              draftConsumed: true,
              attachments: receipt.attachments.map((attachment) => ({
                ...attachment,
                messageId: userMsgId,
              })),
            };
          } else if (
            receipt?.outcome === "unchanged" &&
            indeterminate === "completed-refusal"
          ) {
            reconcilePreparedDraft(preparedDraft, "unchanged");
            if (chatSendIsCurrent()) {
              showToast(
                t(
                  chatAttachmentErrorCopyKey(indeterminateFailureCode) ??
                    "chat.questionSaveFailed"
                ),
                "info"
              );
            }
            return;
          } else {
            // There is no safe guess. Keep the exact server-backed draft
            // frozen and retain this identity's submit owner, while allowing
            // another signed-in identity in the same tab to keep working.
            reconcilePreparedDraft(preparedDraft, "ambiguous");
            holdSubmitForReceiptRecovery();
            return;
          }
        }

        if (deterministicFailure) {
          if (preparedDraft || carriesStoredAttachments) {
            if (preparedDraft) abortPreparedDraft(preparedDraft);
            if (chatSendIsCurrent()) {
              showToast(
                t(
                  chatAttachmentErrorCopyKey(deterministicFailure.code) ??
                    "chat.questionSaveFailed"
                ),
                "info"
              );
            }
            return;
          }
        }

        if (saved) {
          messageWasSaved = true;
          // A durable Message may settle after an A→B→A identity cycle.
          // It remains a server fact, but the detached epoch has no authority
          // to create a notice or a later provider-dispatch disposition in the
          // returning A tree.
          if (submitOwnerIsCurrent()) {
            // The commit response can arrive after a same-identity navigation.
            // There is then no pending entry for the departing selection to
            // promote: record the opaque disposition immediately and wake the
            // active tree. A newly-created Chat deliberately compares against
            // its still-current `new` origin until the accepted Message adopts
            // the server conversation; `chatSendIsCurrent(false)` preserves
            // that pending-adoption contract.
            // Bind the durable receipt to exactly one side-effect-free
            // selection decision. A stale Review/global send must record its
            // opaque origin disposition and stop without briefly replacing
            // the saved notice with a preparation-changed toast on the final
            // provider guard.
            sendCurrentAfterMessageSave = chatSendIsCurrent(false, false);
            if (sendCurrentAfterMessageSave) {
              setBoundedMapEntry(pendingDurableUndispatchedTurnsRef.current, comparisonId, {
                identityKey: submitOwner.identityKey ?? "unresolved",
                identityEpoch: submitOwner.identityEpoch,
                conversationId: activeChatId,
                turnId: comparisonId,
                selectionTicket: preparedSelectionTicket,
              });
            } else {
              persistSavedQuestionNotSent(
                `${submitOwner.identityKey}\0${activeChatId}\0${comparisonId}`
              );
            }
          }
          /*
            Swap the composer's upload ids for the durable attachment ids the
            save just wrote, in place, so the cards already on screen are the
            same cards a reload produces -- and so this turn's own request, and
            every later one, names the row rather than the upload.
          */
          const bound: Array<{ ordinal: number; id: string }> = Array.isArray(
            saved.attachments
          )
            ? saved.attachments.filter(
                (item: { messageId?: string }) => item?.messageId === userMsgId
              ) as Array<{ ordinal: number; id: string }>
            : [];
          if (promptAttachments.length > 0 &&
              (bound.length !== promptAttachments.length ||
              new Set(bound.map((item) => item.ordinal)).size !== promptAttachments.length ||
              bound.some((item) => !Number.isInteger(item.ordinal) || item.ordinal < 0 ||
                item.ordinal >= promptAttachments.length || typeof item.id !== "string" || !item.id))) {
            if (preparedDraft) {
              reconcilePreparedDraft(preparedDraft, "ambiguous");
              holdSubmitForReceiptRecovery();
            }
            if (chatSendIsCurrent()) showToast(t("chat.questionSaveFailed"), "info");
            return;
          }
          if (bound.length) {
            const byOrdinal = new Map(bound.map((item) => [item.ordinal, item.id]));
            savedAttachments = promptAttachments.map((attachment, index) => {
              const attachmentId = byOrdinal.get(index);
              return attachmentId ? { ...attachment, attachmentId,
                ...(carriesStoredAttachments ? { uploadId: undefined } : {}) } : attachment;
            });
          }
          if (preparedDraft) {
            // The same transaction wrote the user Message and consumed this
            // exact revision. Only now may the local snapshot disappear; any
            // text typed while the request was frozen is retained as a fresh
            // revision-0 draft by the hook.
            // The Message is durable. A viewport remount may now refresh its
            // history, but must not erase the accepted turn merely because
            // that GET is pending. The panel will wait for a complete view.
            sendCurrentAfterMessageSave = chatSendIsCurrent(false, false);
            const submittedDraftStillCurrent = commitDraftSend(
              preparedDraft,
              originDraftScopeId,
              promptAttachments
            );
            markSuppliedDraftSettled(preparedDraft);
            if (!submittedDraftStillCurrent && !suppliedPreparedDraft) {
              // The user edited the composer while Message persistence was
              // pending. The saved turn remains durable, but dispatching its
              // provider request now would make the newer draft look sent.
              // Keep that draft and require an explicit next click.
              sendCurrentAfterMessageSave = false;
              if (chatSendIsCurrent()) {
                showToast(t("chat.sendPreparationChanged"), "info");
              }
            }
            if (pendingCreatedConversationAdoption && sendCurrentAfterMessageSave) {
              // The source server draft is gone atomically with the Message.
              // Only now may unsent edits made during preflight follow the URL
              // to the created conversation as a fresh revision-0 draft.
              migrateDraft(originDraftScopeId, activeChatId, preparedDraft);
              setCurrentChatId(activeChatId);
              currentChatIdRef.current = activeChatId;
              pendingCreatedConversationAdoption = false;
              clearPendingCreatedChatIfOwned(activeChatId, identityKey);
            } else if (pendingCreatedConversationAdoption) {
              // The Message belongs to the conversation created by this send,
              // but a later account/conversation selection owns the screen.
              // Never navigate it back or reinterpret its `new` draft under
              // the current cookie. A later explicit send can start cleanly.
              clearPendingCreatedChatIfOwned(activeChatId, identityKey);
            }
          }
        }
      }

      finishMessageSave();
      // The Refiner can supply the ID required for saving. Only the answer
      // panel needs the separate location decision, after the question is saved.
      if (!sendCurrentAfterMessageSave) return;
      const preparedLocationIntent = locationPreparation && await locationPreparation;
      // Last await boundary: an intervening model/account/conversation change
      // must not publish a payload to another panel or discard the draft.
      if (!chatSendIsCurrent(!messageWasSaved)) return;
      const conversation = conversations.find((item) => item.id === activeChatId);
      const previousCount = promptCountsRef.current.get(activeChatId) ??
        (conversation?.messageCount ? 1 : 0);
      trackProductEvent(previousCount === 0 ? "chat_started" : "followup_sent",
        activeModelIds.length, { conversation_mode: isGuestMode ? "guest" : "account" });
      promptCountsRef.current.set(activeChatId, previousCount + 1);
      if (previousCount === 0 && authoredPrompt.trim()) {
        const preparedCreatedChat = pendingCreatedChatRef.current;
        firstTurnTitleTrackingRef.current.set(comparisonId, {
          chatId: activeChatId,
          interimTitle:
            justCreatedTitle ??
            (preparedCreatedChat?.id === activeChatId &&
            preparedCreatedChat.identityKey === identityKey
              ? preparedCreatedChat.title
              : null) ??
            conversation?.title ??
            t("sidebar.newChat"),
          firstPromptText: authoredPrompt,
        });
        clearPendingCreatedChatIfOwned(activeChatId, identityKey);
      }

      // What re-preparing this run would need, kept because the panels that
      // ask have only their own model: the shell is the only place that knows
      // the whole set, and it is the set that has to move together.
      contextRepreflightInputsRef.current.set(comparisonId, {
        conversationId: isGuestMode ? null : activeChatId,
        modelIds: activeModelIds,
        prompt: authoredPrompt,
        ...(contextBundle ? { previousContextBundle: contextBundle } : {}),
        projectReferences: sendProjectReferences,
      });
      localComparisonQuestionsRef.current.set(comparisonId, authoredPrompt);
      /*
        The question a Deep Research expansion could be offered for, recorded
        at the one place a send is accepted.

        A deep research send records nothing: its own answer is the deeper
        pass, so there is nothing left to offer. Neither does a send that
        already has Deep Research among its models -- `deriveDeepResearchSuggestion`
        refuses that case too, and recording it would leave a stale turn behind
        for the moment the model is later deselected.
      */
      setDeepResearchSuggestionTurn(
        options?.researchMode || options?.deepResearchDepth ||
          activeModelIds.includes(DEEP_RESEARCH_MODEL_ID) ||
          !authoredPrompt.trim()
          ? null
          : {
              conversationId: activeChatId,
              promptId: comparisonId,
              text: authoredPrompt,
              attachments: savedAttachments.map((attachment) => ({
                name: attachment.name,
                mediaType: attachment.mediaType,
              })),
              // Through the shared reader rather than a comparison of my own.
              // `isWebSearchEnabled` is where the decision lives that a
              // conversation stored as the retired "auto" reads as *off*:
              // being asked to confirm a search is not standing permission to
              // run one and spend its surcharge (lib/appDefaults.ts).
              webSearchRequested: isWebSearchEnabled(webSearchMode),
            }
      );
      /*
        The question the web-search offer may be made about, recorded at the
        same accepted-send point.

        Recorded for *every* send with text, unlike the Deep Research record
        above: `deriveWebSearchSuggestion` needs to see a turn that already had
        search on so it can refuse it by name (`already_requested`), and a turn
        it has never heard of is indistinguishable from no turn at all.
      */
      const sendWebSearchRequested =
        options?.researchMode === "preview" || options?.webSearchOverride === "always" ||
        isWebSearchEnabled(webSearchMode);
      setWebSearchSuggestionTurn(
        authoredPrompt.trim()
          ? {
              conversationId: activeChatId,
              promptId: comparisonId,
              text: authoredPrompt,
              attachments: savedAttachments.map((attachment) => ({
                name: attachment.name,
                mediaType: attachment.mediaType,
              })),
              webSearchRequested: sendWebSearchRequested,
              // Corrected by handleResponseComplete from the stream trailer.
              // Never assumed from the switch: a provider that was asked and
              // chose not to search produces a turn that really did not
              // search, and the offer must be able to say so.
              searchExecuted: false,
            }
          : null
      );
      if (options?.webSearchOverride === "always" && authoredPrompt.trim()) {
        /*
          This send *is* the offer's re-run. Claimed here rather than in the
          handler because here is where a send stops being a request and
          becomes one the panels will answer -- everything before this line can
          still be refused, and a claim made before it would leave the handler
          waiting for completions that never arrive.
        */
        webSearchRetryPromptIdRef.current = comparisonId;
        webSearchRetryOutcomeRef.current = {
          promptId: comparisonId,
          conversationId: activeChatId,
          text: authoredPrompt,
          expected: activeModelIds.length,
          reported: new Set<string>(),
          searched: false,
          refused: false,
          blocked: false,
        };
      }
      setCachedCompareSummaryChatId(null);
      if (pendingScreenModels) setSelectedModels(pendingScreenModels);
      if (pendingScreenDisabled) setDisabledPanels(pendingScreenDisabled);
      if (voiceTurnRef.current && !voiceTurnRef.current.promptId) {
        voiceTurnRef.current.promptId = comparisonId;
        voiceTurnRef.current.sourceUserMessageId = userMsgId;
      }
      // The panels draw the real user turn from this payload, in this commit.
      sendEchoRef.current = null;
      setSendEcho(null);
      if (sourcePassages && !imageTurnSend && pickedRef.current === picked) {
        pickedRef.current = null;
        setPickedSource(null);
      }
      if (messageWasSaved && !imageTurnSend && !options?.researchMode) bindJourneyFirstSource(journeyDraft, activeChatId, userMsgId);
      setPromptPayload({
        ...(!imageTurnSend && sourcePassages ? {sourcePassages} : {}),
        id: comparisonId,
        submittedAtMonotonicMs,
        preparationTimings: { ...preparation.timings },
        preparationReadyAtMonotonicMs: performance.now(),
        preparedLocationIntent: (messageWasSaved && freshLocation) ? freshLocation.handoff() : preparedLocationIntent,
        ...(fusionScope && identityKey && messageWasSaved && savedAttachments.length === 0
          ? { routerLocationTurn: { scope: fusionScope, isCurrent: () =>
            workspaceMountedRef.current && activeChatIdentityIs(identityKey, submitOwner.identityEpoch) &&
            committedAutoSendScopeRef.current?.selectionMode === "auto" &&
            selectionModeRequestSeqRef.current === submitOwner.selectionModeRequest &&
            chatPreparedSendIsCurrent({
              identityKey, currentIdentityKey: identityNamespaceKey(identityNamespaceRef.current),
              conversationId: activeChatId, currentConversationId: currentChatIdRef.current,
              selectionTicket: preparedSelectionTicket, currentSelectionTicket: conversationSelectionTicketRef.current,
              modelIds: activeModelIds, currentModelIds: latestModelSettingsRef.current.models,
              currentDisabledIds: latestModelSettingsRef.current.disabled,
            }) } } : {}),
        text: authoredPrompt,
        chatId: activeChatId,
        userMessageId: userMsgId,
        messageWasDurablySaved: messageWasSaved,
        conversationSelectionTicket: preparedSelectionTicket,
        identityEpoch: submitOwner.identityEpoch,
        // Exactly the set this run was prepared for above: priced by the
        // preflight, given admission slots by it, and confirmed by the send
        // barrier. A panel whose model is not in here was not part of this
        // send and must not answer it.
        modelIds: activeModelIds,
        attachments: savedAttachments,
        ...(options?.webSearchOverride
          ? { webSearchMode: options.webSearchOverride }
          : {}),
        ...(options?.researchMode ? { researchMode: options.researchMode, researchDurable: options.researchDurable === true } : {}),
        ...(options?.reasoningEffort && !imageTurnSend && !options.researchMode && !options.deepResearchDepth
          ? { reasoningEffort: options.reasoningEffort } : {}),
        // Study mode is a Chat answer's own instruction: an image answer, a
        // research preview and a Deep Research run carry none of it.
        ...(mountedSurface === "chat" && studyModeRef.current && !imageTurnSend && !options?.researchMode && !options?.deepResearchDepth
          ? { studyMode: true } : {}),
        ...(options?.deepResearchDepth
          ? { deepResearchDepth: options.deepResearchDepth }
          : {}),
        ...(preflight.admissionToken
          ? { admissionToken: preflight.admissionToken }
          : {}),
        ...(guestAutoCapabilityForSend
          ? { guestAutoCapability: guestAutoCapabilityForSend }
          : {}),
        // The layout always travels, the bundle only when there is one: the
        // layout describes the *send*, and it is what decides whether a stale
        // refusal may be retried by one panel. Carrying it only alongside a
        // bundle would leave a comparison looking like a single-model send
        // whenever the context had nothing to price.
        contextLayout,
        ...(contextBundle ? { contextBundle } : {}),
        ...projectReferenceFields(sendProjectReferences),
        ...(promptRefinerDecisionForSend
          ? { promptRefinerDecision: promptRefinerDecisionForSend }
          : {}),
        // One answer per question: every panel named in modelIds consumes
        // this payload, and each image turn reserves its own paid group, so
        // a send made for more than one panel never carries one.
        ...(imageTurnSend && imageTurn
          ? { imageTurn }
          : {}),
        ...(imageTurnSend && options?.imageTurnsByModel
          ? { imageTurnsByModel: options.imageTurnsByModel }
          : {}),
      });
      if (options?.researchMode) researchPreview.onSelectedChange(false);
      // The references went out with this question; the next one starts clean.
      if (sendProjectReferences.length > 0) projectScope.clearReferences();
      if (explicitPromptRefinerDecision) resetPromptRefinerState();
      // The single point where a draft is cleared by sending: the prompt is
      // now on its way, so this conversation's draft is spent. Every earlier
      // return above -- no model, guest limit, conversation create, model
      // settings, preflight -- leaves it exactly as the user typed it, and no
      // other conversation's draft is touched either way.
      // An override send never spent a draft, so it must not clear one: the
      // question it carried came from a finished turn, not from the composer.
      if (!isOverrideSend && !preparedDraft) {
        const currentDraft = readDraft(activeChatId);
        if (chatDraftMatchesSubmission({
          submittedText: inputValue,
          submittedAttachmentIds: attachments.map((attachment) => attachment.id),
          currentText: currentDraft.text,
          currentAttachmentIds: currentDraft.attachments.map((attachment) => attachment.id),
        })) discardDraft(activeChatId, promptAttachments, true);
      }
      setConversations((current) =>
        current.map((item) =>
          item.id === activeChatId
            ? { ...item, messageCount: (item.messageCount || 0) + 1 }
            : item
        )
      );
    }
  };

  // `scopeId` is what keeps an upload that finished after the user moved on
  // out of the conversation now on screen: ChatInput reports the conversation
  // the file was picked in, and the draft store applies the change there.
  const handleAttachmentsChange = useCallback(
    (
      update: ChatAttachment[] | ((current: ChatAttachment[]) => ChatAttachment[]),
      scopeId?: string | null
    ) => {
      // Analytics is measured against the latest snapshot, while the write
      // itself hands the reducer to the store so React resolves it against
      // committed state -- two files finishing back to back must not drop
      // whichever landed first.
      const current = readDraft(scopeId).attachments;
      const nextAttachments =
        typeof update === "function" ? update(current) : update;
      const addedCount = Math.max(0, nextAttachments.length - current.length);
      if (addedCount > 0) {
        trackProductEvent("file_attached", activeModelCount, {
          attachment_count: addedCount,
        });
      }
      setDraftAttachments(update, scopeId);
    },
    [activeModelCount, readDraft, setDraftAttachments]
  );

  const maybeShowValueUpgradePrompt = useCallback(
    (source: "comparison" | "ai_review") => {
      if (isGuestMode || accountUsage?.plan !== "Free") return;
      const storageKey = "tomverse_value_upgrade_prompt_seen_v1";
      if (localStorage.getItem(storageKey) === "1") return;
      setValueUpgradeSource(source);
    },
    [accountUsage?.plan, isGuestMode]
  );

  useEffect(() => {
    if (!valueUpgradeSource) return;
    localStorage.setItem("tomverse_value_upgrade_prompt_seen_v1", "1");
  }, [valueUpgradeSource]);

  const maybeShowGuestSaveCompareCard = useCallback(() => {
    if (!isGuestMode || !isGuestPreviewEntry) return;
    if (localStorage.getItem("tomverse_guest_save_compare_seen_v1") === "1") return;
    setShowGuestSaveCompareCard(true);
  }, [isGuestMode, isGuestPreviewEntry]);

  useEffect(() => {
    if (!showGuestSaveCompareCard) return;
    localStorage.setItem("tomverse_guest_save_compare_seen_v1", "1");
  }, [showGuestSaveCompareCard]);

  const maybeShowGuestSaveReviewCard = useCallback(() => {
    if (!isGuestMode || !isGuestPreviewEntry) return;
    if (localStorage.getItem("tomverse_guest_save_review_seen_v1") === "1") return;
    setShowGuestSaveReviewCard(true);
  }, [isGuestMode, isGuestPreviewEntry]);

  useEffect(() => {
    if (!showGuestSaveReviewCard) return;
    localStorage.setItem("tomverse_guest_save_review_seen_v1", "1");
  }, [showGuestSaveReviewCard]);

  // Fired at most once per conversation, right after its first successful
  // response, from handleResponseComplete below. Never awaited by the
  // response-completion path, and every failure mode (network error,
  // non-2xx, provider disabled, invalid output) is swallowed silently here
  // -- the interim title the user already sees simply stays as-is.
  const triggerTitleGeneration = useCallback(
    async (chatId: string, interimTitle: string, firstPromptText: string) => {
      try {
        let result: { updated?: boolean; title?: string; interimTitle?: string } | null = null;
        if (isGuestMode) {
          const sendRequest = (turnstileToken?: string) =>
            fetch("/api/chat/conversation-title", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                message: firstPromptText,
                ...(turnstileToken ? { turnstileToken } : {}),
              }),
            });
          const response = await sendRequest();
          // A generated title is a background convenience the user never asked
          // for, so it must never be the reason a verification challenge
          // appears. If the server wants one, this simply stops and the interim
          // title stays -- the server's own verification is untouched.
          if (response.ok) {
            result = await response.json();
          } else {
            await discardResponseBody(response);
          }
        } else {
          const response = await fetch(
            `/api/conversations/${chatId}/generate-title`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ expectedTitle: interimTitle }),
            }
          );
          if (response.ok) {
            result = await response.json();
          } else {
            await discardResponseBody(response);
          }
        }
        // Re-checks the title still equals the interim value at apply time
        // (not just at request time) so a manual rename that lands while
        // this request was in flight is never clobbered -- mirrors the
        // server's own expectedTitle compare-and-set for the logged-in path.
        // The server also accepts the interim title it derives from the first
        // message, which is what the sidebar row holds when this send's own
        // interim value was lost.
        if (result?.updated && typeof result.title === "string") {
          const finalTitle = result.title;
          const serverInterimTitle = result.interimTitle;
          setConversations((prev) =>
            prev.map((item) =>
              item.id === chatId &&
              (item.title === interimTitle || item.title === serverInterimTitle)
                ? { ...item, title: finalTitle }
                : item
            )
          );
        }
      } catch {
        // Silent by design -- see comment above.
      }
    },
    [isGuestMode]
  );

  /* ------------------------------------------------------------------- */
  /* The web-search offer's bookkeeping                                    */
  /* ------------------------------------------------------------------- */
  /*
    Keyed by conversation as well as question, like the Deep Research offer's:
    the same question asked in a different chat is a different question, and
    every rule here is only ever "at least in this conversation".
  */
  const webSearchTopicEntry = (conversationId: string, text: string) =>
    `${conversationId}::${webSearchTopicKey(text)}`;
  const markWebSearchFailure = useCallback(
    (conversationId: string, text: string, reason: "error" | "blocked") => {
      const key = webSearchTopicEntry(conversationId, text);
      setWebSearchFailedTopics((current) => [
        ...current.filter((entry) => entry.key !== key),
        { key, reason },
      ]);
    },
    []
  );
  const clearWebSearchFailure = useCallback(
    (conversationId: string, text: string) => {
      const key = webSearchTopicEntry(conversationId, text);
      setWebSearchFailedTopics((current) =>
        current.some((entry) => entry.key === key)
          ? current.filter((entry) => entry.key !== key)
          : current
      );
    },
    []
  );
  /*
    Both acceptance and dismissal close the question, so both write here.
  */
  const resolveWebSearchTopic = useCallback(
    (conversationId: string, text: string) => {
      const key = webSearchTopicEntry(conversationId, text);
      setWebSearchResolvedTopics((current) =>
        current.includes(key) ? current : [...current, key]
      );
    },
    []
  );
  /**
   * A panel's turn ended in an error.
   *
   * Only two things are done with it, and both are about a re-run this page
   * started. `WEB_SEARCH_COST_UNBOUNDED` is the server saying the search
   * itself cannot be authorized -- not a transient failure and not something a
   * retry or an account setting changes -- so it is remembered as `blocked`
   * and the card drops its retry button rather than offering a press that will
   * be refused again. Anything else is a failure worth retrying.
   *
   * An errored panel also counts as having reported: without that, a comparison
   * where one model failed and the others answered without searching would
   * never reach its expected count and the offer would wait for a completion
   * that is not coming.
   */
  const voiceTurnRef = useRef<{
    promptId: string | null;
    sourceUserMessageId: string | null;
    resolve: (receipt: VoiceAnswerReceipt) => void;
    reject: (error: Error) => void;
  } | null>(null);
  useEffect(() => () => {
    voiceTurnRef.current?.reject(new Error("Voice conversation identity changed."));
    voiceTurnRef.current = null;
  }, [identityKey]);

  const handleTurnError = useCallback(
    (promptId: string | null, modelId: string, errorCode: string) => {
      if (promptId && voiceTurnRef.current?.promptId === promptId) {
        voiceTurnRef.current.reject(new Error(errorCode));
      }
      const retry = webSearchRetryOutcomeRef.current;
      if (!retry || promptId !== retry.promptId) return;
      if (errorCode === WEB_SEARCH_COST_UNBOUNDED) retry.blocked = true;
      retry.reported.add(modelId);
      if (retry.reported.size < retry.expected || retry.searched) return;
      webSearchRetryOutcomeRef.current = null;
      markWebSearchFailure(
        retry.conversationId,
        retry.text,
        retry.blocked ? "blocked" : "error"
      );
      trackProductEvent("web_search_retry_error", activeModelCount, {
        web_search_suggestion_state: retry.blocked ? "blocked" : "error",
      });
    },
    [activeModelCount, markWebSearchFailure]
  );

  const handleResponseComplete = useCallback(
    (
      promptId: string | null,
      modelId: string,
      responseText: string,
      searchMetadata?: WebSearchExecution | null
    ) => {
      setReviewResultRevision(value => value + 1);
      if (promptId && voiceTurnRef.current?.promptId === promptId && voiceTurnRef.current.sourceUserMessageId && currentChatIdRef.current) {
        voiceTurnRef.current.resolve({ sourceUserMessageId: voiceTurnRef.current.sourceUserMessageId, conversationId: currentChatIdRef.current });
      }
      if (
        promptId &&
        responseText.trim() &&
        firstTurnTitleTrackingRef.current.has(promptId)
      ) {
        const tracking = firstTurnTitleTrackingRef.current.get(promptId)!;
        firstTurnTitleTrackingRef.current.delete(promptId);
        if (!titleRequestSentRef.current.has(tracking.chatId)) {
          titleRequestSentRef.current.add(tracking.chatId);
          void triggerTitleGeneration(
            tracking.chatId,
            tracking.interimTitle,
            tracking.firstPromptText
          );
        }
      }
      if (modelId === "perplexity/sonar-deep-research") {
        setIsDeepResearchPending(false);
        trackProductEvent("deep_research_completed", activeModelCount, {});
      }
      /*
        The web-search offer's two facts about a finished turn.

        First: whether *this* question really searched. The offer must not
        appear over an answer that already has sources under it, and the switch
        being on is not evidence -- a native-capable provider can be asked and
        decline, which is exactly the turn that still needs the offer. So the
        record is corrected from the trailer's own `executed`, and only
        upwards: three panels report separately and one that searched is enough
        to make the question answered from the web.
      */
      if (searchMetadata?.executed && promptId) {
        setWebSearchSuggestionTurn((current) =>
          current && current.promptId === promptId && !current.searchExecuted
            ? { ...current, searchExecuted: true }
            : current
        );
      }
      /*
        Second: how a re-run this page started turned out. Accumulated across
        the panels rather than decided by the first to report, because "no
        model searched" is only knowable once they all have -- and reported
        once, on the transition, so a fourth report cannot re-fire it.
      */
      const retry = webSearchRetryOutcomeRef.current;
      if (retry && promptId === retry.promptId) {
        retry.reported.add(modelId);
        if (searchMetadata?.executed) retry.searched = true;
        // Present and false: the model was asked and declined. Absent: it said
        // nothing, and silence is not a refusal.
        else if (searchMetadata && searchMetadata.executed === false) {
          retry.refused = true;
        }
        if (retry.reported.size >= retry.expected) {
          webSearchRetryOutcomeRef.current = null;
          if (retry.searched) {
            clearWebSearchFailure(retry.conversationId, retry.text);
            trackProductEvent("web_search_retry_success", activeModelCount, {});
          } else if (retry.refused || retry.blocked) {
            /*
              Every panel finished and at least one said it did not search. The
              answer on screen is real, so nothing is thrown away -- but the
              question the offer was made about is still unanswered from the
              web, and saying nothing here would leave the card gone and the
              promise unkept.
            */
            markWebSearchFailure(
              retry.conversationId,
              retry.text,
              retry.blocked ? "blocked" : "error"
            );
            trackProductEvent("web_search_retry_error", activeModelCount, {
              web_search_suggestion_state: retry.blocked ? "blocked" : "error",
            });
          }
          /*
            Otherwise nothing is claimed either way. The re-run finished, the
            turn now carries `webSearchRequested`, and the offer stops on that
            alone -- no error card, and no `retry_success` event asserting a
            search this page never saw evidence of.
          */
        }
      }
      // Only counts/enums ever reach analytics here -- never the prompt or
      // any citation text, per the privacy requirement for native search.
      if (searchMetadata?.requested) {
        if (!searchMetadata.supported) {
          trackProductEvent("web_search_native_unsupported", activeModelCount, {
            search_provider: isTrackedSearchProvider(searchMetadata.provider)
              ? searchMetadata.provider
              : undefined,
          });
        } else if (searchMetadata.failureCode) {
          trackProductEvent("web_search_native_failed", activeModelCount, {
            search_provider: isTrackedSearchProvider(searchMetadata.provider)
              ? searchMetadata.provider
              : undefined,
          });
        } else if (searchMetadata.executed) {
          trackProductEvent("web_search_native_executed", activeModelCount, {
            search_provider: isTrackedSearchProvider(searchMetadata.provider)
              ? searchMetadata.provider
              : undefined,
          });
        } else {
          // Native-capable and requested, but the provider chose not to
          // search this turn -- the reserved surcharge is fully refunded
          // server-side (see getSettledUsageCredits' searchExecuted branch).
          trackProductEvent("web_search_native_not_executed", activeModelCount, {
            search_provider: isTrackedSearchProvider(searchMetadata.provider)
              ? searchMetadata.provider
              : undefined,
          });
        }
      }
      if (promptId && responseText.trim()) {
        const responses =
          localComparisonResponsesRef.current.get(promptId) ||
          new Map<string, string>();
        responses.set(modelId, responseText);
        localComparisonResponsesRef.current.set(promptId, responses);
        latestLocalComparisonPromptRef.current = promptId;
      }
      if (isGuestMode) {
        refreshGuestUsage();
      } else {
        notifyUserUsageChanged();
      }
      trackProductEventOnce(
        "first_response_completed",
        "first_response_completed",
        activeModelCount,
        { model_id: modelId }
      );
      if (!promptId || activeModelCount < 2) return;

      const completedModels =
        comparisonCompletionsRef.current.get(promptId) || new Set<string>();
      completedModels.add(modelId);
      comparisonCompletionsRef.current.set(promptId, completedModels);
      if (
        completedModels.size >= activeModelCount &&
        !comparisonTrackedRef.current.has(promptId)
      ) {
        comparisonTrackedRef.current.add(promptId);
        trackProductEvent(
          "multi_model_compare_completed",
          activeModelCount
        );
        if (isGuestMode) {
          maybeShowGuestSaveCompareCard();
        } else {
          maybeShowValueUpgradePrompt("comparison");
        }
      }
    },
    [
      activeModelCount,
      clearWebSearchFailure,
      isGuestMode,
      markWebSearchFailure,
      maybeShowGuestSaveCompareCard,
      maybeShowValueUpgradePrompt,
      refreshGuestUsage,
      triggerTitleGeneration,
    ]
  );

  const handleModelFollowupSent = useCallback(
    (modelId: string) => {
      trackProductEvent("followup_sent", activeModelCount, {
        model_id: modelId,
      });
    },
    [activeModelCount]
  );

  const rememberBlankChatManualModelIntent = () => {
    if (
      mountedSurface !== "chat" ||
      currentChatIdRef.current !== null ||
      !identityKey
    ) return;
    blankChatDefaultModeOverrideRef.current = {
      identityKey,
      selectionTicket: conversationSelectionTicketRef.current,
      mode: "manual",
    };
    setSelectionMode("manual");
  };

  const toggleModel = (modelId: string) => {
    const model = getModel(modelId);
    // The latest committed selection, not this render's copy of it: the
    // picker can fire two toggles before React commits the first, and the
    // second one re-saving the pre-first array is how a change the user made
    // silently disappears from what the server is told.
    const { models: committedModels, disabled: committedDisabled } =
      latestModelSettingsRef.current;
    const isSelected = committedModels.includes(modelId);
    if (
      !isSelected &&
      (!model || !canUseModelWithPlan(currentAccessPlan, model))
    ) {
      if (!model) return false;
      if (isGuestMode) {
        setShowGuestSignInPrompt(true);
      } else {
        setUpgradeModelPrompt(model);
      }
      return false;
    }
    if (
      isGuestMode &&
      !isSelected &&
      !clampGuestSelectedModels([modelId]).includes(modelId)
    ) {
      return false;
    }
	if (mountedSurface === "chat") {
      if (committedModels.length === 1 && isSelected && committedDisabled.length === 0) return false;
      mutateModelSettings(currentChatId, [modelId], []);
      rememberBlankChatManualModelIntent();
      return true;
    }
	let nextModels = [...committedModels];
    let nextDisabled = [...committedDisabled];

	if (nextModels.includes(modelId)) {
      if (nextModels.length === 1) return false; 
      nextModels = nextModels.filter((id) => id !== modelId);
      nextDisabled = nextDisabled.filter((id) => id !== modelId);
    } else {
        const maxModels = maxSelectableModels;
        if (nextModels.length >= maxModels) {
            showToast(isGuestMode ? t("chat.maxGuestModelCompare") : t("chat.maxModelCompare"), "info");
            return false;
        }

        nextModels.push(modelId);
      }
    
    nextModels = isGuestMode
      ? clampGuestSelectedModels(nextModels)
      : clampSelectedModels(nextModels).slice(0, maxSelectableModels);
    mutateModelSettings(currentChatId, nextModels, nextDisabled);
    return true;
  };

  // The same entitlement rule swapSelectedModel enforces below, exposed so
  // the outage banner can decide what to *offer* with it instead of only
  // finding out at the moment the user clicks. Retiring Grok 3 / Grok 3 Mini
  // onto the Pro-only Grok 4.5 is what made the difference visible: without
  // this, a Free user's only offered recovery would have been a model the
  // swap handler immediately refuses.
  const canSelectModelForPlan = useCallback(
    (modelId: string) => {
      const model = getModel(modelId);
      if (!model) return false;
      if (!canUseModelWithPlan(currentAccessPlan, model)) return false;
      return isGuestMode
        ? clampGuestSelectedModels([modelId]).includes(modelId)
        : true;
    },
    [clampGuestSelectedModels, currentAccessPlan, getModel, isGuestMode]
  );

  // Swaps one already-selected model for another in a single state update --
  // used when the picker is already at the model cap, so the two selections
  // change atomically instead of racing two separate toggleModel() calls
  // against the same stale selectedModels closure.
  const swapSelectedModel = (removeModelId: string, addModelId: string) => {
    const model = getModel(addModelId);
    if (!model) return false;
    if (!canUseModelWithPlan(currentAccessPlan, model)) {
      if (isGuestMode) {
        setShowGuestSignInPrompt(true);
      } else {
        setUpgradeModelPrompt(model);
      }
      return false;
    }
    if (isGuestMode && !clampGuestSelectedModels([addModelId]).includes(addModelId)) {
      return false;
    }
    if (mountedSurface === "chat") {
      mutateModelSettings(currentChatId, [addModelId], []);
      rememberBlankChatManualModelIntent();
      return true;
    }
    // Same reason as toggleModel above: derived from the latest committed
    // selection so a swap made before the previous change has rendered does
    // not re-save the selection that change replaced.
    const { models: committedModels, disabled: committedDisabled } =
      latestModelSettingsRef.current;
    let nextModels = committedModels.filter((id) => id !== removeModelId);
    nextModels.push(addModelId);
    nextModels = isGuestMode
      ? clampGuestSelectedModels(nextModels)
      : clampSelectedModels(nextModels).slice(0, maxSelectableModels);
    const nextDisabled = committedDisabled.filter((id) => id !== removeModelId);
    mutateModelSettings(currentChatId, nextModels, nextDisabled);
    return true;
  };

  // "항상" now enables each selected model's own provider-native web search
  // tool server-side (see lib/webSearchCapability.ts / app/api/chat/route.ts)
  // for models with confirmed support, instead of forcing a Perplexity
  // model into the selection -- selectedModels and their order are never
  // touched by a web-search-mode change.
  /**
   * §14. The account's published profiles, loaded once per signed-in session.
   *
   * The feature flag is read by not answering: `GET /api/assistant-profiles`
   * refuses with 403 when profiles are off, so a null list means "this
   * account has no picker" whether that is because the flag is off or because
   * the request failed. Both end in the same place -- the control is not
   * rendered -- and inventing a second flag endpoint to distinguish them would
   * be a second source of truth for the same answer.
   *
   * A profile with no published version is not in the list: the server can
   * only bind a published one, and offering a draft would be offering a
   * choice that is refused on click.
   */
  useEffect(() => {
    if (!sessionUserId) return;
    let cancelled = false;
    void fetch("/api/assistant-profiles", { cache: "no-store" })
      .then((response) =>
        response.ok
          ? response.json()
          : discardResponseBody(response).then(() => null)
      )
      .then((body: { profiles?: unknown } | null) => {
        if (cancelled) return;
        if (!body || !Array.isArray(body.profiles)) {
          setAssistantProfileOptions(null);
          return;
        }
        setAssistantProfileOptions(
          body.profiles
            .filter(
              (entry): entry is Record<string, unknown> =>
                Boolean(entry) && typeof entry === "object"
            )
            .filter((entry) => entry.published === true)
            .map((entry) => ({
              id: String(entry.id),
              name: String(entry.name ?? ""),
              icon: typeof entry.icon === "string" ? entry.icon : null,
              description:
                typeof entry.description === "string" ? entry.description : null,
              revision:
                typeof entry.currentRevision === "number"
                  ? entry.currentRevision
                  : 1,
            }))
        );
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [sessionUserId]);

  /**
   * What the composer shows, whichever of the two states holds it.
   *
   * A not-yet-created conversation has no server binding to display, so the
   * pending choice is rendered from the option list -- with that list's own
   * revision, never a guess. `latestRevision` matches it because binding
   * always pins the newest, so a pending row cannot claim to be superseded
   * before it has been bound to anything.
   */
  // Whether there is a server conversation to have a binding at all. Asked of
  // the id itself rather than through `accountConversationId`, which reads the
  // identity ref: a ref read during render is the stale-value hazard
  // `react-hooks/refs` names, and the namespace guard that helper performs is
  // for writes -- what a display needs to know is only whether the id names
  // something the server has.
  const hasSavedConversation =
    Boolean(currentChatId) && !isGuestConversationId(currentChatId ?? "");
  const pendingAssistantOption =
    !hasSavedConversation && pendingProfileId
      ? assistantProfileOptions?.find((entry) => entry.id === pendingProfileId)
      : null;
  const effectiveAssistantProfile: ChatAssistantProfile | null =
    hasSavedConversation
      ? assistantProfile
      : pendingAssistantOption
        ? {
            profileId: pendingAssistantOption.id,
            name: pendingAssistantOption.name,
            icon: pendingAssistantOption.icon,
            revision: pendingAssistantOption.revision,
            latestRevision: pendingAssistantOption.revision,
            status: "current",
          }
        : null;

  const handleWebSearchModeChange = (mode: WebSearchMode) => {
    updateWebSearchMode(mode);
  };

  /**
   * §8.1 invariant 1. Guests never reach here — the control is not rendered
   * for them, because a guest has no account memory for it to act on — so
   * unlike webSearchMode there is no local-only branch to keep.
   *
   * Optimistic, then corrected: the mode is a display of server state, and a
   * failed PATCH that left the menu showing the new value would tell the user
   * memory is off for a conversation the server still injects into.
   */
  const handleMemoryModeChange = (mode: ConversationMemoryMode) => {
    const targetId = accountConversationId(currentChatId);
    if (!targetId || !sessionUserId) return;
    const previous = memoryMode;
    setMemoryMode(mode);
    void fetch(`/api/conversations/${targetId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ memoryMode: mode }),
    })
      .then(async (response) => {
        await discardResponseBody(response);
        if (response.ok) return;
        setMemoryMode(previous);
        showToast(t("chat.memoryModeFailed"), "error");
      })
      .catch(() => {
        setMemoryMode(previous);
        showToast(t("chat.memoryModeFailed"), "error");
      });
  };

  /**
   * Store Auto before displaying it as active.
   *
   * A blank Chat has a read-only capability but deliberately has no row. An
   * an explicit Auto click or the first Send with the server-offered default
   * creates that owned Chat in its server-admitted Auto mode, then adopts
   * the confirmed row. Merely viewing the page therefore
   * creates nothing, while the first Send can never run on a client-only Auto
   * choice.
   */
  const handleSelectionModeChange = async (
    next: boolean,
    sendAuthority?: BlankChatAutoSendAuthority
  ): Promise<boolean> => {
    if (!identityKey || mountedSurface !== "chat") return false;
    const mode = next ? "auto" : "manual";
    if (isGuestMode) {
      if (next && !autoSelectionOffered) return false;
      blankChatDefaultModeOverrideRef.current = {
        identityKey,
        selectionTicket: conversationSelectionTicketRef.current,
        mode,
      };
      selectionModeRef.current = mode;
      setSelectionMode(mode);
      const guestConversationId = currentChatIdRef.current;
      if (guestConversationId && isGuestConversationId(guestConversationId)) {
        setConversations((current) => current.map((conversation) =>
          conversation.id === guestConversationId
            ? { ...conversation, selectionMode: mode }
            : conversation
        ));
      }
      return true;
    }
    if (!sessionUserId) return false;
    const targetId = accountConversationId(currentChatId);

    if (targetId) {
      const previous = selectionMode;
      if (mode === previous) return true;
      const requestIdentity = identityKey;
      const requestTicket = conversationSelectionTicketRef.current;
      const existingUnknown = storedSelectionModeUnknownRef.current;
      if (
        existingUnknown?.identityKey === requestIdentity &&
        existingUnknown.selectionTicket === requestTicket &&
        existingUnknown.conversationId === targetId
      ) {
        showToast(t("chat.autoSelectionFailed"), "error");
        return false;
      }
      const requestSeq = (selectionModeRequestSeqRef.current += 1);
      const requestStillCurrent = () =>
        requestSeq === selectionModeRequestSeqRef.current &&
        requestIdentity === identityNamespaceKey(identityNamespaceRef.current) &&
        requestTicket === conversationSelectionTicketRef.current &&
        accountConversationId(currentChatIdRef.current) === targetId;
      const readStoredMode = async (): Promise<"requested" | "previous" | "unknown"> => {
        try {
          const response = await fetch(`/api/conversations/${targetId}`, {
            cache: "no-store",
          });
          if (!response.ok) {
            await discardResponseBody(response);
            return "unknown";
          }
          const data = await response.json().catch(() => null);
          // Still this mount's Chat row: a plain Chat at /chat, or a Chat
          // continuation at its own route (surface "continuation").
          if (data?.surface !== routeSurface || data?.productKey !== "chat") return "unknown";
          if (
            data?.selectionMode === mode &&
            (mode !== "auto" || data?.autoSelection?.offered === true)
          ) return "requested";
          if (data?.selectionMode === previous) return "previous";
          return "unknown";
        } catch {
          return "unknown";
        }
      };
      const applyReadback = (
        readback: "requested" | "previous" | "unknown"
      ): boolean => {
        if (!requestStillCurrent()) return false;
        if (readback === "requested") {
          storedSelectionModeUnknownRef.current = null;
          setSelectionModeUnknown(null);
          setSelectionMode(mode);
          return true;
        }
        if (readback === "previous") {
          storedSelectionModeUnknownRef.current = null;
          setSelectionModeUnknown(null);
          setSelectionMode(previous);
        } else {
          storedSelectionModeUnknownRef.current = {
            identityKey: requestIdentity,
            selectionTicket: requestTicket,
            conversationId: targetId,
          };
          setSelectionModeUnknown({
            identityKey: requestIdentity,
            conversationId: targetId,
          });
        }
        showToast(t("chat.autoSelectionFailed"), "error");
        return false;
      };
      setSelectionModePending(true);
      try {
        const response = await fetch(`/api/conversations/${targetId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ selectionMode: mode }),
        });
        await discardResponseBody(response);
        if (!requestStillCurrent()) return false;
        if (response.ok) {
          storedSelectionModeUnknownRef.current = null;
          setSelectionModeUnknown(null);
          setSelectionMode(mode);
          return true;
        }
        // The route may fail after its transaction committed. A server error
        // therefore has the same unknown-outcome boundary as a lost response:
        // read once, never repeat the PATCH automatically.
        if (response.status >= 500) {
          return applyReadback(await readStoredMode());
        }
        if (response.status === 403) setAutoSelectionOffered(false);
        setSelectionMode(previous);
        showToast(t("chat.autoSelectionFailed"), "error");
        return false;
      } catch {
        return applyReadback(await readStoredMode());
      } finally {
        if (requestSeq === selectionModeRequestSeqRef.current) {
          setSelectionModePending(false);
        }
      }
    }

    if (!next) {
      blankChatDefaultModeOverrideRef.current = {
        identityKey,
        selectionTicket: conversationSelectionTicketRef.current,
        mode: "manual",
      };
      setSelectionMode("manual");
      return true;
    }
    if (!autoSelectionOffered) return false;

    const selectionTicket = conversationSelectionTicketRef.current;
    const existingPreparation = newChatAutoPreparationRef.current;
    if (
      existingPreparation?.identityKey === identityKey &&
      existingPreparation.selectionTicket === selectionTicket
    ) {
      if (
        sendAuthority &&
        existingPreparation.sendAuthority?.preparedDraftSend.token !==
          sendAuthority.preparedDraftSend.token
      ) {
        return false;
      }
      return existingPreparation.promise;
    }
    if (
      newChatAutoUnknownRef.current?.identityKey === identityKey &&
      newChatAutoUnknownRef.current.selectionTicket === selectionTicket
    ) {
      showToast(t("chat.autoSelectionFailed"), "error");
      return false;
    }

    const requestSeq = (selectionModeRequestSeqRef.current += 1);
    const currentIdentityEpoch = submitIdentityFenceRef.current.epoch;
    const sendAuthorityIsCurrent = !sendAuthority || (
      sendAuthority.identityKey === identityKey &&
      sendAuthority.identityEpoch === currentIdentityEpoch &&
      sendAuthority.selectionTicket === selectionTicket
    );
    if (!sendAuthorityIsCurrent) return false;
    const capturedModels = sendAuthority
      ? [...sendAuthority.modelIds]
      : [...latestModelSettingsRef.current.models];
    const capturedDisabled = sendAuthority
      ? [...sendAuthority.disabledIds]
      : [...latestModelSettingsRef.current.disabled];
    const capturedWebSearchMode = sendAuthority?.webSearchMode ?? webSearchModeRef.current;
    const capturedProfileId = sendAuthority
      ? sendAuthority.profileId
      : pendingProfileIdRef.current;
    const capturedProjectId = pendingProjectIdRef.current;
    const capturedDraft = sendAuthority?.preparedDraftSend.draft ?? readDraft(null);
    const capturedAttachmentIds = capturedDraft.attachments.map(
      (attachment) => attachment.id
    );
    const originStillCurrent = () =>
      requestSeq === selectionModeRequestSeqRef.current &&
      identityKey === identityNamespaceKey(identityNamespaceRef.current) &&
      (!sendAuthority || sendAuthority.identityEpoch === submitIdentityFenceRef.current.epoch) &&
      selectionTicket === conversationSelectionTicketRef.current &&
      currentChatIdRef.current === null &&
      mountedSurface === "chat";
    const scopeStillCurrent = () => {
      const currentDraft = readDraft(null);
      return (
        originStillCurrent() &&
        sameStringList(capturedModels, latestModelSettingsRef.current.models) &&
        sameStringList(capturedDisabled, latestModelSettingsRef.current.disabled) &&
        capturedWebSearchMode === webSearchModeRef.current &&
        capturedProfileId === pendingProfileIdRef.current &&
        capturedProjectId === pendingProjectIdRef.current &&
        (sendAuthority
          ? sameStringList(
              capturedAttachmentIds,
              currentDraft.attachments.map((attachment) => attachment.id)
            )
          : chatDraftMatchesSubmission({
              submittedText: capturedDraft.text,
              submittedAttachmentIds: capturedAttachmentIds,
              currentText: currentDraft.text,
              currentAttachmentIds: currentDraft.attachments.map(
                (attachment) => attachment.id
              ),
            }))
      );
    };
    const rememberKnownConversation = (
      id: string,
      title: string,
      models: string[],
      disabled: string[]
    ) => {
      if (!originStillCurrent()) return false;
      pendingCreatedChatRef.current = {
        id,
        title,
        identityKey,
        modelIds: [...models],
        disabledIds: [...disabled],
      };
      setPendingCreatedDraftScope({ id, identityKey });
      return true;
    };

    const promise = (async () => {
      setSelectionModePending(true);
      let createdId: string | null = null;
      let createdAutoChat: (Parameters<typeof applyConversationSettings>[0] & { surface: "chat" }) | null = null;
      let createdTitle = (
        capturedDraft.text.trim() ||
        capturedDraft.attachments[0]?.name ||
        t("sidebar.newChat")
      ).slice(0, 30).trim() || t("sidebar.newChat");
      let createdModels = [...capturedModels];
      let createdDisabled = [...capturedDisabled];
      try {
        const reusable = pendingCreatedChatRef.current;
        if (
          reusable?.identityKey === identityKey &&
          sameStringList(reusable.modelIds, capturedModels) &&
          sameStringList(reusable.disabledIds, capturedDisabled) &&
          temporaryChat.matchesPending(reusable.id)
        ) {
          createdId = reusable.id;
          createdTitle = reusable.title;
          createdModels = [...reusable.modelIds];
          createdDisabled = [...reusable.disabledIds];
        } else {
          let response: Response;
          try {
            response = await fetch("/api/products/chat/conversations", {
              method: "POST",
              headers: { "Content-Type": "application/json", [CHAT_INITIAL_SELECTION_MODE_HEADER]: "auto" },
              body: JSON.stringify({
                title: createdTitle,
                selectedModels: capturedModels,
                disabledPanels: capturedDisabled,
                webSearchMode: capturedWebSearchMode,
                ...(capturedProfileId
                  ? { assistantProfileId: capturedProfileId }
                  : {}),
                ...withProjectAttribution({}, capturedProjectId),
                ...(capturedProjectId ? {} : temporaryChat.createFields()),
              }),
            });
          } catch {
            if (originStillCurrent()) {
              newChatAutoUnknownRef.current = { identityKey, selectionTicket };
              setSelectionModeUnknown({ identityKey, conversationId: null });
              showToast(t("chat.autoSelectionFailed"), "error");
            }
            return false;
          }
          if (!response.ok) {
            const refusal = (await response.json().catch(() => null)) as
              | { code?: unknown }
              | null;
            if (originStillCurrent()) {
              // Creating a Chat can fail after the row committed while the
              // response is being formatted. A 5xx is therefore unknown and
              // blocks another create for this exact blank scope.
              if (response.status >= 500) {
                newChatAutoUnknownRef.current = { identityKey, selectionTicket };
                setSelectionModeUnknown({ identityKey, conversationId: null });
              } else if (response.status === 403 || response.status === 404) {
                setAutoSelectionOffered(false);
              }
              // A refusal the server named is about the selection, not about
              // Auto: say what it was.
              showToast(
                t(chatCreateRefusalCopyKey(refusal?.code) ?? "chat.autoSelectionFailed"),
                "error"
              );
            }
            return false;
          }
          const created = await response.json().catch(() => null);
          if (typeof created?.id !== "string" || !created.id ||
              (typeof created.userId === "string" && created.userId !== sessionUserId)) {
            if (originStillCurrent()) {
              newChatAutoUnknownRef.current = { identityKey, selectionTicket };
              setSelectionModeUnknown({ identityKey, conversationId: null });
              showToast(t("chat.autoSelectionFailed"), "error");
            }
            return false;
          }
          const knownCreatedId = created.id as string;
          temporaryChat.adoptCreated(created);
          createdId = knownCreatedId;
          createdModels = clampSelectedModels(
            Array.isArray(created.selectedModels)
              ? created.selectedModels
              : capturedModels
          );
          createdDisabled = uniqueStrings(
            Array.isArray(created.disabledPanels)
              ? created.disabledPanels
              : capturedDisabled
          ).filter((modelId) => createdModels.includes(modelId));
          if (created.userId === sessionUserId && created.surface === "chat" && created.productKey === "chat" &&
              created.kind === "chat" && created.isLocked === false && created.selectionMode === "auto" && created.autoSelection?.offered === true &&
              createdModels.length === 1 && Array.isArray(created.selectedModels) && sameStringList(created.selectedModels, createdModels) &&
              Array.isArray(created.disabledPanels) && sameStringList(created.disabledPanels, createdDisabled)) {
            createdAutoChat = created;
          }
          rememberKnownConversation(
            knownCreatedId,
            createdTitle,
            createdModels,
            createdDisabled
          );
        }

        if (!scopeStillCurrent() || !createdId) {
          if (originStillCurrent()) void fetchConversations();
          return false;
        }
        const readCanonical = async () => {
          const response = await fetch(`/api/conversations/${createdId}`, {
            cache: "no-store",
          });
          if (!response.ok) {
            await discardResponseBody(response);
            return null;
          }
          return response.json().catch(() => null);
        };
        // Older servers ignore the header. Use the row already created for
        // capability verification and the legacy mode write without replaying creation.
        const canonical = createdAutoChat ?? await readCanonical().catch(() => null);
        if (!canonical) {
          if (originStillCurrent()) {
            showToast(t("chat.autoSelectionFailed"), "error");
          }
          return false;
        }
        if (
          canonical.surface !== "chat" ||
          canonical.autoSelection?.offered !== true
        ) {
          if (originStillCurrent()) {
            setAutoSelectionOffered(false);
            showToast(t("chat.autoSelectionFailed"), "error");
          }
          return false;
        }
        if (!scopeStillCurrent()) {
          if (originStillCurrent()) void fetchConversations();
          return false;
        }

        const verifyUnknownPatch = async () => {
          const verified = await readCanonical().catch(() => null);
          if (verified?.selectionMode === "auto" &&
              verified?.autoSelection?.offered === true) {
            return true;
          }
          if (
            (!verified || verified?.selectionMode !== "manual") &&
            originStillCurrent()
          ) {
            newChatAutoUnknownRef.current = { identityKey, selectionTicket };
            setSelectionModeUnknown({ identityKey, conversationId: null });
          }
          return false;
        };
        const storeLegacyAuto = async () => {
          try {
            const response = await fetch(`/api/conversations/${createdId}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ selectionMode: "auto" }),
            });
            await discardResponseBody(response);
            if (response.ok) return true;
            if (response.status >= 500) return verifyUnknownPatch();
            if (response.status === 403 && originStillCurrent()) setAutoSelectionOffered(false);
            return false;
          } catch {
            // A lost response can still have committed. One read-only check
            // resolves the outcome without issuing another PATCH.
            return verifyUnknownPatch();
          }
        };
        if (!createdAutoChat && !(await storeLegacyAuto())) {
          if (originStillCurrent()) {
            showToast(t("chat.autoSelectionFailed"), "error");
          }
          return false;
        }
        if (!scopeStillCurrent()) {
          if (originStillCurrent()) void fetchConversations();
          return false;
        }
        const confirmed = { ...canonical, selectionMode: "auto" };
        currentChatIdRef.current = createdId;
        setCurrentChatId(createdId);
        applyConversationSettings(confirmed, createdId);
        newChatAutoUnknownRef.current = null;
        setSelectionModeUnknown(null);
        setSelectionMode("auto");
        void fetchConversations();
        return true;
      } finally {
        const active = newChatAutoPreparationRef.current;
        if (
          active?.identityKey === identityKey &&
          active.selectionTicket === selectionTicket &&
          active.requestSeq === requestSeq
        ) {
          newChatAutoPreparationRef.current = null;
          if (requestSeq === selectionModeRequestSeqRef.current) {
            setSelectionModePending(false);
          }
        }
      }
    })();

    newChatAutoPreparationRef.current = {
      identityKey,
      selectionTicket,
      requestSeq,
      draft: {
        text: capturedDraft.text,
        attachments: [...capturedDraft.attachments],
      },
      ...(sendAuthority ? { sendAuthority } : {}),
      promise,
    };
    return promise;
  };

  useLayoutEffect(() => {
    selectionModeChangeRef.current = handleSelectionModeChange;
  });

  /**
   * §14. Attaching, detaching, and the explicit move to a newer revision are
   * one action, because they are one decision from the user's side: "which
   * assistant is this conversation running under". Which of the three it
   * turns into is the server's answer, not a branch here.
   *
   * A conversation that does not exist yet holds the choice locally and
   * passes it to the create; anything else PATCHes. Optimistic and then
   * corrected, exactly like the memory mode above: a failed PATCH that left
   * the menu showing the new assistant would tell the user their next answer
   * comes from instructions the server never bound.
   */
  const handleAssistantProfileChange = (profileId: string | null) => {
    if (!sessionUserId) return;
    const targetId = accountConversationId(currentChatId);
    if (!targetId) {
      setPendingProfileId(profileId);
      pendingProfileIdRef.current = profileId;
      return;
    }
    const previous = assistantProfile;
    // Everything the response has to be checked against, captured now: which
    // conversation this PATCH is for, which identity issued it, which
    // seeding of that conversation's settings it was made against, and
    // whether a later profile change has since superseded it.
    const requestSeq = (assistantProfileRequestSeqRef.current += 1);
    const requestIdentityKey = identityNamespaceKey(
      identityNamespaceRef.current
    );
    const requestSettingsRevision = conversationSettingsRevisionRef.current;
    /**
     * Whether this response still describes the state the user is looking at.
     *
     * Without this the response applied unconditionally, so a profile change
     * made in one conversation and answered after the user had moved to
     * another wrote the first conversation's state onto the second -- and,
     * because the send barrier then treats the screen as the truth to
     * confirm, the second conversation's stored `selectedModels` was
     * overwritten with the first one's. That was silent: no error, and it
     * survived a reload.
     */
    const responseStillApplies = () =>
      requestSeq === assistantProfileRequestSeqRef.current &&
      requestIdentityKey === identityNamespaceKey(identityNamespaceRef.current) &&
      requestSettingsRevision === conversationSettingsRevisionRef.current &&
      accountConversationId(currentChatIdRef.current) === targetId;
    // Shown from the option list until the server answers, and with the
    // revision the list carries -- never a guess. `latestRevision` matches
    // because binding always pins the newest, so an optimistic row cannot
    // briefly claim to be superseded.
    const option = profileId
      ? assistantProfileOptions?.find((entry) => entry.id === profileId)
      : null;
    setAssistantProfile(
      option
        ? {
            profileId: option.id,
            name: option.name,
            icon: option.icon,
            revision: option.revision,
            latestRevision: option.revision,
            status: "current",
          }
        : null
    );
    void fetch(`/api/conversations/${targetId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ assistantProfileId: profileId }),
    })
      .then(async (response) => {
        if (!response.ok) {
          await discardResponseBody(response);
          // The revert is as conversation-scoped as the optimistic write it
          // undoes: putting this conversation's previous assistant onto
          // whatever the user is looking at now would be the same defect in
          // the failure direction.
          if (!responseStillApplies()) return;
          setAssistantProfile(previous);
          showToast(t("chat.assistantProfileFailed"), "error");
          return;
        }
        const data = (await response.json().catch(() => null)) as {
          assistantProfile?: ChatAssistantProfile | null;
          assistantProfileRemovedAt?: string | null;
        } | null;
        if (!responseStillApplies()) return;
        // The server's answer replaces the optimistic row: it is the only
        // party that knows which revision was current when it bound.
        //
        // Only the profile. This response's `selectedModels` is not an
        // adoption -- PATCH's binding branch
        // (app/api/conversations/[conversationId]/route.ts) writes the
        // profile version and nothing else, so the field is the conversation's
        // own stored selection echoed back. Re-applying it changed nothing
        // when it was right and clobbered another conversation's selection
        // when it was late. Model settings have exactly one client-side
        // mutation path (`mutateModelSettings`) and one server-side sync
        // (the per-conversation queue); a second writer here would be outside
        // both. Note that `resolveProfileBinding` does return the version's
        // `modelIds`, and the *create* route applies them -- whether PATCH
        // should too is a §14 product question, not something to smuggle in
        // through a response handler.
        setAssistantProfile(data?.assistantProfile ?? null);
        // The server clears the tombstone on any deliberate binding change, so
        // this reads back as null; taking it from the response rather than
        // assuming keeps the two from drifting.
        setAssistantProfileRemovedAt(data?.assistantProfileRemovedAt ?? null);
      })
      .catch(() => {
        if (!responseStillApplies()) return;
        setAssistantProfile(previous);
        showToast(t("chat.assistantProfileFailed"), "error");
      });
  };

  /** Creation from the picker returns to its conversation. Settings and guide launches start a fresh one. */
  const applyProfileHandoff = useEffectEvent((profileId: string, startNew: boolean) => {
    if (!startNew) {
      handleAssistantProfileChange(profileId);
      return;
    }
    if (currentChatIdRef.current) handleNewChat();
    setPendingProfileId(profileId);
    pendingProfileIdRef.current = profileId;
  });
  useEffect(() => {
    if (isGuestMode || !assistantProfileOptions || !isInitialConversationResolved) {
      return;
    }
    const request = consumePendingChatProfile();
    if (!request) return;
    const { profileId, entry } = request;
    // A profile that is not in this account's own list is not applied. The
    // server would refuse it anyway; refusing here keeps a doomed request off
    // the wire and keeps the optimistic row from flashing a profile that was
    // never theirs.
    if (!assistantProfileOptions.some((option) => option.id === profileId)) {
      return;
    }
    // Recorded here rather than on the create screen: what this measures is
    // whether the round trip finished, and the create screen cannot know that
    // -- it has already navigated away by the time this runs.
    trackProductEvent("assistant_profile_applied_to_chat", 0, {
        assistant_profile_entry: entry,
    });
    queueMicrotask(() => applyProfileHandoff(profileId, entry !== "chat"));
  }, [assistantProfileOptions, isGuestMode, isInitialConversationResolved]);

  // handleGlobalSubmit is redefined every render (not memoized); a ref
  // holding the latest closure lets the effect below call a fresh copy
  // (with the just-updated selectedModels) without needing
  // handleGlobalSubmit itself in the dependency array, which would fire the
  // effect on every render instead of only when selectedModels changes.
  const handleGlobalSubmitRef = useRef(handleGlobalSubmit);
  useLayoutEffect(() => {
    handleGlobalSubmitRef.current = handleGlobalSubmit;
  });
  // A failed Chat reply's Retry: the same question through the ordinary send
  // path, leaving the composer draft alone (see `overrideText`). A question
  // with files is restored instead, since an override send carries none.
  const retryChatPrompt = useCallback((prompt: {
    text: string;
    attachments: ChatAttachment[];
    targetChatId: string;
  }) => {
    if (mountedSurface !== "chat" || !identityKey ||
        identityKey !== identityNamespaceKey(identityNamespaceRef.current) ||
        prompt.targetChatId !== currentChatIdRef.current ||
        prompt.attachments.length > 0 || !prompt.text.trim()) return;
    void handleGlobalSubmitRef.current({ overrideText: prompt.text });
  }, [identityKey, mountedSurface]);
  /*
    The composer's send. Everything before the payload -- the image-intent and
    Review routing calls, creating the conversation, saving the question --
    used to run with nothing on screen, so a press looked ignored and was
    pressed again. The question is drawn first; a second press while it is up
    is the same question and is dropped here. The recursive re-entries inside
    `handleGlobalSubmit` go through its ref and never come back here.
  */
  const handleComposerSubmit = async (reasoningEffort?: GlobalSubmitOptions["reasoningEffort"]) => {
    if (reviewHandoffAccess.pending || reviewHandoffAccess.failed ||
        (isReviewHandoff && (!draftHydrated || draftConflict || draftSyncFailed))) {
      showToast(reviewContinuationHandoffCopy.draftFailed, "info");
      return;
    }
    if (isReviewHandoff && (attachments.length > 0 || researchPreview.selected)) {
      showToast(attachments.length > 0 ? reviewContinuationHandoffCopy.attachmentsUnsupported : reviewContinuationHandoffCopy.unsupported, "info");
      return;
    }
    if (researchPreview.selected && (!researchPreview.offered || attachments.length > 0 || !inputValue.trim() || inputValue.trim().length > 4000)) {
      showToast(t(attachments.length > 0 ? "chat.researchPreviewAttachments" : !inputValue.trim() || inputValue.trim().length > 4000 ? "chat.researchPreviewQuestionLimit" : "chat.researchPreviewUnavailable"), "info");
      return;
    }
    const active = sendEchoRef.current;
    if (active && active.ticket === conversationSelectionTicketRef.current) return;
    const text = inputValue.trim();
    const mine = (text || attachments.length > 0)
      ? {
          ticket: conversationSelectionTicketRef.current,
          echo: { text, attachmentCount: attachments.length },
        }
      : null;
    if (mine) {
      sendEchoRef.current = mine;
      setSendEcho(mine);
    }
    try {
      await handleGlobalSubmit(researchPreview.selected ? { researchMode: "preview", researchDurable: researchPreview.features?.durableRuns === true, imageIntentChecked: true } : reasoningEffort ? { reasoningEffort } : undefined);
    } finally {
      if (mine && sendEchoRef.current === mine) {
        sendEchoRef.current = null;
        setSendEcho(null);
      }
    }
  };
  const requestVoiceAnswer = (text: string): Promise<VoiceAnswerReceipt> => {
    if (voiceTurnRef.current || inputValue.trim() || attachments.length || pendingSubmission) {
      return Promise.reject(new Error("The composer is busy."));
    }
    return new Promise<VoiceAnswerReceipt>((resolve, reject) => {
      const timer = setTimeout(() => pending.reject(new Error("The voice answer timed out.")), 240_000);
      const pending = {
        promptId: null as string | null,
        sourceUserMessageId: null as string | null,
        resolve: (receipt: VoiceAnswerReceipt) => { clearTimeout(timer); if (voiceTurnRef.current === pending) voiceTurnRef.current = null; resolve(receipt); },
        reject: (error: Error) => { clearTimeout(timer); if (voiceTurnRef.current === pending) voiceTurnRef.current = null; reject(error); },
      };
      voiceTurnRef.current = pending;
      // Use the normal draft and Send pipeline: Auto routing, tools, credits,
      // durable messages, and existing conversation context all stay canonical.
      invalidateJourneyDraft(connectedDraftScope(mountedSurface, activeDraftKey), "draft_replaced");
      flushSync(() => setInputValue(text));
      void handleGlobalSubmitRef.current().then(() => {
        if (!pending.promptId) pending.reject(new Error("The voice request was not sent."));
      }).catch(pending.reject);
    });
  };
  const pendingDeepResearchSubmitRef = useRef<{
    depth: "quick" | "standard" | "deep";
    /**
     * The question to send once the model is selected. Absent for the
     * composer's own path, which sends whatever the draft holds by then --
     * present for the expansion, which carries a question the composer no
     * longer contains.
     */
    text?: string;
    /** Carried across the selection change, so the deferred send narrows too. */
    overrideModelIds?: readonly string[];
  } | null>(null);

  useEffect(() => {
    if (!pendingDeepResearchSubmitRef.current) return;
    if (!selectedModels.includes(DEEP_RESEARCH_MODEL_ID)) return;
    const { depth, text, overrideModelIds } =
      pendingDeepResearchSubmitRef.current;
    pendingDeepResearchSubmitRef.current = null;
    void handleGlobalSubmitRef.current({
      deepResearchDepth: depth,
      ...(text ? { overrideText: text } : {}),
      ...(overrideModelIds ? { overrideModelIds } : {}),
    });
  }, [selectedModels]);

  const dismissDeepResearchChip = () => {
    setIsDeepResearchPending(false);
    trackProductEvent("deep_research_cancelled", activeModelCount, {});
  };

  /**
   * The one way a deep research run is started from this page.
   *
   * Both entry points land here -- the composer's setup sheet and the
   * expansion offered under a finished answer -- so a run is prepared exactly
   * once: select the model if it is not selected, then send. The expansion is
   * not a second workflow and not a model-id swap; it is this, with the
   * question supplied instead of read from the draft.
   *
   * What the two do NOT share is who answers. `origin` carries that, rather
   * than the presence of `text`: the composer happening to omit the question
   * is not the reason its other models should answer, and reading it that way
   * would tie a billing decision to an argument that means something else.
   */
  const startDeepResearch = ({
    depth,
    text,
    origin,
  }: {
    depth: "quick" | "standard" | "deep";
    /** Omitted by the composer path, which sends the current draft. */
    text?: string;
    origin: "composer" | "expansion";
  }) => {
    /*
      The expansion sends to Deep Research alone. The user is looking at the
      ordinary answers and asked for a deeper pass on the same question, so
      re-running the other panels would bill them again for work already on
      screen -- and the card quoted Deep Research's price, not that plus every
      other selected model's.

      The composer's setup sheet passes nothing: there the question is new, and
      every selected model answering it is what a comparison is.
    */
    const overrideModelIds =
      origin === "expansion" ? [DEEP_RESEARCH_MODEL_ID] : undefined;
    setIsDeepResearchPending(true);
    trackProductEvent("deep_research_started", activeModelCount, {
      deep_research_depth: depth,
    });
    if (selectedModels.includes(DEEP_RESEARCH_MODEL_ID)) {
      void handleGlobalSubmitRef.current({
        deepResearchDepth: depth,
        ...(text ? { overrideText: text } : {}),
        ...(overrideModelIds ? { overrideModelIds } : {}),
      });
      return;
    }
    pendingDeepResearchSubmitRef.current = {
      depth,
      ...(text ? { text } : {}),
      ...(overrideModelIds ? { overrideModelIds } : {}),
    };
    if (selectedModels.length < maxSelectableModels) {
      toggleModel(DEEP_RESEARCH_MODEL_ID);
      return;
    }
    // At the cap, the run needs a slot that is already taken -- so the user
    // says which one, through the same dialog the picker opens.
    //
    // This used to drop `selectedModels[length - 1]` and carry on. That is a
    // write to `Conversation.selectedModels`, a column with no history table,
    // and it takes the dropped model's panel out of the conversation with the
    // answers already in it -- the panels are rendered straight from this
    // list. Guessing a victim was tolerable while Deep Research was only
    // reachable by opening the setup sheet on purpose; the expansion offered
    // under a finished answer made it one unconfirmed press.
    const deepResearchModel = getModel(DEEP_RESEARCH_MODEL_ID);
    if (!deepResearchModel) {
      pendingDeepResearchSubmitRef.current = null;
      setIsDeepResearchPending(false);
      return;
    }
    setDeepResearchSwapRequest(deepResearchModel);
  };

  /**
   * The cap dialog closed. A chosen replacement lands in `selectedModels` and
   * the effect above sends from there, so there is nothing to do here but let
   * it happen; a cancellation has to abandon the run, or the next selection
   * change would fire a send the user backed out of.
   */
  const handleDeepResearchSwapResolved = useCallback((swapped: boolean) => {
    setDeepResearchSwapRequest(null);
    if (swapped) return;
    pendingDeepResearchSubmitRef.current = null;
    setIsDeepResearchPending(false);
  }, []);

  // `startDeepResearch` closes over this render's selection and is rebuilt
  // every render; the offer's handler is memoised, so it reaches the current
  // one through a ref rather than by taking a dependency that would defeat the
  // memo. Same reason as `handleGlobalSubmitRef` directly above.
  const startDeepResearchRef = useRef(startDeepResearch);
  useEffect(() => {
    startDeepResearchRef.current = startDeepResearch;
  });

  const confirmDeepResearchSetup = (depth: "quick" | "standard" | "deep") => {
    if (!inputValue.trim()) return;
    setIsDeepResearchSetupOpen(false);
    startDeepResearch({ depth, origin: "composer" });
  };

  const handleModelFinderComplete = ({
      modelIds,
      promptExample,
    }: {
      modelIds: string[];
      promptExample?: string;
    }) => {
      if (mountedSurface === "chat" && modelIds.length !== 1) {
        showToast(t("chat.singleModelRequired"), "info");
        return;
      }
      conversationSelectionTicketRef.current = allocateConversationSelectionTicket();
      const nextModels = clampSelectedModels(
        modelIds.filter(isEnabledModelId)
      ).slice(0, maxSelectableModels);
      const applied = nextModels.length ? nextModels : selectedModels;

      // Land the recommended combination on a fresh chat instead of
      // swapping the models under an already-active conversation, which
      // would silently drop whatever models the user had mid-conversation.
      localComparisonResponsesRef.current.clear();
      latestLocalComparisonPromptRef.current = null;
      currentChatIdRef.current = null;
      setCurrentChatId(null);
      if (mountedSurface === "chat" && identityKey) {
        blankChatDefaultModeOverrideRef.current = {
          identityKey,
          selectionTicket: conversationSelectionTicketRef.current,
          mode: "manual",
        };
        setSelectionMode("manual");
      }
      setSelectedModels(applied);
      setDisabledPanels([]);
      setPersonalizedPrompt(promptExample || null);
      // Lands on a blank new chat, so only the pending-conversation draft is
      // cleared -- an existing conversation's draft is still waiting there.
      discardDraft(null);
      setPromptPayload(null);
      setFocusToken((current) => current + 1);
    };

  const handleRemoveModel = async (modelId: string) => {
    if (mountedSurface === "chat") return;
    setPendingRemoveModelId(modelId);
  };

  const executeRemoveModel = async (modelId: string) => {
    // A unified transcript must not inherit a model-scoped destructive action,
    // even if a stale confirmation or future caller reaches this handler.
    if (mountedSurface === "chat") return;
    const nextModels = selectedModels.filter((id) => id !== modelId);
    const nextDisabled = disabledPanels.filter((id) => id !== modelId);

    mutateModelSettings(currentChatId, nextModels, nextDisabled);

    if (currentChatId) {
      const historyTargetId = accountConversationId(currentChatId);
      if (!historyTargetId) return;
      try {
        await fetch(`/api/conversations/${historyTargetId}/messages?modelId=${modelId}`, {
          method: "DELETE"
        }).then(discardResponseBody);
      } catch (error) {
        console.error("Failed to delete model history:", error);
        dispatchAppToast(t("chat.modelHistoryDeleteFailed"), "error");
      }
    }
  };

  const togglePanelDisable = (modelId: string) => {
    // Read from the synchronously maintained ref rather than the state
    // closure so two toggles in one tick compose instead of the second
    // overwriting the first.
    const { models, disabled } = latestModelSettingsRef.current;
    const nextDisabled = disabled.includes(modelId)
      ? disabled.filter((id) => id !== modelId)
      : [...disabled, modelId];
    mutateModelSettings(currentChatId, models, nextDisabled);
  };
  
  const changePanelModel = (oldModelId: string, newModelId: string) => {
    // Read from the synchronously maintained ref, not the render closure, for
    // the same reason togglePanelDisable does: two changes in one tick (or a
    // change made before React has committed the previous one) must compose
    // instead of the second one re-saving the array the first one replaced.
    const { models, disabled } = latestModelSettingsRef.current;
    if (mountedSurface !== "chat" && newModelId !== oldModelId && models.includes(newModelId)) {
      return;
    }
    const nextModel = getModel(newModelId);
    if (!nextModel || !canUseModelWithPlan(currentAccessPlan, nextModel)) {
      if (nextModel && !isGuestMode) {
        setUpgradeModelPrompt(nextModel);
      } else {
        showToast(t("modelStatusReasons.loginRequired"), "info");
      }
      return;
    }
    if (mountedSurface === "chat") {
      mutateModelSettings(currentChatId, [newModelId], []);
      rememberBlankChatManualModelIntent();
      return;
    }
    const nextModels = clampSelectedModels(
      models.map((id) => (id === oldModelId ? newModelId : id))
    );
    let nextDisabled = [...disabled];

    if (nextDisabled.includes(oldModelId)) {
      nextDisabled = [...nextDisabled.filter((id) => id !== oldModelId), newModelId];
    }

    mutateModelSettings(currentChatId, nextModels, nextDisabled);
  };
  
    const blendedConversations = conversations; 
  
    const handleDownloadConversation = async (
        convId: string,
        // The sidebar passes the row title it already has; the file is named by
        // the server from the same row, so it is accepted and ignored here.
        _title?: string,
        options: { includeSource?: boolean; format?: "markdown" | "pdf" } = {}
    ) => {
        if (isGuestMode) return;
        // Fetched and saved from here rather than navigated to. Assigning
        // `location.href` handed the whole outcome to the browser, including
        // the failures: a refusal became a JSON error page the user was
        // navigated to, with the chat gone. See lib/browserDownload.ts.
        try {
            const response = await fetch(
                `/api/conversations/${convId}/export${options.includeSource ? "?include=source" : options.format === "markdown" ? "?format=md" : options.format === "pdf" ? "?format=pdf" : ""}`,
                {
                    cache: "no-store",
                    // The file is named with the date and words the list shows
                    // (lib/continuationTitleContext.ts).
                    headers: exportNamingHeaders(lang),
                }
            );
            if (!response.ok) {
                // Each refusal is its own next step: unlock the original, or
                // download without it. A generic failure would leave the
                // reader pressing the same item again.
                const code = await response
                    .json()
                    .then((body: { code?: unknown }) => body?.code)
                    .catch(() => undefined);
                if (options.format === "pdf" && (code === "EXPORT_TOO_LARGE" || code === "UNSUPPORTED_CHARACTERS")) {
                    // Both say what to do instead: the Markdown file has neither limit.
                    showToast(
                        code === "EXPORT_TOO_LARGE"
                            ? conversationToolsCopy[lang].pdfTooLarge
                            : conversationToolsCopy[lang].pdfUnsupportedCharacters,
                        "error"
                    );
                    return;
                }
                showToast(
                    t(
                        code === "EXPORT_SOURCE_LOCKED"
                            ? "sidebar.downloadSourceLocked"
                            : code === "EXPORT_SOURCE_DELETED"
                              ? "sidebar.downloadSourceDeleted"
                              : code === "EXPORT_TOO_LARGE"
                                ? "sidebar.downloadTooLarge"
                                : "sidebar.downloadFailed"
                    ),
                    "error"
                );
                return;
            }
            if (options.includeSource) {
                // Verified before it is saved: a partly received transcript
                // reads as a complete one.
                const saved = await saveVerifiedResponseAsFile(response, "conversation.txt");
                if (!saved.saved) {
                    showToast(t("sidebar.downloadVerifyFailed"), "error");
                }
                return;
            }
            const charactersReplaced =
                options.format === "pdf" && response.headers.get("X-Export-Characters-Replaced") === "1";
            await saveResponseAsFile(
                response,
                options.format === "markdown" ? "conversation.md" : options.format === "pdf" ? "conversation.pdf" : "conversation.txt"
            );
            // The file is made, but not exactly as written: said, not left to be found.
            if (charactersReplaced) showToast(conversationToolsCopy[lang].pdfCharactersReplaced, "info");
        } catch {
            showToast(t("sidebar.downloadFailed"), "error");
        }
    };

    const handleShareConversation = async (convId: string) => {
        if (isGuestMode) return;

        // Asked before the request, and answered by the same function the
        // route answers with (lib/continuationSharingPolicy.ts). The policy
        // requires both to call it for a reason this handler was the proof of:
        // the server has always refused a continuation with 409, and until now
        // this fell through to `shareFailed` -- "Failed to create share link",
        // a sentence that reads as a transient error for a refusal that is
        // permanent. The console for a single session carried three of them,
        // one per press.
        //
        // The surface is the only fact needed and the list already carries it
        // from the server (`app/api/conversations/route.ts`), so no request is
        // spent discovering that one will be refused.
        const shareRefusal = continuationShareRefusal({
            hasContinuationBridge: surfaceHasContinuationBridge(
                conversations.find((conversation) => conversation.id === convId)
                    ?.surface
            ),
        });
        if (shareRefusal) {
            showToast(t("sidebar.shareContinuationUnavailable"), "error");
            return;
        }

        try {
            const res = await fetch(`/api/conversations/${convId}/share`, {
                method: "POST",
            });
            const data = await res.json().catch(() => null);

            if (!res.ok) {
                // The server stays the authority. A row whose `surface` never
                // arrived -- a list rendered before the field existed, a
                // client that has not refetched -- reaches the route anyway,
                // and this is where its refusal gets its own sentence instead
                // of the generic one.
                showToast(
                    res.status === 423 ||
                        data?.code === "CONVERSATION_LOCKED"
                        ? t("sidebar.shareLocked")
                        : data?.code === CONTINUATION_SHARE_REFUSAL_CODE
                          ? t("sidebar.shareContinuationUnavailable")
                          : t("sidebar.shareFailed"),
                    "error"
                );
                return;
            }

            setConversations((prev) =>
                prev.map((conversation) =>
                    conversation.id === convId
                        ? {
                            ...conversation,
                            shareEnabled: true,
                            shareExpiresAt: data.expiresAt || null,
                        }
                        : conversation
                )
            );
            const sharedConversation = conversations.find(
              (conversation) => conversation.id === convId
            );
            const sharedModelCount = Math.max(
              1,
              (sharedConversation?.selectedModels || selectedModels).filter(
                (modelId) =>
                  !(sharedConversation?.disabledPanels || disabledPanels).includes(
                    modelId
                  )
              ).length
            );
            trackProductEvent("share_created", sharedModelCount, {
              conversation_mode: "account",
            });
            await navigator.clipboard.writeText(data.url);
            showToast(t("sidebar.shareCopied"), "success");
        } catch {
            showToast(t("sidebar.shareFailed"), "error");
        }
    };

    const handleRevokeShare = async (convId: string) => {
        if (isGuestMode) {
            return;
        }
        setPendingRevokeShareId(convId);
    };

    const executeRevokeShare = async (convId: string) => {
        const response = await fetch(
            `/api/conversations/${convId}/share`,
            { method: "DELETE" }
        );
        await discardResponseBody(response);
        if (!response.ok) {
            showToast(t("sidebar.shareRevokeFailed"), "error");
            return;
        }

        setConversations((prev) =>
            prev.map((conversation) =>
                conversation.id === convId
                    ? {
                        ...conversation,
                        shareEnabled: false,
                        shareExpiresAt: null,
                    }
                    : conversation
            )
        );
        showToast(t("sidebar.shareRevoked"), "success");
    };

    const executeCompareSummary = async (conversationId: string) => {
      setIsCompareSummaryLoading(true);
      setCompareSummarySource(null);
      const ownerIdentity = identityKey;
      const ownerTicket = conversationSelectionTicketRef.current;
      try {
        const response = await fetch(
          `/api/conversations/${conversationId}/compare-summary`,
          { method: "POST", cache: "no-store" }
        );
        if (!response.ok) {
          const payload = (await response.json().catch(() => null)) as
            | { code?: string }
            | null;
          const message =
            payload?.code === "COMPARISON_RESPONSES_REQUIRED"
              ? t("chat.aiReviewResponsesRequired")
              : payload?.code === "API_RATE_LIMITED"
                ? t("chat.compareRateLimited")
                : payload?.code === "QUICK_COMPARISON_REVIEWER_UNAVAILABLE"
                  ? t("chat.compareServiceUnavailable")
                  : payload?.code === "QUICK_COMPARISON_FAILED"
                    ? t("chat.compareGenerationFailed")
                    : t("chat.compareUnavailable");
          showToast(message, "error");
          return;
        }
        const summary = await response.json();
        if (identityNamespaceKey(identityNamespaceRef.current) !== ownerIdentity || conversationSelectionTicketRef.current !== ownerTicket) return;
        setCompareSummary(summary);
        setCompareSummarySource(summary.source ? { kind: "quick", conversationId,
          setup: { available: true, source: summary.source, promptMessageId: summary.promptMessageId }, review: summary, scope: reviewChatSourceScope } : null);
        setCachedCompareSummaryChatId(conversationId);
        maybeShowValueUpgradePrompt("comparison");
      } catch {
        showToast(t("chat.compareUnavailable"), "error");
      } finally {
        setIsCompareSummaryLoading(false);
      }
    };

    const guestCompareSummaryErrorMessage = (code?: string) =>
      code === "GUEST_QUICK_SUMMARY_LIMIT_REACHED"
        ? t("chat.guestQuickSummaryLimitReached")
        : code === "API_RATE_LIMITED"
          ? t("chat.compareRateLimited")
          : code === "QUICK_COMPARISON_REVIEWER_UNAVAILABLE"
            ? t("chat.compareServiceUnavailable")
            : code === "QUICK_COMPARISON_FAILED"
              ? t("chat.compareGenerationFailed")
              : t("chat.compareUnavailable");

    /**
     * The latest completed guest turn, read from the same local refs the
     * panels write as answers finish. Called only from event handlers -- never
     * during render -- and shared by both guest comparison actions so the
     * quick summary and the AI Review can never describe different answers.
     */
    const readGuestComparisonTurn = (): GuestReviewSource | null => {
      const promptId = latestLocalComparisonPromptRef.current;
      const question = promptId
        ? localComparisonQuestionsRef.current.get(promptId)
        : undefined;
      const responseMap = promptId
        ? localComparisonResponsesRef.current.get(promptId)
        : undefined;
      if (!promptId || !question || !responseMap || responseMap.size < 2) {
        return null;
      }
      return {
        question,
        language: lang,
        responses: Array.from(responseMap.entries()).map(
          ([modelId, content]) => ({
            messageId: `${promptId}:${modelId}`,
            modelId,
            content,
          })
        ),
      };
    };

    const executeGuestCompareSummary = async () => {
      const turn = readGuestComparisonTurn();
      if (!turn) {
        showToast(t("chat.aiReviewResponsesRequired"), "info");
        return;
      }
      const { question, responses } = turn;
      setIsCompareSummaryLoading(true);
      try {
        const sendRequest = (turnstileToken?: string) =>
          fetch("/api/chat/compare-summary", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            cache: "no-store",
            body: JSON.stringify({
              question,
              responses,
              language: lang,
              ...(turnstileToken ? { turnstileToken } : {}),
            }),
          });

        let response = await sendRequest();
        if (!response.ok) {
          const payload = (await response.json().catch(() => null)) as
            | { code?: string }
            | null;
          if (payload?.code === "TURNSTILE_REQUIRED") {
            // User-initiated, so this one may use the shared verification UI.
            const turnstileToken = await requestGuestVerificationToken(
              "guest_quick_summary"
            );
            response = await sendRequest(turnstileToken);
            if (!response.ok) {
              const retryPayload = (await response.json().catch(() => null)) as
                | { code?: string }
                | null;
              showToast(guestCompareSummaryErrorMessage(retryPayload?.code), "error");
              return;
            }
          } else {
            showToast(guestCompareSummaryErrorMessage(payload?.code), "error");
            return;
          }
        }
        setCompareSummary(await response.json());
        maybeShowGuestSaveReviewCard();
      } catch {
        showToast(t("chat.compareUnavailable"), "error");
      } finally {
        setIsCompareSummaryLoading(false);
      }
    };

    const handleCompareSummary = async () => {
      if (!currentChatId || isCompareSummaryLoading) return;
      if (isGuestMode) {
        await executeGuestCompareSummary();
        return;
      }
      await executeCompareSummary(currentChatId);
    };

    // The guest review's answers are captured at click time, from the same
    // turn the quick summary would use, and handed to the dialog as its
    // source. An account's dialog looks its own turn up by conversation id and
    // needs nothing here.
    const handleComparisonReview = () => {
      if (isGuestMode) {
        const turn = readGuestComparisonTurn();
        if (!turn) {
          showToast(t("chat.aiReviewResponsesRequired"), "info");
          return;
        }
        setGuestReviewSource(turn);
      }
      setShowComparisonReview(true);
    };

  const pendingRemoveModel = pendingRemoveModelId
    ? AVAILABLE_MODELS.find((model) => model.id === pendingRemoveModelId)
    : null;
  const pendingDeleteConversation = pendingDeleteId
    ? conversations.find((conversation) => conversation.id === pendingDeleteId)
    : null;
  const pendingRevokeConversation = pendingRevokeShareId
    ? conversations.find((conversation) => conversation.id === pendingRevokeShareId)
    : null;
  const ToastIcon =
    toast?.tone === "success"
      ? CheckCircle2
      : toast?.tone === "error"
        ? AlertCircle
        : Info;
  const trialCopy = guestTrialCopy[lang];
  const guestCompareSignInHref = `/auth/signin?callbackUrl=${encodeURIComponent(
    `${REVIEW_WORKSPACE_PATH}?lang=${encodeURIComponent(lang)}`
  )}`;
  const quickModelNames = new Map(
    (compareSummary?.responseMap || []).map((response) => [
      response.responseId,
      response.modelName,
    ])
  );

  // Spendable credits for the comparison actions, using the same allocation
  // rule as the composer's own pre-send guard. Guests (and a not-yet-loaded
  // usage response) report null, which the rail reads as "unknown" and does
  // not gate on.
  const comparisonAvailableCredits = accountUsage
    ? getChatCreditAllocation({
        requiredCredits: 0,
        monthlyPlanCreditsRemaining: accountUsage.balances.planRemainingCredits,
        dailyPlanCreditsRemaining:
          accountUsage.limits.creditsDay > 0
            ? Math.max(
                0,
                accountUsage.limits.creditsDay - accountUsage.usage.creditsDay
              )
            : null,
        purchasedCreditsRemaining:
          accountUsage.balances.purchasedRemainingCredits,
      }).totalCreditsAvailableNow
    : // Guests have a real balance too -- the day/month buckets
      // acquireChatAccess charges -- so the rail can state a shortfall for
      // them the same way it does for an account, instead of treating "guest"
      // as "unknown" and offering a run that would be refused.
      guestUsage?.creditsAvailable ?? null;

  // What this caller may do with the cross-review, decided from server facts
  // rather than from `isGuestMode` at the point of render.
  const aiReviewAccess: AiReviewAccess = !isGuestMode
    ? { kind: "account" }
    : guestUsage?.aiReviewTrial
      ? guestUsage.aiReviewTrial.remaining > 0
        ? {
            kind: "guestTrial",
            trialLimit: guestUsage.aiReviewTrial.limit,
            trialRemaining: guestUsage.aiReviewTrial.remaining,
          }
        : { kind: "guestTrialExhausted", trialLimit: guestUsage.aiReviewTrial.limit }
      : // The snapshot has not arrived yet. Fail closed -- but say so
        // accurately: "log in to unlock" would be a lie to a guest who is
        // about to be told they have a free run.
        { kind: "guestTrialPending" };

  // Local files yes, Google Drive no: Drive needs an OAuth grant an anonymous
  // session cannot hold, and one ephemeral file per message is the guest
  // allowance the server independently enforces.
  /*
    A finished voice transcript, written into the conversation it was recorded
    in (docs/policy/voice-input.md §8.4).

    Two things make this correct where a plain `setInputValue(text)` was not:

      * the explicit `scopeId`, so a transcription that finishes after the user
        opened another conversation lands in the one they spoke into rather
        than the one on screen — `ChatInput` is not remounted by a switch, so
        nothing else would have caught this; and
      * the functional update, so anything typed while the server was working
        is preserved and the transcript is appended once, after it.

    `appendVoiceTranscript` never replaces: the microphone must not be the one
    control in the composer that can destroy work with no undo.
  */
  const handleVoiceTranscript = useCallback(
    (transcript: string, scopeId: string | null) => {
      setInputValue(
        (current) => appendVoiceTranscript(current, transcript),
        scopeId
      );
    },
    [setInputValue]
  );

  const attachmentCapabilities: ChatAttachmentCapabilities = isGuestMode
    ? {
        canAttachLocalFiles: true,
        canConnectGoogleDrive: false,
        maxAttachmentsPerMessage: GUEST_MAX_ATTACHMENTS_PER_MESSAGE,
        maxAttachmentBytes: GUEST_MAX_ATTACHMENT_BYTES,
        attachmentPersistence: "ephemeral",
      }
    : {
        canAttachLocalFiles: true,
        canConnectGoogleDrive: true,
        maxAttachmentsPerMessage: CHAT_MAX_ATTACHMENTS_PER_MESSAGE,
        maxAttachmentBytes: CHAT_MAX_ATTACHMENT_BYTES,
        attachmentPersistence: "account",
      };

  const isQuickSummaryCached = Boolean(
    currentChatId && cachedCompareSummaryChatId === currentChatId
  );

  const deepResearchSetupModel = AVAILABLE_MODELS.find(
    (model) => model.id === DEEP_RESEARCH_MODEL_ID
  ) || null;
  /*
    One estimator for both surfaces that quote deep research.

    The setup sheet and the expansion card price the same action, so a
    different arithmetic in each would show two numbers for one run. It stays
    the byte-length approximation the sheet has always used rather than being
    "improved" here: changing what is quoted is a pricing-copy decision, and
    this change is not entitled to make it.
  */
  const deepResearchEstimatedInputTokens =
    estimateDeepResearchInputTokens(inputValue);

  /*
    Whether this viewer could run Deep Research at all -- read from exactly the
    facts the setup sheet reads, so the offer and the composer entry point
    cannot disagree about who has it. `unavailable` covers a catalogue with no
    such model, which is a deployment fact rather than anything about the user.
  */
  const deepResearchAvailability: DeepResearchAvailability =
    !deepResearchSetupModel
      ? "unavailable"
      : isGuestMode
        ? "sign_in_required"
        : !canUseModelWithPlan(currentAccessPlan, deepResearchSetupModel)
          ? "plan_locked"
          : "available";
  const deepResearchSuggestionCredits =
    deepResearchSetupModel && deepResearchSuggestionTurn
      ? getWeightedUsageCredits(
          deepResearchSetupModel,
          estimateDeepResearchInputTokens(deepResearchSuggestionTurn.text)
        )
      : null;
  /*
    Both dismissal and acceptance close the topic, so both write here. Keyed by
    conversation as well as topic: the same question asked again in a different
    chat is a different question, and the rule is only ever "at least in this
    conversation".
  */
  const resolveDeepResearchTopic = useCallback(
    (conversationId: string, text: string) => {
      const key = `${conversationId}::${deepResearchTopicKey(text)}`;
      setDeepResearchResolvedTopics((current) =>
        current.includes(key) ? current : [...current, key]
      );
    },
    []
  );
  const deepResearchResolvedTopicKeys = useMemo(
    () =>
      currentChatId
        ? deepResearchResolvedTopics
            .filter((entry) => entry.startsWith(`${currentChatId}::`))
            .map((entry) => entry.slice(currentChatId.length + 2))
        : [],
    [currentChatId, deepResearchResolvedTopics]
  );
  const deepResearchOfferedTopicEntries = useMemo(() => {
    if (!currentChatId) return [];
    const prefix = `${currentChatId}::`;
    return deepResearchOfferedTopics
      .filter((entry) => entry.startsWith(prefix))
      .map((entry) => {
        const rest = entry.slice(prefix.length);
        const separator = rest.lastIndexOf("::");
        return {
          topicKey: rest.slice(0, separator),
          promptId: rest.slice(separator + 2),
        };
      });
  }, [currentChatId, deepResearchOfferedTopics]);
  const handleDeepResearchSuggestionShown = useCallback(
    ({ topicKey, promptId }: { topicKey: string; promptId: string }) => {
      const conversationId = currentChatIdRef.current;
      if (!conversationId) return;
      const entry = `${conversationId}::${topicKey}::${promptId}`;
      setDeepResearchOfferedTopics((current) =>
        current.includes(entry) ? current : [...current, entry]
      );
      trackProductEvent("deep_research_suggestion_shown", activeModelCount, {});
    },
    [activeModelCount]
  );
  const handleDeepResearchSuggestionExpand = useCallback(
    (turn: { conversationId: string; text: string }) => {
      // The guard the contract asks for is here rather than in the card: a
      // disabled button is a rendering, and a second press that arrives
      // between the press and the re-render must still find the door shut.
      if (isDeepResearchExpanding || isDeepResearchPending) return;
      setIsDeepResearchExpanding(true);
      resolveDeepResearchTopic(turn.conversationId, turn.text);
      trackProductEvent("deep_research_suggestion_accepted", activeModelCount, {
        deep_research_depth: DEEP_RESEARCH_DEFAULT_DEPTH,
      });
      startDeepResearchRef.current({
        depth: DEEP_RESEARCH_DEFAULT_DEPTH,
        text: turn.text,
        origin: "expansion",
      });
    },
    [
      activeModelCount,
      isDeepResearchExpanding,
      isDeepResearchPending,
      resolveDeepResearchTopic,
    ]
  );
  const handleDeepResearchSuggestionDismiss = useCallback(
    (turn: { conversationId: string; text: string }) => {
      /*
        Declining is not a message. Nothing is written to the transcript, and
        nothing is sent: the card closes and this topic stops asking.
      */
      resolveDeepResearchTopic(turn.conversationId, turn.text);
      setDeepResearchSuggestionTurn(null);
      trackProductEvent("deep_research_suggestion_dismissed", activeModelCount, {});
    },
    [activeModelCount, resolveDeepResearchTopic]
  );
  // Plain, not memoised: it is a handful of string substitutions, and a
  // `useMemo` over a value derived from the catalogue is the shape the React
  // Compiler refuses to optimise around.
  const deepResearchSuggestionCopy = resolveDeepResearchSuggestionCopy({
    t,
    estimatedCredits: deepResearchSuggestionCredits,
  });

  /* ------------------------------------------------------------------- */
  /* The web-search offer                                                 */
  /* ------------------------------------------------------------------- */
  /*
    Whether a search could run for this question at all -- through
    `anySelectedModelCanSearch`, which reads `modelWebSearchIsDispatchable`,
    which is the same function the composer chip, the credit estimate,
    preflight and dispatch read. Never off `support`: a native tool whose
    worst-case cost cannot be bounded is not a search this product may promise,
    and promising it anyway is exactly the failure that helper exists to end.

    `blocked` is only ever reached from a refusal that actually happened. See
    `webSearchFailedTopics` for why it is not guessed in advance.
  */
  const webSearchFailedEntry = currentChatId && webSearchSuggestionTurn
    ? webSearchFailedTopics.find(
        (entry) =>
          entry.key ===
          `${currentChatId}::${webSearchTopicKey(webSearchSuggestionTurn.text)}`
      )
    : undefined;
  const webSearchAvailability: WebSearchAvailability =
    anySelectedModelCanSearch({
      selectedModelIds: selectedModels,
      disabledModelIds: effectiveDisabledPanels,
      searchBackendReadiness: webSearchBackendReadiness,
      resolveModel: getModel,
    })
      ? "available"
      : "unsupported";
  /*
    What a searching re-run would reserve, from the composer's own derivation
    rather than a second piece of arithmetic. Asked with the mode the re-run
    would carry ("always") rather than the conversation's -- the switch is off,
    which is the whole reason the card is there, and asking with "off" would
    quote zero.
  */
  const webSearchSuggestionSurcharge = deriveWebSearchComposerState({
    webSearchMode: "always",
    selectedModelIds: selectedModels.filter(
      (modelId) => !effectiveDisabledPanels.includes(modelId)
    ),
    backendReadiness: webSearchBackendReadiness,
    resolveModel: getModel,
  }).estimatedSurchargeCredits;
  const webSearchResolvedTopicKeys = useMemo(
    () =>
      currentChatId
        ? webSearchResolvedTopics
            .filter((entry) => entry.startsWith(`${currentChatId}::`))
            .map((entry) => entry.slice(currentChatId.length + 2))
        : [],
    [currentChatId, webSearchResolvedTopics]
  );
  const webSearchOfferedTopicEntries = useMemo(() => {
    if (!currentChatId) return [];
    const prefix = `${currentChatId}::`;
    return webSearchOfferedTopics
      .filter((entry) => entry.startsWith(prefix))
      .map((entry) => {
        const rest = entry.slice(prefix.length);
        const separator = rest.lastIndexOf("::");
        return {
          topicKey: rest.slice(0, separator),
          promptId: rest.slice(separator + 2),
        };
      });
  }, [currentChatId, webSearchOfferedTopics]);
  const handleWebSearchSuggestionShown = useCallback(
    ({
      topicKey,
      promptId,
      state,
      reason,
    }: {
      topicKey: string;
      promptId: string;
      state: WebSearchSuggestionState;
      reason: WebSearchTopicSignal | null;
    }) => {
      const conversationId = currentChatIdRef.current;
      if (!conversationId) return;
      const entry = `${conversationId}::${topicKey}::${promptId}`;
      setWebSearchOfferedTopics((current) =>
        current.includes(entry) ? current : [...current, entry]
      );
      trackProductEvent("web_search_suggestion_impression", activeModelCount, {
        web_search_suggestion_state: state,
        ...(reason ? { web_search_suggestion_reason: reason } : {}),
      });
    },
    [activeModelCount]
  );
  /**
   * The offer was taken: re-run this question with web search on.
   *
   * It runs `handleGlobalSubmit` -- the send path every other question runs --
   * with two options rather than a workflow of its own, for the same reason
   * the Deep Research expansion does: preflight, admission, context and
   * persistence are hard to get right once and impossible to keep right twice.
   * The composer is untouched, so a draft the user is part way through typing
   * stays theirs, and the conversation's own switch stays where they left it.
   */
  const handleWebSearchSuggestionConfirm = useCallback(
    async (turn: {
      conversationId: string;
      text: string;
      state: WebSearchSuggestionState;
      reason: WebSearchTopicSignal | null;
    }) => {
      // The guard the contract asks for is here rather than in the card: a
      // disabled button is a rendering, and a second press that arrives
      // between the press and the re-render must still find the door shut.
      if (isWebSearchRetryingRef.current) return;
      isWebSearchRetryingRef.current = true;
      setIsWebSearchRetrying(true);
      webSearchRetryPromptIdRef.current = null;
      webSearchRetryOutcomeRef.current = null;
      // A retry starts from no failure: the previous one is what is being
      // retried, and leaving it in place would keep the error state on screen
      // over a run that is going fine.
      clearWebSearchFailure(turn.conversationId, turn.text);
      trackProductEvent("web_search_suggestion_accept", activeModelCount, {
        web_search_suggestion_state: turn.state,
        ...(turn.reason ? { web_search_suggestion_reason: turn.reason } : {}),
      });
      try {
        await handleGlobalSubmitRef.current({
          overrideText: turn.text,
          webSearchOverride: "always",
        });
      } finally {
        isWebSearchRetryingRef.current = false;
        setIsWebSearchRetrying(false);
      }
      /*
        The send never reached a payload -- refused by the preflight, by
        credits, or by the model-settings barrier, each of which has already
        told the user why. The offer still has to stop claiming a run is
        happening, so the question goes back on screen as retryable rather than
        disappearing into a toast.
      */
      if (!webSearchRetryPromptIdRef.current) {
        markWebSearchFailure(turn.conversationId, turn.text, "error");
        trackProductEvent("web_search_retry_error", activeModelCount, {
          web_search_suggestion_state: "error",
        });
      }
    },
    [activeModelCount, clearWebSearchFailure, markWebSearchFailure]
  );
  /*
    The card's strings, per state.

    A function rather than one resolved object, because the state is decided in
    the shell (it needs the panel status map) while `t` lives here. Passing the
    resolver keeps every string in `locales/*.ts` and keeps the shells from
    growing a dictionary lookup of their own -- and it is the same shape the
    Deep Research card's copy takes, one argument later.

    Plain, not memoised: a handful of dictionary reads, and a `useMemo` over a
    value derived from the language context is the shape the React Compiler
    refuses to optimise around.
  */
  const webSearchSuggestionCopyFor = (state: WebSearchSuggestionState) =>
    resolveWebSearchSuggestionCopy({
      t,
      state,
      surchargeCredits: webSearchSuggestionSurcharge,
    });
  const handleWebSearchSuggestionDismiss = useCallback(
    (turn: {
      conversationId: string;
      text: string;
      state: WebSearchSuggestionState;
      reason: WebSearchTopicSignal | null;
    }) => {
      /*
        Declining is not a message. Nothing is written to the transcript,
        nothing is sent, and -- the part that matters most here -- the
        conversation's web-search switch is not touched. The card asked about
        one question and got an answer about one question.

        The failure entry is cleared as well as the topic resolved, because the
        error state is checked *before* the resolved rule (otherwise a failed
        run could never be put away) and would otherwise keep the card on
        screen after the user had closed it.
      */
      clearWebSearchFailure(turn.conversationId, turn.text);
      resolveWebSearchTopic(turn.conversationId, turn.text);
      setWebSearchSuggestionTurn(null);
      trackProductEvent("web_search_suggestion_dismiss", activeModelCount, {
        web_search_suggestion_state: turn.state,
        ...(turn.reason ? { web_search_suggestion_reason: turn.reason } : {}),
      });
    },
    [activeModelCount, clearWebSearchFailure, resolveWebSearchTopic]
  );

  const activeImageConversation = conversations.find(
    (conversation) =>
      conversation.id === currentChatId && conversation.kind === "image"
  );
  const isImageWorkspaceActive =
    !isGuestMode && Boolean(activeImageConversation);
  // Visible for everyone the flag is on for; locked (never hidden, never
  // dead-ended) for viewers who cannot use it yet (policy §13).
  const imageEntitled =
    !isGuestMode && planAllowsImageGeneration(accountUsage?.plan ?? "Free");
  const canOfferNewImage = imageGenerationEnabled && imageEntitled;
  const imageLock: "sign_in" | "upgrade" | null = !imageGenerationEnabled
    ? null
    : isGuestMode
      ? "sign_in"
      : imageEntitled
        ? null
        : "upgrade";
  const handleLockedImageClick = (lock: "sign_in" | "upgrade") => {
    if (lock === "sign_in") {
      setShowGuestSignInPrompt(true);
      return;
    }
    // Same destination the locked model rows use.
    router.push("/pricing");
  };
  /*
    The starter catalogue, resolved for this viewer
    (docs/ui-contracts/chat-starter-catalog.md).

    Resolved here rather than in the welcome screen because this component is
    where the three inputs already live: the deployment's flags and this
    request's capabilities arrived as props from the server shell, and the plan
    arrives from `useUserUsage`. The screen owns layout and nothing else.

    `chatStarterEnabled === false` produces an empty list, and an empty list
    renders nothing at all -- no heading, no frame, no row height. That is the
    whole of the flag-off state, and it is deliberately not a disabled teaser.
  */
  const starterCards = useMemo(() => {
    if (!chatStarterEnabled) return [];
    return selectVisibleStarterCards({
      signedIn: !isGuestMode,
      // `null` is not "Free": a signed-in account whose usage has not loaded
      // yet has an unresolved plan, and a plan-gated card stays hidden for
      // that frame rather than being shown as locked and then unlocking.
      plan: isGuestMode ? null : accountUsage?.plan ?? null,
      enabledFlags: new Set(chatStarterEnabledFlagKeys),
      knownFlags: new Set(chatStarterKnownFlagKeys),
      modelCapabilities: new Set(chatStarterCapabilities),
      // Chat is one model; cards that promise several answers side by side
      // are Review's (docs/ui-contracts/chat-starter-catalog.md section 7).
      // Only Chat draws from its pool in a per-session order: Review's chrome
      // names fixed cards and keeps registry order.
    }, chatStarterCatalogFor(mountedSurface === "chat" ? "chat" : "review"),
    CHAT_STARTER_MAX_VISIBLE, mountedSurface === "chat" ? chatStarterOrderSeed : null);
  }, [
    mountedSurface,
    chatStarterOrderSeed,
    accountUsage?.plan,
    chatStarterCapabilities,
    chatStarterEnabled,
    chatStarterEnabledFlagKeys,
    chatStarterKnownFlagKeys,
    isGuestMode,
  ]);

  /**
   * What the last starter seed wrote: the draft text and the toggles.
   *
   * Read by the seed handler below to tell "the box still holds a seed nobody
   * edited" from "the box holds something this person wrote". Picking a second
   * card replaces the first one's sentence; it never replaces typed work.
   *
   * Remembered rather than recognised against the catalogue's sentences in the
   * active locale: that set lost the sentence already in the box whenever the
   * language changed, and the next card could then neither replace it nor put
   * back the search it had armed (cross review round 2, 2026-09-15).
   *
   * Kept per draft scope, the key the draft store files this conversation's
   * draft under: one record for the whole page let conversation A trust a
   * record conversation B wrote, and put A's search back to B's value (cross
   * review v2 round 0).
   *
   * A ref rather than state: nothing renders from it, and it must not make the
   * seed handler a new function on every draft or toggle change.
   * `applyStarterSeed` only trusts a scope's record while that scope's live
   * draft and mode still match what it recorded writing, so a stale record
   * fails toward leaving the composer alone.
   */
  const starterSeedMemoriesRef = useRef<StarterSeedMemories>(
    EMPTY_STARTER_SEED_MEMORIES
  );

  /*
    A click seeds and stops.

    The rule is the Prompt Refiner's (docs/ui-contracts/prompt-refiner-suggestion.md
    section 1): a surface that fills the box offers a starting point, and a
    surface that sends spends a credit on a sentence the user has not read yet.
    So this writes a draft, arms the composer controls the card declares, moves
    focus, and does nothing else -- no request, no reservation, no conversation
    row.

    The seed travels through `setInputValue`, which is the existing draft store
    (lib/conversationDraftStore.ts). There is no second draft path.
  */
  const handleStarterSeed = (entry: ChatStarterEntry) => {
    const seedText = t(entry.seed.promptSeedKey);
    // Text and toggles are decided together (lib/chatStarterSeed.ts). They used
    // to be decided apart, and the half that did not think about ownership
    // armed web search on somebody's own sentence and never disarmed it --
    // found in staging, at 9 credits a send instead of 1.
    //
    // Which product the seed lands in is decided AFTER this, never before. The
    // image card branched first and so skipped the ownership test altogether:
    // it took over a composer holding typed work, and it never put back the
    // search a previous card had armed. That is the staging defect again, on
    // the one path the staging fix did not cover.
    // Only Review hands an image seed on, and only to its own composer's
    // image mode. Chat never opens the image workspace from a card: its image
    // card is an ordinary seed the send answers with an image in place.
    const handsToStudio =
      entry.seed.productKey === "studio" && mountedSurface === "workspace";
    const application = applyStarterSeed({
      scope: activeDraftKey,
      draft: inputValue,
      // What the chat composer is left holding: an image card hands its
      // sentence to the image workspace and empties the chat box (below).
      seedText: handsToStudio ? "" : seedText,
      wantsWebSearch: Boolean(entry.seed.webSearch),
      currentWebSearchMode: webSearchMode,
      memories: starterSeedMemoriesRef.current,
    });
    if (!application.applies) {
      // The box holds the person's writing, so nothing of the seed lands. The
      // focus move stays: the click returns them to what they were typing
      // rather than reading as a control that did nothing.
      setFocusToken((value) => value + 1);
      return;
    }
    starterSeedMemoriesRef.current = application.memories;
    setWebSearchMode(application.webSearchMode);
    // Study mode is armed on the same terms as the search toggle: a card puts
    // it on, and the next card takes it off again only if a card put it on.
    if (entry.seed.studyMode) {
      starterStudyArmedRef.current = true;
      handleStudyModeChange(true);
    } else if (starterStudyArmedRef.current) {
      starterStudyArmedRef.current = false;
      if (studyModeRef.current) handleStudyModeChange(false);
    }
    if (handsToStudio) {
      // A Review image card asks this same composer for images; the person
      // still presses send. The seed replaces a previous card's sentence as a
      // unit, together with the toggle withdrawn just above.
      invalidateJourneyDraft(connectedDraftScope(mountedSurface, activeDraftKey), "draft_replaced");
      handleStartImageDraft(seedText, entry.seed.suggestedModelIds?.[0]);
      return;
    }
    invalidateJourneyDraft(connectedDraftScope(mountedSurface, activeDraftKey), "draft_replaced");
    setInputValue(seedText);
    setFocusToken((value) => value + 1);
  };

  /*
    A locked card routes to the requirement it named, and never seeds.

    Same two destinations the locked image entry points use, for the same
    reason: the requirement was stated on the card, so the click is the user
    acting on a fact they already had rather than discovering one.
  */
  const handleStarterLocked = (reason: StarterLockReason, entry: ChatStarterEntry) => {
    if (reason === "sign_in_required") {
      // The prompt names the card's outcome and the requirement, so the person
      // sees why this click led to sign-in rather than a generic pitch.
      setGuestSignInStarterLabelKey(entry.labelKey);
      setShowGuestSignInPrompt(true);
      return;
    }
    router.push("/pricing");
  };

  // Which "who answers" rows can draw, read from the active image catalogue
  // (Admin model catalogue). Empty where this deployment or conversation
  // cannot answer with an image, so no row promises one.
  const reviewImageProviderIds = useMemo(
    () => imageGenerationEnabled && inConversationImagesAllowed
      ? reviewImageProviders(imageCatalog.models) : [],
    [imageCatalog.models, imageGenerationEnabled, inConversationImagesAllowed]
  );

  // The picked image models as the composer shows them; none where this
  // viewer or conversation cannot answer with an image.
  const composerImageModels = canOfferNewImage && inConversationImagesAllowed
    ? composerImageModelIds.flatMap(id => {
        const model = imageCatalog.getModel(id);
        return model && !model.disabledReason ? [{ id, name: model.name, owner: imageModelOwner(model) as string }] : [];
      })
    : [];
  const composerImageMode: ComposerImageMode | null = (composerImageModels.length > 0 || (composerImageAuto && mountedSurface === "chat" && inConversationImagesAllowed)) &&
    (mountedSurface === "chat" || reviewWorkspace.mode === "professional")
    ? {
        modelIds: composerImageModels.map(model => model.id),
        labels: composerImageAuto ? [t("chat.imageGenerationTitle") + " · " + autoRoutingCopy[lang].label] : composerImageModels.map(model => model.name),
        auto: composerImageAuto,
        onExit: () => { setComposerImageModelIds([]); setFocusToken(value => value + 1); },
      }
    : null;
  const selectConversationMode = async (enabled: boolean) => {
    const changed = await handleSelectionModeChange(enabled);
    if (changed) setComposerImageModelIds([]);
    return changed;
  };
  // Picking a conversation model in the chat tab leaves the image models.
  const toggleConversationModel = (...args: Parameters<typeof toggleModel>) => {
    setComposerImageModelIds([]);
    return toggleModel(...args);
  };
  const swapConversationModel = (...args: Parameters<typeof swapSelectedModel>) => {
    setComposerImageModelIds([]);
    return swapSelectedModel(...args);
  };

  // Keep the server's starter order for the rest of this browser session: a
  // session cookie (no Max-Age), written only when it differs.
  useEffect(() => {
    if (!chatStarterEnabled || chatStarterOrderSeed === null) return;
    const current = `${STARTER_ORDER_COOKIE}=${chatStarterOrderSeed}`;
    if (document.cookie.split("; ").includes(current)) return;
    document.cookie = `${current}; path=/; samesite=lax` +
      (window.location.protocol === "https:" ? "; secure" : "");
  }, [chatStarterEnabled, chatStarterOrderSeed]);

  const starterGalleryElement =
    starterCards.length > 0 ? (
      <ChatStarterGallery
        cards={mountedSurface === "workspace" && reviewWorkspace.appearance === "studio"
          ? starterCards.filter(card => !["document-questions", "compare-image-models", "sourced-answer", "debug-stack-trace", "spreadsheet-from-answer"].includes(card.entry.id)) : starterCards}
        onSeed={handleStarterSeed}
        onLocked={handleStarterLocked}
      />
    ) : null;

  const resolveReviewImageModels = async (text: string) => {
    const seed = reviewImageSeedRouteRef.current;
    reviewImageSeedRouteRef.current = null;
    if (seed?.text === text) return seed;
    const providers = reviewWorkspace.providersConfigured ? reviewWorkspace.providers :
      [...new Set(selectedModels.flatMap(id => { const model = getModel(id); return model ? [model.provider] : []; }))];
    const owner = identityKey;
    const epoch = submitIdentityFenceRef.current.epoch;
    const ticket = conversationSelectionTicketRef.current;
    const decision = await askReviewRoute({ text, providers, hasImages: false, requestedKind: "image" });
    if (!owner || owner !== identityNamespaceKey(identityNamespaceRef.current) ||
      epoch !== submitIdentityFenceRef.current.epoch || ticket !== conversationSelectionTicketRef.current ||
      reviewWorkspaceRef.current.mode !== "easy") return null;
    if (!decision || decision.kind !== "image") return null;
    const modelIds = decision.choices.flatMap(choice => choice.modelId ? [choice.modelId] : []);
    if (modelIds.length > imageGroupMaxModelsProp) return null;
    reviewWorkspace.setUnsupportedProviders(decision.choices.filter(choice => !choice.modelId).map(choice => choice.provider));
    return { modelIds, preset: decision.preset };
  };

  const imageWorkspaceElement = !isImageWorkspaceActive && reviewWorkspace.imageRequest ? (
    <div><ReviewUnsupportedProviders providers={reviewWorkspace.unsupportedProviders} />
      <button type="button" className="m-4 rounded-xl border px-4 py-3 text-sm" onClick={() => reviewWorkspace.setImageRequest(false)}>{reviewWorkspaceCopy[lang].edit}</button></div>
  ) : isImageWorkspaceActive ? (
    <><ReviewUnsupportedProviders providers={reviewWorkspace.unsupportedProviders} /><ImageGenerationWorkspace
      // Remount on switch: the workspace's local timeline, draft prompt and
      // poll loop all belong to exactly one conversation.
      // Seed ids are deliberately NOT part of this: re-picking a model from
      // the catalogue mid-draft used to remount and discard the typed prompt.
      key={imageWorkspaceKey}
      conversationId={currentChatId}
      onConversationCreated={handleImageConversationCreated}
      modelSelectionLocked={mountedSurface === "workspace" && reviewWorkspace.mode === "easy"}
      onResolveModels={mountedSurface === "workspace" && reviewWorkspace.mode === "easy" ? resolveReviewImageModels : undefined}
      layout={(mountedSurface === "workspace" ? reviewWorkspace.appearance : chatWorkspace.appearance) === "studio" ? "studio" : "classic"}
      flagEnabled={imageGenerationEnabled}
      maxModels={imageGroupMaxModelsProp}
      planAllowsImageGeneration={
        !isGuestMode && planAllowsImageGeneration(accountUsage?.plan ?? "Free")
      }
      autoGeneratePreference={imageHandoffAutoGenerate}
      onAutoGeneratePreferenceChange={handleImageAutoGeneratePreferenceChange}
    /></>
  ) : null;

  /*
    Whether the open conversation continues an imported one.

    From the row the server sent -- `conversationSurface()` derives it from the
    continuation bridge -- and never from the transcript itself, which is null
    until its own read resolves and forever for a conversation with no bridge.
    A hand-typed `/continuations/[an ordinary id]` therefore still gets the
    ordinary welcome screen, and this screen does not spend a request asking
    for an imported half that does not exist.
  */
  const hasConversationPrelude =
    blendedConversations.find(
      (conversation) => conversation.id === shellConversationId
    )?.surface === "continuation";

  /*
    The imported half, as timeline messages.

    Read here rather than by a component of its own because every panel needs
    the same answer and there is one conversation open: asking once and handing
    the result down is the difference between one request and one per selected
    model. `null` for anything that is not a continuation, which is what stops
    the hook from firing at all.
  */
  /*
    A search hit's target message (lib/continuationFocusHandoff.ts), applied
    only while the conversation it names is the one on screen. Cleared as soon
    as a different conversation is shown, so returning to this one later opens
    it at its end rather than at an old hit.
  */
  const pendingContinuationFocus = useSyncExternalStore(
    subscribeContinuationFocus,
    continuationFocusSnapshot,
    serverContinuationFocusSnapshot
  );
  useEffect(() => {
    noteContinuationFocusConversation(shellConversationId ?? null);
  }, [shellConversationId]);
  const continuationFocusRequest = useMemo(
    () =>
      pendingContinuationFocus &&
      hasConversationPrelude &&
      pendingContinuationFocus.conversationId === shellConversationId
        ? {
            externalMessageId: pendingContinuationFocus.externalMessageId,
            nonce: pendingContinuationFocus.nonce,
          }
        : null,
    [hasConversationPrelude, pendingContinuationFocus, shellConversationId]
  );
  const settleSearchHitFocus = useCallback(
    (outcome: { reason: string }) => {
      if (outcome.reason === "found") return;
      // Nothing to scroll to, so the request is spent now. A found one is
      // spent when the list has actually moved to it (below).
      clearContinuationFocus();
      // Said, never silently swallowed: the reader clicked a result and is
      // owed a reason when the conversation opens somewhere else.
      showToast(t("continuation.searchHitUnavailable"), "info");
    },
    [showToast, t]
  );
  // Consumed once applied, so the next time this conversation opens -- from
  // the list, after a new chat, in a remounted panel -- it opens at its end
  // rather than jumping back to an old hit.
  const consumeAppliedSearchHitFocus = useCallback((nonce: number) => {
    if (continuationFocusSnapshot()?.nonce === nonce) clearContinuationFocus();
  }, []);
  const continuationSource = useContinuationSource(
    hasConversationPrelude ? shellConversationId : null,
    continuationFocusRequest,
    settleSearchHitFocus
  );
  const importedMessages = useMemo(
    () =>
      continuationSource.timeline?.source.status === "available"
        ? continuationTimelineMessages(
            continuationSource.timeline.source.messages,
            continuationSource.timeline.provider
          )
        : [],
    [continuationSource.timeline]
  );
  /*
    "Compare in Review" (owner decision 2026-10-25). Only a Chat continuation
    offers it, and only while its original is readable: the server forks the
    same snapshot into a new Review conversation and this one stays Chat.
  */
  /*
    The press's own selection ticket. Every departure -- another row, a new
    chat -- allocates a new ticket before it navigates, and a product switch
    is marked below, so an answer that lands mid-departure is not this
    screen's to act on. The conversation id alone stays the same while a new
    chat or a product switch is leaving.
  */
  const reviewForkTicketRef = useRef<number | null>(null);
  // The product switch's own admission, read when the fork's answer lands:
  // leaving for Review preserves the drafts the same way the switcher does.
  const reviewForkAdmissionRef = useRef<() => boolean>(() => false);
  const {
    start: startReviewFork,
    status: reviewForkStatus,
    errorMessage: reviewForkError,
  } = useContinuationLauncher(
    { reviewFromConversationId: shellConversationId ?? "" },
    {
      isOwnerCurrent: () =>
        reviewForkTicketRef.current === conversationSelectionTicketRef.current &&
        currentChatIdRef.current === shellConversationId,
      beforeNavigate: () => reviewForkAdmissionRef.current(),
    }
  );
  // Same blocking states as the product switcher (unknown writes, sends,
  // draft conflicts or failed draft sync); computed here because the switch's
  // own value is defined further down.
  const compareBlocked =
    Boolean(pendingSubmission) || selectionModePending || draftConflict || draftSyncFailed;
  const compareInReview = useMemo(
    () =>
      routeSurface === "continuation" && mountedSurface === "chat" && !isGuestMode &&
      shellConversationId && continuationSource.timeline?.source.status === "available"
        ? {
            onPress: () => {
              reviewForkTicketRef.current = conversationSelectionTicketRef.current;
              void startReviewFork();
            },
            pending: reviewForkStatus === "creating" || compareBlocked,
            error: reviewForkError,
          }
        : undefined,
    [
      continuationSource.timeline,
      isGuestMode,
      mountedSurface,
      compareBlocked,
      reviewForkError,
      reviewForkStatus,
      startReviewFork,
      routeSurface,
      shellConversationId,
    ]
  );
  const importedTranscript = useMemo(
    () =>
      continuationSource.timeline
        ? {
            compareInReview,
            contextCard: mountedSurface === "chat" && identityKey && shellConversationId && continuationSource.timeline.source.status === "available" ?
              <ContinuationPassageCard key={identityKey + ":" + shellConversationId} source={continuationSource}
                chosen={pickedSource?.owner === identityKey && pickedSource.chat === shellConversationId ? pickedSource.parts : []}
                onChoose={parts => { const next = {owner:identityKey,chat:shellConversationId,parts}; pickedRef.current = next; setPickedSource(next); }} /> : null,
            status: continuationSource.timeline.source.status,
            provider: continuationSource.timeline.provider,
            importedAt: continuationSource.timeline.importedAt,
            olderCount: continuationSource.olderCount,
            onLoadOlder: continuationSource.loadMore,
            loadingOlder: continuationSource.loadingMore,
            newerCount: continuationSource.newerCount,
            onLoadNewer: continuationSource.loadNewer,
            loadingNewer: continuationSource.loadingNewer,
            // Only while the request that produced the outcome is still live:
            // a settled outcome from an earlier visit must not move a panel
            // that mounts later.
            focusRequest:
              continuationSource.focusOutcome?.messageId &&
              continuationFocusRequest?.nonce === continuationSource.focusOutcome.nonce
                ? {
                    messageId: continuationSource.focusOutcome.messageId,
                    nonce: continuationSource.focusOutcome.nonce,
                  }
                : null,
            onFocusApplied: consumeAppliedSearchHitFocus,
          }
        : undefined,
    [
      continuationSource, mountedSurface, identityKey, shellConversationId, pickedSource,
      continuationFocusRequest,
      consumeAppliedSearchHitFocus,
      compareInReview,
    ]
  );

  const reviewChatSourceScope = JSON.stringify([identityKey, currentChatId, promptPayload?.id, reviewResultRevision]);
  const productSwitchHasUnknownWrite =
    selectionModeUnknown?.identityKey === identityKey &&
    selectionModeUnknown.conversationId === currentChatId;
  const [voiceHistoryRevision, setVoiceHistoryRevision] = useState(0);
  const voiceConversationControl = voiceConversationEnabled && mountedSurface === "chat" && !isGuestMode ? (
    <VoiceConversationControl
      conversationId={currentChatId}
      scopeKey={identityKey ?? "unresolved"}
      maxSeconds={voiceConversationMaxSeconds}
      disabled={!isInitialConversationResolved || Boolean(pendingSubmission) || Boolean(inputValue.trim()) || attachments.length > 0}
      selectionLabel={selectionMode === "auto" ? "Smart Adaptive" : getModel(selectedModels[0])?.name ?? "Tomverse"}
      searchEnabled={isWebSearchEnabled(webSearchMode)}
      onRequest={requestVoiceAnswer}
      onSessionEnded={() => setVoiceHistoryRevision(value => value + 1)}
    />
  ) : undefined;
  const productSwitchDisabled =
    Boolean(pendingSubmission) ||
    selectionModePending ||
    Boolean(productSwitchHasUnknownWrite) ||
    draftConflict ||
    draftSyncFailed ||
    (isReviewHandoff && !draftHydrated) || reviewHandoffAccess.pending;
  const reviewAnswerTicketRef = useRef<number | null>(null);
  const reviewAnswerHandoff = useReviewContinuationHandoff({
    identityKey,
    conversationId: routeSurface === "continuation" && mountedSurface === "chat" ? shellConversationId : null,
    isOwnerCurrent: () => reviewAnswerTicketRef.current === conversationSelectionTicketRef.current &&
      currentChatIdRef.current === shellConversationId,
    beforeNavigate: () => !productSwitchDisabled && preserveDraftsForProductSwitch(),
  });
  const compareContinuationAnswer = routeSurface === "continuation" && mountedSurface === "chat" && !isGuestMode
    ? (assistantMessageId: string) => {
        if (productSwitchDisabled) { showToast(t("chat.compareInReviewBlocked"), "info"); return; }
        reviewAnswerTicketRef.current = conversationSelectionTicketRef.current;
        void reviewAnswerHandoff.start(assistantMessageId);
      }
    : undefined;
  const handleProductSwitch = () => {
    const admitted = !productSwitchDisabled && preserveDraftsForProductSwitch();
    // Leaving for the other product: a Compare-in-Review answer still in
    // flight is no longer this screen's to navigate.
    if (admitted) { reviewForkTicketRef.current = null; reviewAnswerTicketRef.current = null; }
    return admitted;
  };
  /*
    "Compare in Review" on a Chat answer (lib/chatReviewHandoff.ts): leave
    through the product switch's own admission -- drafts preserved, blocked
    while a send, mode write or draft conflict is open -- to a new Review
    draft. Nothing here writes to this conversation or sends anything.
  */
  const handleCompareChatInReview = (seed: string, options?: { reattachFile: boolean }) => {
    if (!handleProductSwitch()) {
      showToast(t("chat.compareInReviewBlocked"), "info");
      return;
    }
    // Only "this question had one document" travels, as a token this tab and this
    // account can redeem once (lib/chatReviewHandoff.ts) -- never the file.
    if (!options?.reattachFile) clearReviewFileHandoffs();
    router.push(reviewPrefillHref(seed, options?.reattachFile ? beginReviewFileHandoff(identityKey) : undefined));
  };
  /*
    "Branch from this answer" (lib/chatConversationBranch.ts): the server copies
    the standing text turns up to the answer into a new Chat conversation, and
    this page opens it as a fresh load -- the same deep link a reload uses --
    through the product switch's own admission (drafts preserved, blocked while
    a send, mode write or draft conflict is open). The conversation left is
    never changed.
  */
  const branchChatAnswer = mountedSurface === "chat" && routeSurface !== "continuation" && !isGuestMode &&
    !temporaryChat.isActive && shellConversationId
    ? async (messageId: string) => {
        const copy = chatAnswerSurfaceCopy[lang];
        const accountId = accountConversationId(shellConversationId);
        if (!accountId) return;
        if (!handleProductSwitch()) { showToast(copy.branchBlocked, "info"); return; }
        try {
          const response = await fetch(`/api/conversations/${encodeURIComponent(accountId)}/branch`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ messageId, titleTemplate: copy.branchTitleTemplate, filesTemplate: copy.branchFilesTemplate }),
          });
          const body = (await response.json().catch(() => null)) as { id?: unknown; code?: unknown } | null;
          if (response.ok && typeof body?.id === "string") {
            window.location.assign(conversationHandoffHref("chat", body.id, REVIEW_WORKSPACE_PATH));
            return;
          }
          const refusal: Record<string, string> = {
            BRANCH_LOCKED: copy.branchLocked,
            BRANCH_TEMPORARY: copy.branchTemporary,
            BRANCH_EXTERNAL_CONTINUATION: copy.branchExternal,
            BRANCH_PROJECT_ARCHIVED: copy.branchProjectArchived,
            CONVERSATION_STORAGE_QUOTA_EXCEEDED: copy.branchQuota,
            MESSAGE_STORAGE_QUOTA_EXCEEDED: copy.branchQuota,
          };
          showToast((typeof body?.code === "string" && refusal[body.code]) || copy.branchFailed, "error");
        } catch {
          showToast(copy.branchFailed, "error");
        }
      }
    : undefined;
  const beginReviewChatDraft = useCallback(() => {
    conversationSelectionTicketRef.current = allocateConversationSelectionTicket();
    currentChatIdRef.current = null;
    setCurrentChatId(null);
    setPromptPayload(null);
    isInitialSelectedRef.current = true;
    setIsInitialConversationResolved(true);
    return conversationSelectionTicketRef.current;
  }, []);
  const compareChatInReview =
    mountedSurface === "chat" && routeSurface !== "continuation" && !isGuestMode ? handleCompareChatInReview : undefined;
  useLayoutEffect(() => {
    reviewForkAdmissionRef.current = () =>
      !productSwitchDisabled && preserveDraftsForProductSwitch();
  });
  const reviewHandoffNotice = (reviewHandoffAccess.preview || reviewHandoffAccess.failed || reviewAnswerHandoff.pending || reviewAnswerHandoff.error) ? (
    <div data-testid="review-context-handoff-notice" role="status" className="rounded-xl border border-zinc-200 px-3 py-2 text-xs text-zinc-600 dark:border-zinc-700 dark:text-zinc-300">
      {reviewAnswerHandoff.pending && <p>{reviewContinuationHandoffCopy.preparing}</p>}
      {reviewAnswerHandoff.error && <p>{reviewAnswerHandoff.error}</p>}
      {reviewHandoffAccess.failed && <p>{reviewContinuationHandoffCopy.unavailable} <button type="button" onClick={reviewHandoffAccess.retry} className="underline">{reviewContinuationHandoffCopy.retryDraft}</button></p>}
      {reviewHandoffAccess.preview && <>
        <p>{reviewContinuationHandoffCopy.scope(reviewHandoffAccess.preview.sourceTurnCount, reviewHandoffAccess.preview.nativeTurnCount)}</p>
        {reviewHandoffAccess.preview.sourceOmittedCount > 0 && <p>{reviewContinuationHandoffCopy.sourceOmitted(reviewHandoffAccess.preview.sourceOmittedCount)}</p>}
        {reviewHandoffAccess.preview.nativeOmittedCount > 0 && <p>{reviewContinuationHandoffCopy.omitted(reviewHandoffAccess.preview.nativeOmittedCount)}</p>}
        {reviewHandoffAccess.preview.sourceMode === "legacy" && <p>{reviewContinuationHandoffCopy.legacy}</p>}
        <p>{reviewContinuationHandoffCopy.multiModel}</p>
      </>}
    </div>
  ) : null;
  const visibleReviewModels = mountedSurface === "workspace" && reviewWorkspace.mode === "easy"
    ? reviewProviderPanels(selectedModels, effectiveDisabledPanels, id => getModel(id)?.provider)
    : selectedModels;
  const handleReviewModeChange = (mode: "easy" | "professional") => {
    const ticket = conversationSelectionTicketRef.current;
    if (reviewWorkspace.mode === "professional" && mode === "easy") {
      reviewProfessionalSelectionRef.current = {
        identityKey, ticket, models: [...latestModelSettingsRef.current.models],
        disabled: [...latestModelSettingsRef.current.disabled],
      };
    } else if (reviewWorkspace.mode === "easy" && mode === "professional") {
      const manual = reviewProfessionalSelectionRef.current;
      if (manual?.identityKey === identityKey && manual.ticket === ticket) {
        const models = manual.models.filter(id => Boolean(getModel(id)));
        if (models.length) mutateModelSettings(currentChatIdRef.current, models, manual.disabled);
      }
      reviewProfessionalSelectionRef.current = null;
    }
    reviewWorkspace.setMode(mode);
  };

  // A request typed under a code preview goes to the top of the composer draft, ahead of whatever is already there.
  const fillComposerFromPreview = useCallback((text: string) => {
    setInputValue((current) => (current.trim() ? [text, current].join("\n\n") : text));
    setFocusToken((value) => value + 1);
  }, [setInputValue]);

  const artifactRevisionAction = useGeneratedArtifactRevision({
    enabled: generatedArtifactRevisionEnabled && mountedSurface === "chat" &&
      !isGuestMode && identityKey?.startsWith("account:") === true &&
      accountUsage?.limits.allowAttachments !== false,
    scopeKey: activeDraftKey,
    conversationId: currentChatId,
    readDraft,
    updateDraft,
    t,
  });

  return (
    // Every surface that decides whether a model searches reads this: the
    // composer's chip and credit estimate, the picker's badge and "Web search"
    // filter, and the per-message badge. One provider rather than a prop through
    // five intermediate components that do not use it.
    // The model lists say how many uses the credits left would cover
    // (components/credits/UsageMeter.tsx); the picker is several components
    // below this one, none of which use the balance themselves.
    <AvailableCreditsProvider value={comparisonAvailableCredits}>
    <ProjectChatScopeProvider value={projectScope}>
    <ReviewChatHandoffProvider identity={identityKey} entry={reviewWorkspace.appearance === "studio" ? "review_studio" : "review_classic"}
      supported={routeSurface === "workspace" && !isGuestMode && Boolean(currentChatId)}
      sourceScope={reviewChatSourceScope}
      navigate={id => { if (!handleProductSwitch()) return false; router.push(`/chat?${REVIEW_CHAT_PARAM}=${encodeURIComponent(id)}`); return true; }}>
    {mountedSurface === "chat" && <ReviewChatDraftReceiver marker={reviewChatMarker} identity={identityKey} conversationId={currentChatId}
      hydrated={draftHydrated && isInitialConversationResolved} blocked={productSwitchDisabled} beginNew={beginReviewChatDraft}
      selectionTicket={() => conversationSelectionTicketRef.current} readDraft={readDraft} setDraftText={setInputValue}
      notify={text => showToast(text, "info")} />}
    <WebSearchBackendReadinessProvider readiness={webSearchBackendReadiness}>
    <GeneratedArtifactRevisionContext.Provider value={artifactRevisionAction}>
    <ChatArtifactWorkspaceProvider enabled={chatArtifactWorkspaceEnabled} codeRunEnabled={chatCodeRunEnabled} fillComposer={mountedSurface === "chat" ? fillComposerFromPreview : null}>
      <ModelFinder
        enabled={Boolean(sessionUserId && isUserSettingsLoaded)}
        onComplete={handleModelFinderComplete}
      />
      <DeepResearchSetupSheet
        open={isDeepResearchSetupOpen}
        onClose={() => setIsDeepResearchSetupOpen(false)}
        onConfirm={confirmDeepResearchSetup}
        deepResearchModel={deepResearchSetupModel}
        isGuestMode={isGuestMode}
        isPlanLocked={
          !isGuestMode &&
          Boolean(deepResearchSetupModel) &&
          !canUseModelWithPlan(currentAccessPlan, deepResearchSetupModel!)
        }
        onGuestSignInPrompt={() => setShowGuestSignInPrompt(true)}
        estimatedInputTokens={deepResearchEstimatedInputTokens}
        hasDraftText={Boolean(inputValue.trim())}
      />
      <GuestImportModal
        open={isGuestImportModalOpen}
        conversations={guestImportCandidates}
        defaultConversationId={guestImportDefaultId}
        onSkip={() => closeGuestImportModal(true)}
        onComplete={handleGuestImportComplete}
      />
      {!isViewportReady ? (
        <ChatShellSkeleton label={t("auth.loading")} />
      ) : isMobileViewport && !(mountedSurface === "workspace" && reviewWorkspace.appearance === "studio") ? (
        <MobileChatShell
          projectWorkspace={projectWorkspaceNode}
          projectComposerBar={projectComposerBarNode}
          onOpenProjectWorkspace={projectsAvailable ? openProjectWorkspace : undefined}
          activeProjectWorkspaceId={activeProjectRoute?.kind === "project" ? activeProjectRoute.projectId : null}
          continuationNotice={reviewHandoffNotice}
          workspaceNotice={mountedSurface === "chat" ? <><ChatPwaControls ownerKey={identityKey} language={lang} onRestore={(text) => setInputValue((current) => current ? `${current}\n${text}` : text)} />{temporaryChatNotice}</> : undefined}
          chatWorkspace={mountedSurface === "chat" ? chatWorkspace : undefined}
          review={mountedSurface === "workspace" ? {
            ...reviewWorkspace,
            setMode: handleReviewModeChange,
            ready: isModelSelectionReady && isInitialConversationResolved,
            maxProviders: Math.min(3, maxSelectableModels),
            easyAvailable: reviewEasyAvailable && !isGuestMode,
            imageModels: reviewWorkspace.mode === "professional" ? composerImageModels : [],
            imageProviders: reviewImageProviderIds,
          } : undefined}
          currentProduct={mountedSurface === "chat" ? "chat" : "review"}
          productSwitchDisabled={productSwitchDisabled}
          onProductSwitch={handleProductSwitch}
          onCompareInReview={compareChatInReview}
          onCompareContinuationInReview={compareContinuationAnswer}
          onBranchFromAnswer={branchChatAnswer}
          transcriptScope={mountedSurface === "chat" ? "conversation" : "model"}
          onRestorePrompt={restoreChatPrompt}
          onRetryPrompt={retryChatPrompt}
          conversations={blendedConversations}
          currentChatId={shellConversationId}
          selectedModels={visibleReviewModels}
          disabledPanels={effectiveDisabledPanels}
          promptPayload={promptPayload}
          sendEcho={sendEcho}
          inputValue={inputValue}
          setInputValue={setInputValue}
          personalizedPrompt={personalizedPrompt}
          attachments={attachments}
          setAttachments={handleAttachmentsChange}
          focusToken={focusToken}
          isGuestMode={isGuestMode}
          guestPreviewMode={isGuestPreviewEntry}
          guestMessageCount={guestMessageCount}
          guestResetsAt={guestUsage?.resetsAt ?? null}
          maxGuestMessages={MAX_GUEST_MESSAGES}
          isModelSelectionReady={isModelSelectionReady}
          isConversationSelectionResolved={isInitialConversationResolved}
          pendingSubmission={pendingSubmission}
          fileReattachPrompt={fileReattachDraftKey !== null && fileReattachDraftKey === activeDraftKey}
          durableDraftLocked={
            guestAutoCapabilityPending || reviewHandoffAccess.pending ||
            (isReviewHandoff && !draftHydrated) ||
            durableComposerEnabled && Boolean(pendingSubmission)
          }
          blockSubmitWhileVoiceBusy={mountedSurface === "chat" && !isGuestMode}
          allowEditingWhileSending={mountedSurface === "chat" && !isGuestMode}
          onNewChat={() => { reviewWorkspace.setImageRequest(false); reviewWorkspace.setImagePromptMode(false); reviewWorkspace.setUnsupportedProviders([]); reviewWorkspace.setError(null); reviewImageSeedRouteRef.current = null; handleNewChat(); }}
          imageLock={imageLock}
          onLockedImageClick={handleLockedImageClick}
          onSelectImageModel={canOfferNewImage && inConversationImagesAllowed ? selectComposerImageModel : undefined}
          onImageAutoChange={imageAutoOffered ? changeComposerImageAuto : undefined}
          composerImageMode={composerImageMode}
          imageWorkspace={imageWorkspaceElement}
          starterGallery={starterGalleryElement}
          hasImportedTranscript={hasConversationPrelude}
          importedMessages={importedMessages}
          importedTranscript={importedTranscript}
          hasConversationPrelude={hasConversationPrelude}
          onSelectConversation={(id, skipLockCheck, surfaceHint) => { if (activeProjectRoute) openProjectWorkspace(null, "replace"); setComposerImageModelIds([]); return handleSelectConversation(id, skipLockCheck, surfaceHint); }}
          onRename={handleRename}
          onDelete={handleDelete}
          onLock={handleLock}
          onUnlock={handleUnlock}
          onShare={handleShareConversation}
          onRevokeShare={handleRevokeShare}
          onDownload={handleDownloadConversation}
          onToggleModel={toggleConversationModel}
          onSwapModel={swapConversationModel}
          modelSwapRequest={deepResearchSwapRequest}
          onModelSwapRequestResolved={handleDeepResearchSwapResolved}
          canSelectModel={canSelectModelForPlan}
          webSearchMode={webSearchMode}
          onWebSearchModeChange={handleWebSearchModeChange}
          memoryMode={
            // §8.1 invariant 2: a guest has no account memory, so the control
            // is absent rather than shown inert. Also absent until a
            // conversation exists to store the mode on.
            !isGuestMode &&
            currentChatId &&
            !isGuestConversationId(currentChatId)
              ? memoryMode
              : undefined
          }
          onMemoryModeChange={handleMemoryModeChange}
          // One boolean, and it is already false unless a confirmed read said
          // otherwise. The control renders when it is true and does not exist
          // when it is false -- no disabled state, no greyed row (UI contract
          // auto-model-selection.md §1). A blank Chat is the one exception to
          // needing a stored id here: its read-only capability is confirmed
          // first. Auto may then be shown as the default intent, while the
          // handler creates and stores the owned Chat before first Send.
          autoSelectionOffered={
            autoSelectionOffered &&
            (isGuestMode
              ? (currentChatId === null || isGuestConversationId(currentChatId))
              : (currentChatId === null || !isGuestConversationId(currentChatId)))
          }
          selectionMode={selectionMode}
          selectionModePending={selectionModePending}
          onSelectionModeChange={selectConversationMode}
          accountMemoryDefault={accountMemorySettings?.defaultConversationMode ?? null}
          accountMemoryMasterEnabled={accountMemorySettings?.masterEnabled ?? null}
          onMemorySettingsRefresh={refreshAccountMemorySettings}
          assistantProfile={
            effectiveAssistantProfile ?? (assistantProfileOptions ? null : undefined)
          }
          assistantProfileRemovedAt={assistantProfileRemovedAt}
          assistantProfileOptions={assistantProfileOptions ?? []}
          onAssistantProfileChange={
            assistantProfileOptions ? handleAssistantProfileChange : undefined
          }
          researchPreview={researchPreview}
          studyMode={mountedSurface === "chat" ? studyMode : undefined}
          onStudyModeChange={mountedSurface === "chat" ? handleStudyModeChange : undefined}
          onOpenDeepResearchSetup={() => setIsDeepResearchSetupOpen(true)}
          isDeepResearchPending={isDeepResearchPending}
          onDismissDeepResearchChip={dismissDeepResearchChip}
          deepResearchSuggestionTurn={deepResearchSuggestionTurn}
          deepResearchAvailability={deepResearchAvailability}
          deepResearchResolvedTopicKeys={deepResearchResolvedTopicKeys}
          deepResearchOfferedTopics={deepResearchOfferedTopicEntries}
          onDeepResearchSuggestionShown={handleDeepResearchSuggestionShown}
          deepResearchSuggestionCopy={deepResearchSuggestionCopy}
          isDeepResearchExpanding={isDeepResearchExpanding}
          onDeepResearchSuggestionExpand={handleDeepResearchSuggestionExpand}
          onDeepResearchSuggestionDismiss={handleDeepResearchSuggestionDismiss}
          webSearchSuggestionTurn={webSearchSuggestionTurn}
          webSearchAvailability={webSearchAvailability}
          webSearchRetryFailure={webSearchFailedEntry?.reason ?? null}
          webSearchResolvedTopicKeys={webSearchResolvedTopicKeys}
          webSearchOfferedTopics={webSearchOfferedTopicEntries}
          isWebSearchRetrying={isWebSearchRetrying}
          onWebSearchSuggestionShown={handleWebSearchSuggestionShown}
          webSearchSuggestionCopyFor={webSearchSuggestionCopyFor}
          onWebSearchSuggestionConfirm={handleWebSearchSuggestionConfirm}
          onWebSearchSuggestionDismiss={handleWebSearchSuggestionDismiss}
          onRequestUndoToast={(message, undo) =>
            showToast(message, "info", { label: t("chat.undo"), onClick: undo })
          }
          onSubmit={handleComposerSubmit}
          onBeforeModelSend={ensureModelSettingsReadyForChatApp}
          chatLocationIntentEnabled={chatLocationIntentEnabled}
          // eslint-disable-next-line react-hooks/refs -- synchronous selection epoch snapshot; never rendered.
          conversationSelectionTicket={conversationSelectionTicketRef.current}
          identityEpoch={identityEpoch}
          onSavedQuestionNotSent={handleSavedQuestionNotSent}
          onDurableUndispatchedAccepted={handleDurableUndispatchedAccepted}
          onProviderDispatchStarted={handleProviderDispatchStarted}
          onCompareSummary={handleCompareSummary}
          isCompareSummaryLoading={isCompareSummaryLoading}
          isQuickSummaryCached={isQuickSummaryCached}
          availableCredits={comparisonAvailableCredits}
          aiReviewAccess={aiReviewAccess}
          attachmentCapabilities={attachmentCapabilities}
          voiceInputEnabled={voiceInputEnabled}
          voiceConversationControl={voiceConversationControl}
          voiceHistoryRevision={voiceConversationEnabled ? voiceHistoryRevision : undefined}
          onVoiceTranscript={handleVoiceTranscript}
          promptRefinerOffered={promptRefinerOffered}
          promptRefinerState={promptRefinerState}
          promptRefinerProductMode={promptRefinerProductMode}
          onPromptRefinerRequest={handlePromptRefinerRequest}
          onPromptRefinerDecision={handlePromptRefinerDecision}
          onPromptRefinerDismiss={handlePromptRefinerDismiss}
          identityKey={identityKey}
          onComparisonReview={handleComparisonReview}
          onGuestSignInPrompt={() => setShowGuestSignInPrompt(true)}
          onResponseComplete={handleResponseComplete}
          onTurnError={handleTurnError}
          onFollowupSent={handleModelFollowupSent}
          onContextBundleStale={handleContextBundleStale}
        />
      ) : (
        <DesktopChatShell
          projectWorkspace={projectWorkspaceNode}
          projectComposerBar={projectComposerBarNode}
          onOpenProjectWorkspace={projectsAvailable ? openProjectWorkspace : undefined}
          activeProjectWorkspaceId={activeProjectRoute?.kind === "project" ? activeProjectRoute.projectId : null}
          getGuestReviewSource={readGuestComparisonTurn}
          onAnalysisCompleted={() => {
            if (isGuestMode) {
              refreshGuestUsage();
            }
          }}
          continuationNotice={reviewHandoffNotice}
          workspaceNotice={mountedSurface === "chat" ? <><ChatPwaControls ownerKey={identityKey} language={lang} onRestore={(text) => setInputValue((current) => current ? `${current}\n${text}` : text)} />{temporaryChatNotice}</> : undefined}
          chatWorkspace={mountedSurface === "chat" ? chatWorkspace : undefined}
          studioStarterCards={starterCards}
          onStudioStarter={id => {
            const card = starterCards.find(item => item.entry.id === id);
            if (!card) return;
            if (card.availability.state === "locked") handleStarterLocked(card.availability.reason, card.entry);
            else if (reviewWorkspace.mode === "easy" && card.entry.seed.productKey === "studio") {
              // Easy routes once per selected provider, so the sentence goes
              // out as an image request to every provider that can draw.
              if (inputValue.trim()) return;
              setInputValue(t(card.entry.seed.promptSeedKey));
              if (canOfferNewImage && inConversationImagesAllowed) {
                setComposerImageModelIds([]);
                reviewWorkspace.setImagePromptMode(true);
              }
            } else handleStarterSeed(card.entry);
          }}
          review={mountedSurface === "workspace" ? {
            ...reviewWorkspace,
            setMode: handleReviewModeChange,
            ready: isModelSelectionReady && isInitialConversationResolved,
            maxProviders: Math.min(3, maxSelectableModels),
            easyAvailable: reviewEasyAvailable && !isGuestMode,
            imageModels: reviewWorkspace.mode === "professional" ? composerImageModels : [],
            imageProviders: reviewImageProviderIds,
          } : undefined}
          currentProduct={mountedSurface === "chat" ? "chat" : "review"}
          productSwitchDisabled={productSwitchDisabled}
          onProductSwitch={handleProductSwitch}
          onCompareInReview={compareChatInReview}
          onCompareContinuationInReview={compareContinuationAnswer}
          onBranchFromAnswer={branchChatAnswer}
          transcriptScope={mountedSurface === "chat" ? "conversation" : "model"}
          onRestorePrompt={restoreChatPrompt}
          onRetryPrompt={retryChatPrompt}
          conversations={blendedConversations}
          currentChatId={shellConversationId}
          selectedModels={visibleReviewModels}
          disabledPanels={effectiveDisabledPanels}
          promptPayload={promptPayload}
          sendEcho={sendEcho}
          inputValue={inputValue}
          setInputValue={setInputValue}
          personalizedPrompt={personalizedPrompt}
          attachments={attachments}
          setAttachments={handleAttachmentsChange}
          focusToken={focusToken}
          isGuestMode={isGuestMode}
          guestPreviewMode={isGuestPreviewEntry}
          guestMessageCount={guestMessageCount}
          maxGuestMessages={MAX_GUEST_MESSAGES}
          isModelSelectionReady={isModelSelectionReady}
          isConversationSelectionResolved={isInitialConversationResolved}
          pendingSubmission={pendingSubmission}
          fileReattachPrompt={fileReattachDraftKey !== null && fileReattachDraftKey === activeDraftKey}
          durableDraftLocked={
            guestAutoCapabilityPending || reviewHandoffAccess.pending ||
            (isReviewHandoff && !draftHydrated) ||
            durableComposerEnabled && Boolean(pendingSubmission)
          }
          blockSubmitWhileVoiceBusy={mountedSurface === "chat" && !isGuestMode}
          allowEditingWhileSending={mountedSurface === "chat" && !isGuestMode}
          onNewChat={() => { reviewWorkspace.setImageRequest(false); reviewWorkspace.setImagePromptMode(false); reviewWorkspace.setUnsupportedProviders([]); reviewWorkspace.setError(null); reviewImageSeedRouteRef.current = null; handleNewChat(); }}
          imageLock={imageLock}
          onLockedImageClick={handleLockedImageClick}
          onSelectImageModel={canOfferNewImage && inConversationImagesAllowed ? selectComposerImageModel : undefined}
          onImageAutoChange={imageAutoOffered ? changeComposerImageAuto : undefined}
          composerImageMode={composerImageMode}
          imageWorkspace={imageWorkspaceElement}
          starterGallery={starterGalleryElement}
          hasImportedTranscript={hasConversationPrelude}
          importedMessages={importedMessages}
          importedTranscript={importedTranscript}
          hasConversationPrelude={hasConversationPrelude}
          onSelectConversation={(id, skipLockCheck, surfaceHint) => { if (activeProjectRoute) openProjectWorkspace(null, "replace"); setComposerImageModelIds([]); return handleSelectConversation(id, skipLockCheck, surfaceHint); }}
          onRename={handleRename}
          onDelete={handleDelete}
          onLock={handleLock}
          onUnlock={handleUnlock}
          onShare={handleShareConversation}
          onRevokeShare={handleRevokeShare}
          onDownload={handleDownloadConversation}
          onToggleModel={toggleConversationModel}
          onSwapModel={swapConversationModel}
          modelSwapRequest={deepResearchSwapRequest}
          onModelSwapRequestResolved={handleDeepResearchSwapResolved}
          canSelectModel={canSelectModelForPlan}
          webSearchMode={webSearchMode}
          onWebSearchModeChange={handleWebSearchModeChange}
          memoryMode={
            // §8.1 invariant 2: a guest has no account memory, so the control
            // is absent rather than shown inert. Also absent until a
            // conversation exists to store the mode on.
            !isGuestMode &&
            currentChatId &&
            !isGuestConversationId(currentChatId)
              ? memoryMode
              : undefined
          }
          onMemoryModeChange={handleMemoryModeChange}
          // One boolean, and it is already false unless a confirmed read said
          // otherwise. The control renders when it is true and does not exist
          // when it is false -- no disabled state, no greyed row (UI contract
          // auto-model-selection.md §1). A blank Chat is the one exception to
          // needing a stored id here: its read-only capability is confirmed
          // first. Auto may then be shown as the default intent, while the
          // handler creates and stores the owned Chat before first Send.
          autoSelectionOffered={
            autoSelectionOffered &&
            (isGuestMode
              ? (currentChatId === null || isGuestConversationId(currentChatId))
              : (currentChatId === null || !isGuestConversationId(currentChatId)))
          }
          selectionMode={selectionMode}
          selectionModePending={selectionModePending}
          onSelectionModeChange={selectConversationMode}
          accountMemoryDefault={accountMemorySettings?.defaultConversationMode ?? null}
          accountMemoryMasterEnabled={accountMemorySettings?.masterEnabled ?? null}
          onMemorySettingsRefresh={refreshAccountMemorySettings}
          assistantProfile={
            effectiveAssistantProfile ?? (assistantProfileOptions ? null : undefined)
          }
          assistantProfileRemovedAt={assistantProfileRemovedAt}
          assistantProfileOptions={assistantProfileOptions ?? []}
          onAssistantProfileChange={
            assistantProfileOptions ? handleAssistantProfileChange : undefined
          }
          researchPreview={researchPreview}
          studyMode={mountedSurface === "chat" ? studyMode : undefined}
          onStudyModeChange={mountedSurface === "chat" ? handleStudyModeChange : undefined}
          onOpenDeepResearchSetup={() => setIsDeepResearchSetupOpen(true)}
          isDeepResearchPending={isDeepResearchPending}
          onDismissDeepResearchChip={dismissDeepResearchChip}
          deepResearchSuggestionTurn={deepResearchSuggestionTurn}
          deepResearchAvailability={deepResearchAvailability}
          deepResearchResolvedTopicKeys={deepResearchResolvedTopicKeys}
          deepResearchOfferedTopics={deepResearchOfferedTopicEntries}
          onDeepResearchSuggestionShown={handleDeepResearchSuggestionShown}
          deepResearchSuggestionCopy={deepResearchSuggestionCopy}
          isDeepResearchExpanding={isDeepResearchExpanding}
          onDeepResearchSuggestionExpand={handleDeepResearchSuggestionExpand}
          onDeepResearchSuggestionDismiss={handleDeepResearchSuggestionDismiss}
          webSearchSuggestionTurn={webSearchSuggestionTurn}
          webSearchAvailability={webSearchAvailability}
          webSearchRetryFailure={webSearchFailedEntry?.reason ?? null}
          webSearchResolvedTopicKeys={webSearchResolvedTopicKeys}
          webSearchOfferedTopics={webSearchOfferedTopicEntries}
          isWebSearchRetrying={isWebSearchRetrying}
          onWebSearchSuggestionShown={handleWebSearchSuggestionShown}
          webSearchSuggestionCopyFor={webSearchSuggestionCopyFor}
          onWebSearchSuggestionConfirm={handleWebSearchSuggestionConfirm}
          onWebSearchSuggestionDismiss={handleWebSearchSuggestionDismiss}
          onSubmit={handleComposerSubmit}
          onBeforeModelSend={ensureModelSettingsReadyForChatApp}
          chatLocationIntentEnabled={chatLocationIntentEnabled}
          // eslint-disable-next-line react-hooks/refs -- synchronous selection epoch snapshot; never rendered.
          conversationSelectionTicket={conversationSelectionTicketRef.current}
          identityEpoch={identityEpoch}
          onSavedQuestionNotSent={handleSavedQuestionNotSent}
          onDurableUndispatchedAccepted={handleDurableUndispatchedAccepted}
          onProviderDispatchStarted={handleProviderDispatchStarted}
          onChangePanelModel={changePanelModel}
          onTogglePanelDisable={togglePanelDisable}
          onRemoveModel={handleRemoveModel}
          onCompareSummary={handleCompareSummary}
          isCompareSummaryLoading={isCompareSummaryLoading}
          isQuickSummaryCached={isQuickSummaryCached}
          availableCredits={comparisonAvailableCredits}
          aiReviewAccess={aiReviewAccess}
          attachmentCapabilities={attachmentCapabilities}
          voiceInputEnabled={voiceInputEnabled}
          voiceConversationControl={voiceConversationControl}
          voiceHistoryRevision={voiceConversationEnabled ? voiceHistoryRevision : undefined}
          onVoiceTranscript={handleVoiceTranscript}
          promptRefinerOffered={promptRefinerOffered}
          promptRefinerState={promptRefinerState}
          promptRefinerProductMode={promptRefinerProductMode}
          onPromptRefinerRequest={handlePromptRefinerRequest}
          onPromptRefinerDecision={handlePromptRefinerDecision}
          onPromptRefinerDismiss={handlePromptRefinerDismiss}
          identityKey={identityKey}
          onComparisonReview={handleComparisonReview}
          onGuestSignInPrompt={() => setShowGuestSignInPrompt(true)}
          onResponseComplete={handleResponseComplete}
          onTurnError={handleTurnError}
          onFollowupSent={handleModelFollowupSent}
          onContextBundleStale={handleContextBundleStale}
        />
      )}
    {pendingSubmission?.recovery === "message-receipt-unknown" && (
      <section
        role="alert"
        aria-labelledby="message-receipt-recovery-title"
        data-testid="message-receipt-recovery-dialog"
        className={`${RECOVERY_NOTICE_PLACEMENT} z-[76] mx-auto max-w-lg rounded-2xl border border-amber-300 bg-white p-4 shadow-2xl dark:border-amber-800 dark:bg-zinc-900`}
      >
        <h2
          id="message-receipt-recovery-title"
          className="text-sm font-semibold text-zinc-950 dark:text-white"
        >
          {t("chat.messageReceiptRecoveryTitle")}
        </h2>
        <p className="mt-1 text-xs leading-5 text-zinc-600 dark:text-zinc-300">
          {t("chat.messageReceiptRecoveryBody")}
        </p>
        <button
          type="button"
          data-testid="message-receipt-recovery-reload"
          onClick={() => window.location.reload()}
          className="mt-3 min-h-11 w-full rounded-xl bg-amber-600 px-3 text-sm font-bold text-white hover:bg-amber-500"
        >
          {t("chat.messageReceiptRecoveryReload")}
        </button>
      </section>
    )}
    {draftConflict && (
      <section
        role="alert"
        aria-labelledby="draft-conflict-title"
        data-testid="draft-conflict-dialog"
        className={`${RECOVERY_NOTICE_PLACEMENT} z-[75] mx-auto max-w-lg rounded-2xl border border-amber-300 bg-white p-4 shadow-2xl dark:border-amber-800 dark:bg-zinc-900`}
      >
        <h2 id="draft-conflict-title" className="text-sm font-semibold text-zinc-950 dark:text-white">
          {t("chat.draftConflictTitle")}
        </h2>
        <p className="mt-1 text-xs leading-5 text-zinc-600 dark:text-zinc-300">
          {t("chat.draftConflictBody")}
        </p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <button
            type="button"
            data-testid="draft-conflict-use-server"
            onClick={() => resolveDraftConflict("use-server")}
            className="min-h-11 rounded-xl border border-zinc-300 px-3 text-sm font-bold text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            {t("chat.draftConflictUseServer")}
          </button>
          <button
            type="button"
            data-testid="draft-conflict-overwrite-local"
            onClick={() => resolveDraftConflict("overwrite-local")}
            className="min-h-11 rounded-xl bg-amber-600 px-3 text-sm font-bold text-white hover:bg-amber-500"
          >
            {t("chat.draftConflictOverwriteLocal")}
          </button>
        </div>
      </section>
    )}
    {draftSyncFailed && !draftConflict && (
      <section
        role="alert"
        data-testid="draft-sync-failed"
        className={`${RECOVERY_NOTICE_PLACEMENT} z-[74] mx-auto max-w-lg rounded-2xl border border-rose-300 bg-white p-4 shadow-2xl dark:border-rose-900 dark:bg-zinc-900`}
      >
        <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">
          {t("chat.draftSyncFailedTitle")}
        </h2>
        <p className="mt-1 text-xs leading-5 text-zinc-600 dark:text-zinc-300">
          {t("chat.draftSyncFailedBody")}
        </p>
        <button
          type="button"
          data-testid="draft-sync-retry"
          onClick={retryDraftSync}
          className="mt-3 min-h-11 w-full rounded-xl bg-rose-600 px-3 text-sm font-bold text-white hover:bg-rose-500"
        >
          {t("chat.draftSyncRetry")}
        </button>
      </section>
    )}
    {showGuestSignInPrompt && isGuestMode && (
      // Above the model picker (z-[100]) and its catalogue (z-[105]): both
      // prompts open from a click inside them, and the composer -- with its
      // picker -- is in the bottom dock, outside any lower stacking context,
      // on every screen. At z-[78] the catalogue covered this decision.
      <div className="fixed inset-0 z-[112] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
        <section
          role="dialog"
          aria-modal="true"
          aria-labelledby="guest-compare-signin-title"
          className="w-full max-w-sm rounded-3xl border border-zinc-200 bg-white p-5 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900"
        >
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-blue-500/10 text-blue-600 dark:text-blue-300">
            <Sparkles className="h-5 w-5" aria-hidden="true" />
          </span>
          <h2 id="guest-compare-signin-title" className="mt-4 text-xl font-black">
            {guestSignInStarterLabelKey ? t("chatStarter.lockedSignInTitle") : trialCopy.title}
          </h2>
          <p
            className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-300"
            data-testid={guestSignInStarterLabelKey ? "guest-signin-starter-reason" : undefined}
          >
            {guestSignInStarterLabelKey
              ? t("chatStarter.lockedSignInReason").replaceAll("{starter}", t(guestSignInStarterLabelKey))
              : trialCopy.body}
          </p>
          <div className="mt-5 grid gap-2 sm:grid-cols-2">
            <a
              href={guestCompareSignInHref}
              onClick={() => {
                trackProductEvent("signup_started", 1, {
                  trigger: "proactive",
                  cta_location: "guest_multi_model",
                });
                // The import endpoint creates Review rows. Guest Chat stays
                // local until a separate, server-owned Chat import contract
                // exists; never relabel it as Review during sign-in.
                if (mountedSurface !== "chat" && currentChatId) {
                  writePendingGuestImportIntent(currentChatId);
                }
              }}
              className="flex min-h-11 flex-col items-center justify-center rounded-xl bg-blue-600 px-4 py-2 text-center text-white hover:bg-blue-500"
            >
              <span className="text-sm font-bold">{t("chat.continueConversationCta")}</span>
              <span className="text-[11px] font-medium text-blue-100">
                {t("chat.continueConversationCtaSubtext")}
              </span>
            </a>
            <button
              type="button"
              onClick={() => {
                setShowGuestSignInPrompt(false);
                setGuestSignInStarterLabelKey(null);
              }}
              className="min-h-11 rounded-xl border border-zinc-200 px-4 py-2 text-sm font-bold text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              {trialCopy.cancel}
            </button>
          </div>
        </section>
      </div>
    )}
    {toast && (
      <div
        key={toast.id}
        data-testid="app-toast"
        data-tone={toast.tone}
        role={toast.tone === "error" ? "alert" : "status"}
        aria-live={toast.tone === "error" ? "assertive" : "polite"}
        className="fixed bottom-5 left-1/2 z-[70] flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-3 rounded-2xl border border-zinc-200 bg-white px-4 py-3 text-sm font-semibold text-zinc-900 shadow-2xl shadow-zinc-900/15 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
      >
        <span
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
            toast.tone === "success"
              ? "bg-emerald-500/10 text-emerald-500"
              : toast.tone === "error"
                ? "bg-red-500/10 text-red-500"
                : "bg-blue-500/10 text-blue-500"
          }`}
        >
          <ToastIcon className="h-4 w-4" aria-hidden="true" />
        </span>
        <span className="min-w-0 whitespace-pre-line break-words">{toast.message}</span>
        {toast.action && (
          <button
            type="button"
            onClick={() => {
              toast.action?.onClick();
              setToast(null);
              if (toastTimerRef.current) {
                clearTimeout(toastTimerRef.current);
                toastTimerRef.current = null;
              }
            }}
            className="shrink-0 rounded-lg px-2 py-1 text-sm font-bold text-blue-600 hover:bg-blue-500/10 dark:text-blue-400"
          >
            {toast.action.label}
          </button>
        )}
      </div>
    )}
    {upgradeModelPrompt && accountUsage && (
      // Above the model picker (z-[100]) and its catalogue (z-[105]): both
      // prompts open from a click inside them, and the composer -- with its
      // picker -- is in the bottom dock, outside any lower stacking context,
      // on every screen. At z-[78] the catalogue covered this decision.
      <div className="fixed inset-0 z-[112] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
        <section
          role="dialog"
          aria-modal="true"
          aria-labelledby="locked-model-upgrade-title"
          className="w-full max-w-sm rounded-3xl border border-zinc-200 bg-white p-5 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900"
        >
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-blue-500/10 text-blue-600 dark:text-blue-300">
            <Sparkles className="h-5 w-5" aria-hidden="true" />
          </span>
          <h2
            id="locked-model-upgrade-title"
            className="mt-4 text-lg font-black text-zinc-950 dark:text-white"
          >
            {t("upgrade.lockedModelTitle")}
          </h2>
          <p className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-300">
            {formatCopy("upgrade.lockedModelBody", {
              model: upgradeModelPrompt.name,
            })}
          </p>
          <div className="mt-5 grid gap-2 sm:grid-cols-2">
            <UpgradeCtaLink
              targetPlan="Pro"
              currentPlan={accountUsage.plan}
              trigger="proactive"
              ctaLocation="chat_locked_model"
              planCreditsRemaining={accountUsage.balances.planRemainingCredits}
              addonCreditsRemaining={accountUsage.balances.purchasedRemainingCredits}
              testId="locked-model-plan-cta"
              onClick={() => setUpgradeModelPrompt(null)}
              className="flex min-h-11 items-center justify-center rounded-xl bg-blue-600 px-4 py-2 text-sm font-bold text-white hover:bg-blue-500"
            >
              {t("upgrade.viewProPlan")}
            </UpgradeCtaLink>
            <button
              type="button"
              onClick={() => setUpgradeModelPrompt(null)}
              data-testid="locked-model-choose-another"
              className="min-h-11 rounded-xl border border-zinc-200 px-4 py-2 text-sm font-bold text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              {t("upgrade.chooseAnotherModel")}
            </button>
          </div>
        </section>
      </div>
    )}
    {valueUpgradeSource && accountUsage?.plan === "Free" && (
      <aside
        data-testid="value-upgrade-prompt"
        className="fixed inset-x-3 top-[max(0.75rem,env(safe-area-inset-top))] z-[76] mx-auto w-auto max-w-sm rounded-2xl border border-blue-200 bg-white p-4 shadow-2xl shadow-zinc-900/20 dark:border-blue-900/60 dark:bg-zinc-900 md:inset-x-auto md:right-5 md:top-5 md:w-[22rem]"
      >
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-zinc-950 dark:text-white">
              {t("upgrade.valuePromptTitle")}
            </p>
            <p className="mt-1 text-xs leading-5 text-zinc-600 dark:text-zinc-300">
              {t("upgrade.valuePromptBody")}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setValueUpgradeSource(null)}
            aria-label={t("auth.cancel")}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <UpgradeCtaLink
          targetPlan="Pro"
          currentPlan="Free"
          trigger="proactive"
          ctaLocation={`chat_value_moment_${valueUpgradeSource}`}
          planCreditsRemaining={accountUsage.balances.planRemainingCredits}
          addonCreditsRemaining={accountUsage.balances.purchasedRemainingCredits}
          onClick={() => setValueUpgradeSource(null)}
          className="mt-3 flex min-h-10 w-full items-center justify-center rounded-xl bg-blue-600 px-3 py-2 text-xs font-bold text-white hover:bg-blue-500"
        >
          {t("upgrade.compareProPlan")}
        </UpgradeCtaLink>
      </aside>
    )}
    {showGuestSaveCompareCard && (
      <aside
        data-testid="guest-save-compare-prompt"
        className="fixed inset-x-3 top-[max(0.75rem,env(safe-area-inset-top))] z-[76] mx-auto w-auto max-w-sm rounded-2xl border border-blue-200 bg-white p-4 shadow-2xl shadow-zinc-900/20 dark:border-blue-900/60 dark:bg-zinc-900 md:inset-x-auto md:right-5 md:top-5 md:w-[22rem]"
      >
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-zinc-950 dark:text-white">
              {t("chat.guestSaveCompareTitle")}
            </p>
            <p className="mt-1 text-xs leading-5 text-zinc-600 dark:text-zinc-300">
              {t("chat.guestSaveCompareBody")}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowGuestSaveCompareCard(false)}
            aria-label={t("auth.cancel")}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <a
            href={guestCompareSignInHref}
            data-testid="guest-save-compare-cta"
            onClick={() => {
              trackProductEvent("signup_started", 1, {
                trigger: "proactive",
                cta_location: "guest_save_compare",
              });
              if (mountedSurface !== "chat" && currentChatId) {
                writePendingGuestImportIntent(currentChatId);
              }
              setShowGuestSaveCompareCard(false);
            }}
            className="flex min-h-10 items-center justify-center rounded-xl bg-blue-600 px-3 py-2 text-center text-xs font-bold text-white hover:bg-blue-500"
          >
            {t("chat.guestSaveCompareCta")}
          </a>
          <button
            type="button"
            onClick={() => setShowGuestSaveCompareCard(false)}
            className="min-h-10 rounded-xl border border-zinc-200 px-3 py-2 text-xs font-bold text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            {t("chat.guestSaveCompareDismiss")}
          </button>
        </div>
      </aside>
    )}
    {billingSuccess && (
      <div className="fixed inset-0 z-[130] flex items-end justify-center bg-black/70 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur-sm sm:items-center sm:p-4">
        <div
          ref={billingSuccessDialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="billing-success-title"
          data-testid="billing-success-dialog"
          className="relative flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-blue-400/30 bg-zinc-950 text-white shadow-2xl shadow-blue-950/40 sm:rounded-3xl"
        >
          <div className="pointer-events-none absolute inset-x-0 top-0 h-56 bg-gradient-to-br from-blue-500/35 via-blue-400/15 to-zinc-950/0 sm:h-52" />
          <div className="relative overflow-y-auto overscroll-contain px-6 pb-7 pt-6 sm:px-8 sm:pb-8 sm:pt-8">
            <div className="flex items-start justify-between gap-4">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-500 text-white shadow-lg shadow-blue-500/30">
                <Sparkles className="h-7 w-7" aria-hidden="true" />
              </div>
              <button
                ref={billingSuccessCloseRef}
                type="button"
                data-testid="billing-success-close"
                onClick={closeBillingSuccess}
                className="rounded-full border border-white/10 bg-white/5 px-3 py-2 text-sm font-bold text-zinc-300 transition hover:bg-white/10 hover:text-white"
              >
                {t("billing.close")}
              </button>
            </div>

            <div className="mt-6 sm:mt-7">
              <p className="pb-1 text-xs font-bold uppercase leading-none tracking-[0.24em] text-blue-100">
                {billingSuccess.accessType === "founding_tester_pass"
                  ? t("billing.testerPassActivatedEyebrow")
                  : t("billing.paymentSuccessfulEyebrow")}
              </p>
              <h2 id="billing-success-title" className="mt-3 text-[2rem] font-black leading-tight tracking-tight sm:text-4xl">
                {billingSuccess.accessType === "founding_tester_pass"
                  ? t("billing.testerPassActivatedTitle")
                  : t("billing.paymentSuccessfulTitle")}
              </h2>
              <p className="mt-4 text-base leading-7 text-zinc-300">
                {formatCopy(
                  billingSuccess.accessType === "founding_tester_pass"
                    ? "billing.testerPassActivatedWelcome"
                    : "billing.paymentSuccessfulWelcome",
                  {
                  plan: billingSuccess.plan || t("billing.upgradedPlanFallback"),
                  }
                )}
              </p>
            </div>

            <div className="mt-6 grid gap-3 sm:grid-cols-3">
              <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                <p className="text-xs font-semibold text-zinc-400">{t("billing.plan")}</p>
                <p className="mt-1 text-lg font-black">
                  {billingSuccess.plan || t("billing.upgradedPlanFallback")}
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                <p className="text-xs font-semibold text-zinc-400">{t("billing.billing")}</p>
                <p className="mt-1 text-lg font-black">
                  {billingSuccess.accessType === "founding_tester_pass"
                    ? t("billing.testerPassBillingLabel")
                    : billingSuccess.interval === "annual"
                      ? t("billing.intervalAnnual")
                      : t("billing.intervalMonthly")}
                </p>
              </div>
              <div className="rounded-2xl border border-status-success-500/20 bg-status-success-500/10 p-4">
                <p className="text-xs font-semibold text-status-success-200">{t("billing.status")}</p>
                <p className="mt-1 text-lg font-black text-status-success-200">{t("billing.active")}</p>
              </div>
            </div>

            <div className="mt-6 rounded-2xl border border-blue-400/20 bg-blue-500/10 p-4 text-sm leading-6 text-blue-100">
              {billingSuccess.accessType === "founding_tester_pass"
                ? t("billing.testerPassNotice")
                : t("billing.webhookNotice")}
            </div>

            <div className="mt-7 flex flex-col gap-3 sm:flex-row">
              <button
                type="button"
                data-testid="billing-success-primary"
                onClick={closeBillingSuccess}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-2xl bg-blue-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-blue-500"
              >
                {t("billing.startTomverse")}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setBillingSuccess(null);
                  showToast(t("billing.checkPlanToast"), "info");
                }}
                className="inline-flex flex-1 items-center justify-center rounded-2xl border border-white/10 px-5 py-3 text-sm font-bold text-zinc-200 transition hover:bg-white/10 hover:text-white"
              >
                {t("billing.checkPlan")}
              </button>
            </div>
          </div>
        </div>
      </div>
    )}
    {pendingDeleteId && (
      <ConfirmDialog
        title={t("sidebar.delete")}
        description={t("sidebar.deleteConfirm")}
        detail={pendingDeleteConversation?.title}
        confirmLabel={t("sidebar.delete")}
        cancelLabel={t("auth.cancel")}
        danger
        onCancel={() => setPendingDeleteId(null)}
        onConfirm={async () => {
          const id = pendingDeleteId;
          setPendingDeleteId(null);
          await executeDelete(id);
        }}
      />
    )}
    {isCompareSummaryLoading && (
      <div className="fixed inset-0 z-[79] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
        <div
          role="status"
          data-testid="quick-comparison-loading"
          aria-live="polite"
          className="flex items-center gap-3 rounded-2xl border border-zinc-200 bg-white px-5 py-4 text-sm font-bold text-zinc-900 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
        >
          <Loader2 className="h-5 w-5 animate-spin text-blue-600" aria-hidden="true" />
          {compareSummaryStage === 0
            ? t("chat.quickDifferenceSummaryLoading")
            : t("chat.quickDifferenceSummaryLoadingStage2")}
        </div>
      </div>
    )}
    {compareSummary && (
      <div className="fixed inset-x-0 top-0 z-[130] flex h-[100dvh] items-center justify-center overflow-hidden bg-black/60 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-[max(0.75rem,env(safe-area-inset-top))] sm:p-4">
        <section
          role="dialog"
          data-testid="quick-comparison-dialog"
          aria-modal="true"
          aria-labelledby="model-comparison-title"
          aria-describedby="model-comparison-note"
          className="review-quick-summary-panel flex max-h-full w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-900"
        >
          <div className="flex shrink-0 items-start justify-between gap-4 border-b border-zinc-200 p-4 dark:border-zinc-800 sm:p-5">
            <div className="min-w-0">
              <h2 id="model-comparison-title" className="text-lg font-black text-zinc-900 dark:text-zinc-100">
                {t("chat.quickDifferenceSummary")}
              </h2>
              <p id="model-comparison-note" className="mt-1 text-sm leading-5 text-zinc-500">
                {compareSummary.cached
                  ? t("chat.quickDifferenceSummaryCachedNote")
                  : t("chat.quickDifferenceSummaryNote")}
              </p>
              <p className="mt-0.5 text-xs leading-5 text-zinc-400">
                {t("chat.aiReviewedBy")}:{" "}
                {AVAILABLE_MODELS.find((model) => model.id === compareSummary.reviewerModelId)
                  ?.name || compareSummary.reviewerModelId}
              </p>
              {/* Aggregated over every quote in the summary -- common
                  conclusions, important differences and per-model claims
                  alike -- so it belongs to the panel header, not to the
                  consensus section it used to sit inside. */}
              <SourceGroundingBadge
                className="mt-2"
                grounding={toSourceGrounding(compareSummary.result)}
                labels={{
                  label: t("chat.aiReviewSourceGroundingOverall"),
                  unavailable: t("chat.aiReviewSourceGroundingUnavailable"),
                  quotesMatched: t("chat.aiReviewSourceGroundingQuotesMatched"),
                  description: `${t("chat.aiReviewSourceGroundingDescription")}\n\n${t("chat.aiReviewSourceGroundingScopeSummary")}`,
                  infoLabel: t("chat.aiReviewSourceGroundingInfoLabel"),
                }}
                testId="quick-summary-source-grounding"
              />
            </div>
            <button
              type="button"
              onClick={() => setCompareSummary(null)}
              className="min-h-11 shrink-0 rounded-lg px-3 py-2 text-sm font-bold text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              {t("auth.cancel")}
            </button>
          </div>
          <div className="review-quick-summary-body grid min-h-0 flex-1 touch-pan-y gap-4 overflow-y-auto overscroll-contain p-4 [scrollbar-gutter:stable] sm:p-5">
            <section data-testid="quick-summary-consensus" className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 dark:border-blue-900/70 dark:bg-blue-950/30">
              <h3 className="text-sm font-bold text-blue-950 dark:text-blue-100">
                {t("chat.quickSummaryCommonConclusions")}
              </h3>
              <ul className="mt-3 grid gap-3 text-sm leading-6 text-zinc-700 dark:text-zinc-200">
                {compareSummary.result.commonConclusions.map((item, index) => (
                  <li key={`${index}-${item.text}`} className="flex gap-2">
                    <span className="mt-1 font-bold text-blue-600" aria-hidden="true">•</span>
                    <div className="min-w-0 flex-1">
                      <span>{item.text}</span>
                      <ReviewChatAction source={compareSummarySource} ready={!isCompareSummaryLoading && !isGuestMode && compareSummarySource?.scope === reviewChatSourceScope} selection={{ section: "commonConclusions", ordinal: index }} />
                      {item.citations.map((citation, citationIndex) => (
                        <QuoteBadge
                          key={`${citationIndex}:${citation.responseId}`}
                          quote={citation.quote}
                          verified={citation.verified}
                          sourceLabel={
                            quickModelNames.get(citation.responseId) || citation.responseId
                          }
                          verifiedLabel={t("chat.aiReviewQuoteVerified")}
                          unverifiedLabel={t("chat.aiReviewQuoteUnverified")}
                        />
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            </section>

            <section data-testid="quick-summary-differences" className="rounded-xl border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-950">
              <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                {t("chat.quickSummaryImportantDifferences")}
              </h3>
              {compareSummary.result.importantDifferences.length ? (
                <ol className="mt-3 grid gap-3 text-sm leading-6 text-zinc-600 dark:text-zinc-300">
                  {compareSummary.result.importantDifferences.map((item, index) => (
                    <li key={`${index}-${item.text}`} className="flex gap-3">
                      <span className="mt-1 font-bold text-zinc-400">{index + 1}.</span>
                      <div className="min-w-0 flex-1">
                        <span>{item.text}</span>
                      <ReviewChatAction source={compareSummarySource} ready={!isCompareSummaryLoading && !isGuestMode && compareSummarySource?.scope === reviewChatSourceScope} selection={{ section: "importantDifferences", ordinal: index }} />
                        {item.citations.map((citation, citationIndex) => (
                          <QuoteBadge
                            key={`${citationIndex}:${citation.responseId}`}
                            quote={citation.quote}
                            verified={citation.verified}
                            sourceLabel={
                              quickModelNames.get(citation.responseId) || citation.responseId
                            }
                            verifiedLabel={t("chat.aiReviewQuoteVerified")}
                            unverifiedLabel={t("chat.aiReviewQuoteUnverified")}
                          />
                        ))}
                      </div>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="mt-2 text-sm text-zinc-500">{t("chat.quickSummaryNoMeaningfulDifferences")}</p>
              )}
            </section>

            <section data-testid="quick-summary-model-claims">
              <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                {t("chat.quickSummaryModelClaims")}
              </h3>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {compareSummary.result.modelKeyClaims.map((assessment) => {
                  const model = compareSummary.responseMap.find(
                    (item) => item.responseId === assessment.responseId
                  );
                  return (
                    <article
                      key={assessment.responseId}
                      className="rounded-xl border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-950"
                    >
                      <h4 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                        {model?.modelName || assessment.responseId}
                      </h4>
                      <ul className="mt-2 grid gap-2 text-sm leading-6 text-zinc-600 dark:text-zinc-300">
                        {assessment.claims.map((claim, index) => (
                          <li key={`${index}-${claim.claim}`} className="flex gap-2">
                            <span className="mt-1 text-zinc-400" aria-hidden="true">•</span>
                            <div className="min-w-0 flex-1">
                              <span>{claim.claim}</span>
                              <QuoteBadge
                                quote={claim.quote}
                                verified={claim.verified}
                                sourceLabel={model?.modelName || assessment.responseId}
                                verifiedLabel={t("chat.aiReviewQuoteVerified")}
                                unverifiedLabel={t("chat.aiReviewQuoteUnverified")}
                              />
                            </div>
                          </li>
                        ))}
                      </ul>
                    </article>
                  );
                })}
              </div>
            </section>

            <section data-testid="quick-summary-verification" className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 dark:border-amber-900/70 dark:bg-amber-950/20">
              <h3 className="text-sm font-bold text-amber-950 dark:text-amber-100">
                {t("chat.quickSummaryVerificationNeeded")}
              </h3>
              {compareSummary.result.verificationNeeded.length ? (
                <ul className="mt-3 grid gap-2 text-sm leading-6 text-zinc-700 dark:text-zinc-200">
                  {compareSummary.result.verificationNeeded.map((item, index) => (
                    <li key={`${index}-${item}`} className="flex gap-2">
                      <span className="font-bold text-amber-600" aria-hidden="true">!</span>
                      <div className="min-w-0 flex-1">
                        <span>{item}</span>
                        {/* Guests never get a persisted conversationId, so
                            the per-item web check (which looks the
                            conversation up server-side) only offers itself
                            once signed in. */}
                        {currentChatId && (
                          <VerifyItemButton
                            conversationId={currentChatId}
                            item={item}
                            checkLabel={t("chat.aiReviewVerifyWithWeb")}
                            checkingLabel={t("chat.aiReviewVerifying")}
                            failedLabel={t("chat.aiReviewVerifyFailed")}
                            statusLabels={{
                              supported: t("chat.aiReviewVerifySupported"),
                              unsupported: t("chat.aiReviewVerifyUnsupported"),
                              inconclusive: t("chat.aiReviewVerifyInconclusive"),
                            }}
                          />
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-sm text-zinc-500">{t("chat.quickSummaryNoVerificationItems")}</p>
              )}
              <p className="mt-3 border-t border-amber-200 pt-3 text-xs leading-5 text-amber-900/75 dark:border-amber-900/60 dark:text-amber-100/70">
                {t("chat.quickSummaryDisclaimer")}
              </p>
            </section>
            {showGuestSaveReviewCard && (
              <section
                data-testid="guest-save-review-prompt"
                className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 dark:border-blue-900/70 dark:bg-blue-950/30"
              >
                <p className="text-sm font-bold text-blue-950 dark:text-blue-100">
                  {t("chat.guestSaveReviewTitle")}
                </p>
                <p className="mt-1 text-xs leading-5 text-zinc-600 dark:text-zinc-300">
                  {t("chat.guestSaveReviewBody")}
                </p>
                <a
                  href={guestCompareSignInHref}
                  data-testid="guest-save-review-cta"
                  onClick={() => {
                    trackProductEvent("signup_started", 1, {
                      trigger: "proactive",
                      cta_location: "guest_save_review",
                    });
                    if (mountedSurface !== "chat" && currentChatId) {
                      writePendingGuestImportIntent(currentChatId);
                    }
                  }}
                  className="mt-3 flex min-h-10 w-full items-center justify-center rounded-xl bg-blue-600 px-3 py-2 text-xs font-bold text-white hover:bg-blue-500"
                >
                  {t("chat.guestSaveReviewCta")}
                </a>
              </section>
            )}
          </div>
          <ReviewAnalysisActions source={compareSummarySource} ready={!isCompareSummaryLoading && !isGuestMode && compareSummarySource?.scope === reviewChatSourceScope}
            scope={reviewChatSourceScope} onClose={() => setCompareSummary(null)} />
        </section>
      </div>
    )}
    {showComparisonReview && (
      // Identity and conversation remount the dialog; a newly finished answer
      // does not. It only refreshes the setup step (sourceRevision), so a run
      // in flight or a result being read survives the panels finishing.
      <ComparisonReviewDialog key={JSON.stringify([identityKey, currentChatId])}
        sourceRevision={reviewResultRevision}
        conversationId={isGuestMode ? null : currentChatId ?? null}
        guestSource={guestReviewSource}
        readGuestSource={isGuestMode ? readGuestComparisonTurn : undefined}
        open
        onClose={() => setShowComparisonReview(false)}
        onCompleted={() => {
          if (isGuestMode) {
            // The trial slot is spent, so re-read the server's own count
            // rather than decrementing a local copy of it.
            refreshGuestUsage();
            maybeShowGuestSaveReviewCard();
            return;
          }
          maybeShowValueUpgradePrompt("ai_review");
        }}
        onSignIn={() => {
          setShowComparisonReview(false);
          setShowGuestSignInPrompt(true);
        }}
      />
    )}
    {pendingRemoveModelId && (
      <ConfirmDialog
        title={t("chat.closeModelPanel")}
        description={t("sidebar.closePanel")}
        detail={pendingRemoveModel?.name || pendingRemoveModelId}
        confirmLabel={t("chat.closeModelPanel")}
        cancelLabel={t("auth.cancel")}
        danger
        onCancel={() => setPendingRemoveModelId(null)}
        onConfirm={async () => {
          const id = pendingRemoveModelId;
          setPendingRemoveModelId(null);
          await executeRemoveModel(id);
        }}
      />
    )}
    {pendingRevokeShareId && (
      <ConfirmDialog
        title={t("sidebar.revokeShare")}
        description={t("sidebar.revokeShareConfirm")}
        detail={pendingRevokeConversation?.title}
        confirmLabel={t("sidebar.revokeShare")}
        cancelLabel={t("auth.cancel")}
        onCancel={() => setPendingRevokeShareId(null)}
        onConfirm={async () => {
          const id = pendingRevokeShareId;
          setPendingRevokeShareId(null);
          await executeRevokeShare(id);
        }}
      />
    )}
    {unlockDialog && (
      <div className="fixed inset-0 z-[130] flex items-center justify-center bg-black/60 p-4">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const password = unlockDialog.password.trim();
            if (!password) return;
            void submitUnlock(unlockDialog.id, password);
          }}
          className="w-full max-w-sm rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900"
        >
          <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-100">
            {t("sidebar.unlock")}
          </h2>
          <p className="mt-2 text-sm text-zinc-500">{t("sidebar.askPassword")}</p>
          <input
            autoFocus
            type="password"
            value={unlockDialog.password}
            onChange={(event) =>
              setUnlockDialog({ ...unlockDialog, password: event.target.value, error: "" })
            }
            className="mt-4 h-11 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm font-medium text-zinc-900 outline-none focus:border-blue-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100"
          />
          {unlockDialog.error && (
            <p className="mt-2 text-xs font-medium text-red-500">{unlockDialog.error}</p>
          )}
          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setUnlockDialog(null)}
              className="rounded-lg px-4 py-2 text-sm font-semibold text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              {t("auth.cancel")}
            </button>
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500"
            >
              {t("auth.ok")}
            </button>
          </div>
        </form>
      </div>
    )}
    {lockedSelectDialog && (
      <div className="fixed inset-0 z-[130] flex items-center justify-center bg-black/60 p-4">
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            const password = lockedSelectDialog.password.trim();
            if (!password) return;
            try {
              const verifyRes = await fetch(`/api/conversations/${lockedSelectDialog.id}/verify`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ password }),
              });
              const verifyData = await verifyRes.json();
              if (!verifyData.success) {
                setLockedSelectDialog({
                  ...lockedSelectDialog,
                  password: "",
                  error: verifyData.code === "LOCK_RATE_LIMITED"
                    ? t("sidebar.lockRateLimited")
                    : t("sidebar.wrongPassword"),
                });
                return;
              }
              const id = lockedSelectDialog.id;
              setLockedSelectDialog(null);
              await handleSelectConversation(id, true);
            } catch (error) {
              console.error("conversation unlock verify failed:", error);
            }
          }}
          className="w-full max-w-sm rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900"
        >
          <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-100">
            {t("sidebar.unlock")}
          </h2>
          <p className="mt-2 text-sm text-zinc-500">{t("sidebar.askPassword")}</p>
          <input
            autoFocus
            type="password"
            value={lockedSelectDialog.password}
            onChange={(event) =>
              setLockedSelectDialog({
                ...lockedSelectDialog,
                password: event.target.value,
                error: "",
              })
            }
            className="mt-4 h-11 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm font-medium text-zinc-900 outline-none focus:border-blue-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100"
          />
          {lockedSelectDialog.error && (
            <p className="mt-2 text-xs font-medium text-red-500">{lockedSelectDialog.error}</p>
          )}
          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                settleInitialConversationHandoff(lockedSelectDialog.id);
                setLockedSelectDialog(null);
              }}
              className="rounded-lg px-4 py-2 text-sm font-semibold text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              {t("auth.cancel")}
            </button>
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500"
            >
              {t("auth.ok")}
            </button>
          </div>
        </form>
      </div>
    )}
    </ChatArtifactWorkspaceProvider>
    </GeneratedArtifactRevisionContext.Provider>
    </WebSearchBackendReadinessProvider>
    </ReviewChatHandoffProvider>
    </ProjectChatScopeProvider>
    </AvailableCreditsProvider>
  );
}
