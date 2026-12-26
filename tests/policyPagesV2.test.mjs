import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import postcss from "postcss";
import { SEO_LOCALES } from "../lib/seo.ts";
import { infoPages } from "../components/marketing/marketingInfoContent.ts";
import { policyPageContent } from "../components/marketing/v2/policy/policyPageContent.ts";
import { AMENDED_DOCUMENT_EVIDENCE } from "../lib/emailPolicyPublication.ts";
import { AMENDED_DOCUMENT_VERIFIERS } from "./support/amendedDocumentVerifiers.mjs";

// The V2 policy pages (/safety, /privacy, /terms, /refund) change the layout
// only. What the documents say still comes from marketingInfoContent.ts and the
// privacyPolicy locale bundles, printed as written.

const source = (path) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");

test("each policy route renders the evidence-bearing content it is mapped to", () => {
  assert.match(source("app/(site)/(marketing)/terms/page.tsx"), /<LegalInfoDocument document="terms" content=\{withLegalSectionNav\(infoPages\.terms\)\}/);
  assert.match(source("app/(site)/(marketing)/refund/page.tsx"), /<LegalInfoDocument document="refund" content=\{withLegalSectionNav\(infoPages\.refund\)\}/);
  for (const path of ["app/(site)/(marketing)/safety/page.tsx", "app/[locale]/safety/page.tsx"]) {
    assert.match(source(path), /<SafetyPage(V2)? content=\{infoPages\.safety\}/, path);
  }
  assert.match(source("app/(site)/(marketing)/privacy/page.tsx"), /<PrivacyPolicy \/>/);
});

test("the terms digest is unchanged by the redesign", () => {
  // The digest hashes the copy object, so a layout change must leave it alone.
  assert.equal(AMENDED_DOCUMENT_VERIFIERS["/terms"].digest(), AMENDED_DOCUMENT_EVIDENCE["/terms"].contentSha256);
});

test("English terms identify the contracting operator and distinguish web and in-app purchases", () => {
  const agreement = infoPages.terms.en.sections[0];
  assert.equal(agreement.title, "Agreement, operator, and contact");
  assert.match(agreement.body, /agreement between you and Tomverse/);
  assert.match(agreement.body, /Tomverse is the seller for subscriptions and credit packs you buy directly on tomverse\.app/);
  assert.match(agreement.body, /Stripe processes those payments\./);
  assert.match(agreement.body, /in-app purchases through Google Play or the App Store/);
  assert.match(agreement.body, /Before confirming an in-app purchase, check the store's order details and the purchase terms for your country to identify the seller/);
});

test("the document renderer draws every field the policy sections carry", () => {
  // LegalInfoDocument and SafetyPage print title, body (with its bodyLinks),
  // bullets and links. A section with any other field would lose that part
  // silently, so a new field has to come with renderer support first.
  const drawn = new Set(["id", "lang", "title", "body", "bodyLinks", "bullets", "link", "links"]);
  for (const key of ["terms", "refund", "safety"]) {
    for (const [lang, copy] of Object.entries(infoPages[key])) {
      for (const section of copy.sections) {
        for (const field of Object.keys(section)) assert.ok(drawn.has(field), `${key}.${lang} "${section.title}" has undrawn field ${field}`);
        for (const link of section.bodyLinks ?? []) {
          assert.ok(section.body.includes(link.text), `${key}.${lang}: linked words "${link.text}" are not in the body`);
        }
      }
    }
  }
});

test("the privacy page hands every provider row to the table", () => {
  const policy = source("components/legal/PrivacyPolicy.tsx");
  // Search hides rows in place; it never narrows what is passed in.
  assert.match(policy, /<SearchableProviderTable key=\{lang\} rows=\{destinations\} /);
  assert.match(policy, /<ProviderDestinationTable rows=\{rows\} t=\{t\} \/>/);
  assert.match(policy, /row\.hidden = !match/);
  assert.match(policy, /id=\{sectionId\(bodyKey\)\}/);
  assert.match(policy, /bodyKey === "rights" \? "account-deletion"/);
});

const shape = (value) => Array.isArray(value) ? value.map(shape)
  : value && typeof value === "object" ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, shape(value[key])]))
  : typeof value;
