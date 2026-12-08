import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { pricingPageContent } from "../components/marketing/v2/pricing/pricingPageContent.ts";
import { pricingPageTranslations } from "../components/marketing/v2/pricing/pricingPageContent.i18n.ts";
import { infoPages } from "../components/marketing/marketingInfoContent.ts";
import { withLegalSectionNav } from "../lib/legalSectionNav.ts";

test("Korean Max card names Premium as a model tier, not an unexplained plan", () => {
  const maxTicks = pricingPageContent.ko.plans.ticks.max;
  assert.equal(pricingPageContent.ko.plans.cta[2], "Max로 업그레이드");
  assert.ok(maxTicks.length > 0, "ko Max plan is present");
  for (const tick of maxTicks) assert.doesNotMatch(tick, /Premium 사용량/);
  assert.ok(
    maxTicks.some((tick) => /Premium 등급 모델 사용에는 월 크레딧 및 공정 사용 정책 적용/.test(tick)),
    "the Max card says Premium is a model category under the monthly credits and fair use policy",
  );
});

test("every Max card states the same model comparison limit as the Pro card", () => {
  const all = { ko: pricingPageContent.ko, en: pricingPageContent.en, ...pricingPageTranslations };
  for (const [lang, copy] of Object.entries(all)) {
    const compare = copy.plans.ticks.pro.find((tick) => /3/.test(tick));
    assert.ok(compare, `${lang} Pro card states the comparison limit`);
    assert.ok(copy.plans.ticks.max.includes(compare), `${lang} Max card states the comparison limit`);
  }
});

test("every Max card links its fair-use policy name to the terms section that states it", () => {
  const all = { ko: pricingPageContent.ko, en: pricingPageContent.en, ...pricingPageTranslations };
  assert.equal(Object.keys(all).length, 8);
  for (const [lang, copy] of Object.entries(all)) {
    const phrase = copy.plans.fairUseLink;
    assert.ok(phrase, `${lang} has a fairUseLink phrase`);
    assert.equal(
      copy.plans.ticks.max.filter((tick) => tick.includes(phrase)).length,
      1,
      `${lang} Max ticks contain the policy name exactly once`,
    );
    for (const plan of ["free", "pro"]) {
      assert.ok(!copy.plans.ticks[plan].some((tick) => tick.includes(phrase)), `${lang} ${plan} has no fair-use tick`);
    }
  }
  // The href targets the positional anchor of the terms fair-use section; pin the section
  // order so a reordered terms page cannot silently point the link elsewhere.
  const source = readFileSync("components/marketing/v2/pricing/PricingPage.tsx", "utf8");
  const href = /const FAIR_USE_TERMS_HREF = "(\/terms#section-(\d+))";/.exec(source);
  assert.ok(href, "PricingPage defines the fair-use terms href");
  const terms = withLegalSectionNav(infoPages.terms);
  for (const [lang, copy] of Object.entries(terms)) {
    const section = copy.sections.find((entry) => entry.id === `section-${href[2]}`);
    assert.match(section?.body ?? "", /fair|공정|公平/i, `terms ${lang} ${href[1]} is the fair-use section`);
  }
});
