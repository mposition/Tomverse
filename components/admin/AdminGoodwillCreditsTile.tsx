"use client";

import { useEffect, useState } from "react";
import { AdminApiFailureNotice } from "@/components/admin/AdminApiFailureNotice";
import { AdminTile } from "@/components/admin/ui/AdminTile";
import { AdminWriteButton } from "@/components/admin/ui/AdminWriteButton";
import { useAdminLocale, useAdminMessages } from "@/components/admin/AdminLocaleProvider";
import { describeAdminApiFailure, type AdminApiFailure } from "@/lib/adminApiOutcome";
import { adminDateTimeLabel as dateTimeLabel } from "@/lib/adminDateTime";
import { adminFetch } from "@/lib/adminFetch";
import { adminIntlLocale } from "@/lib/adminLocale";
import { adminUsersMessages } from "@/lib/adminMessages/users";
import { dispatchAppToast } from "@/lib/appToast";
import {
  GOODWILL_MAX_CREDITS_PER_GRANT,
  GOODWILL_REASON_CODES,
  GOODWILL_VALIDITY_DAYS,
  type GoodwillReasonCode,
} from "@/lib/goodwillCreditGrantCore";

type GoodwillGrant = {
  id: string;
  credits: number;
  reasonCode: string;
  reason: string;
  incidentKey: string | null;
  grantedByEmail: string | null;
  expiresAt: string;
  createdAt: string;
  remainingCredits?: number;
};

const fieldClass =
  "h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-sm text-white outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10";

const CONFIRM_TEXT = "GRANT CREDITS";

/** The account's recent grants, or null when they could not be read. */
const fetchGrants = (userId: string): Promise<GoodwillGrant[] | null> =>
  adminFetch(`/api/admin/users/${encodeURIComponent(userId)}/goodwill-credits`, {
    cache: "no-store",
  })
    .then((response) => response.json())
    .then((data: { grants?: GoodwillGrant[] } | null) => data?.grants ?? null)
    .catch(() => null);

/**
 * The goodwill grant form and the account's grant history
 * (docs/policy/goodwill-credit-grants.md).
 *
 * The request key is made once per intended grant and kept across retries and
 * edits, so a second click or a retry after a dropped response replays the
 * first grant instead of writing another. An edited retry of a grant that did
 * land is refused by the server as a payload mismatch rather than granted
 * twice. The key changes only once the operator has seen the outcome: after a
 * success, a replay or that mismatch.
 */
