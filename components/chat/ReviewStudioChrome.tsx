"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import Image from "next/image";
import { useSession } from "next-auth/react";
import { useUserUsage } from "./useUserUsage";
import { usagePercent } from "./UsagePercentGauge";
import { chatProductUiCopy, localizedProductHref, type ChatWorkspaceProduct } from "@/lib/chatProductUiCopy";
import { ArrowRight, BarChart3, Check, ChevronDown, ImagePlus, Moon, Puzzle, X } from "lucide-react";
import { mcpConnectorCopy } from "@/lib/mcpConnectorCopy";
import { StudioNavigationLink } from "@/components/studio/StudioNavigationLink";
import { helpCentreHref } from "@/lib/localizedHelpHref";
import { useLanguage } from "@/components/LanguageProvider";
import { useModelCatalog } from "@/components/ModelCatalogProvider";
import { ModelLogo } from "@/components/chat/ModelLogo";
import type { ReviewWorkspaceControls, WorkspaceAppearanceControls } from "./useReviewWorkspace";
import { reviewUsageExplanation, reviewWorkspaceCopy } from "@/lib/reviewWorkspaceCopy";
import { storeAndApplyThemePreference } from "@/lib/theme";
import { openAccountSettings } from "@/lib/accountSettingsEvents";
import { parseSettingsDeepLink } from "@/lib/settingsNavigation";
import { openChatModelPicker } from "@/lib/chatModelPickerEvents";
import { useKeyboardInset } from "./useVisualViewport";
import { WorkspaceAccountPanel } from "./WorkspaceAccountPanel";
import { reviewProviderPreferencesCopy } from "@/lib/reviewProviderPreferencesCopy";
import type { VisibleStarterCard } from "@/lib/chatStarterAvailability";
import { reviewProviderName } from "@/lib/reviewProviderName";
import { displayConversationTitle } from "@/lib/conversationTitleText";

export { reviewProviderName };
function Icon({ file }: { file: string }) {
  // The approved Figma assets are local, including their intrinsic dimensions.
  return <Image loading="eager" unoptimized width={22} height={22} src={`/review-studio/${file}.svg`} alt="" aria-hidden="true" />;
}

export function ReviewModeSwitcher({ review, locked = false, composer = false, compact = false }: {
  review: ReviewWorkspaceControls; locked?: boolean; composer?: boolean; compact?: boolean;
}) {
  const { lang } = useLanguage();
  const c = reviewWorkspaceCopy[lang];
  const unavailableId = useId();
  if (compact) return <><select data-testid="composer-review-mode" aria-label={c.mode} aria-describedby={!review.easyAvailable ? unavailableId : undefined} value={review.mode} disabled={locked || review.pending || review.ready === false} onChange={event => review.setMode(event.target.value === "easy" ? "easy" : "professional")} className="h-11 w-32 min-w-0 max-w-full cursor-pointer rounded-lg border-0 bg-zinc-100 px-2 text-xs font-medium text-zinc-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-zinc-800 dark:text-zinc-100 md:[@media(pointer:fine)]:h-8"><option value="easy" disabled={!review.easyAvailable}>{c.easy}</option><option value="professional">{c.professional}</option></select>{!review.easyAvailable && <span id={unavailableId} className="sr-only">{c.unavailable}</span>}</>;
  return <div className={`review-mode${composer ? " review-composer-mode" : ""}`} data-testid={composer ? "composer-review-mode" : undefined} role="group" aria-label={c.mode}>
    {(["easy", "professional"] as const).map(mode => <button key={mode} type="button" aria-pressed={review.mode === mode} disabled={locked || review.pending || review.ready === false || (mode === "easy" && !review.easyAvailable)} title={mode === "easy" && !review.easyAvailable ? c.unavailable : undefined} onClick={() => review.setMode(mode)}>{c[mode]}</button>)}
  </div>;
}

