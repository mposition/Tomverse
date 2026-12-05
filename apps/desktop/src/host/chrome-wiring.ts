import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { detectSecrets } from "../../../../lib/engineeringAgentSecretPatterns";
import type { Task } from "../contract";
import { createBrowserAgentSwitch } from "./code-browser-switch";
import { createChromeLink, type ChromeAsk } from "./chrome-link";
import { CHROME_EXTENSION_ID, MAX_TO_CHROME } from "./chrome-protocol";
import { chromeHostFiles, registerChromeHost, unregisterChromeHost, type HostCommand, type RegistrationIo } from "./chrome-registration";
import { createChromeTarget } from "./chrome-target";

/**
 * "Let Code control Chrome too": the person's switch (off until they turn it on), the host registration it implies, the link to the
 * extension, the agent's Chrome tab, and the side panel's view of the open task. main.ts wires it to the window and the bridge.
 */

export type ChromeLinkView = { enabled: boolean; link: "off" | "waiting" | "connected" | "failed"; failure?: string };
export type ChromeFeed = {
  task: { title: string; status: string; busy: boolean; messages: Array<{ role: "user" | "assistant"; text: string }>; streaming?: string; approval: boolean } | null;
  agent: "active" | "stopped" | null;
  canAsk: boolean;
};

const MESSAGE_LIMIT = 6_000;

/** What the side panel shows: the newest messages of the open task, bounded so a frame stays well under Chrome's 1 MB. */
export function chromeFeed(input: { task: Task | null | undefined; busy: boolean; approval: boolean; agent: ChromeFeed["agent"]; canAsk: boolean }): ChromeFeed {
  const task = input.task;
  if (!task) return { task: null, agent: input.agent, canAsk: input.canAsk };
  const messages = task.entries.flatMap((entry) => (entry.role === "user" || entry.role === "assistant") && "text" in entry && typeof entry.text === "string" && entry.text.trim()
    ? [{ role: entry.role, text: entry.text.length > MESSAGE_LIMIT ? entry.text.slice(0, MESSAGE_LIMIT) + "…" : entry.text }] : []).slice(-30);
  const feed: ChromeFeed = { agent: input.agent, canAsk: input.canAsk, task: { title: task.title.slice(0, 200), status: task.status, busy: input.busy, messages,
    ...(task.streamingAnswer ? { streaming: task.streamingAnswer.slice(-MESSAGE_LIMIT) } : {}), approval: input.approval } };
  while (feed.task!.messages.length > 1 && JSON.stringify(feed).length > MAX_TO_CHROME / 2) feed.task!.messages.shift();
  return feed;
}

/** The person's question as the task receives it: their words, then the page they looked at when they left "Include this tab" on. */
export function chromeAskText(ask: Pick<ChromeAsk, "text" | "page">): string {
  if (!ask.page) return ask.text;
  let address = ask.page.url;
  try {
    const url = new URL(address);
    if (url.protocol !== "https:" && url.protocol !== "http:") return ask.text;
    // An address that carries a credential (a token in its query, say) goes without its query and fragment.
    if (detectSecrets(address).length) address = url.origin + url.pathname;
  } catch { return ask.text; }
  const title = ask.page.title.replace(/\s+/g, " ").trim().slice(0, 200);
  return `${ask.text}\n\n(Asked from the user's Chrome. The tab they are looking at: ${title ? title + " — " : ""}${address}. It is their own tab: open the address with browser_navigate if you need the page.)`;
}

const PROGRAM = /^tomverse-chrome-host-[0-9a-f]{16}\.exe(\.partial)?$/;

/**
 * Copies the host program next to the launcher under a name made from its content: a copy Chrome is running stays locked and is left
 * alone and the next Desktop version gets a new name. Registration removes the earlier copies once the new one is registered.
 */
export function copyHostProgram(file: string, dir: string): string {
  const bytes = readFileSync(file);
  const name = `tomverse-chrome-host-${createHash("sha256").update(bytes).digest("hex").slice(0, 16)}.exe`;
  const target = join(dir, name);
  if (!existsSync(target)) {
    const partial = target + ".partial";
    writeFileSync(partial, bytes);
    renameSync(partial, target);
  }
  return target;
}

export function removeHostPrograms(dir: string, keep?: string) {
  let names: string[] = [];
  try { names = readdirSync(dir); } catch { return; }
  // A copy Chrome is running cannot be removed now; the next turn on or off removes it.
  for (const name of names) if (PROGRAM.test(name) && name !== keep) { try { rmSync(join(dir, name), { force: true }); } catch { /* in use */ } }
}

