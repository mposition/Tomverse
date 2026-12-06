import type {
  ScoutSubmission,
  ScoutSuggestion,
} from "./productResearchScoutCore";

/**
 * The daily look at the turns that settled as refunded or in an error state.
 *
 * Runs at 00:00 Brisbane on the previous Brisbane day: groups the day's failed
 * settlements by cause and asks the Scout model for fixes, which the daily
 * product agent then picks up like any other Scout suggestion. Read-only on
 * billing: nothing here settles, refunds or corrects a reservation.
 *
 * Only aggregates and trace ids reach the model: no user id, e-mail or
 * conversation text.
 */

/** Ledger and suggestion subject; one stable subject so earlier titles dedupe across days. */
export const SETTLEMENT_FAILURE_SUBJECT = "settlement.failures";
/** Brisbane keeps UTC+10 all year (Queensland has no daylight saving). */
const BRISBANE_OFFSET_MS = 10 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const SIGNALS_MAX = 4000;
const SAMPLE_TRACES = 3;

/** The Brisbane calendar day before `now`, as a UTC window. */
export function previousBrisbaneDay(now = new Date()) {
  const brisbaneMidnight =
    Math.floor((now.getTime() + BRISBANE_OFFSET_MS) / DAY_MS) * DAY_MS -
    BRISBANE_OFFSET_MS;
  const start = new Date(brisbaneMidnight - DAY_MS);
  return {
    day: new Date(start.getTime() + BRISBANE_OFFSET_MS).toISOString().slice(0, 10),
    start,
    end: new Date(brisbaneMidnight),
  };
}

export type SettlementFailureRow = {
  readonly traceId: string;
  readonly source: string;
  readonly modelId: string;
  readonly status: string;
  readonly outcome: string | null;
  readonly lastError: string | null;
  readonly hasProviderRequest: boolean;
  readonly reservedCostMicroUsd: bigint | number;
  readonly settledCostMicroUsd: bigint | number;
  /** `pricingSnapshot.usageSource`: whether the settlement used the provider's usage. */
  readonly usageSource: string | null;
  readonly reconciled: boolean;
  /** Routing attempts of the turn, in order. */
  readonly attempts: ReadonlyArray<{
    readonly outcome: string;
    readonly failureLayer: string;
    readonly errorClass: string | null;
    /** The durable dispatch boundary was entered (dispatchStartedAt or dispatchedAt). */
    readonly dispatched: boolean;
  }>;
};

export type SettlementFailureGroup = {
  readonly tag: string;
  readonly signature: string;
  readonly count: number;
  readonly models: string[];
  readonly traces: string[];
  readonly noProviderRequest: number;
  /** Turns whose routing attempts entered the dispatch boundary. */
  readonly dispatched: number;
  /**
   * Cost settled from the reservation estimate: no provider usage and no
   * provider request id. Not proof that no call went out -- `dispatched` and
   * the attempt layer say that -- only that the provider's own figure is
   * missing from what was booked.
   */
  readonly estimatedCostMicroUsd: number;
};

/** A fixed code from the stored reason; free text never reaches the model. */
const reasonCode = (reason: string | null) =>
  (reason ?? "")
    .toLowerCase()
    .split(/[:\s]/)[0]!
    .replace(/[^a-z0-9_.-]/g, "")
    .slice(0, 48) || "-";

/** A turn the person stopped is not a failure. */
export const isSettlementFailure = (row: SettlementFailureRow) =>
  row.outcome !== "cancelled" &&
  (row.status === "refunded" ||
    row.outcome === "failed" ||
    row.outcome === "empty" ||
    row.reconciled);

const estimatedCost = (row: SettlementFailureRow) =>
  !row.hasProviderRequest && row.usageSource !== "provider_usage_metadata"
    ? Number(row.settledCostMicroUsd)
    : 0;

