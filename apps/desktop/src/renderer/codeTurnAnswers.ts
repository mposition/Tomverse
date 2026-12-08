import type { Entry } from "../contract";

/**
 * What one copy button under a Code turn copies: every answer the model wrote in that turn (from one request of the person to
 * the next), joined in order, keyed by the turn's last answer entry. A turn still running has no button yet.
 * `answers` holds an answer's text with its reported task list taken out, where it had one.
 */
export function codeTurnAnswers(entries: readonly Entry[], answers: ReadonlyMap<number, string>, running: boolean) {
  const turns = new Map<number, string>();
  let texts: string[] = [];
  let last = -1;
  const close = () => {
    if (last >= 0 && texts.length) turns.set(last, texts.join("\n\n"));
    texts = [];
    last = -1;
  };
  for (const [index, entry] of entries.entries()) {
    if (entry.role === "user") close();
    else if (entry.role === "assistant") {
      const text = (answers.get(index) ?? entry.text).trim();
      if (text) { texts.push(text); last = index; }
    }
  }
  if (!running) close();
  return turns;
}