export function createDesktopChrome(env: {
  userData: string;
  /** See RegistrationIo.hostDir: set for a packaged (MSIX) Windows Desktop. */
  hostDir?: string;
  home: string;
  platform: NodeJS.Platform;
  tmp: string;
  /** How Chrome starts the host in this build, or null when the build has no host (the switch then reports it). */
  hostCommand(): HostCommand | null;
  reg(args: string[]): Promise<void>;
  /** The agent's browser tools are on (the panel switch): Chrome means nothing without them. */
  agentOn(): boolean;
  bridge(): { chromeCommand(action: "stop" | "resume"): void; chromeControl(): "active" | "stopped" | null };
  /** Puts the person's question into the open task, as if typed in Code. */
  ask(text: string): Promise<{ ok: boolean; message?: string }>;
  changed(): void;
}) {
  const person = createBrowserAgentSwitch(() => join(env.userData, "code-browser-chrome.txt"));
  const files = chromeHostFiles(env);
  let link: ChromeLinkView["link"] = "off";
  let failure: string | undefined;
  let lastFeed = "";
  let feedTimer: ReturnType<typeof setTimeout> | undefined;
  let pendingFeed: (() => ChromeFeed) | undefined;

  const io: RegistrationIo = {
    platform: env.platform, userData: env.userData, home: env.home, ...(env.hostDir ? { hostDir: env.hostDir } : {}),
    mkdir: (path) => mkdirSync(path, { recursive: true }),
    writeFile: (path, text, mode) => writeFileSync(path, text, { mode }),
    remove: (path) => rmSync(path, { force: true }),
    reg: env.reg,
    copyProgram: copyHostProgram,
    removePrograms: removeHostPrograms,
  };
  const enabled = () => env.agentOn() && person.enabled;
  const chromeLink = createChromeLink({
    extensionId: CHROME_EXTENSION_ID,
    pipePath: (token) => env.platform === "win32" ? `\\\\.\\pipe\\tomverse-chrome-${token}` : join(env.tmp, `tomverse-chrome-${token}.sock`),
    writeSession: (session) => {
      if (!session) { rmSync(files.session, { force: true }); return; }
      mkdirSync(files.dir, { recursive: true });
      writeFileSync(files.session, JSON.stringify(session), { mode: 0o600 });
    },
    onEvent: (event) => target.onEvent(event),
    onAsk: async (ask) => (enabled() ? env.ask(chromeAskText(ask)) : { ok: false, message: "Chrome is turned off in Tomverse Desktop." }),
    onControl: (action) => { env.bridge().chromeCommand(action); env.changed(); },
    onStatus: (connected) => {
      if (!connected) target.disconnected();
      if (link !== "off" && link !== "failed") link = connected ? "connected" : "waiting";
      env.changed();
    },
  });
  const target = createChromeTarget({
    link: chromeLink, enabled,
    onTakenBack: () => { env.bridge().chromeCommand("stop"); env.changed(); },
  });

  async function turnOn() {
    const command = env.hostCommand();
    if (!command) throw new Error("This build of Tomverse Desktop does not include the Chrome host yet.");
    await registerChromeHost(io, command, CHROME_EXTENSION_ID);
    await chromeLink.start();
    link = chromeLink.connected() ? "connected" : "waiting";
    failure = undefined;
  }
  async function turnOff() {
    link = "off";
    failure = undefined;
    await chromeLink.stop();
    await unregisterChromeHost(io);
  }
  const fail = (error: unknown) => { link = "failed"; failure = (error as Error)?.message?.slice(0, 300) || "Chrome could not be set up."; };

  return {
    target,
    enabled,
    async load() {
      person.load();
      if (person.enabled) await turnOn().catch(fail);
      env.changed();
    },
    async set(on: boolean) {
      person.set(on);
      try { if (on) await turnOn(); else await turnOff(); } catch (error) { fail(error); }
      env.changed();
    },
    view: (): ChromeLinkView => ({ enabled: person.enabled, link, ...(failure ? { failure } : {}) }),
    /** The side panel's view, sent at most every quarter second and only when it changed. */
    publish(build: () => ChromeFeed) {
      if (!chromeLink.connected()) return;
      pendingFeed = build;
      if (feedTimer) return;
      feedTimer = setTimeout(() => {
        feedTimer = undefined;
        const value = pendingFeed?.();
        pendingFeed = undefined;
        if (!value) return;
        const text = JSON.stringify(value);
        if (text === lastFeed) return;
        lastFeed = text;
        chromeLink.feed(value);
      }, 250);
    },
    /** Desktop quits: the link closes and its session file goes; the registration stays for the next start. */
    async shutdown() { clearTimeout(feedTimer); await chromeLink.stop().catch(() => undefined); },
  };
}
export type DesktopChrome = ReturnType<typeof createDesktopChrome>;
