/**
 * The Scout's model, daily call cap and daily generation cap, set by an owner in
 * Admin (docs/policy/product-research-agent.md §13), and the ledger the caps
 * count.
 *
 * Three AppSetting rows: no model row means the model step is off, and no cap
 * row means a cap of zero, so nothing is spent until an owner sets them. Kept
 * out of lib/appSettings.ts, which sits inside the Prompt Refiner runtime
 * source closure.
 */
import "server-only";

import type { Prisma } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import {
  SCOUT_DAILY_CALL_CAP_MAX,
  SCOUT_GENERATION_DAILY_CAP_MAX,
  SCOUT_GENERATION_PERMIT_PREFIX,
  type ScoutCallRow,
} from "@/lib/productResearchScoutCore";
import { SCOUT_DEPLOY_CHECK_GENERATION } from "@/lib/productResearchScoutBrowserPolicy.mjs";

export const SCOUT_MODEL_SETTING_KEY = "productResearch.scoutModelId";
export const SCOUT_DAILY_CALL_CAP_SETTING_KEY = "productResearch.scoutDailyCallCap";
export const SCOUT_GENERATION_DAILY_CAP_SETTING_KEY = "productResearch.scoutGenerationDailyCap";

/** What a generation permit's ledger row names in place of a model: the product chose the model. */
const SCOUT_GENERATION_LEDGER_MODEL = "product-path";
/** The model-call cap and its figures count model calls, not generation permits. */
const MODEL_CALLS = { subject: { not: { startsWith: SCOUT_GENERATION_PERMIT_PREFIX } } };
const GENERATION_PERMITS = { subject: { startsWith: SCOUT_GENERATION_PERMIT_PREFIX } };

/** Lock id for the call ledger and the settings, so a reservation and a settings change never interleave. */
const SCOUT_CALL_LOCK = 734_209_118;

export type ScoutSettings = { readonly modelId: string | null; readonly dailyCallCap: number; readonly generationDailyCap: number };

const parseCap = (value: string | undefined, max: number) => {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isInteger(parsed) && parsed >= 0 ? Math.min(parsed, max) : 0;
};

const settingsFrom = async (client: Pick<Prisma.TransactionClient, "appSetting">): Promise<ScoutSettings> => {
  const rows = await client.appSetting.findMany({
    where: { key: { in: [SCOUT_MODEL_SETTING_KEY, SCOUT_DAILY_CALL_CAP_SETTING_KEY, SCOUT_GENERATION_DAILY_CAP_SETTING_KEY] } },
    select: { key: true, value: true },
  });
  const value = (key: string) => rows.find((row) => row.key === key)?.value.trim();
  return {
    modelId: value(SCOUT_MODEL_SETTING_KEY) || null,
    dailyCallCap: parseCap(value(SCOUT_DAILY_CALL_CAP_SETTING_KEY), SCOUT_DAILY_CALL_CAP_MAX),
    generationDailyCap: parseCap(value(SCOUT_GENERATION_DAILY_CAP_SETTING_KEY), SCOUT_GENERATION_DAILY_CAP_MAX),
  };
};

/** The stored settings; an unreadable store reads as off. Never throws. */
export async function readScoutSettings(): Promise<ScoutSettings> {
  try {
    return await settingsFrom(prisma);
  } catch {
    return { modelId: null, dailyCallCap: 0, generationDailyCap: 0 };
  }
}

/**
 * Writes every row; `audit` runs in the same transaction, so the change and
 * its record land together. It takes the call lock first, so a reservation
 * that starts after this commits reads the new model and cap.
 */
