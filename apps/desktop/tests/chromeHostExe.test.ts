import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after, before } from "node:test";
import { buildChromeHostExe, windowsCSharpCompiler } from "../scripts/build-chrome-host.mjs";
import { createChromeLink, type ChromeAsk, type ChromeEvent } from "../src/host/chrome-link";
import { CHROME_EXTENSION_ID, chromeExtensionOrigin, encodeFrame, frameReader, newSecret, readChromeSession, type ChromeSession } from "../src/host/chrome-protocol";

/**
 * The compiled Chrome host of a packaged Windows Desktop (src/chrome-host/host.cs), started the way Chrome starts it (stdio frames),
 * against Desktop's real link on a real named pipe: the same cases as host.ts in chromeLink.test.ts. Windows only; temporary folders only.
 */

const skip = windowsCSharpCompiler() ? false : "needs Windows and the .NET Framework C# compiler";
const pipePath = (token: string) => String.raw`\\.\pipe\tomverse-chrome-exe-test-` + token;
let built: string;
let buildDir: string;

before(async () => {
  if (skip) return;
  buildDir = mkdtempSync(join(tmpdir(), "tomverse-chrome-host-exe-"));
  built = await buildChromeHostExe(join(buildDir, "tomverse-chrome-host.exe"));
});
after(() => { if (buildDir) rmSync(buildDir, { recursive: true, force: true }); });

async function desktop() {
  const dir = mkdtempSync(join(tmpdir(), "tomverse-chrome-exe-link-"));
  const sessionFile = join(dir, "session.json");
  const events: ChromeEvent[] = [];
  const asks: ChromeAsk[] = [];
  const link = createChromeLink({
    extensionId: CHROME_EXTENSION_ID, pipePath,
    writeSession: (session) => { if (session) writeFileSync(sessionFile, JSON.stringify(session)); else rmSync(sessionFile, { force: true }); },
    onEvent: (event) => events.push(event),
    onAsk: async (ask) => { asks.push(ask); return { ok: true }; },
    onControl: () => undefined,
    onStatus: () => undefined,
  });
  await link.start();
  return { link, dir, sessionFile, events, asks, session: () => readChromeSession(readFileSync(sessionFile, "utf8"))!,
    close: async () => { await link.stop(); rmSync(dir, { recursive: true, force: true }); } };
}

function host(args: string[]) {
  const child = spawn(built, args, { stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
  setTimeout(() => child.kill(), 30_000).unref();
  const received: Array<Record<string, unknown>> = [];
  let raw = Buffer.alloc(0);
  child.stdout.on("data", (chunk: Buffer) => { raw = Buffer.concat([raw, chunk]); });
  child.stdout.on("data", frameReader((message) => received.push(message as Record<string, unknown>), () => undefined));
  const exited = new Promise<number>((resolve) => child.on("exit", (code) => resolve(code ?? -1)));
  const until = async (check: () => boolean, ms = 8_000) => {
    for (let waited = 0; !check(); waited += 20) {
      if (waited > ms) throw new Error("timed out: " + JSON.stringify(received).slice(0, 400) + " raw=" + raw.length);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  };
  return { child, received, exited, until, raw: () => raw, send: (message: unknown) => child.stdin.write(encodeFrame(message)) };
}

test("the compiled host proves the secret with Desktop, then relays both ways", { skip, timeout: 60_000 }, async () => {
  const d = await desktop();
  const h = host(["--session", d.sessionFile, chromeExtensionOrigin(), "--parent-window=0"]);
  try {
    // A question sent before the handshake ends waits for it; a message too large to hold meanwhile is dropped, not kept.
    h.send({ t: "ask", id: "huge", text: "x".repeat(2 * 1024 * 1024) });
    h.send({ t: "ask", id: "early", text: "Before ready" });
    await h.until(() => h.received.some((message) => message.status === "connected"));
    assert.equal(h.raw().readUInt32LE(0), Buffer.byteLength(JSON.stringify(h.received[0])), "stdout holds frames and nothing else");
    await h.until(() => d.link.connected());
    const answer = d.link.call("where", {});
    await h.until(() => h.received.some((message) => message.t === "call"));
    const call = h.received.find((message) => message.t === "call")!;
    h.send({ t: "result", id: call.id, ok: true, value: { url: "http://localhost:3000/", title: "한글" } });
    assert.deepEqual(await answer, { url: "http://localhost:3000/", title: "한글" });
    h.send({ t: "event", event: "navigated", url: "http://localhost:3000/a" });
    await h.until(() => d.events.length === 1 && d.asks.length === 1);
    assert.equal(d.asks[0]!.text, "Before ready");
    // A large result (a screenshot) passes whole.
    const big = d.link.call("cdp", {});
    await h.until(() => h.received.filter((message) => message.t === "call").length === 2);
    const second = h.received.filter((message) => message.t === "call")[1]!;
    const data = "x".repeat(3 * 1024 * 1024);
    h.send({ t: "result", id: second.id, ok: true, value: { data } });
    assert.equal(((await big) as { data: string }).data.length, data.length);
  } finally {
    // Chrome closes its end of the pipe; end() alone only shuts down writing and the reader never sees the end on Windows.
    h.child.stdin.destroy();
    assert.equal(await h.exited, 0, "the host ends when Chrome closes stdin");
    await d.close();
  }
});

test("the compiled host serves only the extension the session names", { skip, timeout: 60_000 }, async () => {
  const d = await desktop();
  try {
    const other = host(["--session", d.sessionFile, "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/"]);
    assert.equal(await other.exited, 1);
    assert.ok(other.received.some((message) => message.status === "wrong-extension"));
    assert.equal(d.link.connected(), false);
  } finally { await d.close(); }
});

test("a compiled host without the secret never joins Desktop", { skip, timeout: 60_000 }, async () => {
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
  test(`a process that took the pipe name gets only the hello from the compiled host (${how})`, { skip, timeout: 60_000 }, async () => {
    const token = randomBytes(8).toString("hex");
    const path = pipePath(token);
    const dir = mkdtempSync(join(tmpdir(), "tomverse-chrome-exe-squat-"));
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
      assert.deepEqual(seen.map((message) => (message as { t: string }).t), ["hello"]);
    } finally {
      await new Promise<void>((resolve) => squatter.close(() => resolve()));
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

test("without Desktop the compiled host says so and ends", { skip, timeout: 60_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "tomverse-chrome-exe-none-"));
  const sessionFile = join(dir, "session.json");
  writeFileSync(sessionFile, JSON.stringify({ version: 1, pipe: pipePath(randomBytes(8).toString("hex")), secret: newSecret(), extensionId: CHROME_EXTENSION_ID }));
  try {
    const h = host(["--session", sessionFile, chromeExtensionOrigin()]);
    assert.equal(await h.exited, 1);
    assert.ok(h.received.some((message) => message.status === "desktop-unavailable"));
    const missing = host(["--session", join(dir, "missing.json"), chromeExtensionOrigin()]);
    assert.equal(await missing.exited, 1);
    const elsewhere = join(dir, "elsewhere.json");
    writeFileSync(elsewhere, JSON.stringify({ version: 1, pipe: "C:\\not-a-pipe", secret: newSecret(), extensionId: CHROME_EXTENSION_ID }));
    assert.equal(await host(["--session", elsewhere, chromeExtensionOrigin()]).exited, 1, "only a named pipe is ever opened");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
