import { codeTaskProposal, MAX_CODE_TASK_PROPOSALS } from "../contract";

/** Told to every CLI run: how to suggest separate work as a card the person may open in a new task. */
export const TASK_PROPOSAL_GUIDANCE = "When this work turns up a separate, independent task that should run in its own Code task " +
  "(a follow-up, an out-of-scope fix, a part that can run in parallel), you may suggest it after your answer as a fenced " +
  "tomverse-task JSON block: {\"title\":\"Short task name\",\"prompt\":\"A complete brief: the files or area, what to do and what done looks like\"}. " +
  "Write the title and the brief in the person's language. Suggest at most " + MAX_CODE_TASK_PROPOSALS + ", never the work you are doing now, " +
  "and do not suggest one for a small step. Put these blocks before a closing tomverse-git block. Desktop shows each as a card; nothing starts until the person opens it.";

const BLOCK = /(?:^|\n)```tomverse-task[ \t]*\n([\s\S]*?)\n```[ \t]*(?=\n|$)/g;

/**
 * Takes the tomverse-task blocks out of an assistant message. A block that is not a valid proposal stays in the text,
 * so it is seen rather than dropped. Only the first proposals up to the limit become cards.
 */
export function splitTaskProposals(message: string): { text: string; newTasks: { title: string; prompt: string }[] } {
  const newTasks: { title: string; prompt: string }[] = [];
  const text = message.replace(BLOCK, (block, body: string) => {
    if (newTasks.length >= MAX_CODE_TASK_PROPOSALS || body.length > 8_000) return block;
    let value: unknown;
    try { value = JSON.parse(body); } catch { return block; }
    const parsed = codeTaskProposal.safeParse(value);
    if (!parsed.success) return block;
    newTasks.push(parsed.data);
    return "";
  });
  return { text: newTasks.length ? text.trim() : message, newTasks };
}
