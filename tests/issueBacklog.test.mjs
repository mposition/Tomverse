import assert from "node:assert/strict";
import test from "node:test";

import {
  auditIssueBacklog,
  classifyIssue,
  isMergeSubject,
  ISSUE_PROBES,
  issueReferencesInCommit,
  modelIdsInIssueTitle,
  parseModelPricingSource,
  VERDICTS,
} from "../scripts/report-issue-backlog-core.mjs";

const branch = (overrides = {}) => ({
  readFile: () => null,
  pricedModelIds: new Set(),
  pendingPriceModelIds: new Set(),
  pricingVerificationRecords: new Set(),
  ...overrides,
});

/** Facts for a repository whose release branches all hold the same content. */
const facts = (state = {}, commitsByIssue = new Map()) => ({
  refs: ["develop", "main"],
  stateAt: () => branch(state),
  commitsByIssue,
});

/** Facts where each branch holds different content. */
const dividedFacts = (byBranch, commitsByIssue = new Map()) => ({
  refs: Object.keys(byBranch),
  stateAt: (ref) => branch(byBranch[ref]),
  commitsByIssue,
});

test("an issue number is read from a subject and a body", () => {
  assert.deepEqual(
    [
      ...issueReferencesInCommit({
        subject: "Record the published price (#246)",
        body: "Also closes #247.\nRefs #248.",
      }),
    ],
    [246, 247, 248]
  );
});

test("a colour literal is not an issue reference", () => {
  assert.equal(
    issueReferencesInCommit({ subject: "Use #ff0000 for the error state", body: "" })
      .size,
    0
  );
});

test("GitHub's merge wording is recognised", () => {
  assert.equal(isMergeSubject("Merge pull request #437 from mposition/x"), true);
  assert.equal(isMergeSubject("Merge branch 'develop' into main"), true);
  assert.equal(isMergeSubject("Reconcile the export fixture (#432)"), false);
});

test("model identifiers are read from both pricing issue titles", () => {
  assert.deepEqual(
    [...modelIdsInIssueTitle("Verify production pricing: claude-fable-5")],
    ["claude-fable-5"]
  );
  assert.deepEqual(
    [
      ...modelIdsInIssueTitle(
        "Move GLM-5.2 pricing from environment variables into MODEL_PRICING"
      ),
    ],
    ["glm-5.2"]
  );
  assert.equal(modelIdsInIssueTitle("Rewrite the drawer").size, 0);
});

test("the pricing source splits profiles from the pending register", () => {
  const parsed = parseModelPricingSource(
    [
      "export const MODEL_PRICING: readonly ModelPricingProfile[] = [",
      '    { modelId: "glm-5.2", provider: "zhipu" },',
      '    { modelId: "claude-fable-5", provider: "anthropic" },',
      "];",
      "",
      "export const PENDING_VERIFIED_PRICE_REGISTER: readonly PendingVerifiedPriceEntry[] =",
      "    [",
      '        { modelId: "kimi-k2.7-code", owner: "someone" },',
      "    ];",
    ].join("\n")
  );
  assert.deepEqual([...parsed.pricedModelIds].sort(), [
    "claude-fable-5",
    "glm-5.2",
  ]);
  assert.deepEqual([...parsed.pendingPriceModelIds], ["kimi-k2.7-code"]);
});

test("a comment naming the register does not move the split", () => {
  const parsed = parseModelPricingSource(
    [
      "export const MODEL_PRICING: readonly ModelPricingProfile[] = [",
      "    // Leaves PENDING_VERIFIED_PRICE_REGISTER with this.",
      '    { modelId: "mistral-large-3" },',
      "];",
      "export const PENDING_VERIFIED_PRICE_REGISTER = [",
      "];",
    ].join("\n")
  );
  assert.deepEqual([...parsed.pricedModelIds], ["mistral-large-3"]);
  assert.equal(parsed.pendingPriceModelIds.size, 0);
});

