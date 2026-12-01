import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { DriverAdapterError } from "@prisma/driver-adapter-utils";

import {
  AMUX_COMMIT_DEADLINE_TABLE,
  AMUX_COMMIT_DEADLINE_TRIGGER,
  AMUX_LATE_COMMIT_MESSAGE,
  AMUX_LATE_COMMIT_SQLSTATE,
  isAmuxLateCommitError,
} from "../lib/amux/commitDeadlineCore.ts";
import { autoTransactionFailure } from "../lib/amux/autoPromotionCore.ts";
import {
  AMUX_COMMIT_DEADLINE_MIGRATION,
  AMUX_COMMIT_DEADLINE_THIS_TRIGGER,
  AMUX_COMMIT_DEADLINE_TRIGGER_MATCHES,
  amuxCommitDeadlineInstallSql,
  amuxCommitDeadlineInstallStatements,
  readAmuxCommitDeadlineInstallSql,
} from "../scripts/amux-commit-deadline-install.mjs";

// Orchestration policy version 18, "활성화 증거": the database refuses an AMUX
// COMMIT that arrives after its deadline. These pin the structure the routing
// lane's database tests rely on (tests/integration/amux-orchestration.db.test.ts)
// and the classification tests/server-contract/amux-commit-deadline-boundary.test.ts
// drives through the real Prisma client.

const root = process.cwd();
const read = (path) => readFileSync(join(root, path), "utf8").replace(/\r\n/g, "\n");
const withoutComments = (source) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const between = (source, from, to) => {
  const start = source.indexOf(from);
  const end = source.indexOf(to, start + from.length);
  assert.ok(start >= 0 && end > start, `${from} .. ${to}`);
  return source.slice(start, end);
};
const filesUnder = (directory) =>
  readdirSync(join(root, directory), { recursive: true })
    .map((name) => `${directory}/${String(name).replaceAll("\\", "/")}`)
    .filter((path) => /\.(?:ts|tsx|mts|cts|js|mjs|cjs)$/.test(path))
    .sort();

const migration = read(AMUX_COMMIT_DEADLINE_MIGRATION);
const boundary = read("lib/amux/dbBoundary.ts");

