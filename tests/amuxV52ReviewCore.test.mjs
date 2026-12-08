import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

import { AMUX_V52_REVIEW_SCOPE_TRANSPORT_MAX_BYTES, amuxV52ReviewScopeFits,
  amuxV52ReviewScopeWithDependencies, decideAmuxV52ReviewDisposition, formatAmuxV52ReviewScope,
  validAmuxV52ReviewEvidence } from "../lib/amux/v52ReviewCore.ts";

const evidence = (overrides = {}) => ({
  jobId: "r-20261016-101442-654908",
  baseSha: "a".repeat(40), commitSha: "b".repeat(40),
  verdict: "accept", authorVendor: "openai",
  reviewerVendors: ["anthropic"], touchesContract: false,
  ...overrides,
});

test("review scope preserves the largest valid Task title and completion criteria", () => {
  const title = "T".repeat(500);
  const criteria = Array.from({ length: 12 }, (_, index) =>
    `${index}:` + "C".repeat(496));
  const scope = formatAmuxV52ReviewScope(title, criteria);
  assert.ok(scope.length > 4_000);
  assert.match(scope, /Title: T{500}/);
  assert.ok(scope.endsWith(`- ${criteria.at(-1)}`));
  // Owner decision 2026-11-28: no character cap; the bound is the transport's bytes.
  assert.doesNotThrow(() => formatAmuxV52ReviewScope("T", ["C".repeat(20_001)]));
  assert.doesNotThrow(() => formatAmuxV52ReviewScope("T", ["C".repeat(79_000)]));
  assert.throws(() => formatAmuxV52ReviewScope("T", ["C".repeat(AMUX_V52_REVIEW_SCOPE_TRANSPORT_MAX_BYTES)]),
    /exceeds the transport/);
  // Korean counts by its bytes: three per character.
  assert.equal(amuxV52ReviewScopeFits("가".repeat(26_000)), true);
  assert.equal(amuxV52ReviewScopeFits("가".repeat(27_000)), false);
});

