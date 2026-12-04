import assert from "node:assert/strict";
import test from "node:test";
import { SEO_LOCALES } from "../lib/seo.ts";
import { infoPages, focusedSafetyPages } from "../components/marketing/marketingInfoContent.ts";
import { searchIntentPages } from "../components/marketing/searchIntentContent.ts";
import { homeV2Content, homeV2SourceCopy } from "../components/marketing/home/homeV2Content.ts";
import { chatWorkspaceGuideContent } from "../components/marketing/chatWorkspaceGuideContent.ts";
import { assistantKnowledgeGuideContent } from "../components/marketing/assistantKnowledgeGuideContent.ts";
import { landingCopy } from "../components/marketing/landingContent.ts";
import { chatPageContent } from "../components/marketing/v2/chat/chatPageContent.ts";
import { cliPageContent } from "../components/marketing/v2/cli/cliPageContent.ts";
import { developersPageContent, developersPageSeo } from "../components/marketing/v2/developers/developersPageContent.ts";
import { helpCentreCopy } from "../lib/helpCentre/copy/index.ts";
import { INPUT_CREDIT_MULTIPLIERS } from "../lib/models.ts";
import { policyPageContent } from "../components/marketing/v2/policy/policyPageContent.ts";
import { modelsPageContent } from "../components/marketing/v2/models/modelsPageContent.ts";
import { reviewWorkspaceCopy } from "../lib/reviewWorkspaceCopy.ts";

test("two-reviewer explanation reports quote evidence without promising provider independence or a correct-answer consensus", () => {
  const copy = landingCopy.en.loop;
  assert.doesNotMatch(copy.dualReviewerLabel, /different providers/);
  assert.match(copy.dualReviewer, /quote-match grades/);
  assert.match(copy.dualReviewer, /exact quotes/);
  assert.match(copy.dualReviewer, /does not mean they agree about which answer is correct/);
});

test("public information and guides have complete localized bodies rather than English fallback", () => {
  const tables = {
    ...Object.fromEntries(["about", "faq", "safety"].map(key => [key, infoPages[key]])),
    ...focusedSafetyPages,
    ...searchIntentPages,
    workspace: chatWorkspaceGuideContent,
    knowledge: assistantKnowledgeGuideContent,
  };
  for (const [page, table] of Object.entries(tables)) {
    for (const locale of SEO_LOCALES) {
      const copy = table[locale];
      assert.ok(copy, `${page}: missing ${locale}`);
      assert.ok(copy.title.trim() && copy.description.trim(), `${page}/${locale}: empty introduction`);
      if (locale !== "en") {
        assert.notEqual(copy.description, table.en.description, `${page}/${locale}: English body fallback`);
      }
      if (copy.sections) {
        assert.equal(copy.sections.length, table.en.sections.length, `${page}/${locale}: missing section`);
        copy.sections.forEach(section => assert.ok(section.title.trim() && (section.body ?? section.description).trim()));
      }
    }
  }
});

// Homepage V2: every locale has the same shape as the approved Korean copy, keeps
// the live provider count placeholder where Korean has it, and keeps the notes
// that say the demo screens are illustrations.
test("homepage copy is complete in every language, keeps {n} and its illustration notes", () => {
  const shape = (value) => Array.isArray(value) ? value.map(shape)
    : value && typeof value === "object" ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, shape(value[key])]))
    : typeof value;
  const placeholders = (value, path = "") => Array.isArray(value) || (value && typeof value === "object")
    ? Object.entries(value).flatMap(([key, child]) => placeholders(child, `${path}.${key}`))
    : typeof value === "string" && value.includes("{n}") ? [path] : [];
  const ko = homeV2SourceCopy.ko;
  for (const locale of SEO_LOCALES) {
    const copy = homeV2Content[locale];
    assert.deepEqual(shape(copy), shape(ko), `${locale}: homepage copy shape differs from Korean`);
    assert.deepEqual(placeholders(copy), placeholders(ko), `${locale}: {n} placeholders differ from Korean`);
    for (const note of [copy.adaptive.note, copy.continue.note, copy.review.caption, copy.plugins.note]) {
      assert.ok(note.trim(), `${locale}: missing illustration or trademark note`);
    }
  }
});

test("localized FAQ preserves the same product, cost and support topics", () => {
  const en = infoPages.faq.en;
  for (const locale of SEO_LOCALES) {
    const faq = infoPages.faq[locale];
    assert.equal(faq.sections.length, en.sections.length);
    assert.ok(faq.sections.length >= 8);
    assert.match(faq.sections[0].body, /Chat/);
    assert.match(faq.sections[0].body, /Review/);
  }
});