// Migrations written after this one, each named here on purpose, so a new
// migration cannot slip in ahead of it by a mistyped timestamp.
const MIGRATIONS_AFTER_COMMIT_DEADLINE = new Set([
  // Orchestration policy version 20: the orchestrator halt tables.
  "20260930120000_amux_orchestrator_halt",
  // Owner-approved AMUX intake v4 and orchestration v22: inert additive
  // schema. This set orders migrations; it does not exempt their own guards.
  "20261001102000_amux_v4_idea_schema",
  "20261001102100_amux_v4_portfolio_schema",
  // AMUX intake v4: additive request identity fence for dark idea submission.
  "20261001102200_amux_v4_idea_submission_request_id",
  // AMUX intake v7: separately purgeable normalized draft units, still dark.
  "20261001102300_amux_v4_draft_units",
  // AMUX intake v4: canonical references for cross-chunk draft units, still dark.
  "20261001102400_amux_v4_draft_local_ref",
  // AMUX intake v4 (policy v8): database-owned node archive clock, still dark.
  "20261001102500_amux_v4_node_retention_clock",
  // AMUX intake v4: owner decision receipt ledger, still dark.
  "20261001102600_amux_v4_unit_decisions",
  // AMUX intake v4: operator-controlled Frontier eligibility, still dark.
  "20261001111800_amux_v4_frontier_model_catalog",
  // AMUX intake v4: immutable source-plan revision and per-revision cursor.
  "20261002100000_amux_v4_source_plan_revision",
  // AMUX v4 worker CLI usage: additive invocation and aggregate evidence.
  "20261002150000_amux_cli_usage_invocation",
  "20261002160000_amux_cli_usage_aggregate_final",
  "20261002170000_amux_cli_usage_role_snapshot",
  "20261002180000_amux_cli_aggregate_role_vocabulary",
  "20261002190000_amux_cli_usage_year_insert_fence",
  // AMUX v4 idea-analysis budget ledger: additive and dark.
  "20261003100000_amux_v4_analysis_budget_ledger",
  "20261003110000_amux_v4_analysis_budget_total_check",
  "20261003120000_amux_v4_analysis_price_versions",
  "20261003130000_amux_v4_chunk_completion_deadline",
  "20261004190000_amux_v4_content_key_retirement",
  "20261004190100_amux_v4_retention_hold",
  "20261004190200_amux_v4_content_no_resurrection",
  "20261005010000_amux_v4_story_kind",
  // A09: immutable, non-body owner confirmation metadata.
  "20261005030000_amux_v4_unit_confirmation_snapshot",
  "20261005040000_amux_v4_registration_consistency",
  "20261005050000_amux_v4_task_cost_catalog_approval",
  "20261005060000_amux_v4_rejection_consistency",
  "20261005070000_amux_v4_node_link_consistency",
  "20261005080000_amux_v4_card_link_consistency",
  "20261005090000_amux_v4_unit_actor_scope",
  "20261005100000_amux_v4_derivation_groups",
  "20261005110000_amux_v4_portfolio_scoring",
  "20261005120000_amux_v4_task_dag_guard",
  // A12: v22-only receipt and a separate, still-dark promotion gate.
  "20261006100000_amux_v22_auto_promotion",
  "20261006110000_amux_v22_worker_assignment",
  "20261006130000_amux_cli_usage_event",
  "20261006140000_amux_v22_execution_binding",
  "20261006150000_amux_v22_task_result",
  "20261006234000_amux_v22_task_patch",
  "20261007180000_amux_v4_prless_review_evidence",
  // AMUX Decision Maker policy version 1, S1b: the append-only switch events.
  "20261008030000_amux_decision_maker_switch",
  // S1c: the switch guard's READ COMMITTED check, and the request ledger,
  // whose own deferred check uses this migration's SQLSTATE (AX001).
  "20261008090000_amux_decision_maker_switch_serialization",
  "20261008090100_amux_decision_maker_request_ledger",
  // S1d: the body store, its retention events and the digest-key registry.
  // It adds no commit deadline of its own; the closing trigger it adds to the
  // request event table fires on closing events, which have none.
  "20261008120000_amux_decision_maker_body_store",
  // S1e: the stale close counted in hours, and a person's judgment and the
  // delivery records. Neither adds a commit deadline: a judgment's closing
  // event and a delivery event are not among the kinds the ledger's deferred
  // check covers.
  "20261008130000_amux_decision_maker_stale_close_hours",
  "20261008130100_amux_decision_maker_judgment_delivery",
  // AMUX intake v13: owner-only terminal accounting for a claimed analysis.
  "20261008130000_amux_v4_claim_owner_resolution",
  // AMUX intake v16: owner-managed analysis ceiling; no deadline guard changes.
  "20261011070000_amux_v4_owner_monthly_budget",
  // Orchestration policy v31, R1: the worker registry and the three system
  // tables. A registry change runs in an ordinary mutation boundary, whose
  // fence is the existing commit deadline; no deadline guard changes.
  "20261012100000_amux_worker_registry",
  // Orchestration policy v35, R2a: worker capabilities; an ordinary mutation
  // boundary, no deadline guard changes.
  "20261013100000_amux_worker_capability",
  // Orchestration policy v36: additive v22 recovery metadata. It continues to
  // use the existing mutation boundary and changes no commit-deadline guard.
  "20261013200000_amux_v22_task_recovery",
  // Orchestration policy v37: permanent physical-worker safe-stop fences. It
  // changes no commit-deadline marker, trigger, guard or classifier.
  "20261013210000_amux_v22_legacy_safe_stop",
  // Orchestration policy v39: additive read-only retry risk and capability
  // state; it changes no commit-deadline marker, trigger or classifier.
  "20261013220000_amux_v22_read_only_retry_risk",
  // Orchestration policy v39: capability guards for launch, approval,
  // assignment and attempt; it changes no commit-deadline mechanism.
  "20261013230000_amux_v22_read_only_retry_db_guards",
  // Orchestration policy v39: launch-proof guard repair only; it changes no
  // commit-deadline marker, trigger, guard or classifier.
  "20261013240000_amux_v22_read_only_launch_proof_guard_repair",
  // Orchestration policy v40: native API capability branches in the existing
  // recovery guards; it changes no commit-deadline mechanism.
  "20261013250000_amux_v22_read_only_api_capability_guards",
  // Orchestration policy v40: exact CLI/API runtime capability and launch
  // scope constraints; it changes no commit-deadline mechanism.
  "20261013260000_amux_v22_read_only_api_scope_guards",
  // Orchestration policy v40: honest native API usage provenance constraints;
  // it changes no commit-deadline marker, trigger, guard or classifier.
  "20261013270000_amux_native_api_usage_provenance",
  // Orchestration policy v40: native API usage is narrowed to the approved
  // FIRST Task and budget; it changes no commit-deadline mechanism.
  "20261013280000_amux_native_api_first_task_scope",
  // Orchestration policy v41: the approved FIRST Task has a database-owned
  // two-attempt ceiling; it changes no commit-deadline mechanism.
  "20261013290000_amux_v22_first_task_attempt_limit",
  // Orchestration policy v42: content-free API model-access evidence and its
  // recovery bindings; it changes no commit-deadline mechanism.
  "20261013300000_amux_v22_api_model_access_evidence",
  // Orchestration policy v42 repairs of the 300 evidence and assignment
  // guards (cast, same-transaction audit read, CLI pass-through) and the
  // launch-proof deadline guard; none changes a commit-deadline mechanism.
  "20261013310000_amux_v22_api_model_access_insert_guard_repair",
  "20261013320000_amux_v22_api_model_access_audit_xid_repair",
  "20261013330000_amux_v22_api_launch_proof_deadline",
  "20261013340000_amux_v22_api_assignment_cli_passthrough_repair",
  // docs/policy/amux-card-display-key.md S2: readable card numbers. Two
  // columns, a counter table and immutability guards; it changes no
  // commit-deadline mechanism.
  "20261014100000_amux_card_display_key",
  // Orchestration policy v44: the FIRST Task prior attempt ID correction of
  // the 290 attempt guard and four recovery CHECKs; it changes no
  // commit-deadline mechanism.
  "20261014120000_amux_v22_prior_attempt_id_guard_correction",
  "20261014120100_amux_v22_prior_attempt_id_check_correction",
  // Orchestration policy v46: a legacy safe stop binds the profile's live
  // runtime; it changes no commit-deadline mechanism.
  "20261014140000_amux_v22_legacy_safe_stop_live_runtime",
  // Orchestration policy v33: the audit-bound no_commit halt clear. It adds
  // no commit deadline and continues to use the existing mutation fence.
  "20261012170000_amux_verified_no_commit_halt_auto_clear",
  // amux-intake v19: the owner operating scope setting. It is an append-only
  // owner setting guarded by its own audit trigger and adds no commit deadline.
  "20261016030000_amux_intake_operating_scope",
  // amux-intake v19: encrypted session submission provenance and its audit
  // guards; it adds no commit-deadline marker, trigger or classifier.
  "20261016040000_amux_v19_session_submission",
  // amux-intake v19: replace only the budget setting and window audit guards'
  // xid comparison. Neither repair adds a commit-deadline mechanism.
  "20261016050000_amux_budget_setting_xid_epoch",
  "20261016050100_amux_budget_window_xid_epoch",
  // amux-intake v20: durable final-Guard refusal evidence and operator wait
  // metadata; it adds no commit-deadline marker, trigger or classifier.
  "20261016060000_amux_v20_registration_refusal",
  // amux-intake v19.5: completion receipt, scoped system audit evidence,
  // closed whole-plan refusals and inert backlog registration. These add no
  // commit-deadline marker, trigger or classifier.
  "20261016070000_amux_v19_system_registration_receipt",
  "20261016070100_amux_v19_unit_system_audit",
  "20261016070200_amux_v19_portfolio_assessment_system_audit",
  "20261016070300_amux_v19_portfolio_score_system_audit",
  "20261016070400_amux_v19_plan_refusal_codes",
  "20261016070500_amux_v19_system_registration_refusal",
  // v20 Task snapshots bind proposed/final grades; the following repair lets
  // the deferred v4 consistency check accept the same scoped system audit.
  // Neither changes the commit-deadline mechanism.
  "20261016070600_amux_v20_work_item_grade_snapshot",
  "20261016070700_amux_v19_registration_consistency_system_audit",
  // Orchestration v52: audited execution-grade revision only, with no
  // commit-deadline marker, trigger, guard or classifier change.
  "20261016090000_amux_v52_grade_escalation_guard",
  // Orchestration v52: the immutable review receipt table and constraints use
  // the existing mutation boundary without changing commit-deadline behavior.
  "20261016130000_amux_v52_review_record",
  // Intake v19 direct-read checkout evidence is append-only and audit-bound;
  // it adds no commit-deadline marker, trigger or classifier change.
  "20261017000000_amux_v19_tracked_checkout_evidence",
  // The v19 encrypted read manifest is another independent, audit-bound
  // content table; it does not touch the commit-deadline mechanism.
  "20261017010000_amux_v19_tracked_checkout_read_manifest",
  // The v19 retention transition changes only the read-manifest body and
  // external key retirement purpose, without touching commit deadlines.
  "20261017020000_amux_v19_read_manifest_retention",
  // The next migration closes an insert-only purged-shape loophole on that
  // same manifest table; it does not alter commit-deadline evidence.
  "20261017020100_amux_v19_read_manifest_active_insert_guard",
  // A durable key intent and its audited orphan-key retirement are independent
  // of the AMUX commit-deadline marker and trigger.
  "20261017021000_amux_v19_read_manifest_key_intent",
  // Intake v19 session analysis queue reservation is append-only and bound to
  // the submission transaction; it adds no commit-deadline mechanism.
  "20261017010000_amux_v19_session_analysis_reservation",
  // v19 session CLI claims share the monthly ledger but add no deadline
  // classifier, marker, function or trigger to the commit-deadline protocol.
  "20261017070000_amux_v19_session_budget_claim",
  // AMUX Decision Maker S2-2a3: section 5's cleanup_unknown report. It adds
  // no commit deadline: the report holds no deadline, and the ledger's
  // deferred check is unchanged and does not cover the new kind.
  "20261017160000_amux_decision_maker_cleanup_unknown",
  // AMUX Decision Maker S2-2a4: a result's switch sequence, where section 8's
  // validation count places it against a release. It adds no commit
  // deadline: the event guard's deadline lines and the ledger's deferred
  // check are unchanged.
  "20261017200000_amux_decision_maker_validation_count_boundary",
  // Intake v19 pins checkout evidence to the submission audit without
  // changing the commit-deadline marker, classifier or deferred trigger.
  "20261018000000_amux_v19_reference_pin_guard",
  // Intake v21 Max shadow budget mode and v19 session analysis results add
  // columns, tables and guards; neither touches the commit-deadline marker,
  // classifier or deferred trigger.
  "20261018080000_amux_v19_max_shadow_budget",
  "20261018110000_amux_v19_session_analysis_result",
  // AMUX Decision Maker S2-2b4: a direct answer's close and a delivery that
  // sent nothing. It adds no commit deadline: neither kind holds one, the
  // event guard's deadline lines are unchanged, and the ledger's deferred
  // check does not cover either.
  "20261018120000_amux_decision_maker_delivery_gaps",
  // Intake v19 subscription channels widen provider CHECKs and replace the
  // v21 claim mode guard body; no commit-deadline marker, classifier or
  // deferred trigger changes.
  "20261020090000_amux_v19_subscription_channels",
  // Intake v19 subscription unknown closures return their headroom: a claim
  // CHECK widening and the v21 claim mode guard body; no commit-deadline
  // marker, classifier or deferred trigger changes.
  "20261020120000_amux_v19_shadow_unknown_headroom",
  // Orchestration policy v31, operator decision 2026-10-20: the worker
  // registry guard's body without the trial-period activation rule. A
  // registry change keeps its ordinary mutation boundary; no deadline guard
  // changes.
  "20261020200000_amux_worker_registry_direct_activation",
  // Intake v19 per-idea model choice, owner decision 2026-10-23: a read-only
  // model predicate and the submission and reservation guard bodies; no
  // commit-deadline marker, classifier or deferred trigger changes.
  "20261023090000_amux_v19_session_model_choice",
  // Intake v19 per-page read manifests, owner decision 2026-10-24: the manifest
  // and key-intent unique indexes become plain indexes and the key-intent guard
  // body pairs an intent with its own manifest; no commit-deadline marker,
  // classifier or deferred trigger changes.
  "20261024010000_amux_v19_read_manifest_per_page",
  // v22 on every provider class, owner decision 2026-10-26: the capability
  // guard body and three CHECK constraints admit the Codex, Copilot and Cursor
  // CLIs; no commit-deadline marker, classifier or deferred trigger changes.
  "20261026100000_amux_v22_all_providers",
  // Version 52, owner decision 2026-10-27: the capability guard body drops
  // the implementation ceiling on v22 implement; no commit-deadline marker,
  // classifier or deferred trigger changes.
  "20261027100000_amux_v22_routine_implement",
  // Worker CLI chosen at registration and the CLI model catalog, owner
  // decision 2026-10-27: five worker name CHECKs and two new tables with an
  // append-only guard; no commit-deadline marker, classifier or deferred
  // trigger changes.
  "20261027120000_amux_cli_models_and_worker_cli",
  // v22 worker owner questions, operator decision 2026-10-30: one new table
  // with a lifecycle guard; no commit-deadline marker, classifier or deferred
  // trigger changes.
  "20261030120000_amux_v22_owner_question",
  "20261031090000_amux_v22_test_verify_roles",
  "20261031090050_amux_v22_test_consent_receipt_guard",
  "20261031090100_amux_v22_test_recovery_workspace",
  "20261031090200_amux_v22_test_prless_approval",
  // The AMUX idea lane: one additive attempts table, written outside the AMUX
  // DB boundaries, so no commit-deadline trigger is involved.
  "20261102120000_amux_idea_lane_attempt",
  // How the lane PR stands (merged, closed, last read): three nullable columns and a CHECK.
  "20261104120000_amux_idea_lane_merged_at",
  // A readable title for an idea: one additive column, no commit-deadline trigger.
  "20261104130000_amux_idea_title",
  // A lane run that did one part of a larger idea: one defaulted column and a CHECK.
  "20261104150000_amux_idea_lane_continues",
  // A subscription claim names no price row (owner decision 2026-11-04).
  "20261104150000_amux_v19_subscription_claim_no_price",
  "20261105100000_amux_idea_session_plan_refusal",
  // Closing a stalled idea's cards (owner decision 2026-11-05): one new table
  // with a lifecycle guard; no commit-deadline marker, classifier or deferred
  // trigger changes.
  "20261106100000_amux_idea_card_close_question",
  // Owner decision 2026-11-06: the CLI usage failure kind; no commit-deadline
  // marker, classifier or deferred trigger changes.
  "20261106200000_amux_cli_usage_failure_kind",
  // Owner decision 2026-11-07: investigate conclusions, a result review table
  // and the dm answer source; no commit-deadline marker, classifier or
  // deferred trigger changes.
  "20261107140000_amux_v22_result_conclusion_dm_review",
  // Owner decision 2026-11-07: the recovery evidence guard body admits a
  // journal-proven terminal; no commit-deadline marker, classifier or
  // deferred trigger changes.
  "20261107130000_amux_v22_recovery_journal_evidence",
  // Owner decision 2026-11-08: the review proposal check admits an owner
  // retry from review; no commit-deadline marker, classifier or deferred
  // trigger changes.
  "20261108090000_amux_review_prless_retry",
  // Owner decision 2026-11-08: one-click recovery pre-approval ledgers and the
  // approval guard body; deferred guards on its own new tables only, no
  // commit-deadline marker or classifier changes.
  "20261108130000_amux_v22_recovery_preapproval",
  // Owner decision 2026-11-10: the append-only attempt usage acceptance and
  // its deferred guard on its own new table; no commit-deadline marker or
  // classifier changes.
  "20261110100000_amux_v22_attempt_usage_acceptance",
  // Owner decision 2026-11-10: the antigravity worker class widens five CHECK
  // constraints; no commit-deadline marker, classifier or deferred trigger
  // changes.
  "20261110200000_amux_antigravity_worker_class",
  // The review no-change completion migration does not touch the commit-deadline
  // marker, classifier or deferred trigger.
  "20261111120000_amux_review_no_change_completion",
  // Owner decision 2026-11-13: the owner queue settlement adds one table with
  // CHECK constraints only; no commit-deadline marker, classifier or deferred
  // trigger changes.
  "20261113200000_amux_dm_owner_settlement",
  // The portfolio score active-window CHECK and refresh guard act on the score
  // table only; no commit-deadline marker, classifier or deferred trigger
  // changes.
  "20261114100000_amux_portfolio_score_active_window_check",
  "20261114100100_amux_portfolio_score_refresh_guard",
  // The no-change guard's unpublished-patch refusal replaces one function body;
  // no commit-deadline marker, classifier or deferred trigger changes.
  "20261114120000_amux_review_no_change_unpublished_patch",
  // The v52 review findings summary does not touch the commit-deadline marker,
  // classifier or deferred trigger.
  "20261114140000_amux_v52_review_findings_summary",
  // Owner request 2026-11-14: the process analysis report table, CHECK
  // constraints only; no commit-deadline marker, classifier or deferred
  // trigger changes.
  "20261114160000_amux_process_audit_report",
  // Owner decision 2026-11-15: the card wait reason and worker health signal
  // tables (CHECK constraints only), and the attempt-number bounds of the
  // review proposal, v22 attempt and recovery guards and the recovery
  // approval CHECK; no commit-deadline marker, classifier or deferred
  // trigger changes.
  "20261116011300_amux_wait_reasons_worker_health",
  "20261116011400_amux_review_retry_no_fixed_count",
  "20261116011500_amux_v22_attempt_number_bound",
  "20261116011600_amux_v22_recovery_attempt_bound",
  "20261116011700_amux_v22_recovery_approval_attempt_bound",
  // Owner direction 2026-11-18: the review proposal guard drops its bound of
  // thirty attempts; no commit-deadline marker, classifier or deferred trigger
  // changes.
  "20261118100000_amux_review_retry_no_attempt_bound",
  // Owner decision 2026-11-18 (docs/policy/amux-v22-result-transfer.md): the
  // v22 result and patch CHECKs keep only a lower bound, and three transfer
  // tables with their own no-update and immutability triggers are added; no
  // commit-deadline marker, classifier or deferred trigger changes.
  "20261118120000_amux_v22_result_transfer",
  // Owner decision 2026-11-15: the Decision Maker body store's caps grow, a CHECK
  // and one number of the body guard; no commit-deadline marker, classifier or
  // deferred trigger changes.
  "20261115140000_amux_dm_card_text_cap",
  // Owner decision 2026-11-15: the sealed review findings table with its own
  // row trigger, and one more content-key purpose; no commit-deadline marker,
  // classifier or deferred trigger changes.
  "20261116010000_amux_v52_review_findings_body",
  // Owner decision 2026-11-15: a lower grade's contract change is judged at
  // frontier in place; one guard body (the task approval binding) accepts that
  // escalation into review or blocked. No commit-deadline marker, classifier or
  // deferred trigger changes.
  "20261116010100_amux_v52_in_place_grade_escalation",
  // Owner direction 2026-11-15: one session analysis answer may be up to
  // 4 MiB; one CHECK on the result table, no commit-deadline marker,
  // classifier or deferred trigger changes.
  "20261116010400_amux_session_result_answer_size",
  // Owner direction 2026-11-15: the rolling score baseline relaxes one CHECK
  // and replaces the score guard body on the score table only; no
  // commit-deadline marker, classifier or deferred trigger changes.
  "20261116010500_amux_portfolio_score_rolling_baseline_check",
  "20261116010600_amux_portfolio_score_rolling_baseline_guard",
  // Owner direction 2026-11-15: the idea title CHECK loses its 80-character
  // cap; one CHECK on the submission table, no commit-deadline marker,
  // classifier or deferred trigger changes.
  "20261116010700_amux_idea_title_no_length_cap",
  // Owner direction 2026-11-15: a new idea's analysis has a 36,500-day
  // deadline; one CHECK on the submission table and two guard bodies that
  // compare the stored deadline instead of submittedAt + 7 days. No
  // commit-deadline marker, classifier or deferred trigger changes.
  "20261116010800_amux_idea_analysis_open_deadline",
  "20261116010900_amux_v19_session_result_open_deadline",
  "20261116011000_amux_v19_read_manifest_intent_open_deadline",
  // Owner decision 2026-11-15: a v22 report up to the transport backstop and an
  // answer up to its one cap; one CHECK each on the result and question
  // tables, no commit-deadline marker, classifier or deferred trigger changes.
  "20261116011100_amux_v22_task_result_report_size",
  "20261116011200_amux_v22_owner_answer_size",
  // Owner decision 2026-11-16: card execution report, detail and scope bounds
  // go to 1 MiB, and the legacy review findings summary loses its 2,000
  // character bound; CHECK-only changes, no commit-deadline marker,
  // classifier or deferred trigger changes.
  "20261116130000_amux_card_exec_report_sizes",
  "20261116130100_amux_v52_review_findings_summary_unbounded",
  // Owner decision 2026-11-16: a card's attempt number has no bound of ours;
  // two guard bodies and one CHECK, no commit-deadline marker, classifier or
  // deferred trigger changes.
  "20261116130200_amux_v22_attempt_number_unbounded",
  "20261116130300_amux_v22_recovery_attempt_unbounded",
  "20261116130400_amux_v22_recovery_approval_attempt_unbounded",
  // Owner direction 2026-11-16: the Decision Maker request ledger's windows and
  // a late result read back by its digest (two guard bodies), and a system
  // release of an instance latch (two CHECKs and the switch guard body); no
  // commit-deadline marker, classifier or deferred trigger changes.
  "20261116140000_amux_dm_request_windows",
  "20261116140100_amux_dm_latch_release",
  // Operator, 2026-11-16: idea analysis has no artificial stops. Three CHECKs
  // (session claim, session result, retention hold) and the bodies of the
  // session claim, claim mode, shadow window, session result and two draft
  // unit guards: the system closes an unknown subscription claim at zero,
  // takes its late result and claims a failed analysis again; an undecided
  // draft keeps the open clock. No commit-deadline marker, classifier or
  // deferred trigger changes.
  "20261116120000_amux_session_claim_record_only_checks",
  "20261116120100_amux_v19_session_claim_mode_record_only",
  "20261116120200_amux_v19_session_claim_system_close",
  "20261116120300_amux_v19_shadow_usage_late_result",
  "20261116120400_amux_v19_session_result_late_guard",
  "20261116120500_amux_draft_first_open_expiry",
  "20261116120600_amux_draft_unit_open_expiry",
  // The retention hold insert guard's 90-day bound goes with its CHECK's; one
  // guard body, no commit-deadline marker, classifier or deferred trigger change.
  "20261116120700_amux_v4_retention_hold_long_guard",
  // Owner decision 2026-11-21: an audited portfolio node content revision;
  // one parent guard body, no commit-deadline marker or trigger changes.
  "20261121130000_amux_portfolio_node_content_revision",
  // Owner decision 2026-11-22: the owner's audited node move; the same one
  // parent guard body, no commit-deadline marker or trigger changes.
  "20261122150000_amux_portfolio_node_move",
  // Owner decision 2026-11-23: a review pull request's settlement may be
  // complete; one state CHECK on AmuxDmOwnerSettlement, no commit-deadline
  // marker, classifier or trigger changes.
  "20261123210000_amux_dm_settlement_t2_complete",
  // Owner request 2026-11-28: the kimi, qwen and zai worker classes widen the same five
  // CHECK constraints as the antigravity one; no commit-deadline marker,
  // classifier or deferred trigger changes.
  "20261128120000_amux_kimi_qwen_zai_worker_classes",
  // Owner decision 2026-12-01: Kimi's usage source in the usage ledger's shape
  // CHECK; no commit-deadline marker, classifier or trigger changes.
  "20261201130000_amux_kimi_claude_result",
]);

