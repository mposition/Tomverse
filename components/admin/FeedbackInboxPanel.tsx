"use client";

import { formatAestDateTime, type AdminTone } from "@/lib/adminUiCore";
import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  BellRing,
  ChevronLeft,
  Clipboard,
  Download,
  Mail,
  Loader2,
  Search,
  X,
} from "lucide-react";
import { dispatchAppToast } from "@/lib/appToast";
import type { AdminMessageShape } from "@/lib/adminLocale";
import { adminFeedbackInboxMessages } from "@/lib/adminMessages/feedbackInbox";
import { AdminNotesBox } from "@/components/admin/AdminNotesBox";
import { useAdminMessages } from "@/components/admin/AdminLocaleProvider";
import { AdminStateBlock } from "@/components/admin/ui/AdminStateBlock";
import { AdminStatusChip } from "@/components/admin/ui/AdminStatusChip";
import { AdminTechInfo } from "@/components/admin/ui/AdminTechInfo";
import { AdminTile } from "@/components/admin/ui/AdminTile";
import { AdminWriteButton } from "@/components/admin/ui/AdminWriteButton";
import {
  FEEDBACK_CLOSURE_OUTCOMES,
  FEEDBACK_USER_REPLY_MAX_LENGTH,
  FEEDBACK_USER_REPLY_MIN_LENGTH,
  feedbackStageRecipient,
  feedbackUserReplyState,
  isFeedbackAwaitingOperator,
  isTerminalFeedbackStatus,
  type FeedbackClosureOutcome,
} from "@/lib/feedbackLifecycleCore";
import { buildFeedbackLifecycleEmail } from "@/lib/feedbackLifecycleEmails";
import { feedbackReferenceFromId } from "@/lib/feedbackPolicy";
import {
  useServerSyncedRows,
  useSupportInboxRefresh,
} from "@/components/admin/useSupportInboxRefresh";
import { adminFetch } from "@/lib/adminFetch";
import { useRegisterOpenModal } from "@/components/useModalDialog";

export type FeedbackInboxMessages = AdminMessageShape<
  (typeof adminFeedbackInboxMessages)["en"]
>;

export type FeedbackRow = {
  id: string;
  userId: string | null;
  email: string | null;
  type: string;
  status: string;
  message: string;
  traceId: string | null;
  modelId: string | null;
  plan: string | null;
  hasAttachments: boolean;
  attachmentCount: number;
  path: string | null;
  userAgent: string | null;
  language: string;
  emailUpdatesConsent: boolean;
  closureOutcome: string | null;
  userReply: string | null;
  /** Token verification outcome -- lib/errorReportContract.ts vocabulary.
   * Null for reports that predate the feature or carry no trace. */
  errorReportVerification: string | null;
  traceProvenance: string | null;
  errorClassificationSource: string | null;
  clientErrorCode: string | null;
  evidenceAvailability: string | null;
  /**
   * The support-triage proposal: a lane, the open reports the model named as
   * duplicates, and a reply draft. Shown to the operator only; nothing is sent.
   */
  triage?: {
    lane: string;
    laneSource: string | null;
    duplicateOf: string[];
    replyDraft: string | null;
  } | null;
  /** The classifier's case, when one was queued, and the model's reading of it. */
  autoFixCase: {
    state: string;
    classification: string | null;
    ineligibilityReason: string | null;
    updatedAt: string;
    /** The model's reading of the recorded facts (docs/policy/trace-feedback-automation.md §8a). */
    analysis?:
      | { status: "failed" }
      | {
          status: "done";
          kind: string;
          confidence: string;
          cause: string;
          recommendation: string;
          handedOff: boolean;
          prNumber: number | null;
        }
      | null;
  } | null;
  /**
   * The completion record the reply email renders from -- what a re-send
   * would actually put in front of the reporter. Null until the report has
   * been closed once.
   */
  completionSnapshot: { outcomeCode: string | null; userReply: string | null } | null;
  /**
   * What happened to the completion reply's email, when one was queued.
   * `null` means nothing was ever queued for this report.
   */
  replyDelivery: {
    resent: boolean;
    status: string;
    attempts: number;
    lastErrorKind: string | null;
    acceptedAt: string | null;
    updatedAt: string;
  } | null;
  /** The exactly-linked evidence occurrence, when verification made one. */
  traceEvidence: {
    occurrenceId: string;
    environment: string;
    release: string | null;
    routeClass: string;
    phase: string | null;
    errorCode: string | null;
    classificationSource: string;
    httpStatus: number | null;
    provider: string | null;
    modelId: string | null;
    sentryEventId: string | null;
    occurredAt: string;
  } | null;
  createdAt: string;
};

/**
 * Operator-facing sentence for each verification state. Words, not colour:
 * verified/unverified must never be a hue-only distinction, and a
 * client-classified report must never read as a server-authenticated fact.
 */
const traceVerificationLabel = (
  feedback: FeedbackRow,
  labels: FeedbackInboxMessages["verification"]
) => {
  switch (feedback.errorReportVerification) {
    case "verified":
      return labels.verified;
    case "missing_token":
      return feedback.clientErrorCode === "EMPTY_RESPONSE"
        ? labels.clientEmptyResponse
        : labels.missingToken;
    case "expired":
      return labels.expired;
    case "invalid_signature":
      return labels.invalidSignature;
    case "payload_mismatch":
      return labels.payloadMismatch;
    case "unsupported_version":
      return labels.unsupportedVersion;
    case "untrusted_trace_source":
      return labels.untrustedTraceSource;
    default:
      return feedback.traceId && feedback.traceEvidence?.routeClass !== "image_generation" ? labels.manualTrace : null;
  }
};

const evidenceAvailabilityLabel = (
  value: string | null,
  labels: FeedbackInboxMessages["evidence"]
) => {
  switch (value) {
    case "recorded":
      return labels.recorded;
    case "intentionally_not_recorded":
      return labels.intentionallyNotRecorded;
    case "existing_limit_event":
      return labels.existingLimitEvent;
    case "existing_provider_event":
      return labels.existingProviderEvent;
    case "not_yet_available":
      return labels.notYetAvailable;
    case "ambiguous_trace":
      return labels.ambiguousTrace;
    default:
      return null;
  }
};

