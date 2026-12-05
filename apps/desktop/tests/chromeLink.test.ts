import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import test from "node:test";
import { runChromeHost } from "../src/chrome-host/host";
import { createChromeLink, type ChromeAsk, type ChromeEvent } from "../src/host/chrome-link";
import { CHROME_EXTENSION_ID, chromeExtensionOrigin, encodeFrame, frameReader, newSecret, readChromeSession, type ChromeSession } from "../src/host/chrome-protocol";

const pipePath = (token: string) => process.platform === "win32" ? `\\\\.\\pipe\\tomverse-chrome-test-${token}` : join(tmpdir(), `tvct-${token}.sock`);

/** Desktop's link on a real pipe, with its session file in a temporary folder (never the person's profile). */
async function desktop() {
  const dir = mkdtempSync(join(tmpdir(), "tomverse-chrome-link-"));
  const sessionFile = join(dir, "session.json");
  const events: ChromeEvent[] = [];
  const asks: ChromeAsk[] = [];
  const statuses: boolean[] = [];
  const link = createChromeLink({
    extensionId: CHROME_EXTENSION_ID, pipePath,
    writeSession: (session) => { if (session) writeFileSync(sessionFile, JSON.stringify(session)); else rmSync(sessionFile, { force: true }); },
    onEvent: (event) => events.push(event),
    onAsk: async (ask) => { asks.push(ask); return { ok: true }; },
    onControl: () => undefined,
    onStatus: (connected) => statuses.push(connected),
  });
  await link.start();
  return { link, dir, sessionFile, events, asks, statuses, session: () => readChromeSession(readFileSync(sessionFile, "utf8"))!,
    close: async () => { await link.stop(); rmSync(dir, { recursive: true, force: true }); } };
}

