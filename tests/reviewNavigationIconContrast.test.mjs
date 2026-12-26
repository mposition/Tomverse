import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const review = read("../components/chat/review-studio.css");
const studio = read("../components/studio/studio.module.css");
const plugins = read("../components/plugins/pluginWorkspace.module.css");

const invertOf = (css, selector) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const value = css.match(new RegExp(`${escaped}\\s*\\{[^}]*--review-nav-icon-filter:\\s*brightness\\(0\\) invert\\(([\\d.]+)\\)`))?.[1];
  return value === undefined ? undefined : Number(value);
};

test("navigation image icons take their filter from a variable that defaults to the dark-rail light grey", () => {
  assert.match(review, /\.review-navigation img:not\(\.review-nav-logo\) \{ filter:var\(--review-nav-icon-filter, brightness\(0\) invert\(\.78\)\); \}/);
  assert.doesNotMatch(review, /\.review-navigation img:not\(\.review-nav-logo\) \{ filter:brightness/);
});

test("on the light mobile bar unselected icons are dark, and stay light where the bar is dark", () => {
  const mobile = review.match(/@media\(max-width:768px\) \{([\s\S]*?)\n\}/)?.[1] ?? "";
  assert.ok(mobile, "the 768px block exists");
  const light = invertOf(mobile, "  .review-navigation");
  assert.ok(light !== undefined && light <= 0.4, "light mobile bar icons are dark enough to read as enabled");
  assert.equal(invertOf(mobile, ".dark .review-navigation"), 0.78);
  const systemDark = review.match(/@media\(max-width:768px\) and \(prefers-color-scheme:dark\) \{([\s\S]*?)\n\}/)?.[1] ?? "";
  assert.equal(invertOf(systemDark, "html:not(.light) .review-navigation"), 0.78);
  assert.match(studio, /background: #11192b;[^}]*--review-nav-icon-filter: brightness\(0\) invert\(\.78\)/, "the studio bar keeps a dark background and light icons");
  assert.ok(invertOf(plugins, ":global(html:not(.dark)) .shell :global(.review-navigation)") <= 0.4, "the white plugin bar keeps dark icons under a dark OS");
});