const tokens = (value, path = "") => Array.isArray(value) || (value && typeof value === "object")
  ? Object.entries(value).flatMap(([key, child]) => tokens(child, `${path}.${key}`))
  : typeof value === "string" ? [...value.matchAll(/\{\w+\}/g)].map((match) => `${path}:${match[0]}`) : [];

test("policy page interface copy is complete in every language", () => {
  const ko = policyPageContent.ko;
  assert.deepEqual(Object.keys(policyPageContent).sort(), [...SEO_LOCALES].sort());
  for (const locale of SEO_LOCALES) {
    const copy = policyPageContent[locale];
    assert.deepEqual(shape(copy), shape(ko), `${locale}: copy shape differs from Korean`);
    assert.deepEqual(tokens(copy), tokens(ko), `${locale}: placeholders differ from Korean`);
    assert.ok(copy.safety.sampleNote.trim(), `${locale}: the examples must say they are illustrations`);
    // The lock example must not read as encryption, and the share example states expiry and deletion.
    assert.ok(copy.safety.lock.caveat.trim() && copy.safety.share.note.trim(), `${locale}: missing lock or share caveat`);
  }
  assert.match(ko.safety.flowNote, /\{privacy\}/);
});

// The stylesheet is a global CSS file, so its only isolation is the .tv-page scope
// (the same checks as tests/chatProductPageV2.test.mjs).
const css = source("components/marketing/v2/policy/policy-page.css");
const root = postcss.parse(css);

