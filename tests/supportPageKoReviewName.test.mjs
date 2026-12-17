import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * The Korean marketing nav names the Review product "답변 비교", so the support
 * page body has to use the same name instead of the English one.
 */

const ROOT = resolve(import.meta.dirname, "..");
const supportSource = readFileSync(
  resolve(ROOT, "components/marketing/SupportPageContent.tsx"),
  "utf8"
);
const chromeSource = readFileSync(
  resolve(ROOT, "components/marketing/MarketingChrome.tsx"),
  "utf8"
);

const koBlock = () => {
  const start = supportSource.indexOf('"ko": {');
  const end = supportSource.indexOf('"zh": {', start);
  assert.ok(start >= 0 && end > start, "Korean support copy not found");
  return supportSource.slice(start, end);
};

test("Korean support copy names Review the way the nav does", () => {
  assert.match(chromeSource, /ko: \{\n\s+chat: "채팅", review: "답변 비교",/);
  const ko = koBlock();
  assert.match(ko, /"appCta": "답변 비교 열기"/);
  assert.match(ko, /"messageExample": "예: 답변 비교에서 PDF를/);
  assert.doesNotMatch(ko, /"appCta": "Review/);
  assert.doesNotMatch(ko, /"messageExample": "[^"]*Review에서/);
});

test("support info card labels stay readable on a 320px screen in every language", () => {
  // One shared element renders the three labels for every language, so a single
  // class check covers all of them: at least text-sm, and darker than zinc-500.
  const label = /<p className="([^"]*)" data-testid="support-info-label">/.exec(supportSource);
  assert.ok(label, "support info label element exists");
  assert.match(label[1], /\btext-sm\b/);
  assert.doesNotMatch(label[1], /\btext-xs\b/);
  assert.match(label[1], /\btext-zinc-700\b/);
  assert.match(label[1], /\bdark:text-zinc-200\b/);
});

test("support form marks the email and message fields as required in every language", () => {
  const markers = supportSource.match(/"requiredMarker": "[^"]+"/g) ?? [];
  const traceLabels = supportSource.match(/"traceInput": "[^"]+"/g) ?? [];
  assert.ok(traceLabels.length > 0);
  assert.equal(markers.length, traceLabels.length, "every language has a required marker");
  assert.match(koBlock(), /"requiredMarker": "필수"/);

  const visibleMarker = /\{page\.(emailInput|messageInput)\}\n\s+<span data-testid="support-required-marker"[^>]*>\(\{page\.requiredMarker\}\)<\/span>/g;
  assert.deepEqual([...supportSource.matchAll(visibleMarker)].map((m) => m[1]), ["emailInput", "messageInput"]);
  // The native attribute is what announces the requirement to assistive technology.
  assert.match(supportSource, /type="email"\n\s+required\n/);
  assert.match(supportSource, /<textarea\n\s+required\n/);
});
