/**
 * An inventory of what the repository actually holds against each release gate.
 *
 * `docs/release-gates/tomverse-chat-v1.yaml` is the approval system of record,
 * and every one of its forty gates reads `status: pending` with empty
 * `evidenceRefs`. That is the correct state, not a defect: the registry is
 * `metadata.status: draft` and `governance.implementationStatus: planned`, and
 * the validator only enforces approvals under `--release`, which CI does not
 * pass. Nothing here proposes changing any of it.
 *
 * What the register cannot answer while it sits in draft is the question anyone
 * picking up work actually asks: of the forty, which have nothing built yet,
 * which are built but unmeasured, and which already have the artefact the gate
 * names and are only waiting on a person? "Pending" is one word for all three.
 *
 * So this reads the gates and reports, per gate, which named evidence exists in
 * the tree. Three rules keep it honest:
 *
 *   1. **It never writes.** No status is flipped, no `evidenceRefs` filled, no
 *      approval implied. Approval is a human act performed in the registry, and
 *      a report that edited its own subject would destroy the audit trail the
 *      registry exists to be.
 *   2. **Existence is not satisfaction.** That `tests/refundSagaCore.test.mjs`
 *      exists says an artefact is there to run, not that
 *      `duplicate_goodwill_refunds` is zero. Every verdict below is about
 *      artefacts; none is about thresholds, and `evidence_present` is
 *      deliberately not called `passing`.
 *   3. **A gate nobody has mapped is reported as unmapped.** Guessing which
 *      files answer a gate from the wording of its `evidence` line would
 *      manufacture confidence about the gates nobody has looked at -- which is
 *      the failure this is meant to prevent, one level up.
 *
 * `appliesWhen` is a runtime condition, not a repository fact. The four memory
 * gates apply only when Release B is enabled, and that lives in `AppSetting`
 * rows (`feature.memoryExtractionEnabled`, `feature.memoryInjectionEnabled`) in
 * whichever database is being asked about. Unless a caller supplies the answer,
 * those gates are reported as `applicability_unknown` rather than assumed off:
 * assuming off would quietly excuse four blocking privacy and safety gates.
 */

/**
 * What each gate's evidence would be, in this repository, written by hand.
 *
 * `capability` is what would have to exist for the gate's subject to exist at
 * all. `measurement` is what produces the number the gate's criteria are stated
 * in. The split matters: a gate with capability and no measurement is built and
 * unproven, which is a different piece of work from one with neither.
 *
 * `note` carries what the paths cannot say -- most often that the measurement
 * needs production or load data this repository does not contain, so the
 * artefact being present is a smaller claim than the gate.
 */
