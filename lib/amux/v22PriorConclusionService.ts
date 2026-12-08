import "server-only";

import type { Prisma } from "@prisma/client";

import { amuxV22ConclusionSha256, amuxV22HandoffNotesFor, amuxV22PriorLabel,
  parseAmuxV22Conclusion, type AmuxV22OwnerNote, type AmuxV22PriorConclusionEntry } from
  "@/lib/amux/v22ConclusionCore";
import { openAmuxV22TaskPatchRow, openAmuxV22TaskResultRow } from
  "@/lib/amux/v22TaskResultStore";
import { amuxV22TaskWritesPatch } from "@/lib/amux/v22WorkerClaimCore";
import { readDecisionMakerEarlierRequestBodies } from "@/lib/amux/decisionMakerBodyStore";
import { isDmRequestId } from "@/lib/amux/decisionMakerRequestCore";
import { amuxDmOwnerSettlementReasonOf } from "@/lib/amux/dmOwnerSettlementCore";

/**
 * The conclusions a delivery carries from the Tasks its Task depends on (owner
 * decision 2026-11-07). Rows are read inside the delivery's key-read boundary,
 * bodies opened outside it, the same split the owner-question resume uses.
 * Only a prerequisite that is done and terminal counts, and only its newest
 * result. A result with a recorded conclusion goes as that conclusion, which
 * must match the text opened now. A read-only prerequisite (investigate,
 * verify, design, review) whose newest result has no conclusion line goes as
 * that result's text instead, so a report finished without the line still
 * reaches the Task that waits on it (AMUX-AUTOFILE-006, 2026-11-08).
 *
 * Owner decision 2026-12-08 (AEOBASE-006): a patch-writing prerequisite is
 * carried too, with its newest run's report and patch whole, so the dependent
 * reads what was actually shipped rather than only what its brief, written
 * before, said would be; and every prerequisite carries what the owner or the
 * Decision Maker wrote when settling its review.
 */

/** Prisma calls `readAmuxV22PriorConclusionRows` makes, for its caller's boundary. */
export const AMUX_V22_PRIOR_CONCLUSION_ROWS_PRISMA_CALLS = 7;
/** Prisma calls `readAmuxV22OwnerNotes` makes: escalations, settlements, their bodies. */
export const AMUX_V22_OWNER_NOTES_PRISMA_CALLS = 3;
// Every finished prerequisite is carried (v22LocalCliFlowCore.ts).
// No body: it is read in slices when the row is opened (sealedByteaRead.ts).
const SEALED = { ideaId: true, keyId: true, keyVersion: true,
  digest: true, digestKeyId: true, bodyPurgedAt: true } as const;
// The brief names sibling cards by the draft unit's local reference; the card
// keeps it only through the decision that registered it.
const LOCAL_REF = { amuxV4RegisteredDecisions: { take: 1,
  select: { draftUnit: { select: { localRef: true } } } } } as const;

const localRefOf = (item: { amuxV4RegisteredDecisions?:
  Array<{ draftUnit: { localRef: string | null } | null }> }) =>
  item.amuxV4RegisteredDecisions?.[0]?.draftUnit?.localRef ?? null;

/**
 * What the owner or the Decision Maker wrote when settling each Task, newest
 * first so a prompt bound drops the oldest, by Task id: each resolved
 * escalation's resolution after the decision it recorded, and each applied
 * Decision Maker settlement's reason. A retry's
 * reason reaches the next run this way, and a prerequisite's notes reach the
 * Tasks after it. The reason is read from the request's stored bodies now
 * (amuxDmOwnerSettlementReasonOf), never copied anywhere, so a body the store
 * purged or erased (docs/policy/amux-decision-maker.md §10) is simply absent.
 */
