import type { AiModel, ModelTier } from "@/lib/models";

/**
 * Whether a model's responses count toward Free's monthly higher-cost response limit. Mirrors
 * the rule the chat quota applies (lib/chatSecurity.ts): a model open to Free whose usage class
 * is not standard.
 */
export const countsTowardFreeMonthlyLimit = (plan: ModelTier, model: Pick<AiModel, "minimumPlan" | "usageClass">) =>
  plan === "Free" && model.minimumPlan === "Free" && model.usageClass !== "standard";