type Props = {
  rows: FeedbackRow[];
  /**
   * How many rows the server read. Stated on screen because the panel's "N
   * open" counter counts only what it was given -- presenting a bounded read as
   * a total is how a backlog goes unnoticed.
   */
  rowLimit?: number;
  /**
   * Whether the viewer may change anything here. It only draws the write
   * controls locked, with the access they need; every route refuses on its own.
   */
  canWrite?: boolean;
};

/** The server's account of what happened to the submitter email, verbatim. */
type UserNotificationResult =
  | { queued: true; delivered: boolean }
  | {
      queued: false;
      reason:
        | "no_stage"
        | "already_notified"
        | "no_address"
        | "not_consented"
        | "operator_withheld";
    };

const statuses = ["open", "reviewing", "resolved", "closed"] as const;

/**
 * Whether the *answer* to this report can reach the reporter: an address is
 * all it needs (lib/feedbackLifecycleCore.ts,
 * docs/policy/email-notifications.md §3). The tick the
 * row also carries governs the receipt and the "in review" notice, which is a
 * different question and no longer this one -- reading them as one is what
 * made an operator's reply disappear on 2026-09-15.
 */
const canEmailReply = (feedback: FeedbackRow) =>
  feedbackStageRecipient({
    stage: "completed",
    email: feedback.email,
    emailUpdatesConsent: feedback.emailUpdatesConsent,
  }).canSend;

/** A written reply that never reached the reporter, and can still be sent. */
const canResendReply = (feedback: FeedbackRow) =>
  canEmailReply(feedback) &&
  Boolean(feedback.completionSnapshot?.userReply) &&
  (!feedback.replyDelivery || feedback.replyDelivery.status === "abandoned");

/**
 * Which report the detail pane shows. A report the operator chose stays shown
 * for as long as it is in the rows -- through a refresh, and through a status
 * change that moves it out of the active filter, so the reply's delivery line
 * does not vanish under their hand. With no choice, the first report still
 * waiting on someone in the visible list, else the first visible one.
 */
export const resolveSelectedFeedbackId = (
  items: readonly FeedbackRow[],
  visible: readonly FeedbackRow[],
  chosenId: string | null
): string | null => {
  if (chosenId && items.some((item) => item.id === chosenId)) return chosenId;
  const waiting = visible.find((item) => isFeedbackAwaitingOperator(item.status));
  return (waiting ?? visible[0])?.id ?? null;
};

/** The first line with text in it, for a report's summary in the list. */
export const feedbackFirstLine = (message: string) =>
  message.split(/\r?\n/).find((line) => line.trim())?.trim() ?? "";

/**
 * The sentence the toast adds about the submitter email. A failed send is
 * "queued for retry" -- never a failed status change, which by this point has
 * already committed.
 */
const userNotificationSentence = (
  result: UserNotificationResult | undefined,
  sentences: FeedbackInboxMessages["notification"]
) => {
  if (!result) return "";
  if (result.queued) {
    return result.delivered ? sentences.delivered : sentences.queued;
  }
  // Every outcome says something. Silence read as "sent" once, and the
  // reporter never got the reply.
  if (result.reason === "already_notified") return sentences.alreadyNotified;
  if (result.reason === "operator_withheld") return sentences.withheld;
  if (result.reason === "no_address") return sentences.noAddress;
  if (result.reason === "not_consented") return sentences.notConsented;
  return sentences.noStage;
};

/** One sentence for what became of a reply's email, in the reporter's row. */
const replyDeliverySentence = (
  feedback: FeedbackRow,
  copy: FeedbackInboxMessages["replyDelivery"]
) => {
  const delivery = feedback.replyDelivery;
  if (!delivery) return copy.none;
  const suffix = delivery.resent ? copy.resent : "";
  if (delivery.status === "delivered") {
    return `${copy.accepted(dateLabel(delivery.acceptedAt || delivery.updatedAt))}${suffix}`;
  }
  if (delivery.status === "abandoned") {
    const raw = delivery.lastErrorKind || "";
    const reason =
      copy.reasons[raw] ||
      copy.reasons[raw.split(":")[0]] ||
      raw ||
      copy.reasons.source_missing;
    return `${copy.abandoned(reason)}${suffix}`;
  }
  return `${copy.pending(delivery.attempts)}${suffix}`;
};

/** Open waits on someone, reviewing is being worked, the rest are finished. */
const statusTone = (status: string): AdminTone => {
  if (status === "resolved") return "ok";
  if (status === "reviewing") return "info";
  if (status === "closed") return "idle";
  return "warn";
};

const statusText = (status: string, m: FeedbackInboxMessages) =>
  (m.statuses as Record<string, string>)[status] ?? status;

const dateLabel = (value: string) => formatAestDateTime(value) ?? "-";

const escapeCsv = (value: unknown) => {
  const text = String(value ?? "");
  return `"${text.replace(/"/g, '""')}"`;
};

const supportReplyHref = (feedback: FeedbackRow) => {
  if (!feedback.email) return null;
  const subject = encodeURIComponent(`Tomverse support: ${feedback.type} request`);
  const body = encodeURIComponent(
    [
      `Hi,`,
      "",
      "Thanks for contacting Tomverse support. We reviewed your report and wanted to follow up.",
      "",
      "---",
      `Trace ID: ${feedback.traceId || "-"}`,
      `Model: ${feedback.modelId || "-"}`,
      `Plan: ${feedback.plan || "-"}`,
      `Path: ${feedback.path || "-"}`,
    ].join("\n")
  );
  return `mailto:${feedback.email}?subject=${subject}&body=${body}`;
};

const FIELD =
  "h-10 w-full rounded-xl border border-zinc-800 bg-zinc-950 pl-10 pr-3 text-sm text-white outline-none transition focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10";

/** The reporter's first letter in a quiet circle: identity, not a status colour. */
function FeedbackAvatar({ label }: { label: string }) {
  const initial = Array.from(label.trim())[0]?.toUpperCase() ?? "?";
  return (
    <span
      aria-hidden
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-sm font-bold text-zinc-200"
    >
      {initial}
    </span>
  );
}

