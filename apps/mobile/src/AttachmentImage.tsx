/* eslint-disable @next/next/no-img-element -- Native Vite renders locally authorized Blob URLs. */
import { useEffect, useId, useRef, useState } from "react";
import { Copy, Download, ImageIcon, X } from "lucide-react";
import { isPreviewableAttachmentMediaType } from "../../../lib/messageAttachmentPreview";
import { resolveChatAttachmentFormat } from "../../../lib/chatAttachmentFormats";
import { studioObjectUrl } from "../../../lib/studioTools";
import { mobileCopy, type MobileLanguage } from "../../../locales/mobile";
import { mobileAttachmentImageCopy } from "../../../locales/mobileAttachmentImage";
import { mobileParityCopy } from "../../../locales/mobileParity";
import { copyAttachmentImage, saveAttachmentImage } from "./attachmentImageFile";
import { AppIcon } from "./AppIcon";
import type { ChatTransport, MobileAttachment, MobileMessageAttachment } from "./chatTransport";
import "./attachmentImage.css";

export function selectedAttachmentImage(file: File) {
  const mediaType = resolveChatAttachmentFormat({ filename: file.name, declaredMediaType: file.type })?.mediaType;
  return isPreviewableAttachmentMediaType(mediaType) ? file.slice(0, file.size, mediaType) : undefined;
}

function useImageUrl(blob?: Blob) {
  const [preview, setPreview] = useState<{ blob: Blob; url: string }>();
  useEffect(() => {
    const created = blob ? URL.createObjectURL(blob) : undefined;
    // Render only a checked `blob:` URL, never text from the picked file (CodeQL js/xss-through-dom).
    let url: string | undefined;
    try { url = created ? studioObjectUrl(created) : undefined; } catch { url = undefined; }
    let active = true;
    queueMicrotask(() => { if (active) setPreview(blob && url ? { blob, url } : undefined); });
    return () => { active = false; if (created) URL.revokeObjectURL(created); };
  }, [blob]);
  return blob && preview?.blob === blob ? preview.url : undefined;
}

export function UploadImageThumbnail({ blob, label }: { blob: Blob; label: string }) {
  const url = useImageUrl(blob);
  const [broken, setBroken] = useState<string>();
  return url && broken !== url
    ? <img className="upload-progress-thumbnail" src={url} alt={label} onError={() => setBroken(url)} />
    : <ImageIcon size={32} strokeWidth={1.6} aria-hidden="true" />;
}

export function AttachmentImage({ local, attachmentId, transport, language, compact = false }: {
  local?: Blob; attachmentId?: string; transport: ChatTransport; language: MobileLanguage; compact?: boolean;
}) {
  const copy = mobileAttachmentImageCopy[language];
  const titleId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const dialogImage = useRef<HTMLImageElement>(null);
  const [nearViewport, setNearViewport] = useState(typeof IntersectionObserver === "undefined");
  const [opened, setOpened] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{ id: string; attempt: number; image?: Blob } | null>(null);
  const readImage = transport.attachmentImage;
  const remote = Boolean(!local && attachmentId && readImage && (nearViewport || opened));

  useEffect(() => {
    const node = trigger.current;
    if (!attachmentId || local || !node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setNearViewport(entry.isIntersecting), { rootMargin: "120px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [attachmentId, local]);

  useEffect(() => {
    const abort = new AbortController();
    if (remote && attachmentId && readImage) {
      void readImage(attachmentId, abort.signal).then(
        image => { if (!abort.signal.aborted) setLoaded({ id: attachmentId, attempt, image }); },
        () => { if (!abort.signal.aborted) setLoaded({ id: attachmentId, attempt }); },
      );
    } else {
      queueMicrotask(() => { if (!abort.signal.aborted) setLoaded(null); });
    }
    return () => abort.abort();
  }, [remote, attachmentId, readImage, attempt]);

  const result = remote && loaded?.id === attachmentId && loaded?.attempt === attempt ? loaded : null;
  const image = local ?? result?.image;
  const url = useImageUrl(image);
  const [broken, setBroken] = useState<string>();
  const [readyUrl, setReadyUrl] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error: boolean }>();
  const visibleUrl = url && url !== broken ? url : undefined;
  const waiting = !visibleUrl && remote && !result;

  function open() {
    setFeedback(undefined);
    setOpened(true);
    dialog.current?.showModal();
  }

  async function act(action: "save" | "copy") {
    if (!image || !dialogImage.current || busy) return;
    setBusy(true);
    setFeedback(undefined);
    try {
      if (action === "save") await saveAttachmentImage(image);
      else await copyAttachmentImage(image, dialogImage.current, copy.image);
      setFeedback({ text: action === "save" ? copy.saved : copy.copied, error: false });
    } catch (error) {
      if ((error as { code?: string } | null)?.code !== "FILE_SAVE_CANCELLED") {
        setFeedback({ text: action === "save" ? copy.saveFailed : copy.copyFailed, error: true });
      }
    } finally { setBusy(false); }
  }

  return <>
    <button type="button" ref={trigger} className={`attachment-image-thumbnail${compact ? " is-compact" : ""}`} aria-label={copy.preview} onClick={open}>
      {visibleUrl ? <img src={visibleUrl} alt={copy.image} onError={() => setBroken(visibleUrl)} /> : <ImageIcon aria-hidden="true" size={22} />}
    </button>
    <dialog ref={dialog} className="attachment-image-dialog" aria-labelledby={titleId} onClose={() => { setOpened(false); setReadyUrl(undefined); }}>
      <header><h2 id={titleId}>{copy.preview}</h2><button type="button" aria-label={mobileCopy[language].close} onClick={() => dialog.current?.close()}><X size={22} aria-hidden="true" /></button></header>
      {opened && visibleUrl ? <img ref={dialogImage} className="attachment-image-full" src={visibleUrl} alt={copy.image} onLoad={() => setReadyUrl(visibleUrl)} onError={() => setBroken(visibleUrl)} />
        : <p role="status">{waiting ? mobileParityCopy(language).imageLoading : copy.unavailable}</p>}
      {opened && !waiting && !visibleUrl && attachmentId && readImage && <button type="button" className="secondary" onClick={() => setAttempt(value => value + 1)}>{mobileParityCopy(language).retry}</button>}
      <div className="attachment-image-actions">
        <button type="button" disabled={busy || !visibleUrl || readyUrl !== visibleUrl} onClick={() => void act("save")}><Download size={18} aria-hidden="true" />{copy.save}</button>
        <button type="button" disabled={busy || !visibleUrl || readyUrl !== visibleUrl} onClick={() => void act("copy")}><Copy size={18} aria-hidden="true" />{copy.copy}</button>
      </div>
      {feedback && <p role={feedback.error ? "alert" : "status"}>{feedback.text}</p>}
    </dialog>
  </>;
}

export function optimisticAttachments(files: MobileAttachment[]): MobileMessageAttachment[] {
  return files.map(file => ({ ...file, id: file.uploadId, kind: "file" }));
}

export function MessageAttachments({ files = [], transport, language }: {
  files?: MobileMessageAttachment[]; transport: ChatTransport; language: MobileLanguage;
}) {
  if (!files.length) return null;
  return <div className="message-attachments">
    {files.map(file => isPreviewableAttachmentMediaType(file.mediaType)
      ? <AttachmentImage key={file.id} local={file.previewBlob} attachmentId={!file.unavailableAt ? file.attachmentId ?? (file.uploadId ? undefined : file.id) : undefined}
          transport={transport} language={language} />
      : <span className="saved-attachment" key={file.id}><AppIcon name="file" />{file.name}</span>)}
  </div>;
}
