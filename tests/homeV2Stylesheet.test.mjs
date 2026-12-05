import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import postcss from "postcss";

// The homepage V2 stylesheet is a global CSS file imported by LaunchHomepage, so
// its only isolation is the .tv-home scope. These checks keep it from leaking
// into other pages and hold it to docs/ui-contracts/typography.md.
const css = readFileSync("components/marketing/home/home-v2.css", "utf8");
const root = postcss.parse(css);

test("every homepage V2 rule is scoped under .tv-home", () => {
  const unscoped = [];
  root.walkRules((rule) => {
    if (rule.parent?.type === "atrule" && /keyframes/.test(rule.parent.name)) return;
    for (const selector of rule.selectors) {
      if (!/^\.tv-home(?=$|[\s.:[>+~,])/.test(selector.trim())) unscoped.push(selector);
    }
  });
  assert.deepEqual(unscoped, []);
});

test("homepage V2 keyframes are prefixed so they cannot collide with another page's", () => {
  root.walkAtRules("keyframes", (at) => assert.match(at.params, /^tvh-/, at.params));
});

test("homepage V2 text stays at or above the 11px floor and uses the locale font variables", () => {
  const small = [];
  root.walkDecls(/^font(-size)?$/, (decl) => {
    for (const [, value, unit] of decl.value.matchAll(/(?:^|[\s/(,])(\d*\.?\d+)(rem|px)\b/g)) {
      const px = Number(value) * (unit === "rem" ? 16 : 1);
      // Line heights after a slash are unitless or larger than any font size here.
      if (px > 0 && px < 11) small.push(`${decl.parent.selector} { ${decl.prop}: ${decl.value} }`);
    }
  });
  assert.deepEqual(small, []);
  assert.match(css, /--font-display: var\(--font-ui\);/);
  assert.match(css, /--font-body: var\(--font-ui\);/);
  assert.match(css, /--font-mono: var\(--font-code\);/);
  assert.doesNotMatch(css, /font-family:\s*["']?Geist/);
});

test("on phones the hero picture is dimmed enough for the blue headline to keep contrast", () => {
  let imageOpacity = null;
  let overlay = null;
  root.walkAtRules("media", (at) => {
    if (!/max-width:\s*640px/.test(at.params)) return;
    at.walkRules((rule) => {
      if (rule.selector === ".tv-home .hero-media img, .tv-home .hero-media video") rule.walkDecls("opacity", (decl) => { imageOpacity = Number(decl.value); });
      if (rule.selector === ".tv-home .hero-media::after") rule.walkDecls("background", (decl) => { overlay = decl.value; });
    });
  });
  assert.ok(imageOpacity !== null && imageOpacity <= 0.5, `image opacity ${imageOpacity}`);
  // Every dark stop over the headline area (the top half) is at least 70% opaque.
  const alphas = [...(overlay ?? "").matchAll(/rgb\(17 19 24 \/ \.(\d+)\)/g)].map((match) => Number(`0.${match[1]}`));
  assert.ok(alphas.length >= 2 && alphas.every((alpha) => alpha >= 0.7), `overlay ${overlay}`);
});

test("on phones the hero tag sits on its own dark chip and point titles read as sentences", () => {
  const rules = {};
  root.walkAtRules("media", (at) => {
    if (!/max-width:\s*640px/.test(at.params)) return;
    at.walkRules((rule) => rule.walkDecls((decl) => { (rules[rule.selector] ??= {})[decl.prop] = decl.value; }));
  });
  const chip = rules[".tv-home .hero .eyebrow-stack"];
  assert.ok(chip, "no phone chip for the hero tag");
  assert.match(chip.background, /rgb\(17 19 24 \/ \.(8\d|9\d)\)/);
  assert.ok(Number(chip["line-height"]) >= 1.4, `line height ${chip["line-height"]}`);
  const title = rules[".tv-home .sig-points b"];
  assert.equal(title?.["text-transform"], "none");
  assert.match(title?.font ?? "", /^700 1rem\/1\.\d+ var\(--font-body\)$/);
});

test("capability card tags keep readable line spacing when they wrap on narrow phones", () => {
  let font = null;
  root.walkRules((rule) => {
    if (rule.selector === ".tv-home .cap .k") rule.walkDecls("font", (decl) => { font = decl.value; });
  });
  const lineHeight = Number(/\/(\d*\.?\d+)\s/.exec(font ?? "")?.[1]);
  assert.ok(lineHeight >= 1.4, `cap tag font ${font}`);
  const size = Number(/(\d*\.?\d+)rem\//.exec(font ?? "")?.[1]);
  assert.ok(size >= 0.8125, `cap tag font ${font} stays at least the section eyebrow size`);
});

test("every colour in the blue hero headline keeps 7:1 contrast on the stage", () => {
  let decls = null;
  root.walkRules((rule) => {
    if (rule.selector === ".tv-home .hero h1 .blue") decls = Object.fromEntries(rule.nodes.filter((n) => n.type === "decl").map((n) => [n.prop, n.value]));
  });
  assert.ok(decls, "no blue headline rule");
  const luminance = (hex) => {
    const [r, g, b] = [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const stage = luminance("#111318");
  const colours = [decls.color, ...(decls.background.match(/#[0-9a-f]{6}/gi) ?? [])];
  assert.ok(colours.length >= 3, `colours ${colours}`);
  for (const colour of colours) {
    assert.match(colour, /^#[0-9a-f]{6}$/i);
    const ratio = (luminance(colour) + 0.05) / (stage + 0.05);
    assert.ok(ratio >= 7, `${colour} only ${ratio.toFixed(2)}:1`);
  }
});
