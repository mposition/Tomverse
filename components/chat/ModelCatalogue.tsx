"use client";

import { createPortal } from "react-dom";
import { useEffect, useMemo, useRef } from "react";
import {
  Brain,
  Code2,
  Globe2,
  Image as ImageIcon,
  LockKeyhole,
  SlidersHorizontal,
  Star,
  X,
} from "lucide-react";
import { UsageMeter, UsageMeterCount } from "@/components/credits/UsageMeter";
import { ModelLogo } from "@/components/chat/ModelLogo";
import { ModelSelectionBadge } from "@/components/chat/ModelSelectionBadge";
import { useHasCoarsePointer } from "@/components/chat/useHasCoarsePointer";
import { useRegisterOpenModal } from "@/components/useModalDialog";
import { useWebSearchBackendReadiness } from "@/components/chat/WebSearchBackendReadinessProvider";
import { getModelUsageProfile } from "@/components/chat/types";
import { getModelExperienceStatus } from "@/lib/modelExperience";
import { reviewProviderName } from "@/lib/reviewProviderName";
import {
  canUseModelWithPlan,
  modelSupportsImageInput,
  type AiModel,
  type ModelTier,
} from "@/lib/models";
import {
  getModelPickerDescription,
  getModelPickerFeatures,
  getModelPickerSearchLabel,
  getModelPickerUsageBand,
  modelMatchesCapability,
  modelPickerCopy,
  modelPickerFeatureLabels,
  modelPickerStepCopy,
  modelPickerUseCaseLabels,
  type ModelPickerLanguage,
  type ModelPickerUsageBand,
} from "@/lib/modelPickerPresentation";
import {
  MODEL_RECOMMENDATION_USE_CASES,
  modelMatchesUseCase,
} from "@/lib/modelRecommendations";
import {
  countActiveModelCatalogueFilters,
  resetModelCatalogueFilters,
  type ModelCatalogueFilters,
  type ModelCatalogueSort,
  type ModelCatalogueStatusRecord,
} from "@/lib/modelCatalogueFilters";

const PROVIDER_DISPLAY_ORDER = [
  "openai",
  "google",
  "anthropic",
  "deepseek",
  "mistral",
];

const getProviderSortRank = (provider: string) => {
  const priorityIndex = PROVIDER_DISPLAY_ORDER.indexOf(provider);
  return priorityIndex === -1 ? PROVIDER_DISPLAY_ORDER.length : priorityIndex;
};

const interpolate = (template: string, values: Record<string, string | number>) =>
  Object.entries(values).reduce(
    (copy, [key, value]) => copy.replaceAll(`{${key}}`, String(value)),
    template
  );

type ModelCatalogueProps = {
  models: readonly AiModel[];
  lang: ModelPickerLanguage;
  t: (key: string) => string;
  searchQuery: string;
  filters: ModelCatalogueFilters;
  onFiltersChange: (filters: ModelCatalogueFilters) => void;
  isFilterSheetOpen: boolean;
  onFilterSheetOpenChange: (open: boolean) => void;
  selectedModelIds: string[];
  singleModelSelection?: boolean;
  currentPlan: ModelTier | "Guest";
  isGuestMode: boolean;
  isMobileShell: boolean;
  /** See ModelPickerPanel: the panel owns the single scroller in this mode. */
  isKeyboardCompact?: boolean;
  /** The list has no Chat use cases to filter by (the coding catalogue). */
  hideTaskFilter?: boolean;
  toolbarTarget?: HTMLDivElement | null;
  /** Models that do not spend the viewer's credits (a provider CLI on their own subscription): no usage meter on their rows. */
  creditFreeModelIds?: readonly string[];
  modelStatuses: Record<string, ModelCatalogueStatusRecord>;
  hasImageAttachments: boolean;
  favoriteModelIds: string[];
  /** The comparison cap is full: activating another model requires a swap. */
  isAtCapacity?: boolean;
  /** Id of the (visually hidden) element explaining that cap. */
  limitDescriptionId?: string;
  /**
   * A selection-mode change is being confirmed (for a new Chat, its first
   * Send creating the Chat in Smart Adaptive). The picker does not take a
   * model then, so no row offers itself, as the recommendation cards and the
   * Smart Adaptive switch already do not.
   */
  selectionLocked?: boolean;
  recentModelIds: string[];
  onToggleFavorite: (modelId: string) => void;
  onSelectModel: (model: AiModel, trigger: HTMLButtonElement) => void;
};