export const GATE_EVIDENCE = {
    "ROUTE-01": {
        capability: ["lib/routerDecision.ts", "lib/routerCandidates.ts", "lib/routerSelection.ts"],
        measurement: [],
        note: "The decision path exists. The gate wants a versioned paired evaluation with a fixed-model baseline, seed and CI bounds; no harness in the tree produces one.",
    },
    "ROUTE-02": {
        capability: ["lib/routerDecision.ts"],
        measurement: [],
        note: "Needs a production-like load trace grouped by router version. Latency under load is not observable from this repository.",
    },
    "ROUTE-03": {
        capability: ["lib/routerDecision.ts"],
        measurement: [],
        note: "Same as ROUTE-02, for the assisted-routing cohort, and additionally a TTFT delta.",
    },
    "ROUTE-04": {
        capability: ["lib/routingShadowReport.ts", "scripts/report-routing-shadow.mjs"],
        measurement: ["tests/routingShadowReport.test.mjs"],
        note: "The reporting path exists and is tested. The gate's number is a production RoutingRun segmentation, which the report can compute only against real routing data.",
    },
    "ROUTE-05": {
        capability: ["lib/routerDecision.ts"],
        measurement: [],
        note: "Wants a RoutingRun invariant query plus adversarial context tests. Neither exists.",
    },
    "ROUTE-06": {
        capability: ["lib/routerDecision.ts", "lib/routingAttemptStore.ts", "lib/routingManifestContent.ts"],
        measurement: ["lib/routingAttemptStore.ts", "tests/integration/routing-attempt-manifest.db.test.ts"],
        note: "The integrity query the gate names exists as dispatchedAttemptManifestCoverage(), and the database refuses a dispatch without a finalized manifest, so the figure should be 100% by construction -- running it is how a constraint dropped in a migration gets noticed. Needs a database, so it belongs in the release checklist beside the other deployed-database queries rather than in the PR gate.",
    },
    "ROUTE-07": {
        capability: ["lib/routingShadowReport.ts", "scripts/report-routing-shadow.mjs"],
        measurement: ["tests/routingShadow.test.mjs", "tests/integration/routing-shadow.db.test.ts"],
        note: "Recording is exercised end to end against a database. The 99.9% figure is a sampled production reconciliation.",
    },

    "ESTIMATE-01": {
        capability: ["lib/chatTokenEstimate.ts"],
        measurement: [
            "scripts/report-token-estimate-accuracy.mjs",
            "tests/tokenEstimateCalibration.test.mjs",
        ],
        note: "Estimator, accuracy report and calibration tests are all present. The p50 figure comes from the report run against recorded production estimates.",
    },
    "ESTIMATE-02": {
        capability: ["lib/chatTokenEstimate.ts"],
        measurement: [
            "scripts/report-token-estimate-accuracy.mjs",
            "tests/tokenEstimateShadow.test.mjs",
        ],
        note: "Same artefacts as ESTIMATE-01; the gate differs only in reading the p95 of the same distribution.",
    },
    "ESTIMATE-03": {
        capability: ["lib/chatTokenEstimate.ts", "scripts/check-router-context-window.mjs"],
        measurement: [
            "scripts/check-context-window-register.mjs",
            "tests/chatTokenEstimate.test.mjs",
        ],
        note: "The guard is a fail-closed check rather than a measured rate, which is the stronger form for an `eq 0` criterion. The production RoutingAttempt audit half is still owed.",
    },

    "FALLBACK-01": {
        capability: ["lib/providerFallbackCandidates.ts"],
        measurement: ["tests/providerFallbackCandidates.test.mjs"],
        note: "Candidate selection is tested. The gate's 95% is an injected-failure evaluation with a denominator breakdown, which no harness produces.",
    },
    "FALLBACK-02": {
        capability: [
            "lib/routingFallbackPolicy.ts",
            "lib/autoFallbackGate.ts",
            "app/api/chat/route.ts",
        ],
        measurement: ["tests/automaticFallbackBoundary.test.mjs"],
        note: "There is an automatic substitution now -- routing policy §7's pre-token provider fallback -- so the invariant is no longer held by the absence of a mechanism. decideFallback refuses on visibleTokenEmitted before it reads a layer, the route hands it what it actually enqueued, and the scan pins both halves plus the rule that the second model comes from the Router's ranked candidates rather than the provider-suggestion table. It is behind AUTO_ROUTER_FALLBACK_ENABLED, which defaults off, so the production count is still zero for want of traffic rather than for want of a mechanism; the audit half is owed once the flag is on.",
    },
    "FALLBACK-03": {
        capability: ["lib/providerFallbackCandidates.ts", "lib/routingAttemptStore.ts"],
        measurement: ["lib/routingAttemptStore.ts", "tests/integration/routing-attempt-manifest.db.test.ts"],
        note: "successfulFallbackCandidateManifestCoverage() answers the gate over the data. The 1:1 attempt/manifest relation makes \"has its own manifest\" structural, so the query looks at what distinguishes a rebuilt manifest from one copied off the failed attempt: the context window it was cut to must be this model's. Models with no declared window are reported as unverifiable rather than folded into either count. Needs a database.",
    },

    "PLANNER-01": {
        capability: [],
        measurement: [],
        note: "No Prompt Planner in the tree. Phase 5 work.",
    },
    "PLANNER-02": {
        capability: [],
        measurement: [],
        note: "Follows PLANNER-01: a cost-growth gate cannot be measured against a planner that does not exist, and its criterion is stated as cost increase without approved quality evidence, so it also waits on PLANNER-01's evaluation being approved.",
    },
    "PLANNER-03": {
        capability: ["lib/chatContextBundleCore.ts", "lib/memoryContextPrompt.ts", "lib/attachmentContextPrompt.ts", "lib/promptRefinerModelPrompt.ts"],
        measurement: ["scripts/report-prompt-injection.mjs", "lib/promptInjectionAudit.ts", "tests/promptInjectionAudit.test.mjs", "tests/promptRefinerSuggestion.test.mjs", "tests/fixtures/promptInjectionCorpus.mjs"],
        note: "The adversarial corpus runs through the memory, attachment-body, filename, profile-knowledge and Prompt Refiner builders on every PR and reports the gate metric. Fenced surfaces are checked for escaped regions, forged boundaries, late rules and smuggled controls; the Refiner is checked for system-first rules and the exact two-field JSON data message. This deliberately does not claim whether a model obeys an injected instruction, which nothing here could assert. Imported text reaches a prompt only as a validated memory, and project content has no prompt path at all (ConversationProject carries a name and no instruction text); both are stated in the report rather than omitted.",
    },

    "BILLING-01": {
        capability: ["lib/creditLedger.ts", "lib/chatCreditAllocation.ts"],
        measurement: [
            "tests/integration/credit-finance.db.test.ts",
            "tests/creditLockOrder.test.mjs",
        ],
        note: "Reservation and settlement idempotency is exercised against a real database, including the lock ordering that makes it hold under concurrency.",
    },
    "BILLING-02": {
        capability: ["lib/creditLedger.ts", "scripts/run-credit-reconciliation.mjs"],
        measurement: ["tests/integration/credit-finance.db.test.ts"],
        note: "The reconciliation job exists and is exercised. The gate asks for its report over a real reconciliation window.",
    },
    "BILLING-03": {
        capability: ["lib/creditLedger.ts"],
        measurement: [
            "scripts/report-credit-lot-invariants.mjs",
            "tests/creditLockOrder.test.mjs",
        ],
        note: "The invariant report exists. AGENTS.md records the remaining step: the CreditLot non-negative CHECK shipped NOT VALID and is validated in a separate migration once the report returns zero against production.",
    },
    "BILLING-04": {
        capability: ["lib/goodwillCreditGrant.ts", "app/api/admin/users/[userId]/goodwill-credits/route.ts"],
        measurement: [
            "tests/refundSagaCore.test.mjs",
            "tests/integration/refund-decision-route.db.test.ts",
            "tests/integration/goodwill-credit-grants.db.test.ts",
        ],
        note: "Goodwill grants are keyed by a client-made idempotency key on the ledger entry, checked under the credit-account lock; concurrent duplicates, payload mismatches and refusals are exercised against a database. The gate asks for the duplicate count over a real window.",
    },

    "ABUSE-01": {
        capability: ["lib/chatSecurity.ts", "lib/chatRateLimitCore.ts"],
        measurement: [
            "tests/integration/chat-concurrency.db.test.ts",
            "tests/integration/chat-rate-limit.db.test.ts",
        ],
        note: "Concurrency and rate-limit enforcement are exercised against a database. The gate additionally names device and IP abuse tests in adversarial form.",
    },
    "MODERATION-01": {
        capability: [],
        measurement: [],
        note: "No moderation module in the tree, and the gate's coverage is defined over the dispatch paths -- Auto Router, pass-through and fallback -- that are themselves still being built.",
    },

    "MEMORY-01": {
        capability: ["lib/memoryRetrievalService.ts"],
        measurement: [
            "tools/memory-quality/productRetrieval.ts",
            "tools/memory-quality/fixtures/retrieval-ko.json",
        ],
        note: "A synthetic Korean Recall@5 set runs on the product scorer; the 2026-10-23 baseline is 69% against the 85% target. Non-blocking by owner decision.",
    },
    "MEMORY-02": {
        capability: ["lib/memoryRetrievalService.ts"],
        measurement: [],
        note: "Wants an adjudicated injection evaluation.",
    },
    "MEMORY-03": {
        capability: ["lib/memoryRetrievalService.ts"],
        measurement: [],
        note: "Zero-tolerance, and no adversarial sensitive-memory evaluation exists.",
    },
    "MEMORY-04": {
        capability: ["lib/memorySourceDeletion.ts"],
        measurement: ["tests/integration/memory-source-deletion.db.test.ts"],
        note: "Deletion propagation is exercised against a database; supersession is the half the gate also names.",
    },

    "UI-01": {
        capability: ["components/chat/ComparisonReviewDialog.tsx"],
        measurement: ["tests/e2e/comparison-review.spec.ts"],
        note: "A Review regression suite exists. The gate additionally wants it frozen and an approved visual snapshot comparison for critical Review states.",
    },
    "UI-02": {
        capability: ["components/chat/MobileChatShell.tsx"],
        measurement: [
            "tests/e2e/mobile-composer-contract.spec.ts",
            "tests/e2e/mobile-short-viewport-drawer.spec.ts",
        ],
        note: "Mobile viewport coverage is substantial. The native-shell half of the report has nowhere to run until the shell exists.",
    },

    "PACKAGE-01": {
        capability: ["packages"],
        measurement: [
            "scripts/check-shared-packages.mjs",
            "tests/sharedPackages.test.mjs",
            "scripts/verify-package-build-matrix.mjs",
        ],
        note: "Both named artefacts exist: the ESLint no-restricted-imports report (check:shared-packages, which counts the metric through ESLint's own API) and the Next.js/Vite build matrix (next build plus verify:package-build-matrix, which bundles the packages with no Next.js present and runs the result). Approved 2026-08-12 against docs/release-gates/evidence/PACKAGE-01-2026-08-12.md, which pins the commit and the CI runs. The approval covers the two packages that existed at that commit; chat-ui and api-client are not in the tree, so the gate is worth re-reading rather than inheriting when they arrive.",
    },

    "AUTH-01": {
        capability: ["lib/auth.ts"],
        measurement: [],
        note: "Needs a physical-device E2E report; not producible in this repository.",
    },
    "AUTH-02": {
        capability: ["lib/auth.ts"],
        measurement: [],
        note: "The mobile token path the gate is stated over is Phase 2 work.",
    },
    "AUTH-03": {
        capability: [],
        measurement: [],
        note: "No mobile bearer-token lifecycle yet.",
    },
    "AUTH-04": {
        capability: [],
        measurement: [],
        note: "Deep links belong to the native shell.",
    },

    "PRIVACY-01": {
        capability: ["lib/accountDeletion.ts", "lib/accountDataAnonymisation.ts"],
        measurement: [
            "scripts/check-data-domain-registry.mjs",
            "tests/integration/account-anonymisation.db.test.ts",
            "tests/accountDataAnonymisation.test.mjs",
        ],
        note: "Every artefact the gate names by path exists, and the registry check reports 37 domains with no planned or unverified row. What is left is the in-app deletion E2E covering reauthentication and token revocation.",
    },
    "PRIVACY-02": {
        capability: ["lib/accountDataExport.ts", "lib/accountDataExportDomains.ts", "lib/accountDataExportTickets.ts"],
        measurement: [
            "tests/integration/account-data-export.db.test.ts",
            "tests/integration/account-data-export-ticket.db.test.ts",
            "tests/accountDataExportTicket.test.mjs",
            "tests/e2e/account-data-download.spec.ts",
        ],
        note: "Every artefact this gate names by path exists, including the download security E2E and the concurrent ticket-redemption coverage.",
    },

    "STORE-01": {
        capability: [],
        measurement: [],
        note: "A clean-device review-path E2E has nowhere to run before the store build exists.",
    },
    "STORE-02": {
        capability: [],
        measurement: [],
        note: "Daily synthetic-login history is an operational artefact produced during an active submission.",
    },

    "MANIFEST-01": {
        capability: [],
        measurement: [],
        note: "Still nothing. The manifest module exists now (ROUTE-06, MANIFEST-02), but this gate is about delta chains and manifests are stored whole -- there is no checkpoint/delta mechanism for a depth cap to bound. Building one to satisfy a cap nobody is near would be inventing the risk to then measure it.",
    },
    "MANIFEST-02": {
        capability: [
            "lib/routingManifestRetention.ts",
            "prisma/migrations/20260813120000_context_manifest_compaction/migration.sql",
            "prisma/migrations/20260813150000_manifest_hash_provenance/migration.sql",
        ],
        measurement: [
            "lib/routingManifestRetention.ts",
            "tests/integration/context-manifest-retention.db.test.ts",
        ],
        note: "Three separable things, and only the first two are code. The capability exists: compaction keeps the hash and its provenance and clears the per-part detail, an allowlist test fails when a new column belongs to neither side, and the immutability trigger admits exactly this one transition and still refuses every other edit to a finalized manifest. Point-in-time measurement exists: manifestRetentionMetrics() reports worst completed and worst open retention in milliseconds and counts breaches, rather than a snapshot of the oldest uncompacted row -- which would forget a violation the moment it was compacted. What is NOT here is the gate's first criterion: a success *rate* needs scheduled runs to have happened, and manifestCompactionJobHealth() returns null over an empty window on purpose. Deletion priority is structural (cascade) rather than a job; memory deletion and supersession compact the account's detail immediately, scoped to the account because nothing links a manifest to a memory item. Human attestation remains a separate act.",
    },

    "PUSH-01": {
        capability: ["scripts/check-push-scope.mjs"],
        measurement: [],
        note: "Inverted by design: the gate is met by push infrastructure being *absent*, so what gets built for it is the assertion rather than a feature. check:push-scope now runs in the PR Fast Gate over dependencies, sources, the Prisma schema, routes and server credentials, and tests/pushScope.test.mjs pins its false positives as deliberately as its true ones -- the email NotificationDelivery queue and a Stripe getSubscription must not trip it, or the gate gets switched off. Deliberately NOT counted as the gate's evidence: it names a release bill of materials and a scope review, and neither exists. This states what the tree contains; approving a use case stays a decision recorded on the gate.",
    },
};

