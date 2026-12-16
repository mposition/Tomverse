import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { MotionToggleIcon } from "../components/marketing/v2/MotionToggleIcon.tsx";

// The element tree, flattened to tag names, without a DOM renderer (the server lane has none).
const shapes = (node) => node == null || typeof node !== "object" ? []
  : Array.isArray(node) ? node.flatMap(shapes)
  : [...(typeof node.type === "string" ? [node.type] : []), ...shapes(node.props?.children)];

test("the motion toggle draws two pause bars while running and a play triangle once paused", () => {
  const running = MotionToggleIcon({ paused: false });
  assert.equal(running.props["data-icon"], "pause");
  assert.deepEqual(shapes(running.props.children), ["rect", "rect"]);
  const paused = MotionToggleIcon({ paused: true });
  assert.equal(paused.props["data-icon"], "play");
  assert.deepEqual(shapes(paused.props.children), ["path"]);
  for (const icon of [running, paused]) {
    assert.equal(icon.type, "svg");
    assert.equal(icon.props["aria-hidden"], "true");
    assert.equal(icon.props.className, "icon");
  }
});

test("no marketing motion toggle falls back to the font-dependent bar glyph", () => {
  for (const file of [
    "components/marketing/LaunchHomepage.tsx",
    "components/marketing/v2/guides/GuidePage.tsx",
    "components/marketing/v2/pricing/PricingPage.tsx",
    "components/marketing/v2/developers/DevelopersPage.tsx",
    "components/marketing/v2/review/ReviewProductPage.tsx",
    "components/marketing/v2/policy/PolicyChrome.tsx",
    "components/marketing/v2/cli/CliPage.tsx",
    "components/marketing/v2/chat/ChatProductPage.tsx",
  ]) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(source, /❚/, file);
    assert.match(source, /<MotionToggleIcon paused=\{/, file);
  }
});
