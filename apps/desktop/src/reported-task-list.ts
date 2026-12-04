/** A provider's progress report. Verified native task plans retain their separate evidence contract. */
export type ReportedStep = { title: string; status: "pending" | "in_progress" | "completed" };

export const TASK_LIST_GUIDANCE = [
  "For work with multiple steps, publish a short ordered task list in the user's language before using tools. Work through one item at a time.",
  "Use your native task-list updates if available. Otherwise start an assistant message with a fenced tomverse-tasks block, one line per step: [ ] pending, [~] in progress, [x] completed, followed by the step title. Repeat the whole list when its status changes.",
  "Use separate messages for an approval request and the task list. Continue until the request is addressed or blocked. In your final answer identify what was actually read, changed or tested and what remains.",
].join(" ");

const marker = { pending: " ", in_progress: "~", completed: "x" } as const;
const header = "```tomverse-tasks";

export function taskListBlock(rows: ReportedStep[]) {
  return [header, ...rows.map(row => `[${marker[row.status]}] ${row.title}`), "```"].join("\n");
}

export function validSteps(rows: unknown): rows is ReportedStep[] {
  return Array.isArray(rows) && rows.length > 0 && rows.length <= 24 &&
    rows.every(row => row && typeof row.title === "string" && row.title.trim() && row.title.length <= 240 &&
      !/[\r\n\x00-\x08]/.test(row.title) && typeof row.status === "string" && Object.hasOwn(marker, row.status)) &&
    rows.filter(row => row.status === "in_progress").length <= 1;
}

/** Only explicitly enumerated requests, never a guess at the work performed. */
export function requestedItems(text: string): string[] | undefined {
  const lines = text.trim().split(/\r?\n/);
  if (lines.length > 80 || !/^1[.)]\s/.test(lines[0] ?? "")) return;
  const items: string[] = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    const row = /^(\d+)[.)]\s+(.+)$/.exec(line);
    if (!row || Number(row[1]) !== items.length + 1 || row[2]!.length > 320 || items.length >= 24) return;
    items.push(row[2]!);
  }
  return items.length > 1 ? items : undefined;
}

/**
 * The task list a CLI wrote as a tomverse-tasks block, and the rest of the message. Models often introduce the list with a
 * sentence ("Here is the plan:"), so the block may start any line, not only the first; the text around it stays the answer.
 */
export function reportedTaskList(text: string, streaming = false): { body: string; steps?: ReportedStep[] } {
  const trimmed = text.trimStart();
  const start = trimmed.startsWith(header) ? 0 : trimmed.indexOf("\n" + header) + 1;
  if (start === 0 && !trimmed.startsWith(header)) return { body: text };
  const before = trimmed.slice(0, start).trimEnd();
  const match = /^`{3}tomverse-tasks\r?\n([\s\S]*?)\r?\n`{3}(?=\s|$)/.exec(trimmed.slice(start));
  // While the block is still arriving, show only what came before it.
  if (!match) return { body: streaming && text.length < 7_000 ? before : text };
  const rows = match[1]!.split(/\r?\n/).map(line => {
    const row = /^(?:- )?\[([ x~])\]\s+(.+)$/.exec(line.trim());
    return row && { title: row[2]!.trim(), status: row[1] === "x" ? "completed" : row[1] === "~" ? "in_progress" : "pending" };
  });
  const after = trimmed.slice(start + match[0].length).trimStart();
  return validSteps(rows) ? { body: [before, after].filter(Boolean).join("\n\n"), steps: rows } : { body: text };
}
