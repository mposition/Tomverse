import "server-only";

import type { ModelMessage, ToolSet } from "ai";
import { NATIVE_ATTACHMENT_ESTIMATED_TOKENS } from "@/lib/chatAttachmentTokens";
import { estimatePromptTokens, estimateTokenBreakdown, toReservedInputTokens } from "@/lib/chatTokenEstimate";
import type { ProjectToolSource } from "@/lib/projectChatTools";
import type { WebSearchCitation } from "@/lib/webSearchCitations";

const isBinary = (value: unknown) =>
    ArrayBuffer.isView(value) ||
    value instanceof ArrayBuffer ||
    // Buffer#toJSON runs before a replacer sees the value.
    (typeof value === "object" && value !== null &&
        (value as { type?: unknown }).type === "Buffer" && Array.isArray((value as { data?: unknown }).data));

/**
 * The prompt a tool-loop step re-sends, as text for the estimator, and the
 * attachments it carries.
 *
 * An image or file part is not text. `JSON.stringify` writes a Uint8Array as
 * an object of index keys, about ten characters a byte, so one photo earlier in
 * a conversation read as millions of tokens and every turn with a chat tool was
 * refused with `model_input_budget` before any call (production, 2026-11-30 to
 * 2026-12-06). The bytes are left out here, and each attachment part counts as
 * the flat per-file allowance the reservation holds for it
 * (`estimateNativeAttachmentTokens`), so the guard still sees attachments.
 */
export function stepPromptText(messages: readonly unknown[]): { text: string; attachments: number } {
    let attachments = 0;
    const text = JSON.stringify(messages, (_key, value: unknown) => {
        if (typeof value === "object" && value !== null && !Array.isArray(value)) {
            const part = value as { type?: unknown; data?: unknown; image?: unknown };
            if ((part.type === "file" || part.type === "image") && (part.data !== undefined || part.image !== undefined)) {
                attachments += 1;
                return { ...part, data: undefined, image: undefined };
            }
        }
        if (isBinary(value)) {
            attachments += 1;
            return "";
        }
        return value;
    });
    return { text: text ?? "", attachments };
}

/** What a step's prompt is reserved at: its text through the estimator, plus each attachment's flat allowance. */
export function estimateStepInputTokens(messages: readonly unknown[], instructions: string): number {
    const { text, attachments } = stepPromptText(messages);
    return toReservedInputTokens(estimateTokenBreakdown(text + instructions)) +
        attachments * NATIVE_ATTACHMENT_ESTIMATED_TOKENS;
}