test("every policy page rule is scoped under .tv-page", () => {
  const unscoped = [];
  root.walkRules((rule) => {
    if (rule.parent?.type === "atrule" && /keyframes/.test(rule.parent.name)) return;
    for (const selector of rule.selectors) {
      if (!/^\.tv-page(?=$|[\s.:[>+~,])/.test(selector.trim())) unscoped.push(selector);
    }
  });
  assert.deepEqual(unscoped, []);
});

test("policy page keyframes are prefixed so they cannot collide with another page's", () => {
  root.walkAtRules("keyframes", (at) => assert.match(at.params, /^tvlg-/, at.params));
});

test("policy page text stays at or above the 11px floor and uses the locale font variables", () => {
  const small = [];
  root.walkDecls(/^font(-size)?$/, (decl) => {
    for (const [, value, unit] of decl.value.matchAll(/(?:^|[\s/(,])(\d*\.?\d+)(rem|px)\b/g)) {
      const px = Number(value) * (unit === "rem" ? 16 : 1);
      if (px > 0 && px < 11) small.push(`${decl.parent.selector} { ${decl.prop}: ${decl.value} }`);
    }
  });
  assert.deepEqual(small, []);
  assert.doesNotMatch(css, /font-family:\s*["']?Geist/);
});

test("clause numbers use larger near-white digits on a stronger chip", () => {
  const decls = {};
  root.walkRules((r) => { if (r.selector === ".tv-page.tv-policy .legal-sec > h2 span") r.walkDecls((d) => { decls[d.prop] = d.value; }); });
  assert.equal(decls.color, "var(--ink)");
  assert.ok(parseFloat(decls["font-size"]) * 16 >= 14, decls["font-size"]);
  assert.match(decls.background, /rgb\(21 93 251 \/ \.32\)/);
});

test("on a phone the effective date sits above the title, clear of the consent bar", () => {
  const phone = {};
  root.walkAtRules("media", (at) => {
    if (!/max-width:\s*640px/.test(at.params)) return;
    at.walkRules((rule) => rule.walkDecls((decl) => { (phone[rule.selector] ??= {})[decl.prop] = decl.value; }));
  });
  assert.equal(phone[".tv-page.tv-policy .legal-hero .wrap"]?.display, "flex");
  assert.equal(phone[".tv-page.tv-policy .legal-hero .wrap"]?.["flex-direction"], "column");
  // Everything but the crumb, tabs and date line moves after them.
  assert.equal(phone[".tv-page.tv-policy .legal-hero .wrap > :not(.crumb, .pol-tabs, .legal-meta)"]?.order, "1");
  // The document tabs keep a 44px touch target at phone widths.
  assert.equal(phone[".tv-page.tv-policy .pol-tabs a"]?.["min-height"], "44px");
  assert.equal(phone[".tv-page.tv-policy .pol-tabs a"]?.display, "inline-flex");
  const frame = source("components/marketing/v2/policy/LegalDocumentPage.tsx");
  assert.match(frame, /<div className="legal-meta">\s*\{date \? <span className="live"/);
});

test("on a phone the document tabs sit in a two-by-two grid and show every full name", () => {
  const phone = {};
  root.walkAtRules("media", (at) => {
    if (!/max-width:\s*640px/.test(at.params)) return;
    at.walkRules((rule) => rule.walkDecls((decl) => { (phone[rule.selector] ??= {})[decl.prop] = decl.value; }));
  });
  // Two columns, no sideways scroll that would cut a tab name at either edge.
  const strip = phone[".tv-page.tv-policy .pol-tabs"];
  assert.equal(strip?.display, "grid");
  assert.equal(strip?.["grid-template-columns"], "repeat(2, minmax(0, 1fr))");
  assert.equal(strip?.["overflow-x"], undefined);
  assert.equal(phone[".tv-page.tv-policy .pol-tabs::-webkit-scrollbar"], undefined);
  // A long name wraps inside its own tab instead of being clipped.
  const tab = phone[".tv-page.tv-policy .pol-tabs a"];
  assert.equal(tab?.["white-space"], "normal");
  assert.equal(tab?.["text-align"], "center");
  // The 44px touch height is kept.
  assert.equal(tab?.["min-height"], "44px");
  // Nothing scrolls the strip any more.
  const chrome = source("components/marketing/v2/policy/PolicyChrome.tsx");
  assert.doesNotMatch(chrome, /scrollLeft|scrollIntoView/);
});

test("only the contents list scrolls, so the support card under it is never clipped", () => {
  const pages = postcss.parse(source("components/marketing/v2/v2-pages.css"));
  const rule = (selector) => {
    const decls = {};
    pages.walkRules((r) => { if (r.parent?.type === "root" && r.selector === selector) r.walkDecls((d) => { decls[d.prop] = d.value; }); });
    return decls;
  };
  const toc = rule(".tv-page .legal-toc");
  assert.equal(toc.overflow, undefined);
  assert.equal(toc.display, "flex");
  const nav = rule(".tv-page .legal-toc nav");
  assert.equal(nav.overflow, "auto");
  assert.equal(nav["min-height"], "0");
  assert.equal(rule(".tv-page .legal-toc .toc-foot").flex, "none");
  assert.match(source("components/marketing/v2/policy/LegalDocumentPage.tsx"), /<nav aria-label=\{copy\.contents\} lang=\{contentLang\} ref=\{tocRef\}>/);
});

test("policy pages can be paused, and the clauses never fade with the scroll", () => {
  assert.match(css, /\.tv-page\.tv-policy\[data-motion="paused"\]/);
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.match(css, /\.tv-page\.tv-policy \.legal-sec \{ animation: none; \}/);
});

test("a contents list taller than its card fades the edge that still has entries", () => {
  const pages = source("components/marketing/v2/v2-pages.css");
  assert.match(pages, /\.tv-page \.legal-toc nav\[data-more-below="true"\] \{ --toc-fade-bottom: \d+px; \}/);
  assert.match(pages, /\.tv-page \.legal-toc nav\[data-more-above="true"\] \{ --toc-fade-top: \d+px; \}/);
  assert.match(pages, /\.tv-page \.legal-toc nav \{[^}]*mask-image: linear-gradient\([^}]*var\(--toc-fade-bottom\)/);
  const frame = source("components/marketing/v2/policy/LegalDocumentPage.tsx");
  assert.match(frame, /toc\.dataset\.moreBelow = /);
  assert.match(frame, /toc\.dataset\.moreAbove = /);
});

test("phone point titles are set as readable sentences, not as small uppercase tags", () => {
  const pages = postcss.parse(source("components/marketing/v2/v2-pages.css"));
  let title = null;
  pages.walkAtRules("media", (at) => {
    if (!/max-width:\s*640px/.test(at.params)) return;
    at.walkRules((rule) => { if (rule.selector === ".tv-page .sig-points b") rule.walkDecls((decl) => { (title ??= {})[decl.prop] = decl.value; }); });
  });
  assert.ok(title, "no phone rule for .sig-points b");
  assert.equal(title["text-transform"], "none");
  assert.equal(title["letter-spacing"], "0");
  assert.match(title.font, /^700 1rem\/1\.\d+ var\(--font-body\)$/);
});

test("the English security card splits providers, lock and share links into labelled topics", () => {
  const section = infoPages.safety.en.sections.find((item) => item.title === "Security and data handling");
  assert.deepEqual(section.bullets.map((bullet) => bullet.split(": ")[0]), ["AI providers", "Conversation lock", "Share links"]);
  // Each detail renders after its bold topic as its own sentence, so it starts with a capital.
  for (const bullet of section.bullets) assert.match(bullet.split(": ")[1], /^[A-Z]/, bullet.split(": ")[0]);
  assert.match(section.body, /privacy policy/);
  assert.match(source("components/marketing/v2/policy/SafetyPage.tsx"), /section\.bullets \? <ul className="sf-topics">/);
  assert.match(source("components/marketing/v2/policy/policy-page.css"), /\.sf-topics \{/);
});

test("desktop safety pillar cards size to their own content instead of the tallest card", () => {
  assert.match(css, /\.sf-pillars \{[^}]*grid-template-columns: repeat\(3,[^}]*align-items: start;/);
});

test("safety flow step labels and guard chips are no smaller than the node note text", () => {
  const sizePx = (selector) => {
    let px;
    root.walkRules((rule) => {
      if (rule.selector !== `.tv-page.tv-policy ${selector}`) return;
      rule.walkDecls(/^font(-size)?$/, (decl) => {
        const match = decl.value.match(/(\d*\.?\d+)rem/);
        if (match) px = Number(match[1]) * 16;
      });
    });
    return px;
  };
  const note = sizePx(".sf-node small");
  assert.ok(note, "node note size not found");
  assert.ok(sizePx(".sf-node .k") >= note, "step label is smaller than the note");
  assert.ok(sizePx(".sf-chips span") >= note, "guard chip is smaller than the note");
  assert.match(css, /\.sf-node \.k \{[^}]*color: var\(--ink-2\)/);
});

test("safety flow connector line and arrowheads use bright ink, not the dim card border colour", () => {
  let checked = 0;
  root.walkRules((rule) => {
    if (!/^\.tv-page\.tv-policy \.sf-pipe(::after)?$/.test(rule.selector)) return;
    rule.walkDecls(/^(background|border-left|border-top)$/, (decl) => {
      assert.doesNotMatch(decl.value, /var\(--line\)/, `${rule.selector} ${decl.prop}`);
      if (/var\(--ink-3\)/.test(decl.value)) checked += 1;
    });
  });
  // Line, desktop arrowhead and mobile arrowhead.
  assert.equal(checked, 3);
});

test("the safety page tells where a share link's expiry date is shown, and the shared page shows it", () => {
  assert.match(policyPageContent.en.safety.share.note, /expiry date/);
  // The period itself is a deployment setting, so the copy names no number of days.
  for (const locale of SEO_LOCALES) assert.doesNotMatch(policyPageContent[locale].safety.share.note, /\d/, locale);
  // The document's security section says the same, not only "expires automatically".
  const securityBody = (locale) => [infoPages.safety[locale].sections[1].body, ...(infoPages.safety[locale].sections[1].bullets ?? [])].join(" ");
  assert.match(securityBody("en"), /expires automatically on the expiry date shown on the shared page/);
  assert.match(securityBody("ko"), /공유된 페이지에 표시된 만료일에 자동으로 만료/);
  assert.match(source("components/share/SharedConversationView.tsx"), /t\("share\.expires"\)[\s\S]{0,40}formatDate\(expiresAt, lang\)/);
});
