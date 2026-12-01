import { Check, Circle, CircleDot } from "lucide-react";
import type { Language } from "../../../../lib/language";
import { desktopShellCopy } from "../../../../locales/desktopShell";
import { desktopProgressCopy, desktopTaskListCopy } from "../../../../locales/desktopTaskList";
import { desktopEvidenceCopy } from "../../../../locales/desktopEvidence";
import type { Task } from "../contract";
import { reportedTaskList, requestedItems, type ReportedStep } from "../reported-task-list";

/** Keep only the latest snapshot per request; an earlier turn may have used a different CLI. */
export function progressFor(task: Task) {
  const reports = new Map<number, ReportedStep[]>();
  const answers = new Map<number, string>();
  const requests = new Map<number, string[]>();
  let latestUser = -1;
  const reads = new Map<string, boolean>();
  for (const [index, entry] of task.entries.entries()) {
    if (entry.role === "user") {
      latestUser = index;
      const items = requestedItems(entry.text);
      if (items) requests.set(index, items);
      for (const path of entry.readPaths ?? []) reads.set(path, false);
    } else if (entry.role === "assistant") {
      const { steps, body } = reportedTaskList(entry.text);
      if (steps && latestUser >= 0) {
        reports.set(latestUser, steps);
        answers.set(index, body);
      }
    }
  }
  const streaming = reportedTaskList(task.streamingAnswer ?? "", true);
  if (streaming.steps && latestUser >= 0) reports.set(latestUser, streaming.steps);
  for (const record of task.transmission) {
    for (const file of record.contents?.fileReads ?? []) reads.set(file.path, (reads.get(file.path) ?? true) && file.truncated);
  }
  return { reports, requests, answers, latestUser, reads, streaming: streaming.body };
}

export function ReportedTaskList({ rows, requested, active, language }: { rows?: ReportedStep[]; requested?: string[]; active: boolean; language: Language }) {
  const copy = desktopTaskListCopy(language);
  const shell = desktopShellCopy[language];
  const [reported, waiting, missing, , , , lastActive, requestLabel] = desktopProgressCopy[language];
  return <details className="code-task-list reported-task-list" open>
    <summary><span>{copy.title}</span>{rows && <small aria-live="polite">{reported} · {copy.progress
      .replace("{done}", String(rows.filter(row => row.status === "completed").length)).replace("{total}", String(rows.length))}</small>}</summary>
    {rows ? <ol>{rows.map((row, index) => {
      const Icon = row.status === "completed" ? Check : row.status === "in_progress" ? CircleDot : Circle;
      const state = row.status === "completed" ? shell.completed : row.status === "pending" ? copy.pending : active ? shell.running : lastActive;
      return <li key={index} className="code-task-list-row">
        <Icon size={14} aria-hidden="true" /><span className="code-task-list-title">{row.title}</span><small className="code-task-list-model">{state}</small>
      </li>;
    })}</ol> : requested ? <><small>{requestLabel}</small><ol>{requested.map((item, index) =>
      <li key={index} className="code-task-list-row"><span>{index + 1}.</span><span>{item}</span></li>)}</ol></> : <small role="status">{active ? waiting : missing}</small>}
  </details>;
}

export function RecordedReads({ reads, language }: { reads: Map<string, boolean>; language: Language }) {
  const [, , , , title, empty] = desktopProgressCopy[language];
  if (!reads.size) return <small className="code-read-evidence">{empty}</small>;
  return <details className="code-read-evidence"><summary>{title} · {reads.size}</summary>
    <ul>{Array.from(reads, ([path, partial]) => <li key={path}><code>{path}</code>{partial && ` · ${desktopEvidenceCopy[language].truncated}`}</li>)}</ul>
  </details>;
}
