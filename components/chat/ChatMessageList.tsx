"use client";

import { reasoningEffortCopy } from "@/lib/reasoningEffortCopy";
import { ContinuationReceipt } from "@/components/continuations/ContinuationReceipt";
import {
  Fragment,
  useCallback,
  useEffect,
  memo,
  useLayoutEffect,
  useMemo,
  useContext,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { ResearchPreviewRunCard } from "@/components/chat/ResearchPreviewRunCard";
import { webResearchPreviewRuns, researchRunMessage } from "@/lib/researchPreviewRunClient";
import { McpProgressNotice } from "@/components/plugins/McpProgressNotice";
import ReactMarkdown from "react-markdown";
import type { Components, ExtraProps, Options as MarkdownOptions } from "react-markdown";
import type { ComponentPropsWithoutRef, MouseEventHandler, ReactNode } from "react";
import { AnswerMarkdown } from "@tomverse/chat-ui";
import rehypeHighlight from "rehype-highlight";
import { ANSWER_MATH_REHYPE_PLUGIN, ANSWER_REMARK_PLUGINS } from "@/components/chat/answerMathPlugins";
import {
  ANSWER_RENDER_FINAL,
  ANSWER_RENDER_STREAMING,
  AnswerRenderContext,
  MermaidDiagram,
} from "@/components/chat/MermaidDiagram";
import { chatTurnToolsCopy } from "@/locales/chatTurnTools";
import { chatAnswerSurfaceCopy } from "@/locales/chatAnswerSurface";
import { AnswerQuoteButton } from "@/components/chat/AnswerQuoteButton";
import { AnswerTurnActions } from "@/components/chat/AnswerTurnActions";
import { AnswerCreditsLabel } from "@/components/chat/AnswerCreditsLabel";
import { UserTurnEditor } from "@/components/chat/UserTurnEditor";
import { useAnswerReadyNotice } from "@/components/chat/useAnswerReadyNotice";
import { useSupersededIds } from "@/components/chat/useSupersededIds";
import { canEditQuestion, lastReplaceableTurn } from "@/lib/chatSupersededTurns";
import { prepareMathMarkdown } from "@/lib/chatMathDelimiters";
import { isMathPre, mermaidSourceFromPre } from "@/lib/chatMermaidBlock";
import { chartSpecFromPre } from "@/lib/chatChart";
import { ChatChart } from "@/components/chat/ChatChart";
import { flashcardSpecFromPre, quizSpecFromPre } from "@/lib/chatStudy";
import { ChatQuiz } from "@/components/chat/ChatQuiz";
import { ChatFlashcards } from "@/components/chat/ChatFlashcards";
import {
  ArrowDown,
  Bot,
  Braces,
  Columns3,
  Check,
  CircleAlert,
  Copy,
  File as FileIcon,
  FileText,
  FileWarning,
  Image as ImageIcon,
  Paperclip,
  Presentation,
  RotateCcw,
  Sheet,
  Square,
  UserRound,
} from "lucide-react";
import { Message, type ChatAttachment } from "@/components/chat/types";
import { providerLabel } from "@/components/imports/importFormatting";
import { externalProviderBrand } from "@/lib/externalProviderBranding";
import { AutoRoutedByBadge } from "@/components/chat/AutoRoutedByBadge";
import { ChatReasoningPanel, chatMessageReasoning } from "@/components/chat/ChatReasoningPanel";
import { AutoRewriteDisclosure } from "@/components/chat/AutoRewriteDisclosure";
import { ModelLogo } from "@/components/chat/ModelLogo";
import { CodeBlockPreview } from "@/components/chat/CodeBlockPreview";
import { CodeBlockStreamingScope } from "@/components/chat/ChatArtifactWorkspaceContext";
import { useLanguage } from "@/components/LanguageProvider";
import { helpCentreHref } from "@/lib/localizedHelpHref";
import { ChatImageTurnCard } from "@/components/chat/ChatImageTurnCard";
import { SearchCitationList } from "@/components/chat/SearchCitationList";
import { moreSourcesLabel } from "@/locales/sourceDisclosure";
import { citationsOutsideResearchBody } from "@/lib/researchCitationDisplay";
import { imageModelOwner } from "@/lib/imageModelRegistry";
import { useImageModelCatalog } from "@/components/images/ImageModelCatalogProvider";
import { useModelCatalog } from "@/components/ModelCatalogProvider";
import { FeedbackButton } from "@/components/chat/FeedbackButton";
import { AnswerRatingButtons } from "@/components/chat/AnswerRatingButtons";
import { ProjectAnswerSources } from "@/components/projects/ProjectAnswerSources";
import { ProjectSaveToProject } from "@/components/projects/ProjectSaveToProject";
import {
  GeneratedArtifactList,
  GeneratedArtifactPending,
} from "@/components/chat/GeneratedArtifactCard";
import { writePendingGuestImportIntent } from "@/lib/guestImport";
import {
  nextModeForUserScroll,
  type ChatScrollMode,
} from "@/lib/chatAutoScroll";
import { decideWebSearchBadge } from "@/lib/webSearchStatusBadge";
import { knowledgeExcerptCountToShow } from "@/lib/answerContextDisclosure";
import { recoveryPromptsForMessages } from "@/lib/chatTranscriptRecovery";
import { splitInlineCode, splitUserMessageSegments } from "@/lib/userMessageSegments";
import { CHAT_CONCURRENCY_ERROR_CODES } from "@/lib/chatConcurrencyCore";
import { useChatConcurrencySlot } from "@/components/chat/useChatConcurrencySlot";
import {
  chatProductUiCopy,
  localizedProductHref,
  type ChatWorkspaceProduct,
} from "@/lib/chatProductUiCopy";
import {
  isPreviewableAttachmentMediaType,
  messageAttachmentPreviewUrl,
} from "@/lib/messageAttachmentPreview";

type ChatMessageListProps = {
  onResearchMessage?: (message: Message) => void;
  transcriptFooter?: ReactNode;
  messages: Message[];
  onRetryLast?: () => void;
  /** Chat restores this message's question to the composer; never dispatches. */
  onRestoreQuestion?: (messageId: string) => void;
  /**
   * Chat: send this failed reply's question again as it was. Offered only for
   * a question without files; restoring stays the way to edit it first.
   */
  onRetryQuestion?: (messageId: string) => void;
  /** Chat: open the model picker from a failed reply. */
  onChooseAnotherModel?: MouseEventHandler<HTMLButtonElement>;
  /**
   * Chat: ask the newest finished answer's question again as a new turn
   * (the ordinary send path: checked and charged like any question).
   */
  onRegenerateAnswer?: () => void;
  /** Chat: send an edited copy of the newest question (text only). */
  onEditLastQuestion?: (text: string) => void;
  /** Chat: selecting text in an answer offers to quote it into the composer. */
  enableQuote?: boolean;
  /**
   * Chat: open this answer's question as a new Review draft
   * (lib/chatReviewHandoff.ts). Never sends, never changes this conversation.
   */
  onCompareInReview?: (messageId: string) => void;
  compareRequiresCompleted?: boolean;
  /**
   * Chat: start a new conversation holding the turns up to this answer
   * (lib/chatConversationBranch.ts). Resolves when the attempt is over; on
   * success the page has already moved to the new conversation.
   */
  onBranchFromAnswer?: (messageId: string) => Promise<void>;
  /**
   * Chat, signed in: show under each answer the credits it was actually
   * charged (`Message.settledCredits`, lib/chatAnswerCreditsCore.ts). Off in
   * Review and for guests, whose answers never carry the figure anyway.
   */
  showAnswerCredits?: boolean;
  onRetryWithoutAttachments?: () => void;
  /**
   * Re-sends the last prompt with a set of already-missing stored files
   * acknowledged.
   *
   * Distinct from `onRetryWithoutAttachments`, which drops this turn's own
   * attachments. This one keeps every reference and only tells the server that
   * these specific files may be skipped for one request; nothing is deleted
   * and no stored message changes.
   */
  onContinueWithoutUnavailableAttachments?: (attachmentIds: string[]) => void;
  /**
   * Sends the refused question again, in place of this concurrency-refused
   * turn. Offered in both Chat and Review: the refusal happened before any
   * provider or reservation, so unlike a transport failure there is no chance
   * the original answer is still running or billed.
   */
  onRetryConcurrency?: (assistantMessageId: string) => void;
  onRequestCloseModel?: MouseEventHandler<HTMLButtonElement>;
  hasMultipleActiveModels?: boolean;
  currentModelId?: string | null;
  currentPlan?: string | null;
  isGuestMode?: boolean;
  /** Product that owns sign-in and generated-artifact return actions. */
  currentProduct?: ChatWorkspaceProduct;
  currentChatId?: string | null;
  /** The legacy Review trial can be imported; Guest Chat stays browser-local. */
  guestImportAvailable?: boolean;
  // This panel's own in-flight state (not the other panels'), used to show
  // "connecting" vs "generating" on the message currently streaming in --
  // distinct from msg.status, which doesn't tell "still streaming" apart
  // from "finished normally".
  isSending?: boolean;
  /** True while a retry/follow-up is awaiting its pre-send persistence gate. */
  isSendPreparing?: boolean;
  /** The question just sent, shown until its real turn lands (`SendEchoTurn`). */
  sendEcho?: SendEcho | null;
  // Aborts only this panel's in-flight request, distinct from the shell's
  // "stop all" button.
  onStopGenerating?: () => void;
  /**
   * The imported half of a continued conversation, if this conversation has
   * one: how many turns are still above the loaded window, and how to ask for
   * them.
   *
   * The messages themselves arrive in `messages`, already at the front --
   * they are part of the conversation, not a section beside it. What is left
   * here is only what a *timeline* cannot express: that there is more history
   * above the top, and the separator that marks where Tomverse takes over.
   */
  importedTranscript?: {
    contextCard?: React.ReactNode;
    /** What the snapshot is: readable, deleted, or behind its own lock. */
    status: "available" | "deleted" | "locked";
    /** One of `EXTERNAL_IMPORT_PROVIDERS`, from the bridge. */
    provider: string;
    /** When the snapshot was imported, ISO-8601. */
    importedAt: string;
    /** How many imported turns precede the loaded window. */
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
    /**
     * "Compare in Review" on a Chat continuation: starts a Review fork of the
     * same original. Absent on every other screen.
     */
    compareInReview?: { onPress: () => void; pending: boolean; error: string | null };
  };
};
type MarkdownCodeProps = ComponentPropsWithoutRef<"code"> & ExtraProps;

// Codes where the fix is changing what's being asked for (fewer/cheaper
// models, a different model) rather than repeating the same request.
const QUOTA_ERROR_CODES = new Set([
  "CREDIT_BALANCE_INSUFFICIENT",
  "CREDIT_COST_ALLOWANCE_INSUFFICIENT",
  "PLAN_ENTITLEMENT_EXHAUSTED",
  "PLAN_DAILY_CREDIT_LIMIT_REACHED",
  "CHAT_QUOTA_EXCEEDED",
  "FREE_PRO_MODEL_QUOTA_EXCEEDED",
  "OPERATIONAL_COST_GUARDRAIL_TRIGGERED",
  "PROVIDER_BUDGET_EXHAUSTED",
  // Retired codes, still classified so a response cached from an older
  // deployment keeps offering the "change what you asked for" affordances.
  "INTERNAL_DAILY_COST_SAFETY_LIMIT",
  "INTERNAL_MONTHLY_COST_SAFETY_LIMIT",
  "PROVIDER_DAILY_SPEND_LIMIT_REACHED",
  "PROVIDER_SPEND_LIMIT_REACHED",
]);

type ErrorCategory = "quota" | "model_retired" | "attachment" | "concurrency" | "generic";

const classifyError = (message: Message): ErrorCategory => {
  if (message.errorCode === "MODEL_RETIRED") return "model_retired";
  // Not quota: another model is refused the same way, and the fix is waiting
  // for a running answer, not changing what was asked for.
  if (message.errorCode && CHAT_CONCURRENCY_ERROR_CODES.has(message.errorCode)) {
    return "concurrency";
  }
  if (message.errorCode && QUOTA_ERROR_CODES.has(message.errorCode)) return "quota";
  if (message.errorHadAttachments && isFileParsingError(message.recoveryNotice ?? message.content)) return "attachment";
  return "generic";
};

const getAttachmentLabel = (attachment: ChatAttachment) => {
  const extension = attachment.name.split(".").pop();
  return extension && extension !== attachment.name
    ? extension.toUpperCase()
    : attachment.mediaType.split("/").pop()?.toUpperCase() || "FILE";
};

const getAttachmentIcon = (attachment: ChatAttachment) => {
  if (attachment.mediaType.startsWith("image/")) {
    return <ImageIcon className="h-5 w-5" />;
  }
  if (attachment.mediaType === "application/json") {
    return <Braces className="h-5 w-5" />;
  }
  if (
    attachment.mediaType === "text/csv" ||
    attachment.mediaType.includes("spreadsheet") ||
    attachment.mediaType.includes("opendocument.spreadsheet")
  ) {
    return <Sheet className="h-5 w-5" />;
  }
  if (
    attachment.mediaType.includes("presentation") ||
    attachment.mediaType.includes("opendocument.presentation")
  ) {
    return <Presentation className="h-5 w-5" />;
  }
  if (
    attachment.mediaType === "application/pdf" ||
    attachment.mediaType.startsWith("text/")
  ) {
    return <FileText className="h-5 w-5" />;
  }
  return <FileIcon className="h-5 w-5" />;
};

const hasImagePreview = (attachment: ChatAttachment) =>
  attachment.mediaType.startsWith("image/") &&
  typeof attachment.data === "string" &&
  (attachment.data.startsWith("data:image/") || attachment.data.startsWith("blob:"));

/**
 * Where a sent picture's thumbnail comes from.
 *
 * The tab that sent it still holds a local preview and uses it. A reloaded
 * conversation, or one opened again from the sidebar, has only the saved row,
 * so a raster image is asked for by its opaque id from the owner-only preview
 * route (docs/policy/user-attachment-persistence.md section 5.1). Anything else
 * -- a document, a guest file, a file storage lost -- keeps its icon.
 */
const sentAttachmentPreviewSource = (attachment: ChatAttachment): string | null => {
  if (attachment.unavailableAt) return null;
  if (hasImagePreview(attachment)) return attachment.data ?? null;
  if (attachment.attachmentId && isPreviewableAttachmentMediaType(attachment.mediaType)) {
    return messageAttachmentPreviewUrl(attachment.attachmentId);
  }
  return null;
};

/**
 * One file card in a sent message.
 *
 * A file whose bytes object storage no longer holds keeps its card. The name
 * stays, the type stays, the message stays -- what the person sent is part of
 * this conversation whether or not the bytes survived, and a card that quietly
 * vanished would leave them asking about a document neither side can name
 * (docs/policy/user-attachment-persistence.md §11). What changes is that it
 * stops pretending: no thumbnail, a stated reason, and an accessible name that
 * carries the state rather than only the colour.
 *
 * A thumbnail that fails to load falls back to the same icon card, so a
 * storage hiccup costs the picture and nothing else.
 */
function SentAttachmentCard({ attachment }: { attachment: ChatAttachment }) {
  const { t } = useLanguage();
  const previewSource = sentAttachmentPreviewSource(attachment);
  const [failedSource, setFailedSource] = useState<string | null>(null);
  const isUnavailable = Boolean(attachment.unavailableAt);
  const showImagePreview = Boolean(previewSource) && previewSource !== failedSource;
  return (
    <div
      data-testid={
        isUnavailable ? "chat-attachment-card-unavailable" : "chat-attachment-card"
      }
      data-attachment-unavailable={isUnavailable ? "true" : undefined}
      className={
        showImagePreview
          ? "relative h-20 w-20 overflow-hidden rounded-xl border border-white/20 bg-white/10 shadow-sm"
          : `flex h-16 min-w-52 max-w-64 items-center gap-3 rounded-xl border py-2 pl-2 pr-3 shadow-sm backdrop-blur ${
              isUnavailable
                ? "border-dashed border-amber-200/60 bg-white/5"
                : "border-white/15 bg-white/10"
            }`
      }
      title={
        isUnavailable
          ? `${attachment.name} — ${t("chat.attachmentUnavailableBadge")}`
          : attachment.name
      }
    >
      {showImagePreview && previewSource ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          data-testid="chat-attachment-thumbnail"
          src={previewSource}
          alt={attachment.name}
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover"
          onError={() => setFailedSource(previewSource)}
        />
      ) : (
        <>
          <span
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ring-1 ring-white/10 ${
              isUnavailable ? "bg-white/10 text-amber-100" : "bg-white/15 text-white"
            }`}
            aria-hidden="true"
          >
            {isUnavailable ? (
              <FileWarning className="h-5 w-5" />
            ) : (
              getAttachmentIcon(attachment)
            )}
          </span>
          <span className="flex min-w-0 flex-col text-left">
            <span className="truncate text-sm font-semibold text-white">
              {attachment.name}
            </span>
            <span
              className={
                isUnavailable
                  ? "truncate text-[11px] font-semibold text-amber-100"
                  : "text-[11px] font-semibold text-blue-100/80"
              }
            >
              {isUnavailable
                ? t("chat.attachmentUnavailableBadge")
                : getAttachmentLabel(attachment)}
            </span>
          </span>
        </>
      )}
    </div>
  );
}

const isFileParsingError = (content: string) => {
  const normalized = content.toLowerCase();
  return (
    normalized.includes("pdf") ||
    normalized.includes("office") ||
    normalized.includes("unsupported") ||
    normalized.includes("invalid")
  );
};

type MarkdownPreProps = ComponentPropsWithoutRef<"pre"> & ExtraProps;

/**
 * A markdown code block with its own copy control.
 *
 * Declared here at module scope rather than inline in `ReactMarkdown`'s
 * `components` map on purpose. A component written inside that map is a new
 * function -- a new element *type* -- on every render, so React unmounts the
 * old subtree and mounts a fresh one each time: the "copied" tick would be
 * wiped by the very next streamed chunk, or by any parent re-render. Given a
 * stable type, each block keeps its own state for as long as it is on screen.
 */
function MarkdownCodeBlock({ children, node }: MarkdownPreProps) {
  const { t, lang } = useLanguage();
  const answerRender = useContext(AnswerRenderContext);
  const preRef = useRef<HTMLPreElement | null>(null);
  const [copied, setCopied] = useState(false);
  const copiedResetRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copiedResetRef.current) clearTimeout(copiedResetRef.current);
    };
  }, []);

  const copyCode = async () => {
    const element = preRef.current;
    if (!element) return;
    // Read the rendered text, not `children`: rehype-highlight has already
    // split the code into nested <span>s, so anything derived from the React
    // children (`String(children)`, a join of the leaves) returns markup
    // artefacts instead of code. The copy button is a sibling of the <pre>,
    // never a child, so nothing but the code itself is in here.
    //
    // mdast-util-to-hast ends every code block with the one newline that
    // closes it for display; the author did not type it, so exactly that one
    // is dropped -- and only if it is there. A blank line the author did
    // write before it survives, as does every newline inside the block.
    const code = (element.textContent ?? "").replace(/\r?\n$/, "");
    try {
      await navigator.clipboard.writeText(code);
    } catch (error) {
      console.error("Failed to copy code block:", error);
      return;
    }
    if (copiedResetRef.current) clearTimeout(copiedResetRef.current);
    setCopied(true);
    copiedResetRef.current = setTimeout(() => setCopied(false), 1_500);
  };

  // The success state has to reach the accessible name as well as the icon --
  // a keyboard or screen reader user gets no result at all from a glyph swap.
  // Reusing the existing `responseCopied` string keeps one wording for "the
  // clipboard now holds this", and adds no second `role="status"` inside the
  // transcript (which would make the app's own toast assertions ambiguous).
  const label = copied ? t("chat.responseCopied") : t("chat.copyCode");

  // A display formula is rendered by KaTeX inside a <pre>; it is not code.
  if (isMathPre(node)) return <>{children}</>;

  const codeBlock = (
    <div className="relative mb-3 last:mb-0">
      {/*
        UX-031, same reasoning as the table above: a long line of code scrolls
        sideways and nothing inside a <pre> can take focus.

        The extra top padding is what the button sits in. The button is a
        sibling of the <pre> rather than a child, so scrolling the code
        sideways does not carry it off the edge, and `textContent` above stays
        the code alone.
      */}
      <pre
        ref={preRef}
        className="overflow-x-auto rounded-lg bg-zinc-950 px-3 pb-3 pt-11 text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 [&>code]:block [&>code]:rounded-none [&>code]:bg-transparent [&>code]:p-0 [&>code]:text-zinc-100"
        tabIndex={0}
        role="region"
        aria-label={t("chat.markdownCodeRegion")}
      >
        {children}
      </pre>
      <CodeBlockPreview preRef={preRef}>{children}</CodeBlockPreview>
      {/*
        The icon stays small, but the touch target does not: `before:-inset-2`
        grows the hit area of the 28px button to 44x44. Offset by the same 8px
        it is inset from the corner, that square ends flush with the block's
        top and right edges -- a full-size target that still cannot be hit
        from outside the code block it belongs to.
      */}
      <button
        type="button"
        data-testid="chat-code-copy-button"
        onClick={() => void copyCode()}
        title={label}
        aria-label={label}
        className="absolute right-2 top-2 inline-flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 transition-colors before:absolute before:-inset-2 before:content-[''] hover:bg-zinc-800 hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      >
        {copied ? (
          <Check className="h-3.5 w-3.5" aria-hidden="true" />
        ) : (
          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
        )}
      </button>
    </div>
  );

  // Only inside an assistant answer, and only the block's own source: the
  // code block above stays as the fallback for every way a diagram can fail.
  const mermaidSource = answerRender ? mermaidSourceFromPre(node) : null;
  if (mermaidSource) {
    return (
      <MermaidDiagram source={mermaidSource} fallback={codeBlock} label={chatTurnToolsCopy[lang].mermaidDiagram} />
    );
  }
  // A `chart` block whose JSON spec validates; anything else stays code.
  const chartSpec = answerRender ? chartSpecFromPre(node) : null;
  if (chartSpec) return <ChatChart spec={chartSpec} fallback={codeBlock} />;
  // `quiz` and `flashcards` blocks, the same way: valid and final, or code.
  const quizSpec = answerRender ? quizSpecFromPre(node) : null;
  if (quizSpec) return <ChatQuiz spec={quizSpec} fallback={codeBlock} />;
  const flashcardSpec = answerRender ? flashcardSpecFromPre(node) : null;
  if (flashcardSpec) return <ChatFlashcards spec={flashcardSpec} fallback={codeBlock} />;
  return codeBlock;
}

/** Stable map: an inline one would remount each code block on every render. */
const USER_CODE_COMPONENTS = {
  pre: MarkdownCodeBlock,
  code: ({ children, className, ...props }: MarkdownCodeProps) => (
    <code {...props} className={className}>
      {children}
    </code>
  ),
};

/*
  The answer's markdown components, declared once at module scope.

  They used to be written inline in the `components` prop, which made every
  entry a new function -- a new element *type* -- on each render of the list.
  React unmounts and remounts a subtree whose type changed, so any parent
  re-render (a keystroke in the composer, a streamed chunk of a different
  answer) rebuilt every list item, table and quote on screen, and with them
  the code blocks nested inside: an opened preview closed, the copied tick
  vanished, and a Mermaid diagram was drawn again. A stable type is updated in
  place. Entries that need the language read it from context themselves.
*/
function AnswerTable({ children }: ComponentPropsWithoutRef<"table"> & ExtraProps) {
  const { t } = useLanguage();
  return (
    // The wrapper scrolls the table itself; without it a wide table forces the
    // whole message list to scroll sideways.
    // UX-031. A scroll container with nothing focusable in it cannot be
    // scrolled by keyboard at all -- there is no way to reach the right-hand
    // columns of a wide table without a pointer. `tabIndex={0}` makes the
    // region itself a stop so the arrow keys reach it, and the role and name
    // stop it being an unlabelled stop.
    <div
      className="mb-3 max-w-full overflow-x-auto last:mb-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      tabIndex={0}
      role="region"
      aria-label={t("chat.markdownTableRegion")}
    >
      <table className="w-full border-collapse text-left text-[0.95em]">{children}</table>
    </div>
  );
}

// Never put model-controlled image URLs in `src`. Retrieved pages and
// attachments can prompt-inject a model into embedding prior chat text in a
// tracking URL; a normal <img> would send it without a click.
function AnswerBlockedImage({ alt }: ComponentPropsWithoutRef<"img"> & ExtraProps) {
  const { t } = useLanguage();
  return (
    <span
      className="inline-flex rounded-md border border-zinc-300 bg-zinc-100 px-2 py-1 text-xs text-zinc-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
      role="note"
    >
      {t("chat.markdownImageBlocked")}
      {alt ? `: ${alt}` : ""}
    </span>
  );
}

function AnswerCode({ children, className, ...props }: MarkdownCodeProps) {
  // KaTeX output (lib/chatMathDelimiters.ts): a formula, not a code span, so
  // none of the inline-code chrome.
  if (className?.includes("language-math")) {
    return className.includes("math-display") ? (
      <div className="mb-3 max-w-full last:mb-0">{children}</div>
    ) : (
      <span>{children}</span>
    );
  }
  return (
    <code
      {...props}
      className={`rounded bg-zinc-200 px-1 py-0.5 text-[0.9em] text-zinc-800 dark:bg-zinc-800 dark:text-zinc-100 ${className || ""}`}
    >
      {children}
    </code>
  );
}

const ANSWER_MARKDOWN_COMPONENTS: Components = {
  /*
    UI-026. No `whitespace-pre-wrap` here. CommonMark collapses a single
    newline inside a paragraph into a space, but react-markdown leaves that
    newline in the text node -- so preserving whitespace turned every soft wrap
    the model happened to emit into a hard line break, and any run of spaces
    into visible gaps. The user's own message below still preserves whitespace,
    because that text is not markdown and was typed the way it reads.
  */
  p: ({ children }) => <p className="mb-3 last:mb-0">{children}</p>,
  ul: ({ children }) => <ul className="mb-3 list-disc pl-5 last:mb-0">{children}</ul>,
  ol: ({ children }) => <ol className="mb-3 list-decimal pl-5 last:mb-0">{children}</ol>,
  li: ({ children }) => <li className="mb-1">{children}</li>,
  // Tailwind's preflight resets headings to `font-size: inherit; font-weight:
  // inherit` and zeroes every border, so without these overrides a model's
  // "## Heading" rendered pixel-identical to a paragraph and GFM tables came
  // out borderless and unpadded.
  h1: ({ children }) => <h1 className="mb-2 mt-4 text-[1.35em] font-bold leading-snug first:mt-0">{children}</h1>,
  h2: ({ children }) => <h2 className="mb-2 mt-4 text-[1.2em] font-bold leading-snug first:mt-0">{children}</h2>,
  h3: ({ children }) => <h3 className="mb-2 mt-3 text-[1.08em] font-bold leading-snug first:mt-0">{children}</h3>,
  h4: ({ children }) => <h4 className="mb-1.5 mt-3 text-[1em] font-bold leading-snug first:mt-0">{children}</h4>,
  h5: ({ children }) => <h5 className="mb-1.5 mt-3 text-[0.95em] font-bold uppercase tracking-wide first:mt-0">{children}</h5>,
  h6: ({ children }) => <h6 className="mb-1.5 mt-3 text-[0.9em] font-bold uppercase tracking-wide first:mt-0">{children}</h6>,
  blockquote: ({ children }) => (
    <blockquote className="mb-3 border-l-2 border-zinc-300 pl-3 italic text-zinc-600 last:mb-0 dark:border-zinc-600 dark:text-zinc-300">
      {children}
    </blockquote>
  ),
  hr: () => <hr className="my-4 border-t border-zinc-200 dark:border-zinc-700" />,
  table: AnswerTable,
  th: ({ children }) => (
    <th className="border border-zinc-300 bg-zinc-100 px-2 py-1 font-bold dark:border-zinc-600 dark:bg-zinc-800">
      {children}
    </th>
  ),
  td: ({ children }) => (
    <td className="border border-zinc-300 px-2 py-1 align-top dark:border-zinc-600">{children}</td>
  ),
  // Block code, with its own copy control (see MarkdownCodeBlock).
  pre: MarkdownCodeBlock,
  code: AnswerCode,
  a: ({ children, href }) => (
    <a href={href} target="_blank" rel="noreferrer" className="text-blue-600 dark:text-blue-400 underline">
      {children}
    </a>
  ),
  img: AnswerBlockedImage,
};

const ANSWER_REHYPE_PLUGINS: NonNullable<MarkdownOptions["rehypePlugins"]> = [
  rehypeHighlight,
  ANSWER_MATH_REHYPE_PLUGIN,
];

/**
 * One answer's markdown. Memoised on the text alone, so parsing, KaTeX and
 * highlighting run again only for the answer whose text changed -- the one
 * streaming -- and not for every answer on screen each time the list renders.
 */
export const AnswerMarkdownBody = memo(function AnswerMarkdownBody({ content }: { content: string }) {
  return (
    <AnswerMarkdown
      remarkPlugins={ANSWER_REMARK_PLUGINS}
      rehypePlugins={ANSWER_REHYPE_PLUGINS}
      components={ANSWER_MARKDOWN_COMPONENTS}
    >
      {prepareMathMarkdown(content)}
    </AnswerMarkdown>
  );
});

/**
 * A user's own message: text exactly as typed, with only code lifted out
 * (lib/userMessageSegments.ts). The code goes through the same code block as
 * an answer, so it gets the same copy control and, for a fence that names its
 * language, the same highlighting. The message text itself is never altered.
 */
function UserMessageContent({ content }: { content: string }) {
  const segments = useMemo(() => splitUserMessageSegments(content), [content]);
  return (
    <>
      {segments.map((segment, index) => {
        if (segment.kind === "code") {
          // A fence longer than any backtick run inside, so the code cannot
          // close it early.
          const longestRun = Math.max(
            2,
            ...(segment.code.match(/`+/g) ?? []).map((run) => run.length)
          );
          const fence = "`".repeat(longestRun + 1);
          return (
            <div key={index} data-testid="user-message-code" className="mb-3 min-w-0 text-left last:mb-0">
              <ReactMarkdown
                rehypePlugins={[rehypeHighlight]}
                components={USER_CODE_COMPONENTS}
              >
                {`${fence}${segment.language ?? ""}\n${segment.code}\n${fence}`}
              </ReactMarkdown>
            </div>
          );
        }
        return (
          <p key={index} className="mb-3 whitespace-pre-wrap last:mb-0">
            {splitInlineCode(segment.text).map((part, partIndex) =>
              part.kind === "code" ? (
                <code
                  key={partIndex}
                  className="rounded bg-white/20 px-1 py-0.5 font-mono text-[0.9em]"
                >
                  {part.text}
                </code>
              ) : (
                part.text
              )
            )}
          </p>
        );
      })}
    </>
  );
}

function TypingIndicator({ label }: { label?: string }) {
  return (
    // The three bouncing dots are purely visual: without a text alternative,
    // assistive technology has no way to tell that a model is generating a
    // response. The announcement itself comes from the dedicated live region in
    // ChatMessageList, so no role is needed (and adding one would make existing
    // getByRole("status") toast assertions ambiguous).
    <div className="flex items-center gap-1 py-1">
      {label ? <span className="sr-only">{label}</span> : null}
      <span aria-hidden="true" className="h-2 w-2 animate-bounce rounded-full bg-zinc-400 motion-reduce:animate-none dark:bg-zinc-500 [animation-delay:-0.2s]" />
      <span aria-hidden="true" className="h-2 w-2 animate-bounce rounded-full bg-zinc-400 motion-reduce:animate-none dark:bg-zinc-500 [animation-delay:-0.1s]" />
      <span aria-hidden="true" className="h-2 w-2 animate-bounce rounded-full bg-zinc-400 motion-reduce:animate-none dark:bg-zinc-500" />
    </div>
  );
}

/** What a send echo shows; see `SendEchoTurn`. */
export type SendEcho = { text: string; attachmentCount: number };
/** A send echo and the conversation selection it was pressed in. */
export type PendingSendEcho = { ticket: number; echo: SendEcho };

/**
 * The question the user just sent, drawn the moment they press send.
 *
 * Before a turn reaches this list it can wait seconds on work the screen used
 * not to show: the image-intent and Review routing model calls, creating the
 * conversation, saving the question. Nothing moved in that time, so people
 * pressed send again. This is only a picture of the question -- it carries no
 * id, no actions and is never persisted -- and it is replaced by the real user
 * row as soon as the send hands its payload to the panels.
 */
export function SendEchoTurn({ echo }: { echo: SendEcho }) {
  const { t } = useLanguage();
  return (
    <div data-testid="chat-send-echo" className="flex w-full flex-col gap-2">
      <div className="flex w-full flex-col items-end">
        <span className="sr-only">{t("chat.you")}</span>
        <div className="relative max-w-[94%] whitespace-pre-wrap break-words [&:lang(ko)]:break-keep rounded-2xl rounded-br-md bg-blue-600 px-3 py-2 text-[13px] leading-[1.55] text-white shadow-sm md:max-w-[88%] md:px-4 md:py-3 md:text-[15px] md:leading-relaxed">
          {echo.text}
          {echo.attachmentCount > 0 && (
            <span className="mt-1 block text-xs text-white/80">
              <Paperclip aria-hidden="true" className="mr-1 inline h-3 w-3" />
              {echo.attachmentCount}
            </span>
          )}
        </div>
      </div>
      {/* aria-live without role="status", like the list's own live region. */}
      <div aria-live="polite" className="flex items-center gap-2 px-1">
        <TypingIndicator />
        <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
          {t("chat.sendPreparing")}
        </span>
      </div>
    </div>
  );
}

export function ChatMessageList({
  onResearchMessage,
  transcriptFooter,
  messages,
  onRetryLast,
  onRestoreQuestion,
  onRetryQuestion,
  onChooseAnotherModel,
  onRegenerateAnswer,
  onEditLastQuestion,
  enableQuote = false,
  onCompareInReview,
  compareRequiresCompleted = false,
  onBranchFromAnswer,
  showAnswerCredits = false,
  onRetryWithoutAttachments,
  onContinueWithoutUnavailableAttachments,
  onRetryConcurrency,
  onRequestCloseModel,
  hasMultipleActiveModels = false,
  currentModelId,
  currentPlan,
  isGuestMode = false,
  currentProduct = "review",
  currentChatId = null,
  guestImportAvailable = true,
  isSending = false,
  isSendPreparing = false,
  sendEcho = null,
  onStopGenerating,
  importedTranscript,
}: ChatMessageListProps) {
  const { models: AVAILABLE_MODELS, getModel } = useModelCatalog();
  const { getModel: getImageModel } = useImageModelCatalog();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const previousLastUserMessageIdRef = useRef<string | null>(null);
  const previousMessageCountRef = useRef(0);
  // Mirrors scrollMode synchronously for callbacks that run outside React's
  // render cycle (ResizeObserver, the native scroll listener) and would
  // otherwise close over a stale value.
  const scrollModeRef = useRef<ChatScrollMode>("following");
  // True only for the lifetime of a scroll call this component itself
  // triggered -- not a fixed time window. Lets the scroll listener tell "we
  // just moved the viewport" apart from "the user (or their input device)
  // moved it", however long that scroll actually takes to settle.
  const isProgrammaticScrollRef = useRef(false);
  const programmaticScrollRafRef = useRef<number | null>(null);
  const [scrollMode, setScrollModeState] = useState<ChatScrollMode>("following");
    const { t, lang } = useLanguage();
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const copiedResetRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // The newest question and its finished answer: the only turn that can be
  // regenerated or edited (lib/chatSupersededTurns.ts).
  const lastTurn = useMemo(() => lastReplaceableTurn(messages), [messages]);
  const supersededIds = useSupersededIds(currentChatId);
  const [branchingId, setBranchingId] = useState<string | null>(null);
  useAnswerReadyNotice(isSending, messages[messages.length - 1]);

  const recoveryEnabled = Boolean(onRestoreQuestion);
  const recoveryPrompts = useMemo(
    () => recoveryPromptsForMessages(recoveryEnabled ? messages : [], currentChatId),
    [currentChatId, messages, recoveryEnabled]
  );

  // Only the newest turn can be retried in place: it is the question the
  // runtime's retry prompt still holds.
  const newestMessage = messages.at(-1);
  const concurrencyRetryMessageId =
    onRetryConcurrency &&
    newestMessage?.role === "assistant" &&
    newestMessage.status === "error" &&
    newestMessage.errorCode &&
    CHAT_CONCURRENCY_ERROR_CODES.has(newestMessage.errorCode)
      ? newestMessage.id
      : null;
  const concurrencySlotReady = useChatConcurrencySlot(concurrencyRetryMessageId);

  // Coarse announcement of the response lifecycle. Deliberately NOT an
  // aria-live region around the transcript itself: streaming token-by-token
  // into a live region floods a screen reader with partial words. Only the
  // start/finish/fail transitions are announced; the answer stays readable by
  // navigating the transcript as normal.
  const lastMessage = messages[messages.length - 1];
  const liveStatusMessage = (() => {
    if (!lastMessage || lastMessage.role !== "assistant") return "";
    if (lastMessage.id === "welcome") return "";
    if (lastMessage.researchRunId) return "";
    if (lastMessage.status === "error") return t("chat.responseFailed");
    if (lastMessage.status === "cancelled") return t("chat.responseCancelled");
    if (lastMessage.status === "incomplete") {
      return t(lastMessage.incompleteReason === "interrupted"
        ? "chat.responseInterruptedNotice"
        : lastMessage.incompleteReason === "length"
          ? "chat.responseIncomplete"
          : "chat.responseUnfinished");
    }
    // A file-only answer has an empty body and is finished: its cards arrive
    // with the trailer, after the last streamed chunk.
    if (!lastMessage.content && !lastMessage.artifacts?.length) return t("chat.responseGenerating");
    return t("chat.responseComplete");
  })();

  const copyMessageContent = async (messageId: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
    } catch (error) {
      console.error("Failed to copy response:", error);
      return;
    }
    if (copiedResetRef.current) clearTimeout(copiedResetRef.current);
    setCopiedMessageId(messageId);
    copiedResetRef.current = setTimeout(() => setCopiedMessageId(null), 1_500);
  };

  useEffect(() => {
    return () => {
      if (copiedResetRef.current) clearTimeout(copiedResetRef.current);
    };
  }, []);

  // Keeps scrollModeRef (readable synchronously from non-React callbacks)
  // and the rendered scrollMode state in lockstep -- always go through this
  // instead of calling setScrollModeState directly.
  const setMode = useCallback((mode: ChatScrollMode) => {
    scrollModeRef.current = mode;
    setScrollModeState(mode);
  }, []);

  // A response that streamed (or finished) while the reader was scrolled up
  // keeps the jump button saying "new response" until they come back down.
  // Adjusted during render rather than in an effect, so the label never
  // flashes "Jump to latest" for a frame when generation ends.
  const [unseenResponse, setUnseenResponse] = useState(false);
  if (scrollMode !== "paused" && unseenResponse) setUnseenResponse(false);
  if (scrollMode === "paused" && isSending && !unseenResponse) setUnseenResponse(true);

  // Scrolls the container and marks the scroll that results as "ours" for
  // exactly as long as it actually takes -- via the `scrollend` event where
  // supported, with a couple of animation frames as a fallback/backstop --
  // rather than guessing a fixed duration. See lib/chatAutoScroll.ts for why
  // a clock-based window doesn't work once chunks arrive faster than it.
  const scrollToBottomNow = useCallback((behavior: ScrollBehavior) => {
    const container = containerRef.current;
    if (!container) return;

    if (programmaticScrollRafRef.current !== null) {
      cancelAnimationFrame(programmaticScrollRafRef.current);
      programmaticScrollRafRef.current = null;
    }
    isProgrammaticScrollRef.current = true;

    let cleared = false;
    const clear = () => {
      if (cleared) return;
      cleared = true;
      container.removeEventListener("scrollend", clear);
      isProgrammaticScrollRef.current = false;
    };

    container.addEventListener("scrollend", clear, { once: true });
    container.scrollTo({ top: container.scrollHeight, behavior });

    // Covers browsers without `scrollend`, and is also normally how an
    // "auto" (instant) scroll's own resulting scroll event gets seen.
    programmaticScrollRafRef.current = requestAnimationFrame(() => {
      programmaticScrollRafRef.current = requestAnimationFrame(clear);
    });
  }, []);

  useEffect(() => {
    return () => {
      if (programmaticScrollRafRef.current !== null) {
        cancelAnimationFrame(programmaticScrollRafRef.current);
      }
    };
  }, []);

  // The only place a real (non-programmatic) scroll is interpreted. Covers
  // wheel, trackpad, touch swipe, scrollbar drag, and keyboard paging
  // uniformly -- all of them move scrollTop and fire this same native event;
  // none need their own listener.
  const handleScroll = useCallback(() => {
    if (isProgrammaticScrollRef.current) return;

    const container = containerRef.current;
    if (!container) return;

    setMode(
      nextModeForUserScroll({
        scrollTop: container.scrollTop,
        scrollHeight: container.scrollHeight,
        clientHeight: container.clientHeight,
      })
    );
  }, [setMode]);

  useLayoutEffect(() => {
    const messageCount = messages.length;
    const previousMessageCount = previousMessageCountRef.current;
    previousMessageCountRef.current = messageCount;

    const lastUserMessage = [...messages].reverse().find((message) => message.role === "user");
    const lastUserMessageId = lastUserMessage?.id ?? null;
    const isNewUserTurn =
      lastUserMessageId !== null && lastUserMessageId !== previousLastUserMessageIdRef.current;
    previousLastUserMessageIdRef.current = lastUserMessageId;

    const isInitialLoad = previousMessageCount === 0 && messageCount > 0;

    if (isInitialLoad || isNewUserTurn) {
      // A fresh load or an explicitly-sent new message always follows the
      // new response, even if the user was reading history a moment ago.
      setMode("following");
      scrollToBottomNow("auto");
      return;
    }

    if (scrollModeRef.current === "following") {
      scrollToBottomNow("auto");
    }
    // Paused: streamed content growing must never move scrollTop.
  }, [messages, scrollToBottomNow, setMode]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === "undefined") return;

    // Catches layout growth that doesn't come with a `messages` change --
    // an image finishing decode, code-block syntax highlighting landing
    // late, etc. Never allowed to touch scrollMode itself (only real user
    // scroll input does that), so it can't silently cancel a pause.
    const observer = new ResizeObserver(() => {
      if (scrollModeRef.current !== "following") return;
      scrollToBottomNow("auto");
    });

    observer.observe(container);
    if (container.firstElementChild) {
      observer.observe(container.firstElementChild);
    }

    return () => {
      observer.disconnect();
    };
  }, [scrollToBottomNow]);

  /*
    Opening at a search hit.

    Declared after the auto-scroll effects above so that, in the commit where
    the target first renders, it runs after them: the initial-load branch has
    already jumped to the bottom and switched to "following", and this undoes
    exactly that. The order inside is the contract -- pause first, so neither
    the ResizeObserver nor the next streamed chunk pulls the view back down;
    then centre the target; then move focus without a second scroll. A nonce is
    handled once, so re-rendering does not keep dragging the reader back.
  */
  const focusRequest = importedTranscript?.focusRequest ?? null;
  const onFocusApplied = importedTranscript?.onFocusApplied;
  const handledFocusNonceRef = useRef<number | null>(null);
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null);
  useLayoutEffect(() => {
    if (!focusRequest || handledFocusNonceRef.current === focusRequest.nonce) return;
    const container = containerRef.current;
    if (!container) return;
    const target = Array.from(
      container.querySelectorAll<HTMLElement>("[data-message-id]")
    ).find((element) => element.dataset.messageId === focusRequest.messageId);
    if (!target) return;
    handledFocusNonceRef.current = focusRequest.nonce;

    setMode("paused");
    isProgrammaticScrollRef.current = true;
    const containerBox = container.getBoundingClientRect();
    const targetBox = target.getBoundingClientRect();
    container.scrollTop +=
      targetBox.top - containerBox.top - (container.clientHeight - targetBox.height) / 2;
    requestAnimationFrame(() => {
      isProgrammaticScrollRef.current = false;
    });
    if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
    target.focus({ preventScroll: true });
    setHighlightedMessageId(focusRequest.messageId);
    onFocusApplied?.(focusRequest.nonce);
  }, [focusRequest, messages, onFocusApplied, setMode]);
  useEffect(() => {
    if (!highlightedMessageId) return;
    const timer = window.setTimeout(() => setHighlightedMessageId(null), 2_000);
    return () => window.clearTimeout(timer);
  }, [highlightedMessageId]);

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      {enableQuote && <AnswerQuoteButton containerRef={containerRef} />}
      {/* aria-live + aria-atomic without role="status": the two are equivalent
          for announcement purposes, and an extra `status` role in the tree would
          make every existing getByRole("status") toast assertion ambiguous. */}
      <p
        data-testid="chat-response-status"
        className="sr-only"
        aria-live="polite"
        aria-atomic="true"
      >
        {liveStatusMessage}
      </p>
      <div
        data-testid="chat-message-list"
        ref={containerRef}
        onScroll={handleScroll}
        // Focusable so PageUp/PageDown/Home/End/ArrowUp/ArrowDown reach this
        // scroll container natively once the user clicks into it, the same
        // as wheel/trackpad/touch/scrollbar input already does via the
        // browser's own scroll handling -- no extra key handling needed.
        tabIndex={0}
        // Vertical padding and the gap below are the transcript's structural
        // spacing, not its reading rhythm: the text size and line height are
        // untouched. Measured at 375px, a one-line exchange spent 14px between
        // messages and 24px at the ends while the message itself was 36px, so
        // this is where a screen buys another turn without anything getting
        // harder to read.
        className="min-h-0 flex-1 overflow-y-auto px-2.5 py-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 md:px-6 md:py-4"
      >
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-2.5 pb-3 md:gap-3.5 md:pb-4">
          {importedTranscript && (
            /*
              Where this conversation came from, as one line at the top of it.

              A date separator's shape, which is the timeline's own idiom for
              "everything below this belongs to X" -- not a header, not a
              card, and not a panel with a control on it. What it states is
              the whole of the provenance the policy requires on screen: the
              service, when the transcript was taken, and that none of it can
              be changed here (docs/policy/external-conversation-continuation.md §5.1).
            */
            <div
              data-testid="continuation-provenance"
              className="flex items-center justify-center pb-1"
            >
              <span className="inline-flex flex-wrap items-center justify-center gap-x-1.5 rounded-full bg-zinc-100 px-2.5 py-1 text-[11px] font-semibold leading-4 text-zinc-500 dark:bg-zinc-800/70 dark:text-zinc-400">
                <span>
                  {t("continuation.importedFrom").replaceAll(
                    "{provider}",
                    providerLabel(importedTranscript.provider)
                  )}
                </span>
                <span aria-hidden="true">·</span>
                <span>{importedTranscript.importedAt.slice(0, 10)}</span>
                <span aria-hidden="true">·</span>
                <span>{t("continuation.readOnlyLabel")}</span>
              </span>
            </div>
          )}
          {importedTranscript?.compareInReview && (
            /*
              The way from a Chat continuation to Review (owner decision
              2026-10-25). A light control beside the provenance it is about,
              and a new conversation rather than a product rewrite: the Chat
              conversation stays as it is (§8.1).
            */
            <div className="flex flex-col items-center gap-1 pb-1">
              <button
                type="button"
                data-testid="continuation-compare-in-review"
                onClick={importedTranscript.compareInReview.onPress}
                disabled={importedTranscript.compareInReview.pending}
                aria-busy={importedTranscript.compareInReview.pending}
                className="inline-flex min-h-11 items-center justify-center rounded-full border border-zinc-200 px-3 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 disabled:cursor-wait disabled:opacity-60 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800 md:min-h-9"
              >
                {importedTranscript.compareInReview.pending
                  ? t("continuation.compareInReviewPending")
                  : t("continuation.compareInReview")}
              </button>
              {importedTranscript.compareInReview.error && (
                <p
                  role="alert"
                  data-testid="continuation-compare-in-review-error"
                  className="text-center text-[11px] leading-4 text-red-600 dark:text-red-400"
                >
                  {importedTranscript.compareInReview.error}
                </p>
              )}
            </div>
          )}
          {importedTranscript?.status === "deleted" && (
            // Compact, and in the flow: the transcript is gone, which changes
            // what the next turn carries, so it is stated where the transcript
            // would have been rather than in chrome above the conversation.
            <p
              data-testid="continuation-source-tombstone"
              className="px-1 pb-1 text-center text-[11px] leading-4 text-zinc-500 dark:text-zinc-400"
            >
              {t("continuation.sourceDeleted")}
            </p>
          )}
          {importedTranscript?.status === "locked" && (
            <p
              data-testid="continuation-source-locked"
              className="px-1 pb-1 text-center text-[11px] leading-4 text-zinc-500 dark:text-zinc-400"
            >
              {t("continuation.sourceLocked")}
            </p>
          )}
          {importedTranscript && !messages.some((message) => message.imported) && (
            /*
              The separator still belongs here when nothing was imported onto
              the screen -- a deleted or locked snapshot, and the moment before
              the first page lands. The conversation below it is still a
              continuation, and
              docs/policy/external-conversation-continuation.md §8.2 keeps the
              boundary in place in exactly those states.
            */
            <div
              role="separator"
              aria-label={t("continuation.divider")}
              data-testid="continuation-divider"
              className="my-1 flex items-center gap-3 md:my-2"
            >
              <span
                aria-hidden="true"
                className="h-px flex-1 bg-zinc-200 dark:bg-zinc-800"
              />
              <span className="shrink-0 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                {t("continuation.divider")}
              </span>
              <span
                aria-hidden="true"
                className="h-px flex-1 bg-zinc-200 dark:bg-zinc-800"
              />
            </div>
          )}
          {importedTranscript && importedTranscript.olderCount > 0 && (
            /*
              Older imported turns, reached from inside the timeline.

              A button rather than a second screen or a collapsed panel: the
              transcript is this conversation's own history, and history is
              read by scrolling up until there is no more of it. The count is
              stated because "show more" on a transcript of unknown length
              tells the reader nothing about what pressing it costs.
            */
            <div className="flex justify-center pb-1">
              <button
                type="button"
                data-testid="imported-load-older"
                onClick={importedTranscript.onLoadOlder}
                disabled={importedTranscript.loadingOlder}
                className="inline-flex min-h-9 items-center gap-2 rounded-full border border-dashed border-zinc-300 px-3 text-[11px] font-semibold text-zinc-500 transition-colors hover:bg-zinc-100 disabled:opacity-60 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800"
              >
                {importedTranscript.loadingOlder
                  ? t("continuation.loadingOlderImported")
                  : t("continuation.showOlderImported").replaceAll(
                      "{count}",
                      String(importedTranscript.olderCount)
                    )}
              </button>
            </div>
          )}
          {messages.map((msg, idx) => {
            const isUser = msg.role === "user";
            const imported = msg.imported;
            /*
              The last imported turn, so the separator can follow it.

              Read from the list rather than passed in: the imported half is
              always the front of `messages`, so "the last one that has
              `imported`" is the boundary by construction and cannot drift out
              of step with what is actually rendered. `-1` when nothing here
              is imported, which is every ordinary conversation.
            */
            const isLastImported =
              Boolean(imported) && !messages[idx + 1]?.imported;

            const modelInfo = !isUser && msg.modelId
              ? AVAILABLE_MODELS.find(m => m.id === msg.modelId)
              : null;
            // An image answer is made by its image models, so the header
            // names those rather than the panel's chat model.
            const imageTurnModels = (msg.imageTurn?.modelIds ?? []).map((id) => {
              const profile = getImageModel(id);
              return {
                name: profile?.name ?? id,
                provider: profile ? imageModelOwner(profile) : undefined,
              };
            });
            const headerName = imageTurnModels.length > 0
              ? imageTurnModels.map((model) => model.name).join(" · ")
              : modelInfo?.name;

            // Only the message this panel is actually streaming right now
            // (always the last one) gets the connecting/generating status --
            // msg.status alone can't tell "still streaming" apart from
            // "finished normally", both are "normal".
            const isActivelyGenerating =
              !isUser && !msg.researchRunId && isSending && idx === messages.length - 1 && msg.role === "assistant";
            // What this finished answer was charged, once settlement wrote it
            // (lib/chatAnswerCreditsCore.ts). Absent shows nothing: a guest, an
            // unsettled or refunded turn, and an answer from before the link.
            const answerCredits =
              showAnswerCredits &&
              !isUser &&
              !imported &&
              !isActivelyGenerating &&
              typeof msg.settledCredits === "number" &&
              msg.settledCredits >= 1
                ? msg.settledCredits
                : undefined;

            // Only shown before the first token arrives (msg.content is
            // still empty) -- once real text starts streaming in, the
            // generic "generating" label takes over. Perplexity models
            // genuinely run a live web search first; a prior user turn with
            // attachments genuinely gets read first. Anything else falls
            // back to the plain "connecting" text rather than guessing.
            const connectingStatusText =
              modelInfo?.provider === "perplexity"
                ? t("chat.searchingWebStatus")
                : messages[idx - 1]?.attachments?.length
                  ? t("chat.readingFileStatus")
                  : t("chat.connectingStatus");
            // The provider's reasoning summary, streamed or saved; null for the
            // many answers that have none (components/chat/ChatReasoningPanel.tsx).
            const reasoningView = chatMessageReasoning(msg);

              // Technical detail lines (trace IDs, internal cost figures) are
            // appended to msg.content after a newline -- the first line is
            // the primary, user-facing message; any remaining lines are
            // rendered separately below as a de-emphasized auxiliary layer
            // (see errorAuxiliaryLines) rather than dropped entirely.
            const errorText = msg.recoveryNotice ?? msg.content;
            // An answer whose only output is its file cards
            // (docs/policy/generated-artifacts.md section 8). The stored body
            // is empty on purpose; the sentence above a delivered file is
            // this screen's own, so it is in the reader's language. A
            // failure card alone gets no sentence: the card says what
            // happened.
            const cardOnlyAnswer =
              !isUser &&
              msg.role === "assistant" &&
              msg.status !== "error" &&
              !msg.content.trim() &&
              (msg.artifacts?.length ?? 0) > 0;
            const displayContent = cardOnlyAnswer &&
              msg.artifacts!.some((artifact) => artifact.status === "ready")
              ? t("chat.artifactOnlyAnswer")
              : !isUser && msg.status === "error" && msg.recoveryNotice === undefined
                ? msg.content.split("\n")[0]
                : msg.content;
            const errorAuxiliaryLines =
              !isUser && msg.status === "error"
                ? errorText.split("\n").slice(1).filter(Boolean)
                : [];
            const isTraceLine = (line: string) =>
              line.startsWith(`${t("chat.traceId")}:`) || line.startsWith("Trace ID:");
            const errorTraceLines = errorAuxiliaryLines.filter(isTraceLine);
            const errorDetailLines = errorAuxiliaryLines.filter((line) => !isTraceLine(line));
            // A turn that can be retried in place does not also offer to put
            // the question back in the composer: retrying is that, done for you.
            const canRestoreQuestion = recoveryEnabled && !isSending &&
              recoveryPrompts.has(msg.id) && msg.id !== concurrencyRetryMessageId;
            // A resend carries no files, so a question with files is only restored.
            const canRetryQuestion = canRestoreQuestion && Boolean(onRetryQuestion) &&
              !isUser && msg.status === "error" &&
              (recoveryPrompts.get(msg.id)?.attachments.length ?? 0) === 0;

            // UI-ERR-001. A failed turn is a state of one answer, not of the
            // conversation: three failed panels used to paint the whole
            // workspace red, which reads as "something is wrong with the app"
            // rather than "this request did not go through". The surface is
            // the ordinary assistant card; what marks it as an error is the
            // alert icon, the error sentence itself, role="alert", and a
            // 2px red edge -- red as a marker, not as a field.
            const assistantBoxClass = msg.status === "error"
                  ? "bg-zinc-50 text-zinc-800 border border-zinc-200 border-l-2 border-l-red-500 dark:bg-zinc-900 dark:text-zinc-100 dark:border-zinc-700/50 dark:border-l-red-400"
                  : msg.status === "cancelled"
                      ? "bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-300 italic"
                      : "bg-zinc-50 text-zinc-800 border border-zinc-200 dark:bg-zinc-900 dark:text-zinc-100 dark:border-zinc-700/50";

            const userBoxClass = "bg-blue-600 text-white";

            return (
              <Fragment key={msg.id || idx}>
              <div
                data-testid="chat-message"
                data-message-id={msg.id || undefined}
                data-message-role={msg.role}
                data-model-id={msg.modelId || ""}
                data-message-status={msg.status || undefined}
                data-error-code={msg.status === "error" ? msg.errorCode || undefined : undefined}
                data-carried-answer={msg.carriedAnswer ? "true" : undefined}
                data-superseded={supersededIds.has(msg.id) ? "true" : undefined}
                data-message-source={imported ? "imported" : "native"}
                data-search-focused={highlightedMessageId === msg.id ? "true" : undefined}
                className={`flex w-full flex-col rounded-2xl transition-shadow focus:outline-none ${isUser ? "items-end" : "items-start"} ${supersededIds.has(msg.id) ? "opacity-60" : ""} ${
                  highlightedMessageId === msg.id
                    ? "ring-2 ring-blue-500/60 ring-offset-2 ring-offset-white dark:ring-offset-zinc-950"
                    : ""
                }`}
              >
                {!isUser && imported && (
                  /*
                    Who wrote this, in the source.

                    The same row an ordinary answer has -- a logo and a name
                    -- so the bubble below reads as part of one conversation.
                    What it never does is resolve `sourceModelLabel` against
                    the Tomverse catalogue: it names a model this app may not
                    serve, and rendering it as one of ours would claim a
                    Tomverse answer where there was none.
                  */
                  <div
                    data-testid="imported-message-header"
                    data-imported-provider={imported.provider}
                    className="mb-1.5 ml-1 flex max-w-full select-none items-center gap-2"
                  >
                    {externalProviderBrand(imported.provider) ? (
                      <ModelLogo
                        provider={externalProviderBrand(imported.provider) ?? undefined}
                        size="sm"
                      />
                    ) : (
                      <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-zinc-500/10 text-zinc-500">
                        <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                    )}
                    <span className="min-w-0 truncate text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                      {providerLabel(imported.provider)}
                    </span>
                    {imported.sourceModelLabel && (
                      <span
                        data-testid="imported-source-model"
                        title={imported.sourceModelLabel}
                        className="min-w-0 truncate rounded-full bg-zinc-100 px-1.5 py-0.5 text-[11px] font-semibold text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400"
                      >
                        {imported.sourceModelLabel}
                      </span>
                    )}
                  </div>
                )}
                {!isUser && !imported && modelInfo && (
                  // Every control on this row states something the reader
                  // cannot recover from anywhere else -- the run mode, that
                  // the turn is live, how to stop it -- so none of them may
                  // wrap or shrink their own label. Only the model name
                  // gives way, and it keeps the full string in `title`
                  // beside a logo that already names the provider.
                  <div
                    data-testid="assistant-message-header"
                    className="mb-1.5 ml-1 flex max-w-full select-none items-center gap-2"
                  >
                    {imageTurnModels.length > 0 ? (
                      <ModelLogo provider={imageTurnModels[0].provider} size="sm" />
                    ) : (
                      <ModelLogo model={modelInfo} size="sm" />
                    )}
                    <span
                      data-testid="assistant-message-model-name"
                      title={headerName}
                      className="min-w-0 truncate text-[11px] font-semibold text-zinc-500 dark:text-zinc-400"
                    >
                      {headerName}
                    </span>
                    {msg.appliedReasoningEffort && (
                      <span data-testid="answer-reasoning-effort" className="shrink-0 text-[11px] text-zinc-500 dark:text-zinc-400">
                        {reasoningEffortCopy[lang].title} · {reasoningEffortCopy[lang][msg.appliedReasoningEffort]}
                      </span>
                    )}
                    {msg.content && msg.status !== "error" && msg.status !== "pending" && (() => {
                      // The badge reports web search and nothing else. Why it
                      // no longer says "training knowledge", and why a message
                      // with no metadata gets no badge at all, is in
                      // lib/webSearchStatusBadge.ts.
                      const decision = decideWebSearchBadge({
                        searchMetadata: msg.searchMetadata,
                        usageClass: modelInfo.usageClass,
                        // The trailer that carries `searchMetadata` arrives at
                        // the end of the stream, so a running turn has none.
                        // Without this the Deep Research badge is absent for
                        // the whole run -- which, the job being asynchronous,
                        // is the state the panel is in the entire time.
                        generating: isActivelyGenerating,
                      });
                      if (!decision.shown) return null;
                      const status = decision.status;
                      if (status === "requested-not-executed" || status === "not-searched") return null;
                      const label = status === "deep-research" ? t("chat.searchStatusDeepResearch")
                        : status === "unsupported" ? t("chat.searchStatusUnsupported")
                        : status === "failed" ? t("chat.searchStatusFailed")
                        : t("chat.searchStatusWebSearch");
                      return (
                        <span
                          data-testid="search-status-badge"
                          data-search-status={status}
                          className="shrink-0 whitespace-nowrap rounded-full bg-zinc-100 px-1.5 py-0.5 text-[11px] font-semibold text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400"
                        >
                          {label}
                        </span>
                      );
                    })()}
                    {isActivelyGenerating && msg.content && (
                      <span className="shrink-0 whitespace-nowrap text-[11px] font-bold uppercase tracking-wide text-blue-500 dark:text-blue-400">
                        {t("chat.generatingStatus")}
                      </span>
                    )}
                    {isActivelyGenerating && onStopGenerating && (
                      <button
                        type="button"
                        data-testid="stop-this-response"
                        onClick={onStopGenerating}
                        title={t("chat.stopThisResponse")}
                        aria-label={t("chat.stopThisResponse")}
                        className="ml-auto flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-zinc-300 px-2 py-0.5 text-[11px] font-bold text-zinc-500 hover:border-zinc-400 hover:text-zinc-700 dark:border-zinc-700 dark:text-zinc-400 dark:hover:border-zinc-600 dark:hover:text-zinc-200"
                      >
                        <Square className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
                        {t("chat.stop")}
                      </button>
                    )}
                  </div>
                )}

                {!isUser && !modelInfo && msg.id === "welcome" && (
                  <div className="mb-1.5 ml-1 flex select-none items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-blue-500/10 text-blue-500">
                      <Bot className="h-3.5 w-3.5" />
                    </span>
                            <span className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">{t("chat.aiAssistant")}</span>
                  </div>
                )}

                {/*
                  An imported question keeps its header, because it says
                  something the bubble cannot: this was asked somewhere else.
                  Naming it "You" would be true of the person and false of the
                  conversation -- it was not sent in this Tomverse conversation
                  and this turn cannot edit or resend it.

                  An ordinary question does not. The bubble is on the right and
                  it is the product's own colour; "나" above every one of them
                  repeated that at 30px a message -- a name row of 24px and the
                  6px under it -- which on a 375px screen is nearly as tall as
                  the one-line message it introduces. The name stays in the
                  accessibility tree, where the right-hand edge says nothing.
                */}
                {isUser && imported && (
                  <div className="mb-1.5 mr-1 flex select-none items-center gap-2">
                    <span className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                      {t("continuation.importedYou").replaceAll(
                        "{provider}",
                        providerLabel(imported.provider)
                      )}
                    </span>
                    <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-blue-600 text-white">
                      <UserRound className="h-3.5 w-3.5" />
                    </span>
                  </div>
                )}
                {isUser && !imported && <span className="sr-only">{t("chat.you")}</span>}

                {reasoningView && !imported && (
                  <ChatReasoningPanel reasoning={reasoningView} generating={isActivelyGenerating} />
                )}
                <div
                  role={!isUser && msg.status === "error" ? "alert" : undefined}
                  data-imported={imported ? "true" : undefined}
                  /*
                    Read-only, said rather than only drawn.

                    The dashed edge is the visible half and it is not enough
                    on its own: a border style carries no meaning to a screen
                    reader, and none at all to a reader who cannot tell 1px of
                    dash from 1px of solid. So the same fact is in the
                    accessible description, which also names where the turn
                    came from -- the one thing that distinguishes it from
                    everything else in this conversation.
                  */
                  aria-description={
                    imported
                      ? t("continuation.importedMessageDescription").replaceAll(
                          "{provider}",
                          providerLabel(imported.provider)
                        )
                      : undefined
                  }
                  /*
                    Korean wraps between 어절, not inside them: the default
                    `word-break: normal` lets Hangul break after any syllable,
                    so a narrow Review panel printed "체크/리스트". `keep-all`
                    is scoped to `:lang(ko)` because Chinese has no spaces and
                    must keep breaking between characters; `break-words` still
                    breaks a URL or any run too long for the line.
                  */
                  className={`relative max-w-[94%] break-words [&:lang(ko)]:break-keep rounded-2xl px-3 py-2 text-[13px] leading-[1.55] shadow-sm md:max-w-[88%] md:px-4 md:py-3 md:text-[15px] md:leading-relaxed ${
                    isUser ? `${userBoxClass} rounded-br-md` : `${assistantBoxClass} rounded-bl-md`
                  } ${
                    /*
                      Same shape, same padding, same type, same alignment as
                      every other bubble -- only the edge changes. A different
                      background or a card around the whole transcript would
                      make the imported half a section of the page again,
                      which is the thing this replaced.

                      `border-dashed` alone would be invisible on the user
                      bubble, which has no border to restyle, so that side
                      gets a dashed border in its own foreground colour.
                    */
                    imported
                      ? isUser
                        ? "border border-dashed border-white/70"
                        : "border-dashed"
                      : ""
                  } ${!isUser && msg.content && msg.status !== "error" ? "pr-8 md:pr-9" : ""} ${
                    !isUser && msg.status === "error" ? "pl-9 md:pl-11" : ""
                  }`}
                >
                  {/*
                    The error marker. Positioned rather than placed in the
                    flow so the markdown body below is rendered by exactly the
                    same code on an error as on a normal answer -- and so a
                    wrapped first line keeps the icon on the line it belongs
                    to. The card reserves the space with `pl-9 md:pl-11`, so
                    nothing overlaps.

                    aria-hidden: the meaning is already carried by the error
                    sentence beside it and by role="alert" on the card. An
                    accessible name here would announce the failure twice.
                  */}
                  {!isUser && msg.status === "error" && (
                    <CircleAlert
                      data-testid="chat-error-icon"
                      aria-hidden="true"
                      className="pointer-events-none absolute left-3 top-[10px] h-4 w-4 text-red-600 dark:text-red-400 md:left-4 md:top-[15px] md:h-[18px] md:w-[18px]"
                    />
                  )}
                  {!isUser && msg.content && msg.status !== "error" && (
                    <button
                      type="button"
                      data-testid="chat-copy-response"
                      onClick={() => void copyMessageContent(String(msg.id ?? idx), msg.content)}
                      title={t("chat.copyResponse")}
                      aria-label={t("chat.copyResponse")}
                      className="absolute right-1.5 top-1.5 inline-flex h-6 w-6 items-center justify-center rounded-full text-zinc-400 transition-colors hover:bg-zinc-200/70 hover:text-zinc-700 dark:text-zinc-500 dark:hover:bg-zinc-700/60 dark:hover:text-zinc-100"
                    >
                      {copiedMessageId === String(msg.id ?? idx) ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  )}
                  {isUser && msg.attachments && msg.attachments.length > 0 && (
                    <div className={`flex flex-wrap gap-2 ${msg.content ? "mb-3" : ""}`}>
                      {msg.attachments.map((attachment) => (
                        <div key={attachment.id} className="flex items-center gap-1">
                          <SentAttachmentCard attachment={attachment} />
                          {attachment.attachmentId && !attachment.unavailableAt && (
                            <ProjectSaveToProject
                              compact
                              testId="attachment-save-to-project"
                              source={{ sourceKind: "message_attachment", attachmentId: attachment.attachmentId }}
                              className="inline-flex h-10 min-w-10 items-center justify-center gap-1 rounded-full bg-white/15 px-2 text-xs font-bold text-white hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                            />
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                  {!isUser && msg.researchRunId && currentChatId && <ResearchPreviewRunCard
                    runId={msg.researchRunId} conversationId={currentChatId} assistantMessageId={msg.id}
                    language={lang} transport={webResearchPreviewRuns}
                    onMessage={run => onResearchMessage?.(researchRunMessage(run))}
                    completedAction={<ProjectSaveToProject testId="research-save-to-project" source={{ sourceKind: "research_report", runId: msg.researchRunId }} />} />}
                  {msg.role === "assistant" && msg.researchRunId && !msg.content ? null : msg.role === "assistant" && msg.imageTurn && msg.status !== "error" ? (
                    // An image turn's answer is the picture; its text is only
                    // the record kept for later turns and exports.
                    <ChatImageTurnCard groupId={msg.imageTurn.groupId} modelIds={msg.imageTurn.modelIds} allowEdit={currentProduct === "chat"} />
                  ) : msg.role === "assistant" && !msg.content && msg.status !== "error" && !cardOnlyAnswer ? (
                    isActivelyGenerating ? (
                      <div className="flex items-center gap-2">
                        <TypingIndicator />
                        {msg.firstResponseDelayed ? (
                          <span role="status" data-testid="chat-first-response-delayed" className="text-xs font-medium text-zinc-600 dark:text-zinc-300">
                            {chatAnswerSurfaceCopy[lang].firstResponseDelayed}
                          </span>
                        ) : !reasoningView && (
                          <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                            {connectingStatusText}
                          </span>
                        )}
                      </div>
                    ) : (
                      <TypingIndicator label={t("chat.responseGenerating")} />
                    )
                  ) : msg.role === "assistant" ? (
                    <AnswerRenderContext.Provider
                      value={isActivelyGenerating ? ANSWER_RENDER_STREAMING : ANSWER_RENDER_FINAL}
                    >
                    <CodeBlockStreamingScope streaming={isActivelyGenerating}>
                    <AnswerMarkdownBody content={displayContent} />
                    {isActivelyGenerating && (
                      <span
                        className="ml-0.5 inline-block h-3.5 w-[2px] animate-pulse bg-zinc-400 align-middle motion-reduce:animate-none dark:bg-zinc-500"
                        aria-hidden="true"
                      />
                    )}
                    {/*
                      One row under the answer: report this answer, which model
                      Auto chose, and -- only when a profile's knowledge was
                      given to it -- how many excerpts (docs/policy/
                      external-conversation-import-and-memory.md §14.3). Kept on
                      a single line at every width: the badge truncates its model
                      name rather than wrapping. It sits with the answer rather
                      than in any dock or rail, and touches neither the mobile
                      composer contract nor the comparison rail's.
                    */}
                    {!isUser &&
                      (() => {
                        const canReport =
                          !isActivelyGenerating &&
                          !msg.carriedAnswer &&
                          msg.status !== "error" &&
                          Boolean(displayContent.trim());
                        const knowledgeCount = knowledgeExcerptCountToShow(msg.knowledgeChunkCount);
                        if (!canReport && !msg.routedModelId && knowledgeCount === null) return null;
                        return (
                          <div className="mt-3 flex min-w-0 flex-nowrap items-center gap-1.5 whitespace-nowrap">
                            {canReport && (
                              <FeedbackButton sourceMessageId={msg.id} currentModelId={msg.modelId}
                                triggerLabel={t("memoryReview.reportAnswer")} triggerTestId="memory-answer-feedback"
                                triggerClassName="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-zinc-200 px-2 py-0.5 text-[11px] text-zinc-500 transition-colors hover:bg-zinc-50 hover:text-zinc-700 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-200"
                                triggerIconClassName="h-3 w-3 text-blue-500" />
                            )}
                            {canReport && !isGuestMode && <AnswerRatingButtons conversationId={currentChatId ?? null} messageId={msg.id} />}
                            {/*
                              Which model answered, on a turn Auto routed
                              (docs/ui-contracts/auto-model-selection.md).

                              Only on a routed turn: `routedModelId` is set from a
                              response header the server writes when the Router chose
                              the model and omits when it did not, so a fallback turn
                              has nothing here rather than a badge claiming a decision
                              nobody made.

                              The display name, not the id -- the id is for logs. A
                              model that has since left the catalogue falls back to its
                              id rather than rendering an empty badge, because "this
                              answer came from something we no longer list" is still
                              the truth about the answer.
                            */}
                            {!isUser && msg.routedModelId && (
                              <AutoRoutedByBadge
                                routed
                                modelName={
                                  getModel(msg.routedModelId)?.name ?? msg.routedModelId
                                }
                                reason={msg.routedReason ?? null}
                                language={lang as Parameters<typeof AutoRoutedByBadge>[0]["language"]}
                              />
                            )}
                            {knowledgeCount !== null && (
                              <span
                                data-testid="knowledge-usage-disclosure"
                                className="shrink-0 text-[11px] text-zinc-400 dark:text-zinc-500"
                              >
                                {t("chat.answerContextKnowledge").replaceAll("{count}", String(knowledgeCount))}
                              </span>
                            )}
                          </div>
                        );
                      })()}
                    {!isUser && !imported && !isActivelyGenerating && !msg.researchRunId && !msg.imageTurn &&
                      msg.content.trim() && (msg.status === undefined || msg.status === "normal" || msg.status === "incomplete") ? (
                      <AnswerTurnActions
                        messageId={msg.id}
                        content={msg.content}
                        allowServerReadout={!isGuestMode}
                        credits={answerCredits}
                        branch={
                          onBranchFromAnswer && !importedTranscript && (msg.status === undefined || msg.status === "normal")
                            ? {
                                onBranch: () => {
                                  setBranchingId(msg.id);
                                  void onBranchFromAnswer(msg.id).finally(() => setBranchingId(null));
                                },
                                pending: branchingId === msg.id,
                                disabled: isSending || isSendPreparing || branchingId !== null,
                              }
                            : undefined
                        }
                        regenerate={
                          onRegenerateAnswer && lastTurn?.answer.id === msg.id && canEditQuestion(lastTurn)
                            ? {
                                onRegenerate: onRegenerateAnswer,
                                onOpenModelPicker: onChooseAnotherModel,
                                currentModelId,
                                disabled: isSending || isSendPreparing,
                              }
                            : undefined
                        }
                      />
                    ) : answerCredits !== undefined ? (
                      // A stopped answer that was still charged for what it
                      // wrote has no tools row; its figure stands alone.
                      <div className="mt-1 flex items-center">
                        <AnswerCreditsLabel credits={answerCredits} />
                      </div>
                    ) : null}
                    {!isUser && supersededIds.has(msg.id) && (
                      <p data-testid="chat-superseded-note" className="mt-2 text-[12px] leading-4 text-zinc-500 dark:text-zinc-400">
                        {chatTurnToolsCopy[lang].superseded}
                      </p>
                    )}
                    {!isUser && msg.routedModelId && msg.autoRewrite && (
                      <AutoRewriteDisclosure
                        rewrite={msg.autoRewrite}
                        language={lang as Parameters<typeof AutoRewriteDisclosure>[0]["language"]}
                      />
                    )}
                    {/*
                      The files this answer produced
                      (docs/policy/generated-artifacts.md section 9).

                      Below the body, never inside it: the answer is a short
                      sentence about the file and the card is the file itself,
                      so putting the card in the prose would be the second
                      copy of the same thing this feature exists to remove.

                      The pending row additionally requires the panel to be
                      actively streaming this message, so a cancelled or failed
                      turn cannot leave a spinner behind for work that stopped.
                    */}
                    {!isUser && msg.artifacts && msg.artifacts.length > 0 && (
                      <GeneratedArtifactList
                        artifacts={msg.artifacts}
                        modelNameFor={(modelId) =>
                          getModel(modelId)?.name ?? modelId
                        }
                        fallbackModelId={msg.modelId ?? null}
                        // A Research answer's file is rebuilt by the server; re-sending the last turn would not do it.
                        onRetry={msg.researchRunId ? undefined : onRetryLast}
                        isGuestMode={isGuestMode}
                        currentProduct={currentProduct}
                      />
                    )}
                    {!isUser && msg.mcpProgress && (isActivelyGenerating || msg.mcpProgress === "approval_required") && <McpProgressNotice state={msg.mcpProgress} />}
                    {!isUser &&
                      isActivelyGenerating &&
                      msg.isGeneratingArtifact &&
                      !msg.artifacts?.length && (
                        <GeneratedArtifactPending
                          format={msg.generatingArtifactFormat}
                        />
                      )}
                    {!isUser && msg.searchMetadata?.research && (
                      <div data-testid="research-preview-result" data-outcome={msg.searchMetadata.research.outcome}
                        className="mt-3 text-xs leading-5 text-zinc-500 dark:text-zinc-400">
                        <p className="font-semibold">{t({
                          complete: "chat.researchPreviewOutcomeComplete",
                          partial: "chat.researchPreviewOutcomePartial",
                          insufficient_evidence: "chat.researchPreviewOutcomeInsufficient",
                          failed: "chat.researchPreviewOutcomeFailed",
                          cancelled: "chat.researchPreviewOutcomeCancelled",
                        }[msg.searchMetadata.research.outcome])}</p>
                        <p>{t(msg.searchMetadata.research.evidenceLevel === "search_snippets_and_pages" ? "chat.researchPreviewPageEvidence" : "chat.researchPreviewEvidence")}</p>
                      </div>
                    )}
                    {msg.searchMetadata && (
                      // A Research report lists its sources in its own body; this list adds only the rest.
                      <SearchCitationList
                        citations={citationsOutsideResearchBody(msg.searchMetadata.citations, msg.searchMetadata.research)}
                        label={t("chat.searchCitationsLabel")}
                        moreLabel={moreSourcesLabel[lang]}
                        memorySaved={{ note: t("chat.memorySavedNote"), manage: t("chat.memorySavedManage") }}
                      />
                    )}
                    {!isUser && msg.status !== "error" && !isActivelyGenerating && msg.content && typeof msg.id === "string" && !isGuestMode && (
                      // What a project delivered with this answer; renders
                      // nothing outside a project conversation with context on.
                      <ProjectAnswerSources messageId={msg.id} />
                    )}
                    </CodeBlockStreamingScope>
                    </AnswerRenderContext.Provider>
                  ) : (
                    <UserMessageContent content={msg.content} />
                  )}
                  {!isUser && msg.continuationReceipt && <ContinuationReceipt receipt={msg.continuationReceipt} t={t} />}
                  {!isUser && msg.status === "error" && msg.recoveryNotice !== undefined && (
                    <p data-testid="chat-recovery-notice" className="mt-3 whitespace-pre-wrap text-sm font-medium">
                      {msg.recoveryNotice.split("\n")[0]}
                    </p>
                  )}
                  {!isUser && msg.status === "error" && (() => {
                    const errorCategory = classifyError(msg);
                    // One "choose another model" action per card: Chat passes
                    // its picker directly; a restore-only transcript falls
                    // back to the close-model handler.
                    const chooseModelOnError = onChooseAnotherModel ??
                      (!onRetryLast && onRestoreQuestion ? onRequestCloseModel : undefined);
                    // UI-ERR-001. These actions move the conversation
                    // forward -- retry, pick another model, sign in and
                    // continue -- so they wear the app's ordinary primary,
                    // the same blue the composer's send button uses. A red
                    // filled button is reserved for destructive actions
                    // (delete, stop); spending it on "try again" told the
                    // user the recovery itself was dangerous.
                    const secondaryButtonClass =
                      "inline-flex items-center gap-2 rounded-full border border-zinc-300 bg-white px-3 py-1.5 text-xs font-bold text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700";
                    const primaryButtonClass =
                      "inline-flex items-center gap-2 rounded-full bg-blue-600 px-3 py-1.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-blue-500";
                    return (
                      <div className="mt-3 border-t border-zinc-200 pt-3 dark:border-zinc-700/60">
                        {errorCategory === "attachment" && (
                          // Neutral like its parent -- a red card nested
                          // inside a red card was the densest patch of the
                          // old design, and it is the part that explains how
                          // to recover rather than what went wrong. The red
                          // stays as the icon beside the title.
                          <div className="mb-3 rounded-xl border border-zinc-200 bg-white p-3 text-xs leading-5 text-zinc-700 dark:border-zinc-700/60 dark:bg-zinc-800/60 dark:text-zinc-200">
                            <p className="flex items-center gap-1.5 font-bold">
                              <CircleAlert
                                aria-hidden="true"
                                className="h-3.5 w-3.5 shrink-0 text-red-600 dark:text-red-400"
                              />
                              {t("chat.fileErrorHelpTitle")}
                            </p>
                            <ul className="mt-1 list-disc space-y-1 pl-4">
                              <li>{t("chat.fileErrorHelpResave")}</li>
                              <li>{t("chat.fileErrorHelpLimit")}</li>
                              <li>{t("chat.fileErrorHelpRetry")}</li>
                            </ul>
                            <Link
                              href={helpCentreHref(lang)}
                              className="mt-2 inline-flex font-bold text-blue-600 underline underline-offset-2 dark:text-blue-400"
                            >
                              {t("chat.fileErrorHelpLink")}
                            </Link>
                          </div>
                        )}
                        <div className="flex flex-wrap items-center gap-2">
                          {errorCategory === "quota" && isGuestMode && (
                            <Link
                              href={`/auth/signin?callbackUrl=${encodeURIComponent(localizedProductHref(currentProduct, lang))}`}
                              onClick={() => {
                                if (guestImportAvailable && currentChatId) {
                                  writePendingGuestImportIntent(currentChatId);
                                }
                              }}
                              className={primaryButtonClass}
                            >
                              {guestImportAvailable ? t("chat.continueConversationCta") : t("auth.login")}
                            </Link>
                          )}
                          {(errorCategory === "model_retired" ||
                            (errorCategory === "quota" && !isGuestMode)) &&
                            onRequestCloseModel && (
                              <button
                                type="button"
                                onClick={onRequestCloseModel}
                                className={primaryButtonClass}
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                                {errorCategory === "quota" && hasMultipleActiveModels
                                  ? t("chat.reduceModelCount")
                                  : t("chat.chooseAnotherModel")}
                              </button>
                            )}
                          {errorCategory === "quota" && isGuestMode && onRequestCloseModel && (
                            <button
                              type="button"
                              onClick={onRequestCloseModel}
                              className={secondaryButtonClass}
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              {hasMultipleActiveModels
                                ? t("chat.reduceModelCount")
                                : t("chat.chooseAnotherModel")}
                            </button>
                          )}
                          {(errorCategory === "generic" || errorCategory === "attachment") &&
                            onRetryLast && (
                              <button
                                type="button"
                                onClick={onRetryLast}
                                disabled={isSending || isSendPreparing}
                                className={primaryButtonClass}
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                                {t("chat.retry")}
                              </button>
                            )}
                          {/*
                            Chat (the single transcript, which restores the
                            question instead of resending it) opens its model
                            picker here, so the "try another model" hint below
                            is an action rather than only advice. Nothing is
                            sent: the next turn stays the user's submission.
                            When onChooseAnotherModel is wired, the picker
                            button after "Report error" is the only one.
                          */}
                          {(errorCategory === "generic" || errorCategory === "attachment") &&
                            chooseModelOnError && (
                              <button
                                type="button"
                                data-testid="chat-error-choose-model"
                                onClick={chooseModelOnError}
                                disabled={isSending || isSendPreparing}
                                className={secondaryButtonClass}
                              >
                                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                                {t("chat.chooseAnotherModel")}
                              </button>
                            )}
                          {errorCategory === "concurrency" &&
                            msg.id === concurrencyRetryMessageId &&
                            onRetryConcurrency && (
                              <button
                                type="button"
                                data-testid="concurrency-retry-button"
                                onClick={() => onRetryConcurrency(msg.id)}
                                disabled={!concurrencySlotReady || isSending || isSendPreparing}
                                className={`${primaryButtonClass} disabled:cursor-not-allowed disabled:bg-zinc-400 disabled:shadow-none disabled:hover:bg-zinc-400 dark:disabled:bg-zinc-700 dark:disabled:text-zinc-300`}
                              >
                                <RotateCcw
                                  className={`h-3.5 w-3.5 ${concurrencySlotReady ? "" : "animate-spin motion-reduce:animate-none [animation-direction:reverse]"}`}
                                  aria-hidden="true"
                                />
                                {t("chat.retry")}
                              </button>
                            )}
                          {errorCategory === "attachment" && onRetryWithoutAttachments && (
                            <button
                              type="button"
                              onClick={onRetryWithoutAttachments}
                              disabled={isSending || isSendPreparing}
                              className={secondaryButtonClass}
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              {t("chat.retryWithoutFiles")}
                            </button>
                          )}
                          {/*
                            Offered only when the server said it could be: a
                            file being attached right now has a better remedy
                            (attach it again), and offering to proceed there
                            would invite a question about a document the person
                            has just lost. The ids are the server's own, sent
                            straight back as the acknowledgement.
                          */}
                          {msg.errorCode === "ATTACHMENT_UNAVAILABLE" &&
                            msg.canContinueWithoutUnavailableAttachments &&
                            (msg.unavailableAttachmentIds?.length ?? 0) > 0 &&
                            onContinueWithoutUnavailableAttachments && (
                              <button
                                type="button"
                                data-testid="continue-without-unavailable-attachments"
                                disabled={isSending || isSendPreparing}
                                onClick={() =>
                                  onContinueWithoutUnavailableAttachments(
                                    msg.unavailableAttachmentIds ?? []
                                  )
                                }
                                className={secondaryButtonClass}
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                                {t("chat.attachmentContinueWithout")}
                              </button>
                            )}
                          {/* A concurrency refusal is the limit working, not a fault to report. */}
                          {errorCategory !== "concurrency" && (
                          <FeedbackButton
                            currentModelId={msg.modelId ?? currentModelId}
                            currentPlan={currentPlan}
                            attachmentCount={msg.errorHadAttachments ? 1 : 0}
                            rawErrorDetails={errorText}
                            errorReport={msg.errorReport}
                            triggerLabel={t("chat.reportError")}
                            triggerClassName={secondaryButtonClass}
                            triggerTestId="report-error-button"
                          />
                          )}
                          {/*
                            Chat opens its model picker here, once per card;
                            nothing is sent, the next turn stays the user's.
                          */}
                          {(errorCategory === "generic" || errorCategory === "attachment") &&
                            !chooseModelOnError && (
                              <span className="flex items-center text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                                {t("chat.tryAnotherModelHint")}
                              </span>
                            )}
                          {errorCategory === "concurrency" && msg.id === concurrencyRetryMessageId && (
                            <span
                              data-testid="concurrency-retry-hint"
                              aria-live="polite"
                              className="flex items-center text-xs font-semibold text-zinc-600 dark:text-zinc-400"
                            >
                              {concurrencySlotReady
                                ? t("chat.concurrencyRetryReady")
                                : t("chat.concurrencyRetryWaiting")}
                            </span>
                          )}
                        </div>
                        {errorCategory === "quota" && isGuestMode && (
                          <p className="mt-2 text-xs leading-5 text-zinc-600 dark:text-zinc-400">
                            {guestImportAvailable
                              ? t("chat.guestQuotaLoginBenefitHint")
                              : chatProductUiCopy[lang].guestChatSignInDescription}
                          </p>
                        )}
                        {errorDetailLines.map((line, lineIndex) => (
                          <p
                            key={lineIndex}
                            // UI-003/UI-007. Supporting detail, not the error
                            // itself: zinc at the readable floor -- 7.0:1 on
                            // zinc-50, 6.1:1 on zinc-900.
                            className="mt-2 text-[11px] leading-4 text-zinc-600 dark:text-zinc-400"
                          >
                            {line}
                          </p>
                        ))}
                        {errorTraceLines.length > 0 && (
                          // The trace ID already travels with "Report error"
                          // (msg.errorReport), so it stays folded away until
                          // someone asks for the diagnostic info.
                          <details data-testid="chat-error-diagnostics" className="mt-2 space-y-0.5">
                            <summary
                              className="cursor-pointer text-[11px] leading-4 text-zinc-600 dark:text-zinc-400"
                            >
                              {t("chat.showDiagnostics")}
                            </summary>
                            {errorTraceLines.map((line, lineIndex) => (
                              <p
                                key={`trace-${lineIndex}`}
                                className="select-all break-all text-[11px] leading-4 text-zinc-600 dark:text-zinc-400"
                              >
                                {line}
                              </p>
                            ))}
                          </details>
                        )}
                      </div>
                    );
                  })()}
                  {/*
                    The answer stopped short: at the output-token ceiling, or
                    because the provider broke off. The answer above is kept
                    exactly as it arrived -- this only says it is unfinished
                    and how to continue. No follow-up is sent from here:
                    another turn costs credits, so asking for one stays the
                    user's action. The reason is known only on the live
                    stream; a reloaded message carries none (neither the
                    Message nor the attempt row stores it), so it says only
                    that the answer did not finish rather than guess.
                  */}
                  {!isUser && msg.status === "incomplete" && (
                    <p
                      data-testid="response-incomplete-notice"
                      className="mt-3 border-t border-zinc-200 pt-2 text-[11px] leading-4 font-semibold text-zinc-500 dark:border-zinc-700/60 dark:text-zinc-400"
                    >
                      {t(msg.incompleteReason === "interrupted"
                        ? "chat.responseInterruptedNotice"
                        : msg.incompleteReason === "length"
                          ? "chat.responseIncompleteNotice"
                          : "chat.responseUnfinishedNotice")}
                    </p>
                  )}
                  {/*
                    The server streamed this answer and did not save it (a
                    reload will not show it), or could not confirm that it did
                    (a reload will tell). Only ever on the live message: the
                    flag is runtime-only and never serialized.
                  */}
                  {!isUser && msg.persistence && msg.status !== "error" && (
                    <p
                      data-testid="response-not-saved-notice"
                      data-persistence={msg.persistence}
                      className="mt-3 border-t border-zinc-200 pt-2 text-[11px] leading-4 font-semibold text-zinc-500 dark:border-zinc-700/60 dark:text-zinc-400"
                    >
                      {t(msg.persistence === "unknown"
                        ? "chat.responseSaveUnknownNotice"
                        : "chat.responseNotSavedNotice")}
                    </p>
                  )}
                  {!isUser && msg.status === "cancelled" && (
                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-zinc-200 pt-3 dark:border-zinc-700">
                      <span className="inline-flex items-center rounded-full bg-zinc-200 px-2.5 py-1 text-[11px] font-bold text-zinc-600 dark:bg-zinc-700 dark:text-zinc-300">
                        {t("chat.stoppedBadge")}
                      </span>
                      {onRetryLast && (
                        <button
                          type="button"
                          onClick={onRetryLast}
                          disabled={isSending || isSendPreparing}
                          className="inline-flex items-center gap-2 rounded-full border border-zinc-300 bg-white px-3 py-1.5 text-xs font-bold text-zinc-700 transition-colors hover:bg-zinc-50 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          {t("chat.regenerate")}
                        </button>
                      )}
                    </div>
                  )}
                  {onCompareInReview && !isUser && !imported && !isActivelyGenerating &&
                    (!compareRequiresCompleted || (!msg.imageTurn && !msg.researchRunId && !msg.pendingJobId)) &&
                    msg.content.trim() && (msg.status === undefined || msg.status === "normal" || (!compareRequiresCompleted && msg.status === "incomplete")) && (
                    /*
                      A second opinion on this answer: its question opens as a
                      new Review draft. Light, in the answer's own flow, and
                      only on a finished answer with text.
                    */
                    <div className="mt-2 flex">
                      <button
                        type="button"
                        data-testid="chat-compare-in-review"
                        onClick={() => onCompareInReview(msg.id)}
                        aria-label={t("chat.compareInReviewLabel")}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-2 text-[12px] font-semibold text-zinc-500 transition-colors hover:bg-zinc-200/70 hover:text-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-700/60 dark:hover:text-zinc-100"
                      >
                        <Columns3 className="h-3.5 w-3.5" aria-hidden="true" />
                        {t("chat.compareInReview")}
                      </button>
                    </div>
                  )}
                  {canRestoreQuestion && (
                    <div className="mt-3 space-y-2 border-t border-zinc-200 pt-3 dark:border-zinc-700">
                      {/* Retry is the main action; restoring is for editing the question first. */}
                      <div className="flex flex-wrap items-center gap-2">
                        {canRetryQuestion && (
                          <button
                            type="button"
                            data-testid="retry-chat-question"
                            onClick={() => onRetryQuestion?.(msg.id)}
                            disabled={isSendPreparing}
                            className="inline-flex items-center gap-2 rounded-full bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-500"
                          >
                            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                            {t("chat.retry")}
                          </button>
                        )}
                        <button
                          type="button"
                          data-testid="restore-chat-question"
                          onClick={() => onRestoreQuestion?.(msg.id)}
                          className={canRetryQuestion
                            ? "inline-flex items-center gap-2 rounded-full border border-zinc-300 bg-white px-3 py-1.5 text-xs font-bold text-zinc-700 hover:bg-zinc-100 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700"
                            : "inline-flex items-center gap-2 rounded-full bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-500"}
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          {t("chat.restoreQuestion")}
                        </button>
                      </div>
                      {!canRetryQuestion && (
                        <p className={`text-xs ${isUser ? "text-white" : "text-zinc-600 dark:text-zinc-400"}`}>
                          {t("chat.restoreQuestionHint")}
                        </p>
                      )}
                    </div>
                  )}
                </div>
                {isUser && !imported && onEditLastQuestion && lastTurn?.question.id === msg.id && canEditQuestion(lastTurn) && (
                  <UserTurnEditor
                    initialText={msg.content}
                    disabled={isSending || isSendPreparing}
                    onSubmit={onEditLastQuestion}
                  />
                )}
              </div>
              {isLastImported &&
                importedTranscript &&
                (importedTranscript.newerCount ?? 0) > 0 && (
                /*
                  Newer imported turns, below a window that was opened at a
                  search hit rather than at the end.

                  Above the divider, never below it: what follows the divider
                  is the Tomverse half, and a gap in the imported half must not
                  read as though the Tomverse turns continued straight on from
                  the last imported one on screen.
                */
                <div className="flex justify-center py-1">
                  <button
                    type="button"
                    data-testid="imported-load-newer"
                    onClick={importedTranscript.onLoadNewer}
                    disabled={importedTranscript.loadingNewer}
                    className="inline-flex min-h-9 items-center gap-2 rounded-full border border-dashed border-zinc-300 px-3 text-[11px] font-semibold text-zinc-500 transition-colors hover:bg-zinc-100 disabled:opacity-60 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800"
                  >
                    {importedTranscript.loadingNewer
                      ? t("continuation.loadingNewerImported")
                      : t("continuation.showNewerImported").replaceAll(
                          "{count}",
                          String(importedTranscript.newerCount)
                        )}
                  </button>
                </div>
              )}
              {isLastImported && (
                /*
                  Where Tomverse takes over.

                  Inside the timeline and between two messages, not a heading
                  above a section: the imported turns and the Tomverse ones
                  are one conversation, and this is the only thing that says
                  which half a bubble belongs to once the reader has scrolled
                  past its edge.

                  Rendered whether or not anything follows it. A continuation
                  that has been opened and not yet answered is the state this
                  screen is in most often, and a separator that appeared only
                  after the first answer would leave that screen unable to say
                  the transcript above it is not its own.
                */
                <div
                  role="separator"
                  aria-label={t("continuation.divider")}
                  data-testid="continuation-divider"
                  className="my-1 flex items-center gap-3 md:my-2"
                >
                  <span
                    aria-hidden="true"
                    className="h-px flex-1 bg-zinc-200 dark:bg-zinc-800"
                  />
                  <span className="shrink-0 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                    {t("continuation.divider")}
                  </span>
                  <span
                    aria-hidden="true"
                    className="h-px flex-1 bg-zinc-200 dark:bg-zinc-800"
                  />
                </div>
              )}
              {isLastImported && importedTranscript?.contextCard}
              </Fragment>
            );
          })}
          {sendEcho && <SendEchoTurn echo={sendEcho} />}
          {transcriptFooter}
        </div>
      </div>

      {scrollMode === "paused" && (
        <button
          type="button"
          data-testid="scroll-to-latest-button"
          data-state={isSending ? "generating" : unseenResponse ? "new-response" : "idle"}
          onClick={() => {
            const prefersReducedMotion =
              typeof window !== "undefined" &&
              window.matchMedia("(prefers-reduced-motion: reduce)").matches;
            setMode("following");
            scrollToBottomNow(prefersReducedMotion ? "auto" : "smooth");
          }}
          aria-label={
            isSending
              ? t("chat.generatingScrollToLatest")
              : unseenResponse
                ? t("chat.newResponseAvailable")
                : t("chat.scrollToLatest")
          }
          className={`absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full border border-zinc-700 bg-zinc-900 px-4 py-2 text-sm text-zinc-100 shadow-lg hover:bg-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
            isSending ? "animate-generating-glow motion-reduce:animate-none" : ""
          }`}
        >
          {isSending ? (
            <span className="flex items-center gap-2">
              <span
                aria-hidden="true"
                data-testid="scroll-to-latest-generating-dots"
                className="flex items-center gap-1"
              >
                <span className="h-1.5 w-1.5 animate-typing-wave rounded-full bg-blue-400 motion-reduce:animate-none" />
                <span className="h-1.5 w-1.5 animate-typing-wave rounded-full bg-blue-400 motion-reduce:animate-none [animation-delay:150ms]" />
                <span className="h-1.5 w-1.5 animate-typing-wave rounded-full bg-blue-400 motion-reduce:animate-none [animation-delay:300ms]" />
              </span>
              <span className="font-medium">{t("chat.generatingPill")}</span>
              <ArrowDown aria-hidden="true" className="h-4 w-4 text-zinc-400" />
            </span>
          ) : (
            <span className="flex items-center gap-2">
              <ArrowDown aria-hidden="true" className="h-4 w-4" />
              {unseenResponse ? t("chat.newResponseAvailable") : t("chat.scrollToLatest")}
            </span>
          )}
        </button>
      )}
    </div>
  );
}