type StepUsage = {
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
export function refusedBeforeSend<E extends Error>(error: E, steps: readonly StepUsage[]): E {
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

/**
 * The budget guard of an application tool loop, shared by the chat read tools.
 *
 * It is the same pricing contract the MCP and project tools use: the tool
 * definitions and a fixed result allowance are reserved for every pass before
 * anything is sent (`additionalToolInputTokens`, `toolInputPasses` in the chat
 * route), each later model call is measured against that reservation here, and
 * settlement uses the provider's per-call usage. A tool call itself has no
 * price: fetching a page or searching the user's own history costs no provider
 * money, so nothing is added to the credit tables. Only the tokens the model
 * reads and writes are charged, the way every other turn is.
 *
 * Because the shape is the project tools' shape, a turn that has these tools
 * plugs into the route's existing `projectTools` slot and every reservation,
 * step cap and `prepareStep` site already handles it.
 */

export class ChatToolLoopError extends Error {
    constructor(readonly code: "model_step_limit" | "model_input_budget" | "model_output_limit") {
        super(code);
        this.name = "ChatToolLoopError";
    }
}

/** What a tool set contributes to a turn: definitions, an allowance, its own step need. */
export type ChatToolPart = {
    tools: ToolSet;
    definitionTokens: number;
    /** A character bound is a conservative token bound for returned data. */
    resultInputAllowance: number;
    maxSteps: number;
};

export type ChatReadPart = ChatToolPart & {
    /** Pages read and past conversations used, as answer sources. */
    citations: () => WebSearchCitation[];
};

export type ChatToolLoop = ChatToolPart & {
    sources: () => ProjectToolSource[];
    observedInputTokens: () => number;
    setStepCap: (steps: number) => void;
    setBudget: (budget: { inputTokens: number; outputTokens: number; instructions: string }) => void;
    prepareStep: (options: {
        messages: ModelMessage[];
        steps: StepUsage[];
    }) => { maxOutputTokens: number; toolChoice?: "none" };
    /** Pages read and past conversations used by the read tools of this turn. */
    readCitations: () => WebSearchCitation[];
};

/**
 * What the chat route needs of a turn's application tool loop. The project tools
 * and a project-plus-read loop both satisfy it, so the route holds one slot.
 */
export type ChatToolSlot = Omit<ChatToolLoop, "readCitations">;

export const definitionTokensOf = (tools: ToolSet, rules: string) =>
    estimatePromptTokens(JSON.stringify(tools) + rules);

/**
 * One loop over the parts of a turn. `base` is the project tool set when the
 * conversation is inside a project: its tools, definitions, allowance and
 * sources are kept exactly as they were and the read tools are added to them.
 */
export function composeChatToolLoop(input: {
    signal: AbortSignal;
    base: (ChatToolPart & { sources: () => ProjectToolSource[] }) | null;
    read: ChatReadPart | null;
}): ChatToolLoop | null {
    const { base, read } = input;
    if (!base && !read) return null;
    const parts: ChatToolPart[] = [];
    if (base) parts.push(base);
    if (read) parts.push(read);
    const maxSteps = Math.max(...parts.map((part) => part.maxSteps));
    const definitionTokens = parts.reduce((sum, part) => sum + part.definitionTokens, 0);
    const resultInputAllowance = parts.reduce((sum, part) => sum + part.resultInputAllowance, 0);
    const tools: ToolSet = {};
    for (const part of parts) Object.assign(tools, part.tools);

    let stepCap = maxSteps;
    let outputCeiling = 0;
    let inputCeiling = 0;
    let cumulativeInput = 0;
    let instructions = "";
    return {
        tools,
        definitionTokens,
        resultInputAllowance,
        maxSteps,
        sources: () => base?.sources() ?? [],
        readCitations: () => read?.citations() ?? [],
        observedInputTokens: () => cumulativeInput,
        setStepCap: (steps) => {
            stepCap = Math.max(maxSteps, Math.floor(steps));
        },
        setBudget: (budget) => {
            inputCeiling = budget.inputTokens;
            outputCeiling = budget.outputTokens;
            instructions = budget.instructions;
        },
        prepareStep: ({ messages, steps }) => {
            input.signal.throwIfAborted();
            if (steps.length >= stepCap) throw refusedBeforeSend(new ChatToolLoopError("model_step_limit"), steps);
            const nextInput =
                Math.max(cumulativeInput, steps.reduce((sum, step) => sum + (step.usage.inputTokens || 0), 0)) +
                estimateStepInputTokens(messages, instructions) +
                definitionTokens;
            if (nextInput > inputCeiling) throw refusedBeforeSend(new ChatToolLoopError("model_input_budget"), steps);
            // A step whose output the provider did not report is taken to have
            // spent the budget; counting it as zero would reopen the whole cap.
            const used = steps.some((step) => !Number.isSafeInteger(step.usage.outputTokens))
                ? outputCeiling
                : steps.reduce((sum, step) => sum + step.usage.outputTokens!, 0);
            if (used >= outputCeiling) throw refusedBeforeSend(new ChatToolLoopError("model_output_limit"), steps);
            cumulativeInput = nextInput;
            return {
                maxOutputTokens: outputCeiling - used,
                ...(steps.length === stepCap - 1 ? { toolChoice: "none" as const } : {}),
            };
        },
    };
}