test("a verified model, with the record that proves it, is resolved", () => {
  const result = classifyIssue(
    { number: 244, title: "Verify production pricing: claude-fable-5" },
    facts({
      pricedModelIds: new Set(["claude-fable-5"]),
      pricingVerificationRecords: new Set(["claude-fable-5"]),
    })
  );
  assert.equal(result.verdict, VERDICTS.RESOLVED_IN_CODE);
  assert.deepEqual(result.resolvedOn, ["develop", "main"]);
});

test("a profile alone never resolves a verification issue", () => {
  // The failure this replaced: `check:model-pricing` is fail-closed on every
  // enabled premium model having an explicit profile, and the pending register
  // is empty, so "has a profile and is not pending" was true from the moment a
  // model shipped -- before anybody checked a number. #246, #247 and #248 were
  // reported as done on that basis while #244's own comment said in writing
  // that they were not.
  const result = classifyIssue(
    { number: 246, title: "Verify production pricing: mistral-large-3" },
    facts({ pricedModelIds: new Set(["mistral-large-3"]) })
  );
  assert.equal(result.verdict, VERDICTS.OPEN_WORK);
  const detail = result.signals.map((signal) => signal.detail).join(" ");
  assert.match(detail, /no pricing verification record/i);
});

test("a record with no profile is not resolved either", () => {
  // Backwards, but worth pinning: a record naming a model the tree does not
  // price describes something that is not there.
  const result = classifyIssue(
    { number: 246, title: "Verify production pricing: mistral-large-3" },
    facts({ pricingVerificationRecords: new Set(["mistral-large-3"]) })
  );
  assert.equal(result.verdict, VERDICTS.OPEN_WORK);
});

test("moving a price into MODEL_PRICING still asks only for the profile", () => {
  // The two title shapes ask different things. #256 is about where the numbers
  // live, not about whether anyone checked them, so requiring a verification
  // record here would report a finished migration as unfinished forever.
  const result = classifyIssue(
    {
      number: 256,
      title: "Move GLM-5.2 pricing from environment variables into MODEL_PRICING",
    },
    facts({
      pricedModelIds: new Set(["glm-5.2"]),
      readFile: () => null,
    })
  );
  const pricing = result.signals.filter((signal) => signal.kind === "pricing");
  assert.ok(pricing.length > 0);
  assert.ok(
    pricing.every((signal) => signal.resolved),
    "the profile alone must satisfy a move issue"
  );
});

test("a priced model still in the pending register is not resolved", () => {
  const result = classifyIssue(
    { number: 244, title: "Verify production pricing: claude-fable-5" },
    facts({
      pricedModelIds: new Set(["claude-fable-5"]),
      pendingPriceModelIds: new Set(["claude-fable-5"]),
    })
  );
  assert.equal(result.verdict, VERDICTS.OPEN_WORK);
});

test("the provider prefix is optional on either side", () => {
  const result = classifyIssue(
    {
      number: 248,
      title: "Verify production pricing: perplexity/sonar-deep-research",
    },
    facts({
      pricedModelIds: new Set(["sonar-deep-research"]),
      pricingVerificationRecords: new Set(["perplexity/sonar-deep-research"]),
    })
  );
  assert.equal(result.verdict, VERDICTS.RESOLVED_IN_CODE);
});

test("a differently numbered model is not mistaken for the one named", () => {
  const result = classifyIssue(
    { number: 247, title: "Verify production pricing: qwen3.7-max" },
    facts({ pricedModelIds: new Set(["qwen3.7-plus"]) })
  );
  assert.equal(result.verdict, VERDICTS.OPEN_WORK);
});

test("two prefixed models do not match on a shared tail", () => {
  const result = classifyIssue
    (
      { number: 900, title: "Verify production pricing: openai/sonar-deep-research" },
      facts({ pricedModelIds: new Set(["perplexity/sonar-deep-research"]) })
    );
  assert.equal(result.verdict, VERDICTS.OPEN_WORK);
});