export function FeedbackInboxPanel({ rows, rowLimit, canWrite = true }: Props) {
  const router = useRouter();
  const m = useAdminMessages(adminFeedbackInboxMessages);
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const requestedStatus = searchParams.get("status");
  const initialStatus =
    requestedStatus && statuses.includes(requestedStatus as (typeof statuses)[number])
      ? (requestedStatus as (typeof statuses)[number])
      : "all";
  const [items, setItems] = useServerSyncedRows(rows);
  const [query, setQuery] = useState(() => searchParams.get("q") || "");
  const [statusFilter, setStatusFilter] = useState<"all" | typeof statuses[number]>(
    initialStatus
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  /** The report the operator opened, by id -- never an index, so a refresh cannot move it. */
  const [chosenId, setChosenId] = useState<string | null>(null);
  /**
   * Below `lg` the list and the report share one column: this says which of
   * the two is showing. A link that lands on one report (`?q=<id>`) opens it.
   */
  const [showDetail, setShowDetail] = useState(() =>
    items.some((item) => item.id === (searchParams.get("q") || ""))
  );
  /**
   * Closing is never one click: resolved/closed go through a small dialog
   * that collects the outcome code and the user-facing reply, and previews
   * the email the reporter will receive.
   */
  const [closeTarget, setCloseTarget] = useState<{
    feedback: FeedbackRow;
    status: "resolved" | "closed";
    /**
     * Opened from a reply draft: the dialog starts from it. A support-triage
     * draft carries no outcome, so the operator picks one (policy section 2).
     */
    draft?: { outcomeCode?: FeedbackClosureOutcome; userReply: string };
  } | null>(null);
  // A dialog holding an operator's half-written reply, or a request in
  // flight, is never interrupted by the background refresh.
  const refreshInbox = useSupportInboxRefresh({
    paused: Boolean(closeTarget) || Boolean(busyId),
  });

  const updateLocation = (nextQuery: string, nextStatus: typeof statusFilter) => {
    const params = new URLSearchParams(searchParams.toString());
    if (nextQuery.trim()) params.set("q", nextQuery);
    else params.delete("q");
    if (nextStatus === "all") params.delete("status");
    else params.set("status", nextStatus);
    const suffix = params.toString();
    router.replace(suffix ? `${pathname}?${suffix}` : pathname, { scroll: false });
  };

  const filteredItems = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return items.filter((item) => {
      const statusMatches = statusFilter === "all" || item.status === statusFilter;
      if (!statusMatches) return false;
      if (!normalizedQuery) return true;
      return [
        item.id,
        item.email,
        item.type,
        item.status,
        item.message,
        item.traceId,
        item.modelId,
        item.plan,
        item.path,
        item.userAgent,
      ]
        .filter(Boolean)
        .some((value) => value!.toLowerCase().includes(normalizedQuery));
    });
  }, [items, query, statusFilter]);

  // Pin whatever the detail pane resolves to, so a report that arrives or a
  // refresh that reorders the list never swaps the one being read.
  const selectedId = resolveSelectedFeedbackId(items, filteredItems, chosenId);
  if (selectedId !== chosenId) setChosenId(selectedId);
  const selected = items.find((item) => item.id === selectedId) ?? null;

  // Unclosed, not just `open`: a verified-trace report arrives in `reviewing`.
  const openCount = items.filter((item) => isFeedbackAwaitingOperator(item.status)).length;

  const updateStatus = async (
    id: string,
    status: typeof statuses[number],
    closure?: {
      outcomeCode: FeedbackClosureOutcome;
      userReply?: string;
      /** False closes the report without announcing it to the reporter. */
      notifyReporter?: boolean;
    }
  ) => {
    if (busyId) return false;
    setBusyId(id);
    try {
      const response = await adminFetch(`/api/admin/feedback/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status,
          ...(closure
            ? {
                outcomeCode: closure.outcomeCode,
                ...(closure.userReply?.trim()
                  ? { userReply: closure.userReply.trim() }
                  : {}),
                ...(closure.notifyReporter === false
                  ? { notifyReporter: false }
                  : {}),
              }
            : {}),
        }),
      });
      const data = (await response.json().catch(() => null)) as {
        feedback?: FeedbackRow;
        userNotification?: UserNotificationResult;
        error?: string;
      } | null;
      if (!response.ok || !data?.feedback) {
        throw new Error(data?.error || m.toast.updateFailed);
      }
      setItems((current) =>
        current.map((item) =>
          item.id === id
            ? {
                ...item,
                ...data.feedback,
                createdAt: data.feedback?.createdAt || item.createdAt,
              }
            : item
        )
      );
      // The report an operator just closed stays open in the detail pane: the
      // reply's delivery line appears in it, and it should not vanish under
      // their hand.
      setChosenId(id);
      // Re-read the rows and the sidebar badge counts from the server: the
      // local merge above shows the change at once, the refresh makes every
      // count on the screen agree with it.
      refreshInbox();
      // The status change succeeded whatever happened to the email; the
      // sentence about the email only ever adds detail.
      dispatchAppToast(
        m.toast.updated(userNotificationSentence(data.userNotification, m.notification)),
        "success"
      );
      return true;
    } catch (error) {
      dispatchAppToast(
        error instanceof Error ? error.message : m.toast.updateFailedFallback,
        "error"
      );
      return false;
    } finally {
      setBusyId(null);
    }
  };

  /**
   * Sends a completion reply that was written but never sent -- reports closed
   * before the answer stopped needing the reporter's progress-notice tick.
   * The server re-checks everything and sends the stored text unchanged.
   */
  const resendReply = async (feedback: FeedbackRow) => {
    if (busyId) return;
    setBusyId(feedback.id);
    try {
      const response = await adminFetch(`/api/admin/feedback/${feedback.id}/resend-reply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      const data = (await response.json().catch(() => null)) as {
        code?: string;
      } | null;
      if (!response.ok) {
        dispatchAppToast(
          (data?.code && m.replyDelivery.resendRefused[data.code]) ||
            m.replyDelivery.resendFailed,
          "error"
        );
        return;
      }
      dispatchAppToast(m.replyDelivery.resendDone, "success");
    } catch {
      dispatchAppToast(m.replyDelivery.resendFailed, "error");
    } finally {
      setBusyId(null);
      refreshInbox();
    }
  };

  const copyContext = async (feedback: FeedbackRow) => {
    const text = [
      "Tomverse Feedback Context",
      `ID: ${feedback.id}`,
      `Status: ${feedback.status}`,
      `Type: ${feedback.type}`,
      `Email: ${feedback.email || "guest"}`,
      `Trace ID: ${feedback.traceId || "-"}`,
      `Model: ${feedback.modelId || "-"}`,
      `Plan: ${feedback.plan || "-"}`,
      `Attachments: ${feedback.attachmentCount}`,
      `Path: ${feedback.path || "-"}`,
      `Created: ${dateLabel(feedback.createdAt)}`,
      `User agent: ${feedback.userAgent || "-"}`,
      "",
      feedback.message,
    ].join("\n");

    try {
      await navigator.clipboard.writeText(text);
      dispatchAppToast(m.toast.contextCopied, "success");
    } catch {
      dispatchAppToast(m.toast.contextCopyFailed, "error");
    }
  };

  const exportCsv = () => {
    const csv = [
      ["id", "createdAt", "email", "type", "status", "traceId", "modelId", "plan", "path", "message"],
      ...filteredItems.map((feedback) => [
        feedback.id,
        feedback.createdAt,
        feedback.email || "",
        feedback.type,
        feedback.status,
        feedback.traceId || "",
        feedback.modelId || "",
        feedback.plan || "",
        feedback.path || "",
        feedback.message,
      ]),
    ]
      .map((line) => line.map(escapeCsv).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "tomverse-admin-feedback.csv";
    link.click();
    URL.revokeObjectURL(url);
  };

  const statusCount = (status: (typeof statuses)[number]) =>
    items.filter((item) => item.status === status).length;

  return (
    <section id="feedback" className="flex min-w-0 flex-col gap-4">
      {items.length === 0 ? (
        <AdminStateBlock
          kind="empty"
          title={m.emptyAll}
          detail={rowLimit ? m.rowLimit(rowLimit).trim() : undefined}
        />
      ) : (
        <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:items-start">
          <AdminTile
            as="div"
            data-testid="feedback-list"
            title={m.title}
            description={`${m.description}${rowLimit ? m.rowLimit(rowLimit) : ""}`}
            action={
              <AdminStatusChip tone={openCount > 0 ? "warn" : "ok"}>
                {m.openCount(openCount)}
              </AdminStatusChip>
            }
            className={showDetail ? "max-lg:hidden" : ""}
          >
            <div className="flex items-center gap-2">
              <label className="relative block min-w-0 flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" aria-hidden />
                <input
                  value={query}
                  onChange={(event) => {
                    const value = event.target.value;
                    setQuery(value);
                    setChosenId(null);
                    updateLocation(value, statusFilter);
                  }}
                  aria-label={m.searchPlaceholder}
                  placeholder={m.searchPlaceholder}
                  className={FIELD}
                />
              </label>
              <button
                type="button"
                onClick={exportCsv}
                title={m.exportCsv}
                aria-label={m.exportCsv}
                className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-zinc-700 text-zinc-200 transition hover:bg-zinc-800"
              >
                <Download className="h-4 w-4" aria-hidden />
              </button>
            </div>
            <div role="group" aria-label={m.statusFilterLabel} className="flex flex-wrap gap-2">
              {(["all", ...statuses] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  aria-pressed={statusFilter === status}
                  aria-label={m.statuses[status]}
                  onClick={() => {
                    setStatusFilter(status);
                    setChosenId(null);
                    updateLocation(query, status);
                  }}
                  className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-bold transition ${
                    statusFilter === status
                      ? "border-zinc-100 bg-zinc-100 text-zinc-950"
                      : "border-zinc-700 bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
                  }`}
                >
                  <span aria-hidden>{m.statuses[status]}</span>
                  {status !== "all" && statusCount(status) > 0 ? (
                    <span aria-hidden className="text-zinc-500">
                      {statusCount(status)}
                    </span>
                  ) : null}
                </button>
              ))}
            </div>
            {filteredItems.length === 0 ? (
              <AdminStateBlock kind="empty" title={m.empty} />
            ) : (
              <ul className="flex min-w-0 flex-col gap-1.5">
                {filteredItems.map((feedback) => (
                  <li key={feedback.id} className="min-w-0">
                    <FeedbackListItem
                      feedback={feedback}
                      selected={feedback.id === selectedId}
                      onSelect={() => {
                        setChosenId(feedback.id);
                        setShowDetail(true);
                      }}
                      m={m}
                    />
                  </li>
                ))}
              </ul>
            )}
          </AdminTile>

          <div className={`flex min-w-0 flex-col gap-3 ${showDetail ? "" : "max-lg:hidden"}`}>
            <button
              type="button"
              onClick={() => setShowDetail(false)}
              className="inline-flex min-h-10 items-center gap-1.5 self-start rounded-xl px-2 text-sm font-bold text-blue-300 hover:bg-blue-500/10 lg:hidden"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden />
              {m.backToList}
            </button>
            {selected ? (
              <FeedbackDetail
                key={selected.id}
                feedback={selected}
                busy={busyId === selected.id}
                canWrite={canWrite}
                m={m}
                onCopy={() => void copyContext(selected)}
                onResend={() => void resendReply(selected)}
                onStatus={(status) => void updateStatus(selected.id, status)}
                onOpenClosing={(target) => setCloseTarget({ feedback: selected, ...target })}
              />
            ) : (
              <AdminStateBlock kind="empty" title={m.pickOne} />
            )}
          </div>
        </div>
      )}

      {closeTarget ? (
        <FeedbackCompletionDialog
          feedback={closeTarget.feedback}
          status={closeTarget.status}
          draft={closeTarget.draft}
          busy={busyId === closeTarget.feedback.id}
          onCancel={() => setCloseTarget(null)}
          onConfirm={async (closure) => {
            const done = await updateStatus(
              closeTarget.feedback.id,
              closeTarget.status,
              closure
            );
            if (done) setCloseTarget(null);
          }}
        />
      ) : null}
    </section>
  );
}

/**
 * One report in the list: who, when, its state and its first line. A reply
 * that never reached the reporter is named here, because the resend offer sits
 * in the report itself and a finished one is otherwise a quiet row.
 */
export function FeedbackListItem({
  feedback,
  selected,
  onSelect,
  m,
}: {
  feedback: FeedbackRow;
  selected: boolean;
  onSelect: () => void;
  m: FeedbackInboxMessages;
}) {
  return (
    <button
      type="button"
      data-testid="feedback-list-item"
      data-feedback-id={feedback.id}
      aria-current={selected ? "true" : undefined}
      onClick={onSelect}
      className={`flex w-full min-w-0 cursor-pointer items-start gap-3 rounded-2xl border p-3 text-left transition ${
        selected
          ? "border-blue-500 bg-blue-500/10"
          : "border-transparent hover:bg-zinc-800"
      }`}
    >
      <FeedbackAvatar label={feedback.email || m.guest} />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <AdminStatusChip tone={statusTone(feedback.status)}>
            {statusText(feedback.status, m)}
          </AdminStatusChip>
          <span className="whitespace-nowrap text-xs text-zinc-500">
            {dateLabel(feedback.createdAt)}
          </span>
          {canResendReply(feedback) && (
            <span data-testid="feedback-fold-reply-undelivered">
              <AdminStatusChip tone="warn">{m.foldReplyUndelivered}</AdminStatusChip>
            </span>
          )}
        </span>
        <span className="mt-1 block truncate text-sm font-bold text-zinc-100">
          {feedbackFirstLine(feedback.message) || "-"}
        </span>
        <span className="block truncate text-xs text-zinc-500">
          {feedback.email || m.guest}
        </span>
      </span>
    </button>
  );
}

/**
 * The open report as a conversation: the reporter's message, what the server
 * knows about it, the proposals made for it, then the ways to answer and move
 * it. Internal detail (ids, browser, app version) is folded into the technical
 * details at the bottom.
 */
function FeedbackDetail({
  feedback,
  busy,
  canWrite,
  m,
  onCopy,
  onResend,
  onStatus,
  onOpenClosing,
}: {
  feedback: FeedbackRow;
  busy: boolean;
  canWrite: boolean;
  m: FeedbackInboxMessages;
  onCopy: () => void;
  onResend: () => void;
  onStatus: (status: (typeof statuses)[number]) => void;
  onOpenClosing: (target: {
    status: "resolved" | "closed";
    draft?: { userReply: string };
  }) => void;
}) {
  const verificationLabel = traceVerificationLabel(feedback, m.verification);
  const availabilityLabel = evidenceAvailabilityLabel(feedback.evidenceAvailability, m.evidence);
  const replyHref = supportReplyHref(feedback);
  return (
    <AdminTile
      as="article"
      data-testid="feedback-entry"
      data-feedback-id={feedback.id}
      className="min-w-0 break-words"
    >
      <div className="flex flex-wrap items-start gap-3">
        <FeedbackAvatar label={feedback.email || m.guest} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-bold text-white">{feedback.email || m.guest}</p>
          <p className="truncate text-xs text-zinc-400">
            {[feedback.plan, feedback.type].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <AdminStatusChip tone={statusTone(feedback.status)}>
            {statusText(feedback.status, m)}
          </AdminStatusChip>
          {/*
            Whether the reporter asked for *progress* notices. The answer to
            their report is a separate question with a separate rule
            (canEmailReply), and conflating the two is the defect this badge
            used to feed.
          */}
          <span data-testid="feedback-notify-badge" className="inline-flex">
            <AdminStatusChip tone={feedback.emailUpdatesConsent ? "ok" : "idle"}>
              <BellRing className="h-3 w-3" aria-hidden />
              {feedback.emailUpdatesConsent ? m.emailUpdatesOn : m.noEmailUpdates}
            </AdminStatusChip>
          </span>
          {feedback.userId ? (
            <a
              href={`/admin/users/${encodeURIComponent(feedback.userId)}`}
              className="inline-flex min-h-8 items-center rounded-xl border border-zinc-700 bg-zinc-900 px-3 text-xs font-bold text-zinc-100 hover:bg-zinc-800"
            >
              {m.viewUser}
            </a>
          ) : null}
        </div>
      </div>

      <div className="rounded-2xl bg-zinc-950 p-4">
        <p className="whitespace-pre-wrap text-sm leading-6 text-zinc-100 [overflow-wrap:anywhere]">
          {feedback.message}
        </p>
        <p className="mt-2 text-xs text-zinc-500">
          {dateLabel(feedback.createdAt)} · {feedback.type}
        </p>
      </div>

      {/*
        What the server can vouch for, kept visually apart from the reporter's
        own words above. It is either an authenticated fact from the signed
        token or an evidence row, or it is labelled as a client claim. Phase 1
        shows observability only -- no auto-fix state is invented here.
      */}
      {verificationLabel ? (
        <div
          data-testid="feedback-trace-verification"
          className={`grid gap-1 rounded-xl px-3 py-2 text-xs ${
            feedback.errorReportVerification === "verified"
              ? "bg-emerald-500/10 text-emerald-300"
              : "bg-amber-500/10 text-amber-300"
          }`}
        >
          <span className="font-bold">{verificationLabel}</span>
          <span className="text-zinc-400 [overflow-wrap:anywhere]">
            {m.traceSource}
            {feedback.errorReportVerification === "verified"
              ? m.traceSourceAuthenticated
              : m.traceSourceClaim(feedback.traceProvenance || "unknown")}
          </span>
          {availabilityLabel ? <span className="text-zinc-400">{availabilityLabel}</span> : null}
        </div>
      ) : null}

      {feedback.autoFixCase?.analysis ? (
        <TraceAnalysisBlock analysis={feedback.autoFixCase.analysis} m={m} />
      ) : null}
      {feedback.triage ? (
        <TriageProposal
          triage={feedback.triage}
          m={m}
          canWrite={canWrite}
          onUseDraft={
            isTerminalFeedbackStatus(feedback.status)
              ? undefined
              : (userReply) => onOpenClosing({ status: "resolved", draft: { userReply } })
          }
        />
      ) : null}

      {isTerminalFeedbackStatus(feedback.status) ? (
        <div
          data-testid="feedback-reply-delivery"
          className="flex flex-col gap-2 rounded-xl border border-zinc-800 bg-zinc-950 p-3 text-xs leading-5 text-zinc-300"
        >
          <span>
            <span className="text-zinc-500">{m.replyDelivery.label}: </span>
            {replyDeliverySentence(feedback, m.replyDelivery)}
          </span>
          {canResendReply(feedback) ? (
            <span className="flex flex-col items-start gap-1">
              {/*
                The text the mail will carry, read from the same record the
                renderer uses -- not the row's latest reply, which can differ
                once a report has been closed twice.
              */}
              <span
                data-testid="feedback-reply-resend-preview"
                className="w-full whitespace-pre-wrap rounded-lg border border-zinc-800 bg-zinc-900 p-2 text-left text-zinc-200"
              >
                <span className="block text-zinc-500">{m.replyDelivery.previewLabel}</span>
                {feedback.completionSnapshot?.userReply}
              </span>
              <AdminWriteButton
                data-testid="feedback-reply-resend"
                writable={canWrite}
                requiredRole="support"
                disabled={busy}
                onClick={onResend}
                className="min-h-11"
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Mail className="h-3.5 w-3.5" aria-hidden />}
                {busy ? m.replyDelivery.resending : m.replyDelivery.resend}
              </AdminWriteButton>
              <span className="text-zinc-500">{m.replyDelivery.resendHint}</span>
            </span>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-col gap-3 rounded-2xl border border-zinc-800 p-3">
        <p className="text-sm font-bold text-white">{m.answerTitle}</p>
        <div className="flex flex-wrap items-center gap-2">
          {!isTerminalFeedbackStatus(feedback.status) ? (
            <AdminWriteButton
              writable={canWrite}
              requiredRole="support"
              disabled={busy}
              onClick={() => onOpenClosing({ status: "resolved" })}
            >
              <Mail className="h-3.5 w-3.5" aria-hidden />
              {m.replyAndResolve}
            </AdminWriteButton>
          ) : null}
          <button
            type="button"
            onClick={onCopy}
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900 px-4 text-sm font-bold text-zinc-100 transition hover:bg-zinc-800"
          >
            <Clipboard className="h-3.5 w-3.5" aria-hidden />
            {m.copyContext}
          </button>
          {replyHref ? (
            <a
              href={replyHref}
              className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-3 text-sm font-bold text-blue-300 transition hover:bg-blue-500/10"
            >
              <Mail className="h-3.5 w-3.5" aria-hidden />
              {m.reply}
            </a>
          ) : null}
        </div>
        <div role="group" aria-label={m.changeStatus} className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-zinc-400">{m.changeStatus}</span>
          {statuses.map((status) => {
            // The status a report already has is normally a dead
            // button. The exception is a closure the reporter was
            // never told about: pressing it again is how the
            // withheld announcement finally goes out, and without
            // that the withhold checkbox would be a one-way door.
            const canStillAnnounce =
              feedback.status === status &&
              isTerminalFeedbackStatus(status) &&
              !feedback.completionSnapshot &&
              canEmailReply(feedback);
            return (
              <AdminWriteButton
                key={status}
                variant="secondary"
                size="sm"
                writable={canWrite}
                requiredRole="support"
                data-testid={canStillAnnounce ? "feedback-status-announce-again" : undefined}
                disabled={busy || (feedback.status === status && !canStillAnnounce)}
                onClick={() =>
                  isTerminalFeedbackStatus(status)
                    ? // Closing asks for the outcome and the
                      // user-facing reply first; it is never one click.
                      onOpenClosing({ status })
                    : onStatus(status)
                }
              >
                {busy && feedback.status !== status ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                ) : feedback.status === status ? (
                  <span aria-hidden className="h-2 w-2 rounded-full bg-emerald-500" />
                ) : null}
                {m.statuses[status]}
              </AdminWriteButton>
            );
          })}
        </div>
        {feedback.emailUpdatesConsent && feedback.email && feedback.status === "open" ? (
          <p
            data-testid="feedback-reviewing-email-hint"
            className="text-xs font-semibold leading-5 text-blue-300"
          >
            {m.reviewingEmailHint}
          </p>
        ) : null}
      </div>

      <AdminNotesBox targetType="Feedback" targetId={feedback.id} />

      <AdminTechInfo summary={m.techSummary}>
        <div className="grid gap-1.5 [overflow-wrap:anywhere] md:grid-cols-2">
          <span>{m.meta.id(feedback.id)}</span>
          <span>{m.meta.trace(feedback.traceId || "-")}</span>
          <span>{m.meta.model(feedback.modelId || "-")}</span>
          <span>{m.meta.plan(feedback.plan || "-")}</span>
          <span>{m.meta.attachments(feedback.attachmentCount)}</span>
          <span>{m.meta.language(feedback.language)}</span>
          <span>{m.meta.path(feedback.path || "-")}</span>
          <span className="md:col-span-2">{m.meta.userAgent(feedback.userAgent || "-")}</span>
          {feedback.clientErrorCode ? <span>{m.clientCode(feedback.clientErrorCode)}</span> : null}
          {feedback.autoFixCase ? (
            <span data-testid="feedback-autofix-case" className="md:col-span-2">
              {m.shadowDiagnosis}
              {feedback.autoFixCase.state}
              {feedback.autoFixCase.classification
                ? ` — ${feedback.autoFixCase.classification}`
                : ""}
              {feedback.autoFixCase.ineligibilityReason
                ? ` (${feedback.autoFixCase.ineligibilityReason})`
                : ""}
            </span>
          ) : null}
        </div>
        {feedback.traceEvidence ? (
          <div
            data-testid="feedback-trace-evidence"
            className="mt-3 grid gap-1.5 border-t border-zinc-800 pt-3 [overflow-wrap:anywhere] md:grid-cols-2"
          >
            <span>
              {m.evidenceRow.serverCode(
                feedback.traceEvidence.errorCode || "-",
                feedback.traceEvidence.classificationSource
              )}
            </span>
            <span>
              {m.evidenceRow.route(feedback.traceEvidence.routeClass)}
              {feedback.traceEvidence.phase ? ` / ${feedback.traceEvidence.phase}` : ""}
            </span>
            <span>
              {m.evidenceRow.release(
                feedback.traceEvidence.release || "-",
                feedback.traceEvidence.environment
              )}
            </span>
            <span>
              {m.evidenceRow.provider(
                feedback.traceEvidence.provider || "-",
                feedback.traceEvidence.modelId || "-"
              )}
            </span>
            <span>{m.evidenceRow.occurred(dateLabel(feedback.traceEvidence.occurredAt))}</span>
            <span>{m.evidenceRow.sentryEvent(feedback.traceEvidence.sentryEventId || "-")}</span>
          </div>
        ) : null}
      </AdminTechInfo>
    </AdminTile>
  );
}

/**
 * The small closing dialog: outcome code, the user-facing reply, and a preview
 * of exactly what the reporter will be emailed. The preview is rendered by the
 * same builder the delivery queue uses, in the language the report was
 * submitted in, so what the admin approves is what gets sent.
 *
 * The reply here is the SUBMITTER-facing text. Internal admin notes live in
 * AdminNotesBox and never reach an email.
 */
function FeedbackCompletionDialog({
  feedback,
  status,
  draft,
  busy,
  onCancel,
  onConfirm,
}: {
  feedback: FeedbackRow;
  status: "resolved" | "closed";
  draft?: { outcomeCode?: FeedbackClosureOutcome; userReply: string };
  busy: boolean;
  onCancel: () => void;
  onConfirm: (closure: {
    outcomeCode: FeedbackClosureOutcome;
    userReply?: string;
    notifyReporter?: boolean;
  }) => void;
}) {
  // A draft without an outcome leaves it unchosen ("") until the operator picks one.
  const [outcomeCode, setOutcomeCode] = useState<FeedbackClosureOutcome | "">(
    draft ? (draft.outcomeCode ?? "") : feedback.type === "bug" ? "fixed" : "answered"
  );
  const m = useAdminMessages(adminFeedbackInboxMessages);
  const [userReply, setUserReply] = useState(
    draft?.userReply ?? (feedback.userReply || "")
  );
  /**
   * Withholding this one announcement. Off by default -- the reporter asked a
   * question and the answer is the point -- but a duplicate of something they
   * already have an answer to does not need a second email, and without this
   * the only way to avoid one is to leave the report open.
   */
  const [withholdEmail, setWithholdEmail] = useState(false);
  const selectRef = useRef<HTMLSelectElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  // Mounted only while the completion dialog is open (#838).
  useRegisterOpenModal(true, dialogRef);

  useEffect(() => {
    selectRef.current?.focus();
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    };
    document.addEventListener("keydown", handleKeyDown, true);
    return () => document.removeEventListener("keydown", handleKeyDown, true);
  }, [onCancel]);

  const replyState = feedbackUserReplyState(userReply);
  const replyValid = replyState === "empty" || replyState === "ready";
  const notifiable = canEmailReply(feedback);
  // Closed is not the same as announced. An operator can close a report
  // without announcing it, and a report closed before the lifecycle events
  // existed never had one either -- in both cases the one announcement this
  // stage gets is still unspent. The completed event is what holds that claim,
  // and it is what the server checks before it queues anything. (It says the
  // attempt was made, not that the mail arrived: an address removed since, or
  // a suppression, still refuses the send.)
  const alreadyCompleted = Boolean(feedback.completionSnapshot);
  const preview = useMemo(
    () =>
      outcomeCode === ""
        ? null
        : buildFeedbackLifecycleEmail("completed", {
            reference: feedbackReferenceFromId(feedback.id),
            type: feedback.type,
            language: feedback.language,
            outcomeCode,
            userReply: userReply.trim() || null,
          }),
    [feedback.id, feedback.language, feedback.type, outcomeCode, userReply]
  );

  return (
    <div
      data-testid="feedback-completion-layer"
      className="fixed inset-0 z-[140] flex items-center justify-center bg-black/70 p-4"
    >
      <button
        type="button"
        aria-label={m.dialog.cancel}
        onClick={onCancel}
        className="absolute inset-0 h-full w-full cursor-default"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={m.dialog.label(m.statuses[status])}
        data-testid="feedback-completion-dialog"
        className="relative z-10 max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-y-auto rounded-3xl border border-zinc-800 bg-zinc-900 p-5 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold capitalize text-white">
              {m.dialog.title(m.statuses[status])}
            </h3>
            <p
              data-testid="feedback-completion-email-intent"
              className="mt-1 text-xs leading-5 text-zinc-400"
            >
              {notifiable
                ? alreadyCompleted
                  ? m.dialog.alreadyCompleted
                  : withholdEmail
                    ? m.dialog.withheld
                    : m.dialog.willSendTo(feedback.email as string)
                : m.dialog.cannotSend}
            </p>
          </div>
          <button
            type="button"
            data-testid="feedback-completion-cancel"
            onClick={onCancel}
            aria-label={m.dialog.cancel}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-zinc-500 transition hover:bg-zinc-800"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>

        <label className="mt-4 block text-xs font-bold text-zinc-400">
          {m.dialog.outcome}
          <select
            ref={selectRef}
            data-testid="feedback-completion-outcome"
            value={outcomeCode}
            onChange={(event) =>
              setOutcomeCode(event.target.value as FeedbackClosureOutcome)
            }
            className="mt-1.5 h-11 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 text-sm text-white outline-none transition focus:border-blue-500"
          >
            {outcomeCode === "" ? (
              <option value="" disabled>
                {m.dialog.chooseOutcome}
              </option>
            ) : null}
            {FEEDBACK_CLOSURE_OUTCOMES.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
        </label>

        <label className="mt-4 block text-xs font-bold text-zinc-400">
          {notifiable && !alreadyCompleted && !withholdEmail
            ? m.dialog.reply
            : m.dialog.replyInternal}
          <textarea
            data-testid="feedback-completion-reply"
            value={userReply}
            onChange={(event) => setUserReply(event.target.value)}
            rows={3}
            maxLength={FEEDBACK_USER_REPLY_MAX_LENGTH}
            aria-invalid={!replyValid ? true : undefined}
            className="mt-1.5 w-full resize-y rounded-xl border border-zinc-800 bg-zinc-950 p-3 text-sm leading-6 text-white outline-none transition focus:border-blue-500"
          />
        </label>
        <p
          data-testid="feedback-completion-reply-hint"
          role="status"
          className={`mt-1 text-xs font-semibold leading-5 ${
            replyValid ? "text-zinc-500" : "text-amber-300"
          }`}
        >
          {replyState === "tooShort"
            ? m.dialog.replyTooShort(FEEDBACK_USER_REPLY_MIN_LENGTH)
            : m.dialog.replyHint(userReply.trim().length, FEEDBACK_USER_REPLY_MAX_LENGTH)}
        </p>

        {notifiable && !alreadyCompleted ? (
          <label className="mt-4 flex items-start gap-2 rounded-xl border border-zinc-800 bg-zinc-950 p-3 text-xs font-semibold leading-5 text-zinc-200">
            <input
              type="checkbox"
              data-testid="feedback-completion-withhold"
              checked={withholdEmail}
              onChange={(event) => setWithholdEmail(event.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 accent-blue-600"
            />
            <span>
              {m.dialog.withholdLabel}
              <span className="mt-1 block font-normal text-zinc-500">
                {m.dialog.withholdHint}
              </span>
            </span>
          </label>
        ) : null}

        {preview && notifiable && !alreadyCompleted && !withholdEmail ? (
          <div
            data-testid="feedback-completion-preview"
            className="mt-4 rounded-xl border border-zinc-800 bg-zinc-950 p-3"
          >
            <p className="text-xs font-bold text-zinc-400">
              {m.dialog.preview(feedback.language)}
            </p>
            <p className="mt-2 text-sm font-bold text-white">{preview.subject}</p>
            <pre className="mt-2 max-h-40 overflow-y-auto whitespace-pre-wrap font-sans text-xs leading-5 text-zinc-300">
              {preview.text}
            </pre>
          </div>
        ) : null}

        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-10 rounded-xl border border-zinc-700 bg-zinc-900 px-4 text-sm font-bold text-zinc-100 transition hover:bg-zinc-800"
          >
            {m.dialog.cancel}
          </button>
          <AdminWriteButton
            data-testid="feedback-completion-confirm"
            disabled={busy || !replyValid || outcomeCode === ""}
            onClick={() =>
              outcomeCode !== "" &&
              onConfirm({
                outcomeCode,
                ...(userReply.trim() ? { userReply: userReply.trim() } : {}),
                ...(withholdEmail ? { notifyReporter: false } : {}),
              })
            }
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
            {draft
              ? notifiable &&
                !alreadyCompleted &&
                !withholdEmail &&
                userReply.trim()
                ? m.replyDraftAction.sendAndResolve
                : m.replyDraftAction.resolveOnly
              : notifiable && !alreadyCompleted && !withholdEmail
                ? m.dialog.confirm(m.statuses[status])
                : m.dialog.confirmWithoutEmail}
          </AdminWriteButton>
        </div>
      </div>
    </div>
  );
}

/** What the model read in a verified trace's recorded facts, and where the fix went. Read-only. */
export function TraceAnalysisBlock({
  analysis,
  m,
}: {
  analysis: NonNullable<NonNullable<FeedbackRow["autoFixCase"]>["analysis"]>;
  m: FeedbackInboxMessages;
}) {
  return (
    <div
      className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3 text-sm leading-6 text-zinc-200"
      data-testid="feedback-trace-analysis"
    >
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-bold text-amber-300">{m.traceAnalysisTitle}</span>
        {analysis.status === "done" ? (
          <>
            <AdminStatusChip tone="warn">
              {(m.traceAnalysisKinds as Record<string, string>)[analysis.kind] ?? analysis.kind}
            </AdminStatusChip>
            <span className="text-zinc-400">
              {(m.traceAnalysisConfidence as Record<string, string>)[analysis.confidence] ?? analysis.confidence}
            </span>
          </>
        ) : null}
      </div>
      {analysis.status === "done" ? (
        <>
          <p className="mt-2">
            <span className="font-bold">{m.traceAnalysisCause}: </span>
            {analysis.cause}
          </p>
          <p className="mt-1">
            <span className="font-bold">{m.traceAnalysisRecommendation}: </span>
            {analysis.recommendation}
          </p>
          {analysis.prNumber ? (
            <a
              className="mt-2 inline-block font-medium text-blue-300 underline"
              data-testid="feedback-trace-analysis-pr"
              href={`https://github.com/mposition/Tomverse/pull/${analysis.prNumber}`}
              rel="noreferrer"
              target="_blank"
            >
              {m.traceAnalysisFixPr} #{analysis.prNumber}
            </a>
          ) : analysis.handedOff ? (
            <p className="mt-2 text-xs text-zinc-400">{m.traceAnalysisFixRunning}</p>
          ) : null}
        </>
      ) : (
        <p className="mt-2 text-xs text-zinc-400">{m.traceAnalysisFailed}</p>
      )}
    </div>
  );
}

/**
 * The support-triage proposal under a report: its lane and where the lane
 * came from, links to the reports the model named as duplicates, and the
 * reply draft with a copy button. Read-only: nothing here sends or changes
 * the report.
 */
export function TriageProposal({
  triage,
  m,
  onUseDraft,
  canWrite = true,
}: {
  triage: NonNullable<FeedbackRow["triage"]>;
  m: FeedbackInboxMessages;
  /** Opens the closing dialog with the draft as the reply; absent on a closed report. */
  onUseDraft?: (userReply: string) => void;
  canWrite?: boolean;
}) {
  const laneLabel =
    (m.triageLanes as Record<string, string>)[triage.lane] ?? triage.lane;
  return (
    <div
      className="rounded-xl border border-dashed border-blue-500/40 bg-blue-500/5 p-3"
      data-testid="feedback-triage-proposal"
    >
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-bold text-blue-300">{m.triageTitle}</span>
        <AdminStatusChip tone="info">{laneLabel}</AdminStatusChip>
        <span className="text-zinc-400">
          {triage.laneSource === "llm" ? m.triageByModel : m.triageByKeyword}
        </span>
      </div>
      {triage.duplicateOf.length > 0 ? (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-zinc-300">
          <span>{m.triageDuplicates}:</span>
          {triage.duplicateOf.map((id) => (
            <a
              key={id}
              href={`/admin/support?tab=feedback&q=${encodeURIComponent(id)}`}
              className="font-mono text-blue-300 underline underline-offset-2 hover:text-blue-200"
            >
              {id.slice(0, 10)}
            </a>
          ))}
        </div>
      ) : null}
      {triage.replyDraft ? (
        <div className="mt-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
            <span>{m.triageDraft}</span>
            <span className="flex flex-wrap gap-2">
              {onUseDraft ? (
                <AdminWriteButton
                  size="sm"
                  variant="ghost"
                  writable={canWrite}
                  requiredRole="support"
                  data-testid="feedback-triage-use-draft"
                  onClick={() => onUseDraft(triage.replyDraft ?? "")}
                >
                  <Mail className="h-3 w-3" aria-hidden />
                  {m.triageUseDraft}
                </AdminWriteButton>
              ) : null}
              <button
                type="button"
                onClick={() => void navigator.clipboard?.writeText(triage.replyDraft ?? "")}
                className="inline-flex min-h-8 items-center gap-1 rounded-xl border border-zinc-700 bg-zinc-900 px-3 text-xs font-bold text-zinc-100 transition hover:bg-zinc-800"
              >
                <Clipboard className="h-3 w-3" aria-hidden />
                {m.triageCopyDraft}
              </button>
            </span>
          </div>
          <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-zinc-200 [overflow-wrap:anywhere]">{triage.replyDraft}</p>
        </div>
      ) : null}
    </div>
  );
}
