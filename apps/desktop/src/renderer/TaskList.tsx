import type { Language } from "../../../../lib/language";
import { desktopShellCopy } from "../../../../locales/desktopShell";
import { desktopTaskListCopy } from "../../../../locales/desktopTaskList";
import type { CodeTaskPlan, Model, RunStatus } from "../contract";
import lightCheck from "./task-list-icons/light-check.svg?no-inline";
import lightCircle from "./task-list-icons/light-circle.svg?no-inline";
import darkCheck from "./task-list-icons/dark-check.svg?no-inline";
import darkCircle from "./task-list-icons/dark-circle.svg?no-inline";

type Row = CodeTaskPlan["items"][number];
type RowStatus = "completed" | "cancelled" | "approval" | "unconfirmed" | "running" | "blocked" | "pending";

function rowStatus(row: Row, activeId: CodeTaskPlan["activeId"], run: RunStatus, last: Row["evidence"][number] | undefined): RowStatus {
  if (row.complete) return "completed";
  if (row.cancelled || run === "stopped") return "cancelled";
  if (row.evidence.some((entry) => entry.state === "unconfirmed") ||
      run === "unknown" && (last?.state === "approval" || last?.state === "running" || row.id === activeId)) return "unconfirmed";
  if (last?.state === "approval") return "approval";
  if (row.completionUnverified || last?.state === "failed" || last?.state === "denied") return "blocked";
  if (row.id === activeId && (run === "running" || run === "approval" || run === "stopping")) return "running";
  if (!last) return "pending";
  return "blocked";
}

export function TaskList({ plan, run, models, language }: { plan: CodeTaskPlan; run: RunStatus; models: Model[]; language: Language }) {
  const copy = desktopTaskListCopy(language);
  const shell = desktopShellCopy[language];
  const modelName = (id: string) => models.find((model) => model.id === id)?.name ?? id;
  const modelLabel = (assignment: NonNullable<Row["evidence"][number]["assignment"]>) =>
    "threadId" in assignment ? assignment.model : modelName(assignment.model);
  const progress = copy.progress.replace("{done}", plan.items.filter((row) => row.complete).length.toLocaleString(language))
    .replace("{total}", plan.items.length.toLocaleString(language));
  const labels: Record<RowStatus, string> = {
    completed: shell.completed, cancelled: shell.stopped, approval: shell.approval, unconfirmed: shell.unconfirmed,
    running: shell.running, blocked: copy.incomplete, pending: copy.pending,
  };
  const toolStates = {
    succeeded: shell.completed, running: shell.running, approval: shell.approval,
    unconfirmed: shell.unconfirmed, failed: shell.failed, denied: shell.stopped,
  };
  return <details className="code-task-list" open>
    <summary><span>{copy.title}</span><small aria-live="polite">{progress}</small></summary>
    <ol>
      {plan.items.map((row) => {
        const latest = row.evidence.length > (row.evidenceStart ?? 0) ? row.evidence.at(-1) : undefined;
        const status = rowStatus(row, plan.activeId, run, latest);
        const assignment = row.nativeAssignment ?? latest?.assignment;
        const model = assignment ? modelLabel(assignment) : latest || row.completionUnverified ? copy.unknownModel : copy.assigning;
        const contents = <>
          <span className="code-task-list-icon" role="img" aria-label={labels[status]}>
            <img className="light-icon" src={row.complete ? lightCheck : lightCircle} alt="" width={14} height={14} />
            <img className="dark-icon" src={row.complete ? darkCheck : darkCircle} alt="" width={24} height={24} />
          </span>
          <span className="code-task-list-title">{row.title}</span>
          <span className="code-task-list-model">{model}</span>
          {(status === "approval" || status === "blocked" || status === "unconfirmed") && <span className="code-task-list-reason">{labels[status]}</span>}
        </>;
        return <li key={row.id} className="code-task-list-item" data-status={status}>
          {row.evidence.length ? <details>
            <summary className="code-task-list-row" aria-label={`${row.title} · ${labels[status]} · ${model} · ${copy.details}`}>{contents}</summary>
            <ul className="code-task-list-evidence">{row.evidence.map((entry, index) => <li key={index}>
              {entry.tool} · {toolStates[entry.state]}{entry.assignment && ` · ${modelLabel(entry.assignment)}`}
              {entry.assignment && ("requestSeq" in entry.assignment ? ` · #${entry.assignment.requestSeq}`
                : <> · {entry.assignment.provider === "anthropic" ? "Claude Code" : "Codex"} · <code>{entry.assignment.threadId} / {entry.assignment.turnId}</code></>)}
              {entry.actualModel && <> · {copy.actualModel} {modelName(entry.actualModel)}</>}
            </li>)}</ul>
          </details> : <div className="code-task-list-row">{contents}</div>}
        </li>;
      })}
    </ol>
  </details>;
}