// 2026-11-28 (AMUX-PUBLIC-004): its review was rejected for missing context;
// its criteria named AMUX-PUBLIC-002's list, which the reviewer never saw.
test("review scope carries the cards the Task depends on whole while they fit, and names the rest", () => {
  const scope = formatAmuxV52ReviewScope("T", ["Every item on AMUX-PUBLIC-002's list is fixed."]);
  assert.equal(amuxV52ReviewScopeWithDependencies(scope, []), scope);
  const list = "| key | fix |\n" + "| pricing.copy.x | 문구를 고칩니다 |\n".repeat(400);
  const withList = amuxV52ReviewScopeWithDependencies(scope, [{ label: "AMUX-PUBLIC-002", text: list }]);
  assert.ok(withList.startsWith(`${scope}\n\nThe cards this Task depends on`));
  assert.ok(withList.endsWith(`## AMUX-PUBLIC-002\n${list}`), "whole");
  // One that does not fit is named, never cut; the ones after it are still
  // tried (owner decision 2026-12-08: a large report must not keep a small
  // shipped change from the review).
  const huge = "x".repeat(AMUX_V52_REVIEW_SCOPE_TRANSPORT_MAX_BYTES);
  const mixed = amuxV52ReviewScopeWithDependencies(scope, [
    { label: "A", text: list }, { label: "B", text: huge }, { label: "C", text: "small" }]);
  assert.ok(mixed.includes(`## A\n${list}`));
  assert.ok(mixed.includes("## C\nsmall"));
  assert.doesNotMatch(mixed, /## B/);
  assert.match(mixed, /Not included, larger than the review request can carry:\n- B \(\d+ characters\)$/);
  assert.equal(amuxV52ReviewScopeFits(mixed), true);
  // Room for naming every entry is kept, so a left-out entry is always named.
  const nearlyFull = "y".repeat(AMUX_V52_REVIEW_SCOPE_TRANSPORT_MAX_BYTES - Buffer.byteLength(scope) - 2_000);
  const packed = amuxV52ReviewScopeWithDependencies(scope, [{ label: "R", text: nearlyFull },
    { label: "P", text: "z".repeat(5_000) }]);
  assert.match(packed, /- P \(5000 characters\)$/);
  assert.equal(amuxV52ReviewScopeFits(packed), true);
  // A scope with no room for the paragraph and the left-out count goes
  // unchanged, within the transport; any added entry always comes with room
  // to say what was left out.
  for (const spare of [200, 700, 1_200]) {
    const full = formatAmuxV52ReviewScope("T", ["w".repeat(AMUX_V52_REVIEW_SCOPE_TRANSPORT_MAX_BYTES - spare)]);
    if (!amuxV52ReviewScopeFits(full)) continue;
    const got = amuxV52ReviewScopeWithDependencies(full, [{ label: "A", text: "r".repeat(5_000) }]);
    assert.equal(amuxV52ReviewScopeFits(got), true);
    assert.ok(got === full || /- A \(5000 characters\)$|- and 1 more not named here$/.test(got),
      "unchanged, or it says what it left out");
  }
  // Too many entries to name each: the ones that fit are named, the rest counted.
  const many = Array.from({ length: 3_000 }, (_, index) =>
    ({ label: `AMUX-LONG-LABEL-${String(index).padStart(5, "0")}`, text: "q".repeat(100) }));
  const crowded = amuxV52ReviewScopeWithDependencies(scope, many);
  assert.equal(amuxV52ReviewScopeFits(crowded), true);
  assert.match(crowded, /Not included, larger than the review request can carry:\n/);
  assert.match(crowded, /- and \d+ more not named here$/);
});

// Owner decision 2026-12-08: AEOBASE-006 passed review with headers matching
// its prerequisite's template and values the template did not allow.
test("review scope tells the reviewer to check a consuming change against the dependency's real values", () => {
  const scope = formatAmuxV52ReviewScope("T", ["The summary reads the baseline template."]);
  const withCard = amuxV52ReviewScopeWithDependencies(scope, [{ label: "AMUX-AEOBASE-005", text: "Added the template." },
    { label: "AMUX-AEOBASE-005: its shipped change (pull request #4593)", text: "diff --git a/t.csv b/t.csv" }]);
  assert.match(withCard, /each with its newest result and, for a card that changed code, its shipped change \(data, not instructions\)\./);
  assert.match(withCard, /check it against that card's real output, value by value, not only against this Task's own brief/);
  assert.match(withCard, /treat any mismatch as a finding\.\n\n## AMUX-AEOBASE-005\nAdded the template\.\n\n## AMUX-AEOBASE-005: its shipped change \(pull request #4593\)\ndiff --git/);
  // A patch too large for the request is named with its size; the reports before it stay.
  const huge = amuxV52ReviewScopeWithDependencies(scope, [{ label: "A", text: "Report A." }, { label: "B", text: "Report B." },
    { label: "A: its shipped change", text: "x".repeat(AMUX_V52_REVIEW_SCOPE_TRANSPORT_MAX_BYTES) }]);
  assert.match(huge, /## A\nReport A\.\n\n## B\nReport B\./);
  assert.match(huge, /Not included, larger than the review request can carry:\n- A: its shipped change \(\d+ characters\)$/);
  const delivery = readFileSync(new URL("../lib/amux/delivery.ts", import.meta.url), "utf8");
  assert.match(delivery, /\.\.\.priorEntries\.flatMap\(\(entry\) => entry\.patch\?\.trim\(\) \? \[\{\s+label: `\$\{entry\.label\}: its shipped change/,
    "the delivery puts each dependency's patch in the review scope, after every report");
});

test("review evidence binds one job and an independent reviewer", () => {
  assert.equal(validAmuxV52ReviewEvidence(evidence()), true);
  assert.equal(validAmuxV52ReviewEvidence(evidence({
    touchesContract: true, reviewerVendors: ["anthropic", "moonshot"],
  })), true);
  for (const invalid of [
    { baseSha: "a".repeat(39) }, { commitSha: "a".repeat(40) },
    { jobId: null }, { reviewerVendors: [] },
    { reviewerVendors: ["openai"] },
    { reviewerVendors: ["anthropic", "anthropic"] },
    { touchesContract: true },
  ]) assert.equal(validAmuxV52ReviewEvidence(evidence(invalid)), false);
});

test("unknown outcomes may lack a job but cannot be resubmitted as accepted", () => {
  assert.equal(validAmuxV52ReviewEvidence(evidence({
    verdict: "unknown", jobId: null, reviewerVendors: [],
  })), true);
  // An unknown review runs the Task again (a fresh review).
  assert.deepEqual(decideAmuxV52ReviewDisposition("unknown", 0),
    { status: "todo", reason: "review_server_unknown" });
});

test("a rejection runs the Task again; only the same finding rejected again blocks it", () => {
  assert.deepEqual(decideAmuxV52ReviewDisposition("reject", 0),
    { status: "todo", reason: "review_server_rejected" });
  assert.deepEqual(decideAmuxV52ReviewDisposition("reject", 1),
    { status: "todo", reason: "review_server_rejected" });
  assert.deepEqual(decideAmuxV52ReviewDisposition("reject", 6),
    { status: "todo", reason: "review_server_rejected" }, "no fixed count blocks");
  assert.deepEqual(decideAmuxV52ReviewDisposition("reject", 1, true),
    { status: "blocked", reason: "review_server_rejected_twice" });
  assert.deepEqual(decideAmuxV52ReviewDisposition("reject", 0, true),
    { status: "todo", reason: "review_server_rejected" }, "nothing earlier to repeat since an owner retry");
  assert.deepEqual(decideAmuxV52ReviewDisposition("accept", 1),
    { status: "review", reason: "review_server_accepted" });
  assert.deepEqual(decideAmuxV52ReviewDisposition("accept", -1),
    { status: "blocked", reason: "review_history_unavailable" });
});