export async function readAmuxV22OwnerNotes(tx: Prisma.TransactionClient,
  taskIds: readonly string[]): Promise<Map<string, AmuxV22OwnerNote[]>> {
  const notes = new Map<string, AmuxV22OwnerNote[]>();
  if (taskIds.length === 0) return notes;
  const ids = [...taskIds];
  const escalations = await tx.amuxHumanEscalation.findMany({
    where: { taskId: { in: ids }, status: "resolved", resolution: { not: null } },
    orderBy: [{ resolvedAt: "asc" }, { id: "asc" }],
    select: { taskId: true, resolution: true, resolutionOutcome: true, resolvedAt: true } });
  const settlements = (await tx.amuxDmOwnerSettlement.findMany({
    where: { taskId: { in: ids }, state: "applied", requestId: { not: null } },
    orderBy: [{ decidedAt: "asc" }, { id: "asc" }],
    select: { taskId: true, decision: true, requestId: true, decidedAt: true } }))
    .filter((row) => isDmRequestId(row.requestId));
  const bodies = settlements.length === 0 ? new Map() :
    await readDecisionMakerEarlierRequestBodies(tx, settlements.map((row) => row.requestId!));
  const when = (at: Date | null) => at ? `${at.toISOString().slice(0, 16).replace("T", " ")}Z ` : "";
  const dated: Array<{ taskId: string; at: number; note: AmuxV22OwnerNote }> = [];
  for (const row of escalations) {
    const text = row.resolution?.trim();
    if (!text) continue;
    const outcome = row.resolutionOutcome ? `[${row.resolutionOutcome}] ` : "";
    dated.push({ taskId: row.taskId, at: row.resolvedAt?.getTime() ?? 0,
      note: { text: `${when(row.resolvedAt)}${outcome}${text}`, fromBodyStore: false } });
  }
  for (const row of settlements) {
    const body = bodies.get(row.requestId!);
    const reason = body ? amuxDmOwnerSettlementReasonOf(body) : null;
    if (!reason) continue;
    dated.push({ taskId: row.taskId, at: row.decidedAt?.getTime() ?? 0,
      note: { text: `${when(row.decidedAt)}[${row.decision ?? "decided"}] The Decision Maker's reason: ${reason}`,
        fromBodyStore: true } });
  }
  // Newest first; at the same moment a settlement's reason stays after its
  // escalation's resolution (the sort is stable).
  for (const entry of dated.sort((a, b) => b.at - a.at))
    notes.set(entry.taskId, [...(notes.get(entry.taskId) ?? []), entry.note]);
  return notes;
}

export async function readAmuxV22PriorConclusionRows(tx: Prisma.TransactionClient,
  taskId: string) {
  const found = await tx.amuxWorkItem.findUnique({ where: { id: taskId },
    select: { id: true, displayKey: true, ...LOCAL_REF } });
  if (!found) return null;
  const self = { id: found.id, displayKey: found.displayKey,
    localRef: localRefOf(found) };
  const links = await tx.amuxWorkDependency.findMany({ where: { taskId },
    orderBy: { dependencyId: "asc" },
    select: { dependency: { select: { id: true, displayKey: true, status: true,
      sourceSystem: true, v4TerminalAt: true, taskRole: true, reviewPrNumber: true,
      ...LOCAL_REF } } } });
  const done = links.map((link) => link.dependency).filter((item) =>
    item.status === "done" && item.v4TerminalAt !== null &&
    item.sourceSystem === "admin-idea-v4");
  if (done.length === 0) return null;
  // The newest result of each prerequisite first, whatever it holds: when
  // that run gave no conclusion, an earlier run's conclusion is not revived.
  const results = await tx.amuxV22TaskResult.findMany({
    where: { taskId: { in: done.map((item) => item.id) } },
    orderBy: [{ createdAt: "desc" }, { attemptId: "desc" }],
    select: { ...SEALED, attemptId: true, taskId: true, sourceSha256: true,
      conclusionSha256: true },
  });
  const withRows = done.map((item) =>
    ({ item, row: results.find((result) => result.taskId === item.id) ?? null }));
  const newest = withRows.flatMap(({ item, row }) => row ? [{ item, row }] : []);
  // The patch of each patch-writing prerequisite's newest run: what it shipped.
  const writers = newest.filter(({ item }) => amuxV22TaskWritesPatch(item.taskRole));
  const patches = writers.length === 0 ? [] : await tx.amuxV22TaskPatch.findMany({
    where: { attemptId: { in: writers.map(({ row }) => row.attemptId) } },
    select: { ...SEALED, attemptId: true, taskId: true, patchSha256: true } });
  // Every finished prerequisite's notes, a result or not: a card settled as
  // done without a run (its work already in) still says why.
  const notes = await readAmuxV22OwnerNotes(tx, done.map((item) => item.id));
  type PriorRow = { label: string; row: (typeof results)[number] | null;
    source: "conclusion" | "result" | "settled"; patch: (typeof patches)[number] | null;
    pullNumber: number | null; ownerNotes: AmuxV22OwnerNote[] };
  const rows = withRows.flatMap(({ item, row }): PriorRow[] => {
    const label = amuxV22PriorLabel(item, localRefOf(item));
    const ownerNotes = notes.get(item.id) ?? [];
    const pullNumber = amuxV22TaskWritesPatch(item.taskRole) ? item.reviewPrNumber ?? null : null;
    if (!row) return ownerNotes.length === 0 ? [] :
      [{ label, row: null, source: "settled", patch: null, pullNumber, ownerNotes }];
    return [{ label, row,
      source: row.conclusionSha256 ? "conclusion" : "result",
      patch: patches.find((patch) => patch.attemptId === row.attemptId &&
        patch.taskId === item.id) ?? null,
      pullNumber, ownerNotes }];
  });
  return rows.length > 0 ? { taskId, self, rows } : null;
}

