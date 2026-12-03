"use client";

import { Conversation } from "./types";
import { useModelCatalog } from "@/components/ModelCatalogProvider";
import {
    millisecondsUntilNextDay,
    partitionConversationRows,
    type ConversationDateBucket,
} from "@/lib/conversationListGrouping";
import { AuthButton } from "@/components/auth/AuthButton";
import { SidebarAccountRailButton } from "@/components/chat/SidebarAccountRailButton";
import { TomverseWordmark } from "@/components/chat/TomverseWordmark";
import { useCallback, useState, useEffect, useId, useRef, useSyncExternalStore, type ReactNode } from "react";
import {
    forgetMissingPins,
    getLegacyPins,
    getPinOverrides,
    getServerLegacyPins,
    getServerPinOverrides,
    observeServerPins,
    reconcilePinStore,
    requestPin,
    subscribePinStore,
    toggleLegacyPin,
    type PinTransport,
} from "@/lib/conversationPinStore";
import { useSession } from "next-auth/react";
import { createPortal } from "react-dom";
import { useLanguage } from "@/components/LanguageProvider";
import { chatTurnToolsCopy } from "@/locales/chatTurnTools";
import { NewConversationLauncher } from "@/components/chat/NewConversationLauncher";
import Link from "next/link";
import { HELP_FLAG_KEYS } from "@/lib/helpNavigationIntents";
import { useHelpGuideEnabledFlagKeys } from "@/components/chat/HelpGuideAccess";
import { rememberSettingsReturnProduct } from "@/components/settings/useSettingsReturnProduct";
import { AlertTriangle, Archive, ArchiveRestore, Check, ChevronDown, CircleHelp, Compass, Crown, Download, Folder, FolderOpen, FolderPlus, Image as ImageIcon, Link2Off, Lock, MessageSquare, MoreVertical, PanelLeftClose, PanelLeftOpen, Pencil, Pin, Search, Share2, SlidersHorizontal, Sparkles, Trash2, Unlock, X } from "lucide-react";
import { conversationToolsCopy } from "@/locales/conversationTools";
import {
    CONVERSATION_SELECTION_LIMIT,
    announceConversationsChanged,
    requestConversationSelection,
} from "@/lib/conversationBulkActions";
import { SidebarSelectionBar } from "@/components/chat/SidebarSelectionBar";
import { FeedbackButton } from "@/components/chat/FeedbackButton";
import { HelpGuideDialog } from "@/components/chat/HelpGuideDialog";
import { UserUsageSummary } from "@/components/chat/UserUsageSummary";
import { FeatureHelpPopover } from "@/components/chat/FeatureHelpPopover";
import { chatHelpCopy } from "@/components/chat/chatHelpCopy";
import { useUserUsage, type UserPlan } from "@/components/chat/useUserUsage";
import { dispatchAppToast } from "@/lib/appToast";
import { trackProductEvent } from "@/lib/productAnalyticsClient";
import { helpCentreHref } from "@/lib/localizedHelpHref";
import { ACCOUNT_SETTINGS_OPEN_EVENT } from "@/lib/accountSettingsEvents";
import { parseSettingsDeepLink } from "@/lib/settingsNavigation";
import {
    surfaceHasContinuationBridge,
    type ConversationSurface,
} from "@/lib/continuationRoutes";
import { continuationShareRefusal } from "@/lib/continuationSharingPolicy";
import {
    CONVERSATION_TITLE_MAX_LENGTH,
    renameDecision,
} from "@/lib/conversationRename";
import {
    continuationRowTitle,
    displayTimeZoneHeaders,
    type ContinuationRowNaming,
} from "@/lib/continuationTitleContext";
import { continuationTitleCopy } from "@/components/chat/continuationTitleCopy";
import { isReservedContinuationTitle } from "@/lib/continuationTitlePreservation";
import { useSidebarCollapsePreference } from "@/components/chat/useSidebarCollapse";
import { useShortViewport } from "@/components/chat/useVisualViewport";
import { BuildInfoMenuItem, BuildStagingBadge } from "@/components/chat/BuildInfoMenu";
import { discardResponseBody } from "@/lib/discardResponseBody";
import { ModelLogo } from "@/components/chat/ModelLogo";
import { externalProviderBrand } from "@/lib/externalProviderBranding";
import { providerLabel } from "@/components/imports/importFormatting";
import { SearchSnippetText } from "@/components/chat/SearchSnippetText";
import { requestContinuationFocus } from "@/lib/continuationFocusHandoff";
import type { ChatWorkspaceProduct } from "@/lib/chatProductUiCopy";
import type { ProjectWorkspaceRoute } from "@/lib/projectWorkspaceRoute";
import {
    CONVERSATION_PROJECT_CHANGED_EVENT,
    PROJECT_CHANGED_EVENT,
    announceConversationProjectChanged,
    loadProjectDeletionPlan,
    type ConversationProjectChangedDetail,
} from "@/lib/projectWorkspaceUi";
import { webProjectWorkspaceClient } from "@/lib/projectWorkspaceWeb";
import { useRegisterOpenModal } from "@/components/useModalDialog";

/** A search answer resting on unlock grants is dropped this long before they lapse. */
const SEARCH_GRANT_MARGIN_MS = 5_000;
/** And asked again this long after, when the server no longer honours them. */
const SEARCH_REASK_DELAY_MS = 1_000;

type ChatSidebarProps = {
    conversations: Conversation[];
    currentChatId: string | null;
    isGuestMode?: boolean;
    guestMessageCount?: number;
    maxGuestMessages?: number;
    onNewChat: () => void;
    /** Absent while the image generation flag is off or for guests: no entry point renders. */
    onNewImage?: (() => void) | null;
    /** Set when image generation is visible but not usable for this viewer. */
    imageLock?: "sign_in" | "upgrade" | null;
    onLockedImageClick?: (lock: "sign_in" | "upgrade") => void;
    /**
     * `surfaceHint` is what a search result knows and the conversation list
     * does not: a hit can name a conversation this sidebar never loaded, so
     * the row carries its own answer. Omitted from the list rows, where the
     * handler reads the conversation it already holds.
     */
    onSelectConversation: (
        id: string,
        skipLockCheck?: boolean,
        surfaceHint?: ConversationSurface
    ) => void;
    onRename: (id: string, title: string) => void;
    onDelete: (id: string) => void;
    onLock?: (id: string, password: string) => void;
    onUnlock?: (id: string) => void;
    onShare: (id: string, title: string) => void;
    onRevokeShare: (id: string) => void;
    onDownload: (id: string, title: string, options?: { includeSource?: boolean; format?: "markdown" | "pdf" }) => void;
    currentModelId?: string | null;
    attachmentCount?: number;
    isMobileDrawer?: boolean;
    /** Product navigation shares the drawer's scroll owner and pinned footer. */
    mobileProductSwitcher?: ReactNode;
    /** Keeps account and purchase returns on the workspace that opened them. */
    currentProduct?: ChatWorkspaceProduct;
    // Set by DesktopChatShell once it measures that expanding the sidebar
    // would leave too little room for the current model comparison. Only
    // takes effect while the user's own preference is "auto".
    autoCollapseSuggested?: boolean;
    /** Opens the Project workspace pane (or its create screen). Absent where projects have no workspace. */
    onOpenProjectWorkspace?: (route: ProjectWorkspaceRoute | null) => void;
    /** The project whose workspace is on screen, so its row reads as the current one. */
    activeProjectWorkspaceId?: string | null;
};

type ConversationFilter =
    | "all"
    | "locked"
    | "shared"
    // Conversations that answer with more than one model. This is the row's
    // "3 models" chip as a filter: the chip is the first thing a narrow list
    // drops, so the fact has to be findable somewhere that does not depend on
    // how wide the sidebar is.
    | "comparison"
    // The only view that lists archived conversations, and lists nothing else
    // (lib/conversationArchive.ts).
    | "archived"
    | `project:${string}`
    // One model id. "Runs this model", present tense: the conversation's
    // current selection is what the repository stores, and which model answered
    // some earlier turn is not recorded anywhere, so the filter must not
    // pretend to know it.
    | `model:${string}`;

type ConversationProject = {
    id: string;
    name: string;
    conversationCount?: number;
    /** True when the project answers with its own materials, memories and chats. */
    contextEnabled?: boolean;
    archived?: boolean;
};

type ConversationMenuPosition = {
    maxHeight: number;
    /**
     * How wide the panel may grow, in pixels. Not how wide it is -- the panel
     * asks its own content for that, between `MENU_MIN_WIDTH` and this.
     *
     * The width used to be a constant 224 chosen in JS, and every menu item
     * carried `whitespace-nowrap`. Seven locales translate this menu, and all
     * seven overflow 224 on the two download items; the German hint line needs
     * roughly six hundred pixels on one line. Because the panel also scrolls
     * vertically, CSS computed its `overflow-x` from `visible` to `auto`, so
     * the overflow arrived as a horizontal scrollbar with the labels cut
     * mid-word rather than as anything anybody would notice in review.
     */
    maxWidth: number;
    placement: "above" | "below";
    /** Distance from the viewport's right edge; see `toggleConversationMenu`. */
    right: number;
    verticalOffset: number;
};

/**
 * The panel's floor, and the width every menu had before this became a range.
 * A menu of short items should not become a thin column just because nothing
 * in it happens to be long.
 */
const MENU_MIN_WIDTH = 224;

const SIDEBAR_TOUR_STORAGE_KEY = "tomverse_sidebar_tour_v1";
const ORGANIZER_STORAGE_KEY = "tomverse_sidebar_organizer_v1";
const ORGANIZER_CHANGE_EVENT = "tomverse-sidebar-organizer-change";

type OrganizerPreference = "auto" | "expanded" | "collapsed";

const subscribeOrganizerPreference = (onStoreChange: () => void) => {
    window.addEventListener("storage", onStoreChange);
    window.addEventListener(ORGANIZER_CHANGE_EVENT, onStoreChange);
    return () => {
        window.removeEventListener("storage", onStoreChange);
        window.removeEventListener(ORGANIZER_CHANGE_EVENT, onStoreChange);
    };
};

const getOrganizerPreference = (): OrganizerPreference => {
    const stored = localStorage.getItem(ORGANIZER_STORAGE_KEY);
    return stored === "expanded" || stored === "collapsed" ? stored : "auto";
};

const getServerOrganizerPreference = (): OrganizerPreference => "auto";

const DELETE_ARM_TIMEOUT_MS = 5_000;

/*
  How many models this conversation answers with, and nothing more.

  The row used to name the model on every line. In a list where almost every
  conversation runs the same selection that named nothing, and on an imported
  row it named the model that will answer *next* rather than the one that
  produced the transcript anybody is reading. What is left is the one fact a
  name could not carry: that this conversation is a comparison.

  Image conversations keep selectedModels as "[]" by invariant, so they count 0
  and show no chip; the glyph already says what they are.

  Module scope, and deliberately so: it reads nothing but its argument, and the
  filter that calls it runs near the top of the component while the row that
  calls it renders near the bottom. Declared between the two it was a temporal
  dead zone -- selecting the 비교 filter threw a ReferenceError before the list
  drew a single row. Up here there is no order left to get wrong.
*/
const conversationModelCount = (conversation: Conversation) =>
    conversation.kind === "image" ? 0 : conversation.selectedModels?.length ?? 0;

const interpolateSidebarCopy = (
    template: string,
    values: Record<string, string | number>
) =>
    Object.entries(values).reduce(
        (copy, [key, value]) => copy.replaceAll(`{${key}}`, String(value)),
        template
    );

