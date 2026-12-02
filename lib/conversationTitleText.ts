// Client-safe text helpers for conversation titles. `lib/conversationTitle.ts`
// is server-only, but the header that shows a stored title is not, and both
// need the same answer to "this title was cut inside a bracket".

const CLOSER_OF: Record<string, string> = {
  "(": ")",
  "[": "]",
  "{": "}",
  "（": "）",
  "「": "」",
  "『": "』",
  "【": "】",
  "《": "》",
  "〈": "〉",
};

const TRAILING_JUNK = /[\s.,:;、。，：；\-–—/]+$/u;

/**
 * Drops an opening bracket that is never closed, together with everything
 * after it ("... PowerPoint(" -> "... PowerPoint" with the bracket gone).
 * Returns the input unchanged when every bracket is balanced, or when
 * nothing meaningful would be left.
 */
export function dropDanglingOpenBracket(text: string): { text: string; dropped: boolean } {
  const open: Array<{ closer: string; index: number }> = [];
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const closer = CLOSER_OF[char];
    if (closer) open.push({ closer, index });
    else if (open.length > 0 && open[open.length - 1].closer === char) open.pop();
  }
  if (open.length === 0) return { text, dropped: false };
  const kept = text.slice(0, open[0].index).replace(TRAILING_JUNK, "");
  return kept.length >= 2 ? { text: kept, dropped: true } : { text, dropped: false };
}

/**
 * Cuts `text` to at most `max` characters, ending on a word boundary when the
 * text has one in the second half of the budget, never inside an open
 * bracket, and marked with "…" so a cut title does not read as a whole one.
 */
export function cutTitleAtWordBoundary(text: string, max: number): string {
  if (text.length <= max) return text;
  const budget = Math.max(1, max - 1);
  let cut = text.slice(0, budget);
  if (!/\s/u.test(text[budget] ?? "")) {
    const lastSpace = cut.search(/\s\S*$/u);
    if (lastSpace >= budget * 0.5) cut = cut.slice(0, lastSpace);
  }
  cut = dropDanglingOpenBracket(cut).text.replace(TRAILING_JUNK, "");
  return cut.length > 0 ? `${cut}…` : `${text.slice(0, budget).trim()}…`;
}

/**
 * What a header shows for a stored title. A title the client cut at a fixed
 * length can end inside a bracket ("... PowerPoint("); show it without the
 * dangling bracket and with an ellipsis. The stored title is never changed:
 * the generated-title swap compares against it exactly.
 */
export function displayConversationTitle(title: string): string {
  const { text, dropped } = dropDanglingOpenBracket(title);
  return dropped ? `${text}…` : title;
}
