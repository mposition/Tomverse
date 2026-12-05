import { readFileSync } from "node:fs";
import { connect, type Socket } from "node:net";
import {
  chromeExtensionOrigin, encodeFrame, frameReader, MAX_FROM_CHROME, MAX_TO_CHROME, newNonce, proofOf, readChromeSession, sameProof,
} from "../host/chrome-protocol";

/**
 * The Chrome native messaging host of Tomverse Desktop: a small program Chrome starts for the Tomverse extension. It reads the session
 * Desktop wrote (pipe name and secret), proves the secret to the running Desktop and checks Desktop's proof, then relays frames between
 * Chrome (stdio) and Desktop (the pipe). It holds no state and decides nothing about pages: every rule lives in Desktop.
 *
 * Chrome starts it as `host --session <file> chrome-extension://<id>/ [--parent-window=<n>]`: the launcher Desktop writes adds
 * `--session`, and Chrome adds the caller's origin. Only the one extension the session names is served.
 */

type Out = (message: unknown) => void;
/** What may wait for the handshake, in all (host.cs uses the same limit). */
const MAX_QUEUED = 1024 * 1024;

export function runChromeHost(argv: string[], io: { stdin: NodeJS.ReadableStream; stdout: NodeJS.WritableStream; exit(code: number): void;
  readFile?(path: string): string; connect?(path: string): Socket }) {
  const sessionAt = argv.indexOf("--session");
  const sessionFile = sessionAt >= 0 ? argv[sessionAt + 1] : undefined;
  const origin = argv.find((arg) => arg.startsWith("chrome-extension://"));
  let ended = false;
  const toChrome: Out = (message) => {
    const frame = encodeFrame(message);
    // Chrome closes the port on a larger message; Desktop keeps its own messages small, so this only drops a broken one.
    if (frame.length - 4 > MAX_TO_CHROME) return;
    io.stdout.write(frame);
  };
  const finish = (code: number, status?: string) => {
    if (ended) return;
    ended = true;
    if (status) toChrome({ t: "host", status });
    // Let stdout drain before leaving, so the last status reaches the extension.
    io.stdout.write("", () => io.exit(code));
  };

  let session: ReturnType<typeof readChromeSession> = null;
  try { session = sessionFile ? readChromeSession((io.readFile ?? ((path) => readFileSync(path, "utf8")))(sessionFile)) : null; } catch { session = null; }
  if (!session) { finish(1, "desktop-unavailable"); return; }
  if (origin !== chromeExtensionOrigin(session.extensionId)) { finish(1, "wrong-extension"); return; }
  const { secret } = session;

  let pipe: Socket;
  try { pipe = (io.connect ?? ((path) => connect(path)))(session.pipe); } catch { finish(1, "desktop-unavailable"); return; }
  const nonce = newNonce();
  let ready = false;
  // Set once Desktop's proof checks out: a ready that comes before it is refused.
  let proven = false;
  const queued: unknown[] = [];
  let queuedBytes = 0;
  const toDesktop: Out = (message) => { if (!pipe.destroyed) pipe.write(encodeFrame(message)); };
  const timer = setTimeout(() => { pipe.destroy(); finish(1, "desktop-unavailable"); }, 5_000);

  pipe.on("connect", () => toDesktop({ t: "hello", v: 1, origin, nonce }));
  pipe.on("error", () => finish(1, ready ? "desktop-closed" : "desktop-unavailable"));
  pipe.on("close", () => finish(0, ready ? "desktop-closed" : "desktop-unavailable"));
  pipe.on("data", frameReader((message) => {
    const frame = message as { t?: unknown; nonce?: unknown; proof?: unknown };
    if (ready) { toChrome(message); return; }
    if (frame.t === "challenge" && typeof frame.nonce === "string" && /^[0-9a-f]{64}$/.test(frame.nonce)) {
      // Desktop proves it holds the secret before anything from Chrome reaches it.
      if (!sameProof(proofOf(secret, "desktop", nonce), frame.proof)) { pipe.destroy(); finish(1, "desktop-unavailable"); return; }
      proven = true;
      toDesktop({ t: "auth", proof: proofOf(secret, "host", frame.nonce) });
      return;
    }
    if (frame.t === "ready" && proven) {
      clearTimeout(timer);
      ready = true;
      toChrome({ t: "host", status: "connected" });
      for (const item of queued.splice(0)) toDesktop(item);
      return;
    }
    pipe.destroy();
    finish(1, "desktop-unavailable");
  }, () => { pipe.destroy(); finish(1, "desktop-closed"); }, MAX_TO_CHROME));

  io.stdin.on("data", frameReader((message) => {
    if (ready) toDesktop(message);
    // Before ready only a few small messages wait (an early question); anything past that is dropped, not held.
    else {
      const size = Buffer.byteLength(JSON.stringify(message));
      if (queued.length < 32 && queuedBytes + size <= MAX_QUEUED) { queued.push(message); queuedBytes += size; }
    }
  }, () => finish(1), MAX_FROM_CHROME));
  // Chrome closes stdin when the extension disconnects: the host ends and the pipe with it.
  io.stdin.on("end", () => { pipe.destroy(); finish(0); });
}

const isMain = typeof require !== "undefined" && typeof module !== "undefined" && require.main === module;
if (isMain || process.env.TOMVERSE_CHROME_HOST_MAIN === "1") {
  runChromeHost(process.argv.slice(2), { stdin: process.stdin, stdout: process.stdout, exit: (code) => process.exit(code) });
}
