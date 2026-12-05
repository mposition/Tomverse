/**
 * A Task card's approved body (problem, scope in, scope out, completion
 * criteria) as the worker's brief.md and the Decision Maker's CONTEXT.md show
 * it (owner decision 2026-12-05). The execution brief says what to do but may
 * only point at the card ("compare the scopeIn candidates"); without the card
 * the worker asked the owner for the list and the Decision Maker could not
 * answer for it (AMUX-PUBLIC-003, CC-314).
 */

export type AmuxCardBody = {
  problem: string | null;
  scopeIn: string[];
  scopeOut: string[];
  completionCriteria: string[];
};

const list = (value: unknown) => Array.isArray(value) ?
  value.filter((item): item is string => typeof item === "string" && item.trim().length > 0) : [];

/** The body's four fields, or null when it is not a card body or holds none of them. */
export function parseAmuxCardBody(value: unknown): AmuxCardBody | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const problem = typeof record.problem === "string" && record.problem.trim() ? record.problem.trim() : null;
  const body = { problem, scopeIn: list(record.scopeIn), scopeOut: list(record.scopeOut),
    completionCriteria: list(record.completionCriteria) };
  return problem || body.scopeIn.length || body.scopeOut.length || body.completionCriteria.length ? body : null;
}

/** Every text of the body in one list, the problem first ("" when it has none). */
export const amuxCardBodyTexts = (body: AmuxCardBody): string[] =>
  [body.problem ?? "", ...body.scopeIn, ...body.scopeOut, ...body.completionCriteria];

/** The body with its texts replaced, in `amuxCardBodyTexts` order (a plan card id resolved to its number). */
export const withAmuxCardBodyTexts = (body: AmuxCardBody, texts: readonly string[]): AmuxCardBody => {
  const [problem = "", ...rest] = texts;
  const take = (count: number) => rest.splice(0, count);
  return { problem: body.problem === null ? null : problem, scopeIn: take(body.scopeIn.length),
    scopeOut: take(body.scopeOut.length), completionCriteria: take(body.completionCriteria.length) };
};

/** The body as a markdown section under `heading`, whole; a field the card does not have is left out. */
export function amuxCardBodyText(body: AmuxCardBody, heading: string): string {
  const items = (label: string, texts: readonly string[]) => texts.length === 0 ? [] :
    ["", `${label}:`, ...texts.map((text) => `- ${text.trim()}`)];
  return [
    heading,
    "",
    "The card's own approved text, whole: where a brief or a question names its scope, candidates or criteria, they are these.",
    ...(body.problem ? ["", "Problem:", body.problem] : []),
    ...items("In scope", body.scopeIn),
    ...items("Out of scope", body.scopeOut),
    ...items("Completion criteria", body.completionCriteria),
  ].join("\n");
}
