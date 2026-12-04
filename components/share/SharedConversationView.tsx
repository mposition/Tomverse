"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { ArrowRight, Bot, CalendarClock, Clipboard, Clock, Eye, LockKeyhole, Share2, UserRound } from "lucide-react";
import { useModelCatalog } from "@/components/ModelCatalogProvider";
import type { ShareSnapshot } from "@/lib/shareSnapshot";
import type { CodeTaskShareSnapshot } from "@/lib/codeTaskShareContract";
import { desktopCodeShareCopy } from "@/locales/desktopCodeShare";
import { useLanguage, type Language } from "@/components/LanguageProvider";
import { localeLaunchPolicy } from "@/lib/localeLaunchPolicy";
import { discardResponseBody } from "@/lib/discardResponseBody";
import { productSurfacePathOrReview } from "@/lib/productSurfaceRoutes";

type SharedConversationData = {
  snapshot: ShareSnapshot | CodeTaskShareSnapshot;
  expiresAt: string;
  /** Content-free stored product; absent on responses from older deployments. */
  productKey?: string | null;
};

function formatDate(value: string, locale: string) {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

const languageOptions: Array<{ value: Language; label: string }> = [
  { value: "ko", label: localeLaunchPolicy.ko.selectorLabel },
  { value: "en", label: localeLaunchPolicy.en.selectorLabel },
  { value: "zh", label: localeLaunchPolicy.zh.selectorLabel },
  { value: "zh-Hant", label: localeLaunchPolicy["zh-Hant"].selectorLabel },
  { value: "fr", label: localeLaunchPolicy.fr.selectorLabel },
  { value: "de", label: localeLaunchPolicy.de.selectorLabel },
  { value: "es", label: localeLaunchPolicy.es.selectorLabel },
  { value: "pt", label: localeLaunchPolicy.pt.selectorLabel },
];

export function SharedConversationView({
  shareToken,
  code = false,
}: {
  shareToken: string;
  code?: boolean;
}) {
  const { getModel } = useModelCatalog();
  const getAssistantLabel = useCallback(
    (modelId: string | null | undefined, fallback: string) => {
      if (!modelId) return fallback;
      return getModel(modelId)?.name || modelId;
    },
    [getModel]
  );
  const [data, setData] = useState<SharedConversationData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [modelFilter, setModelFilter] = useState("all");
  const { t, lang, setLang } = useLanguage();
  const snapshot = data?.snapshot;
  const modelOptions = useMemo(() => {
    if (!snapshot) return [];
    const ids = Array.from(
      new Set(
        snapshot.messages
          .map((message) => message.modelId)
          .filter((modelId): modelId is string => !!modelId)
      )
    );
    return ids.map((modelId) => ({
      id: modelId,
      name: getAssistantLabel(modelId, t("share.assistant")),
    }));
  }, [getAssistantLabel, snapshot, t]);
  const visibleMessages = useMemo<CodeTaskShareSnapshot["messages"]>(() => {
    if (!snapshot) return [];
    return snapshot.messages.filter(
      (message) =>
        modelFilter === "all" ||
        message.role === "user" ||
        message.modelId === modelFilter
    );
  }, [modelFilter, snapshot]);

  useEffect(() => {
    const controller = new AbortController();
    void fetch(`/api/public/shares/${encodeURIComponent(shareToken)}${code ? "?product=code" : ""}`, {
      signal: controller.signal,
      credentials: "omit",
    })
      .then(async (response) => {
        if (!response.ok) {
          await discardResponseBody(response);
          throw new Error(
            response.status === 429
              ? t("share.tooManyRequests")
              : t("share.unavailable")
          );
        }
        return (await response.json()) as SharedConversationData;
      })
      .then(setData)
      .catch((requestError) => {
        if (requestError instanceof DOMException && requestError.name === "AbortError") {
          return;
        }
        setError(
          requestError instanceof Error
            ? requestError.message
            : t("share.unavailable")
        );
      });
    return () => controller.abort();
  }, [code, shareToken, t]);

  if (error) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-zinc-100 px-5 text-zinc-950 dark:bg-zinc-950 dark:text-zinc-100">
        <div className="max-w-md rounded-3xl border border-zinc-200 bg-white p-8 text-center shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-red-500/10 text-red-500">
            <LockKeyhole className="h-6 w-6" />
          </div>
          <h1 className="mt-5 text-xl font-semibold">{t("share.unavailableTitle")}</h1>
          <p className="mt-2 text-sm leading-6 text-zinc-500">{error}</p>
        </div>
      </main>
    );
  }

  if (!data) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-zinc-100 text-sm text-zinc-500 dark:bg-zinc-950">
        <div className="flex items-center gap-3 rounded-2xl border border-zinc-200 bg-white px-5 py-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-blue-500 border-t-transparent" />
          {t("share.loading")}
        </div>
      </main>
    );
  }

  const loadedSnapshot = data.snapshot;
  const codeCopy = desktopCodeShareCopy[lang];
  const { expiresAt } = data;
  const copyMessage = async (content: string) => {
    try {
      await navigator.clipboard.writeText(content);
    } catch {}
  };
  return (
    <main className="min-h-screen overflow-y-auto bg-zinc-100 text-zinc-950 dark:bg-zinc-950 dark:text-zinc-100">
      <header className="border-b border-zinc-200 bg-white/90 backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/90">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 px-5 py-6 md:px-8">
          <div className="flex items-start justify-between gap-4">
            <div className="flex min-w-0 items-start gap-4">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-white ring-1 ring-zinc-200 shadow-sm dark:ring-zinc-800">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/tomverse-logo.png" alt="Tomverse" className="h-full w-full object-cover" />
              </span>
              <div className="min-w-0">
                <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-zinc-500">
                  <Share2 className="h-3.5 w-3.5" />
                  {t("share.eyebrow")}
                </p>
                <h1 className="mt-2 truncate text-2xl font-bold tracking-tight text-zinc-950 dark:text-white md:text-3xl">
                  {loadedSnapshot.title}
                </h1>
                <p className="mt-2 max-w-2xl text-sm leading-6 text-zinc-500 dark:text-zinc-400">
                  {t("share.publicDocumentDescription")}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-2 sm:flex-row sm:items-center">
              <Link
                href={code ? "/code" : productSurfacePathOrReview(data.productKey)}
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-blue-600 px-3 text-xs font-bold text-white shadow-sm transition hover:bg-blue-500"
              >
                {t("share.openApp")}
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
              <label className="sr-only" htmlFor="share-language-select">
                {t("auth.language")}
              </label>
              <select
                id="share-language-select"
                value={lang}
                onChange={(event) => setLang(event.target.value as Language)}
                className="h-8 rounded-full border border-zinc-200 bg-zinc-50 px-3 text-xs font-semibold text-zinc-600 outline-none transition hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                {languageOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <div className="flex items-center gap-1.5 rounded-full border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-xs font-semibold text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
                <Eye className="h-3.5 w-3.5" />
                {t("share.readOnly")}
              </div>
            </div>
          </div>
          <div className="grid gap-2 text-xs text-zinc-500 sm:grid-cols-3">
            <span className="flex items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900">
              <CalendarClock className="h-3.5 w-3.5" />
              {t("share.created")} {formatDate(loadedSnapshot.conversationCreatedAt, lang)}
            </span>
            <span className="flex items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900">
              <Share2 className="h-3.5 w-3.5" />
              {t("share.snapshot")} {formatDate(loadedSnapshot.sharedAt, lang)}
            </span>
            <span className="flex items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900">
              <Clock className="h-3.5 w-3.5" />
              {t("share.expires")} {formatDate(expiresAt, lang)}
            </span>
          </div>
          {/*
            §13.3. Shown for every snapshot taken while memory injection was
            available, whether or not this author has a single stored memory:
            showing it only when they did would make its presence the
            disclosure. It names no count, kind or statement.
          */}
          {"personalizationPossible" in loadedSnapshot && loadedSnapshot.personalizationPossible ? (
            <p
              className="text-xs leading-5 text-zinc-500 dark:text-zinc-400"
              data-testid="share-personalization-notice"
            >
              {t("share.personalizationNotice")}
            </p>
          ) : null}
          <div className="flex flex-col gap-3 rounded-2xl border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-900 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-wide text-zinc-500">
                {t("share.documentControls")}
              </p>
              <p className="mt-1 text-xs text-zinc-400">
                {t("share.documentControlsDescription")}
              </p>
            </div>
            <select
              value={modelFilter}
              onChange={(event) => setModelFilter(event.target.value)}
              className="h-10 rounded-xl border border-zinc-200 bg-white px-3 text-sm font-semibold text-zinc-700 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100"
            >
              <option value="all">{t("share.allModels")}</option>
              {modelOptions.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.name}
                </option>
              ))}
            </select>
          </div>
          {modelOptions.length > 0 && (
            <nav className="flex gap-2 overflow-x-auto text-xs">
              {modelOptions.map((model) => (
                <a
                  key={model.id}
                  href={`#model-${encodeURIComponent(model.id)}`}
                  className="shrink-0 rounded-full border border-zinc-200 bg-white px-3 py-1.5 font-semibold text-zinc-600 hover:border-blue-300 hover:text-blue-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
                >
                  {model.name}
                </a>
              ))}
            </nav>
          )}
        </div>
      </header>

      <section className="mx-auto flex w-full max-w-5xl flex-col gap-5 px-5 py-8 md:px-8">
        {loadedSnapshot.messages.length === 0 ? (
          <div className="rounded-2xl border border-zinc-200 bg-white p-6 text-center text-sm text-zinc-500 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
            {t("share.noMessages")}
          </div>
        ) : (
          visibleMessages.map((message) => {
            const isUser = message.role === "user";
            const label = isUser ? t("share.user") : getAssistantLabel(message.modelId, t("share.assistant"));
            return (
              <article
                key={message.id}
                id={!isUser && message.modelId ? `model-${encodeURIComponent(message.modelId)}` : undefined}
                className={`flex w-full flex-col ${
                  isUser ? "items-end" : "items-start"
                }`}
              >
                <div
                  className={`mb-1.5 flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                    isUser
                      ? "border-blue-600 bg-blue-600 text-white"
                      : "border-zinc-200 bg-white text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
                  }`}
                >
                  {isUser ? <UserRound className="h-3 w-3" /> : <Bot className="h-3 w-3" />}
                  {label}
                </div>
                <div
                  className={`max-w-[92%] whitespace-pre-wrap rounded-2xl border px-4 py-3 text-sm leading-6 shadow-sm md:max-w-[82%] ${
                    isUser
                      ? "rounded-br-md border-blue-600 bg-blue-600 text-white"
                      : "rounded-bl-md border-zinc-200 bg-white text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                  }`}
                >
                  {message.content}
                  {code && message.images?.map((image, index) =>
                    <Image key={index} src={image} alt={codeCopy.attachment} unoptimized width={640} height={480}
                      className="mt-2 h-auto max-h-96 w-auto max-w-full rounded-lg object-contain" />)}
                </div>
                <div className="mt-1 flex items-center gap-2 px-1">
                  <time className="text-[11px] text-zinc-400">
                    {formatDate(message.createdAt, lang)}
                  </time>
                  <button
                    type="button"
                    onClick={() => void copyMessage(message.content)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-zinc-400 hover:text-blue-500"
                  >
                    <Clipboard className="h-3 w-3" />
                    {t("share.copy")}
                  </button>
                </div>
              </article>
            );
          })
        )}
        {code && "diffs" in loadedSnapshot && loadedSnapshot.diffs.length > 0 && (
          <details className="rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
            <summary className="cursor-pointer font-semibold">{codeCopy.changes}</summary>
            {loadedSnapshot.diffs.map((diff, index) => (
              <pre key={index} className="mt-3 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-zinc-100 p-3 text-xs dark:bg-zinc-950">{diff}</pre>
            ))}
          </details>
        )}
      </section>
    </main>
  );
}