export function signatureOf(row: SettlementFailureRow) {
  const failed = [...row.attempts]
    .reverse()
    .find((a) => a.outcome !== "succeeded");
  return [
    `source=${row.source}`,
    `outcome=${row.outcome ?? "-"}`,
    `status=${row.status}`,
    `reason=${reasonCode(row.lastError)}`,
    `attempt=${failed ? `${failed.failureLayer}/${failed.errorClass ?? "-"}` : row.attempts.length ? "succeeded" : "none"}`,
    row.reconciled ? "reconciled" : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The day's failures by cause, those with estimate-settled cost and the largest first. */
export function groupSettlementFailures(
  rows: readonly SettlementFailureRow[],
): SettlementFailureGroup[] {
  const groups = new Map<
    string,
    { rows: SettlementFailureRow[]; estimated: number }
  >();
  for (const row of rows.filter(isSettlementFailure)) {
    const key = signatureOf(row);
    const group = groups.get(key) ?? { rows: [], estimated: 0 };
    group.rows.push(row);
    group.estimated += estimatedCost(row);
    groups.set(key, group);
  }
  return [...groups.entries()]
    .sort(
      ([, a], [, b]) =>
        Number(b.estimated > 0) - Number(a.estimated > 0) ||
        b.rows.length - a.rows.length,
    )
    .map(([signature, group], index) => ({
      tag: `S${index + 1}`,
      signature,
      count: group.rows.length,
      models: [...new Set(group.rows.map((r) => r.modelId))].sort(),
      traces: group.rows.slice(0, SAMPLE_TRACES).map((r) => r.traceId),
      noProviderRequest: group.rows.filter((r) => !r.hasProviderRequest).length,
      dispatched: group.rows.filter((r) => r.attempts.some((a) => a.dispatched)).length,
      estimatedCostMicroUsd: group.estimated,
    }));
}

const usd = (micro: number) => `$${(micro / 1_000_000).toFixed(2)}`;
const MODELS_SHOWN = 6;
const LINE_MAX = 700;

export const groupEvidence = (day: string, g: SettlementFailureGroup) =>
  [
    `[${g.tag}] ${day}`,
    `n=${g.count}`,
    g.signature,
    `models=${g.models.slice(0, MODELS_SHOWN).join(",")}${g.models.length > MODELS_SHOWN ? ` +${g.models.length - MODELS_SHOWN}` : ""}`,
    `no provider request id=${g.noProviderRequest}`,
    `dispatch boundary entered=${g.dispatched}`,
    g.estimatedCostMicroUsd > 0
      ? `provider cost settled on the reservation estimate (no provider usage, no request id)=${usd(g.estimatedCostMicroUsd)}`
      : "",
    `traces=${g.traces.join(",")}`,
  ]
    .filter(Boolean)
    .join(" · ")
    .slice(0, LINE_MAX);

const untagged = (title: string) =>
  title.replace(/^\[S\d+\]\s*/, "").replace(/\s+/g, " ").trim().toLowerCase();

const HEAD = (day: string, readLimited: boolean) => [
  `Settlement review of ${day} (Brisbane day), NOT a page: chat turns whose credit reservation was refunded or settled in an error state, grouped by cause. Cancelled turns are excluded.${readLimited ? " Only the first rows by when they ended were read, so the day's last failures may be missing and every count is a lower bound." : ""}`,
  "Each [Sn] line is one cause: source, settlement outcome and status, the stored reason code, the last failed routing attempt as failureLayer/errorClass, the models, how many turns entered the dispatch boundary, and sample trace ids an engineer can look up.",
  "A cost settled on the reservation estimate means the provider budget was charged without the provider's own usage figure. Whether a call actually went out is shown by the dispatch count and the attempt layer (billing, process or application are our side): judge from those, not from the missing request id alone.",
  "For each group that points at a product or code defect (a guard refusing turns it should allow, an error filed under the wrong layer, provider budget charged for a call that never went out, a repeated provider failure the product could avoid), give a concrete code-level fix and how to verify it. Use area other unless another fits. Prefix each Korean title with the exact [Sn] tag of the group it is about. Skip groups that are expected behaviour.",
];

/**
 * The submission and the groups it actually shows. A line that does not fit is
 * skipped, not the rest; only the shown groups may be named by a suggestion.
 */
export function settlementFailureInput(
  day: string,
  groups: readonly SettlementFailureGroup[],
  readLimited = false,
): { submission: ScoutSubmission; shown: SettlementFailureGroup[] } {
  const lines = HEAD(day, readLimited);
  let size = lines.join("\n").length;
  const shown: SettlementFailureGroup[] = [];
  for (const group of groups) {
    const line = groupEvidence(day, group);
    if (size + line.length + 1 > SIGNALS_MAX) continue;
    lines.push(line);
    shown.push(group);
    size += line.length + 1;
  }
  return {
    shown,
    submission: {
      kind: "catalogue",
      subject: SETTLEMENT_FAILURE_SUBJECT,
      language: null,
      images: [],
      signals: lines.join("\n"),
    },
  };
}

/** The group's cause in short, for evidence naming several groups. */
const compactEvidence = (day: string, g: SettlementFailureGroup) =>
  `[${g.tag}] ${day} · n=${g.count} · ${g.signature} · traces=${g.traces.join(",")}`.slice(0, 300);
const EVIDENCE_MAX = 1000;
const CONTEXT_MAX = 700;

/**
 * The suggestions to keep. Every tag ([Sn], in the title or the evidence) must
 * name a group the model was shown, or the suggestion is dropped: it would
 * claim a cause nobody showed it. The tag is only asked for inside the
 * signals, which the Scout's system prompt treats as data, so a suggestion
 * without one is kept and carries the shown groups.
 *
 * The groups' lines come first in the stored evidence and the model's text
 * after, so the cause, count and trace ids survive the 1,000-character cut.
 *
 * The tag is that day's rank, so it is taken off the stored title and left out
 * of the duplicate check: the same defect under another tag tomorrow is still
 * a duplicate.
 */
export function verifiedSettlementIdeas(
  day: string,
  shown: readonly SettlementFailureGroup[],
  suggestions: readonly ScoutSuggestion[],
  existing: readonly string[],
) {
  const seen = new Set(existing.map(untagged));
  return suggestions.flatMap((s) => {
    const tags = [...new Set([...`${s.title}\n${s.evidence}`.matchAll(/\[(S\d+)\]/g)].map((m) => m[1]!))];
    const named = tags.map((tag) => shown.find((g) => g.tag === tag));
    const key = untagged(s.title);
    if (named.some((g) => !g) || !key || seen.has(key)) return [];
    seen.add(key);
    const groups = tags.length ? (named as SettlementFailureGroup[]) : [...shown];
    const context = (
      groups.length === 1
        ? groupEvidence(day, groups[0]!)
        : groups.map((g) => compactEvidence(day, g)).join("\n")
    ).slice(0, CONTEXT_MAX);
    return [
      {
        ...s,
        title: s.title.replace(/^\[S\d+\]\s*/, "").trim(),
        evidence: [context, s.evidence].join("\n").slice(0, EVIDENCE_MAX),
      },
    ];
  });
}
