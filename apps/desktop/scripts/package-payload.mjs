import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { extractFile, listPackage } from "@electron/asar";

const appEntries = new Set([
  "package.json", "dist", "dist/host", "dist/host/main.cjs", "dist/host/preload.cjs",
  "dist/host/runner-process.cjs", "dist/host/tomverse-icon.ico", "dist/host/tomverse-icon.png",
  "dist/renderer", "dist/renderer/index.html", "dist/renderer/assets",
]);
const commonRuntime = [
  "chrome_100_percent.pak", "chrome_200_percent.pak", "icudtl.dat", "LICENSE", "LICENSES.chromium.html",
  "resources.pak", "snapshot_blob.bin", "v8_context_snapshot.bin", "version", "vk_swiftshader_icd.json",
];
const runtimeByTarget = {
  win32: ["Tomverse Desktop.exe", "d3dcompiler_47.dll", "dxcompiler.dll", "electron_wer.dll",
    "ffmpeg.dll", "vk_swiftshader.dll", "vulkan-1.dll"],
  linux: ["Tomverse Desktop", "chrome_crashpad_handler", "chrome-sandbox",
    "libffmpeg.so", "libvk_swiftshader.so", "libvulkan.so.1"],
};

export function inspectAppArchive(archive) {
  const entries = listPackage(archive).map((entry) => entry.replaceAll("\\", "/").slice(1));
  const actual = new Set(entries);
  for (const entry of appEntries) assert.ok(actual.has(entry), `Missing packaged entry ${entry}.`);
  for (const entry of actual) {
    assert.ok(appEntries.has(entry) ||
      /^dist\/renderer\/assets\/[\w-]+-[\w-]+\.(js|css|png|svg|woff2)$/.test(entry), `Unexpected packaged entry ${entry}.`);
  }
  const manifest = JSON.parse(extractFile(archive, "package.json").toString("utf8"));
  assert.equal(manifest.name, "tomverse-desktop");
  assert.equal(manifest.productName, "Tomverse Desktop");
  assert.equal(manifest.main, "dist/host/main.cjs");
  const main = extractFile(archive, join("dist", "host", "main.cjs"));
  assert.equal(main.includes("--desktop-fixture"), false, "The packaged app contains the development fixture launcher.");
  return { manifest, entries: entries.length };
}

export async function inspectPortablePayload(bundle, platform) {
  const runtime = runtimeByTarget[platform];
  assert.ok(runtime, `Unsupported portable payload platform ${platform}.`);
  const expected = new Set([...commonRuntime, ...runtime]);
  const directories = new Set(["resources", "locales"]);
  const files = [];
  for (const entry of await readdir(bundle, { withFileTypes: true })) {
    if (entry.isFile() && expected.delete(entry.name)) {
      files.push(entry.name);
    } else {
      assert.ok(entry.isDirectory() && directories.delete(entry.name), `Unexpected portable bundle entry ${entry.name}.`);
    }
  }
  assert.equal(expected.size + directories.size, 0, `Missing portable bundle entries: ${[...expected, ...directories].join(", ")}.`);

  const resources = new Set(["app.asar", "THIRD_PARTY_NOTICES.txt"]);
  if (platform === "win32") resources.add("tomverse-icon.ico");
  for (const entry of await readdir(join(bundle, "resources"), { withFileTypes: true })) {
    assert.ok(entry.isFile() && resources.delete(entry.name), `Unexpected portable bundle entry resources/${entry.name}.`);
    files.push(join("resources", entry.name));
  }
  assert.equal(resources.size, 0, `Missing portable resources: ${[...resources].join(", ")}.`);

  const locales = await readdir(join(bundle, "locales"), { withFileTypes: true });
  assert.ok(locales.some((entry) => entry.name === "en-US.pak"), "Missing Electron en-US locale.");
  for (const entry of locales) {
    assert.ok(entry.isFile() && /^[a-z]{2,3}(?:-(?:[A-Z]{2}|[0-9]{3}))?\.pak$/.test(entry.name),
      `Unexpected portable bundle entry locales/${entry.name}.`);
    files.push(join("locales", entry.name));
  }
  return files.sort();
}
