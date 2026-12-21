import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../components/plugins/pluginWorkspace.module.css", import.meta.url), "utf8");
const mobile = css.match(/@media\(max-width:767px\) \{ \.shell \{[^\n]*/)?.[0] ?? "";

test("mobile plugin navigation sits in its own bottom row instead of floating over the page", () => {
  assert.ok(mobile, "mobile plugin layout block exists");
  const nav = mobile.match(/\.shell :global\(\.review-navigation\) \{([^}]*)\}/)?.[1] ?? "";
  assert.match(nav, /position:static/);
  assert.match(nav, /order:1/);
  assert.doesNotMatch(nav, /position:fixed/);
  assert.match(mobile, /\.shell \{[^}]*display:flex;[^}]*flex-direction:column;[^}]*height:100dvh/);
  assert.match(mobile, /\.main \{[^}]*min-height:0;[^}]*overflow-y:auto/);
});

test("at 360px and below the bottom navigation labels wrap instead of running into each other", () => {
  const narrow = css.match(/@media \(max-width: 360px\) \{([\s\S]*?)\n\}/)?.[1] ?? "";
  assert.ok(narrow, "a 360px block exists");
  assert.match(narrow, /review-navigation>button>span[^}]*white-space: normal/);
  assert.match(narrow, /review-navigation>button[^}]*font-size: \.6875rem/);
  assert.match(narrow, /review-navigation\)\s*\{[^}]*margin-inline: 8px/);
});

test("mobile first screen keeps the header and filters compact so plugin cards start above the fold", () => {
  const compact = css.match(/@media \(max-width: 767px\) \{\n  \.main \{ padding-top: 16px; \}[\s\S]*?\n\}/)?.[0] ?? "";
  assert.ok(compact, "a compact mobile first-screen block exists");
  assert.match(compact, /\.mobileNavigation \{[^}]*flex-basis: auto/);
  assert.match(compact, /\.header \.actions \{[^}]*width: auto;[^}]*margin-left: auto/);
  assert.match(compact, /\.header>div:not\(\.actions\) \{[^}]*flex-basis: 100%/);
  assert.match(compact, /\.toolbar \{ margin: 12px 0/);
  assert.match(compact, /\.filter \{ flex: 1 1 0; min-width: 0/);
  assert.match(compact, /\.disclosure \{[^}]*margin-bottom: 16px/);
  // The compact block must follow the base mobile block so it wins the cascade.
  assert.ok(css.indexOf(compact) > css.indexOf("@media(max-width:767px) { .shell {"));
});
