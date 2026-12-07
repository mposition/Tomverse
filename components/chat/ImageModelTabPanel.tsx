"use client";

import { Check, ChevronRight, LockKeyhole } from "lucide-react";
import { ModelLogo } from "@/components/chat/ModelLogo";
import { UsageMeter } from "@/components/credits/UsageMeter";
import { useLanguage } from "@/components/LanguageProvider";
import {
  imageModelBrandParts,
  type ImageModelOwner,
  type ImageModelProvider,
} from "@/lib/imageModelRegistry";
import { useImageModelCatalog } from "@/components/images/ImageModelCatalogProvider";

// The catalogue's image tab (policy v2 section 13 of
// docs/policy/image-generation.md).
//
// Image *generation* models are a separate catalogue from the chat models, and
// deliberately not a filter over them: in the chat list `supportsImage` means
// the model accepts image INPUT, which is a different capability with
// different pricing. Mixing the two into one list would make that word mean
// two things in the same column.
//
// Only models that can run are listed. Owner decision 2026-11-13: a held
// model (an unverified price, an unbounded worst case, an operator hold) is
// operator state, and a row a user cannot pick is noise in the picker. The
// Admin catalogue is where holds are stated. Each row carries its owner's
// logo, the same ModelLogo the chat list uses.

const interpolate = (template: string, values: Record<string, string | number>) =>
  Object.entries(values).reduce(
    (copy, [key, value]) => copy.replaceAll(`{${key}}`, String(value)),
    template
  );

/**
 * Brand names for the row's subtitle. Never translated -- these are brands.
 *
 * Typed against the union rather than `Record<string, string>`, which is what
 * let `fal` go missing: any string satisfied the index signature, so a model
 * whose label had never been written type-checked, rendered `undefined`, and
 * showed a row that began with the separator and no name at all.
 *
 * Keyed by *owner*, because the subtitle answers "whose model is this" (policy
 * section 16.1). For every direct integration owner and provider are the same
 * string and this reads exactly as it did before; the gateway line below is
 * what makes the difference visible.
 */
const OWNER_LABELS: Record<ImageModelOwner, string> = {
  openai: "OpenAI",
  google: "Google",
  xai: "xAI",
  fal: "fal",
  qwen: "Qwen",
  bfl: "Black Forest Labs",
  ideogram: "Ideogram",
  byteplus: "BytePlus",
  recraft: "Recraft",
  minimax: "MiniMax",
};

/** Same table, for the supplier when it differs from the owner. */
const PROVIDER_LABELS: Record<ImageModelProvider, string> = {
  openai: "OpenAI",
  google: "Google",
  xai: "xAI",
  fal: "fal",
  qwen: "Alibaba Cloud",
  bfl: "Black Forest Labs",
  ideogram: "Ideogram",
  byteplus: "BytePlus",
  recraft: "Recraft",
  minimax: "MiniMax",
};

/**
 * Owners in the order the chat list shows its providers (OpenAI, then Google),
 * the rest after them in this order. Grouped by owner, not supplier: Nano
 * Banana 2 through fal sits with Google, and its row still names fal.
 */
const OWNER_DISPLAY_ORDER: readonly ImageModelOwner[] = ["openai", "google", "xai", "qwen", "bfl", "ideogram", "byteplus", "recraft", "minimax", "fal"];

/** Enabled models grouped by owner; within a group, the catalogue's own order. */
export const groupImageModelsByOwner = <T extends Parameters<typeof imageModelBrandParts>[0]>(
  models: readonly T[]
): { owner: ImageModelOwner; models: T[] }[] => {
  const groups = new Map<ImageModelOwner, T[]>();
  for (const model of models) {
    const owner = imageModelBrandParts(model).owner;
    const group = groups.get(owner);
    if (group) group.push(model);
    else groups.set(owner, [model]);
  }
  const rank = (owner: ImageModelOwner) => {
    const index = OWNER_DISPLAY_ORDER.indexOf(owner);
    return index === -1 ? OWNER_DISPLAY_ORDER.length : index;
  };
  return [...groups.entries()]
    .sort(([a], [b]) => rank(a) - rank(b))
    .map(([owner, grouped]) => ({ owner, models: grouped }));
};