// The breadcrumb after the product name. It used to read "New chat" / "New task" whatever was
// open, so two conversations looked identical. An open conversation shows its own title, on
// one line with the full text on hover; only an untitled (new) conversation keeps the label.
function CommandBarConversationTitle({ title, fallback }: { title?: string | null; fallback: string }) {
  const name = title?.trim();
  return <span className="review-conversation-title" data-testid="command-bar-conversation-title" data-has-title={name ? "true" : "false"} title={name || undefined}>
    <span aria-hidden="true">/ </span>{name ? <span className="review-conversation-name">{displayConversationTitle(name)}</span> : fallback}
  </span>;
}

export function WorkspaceTitle({ name, caption, description, title, fallback, href }: {
  name: string; caption?: string; description?: string; title?: string | null; fallback?: string;
  href?: { pathname: string; query: { lang: string } };
}) {
  return <div className="review-brand">
    <Image loading="eager" unoptimized src="/tomverse-logo.png" width={34} height={34} alt="" aria-hidden="true" />
    <strong title={description}>
      {href ? <Link href={href}>{name}</Link> : name}
      {caption && <small className="review-product-caption" aria-hidden="true">{caption}</small>}
    </strong>
    {(title || fallback) && <CommandBarConversationTitle title={title} fallback={fallback ?? ""} />}
  </div>;
}

export function WorkspaceThemeButton() {
  const { lang } = useLanguage();
  return <button type="button" className="review-icon-button" aria-label={reviewWorkspaceCopy[lang].color} onClick={() => {
    const root = document.documentElement;
    const dark = root.classList.contains("dark") || (!root.classList.contains("light") && matchMedia("(prefers-color-scheme: dark)").matches);
    storeAndApplyThemePreference(dark ? "light" : "dark");
  }}><Moon size={17} aria-hidden="true" /></button>;
}

export function ReviewCommandBar({ review, locked = false, view, setView, showModeSwitcher = true, conversationTitle }: {
  review: ReviewWorkspaceControls; locked?: boolean; view?: "write" | "results"; setView?: (view: "write" | "results") => void; showModeSwitcher?: boolean; conversationTitle?: string | null;
}) {
  const { lang } = useLanguage();
  const c = reviewWorkspaceCopy[lang];
  return <header className="review-command-bar" data-testid="review-command-bar">
    <WorkspaceTitle name="Review" caption={chatProductUiCopy[lang].review.shortDescription} description={chatProductUiCopy[lang].review.description} title={conversationTitle} fallback={c.newTask} />
    {showModeSwitcher && <ReviewModeSwitcher review={review} locked={locked} />}
    {setView && <div className="review-view-switch" role="group" aria-label={c.results}>
      <button type="button" aria-pressed={view === "write"} onClick={() => setView("write")}>{c.write}</button>
      <button type="button" aria-pressed={view === "results"} onClick={() => setView("results")}>{c.results}</button>
    </div>}
    <WorkspaceAppearanceActions workspace={review} disabled={locked || review.pending} testId="review-appearance" />
  </header>;
}

export function WorkspaceUsageButton() {
  const { lang, t } = useLanguage();
  const c = reviewWorkspaceCopy[lang];
  const { data: session } = useSession();
  const usage = useUserUsage(Boolean(session?.user));
  const percent = usage ? usagePercent(usage.usage.creditsMonth, usage.limits.creditsMonth) : null;
  const usageDescriptionId = useId();
  const usageDescription = usage && percent !== null
    ? reviewUsageExplanation[lang]
      .replace("{used}", usage.usage.creditsMonth.toLocaleString(lang))
      .replace("{limit}", usage.limits.creditsMonth.toLocaleString(lang))
    : c.settings;
  const usageLabel = `${t("sidebar.currentUsage")} ${percent === null ? "—" : `${percent}%`}`;
  return <>
    <span id={usageDescriptionId} className="sr-only">{usageDescription}</span>
    <button type="button" className="review-credit-button" data-testid="workspace-usage" onClick={() => openAccountSettings("plan")} aria-label={`${usageLabel} · ${c.settings}`} aria-describedby={usageDescriptionId} title={usageDescription}><BarChart3 size={17} aria-hidden="true" /><span>{usageLabel}</span></button>
  </>;
}