test("#278 leaves the candidate list once the checker stops importing typescript", () => {
  const resolved = classifyIssue(
    { number: 278, title: "Free the encoding checker" },
    facts({ readFile: () => 'import path from "node:path";\nconst IDENT = /x/;\n' })
  );
  // Not `resolved_in_code`: the dependabot hold the issue also names waits on
  // Next.js, and the probe says so rather than claiming the issue is finished.
  assert.equal(resolved.verdict, VERDICTS.CODE_COMPLETE_REMAINDER);
  assert.match(resolved.remainder, /dependabot/i);

  const notYet = classifyIssue(
    { number: 278, title: "Free the encoding checker" },
    facts({ readFile: () => 'import ts from "typescript";\n' })
  );
  assert.equal(notYet.verdict, VERDICTS.OPEN_WORK);
});

test("a fix on develop but not main is reported as awaiting promotion", () => {
  const result = classifyIssue(
    { number: 278, title: "Free the encoding checker" },
    dividedFacts({
      develop: { readFile: () => 'import path from "node:path";\n' },
      main: { readFile: () => 'import ts from "typescript";\n' },
    })
  );
  assert.equal(result.verdict, VERDICTS.RESOLVED_NOT_ON_ALL_BRANCHES);
  assert.deepEqual(result.resolvedOn, ["develop"]);
  assert.deepEqual(result.missingFrom, ["main"]);
});

test("a probe that cannot read its evidence never reports resolved", () => {
  const result = classifyIssue(
    { number: 278, title: "Free the encoding checker" },
    facts({ readFile: () => null })
  );
  assert.equal(result.verdict, VERDICTS.OPEN_WORK);
  assert.equal(
    result.signals.some((signal) => signal.kind === "probe" && signal.unavailable),
    true
  );
});

