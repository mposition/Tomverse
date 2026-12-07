"use client";

import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { useLanguage } from "@/components/LanguageProvider";
import { FeedbackButton } from "@/components/chat/FeedbackButton";

type Quote = { modelId: string; name: string; size: string; quality: "low" | "medium" | "high"; credits: number; pricingVersion: string };
type Quotes = { preferredSize: string; quotes: Quote[] };

const copy = {
  en: {
    edit: "Edit this image", alternative: "Try another model", report: "Report image error",
    prompt: "What should change?", submit: "Generate", cancel: "Cancel",
    loading: "Checking image options…", unavailable: "No compatible models are available.",
    error: "The image request could not be completed.", refunded: "Credits returned.",
    sizeChange: "This option changes the output dimensions.",
    priceChanged: "The quote changed. Choose an option again.",
    model: "Image model", credits: "credits", pending: "Starting…",
    qualities: { low: "Draft", medium: "Standard", high: "Final" },
    disabled: "Image actions are unavailable in this conversation.",
    sourceUnavailable: "The original image is no longer available.",
    billingError: "This model is unavailable because of a provider billing issue.",
    outputError: "This model returned an unusable image.",
    limitError: "This model is temporarily busy.",
    inputError: "This model could not accept the image request.",
    sourceError: "The original image could not be read.",
    storageError: "The image could not be saved.",
    moderationError: "The image was blocked by the model’s content policy.",
  },
  ko: {
    edit: "이 이미지 수정", alternative: "다른 모델로 시도", report: "이미지 오류 신고",
    prompt: "어떤 부분을 바꿀까요?", submit: "생성", cancel: "취소",
    loading: "이미지 옵션 확인 중…", unavailable: "사용 가능한 모델이 없습니다.",
    error: "이미지 요청을 완료하지 못했습니다.", refunded: "크레딧을 환급했습니다.",
    sizeChange: "이 옵션은 결과 이미지의 크기를 변경합니다.",
    priceChanged: "견적이 변경됐습니다. 옵션을 다시 선택해 주세요.",
    model: "이미지 모델", credits: "크레딧", pending: "시작 중…",
    qualities: { low: "초안", medium: "표준", high: "최종" },
    disabled: "이 대화에서는 이미지 작업을 사용할 수 없습니다.",
    sourceUnavailable: "원본 이미지를 더 이상 사용할 수 없습니다.",
    billingError: "공급자 결제 문제로 현재 이 모델을 사용할 수 없습니다.",
    outputError: "이 모델이 사용할 수 있는 이미지를 반환하지 못했습니다.",
    limitError: "이 모델에 요청이 일시적으로 몰렸습니다.",
    inputError: "이 모델이 이미지 요청을 처리할 수 없습니다.",
    sourceError: "원본 이미지를 읽을 수 없습니다.",
    storageError: "이미지를 저장하지 못했습니다.",
    moderationError: "모델의 콘텐츠 정책에 따라 이미지가 차단됐습니다.",
  },
};

export function imageFailureLabel(phase: string | null | undefined, lang: string) {
  const strings = copy[lang === "ko" ? "ko" : "en"];
  switch (phase) {
    case "provider_billing_unavailable": return strings.billingError;
    case "provider_output_invalid": return strings.outputError;
    case "provider_rate_limited": return strings.limitError;
    case "provider_user_error": return strings.inputError;
    case "edit_source_unavailable": return strings.sourceError;
    case "original_storage_failed": return strings.storageError;
    case "provider_moderation_rejected": return strings.moderationError;
    default: return null;
  }
}

const actionClass = "mt-2 min-h-11 rounded-xl border border-zinc-300 px-3 text-xs font-semibold text-zinc-700 disabled:opacity-50 dark:border-zinc-600 dark:text-zinc-200";

export function ImageFailureReport({ generationId, refunded }: { generationId: string; refunded?: boolean }) {
  const { lang } = useLanguage();
  const strings = copy[lang === "ko" ? "ko" : "en"];
  return <>
    {refunded && <p className="mt-1 text-xs">{strings.refunded}</p>}
    <FeedbackButton imageGenerationId={generationId} triggerLabel={strings.report}
      triggerClassName={actionClass} triggerTestId="image-report-error" />
  </>;
}

