import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";
import type { configureUpdates } from "../src/host/updates";

test("a downloaded update waits for the active task to finish before requesting a restart", async () => {
  const bundled = await build({
    entryPoints: [fileURLToPath(new URL("../src/host/updates.ts", import.meta.url))],
    bundle: true, write: false, platform: "node", format: "cjs",
    define: { DESKTOP_UPDATE_ORIGIN: '"https://updates.example.test"' },
    plugins: [{
      name: "electron-update-fixture",
      setup(plugin) {
        plugin.onResolve({ filter: /^electron$/ }, () => ({ path: "electron", namespace: "update-fixture" }));
        plugin.onLoad({ filter: /.*/, namespace: "update-fixture" }, () => ({
          contents: "export const app = fixture.app; export const autoUpdater = fixture.autoUpdater;",
        }));
      },
    }],
  });
  const app = Object.assign(new EventEmitter(), { isPackaged: true, getVersion: () => "0.1.0" });
  let installs = 0;
  let feed = "";
  const autoUpdater = Object.assign(new EventEmitter(), {
    setFeedURL: ({ url }: { url: string }) => { feed = url; },
    checkForUpdates: () => undefined,
    quitAndInstall: () => { installs++; },
  });
  const bundleModule = { exports: {} as { configureUpdates: typeof configureUpdates } };
  runInNewContext(bundled.outputFiles[0]!.text, {
    module: bundleModule, exports: bundleModule.exports, fixture: { app, autoUpdater }, URL,
    process: { platform: "win32", arch: "x64", windowsStore: true }, setTimeout, clearTimeout, setInterval, clearInterval,
  });

  let busy = true;
  const stages: string[] = [];
  try {
    const controls = bundleModule.exports.configureUpdates(() => busy, ({ stage }) => stages.push(stage));
    assert.equal(feed, "https://updates.example.test/desktop/updates/win32/x64/0.1.0");
    controls.check();
    autoUpdater.emit("update-available");
    autoUpdater.emit("update-downloaded");
    assert.equal(stages.at(-1), "ready");
    assert.equal(installs, 0, "download completion does not request a restart");
    controls.install();
    assert.equal(installs, 0, "a user request cannot restart the app while Code is active");
    assert.equal(stages.at(-1), "ready");
    busy = false;
    controls.install();
    controls.install();
    assert.equal(installs, 1);
    assert.equal(stages.at(-1), "installing");
  } finally {
    app.emit("will-quit");
  }
});
