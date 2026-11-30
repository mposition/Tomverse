"use client";

import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type RefObject,
} from "react";
import {
  ArrowLeft,
  Boxes,
  Brain,
  Check,
  ChevronRight,
  Code2,
  Globe2,
  Image as ImageIcon,
  ImagePlus,
  LockKeyhole,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { CreditCostBadge } from "@/components/credits/CreditCostBadge";
import { UsageMeter } from "@/components/credits/UsageMeter";
import { ImageModelTabPanel } from "@/components/chat/ImageModelTabPanel";
import { ModelLogo } from "@/components/chat/ModelLogo";
import { AutoRoutingToggle } from "@/components/chat/AutoRoutingToggle";
import { ModelSelectionBadge } from "@/components/chat/ModelSelectionBadge";
import { useHasCoarsePointer } from "@/components/chat/useHasCoarsePointer";
import { useLanguage } from "@/components/LanguageProvider";
import {
  canUseModelWithPlan,
  type AiModel,
  type ModelTier,
} from "@/lib/models";
import {
  modelPickerCopy,
  modelPickerFeatureLabels,
  modelPickerStepCopy,
  modelPickerUseCaseLabels,
  type ModelPickerLanguage,
} from "@/lib/modelPickerPresentation";
import {
  getModelRecommendations,
  type ModelRecommendation,
} from "@/lib/modelRecommendations";
import { useWebSearchBackendReadiness } from "@/components/chat/WebSearchBackendReadinessProvider";
import { deriveModelSelectionLimit } from "@/lib/modelSelectionLimit";
import { autoRoutingCopy } from "@/lib/autoRoutingCopy";
import { englishCreditUnit, formatCountedUnit } from "@/lib/pricingFormat";
import {
  countActiveModelCatalogueFilters,
  EMPTY_MODEL_CATALOGUE_FILTERS,
  type ModelCatalogueFilters,
  type ModelCatalogueStatusRecord,
} from "@/lib/modelCatalogueFilters";

/**
 * The 30+ model rows and the advanced filter sheet are the expensive part of
 * this dialog, and a beginner who picks from the recommendations never sees
 * them. Loading the catalogue on demand keeps opening the picker cheap instead
 * of merely hiding the list with CSS.
 */
const ModelCatalogue = lazy(() => import("@/components/chat/ModelCatalogue").then(
  ({ ModelCatalogue }) => ({ default: ModelCatalogue }),
));

export type ModelPickerAnalyticsEvent =
  | "model_picker_all_opened"
  | "model_picker_search_used"
  | "model_picker_filter_opened"
  | "model_picker_filter_applied"
  | "model_picker_max_reached"
  | "recommended_model_accepted";

const interpolate = (template: string, values: Record<string, string | number>) =>
  Object.entries(values).reduce(
    (copy, [key, value]) => copy.replaceAll(`{${key}}`, String(value)),
    template
  );

const FEATURE_ICONS = {
  image: ImageIcon,
  reasoning: Brain,
  search: Globe2,
  code: Code2,
} as const;

export type ModelPickerPanelProps = {
  singleModelSelection?: boolean;
  /**
   * The list is a catalogue with no use-case recommendations of its own (the
   * coding catalogue in Code): the picker opens on the full list, and Back and
   * Escape leave the picker instead of stepping to a recommended screen.
   */
  catalogueOnly?: boolean;
  /** Models that do not spend the viewer's credits (a provider CLI on their own subscription): no usage meter and no credit estimate. */
  creditFreeModelIds?: readonly string[];
  models: readonly AiModel[];
  selectedModelIds: string[];
  maxSelectableModels: number;
  currentPlan: ModelTier | "Guest";
  isGuestMode: boolean;
  isMobileShell: boolean;
  /** Single-column sheet layout, matching the mobile portal breakpoint. */
  isCompactLayout: boolean;
  /**
   * UI-001. True while an on-screen keyboard has taken enough of the visible
   * viewport that the sheet's pinned chrome no longer fits above its own
   * footer. At 320x568 with a 216px keyboard there are 352 visible px and the
   * header, search, selected chips, catalogue entry and footer alone want ~390
   * of them, so *something* has to scroll. Rather than hide any of it, the
   * middle band -- chips, candidates, catalogue entry -- becomes one scroll
   * region while the header, the search box and the footer stay pinned.
   */
  isKeyboardCompact: boolean;
  modelStatuses: Record<string, ModelCatalogueStatusRecord>;
  hasImageAttachments: boolean;
  favoriteModelIds: string[];
  recentModelIds: string[];
  personalizedModelIds: string[];
  /** Selection minus models disabled for this conversation, for the footer estimate. */
  activeSelectedCount: number;
  selectedBaseCredits: number;
  searchInputRef: RefObject<HTMLInputElement | null>;
  /**
   * The picker shell owns the document-level Escape listener, so it asks the
   * panel first: filter sheet closes before the All-models step, which closes
   * before the dialog itself.
   */
  escapeHandlerRef: MutableRefObject<(() => boolean) | null>;
  onToggleModel: (modelId: string) => boolean;
  onRequestSwap: (model: AiModel, trigger: HTMLButtonElement) => void;
  onToggleFavorite: (modelId: string) => void;
  onRememberRecentModel: (modelId: string) => void;
  onBackToActions: () => void;
  onDone: () => void;
  onTrackEvent: (
    event: ModelPickerAnalyticsEvent,
    properties?: { model_id?: string; recommendation_rank?: number }
  ) => void;
  /**
   * Auto model selection (UI contract auto-model-selection.md §1).
   *
   * One boolean, already the conjunction of the feature flag, the
   * conversation's product and cohort eligibility. False means the control
   * does not exist -- not that it is disabled, greyed, or replaced by a
   * "coming soon". A switch that flips, saves and changes nothing cannot be
   * told apart from Auto agreeing with the user every time.
   *
   * Auto is a mode, so it sits *above* the list rather than in it. Putting it
   * in the catalogue beside real models would make it look like something
   * with a context window, a price and a provider, and the footer's credit
   * estimate would have nothing to show for it.
   */
  reasoningEffortSlot?: React.ReactNode;
  autoSelectionOffered?: boolean;
  selectionMode?: "manual" | "auto";
  selectionModePending?: boolean;
  onSelectionModeChange?: (next: boolean) => Promise<boolean>;
  comboFinderSlot?: React.ReactNode;
  /**
   * Image generation entry (policy v2 section 13). Absent when the feature flag
   * is off: there is no image tab at all. Present but with `imageGenerationLock`
   * set means the tab is visible and its rows route to sign-in or upgrade.
   */
  onSelectImageModel?: (modelId: string) => void;
  imageAutoEnabled?: boolean;
  onImageAutoChange?: (enabled: boolean) => void;
  onConfirmImageAuto?: () => void;
  /** Image models the composer answers with; shown as selected in the image tab. */
  selectedImageModelIds?: readonly string[];
  imageGenerationLock?: "sign_in" | "upgrade" | null;
  onLockedImageGenerationClick?: (lock: "sign_in" | "upgrade") => void;
};

export function ModelPickerPanel({
  singleModelSelection = false,
  catalogueOnly = false,
  creditFreeModelIds = [],
  models,
  selectedModelIds,
  maxSelectableModels,
  currentPlan,
  isGuestMode,
  isMobileShell,
  isCompactLayout,
  isKeyboardCompact,
  modelStatuses,
  hasImageAttachments,
  favoriteModelIds,
  recentModelIds,
  personalizedModelIds,
  activeSelectedCount,
  selectedBaseCredits,
  searchInputRef,
  escapeHandlerRef,
  onToggleModel,
  onRequestSwap,
  onToggleFavorite,
  onRememberRecentModel,
  onBackToActions,
  onDone,
  onTrackEvent,
  reasoningEffortSlot,
  autoSelectionOffered = false,
  selectionMode = "manual",
  selectionModePending = false,
  onSelectionModeChange,
  comboFinderSlot,
  onSelectImageModel,
  imageAutoEnabled = false,
  onImageAutoChange,
  onConfirmImageAuto,
  selectedImageModelIds,
  imageGenerationLock = null,
  onLockedImageGenerationClick,
}: ModelPickerPanelProps) {
  const { t, lang } = useLanguage();
  // Layout stays keyed on isMobileShell; touch hit area tracks the input device
  // so a coarse-pointer tablet at >=768px (which uses the desktop layout) still
  // gets 44px targets, while a mouse-only desktop keeps its compact density.
  const hasCoarsePointer = useHasCoarsePointer();
  const touchTarget = isMobileShell || hasCoarsePointer;
  const language = lang as ModelPickerLanguage;
  const pickerCopy = modelPickerCopy[language];
  const autoCopy = autoRoutingCopy[language];
  const isAutoMode = selectionMode === "auto";
  const stepCopy = modelPickerStepCopy[language];
  const useCaseLabels = modelPickerUseCaseLabels[language];
  const featureLabels = modelPickerFeatureLabels[language];

  const useIdSafe = useId();
  const [step, setStep] = useState<"recommended" | "all">(catalogueOnly ? "all" : "recommended");
  // Chat models and image *generation* models are two catalogues, not one list
  // with a filter: in the chat catalogue "image" already means image INPUT
  // (policy v2 section 13). The tab is the separation.
  const [tab, setTab] = useState<"chat" | "image">("chat");
  const [searchQuery, setSearchQuery] = useState("");
  const [filters, setFilters] = useState<ModelCatalogueFilters>(
    EMPTY_MODEL_CATALOGUE_FILTERS
  );
  const [isFilterSheetOpen, setIsFilterSheetOpen] = useState(false);
  const [catalogueToolbar, setCatalogueToolbar] = useState<HTMLDivElement | null>(null);
  const hasTrackedSearchRef = useRef(false);
  const openAllButtonRef = useRef<HTMLButtonElement | null>(null);
  const chatTabRef = useRef<HTMLButtonElement | null>(null);
  const imageTabRef = useRef<HTMLButtonElement | null>(null);

  const limitDescriptionId = `${useIdSafe}-model-limit`;
  const chatTabId = `${useIdSafe}-tab-chat`;
  const imageTabId = `${useIdSafe}-tab-image`;
  const tabPanelId = `${useIdSafe}-tabpanel`;
  const showImageTab = Boolean(onSelectImageModel) || Boolean(imageGenerationLock);
  const isImageTab = showImageTab && tab === "image";
  const trimmedQuery = searchQuery.trim();
  // Searching is a shortcut into the catalogue, not a third screen: results
  // always render in the full list so the same filters and rows apply, and
  // clearing the box drops the user back exactly where they were.
  const showCatalogue = !isImageTab && (step === "all" || trimmedQuery.length > 0);
  const selectionLimit = deriveModelSelectionLimit({
    selectedCount: selectedModelIds.length,
    maxCount: maxSelectableModels,
  });
  const isAtCapacity = !singleModelSelection && selectionLimit.limitReached;
  const activeFilterCount = countActiveModelCatalogueFilters(filters);

  // The recommendation rows carry the same search badge the catalogue does, so
  // they answer from the same map.
  const searchBackendReadiness = useWebSearchBackendReadiness();

  const statusesForRecommendations = useMemo(() => {
    const record: Record<string, "available" | "limited" | "unavailable"> = {};
    for (const [modelId, value] of Object.entries(modelStatuses)) {
      record[modelId] = value.status;
    }
    return record;
  }, [modelStatuses]);

  const recommendations = useMemo(
    () =>
      getModelRecommendations({
        searchBackendReadiness,
        models,
        plan: currentPlan,
        isGuestMode,
        modelStatuses: statusesForRecommendations,
        favoriteModelIds,
        personalizedModelIds,
        recentModelIds,
        selectedModelIds,
        language,
        requiresImageInput: hasImageAttachments,
      }),
    [
      currentPlan,
      favoriteModelIds,
      hasImageAttachments,
      isGuestMode,
      language,
      models,
      personalizedModelIds,
      recentModelIds,
      searchBackendReadiness,
      selectedModelIds,
      statusesForRecommendations,
    ]
  );

  const goBackToRecommended = useCallback(() => {
    setStep("recommended");
    setSearchQuery("");
    requestAnimationFrame(() => openAllButtonRef.current?.focus());
  }, []);

  useEffect(() => {
    escapeHandlerRef.current = () => {
      if (isFilterSheetOpen) {
        setIsFilterSheetOpen(false);
        return true;
      }
      if (showCatalogue && !catalogueOnly) {
        goBackToRecommended();
        return true;
      }
      // The image tab is a sub-view of the picker, so Escape steps back to the
      // chat tab before it closes the dialog -- the same level the back arrow
      // returns to.
      if (isImageTab) {
        setTab("chat");
        return true;
      }
      return false;
    };
    return () => {
      escapeHandlerRef.current = null;
    };
  }, [
    catalogueOnly,
    escapeHandlerRef,
    goBackToRecommended,
    isFilterSheetOpen,
    isImageTab,
    showCatalogue,
  ]);

  const openAllModels = () => {
    setStep("all");
    onTrackEvent("model_picker_all_opened");
  };

  // The advanced filters live inside the catalogue step, so this is the same
  // journey a user would take by hand (All models -> Filters) collapsed into
  // one tap. The collapsed-by-default structure is unchanged: nothing about
  // the filter sheet is expanded until this is pressed.
  const openAllModelsWithFilters = () => {
    setStep("all");
    onTrackEvent("model_picker_all_opened");
    setIsFilterSheetOpen(true);
    onTrackEvent("model_picker_filter_opened");
  };

  const handleSearchChange = (value: string) => {
    setSearchQuery(value);
    // Only that a search happened is recorded -- never the query itself.
    if (value.trim() && !hasTrackedSearchRef.current) {
      hasTrackedSearchRef.current = true;
      onTrackEvent("model_picker_search_used");
    }
    if (!value.trim()) hasTrackedSearchRef.current = false;
  };

  const handleFilterSheetOpenChange = (open: boolean) => {
    setIsFilterSheetOpen(open);
    if (open) onTrackEvent("model_picker_filter_opened");
  };

  const handleFiltersChange = (next: ModelCatalogueFilters) => {
    setFilters(next);
    if (countActiveModelCatalogueFilters(next) > 0) {
      onTrackEvent("model_picker_filter_applied");
    }
  };

  const selectModel = async (
    model: AiModel,
    trigger: HTMLButtonElement,
    rank?: number
  ) => {
    if (selectionModePending) return;
    const isSelected = selectedModelIds.includes(model.id);
    if (isAutoMode) {
      if (!canUseModelWithPlan(currentPlan, model)) {
        // Preserve the existing sign-in/upgrade affordance without claiming a
        // locked model replaced Auto. The owner reports that refusal.
        onToggleModel(model.id);
        return;
      }
      if (!onSelectionModeChange) return;
      let returnedToManual = false;
      try {
        returnedToManual = await onSelectionModeChange(false);
      } catch {
        // The owner reports the failure. Keep the picker on the last
        // server-confirmed mode and do not claim this model is selected.
        return;
      }
      if (!returnedToManual) return;
      // The stored manual choice is already this model. Leaving Auto is the
      // complete action; toggling it again would remove the model the person
      // just chose and could leave Send without an answer model.
      if (isSelected) return;
    }
    onRememberRecentModel(model.id);
    if (!singleModelSelection && !isSelected && isAtCapacity) {
      onTrackEvent("model_picker_max_reached", { model_id: model.id });
      onRequestSwap(model, trigger);
      return;
    }
    if (!isSelected && rank !== undefined) {
      onTrackEvent("recommended_model_accepted", {
        model_id: model.id,
        recommendation_rank: rank,
      });
    }
    onToggleModel(model.id);
  };

  const screenTitle = isImageTab
    ? t("chat.imageModelTabTitle")
    : trimmedQuery
      ? stepCopy.searchResultsTitle
      : showCatalogue
        ? stepCopy.allModelsTitle
        : stepCopy.recommendedTitle;

  // Automatic activation, roving tabindex: two tabs whose panels are cheap to
  // render, which is exactly the case the pattern is written for. Focus follows
  // the selection, otherwise the arrow key would leave the user on a control
  // that has just become tabIndex -1.
  const moveTab = (next: "chat" | "image") => {
    setTab(next);
    (next === "chat" ? chatTabRef : imageTabRef).current?.focus();
  };

  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      moveTab(tab === "chat" ? "image" : "chat");
      return;
    }
    if (event.key === "Home") {
      event.preventDefault();
      moveTab("chat");
      return;
    }
    if (event.key === "End") {
      event.preventDefault();
      moveTab("image");
    }
  };

  const tabClass = (category: "chat" | "image", active: boolean) =>
    `flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-bold transition ${touchTarget ? "min-h-11" : "min-h-9"} ${
      category === "image"
        ? active
          ? "bg-accent-image-700 text-white"
          : "bg-accent-image-100 text-accent-image-800 dark:bg-accent-image-950/60 dark:text-accent-image-200"
        : active
          ? "bg-blue-600 text-white"
          : "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
    }`;

  const openAllHint = `${interpolate(stepCopy.openAllModelsHint, {
    count: models.length,
  })}${
    activeFilterCount > 0
      ? ` · ${interpolate(stepCopy.activeFilters, { count: activeFilterCount })}`
      : ""
  }`;

  // One element, two densities: the compact sheet pins it above the footer as
  // a single 44px row (see below), the roomier layouts keep the two-line card
  // at the end of the recommendation list. Rendering it once -- never twice --
  // keeps `model-picker-open-all` unambiguous for anything selecting by id.
  const openAllEntry = isCompactLayout ? (
    <button
      ref={openAllButtonRef}
      type="button"
      data-testid="model-picker-open-all"
      onClick={openAllModels}
      // The hint is what the wider layout shows on a second line; keeping it
      // in the accessible name means the compact row loses no information for
      // a screen-reader user, only visual height.
      aria-label={`${stepCopy.openAllModels} · ${openAllHint}`}
      className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-xl border border-zinc-200 px-3 text-left transition hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
    >
      <Boxes className="h-4 w-4 shrink-0 text-accent-model-catalogue-500" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate text-[13px] font-bold text-zinc-900 dark:text-zinc-100">
        {stepCopy.openAllModels}
      </span>
      <span className="shrink-0 text-[11px] font-bold text-zinc-500">
        {models.length}
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-zinc-400" aria-hidden="true" />
    </button>
  ) : (
    <button
      ref={openAllButtonRef}
      type="button"
      data-testid="model-picker-open-all"
      onClick={openAllModels}
      className={`flex w-full items-center gap-3 rounded-xl border border-zinc-200 px-3 text-left transition hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800 ${touchTarget ? "min-h-14 py-2" : "py-2.5"}`}
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-model-catalogue-500/10 text-accent-model-catalogue-500">
        <Boxes className="h-5 w-5" aria-hidden="true" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
          {stepCopy.openAllModels}
        </span>
        <span className="text-xs text-zinc-500">{openAllHint}</span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-zinc-400" aria-hidden="true" />
    </button>
  );

  return (
    <div
      data-testid="model-picker-body"
      data-keyboard-compact={isKeyboardCompact ? "true" : undefined}
      className="flex min-h-0 flex-1 flex-col"
    >
      {/*
        One header for every layout. It used to be duplicated (a desktop-only
        row plus a mobile-only row), which left two "back" controls in the DOM
        with only one of them visible -- a trap for anything selecting by role
        or test id.
      */}
      <div className="mb-2 flex shrink-0 items-center gap-2 px-1 py-1">
        <button
          type="button"
          data-testid="model-picker-back"
          onClick={
            showCatalogue && !catalogueOnly
              ? goBackToRecommended
              : isImageTab
                ? () => moveTab("chat")
                : onBackToActions
          }
          className={`flex shrink-0 items-center justify-center rounded-lg text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-white ${touchTarget ? "h-11 w-11" : "h-9 w-9"}`}
          aria-label={
            showCatalogue && !catalogueOnly
              ? stepCopy.backToRecommended
              : isImageTab
                ? t("chat.modelPickerTabChat")
                : t("auth.cancel")
          }
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        </button>
        <div className="min-w-0 flex-1">
          <h2
            data-testid="model-picker-title"
            className="block truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100"
          >
            {screenTitle}
          </h2>
          {/*
            The primary, neutral limit status. Reaching the cap is said here
            once -- not here plus a warning block plus the footer.
          */}
          {/*
            Only the chat tab has a comparison selection: repeating "0/3
            models" over the image list would describe a limit that does not
            apply to it.
          */}
          {!isImageTab && (
            <span
              data-testid="model-picker-selection-count"
              className={isAutoMode ? "sr-only" : "block text-xs text-zinc-500"}
            >
              {isAutoMode ? (
                autoCopy.activeSummary
              ) : (
                <>
                  {selectedModelIds.length}/{maxSelectableModels}{" "}
                  {selectedModelIds.length === 1
                    ? t("chat.modelsSelectedOne")
                    : t("chat.modelsSelectedOther")}
                </>
              )}
            </span>
          )}
        </div>
        {/*
          The compact sheet used to carry its own header above this one, and the
          close control lived there. Removing that duplicated title row is what
          gives the catalogue back the height it needs at 320x568, so the close
          control moves here rather than disappearing -- the back arrow is not a
          substitute, because from the catalogue it returns to the
          recommendations instead of dismissing the sheet.
        */}
        <button
            type="button"
            data-testid="model-picker-close"
            onClick={onDone}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-zinc-600 transition hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700"
            aria-label={t("chat.close")}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
      </div>

      <div className="mb-1 flex shrink-0 flex-col gap-2 px-1 md:mb-2 md:flex-row md:items-center">
      {showImageTab && (
        <div
          role="tablist"
          aria-label={t("chat.modelPickerTabsLabel")}
          data-testid="model-picker-tabs"
          className="flex shrink-0 gap-1 rounded-xl border border-zinc-200 p-1 dark:border-zinc-700 dark:bg-zinc-950"
        >
          <button
            ref={chatTabRef}
            type="button"
            role="tab"
            id={chatTabId}
            aria-controls={tabPanelId}
            aria-selected={!isImageTab}
            tabIndex={isImageTab ? -1 : 0}
            data-testid="model-picker-tab-chat"
            onClick={() => setTab("chat")}
            onKeyDown={handleTabKeyDown}
            className={tabClass("chat", !isImageTab)}
          >
            <Boxes className="h-3.5 w-3.5" aria-hidden="true" />
            {t("chat.modelPickerTabChat")}
          </button>
          <button
            ref={imageTabRef}
            type="button"
            role="tab"
            id={imageTabId}
            aria-controls={tabPanelId}
            aria-selected={isImageTab}
            tabIndex={isImageTab ? 0 : -1}
            data-testid="model-picker-tab-image"
            data-locked={imageGenerationLock ? "true" : "false"}
            onClick={() => setTab("image")}
            onKeyDown={handleTabKeyDown}
            className={tabClass("image", isImageTab)}
          >
            <ImagePlus
              className="h-3.5 w-3.5"
              aria-hidden="true"
            />
            {t("chat.modelPickerTabImage")}
          </button>
        </div>
      )}

      {!isImageTab && (
      <div className="min-w-0 flex-1">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"
            aria-hidden="true"
          />
          <input
            ref={searchInputRef}
            data-testid="model-search-input"
            value={searchQuery}
            onChange={(event) => handleSearchChange(event.target.value)}
            placeholder={pickerCopy.searchPlaceholder}
            aria-label={pickerCopy.searchPlaceholder}
            className={`w-full rounded-lg border border-zinc-200 bg-zinc-50 pl-9 text-xs text-zinc-800 outline-none transition placeholder:text-zinc-400 focus:border-blue-400 focus:ring-2 focus:ring-blue-500/20 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:focus:border-blue-500 ${trimmedQuery ? "pr-12" : "pr-3"} ${touchTarget ? "h-11" : "h-9"}`}
          />
          {trimmedQuery && (
            <button
              type="button"
              data-testid="model-search-clear"
              onClick={() => {
                handleSearchChange("");
                searchInputRef.current?.focus();
              }}
              aria-label={stepCopy.clearSearch}
              className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-zinc-400 transition hover:text-zinc-700 dark:hover:text-zinc-200"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
      )}
      {showCatalogue && !isCompactLayout && <div className="min-w-0 shrink-0" ref={setCatalogueToolbar} />}
      </div>

      {/*
        UI-001. Everything between the search box and the footer becomes one
        scroll region while the keyboard is up.
        
        At 320x568 with a 216px keyboard there are 352 visible px, and the
        sheet's pinned rows -- header, search, the selected chips, the
        catalogue entry point and the footer -- want ~390 of them on their own.
        Something has to give, and the only acceptable answer is "scroll", not
        "hide": the chips, the catalogue entry and the candidates all stay
        reachable, while the search box the user is typing into and the footer
        that ends the task stay put.

        `display: contents` is what keeps the normal-height layout byte-for-byte
        identical -- the wrapper vanishes from the flex formatting context, so
        the candidate list is still the panel's own `flex-1` child.
      */}
      <div
        data-testid="model-picker-keyboard-scroll"
        {...(showImageTab
          ? {
              role: "tabpanel" as const,
              id: tabPanelId,
              "aria-labelledby": isImageTab ? imageTabId : chatTabId,
            }
          : {})}
        className={
          isKeyboardCompact
            ? "min-h-0 flex-1 touch-pan-y overflow-x-hidden overflow-y-auto overscroll-y-contain [scroll-padding-block:0.5rem]"
            : "contents"
        }
      >
      {isImageTab ? (
        <>
        {onImageAutoChange && !imageGenerationLock && (
          <div className="mb-2 shrink-0 rounded-xl border border-zinc-200 bg-zinc-50 px-2 dark:border-zinc-700 dark:bg-zinc-900">
            <AutoRoutingToggle offered enabled={imageAutoEnabled} language={language}
              description={t("chat.imagePickerAutoDescription")} testId="image-auto-routing-toggle"
              onChange={onImageAutoChange} />
          </div>
        )}
        <ImageModelTabPanel
          lock={imageGenerationLock}
          onSelectModel={(modelId) => onSelectImageModel?.(modelId)}
          selectedModelIds={imageAutoEnabled ? [] : selectedImageModelIds}
          onLockedClick={(lock) => onLockedImageGenerationClick?.(lock)}
          touchTarget={touchTarget}
          isKeyboardCompact={isKeyboardCompact}
        />
        </>
      ) : (
      <>
      {((autoSelectionOffered && onSelectionModeChange) || (!isAutoMode && selectedModelIds.length > 0) || reasoningEffortSlot) && (
        <div className="mb-1 flex shrink-0 flex-wrap items-center gap-x-2 rounded-xl md:mb-2 border border-zinc-200 bg-zinc-50 px-2 py-1 dark:border-zinc-700 dark:bg-zinc-900">
          {autoSelectionOffered && onSelectionModeChange && (
            <AutoRoutingToggle offered enabled={isAutoMode} pending={selectionModePending} language={language}
              description={catalogueOnly ? t("chat.codePickerAutoDescription") : undefined}
              onChange={(next) => { void onSelectionModeChange(next); }} />
          )}
          {!isAutoMode && selectedModelIds.length > 0 && (
            <>
              <span className="shrink-0 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                {pickerCopy.selectedModelsLabel}
              </span>
              <div
                data-testid="model-picker-selected-list"
                className={
                  isCompactLayout
                    ? "flex min-w-0 flex-1 gap-2 overflow-x-auto overscroll-x-contain"
                    : "flex min-w-0 flex-1 flex-wrap gap-1.5"
                }
              >
                {selectedModelIds.map((modelId) => {
                  const model = models.find((item) => item.id === modelId);
                  return (
                    <span
                      key={modelId}
                      data-testid="selected-model-chip"
                      className={`inline-flex max-w-full items-center gap-1 rounded-full border bg-zinc-100 pl-2 pr-1 text-[11px] font-bold text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 border-blue-300 dark:border-blue-800 ${
                        isCompactLayout ? "h-11 shrink-0" : "py-1"
                      }`}
                    >
                      <Check className="h-3 w-3 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                      <ModelLogo model={model} size="xs" />
                      <span className="max-w-[120px] truncate">{model?.name || modelId}</span>
                      {!singleModelSelection && <button
                        type="button"
                        aria-label={t("chat.removeModelFromComparison")}
                        onClick={(event) => {
                          if (model) void selectModel(model, event.currentTarget);
                        }}
                        disabled={selectionModePending}
                        className={
                          isCompactLayout
                            ? "flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-zinc-500 transition hover:bg-zinc-300/60 dark:text-zinc-400 dark:hover:bg-zinc-700"
                            : `relative flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-zinc-500 transition before:absolute before:content-[''] hover:bg-zinc-300/60 dark:text-zinc-400 dark:hover:bg-zinc-700 ${touchTarget ? "before:-inset-3.5" : "before:-inset-2"}`
                        }
                      >
                        <X className="h-3 w-3" />
                      </button>}
                    </span>
                  );
                })}
              </div>
            </>
          )}
          {reasoningEffortSlot && <div className="ml-auto shrink-0">{reasoningEffortSlot}</div>}
        </div>
      )}

      {/*
        Hitting the comparison cap is a normal constraint, not an error. It used
        to be a full-width amber warning that pushed the actual model catalogue
        off a 320px screen while repeating what the header already said. The
        header's "3/3" is now the primary status; the explanation stays
        reachable -- announced once on reaching the cap, and referenced by every
        model whose activation would require a swap -- without costing a row.
      */}
      {singleModelSelection && (isAutoMode ? (
        <p className="mb-1 px-1 text-xs text-zinc-600 dark:text-zinc-300 md:text-right">{t("chat.modelPickerDirectSelection")}</p>
      ) : !catalogueOnly && <p className="sr-only">{t("chat.singleModelRequired")}</p>)}
      {!singleModelSelection && selectionLimit.limitReached && (
        <p
          id={limitDescriptionId}
          data-testid="model-picker-max-reached"
          role="status"
          className="sr-only"
        >
          {interpolate(stepCopy.maxReached, { max: maxSelectableModels })}
        </p>
      )}

      {showCatalogue ? (
        <Suspense fallback={
        <div data-testid="model-catalogue-loading" className="flex min-h-32 flex-1 items-center justify-center px-4 py-8 text-xs text-zinc-400">
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-current border-t-transparent" />
        </div>
      }>
        <ModelCatalogue
          models={models}
          lang={language}
          t={t}
          searchQuery={searchQuery}
          filters={filters}
          onFiltersChange={handleFiltersChange}
          isFilterSheetOpen={isFilterSheetOpen}
          onFilterSheetOpenChange={handleFilterSheetOpenChange}
          selectedModelIds={isAutoMode ? [] : selectedModelIds}
          singleModelSelection={singleModelSelection}
          currentPlan={currentPlan}
          isGuestMode={isGuestMode}
          isMobileShell={isMobileShell}
          isKeyboardCompact={isKeyboardCompact}
          hideTaskFilter={catalogueOnly}
          toolbarTarget={catalogueToolbar}
          creditFreeModelIds={creditFreeModelIds}
          modelStatuses={modelStatuses}
          hasImageAttachments={hasImageAttachments}
          favoriteModelIds={favoriteModelIds}
          recentModelIds={recentModelIds}
          isAtCapacity={isAtCapacity}
          limitDescriptionId={limitDescriptionId}
          selectionLocked={selectionModePending}
          onToggleFavorite={onToggleFavorite}
          onSelectModel={(model, trigger) => {
            void selectModel(model, trigger);
          }}
        />
        </Suspense>
      ) : (
        <div
          data-testid="model-picker-scroll-region"
          className={
            isKeyboardCompact
              ? // The panel above is the scroller in this mode; this region
                // just lays out, so the sheet never nests two scrollbars.
                "min-h-0 shrink-0 space-y-2 overflow-x-hidden px-1 pb-4 pr-2"
              : "h-0 min-h-0 flex-1 touch-pan-y space-y-2 overflow-x-hidden overflow-y-scroll overscroll-y-contain px-1 pb-4 pr-2 [scrollbar-gutter:stable] [-webkit-overflow-scrolling:touch]"
          }
        >
          <p className="px-1 text-[11px] leading-4 text-zinc-500 dark:text-zinc-400">
            {stepCopy.recommendedSubtitle}
          </p>

          {recommendations.length === 0 ? (
            <p
              data-testid="model-recommendations-empty"
              className="rounded-xl border border-dashed border-zinc-200 px-4 py-8 text-center text-xs text-zinc-500 dark:border-zinc-700 dark:text-zinc-400"
            >
              {stepCopy.recommendedEmpty}
            </p>
          ) : (
            <section
              data-testid="model-recommendations"
              aria-label={stepCopy.recommendedTitle}
              className={`grid gap-2 ${isCompactLayout ? "grid-cols-1" : "grid-cols-1 md:grid-cols-2"}`}
            >
              {recommendations.map((recommendation, index) => (
                <RecommendationCard
                  key={recommendation.modelId}
                  recommendation={recommendation}
                  isVisuallySelected={!isAutoMode && recommendation.isSelected}
                  disabled={selectionModePending}
                  rank={index + 1}
                  model={models.find((item) => item.id === recommendation.modelId)}
                  reasonLabel={useCaseLabels[recommendation.source]}
                  featureLabels={featureLabels}
                  lockLabel={
                    recommendation.lock === "sign_in"
                      ? stepCopy.signInToUse
                      : recommendation.lock === "upgrade"
                        ? stepCopy.upgradeToUse
                        : null
                  }
                  limitedLabel={t("modelStatusReasons.limited")}
                  limitDescriptionId={
                    isAtCapacity && !recommendation.isSelected
                      ? limitDescriptionId
                      : undefined
                  }
                  onSelect={(model, trigger) =>
                    void selectModel(model, trigger, index + 1)
                  }
                />
              ))}
            </section>
          )}

          {isCompactLayout ? null : openAllEntry}

          {!singleModelSelection && comboFinderSlot}
        </div>
      )}

      {/*
        On the compact sheet these two entry points used to sit at the bottom
        of the scrolling recommendation list: at 390x844 "All models" started
        182px below the fold, so a phone user had to scroll past every
        recommendation to discover that the other 30+ models -- and the
        advanced filters behind them -- existed at all. Pinned here they cost
        one recommendation card of list height and are on the first screen,
        while the reading order stays recommendations-first and the Done
        control below stays exactly where it was.
      */}
      {isCompactLayout && !showCatalogue && (
        <div className="mt-2 flex shrink-0 items-center gap-2 px-1">
          {openAllEntry}
          <button
            type="button"
            data-testid="model-picker-open-filters"
            onClick={openAllModelsWithFilters}
            className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-xl border border-zinc-200 px-3 text-[11px] font-bold text-zinc-600 transition hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            {activeFilterCount > 0
              ? interpolate(stepCopy.activeFilters, { count: activeFilterCount })
              : stepCopy.openFilters}
          </button>
        </div>
      )}
      </>
      )}
      </div>

      <div
        data-testid="model-selection-summary"
        className="mt-2 flex shrink-0 items-center gap-2 border-t border-zinc-200 px-1 pt-2 dark:border-zinc-700"
      >
        {isImageTab ? (
          // The chat comparison estimate is not the image price: quoting it
          // here would put a number next to a list it does not describe.
          <p className="min-w-0 flex-1 text-[11px] font-bold text-zinc-600 dark:text-zinc-300">
            {imageAutoEnabled ? t("chat.imagePickerAutoDescription") : t("chat.imageModelTabFooterHint")}
          </p>
        ) : (
        <p className="min-w-0 flex-1 text-[11px] font-bold text-zinc-600 dark:text-zinc-300">
          {isAutoMode ? (
            <>
              <span data-testid="model-picker-auto-summary">{autoCopy.activeSummary}</span>
              <span className="mt-0.5 block font-medium text-zinc-500 dark:text-zinc-400">
                {autoCopy.variableCreditNotice}
              </span>
            </>
          ) : (
            <>
              {activeSelectedCount}{" "}
              {activeSelectedCount === 1
                ? t("chat.modelsSelectedOne")
                : t("chat.modelsSelectedOther")}{" "}
              {!(selectedModelIds.length > 0 && selectedModelIds.every((id) => creditFreeModelIds.includes(id))) && (
                <>
                  · {pickerCopy.baseEstimate}{" "}
                  <CreditCostBadge
                    credits={selectedBaseCredits}
                    size="xs"
                    label={
                      language === "ko"
                        ? `기본 예상 ${selectedBaseCredits}크레딧`
                        : `Base estimate ${formatCountedUnit(selectedBaseCredits, englishCreditUnit, "en")}`
                    }
                  />
                </>
              )}
            </>
          )}
        </p>
        )}
        <button
          type="button"
          data-testid="model-picker-done"
          onClick={isImageTab && imageAutoEnabled && onConfirmImageAuto ? onConfirmImageAuto : onDone}
          className={`flex shrink-0 items-center justify-center rounded-xl bg-blue-600 px-3 text-xs font-bold text-white transition hover:bg-blue-500 ${touchTarget ? "h-11" : "py-2"}`}
        >
          {pickerCopy.done}
        </button>
      </div>
    </div>
  );
}

function RecommendationCard({
  recommendation,
  isVisuallySelected,
  disabled,
  rank,
  model,
  reasonLabel,
  featureLabels,
  lockLabel,
  limitedLabel,
  limitDescriptionId,
  onSelect,
}: {
  recommendation: ModelRecommendation;
  isVisuallySelected: boolean;
  disabled?: boolean;
  rank: number;
  model: AiModel | undefined;
  reasonLabel: string;
  featureLabels: Record<"image" | "reasoning" | "search" | "code", string>;
  lockLabel: string | null;
  limitedLabel: string;
  limitDescriptionId?: string;
  onSelect: (model: AiModel, trigger: HTMLButtonElement) => void;
}) {
  if (!model) return null;

  return (
    <button
      type="button"
      data-testid="recommended-model-option"
      data-model-id={model.id}
      data-model-plan-locked={recommendation.lock !== "none"}
      data-recommendation-rank={rank}
      data-recommendation-source={recommendation.source}
      aria-pressed={isVisuallySelected}
      aria-describedby={limitDescriptionId}
      disabled={disabled}
      onClick={(event) => onSelect(model, event.currentTarget)}
      className={`flex min-h-16 w-full items-start gap-2 rounded-xl border px-3 py-2.5 text-left transition disabled:cursor-wait disabled:opacity-60 ${
        isVisuallySelected
          ? "border-blue-300 bg-blue-50/70 dark:border-blue-900/60 dark:bg-blue-950/20"
          : "border-zinc-200 bg-white hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-zinc-800"
      }`}
    >
      <ModelLogo model={model} size="md" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-bold text-zinc-900 dark:text-zinc-100">
          {model.name}
        </span>
        <span className="mt-0.5 block text-[11px] leading-4 text-zinc-600 dark:text-zinc-300">
          {reasonLabel}
        </span>
        <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
          {recommendation.features.map((feature) => {
            const Icon = FEATURE_ICONS[feature];
            return (
              <span
                key={feature}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-zinc-500 dark:text-zinc-400"
              >
                <Icon className="h-3 w-3" aria-hidden="true" />
                {featureLabels[feature]}
              </span>
            );
          })}
          {recommendation.status === "limited" && (
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-600 dark:text-amber-400">
              <span
                className="h-1.5 w-1.5 rounded-full bg-amber-500"
                aria-hidden="true"
              />
              {limitedLabel}
            </span>
          )}
        </span>
        {lockLabel && (
          <span className="mt-1 flex items-center gap-1 text-[11px] font-bold text-blue-600 dark:text-blue-300">
            <LockKeyhole className="h-3 w-3" aria-hidden="true" />
            {lockLabel}
          </span>
        )}
      </span>
      <span className="flex shrink-0 flex-col items-end gap-2">
        <UsageMeter credits={recommendation.credits} kind="chat" testId="recommended-model-credit-badge" />
        <ModelSelectionBadge
          isSelected={isVisuallySelected}
          isLocked={recommendation.lock !== "none"}
        />
      </span>
    </button>
  );
}