export async function writeScoutSettings(
  settings: ScoutSettings,
  audit: (tx: Prisma.TransactionClient) => Promise<unknown>,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${SCOUT_CALL_LOCK})`;
    if (settings.modelId === null) {
      await tx.appSetting.deleteMany({ where: { key: SCOUT_MODEL_SETTING_KEY } });
    } else {
      await tx.appSetting.upsert({
        where: { key: SCOUT_MODEL_SETTING_KEY },
        create: { key: SCOUT_MODEL_SETTING_KEY, value: settings.modelId },
        update: { value: settings.modelId },
      });
    }
    const cap = String(Math.max(0, Math.min(settings.dailyCallCap, SCOUT_DAILY_CALL_CAP_MAX)));
    await tx.appSetting.upsert({
      where: { key: SCOUT_DAILY_CALL_CAP_SETTING_KEY },
      create: { key: SCOUT_DAILY_CALL_CAP_SETTING_KEY, value: cap },
      update: { value: cap },
    });
    const generationCap = String(Math.max(0, Math.min(settings.generationDailyCap, SCOUT_GENERATION_DAILY_CAP_MAX)));
    await tx.appSetting.upsert({
      where: { key: SCOUT_GENERATION_DAILY_CAP_SETTING_KEY },
      create: { key: SCOUT_GENERATION_DAILY_CAP_SETTING_KEY, value: generationCap },
      update: { value: generationCap },
    });
    await audit(tx);
  });
}

const startOfUtcDay = (now: Date) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

export type ScoutCallReservation = { readonly id: string } | { readonly refused: "model_off" | "daily_cap_reached" };

/**
 * Takes one call from today's cap (UTC day): a ledger row is written before
 * the model is called. The model and the cap are read again under the call
 * lock, which a settings write also takes, so turning the model off or
 * lowering the cap stops every reservation after it. A reservation for a model
 * that is no longer the chosen one is refused as model_off. `keepFree` calls
 * must still be left after this one: the scenario call keeps one for judging the
 * turn it plans, so it never spends a real generation that nothing could judge.
 */
type ScoutCallInput = {readonly subject:string;readonly modelId:string;readonly keepFree?:number; readonly rerank?:true};
export function startScoutCall(input: ScoutCallInput & {onceOnUtcDay:string}): Promise<ScoutCallReservation | {refused:"already_sampled"|"day_changed"}>;
/** `onceForSubject`: one call per subject ever, whatever the UTC day (a subject that names its own day). */
export function startScoutCall(input: ScoutCallInput & {onceForSubject:true}): Promise<ScoutCallReservation | {refused:"already_sampled"}>;
export function startScoutCall(input: ScoutCallInput): Promise<ScoutCallReservation>;
export async function startScoutCall(input: ScoutCallInput & {onceOnUtcDay?:string; onceForSubject?:true}) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${SCOUT_CALL_LOCK})`;
    const current = await settingsFrom(tx);
    if (current.modelId === null || current.modelId !== input.modelId) return { refused: "model_off" as const };
    const now = new Date();
    const since = startOfUtcDay(now);
    if (input.onceOnUtcDay !== undefined) {
      if (input.onceOnUtcDay !== now.toISOString().slice(0,10)) return {refused:"day_changed" as const};
      const prior = await tx.productResearchScoutLlmCall.findFirst({where:{subject:input.subject,createdAt:{gte:since}},select:{id:true}});
      if (prior) return {refused:"already_sampled" as const};
    }
    if (input.onceForSubject) {
      const prior = await tx.productResearchScoutLlmCall.findFirst({where:{subject:input.subject},select:{id:true}});
      if (prior) return {refused:"already_sampled" as const};
    }
    const used = await tx.productResearchScoutLlmCall.count({ where: { createdAt: { gte: since }, ...MODEL_CALLS } });
    if (used + (input.keepFree ?? 0) >= current.dailyCallCap) return { refused: "daily_cap_reached" as const };
    const row = await tx.productResearchScoutLlmCall.create({
      data: { subject: input.subject, modelId: input.rerank ? "rerank-v5.0-fast" : input.modelId, createdAt: now },
      select: { id: true },
    });
    return { id: row.id };
  });
}

/**
 * Takes real generations from today's cap (UTC day), as many of those asked for
 * as it still allows, under the same lock as the settings: a ledger row each,
 * written before the walker spends anything, so an owner lowering the cap stops
 * every run after the change. A permit a run did not use stays spent. No permit
 * is granted while the model is off or the model-call cap is zero: nothing would
 * judge what the money made. `audit` runs in the same transaction with what was
 * granted.
 */
/**
 * The ledger subject of one generation permit. The deploy check's names the app's
 * build commit, so each build is checked once and a redeploy of the same build is not.
 */