/** The host as Chrome starts it: stdio carries native messaging frames, the exit code is recorded. */
function host(args: string[]) {
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const received: Array<Record<string, unknown>> = [];
  let exit: number | undefined;
  const exited = new Promise<number>((resolve) => {
    stdout.on("data", frameReader((message) => received.push(message as Record<string, unknown>), () => undefined));
    runChromeHost(args, { stdin, stdout, exit: (code) => { exit = code; resolve(code); } });
  });
  const until = async (check: () => boolean, ms = 5_000) => {
    for (let waited = 0; !check(); waited += 20) {
      if (waited > ms) throw new Error("timed out: " + JSON.stringify(received));
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  };
  return { stdin, received, exited, until, exitCode: () => exit, send: (message: unknown) => stdin.write(encodeFrame(message)) };
}

test("frames round-trip, and a frame above the limit ends the stream", () => {
  const got: unknown[] = [];
  let error = "";
  const read = frameReader((message) => got.push(message), (reason) => { error = reason; }, 64);
  const frame = encodeFrame({ a: "한글" });
  read(frame.subarray(0, 3));
  read(frame.subarray(3));
  assert.deepEqual(got, [{ a: "한글" }]);
  read(encodeFrame({ big: "x".repeat(100) }));
  assert.equal(error, "frame too large");
});

test("the host and Desktop prove the secret to each other, then relay both ways", async () => {
  const d = await desktop();
  const h = host(["--session", d.sessionFile, chromeExtensionOrigin(), "--parent-window=0"]);
  try {
    await h.until(() => h.received.some((message) => message.status === "connected"));
    await h.until(() => d.link.connected());
    // Desktop asks the extension; the extension answers through the host.
    const answer = d.link.call("where", {});
    await h.until(() => h.received.some((message) => message.t === "call"));
    const call = h.received.find((message) => message.t === "call")!;
    assert.equal(call.cmd, "where");
    h.send({ t: "result", id: call.id, ok: true, value: { url: "http://localhost:3000/" } });
    assert.deepEqual(await answer, { url: "http://localhost:3000/" });
    h.send({ t: "event", event: "navigated", url: "http://localhost:3000/a" });
    h.send({ t: "ask", id: "q1", text: "What changed?" });
    await h.until(() => d.events.length === 1 && d.asks.length === 1);
    assert.equal(d.asks[0]!.text, "What changed?");
    await h.until(() => h.received.some((message) => message.t === "asked" && message.id === "q1" && message.ok === true));
    d.link.feed({ task: null, agent: null, canAsk: false });
    await h.until(() => h.received.some((message) => message.t === "feed"));
  } finally {
    h.stdin.end();
    await h.exited;
    await d.close();
  }
  assert.deepEqual(d.statuses.slice(0, 1), [true]);
});

test("the host serves only the extension the session names", async () => {
  const d = await desktop();
  try {
    const other = host(["--session", d.sessionFile, "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/"]);
    assert.equal(await other.exited, 1);
    assert.ok(other.received.some((message) => message.status === "wrong-extension"));
    assert.equal(d.link.connected(), false);
  } finally { await d.close(); }
});

test("a host that does not know the secret never joins Desktop", async () => {
  const d = await desktop();
  const forged = join(d.dir, "forged.json");
  writeFileSync(forged, JSON.stringify({ ...d.session(), secret: newSecret() } satisfies ChromeSession));
  try {
    const h = host(["--session", forged, chromeExtensionOrigin()]);
    assert.equal(await h.exited, 1);
    assert.ok(!h.received.some((message) => message.status === "connected"));
    assert.equal(d.link.connected(), false);
  } finally { await d.close(); }
});

for (const [how, reply] of [["a forged proof", { t: "challenge", nonce: "a".repeat(64), proof: "b".repeat(64) }], ["no proof at all", { t: "ready" }]] as const) {
  test(`a process that took the pipe name without the secret gets nothing from the extension (${how})`, { timeout: 20_000 }, async () => {
    const token = randomBytes(8).toString("hex");
    const path = pipePath(token);
    const dir = mkdtempSync(join(tmpdir(), "tomverse-chrome-squat-"));
    const seen: unknown[] = [];
    const squatter = createServer((socket) => {
      socket.on("data", frameReader((message) => {
        seen.push(message);
        if ((message as { t?: string }).t === "hello") socket.write(encodeFrame(reply));
      }, () => undefined));
    });
    await new Promise<void>((resolve) => squatter.listen(path, resolve));
    const sessionFile = join(dir, "session.json");
    writeFileSync(sessionFile, JSON.stringify({ version: 1, pipe: path, secret: newSecret(), extensionId: CHROME_EXTENSION_ID } satisfies ChromeSession));
    try {
      const h = host(["--session", sessionFile, chromeExtensionOrigin()]);
      h.send({ t: "ask", id: "q1", text: "private question" });
      assert.equal(await h.exited, 1);
      assert.deepEqual(seen.map((message) => (message as { t: string }).t), ["hello"], "only the hello, never the extension's messages");
    } finally {
      await new Promise<void>((resolve) => squatter.close(() => resolve()));
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

test("without Desktop running the host says so and ends", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tomverse-chrome-none-"));
  const sessionFile = join(dir, "session.json");
  writeFileSync(sessionFile, JSON.stringify({ version: 1, pipe: pipePath(randomBytes(8).toString("hex")), secret: newSecret(), extensionId: CHROME_EXTENSION_ID }));
  try {
    const h = host(["--session", sessionFile, chromeExtensionOrigin()]);
    assert.equal(await h.exited, 1);
    assert.ok(h.received.some((message) => message.status === "desktop-unavailable"));
    const missing = host(["--session", join(dir, "missing.json"), chromeExtensionOrigin()]);
    assert.equal(await missing.exited, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("turning the link off rejects what was waiting and removes the session file", async () => {
  const d = await desktop();
  const h = host(["--session", d.sessionFile, chromeExtensionOrigin()]);
  await h.until(() => d.link.connected());
  const waiting = d.link.call("where", {});
  await d.link.stop();
  await assert.rejects(waiting, /turned off/);
  assert.throws(() => readFileSync(d.sessionFile));
  await h.exited;
  rmSync(d.dir, { recursive: true, force: true });
  await assert.rejects(d.link.call("where"), /not connected/);
});
