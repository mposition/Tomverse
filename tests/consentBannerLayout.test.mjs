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
import { infoPages } from "../components/marketing/marketingInfoContent.ts";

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

test("the bar keeps a compact height budget without shrinking the 44px actions", () => {
  const bar = provider.slice(provider.indexOf('data-variant="bottom-bar"'), provider.indexOf("{showSettingsButton && settingsInlineSlot"));
  // Phone: two 18px sentence lines, 2px between rows, 2px container padding.
  assert.match(bar, /@container\/notice mx-auto max-w-7xl py-0\.5 /);
  assert.match(bar, /flex flex-col gap-0\.5 @md\/notice:flex-row/);
  assert.match(bar, /<p className="[^"]*\bleading-\[18px\][^"]*@md\/notice:leading-5/);
  // The sentence stays at least 14px (consent-bar-copy e2e) and the actions at
  // the 44px pointer-target floor.
  assert.match(bar, /\btext-sm\b/);
  assert.match(provider, /const consentButtonClass =\s*"[^"]*\bmin-h-11\b[^"]*\bmin-w-11\b/);
  assert.match(bar, /data-testid="analytics-consent-dismiss"[\s\S]{0,400}\bsize-11\b/);
});

test("public page roots end above the bar instead of being a full screen taller", () => {
  const utility = /@utility min-h-page \{([^}]*)\}/.exec(globals)?.[1] ?? "";
  assert.match(utility, /min-height:\s*calc\(100vh - var\(--analytics-consent-bar-height, 0px\)\)/);
  const roots = [
    "components/help/HelpCentreHub.tsx",
    "components/help/HelpGuidePage.tsx",
    "components/marketing/AssistantKnowledgeGuide.tsx",
    "components/marketing/ChatWorkspaceGuide.tsx",
    "components/marketing/LandingPageContent.tsx",
    "components/marketing/MarketingInfoPage.tsx",
    "components/marketing/PricingPageContent.tsx",
    "components/marketing/SupportPageContent.tsx",
  ];
  for (const file of roots) {
    const source = readFileSync(file, "utf8");
    assert.match(source, /<main[^>]*className="min-h-page /, `${file} root uses min-h-page`);
    assert.doesNotMatch(source, /<main[^>]*className="[^"]*\bmin-h-screen\b/, `${file} root is not a full 100vh`);
  }
});

test("help-centre and about opening content fills the screen above the bar only while it shows", () => {
  const utility = /@utility first-screen \{([^}]*)\}/.exec(globals)?.[1] ?? "";
  // The 100svh fallback cancels the viewport term when the bar is gone, so the
  // min-height clamps to 0 and pages without the bar keep their layout.
  assert.match(
    utility,
    /min-height:\s*calc\(100svh - var\(--analytics-consent-bar-height, 100svh\) - var\(--first-screen-above, 0px\)\)/,
  );
  const hub = readFileSync("components/help/HelpCentreHub.tsx", "utf8");
  assert.match(hub, /data-testid="help-centre-first-screen" className="first-screen [^"]*\[--first-screen-above:72px\]/);
  const info = readFileSync("components/marketing/MarketingInfoPage.tsx", "utf8");
  // MarketingInfoPage applies the utility only when the page copy sets firstScreen.
  assert.match(info, /data-testid=\{page\.firstScreen \? "marketing-info-first-screen" : "marketing-info-intro"\}/);
  assert.match(info, /page\.firstScreen \? "first-screen \[--first-screen-above:128px\]" : ""/);
  // The sticky header must not be wrapped by the first-screen element, or it
  // would stop sticking once the first screen scrolls away.
  assert.doesNotMatch(hub, /className="first-screen[^"]*">\s*<MarketingHeader/);
});

test("only the about page opts into the first-screen stretch; faq and safety keep their natural height", () => {
  // Owner decision 2026-12-03 (option A): the consent-bar stretch targets about and
  // help-centre only. faq and safety share MarketingInfoPage, so they must not set it.
  for (const [lang, copy] of Object.entries(infoPages.about)) {
    assert.equal(copy.firstScreen, true, `about ${lang} sets firstScreen`);
  }
  for (const key of Object.keys(infoPages).filter((name) => name !== "about")) {
    for (const [lang, copy] of Object.entries(infoPages[key])) {
      assert.ok(!copy.firstScreen, `${key} ${lang} must not set firstScreen`);
    }
  }
  for (const key of ["faq", "safety"]) {
    assert.ok(Object.keys(infoPages[key]).length > 0, `${key} copy is present`);
  }
});