export const scoutGenerationPermitSubject = (id: string, env: Readonly<Record<string, string | undefined>> = process.env): string | null => {
  if (id !== SCOUT_DEPLOY_CHECK_GENERATION) return `${SCOUT_GENERATION_PERMIT_PREFIX}${id}`;
  const commit = (env.RAILWAY_GIT_COMMIT_SHA ?? "").trim();
  return /^[0-9a-f]{7,40}$/i.test(commit) ? `${SCOUT_GENERATION_PERMIT_PREFIX}${id}@${commit.slice(0, 40)}` : null;
};

export async function reserveScoutGenerations(
  requested: readonly string[],
  audit: (tx: Prisma.TransactionClient, granted: readonly string[]) => Promise<unknown>,
): Promise<string[]> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${SCOUT_CALL_LOCK})`;
    const { modelId, dailyCallCap, generationDailyCap } = await settingsFrom(tx);
    const used = await tx.productResearchScoutLlmCall.count({ where: { createdAt: { gte: startOfUtcDay(new Date()) }, ...GENERATION_PERMITS } });
    const allowed = modelId === null || dailyCallCap === 0 ? 0 : Math.max(0, generationDailyCap - used);
    // The deploy check is granted once per build of this app, whenever it is asked
    // for; the build's permit row is what says it was already checked.
    // With no build commit there is no build to key it by: it is not granted at all,
    // rather than once ever under a shared name.
    const deployCheck = scoutGenerationPermitSubject(SCOUT_DEPLOY_CHECK_GENERATION);
    const checked = requested.includes(SCOUT_DEPLOY_CHECK_GENERATION)
      && (deployCheck === null || (await tx.productResearchScoutLlmCall.count({ where: { subject: deployCheck } })) > 0);
    const granted = requested.filter((id) => !(checked && id === SCOUT_DEPLOY_CHECK_GENERATION)).slice(0, allowed);
    if (granted.length > 0) {
      await tx.productResearchScoutLlmCall.createMany({
        data: granted.map((id) => ({
          subject: scoutGenerationPermitSubject(id) as string,
          modelId: SCOUT_GENERATION_LEDGER_MODEL,
          outcome: "ok",
        })),
      });
    }
    await audit(tx, granted);
    return granted;
  });
}

export async function settleScoutCall(
  id: string,
  result: { readonly ok: boolean; readonly inputTokens: number | null; readonly outputTokens: number | null; readonly kept: number | null },
): Promise<void> {
  await prisma.productResearchScoutLlmCall.update({
    where: { id },
    data: {
      outcome: result.ok ? "ok" : "failed",
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      kept: result.kept,
    },
  });
}

export type ScoutUsageToday = {
  readonly calls: number;
  readonly generations: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
};

export async function scoutUsageToday(): Promise<ScoutUsageToday> {
  const today = { gte: startOfUtcDay(new Date()) };
  const [totals, generations] = await Promise.all([
    prisma.productResearchScoutLlmCall.aggregate({
      where: { createdAt: today, ...MODEL_CALLS },
      _count: { _all: true },
      _sum: { inputTokens: true, outputTokens: true },
    }),
    prisma.productResearchScoutLlmCall.count({ where: { createdAt: today, ...GENERATION_PERMITS } }),
  ]);
  return {
    calls: totals._count._all,
    generations,
    inputTokens: totals._sum.inputTokens ?? 0,
    outputTokens: totals._sum.outputTokens ?? 0,
  };
}

/** The ledger rows of the last `days` UTC days, newest first, for the Admin run view. */
export async function scoutRecentCalls(days: number): Promise<ScoutCallRow[]> {
  const since = new Date(startOfUtcDay(new Date()).getTime() - (days - 1) * 86_400_000);
  return prisma.productResearchScoutLlmCall.findMany({
    where: { createdAt: { gte: since }, ...MODEL_CALLS },
    orderBy: { createdAt: "desc" },
    take: days * SCOUT_DAILY_CALL_CAP_MAX,
    select: { createdAt: true, outcome: true, inputTokens: true, outputTokens: true, kept: true },
  });
}
