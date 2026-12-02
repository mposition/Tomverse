import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Korean footer links such as the safety and privacy policy names wrap at
 * spaces, not between syllables, in the narrow desktop footer columns.
 */

const ROOT = resolve(import.meta.dirname, "..");
const chromeSource = readFileSync(resolve(ROOT, "components/marketing/MarketingChrome.tsx"), "utf8");

test("launch footer link labels wrap by word", () => {
  const start = chromeSource.indexOf("function LaunchMarketingFooter");
  assert.ok(start >= 0, "launch footer not found");
  const footer = chromeSource.slice(start, chromeSource.indexOf("</footer>", start));
  assert.match(footer, /safety: |copy\.safety/);
  assert.match(footer, /<span className="min-w-0 break-keep">\{item\.label\}<\/span>/);
  assert.doesNotMatch(footer, /<span className="min-w-0 break-words">\{item\.label\}/);
});
