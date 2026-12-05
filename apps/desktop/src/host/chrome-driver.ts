import type { BrowserAgentReply } from "../../../tomverse-cli/src/browser-tools";
import { elementBoxScript, focusScript, locateScript, readTextScript } from "./browser-agent-page";
import { formatAxTree, formatPageText, pushConsoleEntry, type AxNode, type ConsoleEntry } from "./browser-agent-format";
import { sameApprovedSite, samePage } from "./browser-agent-policy";
import type { ChromeEvent } from "./chrome-link";

/**
 * Drives the agent's own tab in the person's Chrome through the Tomverse extension, with the same page scripts and the same rules as
 * the panel's driver (code-browser-driver.ts): page facts come from scripts the extension runs in an isolated world, input goes through
 * the tab's DevTools protocol (chrome.debugger). The extension only ever touches the tab it opened for the agent, and it checks again,
 * right before each input event, that the tab is still on the page the person approved (`expect`).
 */

export type ChromeCall = (cmd: string, args?: Record<string, unknown>, signal?: AbortSignal) => Promise<unknown>;
type Where = { url: string; title: string; loading: boolean; width: number; height: number };
type Spot = { error: string } | { x: number; y: number; matches: number; tag: string; name: string };
type Box = { error: string } | { x: number; y: number; width: number; height: number };

const MAX_SHOT_BASE64 = 3_000_000;
const MAX_CLIP = 1600;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const clamp = (value: number) => Math.max(1, Math.min(MAX_CLIP, Math.round(value)));

const MOVED = "The tab moved to another page than the one the user approved. Nothing was done; read the page again.";
const READ_ONLY_NOW = "The user switched to Read only, so the rest of the act was not sent.";
const STOPPED = "The user stopped the agent's control of the tab, so the rest of the act was not sent.";
const CUT_SHORT = "The tab started moving to another page during the act, so the rest of it was not sent. Read the page again to see what happened.";

