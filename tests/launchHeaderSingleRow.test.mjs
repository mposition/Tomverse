import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const chrome = readFileSync(resolve(ROOT, "components/marketing/MarketingChrome.tsx"), "utf8");
const launchHeader = chrome.slice(chrome.indexOf("function LaunchMarketingHeader"), chrome.indexOf("function LaunchMarketingFooter"));

test("launch header keeps brand, language switcher and menu on one phone row", () => {
  assert.ok(launchHeader.length > 0, "LaunchMarketingHeader not found");
  assert.ok(!/"flex flex-wrap"\} min-h-\[72px\]/.test(launchHeader), "the header row must not wrap below the brand on phones");
  assert.match(launchHeader, /: "flex"\} min-h-\[72px\]/);
});

test("launch header language switcher is a shrinkable flex item", () => {
  assert.match(launchHeader, /<div className="flex min-w-0 \[&>label\]:h-\[44px\][^"]*">\s*<MarketingLanguageSwitcher \/>/);
});

test("launch header hides the language icon on phones so the selected name is not truncated at 320px", () => {
  assert.match(launchHeader, /<div className="flex min-w-0 [^"]*max-sm:\[&>label>svg\]:hidden[^"]*">\s*<MarketingLanguageSwitcher \/>/);
});

test("below 300px the header row wraps so the language switcher keeps a usable width", () => {
  // 390px at 150% zoom is 260px: brand and menu leave the switcher no width on one row.
  assert.match(launchHeader, /: "flex"\} min-h-\[72px\] max-\[299px\]:flex-wrap /);
});
