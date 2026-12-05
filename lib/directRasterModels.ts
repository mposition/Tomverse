/** Fixed request contracts for the direct, single-output raster APIs. */
export const SEEDREAM_API_MODEL = "dola-seedream-5-5-261028";
export const RECRAFT_API_MODEL = "recraftv4_pro";
export const MINIMAX_IMAGE_API_MODEL = "MiniMax-H3-Image";
export const STANDARD_IMAGE_SIZES = ["1024x1024", "1536x1024", "1024x1536"] as const;
export const RECRAFT_SIZE = "2048x2048";
export const CATALOG_IMAGE_SIZES = [...STANDARD_IMAGE_SIZES, RECRAFT_SIZE] as const;

export const DIRECT_RASTER_MODELS = {
  byteplus: {
    apiModelId: SEEDREAM_API_MODEL,
    sizes: STANDARD_IMAGE_SIZES,
    credits: 45,
    outputCostMicroUsd: 20_000,
    pricing: "https://ai.byteplus.com/ark/region:ap-southeast-1/docs/model-pricing",
    docs: "https://docs.byteplus.com/en/docs/ModelArk/seedream-5-5",
  },
  recraft: {
    apiModelId: RECRAFT_API_MODEL,
    sizes: [RECRAFT_SIZE],
    credits: 350,
    outputCostMicroUsd: 250_000,
    pricing: "https://www.recraft.ai/docs/api-reference/pricing",
    docs: "https://www.recraft.ai/docs/api-reference/models/recraft-v4",
  },
  // Runtime catalogue only: no code-registry profile and no default sale credits.
  // MiniMax bills tokens ($2.30/M input text, $3.80/M output image), and its price
  // page gives US$0.02179 as the whole 1K text-to-image cost. That total is the
  // floor for the output alone; the prompt is covered by IMAGE_PROMPT_BUDGET_MICRO_USD
  // ($5/M), and the request turns off prompt enhancement, which would add an
  // unbounded rewrite. Read 2026-12-05.
  minimax: {
    apiModelId: MINIMAX_IMAGE_API_MODEL,
    sizes: ["1024x1024"],
    outputCostMicroUsd: 21_790,
    // The prompt is billed by MiniMax's own tokenizer, which the shared estimate
    // only approximates. A byte-level tokenizer spends at most one token per
    // UTF-8 byte, so 2,000 bytes plus a 173-token allowance for the wrapper stays
    // within 2,173 tokens: 2,173 x $2.30/M = 4,998 micro-USD, under the reserved
    // prompt budget (5,000).
    promptByteLimit: 2_000,
    inputTextUsdPerMillionTokens: 2.3,
    outputImageUsdPerMillionTokens: 3.8,
    pricing: "https://platform.minimax.io/docs/pricing/overview",
    docs: "https://platform.minimax.io/docs/api-reference/image-generation-h3-generations",
  },
} as const;

export type DirectRasterProvider = keyof typeof DIRECT_RASTER_MODELS;
export const isDirectRasterProvider = (provider: unknown): provider is DirectRasterProvider =>
  provider === "byteplus" || provider === "recraft" || provider === "minimax";

/**
 * The UTF-8 byte cap on a prompt the provider bills by its own tokens; null
 * where the image price already includes the prompt.
 */
export const directRasterPromptByteLimit = (provider: unknown): number | null =>
  provider === "minimax" ? DIRECT_RASTER_MODELS.minimax.promptByteLimit : null;

/** The tightest of the providers' byte caps when the prompt exceeds it, else null. */
export const promptOverByteLimit = (prompt: string, providers: readonly unknown[]) => {
  const limits = providers.flatMap((provider) => directRasterPromptByteLimit(provider) ?? []);
  if (limits.length === 0) return null;
  const maxBytes = Math.min(...limits);
  const promptBytes = new TextEncoder().encode(prompt).byteLength;
  return promptBytes > maxBytes ? { maxBytes, promptBytes } : null;
};
