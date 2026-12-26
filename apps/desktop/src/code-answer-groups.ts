import type { Entry } from "./contract";

/** Show the source once per user turn and again when the answering model changes. */
export function showCodeAnswerSource(entries: readonly Entry[], index: number, source: { cli: string; model?: string } | undefined) {
  if (!source) return false;
  for (let i = index - 1; i >= 0; i--) {
    const previous = entries[i];
    if (previous.role === "user") break;
    if (previous.role === "assistant" && previous.source) {
      return previous.source.cli !== source.cli || previous.source.model !== source.model;
    }
  }
  return true;
}