function WorkspaceAppearanceActions({ workspace, disabled, testId }: { workspace: WorkspaceAppearanceControls; disabled: boolean; testId: string }) {
  const { lang } = useLanguage();
  const c = reviewWorkspaceCopy[lang];
  return <>
    <WorkspaceUsageButton />
    <WorkspaceThemeButton />
    <select disabled={disabled} data-testid={testId} aria-label={c.appearance} value={workspace.appearance} onChange={event => workspace.setAppearance(event.target.value === "classic" ? "classic" : "studio")}><option value="studio">Studio</option><option value="classic">Classic</option></select>
  </>;
}

export function ChatCommandBar({ workspace, locked = false, conversationTitle }: { workspace: WorkspaceAppearanceControls; locked?: boolean; conversationTitle?: string | null }) {
  const { lang, t } = useLanguage();
  return <header className="review-command-bar chat-command-bar" data-testid="chat-command-bar">
    <WorkspaceTitle name="Chat" caption={chatProductUiCopy[lang].chat.shortDescription} description={chatProductUiCopy[lang].chat.description} title={conversationTitle} fallback={t("sidebar.newChat")} />
    <span className="chat-studio-description" title={chatProductUiCopy[lang].chat.description}>{chatProductUiCopy[lang].chat.description}</span>
    <WorkspaceAppearanceActions workspace={workspace} disabled={locked} testId="chat-appearance" />
  </header>;
}

// The history drawer's sidebar opens a conversation from a row (role="button"), a message
// search hit, or the new-conversation launcher (its main button and menu items; the caret
// that only opens the menu keeps the drawer open). Keyboard: only the row, since Enter on a
// real button also fires a click.
const DRAWER_CLOSING_ACTIONS = [
  "[data-testid='message-search-result']",
  "[data-testid='sidebar-new-chat']",
  "[data-testid='new-conversation-menu-chat']",
  "[data-testid='new-conversation-menu-image']",
].join(", ");
function opensConversation(target: EventTarget, keyboard = false) {
  if (!(target instanceof Element)) return false;
  const action = target.closest("button, a, input, [role='button'], [role='menuitem']");
  if (!action || (keyboard && action !== target)) return false;
  const row = "[data-testid='sidebar-conversation-item']";
  return action.matches(keyboard ? row : `${row}, ${DRAWER_CLOSING_ACTIONS}`);
}

/**
 * `sidebar` is the drawer content of a workspace that has its own conversation
 * list (Chat, Review). Without it the drawer shows the shared account panel, so
 * it is never empty and the Settings buttons always reach the settings modal.
 */