test("the migration is additive, later than every other AMUX migration but the ones named after it, and holds one table, one function and one trigger", () => {
  const directory = AMUX_COMMIT_DEADLINE_MIGRATION.split("/")[2];
  // Ordered after the AMUX migrations whose tables its trigger guards. It was
  // written as "later than every other migration", which held only until the
  // next migration of any feature landed after it.
  const others = readdirSync(join(root, "prisma", "migrations"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== directory && /amux/i.test(entry.name))
    .map((entry) => entry.name);
  assert.ok(others.length > 0);
  for (const name of others) {
    if (MIGRATIONS_AFTER_COMMIT_DEADLINE.has(name)) {
      assert.ok(name > directory, `${name} was written after ${directory}`);
      continue;
    }
    assert.ok(name < directory, `${name} sorts after ${directory}`);
  }

  const statements = migration
    .split("\n")
    .filter((line) => !line.startsWith("--"))
    .join("\n");
  assert.match(
    statements,
    /CREATE TABLE "AmuxCommitDeadline" \(\n {4}"txid" BIGINT NOT NULL,\n {4}"deadline" TIMESTAMPTZ\(3\) NOT NULL,\n {4}"operation" TEXT NOT NULL,\n\n {4}CONSTRAINT "AmuxCommitDeadline_pkey" PRIMARY KEY \("txid"\)\n\);/,
  );
  assert.doesNotMatch(statements, /\bDROP\b|\bALTER\b|\bTRUNCATE\b|\bUPDATE\b|\bVALIDATE\b/i);
  // The only DELETE is the trigger removing its own row.
  assert.equal((statements.match(/\bDELETE\b/g) ?? []).length, 1);
  assert.match(statements, /'DELETE FROM %I\.%I WHERE "txid" = \$1',\s*TG_TABLE_SCHEMA,\s*TG_TABLE_NAME\s*\) USING NEW\."txid";/);
  assert.equal((statements.match(/\bCREATE\b/g) ?? []).length, 3);
  assert.match(statements, /^BEGIN;$/m);
  assert.match(statements, /^COMMIT;$/m);
});

