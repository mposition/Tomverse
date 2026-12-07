"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ImageFailureReport, ImageResultAction, imageFailureLabel } from "@/components/images/ImageResultActions";
import { imageFailureRecovery } from "@/lib/imageGenerationStateCore";
import { Download, Loader2 } from "lucide-react";
import { useLanguage } from "@/components/LanguageProvider";
import { saveResponseAsFile } from "@/lib/browserDownload";
import { discardResponseBody } from "@/lib/discardResponseBody";
import { imageDownloadFilename } from "@/lib/imageAssetDownload";
import { isImageAssetUrlExpired } from "@/lib/imageAssetPayload";
import { useImageModelCatalog } from "@/components/images/ImageModelCatalogProvider";
import {
  ImageFeedbackButtons,
  ImageSelectButton,
  useImageResultSelection,
} from "@/components/images/ImageSignalControls";
import { imageGenerationFeedbackCopy, imageResultQuality } from "@/locales/imageGenerationFeedback";

/**
 * The picture a Tomverse Chat image turn answered with (lib/chatImageTurn.ts),
 * shown in the conversation where a text answer would be.
 *
 * Polls the group (GET /api/images/groups/[groupId]) until every model's
 * current attempt has finished, then stops. Signed URLs are never kept past
 * a reload (docs/policy/image-generation.md §9.2): an expired one is fetched
 * again the moment the picture is asked for.
 */

const POLL_INTERVAL_MS = 4_000;

type GroupAsset = { role: string; url: string; urlExpiresAt?: string };
type GroupGeneration = {
  generationId: string;
  status: string;
  modelId: string | null;
  prompt: string;
  quality?: string;
  preset?: string;
  assets: GroupAsset[];
  signals?: string[];
  failurePhase?: string | null;
  attemptNumber?: number;
  refunded?: boolean;
  reservedCredits?: number | null;
};
type GroupTarget = { targetId: string; modelId: string; currentGenerationId: string | null };
type GroupView = {
  status: string;
  targets: GroupTarget[];
  generations: GroupGeneration[];
};

const isGroupView = (value: unknown): value is GroupView =>
  typeof value === "object" &&
  value !== null &&
  Array.isArray((value as GroupView).targets) &&
  Array.isArray((value as GroupView).generations);

