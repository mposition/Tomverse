import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { createReadStream } from "node:fs";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, normalize, resolve } from "node:path";
import { setTimeout } from "node:timers/promises";
import { promisify } from "node:util";
import { extractFile, listPackage } from "@electron/asar";
import { FuseState, FuseV1Options, getCurrentFuseWire } from "@electron/fuses";

const name = "Tomverse Desktop";
const bundle = resolve("dist/package", `${name}-${process.platform}-${process.arch}`);
const appBundle = join(bundle, name + ".app");
const binary = process.platform === "win32" ? join(bundle, name + ".exe") : join(bundle, name);
const archive = process.platform === "darwin" ? join(appBundle, "Contents", "Resources", "app.asar")
  : join(bundle, "resources", "app.asar");
const fuses = await getCurrentFuseWire(process.platform === "darwin" ? appBundle : binary);
assert.equal(fuses[FuseV1Options.RunAsNode], FuseState.DISABLE);
assert.equal(fuses[FuseV1Options.EnableNodeOptionsEnvironmentVariable], FuseState.DISABLE);
assert.equal(fuses[FuseV1Options.EnableNodeCliInspectArguments], FuseState.DISABLE);
assert.equal(fuses[FuseV1Options.OnlyLoadAppFromAsar], FuseState.ENABLE);
assert.equal(fuses[FuseV1Options.EnableEmbeddedAsarIntegrityValidation],
  process.platform === "linux" ? FuseState.DISABLE : FuseState.ENABLE);
const manifest = JSON.parse(extractFile(archive, "package.json").toString("utf8"));
assert.equal(manifest.productName, name);
const archivePaths = listPackage(archive).map((entry) => entry.replaceAll("\\", "/").slice(1));
const expectedArchivePaths = [
  "package.json", "dist", "dist/host", "dist/host/main.cjs", "dist/host/preload.cjs",
  "dist/host/runner-process.cjs", "dist/host/tomverse-icon.ico", "dist/host/tomverse-icon.png",
  "dist/renderer", "dist/renderer/index.html", "dist/renderer/assets",
];
for (const entry of expectedArchivePaths) assert.ok(archivePaths.includes(entry), `Missing packaged entry ${entry}.`);
for (const entry of archivePaths) {
  assert.ok(expectedArchivePaths.includes(entry) ||
    /^dist\/renderer\/assets\/[\w-]+-[\w-]+\.(js|css|png|svg|woff2)$/.test(entry), `Unexpected packaged entry ${entry}.`);
}
const main = extractFile(archive, normalize(manifest.main));
assert.equal(main.includes("--desktop-fixture"), false);
assert.ok(extractFile(archive, normalize("dist/host/runner-process.cjs")).includes("Tomverse Code"));
const icon = extractFile(archive, join("dist", "host", "tomverse-icon.png"));
assert.deepEqual(icon, await readFile("../../public/tomverse-logo.png"));
assert.match(extractFile(archive, join("dist", "renderer", "index.html")).toString("utf8"), /<title>Tomverse Desktop<\/title>/);

async function verifyWindows() {
  assert.match(await readFile(join(bundle, "LICENSE"), "utf8"), /Copyright.*Electron/i);
  assert.match(await readFile(join(bundle, "LICENSES.chromium.html"), "utf8"), /Chromium/);
  const profile = await mkdtemp(join(tmpdir(), "tomverse-package-smoke-"));
  const run = promisify(execFile);
  let child;
  let exited;
  try {
    const standaloneEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) => name.toLowerCase() !== "path"));
    child = spawn(binary, [
      `--user-data-dir=${profile}`, "--desktop-fixture", join(profile, "must-not-be-opened.json"),
    ], { env: { ...standaloneEnv, PATH: profile, ELECTRON_RUN_AS_NODE: "1" }, stdio: "ignore", windowsHide: true });
    exited = once(child, "exit");
    // Handle spawn errors immediately while polling for the window.
    void exited.catch(() => {});
    let title = "";
    const deadline = Date.now() + 25_000;
    while (Date.now() < deadline && child.exitCode === null && child.pid) {
      const { stdout } = await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
        `(Get-Process -Id ${child.pid} -ErrorAction SilentlyContinue).MainWindowTitle`], { timeout: 3_000 });
      title = stdout.trim();
      if (title === name) break;
      await setTimeout(150);
    }
    assert.equal(title, name, `Packaged application exited early or never showed its window (exit code ${child.exitCode}).`);
    const { stdout } = await run("powershell.exe", ["-NoProfile", "-NonInteractive",
      "-File", resolve("scripts", "read-windows-taskbar.ps1"), "-ProcessId", String(child.pid),
      "-ReferenceIcon", resolve("../../app/favicon.ico")], { timeout: 12_000 });
    const taskbar = JSON.parse(stdout);
    assert.equal(taskbar.appId, "app.tomverse.desktop");
    assert.equal(taskbar.name, name);
    assert.equal(taskbar.command, `"${binary}"`);
    assert.equal(taskbar.icon.replace(/,0$/, ""), binary);
    assert.equal(taskbar.iconMatches, true, "Both Windows shell icon sizes must match the Tomverse icon.");
    const runtime = await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
      `(Get-CimInstance Win32_Process -Filter 'ParentProcessId = ${child.pid}' | Where-Object { $_.CommandLine -match 'utility-sub-type=node\\.mojom\\.NodeService' }).Name`],
    { timeout: 8_000 });
    assert.match(runtime.stdout, /Tomverse Desktop\.exe/i, "The packaged executable must start its bundled Code worker with an empty PATH.");
    await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
      `(Get-Process -Id ${child.pid} -ErrorAction SilentlyContinue).CloseMainWindow() | Out-Null`], { timeout: 3_000 });
    assert.equal(await Promise.race([exited.then(([code]) => code), setTimeout(6_000, "timeout", { ref: false })]), 0);
    const rejected = spawn(binary, [`--user-data-dir=${profile}`, "--remote-debugging-port=0"], {
      stdio: "ignore", windowsHide: true,
    });
    child = rejected;
    exited = once(rejected, "exit");
    assert.equal(await Promise.race([exited.then(([code]) => code), setTimeout(6_000, "timeout", { ref: false })]), 64);
  } finally {
    if (child && child.exitCode === null && child.signalCode === null) {
      child.kill();
      await exited?.catch(() => {});
    }
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

if (process.platform === "win32") await verifyWindows();
async function sha256(path) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

console.log(JSON.stringify({
  platform: process.platform, arch: process.arch, fixtureExcluded: true, title: name, verifiedFuses: true,
  nativeWindowSmoke: process.platform === "win32", iconSha256: createHash("sha256").update(icon).digest("hex"),
  nativeTaskbarIcon: process.platform === "win32",
  standaloneCodeWorker: process.platform === "win32",
  archiveEntries: archivePaths.length,
  archiveSha256: await sha256(archive),
  executableSha256: process.platform === "darwin" ? undefined : await sha256(binary),
}));