export function createChromeDriver(call: ChromeCall) {
  const entries: ConsoleEntry[] = [];
  let page: Where = { url: "", title: "", loading: true, width: 0, height: 0 };
  let failed = false;
  const watchers = new Set<(url: string | null) => void>();

  const fail = (message: string): BrowserAgentReply => ({ status: "error", message });
  const ok = (extra: Partial<Extract<BrowserAgentReply, { status: "ok" }>> = {}): BrowserAgentReply =>
    ({ status: "ok", url: page.url, title: page.title, ...extra });
  const refresh = async (signal?: AbortSignal) => {
    const where = await call("where", {}, signal) as Partial<Where>;
    page = { url: String(where.url ?? ""), title: String(where.title ?? ""), loading: where.loading === true,
      width: Number(where.width) || 0, height: Number(where.height) || 0 };
    return page;
  };
  const evaluate = async <T>(expression: string, signal: AbortSignal) => await call("evaluate", { expression }, signal) as T;

  const watchApproved = (origin: string, url: string | undefined, signal: AbortSignal, allowed?: () => boolean) => {
    const fits = (target: string) => sameApprovedSite(origin, target) && (url === undefined || samePage(url, target));
    let moved = false;
    // A main-frame navigation the extension reports while the act is under way ends it, whatever the target.
    const watcher = (target: string | null) => { if (target === null || !fits(target)) moved = true; };
    watchers.add(watcher);
    const still = () => !moved && !page.loading && fits(page.url);
    return {
      still,
      async settled(): Promise<string | null> {
        for (let waited = 0; page.loading && waited < 5_000; waited += 150) { await sleep(150); await refresh(signal).catch(() => undefined); }
        if (signal.aborted) return STOPPED;
        if (allowed && !allowed()) return READ_ONLY_NOW;
        if (page.loading) return "The page is still loading, so nothing was done. Read the page again once it has loaded.";
        return still() ? null : MOVED;
      },
      /** One input event; the extension refuses it too unless the tab is on `expect` and not loading at that moment. */
      async send(onMove: string, method: string, params: Record<string, unknown>): Promise<string | null> {
        if (signal.aborted) return STOPPED;
        if (allowed && !allowed()) return READ_ONLY_NOW;
        if (!still()) return onMove;
        try { await call("input", { method, params, expect: { origin, ...(url !== undefined ? { url } : {}) } }, signal); }
        catch (error) { return (error as Error).message.startsWith("MOVED") ? onMove : (error as Error).message; }
        return null;
      },
      end: () => { watchers.delete(watcher); },
    };
  };
  const settle = async (signal: AbortSignal) => {
    await sleep(150);
    for (let waited = 0; waited < 5_000; waited += 150) {
      await refresh(signal).catch(() => undefined);
      if (!page.loading) break;
      await sleep(150);
    }
    await sleep(100);
  };
  const capture = async (signal: AbortSignal, clip?: { x: number; y: number; width: number; height: number }) => {
    const shot = async (format: "png" | "jpeg", quality?: number) => (await call("cdp", { method: "Page.captureScreenshot", params: {
      format, ...(quality ? { quality } : {}), ...(clip ? { clip: { ...clip, scale: 1 } } : {}), captureBeyondViewport: false,
    } }, signal) as { data: string }).data;
    const png = await shot("png");
    if (png.length <= MAX_SHOT_BASE64) return { mediaType: "image/png" as const, base64: png };
    for (const quality of [70, 45, 25]) {
      const jpeg = await shot("jpeg", quality);
      if (jpeg.length <= MAX_SHOT_BASE64) return { mediaType: "image/jpeg" as const, base64: jpeg };
    }
    return null;
  };

  return {
    /** An event of the agent's tab, from the extension. */
    onEvent(event: ChromeEvent) {
      if (event.event === "navigating") { page = { ...page, loading: true }; for (const watcher of watchers) watcher(event.url ?? null); }
      else if (event.event === "navigated" && event.url !== undefined) { page = { ...page, url: event.url, title: event.title ?? page.title }; failed = false; }
      else if (event.event === "loaded") page = { ...page, loading: false, ...(event.url !== undefined ? { url: event.url } : {}), ...(event.title !== undefined ? { title: event.title } : {}) };
      else if (event.event === "load-failed") failed = true;
      else if (event.event === "console" && event.level && event.text) pushConsoleEntry(entries, event.level, event.text);
    },
    /** Opens the address in the agent's tab (made in the Tomverse tab group on first use). */
    async open(url: string, signal: AbortSignal) {
      failed = false;
      entries.length = 0;
      const where = await call("open", { url }, signal) as Partial<Where>;
      page = { url: String(where.url ?? url), title: String(where.title ?? ""), loading: where.loading !== false,
        width: Number(where.width) || 0, height: Number(where.height) || 0 };
    },
    failed: () => failed,
    /** Reads the tab's address and state from the extension now (the bridge checks the site on it, not on a remembered one). */
    async sync(signal?: AbortSignal) { await refresh(signal); },
    async waitForLoad(ms: number) {
      for (let waited = 0; waited < ms; waited += 200) {
        await refresh().catch(() => undefined);
        if (!page.loading) return;
        await sleep(200);
      }
    },
    size: () => ({ width: page.width || 1, height: page.height || 1 }),
    where: () => ({ url: page.url, title: page.title }),
    async read(mode: "text" | "tree", signal: AbortSignal): Promise<BrowserAgentReply> {
      if (failed) return fail("The page could not be loaded.");
      await refresh(signal);
      if (mode === "tree") {
        const { nodes } = await call("cdp", { method: "Accessibility.getFullAXTree", params: {} }, signal) as { nodes: AxNode[] };
        return ok({ text: formatAxTree(Array.isArray(nodes) ? nodes : []) });
      }
      const text = await evaluate<{ title: string; text: string; controls: string[] }>(readTextScript, signal);
      return ok({ text: formatPageText(text ?? { title: "", text: "", controls: [] }, page.url) });
    },
    async click(selector: string, origin: string, signal: AbortSignal, url?: string, allowed?: () => boolean): Promise<BrowserAgentReply> {
      await refresh(signal);
      if (!sameApprovedSite(origin, page.url)) return fail("The page is no longer on the site the user approved. Nothing was done.");
      if (url !== undefined && !samePage(url, page.url)) return fail(MOVED);
      const guard = watchApproved(origin, url, signal, allowed);
      try {
        const unsettled = await guard.settled();
        if (unsettled) return fail(unsettled);
        const spot = await evaluate<Spot>(locateScript(selector, false), signal);
        signal.throwIfAborted();
        if (!spot || "error" in spot) return fail(spot?.error ?? "The element could not be found.");
        const steps: Array<[string, Record<string, unknown>]> = [
          [MOVED, { type: "mouseMoved", x: spot.x, y: spot.y }],
          [MOVED, { type: "mousePressed", x: spot.x, y: spot.y, button: "left", clickCount: 1 }],
          [CUT_SHORT, { type: "mouseReleased", x: spot.x, y: spot.y, button: "left", clickCount: 1 }],
        ];
        for (const [onMove, params] of steps) {
          const stopped = await guard.send(onMove, "Input.dispatchMouseEvent", params);
          if (stopped) return fail(stopped);
        }
      } finally { guard.end(); }
      await settle(signal);
      return ok();
    },
    async type(input: { selector: string; origin: string; url?: string; text: string; clear: boolean; submit: boolean }, signal: AbortSignal, allowed?: () => boolean): Promise<BrowserAgentReply> {
      await refresh(signal);
      if (!sameApprovedSite(input.origin, page.url)) return fail("The page is no longer on the site the user approved. Nothing was done.");
      if (input.url !== undefined && !samePage(input.url, page.url)) return fail(MOVED);
      const guard = watchApproved(input.origin, input.url, signal, allowed);
      try {
        const unsettled = await guard.settled();
        if (unsettled) return fail(unsettled);
        const spot = await evaluate<Spot>(locateScript(input.selector, true), signal);
        signal.throwIfAborted();
        if (!spot || "error" in spot) return fail(spot?.error ?? "The element could not be found.");
        if (signal.aborted) return fail(STOPPED);
        if (allowed && !allowed()) return fail(READ_ONLY_NOW);
        if (!guard.still()) return fail(MOVED);
        // The focus script runs through the same page check as an input event (the extension refuses it on another page).
        try {
          const focused = await call("evaluate", { expression: focusScript(input.selector, input.clear),
            expect: { origin: input.origin, ...(input.url !== undefined ? { url: input.url } : {}) } }, signal);
          if (focused !== true) return fail("The field could not be focused.");
        } catch (error) { return fail((error as Error).message.startsWith("MOVED") ? MOVED : (error as Error).message); }
        const key = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 };
        const steps: Array<[string, Record<string, unknown>]> = [
          ...(input.text ? [["Input.insertText", { text: input.text }] as [string, Record<string, unknown>]] : []),
          ...(input.submit ? [["Input.dispatchKeyEvent", { type: "keyDown", text: "\r", ...key }], ["Input.dispatchKeyEvent", { type: "keyUp", ...key }]] as Array<[string, Record<string, unknown>]> : []),
        ];
        for (const [method, params] of steps) {
          const stopped = await guard.send(CUT_SHORT, method, params);
          if (stopped) return fail(stopped);
        }
      } finally { guard.end(); }
      await settle(signal);
      return ok();
    },
    async screenshot(selector: string | undefined, signal: AbortSignal): Promise<BrowserAgentReply> {
      if (failed) return fail("The page could not be loaded.");
      await refresh(signal);
      let clip: { x: number; y: number; width: number; height: number } | undefined;
      if (selector) {
        let box: Box;
        try { box = await evaluate<Box>(elementBoxScript(selector), signal); } catch { return fail("The selector is not valid CSS."); }
        if (!box || "error" in box) return fail(box?.error ?? "No element matches the selector.");
        if (box.width < 1 || box.height < 1) return fail("The element has no visible area.");
        clip = { x: box.x, y: box.y, width: clamp(box.width), height: clamp(box.height) };
      }
      const picture = await capture(signal, clip);
      if (!picture) return fail("The picture of the page is too large.");
      return ok({ image: picture });
    },
    console(clear: boolean): BrowserAgentReply {
      const found = entries.map((entry) => ({ ...entry }));
      if (clear) entries.length = 0;
      return ok({ entries: found });
    },
  };
}
export type ChromeDriver = ReturnType<typeof createChromeDriver>;
