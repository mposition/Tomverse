import type { Task } from "../contract";

export function AnswerMessage({ text }: { text: string }) {
  return <div aria-label="Model response">{text}</div>;
}

export function AnswerBasis({ task }: { task: Task }) {
  if (!task.readOnly || task.status !== "completed" || !task.entries.some((entry) => entry.role === "assistant")) return null;
  const model = task.transmission.at(-1)?.model ?? task.model;
  return <p className="notice">
    Read-only answer{model && ` · ${model}`}. Review the reasoning against the source before using it.
  </p>;
}