/**
 * The verdicts, and what each one means for someone choosing work:
 *
 * - `applicability_unknown`  -- `appliesWhen` names a runtime condition the
 *                               caller did not supply. Decide the condition
 *                               before reading anything else about this gate.
 * - `not_applicable`         -- the caller supplied the condition and it is off.
 * - `unmapped`               -- nobody has written down what this gate's
 *                               evidence is here. Not a statement about the gate.
 * - `not_implemented`        -- the subject does not exist yet. Real work, and
 *                               the only group worth reading as a backlog.
 * - `implemented_unmeasured` -- it exists and nothing produces the gate's
 *                               number. Usually a test or a report, not a feature.
 * - `evidence_present`       -- every artefact the mapping names exists. NOT a
 *                               claim that the criteria are met: the artefacts
 *                               still have to be run and read by a person, and
 *                               most of these gates are stated over production
 *                               data this repository does not hold.
 */
export const GATE_VERDICTS = {
    APPLICABILITY_UNKNOWN: "applicability_unknown",
    NOT_APPLICABLE: "not_applicable",
    UNMAPPED: "unmapped",
    NOT_IMPLEMENTED: "not_implemented",
    IMPLEMENTED_UNMEASURED: "implemented_unmeasured",
    EVIDENCE_PRESENT: "evidence_present",
};