export function ReviewNavigation({ sidebar, onNewChat, onChat, onReview, product = "review", locked = false }: { sidebar?: ReactNode; onNewChat: () => void; onChat?: () => boolean; onReview?: () => boolean; product?: ChatWorkspaceProduct | "plugins" | "studio"; locked?: boolean }) {
  const { lang } = useLanguage(); const c = reviewWorkspaceCopy[lang];
  const productLabel = (key: ChatWorkspaceProduct) => {
    const item = chatProductUiCopy[lang][key];
    // A caption that repeats the label (Korean Chat: 채팅 / 채팅) says nothing.
    const caption = item.shortDescription && item.shortDescription !== item.shortLabel ? item.shortDescription : null;
    return <span className={caption ? "review-product-label" : undefined}>{item.shortLabel}{caption && <small className="review-product-caption" aria-hidden="true">{caption}</small>}</span>;
  };
  const [open, setOpen] = useState(false);
  const keyboardInset = useKeyboardInset();
  const trigger = useRef<HTMLButtonElement>(null);
  const drawer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!parseSettingsDeepLink(window.location.search)) return;
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) setOpen(true); });
    return () => { cancelled = true; };
  }, []);
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); setOpen(false); }
      if (event.key === "Tab") {
        const items = Array.from(drawer.current?.querySelectorAll<HTMLElement>('button:not([disabled]),a[href],input,select,[tabindex="0"]') ?? []).filter(node => node.getClientRects().length > 0);
        const first = items[0], last = items.at(-1);
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };
    drawer.current?.querySelector<HTMLElement>("button")?.focus();
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("keydown", close); previous?.focus({ preventScroll: true }); };
  }, [open]);
  const settings = (tab: "account" | "preferences") => { setOpen(true); openAccountSettings(tab); };
  return <>
    <nav className="review-navigation" aria-label="Tomverse">
      <Image loading="eager" unoptimized className="review-nav-logo" src="/tomverse-logo.png" alt="Tomverse" width={44} height={44} />
      <button type="button" className="review-new-task" disabled={locked} onClick={onNewChat}><Icon file="5d798" /><span>{c.newTask}</span></button>
      {product === "review" ? <button type="button" aria-current="page" title={chatProductUiCopy[lang].review.description} onClick={() => setOpen(false)}><Icon file="96fdd" />{productLabel("review")}</button>
        : <Link className="review-navigation-chat" title={chatProductUiCopy[lang].review.description} aria-disabled={locked} href={localizedProductHref("review", lang)} onClick={event => { if (locked || (onReview && !onReview())) event.preventDefault(); }}><Icon file="96fdd" />{productLabel("review")}</Link>}
      {product === "chat" ? <button type="button" aria-current="page" title={chatProductUiCopy[lang].chat.description} onClick={() => setOpen(false)}><Icon file="63e9a" />{productLabel("chat")}</button>
        : <Link className="review-navigation-chat" title={chatProductUiCopy[lang].chat.description} aria-disabled={locked} href={localizedProductHref("chat", lang)} onClick={event => { if (locked || (onChat && !onChat())) event.preventDefault(); }}><Icon file="63e9a" />{productLabel("chat")}</Link>}
      <button className="review-navigation-history" ref={trigger} type="button" onClick={() => setOpen(true)} aria-expanded={open}><Icon file="c8527" /><span>{c.history}</span></button>
      <Link href={`/plugins?lang=${lang}`} className="review-navigation-plugins" data-testid="navigation-plugins" aria-current={product === "plugins" ? "page" : undefined} aria-disabled={locked || undefined} onClick={event => { if (locked) event.preventDefault(); }}><Puzzle size={22} aria-hidden="true" /><span>{mcpConnectorCopy[lang].title}</span></Link>
      <StudioNavigationLink active={product === "studio"} locked={locked} />
      <div className="review-nav-spacer" />
      <Link href={helpCentreHref(lang)} data-testid="navigation-help"><Icon file="2b087" /><span>{c.help}</span></Link>
      <button type="button" onClick={() => settings("preferences")}><Icon file="f3fe6" /><span>{c.settings}</span></button>
      <button type="button" className="review-avatar" onClick={() => settings("account")} aria-label={c.settings}>T</button>
    </nav>
    {open && <div className="review-drawer-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setOpen(false); }}>
      {/* Opening a conversation closes the drawer, as the mobile drawer does, so the loaded
          conversation is visible. Row actions (the "..." menu) are their own buttons and keep it open. */}
      <div ref={drawer} className="review-history-drawer" style={{ bottom: 16 + keyboardInset }} role="dialog" aria-modal="true" aria-label={c.history}
        onClick={event => { if (opensConversation(event.target)) setOpen(false); }}
        onKeyDown={event => { if ((event.key === "Enter" || event.key === " ") && opensConversation(event.target, true)) setOpen(false); }}>
        <button type="button" className="review-drawer-close" aria-label={c.close} onClick={() => setOpen(false)}><X size={20} /></button>
        {sidebar ?? <WorkspaceAccountPanel currentProduct={product === "plugins" ? "chat" : product} />}
      </div>
    </div>}
  </>;
}

