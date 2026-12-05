import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * The wire between Tomverse Desktop, its Chrome native messaging host and the Tomverse Chrome extension. Chrome talks to the host
 * over stdio in its native messaging format (a 32-bit little-endian length, then UTF-8 JSON); the host talks to the running Desktop
 * over a named pipe (a local socket elsewhere) in the same format, so it only relays frames once both sides proved who they are.
 *
 * Both ends know a secret Desktop writes for each start of the link (and rotates when the switch is turned on again). The host proves
 * it to Desktop and Desktop proves it to the host, so neither a process that took the pipe name nor a host it did not write can join.
 * The host only runs for the one extension id the manifest allows, and passes the origin Chrome gave it on to Desktop.
 */

/** The native messaging host name in the manifest and in the registry key. */
export const CHROME_HOST_NAME = "app.tomverse.desktop";
/**
 * The id of the Tomverse Chrome extension, fixed by the public key in its manifest (apps/chrome-extension/manifest.json). A store
 * listing gets its own id: the manifest's allowed_origins then has to name that one (a store submission is the owner's decision).
 */
export const CHROME_EXTENSION_ID = "ikdginiachbpajojnipdengelibnfnae";
export const chromeExtensionOrigin = (id = CHROME_EXTENSION_ID) => `chrome-extension://${id}/`;

/** Chrome refuses a message from a host larger than 1 MB; the extension may send up to 64 MiB. */
export const MAX_TO_CHROME = 1024 * 1024;
export const MAX_FROM_CHROME = 64 * 1024 * 1024;

export function encodeFrame(message: unknown): Buffer {
  const body = Buffer.from(JSON.stringify(message), "utf8");
  const head = Buffer.alloc(4);
  head.writeUInt32LE(body.length, 0);
  return Buffer.concat([head, body]);
}

/** Reads frames from a byte stream: push chunks in, get whole messages out. A frame above `max` ends the stream (`onError`). */
export function frameReader(onMessage: (message: unknown) => void, onError: (reason: string) => void, max = MAX_FROM_CHROME) {
  let buffer: Buffer = Buffer.alloc(0);
  let broken = false;
  return (chunk: Buffer) => {
    if (broken) return;
    buffer = buffer.length ? Buffer.concat([buffer, chunk]) : chunk;
    while (buffer.length >= 4) {
      const size = buffer.readUInt32LE(0);
      if (size > max) { broken = true; onError("frame too large"); return; }
      if (buffer.length < 4 + size) return;
      const body = buffer.subarray(4, 4 + size);
      buffer = buffer.subarray(4 + size);
      let parsed: unknown;
      try { parsed = JSON.parse(body.toString("utf8")); } catch { broken = true; onError("frame is not JSON"); return; }
      onMessage(parsed);
    }
  };
}

export const newNonce = () => randomBytes(32).toString("hex");
export const newSecret = () => randomBytes(32).toString("hex");
export const proofOf = (secret: string, who: "desktop" | "host", nonce: string) =>
  createHmac("sha256", Buffer.from(secret, "hex")).update(`${who}:${nonce}`).digest("hex");
export function sameProof(expected: string, given: unknown): boolean {
  if (typeof given !== "string" || given.length !== expected.length || !/^[0-9a-f]+$/.test(given)) return false;
  return timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(given, "hex"));
}

/** What Desktop writes for the host: where the pipe is, the secret, and the one extension it serves. */
export type ChromeSession = { version: 1; pipe: string; secret: string; extensionId: string };
export function readChromeSession(text: string): ChromeSession | null {
  try {
    const value = JSON.parse(text) as Partial<ChromeSession>;
    if (value.version !== 1 || typeof value.pipe !== "string" || !/^[0-9a-f]{64}$/.test(value.secret ?? "") ||
      !/^[a-p]{32}$/.test(value.extensionId ?? "")) return null;
    return value as ChromeSession;
  } catch { return null; }
}
