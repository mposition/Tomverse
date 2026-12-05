"use client";

import Script from "next/script";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { createContext, Suspense, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLanguage, type Language } from "@/components/LanguageProvider";
import { useSession } from "next-auth/react";
import {
  GA4_USER_ID_PRIVACY_NOTICE_PUBLISHED,
  ga4UserIdTransmissionAllowed,
  ga4UserIdWithdrawalApplies,
} from "@/lib/ga4UserIdPolicy";
import {
  analyticsConsent,
  configureAnalyticsClient,
  syncAnalyticsJourneyIdentity,
  flushConnectedJourneyEvents,
  consumeSignupStarted,
  disableAnalyticsClient,
  observeMarketingTouch,
  setAnalyticsConsent,
  syncGa4UserId,
  withdrawGa4UserId,
  trackProductEventOnce,
} from "@/lib/productAnalyticsClient";
import {
  normalizeAnalyticsCountry,
  isProductAnalyticsAllowed,
  type AnalyticsConsentMode,
  type ResolvedAnalyticsConsentPolicy,
} from "@/lib/analyticsConsentPolicy";
import { ANALYTICS_PREFERENCES_OPEN_EVENT } from "@/lib/analyticsPreferencesEvents";
import { discardResponseBody } from "@/lib/discardResponseBody";
import { CHAT_WORKSPACE_PATH, REVIEW_WORKSPACE_PATH } from "@/lib/productSurfaceRoutes";
import { X } from "lucide-react";

const isChatWorkspacePath = (pathname: string | null) =>
  pathname === CHAT_WORKSPACE_PATH || pathname === REVIEW_WORKSPACE_PATH;

type ConsentState = "loading" | "unset" | "accepted" | "declined";

// Secondary, non-alarming styling: a light card on light theme and a
// muted dark card on dark theme (instead of the old always-black
// high-contrast bar), so the notice reads as an ordinary compact toast
// rather than a warning that outweighs the surrounding page (UI-P1-02).
//
// 11px is the floor for the label, not 10px: this is required text inside a
// 44x44 control, and the audit flagged the old 10px/9px auxiliary sizes
// across the product as too small to read comfortably at a phone's viewing
// distance.
const consentButtonClass =
  "inline-flex min-h-11 min-w-11 items-center justify-center whitespace-nowrap rounded-lg border border-zinc-300 bg-white px-2 font-bold text-zinc-700 transition-colors hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700 dark:focus-visible:ring-offset-zinc-900 @md/notice:px-3";

// A component, not a render-time helper call. The handlers close over the
// remembered opener (see closePreferences), and `react-hooks/refs` treats
// passing such a function *into a function call* during render as a ref read
// -- passing it as a JSX prop, which is what actually happens here, is fine.
function ConsentAction({
  kind,
  onClick,
  label,
  shortLabel,
  readable = false,
}: {
  kind: "decline" | "accept";
  onClick: () => void;
  label: string;
  shortLabel: string;
  readable?: boolean;
}) {
  return (
    <button
      type="button"
      data-testid={`analytics-consent-${kind}`}
      onClick={onClick}
      // The accessible name is always the full label; only the visible text
      // shortens in a narrow container, and it is a substring of that name.
      aria-label={label}
      data-short-label={shortLabel}
      className={`${consentButtonClass} ${readable ? "text-sm" : "text-[11px] @md/notice:text-xs @max-md/notice:before:content-[attr(data-short-label)]"}`}
    >
      {/* One text node, so the DOM text is the full label; in a narrow
          container it is swapped for the short label via a pseudo-element. */}
      {readable ? label : <span className="@max-md/notice:hidden">{label}</span>}
    </button>
  );
}


const GUEST_QUICK_START_ACTIVE_KEY = "tomverse_guest_quick_start_active_v2";
const GUEST_QUICK_START_EVENT = "tomverse:guest-quick-start";
const CONSENT_BAR_DISMISSED_KEY = "tomverse_analytics_consent_bar_dismissed_v1";

// The chat shells register a flex-flow slot rendered directly above the
// composer. When present, the consent notice portals into it instead of
// floating as a viewport-fixed overlay, so it reserves its own space and
// can never cover composer controls (STG-F001).
type ChatConsentSlotSetter = (node: HTMLDivElement | null) => void;
const ChatConsentSlotContext = createContext<ChatConsentSlotSetter | null>(null);

export function useChatConsentSlotRef(): ChatConsentSlotSetter {
  const register = useContext(ChatConsentSlotContext);
  return register || (() => {});
}

// The sign-in page registers a slot in normal document flow right after the
// login card. Portaling the notice there (instead of a viewport-fixed bar)
// guarantees it can never cross over the card, the OAuth buttons, or the
// terms/privacy links -- on short viewports the page simply grows taller and
// scrolls, rather than a fixed element risking an overlap that would need to
// be measured at runtime (UI-P1-02).
type AuthConsentSlotSetter = (node: HTMLDivElement | null) => void;
const AuthConsentSlotContext = createContext<AuthConsentSlotSetter | null>(null);

export function useAuthConsentSlotRef(): AuthConsentSlotSetter {
  const register = useContext(AuthConsentSlotContext);
  return register || (() => {});
}

const SettingsConsentSlotContext = createContext<AuthConsentSlotSetter | null>(null);

/** Reserve document space for consent throughout the settings route shell. */
export function SettingsConsentSlot() {
  const register = useContext(SettingsConsentSlotContext);
  return <div ref={register} data-testid="settings-consent-slot" className="px-4 py-2 empty:hidden" />;
}

// The plugin workspace registers this slot under its header for the consent
// notice and the analytics settings pill: on a phone its own tab bar is fixed
// to the bottom of the screen. Everywhere else outside chat and sign-in the
// notice is a slim bar fixed to the bottom of the viewport (owner decision
// 2026-11-16), and the page reserves the bar's height as bottom padding.
type MarketingConsentSlotSetter = (node: HTMLDivElement | null) => void;
const MarketingConsentSlotContext =
  createContext<MarketingConsentSlotSetter | null>(null);

export function useMarketingConsentSlotRef(): MarketingConsentSlotSetter {
  const register = useContext(MarketingConsentSlotContext);
  return register || (() => {});
}