export function ImageResultAction({ generationId, edit, renderResult }: {
  generationId: string; edit: boolean; renderResult: (groupId: string) => ReactNode;
}) {
  const { lang } = useLanguage();
  const strings = copy[lang === "ko" ? "ko" : "en"];
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<Quotes | null>(null);
  const [modelId, setModelId] = useState("");
  const [prompt, setPrompt] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [groupId, setGroupId] = useState("");
  const submitting = useRef(false);
  const submission = useRef<{ payload: string; key: string } | null>(null);
  const path = `/api/images/generations/${encodeURIComponent(generationId)}/actions`;

  const errorCopy = (code: unknown, fallback: string) => {
    if (code === "IMAGE_EDIT_SOURCE_UNAVAILABLE" || code === "IMAGE_GENERATION_NOT_FOUND") return strings.sourceUnavailable;
    if (code === "IMAGE_GENERATION_DISABLED" || code === "IMAGE_EDIT_DISABLED") return strings.disabled;
    if (code === "IMAGE_ALTERNATIVE_NOT_AVAILABLE") return strings.unavailable;
    return fallback;
  };

  async function loadOptions() {
    setOptions(null);
    setError("");
    try {
      const response = await fetch(path, { cache: "no-store" });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        setError(errorCopy(data?.code, strings.unavailable));
        return;
      }
      const data: Quotes = await response.json();
      setOptions(data);
      setModelId(data.quotes[0]?.modelId ?? "");
    } catch {
      setError(strings.unavailable);
    }
  }

  const quote = options?.quotes.find(option => option.modelId === modelId);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || !quote || (edit && !prompt.trim())) return;
    submitting.current = true;
    setPending(true);
    setError("");
    const body = {
      modelId: quote.modelId, pricingVersion: quote.pricingVersion, size: quote.size,
      quality: quote.quality, credits: quote.credits, ...(edit ? { prompt: prompt.trim() } : {}),
    };
    const payload = JSON.stringify(body);
    if (submission.current?.payload !== payload) submission.current = { payload, key: crypto.randomUUID() };
    try {
      const response = await fetch(path, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, requestId: submission.current.key }),
      });
      const data = await response.json();
      if (data.code === "IMAGE_PRICE_CHANGED") {
        await loadOptions();
        setError(strings.priceChanged);
      } else if (!response.ok || typeof data.groupId !== "string") {
        setError(errorCopy(data.code, typeof data.error === "string" ? data.error : strings.error));
      } else {
        setGroupId(data.groupId);
        setOpen(false);
        setPrompt("");
        submission.current = null;
      }
    } catch {
      setError(strings.error);
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }

  return <>
    {!open && !groupId && <button type="button" className={actionClass} onClick={() => {
      setOpen(true);
      void loadOptions();
    }}>{edit ? strings.edit : strings.alternative}</button>}
    {open && <form onSubmit={submit} className="mt-3 grid gap-2 rounded-xl border border-zinc-300 p-3 text-sm dark:border-zinc-700">
      {edit && <label className="grid gap-1">{strings.prompt}
        <textarea required maxLength={4000} className="rounded-lg border p-2" value={prompt}
          onChange={event => setPrompt(event.target.value)} disabled={pending} />
      </label>}
      {options && options.quotes.length > 0 && <label className="grid gap-1">{strings.model}
        <select className="rounded-lg border p-2" value={modelId} disabled={pending}
          onChange={event => setModelId(event.target.value)}>
          {options.quotes.map(option => <option key={option.modelId} value={option.modelId}>
            {option.name} · {option.size} · {strings.qualities[option.quality]} · {option.credits} {strings.credits}
          </option>)}
        </select>
      </label>}
      {quote && quote.size !== options?.preferredSize && <p className="text-xs">{strings.sizeChange}</p>}
      <p aria-live="polite">{error || (!options ? strings.loading : options.quotes.length === 0 ? strings.unavailable : "")}</p>
      <div className="flex flex-wrap gap-2">
        <button className={actionClass} type="submit" disabled={!quote || pending || (edit && !prompt.trim())}>
          {pending ? strings.pending : strings.submit}
        </button>
        <button className={actionClass} type="button" disabled={pending} onClick={() => setOpen(false)}>{strings.cancel}</button>
      </div>
    </form>}
    {groupId && <div className="mt-3">{renderResult(groupId)}</div>}
  </>;
}