export function ModelCatalogue({
  models,
  lang,
  t,
  searchQuery,
  filters,
  onFiltersChange,
  isFilterSheetOpen,
  onFilterSheetOpenChange,
  selectedModelIds,
  singleModelSelection = false,
  currentPlan,
  isGuestMode,
  isMobileShell,
  isKeyboardCompact = false,
  hideTaskFilter = false,
  toolbarTarget,
  creditFreeModelIds = [],
  modelStatuses,
  hasImageAttachments,
  favoriteModelIds,
  isAtCapacity = false,
  limitDescriptionId,
  selectionLocked = false,
  recentModelIds,
  onToggleFavorite,
  onSelectModel,
}: ModelCatalogueProps) {
  const pickerCopy = modelPickerCopy[lang];
  const stepCopy = modelPickerStepCopy[lang];
  const useCaseLabels = modelPickerUseCaseLabels[lang];
  const featureLabels = modelPickerFeatureLabels[lang];
  // Touch hit area tracks the input device, not the layout breakpoint, so a
  // coarse-pointer tablet at >=768px still gets 44px targets (see
  // useHasCoarsePointer); isMobileShell continues to drive layout.
  const hasCoarsePointer = useHasCoarsePointer();
  const touchTarget = isMobileShell || hasCoarsePointer;
  const filterSheetRef = useRef<HTMLDivElement | null>(null);
  // The filter sheet claims `aria-modal`, and keeps it: the effect below traps
  // Tab inside the sheet and returns focus to its trigger, and the picker shell
  // closes the sheet on Escape. Registering puts it in the open order, so the
  // picker dialog around it knows it is covered (#838).
  useRegisterOpenModal(isFilterSheetOpen, filterSheetRef);
  const filterTriggerRef = useRef<HTMLButtonElement | null>(null);
  // The search badge and the "Web search" filter both read this, so a row the
  // filter admits is a row the badge marks. On a deployment with no credential
  // for a model's search backend, neither happens -- which is the point: a
  // badge promising the live web on a model that cannot reach it is the lie
  // this readiness map exists to prevent.
  const searchBackendReadiness = useWebSearchBackendReadiness();

  const modelProviders = useMemo(
    () =>
      Array.from(new Set(models.map((model) => model.provider))).sort(
        (a, b) => getProviderSortRank(a) - getProviderSortRank(b) || a.localeCompare(b)
      ),
    [models]
  );

  const filteredModels = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase();

    return models.filter((model) => {
      const usageProfile = getModelUsageProfile(model);
      const description = getModelPickerDescription(model, lang).toLowerCase();
      const matchesQuery =
        !normalizedQuery ||
        model.name.toLowerCase().includes(normalizedQuery) ||
        model.provider.toLowerCase().includes(normalizedQuery) ||
        description.includes(normalizedQuery);
      const matchesTask =
        filters.task === "all" || modelMatchesUseCase(model.id, filters.task, model);
      const matchesProvider =
        filters.provider === "all" || model.provider === filters.provider;
      const matchesUsageBand =
        filters.usageBand === "all" ||
        getModelPickerUsageBand(usageProfile.credits) === filters.usageBand;
      const matchesCapability = modelMatchesCapability(
        model,
        filters.capability,
        searchBackendReadiness
      );
      const matchesFavorites =
        !filters.favoritesOnly || favoriteModelIds.includes(model.id);
      const matchesImageInput =
        !filters.imageInputOnly || modelSupportsImageInput(model);
      const matchesCurrentPlan =
        !filters.availableOnPlanOnly || canUseModelWithPlan(currentPlan, model);

      return (
        matchesQuery &&
        matchesTask &&
        matchesProvider &&
        matchesUsageBand &&
        matchesCapability &&
        matchesFavorites &&
        matchesImageInput &&
        matchesCurrentPlan
      );
    });
  }, [
    currentPlan,
    favoriteModelIds,
    filters,
    lang,
    models,
    searchBackendReadiness,
    searchQuery,
  ]);

  const groupedModels = useMemo(() => {
    const favoriteSet = new Set(favoriteModelIds);
    const recentSet = new Set(recentModelIds);

    if (filters.sort !== "recommended") {
      const sorted = [...filteredModels].sort((a, b) =>
        filters.sort === "credits"
          ? getModelUsageProfile(a).credits - getModelUsageProfile(b).credits ||
            a.name.localeCompare(b.name)
          : a.name.localeCompare(b.name)
      );
      return sorted.length ? [{ provider: "", models: sorted }] : [];
    }

    const sortedModels = [...filteredModels].sort((a, b) => {
      const providerDelta =
        getProviderSortRank(a.provider) - getProviderSortRank(b.provider);
      if (providerDelta !== 0) return providerDelta;
      const providerNameDelta = a.provider.localeCompare(b.provider);
      if (providerNameDelta !== 0) return providerNameDelta;
      const favoriteDelta =
        Number(favoriteSet.has(b.id)) - Number(favoriteSet.has(a.id));
      if (favoriteDelta !== 0) return favoriteDelta;
      const recentDelta = Number(recentSet.has(b.id)) - Number(recentSet.has(a.id));
      if (recentDelta !== 0) return recentDelta;
      return a.name.localeCompare(b.name);
    });

    return sortedModels.reduce<Array<{ provider: string; models: AiModel[] }>>(
      (groups, model) => {
        const group = groups.find((item) => item.provider === model.provider);
        if (group) group.models.push(model);
        else groups.push({ provider: model.provider, models: [model] });
        return groups;
      },
      []
    );
  }, [favoriteModelIds, filteredModels, filters.sort, recentModelIds]);

  const activeFilterCount = countActiveModelCatalogueFilters(filters);

  // Escape inside the sheet is handled by the picker shell (it closes the
  // sheet before the dialog); this only has to trap Tab and hand focus back to
  // the trigger the sheet was opened from.
  useEffect(() => {
    if (!isFilterSheetOpen) return;
    const sheet = filterSheetRef.current;
    if (!sheet) return;
    // Captured now so the cleanup returns focus to the trigger that was
    // rendered when the sheet opened, not whatever the ref points at later.
    const trigger = filterTriggerRef.current;

    const focusable = () =>
      Array.from(
        sheet.querySelectorAll<HTMLElement>(
          'button:not([disabled]),input:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])'
        )
      ).filter((element) => element.offsetParent !== null);

    focusable()[0]?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const elements = focusable();
      if (!elements.length) return;
      const first = elements[0];
      const last = elements[elements.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (!active || !sheet.contains(active)) {
        event.preventDefault();
        first.focus();
        return;
      }
      if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
        return;
      }
      if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    sheet.addEventListener("keydown", handleKeyDown);
    return () => {
      sheet.removeEventListener("keydown", handleKeyDown);
      trigger?.focus();
    };
  }, [isFilterSheetOpen]);

  const update = <Key extends keyof ModelCatalogueFilters>(
    key: Key,
    value: ModelCatalogueFilters[Key]
  ) => onFiltersChange({ ...filters, [key]: value });

  const taskFilterOptions = ["all", ...MODEL_RECOMMENDATION_USE_CASES] as const;

  const controls = (
        <div className="flex min-w-0 items-center gap-2">
          {!hideTaskFilter && <><label className="sr-only" htmlFor="model-catalogue-task-filter">
            {stepCopy.taskAll}
          </label>
          <select
            id="model-catalogue-task-filter"
            data-testid="model-task-filter"
            value={filters.task}
            onChange={(event) =>
              update("task", event.target.value as ModelCatalogueFilters["task"])
            }
            className={`min-w-0 flex-1 rounded-lg border border-zinc-200 bg-zinc-50 px-2 text-xs font-medium text-zinc-700 outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200 ${touchTarget ? "h-11" : "h-9"}`}
          >
            {taskFilterOptions.map((option) => (
              <option key={option} value={option}>
                {option === "all" ? stepCopy.taskAll : useCaseLabels[option]}
              </option>
            ))}
          </select></>}
          <button type="button" aria-pressed={filters.favoritesOnly} aria-label={t("chat.favoriteModels")}
            className={`grid size-9 shrink-0 place-items-center rounded-lg border border-zinc-200 dark:border-zinc-700 ${touchTarget ? "min-h-11 min-w-11" : ""}`}
            onClick={() => update("favoritesOnly", !filters.favoritesOnly)}>
            <Star className={`size-4 ${filters.favoritesOnly ? "fill-amber-400 text-amber-400" : "text-zinc-500"}`} aria-hidden="true" />
          </button>
          <button
            ref={filterTriggerRef}
            type="button"
            data-testid="model-filter-sheet-trigger"
            aria-expanded={isFilterSheetOpen}
            aria-haspopup="dialog"
            onClick={() => onFilterSheetOpenChange(!isFilterSheetOpen)}
            className={`inline-flex min-w-9 shrink-0 items-center justify-center gap-1 rounded-lg border border-zinc-200 px-3 text-[11px] font-bold text-zinc-600 transition hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800 ${touchTarget ? "min-h-11" : "min-h-9"}`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            {activeFilterCount > 0
              ? interpolate(stepCopy.activeFilters, { count: activeFilterCount })
              : stepCopy.openFilters}
          </button>
        </div>
  );

  return (
    <div className={`flex min-h-0 flex-col ${isKeyboardCompact ? "" : "flex-1"}`}>
      <div className="shrink-0 space-y-2 px-1 pb-2">
        {toolbarTarget ? createPortal(controls, toolbarTarget) : controls}
        <div className="flex items-center justify-between gap-2 px-1">
          <p
            data-testid="model-catalogue-result-count"
            className="text-[11px] font-bold text-zinc-500 dark:text-zinc-400"
          >
            {interpolate(stepCopy.resultCount, { count: filteredModels.length })}
          </p>
          {activeFilterCount > 0 && (
            <button
              type="button"
              data-testid="model-filter-reset-all"
              onClick={() =>
                onFiltersChange(resetModelCatalogueFilters(filters))
              }
              className="inline-flex min-h-11 items-center rounded-lg px-2 text-[11px] font-bold text-blue-600 underline decoration-dotted underline-offset-2 hover:text-blue-500 dark:text-blue-300"
            >
              {stepCopy.resetAllFilters}
            </button>
          )}
        </div>
      </div>

      <div
        data-testid="model-picker-scroll-region"
        className={
          isKeyboardCompact
            ? "min-h-0 shrink-0 space-y-1 overflow-x-hidden px-1 pb-4 pr-2 @container/list"
            : "h-0 min-h-0 flex-1 touch-pan-y space-y-1 overflow-x-hidden overflow-y-scroll overscroll-y-contain px-1 pb-4 pr-2 [scrollbar-gutter:stable] [-webkit-overflow-scrolling:touch] @container/list"
        }
      >
        <div aria-hidden="true" className="hidden items-center gap-2 rounded-md bg-zinc-100 px-2 py-2 text-[11px] text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400 @[680px]/list:flex">
          <span className="flex-1 pl-[4.75rem]">{t("chat.modelPickerModelColumn")}</span>
          <span className="w-[28%] shrink-0">{t("chat.modelPickerFeaturesColumn")}</span>
          <span className="grid w-40 shrink-0 grid-cols-[2.75rem_1fr] gap-2">
            <span>{t("chat.modelPickerIntensityColumn")}</span><span>{t("chat.modelPickerRemainingColumn")}</span>
          </span>
          <span className="w-7 shrink-0" />
        </div>
        {groupedModels.map((group) => (
          <div key={group.provider || "all"} className="space-y-1">
            {group.provider && (
              <div className="px-2 text-[11px] font-bold uppercase tracking-wide text-zinc-400 @[680px]/list:sr-only">
                {group.provider.toUpperCase()}
              </div>
            )}
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {group.models.map((model) => {
                const isSelected = selectedModelIds.includes(model.id);
                const isFavorite = favoriteModelIds.includes(model.id);
                const liveStatus = modelStatuses[model.id];
                const modelStatus =
                  liveStatus?.status || getModelExperienceStatus(model);
                const fallbackModels = (liveStatus?.fallbackModelIds || [])
                  .map((id) => models.find((item) => item.id === id))
                  .filter((item): item is AiModel => Boolean(item))
                  .filter((item) => item.enabled && item.id !== model.id)
                  .slice(0, 2);
                const isPlanLocked = !canUseModelWithPlan(currentPlan, model);
                const imageIncompatible =
                  hasImageAttachments && !modelSupportsImageInput(model);
                const selectionDisabled =
                  !model.enabled ||
                  modelStatus === "unavailable" ||
                  imageIncompatible;
                const usageProfile = getModelUsageProfile(model);
                const statusReason = isPlanLocked
                  ? isGuestMode
                    ? t("modelStatusReasons.loginRequired")
                    : t("modelStatusReasons.upgradeRequired")
                  : imageIncompatible
                    ? t("modelStatusReasons.imageUnsupported")
                    : !model.enabled || modelStatus === "unavailable"
                      ? t("modelStatusReasons.unavailable")
                      : model.status !== "enabled" || modelStatus === "limited"
                        ? t("modelStatusReasons.limited")
                        : null;
                const modelDescription = getModelPickerDescription(model, lang);
                const modelFeatures = getModelPickerFeatures(
                  model,
                  searchBackendReadiness
                );
                // The dot used to fall back to the raw `modelStatus` enum for
                // its accessible name, so a Korean screen-reader user heard
                // the English word "available" on every healthy model.
                const statusLabel =
                  modelStatus === "available"
                    ? t("chat.availableModel")
                    : modelStatus === "limited"
                      ? t("modelStatusReasons.limited")
                      : t("chat.unavailableModel");

                return (
                  <div
                    key={model.id}
                    className={`flex w-full min-h-14 items-center gap-2 rounded-lg px-2 py-1 transition ${
                      isSelected
                        ? "bg-blue-50 dark:bg-blue-950/60"
                        : "hover:bg-zinc-100 dark:hover:bg-zinc-800"
                    }`}
                  >
                    <button
                      type="button"
                      data-testid="model-favorite-star"
                      onClick={() => onToggleFavorite(model.id)}
                      className={`flex shrink-0 items-center justify-center rounded-lg transition ${touchTarget ? "h-11 w-11" : "h-8 w-8"} ${isFavorite ? "text-amber-400" : "text-zinc-400 hover:text-amber-400"}`}
                      aria-pressed={isFavorite}
                      aria-label={t("chat.favoriteModels")}
                    >
                      <Star className={`h-4 w-4 ${isFavorite ? "fill-current" : ""}`} />
                    </button>
                    <button
                      type="button"
                      data-testid="model-option"
                      data-model-id={model.id}
                      data-model-usage-class={usageProfile.category}
                      data-model-minimum-plan={model.minimumPlan}
                      data-model-image-input={modelSupportsImageInput(model)}
                      data-model-plan-locked={isPlanLocked}
                      disabled={selectionLocked || (selectionDisabled && !isSelected)}
                      onClick={(event) => onSelectModel(model, event.currentTarget)}
                      aria-pressed={isSelected}
                      aria-describedby={
                        isAtCapacity && !isSelected ? limitDescriptionId : undefined
                      }
                      className={`flex min-w-0 flex-1 items-center gap-2 rounded-lg py-0.5 text-sm disabled:cursor-not-allowed disabled:opacity-45 ${touchTarget ? "min-h-11" : ""}`}
                    >
                      <ModelLogo model={model} size="md" />
                      <span className="grid min-w-0 flex-1 items-center gap-x-2 text-left @[680px]/list:grid-cols-[minmax(0,1fr)_minmax(0,28cqw)]">
                        <span className="min-w-0">
                        <span className="flex min-w-0 items-start gap-1.5">
                          <span
                            data-testid="model-option-name"
                            className="min-w-0 whitespace-normal break-words font-semibold leading-5 text-zinc-800 dark:text-zinc-100"
                          >
                            {model.name}
                          </span>
                          <span
                            className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                              modelStatus === "available"
                                ? "bg-emerald-500"
                                : modelStatus === "limited"
                                  ? "bg-amber-500"
                                  : "bg-zinc-400"
                            }`}
                            title={statusReason || statusLabel}
                            // When there is a reason, it is already rendered as
                            // visible text inside this same button, so naming
                            // the dot with it too made a locked model read its
                            // "Available after login." line twice in a row.
                            {...(statusReason
                              ? { "aria-hidden": true }
                              : { "aria-label": statusLabel })}
                          />
                        </span>
                        <span className="block text-[11px] leading-4 text-zinc-500 dark:text-zinc-400 @[680px]/list:hidden">
                          {modelDescription}
                        </span>
                        <span className="hidden text-[11px] leading-4 text-zinc-500 capitalize dark:text-zinc-400 @[680px]/list:block" title={modelDescription}>
                          {reviewProviderName(model.provider)}
                        </span>
                        {statusReason && (
                          <span
                            className={`mt-0.5 flex items-center gap-1 text-[11px] font-bold ${modelStatus === "unavailable" || !model.enabled ? "text-red-500" : modelStatus === "limited" ? "text-amber-500" : "text-blue-500"}`}
                          >
                            {isPlanLocked && (
                              <LockKeyhole className="h-3 w-3" aria-hidden="true" />
                            )}
                            {statusReason}
                          </span>
                        )}
                        {(modelStatus === "limited" ||
                          modelStatus === "unavailable") &&
                          fallbackModels.length > 0 && (
                            <span className="mt-1 flex flex-wrap items-center gap-1 text-[11px] text-zinc-500">
                              <span>{t("chat.trySimilarModel")}</span>
                              {fallbackModels.map((fallback) => (
                                <span
                                  key={fallback.id}
                                  className="rounded-full bg-blue-500/10 px-1.5 py-0.5 font-bold text-blue-500"
                                >
                                  {fallback.name}
                                </span>
                              ))}
                            </span>
                          )}
                        </span>
                        <span className="min-w-0">
                        {modelFeatures.length > 0 && (
                          <span className="flex max-w-full flex-wrap gap-x-2 gap-y-0.5">
                            {modelFeatures.map((feature) => {
                              const Icon =
                                feature === "image"
                                  ? ImageIcon
                                  : feature === "reasoning"
                                    ? Brain
                                    : feature === "search"
                                      ? Globe2
                                      : Code2;
                              return (
                                <span
                                  key={feature}
                                  className="inline-flex items-center gap-1 text-[11px] font-bold text-zinc-500 dark:text-zinc-300"
                                >
                                  <Icon className="h-3 w-3" aria-hidden="true" />
                                  {feature === "search"
                                    ? getModelPickerSearchLabel(model, lang, searchBackendReadiness)
                                    : featureLabels[feature]}
                                </span>
                              );
                            })}
                          </span>
                        )}
                        {!creditFreeModelIds.includes(model.id) && (
                          <UsageMeterCount credits={usageProfile.credits} kind="chat" className="mt-1 block @[680px]/list:hidden" />
                        )}
                        </span>
                      </span>
                      <span className="flex shrink-0 flex-col items-end gap-1 @[680px]/list:flex-row @[680px]/list:gap-2">
                        <span className="text-left @[680px]/list:w-40">
                          {!creditFreeModelIds.includes(model.id) && (
                            <UsageMeter
                              credits={usageProfile.credits}
                              kind="chat"
                              inline
                              testId="model-credit-badge"
                              countClassName="hidden @[680px]/list:inline"
                            />
                          )}
                        </span>
                        <ModelSelectionBadge isSelected={isSelected} isLocked={isPlanLocked} single={singleModelSelection} />
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
        {filteredModels.length === 0 && filters.favoritesOnly && (
          <div className="rounded-xl border border-dashed border-zinc-200 px-4 py-8 text-center text-xs text-zinc-400 dark:border-zinc-700">
            <p className="font-bold text-zinc-500 dark:text-zinc-300">
              {t("chat.noFavoriteModelsTitle")}
            </p>
            <p className="mt-1">{t("chat.noFavoriteModelsHint")}</p>
          </div>
        )}
        {filteredModels.length === 0 && !filters.favoritesOnly && (
          <div className="rounded-xl border border-dashed border-zinc-200 px-4 py-8 text-center text-xs text-zinc-400 dark:border-zinc-700">
            {t("chat.noModelsFound")}
          </div>
        )}
      </div>

      {isFilterSheetOpen && (
        <div
          className="absolute inset-0 z-[105] flex items-end justify-center bg-black/40 md:items-center"
          onClick={() => onFilterSheetOpenChange(false)}
        >
          <div
            ref={filterSheetRef}
            role="dialog"
            aria-modal="true"
            aria-label={stepCopy.filterSheetTitle}
            data-testid="model-filter-sheet"
            onClick={(event) => event.stopPropagation()}
            className="max-h-[85%] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl dark:bg-zinc-900 md:rounded-3xl"
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <p className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                {stepCopy.filterSheetTitle}
              </p>
              <button
                type="button"
                data-testid="model-filter-sheet-close"
                onClick={() => onFilterSheetOpenChange(false)}
                aria-label={t("auth.cancel")}
                className="flex h-11 w-11 items-center justify-center rounded-xl bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  data-testid="capability-filter-favorites"
                  aria-pressed={filters.favoritesOnly}
                  onClick={() => update("favoritesOnly", !filters.favoritesOnly)}
                  className={`inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full border px-3 text-[11px] font-bold transition ${filters.favoritesOnly ? "border-blue-500 bg-blue-500 text-white" : "border-zinc-200 text-zinc-500 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"}`}
                >
                  <Star
                    className={`h-3 w-3 ${filters.favoritesOnly ? "fill-current" : ""}`}
                    aria-hidden="true"
                  />
                  {t("chat.favoriteModels")}
                </button>
                {(
                  [
                    ["fast", pickerCopy.fast],
                    ["reasoning", pickerCopy.deepReasoning],
                    ["search", pickerCopy.webSearch],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    data-testid={`capability-filter-${value}`}
                    aria-pressed={filters.capability === value}
                    onClick={() =>
                      update(
                        "capability",
                        filters.capability === value ? "all" : value
                      )
                    }
                    className={`inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full border px-3 text-[11px] font-bold transition ${filters.capability === value ? "border-blue-500 bg-blue-500 text-white" : "border-zinc-200 text-zinc-500 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"}`}
                  >
                    {label}
                  </button>
                ))}
                {(
                  [
                    ["imageInputOnly", pickerCopy.imageInputOnly],
                    ["availableOnPlanOnly", pickerCopy.availableOnPlan],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    data-testid={`model-filter-${key}`}
                    aria-pressed={filters[key]}
                    onClick={() => update(key, !filters[key])}
                    className={`inline-flex min-h-11 shrink-0 items-center justify-center rounded-full border px-3 text-[11px] font-bold transition ${filters[key] ? "border-blue-500 bg-blue-500 text-white" : "border-zinc-200 text-zinc-500 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"}`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <select
                  value={filters.provider}
                  onChange={(event) => update("provider", event.target.value)}
                  aria-label={pickerCopy.providerAll}
                  className="h-11 w-full min-w-0 rounded-lg border border-zinc-200 bg-zinc-50 px-2 text-xs font-medium text-zinc-700 outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
                >
                  <option value="all">{pickerCopy.providerAll}</option>
                  {modelProviders.map((provider) => (
                    <option key={provider} value={provider}>
                      {provider}
                    </option>
                  ))}
                </select>
                <select
                  value={filters.usageBand}
                  onChange={(event) =>
                    update("usageBand", event.target.value as ModelPickerUsageBand)
                  }
                  aria-label={pickerCopy.usageAll}
                  className="h-11 w-full min-w-0 rounded-lg border border-zinc-200 bg-zinc-50 px-2 text-xs font-medium text-zinc-700 outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
                >
                  <option value="all">{pickerCopy.usageAll}</option>
                  <option value="light">{pickerCopy.light}</option>
                  <option value="medium">{pickerCopy.medium}</option>
                  <option value="heavy">{pickerCopy.heavy}</option>
                  <option value="intensive">{pickerCopy.intensive}</option>
                </select>
                <select
                  value={filters.sort}
                  onChange={(event) =>
                    update("sort", event.target.value as ModelCatalogueSort)
                  }
                  data-testid="model-sort-select"
                  aria-label={stepCopy.sortLabel}
                  className="h-11 w-full min-w-0 rounded-lg border border-zinc-200 bg-zinc-50 px-2 text-xs font-medium text-zinc-700 outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200 sm:col-span-2"
                >
                  <option value="recommended">{stepCopy.sortRecommended}</option>
                  <option value="credits">{stepCopy.sortCredits}</option>
                  <option value="name">{stepCopy.sortName}</option>
                </select>
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-zinc-200 pt-3 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={() => onFiltersChange(resetModelCatalogueFilters(filters))}
                  className="inline-flex min-h-11 items-center rounded-lg px-2 text-xs font-bold text-zinc-600 underline decoration-dotted underline-offset-2 dark:text-zinc-300"
                >
                  {stepCopy.resetAllFilters}
                </button>
                <button
                  type="button"
                  data-testid="model-filter-apply"
                  onClick={() => onFilterSheetOpenChange(false)}
                  className="inline-flex min-h-11 items-center rounded-xl bg-blue-600 px-4 text-xs font-bold text-white transition hover:bg-blue-500"
                >
                  {interpolate(stepCopy.resultCount, {
                    count: filteredModels.length,
                  })}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