test("Korean FAQ names products like the header menu and gives English names only in parentheses", () => {
  const ko = infoPages.faq.ko;
  const strings = [ko.description, ...ko.sections.flatMap(section => [
    section.title, section.body, ...Object.values(section.guestTrialLinks ?? {}),
  ])];
  for (const text of strings) {
    const bare = text.replace(/\((?:AI )?(?:Chat|Review)\)/g, "");
    assert.doesNotMatch(bare, /\b(?:Chat|Review)\b/, text);
  }
  assert.match(ko.sections[0].title, /채팅과 답변 비교/);
});

test("Korean homepage action buttons name products like the header menu", () => {
  const { hero, final } = homeV2Content.ko;
  for (const label of [hero.primary, hero.secondary, final.chat, final.review]) {
    assert.doesNotMatch(label, /\b(?:Chat|Review)\b/, label);
  }
  assert.match(hero.secondary, /^채팅/);
  assert.match(final.chat, /^채팅/);
  assert.match(final.review, /^답변 비교/);
});

test("Korean homepage tagline and section eyebrow are in Korean, keeping only the brand name", () => {
  const { hero, index } = homeV2Content.ko;
  for (const text of [hero.threadsMany, hero.threadsOne, index.eyebrow]) {
    assert.match(text, /[가-힣]/, text);
    assert.doesNotMatch(text.replace(/Tomverse|AI/g, ""), /[A-Za-z]/, text);
  }
});

test("Korean public copy and help centre name the product 스마트 자동(Smart Adaptive), never a bare English name", () => {
  const surfaces = {
    home: homeV2Content.ko,
    chat: chatPageContent.ko,
    cli: cliPageContent.ko,
    developers: developersPageContent.ko,
    developersSeo: developersPageSeo.ko,
    faq: infoPages.faq.ko,
    help: helpCentreCopy("ko"),
  };
  for (const [surface, copy] of Object.entries(surfaces)) {
    const text = JSON.stringify(copy);
    for (const match of text.matchAll(/Smart Adaptive/g)) {
      assert.equal(
        text.slice(Math.max(0, match.index - 7), match.index),
        "스마트 자동(",
        `${surface}: bare "Smart Adaptive" in Korean copy`
      );
    }
  }
  // The first mention in the FAQ introduces the English name once.
  assert.ok(JSON.stringify(infoPages.faq.ko).includes("스마트 자동(Smart Adaptive)"));
});

test("credits FAQ states the input-length thresholds the credit multiplier really uses", () => {
  const unseparated = (text) => text.replace(/(\d)[,.\s\u00a0\u202f](?=\d{3}(?!\d))/g, "$1");
  const credits = (locale) => infoPages.faq[locale].sections.find((section) => section.body.includes("8") && section.link?.href === "/pricing" || /\b1[.,]5\b/.test(section.body));
  for (const locale of SEO_LOCALES) {
    const section = credits(locale);
    assert.ok(section, `${locale}: credits FAQ not found`);
    const body = unseparated(section.body);
    for (const { aboveTokens } of INPUT_CREDIT_MULTIPLIERS) {
      assert.ok(body.includes(String(aboveTokens)), `${locale}: FAQ omits the ${aboveTokens}-token threshold`);
    }
  }
});

test("homepage index intro no longer counts ways, and flags the unreleased mobile card in every language", () => {
  for (const locale of SEO_LOCALES) {
    const { index } = homeV2Content[locale];
    assert.doesNotMatch(index.title.join(" "), /일곱|seven|七|sept|sieben|siete|sete/i, `${locale}: title still states a count`);
    const mobile = index.cards[4];
    assert.ok(mobile.k.includes(homeV2Content[locale].mobile.soon), `${locale}: mobile card is not marked as not released yet`);
    assert.ok(index.body.includes(homeV2Content[locale].mobile.soon), `${locale}: index intro does not explain the unreleased card`);
  }
});

test("safety file example names the unsupported format and a readable alternative in every language", () => {
  for (const locale of SEO_LOCALES) {
    const [, name, note] = policyPageContent[locale].safety.file.rows[2];
    assert.ok(name.endsWith(".xyz"), `${locale}: example file is not the .xyz sample`);
    assert.ok(note.includes(".xyz") && note.includes("PDF"), `${locale}: reason does not name the format and a readable alternative`);
  }
});

test("Korean review workspace and models page show no untranslated Deep Research or bare credit figure", () => {
  assert.doesNotMatch(reviewWorkspaceCopy.ko.researchHint, /[A-Za-z]{3,} Research/);
  assert.match(reviewWorkspaceCopy.ko.researchHint, /심층 조사/);
  for (const locale of SEO_LOCALES) {
    const [one, many] = modelsPageContent[locale].list.creditUnit;
    assert.ok(one.includes("/") && many.includes("/"), `${locale}: model card credit unit does not say what the figure is per`);
  }
});
