import { z } from "zod";
import type { AiProvider } from "../../../lib/models";
import type { RuntimeImageProvider } from "../../../lib/runtimeImageProviders";

export const codeExecutionMode = z.enum(["tomverse_api", "provider_cli"]);
export type CodeExecutionMode = z.infer<typeof codeExecutionMode>;

export const codeProviders = {
  openai: "Codex",
  anthropic: "Claude Code",
  google: "Antigravity",
  xai: "Grok Build",
  qwen: "Qwen Code",
  moonshot: "Kimi Code",
  mistral: "Mistral Vibe",
  minimax: "MiniMax Code",
  deepseek: "DeepSeek Harness",
  zhipu: "ZCode Agent",
  cohere: null,
  groq: null,
  perplexity: null,
  deepinfra: null,
  together: null,
  openrouter: null,
  sail: null,
  fal: null,
  bfl: null,
} as const satisfies Record<AiProvider | RuntimeImageProvider, string | null>;

export const tomverseApiExecution = { executionMode: "tomverse_api", billingSource: "tomverse_credits" } as const;

type CodeRoute = typeof tomverseApiExecution | { executionMode: "provider_cli"; cli: string } | { executionMode: null };

// Registration describes vendor support. The API catalog supplies eligibility;
// provider CLI readiness will come from the connected adapter's own catalog.
export function codeRouteFor(preference: CodeExecutionMode, model: { id: string; provider: string } | undefined): CodeRoute {
  if (!model) return { executionMode: null };
  if (preference === "tomverse_api") return tomverseApiExecution;
  if (model.id === "smart-adaptive" || !Object.hasOwn(codeProviders, model.provider)) return { executionMode: null };
  const cli = codeProviders[model.provider as keyof typeof codeProviders];
  return cli === null ? tomverseApiExecution : { executionMode: "provider_cli", cli };
}
