/**
 * A tool-loop step guard refusal, carried on the error it raises.
 *
 * No "server-only": lib/routingStreamFailure.ts reads it to file a refusal
 * as ours, not the provider's.
 */

export type ToolLoopStepUsage = {
    usage: {
        inputTokens?: number;
        outputTokens?: number;
        inputTokenDetails?: { cacheReadTokens?: number; cacheWriteTokens?: number };
    };
};

const REFUSED_BEFORE_SEND = Symbol.for("tomverse.toolLoop.refusedBeforeSend");
const counted = (value: number | undefined): value is number => Number.isSafeInteger(value) && value! >= 0;

/**
 * Marks an error a step guard raises in `prepareStep`. The SDK calls
 * `prepareStep` before a step is sent, so the refused call never reached the
 * provider and the steps that finished are the turn's whole provider spend.
 * Without this the route saw an empty turn with no usage and settled the
 * provider cost at the full reservation (production 2026-12-06: $8.67 on a Fable
 * turn that sent nothing) and recorded a provider failure for a local refusal.
 */
export function refusedBeforeSend<E extends Error>(error: E, steps: readonly ToolLoopStepUsage[]): E {
    const calls = steps.every((step) => counted(step.usage.inputTokens) && counted(step.usage.outputTokens))
        ? steps.map((step) => ({
              inputTokens: step.usage.inputTokens!,
              outputTokens: step.usage.outputTokens!,
              cachedInputTokens: Math.max(0, step.usage.inputTokenDetails?.cacheReadTokens ?? 0),
              cacheWriteInputTokens: Math.max(0, step.usage.inputTokenDetails?.cacheWriteTokens ?? 0),
          }))
        : null;
    Object.defineProperty(error, REFUSED_BEFORE_SEND, { value: { calls }, enumerable: false });
    return error;
}

export type ToolLoopRefusal = {
    /** The finished calls as reported, or null when one of them was not. */
    calls: Array<{ inputTokens: number; outputTokens: number; cachedInputTokens: number; cacheWriteInputTokens: number }> | null;
};

/** The refusal a stream error carries, directly or as its cause; null for any other error. */
export function toolLoopRefusal(error: unknown): ToolLoopRefusal | null {
    for (const candidate of [error, (error as { cause?: unknown } | null)?.cause]) {
        if (candidate && typeof candidate === "object" && REFUSED_BEFORE_SEND in candidate) {
            return (candidate as Record<symbol, ToolLoopRefusal>)[REFUSED_BEFORE_SEND];
        }
    }
    return null;
}

/**
 * The settlement usage of a refused turn: the finished calls, measured. Null
 * when a finished call went unreported, which leaves the turn on the general
 * path (settled at its reservation, the safe direction for an unknown).
 */
export function refusalSettlementUsage(refusal: ToolLoopRefusal | null) {
    if (!refusal?.calls) return null;
    const sum = (pick: (call: NonNullable<ToolLoopRefusal["calls"]>[number]) => number) =>
        refusal.calls!.reduce((total, call) => total + pick(call), 0);
    return {
        inputTokens: sum((call) => call.inputTokens),
        outputTokens: sum((call) => call.outputTokens),
        cachedInputTokens: sum((call) => call.cachedInputTokens),
        cacheWriteInputTokens: sum((call) => call.cacheWriteInputTokens),
        ...(refusal.calls.length > 1 ? { providerCalls: refusal.calls } : {}),
        usageFromProvider: true,
    };
}