test("the trigger is deferred to COMMIT and raises AX001 at or after the stored deadline", () => {
  assert.equal(AMUX_COMMIT_DEADLINE_TABLE, "AmuxCommitDeadline");
  assert.equal(AMUX_COMMIT_DEADLINE_TRIGGER, "amux_commit_deadline_check");
  assert.equal(AMUX_LATE_COMMIT_SQLSTATE, "AX001");
  assert.equal(AMUX_LATE_COMMIT_MESSAGE, "AMUX_LATE_COMMIT");
  assert.match(
    migration,
    /CREATE CONSTRAINT TRIGGER "amux_commit_deadline_check"\n {4}AFTER INSERT ON "AmuxCommitDeadline"\n {4}DEFERRABLE INITIALLY DEFERRED\n {4}FOR EACH ROW EXECUTE FUNCTION "amux_commit_deadline_check"\(\);/,
  );
  const body = between(migration, 'CREATE OR REPLACE FUNCTION "amux_commit_deadline_check"()', "$$;");
  assert.match(body, /SET search_path = pg_catalog, pg_temp/);
  assert.match(
    body,
    /IF pg_catalog\.clock_timestamp\(\) >= NEW\."deadline" THEN\n\s*RAISE EXCEPTION 'AMUX_LATE_COMMIT' USING ERRCODE = 'AX001';\n\s*END IF;/,
  );
  assert.match(body, /RETURN NULL;/);
});

