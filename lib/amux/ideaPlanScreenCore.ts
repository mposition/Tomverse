import { amuxV22TaskWritesPatch } from "./v22WorkerClaimCore.ts";
import type { AmuxVisibleAnalysisUnit } from "./ideaAnalysisResultReadCore.ts";
import { amuxV4CardPlanRound, orderAmuxV4CardPlan } from "./ideaCardPlanCore.ts";
import { amuxV4NodePlanRound, sortAmuxV4NodePlan } from "./ideaNodePlanCore.ts";

/** Pure assembly of the plan approval request from the analysis result the
 * screen shows (amux-intake.md v18 item 3). No I/O. */

const METRIC_KEYS = {
  initiative: ["value"], epic: ["value"], feature: ["value"], story: ["impact"],
  task: ["contribution", "urgency", "dependencyUnlock", "workerCoverage", "effort", "deliveryRisk"],
} as const;
type SubjectKind = keyof typeof METRIC_KEYS;

export type AmuxV4PlanScreenUnit = {
  unitId: string; localRef: string; kind: SubjectKind; title: string;
  taskRole: string | null; metrics: Record<string, number> | null;
  uncertainty: "low" | "medium" | "high" | null; bodyDigest: string;
  featureRef: string | null; parentRef: string | null; parentStoryRef: string | null;
  dependencyRefs: readonly string[];
};

const kindOf = (unit: AmuxVisibleAnalysisUnit): SubjectKind | null => {
  const proposal = unit.proposal;
  if (proposal?.kind === "node") return proposal.level;
  if (proposal?.kind === "card") return proposal.cardType;
  return null;
};

/** A signal's metrics, only if they are exactly the subject kind's keys and 0..5 integers. */
export function amuxV4PlanMetrics(kind: SubjectKind, metrics: unknown): Record<string, number> | null {
  if (!metrics || typeof metrics !== "object" || Array.isArray(metrics)) return null;
  const keys = METRIC_KEYS[kind] as readonly string[];
  const value = metrics as Record<string, unknown>;
  if (Object.keys(value).length !== keys.length) return null;
  const out: Record<string, number> = {};
  for (const key of keys) {
    const n = value[key];
    if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > 5) return null;
    out[key] = n;
  }
  return out;
}

/** The plan's proposed node and card units, as the screen lists them. */
export function amuxV4PlanScreenUnits(units: readonly AmuxVisibleAnalysisUnit[]): AmuxV4PlanScreenUnit[] {
  return units.flatMap((unit) => {
    const kind = kindOf(unit);
    const proposal = unit.proposal;
    if (unit.decisionState !== "proposed" || !kind || !proposal ||
        (proposal.kind !== "node" && proposal.kind !== "card")) return [];
    const signal = proposal.portfolioSignal;
    return [{
      unitId: unit.id, localRef: unit.localRef, kind, title: proposal.title,
      taskRole: proposal.kind === "card" ? proposal.taskRole : null,
      metrics: signal ? amuxV4PlanMetrics(kind, signal.metrics) : null,
      uncertainty: signal?.uncertainty ?? null, bodyDigest: unit.bodyDigest,
      featureRef: proposal.kind === "card" ? proposal.featureRef : null,
      parentRef: proposal.kind === "node" ? proposal.parentRef : null,
      parentStoryRef: proposal.kind === "card" ? proposal.parentStoryRef : null,
      dependencyRefs: proposal.kind === "card" ? proposal.dependencyRefs : [],
    }];
  });
}

/**
 * What one approval registers, computed exactly as the server does: the first
 * round of the proposed nodes, parents first, and once no node waits, the
 * first round of the ordered cards (owner direction 2026-11-15: a large plan
 * takes more rounds instead of being refused). The rest wait for the next
 * approval. Throws the server's own error on a dependency cycle.
 */
export function amuxV4PlanRound(units: readonly AmuxV4PlanScreenUnit[]) {
  const nodes = units.filter((unit): unit is AmuxV4PlanScreenUnit & {
    kind: "initiative" | "epic" | "feature" } => unit.kind !== "story" && unit.kind !== "task");
  const nodeRound = amuxV4NodePlanRound(sortAmuxV4NodePlan(nodes.map((unit) =>
    ({ ...unit, draftUnitId: unit.unitId, level: unit.kind }))));
  const cards = units.filter((unit) => unit.kind === "story" || unit.kind === "task");
  const round = nodeRound.remaining > 0 ? [] : amuxV4CardPlanRound(orderAmuxV4CardPlan(
    cards.map((unit) => ({ ...unit, draftUnitId: unit.unitId,
      cardType: unit.kind as "story" | "task" })))).round;
  const inRound = new Set([...nodeRound.round.map((unit) => unit.unitId),
    ...round.map((unit) => unit.unitId)]);
  return { inRound, deferred: units.filter((unit) => !inRound.has(unit.unitId)).map((unit) => unit.unitId) };
}

