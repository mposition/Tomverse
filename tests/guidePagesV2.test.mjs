import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";
import postcss from "postcss";
import { SEO_LOCALES } from "../lib/seo.ts";
import { searchIntentPages, SEARCH_INTENT_SLUGS } from "../components/marketing/searchIntentContent.ts";
import { guidesUiCopy } from "../components/marketing/v2/guides/guidesUiCopy.ts";
import { guideHref } from "../components/marketing/v2/guides/guideHref.ts";

// The four V2 usage guides (/compare-ai-models, /ai-answer-review, /chatgpt-vs-claude,
// /ai-for-file-analysis). The wording stays the live wording; the design is one template.
const read = (path) => readFileSync(path, "utf8");

// The example answers live in .tsx modules that import React components, which the node test
// loader cannot evaluate under the react-server condition; a plain child process can.
const loadExampleCopy = () => JSON.parse(execFileSync(process.execPath, ["--import", "tsx", "-e", `
  const [guide, demo] = await Promise.all([
    import("./components/marketing/ChatGptVsClaudeGuide.tsx"),
    import("./components/marketing/AiReviewDemo.tsx"),
  ]);
  const pick = (mod, key) => mod[key] ?? mod.default?.[key];
  process.stdout.write("\\n@@" + JSON.stringify({ guide: pick(guide, "guideCopy"), demo: pick(demo, "aiReviewDemoCopy") }));
`], { encoding: "utf8", cwd: new URL("..", import.meta.url), env: { ...process.env, NODE_OPTIONS: "" }, timeout: 60_000 }).split("\n@@").pop());

const shape = (value) => Array.isArray(value) ? value.map(shape)
  : value && typeof value === "object" ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, shape(value[key])]))
  : typeof value;

// ---- Stylesheet: a global CSS file, so its only isolation is the .tv-page scope ----
const css = read("components/marketing/v2/guides/guides-page.css");
const root = postcss.parse(css);

