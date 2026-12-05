import { createChromeDriver, type ChromeDriver } from "./chrome-driver";
import { CHROME_NOT_CONNECTED, type ChromeEvent, type ChromeLink } from "./chrome-link";

/**
 * The agent's Chrome tab as the bridge sees it (browser-agent-bridge.ts `chrome`): one driver for the tab the extension opened for the
 * agent, fed with that tab's events. The extension decides which tab that is and never hands over another.
 */
export function createChromeTarget(input: {
  link: Pick<ChromeLink, "call" | "connected">;
  enabled(): boolean;
  /** The person took the tab back in Chrome (the debugging bar's cancel). */
  onTakenBack(): void;
}) {
  let driver: ChromeDriver | null = null;
  return {
    enabled: () => input.enabled(),
    async open(url: string, signal: AbortSignal): Promise<ChromeDriver> {
      if (!input.link.connected()) throw new Error(CHROME_NOT_CONNECTED);
      const next = driver ?? createChromeDriver((cmd, args, callSignal) => input.link.call(cmd, args ?? {}, callSignal));
      driver = next;
      await next.open(url, signal);
      return next;
    },
    driver: () => (input.link.connected() ? driver : null),
    release() {
      if (!driver) return;
      driver = null;
      if (input.link.connected()) void input.link.call("release").catch(() => undefined);
    },
    /** An event from the extension about the agent's tab. */
    onEvent(event: ChromeEvent) {
      // A closed tab: the agent's next browser_navigate opens a new one (the person is asked for public sites as before).
      if (event.event === "closed") { driver = null; return; }
      if (event.event === "detached") {
        // Chrome's own cancel on the debugging bar, or DevTools taking the tab: the person has it now.
        input.onTakenBack();
        return;
      }
      driver?.onEvent(event);
    },
    /** The extension went away: the tab is the person's again until they reconnect and the agent opens a page anew. */
    disconnected() { driver = null; },
  };
}
export type ChromeTarget = ReturnType<typeof createChromeTarget>;
