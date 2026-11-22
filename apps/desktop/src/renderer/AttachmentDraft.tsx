import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent } from "react";
import { Paperclip, X } from "lucide-react";
import { chatAttachmentAcceptAttribute, resolveChatAttachmentFormat } from "../../../../lib/chatAttachmentFormats";
import { CHAT_MAX_ATTACHMENTS_PER_MESSAGE, CHAT_MAX_ATTACHMENT_BYTES, CHAT_MAX_TOTAL_ATTACHMENT_BYTES } from "../../../../lib/chatAttachmentLimits";
import type { AttachmentUpload } from "../attachment-contract";
import type { ChatConversation } from "../chat-contract";

type DraftFile = { id: string; file: File; mediaType: string; receipt?: AttachmentUpload };
type Transfer = { id?: string; cancelled: boolean };
const noFiles: DraftFile[] = [];

export function useAttachmentDraft(scope: string, enabled: boolean) {
  const [drafts, setDrafts] = useState<Record<string, DraftFile[]>>({});
  const [notice, setNotice] = useState("");
  const [uploading, setUploading] = useState(false);
  const transfer = useRef<Transfer | null>(null);
  const hasDrafts = useRef(false);
  const files = drafts[scope] ?? noFiles;

  function cancel() {
    if (!transfer.current) return;
    transfer.current.cancelled = true;
    if (transfer.current.id) void window.desktop.cancelAttachmentUpload(transfer.current.id).catch(() => {});
  }

  useEffect(() => window.desktop.subscribe((snapshot) => {
    if (snapshot.account.stage === "connected" || !hasDrafts.current) return;
    hasDrafts.current = false;
    if (transfer.current) transfer.current.cancelled = true;
    setDrafts({});
    setNotice("");
  }), []);

  function add(incoming: FileList | readonly File[]) {
    if (!enabled || uploading) return;
    const next: DraftFile[] = [];
    let total = files.reduce((sum, item) => sum + item.file.size, 0);
    let rejected = false;
    for (const file of Array.from(incoming)) {
      const format = resolveChatAttachmentFormat({ filename: file.name, declaredMediaType: file.type });
      if (!format || file.name.length > 120 || !file.size || file.size > CHAT_MAX_ATTACHMENT_BYTES ||
          total + file.size > CHAT_MAX_TOTAL_ATTACHMENT_BYTES || files.length + next.length >= CHAT_MAX_ATTACHMENTS_PER_MESSAGE) {
        rejected = true;
        continue;
      }
      total += file.size;
      next.push({ id: crypto.randomUUID(), file, mediaType: format.mediaType });
    }
    setNotice(rejected ? "Some files were unsupported or exceeded the attachment limits." : "");
    if (next.length) {
      hasDrafts.current = true;
      setDrafts((previous) => ({ ...previous, [scope]: [...(previous[scope] ?? []), ...next] }));
    }
  }

  async function remove(item: DraftFile) {
    if (uploading) return;
    setDrafts((previous) => ({ ...previous, [scope]: (previous[scope] ?? []).filter(({ id }) => id !== item.id) }));
    setNotice("");
    if (item.receipt) {
      try { await window.desktop.discardAttachment(item.receipt.uploadId); }
      catch { setNotice("Tomverse could not confirm cleanup of the removed upload."); }
    }
  }

  async function prepare() {
    if (!files.length) return [];
    if (!enabled || transfer.current) return null;
    const attempt: Transfer = { cancelled: false };
    transfer.current = attempt;
    setUploading(true);
    setNotice("");
    const ids: string[] = [];
    try {
      for (const item of files) {
        if (attempt.cancelled) return null;
        if (item.receipt) { ids.push(item.receipt.uploadId); continue; }
        const bytes = new Uint8Array(await item.file.arrayBuffer());
        if (attempt.cancelled) return null;
        attempt.id = item.id;
        const receipt = await window.desktop.uploadAttachment({
          requestId: item.id, name: item.file.name, mediaType: item.mediaType, bytes,
        });
        if (attempt.cancelled) {
          await window.desktop.discardAttachment(receipt.uploadId).catch(() => {});
          return null;
        }
        ids.push(receipt.uploadId);
        setDrafts((previous) => ({ ...previous, [scope]: (previous[scope] ?? []).map((file) =>
          file.id === item.id ? { ...file, receipt } : file) }));
      }
      return ids;
    } catch {
      if (!attempt.cancelled) setNotice("Tomverse could not confirm the attachment upload.");
      return null;
    } finally {
      if (attempt.cancelled && hasDrafts.current) setNotice("Upload cancelled.");
      if (transfer.current === attempt) transfer.current = null;
      setUploading(false);
    }
  }

  return {
    enabled, files, notice, uploading, add, remove, prepare, cancel,
    clear: () => setDrafts((previous) => ({ ...previous, [scope]: [] })),
    onDrop(event: DragEvent) {
      if (!event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      add(event.dataTransfer.files);
    },
    onDragOver(event: DragEvent) {
      if (event.dataTransfer.types.includes("Files")) event.preventDefault();
    },
    onPaste(event: ClipboardEvent) {
      if (!event.clipboardData.files.length) return;
      event.preventDefault();
      add(event.clipboardData.files);
    },
  };
}

export type DesktopAttachmentDraft = ReturnType<typeof useAttachmentDraft>;

export function AttachmentPicker({ draft, busy = false }: { draft: DesktopAttachmentDraft; busy?: boolean }) {
  const picker = useRef<HTMLInputElement>(null);
  if (!draft.enabled) return null;
  return <>
    <input type="file" hidden ref={picker} multiple accept={chatAttachmentAcceptAttribute()}
      onChange={(event) => {
        if (event.currentTarget.files) draft.add(event.currentTarget.files);
        event.currentTarget.value = "";
      }} />
    <button className="icon" type="button" aria-label="Attach files" disabled={busy || draft.uploading}
      onClick={() => picker.current?.click()}><Paperclip size={17} /></button>
  </>;
}

export function AttachmentDraftStatus({ draft, busy = false }: { draft: DesktopAttachmentDraft; busy?: boolean }) {
  return <>
    {draft.files.length > 0 && <ul className="attachment-draft" aria-label="Files to attach">
      {draft.files.map((item) => <li key={item.id}><span>{item.file.name}</span>
        <button className="icon" type="button" disabled={busy || draft.uploading} aria-label={`Remove ${item.file.name}`}
          onClick={() => void draft.remove(item)}><X size={14} /></button>
      </li>)}
    </ul>}
    {draft.uploading && <div className="attachment-progress">
      <p role="status">Uploading attachments…</p><button className="soft" type="button" onClick={draft.cancel}>Cancel upload</button>
    </div>}
    {draft.notice && <p className="notice" role="status">{draft.notice}</p>}
  </>;
}

export function SavedAttachments({ message }: { message: ChatConversation["messages"][number] }) {
  if (!message.attachments?.length) return null;
  return <ul className="saved-attachments" aria-label="Attached files">
    {message.attachments.map((item) => <li key={item.id}><Paperclip size={14} />
      <span>{item.name}{item.unavailableAt && " · unavailable"}</span>
    </li>)}
  </ul>;
}