// `empty:hidden`, so it costs no layout box while it holds nothing.
export function MarketingConsentSlot({
  maxWidth = "max-w-7xl",
}: {
  maxWidth?: string;
}) {
  const [node, setNode] = useState<HTMLDivElement | null>(null);
  const register = useMarketingConsentSlotRef();

  useEffect(() => {
    register(node);
    return () => register(null);
  }, [node, register]);

  return (
    <div
      ref={setNode}
      data-testid="marketing-consent-slot"
      className={`mx-auto ${maxWidth} px-4 py-2 empty:hidden sm:px-6 lg:px-8`}
    />
  );
}

// The `*Short` labels are the visible text used when the notice renders in a
// narrow container (the sign-in card, the chat composer slot, a phone-width
// marketing header). Each one is a substring of its full counterpart, which
// stays on the button as its aria-label: the accessible name never shrinks
// (WCAG 2.5.3 Label in Name holds, and every existing role/name query keeps
// matching), while the layout gets labels that fit next to 44x44 targets.
export const consentCopy: Record<
  Language,
  {
    title: string;
    body: string;
    mobileBody: string;
    accept: string;
    acceptShort: string;
    decline: string;
    declineShort: string;
    privacy: string;
    settings: string;
    noticeTitle: string;
    noticeBody: string;
    noticeMobileBody: string;
    keepOn: string;
    keepOnShort: string;
    turnOff: string;
    turnOffShort: string;
    dismiss: string;
  }
> = {
  en: {
    title: "Privacy-safe product analytics",
    body: "With your permission, Tomverse measures product usage and campaign attribution. Prompts, responses, filenames, and file contents are never included.",
    mobileBody: "With your permission, we measure usage, never prompts or file content.",
    accept: "Allow analytics",
    acceptShort: "Allow",
    decline: "Decline",
    declineShort: "Decline",
    privacy: "Privacy policy",
    settings: "Analytics settings",
    noticeTitle: "Privacy-safe analytics is on",
    noticeBody: "In this region, Tomverse starts privacy-minimized product analytics with a clear opt-out. Prompts, responses, filenames, and file contents are never included, and advertising storage stays off.",
    noticeMobileBody: "Usage analytics is on; prompts and file content are excluded.",
    keepOn: "Keep analytics on",
    keepOnShort: "Keep",
    turnOff: "Turn off analytics",
    turnOffShort: "Turn off",
    dismiss: "Close",
  },
  ko: {
    title: "개인정보를 보호하는 제품 분석",
    body: "동의하면 기능 사용·유입 경로 통계를 수집해 Tomverse를 개선합니다. 프롬프트, 응답, 파일명 및 파일 내용은 포함하지 않습니다.",
    mobileBody: "동의하면 사용·유입 경로 통계를 수집합니다. 프롬프트·응답·파일명·파일 내용은 제외합니다.",
    accept: "사용 통계 허용",
    acceptShort: "통계 허용",
    decline: "거부",
    declineShort: "거부",
    privacy: "개인정보 처리방침",
    settings: "분석 설정",
    noticeTitle: "개인정보 보호 분석이 활성화되어 있습니다",
    noticeBody: "이 지역에서는 명확한 거부 기능과 함께 개인정보를 최소화한 제품 분석을 시작합니다. 프롬프트, 응답, 파일명 및 파일 내용은 포함하지 않으며 광고 저장 기능은 계속 꺼져 있습니다.",
    noticeMobileBody: "분석이 켜져 있습니다. 프롬프트·응답·파일명·파일 내용은 수집하지 않습니다.",
    keepOn: "분석 유지",
    keepOnShort: "유지",
    turnOff: "분석 끄기",
    turnOffShort: "끄기",
    dismiss: "닫기",
  },
  zh: {
    title: "保护隐私的产品分析",
    body: "经您同意，Tomverse 会衡量产品使用和活动归因。绝不会收集提示词、回复、文件名或文件内容。",
    mobileBody: "经您同意，才会统计使用情况。绝不收集提示词和文件内容。",
    accept: "允许分析",
    acceptShort: "允许",
    decline: "拒绝",
    declineShort: "拒绝",
    privacy: "隐私政策",
    settings: "分析设置",
    noticeTitle: "隐私保护分析已开启",
    noticeBody: "在此地区，Tomverse 会启动数据最小化的产品分析，并提供明确的退出选项。绝不会包含提示词、回复、文件名或文件内容，广告存储仍保持关闭。",
    noticeMobileBody: "分析已开启。不会收集提示词或文件。",
    keepOn: "保持开启",
    keepOnShort: "开启",
    turnOff: "关闭分析",
    turnOffShort: "关闭",
    dismiss: "关闭提示",
  },
  "zh-Hant": {
    title: "保護隱私的產品分析",
    body: "經您同意，Tomverse 會衡量產品使用與活動歸因。絕不會收集提示詞、回覆、檔案名稱或檔案內容。",
    mobileBody: "經您同意，才會統計使用情況。絕不收集提示詞和檔案內容。",
    accept: "允許分析",
    acceptShort: "允許",
    decline: "拒絕",
    declineShort: "拒絕",
    privacy: "隱私權政策",
    settings: "分析設定",
    noticeTitle: "隱私保護分析已開啟",
    noticeBody: "在此地區，Tomverse 會啟動資料最小化的產品分析，並提供明確的退出選項。絕不會包含提示詞、回覆、檔案名稱或檔案內容，廣告儲存仍保持關閉。",
    noticeMobileBody: "分析已開啟。不會收集提示詞或檔案。",
    keepOn: "保持開啟",
    keepOnShort: "開啟",
    turnOff: "關閉分析",
    turnOffShort: "關閉",
    dismiss: "關閉提示",
  },
  fr: {
    title: "Analyse produit respectueuse de la vie privée",
    body: "Avec votre accord, Tomverse mesure l’usage du produit et l’attribution des campagnes. Les prompts, réponses, noms et contenus de fichiers ne sont jamais inclus.",
    mobileBody: "Avec votre accord, nous mesurons l’usage. Prompts et fichiers jamais collectés.",
    accept: "Autoriser",
    acceptShort: "Autoriser",
    decline: "Refuser",
    declineShort: "Refuser",
    privacy: "Confidentialité",
    settings: "Paramètres d’analyse",
    noticeTitle: "L’analyse respectueuse de la vie privée est active",
    noticeBody: "Dans cette région, Tomverse active une analyse produit minimisée avec une option de refus claire. Les prompts, réponses, noms et contenus de fichiers ne sont jamais inclus, et le stockage publicitaire reste désactivé.",
    noticeMobileBody: "L’analyse est active. Prompts et fichiers jamais collectés.",
    keepOn: "Garder active",
    keepOnShort: "Garder",
    turnOff: "Désactiver",
    turnOffShort: "Désactiver",
    dismiss: "Fermer",
  },
  de: {
    title: "Datenschutzfreundliche Produktanalyse",
    body: "Mit Ihrer Zustimmung misst Tomverse Produktnutzung und Kampagnenzuordnung. Prompts, Antworten, Dateinamen und Dateiinhalte werden niemals erfasst.",
    mobileBody: "Mit Ihrer Zustimmung messen wir die Nutzung. Nie Prompts oder Dateiinhalte.",
    accept: "Analyse erlauben",
    acceptShort: "Erlauben",
    decline: "Ablehnen",
    declineShort: "Ablehnen",
    privacy: "Datenschutz",
    settings: "Analyse-Einstellungen",
    noticeTitle: "Datenschutzfreundliche Analyse ist aktiv",
    noticeBody: "In dieser Region startet Tomverse eine datensparsame Produktanalyse mit klarer Widerspruchsmöglichkeit. Prompts, Antworten, Dateinamen und Dateiinhalte werden nie einbezogen; Werbespeicher bleibt deaktiviert.",
    noticeMobileBody: "Analyse ist aktiv. Keine Prompts oder Dateien.",
    keepOn: "Aktiv lassen",
    keepOnShort: "Aktiv",
    turnOff: "Deaktivieren",
    turnOffShort: "Deaktivieren",
    dismiss: "Schließen",
  },
  es: {
    title: "Analítica de producto con privacidad",
    body: "Con tu permiso, Tomverse mide el uso del producto y la atribución de campañas. Nunca se incluyen prompts, respuestas, nombres ni contenidos de archivos.",
    mobileBody: "Con tu permiso, medimos el uso. Nunca recogemos prompts ni archivos.",
    accept: "Permitir analítica",
    acceptShort: "Permitir",
    decline: "Rechazar",
    declineShort: "Rechazar",
    privacy: "Privacidad",
    settings: "Ajustes de analítica",
    noticeTitle: "La analítica con privacidad está activa",
    noticeBody: "En esta región, Tomverse inicia analítica de producto minimizada con una opción clara para desactivarla. Nunca se incluyen prompts, respuestas, nombres ni contenidos de archivos, y el almacenamiento publicitario sigue desactivado.",
    noticeMobileBody: "La analítica está activa. No recogemos prompts ni archivos.",
    keepOn: "Mantener activa",
    keepOnShort: "Mantener",
    turnOff: "Desactivar",
    turnOffShort: "Desactivar",
    dismiss: "Cerrar",
  },
  pt: {
    title: "Análise de produto com privacidade",
    body: "Com a sua permissão, o Tomverse mede a utilização do produto e a atribuição de campanhas. Prompts, respostas, nomes e conteúdos de ficheiros nunca são incluídos.",
    mobileBody: "Com a sua permissão, medimos a utilização. Nunca recolhemos prompts nem ficheiros.",
    accept: "Permitir análise",
    acceptShort: "Permitir",
    decline: "Recusar",
    declineShort: "Recusar",
    privacy: "Privacidade",
    settings: "Definições de análise",
    noticeTitle: "A análise com privacidade está ativa",
    noticeBody: "Nesta região, o Tomverse inicia análise de produto minimizada com uma opção clara de recusa. Prompts, respostas, nomes e conteúdos de ficheiros nunca são incluídos, e o armazenamento publicitário permanece desativado.",
    noticeMobileBody: "A análise está ativa. Não recolhemos prompts nem ficheiros.",
    keepOn: "Manter ativa",
    keepOnShort: "Manter",
    turnOff: "Desativar",
    turnOffShort: "Desativar",
    dismiss: "Fechar",
  },
};

