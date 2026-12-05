import { randomBytes, randomUUID } from "node:crypto";
import { createServer, type Server, type Socket } from "node:net";
import { z } from "zod";
import {
  chromeExtensionOrigin, encodeFrame, frameReader, MAX_FROM_CHROME, newNonce, newSecret, proofOf, sameProof, type ChromeSession,
} from "./chrome-protocol";

/**
 * Desktop's end of the Chrome link: a pipe server only the native messaging host Desktop wrote can join (chrome-protocol.ts). One
 * extension connection at a time; a newer one that proves the secret replaces it. Through it Desktop sends the extension commands for
 * the agent's own Chrome tab (chrome-driver.ts) and the side panel's view of the open task, and receives the tab's events and the
 * person's questions from the side panel.
 */

const fromExtension = z.discriminatedUnion("t", [
  z.object({ t: z.literal("result"), id: z.string().max(64), ok: z.boolean(), value: z.unknown().optional(), error: z.string().max(500).optional() }),
  z.object({ t: z.literal("event"), event: z.string().max(40), url: z.string().max(4096).optional(), title: z.string().max(500).optional(),
    level: z.string().max(20).optional(), text: z.string().max(4000).optional(), reason: z.string().max(80).optional() }),
  z.object({ t: z.literal("ask"), id: z.string().max(64), text: z.string().min(1).max(20_000),
    page: z.object({ url: z.string().max(4096), title: z.string().max(500) }).optional() }),
  z.object({ t: z.literal("control"), action: z.enum(["stop", "resume"]) }),
  z.object({ t: z.literal("hello"), version: z.string().max(40) }),
  z.object({ t: z.literal("host"), status: z.string().max(40) }),
]);
export type ChromeEvent = Extract<z.infer<typeof fromExtension>, { t: "event" }>;
export type ChromeAsk = Extract<z.infer<typeof fromExtension>, { t: "ask" }>;

export type ChromeLinkDeps = {
  /** Writes the session file the host reads; called with null when the link stops (the file is removed). */
  writeSession(session: ChromeSession | null): void;
  /** The pipe (Windows) or socket path to listen on, made fresh for each start. */
  pipePath(token: string): string;
  extensionId: string;
  onEvent(event: ChromeEvent): void;
  onAsk(ask: ChromeAsk): Promise<{ ok: boolean; message?: string }>;
  onControl(action: "stop" | "resume"): void;
  /** The connection changed (connected or not), for the settings line and the side panel. */
  onStatus(connected: boolean): void;
  /** Builds the server; tests pass their own. */
  createServer?: () => Server;
};