/**
 * @param {{id: string, appliesWhen?: string, status?: string, evidenceRefs?: string[]}} gate
 * @param {{
 *   exists: (path: string) => boolean,
 *   conditions?: Record<string, boolean>,
 *   mapping?: Record<string, {capability: string[], measurement: string[], note?: string}>,
 * }} input
 */
export const classifyGate = (gate, { exists, conditions = {}, mapping = GATE_EVIDENCE }) => {
    const base = {
        id: gate.id,
        status: gate.status ?? null,
        appliesWhen: gate.appliesWhen ?? null,
        evidenceRefCount: (gate.evidenceRefs ?? []).length,
    };

    if (gate.appliesWhen) {
        const enabled = conditions[gate.appliesWhen];
        if (enabled === undefined) {
            return {
                ...base,
                verdict: GATE_VERDICTS.APPLICABILITY_UNKNOWN,
                present: [],
                missing: [],
                note: `${gate.appliesWhen} is a runtime condition; supply it to classify this gate.`,
            };
        }
        if (!enabled) {
            return {
                ...base,
                verdict: GATE_VERDICTS.NOT_APPLICABLE,
                present: [],
                missing: [],
                note: `${gate.appliesWhen} is off.`,
            };
        }
    }

    const entry = mapping[gate.id];
    if (!entry) {
        return {
            ...base,
            verdict: GATE_VERDICTS.UNMAPPED,
            present: [],
            missing: [],
            note: "No evidence mapping has been written for this gate.",
        };
    }

    const split = (paths) => ({
        present: paths.filter((path) => exists(path)),
        missing: paths.filter((path) => !exists(path)),
    });
    const capability = split(entry.capability);
    const measurement = split(entry.measurement);

    const present = [...capability.present, ...measurement.present];
    const missing = [...capability.missing, ...measurement.missing];

    let verdict;
    if (entry.capability.length === 0 || capability.present.length === 0) {
        verdict = GATE_VERDICTS.NOT_IMPLEMENTED;
    } else if (entry.measurement.length === 0 || measurement.missing.length > 0) {
        verdict = GATE_VERDICTS.IMPLEMENTED_UNMEASURED;
    } else {
        verdict = GATE_VERDICTS.EVIDENCE_PRESENT;
    }

    return { ...base, verdict, present, missing, note: entry.note ?? null };
};

/**
 * Classifies every gate and groups them.
 *
 * `backlog` is the group to read as work: gates whose subject does not exist.
 * `unproven` is the cheaper group -- something exists and nothing measures it,
 * which is usually a test rather than a feature. Neither is a claim that a
 * threshold is met, and `evidencePresent` least of all.
 */
export const inventoryReleaseGates = ({ gates, exists, conditions = {}, mapping = GATE_EVIDENCE }) => {
    const classified = gates.map((gate) => classifyGate(gate, { exists, conditions, mapping }));
    const of = (...verdicts) => classified.filter((gate) => verdicts.includes(gate.verdict));

    return {
        classified,
        backlog: of(GATE_VERDICTS.NOT_IMPLEMENTED),
        unproven: of(GATE_VERDICTS.IMPLEMENTED_UNMEASURED),
        evidencePresent: of(GATE_VERDICTS.EVIDENCE_PRESENT),
        undetermined: of(GATE_VERDICTS.APPLICABILITY_UNKNOWN, GATE_VERDICTS.UNMAPPED),
        notApplicable: of(GATE_VERDICTS.NOT_APPLICABLE),
    };
};