export function ChatImageTurnCard({ groupId, modelIds, allowEdit = true }: { groupId: string; modelIds?: string[]; allowEdit?: boolean }) {
  const { t, lang } = useLanguage();
  const feedback = imageGenerationFeedbackCopy[lang];
  const { getModel: getImageModel } = useImageModelCatalog();
  const [group, setGroup] = useState<GroupView | null>(null);
  const [readFailed, setReadFailed] = useState(false);
  const inFlightRef = useRef(false);
  const [retryingTargetIds, setRetryingTargetIds] = useState<string[]>([]);
  // Why a retry was refused, by target, so a refusal is not mistaken for the
  // original failure showing again.
  const [retryErrors, setRetryErrors] = useState<Record<string, string>>({});
  // After an accepted retry, keep polling until a read shows the new attempt:
  // the read that would show it can itself fail, and the last state on screen
  // is the failure the retry replaced.
  const [awaitingRetry, setAwaitingRetry] = useState(false);
  const retryBaselineRef = useRef(0);
  const retryKeys = useRef(new Map<string, string>());
  const { selectedIn, select } = useImageResultSelection();
  const [downloadingIds, setDownloadingIds] = useState<string[]>([]);
  const [downloadFailedId, setDownloadFailedId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    try {
      const response = await fetch(`/api/images/groups/${encodeURIComponent(groupId)}`, {
        cache: "no-store",
      });
      if (!response.ok) {
        await discardResponseBody(response);
        // A refused poll is "no update" unless there is nothing to show yet.
        setReadFailed(true);
        return;
      }
      const data: unknown = await response.json();
      if (isGroupView(data)) {
        setGroup(data);
        setReadFailed(false);
        if (data.generations.length > retryBaselineRef.current) setAwaitingRetry(false);
      }
    } catch {
      setReadFailed(true);
    } finally {
      inFlightRef.current = false;
    }
  }, [groupId]);

  useEffect(() => {
    queueMicrotask(() => void refresh());
  }, [refresh]);

  // One failed model, run again on the user's press: a new attempt under the
  // same target (POST /api/images/targets/[id]/retry), charged like the first.
  const retry = async (targetId: string, generationId: string) => {
    if (retryingTargetIds.includes(targetId)) return;
    setRetryingTargetIds((current) => [...current, targetId]);
    setRetryErrors((current) =>
      Object.fromEntries(Object.entries(current).filter(([id]) => id !== targetId))
    );
    const key = retryKeys.current.get(generationId) ?? crypto.randomUUID();
    retryKeys.current.set(generationId, key);
    try {
      const response = await fetch(`/api/images/targets/${encodeURIComponent(targetId)}/retry`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ retryIdempotencyKey: key }),
      });
      if (response.ok) {
        await discardResponseBody(response);
        retryBaselineRef.current = group?.generations.length ?? 0;
        setAwaitingRetry(true);
      } else {
        const data: unknown = await response.json().catch(() => null);
        const message = (data as { error?: unknown } | null)?.error;
        setRetryErrors((current) => ({
          ...current,
          [targetId]: typeof message === "string" ? message : t("chat.imageTurnFailed"),
        }));
      }
    } catch {
      setRetryErrors((current) => ({ ...current, [targetId]: t("chat.imageTurnFailed") }));
    } finally {
      setRetryingTargetIds((current) => current.filter((id) => id !== targetId));
      void refresh();
    }
  };

  // Saved through this application's own route, which answers
  // Content-Disposition: attachment and records the download as a signal that
  // the picture was wanted. The signed URL is never linked: it expires.
  const download = async (generationId: string, modelId: string | null) => {
    if (downloadingIds.includes(generationId)) return;
    setDownloadingIds((ids) => [...ids, generationId]);
    setDownloadFailedId(null);
    try {
      const response = await fetch(`/api/images/generations/${encodeURIComponent(generationId)}/download`, {
        cache: "no-store",
      });
      if (!response.ok) {
        await discardResponseBody(response);
        setDownloadFailedId(generationId);
        return;
      }
      await saveResponseAsFile(
        response,
        imageDownloadFilename({ generationId, modelId, mimeType: "image/png" })
      );
    } catch {
      setDownloadFailedId(generationId);
    } finally {
      setDownloadingIds((ids) => ids.filter((id) => id !== generationId));
    }
  };

  const current = (group?.targets ?? []).filter(target => !modelIds || modelIds.includes(target.modelId)).map((target) => ({
    target,
    generation:
      group?.generations.find(
        (generation) => generation.generationId === target.currentGenerationId
      ) ?? null,
  }));
  const selectedId = selectedIn(groupId, current.map((item) => item.generation));
  // Polled while anything on screen can still change: not read yet, a model
  // without a finished attempt, or a retry not yet seen.
  const inProgress =
    !group ||
    awaitingRetry ||
    current.some(
      ({ generation }) =>
        !generation || (generation.status !== "succeeded" && generation.status !== "failed")
    );
  useEffect(() => {
    if (!inProgress) return;
    const timer = window.setInterval(() => void refresh(), POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [inProgress, refresh]);

  if (!group) {
    return (
      <p data-testid="chat-image-turn-pending" className="text-sm text-zinc-500 dark:text-zinc-400">
        {readFailed ? t("chat.imageTurnFailed") : t("chat.imageTurnGenerating")}
      </p>
    );
  }

  return (
    <div
      data-testid="chat-image-turn"
      className={`grid gap-3 ${current.length > 1 ? "sm:grid-cols-2" : ""}`}
    >
      {current.map(({ target, generation }) => {
        const modelName = getImageModel(target.modelId)?.name ?? target.modelId;
        const quality = imageResultQuality(generation?.quality, generation?.preset);
        const asset =
          generation?.assets.find((entry) => entry.role === "original") ??
          generation?.assets[0];
        const recovery = imageFailureRecovery(generation?.failurePhase, generation?.attemptNumber ?? 1);
        return (
          <figure
            key={target.targetId}
            data-selected={generation && selectedId === generation.generationId ? "true" : undefined}
            className="min-w-0"
          >
            {generation?.status === "succeeded" && asset ? (
              // eslint-disable-next-line @next/next/no-img-element -- signed, short-lived R2 URL; the optimizer would cache a link that expires
              <img
                src={asset.url}
                alt={generation.prompt}
                className="w-full max-w-md rounded-xl border border-zinc-200 dark:border-zinc-700"
                onError={() => {
                  if (isImageAssetUrlExpired(asset.urlExpiresAt ?? null, Date.now())) void refresh();
                }}
              />
            ) : generation?.status === "failed" ? (
              <div
                data-testid="chat-image-turn-failed"
                className="rounded-xl border border-zinc-200 p-4 text-sm text-zinc-500 dark:border-zinc-700 dark:text-zinc-400"
              >
                <p>{imageFailureLabel(generation.failurePhase, lang) ?? t("chat.imageTurnFailed")}</p>
                {recovery.retry && <button
                  type="button"
                  data-testid="chat-image-turn-retry"
                  disabled={awaitingRetry || retryingTargetIds.includes(target.targetId)}
                  onClick={() => void retry(target.targetId, generation.generationId)}
                  className="mt-3 min-h-11 rounded-xl border border-zinc-300 px-4 text-sm font-semibold text-zinc-700 disabled:opacity-50 dark:border-zinc-600 dark:text-zinc-200"
                >
                  {t("chat.imageTurnRetry")}{generation.reservedCredits != null && ` · ${generation.reservedCredits} ${lang === "ko" ? "크레딧" : "credits"}`}
                </button>}
                <ImageFailureReport generationId={generation.generationId} refunded={generation.refunded} />
                {recovery.alternative && <ImageResultAction generationId={generation.generationId} edit={false}
                  renderResult={id => <ChatImageTurnCard groupId={id} allowEdit={allowEdit} />} />}
                {retryErrors[target.targetId] ? (
                  <p role="status" className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
                    {retryErrors[target.targetId]}
                  </p>
                ) : null}
              </div>
            ) : (
              <div
                data-testid="chat-image-turn-generating"
                className="flex aspect-square w-full max-w-md items-center justify-center rounded-xl border border-dashed border-zinc-300 text-sm text-zinc-500 dark:border-zinc-700 dark:text-zinc-400"
              >
                {t("chat.imageTurnGenerating")}
              </div>
            )}
            <figcaption className="mt-1 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
              {modelName}
            </figcaption>
            {generation?.status === "succeeded" && asset && quality ? (
              <div data-testid="chat-image-quality" className="mt-3 max-w-md space-y-2 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                <span className="inline-block rounded-md bg-blue-50 px-2 py-1 font-semibold text-blue-700 dark:bg-blue-950/50 dark:text-blue-300">{feedback[quality]}</span>
                {quality === "medium" ? <><p>{feedback.upgradeHint}</p><p className="text-[11px]">{feedback.costHint}</p></> : null}
              </div>
            ) : null}
            {generation?.status === "succeeded" && asset ? (
              <div data-testid="chat-image-turn-actions" className="max-w-md">
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="chat-image-turn-download"
                    disabled={downloadingIds.includes(generation.generationId)}
                    onClick={() => void download(generation.generationId, target.modelId)}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-zinc-200 px-3 text-xs font-semibold text-zinc-600 transition hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  >
                    {downloadingIds.includes(generation.generationId) ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Download className="h-4 w-4" aria-hidden="true" />
                    )}
                    {t("chat.imageGenerationDownload")}
                  </button>
                  {current.length > 1 ? (
                    <ImageSelectButton
                      selected={selectedId === generation.generationId}
                      onSelect={() =>
                        void select(groupId, generation.generationId, selectedId)
                      }
                    />
                  ) : null}
                </div>
                {downloadFailedId === generation.generationId ? (
                  <p role="status" className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                    {t("chat.imageGenerationDownloadFailed")}
                  </p>
                ) : null}
                {allowEdit && <ImageResultAction generationId={generation.generationId} edit
                  renderResult={id => <ChatImageTurnCard groupId={id} />} />}
                <ImageFeedbackButtons
                  key={generation.generationId}
                  generationId={generation.generationId}
                  initialSignals={generation.signals}
                />
              </div>
            ) : null}
          </figure>
        );
      })}
    </div>
  );
}