export function AdminGoodwillCreditsTile({
  userId,
  writable,
  timeZone,
  onGranted,
  returnTo,
}: {
  userId: string;
  writable: boolean;
  timeZone: string;
  onGranted: () => void;
  /** Where the re-authentication link returns to, when it is not this page's path. */
  returnTo?: string;
}) {
  const [shownFailure, setShownFailure] = useState<AdminApiFailure | null>(null);
  const m = useAdminMessages(adminUsersMessages).detail.goodwill;
  const { locale } = useAdminLocale();
  const intl = adminIntlLocale(locale);
  const [grants, setGrants] = useState<GoodwillGrant[]>([]);
  const [credits, setCredits] = useState("");
  const [reasonCode, setReasonCode] = useState<GoodwillReasonCode>("service_outage");
  const [incidentKey, setIncidentKey] = useState("");
  const [note, setNote] = useState("");
  const [confirm, setConfirm] = useState("");
  const [requestKey, setRequestKey] = useState(() => crypto.randomUUID());
  const [duplicateOf, setDuplicateOf] = useState<GoodwillGrant | null>(null);
  const [busy, setBusy] = useState(false);

  // The history is read once per account; a grant's response carries the
  // refreshed list. It is read again only when an outcome is unknown.
  useEffect(() => {
    let cancelled = false;
    fetchGrants(userId).then((list) => {
      if (!cancelled && list) setGrants(list);
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const reloadGrants = () =>
    fetchGrants(userId).then((list) => {
      if (list) setGrants(list);
    });

  // An edit keeps the request key (see above); only the duplicate warning,
  // which was about the old values, no longer applies.
  const edit = <T,>(setter: (value: T) => void) => (value: T) => {
    setter(value);
    setDuplicateOf(null);
  };

  const amount = Number(credits);
  const valid =
    Number.isInteger(amount) &&
    amount >= 1 &&
    amount <= GOODWILL_MAX_CREDITS_PER_GRANT &&
    note.trim().length >= 5 &&
    confirm === CONFIRM_TEXT;

  const submit = async (acknowledgeDuplicateOf: string | null) => {
    if (busy || !valid) return;
    setBusy(true);
    try {
      const response = await adminFetch(
        `/api/admin/users/${encodeURIComponent(userId)}/goodwill-credits`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            credits: amount,
            reasonCode,
            reason: note.trim(),
            incidentKey: incidentKey.trim() || null,
            idempotencyKey: requestKey,
            acknowledgeDuplicateOf,
            confirmText: confirm,
          }),
        }
      );
      const data = (await response.json().catch(() => null)) as {
        success?: boolean;
        replayed?: boolean;
        emailQueued?: boolean;
        grant?: GoodwillGrant;
        grants?: GoodwillGrant[];
        error?: string;
        code?: string;
        approvalId?: string;
        existingGrant?: GoodwillGrant;
      } | null;
      if (data?.code === "GOODWILL_DUPLICATE_INCIDENT" && data.existingGrant) {
        // Nothing was written under this key, so the acknowledged retry
        // keeps it: a dropped response to that retry still replays.
        setDuplicateOf(data.existingGrant);
        return;
      }
      if (data?.code === "GOODWILL_GRANT_PAYLOAD_MISMATCH") {
        // An earlier submit with this key did land, and the values have
        // changed since. Show what landed and make the operator confirm a new
        // grant from scratch rather than resubmitting.
        await reloadGrants();
        setConfirm("");
        setDuplicateOf(null);
        setRequestKey(crypto.randomUUID());
      }
      if (!response.ok || !data?.success || !data.grant) {
        const failure = describeAdminApiFailure({
          status: response.status,
          error: data?.error,
          code: data?.code,
          approvalId: data?.approvalId,
          fallback: m.failed,
          locale,
        });
        dispatchAppToast(failure.message, failure.tone);
        setShownFailure(failure);
        return;
      }
      setShownFailure(null);
      if (data.grants) setGrants(data.grants);
      setCredits("");
      setIncidentKey("");
      setNote("");
      setConfirm("");
      setDuplicateOf(null);
      setRequestKey(crypto.randomUUID());
      const amountLabel = data.grant.credits.toLocaleString(intl);
      dispatchAppToast(
        data.replayed
          ? data.emailQueued
            ? m.replayed
            : m.replayedNoEmail
          : data.emailQueued
            ? m.done(amountLabel)
            : m.doneNoEmail(amountLabel),
        data.emailQueued ? "success" : "info"
      );
      onGranted();
    } catch {
      // The outcome is unknown: keep the key so a retry replays rather than
      // grants again, and show whatever did land.
      dispatchAppToast(m.failed, "error");
      await reloadGrants();
    } finally {
      setBusy(false);
    }
  };

  const reasonLabel = (code: string) =>
    (m.reasons as Record<string, string>)[code] ?? code;

  return (
    <AdminTile
      title={m.title}
      description={m.description(
        GOODWILL_MAX_CREDITS_PER_GRANT.toLocaleString(intl),
        GOODWILL_VALIDITY_DAYS
      )}
      data-testid="admin-goodwill-credits"
    >
      <div className="grid gap-3 md:grid-cols-[8rem_1fr_1fr]">
        <input
          type="number"
          inputMode="numeric"
          min={1}
          max={GOODWILL_MAX_CREDITS_PER_GRANT}
          step={1}
          value={credits}
          onChange={(event) => edit(setCredits)(event.target.value)}
          placeholder={m.creditsLabel}
          aria-label={m.creditsLabel}
          className={fieldClass}
          disabled={busy}
        />
        <select
          value={reasonCode}
          onChange={(event) => edit(setReasonCode)(event.target.value as GoodwillReasonCode)}
          aria-label={m.reasonCodeLabel}
          className={fieldClass}
          disabled={busy}
        >
          {GOODWILL_REASON_CODES.map((code) => (
            <option key={code} value={code}>
              {reasonLabel(code)}
            </option>
          ))}
        </select>
        <input
          value={incidentKey}
          onChange={(event) => edit(setIncidentKey)(event.target.value)}
          placeholder={m.incidentPlaceholder}
          aria-label={m.incidentPlaceholder}
          maxLength={120}
          className={fieldClass}
          disabled={busy}
        />
      </div>
      <div className="grid gap-3 md:grid-cols-[1fr_12rem_auto] md:items-end">
        <input
          value={note}
          onChange={(event) => edit(setNote)(event.target.value)}
          placeholder={m.notePlaceholder}
          aria-label={m.notePlaceholder}
          maxLength={500}
          className={fieldClass}
          disabled={busy}
        />
        <input
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
          placeholder={CONFIRM_TEXT}
          aria-label={m.confirmLabel}
          className={fieldClass}
          disabled={busy}
        />
        <AdminWriteButton
          variant="primary"
          writable={writable}
          requiredRole="billing"
          onClick={() => void submit(null)}
          disabled={busy || !valid || Boolean(duplicateOf)}
        >
          {busy && !duplicateOf ? m.granting : m.grant}
        </AdminWriteButton>
      </div>

      {shownFailure ? <AdminApiFailureNotice failure={shownFailure} returnTo={returnTo} /> : null}

      {duplicateOf ? (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-100"
        >
          <p className="font-bold">{m.duplicateTitle}</p>
          <p>
            {m.duplicate(
              duplicateOf.credits.toLocaleString(intl),
              dateTimeLabel(duplicateOf.createdAt, timeZone),
              duplicateOf.grantedByEmail || "-"
            )}
          </p>
          <div className="flex flex-wrap gap-2">
            <AdminWriteButton
              variant="primary"
              writable={writable}
              requiredRole="billing"
              onClick={() => void submit(duplicateOf.id)}
              disabled={busy || !valid}
            >
              {busy ? m.granting : m.grantAgain}
            </AdminWriteButton>
            <AdminWriteButton variant="secondary" onClick={() => setDuplicateOf(null)} disabled={busy}>
              {m.cancel}
            </AdminWriteButton>
          </div>
        </div>
      ) : null}

      <div className="flex flex-col gap-2">
        <p className="text-xs font-bold uppercase tracking-wide text-zinc-500">{m.historyTitle}</p>
        {grants.length === 0 ? (
          <p className="text-sm text-zinc-500">{m.historyEmpty}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {grants.map((grant) => (
              <li
                key={grant.id}
                className="rounded-xl border border-zinc-800 bg-zinc-950/40 p-3 text-xs text-zinc-400"
              >
                <p className="font-bold text-zinc-200">
                  {reasonLabel(grant.reasonCode)}
                  {grant.incidentKey ? ` · ${grant.incidentKey}` : ""}
                </p>
                <p className="mt-1">
                  {m.historyRow(
                    grant.credits.toLocaleString(intl),
                    (grant.remainingCredits ?? grant.credits).toLocaleString(intl),
                    dateTimeLabel(grant.expiresAt, timeZone)
                  )}
                </p>
                {grant.reason ? <p className="mt-1 text-zinc-500">{grant.reason}</p> : null}
                <p className="mt-1 text-zinc-600">
                  {m.by(grant.grantedByEmail || "-", dateTimeLabel(grant.createdAt, timeZone))}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </AdminTile>
  );
}