test("every guide rule is scoped under .tv-page", () => {
  const unscoped = [];
  root.walkRules((rule) => {
    if (rule.parent?.type === "atrule" && /keyframes/.test(rule.parent.name)) return;
    for (const selector of rule.selectors) {
      if (!/^\.tv-page(?=$|[\s.:[>+~,])/.test(selector.trim())) unscoped.push(selector);
    }
  });
  assert.deepEqual(unscoped, []);
});

test("guide keyframes, if any, are prefixed so they cannot collide with another page's", () => {
  root.walkAtRules("keyframes", (at) => assert.match(at.params, /^tvg-/, at.params));
});

test("guide text stays at or above the 11px floor and uses the locale font variables", () => {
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

test("the desktop comparison table keeps task names whole instead of splitting words", () => {
  let columns = null;
  let headerWrap = null;
  root.walkAtRules("media", (at) => {
    if (!/min-width:\s*641px/.test(at.params)) return;
    at.walkRules((rule) => {
      rule.walkDecls((decl) => {
        if (rule.selector === ".tv-page .gd-matrix .mrow" && decl.prop === "grid-template-columns") columns = decl.value;
        if (rule.selector === ".tv-page .gd-matrix .mrow > b" && decl.prop === "overflow-wrap") headerWrap = decl.value;
      });
    });
  });
  // "explanations" at 14px/800 needs about 100px; the cell has 32px of padding.
  const taskColumn = Number(/^(\d+)px\b/.exec(columns ?? "")?.[1]);
  assert.ok(taskColumn - 32 >= 120, `task column ${columns}`);
  assert.equal(headerWrap, "break-word");
});

test("the scroll reveal of guide rows never dims their text", () => {
  // A view() timeline that does not advance (full-page capture, a stalled scroll) would
  // hold the first keyframe, so the reveal may slide the body but not fade it.
  const shared = postcss.parse(read("components/marketing/v2/v2-pages.css"));
  let found = false;
  shared.walkAtRules("keyframes", (at) => {
    if (at.params !== "tvp-secIn") return;
    found = true;
    at.walkDecls("opacity", (decl) => assert.equal(Number(decl.value), 1, `${decl.parent.selector} { opacity: ${decl.value} }`));
  });
  assert.ok(found, "tvp-secIn keyframes exist");
});

test("the example card header lets its tag wrap instead of splitting the model name", () => {
  const decls = {};
  root.walkRules(".tv-page .gd-out header", (rule) => rule.walkDecls((decl) => { decls[decl.prop] = decl.value; }));
  assert.equal(decls.display, "flex");
  assert.equal(decls["flex-wrap"], "wrap");
});

test("the file analysis result cards stay visible before the scroll reveal fires", () => {
  // A full-page capture or the stacked mobile layout may never trip the observer, which
  // left an empty box under the PDF card; the reveal may slide the cards but not hide them.
  const shared = postcss.parse(read("components/marketing/v2/v2-pages.css"));
  let found = false;
  shared.walkRules((rule) => {
    if (!rule.selector.includes(".fx-item")) return;
    found = true;
    rule.walkDecls("opacity", (decl) => assert.equal(Number(decl.value), 1, `${rule.selector} { opacity: ${decl.value} }`));
    rule.walkDecls(/^(visibility|display)$/, (decl) => assert.ok(!/hidden|none/.test(decl.value), `${rule.selector} { ${decl.prop}: ${decl.value} }`));
  });
  assert.ok(found, ".fx-item rules exist");
});

test("the file analysis source quote keeps the result's text size and a brighter ink", () => {
  // The browser default for <small> shrank the quote to about 11px in a dim grey on phones,
  // which made checking a value against its source hard.
  const shared = postcss.parse(read("components/marketing/v2/v2-pages.css"));
  const decls = {};
  shared.walkRules(".tv-page .fx-item dd small", (rule) => rule.walkDecls((decl) => { decls[decl.prop] = decl.value; }));
  assert.equal(decls["font-size"], "inherit");
  assert.equal(decls.color, "var(--ink-2)");
});

test("the example answer highlights add no gap before the punctuation that follows them", () => {
  // The highlight bleeds past the phrase with padding; a matching negative margin keeps the
  // inline advance at zero so "2 pm;" does not read as "2 pm ;".
  const shared = postcss.parse(read("components/marketing/v2/v2-pages.css"));
  const decls = {};
  shared.walkRules(".tv-page .fact", (rule) => rule.walkDecls(/^(padding|margin)$/, (decl) => { decls[decl.prop] = decl.value; }));
  const inline = (value) => {
    const parts = (value ?? "0").trim().split(/\s+/).map((part) => Number.parseFloat(part) || 0);
    return [parts[1] ?? parts[0], parts[3] ?? parts[1] ?? parts[0]];
  };
  const [padRight, padLeft] = inline(decls.padding);
  const [marginRight, marginLeft] = inline(decls.margin);
  assert.equal(padRight + marginRight, 0, `padding ${decls.padding} margin ${decls.margin}`);
  assert.equal(padLeft + marginLeft, 0, `padding ${decls.padding} margin ${decls.margin}`);
});

test("the guides can be paused from the page root", () => {
  assert.match(css, /\.tv-page\[data-motion="paused"\]/);
  const page = read("components/marketing/v2/guides/GuidePage.tsx");
  assert.match(page, /data-motion=\{reduce \? "paused" : "running"\}/);
  assert.match(page, /prefers-reduced-motion|usePrefersReducedMotion/);
  assert.match(page, /guide-motion-toggle/);
  // The 6 second before/after rotation and the video both read the same switch.
  const visuals = read("components/marketing/v2/guides/GuideVisuals.tsx");
  assert.match(visuals, /const running = auto && !reduce/);
  assert.match(visuals, /6000/);
  assert.match(visuals, /video\.pause\(\)/);
});

// ---- CSP: no inline script, no HTML injection ----
test("guide components use no inline script and no raw HTML", () => {
  for (const file of ["GuidePage.tsx", "GuideVisuals.tsx"]) {
    const source = read(`components/marketing/v2/guides/${file}`);
    assert.doesNotMatch(source, /dangerouslySetInnerHTML|innerHTML|<script|document\.write/, file);
  }
});

// ---- Routing: every guide route draws the template and keeps its metadata ----
test("all guide routes render the shared template and keep their metadata", () => {
  for (const slug of SEARCH_INTENT_SLUGS) {
    const route = read(`app/(site)/(marketing)/${slug}/page.tsx`);
    assert.match(route, new RegExp(`<GuidePage slug="${slug}" />`), slug);
    assert.match(route, /createPageMetadata\(/, slug);
    assert.doesNotMatch(route, /MarketingInfoPage/, slug);
  }
  const localized = read("app/[locale]/[intent]/page.tsx");
  assert.match(localized, /<GuidePage slug=\{intent\} \/>/);
  assert.match(localized, /generateMetadata/);
  assert.doesNotMatch(localized, /MarketingInfoPage/);
});

test("the guide template builds every internal link with the locale helpers", () => {
  const page = read("components/marketing/v2/guides/GuidePage.tsx");
  assert.match(page, /localizedPath\(lang, GUIDE_PATH\[/);
  assert.match(page, /guideHref\(/);
  assert.doesNotMatch(page, /href="\/(?:compare|ai-|chatgpt)/);
  // The prepared comparison keeps the model pair of the shared reference list.
  assert.match(page, /CHATGPT_VS_CLAUDE_MODEL_IDS/);
  assert.match(page, /source: "chatgpt-vs-claude"/);
});

test("guideHref keeps the visitor's language on Review links and localizes marketing links", () => {
  assert.equal(guideHref("/review?lang=en", "ko"), "/review?lang=ko");
  assert.equal(guideHref("/chat", "fr"), "/review?lang=fr");
  assert.equal(guideHref("/ai-answer-review", "de"), "/de/ai-answer-review");
  assert.equal(guideHref("/models", "ko"), "/ko/models");
  assert.equal(guideHref("https://arxiv.org/abs/2406.07791", "ko"), "https://arxiv.org/abs/2406.07791");
});

// ---- The outdated wording the owner asked to drop (all eight languages) ----
test("no guide says it shows estimated credits before running", () => {
  const stale = /예상 크레딧|estimated credits|预计积分|預估點數|coût estimé en crédits|Geschätzte Credits|créditos estimados/i;
  for (const slug of SEARCH_INTENT_SLUGS) {
    for (const locale of SEO_LOCALES) {
      assert.doesNotMatch(JSON.stringify(searchIntentPages[slug][locale]), stale, `${slug}/${locale}`);
    }
  }
  // The guide screens must not bring the claim back through another source.
  const exampleCopy = loadExampleCopy();
  assert.doesNotMatch(JSON.stringify(exampleCopy.demo), stale);
  assert.doesNotMatch(JSON.stringify(exampleCopy.guide), stale);
});

test("the review example is labelled plainly instead of 'fictional products, edited answers'", () => {
  const { demo } = loadExampleCopy();
  const stale = /가상 제품 · 편집용 답변 예시|Fictional products|edited example answers|虚构产品|虛構產品|Produits fictifs|Fiktive Produkte|Productos ficticios|Produtos fictícios/;
  for (const locale of SEO_LOCALES) {
    const label = demo[locale].example;
    assert.ok(label.trim() && label.length <= 12, `${locale}: label is short`);
    assert.doesNotMatch(label, stale, locale);
  }
  assert.equal(demo.ko.example, "예시");
});

test("the file analysis lead is not repeated as the first section's body", () => {
  for (const locale of SEO_LOCALES) {
    const page = searchIntentPages["ai-for-file-analysis"][locale];
    for (const section of page.sections) {
      assert.notEqual(section.body, page.description, `${locale}: ${section.title}`);
      assert.ok(!page.description.includes(section.body), `${locale}: ${section.title} repeats the lead`);
    }
    assert.ok(page.sections[0].body.trim(), `${locale}: first section keeps a body`);
  }
});

// ---- Copy kept in the new file ----
test("guide interface copy is complete in every language", () => {
  const ko = guidesUiCopy.ko;
  assert.deepEqual(Object.keys(guidesUiCopy).sort(), [...SEO_LOCALES].sort());
  for (const locale of SEO_LOCALES) {
    assert.deepEqual(shape(guidesUiCopy[locale]), shape(ko), `${locale}: shape differs from Korean`);
    for (const label of [...Object.values(guidesUiCopy[locale].tabs), ...Object.values(guidesUiCopy[locale].blurbs)]) {
      assert.ok(label.trim(), `${locale}: empty label`);
    }
  }
  assert.equal(guidesUiCopy.en.allFormats, "See all formats");
});

test("English file demo reports the venue as not yet announced, as the notice says", () => {
  assert.deepEqual(guidesUiCopy.en.fileDemo.items.at(-1), ["Venue", "Not yet announced"]);
  assert.equal(guidesUiCopy.en.facts.legend.at(-1), "Venue not yet announced");
  assert.ok(!JSON.stringify(guidesUiCopy.en).includes("ndecided"));
});

test("English file demo keeps the notice's condition that the book is one you have read", () => {
  assert.deepEqual(guidesUiCopy.en.fileDemo.items[1], ["What to bring", "One book you have read and notes"]);
  assert.equal(guidesUiCopy.en.facts.legend[1], "One book you have read and notes");
});

test("English guide checklist says the venue will be announced later, as the notice says", () => {
  const { guide } = loadExampleCopy();
  assert.match(guide.en.resultTakeaway, /venue will be announced later/);
  assert.ok(!guide.en.resultTakeaway.includes("ndecided"));
});

test("each example answer card is tagged as an editorial example beside the model name", () => {
  for (const locale of SEO_LOCALES) {
    assert.ok(guidesUiCopy[locale].facts.example.trim(), `${locale}: missing example tag`);
  }
  assert.equal(guidesUiCopy.en.facts.example, "Editorial example");
  const visuals = read("components/marketing/v2/guides/GuideVisuals.tsx");
  assert.match(visuals, /\{model\.name\}\s*<span className="tag" data-testid="guide-example-tag">\{facts\.example\}<\/span>\s*<\/header>/);
});

test("guide tab names match the footer's guide list", () => {
  const chrome = read("components/marketing/MarketingChrome.tsx");
  for (const locale of SEO_LOCALES) {
    for (const label of Object.values(guidesUiCopy[locale].tabs)) {
      assert.ok(chrome.includes(`label: "${label}"`), `${locale}: "${label}" is not a footer guide name`);
    }
  }
});

test("highlighted facts are phrases of the existing example answers", () => {
  const { guide } = loadExampleCopy();
  for (const locale of SEO_LOCALES) {
    const facts = guidesUiCopy[locale].facts;
    const copy = guide[locale];
    const results = { gpt: copy.gptResult, claude: copy.claudeResult };
    for (const [who, text] of Object.entries(results)) {
      for (const phrase of facts[who]) assert.ok(text.includes(phrase), `${locale}/${who}: "${phrase}" is not in the answer`);
    }
    assert.equal(facts.legend.length, 4);
  }
});

test("the file illustration repeats the notice of each guide's sample prompt", () => {
  const { guide } = loadExampleCopy();
  for (const locale of SEO_LOCALES) {
    const notice = guide[locale].samplePrompt.split("\n\n").at(-1).toLowerCase();
    for (const [before, mark, after] of guidesUiCopy[locale].fileDemo.notice) {
      const sentence = `${before}${mark}${after}`.toLowerCase();
      assert.ok(notice.includes(sentence), `${locale}: "${sentence}" is not in the sample notice`);
      assert.ok(mark.trim(), `${locale}: empty highlight`);
    }
  }
});

test("the model comparison names the pair from the shared reference list", () => {
  const page = read("components/marketing/v2/guides/GuidePage.tsx");
  assert.match(page, /CHATGPT_VS_CLAUDE_MODEL_IDS\.map\(\(id\) => getModel\(id\)\)/);
  // No model name is typed into the template; badges follow the reference list.
  assert.doesNotMatch(page, /GPT[ -]?\d|Claude (?:Haiku|Sonnet|Opus|Fable)/);
  assert.doesNotMatch(read("components/marketing/v2/guides/GuideVisuals.tsx"), /GPT[ -]?\d|Claude (?:Haiku|Sonnet|Opus|Fable)/);
});

// ---- Phone layout fixes (320px review) ----
test("the figure caption does not reuse the capability-index card class", () => {
  // `.cap` carries padding and a 196px min-height; the caption under the example cards
  // picked it up and left a large empty block on every width.
  const visuals = read("components/marketing/v2/guides/GuideVisuals.tsx");
  assert.doesNotMatch(visuals, /className="cap"/);
  assert.match(visuals, /className="gd-cap"/);
  assert.match(read("components/marketing/v2/v2-pages.css"), /\.tv-page \.gd-vis \.gd-cap \{/);
});

test("the guide tabs become one sideways scrolling row on phones", () => {
  let tabs = null;
  root.walkAtRules("media", (at) => {
    if (!/max-width:\s*639px/.test(at.params)) return;
    at.walkRules((rule) => {
      if (rule.selector !== ".tv-page .gd-tabs") return;
      tabs = Object.fromEntries(rule.nodes.filter((node) => node.type === "decl").map((node) => [node.prop, node.value]));
    });
  });
  assert.ok(tabs, "a phone rule for .gd-tabs exists");
  assert.equal(tabs["flex-wrap"], "nowrap");
  assert.equal(tabs["overflow-x"], "auto");
  assert.match(read("components/marketing/v2/guides/GuidePage.tsx"), /ref=\{tabsRef\} className="gd-tabs"/);
});

test("stacked guide rows keep the heading close to its body on phones", () => {
  let row = null;
  root.walkAtRules("media", (at) => {
    if (!/max-width:\s*639px/.test(at.params)) return;
    at.walkRules((rule) => {
      if (rule.selector !== ".tv-page .gd-row") return;
      row = Object.fromEntries(rule.nodes.filter((node) => node.type === "decl").map((node) => [node.prop, node.value]));
    });
  });
  assert.ok(row, "a phone rule for .gd-row exists");
  assert.ok(Number.parseFloat(row.gap) <= 16, `phone row gap ${row.gap} is at most 16px`);
});

test("the phone tab row fades the edge that hides more guides", () => {
  const masks = {};
  root.walkAtRules("media", (at) => {
    if (!/max-width:\s*639px/.test(at.params)) return;
    at.walkRules((rule) => {
      const match = rule.selector.match(/^\.tv-page \.gd-tabs\[data-more="(\w+)"\]$/);
      if (!match) return;
      masks[match[1]] = rule.nodes.find((node) => node.type === "decl" && node.prop === "mask-image")?.value;
    });
  });
  for (const side of ["start", "end", "both"]) assert.match(masks[side] ?? "", /transparent/, `${side} fades`);
  const page = read("components/marketing/v2/guides/GuidePage.tsx");
  assert.match(page, /nav\.dataset\.more = /);
  assert.match(page, /addEventListener\("scroll", update/);
});

test("the demo video keeps its poster visible until a frame is decoded", () => {
  const visuals = read("components/marketing/v2/guides/GuideVisuals.tsx");
  assert.match(visuals, /className="gd-demo-poster"/);
  assert.match(visuals, /data-testid="guide-demo-play"/);
  let hidden = null;
  let shown = null;
  root.walkRules((rule) => {
    if (rule.selector === ".tv-page .gd-demo .gd-demo-stage video") rule.walkDecls("opacity", (decl) => { hidden = decl.value; });
    if (rule.selector === '.tv-page .gd-demo[data-status="ready"] .gd-demo-stage video') rule.walkDecls("opacity", (decl) => { shown = decl.value; });
  });
  assert.equal(hidden, "0");
  assert.equal(shown, "1");
  for (const lang of Object.keys(guidesUiCopy)) {
    assert.ok(guidesUiCopy[lang].demoLoading && guidesUiCopy[lang].demoPlay, `${lang} demo labels`);
  }
});

test("the compare-ai-models demo video spans the full width under the copy on desktop", () => {
  let columns = null;
  root.walkRules((rule) => {
    if (rule.parent?.type === "atrule") return;
    if (rule.selector === '.tv-page[data-guide="compare-ai-models"] .gd-top') rule.walkDecls("grid-template-columns", (decl) => { columns = decl.value; });
  });
  assert.equal(columns, "minmax(0, 1fr)");
  assert.match(read("components/marketing/v2/guides/GuidePage.tsx"), /data-guide=\{slug\}/);
});

test("the Review workspace keeps the per-provider hint visible in the phone chip list", () => {
  // The "model selected for each prompt" line used to be display:none under 768px, so phones
  // only saw provider names while desktop showed the hint.
  const studio = postcss.parse(read("components/chat/review-studio.css"));
  const display = [];
  studio.walkRules(".review-participant-list small", (rule) => {
    if (rule.parent?.type !== "atrule" || !/max-width/.test(rule.parent.params)) return;
    rule.walkDecls("display", (decl) => display.push(decl.value));
  });
  assert.ok(display.length > 0, "a phone rule exists");
  assert.ok(display.every((value) => value !== "none"), `display ${display}`);
});

test("on phones the hero actions sit above the lead so the consent bar cannot cover them", () => {
  // At 320px the lead pushed both hero actions under the fixed consent bar.
  const phone = {};
  root.walkAtRules("media", (at) => {
    if (!/max-width:\s*639px/.test(at.params)) return;
    at.walkRules((rule) => {
      phone[rule.selector] = Object.fromEntries(rule.nodes.filter((node) => node.type === "decl").map((node) => [node.prop, node.value]));
    });
  });
  assert.equal(phone[".tv-page .gd-hero .gd-copy"]?.display, "flex");
  assert.equal(phone[".tv-page .gd-hero .gd-copy"]?.["flex-direction"], "column");
  const order = (selector) => Number(phone[`.tv-page .gd-hero .gd-copy ${selector}`]?.order);
  assert.ok(order(".hero-actions") < order(".lead"), "actions come before the lead");
  assert.ok(order(".lead") <= order(".gd-motion-toggle"), "the motion toggle stays after the lead");
  // The DOM keeps the title before the actions, so they follow the title visually too.
  const page = read("components/marketing/v2/guides/GuidePage.tsx");
  assert.ok(page.indexOf('id="guide-title"') < page.indexOf('testId="marketing-info-intro-cta"'));
});