/**
 * The request body. Each unit with metrics (the owner's edit, else the
 * model's signal) is assessed once, bound to its proposal's body digest. A
 * Task is scored only when every subject on its path -- Feature, Epic,
 * Initiative and its Story if any -- is a unit of this plan with metrics; a
 * path through an earlier approval is not listed, because this screen cannot
 * see whether that subject is assessed; the server scores such an assessed
 * Task when its whole path is assessed (owner decision 2026-12-08), and the
 * single score screen covers the rest.
 */
/** The plan screen shows a public PR consent box for a Task whose run leaves
 * a patch: implement, and test (owner decision 2026-10-30). */
export const amuxV4PlanShowsPublicPrConsent = (unit: { kind: string;
  taskRole?: string | null }) => unit.kind === "task" && amuxV22TaskWritesPatch(unit.taskRole);

export function buildAmuxV4PlanRequest(input: {
  ideaId: string; planRequestId: string; units: readonly AmuxV4PlanScreenUnit[];
  edits: ReadonlyMap<string, Record<string, number>>; consentOff: ReadonlySet<string>;
}) {
  const { inRound } = amuxV4PlanRound(input.units);
  const units = input.units.filter((unit) => inRound.has(unit.unitId));
  const assessed = new Map<string, AmuxV4PlanScreenUnit>();
  const assessments = units.flatMap((unit) => {
    const metrics = input.edits.has(unit.unitId)
      ? amuxV4PlanMetrics(unit.kind, input.edits.get(unit.unitId)) : unit.metrics;
    if (!metrics) return [];
    assessed.set(unit.localRef, unit);
    return [{ unitId: unit.unitId, metrics, uncertainty: unit.uncertainty ?? "high",
      evidenceRefs: [`unit:${unit.unitId}`], modelProposalDigest: unit.bodyDigest }];
  });
  const node = (ref: string | null, kind: SubjectKind) => {
    const found = ref === null ? undefined : assessed.get(ref);
    return found?.kind === kind ? found : undefined;
  };
  const scoreTaskUnitIds = units.filter((unit) => {
    if (unit.kind !== "task" || !assessed.has(unit.localRef)) return false;
    const feature = node(unit.featureRef, "feature");
    const epic = feature && node(feature.parentRef, "epic");
    const initiative = epic && node(epic.parentRef, "initiative");
    const storyOk = unit.parentStoryRef === null || node(unit.parentStoryRef, "story") !== undefined;
    return Boolean(initiative) && storyOk;
  }).map((unit) => unit.unitId);
  return {
    ideaId: input.ideaId, planRequestId: input.planRequestId, reasons: {},
    publicPrConsentOff: units.filter((unit) => amuxV4PlanShowsPublicPrConsent(unit) &&
      input.consentOff.has(unit.unitId)).map((unit) => unit.unitId),
    assessments, scoreTaskUnitIds, expectedUnitIds: units.map((unit) => unit.unitId),
  };
}

/** An existing registered node as the plan screen names it. */
export type AmuxV4PlanExistingNode = {
  ref: string; level: "initiative" | "epic" | "feature";
  title: string; displayPrefix: string | null;
};

const EXISTING_NODE_ID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

/**
 * What a listed unit attaches to (owner decision 2026-11-22): every listed
 * unit is new, and its parent (a node's parentRef, a card's featureRef) is
 * either another unit of this plan or an existing registered node, named by
 * its id. An existing node the screen could not read has a null title.
 */
export function amuxV4PlanUnitAttachment(unit: AmuxV4PlanScreenUnit,
  existing: ReadonlyMap<string, AmuxV4PlanExistingNode>): null | {
    level: AmuxV4PlanExistingNode["level"]; title: string | null; displayPrefix: string | null;
  } {
  const ref = unit.kind === "story" || unit.kind === "task" ? unit.featureRef : unit.parentRef;
  if (ref === null || !EXISTING_NODE_ID.test(ref)) return null;
  const node = existing.get(ref);
  const level = unit.kind === "story" || unit.kind === "task" ? "feature"
    : unit.kind === "feature" ? "epic" : "initiative";
  return { level, title: node?.title ?? null, displayPrefix: node?.displayPrefix ?? null };
}

/** True when some listed unit names an existing node. */
export const amuxV4PlanNamesExistingNode = (units: readonly AmuxV4PlanScreenUnit[]) =>
  units.some((unit) => amuxV4PlanUnitAttachment(unit, new Map()) !== null);