test("the Prisma model matches the migrated table, so migrate diff stays clean", () => {
  const schema = read("prisma/schema.prisma");
  const model = between(schema, "model AmuxCommitDeadline {", "\n}");
  const fields = model
    .split("\n")
    .slice(1)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("///"))
    .map((line) => line.split(/\s+/).join(" "));
  assert.deepEqual(fields, [
    "txid BigInt @id",
    "deadline DateTime @db.Timestamptz(3)",
    "operation String",
  ]);
});

test("both fences insert the marker, check the trigger, and compare the clock with the stored deadline", () => {
  const code = withoutComments(boundary);
  const mutation = between(code, '} else {\n', "requireAmuxCommitFence(fence, boundary.operation);");
  const route = between(code, "export async function fenceAmuxRouteDeadline(", "requireAmuxCommitFence(fence, operation);");
  for (const [name, fence] of [
    ["withAmuxDbBoundary mutation fence", mutation],
    ["fenceAmuxRouteDeadline", route],
  ]) {
    assert.match(fence, /date_trunc\(\s*'milliseconds',/, name);
    assert.match(fence, /-\s+\$\{AMUX_DB_COMMIT_RESERVE_MS\} \* INTERVAL '1 millisecond'/, name);
    assert.match(fence, /INSERT INTO "AmuxCommitDeadline" \("txid", "deadline", "operation"\)/, name);
    assert.match(fence, /SELECT txid_current\(\), "deadline", \$\{/, name);
    assert.match(fence, /RETURNING "deadline"/, name);
    assert.match(fence, /JOIN pg_catalog\.pg_class c ON c\.oid = t\.tgrelid/, name);
    assert.match(fence, /c\.oid = to_regclass\('"AmuxCommitDeadline"'\)/, name);
    assert.match(fence, /t\.tgname = \$\{AMUX_COMMIT_DEADLINE_TRIGGER\}/, name);
    assert.match(fence, /t\.tgdeferrable\s+AND t\.tginitdeferred/, name);
    assert.match(fence, /clock_timestamp\(\) < marker\."deadline" AS "withinDeadline"/, name);
    assert.match(fence, /commit_check\."installed" AS "commitCheckInstalled"/, name);
  }
  // The mutation fence's D is the earliest of all three deadlines it compared before.
  assert.match(
    mutation,
    /LEAST\(\s*current_setting\('tomverse\.amux_deadline'\)::timestamptz,\s*\$\{routeDeadlineIso\}::timestamptz,\s*\$\{leaseDeadlineIso\}::timestamptz\s*\) - \$\{AMUX_DB_COMMIT_RESERVE_MS\}/,
  );
  // A read transaction keeps its plain fence and writes nothing.
  const read = between(code, 'if (boundary.isolation === "read") {\n', "} else {\n");
  assert.doesNotMatch(read, /AmuxCommitDeadline|INSERT|txid_current/);
  assert.match(read, /AS "withinDeadline"/);

  // A missing trigger is checked before the clock and refuses.
  const verdict = between(code, "const requireAmuxCommitFence = (", "export type AmuxDbBoundaryPhase");
  assert.ok(verdict.indexOf("commitCheckInstalled !== true") < verdict.indexOf("withinDeadline !== true"));
  assert.match(verdict, /"AMUX_DB_COMMIT_CHECK_MISSING"/);
  assert.match(verdict, /console\.warn\(/);
});

test("the committing phase starts only after the fence, and AX001 is read before it in both classifiers", () => {
  const code = withoutComments(boundary);
  const body = between(code, "export async function withAmuxDbBoundary<T>(", "\n}\n");
  // `starting` until Prisma runs the callback, then `running` as the
  // callback's first statement, then `committing` after the fence.
  assert.match(body, /let phase: AmuxDbBoundaryPhase = "starting";\s*const transaction = prisma\.\$transaction\(\s*async \(rawTx\) => \{\s*phase = "running";/);
  assert.match(body, /requireAmuxCommitFence\(fence, boundary\.operation\);\s*\}\s*phase = "committing";\s*return result;\s*\}/);
  assert.match(
    body,
    /return transaction\.catch\(\(error: unknown\): never => \{\s*const failure = amuxDbBoundaryFailure\(\s*boundary,\s*phase,\s*error,\s*amuxRouteWriteState\(routeDeadline\),?\s*\);/,
  );
  // A mutation marks its route when its callback begins -- after `running`
  // and before its first statement -- so a later failure of the route cannot
  // be answered as "nothing was written". A mutation that never got its
  // connection ran nothing and does not mark it.
  const marker = body.indexOf("routeDeadline.mutationStarted = true;");
  assert.ok(marker > body.indexOf('phase = "running";'));
  assert.ok(marker < body.indexOf("rawTx.$queryRaw"));
  assert.equal(body.indexOf("routeDeadline.mutationStarted = true;", marker + 1), -1);
  // The connection wait is the route-capped one.
  assert.match(body, /maxWait: connectionWaitMs,/);

  const failure = between(code, "export const amuxDbBoundaryFailure = (", "\n};\n");
  assert.ok(failure.indexOf("isAmuxLateCommitError(error)") > 0);
  assert.ok(failure.indexOf("isAmuxLateCommitError(error)") < failure.indexOf('phase === "committing"'));
  assert.match(failure, /isAmuxLateCommitError\(error\)\) \{\s*return new AmuxDbBoundaryError\(\s*"AMUX_DB_DEADLINE_EXCEEDED"/);
  assert.match(failure, /phase === "committing" && boundary\.isolation === "mutation"\) \{\s*return new AmuxDbBoundaryError\(\s*"AMUX_DB_OUTCOME_UNKNOWN"/);
  // The busy answers are decided after both, only in a route that started
  // nothing that can write: a start refusal only while `starting`, the read
  // rule only for a read.
  assert.ok(failure.indexOf('"AMUX_DB_OUTCOME_UNKNOWN"') < failure.indexOf('"AMUX_DB_NOT_STARTED"'));
  assert.ok(failure.indexOf('"AMUX_DB_NOT_STARTED"') < failure.indexOf('"AMUX_DB_READ_BUSY"'));
  assert.match(
    failure,
    /routeWrites !== "no_mutation_started" \|\|\s*error instanceof AmuxDbBoundaryError\s*\) \{\s*return error;\s*\}/,
  );
  assert.match(
    failure,
    /phase === "starting" && amuxTransactionNotStartedCode\(error\) !== null\) \{\s*return new AmuxDbBoundaryError\("AMUX_DB_NOT_STARTED"/,
  );
  assert.match(
    failure,
    /boundary\.isolation === "read" &&\s*amuxTransientDatabaseCode\(error\) !== null\s*\) \{\s*return new AmuxDbBoundaryError\("AMUX_DB_READ_BUSY"/,
  );

  const core = withoutComments(read("lib/amux/autoPromotionCore.ts"));
  const auto = between(core, "export const autoTransactionFailure = (", "\n};\n");
  assert.ok(auto.indexOf("isAmuxLateCommitError(error)") > 0);
  assert.ok(auto.indexOf("isAmuxLateCommitError(error)") < auto.indexOf('phase === "committing"'));

  // The internal route answers the boundary's unknown outcome as it answers P2028.
  const route = withoutComments(read("lib/amux/internalRoute.ts"));
  assert.match(
    route,
    /databaseCode === "P2028" \|\|\s*\(error instanceof AmuxDbBoundaryError &&\s*error\.code === "AMUX_DB_OUTCOME_UNKNOWN"\)\s*\) \{\s*const incident = reportAmuxOperationalIncident/,
  );
});

// Every shape AX001 can arrive in. The first is what the Prisma 7 transaction
// manager rethrows at COMMIT, built with the adapter's own class.
const adapterCause = {
  originalCode: "AX001",
  originalMessage: "AMUX_LATE_COMMIT",
  kind: "postgres",
  code: "AX001",
  severity: "ERROR",
  message: "AMUX_LATE_COMMIT",
};
const lateCommitShapes = [
  new DriverAdapterError(adapterCause),
  {
    name: "PrismaClientKnownRequestError",
    code: "P2010",
    message: "Raw query failed. Code: `AX001`. Message: `AMUX_LATE_COMMIT`",
    meta: { driverAdapterError: new DriverAdapterError(adapterCause) },
  },
  { name: "PrismaClientKnownRequestError", code: "P2010", meta: { code: "AX001", message: "AMUX_LATE_COMMIT" } },
  Object.assign(new Error("AMUX_LATE_COMMIT"), { code: "AX001", severity: "ERROR" }),
];

test("AX001 is recognised wherever Prisma or the adapter put it, and only by its code", () => {
  for (const error of lateCommitShapes) assert.equal(isAmuxLateCommitError(error), true);

  const cyclic = { code: "P2010", meta: {} };
  cyclic.meta.driverAdapterError = cyclic;
  for (const error of [
    null,
    undefined,
    "AX001",
    new Error("AMUX_LATE_COMMIT"),
    { message: "AMUX_LATE_COMMIT", meta: { message: "AMUX_LATE_COMMIT" } },
    new DriverAdapterError({ ...adapterCause, code: "57014", originalCode: "57014" }),
    { code: "P2028", message: "Transaction already closed" },
    cyclic,
  ]) {
    assert.equal(isAmuxLateCommitError(error), false, String(error?.message ?? error));
  }
});

test("the auto-promotion classifier reads AX001 before the committing shortcut", () => {
  for (const error of lateCommitShapes) {
    for (const phase of ["starting", "running", "committing"]) {
      assert.equal(autoTransactionFailure(phase, error), "deadline_exceeded", phase);
    }
  }
  const cancelled = new DriverAdapterError({ ...adapterCause, code: "57014", originalCode: "57014" });
  assert.equal(autoTransactionFailure("committing", cancelled), "outcome_unknown");
  assert.equal(autoTransactionFailure("committing", new Error("Connection terminated unexpectedly")), "outcome_unknown");
});

test("no AMUX code, nor code that attaches to an AMUX transaction, runs SET CONSTRAINTS", () => {
  const scanned = [
    ...filesUnder("lib/amux"),
    ...filesUnder("app/api/internal/amux"),
    ...filesUnder("app/api/admin/amux"),
    // Adapters run inside an AMUX writer's transaction (AmuxAttachment).
    ...["lib", "app"].flatMap((directory) =>
      filesUnder(directory).filter(
        (path) =>
          !path.startsWith("lib/amux/") &&
          !path.startsWith("app/api/internal/amux/") &&
          !path.startsWith("app/api/admin/amux/") &&
          read(path).includes("@/lib/amux/dbBoundary"),
      ),
    ),
  ];
  assert.ok(scanned.includes("lib/amux/dbBoundary.ts"));
  assert.ok(scanned.includes("lib/engineeringAgentAmuxAdapter.ts"));
  assert.ok(scanned.includes("app/api/internal/amux/tasks/route.ts"));
  const offenders = scanned.filter((path) => /SET\s+CONSTRAINTS/i.test(read(path)));
  assert.deepEqual(offenders, []);
});

test("only the named AMUX receipt and admission routes open direct transactions", () => {
  const assertBefore = (source, guard, transaction = "prisma.$transaction") => {
    assert.ok(source.includes(guard), `missing guard: ${guard}`);
    assert.ok(source.includes(transaction), `missing transaction: ${transaction}`);
    assert.ok(source.indexOf(guard) < source.indexOf(transaction));
  };
  const routes = filesUnder("app/api/internal/amux");
  assert.ok(routes.length > 10);
  const direct = routes.filter((path) => /\$transaction\s*\(/.test(withoutComments(read(path))));
  // Analysis admission, v19 stop and budget receipts, and checkout evidence
  // own bounded transactions; the commit-deadline boundary still governs task execution.
  assert.deepEqual(direct, [
    "app/api/internal/amux/cli-usage/route.ts",
    "app/api/internal/amux/tasks/route.ts",
    "app/api/internal/amux/v19/analysis-budget/claim/route.ts",
    "app/api/internal/amux/v19/analysis-budget/in-flight/route.ts",
    "app/api/internal/amux/v19/analysis-budget/max-result/route.ts",
    "app/api/internal/amux/v19/analysis-budget/unknown/route.ts",
    "app/api/internal/amux/v19/analysis-price/route.ts",
    "app/api/internal/amux/v19/analysis-stop/route.ts",
    "app/api/internal/amux/v19/checkout-evidence/route.ts",
    "app/api/internal/amux/v19/max-checkout-evidence/route.ts",
    "app/api/internal/amux/v19/max-read-manifest/route.ts",
    "app/api/internal/amux/v19/read-manifest/route.ts",
    "app/api/internal/amux/v19/session-analysis-result/route.ts",
    "app/api/internal/amux/v19/session-analysis-stop/route.ts",
    "app/api/internal/amux/v22/execution/result/route.ts",
    "app/api/internal/amux/v4/analysis-claim/route.ts",
    "app/api/internal/amux/v4/analysis-result/route.ts",
  ]);
  // The v19 Max launcher routes own bounded receipt transactions too; each
  // authenticates the dedicated launcher before any transaction opens.
  for (const path of [
    "app/api/internal/amux/v19/analysis-budget/in-flight/route.ts",
    "app/api/internal/amux/v19/analysis-budget/max-result/route.ts",
    "app/api/internal/amux/v19/analysis-price/route.ts",
    "app/api/internal/amux/v19/max-checkout-evidence/route.ts",
    "app/api/internal/amux/v19/max-read-manifest/route.ts",
    "app/api/internal/amux/v19/session-analysis-result/route.ts",
  ]) {
    const source = withoutComments(read(path));
    assertBefore(source, "isAmuxV19MaxLauncherAuthorized(request");
    assert.match(source, /\{ maxWait: [35]_000, timeout: 1[025]_000 \}/, path);
  }
  // The v19 routes below have no runtime switch: each authenticates before a
  // transaction opens and keeps its own bounded transaction.
  const stopPoll = withoutComments(read(
    "app/api/internal/amux/v19/analysis-stop/route.ts"));
  assertBefore(stopPoll, "isAmuxV4AnalysisAgentAuthorized(request");
  assert.match(stopPoll, /{ maxWait: 5_000, timeout: 10_000 }/);
  const sessionStopPoll = withoutComments(read(
    "app/api/internal/amux/v19/session-analysis-stop/route.ts"));
  assertBefore(sessionStopPoll, "isAmuxV4AnalysisAgentAuthorized(request");
  assert.match(sessionStopPoll, /{ maxWait: 5_000, timeout: 10_000 }/);
  const sessionUnknown = withoutComments(read(
    "app/api/internal/amux/v19/analysis-budget/unknown/route.ts"));
  assertBefore(sessionUnknown, "isAmuxV4AnalysisAgentAuthorized(request");
  assert.match(sessionUnknown, /{ maxWait: 5_000, timeout: 15_000 }/);
  const evidenceRoute = withoutComments(read(
    "app/api/internal/amux/v19/checkout-evidence/route.ts"));
  const evidencePost = between(evidenceRoute, "export async function POST",
    "export async function GET");
  const evidenceGet = evidenceRoute.slice(evidenceRoute.indexOf(
    "export async function GET"));
  assert.ok(evidencePost.indexOf("authorized(request)") <
    evidencePost.indexOf("prisma.$transaction"));
  assertBefore(evidenceGet, "authorized(request)");
  assert.match(evidencePost, /maxWait: 3_000, timeout: 12_000/);
  assert.match(evidenceGet, /maxWait: 3_000, timeout: 10_000/);
  const manifestRoute = withoutComments(read(
    "app/api/internal/amux/v19/read-manifest/route.ts"));
  const manifestPost = between(manifestRoute, "export async function POST",
    "export async function GET");
  const manifestGet = manifestRoute.slice(manifestRoute.indexOf(
    "export async function GET"));
  assert.ok(manifestPost.indexOf("authorized(request)") <
    manifestPost.indexOf("prisma.$transaction"));
  assert.match(manifestPost, /maxWait: 3_000, timeout: 12_000/);
  assert.match(manifestGet, /maxWait: 3_000, timeout: 10_000/);
  const budgetReceipt = withoutComments(read(
    "app/api/internal/amux/v19/analysis-budget/claim/route.ts"));
  // POST is the Max launcher's claim write; GET is the receipt read-back.
  const budgetClaimPost = between(budgetReceipt, "export async function POST",
    "export async function GET");
  const budgetClaimGet = budgetReceipt.slice(budgetReceipt.indexOf(
    "export async function GET"));
  assertBefore(budgetClaimPost, "isAmuxV19MaxLauncherAuthorized(request");
  assert.match(budgetClaimPost, /{ maxWait: 5_000, timeout: 15_000 }/);
  assertBefore(budgetClaimGet, "isAmuxV4AnalysisAgentAuthorized(request");
  assert.match(budgetClaimGet, /{ maxWait: 5_000, timeout: 10_000 }/);
  // The claim route keeps its runtime write switch (it starts the spend) and
  // fails closed on it before a transaction opens; the result route and both
  // receipt reads have no switch. Both transaction bounds remain independent
  // of execution commit deadlines.
  const claim = "app/api/internal/amux/v4/analysis-claim/route.ts";
  const result = "app/api/internal/amux/v4/analysis-result/route.ts";
  for (const [path, latch] of [[claim, "CLAIM"], [result, "RESULT"]]) {
    const source = withoutComments(read(path));
    assert.doesNotMatch(source, /CODE_LATCH|_RECEIPT_READ_ENV/);
    const post = between(source, "export async function POST", "export async function GET");
    const receiptRead = source.slice(source.indexOf("export async function GET"));
    if (latch === "CLAIM") {
      assert.match(source, /const CLAIM_WRITE_ENV = "TOMVERSE_AMUX_V4_ANALYSIS_CLAIM_WRITE";/);
      const writeGate = 'process.env[CLAIM_WRITE_ENV] !== "enabled"';
      assert.ok(post.indexOf(writeGate) >= 0);
      assert.ok(post.indexOf(writeGate) < post.indexOf("prisma.$transaction"));
      assert.ok(!receiptRead.includes("process.env[CLAIM_WRITE_ENV]"));
    } else {
      assert.doesNotMatch(source, /TOMVERSE_AMUX_V4_ANALYSIS_RESULT_(WRITE|READ)/);
    }
    assert.match(source, /isAmuxV4AnalysisAgentAuthorized/);
    assert.match(source, /AMUX_V4_ANALYSIS_AGENT_SECRET_ENV/);
    assert.match(source, /maxWait: 5_000, timeout: 15_000/);
    assert.match(source, /maxWait: 5_000, timeout: 10_000/);
    assert.match(source, /callbackReturned = true/);
  }
});

test("the push harnesses install the migration's own function and trigger, idempotently", () => {
  const [functionSql, triggerSql] = amuxCommitDeadlineInstallStatements(migration);
  const beginMarker = "-- amux-commit-deadline-check:install:begin\n";
  const marked = between(migration, beginMarker, "-- amux-commit-deadline-check:install:end").slice(
    beginMarker.length,
  );
  assert.equal(`${functionSql};\n\n${triggerSql};\n`, marked);
  assert.ok(functionSql.startsWith('CREATE OR REPLACE FUNCTION "amux_commit_deadline_check"()'));
  assert.ok(triggerSql.startsWith('CREATE CONSTRAINT TRIGGER "amux_commit_deadline_check"'));

  const install = readAmuxCommitDeadlineInstallSql(root);
  assert.equal(install, amuxCommitDeadlineInstallSql(migration));
  assert.ok(install.includes(functionSql) && install.includes(triggerSql));

  // Under the lock, in this order: the function is always replaced, a
  // differing trigger is dropped, a missing one is created.
  const lock = install.indexOf("pg_advisory_xact_lock(");
  const replaceFunction = install.indexOf(functionSql);
  const dropIfDiffers = install.indexOf("  IF EXISTS (");
  const drop = install.indexOf(`EXECUTE 'DROP TRIGGER "amux_commit_deadline_check" ON "AmuxCommitDeadline"';`);
  const createIfMissing = install.indexOf("  IF NOT EXISTS (");
  const create = install.indexOf(triggerSql);
  assert.ok(lock > 0);
  assert.ok(lock < replaceFunction && replaceFunction < dropIfDiffers, "the function is replaced before any condition");
  assert.ok(dropIfDiffers < drop && drop < createIfMissing && createIfMissing < create);
  const aroundFunction =
    install.slice(lock, replaceFunction) + install.slice(replaceFunction + functionSql.length, dropIfDiffers);
  assert.doesNotMatch(aroundFunction, /\bIF\b/, "replacing the function is unconditional");
  assert.equal(install.split("IF EXISTS (").length, 2);
  assert.equal(install.split("IF NOT EXISTS (").length, 2);

  // "Differs" is every attribute the migration's statement fixes.
  const differs = install.slice(dropIfDiffers, drop);
  for (const attribute of AMUX_COMMIT_DEADLINE_THIS_TRIGGER) assert.ok(differs.includes(attribute), attribute);
  assert.match(differs, /AND NOT COALESCE\(/);
  for (const attribute of AMUX_COMMIT_DEADLINE_TRIGGER_MATCHES) assert.ok(differs.includes(attribute), attribute);
  assert.deepEqual(AMUX_COMMIT_DEADLINE_TRIGGER_MATCHES, [
    "t.tgdeferrable",
    "t.tginitdeferred",
    "t.tgenabled = 'O'",
    "t.tgtype::integer = 5",
    "t.tgconstraint <> 0",
    "t.tgqual IS NULL",
    "t.tgnargs = 0",
    "pg_catalog.array_length(t.tgattr::pg_catalog.int2[], 1) IS NULL",
    `t.tgfoid = pg_catalog.to_regprocedure('"amux_commit_deadline_check"()')`,
  ]);
  const createGuard = install.slice(createIfMissing, create);
  for (const attribute of AMUX_COMMIT_DEADLINE_THIS_TRIGGER) assert.ok(createGuard.includes(attribute), attribute);
  // Same input, same statement: nothing in it depends on when or where it runs.
  assert.equal(amuxCommitDeadlineInstallSql(migration), install);

  assert.throws(() => amuxCommitDeadlineInstallStatements("CREATE TABLE x ();"), /exactly once/);
  assert.throws(
    () => amuxCommitDeadlineInstallStatements(migration.replace("CREATE CONSTRAINT TRIGGER", "CREATE TRIGGER")),
    /exactly once/,
  );
  // A trigger the comparison above does not describe is refused, not installed.
  for (const changed of [
    migration.replace("AFTER INSERT ON", "AFTER INSERT OR UPDATE ON"),
    migration.replace("DEFERRABLE INITIALLY DEFERRED", "DEFERRABLE INITIALLY IMMEDIATE"),
    migration.replace("FOR EACH ROW EXECUTE", "FOR EACH ROW WHEN (NEW.\"txid\" > 0) EXECUTE"),
  ]) {
    assert.notEqual(changed, migration);
    assert.throws(() => amuxCommitDeadlineInstallSql(changed), /no longer has the shape this installer compares/);
  }

  // Admin E2E: installed once per process before the first reset, then proven.
  const database = withoutComments(read("tests/e2e-admin/support/database.ts"));
  assert.match(database, /from "\.\.\/\.\.\/\.\.\/scripts\/amux-commit-deadline-install\.mjs";/);
  const asserted = between(database, "const assertAdminSchemaPresent = async", "const ensureAmuxCommitDeadlineCheck");
  assert.match(asserted, /await ensureAmuxCommitDeadlineCheck\(\);\s*schemaAsserted = true;/);
  const ensure = between(database, "const ensureAmuxCommitDeadlineCheck = async", "\n};\n");
  assert.match(ensure, /\$executeRawUnsafe\(\s*readAmuxCommitDeadlineInstallSql\(process\.cwd\(\)\)\s*\)/);
  assert.match(ensure, /t\.tgdeferrable AS "deferrable", t\.tginitdeferred AS "initiallyDeferred"/);
  assert.match(ensure, /throw new Error\(/);

  // DB_INTEGRATION_SCHEMA_SOURCE=push, and only there: migrations create it.
  const runner = read("scripts/run-db-integration-tests.mjs");
  const push = between(runner, 'if (schemaSource === "push") {', "} else {");
  assert.match(push, /"db", "execute", "--stdin"/);
  assert.match(push, /input: readAmuxCommitDeadlineInstallSql\(/);
  assert.equal(runner.split('"db", "execute", "--stdin"').length, 2);
});