export function createChromeLink(deps: ChromeLinkDeps) {
  let server: Server | undefined;
  let session: ChromeSession | undefined;
  let active: Socket | undefined;
  let lastFeed: unknown;
  const pending = new Map<string, { resolve(value: unknown): void; reject(error: Error): void }>();

  const failAll = (why: string) => { for (const [id, waiter] of pending) { pending.delete(id); waiter.reject(new Error(why)); } };
  const send = (socket: Socket, message: unknown) => { if (!socket.destroyed) socket.write(encodeFrame(message)); };

  function accept(socket: Socket) {
    const nonce = newNonce();
    let stage: "hello" | "auth" | "ready" = "hello";
    const secret = session?.secret;
    // A connection that does not finish the handshake quickly is closed; it never reaches the extension's side of anything.
    const timer = setTimeout(() => socket.destroy(), 5_000);
    socket.on("error", () => undefined);
    socket.on("close", () => {
      clearTimeout(timer);
      if (active !== socket) return;
      active = undefined;
      failAll("The Chrome extension disconnected.");
      deps.onStatus(false);
    });
    socket.on("data", frameReader((raw) => {
      const frame = raw as { t?: unknown; nonce?: unknown; proof?: unknown; origin?: unknown; v?: unknown };
      if (!secret) { socket.destroy(); return; }
      if (stage === "hello") {
        if (frame.t !== "hello" || frame.v !== 1 || frame.origin !== chromeExtensionOrigin(deps.extensionId) ||
          typeof frame.nonce !== "string" || !/^[0-9a-f]{64}$/.test(frame.nonce)) { socket.destroy(); return; }
        stage = "auth";
        send(socket, { t: "challenge", nonce, proof: proofOf(secret, "desktop", frame.nonce) });
        return;
      }
      if (stage === "auth") {
        if (frame.t !== "auth" || !sameProof(proofOf(secret, "host", nonce), frame.proof)) { socket.destroy(); return; }
        clearTimeout(timer);
        stage = "ready";
        const previous = active;
        active = socket;
        if (previous && previous !== socket) { previous.destroy(); failAll("A newer Chrome connection replaced this one."); }
        send(socket, { t: "ready" });
        if (lastFeed !== undefined) send(socket, { t: "feed", feed: lastFeed });
        deps.onStatus(true);
        return;
      }
      if (active !== socket) return;
      receive(socket, raw);
    }, () => socket.destroy(), MAX_FROM_CHROME));
  }

  function receive(socket: Socket, raw: unknown) {
    const parsed = fromExtension.safeParse(raw);
    if (!parsed.success) return;
    const message = parsed.data;
    if (message.t === "result") {
      const waiter = pending.get(message.id);
      if (!waiter) return;
      pending.delete(message.id);
      if (message.ok) waiter.resolve(message.value);
      else waiter.reject(new Error(message.error ?? "The Chrome extension could not do that."));
      return;
    }
    if (message.t === "event") { deps.onEvent(message); return; }
    if (message.t === "control") { deps.onControl(message.action); return; }
    if (message.t === "ask") {
      void deps.onAsk(message).catch(() => ({ ok: false })).then((answer) => send(socket, { t: "asked", id: message.id, ...answer }));
    }
  }

  return {
    /** Listens on a fresh pipe with a fresh secret and writes the session the host reads. */
    async start() {
      if (server) return;
      const token = randomBytes(12).toString("hex");
      const path = deps.pipePath(token);
      const next = (deps.createServer ?? (() => createServer()))();
      next.on("connection", accept);
      await new Promise<void>((resolve, reject) => { next.once("error", reject); next.listen(path, () => { next.off("error", reject); resolve(); }); });
      server = next;
      session = { version: 1, pipe: path, secret: newSecret(), extensionId: deps.extensionId };
      deps.writeSession(session);
    },
    async stop() {
      const closing = server;
      server = undefined;
      session = undefined;
      deps.writeSession(null);
      active?.destroy();
      active = undefined;
      failAll("Chrome was turned off for the agent.");
      if (closing) await new Promise<void>((resolve) => closing.close(() => resolve()));
      deps.onStatus(false);
    },
    connected: () => Boolean(active && !active.destroyed),
    /** One command to the extension; rejects with the extension's reason, on disconnect, on abort or after the timeout. */
    call(cmd: string, args: Record<string, unknown> = {}, signal?: AbortSignal, timeoutMs = 20_000): Promise<unknown> {
      const socket = active;
      if (!socket || socket.destroyed) return Promise.reject(new Error(CHROME_NOT_CONNECTED));
      const id = randomUUID();
      return new Promise((resolve, reject) => {
        const done = () => { clearTimeout(timer); signal?.removeEventListener("abort", abort); pending.delete(id); };
        const abort = () => { done(); reject(new Error("The request was stopped.")); };
        const timer = setTimeout(() => { done(); reject(new Error("Chrome did not answer in time.")); }, timeoutMs);
        if (signal?.aborted) { abort(); return; }
        signal?.addEventListener("abort", abort, { once: true });
        pending.set(id, { resolve: (value) => { done(); resolve(value); }, reject: (error) => { done(); reject(error); } });
        send(socket, { t: "call", id, cmd, args });
      });
    },
    /** The side panel's view of the open task; kept and sent again when the extension connects. */
    feed(value: unknown) {
      lastFeed = value;
      if (active) send(active, { t: "feed", feed: value });
    },
  };
}
export type ChromeLink = ReturnType<typeof createChromeLink>;

export const CHROME_NOT_CONNECTED = "The Tomverse Chrome extension is not connected. Ask the user to install it (or open Chrome) and to keep Tomverse Desktop running.";