/** What the model is for, in the user's words; the chat list's "Fast everyday questions". */
export const IMAGE_USE_CASE_LABEL_KEYS = {
  text: "chat.imageModelUseText",
  detail: "chat.imageModelUseDetail",
  fast: "chat.imageModelUseFast",
  edit: "chat.imageModelUseEdit",
  layout: "chat.imageModelUseLayout",
  reference: "chat.imageModelUseReference",
  value: "chat.imageModelUseValue",
  general: "chat.imageModelUseGeneral",
} as const;

const LATENCY_LABEL_KEYS = {
  fast: "chat.imageModelLatencyFast",
  balanced: "chat.imageModelLatencyBalanced",
  slow: "chat.imageModelLatencySlow",
} as const;

export type ImageModelTabPanelProps = {
  /**
   * Set when the viewer may see image generation but not use it yet. Rows stay
   * visible and clickable and route to the sign-in or upgrade prompt: the
   * requirement is stated up front rather than at the end of the flow, and UI
   * exposure was never the security boundary (the server re-checks).
   */
  lock: "sign_in" | "upgrade" | null;
  onSelectModel: (modelId: string) => void;
  /** The image models the composer currently answers with. */
  selectedModelIds?: readonly string[];
  onLockedClick: (lock: "sign_in" | "upgrade") => void;
  /** 44px rows for touch input, matching the rest of the picker. */
  touchTarget: boolean;
  /** UI-001: the panel above owns the scroll while the keyboard is up. */
  isKeyboardCompact: boolean;
};