export function ChatSidebar({
    conversations,
    currentChatId,
    isGuestMode,
    guestMessageCount,
    maxGuestMessages,
    onNewChat,
    onNewImage,
    imageLock,
    onLockedImageClick,
    onSelectConversation,
    onRename,
    onDelete,
    onLock,
    onUnlock,
    onShare,
    onRevokeShare,
    onDownload,
    currentModelId,
    attachmentCount = 0,
    isMobileDrawer = false,
    mobileProductSwitcher,
    currentProduct = "review",
    autoCollapseSuggested = false,
    onOpenProjectWorkspace,
    activeProjectWorkspaceId = null,
}: ChatSidebarProps) {
    const [openMenuId, setOpenMenuId] = useState<string | null>(null);
    // Selection mode (components/chat/SidebarSelectionBar.tsx). The ids are
    // kept across filter changes, but only the ones the current view shows are
    // counted or acted on.
    const [selectionMode, setSelectionMode] = useState(false);
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [bulkBusy, setBulkBusy] = useState(false);
    const [conversationMenuPosition, setConversationMenuPosition] = useState<ConversationMenuPosition | null>(null);
    const [searchQuery, setSearchQuery] = useState("");
    // Read for one thing: turning a model id in a filter chip into the name
    // the reader knows it by.
    const { models: AVAILABLE_MODELS } = useModelCatalog();
    const [conversationFilter, setConversationFilter] = useState<ConversationFilter>("all");
    // Collapsed state for the pinned section. Local to the device on purpose:
    // it is a view preference, not something the account carries.
    const [isPinnedCollapsed, setIsPinnedCollapsed] = useState(false);
    // Bumped when the calendar day turns, so a list left open overnight
    // re-groups instead of calling yesterday "today" until the next render.
    const [dayTick, setDayTick] = useState(0);
    const [showProjectForm, setShowProjectForm] = useState(false);
    const [projectName, setProjectName] = useState("");
    const [editingProjectId, setEditingProjectId] = useState<string | null>(null);
    const [editingProjectName, setEditingProjectName] = useState("");
    const [deleteProjectArmedId, setDeleteProjectArmedId] = useState<string | null>(null);
    const [conversationProjectOverrides, setConversationProjectOverrides] = useState<Record<string, string | null>>({});
    const [projects, setProjects] = useState<ConversationProject[]>([]);
    const [isCreatingProject, setIsCreatingProject] = useState(false);
    // Bumped when a workspace changes a project, so the list below re-reads it.
    const [projectsRefreshTick, setProjectsRefreshTick] = useState(0);
    const [renamingProjectId, setRenamingProjectId] = useState<string | null>(null);
    /*
      What a toggle has claimed, settled with the server's own answer.

      Optimistic rather than awaited: a pin is a list arrangement, and a list
      that rearranges a beat after the tap reads as a slow list. The entry is
      then replaced by what the response says the column holds, so two devices
      toggling the same conversation agree; on failure it goes back to what the
      server last confirmed, so the row never shows a pin the account does not
      have.

      Subscribed rather than held: the value lives in the module store above, so
      it survives the drawer closing mid-request and is the same value the
      desktop copy of this component reads.
    */
    const pinOverrides = useSyncExternalStore(
        subscribePinStore,
        getPinOverrides,
        getServerPinOverrides
    );
    /*
      The pins this browser made before `Conversation.pinnedAt` existed. Read
      from the same store as the overrides rather than from component state:
      held per instance it was the last half of the split this store exists to
      close, and its rollback could be lost by a second tap or aimed at an
      instance the drawer had already unmounted.
    */
    const legacyPinnedIds = useSyncExternalStore(
        subscribePinStore,
        getLegacyPins,
        getServerLegacyPins
    );
    const importEnabled = useHelpGuideEnabledFlagKeys().has(HELP_FLAG_KEYS.externalImport);
    const { data: pinSession } = useSession();
    const pinIdentity = isGuestMode ? "guest" : (pinSession?.user?.id ?? "anonymous");
    useEffect(() => {
        // One account's arrangement is not another's, and a guest's is neither.
        // In an effect because it writes the module store; the store notifies,
        // so there is no render-phase reset to pair it with any more.
        reconcilePinStore(pinIdentity);
    }, [pinIdentity]);
    // Ids, what the server says about each, and the sequence it said it at, as
    // one string, so the effect below runs when any of them changes. The
    // sequence is the part that matters: a pin changed on another device and
    // changed back leaves the value where it was and moves only the sequence.
    const serverPinKey = conversations
        .map(
            (conversation) =>
                `${conversation.id}:${conversation.pinned === true ? 1 : 0}:${conversation.pinSeq ?? ""}`
        )
        .join(",");
    useEffect(() => {
        const rows = serverPinKey
            ? serverPinKey.split(",").map((entry) => {
                  // Ids are opaque, so split from the right: the last two
                  // fields are ours.
                  const versionAt = entry.lastIndexOf(":");
                  const pinnedAt = entry.lastIndexOf(":", versionAt - 1);
                  const sequence = entry.slice(versionAt + 1);
                  return {
                      id: entry.slice(0, pinnedAt),
                      pinned: entry.slice(pinnedAt + 1, versionAt) === "1",
                      pinSeq: sequence === "" ? undefined : Number(sequence),
                  };
              })
            : [];
        // What the server now says, compared by sequence so a stale list cannot
        // undo a write and a newer one outranks what this tab is holding.
        observeServerPins(rows);
        // And conversations the account no longer has. The store outlives this
        // component on purpose, so without this it would keep an entry for
        // every id the tab ever pinned, deleted ones included.
        forgetMissingPins(rows.map((row) => row.id));
    }, [serverPinKey]);

    /*
      Pinned, as answered by whichever side knows: this toggle first, then the
      account's own column, then the pins this browser made before the column
      existed.
    */
    const pinnedConversationIds = conversations
        .filter(
            (conversation) =>
                pinOverrides[conversation.id] ??
                (conversation.pinned === true || legacyPinnedIds.includes(conversation.id))
        )
        .map((conversation) => conversation.id);
    const [messageSearchResults, setMessageSearchResults] = useState<Array<{
        /** Absent from an older server; treated as native. */
        kind?: "native" | "imported";
        id: string;
        /** Set on an imported hit: the `ExternalMessage` to open the transcript at. */
        externalMessageId?: string;
        snippetHighlight?: { start: number; end: number } | null;
        conversationId: string;
        /** The conversation's stored title; resolved for display below. */
        conversationTitle: string;
        snippet: string;
        /**
         * Where the conversation behind this hit opens
         * (docs/policy/external-conversation-continuation.md §8.2). Carried on
         * the result rather than looked up in the sidebar's list, because a
         * search can surface a conversation the list has not loaded -- and a
         * hit that fell back to the workspace would open a continuation
         * without the imported half it continues.
         */
        surface?: ConversationSurface;
        /** The conversation is archived: still the account's, marked as such. */
        archived?: boolean;
    } & Partial<ContinuationRowNaming>>>([]);
    /** Whether the answer is incomplete, and whether the imported half timed out. */
    const [messageSearchMeta, setMessageSearchMeta] = useState<{
        truncated: boolean;
        sourceTimedOut: boolean;
    }>({ truncated: false, sourceTimedOut: false });
    const [showAllMessageMatches, setShowAllMessageMatches] = useState(false);
    /** The access signature (below) the held answer was read under. */
    const [messageSearchAccess, setMessageSearchAccess] = useState<string | null>(null);
    /*
      When the unlock grants behind the held answer lapse (the server's
      `validUntil`), and how many times that has happened. Past it the answer
      quotes text the viewer can no longer open, so it is hidden and asked
      again -- the counter is what re-runs the search.
    */
    const [messageSearchValidUntil, setMessageSearchValidUntil] = useState<number | null>(null);
    const [messageSearchExpiries, setMessageSearchExpiries] = useState(0);
    /** The last request failed (rate limit, network, server): not "no matches". */
    const [messageSearchFailed, setMessageSearchFailed] = useState(false);
    const [renameTarget, setRenameTarget] = useState<Conversation | null>(null);
    const [shareTarget, setShareTarget] = useState<Conversation | null>(null);
    /**
     * Whether the open share dialog is looking at a conversation that may not
     * be published, decided by `lib/continuationSharingPolicy.ts` -- the same
     * function `POST /api/conversations/[id]/share` decides with.
     *
     * The dialog explains rather than disappears. The menu entry that opens it
     * is how somebody finds out whether this conversation can be shared, and
     * an entry that is simply absent answers that question with nothing; this
     * one answers it with the reason. Only the confirm button goes, because
     * the request behind it cannot succeed.
     */
    const shareRefusal = shareTarget
        ? continuationShareRefusal({
              hasContinuationBridge: surfaceHasContinuationBridge(
                  shareTarget.surface
              ),
          })
        : null;
    const [renameValue, setRenameValue] = useState("");
    const [lockTarget, setLockTarget] = useState<Conversation | null>(null);
    // The share and lock dialogs keep their own handling; registering lets the
    // dialogs they open over see them in the open order (#838).
    const shareDialogRef = useRef<HTMLDivElement | null>(null);
    const lockDialogRef = useRef<HTMLFormElement | null>(null);
    useRegisterOpenModal(Boolean(shareTarget), shareDialogRef);
    useRegisterOpenModal(Boolean(lockTarget), lockDialogRef);
    const [lockPassword, setLockPassword] = useState("");
    const [lockError, setLockError] = useState("");
    const conversationMenuAnchorRef = useRef<HTMLButtonElement | null>(null);
    const conversationMenuPanelRef = useRef<HTMLDivElement | null>(null);
    const helpMenuRef = useRef<HTMLSpanElement | null>(null);
    const helpMenuPanelRef = useRef<HTMLSpanElement | null>(null);
    const sidebarRef = useRef<HTMLElement | null>(null);
    const sidebarHeaderRef = useRef<HTMLDivElement | null>(null);
    const [showHelpMenu, setShowHelpMenu] = useState(false);
    // HELP-NAV-01 guided help, opened from the help menu below.
    const [showHelpGuide, setShowHelpGuide] = useState(false);
    const helpButtonRef = useRef<HTMLButtonElement | null>(null);
    const [sidebarTourStep, setSidebarTourStep] = useState<number | null>(null);
    const organizerPreference = useSyncExternalStore(
        subscribeOrganizerPreference,
        getOrganizerPreference,
        getServerOrganizerPreference
    );
    const [sidebarCollapsePreference, setSidebarCollapsePreference] =
        useSidebarCollapsePreference();
    // SHORT-VIEWPORT-001: whether the drawer still has the height to keep its
    // header and footer pinned around a scrolling list. Read from the visible
    // viewport, so a raised keyboard or a rotation counts as "short" the moment
    // it happens -- a CSS `max-height` query cannot see either.
    const isShortViewport = useShortViewport();
    const isSingleScrollDrawer = isMobileDrawer && isShortViewport;
    const isSidebarCollapsed =
        sidebarCollapsePreference === "collapsed" ||
        (sidebarCollapsePreference === "auto" && autoCollapseSuggested);
    useEffect(() => {
        if (!isMobileDrawer || typeof ResizeObserver === "undefined") return;
        const sidebar = sidebarRef.current;
        const header = sidebarHeaderRef.current;
        if (!sidebar || !header) return;
        // Native focus/scrollIntoView must leave controls below the sticky
        // header, including when text zoom or wrapping changes its height.
        const measure = () => {
            sidebar.style.scrollPaddingTop = `${header.getBoundingClientRect().height}px`;
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(header);
        return () => {
            observer.disconnect();
            sidebar.style.removeProperty("scroll-padding-top");
        };
    }, [isMobileDrawer]);
    // Always a sticky, explicit override of whatever "auto" currently
    // resolves to -- so reopening a sidebar the width-based logic collapsed
    // sticks even if the viewport hasn't changed.
    const toggleSidebarCollapsed = () => {
        setSidebarCollapsePreference(isSidebarCollapsed ? "expanded" : "collapsed");
    };
    // The settings panel is part of the *expanded* sidebar's account card, so
    // while the rail is collapsed there is nothing for a settings request to
    // open -- neither the rail's own account button nor "Back to settings"
    // arriving from a detail page as a deep link (lib/settingsNavigation.ts).
    // Expanding is what mounts the panel; the request waits for it in
    // lib/accountSettingsEvents.ts and is claimed on mount.
    const expandSidebarIfCollapsed = useCallback(() => {
        if (!isSidebarCollapsed || isMobileDrawer) return;
        setSidebarCollapsePreference("expanded");
    }, [isMobileDrawer, isSidebarCollapsed, setSidebarCollapsePreference]);
    useEffect(() => {
        window.addEventListener(
            ACCOUNT_SETTINGS_OPEN_EVENT,
            expandSidebarIfCollapsed
        );
        return () =>
            window.removeEventListener(
                ACCOUNT_SETTINGS_OPEN_EVENT,
                expandSidebarIfCollapsed
            );
    }, [expandSidebarIfCollapsed]);
    useEffect(() => {
        if (typeof window === "undefined") return;
        if (!parseSettingsDeepLink(window.location.search)) return;
        queueMicrotask(() => expandSidebarIfCollapsed());
        // Mount only: the deep link is a one-time request, and re-running it
        // would fight a visitor who collapsed the sidebar afterwards.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    const { t, lang } = useLanguage();
    const helpCopy = chatHelpCopy[lang];
    const toolsCopy = conversationToolsCopy[lang];
    const tooltipIdPrefix = useId();
    // UX-032. Ids so each trigger's `aria-controls` resolves to the popup it
    // actually opens.
    const helpMenuId = `${tooltipIdPrefix}-help-popup`;
    const conversationMenuId = `${tooltipIdPrefix}-conversation-actions`;
    const helpTooltipId = `${tooltipIdPrefix}-help`;
    const accountUsage = useUserUsage(!isGuestMode);
    const canShare =
        !isGuestMode && accountUsage?.limits.allowSharing !== false;
    const canDownload =
        !isGuestMode && accountUsage?.limits.allowDownloads !== false;
    const displayedPlan: UserPlan | "Guest" | null = isGuestMode ? "Guest" : accountUsage?.plan || null;
    // `items-start` and no `whitespace-nowrap`: a label past the panel's cap
    // wraps rather than scrolling, and the icon and any trailing crown sit on
    // the label's first line instead of floating to the vertical centre of a
    // two-line row. `text-left` because a wrapped line has a second edge and
    // the button's default centring would show it.
    const menuItemBase =
        "flex w-full items-start justify-between gap-2 rounded px-3 py-2 text-left text-sm transition-colors";

    const menuItemEnabled =
        "cursor-pointer text-zinc-900 hover:bg-zinc-100 hover:text-black dark:text-zinc-200 dark:hover:bg-zinc-800 dark:hover:text-white";

    // zinc-600 on zinc-900/50 was 2.29:1 -- a disabled item still has to be
    // readable enough to tell the user which action is unavailable.
    const menuItemDisabled =
        "cursor-not-allowed bg-zinc-100 text-zinc-500 dark:bg-zinc-900/50 dark:text-zinc-400";

    const organizerExpanded =
        sidebarTourStep !== null || organizerPreference === "expanded";

    const toggleOrganizer = () => {
        const nextPreference: OrganizerPreference = organizerExpanded ? "collapsed" : "expanded";
        localStorage.setItem(ORGANIZER_STORAGE_KEY, nextPreference);
        window.dispatchEvent(new Event(ORGANIZER_CHANGE_EVENT));
    };

    // `mt-[3px]` centres a 14px icon against the first 20px line of a wrapped
    // label, which `items-start` alone would leave sitting slightly high.
    const menuIconClass = "mt-[3px] h-3.5 w-3.5 shrink-0";
    const crownClass = "mt-[3px] h-3.5 w-3.5 shrink-0 text-amber-400";
    const normalizedSearch = searchQuery.trim().toLowerCase();
    /*
      Which conversations exist and which are locked, as one string. A lock or
      a deletion changes it, and an answer read under a different one may name
      or quote what the viewer can no longer open. So the answer is shown only
      while it matches -- a derivation, not a clearing effect, so it is gone in
      the same render the change arrives in -- and the effect below asks again.
    */
    const { data: searchSession } = useSession();
    const searchAccessSignature = [
        // Whose answer it is: an account switch changes this before the new
        // account's list arrives, so the previous account's hits are never
        // drawn against it.
        searchSession?.user?.id ?? "anonymous",
        ...conversations.map(
            (conversation) =>
                `${conversation.id}:${conversation.isLocked ? 1 : 0}:${conversation.sourceState ?? "-"}`
        ),
    ].join(",");
    // Lapsed grants are handled by the timer below, which drops the access the
    // answer was read under; a render cannot read the clock.
    const messageSearchCurrent = messageSearchAccess === searchAccessSignature;
    const visibleMessageSearchResults = messageSearchCurrent ? messageSearchResults : [];
    const visibleMessageSearchMeta = messageSearchCurrent
        ? messageSearchMeta
        : { truncated: false, sourceTimedOut: false };
    const messageMatchedIds = new Set(visibleMessageSearchResults.map((result) => result.conversationId));
    const getConversationProjectId = (conversation: Conversation) =>
        Object.prototype.hasOwnProperty.call(conversationProjectOverrides, conversation.id)
            ? conversationProjectOverrides[conversation.id]
            : conversation.projectId || null;
    /*
      Archived conversations are listed under their own filter and nowhere else
      in the list: not in the default view, the date groups, the pinned section
      or any other filter. Their pin is kept, so one restored comes back pinned.
    */
    const showingArchived = conversationFilter === "archived";
    const liveConversations = conversations.filter((conversation) => conversation.archived !== true);
    const archivedCount = conversations.length - liveConversations.length;
    const filteredConversations = (showingArchived
        ? conversations.filter((conversation) => conversation.archived === true)
        : liveConversations
    ).filter((conversation) => {
        const matchesSearch =
            !normalizedSearch ||
            conversation.title.toLowerCase().includes(normalizedSearch) ||
            messageMatchedIds.has(conversation.id);
        const matchesFilter =
            conversationFilter === "all" ||
            showingArchived ||
            (conversationFilter === "locked" && conversation.isLocked) ||
            (conversationFilter === "shared" && conversation.shareEnabled) ||
            (conversationFilter === "comparison" && conversationModelCount(conversation) > 1) ||
            (conversationFilter.startsWith("project:") &&
                getConversationProjectId(conversation) === conversationFilter.slice("project:".length)) ||
            (conversationFilter.startsWith("model:") &&
                conversation.kind !== "image" &&
                (conversation.selectedModels ?? []).includes(
                    conversationFilter.slice("model:".length)
                ));

        return matchesSearch && matchesFilter;
    }).sort((a, b) =>
        // Pinned first, and nothing else: the list already arrives newest-first.
        // Favourites used to be a second key here, doing pinning's job under a
        // second name with no filter of its own, so nobody could tell the two
        // apart. Removed rather than kept as a quieter duplicate.
        showingArchived
            ? 0
            : Number(pinnedConversationIds.includes(b.id)) -
              Number(pinnedConversationIds.includes(a.id))
    );

    useEffect(() => {
        if (isGuestMode || normalizedSearch.length < 2) {
            const timer = window.setTimeout(() => {
                setMessageSearchResults([]);
                setMessageSearchMeta({ truncated: false, sourceTimedOut: false });
                setShowAllMessageMatches(false);
                setMessageSearchFailed(false);
            }, 0);
            return () => window.clearTimeout(timer);
        }
        const controller = new AbortController();
        const readUnder = searchAccessSignature;
        const timer = window.setTimeout(() => {
            void fetch(`/api/conversations/search?q=${encodeURIComponent(searchQuery.trim())}`, {
                signal: controller.signal,
                cache: "no-store",
                headers: displayTimeZoneHeaders(),
            })
                .then(async (response) => {
                    if (response.ok) return response.json();
                    // A refusal is not an empty answer. The held results are
                    // dropped (they may rest on grants this refusal cannot
                    // confirm) and the reason is said on screen; a rate limit
                    // also says when it will accept another.
                    const retryAfter = Number(response.headers.get("Retry-After"));
                    await discardResponseBody(response);
                    setMessageSearchAccess(null);
                    setMessageSearchValidUntil(null);
                    setMessageSearchFailed(true);
                    if (response.status === 429 && Number.isFinite(retryAfter) && retryAfter > 0) {
                        window.setTimeout(
                            () => setMessageSearchExpiries((count) => count + 1),
                            Math.min(retryAfter, 120) * 1_000
                        );
                    }
                    return null;
                })
                .then((data) => {
                    if (data === null) return;
                    setMessageSearchFailed(false);
                    const validUntil =
                        typeof data.validUntil === "string" ? Date.parse(data.validUntil) : NaN;
                    if (Number.isFinite(validUntil) && validUntil - SEARCH_GRANT_MARGIN_MS <= Date.now()) {
                        // Lapsed (or about to) before it could be drawn: never
                        // shown. Asked again only once the grant has actually
                        // lapsed -- before then the server would return the
                        // same answer, and re-asking at once would spin.
                        setMessageSearchAccess(null);
                        setMessageSearchValidUntil(validUntil);
                        return;

                    }
                    setMessageSearchResults(Array.isArray(data.results) ? data.results : []);
                    setMessageSearchMeta({
                        truncated: data.truncated === true,
                        // Said on screen whenever it happened, so a short list is
                        // never read as "the originals had nothing".
                        sourceTimedOut: data.sourceSearch === "timed_out",
                    });
                    setShowAllMessageMatches(false);
                    setMessageSearchAccess(readUnder);
                    setMessageSearchValidUntil(Number.isFinite(validUntil) ? validUntil : null);
                })
                .catch(() => {});
        }, 250);
        return () => {
            window.clearTimeout(timer);
            controller.abort();
        };
    }, [isGuestMode, normalizedSearch.length, searchQuery, searchAccessSignature, messageSearchExpiries]);

    useEffect(() => {
        if (messageSearchValidUntil === null) return;
        const lapseAt = messageSearchValidUntil;
        // Hidden early by a margin, so ordinary timer latency cannot keep a
        // lapsed excerpt on screen.
        const hide = () => setMessageSearchAccess(null);
        // Asked again just after the grant has really lapsed, once.
        const reask = () => {
            setMessageSearchAccess(null);
            setMessageSearchValidUntil(null);
            setMessageSearchExpiries((count) => count + 1);
        };
        const hideTimer = window.setTimeout(
            hide,
            Math.max(0, lapseAt - SEARCH_GRANT_MARGIN_MS - Date.now())
        );
        const reaskTimer = window.setTimeout(
            reask,
            Math.max(0, lapseAt + SEARCH_REASK_DELAY_MS - Date.now())
        );
        // A throttled or suspended tab runs its timers late, so the clock is
        // checked again the moment the page is seen.
        const recheck = () => {
            const now = Date.now();
            if (now >= lapseAt + SEARCH_REASK_DELAY_MS) reask();
            else if (now >= lapseAt - SEARCH_GRANT_MARGIN_MS) hide();
        };
        document.addEventListener("visibilitychange", recheck);
        window.addEventListener("pageshow", recheck);
        window.addEventListener("focus", recheck);
        return () => {
            window.clearTimeout(hideTimer);
            window.clearTimeout(reaskTimer);
            document.removeEventListener("visibilitychange", recheck);
            window.removeEventListener("pageshow", recheck);
            window.removeEventListener("focus", recheck);
        };
    }, [messageSearchValidUntil]);

    useEffect(() => {
        if (!showHelpMenu) return;
        const closeOnOutsideClick = (event: PointerEvent) => {
            if (!helpMenuRef.current?.contains(event.target as Node)) {
                setShowHelpMenu(false);
            }
        };
        const closeOnEscape = (event: KeyboardEvent) => {
            if (event.key !== "Escape") return;
            setShowHelpMenu(false);
            // A disclosure that swallows focus on close strands the keyboard
            // user at the top of the document.
            helpMenuRef.current
                ?.querySelector<HTMLElement>('[data-testid="sidebar-help-button"]')
                ?.focus();
        };
        // The popup renders after the trigger, but the first control still has
        // to be reachable without hunting for it.
        const frame = requestAnimationFrame(() => {
            helpMenuPanelRef.current
                ?.querySelector<HTMLElement>(
                    'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
                )
                ?.focus();
        });
        document.addEventListener("pointerdown", closeOnOutsideClick);
        document.addEventListener("keydown", closeOnEscape);
        return () => {
            cancelAnimationFrame(frame);
            document.removeEventListener("pointerdown", closeOnOutsideClick);
            document.removeEventListener("keydown", closeOnEscape);
        };
    }, [showHelpMenu]);

    useEffect(() => {
        if (!showProjectForm && !editingProjectId && !deleteProjectArmedId) return;

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            setShowProjectForm(false);
            setProjectName("");
            setEditingProjectId(null);
            setEditingProjectName("");
            setDeleteProjectArmedId(null);
        };

        document.addEventListener("keydown", handleKeyDown);
        return () => document.removeEventListener("keydown", handleKeyDown);
    }, [deleteProjectArmedId, editingProjectId, showProjectForm]);

    // UX-018. The armed state used to persist until the next click anywhere,
    // long after the confirming toast had self-dismissed at 3.2s -- so a second
    // click minutes later still deleted. It disarms itself just after the toast
    // goes, and the timer is cleared on unmount and on re-arm.
    useEffect(() => {
        if (!deleteProjectArmedId) return;
        const timer = window.setTimeout(
            () => setDeleteProjectArmedId(null),
            DELETE_ARM_TIMEOUT_MS
        );
        return () => window.clearTimeout(timer);
    }, [deleteProjectArmedId]);

    useEffect(() => {
        const timer = window.setTimeout(
            () => setDayTick((value) => value + 1),
            millisecondsUntilNextDay()
        );
        return () => window.clearTimeout(timer);
    }, [dayTick]);

    /*
      Pinning, which is the account's for a signed-in reader and the browser's
      for a guest.

      A guest's conversations live in this browser, so their pins do too. An
      account's pin is server state, and the whole write protocol -- optimistic
      row, ordered queue, versioned write, conflict and failure handling --
      lives in `lib/conversationPinStore.ts`, where it is tested against a fake
      server that can apply a write late. What stays here is only the wire.

      Old local pins are not migrated on load. Reading them is free and writing
      them is a change nobody asked for on a page they only opened, so they are
      read alongside the server's answer and settle server-side the next time
      that conversation is toggled.
    */
    const pinTransport: PinTransport = async ({ id, pinned, seq, ownerId }) => {
        let response: Response;
        try {
            response = await fetch(`/api/conversations/${id}/pin`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                // `seq` is this tap's place in order: the server applies it
                // only over an older one, so no request can land over a later
                // tap. `ownerId` lets it refuse a write made before a sign-out
                // and sent after it.
                //
                // Deliberately no timeout. A slow request is not a failed one,
                // and it cannot land over a later tap anyway -- so abandoning it
                // would only report a failure that may not have happened.
                body: JSON.stringify({ pinned, seq, ownerId }),
            });
        } catch {
            return { kind: "failed" };
        }

        if (response.status === 404) {
            await discardResponseBody(response);
            return { kind: "gone" };
        }
        if (response.ok || response.status === 409) {
            const body = (await response.json().catch(() => null)) as {
                code?: unknown;
                pinned?: unknown;
                pinSeq?: unknown;
            } | null;
            // A 409 that is not a supersession -- the account changed -- is a
            // refusal: nothing was written and there is no state to adopt.
            if (response.status === 409 && body?.code !== "PIN_SUPERSEDED") {
                return { kind: "refused" };
            }
            if (typeof body?.pinned !== "boolean" || typeof body?.pinSeq !== "number") {
                return { kind: "failed" };
            }
            return {
                kind: response.ok ? "applied" : "superseded",
                pinned: body.pinned,
                seq: body.pinSeq,
            };
        }
        await discardResponseBody(response);
        // A 4xx was refused before any write. A 5xx is an answer about nothing.
        return response.status >= 500 ? { kind: "failed" } : { kind: "refused" };
    };

    /*
      Archive or restore, through the request a selection uses
      (POST /api/conversations/bulk). Not optimistic: the row moves when the
      page's refreshed list arrives, so the list only ever shows what the server
      holds. The pin columns are not written, so the pin store is not involved.
    */
    const changeArchived = async (ids: string[], archived: boolean) => {
        const answer = await requestConversationSelection(archived ? "archive" : "unarchive", ids);
        if (!answer.ok) {
            dispatchAppToast(toolsCopy.archiveFailed, "error");
            return null;
        }
        announceConversationsChanged();
        return answer.result;
    };
    const archiveOne = async (id: string, archived: boolean) => {
        const result = await changeArchived([id], archived);
        if (result && result.done.length > 0) {
            dispatchAppToast(archived ? toolsCopy.archivedToast : toolsCopy.unarchivedToast, "success");
        }
    };

    const togglePinned = (id: string) => {
        const shouldPin = !pinnedConversationIds.includes(id);
        if (isGuestMode) {
            toggleLegacyPin(id);
            return;
        }
        // The row exactly as it is on screen now. The list's sequence otherwise
        // reaches the store in an effect that runs after painting, and a tap in
        // that gap would be issued below the state the reader was looking at.
        const row = conversations.find((conversation) => conversation.id === id);
        void requestPin({
            id,
            pinned: shouldPin,
            identity: pinIdentity,
            ownerId: pinSession?.user?.id ?? null,
            transport: pinTransport,
            seen: row ? { id, pinned: row.pinned === true, pinSeq: row.pinSeq } : undefined,
        });
    };
    useEffect(() => {
        if (isGuestMode) {
            const timer = window.setTimeout(() => setProjects([]), 0);
            return () => window.clearTimeout(timer);
        }
        const controller = new AbortController();
        void fetch("/api/projects", {
            cache: "no-store",
            signal: controller.signal,
        })
            .then((response) =>
                response.ok
                    ? response.json()
                    : discardResponseBody(response).then(() => ({ projects: [] }))
            )
            .then((data) => {
                const nextProjects = Array.isArray(data.projects)
                    ? data.projects
                        .map((item: unknown) => {
                            const project = item as { id?: unknown; name?: unknown; conversationCount?: unknown; contextEnabled?: unknown; archivedAt?: unknown };
                            return typeof project.id === "string" && typeof project.name === "string"
                                ? {
                                    id: project.id,
                                    name: project.name.slice(0, 32),
                                    conversationCount:
                                        typeof project.conversationCount === "number"
                                            ? project.conversationCount
                                            : undefined,
                                    contextEnabled: project.contextEnabled === true,
                                    archived: typeof project.archivedAt === "string",
                                }
                                : null;
                        })
                        .filter((item: ConversationProject | null): item is ConversationProject => Boolean(item))
                    : [];
                setProjects(nextProjects);
            })
            .catch(() => {});
        return () => controller.abort();
    }, [isGuestMode, projectsRefreshTick]);

    useEffect(() => {
        const refresh = () => setProjectsRefreshTick((tick) => tick + 1);
        const moved = (event: Event) => {
            const detail = (event as CustomEvent<ConversationProjectChangedDetail>).detail;
            if (!detail?.conversationId) return;
            setConversationProjectOverrides((current) => ({ ...current, [detail.conversationId]: detail.projectId }));
            refresh();
        };
        window.addEventListener(PROJECT_CHANGED_EVENT, refresh);
        window.addEventListener(CONVERSATION_PROJECT_CHANGED_EVENT, moved);
        return () => {
            window.removeEventListener(PROJECT_CHANGED_EVENT, refresh);
            window.removeEventListener(CONVERSATION_PROJECT_CHANGED_EVENT, moved);
        };
    }, []);

    const createProject = async () => {
        const name = projectName.trim().slice(0, 32);
        if (!name || isCreatingProject) return;
        setIsCreatingProject(true);
        try {
            const response = await fetch("/api/projects", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ name }),
            });
            if (!response.ok) {
                await discardResponseBody(response);
                dispatchAppToast(t("sidebar.projectRenameFailed"), "error");
                return;
            }
            const project = (await response.json()) as ConversationProject;
            if (!project?.id || !project?.name) {
                dispatchAppToast(t("sidebar.projectRenameFailed"), "error");
                return;
            }
            setProjects((current) => [project, ...current.filter((item) => item.id !== project.id)]);
            setProjectName("");
            setShowProjectForm(false);
            setConversationFilter(`project:${project.id}`);
        } catch {
            dispatchAppToast(t("sidebar.projectRenameFailed"), "error");
        } finally {
            setIsCreatingProject(false);
        }
    };

    const startProjectRename = (project: ConversationProject) => {
        setEditingProjectId(project.id);
        setEditingProjectName(project.name);
        setDeleteProjectArmedId(null);
    };

    const renameProject = async (projectId: string) => {
        if (renamingProjectId) return;
        const name = editingProjectName.trim().slice(0, 32);
        if (!name) return;
        const currentProject = projects.find((project) => project.id === projectId);
        if (currentProject?.name === name) {
            setEditingProjectId(null);
            setEditingProjectName("");
            return;
        }
        const previousProjects = projects;
        setProjects((current) =>
            current.map((project) =>
                project.id === projectId ? { ...project, name } : project
            )
        );
        setRenamingProjectId(projectId);
        try {
            const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                cache: "no-store",
                body: JSON.stringify({ name }),
            });
            if (!response.ok) {
                await discardResponseBody(response);
                setProjects(previousProjects);
                dispatchAppToast(t("sidebar.projectRenameFailed"), "error");
                return;
            }
            const project = (await response.json()) as ConversationProject;
            if (!project?.id || !project?.name) {
                setProjects(previousProjects);
                dispatchAppToast(t("sidebar.projectRenameFailed"), "error");
                return;
            }
            setProjects((current) =>
                current.map((item) => (item.id === project.id ? { ...item, ...project } : item))
            );
            setEditingProjectId(null);
            setEditingProjectName("");
        } catch {
            setProjects(previousProjects);
            dispatchAppToast(t("sidebar.projectRenameFailed"), "error");
        } finally {
            setRenamingProjectId(null);
        }
    };

    const deleteProject = async (projectId: string) => {
        if (deleteProjectArmedId !== projectId) {
            setDeleteProjectArmedId(projectId);
            dispatchAppToast(t("sidebar.projectDeleteConfirm"), "info");
            return;
        }
        setDeleteProjectArmedId(null);
        // A project holding materials or memories is deleted only after its own
        // confirmation (what will be lost, with the counts), which lives in the
        // workspace's settings. The one-tap arm above is for empty folders.
        if (onOpenProjectWorkspace) {
            try {
                const plan = await loadProjectDeletionPlan(webProjectWorkspaceClient(), projectId);
                if (plan.needsConfirmation) {
                    dispatchAppToast(t("projectWorkspace.sidebar.confirmInSettings"), "info");
                    onOpenProjectWorkspace({ kind: "project", projectId, tab: "settings" });
                    return;
                }
            } catch {
                dispatchAppToast(t("sidebar.projectDeleteFailed"), "error");
                return;
            }
        }
        const previousProjects = projects;
        setProjects((current) => current.filter((project) => project.id !== projectId));
        setConversationProjectOverrides((current) => {
            const next = { ...current };
            conversations.forEach((conversation) => {
                if (getConversationProjectId(conversation) === projectId) {
                    next[conversation.id] = null;
                }
            });
            return next;
        });
        if (conversationFilter === `project:${projectId}`) {
            setConversationFilter("all");
        }
        const response = await fetch(`/api/projects/${projectId}`, {
            method: "DELETE",
        });
        await discardResponseBody(response);
        if (!response.ok) {
            setProjects(previousProjects);
            dispatchAppToast(t("sidebar.projectDeleteFailed"), "error");
            return;
        }
        if (activeProjectWorkspaceId === projectId) onOpenProjectWorkspace?.(null);
    };

    const setConversationProject = async (conversationId: string, projectId: string | null) => {
        const conversation = conversations.find(
            (item) => item.id === conversationId
        );
        const previousProjectId =
            conversation?.projectId || null;
        setConversationProjectOverrides((current) => ({
            ...current,
            [conversationId]: projectId,
        }));
        const response = await fetch(`/api/conversations/${conversationId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ projectId }),
        });
        await discardResponseBody(response);
        if (!response.ok) {
            setConversationProjectOverrides((current) => ({
                ...current,
                [conversationId]: previousProjectId,
            }));
            return;
        }
        announceConversationProjectChanged({ conversationId, projectId });
        if (projectId && projectId !== previousProjectId) {
            const enabledModelCount = (conversation?.selectedModels || []).filter(
                (modelId) =>
                    !(conversation?.disabledPanels || []).includes(modelId)
            ).length;
            trackProductEvent("conversation_saved", enabledModelCount, {
                conversation_mode: "account",
            });
        }
        setProjects((current) =>
            current.map((project) => {
                const wasPrevious = previousProjectId === project.id;
                const isNext = projectId === project.id;
                if (!wasPrevious && !isNext) return project;
                const delta = Number(isNext) - Number(wasPrevious);
                return {
                    ...project,
                    conversationCount:
                        typeof project.conversationCount === "number"
                            ? Math.max(project.conversationCount + delta, 0)
                            : project.conversationCount,
                };
            })
        );
    };

    /*
      The models this account's conversations are set to run, most used first.

      Built from the list already on screen rather than from the catalogue: a
      filter offering a model no conversation uses is a row that always answers
      "nothing here", which is not a filter but a dead end. Image conversations
      are excluded -- their model is fixed by the image layer and their rows say
      so already.
    */
    const modelFilterOptions = (() => {
        const counts = new Map<string, number>();
        for (const conversation of liveConversations) {
            if (conversation.kind === "image") continue;
            for (const modelId of conversation.selectedModels ?? []) {
                counts.set(modelId, (counts.get(modelId) ?? 0) + 1);
            }
        }
        return [...counts.entries()]
            .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
            .map(([modelId, count]) => ({ modelId, count }));
    })();
    const modelFilterLabel = (modelId: string) =>
        AVAILABLE_MODELS.find((model) => model.id === modelId)?.name ?? modelId;

    const projectText = (projectId: string) =>
        projects.find((project) => project.id === projectId)?.name || t("sidebar.uncategorizedProject");

    /*
      Pinned first, then one header per date.

      Only when the list is showing everything. A filter already narrows the
      list to one answer, and date headers over a filtered list fragment it into
      groups of one -- more chrome than rows. The pinned section stays either
      way: it is where a pinned conversation lives, not a view of the dates.
    */
    const showDateHeaders = conversationFilter === "all" && !normalizedSearch;
    const groupedConversations = partitionConversationRows(
        filteredConversations.map((conversation) => ({
            conversation,
            id: conversation.id,
            updatedAt: conversation.updatedAt ?? conversation.createdAt ?? null,
            // An archived conversation keeps its pin but is not drawn as pinned.
            pinned: !showingArchived && pinnedConversationIds.includes(conversation.id),
        }))
        // No `now` argument: the clock is read inside the grouping rather than
        // in this render, which has to stay pure. `dayTick` is what brings the
        // component back at midnight so that read happens again.
    );
    /*
      What selection mode acts on: the rows drawn right now. A collapsed pinned
      section draws none, so "select all shown" leaves those alone.
    */
    const selectableIds = [
        ...(isPinnedCollapsed ? [] : groupedConversations.pinned.map((row) => row.id)),
        ...groupedConversations.groups.flatMap((group) => group.conversations.map((row) => row.id)),
    ];
    const selectedVisibleIds = selectedIds.filter((id) => selectableIds.includes(id));
    const endSelection = () => {
        setSelectionMode(false);
        setSelectedIds([]);
    };
    const toggleSelected = (id: string) => {
        if (selectedVisibleIds.includes(id)) {
            setSelectedIds(selectedVisibleIds.filter((selected) => selected !== id));
            return;
        }
        if (selectedVisibleIds.length >= CONVERSATION_SELECTION_LIMIT) {
            dispatchAppToast(interpolateSidebarCopy(toolsCopy.selectionLimit, { limit: CONVERSATION_SELECTION_LIMIT }), "info");
            return;
        }
        setSelectedIds([...selectedVisibleIds, id]);
    };
    const selectAllShown = () => {
        const next = [...new Set([...selectedVisibleIds, ...selectableIds])];
        if (next.length > CONVERSATION_SELECTION_LIMIT) {
            dispatchAppToast(interpolateSidebarCopy(toolsCopy.selectionLimit, { limit: CONVERSATION_SELECTION_LIMIT }), "info");
        }
        setSelectedIds(next.slice(0, CONVERSATION_SELECTION_LIMIT));
    };
    const archiveSelection = async () => {
        const ids = selectedVisibleIds;
        if (ids.length === 0 || bulkBusy) return;
        setBulkBusy(true);
        const result = await changeArchived(ids, !showingArchived);
        setBulkBusy(false);
        if (!result) return;
        dispatchAppToast(
            interpolateSidebarCopy(showingArchived ? toolsCopy.unarchivedManyToast : toolsCopy.archivedManyToast, {
                count: result.done.length,
            }),
            "success"
        );
        endSelection();
    };
    /*
      One request for the whole selection, which the server answers with what
      it deleted and what it left -- a locked conversation this browser has not
      unlocked is skipped, never deleted unseen. The skipped rows stay selected
      so the reader can see which they were.
    */
    const deleteSelection = async () => {
        const ids = selectedVisibleIds;
        if (ids.length === 0 || bulkBusy) return;
        setBulkBusy(true);
        const answer = await requestConversationSelection("delete", ids);
        setBulkBusy(false);
        if (!answer.ok) {
            // A 429 is the bulk-delete budget it shares with delete-all, not a
            // failure a retry right now would fix.
            dispatchAppToast(answer.status === 429 ? toolsCopy.deleteLimitReached : toolsCopy.bulkFailed, "error");
            return;
        }
        const deleted = answer.result.done;
        const locked = answer.result.skipped.filter((entry) => entry.reason === "locked").map((entry) => entry.id);
        if (deleted.length > 0) announceConversationsChanged({ deletedIds: deleted });
        dispatchAppToast(
            [
                deleted.length > 0 ? interpolateSidebarCopy(toolsCopy.deletedToast, { count: deleted.length }) : "",
                locked.length > 0 ? interpolateSidebarCopy(toolsCopy.skippedLocked, { count: locked.length }) : "",
            ]
                .filter(Boolean)
                .join(" ") || toolsCopy.bulkFailed,
            locked.length > 0 || deleted.length === 0 ? "info" : "success"
        );
        if (locked.length > 0) setSelectedIds(locked);
        else endSelection();
    };
    useEffect(() => {
        if (!selectionMode) return;
        // Escape ends selection, and only that: caught before the drawer's own
        // Escape so the drawer stays open. The delete confirmation owns its keys.
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== "Escape" || event.defaultPrevented) return;
            if (document.querySelector('[data-testid="sidebar-bulk-delete-dialog"]')) return;
            event.preventDefault();
            event.stopPropagation();
            setSelectionMode(false);
            setSelectedIds([]);
        };
        document.addEventListener("keydown", onKeyDown, true);
        return () => document.removeEventListener("keydown", onKeyDown, true);
    }, [selectionMode]);

    const dateBucketLabel = (bucket: ConversationDateBucket) =>
        bucket === "today"
            ? t("sidebar.dateToday")
            : bucket === "yesterday"
              ? t("sidebar.dateYesterday")
              : bucket === "lastSevenDays"
                ? t("sidebar.dateLastSevenDays")
                : t("sidebar.dateOlder");

    const activeOrganizerSummary = (() => {
        if (conversationFilter === "locked") return helpCopy.lockedFilter;
        if (conversationFilter === "shared") return helpCopy.sharedFilter;
        if (conversationFilter === "comparison") return t("sidebar.comparisonFilter");
        if (conversationFilter === "archived") return toolsCopy.archived;
        if (conversationFilter.startsWith("model:")) {
            return modelFilterLabel(conversationFilter.slice("model:".length));
        }
        if (conversationFilter.startsWith("project:")) {
            return projectText(conversationFilter.slice("project:".length));
        }
        return t("sidebar.organizerNoFilter");
    })();

    const closeConversationMenu = useCallback(() => {
        setOpenMenuId(null);
        setConversationMenuPosition(null);
        conversationMenuAnchorRef.current = null;
    }, []);

    const toggleConversationMenu = (conversationId: string, anchor: HTMLButtonElement) => {
        if (openMenuId === conversationId) {
            closeConversationMenu();
            return;
        }

        const viewportPadding = 8;
        const menuGap = 4;
        const anchorRect = anchor.getBoundingClientRect();
        const availableBelow = Math.max(
            0,
            window.innerHeight - anchorRect.bottom - menuGap - viewportPadding
        );
        const availableAbove = Math.max(
            0,
            anchorRect.top - menuGap - viewportPadding
        );
        const preferredMenuHeight = Math.min(360, window.innerHeight - viewportPadding * 2);
        const placement =
            availableBelow >= preferredMenuHeight || availableBelow >= availableAbove
                ? "below"
                : "above";
        const availableHeight = placement === "below" ? availableBelow : availableAbove;

        // Anchored by its right edge rather than its left, which is what lets
        // the width stop being a number this function has to know. Pinning
        // `left` meant computing `anchorRect.right - width`, so the content
        // could never be the thing that decided the width; pinning `right`
        // asks only where the trigger is. CSS then clamps: the panel grows
        // leftwards as far as its content wants and no further than the
        // viewport allows.
        //
        // The ceiling is therefore the room to the left of the trigger, and in
        // the 320px sidebar that is about 296px rather than the 352px a wider
        // cap would suggest. Codex's UX review preferred letting a wide menu
        // shift right over the chat column to reach 352; it is not taken here
        // because a shift either displaces every short menu too, or needs a
        // measure-then-reposition pass, and 352 does not save the Korean
        // labels from wrapping anyway (they want about 390). Wrapping is the
        // accepted answer for those two rows; this only decides how often.
        const right = Math.max(viewportPadding, window.innerWidth - anchorRect.right);
        const maxWidth = Math.max(
            MENU_MIN_WIDTH,
            window.innerWidth - right - viewportPadding
        );

        conversationMenuAnchorRef.current = anchor;
        setConversationMenuPosition({
            maxHeight: availableHeight,
            maxWidth,
            placement,
            right,
            verticalOffset:
                placement === "below"
                    ? anchorRect.bottom + menuGap
                    : window.innerHeight - anchorRect.top + menuGap,
        });
        setOpenMenuId(conversationId);
    };

    const startSidebarTour = () => {
        setShowHelpMenu(false);
        setSidebarTourStep(0);
        trackProductEvent("sidebar_tour_started");
    };

    const skipSidebarTour = () => {
        localStorage.setItem(SIDEBAR_TOUR_STORAGE_KEY, "skipped");
        setSidebarTourStep(null);
        trackProductEvent("sidebar_tour_skipped");
    };

    const advanceSidebarTour = () => {
        if (sidebarTourStep === null) return;
        if (sidebarTourStep < helpCopy.tourSteps.length - 1) {
            setSidebarTourStep(sidebarTourStep + 1);
            return;
        }
        localStorage.setItem(SIDEBAR_TOUR_STORAGE_KEY, "completed");
        setSidebarTourStep(null);
        trackProductEvent("sidebar_tour_completed");
    };

    useEffect(() => {
        function handleClickOutside(event: MouseEvent) {
            const target = event.target as HTMLElement;
            if (!target.closest('.context-menu-wrapper')) {
                closeConversationMenu();
            }
        }
        document.addEventListener("mousedown", handleClickOutside);
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, [closeConversationMenu]);

    useEffect(() => {
        if (!openMenuId) return;

        const closeOnEscape = (event: KeyboardEvent) => {
            if (event.key !== "Escape") return;
            const anchor = conversationMenuAnchorRef.current;
            closeConversationMenu();
            requestAnimationFrame(() => anchor?.focus());
        };
        const closeOnViewportChange = (event: Event) => {
            const target = event.target;
            if (target instanceof Node && conversationMenuPanelRef.current?.contains(target)) {
                return;
            }
            closeConversationMenu();
        };

        // UX-032. This panel is portalled to the end of <body>, so before this
        // the next Tab after opening it went to whatever followed the trigger
        // in the sidebar -- the menu was on screen beside the row and nowhere
        // near it in the tab order. Escape already returned focus to the
        // anchor; this is the other half.
        const frame = requestAnimationFrame(() => {
            conversationMenuPanelRef.current
                ?.querySelector<HTMLElement>('button:not([disabled])')
                ?.focus();
        });

        document.addEventListener("keydown", closeOnEscape);
        document.addEventListener("scroll", closeOnViewportChange, true);
        window.addEventListener("resize", closeOnViewportChange);
        return () => {
            cancelAnimationFrame(frame);
            document.removeEventListener("keydown", closeOnEscape);
            document.removeEventListener("scroll", closeOnViewportChange, true);
            window.removeEventListener("resize", closeOnViewportChange);
        };
    }, [closeConversationMenu, openMenuId]);

    if (isSidebarCollapsed && !isMobileDrawer) {
        return (
            <aside
                data-testid="chat-sidebar-rail"
                className="relative hidden h-full w-16 shrink-0 select-none flex-col items-center border-r border-zinc-200 bg-zinc-50 py-3 dark:border-zinc-800 dark:bg-zinc-950 md:flex"
            >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white ring-1 ring-zinc-200 shadow-sm dark:ring-zinc-800">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                        src="/tomverse-logo.png"
                        alt="Tomverse"
                        className="h-full w-full object-cover"
                    />
                </span>
                <button
                    type="button"
                    data-testid="sidebar-expand-button"
                    onClick={toggleSidebarCollapsed}
                    title={t("sidebar.expand")}
                    aria-label={t("sidebar.expand")}
                    className="mt-4 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-zinc-500 transition hover:bg-zinc-200/70 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-white"
                >
                    <PanelLeftOpen className="h-5 w-5" aria-hidden="true" />
                </button>
                <NewConversationLauncher
                    variant="rail"
                    onNewChat={onNewChat}
                    onNewImage={onNewImage ?? null}
                    imageLock={imageLock ?? null}
                    onLockedImageClick={onLockedImageClick}
                />
                <button
                    type="button"
                    onClick={toggleSidebarCollapsed}
                    title={t("sidebar.title")}
                    aria-label={t("sidebar.title")}
                    className="mt-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-zinc-500 transition hover:bg-zinc-200/70 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-white"
                >
                    <Search className="h-4 w-4" aria-hidden="true" />
                </button>
                <div className="mt-auto w-8 border-t border-zinc-200 pt-3 dark:border-zinc-800">
                    <SidebarAccountRailButton
                        accountUsage={accountUsage}
                        currentProduct={currentProduct}
                    />
                </div>
            </aside>
        );
    }

    return (
        <>
        <aside
            ref={sidebarRef}
            data-testid="chat-sidebar"
            // SHORT-VIEWPORT-001: in the drawer the sidebar is also the scroll
            // owner of last resort. Its fixed chrome plus the conversation
            // list's floor plus the account footer need ~658px, so on anything
            // shorter the footer used to overflow the panel with no scroll path
            // to it at all -- the list was the only scroller and does not
            // contain the footer. Desktop keeps its own overflow untouched.
            className={`relative flex h-full w-full shrink-0 select-none flex-col border-r border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-950 ${isMobileDrawer ? "overflow-y-auto overscroll-contain" : "md:w-80"}`}
        >

            {/*
              Sticky in the drawer so the panel-anchored close button (which
              floats over this row and is why it reserves pr-16) never comes to
              rest on top of a scrolled conversation row or the search field.
              z-30 because conversation rows are themselves z-10 (z-20 with
              their menu open): at an equal z the later rows painted over this
              header and the help popover inside it, covering Build info's
              copy button on a 390x844 phone.
            */}
            <div ref={sidebarHeaderRef} className={`${isMobileDrawer ? "sticky top-0 z-30 flex-wrap bg-zinc-50 p-3 pr-16 dark:bg-zinc-950" : "p-4"} border-b border-zinc-200 dark:border-zinc-800 flex items-center gap-2.5`}>
                <span className={`flex items-center justify-center overflow-hidden rounded-xl bg-white ring-1 ring-zinc-200 shadow-sm dark:ring-zinc-800 ${isMobileDrawer ? "h-8 w-8 shrink-0" : "h-9 w-9"}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                        src="/tomverse-logo.png"
                        alt="Tomverse"
                        className="h-full w-full object-cover"
                    />
                </span>
                {/*
                  UX-028. A heading on the desktop shell, where this sidebar is
                  the page's own chrome, and plain text inside the mobile
                  drawer, where it is not: the drawer is a dialog, and an <h1>
                  inside it would be the page's only top-level heading while
                  being unreachable until the dialog is opened. The mobile shell
                  carries its own <h1> instead.
                */}
                {isMobileDrawer ? (
                    <p className="text-zinc-800 dark:text-zinc-100">
                        <TomverseWordmark />
                    </p>
                ) : (
                    <h1 className="text-zinc-800 dark:text-zinc-100">
                        <TomverseWordmark />
                    </h1>
                )}
                <BuildStagingBadge />
                <div className="ml-auto flex items-center gap-1">
                {!isMobileDrawer && (
                    <button
                        type="button"
                        data-testid="sidebar-collapse-button"
                        onClick={toggleSidebarCollapsed}
                        title={t("sidebar.collapse")}
                        aria-label={t("sidebar.collapse")}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-full text-zinc-500 transition hover:bg-blue-50 hover:text-blue-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-zinc-400 dark:hover:bg-blue-950/50 dark:hover:text-blue-300"
                    >
                        <PanelLeftClose className="h-5 w-5" aria-hidden="true" />
                    </button>
                )}
                <span ref={helpMenuRef} className="group/help relative inline-flex">
                    <button
                        ref={helpButtonRef}
                        type="button"
                        aria-label={t("sidebar.helpAndGuides")}
                        aria-describedby={helpTooltipId}
                        aria-expanded={showHelpMenu}
                        // UX-032. `aria-haspopup="menu"` promised a menu's
                        // keyboard model -- arrow keys between items, Tab out,
                        // one roving stop -- that this popup never implemented,
                        // and its content (a section heading, an expandable
                        // build-info panel) is not permitted inside `menu`
                        // anyway. It is a disclosure, and now says so.
                        aria-haspopup="true"
                        aria-controls={showHelpMenu ? helpMenuId : undefined}
                        data-testid="sidebar-help-button"
                        onClick={() => {
                            setShowHelpMenu((current) => !current);
                            trackProductEvent("help_opened", 0, {
                                help_source: "sidebar_header",
                                help_topic: "workspace",
                            });
                        }}
                        className={`inline-flex items-center justify-center rounded-full text-zinc-500 transition hover:bg-blue-50 hover:text-blue-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-zinc-400 dark:hover:bg-blue-950/50 dark:hover:text-blue-300 ${isMobileDrawer ? "h-11 w-11" : "h-8 w-8"}`}
                    >
                        <CircleHelp className="h-5 w-5" aria-hidden="true" />
                    </button>
                    {!showHelpMenu ? (
                        <span
                            id={helpTooltipId}
                            role="tooltip"
                            className="pointer-events-none absolute right-0 top-full z-50 mt-1 hidden w-max max-w-64 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-bold text-zinc-700 shadow-xl group-hover/help:block group-focus-within/help:block dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                        >
                            {t("sidebar.helpAndGuides")}
                        </span>
                    ) : null}
                    {showHelpMenu ? (
                        <span
                            ref={helpMenuPanelRef}
                            id={helpMenuId}
                            role="group"
                            aria-label={t("sidebar.helpAndGuides")}
                            className="absolute right-0 top-full z-[75] mt-2 block w-64 rounded-2xl border border-zinc-200 bg-white p-2 text-left shadow-2xl dark:border-zinc-700 dark:bg-zinc-900"
                        >
                            <span className="block px-3 py-2 text-xs font-bold uppercase tracking-wide text-zinc-500">
                                {helpCopy.quickHelp}
                            </span>
                            <button
                                type="button"
                                data-testid="sidebar-tour-replay"
                                onClick={startSidebarTour}
                                className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-bold text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
                            >
                                <Sparkles className="h-4 w-4 text-blue-500" aria-hidden="true" />
                                {helpCopy.replayTour}
                            </button>
                            <Link
                                href={helpCentreHref(lang)}
                                target="_blank"
                                rel="noopener noreferrer"
                                prefetch={false}
                                data-testid="sidebar-help-link"
                                onClick={() => setShowHelpMenu(false)}
                                className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-bold text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
                            >
                                <CircleHelp className="h-4 w-4 text-blue-500" aria-hidden="true" />
                                {helpCopy.openFullGuide}
                            </Link>
                            <button
                                type="button"
                                data-testid="sidebar-help-guide"
                                onClick={() => {
                                    setShowHelpMenu(false);
                                    setShowHelpGuide(true);
                                }}
                                className="flex min-h-11 w-full items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-bold text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
                            >
                                <Compass className="h-4 w-4 text-blue-500" aria-hidden="true" />
                                {t("helpGuide.menuItem")}
                            </button>
                            <BuildInfoMenuItem
                                menuItemClassName="flex min-h-11 w-full items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-bold text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
                                iconClassName="h-4 w-4 text-blue-500"
                            />
                        </span>
                    ) : null}
                </span>
                <HelpGuideDialog open={showHelpGuide} onClose={() => setShowHelpGuide(false)} returnFocusRef={helpButtonRef} />
                </div>
            </div>

            {isMobileDrawer && mobileProductSwitcher && (
                <div className="shrink-0 border-b border-zinc-200 p-2 dark:border-zinc-800">
                    {mobileProductSwitcher}
                </div>
            )}

            <div className={`${isMobileDrawer ? "p-2.5" : "p-3"} border-b border-zinc-200/60 dark:border-zinc-800/40`}>
                <NewConversationLauncher
                    variant="expanded"
                    isMobileDrawer={isMobileDrawer}
                    onNewChat={onNewChat}
                    onNewImage={onNewImage ?? null}
                    imageLock={imageLock ?? null}
                    onLockedImageClick={onLockedImageClick}
                />
            </div>

            {importEnabled && currentProduct === "chat" && !isGuestMode && pinSession?.user && <Link
                href="/settings/imports" onClick={() => rememberSettingsReturnProduct("chat")}
                className="mx-3 flex min-h-11 shrink-0 items-center gap-2 rounded-lg px-2 text-sm font-medium hover:bg-zinc-100 dark:hover:bg-zinc-800">
                <Folder size={16} aria-hidden="true"/>{t("journey.imported")}
            </Link>}
            <div className={`shrink-0 border-b border-zinc-200/60 px-3 dark:border-zinc-800/40 ${isMobileDrawer ? "py-2" : "py-3"}`}>
                <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                    <input
                        data-chat-shortcut-target="conversation-search"
                        value={searchQuery}
                        onChange={(event) => setSearchQuery(event.target.value)}
                        placeholder={t("sidebar.searchPlaceholder")}
                        // UX-021. A placeholder is not an accessible name: it
                        // is announced inconsistently and disappears the moment
                        // the field has a value.
                        aria-label={t("sidebar.searchPlaceholder")}
                        className="h-9 w-full rounded-lg border border-zinc-200 bg-white pl-9 pr-3 text-xs text-zinc-800 outline-none transition placeholder:text-zinc-400 focus:border-blue-400 focus:ring-2 focus:ring-blue-500/20 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-blue-500"
                    />
                </div>
                <div className="mt-2 rounded-xl border border-zinc-200 bg-white p-1.5 dark:border-zinc-800 dark:bg-zinc-950">
                    <button
                        type="button"
                        data-testid="sidebar-organizer-toggle"
                        aria-expanded={organizerExpanded}
                        aria-controls="sidebar-organizer-content"
                        onClick={toggleOrganizer}
                        className="flex min-h-9 w-full items-center gap-2 rounded-lg px-2 text-left transition hover:bg-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:hover:bg-zinc-900"
                    >
                        <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-blue-500" aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                            <span className="block text-[11px] font-bold text-zinc-700 dark:text-zinc-200">
                                {t("sidebar.organizerTools")}
                            </span>
                            {!organizerExpanded ? (
                                <span className="block truncate text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                                    {activeOrganizerSummary}
                                </span>
                            ) : null}
                        </span>
                        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-bold text-zinc-500 dark:text-zinc-400">
                            {organizerExpanded
                                ? t("sidebar.organizerCollapse")
                                : t("sidebar.organizerExpand")}
                            <ChevronDown
                                className={`h-3.5 w-3.5 transition-transform ${organizerExpanded ? "rotate-180" : ""}`}
                                aria-hidden="true"
                            />
                        </span>
                    </button>
                    {organizerExpanded ? (
                        <div
                            id="sidebar-organizer-content"
                            data-testid="sidebar-organizer-content"
                            // SHORT-VIEWPORT-001: when the drawer itself is the
                            // single scroll owner this panel stops being a
                            // competing nested scroller and simply takes the
                            // height of its own content.
                            className={`touch-pan-y pr-0.5 [scrollbar-gutter:stable] ${
                                isSingleScrollDrawer
                                    ? "overflow-visible"
                                    : "max-h-80 overflow-y-auto overscroll-contain [@media(max-height:860px)]:max-h-40"
                            }`}
                        >
                <div
                    data-testid="sidebar-status-filters"
                    // Step 1 of two: the tour lost its labels step with the
                    // labels, and an index that outlived its step highlights
                    // nothing while the tour keeps talking.
                    className={`mt-2 rounded-xl border border-zinc-200 bg-white p-2 transition dark:border-zinc-800 dark:bg-zinc-950 ${
                        sidebarTourStep === 1 ? "ring-2 ring-blue-500 ring-offset-2 dark:ring-offset-zinc-950" : ""
                    }`}
                >
                    <div className="flex items-center gap-1">
                        <span className="text-[11px] font-bold uppercase tracking-wide text-zinc-500">
                            {helpCopy.statusTitle}
                        </span>
                        <FeatureHelpPopover
                            title={helpCopy.statusTitle}
                            description={helpCopy.statusDescription}
                            buttonLabel={helpCopy.helpAboutStatus}
                            learnMoreLabel={helpCopy.learnMore}
                            topic="locked"
                            href={helpCentreHref(lang)}
                            mobile={isMobileDrawer}
                            testId="status-help"
                        />
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1 rounded-lg bg-zinc-100 p-1 dark:bg-zinc-900">
                        {[
                            ["locked", helpCopy.lockedFilter],
                            ["shared", isMobileDrawer ? helpCopy.sharedBadge : helpCopy.sharedFilter],
                            ["comparison", t("sidebar.comparisonFilter")],
                            // Offered once there is something archived, and kept
                            // while it is the view, so emptying it is not a
                            // control vanishing under the pointer.
                            ...(archivedCount > 0 || showingArchived ? [["archived", toolsCopy.archived]] : []),
                        ].map(([value, label]) => (
                            <button
                                key={value}
                                type="button"
                                data-testid={value === "archived" ? "sidebar-archived-filter" : undefined}
                                onClick={() =>
                                    setConversationFilter((current) =>
                                        current === value ? "all" : (value as ConversationFilter)
                                    )
                                }
                                className={`shrink-0 rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition-colors ${
                                    conversationFilter === value
                                        ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-100"
                                        : "text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
                                }`}
                                aria-pressed={conversationFilter === value}
                            >
                                {label}
                            </button>
                        ))}
                    </div>
                </div>
                {modelFilterOptions.length > 1 && (
                    /*
                      Which model a conversation runs is no longer written on
                      its row: in a list where nearly every conversation runs
                      the same selection, the name said nothing and cost a line.
                      Finding "the one I was running on Claude" is a real
                      question though, so it is asked here instead, once, of the
                      models this account actually uses.

                      Hidden entirely when there is only one model in the list:
                      a filter whose single option selects everything is a
                      control that cannot change the answer.
                    */
                    <div
                        data-testid="sidebar-model-filters"
                        className={`${isMobileDrawer ? "mt-2" : "mt-3"} rounded-xl border border-zinc-200 bg-white p-2 transition dark:border-zinc-800 dark:bg-zinc-950`}
                    >
                        <span className="text-[11px] font-bold uppercase tracking-wide text-zinc-500">
                            {t("sidebar.modelFilterTitle")}
                        </span>
                        <div className="mt-1 flex flex-wrap gap-1 rounded-lg bg-zinc-100 p-1 dark:bg-zinc-900">
                            {modelFilterOptions.map(({ modelId, count }) => {
                                const value = `model:${modelId}` as ConversationFilter;
                                const isActive = conversationFilter === value;
                                return (
                                    <button
                                        key={modelId}
                                        type="button"
                                        data-testid="sidebar-model-filter"
                                        data-model-id={modelId}
                                        onClick={() =>
                                            setConversationFilter((current) =>
                                                current === value ? "all" : value
                                            )
                                        }
                                        className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition-colors ${
                                            isActive
                                                ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-100"
                                                : "text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
                                        }`}
                                        aria-pressed={isActive}
                                    >
                                        <span className="max-w-[9rem] truncate">{modelFilterLabel(modelId)}</span>
                                        <span className="font-semibold text-zinc-400 dark:text-zinc-500">{count}</span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                )}
                <div
                    data-testid="sidebar-projects"
                    className={`${isMobileDrawer ? "mt-2" : "mt-3"} rounded-xl border border-zinc-200 bg-white p-2 transition dark:border-zinc-800 dark:bg-zinc-950 ${
                        sidebarTourStep === 0 ? "ring-2 ring-blue-500 ring-offset-2 dark:ring-offset-zinc-950" : ""
                    }`}
                >
                    <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-zinc-500">
                            <Folder className="h-3.5 w-3.5" />
                            {t("sidebar.projects")}
                            <FeatureHelpPopover
                                title={t("sidebar.projects")}
                                description={helpCopy.projectsDescription}
                                buttonLabel={helpCopy.helpAboutProjects}
                                learnMoreLabel={helpCopy.learnMore}
                                topic="project"
                                href={helpCentreHref(lang)}
                                mobile={isMobileDrawer}
                                testId="projects-help"
                            />
                        </span>
                        <button
                            type="button"
                            onClick={() => {
                                setShowProjectForm((value) => !value);
                                setProjectName("");
                            }}
                            className="inline-flex h-7 items-center gap-1 rounded-lg bg-zinc-100 px-2 text-[11px] font-bold text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
                        >
                            <FolderPlus className="h-3.5 w-3.5" />
                            {t("sidebar.newProject")}
                        </button>
                    </div>
                    {onOpenProjectWorkspace && (
                        <button
                            type="button"
                            onClick={() => onOpenProjectWorkspace({ kind: "new" })}
                            data-testid="project-new-workspace"
                            className="mt-1.5 inline-flex min-h-8 w-full items-center justify-center gap-1 rounded-lg border border-dashed border-zinc-300 px-2 text-[11px] font-bold text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900"
                        >
                            <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                            {t("projectWorkspace.sidebar.newWorkspace")}
                        </button>
                    )}
                    {showProjectForm && (
                        <form
                            className="mt-2 flex gap-1"
                            onSubmit={(event) => {
                                event.preventDefault();
                                void createProject();
                            }}
                        >
                            <input
                                autoFocus
                                value={projectName}
                                onChange={(event) => setProjectName(event.target.value)}
                                maxLength={32}
                                placeholder={t("sidebar.projectNamePlaceholder")}
                                aria-label={t("sidebar.projectNamePlaceholder")}
                                className="h-8 min-w-0 flex-1 rounded-lg border border-zinc-200 bg-zinc-50 px-2 text-xs font-medium text-zinc-900 outline-none focus:border-blue-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                            />
                            <button
                                type="button"
                                onClick={() => void createProject()}
                                disabled={!projectName.trim() || isCreatingProject}
                                className="h-8 rounded-lg bg-blue-600 px-2 text-[11px] font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
                            >
                                {t("auth.ok")}
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    setShowProjectForm(false);
                                    setProjectName("");
                                }}
                                className="h-8 rounded-lg border border-zinc-200 px-2 text-[11px] font-bold text-zinc-500 hover:bg-zinc-100 dark:border-zinc-800 dark:hover:bg-zinc-900"
                            >
                                {t("auth.cancel")}
                            </button>
                        </form>
                    )}
                    <div className="mt-2 space-y-1">
                        {projects.length === 0 ? (
                            <div className="rounded-lg bg-zinc-50 px-2.5 py-2 dark:bg-zinc-900">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setShowProjectForm(true);
                                        setProjectName("");
                                    }}
                                    className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-600 hover:text-blue-500 dark:text-blue-300"
                                >
                                    <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
                                    {helpCopy.createProject}
                                </button>
                            </div>
                        ) : (
                            projects.map((project) => {
                                const isEditingProject = editingProjectId === project.id;
                                const isDeleteArmed = deleteProjectArmedId === project.id;
                                const isProjectActive = conversationFilter === `project:${project.id}`;
                                return (
                                    <div
                                        key={project.id}
                                        className={`group flex items-center gap-1 rounded-lg px-1 py-1 transition-colors ${
                                            isProjectActive
                                                ? "bg-blue-600 text-white"
                                                : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
                                        }`}
                                    >
                                        {isEditingProject ? (
                                            <div
                                                className="flex min-w-0 flex-1 gap-1"
                                            >
                                                <input
                                                    autoFocus
                                                    value={editingProjectName}
                                                    onChange={(event) => setEditingProjectName(event.target.value)}
                                                    onKeyDown={(event) => {
                                                        if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                                                            event.preventDefault();
                                                            void renameProject(project.id);
                                                        }
                                                        if (event.key === "Escape") {
                                                            event.preventDefault();
                                                            setEditingProjectId(null);
                                                            setEditingProjectName("");
                                                        }
                                                    }}
                                                    maxLength={32}
                                                    className="h-7 min-w-0 flex-1 rounded-md border border-zinc-300 bg-white px-2 text-[11px] font-bold text-zinc-900 outline-none focus:border-blue-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                                                />
                                                <button
                                                    type="button"
                                                    onClick={() => void renameProject(project.id)}
                                                    disabled={!editingProjectName.trim() || renamingProjectId === project.id}
                                                    className="h-7 rounded-md bg-blue-500 px-2 text-xs font-bold text-white"
                                                >
                                                    {t("auth.ok")}
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setEditingProjectId(null);
                                                        setEditingProjectName("");
                                                    }}
                                                    className="h-7 rounded-md px-2 text-xs font-bold text-zinc-500 hover:bg-zinc-200 dark:hover:bg-zinc-800"
                                                >
                                                    {t("auth.cancel")}
                                                </button>
                                            </div>
                                        ) : (
                                            <>
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        setConversationFilter((current) =>
                                                            current === `project:${project.id}`
                                                                ? "all"
                                                                : `project:${project.id}`
                                                        )
                                                    }
                                                    className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-md px-1.5 py-1 text-left"
                                                    aria-pressed={isProjectActive}
                                                >
                                                    <span className="truncate text-[11px] font-bold">{project.name}</span>
                                                    <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[11px] font-bold ${
                                                        isProjectActive
                                                            ? "bg-white/15 text-white"
                                                            : "bg-white text-zinc-500 dark:bg-zinc-800 dark:text-zinc-300"
                                                    }`}>
                                                        {project.conversationCount ?? 0}
                                                    </span>
                                                </button>
                                                {onOpenProjectWorkspace && (
                                                    <button
                                                        type="button"
                                                        onClick={() => onOpenProjectWorkspace({ kind: "project", projectId: project.id, tab: "overview" })}
                                                        data-testid="project-open-workspace"
                                                        data-context-enabled={project.contextEnabled ? "true" : "false"}
                                                        aria-current={activeProjectWorkspaceId === project.id ? "page" : undefined}
                                                        title={project.contextEnabled ? t("projectWorkspace.sidebar.openContext") : t("projectWorkspace.sidebar.openFolder")}
                                                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${
                                                            activeProjectWorkspaceId === project.id
                                                                ? "bg-blue-600 text-white"
                                                                : isProjectActive
                                                                    ? "text-white/80 hover:bg-white/10"
                                                                    : "text-zinc-400 hover:bg-white hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                                                        }`}
                                                        aria-label={`${t("projectWorkspace.sidebar.open")}: ${project.name}`}
                                                    >
                                                        <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                                                    </button>
                                                )}
                                                <button
                                                    type="button"
                                                    onClick={() => startProjectRename(project)}
                                                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${
                                                        isProjectActive
                                                            ? "text-white/80 hover:bg-white/10"
                                                            : "text-zinc-400 hover:bg-white hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                                                    }`}
                                                    aria-label={t("sidebar.renameProject")}
                                                >
                                                    <Pencil className="h-3.5 w-3.5" />
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => void deleteProject(project.id)}
                                                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${
                                                        isDeleteArmed
                                                            ? "bg-red-500 text-white"
                                                            : isProjectActive
                                                                ? "text-white/80 hover:bg-white/10"
                                                                : "text-zinc-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30 dark:hover:text-red-300"
                                                    }`}
                                                    // UX-018. Armed state was carried by
                                                    // background colour alone and a toast
                                                    // that self-dismisses in 3.2s, while the
                                                    // name stayed "Delete project" -- so a
                                                    // screen-reader user got identical output
                                                    // before and after arming and destroyed
                                                    // the project on the second press.
                                                    aria-label={
                                                        isDeleteArmed
                                                            ? interpolateSidebarCopy(
                                                                  t("sidebar.deleteProjectArmed"),
                                                                  { project: project.name }
                                                              )
                                                            : t("sidebar.deleteProject")
                                                    }
                                                    aria-pressed={isDeleteArmed}
                                                >
                                                    <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                                                </button>
                                            </>
                                        )}
                                    </div>
                                );
                            })
                        )}
                    </div>
                </div>
                        </div>
                    ) : null}
                </div>
            </div>

            {!isGuestMode && (
                <SidebarSelectionBar
                    copy={toolsCopy}
                    active={selectionMode}
                    onStart={() => {
                        closeConversationMenu();
                        setSelectionMode(true);
                        setSelectedIds([]);
                    }}
                    onEnd={endSelection}
                    selectedCount={selectedVisibleIds.length}
                    visibleCount={selectableIds.length}
                    limit={CONVERSATION_SELECTION_LIMIT}
                    onSelectAll={selectAllShown}
                    archivedView={showingArchived}
                    busy={bulkBusy}
                    onArchive={() => void archiveSelection()}
                    onDelete={deleteSelection}
                    touch={isMobileDrawer}
                />
            )}
            <div
                data-testid="sidebar-conversation-list"
                // SHORT-VIEWPORT-001. Two heights, one scroll owner each:
                //
                // - Tall enough for the whole drawer: unchanged. The list is the
                //   scroller, header and footer stay pinned, and the drawer
                //   itself never overflows.
                // - Shorter than that: the pinned layout cannot fit -- the
                //   chrome plus this list's 10rem floor plus the footer need
                //   ~658px -- so the list stops being a scroller, takes its
                //   natural height, and the drawer scrolls as one region that
                //   includes the header and the account footer.
                //
                // `flex-none` rather than a smaller `min-height`: an item that
                // can still shrink would end up with a box shorter than the rows
                // it is painting, and with `overflow: visible` those rows would
                // be drawn straight over the footer.
                //
                // `overscroll-auto` in the drawer covers the residual case where
                // the drawer overflows while it is still tall enough to keep the
                // list a scroller: a drag that runs out of list chains into the
                // drawer instead of dead-ending, and the drawer's own
                // `overscroll-contain` still stops it before the page behind.
                // `@container/sidebar`: the rows below drop their chip when this
                // list is narrower than 17rem, so the title keeps its floor on a
                // 320px drawer and at 200% text. A media query would have asked
                // about the window instead, and the window is not what the row
                // is laid out in.
                className={`@container/sidebar min-h-[10rem] touch-pan-y space-y-0.5 p-2 [scrollbar-gutter:stable] ${
                    isSingleScrollDrawer
                        ? "flex-none overflow-visible"
                        : `flex-1 overflow-y-auto ${
                              isMobileDrawer ? "overscroll-auto" : "overscroll-contain"
                          }`
                }`}
            >
                {messageSearchFailed && normalizedSearch.length >= 2 && !isGuestMode && (
                    <p
                        data-testid="message-search-failed"
                        role="status"
                        className="mb-2 rounded-xl border border-zinc-200 bg-white px-2 py-1.5 text-[11px] leading-4 text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
                    >
                        {t("sidebar.searchFailed")}
                    </p>
                )}
                {(visibleMessageSearchResults.length > 0 || visibleMessageSearchMeta.sourceTimedOut) && (
                    <div
                        data-testid="message-search-results"
                        className="mb-2 rounded-xl border border-blue-200 bg-blue-50 p-2 text-xs dark:border-blue-900/50 dark:bg-blue-950/20"
                    >
                        <p className="px-1 pb-1 font-bold text-blue-700 dark:text-blue-300">
                            {t("sidebar.messageMatches")}
                        </p>
                        {visibleMessageSearchMeta.sourceTimedOut && (
                            <p
                                data-testid="message-search-source-timeout"
                                role="status"
                                className="px-1 pb-1 text-[11px] leading-4 text-zinc-600 dark:text-zinc-300"
                            >
                                {t("sidebar.sourceSearchTimedOut")}
                            </p>
                        )}
                        {(showAllMessageMatches
                            ? visibleMessageSearchResults
                            : visibleMessageSearchResults.slice(0, 4)
                        ).map((result) => (
                            <button
                                // One imported message can be shown under more
                                // than one continuation, so the id alone repeats.
                                key={`${result.id}:${result.conversationId}`}
                                type="button"
                                data-testid="message-search-result"
                                data-result-kind={result.kind ?? "native"}
                                onClick={() => {
                                    if (result.kind === "imported" && result.externalMessageId) {
                                        requestContinuationFocus(
                                            result.conversationId,
                                            result.externalMessageId,
                                            // Already on screen: selecting it again changes no
                                            // open conversation, so it has arrived now.
                                            { alreadyOpen: currentChatId === result.conversationId }
                                        );
                                    }
                                    onSelectConversation(
                                        result.conversationId,
                                        false,
                                        result.surface
                                    );
                                }}
                                className="block w-full rounded-lg px-2 py-1.5 text-left text-zinc-600 hover:bg-white dark:text-zinc-300 dark:hover:bg-zinc-900"
                            >
                                <span className="block truncate font-bold">
                                    {/* The name the list gives the same conversation: a hit
                                        carries the stored title, which for an unnamed
                                        continuation is the writer's placeholder. */}
                                    {continuationRowTitle(
                                        {
                                            storedTitle: result.conversationTitle,
                                            isContinuation: surfaceHasContinuationBridge(result.surface),
                                            sourceTitle: result.sourceTitle,
                                            sourceProvider: result.sourceProvider,
                                            fallbackTitleDate: result.fallbackTitleDate,
                                        },
                                        continuationTitleCopy(t)
                                    )}
                                </span>
                                {result.archived && (
                                    <span
                                        data-testid="message-search-archived-badge"
                                        className="mr-1 mt-0.5 inline-flex items-center gap-1 rounded-full bg-zinc-200/70 px-1.5 py-0.5 text-[11px] font-semibold text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"
                                    >
                                        <Archive className="h-3 w-3" aria-hidden="true" />
                                        {toolsCopy.archived}
                                    </span>
                                )}
                                {result.kind === "imported" && result.sourceProvider && (
                                    <span
                                        data-testid="message-search-imported-badge"
                                        className="mt-0.5 inline-block rounded-full bg-zinc-200/70 px-1.5 py-0.5 text-[11px] font-semibold text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"
                                    >
                                        {t("sidebar.importedMatchBadge").replaceAll(
                                            "{provider}",
                                            providerLabel(result.sourceProvider)
                                        )}
                                    </span>
                                )}
                                <span className="block truncate text-[11px] text-zinc-400">
                                    <SearchSnippetText
                                        text={result.snippet}
                                        highlight={result.snippetHighlight ?? null}
                                    />
                                </span>
                            </button>
                        ))}
                        {visibleMessageSearchResults.length > 4 && (
                            <button
                                type="button"
                                data-testid="message-search-toggle-all"
                                aria-expanded={showAllMessageMatches}
                                onClick={() => setShowAllMessageMatches((value) => !value)}
                                className="mt-1 min-h-11 w-full rounded-lg px-2 text-left text-[11px] font-semibold text-blue-700 hover:bg-white dark:text-blue-300 dark:hover:bg-zinc-900"
                            >
                                {showAllMessageMatches
                                    ? t("sidebar.showFewerMatches")
                                    : t("sidebar.showAllMatches").replaceAll(
                                          "{count}",
                                          String(visibleMessageSearchResults.length)
                                      )}
                            </button>
                        )}
                        {visibleMessageSearchMeta.truncated && (
                            <p className="px-1 pt-1 text-[11px] leading-4 text-zinc-500 dark:text-zinc-400">
                                {t("sidebar.partialMatches")}
                            </p>
                        )}
                    </div>
                )}
                {filteredConversations.length === 0 && (
                    <div className="flex min-h-32 flex-col items-center justify-center rounded-lg border border-dashed border-zinc-200 px-4 py-4 text-center text-xs text-zinc-400 dark:border-zinc-800">
                        <MessageSquare className="mb-2 h-5 w-5" />
                        {t("sidebar.noConversations")}
                    </div>
                )}
                {[
                    ...(groupedConversations.pinned.length > 0
                        ? [
                              {
                                  key: "pinned",
                                  header: (
                                      <button
                                          type="button"
                                          data-testid="sidebar-pinned-header"
                                          aria-expanded={!isPinnedCollapsed}
                                          onClick={() => setIsPinnedCollapsed((value) => !value)}
                                          // Same 11px AA floor as the date
                                          // header below: zinc-500 on zinc-950
                                          // is 4.12:1 and AA wants 4.5.
                                          className="flex min-h-8 w-full items-center gap-1.5 px-2 py-1 text-[11px] font-bold uppercase tracking-wide text-zinc-500 hover:text-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-zinc-400 dark:hover:text-zinc-200"
                                      >
                                          <Pin className="h-3 w-3 shrink-0" aria-hidden="true" />
                                          <span>{t("sidebar.pinnedSection")}</span>
                                          {/*
                                            Inherits the header's colour rather
                                            than setting its own zinc-400, which
                                            at 11px was below AA on the light
                                            ground. The count is quieter by
                                            weight, which costs no contrast.
                                          */}
                                          <span className="font-semibold">
                                              {groupedConversations.pinned.length}
                                          </span>
                                          <ChevronDown
                                              className={`ml-auto h-3.5 w-3.5 shrink-0 transition-transform ${isPinnedCollapsed ? "-rotate-90" : ""}`}
                                              aria-hidden="true"
                                          />
                                      </button>
                                  ),
                                  rows: isPinnedCollapsed
                                      ? []
                                      : groupedConversations.pinned.map((row) => row.conversation),
                              },
                          ]
                        : []),
                    ...groupedConversations.groups.map((group) => ({
                        key: group.bucket,
                        header: showDateHeaders ? (
                            <p
                                data-testid="sidebar-date-header"
                                data-bucket={group.bucket}
                                // Sticky so a header costs its height once on
                                // screen rather than once per group: four groups
                                // of fixed headers would have eaten the rows the
                                // shorter row height just bought.
                                // `dark:text-zinc-400` rather than inheriting
                                // zinc-500: at 11px on zinc-950 that is 4.12:1,
                                // and WCAG 2.2 AA wants 4.5 for text this size.
                                className="sticky top-0 z-[1] bg-zinc-50 px-2 py-1 text-[11px] font-bold uppercase tracking-wide text-zinc-500 dark:bg-zinc-950 dark:text-zinc-400"
                            >
                                {dateBucketLabel(group.bucket)}
                            </p>
                        ) : null,
                        rows: group.conversations.map((row) => row.conversation),
                    })),
                ].map((section) => (
                    <div key={section.key} className="space-y-0.5">
                        {section.header}
                        {section.rows.map((conv) => {
                    const isActive = currentChatId === conv.id;
                    const isMenuOpen = openMenuId === conv.id;
                    const isSelected = selectionMode && selectedVisibleIds.includes(conv.id);
                    // In selection mode the row is a checkbox: a tap or Space
                    // toggles it, and nothing opens.
                    const activateRow = () =>
                        selectionMode ? toggleSelected(conv.id) : onSelectConversation(conv.id);

                    return (
                        <div
                            key={conv.id}
                            data-testid="sidebar-conversation-item"
                            data-conversation-id={conv.id}
                            // Opening a conversation is the sidebar's primary
                            // action and was mouse-only: no role, no tab stop and
                            // no key handler, so keyboard and screen-reader users
                            // had no way to reach any prior conversation. The row
                            // contains its own actions button, so it stays a div
                            // with an explicit button role rather than a <button>
                            // (nested interactive elements are invalid).
                            role={selectionMode ? "checkbox" : "button"}
                            aria-checked={selectionMode ? isSelected : undefined}
                            data-selected={isSelected ? "true" : undefined}
                            tabIndex={0}
                            aria-current={isActive ? "true" : undefined}
                            onKeyDown={(event) => {
                                if (event.target !== event.currentTarget) return;
                                if (event.key === "Enter" || event.key === " ") {
                                    event.preventDefault();
                                    activateRow();
                                }
                            }}
                            onClick={activateRow}
                            // A minimum, never a fixed height: at 200% text the
                            // row has to grow with its title. 48px on the drawer
                            // keeps the 44px touch target with room for the
                            // focus ring; the desktop row has a pointer and
                            // takes 40.
                            className={`relative group flex items-center justify-between rounded-xl px-2.5 py-1.5 text-xs cursor-pointer transition-all border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${isMobileDrawer ? "min-h-12" : "min-h-10"} ${isMenuOpen ? "z-20" : "z-10"} ${isSelected
                                    ? "bg-blue-50 border-blue-300 text-zinc-900 dark:bg-blue-950/40 dark:border-blue-800 dark:text-zinc-100"
                                    : isActive
                                    ? "bg-zinc-200 border-zinc-300 text-zinc-900 font-semibold dark:bg-zinc-800 dark:border-zinc-700/80 dark:text-zinc-100"
                                    : "bg-transparent border-transparent text-zinc-600 hover:bg-zinc-200/50 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800/40 dark:hover:text-zinc-200"
                                }`}
                            title={isGuestMode ? t("sidebar.loginRequired") : ""}
                        >
                            <div className={`cursor-pointer flex min-w-0 flex-1 items-center gap-2 ${selectionMode ? "" : isMobileDrawer ? "pr-11" : "pr-7"}`}>
                                {selectionMode && (
                                    // The box is the picture of `aria-checked`, which already
                                    // carries the state, so it is hidden from assistive tech.
                                    <span
                                        aria-hidden="true"
                                        data-testid="sidebar-selection-box"
                                        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                                            isSelected
                                                ? "border-blue-600 bg-blue-600 text-white"
                                                : "border-zinc-400 bg-white dark:border-zinc-600 dark:bg-zinc-900"
                                        }`}
                                    >
                                        {isSelected && <Check className="h-3 w-3" />}
                                    </span>
                                )}
                                {(() => {
                                    /*
                                      A glyph only where it says something.

                                      Every row used to carry a 32px plate, and
                                      because the plate was taller than the
                                      title it -- not the text -- decided how
                                      tall a row was. On a phone that is the
                                      difference between six conversations on
                                      screen and ten. The plain chat bubble was
                                      also the least informative of them: it
                                      marked "this is a chat" in a list of
                                      chats.

                                      So the glyph is kept for the three rows
                                      that are not like the others -- imported,
                                      image, locked -- and dropped everywhere
                                      else.

                                      A continuation wears the mark of the
                                      service it came from (`lib/modelBranding.ts`
                                      via `externalProviderBrand`), which is
                                      the single fact that tells its owner which
                                      of their conversations this is: the title
                                      is the source's own and they may have
                                      several.

                                      When that source has since been deleted
                                      the same mark is drawn muted rather than
                                      given a row of its own. The badge that used
                                      to sit under the title made imported rows
                                      79px against 57px, and what it said is
                                      already said where it is acted on -- the
                                      tombstone in the transcript
                                      (components/chat/ChatMessageList.tsx) and
                                      the provenance block in the export. Here
                                      it is the accessible name, and the
                                      organizer keeps a filter for finding them.
                                    */
                                    const importedBrand =
                                        !conv.isLocked && conv.surface === "continuation"
                                            ? externalProviderBrand(conv.sourceProvider)
                                            : null;
                                    const sourceDeleted = conv.sourceState === "deleted";
                                    if (importedBrand) {
                                        return (
                                            <span
                                                data-testid="sidebar-conversation-provider-icon"
                                                data-provider={conv.sourceProvider ?? ""}
                                                data-source-deleted={sourceDeleted ? "true" : undefined}
                                                className={`flex h-5 w-5 shrink-0 items-center justify-center ${sourceDeleted ? "opacity-40" : ""}`}
                                            >
                                                <ModelLogo provider={importedBrand} size="sm" />
                                                <span className="sr-only" data-testid={sourceDeleted ? "conversation-source-deleted" : undefined}>
                                                    {sourceDeleted
                                                        ? `${t("continuation.importedFrom").replaceAll(
                                                              "{provider}",
                                                              providerLabel(conv.sourceProvider ?? "")
                                                          )} · ${t("continuation.sourceDeletedBadge")}`
                                                        : t("continuation.importedFrom").replaceAll(
                                                              "{provider}",
                                                              providerLabel(conv.sourceProvider ?? "")
                                                          )}
                                                </span>
                                            </span>
                                        );
                                    }
                                    if (conv.isLocked || conv.kind === "image") {
                                        // A locked row draws the lock, because that
                                        // is what the reader can act on. If it is
                                        // also a continuation, the provenance and
                                        // the deleted source are still said in the
                                        // accessible name: locking a conversation
                                        // hides its contents, not where it came
                                        // from, and a reader who cannot see the
                                        // provider mark was relying on this text.
                                        const lockedProvenance =
                                            conv.isLocked && conv.surface === "continuation"
                                                ? `${t("continuation.importedFrom").replaceAll(
                                                      "{provider}",
                                                      providerLabel(conv.sourceProvider ?? "")
                                                  )}${sourceDeleted ? ` · ${t("continuation.sourceDeletedBadge")}` : ""}`
                                                : null;
                                        return (
                                            <span
                                                data-source-deleted={
                                                    lockedProvenance && sourceDeleted ? "true" : undefined
                                                }
                                                className={`flex h-5 w-5 shrink-0 items-center justify-center ${conv.isLocked ? "text-amber-500" : "text-accent-image-500"}`}
                                            >
                                                {conv.isLocked ? (
                                                    <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                                                ) : (
                                                    <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
                                                )}
                                                <span className="sr-only">
                                                    {conv.isLocked
                                                        ? [helpCopy.lockedBadge, lockedProvenance]
                                                              .filter(Boolean)
                                                              .join(" · ")
                                                        : t("sidebar.imageConversation")}
                                                </span>
                                            </span>
                                        );
                                    }
                                    return null;
                                })()}
                                {/*
                                  The title owns the row.

                                  `min-w-[14ch]` is the floor a chip may not
                                  push past: the chips used to be `shrink-0`
                                  beside a title that could shrink to nothing,
                                  and a project called "신규 서비스" left two
                                  characters of the title on a 320px drawer.
                                  Now the chip cluster is the side that gives
                                  way, and below 17rem of sidebar it is not
                                  drawn at all -- what it said is in the
                                  organizer's filters, one tap away.
                                */}
                                <span className="min-w-[14ch] flex-1 truncate text-sm leading-5">{conv.title}</span>
                                <span className="flex min-w-0 shrink items-center justify-end gap-1.5">
                                    {(() => {
                                        const projectId = getConversationProjectId(conv);
                                        if (projectId) {
                                            return (
                                                <span className="hidden min-w-0 max-w-[32%] truncate rounded-full bg-purple-500/10 px-1.5 py-0.5 text-[11px] font-bold text-purple-500 @[17rem]/sidebar:inline-block">
                                                    {projectText(projectId)}
                                                </span>
                                            );
                                        }
                                        const comparedModels = conversationModelCount(conv);
                                        if (comparedModels > 1) {
                                            return (
                                                <span
                                                    data-testid="sidebar-conversation-model-count"
                                                    className="hidden shrink-0 rounded-full bg-zinc-500/10 px-1.5 py-0.5 text-[11px] font-bold text-zinc-600 dark:text-zinc-300 @[17rem]/sidebar:inline-block"
                                                >
                                                    {t("sidebar.modelCount").replaceAll("{count}", String(comparedModels))}
                                                </span>
                                            );
                                        }
                                        return null;
                                    })()}
                                    {/*
                                      Status is two icons at most, and each one
                                      carries its own name for a reader who
                                      cannot see it. A stack of chips grew the
                                      row by a line each; these do not grow it
                                      at all.
                                    */}
                                    {!showingArchived && pinnedConversationIds.includes(conv.id) && (
                                        <span className="shrink-0 text-blue-500">
                                            <Pin className="h-3.5 w-3.5" aria-hidden="true" />
                                            <span className="sr-only">{t("sidebar.pinnedBadge")}</span>
                                        </span>
                                    )}
                                    {conv.shareEnabled && (
                                        <span className="shrink-0 text-blue-500">
                                            <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                                            <span className="sr-only">{helpCopy.sharedBadge}</span>
                                        </span>
                                    )}
                                </span>
                            </div>

                            {/* No row menu while selecting: the row is a checkbox, and a
                                control inside a checkbox is a nested interactive element. */}
                            {!selectionMode && (
                            <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center context-menu-wrapper">
                                <button
                                    type="button"
                                    data-testid="conversation-menu"
                                    data-conversation-id={conv.id}
                                     onClick={(e) => {
                                         e.stopPropagation();
                                         toggleConversationMenu(conv.id, e.currentTarget);
                                     }}
                                     className={`flex shrink-0 cursor-pointer items-center justify-center text-zinc-500 transition-colors hover:text-zinc-900 dark:hover:text-zinc-100 ${isMobileDrawer ? "h-11 w-11" : "p-1"}`}
                                     title={t("chat.moreActions")}
                                     aria-label={`${t("chat.moreActions")}: ${conv.title}`}
                                     aria-expanded={isMenuOpen}
                                     // UX-032. Same as the help popup above:
                                     // no arrow-key model was ever implemented,
                                     // so claiming `menu` told assistive tech
                                     // to expect one and left the user pressing
                                     // keys that do nothing.
                                     aria-haspopup="true"
                                     aria-controls={isMenuOpen ? conversationMenuId : undefined}
                                 >
                                     <MoreVertical className="h-4 w-4" />
                                 </button>
 
                                 {isMenuOpen && conversationMenuPosition && typeof document !== "undefined" ? createPortal(
                                     <div
                                         ref={conversationMenuPanelRef}
                                         data-testid="conversation-menu-panel"
                                         id={conversationMenuId}
                                         role="group"
                                         aria-label={`${t("chat.moreActions")}: ${conv.title}`}
                                         onClick={(event) => event.stopPropagation()}
                                         // `w-max` asks the content; `overflow-x-hidden` is
                                         // stated rather than left to the default, because
                                         // `overflow-y-auto` alone computes the x axis from
                                         // `visible` to `auto` and that is where the
                                         // horizontal scrollbar came from.
                                         className="context-menu-wrapper fixed z-[120] flex w-max flex-col overflow-y-auto overflow-x-hidden overscroll-contain rounded-lg border border-zinc-200 bg-white p-1.5 text-xs text-zinc-700 shadow-2xl animate-fadeIn dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
                                         style={{
                                             right: conversationMenuPosition.right,
                                             minWidth: MENU_MIN_WIDTH,
                                             maxWidth: conversationMenuPosition.maxWidth,
                                             maxHeight: conversationMenuPosition.maxHeight,
                                             ...(conversationMenuPosition.placement === "below"
                                                 ? { top: conversationMenuPosition.verticalOffset }
                                                 : { bottom: conversationMenuPosition.verticalOffset }),
                                         }}
                                     >
                                        <button
                                            type="button"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                setOpenMenuId(null);
                                                setRenameTarget(conv);
                                                setRenameValue(conv.title);
                                            }}
                                            className={`${menuItemBase} ${menuItemEnabled}`}
                                        >
                                            <span className="flex min-w-0 items-start gap-2">
                                                <Pencil className={menuIconClass} />
                                                <span>{t("sidebar.rename")}</span>
                                            </span>
                                        </button>

                                        {conv.archived !== true && (
                                        <button
                                            type="button"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                togglePinned(conv.id);
                                                setOpenMenuId(null);
                                            }}
                                            className={`${menuItemBase} ${menuItemEnabled}`}
                                        >
                                            <span className="flex min-w-0 items-start gap-2">
                                                <Pin className={menuIconClass} />
                                                <span>{pinnedConversationIds.includes(conv.id) ? t("sidebar.unpinChat") : t("sidebar.pinChat")}</span>
                                            </span>
                                        </button>
                                        )}

                                        {/* An account's list only: a guest's conversations
                                            live in this browser and a temporary Chat is never
                                            listed, so neither reaches this item. */}
                                        {!isGuestMode && (
                                            <button
                                                type="button"
                                                data-testid={conv.archived ? "conversation-unarchive" : "conversation-archive"}
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    setOpenMenuId(null);
                                                    void archiveOne(conv.id, conv.archived !== true);
                                                }}
                                                className={`${menuItemBase} ${menuItemEnabled}`}
                                            >
                                                <span className="flex min-w-0 items-start gap-2">
                                                    {conv.archived ? (
                                                        <ArchiveRestore className={menuIconClass} />
                                                    ) : (
                                                        <Archive className={menuIconClass} />
                                                    )}
                                                    <span>{conv.archived ? toolsCopy.unarchive : toolsCopy.archive}</span>
                                                </span>
                                            </button>
                                        )}

                                        <div className="my-1 border-t border-zinc-800" />
                                        <div className="px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-zinc-500">
                                            {t("sidebar.moveToProject")}
                                        </div>
                                        <div className="px-3 pb-1 text-[11px] leading-snug text-zinc-500" data-testid="sidebar-move-project-hint">
                                            {t("projectWorkspace.sidebar.moveHint")}
                                        </div>
                                        {projects.length === 0 ? (
                                            <div className="px-3 py-2 text-xs text-zinc-500">
                                                {t("sidebar.noProjects")}
                                            </div>
                                        ) : (
                                            <>
                                                {projects.slice(0, 6).map((project) => (
                                                    <button
                                                        key={project.id}
                                                        type="button"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            void setConversationProject(
                                                                conv.id,
                                                                getConversationProjectId(conv) === project.id ? null : project.id
                                                            );
                                                            setOpenMenuId(null);
                                                        }}
                                                        className={`${menuItemBase} ${menuItemEnabled}`}
                                                    >
                                                        <span className="flex min-w-0 items-center gap-2">
                                                            <Folder className={menuIconClass} />
                                                            <span className="truncate">{project.name}</span>
                                                        </span>
                                                    </button>
                                                ))}
                                                {getConversationProjectId(conv) && (
                                                    <button
                                                        type="button"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            void setConversationProject(conv.id, null);
                                                            setOpenMenuId(null);
                                                        }}
                                                        className={`${menuItemBase} ${menuItemEnabled}`}
                                                    >
                                                        <span className="flex min-w-0 items-start gap-2">
                                                            <X className={menuIconClass} />
                                                            <span>{t("sidebar.removeProject")}</span>
                                                        </span>
                                                    </button>
                                                )}
                                            </>
                                        )}

                                        {/* Sharing and export are chat-only: the server answers 409
                                            CONVERSATION_KIND_NOT_SUPPORTED for an image conversation
                                            (docs/policy/image-generation.md section 1), so the menu
                                            does not offer them. */}
                                        {conv.kind !== "image" && (<>
                                        <button
                                            type="button"
                                            data-testid="conversation-share"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                if (canShare) {
                                                    setShareTarget(conv);
                                                    setOpenMenuId(null);
                                                    trackProductEvent("ui_help_opened", 0, {
                                                        help_topic: "shared",
                                                    });
                                                }
                                            }}
                                            disabled={!canShare}
                                            className={`${menuItemBase} ${!canShare ? menuItemDisabled : menuItemEnabled}`}
                                            title={isGuestMode ? t("sidebar.loginRequired") : !canShare ? t("modelStatusReasons.upgradeRequired") : ""}
                                        >
                                            <span className="flex min-w-0 items-start gap-2">
                                                <Share2 className={menuIconClass} />
                                                <span>
                                                    {conv.shareEnabled
                                                        ? t("sidebar.refreshShare")
                                                        : t("sidebar.share")}
                                                </span>
                                            </span>
                                            {!canShare && <Crown className={crownClass} />}
                                        </button>

                                        {conv.shareEnabled && !isGuestMode && (
                                            <button
                                                type="button"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    setOpenMenuId(null);
                                                    onRevokeShare(conv.id);
                                                }}
                                                className={`${menuItemBase} ${menuItemEnabled}`}
                                            >
                                                <span className="flex min-w-0 items-start gap-2">
                                                    <Link2Off className={menuIconClass} />
                                                    <span>{t("sidebar.revokeShare")}</span>
                                                </span>
                                            </button>
                                        )}

                                        {conv.sourceState && (
                                            /*
                                              A continuation's original is a
                                              separate half of the same
                                              conversation, so it is a separate
                                              choice rather than a setting:
                                              what the file contains is decided
                                              before it is made, and the item
                                              that includes it says so and says
                                              that the file cannot be recalled
                                              (docs/policy/external-conversation-continuation.md §9).
                                            */
                                            <button
                                                type="button"
                                                data-testid="conversation-download-with-source"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    if (canDownload && conv.sourceState !== "deleted") {
                                                        onDownload(conv.id, conv.title, { includeSource: true });
                                                        setOpenMenuId(null);
                                                    }
                                                }}
                                                disabled={!canDownload || conv.sourceState === "deleted"}
                                                className={`${menuItemBase} ${!canDownload || conv.sourceState === "deleted" ? menuItemDisabled : menuItemEnabled}`}
                                                title={
                                                    isGuestMode
                                                        ? t("sidebar.loginRequired")
                                                        : conv.sourceState === "deleted"
                                                          ? t("sidebar.downloadSourceDeleted")
                                                          : !canDownload
                                                            ? t("modelStatusReasons.upgradeRequired")
                                                            : ""
                                                }
                                            >
                                                <span className="flex min-w-0 flex-col items-start gap-0.5">
                                                    <span className="flex min-w-0 items-start gap-2">
                                                        <Download className={menuIconClass} />
                                                        <span>{t("sidebar.downloadWithSourceTxt")}</span>
                                                    </span>
                                                    <span className="pl-6 text-[11px] font-normal leading-4 text-zinc-500 dark:text-zinc-400">
                                                        {conv.sourceState === "deleted"
                                                            ? t("sidebar.downloadSourceDeleted")
                                                            : t("sidebar.downloadWithSourceHint")}
                                                    </span>
                                                </span>
                                                {!canDownload && <Crown className={crownClass} />}
                                            </button>
                                        )}
                                        <button
                                            type="button"
                                            data-testid="conversation-download"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                if (canDownload) {
                                                    onDownload(conv.id, conv.title);
                                                    setOpenMenuId(null);
                                                }
                                            }}
                                            disabled={!canDownload}
                                            className={`${menuItemBase} ${!canDownload ? menuItemDisabled : menuItemEnabled}`}
                                            title={isGuestMode ? t("sidebar.loginRequired") : !canDownload ? t("modelStatusReasons.upgradeRequired") : ""}
                                        >
                                            <span className="flex min-w-0 items-start gap-2">
                                                <Download className={menuIconClass} />
                                                <span>
                                                    {conv.sourceState
                                                        ? t("sidebar.downloadContinuationOnlyTxt")
                                                        : t("sidebar.downloadTxt")}
                                                </span>
                                            </span>
                                            {!canDownload && <Crown className={crownClass} />}
                                        </button>
                                        {/* Same plan, lock and permission checks as the text download: the route is the same. */}
                                        <button
                                            type="button"
                                            data-testid="conversation-download-markdown"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                if (canDownload) {
                                                    onDownload(conv.id, conv.title, { format: "markdown" });
                                                    setOpenMenuId(null);
                                                }
                                            }}
                                            disabled={!canDownload}
                                            className={`${menuItemBase} ${!canDownload ? menuItemDisabled : menuItemEnabled}`}
                                            title={isGuestMode ? t("sidebar.loginRequired") : !canDownload ? t("modelStatusReasons.upgradeRequired") : ""}
                                        >
                                            <span className="flex min-w-0 items-start gap-2">
                                                <Download className={menuIconClass} />
                                                <span>{chatTurnToolsCopy[lang].exportMarkdown}</span>
                                            </span>
                                            {!canDownload && <Crown className={crownClass} />}
                                        </button>
                                        {/* The same route and checks again, rendered as a PDF. */}
                                        <button
                                            type="button"
                                            data-testid="conversation-download-pdf"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                if (canDownload) {
                                                    onDownload(conv.id, conv.title, { format: "pdf" });
                                                    setOpenMenuId(null);
                                                }
                                            }}
                                            disabled={!canDownload}
                                            className={`${menuItemBase} ${!canDownload ? menuItemDisabled : menuItemEnabled}`}
                                            title={isGuestMode ? t("sidebar.loginRequired") : !canDownload ? t("modelStatusReasons.upgradeRequired") : ""}
                                        >
                                            <span className="flex min-w-0 items-start gap-2">
                                                <Download className={menuIconClass} />
                                                <span>{toolsCopy.downloadPdf}</span>
                                            </span>
                                            {!canDownload && <Crown className={crownClass} />}
                                        </button>
                                        </>)}


                                        <button
                                            type="button"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                setOpenMenuId(null);
                                                onDelete(conv.id);
                                            }}
                                            className={`${menuItemBase} cursor-pointer text-red-400 hover:bg-zinc-800 hover:text-red-300`}
                                        >
                                            <span className="flex min-w-0 items-start gap-2">
                                                <Trash2 className={menuIconClass} />
                                                <span>{t("sidebar.delete")}</span>
                                            </span>
                                        </button>

                                        {isGuestMode ? (
                                            <button
                                                type="button"
                                                disabled
                                                className={`${menuItemBase} ${menuItemDisabled}`}
                                                title={t("sidebar.loginRequired")}
                                            >
                                                <span className="flex min-w-0 items-start gap-2">
                                                    <Lock className={menuIconClass} />
                                                    <span>{t("sidebar.lock")}</span>
                                                </span>
                                                <Crown className={crownClass} />
                                            </button>
                                        ) : conv.isLocked ? (
                                            <button
                                                type="button"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    setOpenMenuId(null);
                                                    if (onUnlock) onUnlock(conv.id);
                                                }}
                                                className={`${menuItemBase} ${menuItemEnabled}`}
                                            >
                                                <span className="flex min-w-0 items-start gap-2">
                                                    <Unlock className={menuIconClass} />
                                                    <span>{t("sidebar.unlock")}</span>
                                                </span>
                                            </button>
                                        ) : (
                                            <button
                                                type="button"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    setOpenMenuId(null);
                                                    setLockTarget(conv);
                                                    setLockPassword("");
                                                    setLockError("");
                                                    trackProductEvent("ui_help_opened", 0, {
                                                        help_topic: "locked",
                                                    });
                                                }}
                                                className={`${menuItemBase} ${menuItemEnabled}`}
                                            >
                                                <span className="flex min-w-0 items-start gap-2">
                                                    <Lock className={menuIconClass} />
                                                    <span>{t("sidebar.lock")}</span>
                                                </span>
                                            </button>
                                        )}
                                     </div>,
                                     document.body
                                 ) : null}
                             </div>
                            )}
                        </div>
                    );
                })}
                    </div>
                ))}
            </div>

            {/*
              `mt-auto` in the drawer: once the conversation list stops being
              the flexible spacer (short viewports, see above) something still
              has to absorb the free space on a drawer whose content happens to
              be shorter than the panel, or the footer would float mid-panel.
              Auto margins resolve to 0 when the content overflows instead, so
              this can never push the footer out of the scroll region.
            */}
            <div className={`${isMobileDrawer ? "mt-auto shrink-0 border-t border-zinc-200 bg-zinc-100/40 p-2 dark:border-zinc-800 dark:bg-zinc-900/50" : "shrink-0 border-t border-zinc-200 bg-zinc-100/40 p-3 dark:border-zinc-800 dark:bg-zinc-900/50"} flex min-h-0 flex-col gap-2 overflow-visible`}>
                {isGuestMode ? (
                    <div className="shrink-0">
                        <UserUsageSummary
                            isGuestMode
                            guestMessageCount={guestMessageCount}
                            maxGuestMessages={maxGuestMessages}
                            compact
                            currentProduct={currentProduct}
                            headerAction={
                                <FeatureHelpPopover
                                    title={helpCopy.creditsTitle}
                                    description={helpCopy.creditsDescription}
                                    buttonLabel={helpCopy.helpAboutCredits}
                                    learnMoreLabel={helpCopy.learnMore}
                                    topic="credits"
                                    href={helpCentreHref(lang)}
                                    mobile={isMobileDrawer}
                                    testId="credits-help"
                                />
                            }
                        />
                    </div>
                ) : null}
                {/*
                  REAUDIT-P1-01: not `isMobileDrawer` any more. The desktop
                  sidebar used to leave this to the floating "Analytics
                  settings" pill, which lands in the same bottom-right corner
                  as the last model panel's send button. The guest account card
                  now carries the control in normal document flow on both
                  shells, which is what lets the overlay go away entirely.
                */}
                <div className="shrink-0" data-testid="sidebar-account-controls">
                    <AuthButton
                        showAnalyticsCookieButton
                        currentProduct={currentProduct}
                    />
                </div>
                <div className="shrink-0">
                    <FeedbackButton
                        currentModelId={currentModelId}
                        currentPlan={displayedPlan}
                        attachmentCount={attachmentCount}
                        triggerTestId="sidebar-feedback-button"
                        respondsToOpenRequests
                    />
                </div>
            </div>
            {sidebarTourStep !== null ? (
                <div
                    data-testid="sidebar-tour"
                    className="absolute inset-x-3 bottom-3 z-[80] rounded-2xl border border-blue-300 bg-white p-4 shadow-2xl dark:border-blue-800 dark:bg-zinc-900"
                    role="dialog"
                    aria-label={helpCopy.tourSteps[sidebarTourStep].title}
                    aria-live="polite"
                >
                    <div className="flex items-center justify-between gap-3">
                        <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-blue-600 dark:text-blue-300">
                            {sidebarTourStep + 1} / {helpCopy.tourSteps.length}
                        </span>
                        <button
                            type="button"
                            data-testid="sidebar-tour-skip"
                            onClick={skipSidebarTour}
                            className="text-[11px] font-bold text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
                        >
                            {helpCopy.tourSkip}
                        </button>
                    </div>
                    <h2 className="mt-2 text-sm font-bold text-zinc-950 dark:text-white">
                        {helpCopy.tourSteps[sidebarTourStep].title}
                    </h2>
                    <p className="mt-1 text-xs font-medium leading-5 text-zinc-600 dark:text-zinc-300">
                        {helpCopy.tourSteps[sidebarTourStep].body}
                    </p>
                    <button
                        type="button"
                        data-testid="sidebar-tour-next"
                        onClick={advanceSidebarTour}
                        className="mt-3 flex h-9 w-full items-center justify-center rounded-xl bg-blue-600 px-4 text-xs font-bold text-white hover:bg-blue-500"
                    >
                        {sidebarTourStep === helpCopy.tourSteps.length - 1
                            ? helpCopy.tourDone
                            : helpCopy.tourNext}
                    </button>
                </div>
            ) : null}
        </aside>
        {renameTarget && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
                <form
                    onSubmit={(event) => {
                        event.preventDefault();
                        // Saves only what the owner changed. The field opens
                        // with the title as shown, which for an unnamed
                        // continuation is not stored anywhere; OK on it
                        // unchanged must not copy that text onto the row
                        // (lib/conversationRename.ts).
                        const decision = renameDecision({
                            initialValue: renameTarget.title,
                            nextValue: renameValue,
                        });
                        if (decision.action === "invalid") return;
                        if (decision.action === "save") {
                            onRename(renameTarget.id, decision.title);
                        }
                        setRenameTarget(null);
                    }}
                    className="w-full max-w-sm rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900"
                >
                    <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-100">
                        {t("sidebar.rename")}
                    </h2>
                    <label className="mt-4 block text-xs font-semibold text-zinc-500">
                        {t("sidebar.chatTitle")}
                    </label>
                    <input
                        autoFocus
                        value={renameValue}
                        onChange={(event) => setRenameValue(event.target.value)}
                        maxLength={80}
                        aria-describedby={
                            renameTarget.titleIsDerived
                                ? "rename-derived-title-hint"
                                : undefined
                        }
                        className="mt-2 h-11 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm font-medium text-zinc-900 outline-none focus:border-blue-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100"
                    />
                    {renameTarget.titleIsDerived && (
                        <>
                            <p
                                id="rename-derived-title-hint"
                                data-testid="rename-derived-title-hint"
                                className="mt-2 text-xs leading-5 text-zinc-500 dark:text-zinc-400"
                            >
                                {t("sidebar.derivedTitleHint")}
                            </p>
                            {/*
                              Keeping the shown name is a choice of its own,
                              never what OK does: this copies text that is
                              otherwise only displayed onto the conversation,
                              where the source's deletion will not reach it.
                              Hidden when the server would refuse it: too long,
                              or the reserved placeholder itself.
                            */}
                            {renameTarget.title.trim().length <= CONVERSATION_TITLE_MAX_LENGTH &&
                                !isReservedContinuationTitle({
                                    title: renameTarget.title,
                                    isContinuation: true,
                                }) && (
                                <button
                                    type="button"
                                    data-testid="rename-save-displayed-title"
                                    onClick={() => {
                                        onRename(renameTarget.id, renameTarget.title.trim());
                                        setRenameTarget(null);
                                    }}
                                    className="mt-2 text-xs font-semibold text-blue-600 underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500 dark:text-blue-400"
                                >
                                    {t("sidebar.saveDisplayedTitle")}
                                </button>
                            )}
                        </>
                    )}
                    <div className="mt-5 flex justify-end gap-2">
                        <button
                            type="button"
                            onClick={() => setRenameTarget(null)}
                            className="rounded-lg px-4 py-2 text-sm font-semibold text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                        >
                            {t("auth.cancel")}
                        </button>
                        <button
                            type="submit"
                            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500"
                        >
                            {t("auth.ok")}
                        </button>
                    </div>
                </form>
            </div>
        )}
        {shareTarget && (
            <div
                className="fixed inset-0 z-[90] flex items-center justify-center bg-black/60 p-4"
                role="presentation"
                onMouseDown={(event) => {
                    if (event.target === event.currentTarget) setShareTarget(null);
                }}
            >
                <div
                    ref={shareDialogRef}
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="conversation-share-title"
                    data-testid="share-confirmation-dialog"
                    className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900"
                >
                    <div className="flex items-start gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-300">
                            <Share2 className="h-5 w-5" aria-hidden="true" />
                        </span>
                        <div>
                            <h2 id="conversation-share-title" className="text-base font-bold text-zinc-950 dark:text-white">
                                {helpCopy.shareDialogTitle}
                            </h2>
                            <p className="mt-1 text-xs font-semibold text-zinc-500">{shareTarget.title}</p>
                        </div>
                    </div>
                    <div className="mt-5 space-y-3 text-sm leading-6 text-zinc-600 dark:text-zinc-300">
                        {shareRefusal ? (
                            <p
                                data-testid="share-continuation-refusal"
                                className="flex gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/30 dark:text-amber-100"
                            >
                                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                                {t("sidebar.shareContinuationUnavailable")}
                            </p>
                        ) : (
                            <>
                                <p>{helpCopy.shareDialogBody}</p>
                                <p className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-xs font-semibold text-blue-950 dark:border-blue-900/70 dark:bg-blue-950/30 dark:text-blue-100">
                                    {helpCopy.shareDialogSnapshot}
                                </p>
                                <p className="flex gap-2 text-xs font-semibold text-amber-700 dark:text-amber-300">
                                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                                    {helpCopy.shareDialogVisibility}
                                </p>
                            </>
                        )}
                    </div>
                    <div className="mt-5 flex justify-end gap-2">
                        <button
                            type="button"
                            onClick={() => setShareTarget(null)}
                            className="rounded-lg px-4 py-2 text-sm font-semibold text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                        >
                            {/* "Close", not "Cancel": with the confirm button
                                gone there is nothing left to cancel, and a
                                dialog whose only button says Cancel reads as
                                though something were pending. */}
                            {shareRefusal ? t("chat.close") : t("auth.cancel")}
                        </button>
                        {!shareRefusal && (
                            <button
                                type="button"
                                data-testid="share-confirmation-submit"
                                onClick={() => {
                                    onShare(shareTarget.id, shareTarget.title);
                                    setShareTarget(null);
                                }}
                                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-bold text-white hover:bg-blue-500"
                            >
                                {shareTarget.shareEnabled
                                    ? t("sidebar.refreshShare")
                                    : helpCopy.shareDialogConfirm}
                            </button>
                        )}
                    </div>
                </div>
            </div>
        )}
        {lockTarget && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
                <form
                    ref={lockDialogRef}
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="conversation-lock-title"
                    onSubmit={(event) => {
                        event.preventDefault();
                        const password = lockPassword.trim();
                        if (password.length < 8 || password.length > 128) {
                            setLockError(t("sidebar.passwordLength"));
                            return;
                        }
                        if (onLock) onLock(lockTarget.id, password);
                        setLockTarget(null);
                    }}
                    className="w-full max-w-sm rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900"
                >
                    <h2
                        id="conversation-lock-title"
                        className="text-base font-bold text-zinc-900 dark:text-zinc-100"
                    >
                        {t("sidebar.lock")}
                    </h2>
                    <p className="mt-2 text-sm text-zinc-500">{lockTarget.title}</p>
                    <p className="mt-3 rounded-xl bg-amber-50 p-3 text-xs font-semibold leading-5 text-amber-900 dark:bg-amber-950/30 dark:text-amber-100">
                        {helpCopy.lockDescription}
                    </p>
                    <label
                        htmlFor="conversation-lock-password"
                        className="mt-4 block text-xs font-semibold text-zinc-500"
                    >
                        {t("sidebar.password")}
                    </label>
                    <input
                        id="conversation-lock-password"
                        autoFocus
                        type="password"
                        value={lockPassword}
                        onChange={(event) => {
                            setLockPassword(event.target.value);
                            setLockError("");
                        }}
                        className="mt-2 h-11 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm font-medium text-zinc-900 outline-none focus:border-blue-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100"
                    />
                    {lockError && <p className="mt-2 text-xs font-medium text-red-500">{lockError}</p>}
                    <div className="mt-5 flex justify-end gap-2">
                        <button
                            type="button"
                            onClick={() => setLockTarget(null)}
                            className="rounded-lg px-4 py-2 text-sm font-semibold text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                        >
                            {t("auth.cancel")}
                        </button>
                        <button
                            type="submit"
                            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500"
                        >
                            {t("auth.ok")}
                        </button>
                    </div>
                </form>
            </div>
        )}
        </>
    );
}