/**
 * Marketing touch (docs/policy/marketing-automation.md §10.1): the current
 * URL's UTM values, reported once per
 * distinct link per tab -- on a full load and on a client navigation that
 * changes only the query. Consent is applied inside the client exactly as for
 * every other event: declined sends nothing, undecided waits. A change of
 * consent re-observes too, so a visitor who had declined and allows analytics
 * on the page they landed on is not missing that link. Behind its own
 * Suspense boundary so reading the query never opts the page out of static
 * rendering.
 */
function MarketingTouchObserver({ consent }: { consent: string }) {
  const pathname = usePathname();
  const search = useSearchParams()?.toString() ?? "";
  useEffect(() => {
    observeMarketingTouch();
  }, [pathname, search, consent]);
  return null;
}

export function AnalyticsProvider({
  children,
  country,
  initialPlan,
  measurementId,
  nonce,
  userCreatedAt,
  initialConsentMode = null,
  disabled = false,
}: {
  children: React.ReactNode;
  country: string;
  initialPlan: "Guest" | "Free" | "Pro" | "Max";
  measurementId: string | null;
  nonce: string | null;
  userCreatedAt: string | null;
  initialConsentMode?: AnalyticsConsentMode | null;
  disabled?: boolean;
}) {
  const { lang } = useLanguage();
  const pathname = usePathname();
  const [consent, setConsent] = useState<ConsentState>("loading");
  const [resolvedPolicy, setResolvedPolicy] =
    useState<ResolvedAnalyticsConsentPolicy | null>(() =>
      initialConsentMode
        ? {
            country: normalizeAnalyticsCountry(country),
            mode: initialConsentMode,
          }
        : null
    );
  const [analyticsClientReady, setAnalyticsClientReady] = useState(false);
  // Counts configureAnalyticsClient runs. Each one clears the GA4 User-ID
  // before its page_view, so the User-ID effect re-runs after every one.
  const [analyticsConfigureCount, setAnalyticsConfigureCount] = useState(0);
  const [showPreferences, setShowPreferences] = useState(false);
  const [chatConsentReady, setChatConsentReady] = useState(false);
  const [isMobileChatTextEntryActive, setIsMobileChatTextEntryActive] =
    useState(false);
  const [chatConsentSlot, setChatConsentSlot] = useState<HTMLDivElement | null>(
    null
  );
  const [authConsentSlot, setAuthConsentSlot] = useState<HTMLDivElement | null>(
    null
  );
  const [settingsConsentSlot, setSettingsConsentSlot] = useState<HTMLDivElement | null>(null);
  const [marketingConsentSlot, setMarketingConsentSlot] =
    useState<HTMLDivElement | null>(null);
  const [consentBar, setConsentBar] = useState<HTMLElement | null>(null);
  const [consentBarDismissed, setConsentBarDismissed] = useState(false);
  const lifecycleCheckedRef = useRef(false);
  const copy = consentCopy[lang];

  useEffect(() => {
    if (initialConsentMode || disabled) return;
    const controller = new AbortController();
    let cancelled = false;

    fetch("/api/analytics/consent-policy", {
      cache: "no-store",
      credentials: "same-origin",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) {
          await discardResponseBody(response);
          throw new Error("Analytics consent policy unavailable");
        }
        const body = (await response.json()) as Partial<ResolvedAnalyticsConsentPolicy>;
        if (
          (body.mode !== "opt_in" && body.mode !== "notice_opt_out") ||
          normalizeAnalyticsCountry(body.country) !== body.country
        ) {
          throw new Error("Invalid analytics consent policy");
        }
        if (!cancelled) setResolvedPolicy(body as ResolvedAnalyticsConsentPolicy);
      })
      .catch((error: unknown) => {
        if (cancelled || (error instanceof DOMException && error.name === "AbortError")) {
          return;
        }
        setResolvedPolicy({ country: "ZZ", mode: "opt_in" });
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [disabled, initialConsentMode]);

  useEffect(() => {
    let cancelled = false;
    if (disabled) {
      disableAnalyticsClient();
      queueMicrotask(() => {
        if (!cancelled) setConsent("declined");
      });
      return () => {
        cancelled = true;
      };
    }
    const stored = analyticsConsent();
    queueMicrotask(() => {
      if (cancelled) return;
      setConsent(
        stored === "accepted"
          ? "accepted"
          : stored === "declined"
            ? "declined"
            : "unset"
      );
    });
    return () => {
      cancelled = true;
    };
  }, [disabled]);

  // The bottom bar's X hides the notice for the rest of this browser session
  // without recording a choice: an opt-in region stays off, a notice region
  // stays on, exactly as if the bar had been ignored.
  useEffect(() => {
    let dismissed = false;
    try {
      dismissed = window.sessionStorage.getItem(CONSENT_BAR_DISMISSED_KEY) === "1";
    } catch {}
    if (dismissed) queueMicrotask(() => setConsentBarDismissed(true));
  }, []);

  // The bar is fixed over the page, so the page keeps its own last content
  // reachable by growing a matching bottom padding for as long as it shows.
  // The height is also published on <html> (not <body>) so that global CSS can
  // read it: `scroll-padding-bottom` keeps keyboard-focused and anchored
  // elements out from under the bar (app/globals.css), and sticky or fixed
  // page chrome subtracts it from its own height.
  useEffect(() => {
    if (!consentBar) return;
    const root = document.documentElement;
    const body = document.body;
    const sync = () => {
      const height = `${Math.ceil(consentBar.getBoundingClientRect().height)}px`;
      body.style.paddingBottom = height;
      root.style.setProperty("--analytics-consent-bar-height", height);
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(consentBar);
    return () => {
      observer.disconnect();
      body.style.paddingBottom = "";
      root.style.removeProperty("--analytics-consent-bar-height");
    };
  }, [consentBar]);

  useEffect(() => {
    let cancelled = false;
    const scheduleChatConsentReady = (ready: boolean) => {
      queueMicrotask(() => {
        if (!cancelled) setChatConsentReady(ready);
      });
    };
    const isChatPath = isChatWorkspacePath(pathname);
    if (!isChatPath) {
      scheduleChatConsentReady(false);
      return () => {
        cancelled = true;
      };
    }
    if (initialPlan !== "Guest") {
      scheduleChatConsentReady(true);
      return () => {
        cancelled = true;
      };
    }

    scheduleChatConsentReady(false);
    const handleQuickStartVisibility = (event: Event) => {
      const detail = (event as CustomEvent<{ visible?: unknown }>).detail;
      setChatConsentReady(detail?.visible !== true);
    };
    window.addEventListener(GUEST_QUICK_START_EVENT, handleQuickStartVisibility);

    const timeout = window.setTimeout(() => {
      setChatConsentReady(
        window.sessionStorage.getItem(GUEST_QUICK_START_ACTIVE_KEY) !== "1"
      );
    }, 600);

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      window.removeEventListener(GUEST_QUICK_START_EVENT, handleQuickStartVisibility);
    };
  }, [initialPlan, pathname]);

  useEffect(() => {
    if (!isChatWorkspacePath(pathname)) {
      queueMicrotask(() => setIsMobileChatTextEntryActive(false));
      return;
    }

    let frameId: number | null = null;
    const nonTextInputTypes = new Set([
      "button",
      "checkbox",
      "color",
      "file",
      "hidden",
      "radio",
      "range",
      "reset",
      "submit",
    ]);
    const update = () => {
      frameId = null;
      const activeElement = document.activeElement;
      const isTextEntry =
        activeElement instanceof HTMLTextAreaElement ||
        (activeElement instanceof HTMLInputElement &&
          !nonTextInputTypes.has(activeElement.type)) ||
        (activeElement instanceof HTMLElement && activeElement.isContentEditable);
      const visualViewport = window.visualViewport;
      const keyboardReducedViewport = Boolean(
        visualViewport && window.innerHeight - visualViewport.height > 120
      );
      const isMobile = window.matchMedia("(max-width: 767px)").matches;
      setIsMobileChatTextEntryActive(
        isMobile && (isTextEntry || keyboardReducedViewport)
      );
    };
    const scheduleUpdate = () => {
      if (frameId !== null) window.cancelAnimationFrame(frameId);
      frameId = window.requestAnimationFrame(update);
    };

    document.addEventListener("focusin", scheduleUpdate);
    document.addEventListener("focusout", scheduleUpdate);
    window.addEventListener("resize", scheduleUpdate);
    window.visualViewport?.addEventListener("resize", scheduleUpdate);
    scheduleUpdate();

    return () => {
      if (frameId !== null) window.cancelAnimationFrame(frameId);
      document.removeEventListener("focusin", scheduleUpdate);
      document.removeEventListener("focusout", scheduleUpdate);
      window.removeEventListener("resize", scheduleUpdate);
      window.visualViewport?.removeEventListener("resize", scheduleUpdate);
    };
  }, [pathname]);

  // REAUDIT-P1-01. Whichever control opened the preferences notice is the
  // control the notice replaces on screen, and closing it unmounts the notice
  // -- which drops focus on <body> and strands keyboard and screen-reader
  // users at the top of the document. Remembering the opener means the choice
  // can be reviewed and closed without losing your place, from the sidebar
  // account card, the collapsed rail's account menu, the account menu, or the
  // floating pill on the routes that still have one.
  const preferencesReturnFocusRef = useRef<HTMLElement | null>(null);

  const openPreferencesFrom = useCallback((trigger: HTMLElement | null) => {
    preferencesReturnFocusRef.current =
      trigger ?? (document.activeElement as HTMLElement | null);
    setShowPreferences(true);
  }, []);

  const closePreferences = useCallback(() => {
    setShowPreferences(false);
    // The whole ref round trip happens on the next frame, after the notice has
    // actually gone: focus must not land on a node that is about to be
    // removed, and nothing here may read the ref while React is rendering.
    requestAnimationFrame(() => {
      const target = preferencesReturnFocusRef.current;
      preferencesReturnFocusRef.current = null;
      if (target?.isConnected) target.focus({ preventScroll: true });
    });
  }, []);

  useEffect(() => {
    if (disabled) return;
    const openPreferences = () => openPreferencesFrom(null);
    window.addEventListener(
      ANALYTICS_PREFERENCES_OPEN_EVENT,
      openPreferences
    );
    return () => {
      window.removeEventListener(
        ANALYTICS_PREFERENCES_OPEN_EVENT,
        openPreferences
      );
    };
  }, [disabled, openPreferencesFrom]);

  const analyticsEnabled = isProductAnalyticsAllowed(consent, resolvedPolicy);
  const { data: sessionData, status: sessionStatus } = useSession();
  const sessionUserId = sessionStatus === "authenticated" ? sessionData?.user?.id ?? null : null;
  // Layout synchronization precedes every configure/queue flush, including an
  // account change in the same commit. Unresolved auth suspends only journeys.
  useLayoutEffect(() => {
    syncAnalyticsJourneyIdentity(
      sessionStatus === "loading" ? undefined : sessionUserId ? `account:${sessionUserId}` : null,
      disabled ? false : consent === "loading" || !resolvedPolicy ? null : analyticsEnabled,
    );
  }, [sessionStatus, sessionUserId, disabled, consent, resolvedPolicy, analyticsEnabled]);
  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.key !== "tomverse_analytics_consent_v1" && event.key !== null) return;
      const stored = analyticsConsent();
      const next = stored === "accepted" || stored === "declined" ? stored : "unset";
      syncAnalyticsJourneyIdentity(sessionStatus === "loading" ? undefined : sessionUserId ? `account:${sessionUserId}` : null,
        disabled ? false : resolvedPolicy ? isProductAnalyticsAllowed(next, resolvedPolicy) : null);
      setConsent(next);
    };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, [sessionStatus, sessionUserId, disabled, resolvedPolicy]);

  useEffect(() => {
    if (disabled || !analyticsEnabled || !resolvedPolicy) return;
    let cancelled = false;
    const runtime = configureAnalyticsClient({
      country: resolvedPolicy.country,
      language: lang === "zh-Hant" ? "zh" : lang,
      measurementId,
      plan: initialPlan,
    });
    queueMicrotask(() => {
      if (cancelled) return;
      setAnalyticsClientReady(true);
      setAnalyticsConfigureCount((count) => count + 1);
    });
    if (!lifecycleCheckedRef.current) {
      lifecycleCheckedRef.current = true;

      const now = Date.now();
      const createdAt = userCreatedAt || runtime.firstSeenAt;
      const createdAtMs = new Date(createdAt).getTime();
      if (Number.isFinite(createdAtMs)) {
        const ageMs = now - createdAtMs;
        const dayMs = 24 * 60 * 60 * 1000;
        if (ageMs >= dayMs && ageMs < dayMs * 2) {
          trackProductEventOnce("return_day_1", "return_day_1");
        }
        if (ageMs >= dayMs * 7 && ageMs < dayMs * 8) {
          trackProductEventOnce("return_day_7", "return_day_7");
        }
        // The same one-shot shape as the other two, and with the same known
        // limitation: a user who did not open the app on that exact day is
        // counted by nothing, so the scorecard reads these as a floor on
        // return rather than as the return rate.
        if (ageMs >= dayMs * 30 && ageMs < dayMs * 31) {
          trackProductEventOnce("return_day_30", "return_day_30");
        }
      }

      const signup = userCreatedAt ? consumeSignupStarted() : null;
      if (signup && Number.isFinite(new Date(userCreatedAt!).getTime())) {
        const accountAgeMs = now - new Date(userCreatedAt!).getTime();
        if (accountAgeMs >= 0 && accountAgeMs <= 60 * 60 * 1000) {
          trackProductEventOnce("signup_completed", "signup_completed", 0, {
            method: signup.method,
          });
        }
      }
    }
    return () => {
      cancelled = true;
    };
  }, [analyticsEnabled, disabled, initialPlan, lang, measurementId, resolvedPolicy, userCreatedAt]);

  useEffect(() => {
    if (!disabled && analyticsEnabled && analyticsClientReady) flushConnectedJourneyEvents();
  }, [sessionStatus, sessionUserId, disabled, analyticsEnabled, analyticsClientReady]);

  // GA4 User-ID (docs/policy/marketing-automation.md §10.2): asked for only
  // when the notice is published, the switch is on, the visitor explicitly
  // accepted analytics and is signed in. Any of those going away -- signing
  // out included -- clears it on the tag.
  const ga4UserIdAllowed =
    !disabled &&
    analyticsClientReady &&
    ga4UserIdTransmissionAllowed({
      noticePublished: GA4_USER_ID_PRIVACY_NOTICE_PUBLISHED,
      switchValue: process.env.NEXT_PUBLIC_GA4_USER_ID_ENABLED,
      consent: consent === "loading" ? null : consent,
      signedIn: Boolean(sessionUserId),
      measurementId,
    });
  // Re-run on an account change -- the previous account's id is cleared before
  // the next one is asked for (syncGa4UserId) -- and after every analytics
  // (re)configuration, which clears it itself before its page_view.
  useEffect(
    () => syncGa4UserId(ga4UserIdAllowed),
    [ga4UserIdAllowed, sessionUserId, analyticsConfigureCount]
  );

  // `useCallback` rather than plain closures: both read the remembered opener
  // through `closePreferences`, and a ref read from a function created during
  // render is exactly what `react-hooks/refs` (correctly) refuses.
  const accept = useCallback(() => {
    setAnalyticsConsent("accepted");
    setConsent("accepted");
    closePreferences();
  }, [closePreferences]);

  const decline = useCallback(() => {
    setAnalyticsConsent("declined");
    disableAnalyticsClient();
    // Declining while signed in withdraws the account's GA4 User-ID: the
    // server names it to GA4 for deletion and then forgets it, so a later
    // consent gets a new one (docs/policy/marketing-automation.md §10.2).
    if (
      ga4UserIdWithdrawalApplies({
        noticePublished: GA4_USER_ID_PRIVACY_NOTICE_PUBLISHED,
        signedIn: Boolean(sessionUserId),
      })
    ) {
      void withdrawGa4UserId();
    }
    setConsent("declined");
    closePreferences();
  }, [closePreferences, sessionUserId]);

  const dismissNotice = useCallback(() => {
    if (showPreferences) {
      closePreferences();
      return;
    }
    try {
      window.sessionStorage.setItem(CONSENT_BAR_DISMISSED_KEY, "1");
    } catch {}
    setConsentBarDismissed(true);
  }, [closePreferences, showPreferences]);

  const consentPromptReady = !isChatWorkspacePath(pathname) || chatConsentReady;
  const defaultEnabledNotice =
    consent === "unset" &&
    resolvedPolicy?.mode === "notice_opt_out" &&
    !showPreferences;
  const regionalPromptCopy = defaultEnabledNotice
    ? {
        title: copy.noticeTitle,
        body: copy.noticeBody,
        mobileBody: copy.noticeMobileBody,
        accept: copy.keepOn,
        acceptShort: copy.keepOnShort,
        decline: copy.turnOff,
        declineShort: copy.turnOffShort,
      }
    : copy;
  const promptCopy = regionalPromptCopy;

  // On /chat, once a shell has registered a slot above the composer, the
  // notice portals there instead of floating fixed over the viewport --
  // that slot reserves real layout space, so it can never cover composer
  // controls at any width. On /auth/signin the sign-in page registers a
  // similar slot right after the login card. Everywhere else (marketing,
  // settings, plugins, and before a route's slot exists) the notice is a slim
  // bar fixed to the bottom of the viewport (owner decision 2026-11-16): the
  // header band it replaced pushed every first-visit hero ~180px down.
  const isSettingsRoute = pathname === "/settings" || Boolean(pathname?.startsWith("/settings/"));
  const hasWorkspaceConsentSlot = pathname === "/plugins";
  const isStudioRoute = pathname === "/studio" || Boolean(pathname?.startsWith("/studio/"));
  const readableNotice = pathname === CHAT_WORKSPACE_PATH;
  // Plugins keeps a slot under the header: its mobile tab bar is
  // fixed to the bottom of the screen and would sit on top of the bar.
  const inlineSlot = isChatWorkspacePath(pathname)
    ? chatConsentSlot
    : pathname === "/auth/signin"
      ? authConsentSlot
      : hasWorkspaceConsentSlot
        ? marketingConsentSlot
        : null;

  const showConsentPrompt =
    !disabled &&
    resolvedPolicy &&
    consentPromptReady &&
    (showPreferences || (consent === "unset" && !consentBarDismissed));

  const showSettingsButton =
    !disabled &&
    consentPromptReady &&
    !showPreferences &&
    !isMobileChatTextEntryActive &&
    (consent === "accepted" || consent === "declined");

  // UI-P1-04. The settings pill is a viewport-fixed overlay, which is fine on
  // a long marketing page but not on /auth/signin: the login card is centred,
  // so on a phone the bottom-right corner the pill occupies is exactly where
  // the OAuth buttons and the terms/privacy links sit. Measured on a 320x568
  // sign-in page it covered 3864px^2 of the Google button in English and
  // 1120px^2 of Microsoft in Korean, and took every click that landed on it
  // because it is the topmost layer. It only looked harmless on tall
  // viewports, which is why earlier audits disagreed about the numbers.
  //
  // The sign-in page already registers a slot in normal document flow for the
  // consent notice (see SignInPageContent). Reusing it for the settings pill
  // means the page grows and scrolls instead of stacking controls, so there is
  // no width or consent state at which the two can compete. The notice and the
  // pill are mutually exclusive -- one needs `consent === "unset"` or the
  // preferences panel open, the other needs a settled choice and the panel
  // closed -- so the slot never has to hold both.
  const settingsUsesInlineSlot = pathname === "/auth/signin" || isSettingsRoute || hasWorkspaceConsentSlot;
  const settingsInlineSlot = isSettingsRoute ? settingsConsentSlot : hasWorkspaceConsentSlot ? marketingConsentSlot : settingsUsesInlineSlot ? authConsentSlot : null;

  // REAUDIT-P1-01. Chat and Review share a workspace where the bottom-right corner is
  // never free: the last model panel's follow-up form ends there, and below it
  // the shared composer runs to the same edge. Measured on a 1440x900 desktop
  // guest preview the pill covered 1012px^2 of the third panel's send button,
  // 522px^2 of that panel's input and 771px^2 of the shared composer -- and,
  // being the topmost layer, it took every click that landed on it. The same
  // numbers came back at 1366x768 and 1920x1080, because the pill and the
  // panel footer are both anchored to that corner, so no `bottom` offset or
  // per-viewport nudge can separate them.
  //
  // The workspace already carries this entry point in normal document flow --
  // the account card in the sidebar footer for guests (AuthButton's
  // `showAnalyticsCookieButton`) and the account menu for signed-in users --
  // and the collapsed rail's account menu offers it too. On both products the pill
  // is redundant rather than load-bearing, and dropping it is what makes the
  // intersection structurally zero instead of coincidentally small.
  const settingsUsesFloatingPill = !isChatWorkspacePath(pathname) && !settingsUsesInlineSlot;


  // Why container queries (@container/notice on the card below) instead of the
  // viewport-keyed `sm:` variants this used to carry: the notice is portalled
  // into slots whose widths have nothing to do with the viewport width. On a
  // 1440x900 desktop the sign-in slot is a max-w-sm card -- 360px of content
  // box -- yet `sm:flex-nowrap` + `shrink-0` actions still applied there, so
  // the two full-length actions ("Turn off analytics" / "Keep analytics on")
  // were laid out as if they had a desktop's width to spend and ran 45.4px
  // past the card's right edge (audit: 75.91px against the notice's padding
  // box). Sizing every decision on the *container* is what makes the same
  // markup correct in the sign-in card, the chat composer slot and the
  // full-width marketing header alike.
  //
  // Nothing forces `flex-nowrap` any more either: the row wraps as a last
  // resort, so even a locale whose labels outgrow every budget below degrades
  // to a two-row notice instead of overflowing its container.

  const noticeInner = (
    // The query container is this wrapper rather than the card itself: a
    // container cannot query its own size, and keeping it inside the card
    // leaves the card's own padding/margins untouched.
    <div className="@container/notice">
      <div className={readableNotice ? "flex flex-col items-stretch gap-3" : "flex flex-wrap items-center gap-1.5 @md/notice:justify-between @md/notice:gap-3"}>
        {/*
          The copy keeps a real minimum width so it can never be crushed to an
          unreadable sliver (the audit measured 34.6px at 320px), but the
          minimum is now small enough to still sit *beside* the compact actions
          at 320px rather than pushing them onto a second row: a wrapped action
          row costs ~44px of height, which is what put the phone notice at
          102px against its 80px contract.
        */}
        <div className="min-w-[6rem] flex-1">
          <p className={`${readableNotice ? "text-sm leading-6 [overflow-wrap:anywhere]" : "text-[11px] leading-4"} text-zinc-600 dark:text-zinc-300 @md/notice:hidden`}>
            {promptCopy.mobileBody}{" "}
            <Link
              href="/privacy"
              className={`${readableNotice ? "inline-block whitespace-nowrap" : ""} font-bold text-blue-700 underline underline-offset-2 hover:text-blue-800 dark:text-blue-300 dark:hover:text-blue-200`}
            >
              {copy.privacy}
            </Link>
          </p>
          <div className="hidden @md/notice:block">
            <p className={`${readableNotice ? "text-sm" : "text-xs"} font-bold text-zinc-900 dark:text-zinc-50`}>{promptCopy.title}</p>
            <p className={`mt-0.5 ${readableNotice ? "text-sm leading-6" : "text-[11px] leading-4"} text-zinc-600 dark:text-zinc-400`}>{promptCopy.body}</p>
            <Link
              href="/privacy"
              className={`mt-0.5 inline-flex ${readableNotice ? "text-sm" : "text-[11px]"} font-bold text-blue-700 underline underline-offset-2 hover:text-blue-800 dark:text-blue-300 dark:hover:text-blue-200`}
            >
              {copy.privacy}
            </Link>
          </div>
        </div>
        <div className="flex max-w-full shrink-0 flex-wrap gap-2">
          <ConsentAction
            kind="decline"
            onClick={decline}
            label={promptCopy.decline}
            shortLabel={promptCopy.declineShort}
            readable={readableNotice}
          />
          <ConsentAction
            kind="accept"
            onClick={accept}
            label={promptCopy.accept}
            shortLabel={promptCopy.acceptShort}
            readable={readableNotice}
          />
        </div>
      </div>
    </div>
  );

  return (
    <ChatConsentSlotContext.Provider value={setChatConsentSlot}>
      <AuthConsentSlotContext.Provider value={setAuthConsentSlot}>
        <SettingsConsentSlotContext.Provider value={setSettingsConsentSlot}>
        <MarketingConsentSlotContext.Provider value={setMarketingConsentSlot}>
        {children}
        {disabled ? null : (
          <Suspense fallback={null}>
            <MarketingTouchObserver consent={consent} />
          </Suspense>
        )}
        {analyticsEnabled && analyticsClientReady && measurementId ? (
          <Script
            id="tomverse-ga4"
            src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`}
            strategy="afterInteractive"
            nonce={nonce || undefined}
          />
        ) : null}
        {showConsentPrompt && inlineSlot
          ? createPortal(
              <div
                role="region"
                aria-label={promptCopy.title}
                data-testid="chat-consent-notice"
                className={
                  inlineSlot === marketingConsentSlot
                    ? // The plugin slot already supplies the page gutter.
                      "rounded-xl border border-zinc-200 bg-white/95 px-1.5 py-0.5 text-zinc-700 shadow-md shadow-zinc-900/5 dark:border-zinc-700 dark:bg-zinc-900/95 dark:text-zinc-200 dark:shadow-black/20 sm:p-3"
                    : "mx-2 mb-2 rounded-xl border border-zinc-200 bg-white/95 px-1.5 py-1.5 text-zinc-700 shadow-md shadow-zinc-900/5 dark:border-zinc-700 dark:bg-zinc-900/95 dark:text-zinc-200 dark:shadow-black/20 sm:mx-4 sm:ml-auto sm:max-w-sm sm:p-3"
                }
              >
                {noticeInner}
              </div>,
              inlineSlot
            )
          : null}
        {showConsentPrompt && !inlineSlot ? (
          <aside
            ref={setConsentBar}
            role="region"
            aria-label={promptCopy.title}
            data-testid="chat-consent-notice"
            data-variant="bottom-bar"
            // max-h-[50vh]: at 200% text on a short phone the bar scrolls
            // inside itself instead of covering most of the page.
            // z-30 keeps the bar above page content but under the sticky
            // header and its menu (z-40) and every dialog (checkout is z-90):
            // at z-100 it sat on top of the checkout modal on phones and took
            // the taps meant for Apply and Continue.
            // Height budget (the page reserves exactly this, so every pixel is
            // a pixel of content the bar covers at scroll 0): a phone is two
            // 18px sentence lines + the 44px action row + 5px of padding
            // (about 87px); a desktop row is the 44px actions + 5px (about
            // 49px). The 44px action floor is the pointer-target contract and
            // is not traded for height.
            className="fixed inset-x-0 bottom-0 z-30 max-h-[50vh] overflow-y-auto border-t border-zinc-200 bg-white/95 pb-[env(safe-area-inset-bottom)] text-zinc-700 shadow-[0_-4px_16px_rgba(24,24,27,0.08)] backdrop-blur dark:border-zinc-700 dark:bg-zinc-900/95 dark:text-zinc-200 dark:shadow-[0_-4px_16px_rgba(0,0,0,0.35)]"
          >
            <div className="@container/notice mx-auto max-w-7xl py-0.5 pl-3 pr-1 sm:px-6">
              {/*
                Narrow: the sentence across the full width, then one row with
                the policy link and the actions (X last). A single row would
                crush the sentence to five lines at 320px. From @md everything
                sits on one row. From @5xl (a desktop-width bar) the copy is the
                full body: the regional opt-in prompt has to say what is
                measured and why; a phone gets that from the short sentence plus
                the policy link.
              */}
              <div className="flex flex-col gap-0.5 @md/notice:flex-row @md/notice:items-center @md/notice:gap-3 @2xl/notice:gap-4">
                <p className="min-w-0 pr-2 text-sm leading-[18px] text-zinc-600 dark:text-zinc-300 @md/notice:flex-1 @md/notice:pr-0 @md/notice:leading-5 @2xl/notice:text-[13px]">
                  <span className="hidden font-bold text-zinc-900 dark:text-zinc-50 @2xl/notice:inline">
                    {promptCopy.title}.{" "}
                  </span>
                  <span className="@5xl/notice:hidden">{promptCopy.mobileBody}</span>
                  <span className="hidden @5xl/notice:inline">{promptCopy.body}</span>{" "}
                  <Link href="/privacy" className="hidden @md/notice:inline whitespace-nowrap font-bold text-blue-700 underline underline-offset-2 hover:text-blue-800 dark:text-blue-300 dark:hover:text-blue-200">
                    {copy.privacy}
                  </Link>
                </p>
                <div className="flex shrink-0 items-center justify-between gap-1.5 @2xl/notice:gap-2">
                  <Link href="/privacy" className="text-sm @md/notice:hidden whitespace-nowrap font-bold text-blue-700 underline underline-offset-2 hover:text-blue-800 dark:text-blue-300 dark:hover:text-blue-200">
                    {copy.privacy}
                  </Link>
                  <div className="flex items-center gap-1.5 @2xl/notice:gap-2">
                    <ConsentAction
                      kind="decline"
                      onClick={decline}
                      label={promptCopy.decline}
                      shortLabel={promptCopy.declineShort}
                    />
                    <ConsentAction
                      kind="accept"
                      onClick={accept}
                      label={promptCopy.accept}
                      shortLabel={promptCopy.acceptShort}
                    />
                    <button
                      type="button"
                      data-testid="analytics-consent-dismiss"
                      onClick={dismissNotice}
                      aria-label={copy.dismiss}
                      className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                    >
                      <X aria-hidden="true" className="size-4" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </aside>
        ) : null}
        {showSettingsButton && settingsInlineSlot
          ? createPortal(
              <div className="flex justify-end">
                <button
                  type="button"
                  data-testid="analytics-settings-button"
                  onClick={(event) => openPreferencesFrom(event.currentTarget)}
                  // Same 44x44 floor and focus treatment as the fixed variant
                  // below; only the positioning differs.
                  className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border border-zinc-300 bg-white/95 px-3 text-[11px] font-bold text-zinc-700 shadow-sm transition-colors hover:bg-zinc-50 hover:text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:border-zinc-600 dark:bg-zinc-900/95 dark:text-zinc-100 dark:hover:bg-zinc-800 dark:focus-visible:ring-offset-zinc-900"
                >
                  {copy.settings}
                </button>
              </div>,
              settingsInlineSlot
            )
          : null}
        {showSettingsButton && settingsUsesFloatingPill ? (
          <button
            type="button"
            data-testid="analytics-settings-button"
            onClick={(event) => openPreferencesFrom(event.currentTarget)}
            // UI-002. This is the only way back into the analytics choice on
            // marketing, pricing and sign-in, and it used to be a 25px-tall
            // pill: a real target, not a decorative one. It now carries the
            // same 44x44 floor and focus treatment as the consent actions
            // above, and it is inset by the safe area so a notched phone's
            // rounded corner cannot eat the corner of the box.
            className={`fixed bottom-[max(0.5rem,env(safe-area-inset-bottom))] right-[max(0.5rem,env(safe-area-inset-right))] z-[60] inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border border-zinc-300 bg-white/95 px-3 text-[11px] font-bold text-zinc-700 shadow-lg backdrop-blur transition-colors hover:bg-zinc-50 hover:text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:border-zinc-600 dark:bg-zinc-900/95 dark:text-zinc-100 dark:hover:bg-zinc-800 dark:focus-visible:ring-offset-zinc-900 ${isStudioRoute ? "max-[769px]:bottom-[calc(70px+env(safe-area-inset-bottom))]" : ""}`}
          >
            {copy.settings}
          </button>
        ) : null}
        </MarketingConsentSlotContext.Provider>
        </SettingsConsentSlotContext.Provider>
      </AuthConsentSlotContext.Provider>
    </ChatConsentSlotContext.Provider>
  );
}
