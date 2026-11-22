import { useEffect, useState } from "react";
import { X } from "lucide-react";
import type { WorkspaceHandoff } from "../contract";

function selectableText(node: Node | null) {
  return (node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>("[data-handoff-content]");
}

export function useHandoffSelection(source: "chat" | "code" | null, sourceId?: string | null) {
  const [selection, setSelection] = useState<{ source: "chat" | "code"; sourceId: string; excerpt: string } | null>(null);
  useEffect(() => {
    if (!source || !sourceId) return;
    function update() {
      const selected = document.getSelection();
      const anchor = selectableText(selected?.anchorNode ?? null);
      const focus = selectableText(selected?.focusNode ?? null);
      const excerpt = selected?.toString().trim();
      setSelection(excerpt && source && sourceId && anchor === focus && anchor?.dataset.handoffContent === source
        ? { source, sourceId, excerpt } : null);
    }
    update();
    document.addEventListener("selectionchange", update);
    return () => document.removeEventListener("selectionchange", update);
  }, [source, sourceId]);
  return selection?.source === source && selection.sourceId === sourceId ? selection.excerpt : "";
}

export function HandoffDraft({ handoff, busy }: { handoff: WorkspaceHandoff; busy: boolean }) {
  const source = handoff.target === "chat" ? "Code" : "Chat";
  return <div className="handoff-draft">
    <details>
      <summary title={handoff.project}>{`Excerpt from ${source}`}</summary>
      <pre>{handoff.excerpt}</pre>
    </details>
    <small>Sending starts a new request and may use credits.</small>
    <button className="icon" type="button" aria-label="Remove excerpt" disabled={busy}
      onClick={() => void window.desktop.removeHandoff(handoff.id)}><X size={14} /></button>
  </div>;
}
