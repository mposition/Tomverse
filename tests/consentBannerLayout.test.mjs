// Layout and copy contract of the fixed analytics consent bar.
//
// The bar is fixed to the bottom of the viewport, so it must (1) say on a phone
// that collection depends on consent, in every language, and (2) keep the page
// reachable: the bar's height is published on <html> where global CSS can read
// it, and sticky page chrome subtracts it. This reads the sources because
// AnalyticsProvider is a client component that node cannot import.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const provider = readFileSync("components/analytics/AnalyticsProvider.tsx", "utf8");
const globals = readFileSync("app/globals.css", "utf8");
const v2Pages = readFileSync("components/marketing/v2/v2-pages.css", "utf8");

// The opt-in sentence a phone shows must carry the consent condition.
const CONSENT_CONDITION = {
  en: /permission/,
  ko: /동의하면/,
  zh: /经您同意/,
  "zh-Hant": /經您同意/,
  fr: /votre accord/,
  de: /Zustimmung/,
  es: /tu permiso/,
  pt: /sua permissão/,
};

const copyBlock = provider.slice(
  provider.indexOf("export const consentCopy"),
  provider.indexOf("function MarketingTouchObserver")
);

test("the phone consent sentence states the consent condition in every language", () => {
  for (const [lang, pattern] of Object.entries(CONSENT_CONDITION)) {
    const start = copyBlock.search(new RegExp(`\\n  (?:"${lang}"|${lang}): \\{`));
    assert.notEqual(start, -1, `${lang} copy block exists`);
    const rest = copyBlock.slice(start + 1);
    const mobileBody = /\n    mobileBody: "([^"]+)"/.exec(rest)?.[1];
    assert.ok(mobileBody, `${lang} has a mobileBody`);
    assert.match(mobileBody, pattern, `${lang} mobileBody says collection needs consent`);
  }
});

test("the consent bar publishes its height on <html> and globals use it", () => {
  assert.match(provider, /document\.documentElement[\s\S]{0,200}root\.style\.setProperty\("--analytics-consent-bar-height"/);
  assert.doesNotMatch(provider, /body\.style\.setProperty\("--analytics-consent-bar-height"/);
  assert.match(globals, /html\s*\{\s*scroll-padding-bottom:\s*var\(--analytics-consent-bar-height,\s*0px\)/);
});

test("sticky legal contents card leaves room for the consent bar", () => {
  const rule = /\.tv-page \.legal-toc \{[^}]*\}/.exec(v2Pages)?.[0] ?? "";
  assert.match(rule, /max-height:\s*calc\(100vh - 120px - var\(--analytics-consent-bar-height, 0px\)\)/);
});