export function ReviewParticipants({ review, selectedModels, canSelectModel, initialExpanded = false, effortSuffix = "" }: { effortSuffix?: string; initialExpanded?: boolean; review: ReviewWorkspaceControls; selectedModels: string[]; canSelectModel?: (id: string) => boolean }) {
  const { lang } = useLanguage(); const c = reviewWorkspaceCopy[lang];
  const { models } = useModelCatalog();
  const [expanded, setExpanded] = useState(initialExpanded);
  const options = [...new Set(models.filter(model => model.enabled && !model.catalogDeleted && model.publiclyListed !== false && (!canSelectModel || canSelectModel(model.id))).map(model => model.provider))];
  const providers = review.providersConfigured || review.providers.length ? review.providers : [...new Set(selectedModels.map(id => models.find(m => m.id === id)?.provider).filter((p): p is NonNullable<typeof p> => Boolean(p)))];
  const imageModels = review.mode === "professional" ? review.imageModels ?? [] : [];
  if (imageModels.length > 0) return <div className="review-participants" data-testid="review-participants" data-image-models="true">
    <button type="button" data-testid="composer-model-select" className="review-participants-heading" onClick={event => openChatModelPicker(event.currentTarget)} aria-haspopup="dialog">
      <span>{c.models}</span><span>{imageModels.length} / {review.maxProviders}<ChevronDown size={14} /></span>
    </button>
    <div className="review-participant-list">
      {imageModels.map(model => <button type="button" key={model.id} data-testid="review-image-participant" data-model-id={model.id} disabled={review.pending || review.ready === false} onClick={event => openChatModelPicker(event.currentTarget)}>
        <ModelLogo provider={model.owner} size="md" /><span><span className="flex min-w-0 items-center gap-1.5"><strong>{model.name}</strong><ImagePlus size={12} aria-hidden="true" /></span><small>{reviewProviderName(model.owner)}</small></span><Check size={14} />
      </button>)}
    </div>
    {review.error && <p role="alert" data-testid="review-routing-error">{review.error}</p>}
  </div>;
  return <div className="review-participants" data-testid="review-participants">
    <button type="button" data-testid={review.mode === "professional" ? "composer-model-select" : undefined} className="review-participants-heading" onClick={event => review.mode === "easy" ? setExpanded(!expanded) : openChatModelPicker(event.currentTarget)} aria-haspopup={review.mode === "professional" ? "dialog" : undefined} aria-expanded={review.mode === "easy" ? expanded : undefined}>
      <span>{review.mode === "easy" ? c.providers : c.models + effortSuffix}</span><span>{review.mode === "easy" ? providers.length : selectedModels.length} / {review.maxProviders}<ChevronDown size={14} /></span>
    </button>
    <div className="review-participant-list">
      {(review.mode === "easy" ? expanded ? options : providers : selectedModels).map(id => {
        const model = review.mode === "easy" ? models.find(m => m.provider === id) : models.find(m => m.id === id);
        const selected = providers.includes(id);
        return <button type="button" key={id} aria-pressed={review.mode === "easy" ? selected : undefined} disabled={review.pending || review.ready === false || (review.mode === "easy" && !selected && review.maxProviders !== 1 && providers.length >= review.maxProviders)} onClick={event => {
          if (review.mode === "professional") { openChatModelPicker(event.currentTarget); return; }
          if (selected && providers.length <= 1) return;
          review.setProviders(selected ? providers.filter(p => p !== id) : review.maxProviders === 1 ? [id] : [...providers, id]);
        }}><ModelLogo model={model} size="md" /><span><span className="flex min-w-0 items-center gap-1.5"><strong>{review.mode === "easy" ? reviewProviderName(id) : model?.name ?? id}</strong>{review.mode === "easy" && review.imageProviders?.includes(id) && <span data-testid="review-provider-image-badge" className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-accent-image-50 px-1.5 text-xs font-medium text-accent-image-700 dark:bg-accent-image-950 dark:text-accent-image-200"><ImagePlus size={12} aria-hidden="true" />{c.imageBadge}</span>}</span><small>{review.mode === "easy" ? c.automatic : model ? reviewProviderName(model.provider) : ""}</small></span><Check size={14} className={!selected && review.mode === "easy" ? "invisible" : ""} /></button>;
      })}
    </div>
    {review.mode === "easy" && !providers.length && <p role="status">{reviewProviderPreferencesCopy(lang).unavailable}</p>}
    {review.mode === "easy" && !review.easyAvailable && <p role="status">{c.unavailable}</p>}
    {review.pending && <p role="status" data-testid="review-routing-pending">{c.routing}</p>}
    {review.error && <p role="alert" data-testid="review-routing-error">{review.error}</p>}
  </div>;
}

export function ReviewUnsupportedProviders({ providers }: { providers: string[] }) {
  const { lang } = useLanguage(); const c = reviewWorkspaceCopy[lang];
  return <div className="review-unsupported-providers">{providers.map(provider => <div key={provider} role="status" data-testid="review-image-unsupported"><strong>{reviewProviderName(provider)}</strong><p>{c.unsupported}</p></div>)}</div>;
}

export function ReviewStudioWelcome({ starterGallery, onSeed, onHistory, cards, onStarter, providers }: {
  starterGallery?: ReactNode; onSeed: (text: string) => void; onHistory?: () => void;
  /** Providers taking part in the review; the illustration shows these rather than a fixed trio. */
  providers?: readonly string[];
  cards?: readonly VisibleStarterCard[]; onStarter?: (id: string) => void;
}) {
  const { lang, t } = useLanguage(); const c = reviewWorkspaceCopy[lang];
  const available = (id: string) => !cards || cards.some(card => card.entry.id === id);
  const lockLabel = (id: string) => {
    const availability = cards?.find(card => card.entry.id === id)?.availability;
    if (availability?.state !== "locked") return "";
    return availability.reason === "sign_in_required" ? t("chatStarter.lockedSignInShort")
      : t("chatStarter.lockedPlanShort").replaceAll("{plan}", availability.minimumPlan);
  };
  const seed = (id: string, key: string) => onStarter ? onStarter(id) : onSeed(t(key));
  return <div className="review-studio-welcome" data-testid="review-studio-welcome">
    <div className="review-canvas-intro"><span>{c.newReview}</span><small>{c.automatic}</small></div>
    <div className="review-editorial-intro"><div><h1>{c.welcome}</h1><p>{c.intro}</p></div>
      <div className="review-perspectives" aria-hidden="true" data-testid="review-perspectives">{(providers?.length ? providers : ["openai", "anthropic", "google"]).slice(0, 3).map((provider, index) => <div className={`review-perspective review-perspective-${index}`} key={provider} data-provider={provider}><div><ModelLogo provider={provider} size="sm" /><span>{reviewProviderName(provider)}</span><Check size={14} /></div><strong>{[c.documents.split("\n")[0], c.focus, c.results][index]}</strong><i /><i /></div>)}</div>
    </div>
    <div className="review-starter-heading"><strong>{c.start}</strong><small>{c.seedHint}</small></div>
    <div className="review-starter-grid">
      {available("document-questions") && <button type="button" className="review-document-starter" onClick={() => seed("document-questions", "chatStarter.cards.documentQuestions.seed")}><Icon file="f7df8" /><strong data-label={c.documentHint}>{c.documents}</strong><span>{c.documentHint}<ArrowRight size={20} /></span></button>}
      {available("compare-image-models") && <button type="button" className="review-image-starter" onClick={() => seed("compare-image-models", "chatStarter.cards.compareImageModels.seed")}><Icon file="196ae" /><span><strong>{c.images}</strong><small>{c.imageHint}{lockLabel("compare-image-models") && <b className="ml-2">{lockLabel("compare-image-models")}</b>}</small></span><ArrowRight size={17} /></button>}
      {available("sourced-answer") && <button type="button" className="review-research-starter" onClick={() => seed("sourced-answer", "chatStarter.cards.sourcedAnswer.seed")}><Icon file="f161b" /><span><strong>{c.research}</strong><small>{c.researchHint}</small></span><ArrowRight size={17} /></button>}
    </div>
    <div className="review-extra-starters">{available("debug-stack-trace") && <button type="button" onClick={() => seed("debug-stack-trace", "chatStarter.cards.debugStackTrace.seed")}><Icon file="7048e" />{c.code}</button>}{available("spreadsheet-from-answer") && <button type="button" onClick={() => seed("spreadsheet-from-answer", "chatStarter.cards.spreadsheetFromAnswer.seed")}><Icon file="1c9ae" />{c.files}</button>}{onHistory && <button type="button" onClick={onHistory}>{c.history}</button>}</div>
    {starterGallery}
  </div>;
}
