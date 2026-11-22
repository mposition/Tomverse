import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { createReadStream } from "node:fs";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, normalize, resolve } from "node:path";
import { setTimeout } from "node:timers/promises";
import { parseArgs, promisify } from "node:util";
import { extractFile, listPackage } from "@electron/asar";
import { FuseState, FuseV1Options, getCurrentFuseWire } from "@electron/fuses";

const name = "Tomverse Desktop";
const { values } = parseArgs({ options: { out: { type: "string" }, previous: { type: "string" }, target: { type: "string" } } });
const host = `${process.platform}-${process.arch}`;
const target = values.target ?? host;
if (!["win32-x64", "darwin-x64", "darwin-arm64", "linux-x64"].includes(target)) throw new Error("Unsupported package target.");
const [platform, arch] = target.split("-");
const bundle = resolve(values.out ?? "dist/package", `${name}-${target}`);
const appBundle = join(bundle, name + ".app");
const binary = platform === "win32" ? join(bundle, name + ".exe") : join(bundle, name);
const archive = platform === "darwin" ? join(appBundle, "Contents", "Resources", "app.asar")
  : join(bundle, "resources", "app.asar");
const fuses = await getCurrentFuseWire(platform === "darwin" ? appBundle : binary);
assert.equal(fuses[FuseV1Options.RunAsNode], FuseState.DISABLE);
assert.equal(fuses[FuseV1Options.EnableNodeOptionsEnvironmentVariable], FuseState.DISABLE);
assert.equal(fuses[FuseV1Options.EnableNodeCliInspectArguments], FuseState.DISABLE);
assert.equal(fuses[FuseV1Options.OnlyLoadAppFromAsar], FuseState.ENABLE);
assert.equal(fuses[FuseV1Options.EnableEmbeddedAsarIntegrityValidation],
  platform === "linux" ? FuseState.DISABLE : FuseState.ENABLE);
const manifest = JSON.parse(extractFile(archive, "package.json").toString("utf8"));
assert.equal(manifest.productName, name);
if (platform === "linux") assert.equal(manifest.desktopName, "app.tomverse.desktop.desktop");
if (platform !== "darwin") {
  assert.match(await readFile(join(bundle, "LICENSE"), "utf8"), /Copyright.*Electron/i);
  assert.match(await readFile(join(bundle, "LICENSES.chromium.html"), "utf8"), /Chromium/);
}
const notices = await readFile(join(dirname(archive), "THIRD_PARTY_NOTICES.txt"), "utf8");
assert.match(notices, /\bzod@[^\n]+\(MIT\)/);
assert.match(notices, /^## react - .+\(MIT\)$/m);
assert.match(notices, /^## lucide-react - .+\(ISC\)$/m);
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
  const profile = await mkdtemp(join(tmpdir(), "tomverse-package-smoke-"));
  const run = promisify(execFile);
  let child;
  let exited;
  const standaloneEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) => name.toLowerCase() !== "path"));
  const powershell = (command) => run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command], { timeout: 3_000 });

  function launch(executable, args) {
    child = spawn(executable, [`--user-data-dir=${profile}`, ...args], {
      env: { ...standaloneEnv, PATH: profile, ELECTRON_RUN_AS_NODE: "1" }, stdio: "ignore", windowsHide: true,
    });
    exited = once(child, "exit");
    void exited.catch(() => {});
  }

  async function windowHandle() {
    const deadline = Date.now() + 25_000;
    while (Date.now() < deadline && child.exitCode === null && child.pid) {
      const { stdout } = await powershell(
        `$window = Get-Process -Id ${child.pid} -ErrorAction SilentlyContinue; if ($window.MainWindowTitle -eq '${name}') { $window.MainWindowHandle.ToString('x') }`);
      const handle = stdout.trim();
      if (/^[0-9a-f]+$/i.test(handle) && handle !== "0") return handle;
      await setTimeout(150);
    }
    assert.fail(`Packaged application exited early or never showed its window (exit code ${child.exitCode}).`);
  }

  async function expectExit(code) {
    assert.equal(await Promise.race([exited.then(([status]) => status), setTimeout(6_000, "timeout", { ref: false })]), code);
  }

  async function close() {
    await powershell(`(Get-Process -Id ${child.pid} -ErrorAction SilentlyContinue).CloseMainWindow() | Out-Null`);
    await expectExit(0);
  }

  async function verifySavedLanguage(executable) {
    launch(executable, ["--force-renderer-accessibility"]);
    const handle = await windowHandle();
    const labels = ["Arbeitsbereiche"];
    const { stdout } = await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-File",
      resolve("tests", "windows-accessibility.ps1"), "-WindowHandle", handle], {
      env: { ...process.env, TOMVERSE_UIA_TEST_LABELS: JSON.stringify(labels) }, timeout: 9_000,
    });
    assert.ok(JSON.parse(stdout)[labels[0]], "The saved German profile must reach the actual Windows accessibility tree.");
    await close();
  }

  try {
    launch(binary, ["--desktop-fixture", join(profile, "must-not-be-opened.json")]);
    await windowHandle();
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
    await close();
    launch(binary, ["--remote-debugging-port=0"]);
    await expectExit(64);

    if (values.previous) {
      const previous = resolve(values.previous);
      const previousArchive = join(previous, "resources", "app.asar");
      const prior = JSON.parse(extractFile(previousArchive, "package.json").toString("utf8"));
      assert.equal(prior.productName, manifest.productName);
      assert.equal(prior.name, manifest.name);
      assert.ok(manifest.version.localeCompare(prior.version, "en", { numeric: true }) > 0);
      const priorBinary = join(previous, name + ".exe");
      await writeFile(join(profile, "language.txt"), "de");
      await verifySavedLanguage(priorBinary);
      const before = await readFile(join(profile, "window-bounds.json"), "utf8");
      await verifySavedLanguage(binary);
      assert.equal(await readFile(join(profile, "language.txt"), "utf8"), "de");
      assert.equal(await readFile(join(profile, "window-bounds.json"), "utf8"), before);
      await verifySavedLanguage(priorBinary);
      return { from: prior.version, to: manifest.version, languageAndWindowRestored: true, rollbackRelaunched: true };
    }
  } finally {
    if (child && child.exitCode === null && child.signalCode === null) {
      child.kill();
      await exited?.catch(() => {});
    }
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

const nativeWindowSmoke = target === host && platform === "win32";
if (values.previous && !nativeWindowSmoke) throw new Error("The portable upgrade smoke test requires Windows.");
const portableUpgrade = nativeWindowSmoke ? await verifyWindows() : undefined;
async function sha256(path) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

console.log(JSON.stringify({
  platform, arch, fixtureExcluded: true, title: name, verifiedFuses: true,
  nativeWindowSmoke, iconSha256: createHash("sha256").update(icon).digest("hex"),
  nativeTaskbarIcon: nativeWindowSmoke,
  standaloneCodeWorker: nativeWindowSmoke,
  archiveEntries: archivePaths.length,
  archiveSha256: await sha256(archive),
  thirdPartyNotices: true,
  portableUpgrade,
  executableSha256: platform === "darwin" ? undefined : await sha256(binary),
}));