const UNREADABLE_REPORT = "Its final report could not be read (purged, could not be opened, " +
  "or no longer matching its recorded conclusion); its shipped change and settlement notes follow.";
const SETTLED_WITHOUT_RESULT = "It was settled as done without a recorded result; " +
  "what it was settled with follows.";

/** Opens the rows outside the DB transaction. A purged body, one that cannot
 * be opened, or a text whose conclusion no longer matches its recorded digest
 * is left out; that prerequisite's patch and notes still go when it has any,
 * and the others still go. */
export async function openAmuxV22PriorConclusions(
  rows: NonNullable<Awaited<ReturnType<typeof readAmuxV22PriorConclusionRows>>>):
  Promise<AmuxV22PriorConclusionEntry[]> {
  const entries: AmuxV22PriorConclusionEntry[] = [];
  for (const { label, row, source, patch: patchRow, pullNumber, ownerNotes } of rows.rows) {
    if (!row) {
      entries.push({ label, note: null, source: "unreadable", findings: SETTLED_WITHOUT_RESULT,
        patch: null, pullNumber, ownerNotes });
      continue;
    }
    let text: string | null = null;
    try { text = await openAmuxV22TaskResultRow(row.attemptId, row); }
    catch { text = null; }
    // A patch that cannot be opened leaves the change out; the report still goes.
    let patch: string | null = null;
    if (patchRow) {
      try { patch = await openAmuxV22TaskPatchRow(row.attemptId, patchRow); }
      catch { patch = null; }
    }
    const shipped = { patch, pullNumber, ownerNotes };
    // A report that is purged, cannot be opened, is empty or no longer
    // matches its recorded conclusion is left out; what the prerequisite
    // shipped and what it was settled with still go.
    const withoutReport = () => {
      if (patch?.trim() || ownerNotes.length > 0) entries.push({ label, note: null,
        source: "unreadable", findings: UNREADABLE_REPORT, ...shipped });
    };
    if (!text?.trim()) { withoutReport(); continue; }
    if (source === "result") {
      entries.push({ label, findings: text.trim(), note: null, source, ...shipped });
      continue;
    }
    const conclusion = parseAmuxV22Conclusion(text);
    if (!conclusion || amuxV22ConclusionSha256(conclusion) !== row.conclusionSha256) {
      withoutReport();
      continue;
    }
    // The report goes too: a conclusion sums the work up, and what the
    // dependent must act on (a list, a table) may be only in the report.
    entries.push({ label, findings: conclusion.findings,
      note: amuxV22HandoffNotesFor(conclusion, rows.self), report: text, ...shipped });
  }
  return entries;
}