test("a stated remainder keeps an issue out of the resolved list", () => {
  const result = classifyIssue(
    {
      number: 256,
      title: "Move GLM-5.2 pricing from environment variables into MODEL_PRICING",
    },
    facts({ pricedModelIds: new Set(["glm-5.2"]) })
  );
  assert.equal(result.verdict, VERDICTS.CODE_COMPLETE_REMAINDER);
  assert.match(result.remainder, /#1277 tracks production/);
  assert.match(result.remainder, /both override layers/);
  assert.match(result.remainder, /docs\/ops\/glm-5-2-pricing-cutover\.md/);
});

test("every probe says what it looked at and carries a usable remainder", () => {
  for (const probe of ISSUE_PROBES) {
    assert.equal(
      typeof probe.looksAt,
      "string",
      `#${probe.issue} does not say what it looked at`
    );
    assert.equal(
      typeof probe.remainder === "string" || probe.remainder === undefined,
      true,
      `#${probe.issue} has a malformed remainder`
    );
  }
});

test("commits alone leave the issue for a person rather than resolving it", () => {
  const result = classifyIssue(
    { number: 300, title: "Something nothing probes" },
    facts(
      {},
      new Map([
        [
          300,
          [{ sha: "abc12345", subject: "Do the thing (#300)", branches: ["develop"] }],
        ],
      ])
    )
  );
  assert.equal(result.verdict, VERDICTS.LANDED_BUT_UNVERIFIED);
  assert.deepEqual(result.commitBranches, ["develop"]);
});

test("merge subjects alone are not treated as the work landing", () => {
  const result = classifyIssue(
    { number: 437, title: "A number that collides with a pull request" },
    facts(
      {},
      new Map([
        [
          437,
          [
            {
              sha: "9d9052c0",
              subject: "Merge pull request #437 from mposition/x",
              branches: ["develop", "main"],
            },
          ],
        ],
      ])
    )
  );
  assert.equal(result.verdict, VERDICTS.OPEN_WORK);
  assert.match(
    result.signals.find((signal) => signal.kind === "commits").detail,
    /pull request rather than this issue/
  );
});

test("only genuinely open work is offered as a candidate", () => {
  const report = auditIssueBacklog({
    issues: [
      { number: 244, title: "Verify production pricing: claude-fable-5" },
      {
        number: 256,
        title: "Move GLM-5.2 pricing from environment variables into MODEL_PRICING",
      },
      { number: 278, title: "Free the encoding checker" },
      { number: 300, title: "Something nothing probes" },
      { number: 301, title: "Genuinely untouched" },
    ],
    facts: dividedFacts(
      {
        develop: {
          readFile: () => 'import path from "node:path";\n',
          pricedModelIds: new Set(["claude-fable-5", "glm-5.2"]),
          pendingPriceModelIds: new Set(),
          // #244 is here as a *finished* verification, so it carries the record
          // that finishing one produces. Without it this fixture would be
          // asserting the very shortcut this report stopped taking.
          pricingVerificationRecords: new Set(["claude-fable-5"]),
        },
        main: {
          readFile: () => 'import ts from "typescript";\n',
          pricedModelIds: new Set(["claude-fable-5", "glm-5.2"]),
          pendingPriceModelIds: new Set(),
          pricingVerificationRecords: new Set(["claude-fable-5"]),
        },
      },
      new Map([
        [300, [{ sha: "abc12345", subject: "Do it (#300)", branches: ["develop"] }]],
      ])
    ),
  });

  assert.deepEqual(
    report.candidates.map((issue) => issue.number),
    [301]
  );
  assert.deepEqual(
    report.staleOpen.map((issue) => issue.number),
    [244, 256]
  );
  assert.deepEqual(
    report.awaitingPromotion.map((issue) => issue.number),
    [278]
  );
  assert.deepEqual(
    report.needsReview.map((issue) => issue.number),
    [300]
  );
});

/* -------------------------------------------------------------------------- */
/* Blocked                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * `candidates` answers "what may I pick up next", so an issue whose first step
 * is reading production must not appear in it.
 *
 * #636 was the case this was added for -- the decision was approved and the
 * code site known, but blocking fixed-amount promotion creation before knowing
 * which codes were live could have interrupted a running campaign. That
 * inventory was taken (zero active, 2026-08-16), so #637 carries the example
 * now: what the production AUD price override holds, and who set it, is not
 * something this repository can be read for at all.
 */

test("an unresolved probe that names a blocker is not open work", () => {
  const result = classifyIssue(
    {
      number: 637,
      title: "Verify the production AUD billing price override",
    },
    facts({ readFile: () => "export const DEFAULT_BILLING_PRICE_CATALOG = {};" })
  );
  assert.equal(result.verdict, VERDICTS.BLOCKED);
  // What it is waiting for, not merely that it is waiting. The catalogue half
  // of #637 is finished, so a blocker still naming the AppSetting read would
  // send the next session to re-do work that is already recorded.
  assert.match(result.blockedOn, /Stripe reads only/);
  assert.match(result.blockedOn, /BillingPlan\.stripePriceId/);
});

test("a blocked issue is kept out of the candidate list", () => {
  const audit = auditIssueBacklog({
    issues: [
      {
        number: 637,
        title: "Verify the production AUD billing price override",
      },
      { number: 999, title: "Something with no probe at all" },
    ],
    facts: facts({
      readFile: () => "export const DEFAULT_BILLING_PRICE_CATALOG = {};",
    }),
  });
  assert.deepEqual(
    audit.candidates.map((item) => item.number),
    [999]
  );
  assert.deepEqual(
    audit.blocked.map((item) => item.number),
    [637]
  );
});

test("resolving the work reports the remainder and no blocker", () => {
  // What an issue was once waiting for is history once it is done. Carrying
  // `blockedOn` into a resolved verdict would read as "done, but still stuck".
  //
  // The unresolved half of that rule is asserted above against #637; this is
  // the resolved half. #636 is the right probe for it because being done is not
  // the end of the story there -- `discountAmountCents` still has to come out
  // of the schema one day, and the remainder is what says so.
  const result = classifyIssue(
    {
      number: 636,
      title: "Deprecate creation of fixed-amount billing promotions",
    },
    facts({
      readFile: () =>
        "// percentage-only: refuse discountAmountCents on create\n",
    })
  );
  assert.notEqual(result.verdict, VERDICTS.BLOCKED);
  assert.equal(result.blockedOn, undefined);
  assert.match(result.remainder, /discountAmountCents/);
});

test("every probe that declares a blocker explains what it is waiting for", () => {
  for (const probe of ISSUE_PROBES) {
    if (!probe.blockedOn) continue;
    assert.ok(
      probe.blockedOn.length > 40,
      `#${probe.issue} must say what the blocker is, not just that there is one`
    );
  }
});