export function ImageModelTabPanel({
  lock,
  onSelectModel,
  selectedModelIds = [],
  onLockedClick,
  touchTarget,
  isKeyboardCompact,
}: ImageModelTabPanelProps) {
  const { t, lang } = useLanguage();
  const { models: catalogue, editQuotes } = useImageModelCatalog();
  const models = catalogue.filter((model) => model.disabledReason === null);
  const groups = groupImageModelsByOwner(models);

  return (
    <div
      data-testid="image-model-tab-panel"
      className={
        isKeyboardCompact
          ? "min-h-0 shrink-0 space-y-1 overflow-x-hidden px-1 pb-4 pr-2 @container/image-list"
          : "h-0 min-h-0 flex-1 touch-pan-y space-y-1 overflow-x-hidden overflow-y-scroll overscroll-y-contain px-1 pb-4 pr-2 [scrollbar-gutter:stable] [-webkit-overflow-scrolling:touch] @container/image-list"
      }
    >
      <p className="px-1 text-[11px] leading-4 text-zinc-500 dark:text-zinc-400">
        {t("chat.imageModelTabSubtitle")} <span className="block sm:inline">{t("chat.imagePickerEstimateBasis")}</span>
      </p>

      <div aria-hidden="true" className="hidden items-center gap-2 rounded-md bg-zinc-100 px-3 py-2 text-[11px] text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400 @[680px]/image-list:flex">
        <span className="flex-1 pl-11">{t("chat.modelPickerModelColumn")}</span>
        <span className="w-[26%] shrink-0">{t("chat.modelPickerFeaturesColumn")}</span>
        <span className="w-24 shrink-0">{t("chat.imagePickerUnitCost")}</span>
        <span className="grid w-40 shrink-0 grid-cols-[2.75rem_1fr] gap-2">
          <span>{t("chat.modelPickerIntensityColumn")}</span><span>{t("chat.modelPickerRemainingColumn")}</span>
        </span>
        <span className="w-4 shrink-0" />
      </div>

      {groups.map((group) => (
        <div key={group.owner} className="space-y-1" data-testid="image-model-group" data-owner={group.owner}>
          {/* The chat list's provider heading: a brand, never translated. */}
          <div className="px-2 text-[11px] font-bold uppercase tracking-wide text-zinc-400 @[680px]/image-list:sr-only">
            {OWNER_LABELS[group.owner].toUpperCase()}
          </div>
          <ul className="divide-y divide-zinc-100 dark:divide-zinc-800" data-testid="image-model-grid">
            {group.models.map((model) => {
              const brand = imageModelBrandParts(model);
              // "From" pricing: the picker does not know which quality and size the
              // workspace will end on, so it quotes the cheapest option rather than
              // a number the composer might contradict.
              const fromCredits = model.prices.length
                ? Math.min(...model.prices.map((price) => price.credits))
                : null;
              const referencePrice = model.prices.find((price) => price.size === "1024x1024" && price.quality === "medium");
              const credits = referencePrice?.credits ?? fromCredits;
              const basis = t(referencePrice ? "chat.imagePickerStandardBasis" : "chat.imagePickerMinimumBasis");
              const selected = selectedModelIds.includes(model.id);
              const editQuote = editQuotes?.[model.id];
              return (
                <li key={model.id} className="min-w-0">
                  <button
                    type="button"
                    data-testid="image-model-option"
                    data-model-id={model.id}
                    data-locked={lock ? "true" : "false"}
                    aria-pressed={selected}
                    onClick={() => {
                      if (lock) {
                        onLockedClick(lock);
                        return;
                      }
                      onSelectModel(model.id);
                    }}
                    className={`flex min-h-14 w-full items-center gap-2 rounded-lg px-3 text-left transition ${touchTarget ? "py-2" : "py-1"} ${selected
                      ? "bg-accent-image-50 dark:bg-accent-image-950"
                      : "hover:bg-zinc-100 dark:hover:bg-zinc-800"}`}
                  >
                    {/* Whose model it is, like the chat list: Nano Banana 2 through
                        fal shows Google's mark, and the subtitle names fal. */}
                    <ModelLogo provider={brand.owner} size="md" />
                    <span className="grid min-w-0 flex-1 items-center gap-x-2 @[680px]/image-list:grid-cols-[minmax(0,1fr)_minmax(0,26cqw)]">
                      <span className="min-w-0">

                      <span className="block text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        {model.name}
                      </span>
                      <span className="block text-[11px] leading-4 text-zinc-500 dark:text-zinc-400">
                        {/* Brand names, not copy: never translated. */}
                        {OWNER_LABELS[brand.owner]}
                        {brand.gateway !== null && (
                          <>
                            {" · "}
                            {/* Named, not hidden (policy section 16.1). Whose model
                                it is and who supplies it are different facts, and a
                                row that showed only one of them would be wrong
                                about the other. */}
                            <span data-testid="image-model-gateway">
                              {interpolate(t("chat.imageModelViaGateway"), {
                                gateway: PROVIDER_LABELS[brand.gateway],
                              })}
                            </span>
                          </>
                        )}
                        {" · "}
                        {t(LATENCY_LABEL_KEYS[model.latencyClass])}
                      </span>
                      {editQuote && <span className="block text-[11px] leading-4 text-zinc-500 dark:text-zinc-400"
                        data-testid="image-model-edit-quote">
                        {lang === "ko" ? "사진 편집" : "Photo edit"} · {editQuote.size} · {interpolate(t("chat.imagePickerUnitCredits"), { credits: editQuote.credits })}
                      </span>}
                      {lock && (
                        <span className="mt-1 flex items-center gap-1 text-[11px] font-bold text-accent-image-600 dark:text-accent-image-300">
                          <LockKeyhole className="h-3 w-3" aria-hidden="true" />
                          {lock === "sign_in"
                            ? t("modelStatusReasons.loginRequired")
                            : t("modelStatusReasons.upgradeRequired")}
                        </span>
                      )}
                      </span>
                      {model.useCase && (
                        <span
                          data-testid="image-model-use-case"
                          className="mt-0.5 text-xs leading-4 text-zinc-600 dark:text-zinc-300"
                        >
                          {t(IMAGE_USE_CASE_LABEL_KEYS[model.useCase])}
                        </span>
                      )}
                    </span>
                    <span className="hidden w-24 shrink-0 text-xs text-zinc-600 dark:text-zinc-400 @[680px]/image-list:block" title={basis}>
                      {credits === null ? "—" : interpolate(t("chat.imagePickerUnitCredits"), { credits })}
                      {credits !== null && !referencePrice && <span className="block text-[11px] leading-tight">{basis}</span>}
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <span className="text-left @[680px]/image-list:w-40">
                        {credits !== null && <UsageMeter credits={credits} kind="image" inline basisLabel={basis} testId="image-model-credit-badge" />}
                      </span>
                      {selected ? (
                        <Check className="h-4 w-4 text-accent-image-600 dark:text-accent-image-300" aria-hidden="true" />
                      ) : (
                        <ChevronRight className="h-4 w-4 text-zinc-400" aria-hidden="true" />
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
