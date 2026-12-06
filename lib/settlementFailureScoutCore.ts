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
  }>;
};

export type SettlementFailureGroup = {
  readonly tag: string;
  readonly signature: string;
  readonly count: number;
  readonly models: string[];
  readonly traces: string[];
  readonly noProviderRequest: number;
  /** Cost settled on turns with no provider request and no provider usage. */
  readonly phantomCostMicroUsd: number;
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

const phantomCost = (row: SettlementFailureRow) =>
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

/** The day's failures by cause, the largest and the costly first. */
export function groupSettlementFailures(
  rows: readonly SettlementFailureRow[],
): SettlementFailureGroup[] {
  const groups = new Map<
    string,
    { rows: SettlementFailureRow[]; phantom: number }
  >();
  for (const row of rows.filter(isSettlementFailure)) {
    const key = signatureOf(row);
    const group = groups.get(key) ?? { rows: [], phantom: 0 };
    group.rows.push(row);
    group.phantom += phantomCost(row);
    groups.set(key, group);
  }
  return [...groups.entries()]
    .sort(
      ([, a], [, b]) =>
        Number(b.phantom > 0) - Number(a.phantom > 0) ||
        b.rows.length - a.rows.length,
    )
    .map(([signature, group], index) => ({
      tag: `S${index + 1}`,
      signature,
      count: group.rows.length,
      models: [...new Set(group.rows.map((r) => r.modelId))].sort(),
      traces: group.rows.slice(0, SAMPLE_TRACES).map((r) => r.traceId),
      noProviderRequest: group.rows.filter((r) => !r.hasProviderRequest).length,
      phantomCostMicroUsd: group.phantom,
    }));
}

const usd = (micro: number) => `$${(micro / 1_000_000).toFixed(2)}`;

export const groupEvidence = (day: string, g: SettlementFailureGroup) =>
  `[${g.tag}] ${day} · n=${g.count} · ${g.signature} · models=${g.models.join(",")} · no provider request=${g.noProviderRequest}${g.phantomCostMicroUsd > 0 ? ` · provider cost settled without a provider call=${usd(g.phantomCostMicroUsd)}` : ""} · traces=${g.traces.join(",")}`;

export function settlementFailureInput(
  day: string,
  groups: readonly SettlementFailureGroup[],
): ScoutSubmission {
  const head = [
    `Settlement review of ${day} (Brisbane day), NOT a page: chat turns whose credit reservation was refunded or settled in an error state, grouped by cause. Cancelled turns are excluded.`,
    "Each [Sn] line is one cause: source, settlement outcome and status, the stored reason code, the last failed routing attempt as failureLayer/errorClass, the models, and sample trace ids an engineer can look up.",
    "For each group that points at a product or code defect (a guard refusing turns it should allow, an error classified as the wrong layer, a provider cost booked when no provider call was made, a repeated provider failure the product could avoid), give a concrete code-level fix and how to verify it. A provider cost settled without a provider call is high severity. Use area other unless another fits. Prefix each Korean title with the exact [Sn] tag of the group it is about. Skip groups that are expected behaviour.",
  ];
  const lines = [...head];
  let size = head.join("\n").length;
  for (const group of groups) {
    const line = groupEvidence(day, group);
    if (size + line.length + 1 > SIGNALS_MAX) break;
    lines.push(line);
    size += line.length + 1;
  }
  return {
    kind: "catalogue",
    subject: SETTLEMENT_FAILURE_SUBJECT,
    language: null,
    images: [],
    signals: lines.join("\n"),
  };
}

/** Suggestions tied to a group the model was shown; anything else is dropped. */
export function verifiedSettlementIdeas(
  day: string,
  groups: readonly SettlementFailureGroup[],
  suggestions: readonly ScoutSuggestion[],
  existing: readonly string[],
) {
  const seen = new Set(existing.map((t) => t.trim().toLowerCase()));
  return suggestions.flatMap((s) => {
    const tag = /^\[(S\d+)\]\s+\S/.exec(s.title)?.[1];
    const group = groups.find((g) => g.tag === tag);
    const title = s.title.trim().toLowerCase();
    if (!group || seen.has(title)) return [];
    seen.add(title);
    return [
      {
        ...s,
        evidence: [groupEvidence(day, group), s.evidence]
          .join("\n")
          .slice(0, 1000),
      },
    ];
  });
}
