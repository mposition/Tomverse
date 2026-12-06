"use client";

import { useEffect, useState } from "react";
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

/**
 * The goodwill grant form and the account's grant history
 * (docs/policy/goodwill-credit-grants.md).
 *
 * The request key is made once per intended grant and kept across retries, so
 * a second click or a retry after a dropped response replays the first grant
 * instead of writing another. It changes only after a grant succeeds or the
 * operator changes what they are granting.
 */
export function AdminGoodwillCreditsTile({
  userId,
  writable,
  timeZone,
  onGranted,
  onFailure,
}: {
  userId: string;
  writable: boolean;
  timeZone: string;
  onGranted: () => void;
  /** The detail view's failure notice, which explains re-authentication and approvals. */
  onFailure: (failure: AdminApiFailure) => void;
}) {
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
  // refreshed list, so nothing reloads it afterwards.
  useEffect(() => {
    let cancelled = false;
    adminFetch(`/api/admin/users/${encodeURIComponent(userId)}/goodwill-credits`, {
      cache: "no-store",
    })
      .then((response) => response.json())
      .then((data: { grants?: GoodwillGrant[] } | null) => {
        if (!cancelled && data?.grants) setGrants(data.grants);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [userId]);

  // A different grant is a different request: a new key, and any duplicate
  // warning about the old one no longer applies.
  const edit = <T,>(setter: (value: T) => void) => (value: T) => {
    setter(value);
    setRequestKey(crypto.randomUUID());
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
        grant?: GoodwillGrant;
        grants?: GoodwillGrant[];
        error?: string;
        code?: string;
        approvalId?: string;
        existingGrant?: GoodwillGrant;
      } | null;
      if (data?.code === "GOODWILL_DUPLICATE_INCIDENT" && data.existingGrant) {
        // The acknowledgement is part of the payload, so the confirmed retry
        // is a new request with its own key.
        setRequestKey(crypto.randomUUID());
        setDuplicateOf(data.existingGrant);
        return;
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
        onFailure(failure);
        return;
      }
      if (data.grants) setGrants(data.grants);
      setCredits("");
      setIncidentKey("");
      setNote("");
      setConfirm("");
      setDuplicateOf(null);
      setRequestKey(crypto.randomUUID());
      dispatchAppToast(
        data.replayed ? m.replayed : m.done(data.grant.credits.toLocaleString(intl)),
        "success"
      );
      onGranted();
    } catch {
      dispatchAppToast(m.failed, "error");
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
        />
        <select
          value={reasonCode}
          onChange={(event) => edit(setReasonCode)(event.target.value as GoodwillReasonCode)}
          aria-label={m.reasonCodeLabel}
          className={fieldClass}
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
        />
        <input
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
          placeholder={CONFIRM_TEXT}
          aria-label={m.confirmLabel}
          className={fieldClass}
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
