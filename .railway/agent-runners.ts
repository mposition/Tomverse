// The Agent project's runner services, as data.
//
// A second Railway project exists for one reason: a reference variable only
// resolves inside its own project, so a project that holds no database service
// and no shared variables has nothing for `${{ Postgres.DATABASE_URL }}` to
// resolve to. The agent services live there and reach product state through the
// app's internal routes instead.
//
// `.railway/agents-railway.ts` turns this table into Railway IaC as a
// whole-project file, not a named partial: this project is the agents' and
// nothing else's, so an apply should delete a database service somebody adds by
// hand. That is the opposite of `.railway/railway.ts`, which owns a named
// partial inside the shared `Tomverse` project.
//
// Kept dependency-free and separate from agents-railway.ts for the same reason
// scheduled-jobs.ts is: the unit tests read it without installing the SDK.
//
// Two differences from `RailwayCronService` are the whole point of this type:
// a service may exist in one environment and not another (a probe that
// production never needs), and a service may have no cron at all (a probe an operator
// runs by hand). Expressing either in the cron table would have meant giving
// every scheduled job an optional schedule.

export type RailwayEnvironment = "production" | "staging" | "dev";

export type AgentRunnerService = {
  readonly key: string;
  readonly service: string;
  readonly startCommand: string;
  /**
   * A start command for one environment that replaces `startCommand` there.
   * Absent: `startCommand` everywhere.
   */
  readonly startCommandByEnvironment?: Partial<Record<RailwayEnvironment, string>>;
  /** `null` for a service an operator runs by hand. */
  readonly cronSchedule: string | null;
  /**
   * Variable names per environment. An environment the service is absent from
   * is left out entirely, and no resource is created for it there.
   */
  readonly environments: Partial<Record<RailwayEnvironment, readonly string[]>>;
  /**
   * A service Railway does not build: it runs this image, by digest, with
   * automatic updates off. While `digest` is null the service is not declared
   * in any environment. Absent for a service built from the repository.
   */
  readonly image?: { readonly reference: string; readonly digest: string | null };
  /**
   * A long-running service Railway restarts after a non-zero exit, up to
   * `maxRetries` times. Absent: the service is never restarted (every cron
   * here runs one cycle and stops).
   */
  readonly restart?: { readonly type: "ON_FAILURE"; readonly maxRetries: number };
  /**
   * Built from this Dockerfile, with the build context at the repository root,
   * and rebuilt only when a watched path changes. Absent: Railpack.
   */
  readonly dockerfile?: { readonly path: string; readonly watchPatterns: readonly string[] };
  /**
   * `false`: deploy on a merge without waiting for the commit's checks.
   * Absent: Railway's default.
   */
  readonly checkSuites?: false;
};

export const AGENT_RAILWAY_PROJECT = "Tomverse Agents";

export const AGENT_RAILWAY_REPOSITORY = "mposition/Tomverse";

/**
 * Where the agents run.
 *
 * Named rather than left to Railway, whose default for a new project is
 * `sfo`. The approved policy's APP 8 record states the processing region, so
 * an unnamed region is not a default -- it is a deployment somewhere the
 * record does not say. The app's own services run here too.
 */
export const AGENT_RAILWAY_REGION = "asia-southeast1-eqsg3a";

/**
 * The branch each Railway environment deploys, as in the cron table: dev takes
 * every develop merge, and staging deploys the `test` branch the promotion
 * script moves to a release candidate.
 */
export const AGENT_ENVIRONMENT_BRANCHES: Readonly<
  Record<RailwayEnvironment, string>
> = {
  production: "main",
  staging: "test",
  dev: "develop",
};

export const isAgentRailwayEnvironment = (
  value: unknown
): value is RailwayEnvironment =>
  typeof value === "string" &&
  Object.prototype.hasOwnProperty.call(AGENT_ENVIRONMENT_BRANCHES, value);

/**
 * Variables the product-research runner may have, and no others.
 *
 * `lib/productResearchObservationRunnerCore.mjs` refuses to run when the
 * process has a name outside this list, and the test holds the two equal: the
 * list is what says a product database credential cannot be here, so a name
 * added to one and not the other would make the check meaningless.
 */
const PRODUCT_RESEARCH_VARIABLES = [
  "PRODUCT_RESEARCH_AGENT_ENABLED",
  "PRODUCT_RESEARCH_INGEST_URL",
  "PRODUCT_RESEARCH_INGEST_SECRET",
  "PRODUCT_RESEARCH_GITHUB_READ_TOKEN",
  "RAILPACK_DEPLOY_APT_PACKAGES",
] as const;

/**
 * The probe has no submission URL and no submission secret.
 *
 * S0 runs it by hand to measure what the real image can do -- whether git is
 * there at all, how long a bare partial clone takes, whether the report it
 * produces is byte-identical to one from a full local clone. None of that needs
 * the ability to write a row, so the variables that would allow one are absent.
 */
const PRODUCT_RESEARCH_PROBE_VARIABLES = [
  "PRODUCT_RESEARCH_AGENT_ENABLED",
  "PRODUCT_RESEARCH_GITHUB_READ_TOKEN",
  "RAILPACK_DEPLOY_APT_PACKAGES",
] as const;

/**
 * The Scout walker's variables: its switch, where to send, and the secret to
 * send with. It holds no model key and no database credential -- the app
 * calls the model (docs/policy/product-research-agent.md §11).
 */
const PRODUCT_RESEARCH_SCOUT_VARIABLES = [
  "PRODUCT_RESEARCH_SCOUT_ENABLED",
  "PRODUCT_RESEARCH_SCOUT_INGEST_URL",
  "PRODUCT_RESEARCH_SCOUT_INGEST_SECRET",
  // Optional: `off` stops the unsandboxed retry (docs/policy/product-research-agent.md §12).
  "PRODUCT_RESEARCH_SCOUT_SANDBOX_FALLBACK",
  // Optional: dev or Test walks its own screens behind Cloudflare Access (docs/policy/product-research-agent.md §12, §13).
  "PRODUCT_RESEARCH_SCOUT_PAGE_ORIGIN",
  "PRODUCT_RESEARCH_SCOUT_ACCESS_CLIENT_ID",
  "PRODUCT_RESEARCH_SCOUT_ACCESS_CLIENT_SECRET",
] as const;

/**
 * The QA-release services' variables (docs/policy/qa-release-agent.md
 * section 3), the same lists lib/qaReleaseServiceEnvCore.ts accepts at start;
 * tests/agentRunnerIac.test.mjs holds the two equal. Nothing else -- the
 * service refuses to start with any other name, so a variable added here
 * alone would stop it rather than reach it.
 */
const QA_RELEASE_DIGEST_VARIABLES = [
  "QA_RELEASE_DIGEST_ENABLED",
  "QA_RELEASE_DIGEST_SECRET",
  "QA_RELEASE_GITHUB_READ_TOKEN",
  "QA_RELEASE_CONTROL_REVISION",
] as const;

const QA_RELEASE_MONITOR_VARIABLES = ["QA_RELEASE_MONITOR_SECRET", "QA_RELEASE_CONTROL_REVISION"] as const;

const QA_RELEASE_MERGE_LANE_VARIABLES = [
  "QA_RELEASE_MERGE_LANE_SECRET",
  "QA_RELEASE_MERGE_LANE_APP_ID",
  "QA_RELEASE_MERGE_LANE_APP_PRIVATE_KEY",
  "QA_RELEASE_MERGE_LANE_RAILWAY_TOKEN",
  "QA_RELEASE_MERGE_LANE_ENABLED",
  "QA_RELEASE_MERGE_LANE_KILL_SWITCH",
  "QA_RELEASE_CONTROL_REVISION",
] as const;

/** The release train: the lane's App and app secret, its own switches and slots. */
const QA_RELEASE_TRAIN_VARIABLES = [
  "QA_RELEASE_MERGE_LANE_SECRET",
  "QA_RELEASE_MERGE_LANE_APP_ID",
  "QA_RELEASE_MERGE_LANE_APP_PRIVATE_KEY",
  "QA_RELEASE_CONTROL_REVISION",
  "QA_RELEASE_TRAIN_ENABLED",
  "QA_RELEASE_TRAIN_SLOTS",
  "QA_RELEASE_TRAIN_MODEL_RESOLVE",
  "QA_RELEASE_TRAIN_ANTHROPIC_API_KEY",
  // Unset: the verdict round's model runs on the key above; "false" stops it.
  "QA_RELEASE_TRAIN_MODEL_VERDICT",
  "QA_RELEASE_CI_ADVICE_ENABLED",
  // "git": the deploy image has none, and the train clones and cherry-picks.
  "RAILPACK_DEPLOY_APT_PACKAGES",
] as const;

/**
 * The billing-finance-ops stage W trigger's variables
 * (docs/policy/billing-finance-ops.md §3 item 6): the run secret, the dead-man
 * signal URL and the deployment setting, and nothing else. The same list
 * lib/billingFinanceOpsServiceCore.ts accepts at start; the IaC test holds the
 * two equal.
 */
const BILLING_FINANCE_OPS_VARIABLES = [
  "BILLING_FINANCE_OPS_AGENT_ENABLED",
  "BILLING_FINANCE_OPS_RUN_SECRET",
  "BILLING_FINANCE_OPS_DEADMAN_URL",
] as const;

/**
 * The marketing generator's three variables (S3 plan, S3e3): the app's URL, its
 * submit secret and the LLM key -- the same list as
 * MARKETING_GENERATOR_WORKER_VARIABLES in lib/marketingGeneratorCycleCore.ts,
 * which a test holds this to -- and the switch of the weekly AI-exposure
 * measurement (marketing S5), declared so an apply keeps it; it is off unless
 * its value is exactly "true". The model and the monthly cap are not here: the
 * operator sets them in the Admin Console (2026-10-19).
 */
const MARKETING_GENERATOR_VARIABLES = [
  "MARKETING_APP_URL",
  "MARKETING_GENERATOR_SUBMIT_SECRET",
  "MARKETING_LLM_API_KEY",
  "MARKETING_AI_VISIBILITY_ENABLED",
] as const;

/**
 * What Railway's production Marketing Generator runs: nothing but a line saying
 * where the generator went. Production drafts on the AMUX box
 * (docs/ops/marketing-generator-box.md); this is the exact string live in
 * Railway on 2026-11-07, so a production plan shows no start-command change.
 */
export const MARKETING_GENERATOR_PRODUCTION_NOOP_START =
  `node -e "console.log('Marketing generator moved to the AMUX box; see docs/ops/marketing-generator-box.md')"`;

/**
 * The comment monitor's variables (marketing S4d): the generator's three and
 * the monitor's switch, off unless its value is `true` -- the
 * COMMENTS_MONITOR_WORKER_VARIABLES of scripts/marketing-comments-monitor-service.mjs
 * less the kill switch and what Node itself needs, which a test holds this to.
 * The kill switch is the app's: with it set the app answers both steps `off`
 * and the ledger refuses every reservation, as for the generator.
 */
const MARKETING_COMMENTS_MONITOR_VARIABLES = [
  "MARKETING_APP_URL",
  "MARKETING_GENERATOR_SUBMIT_SECRET",
  "MARKETING_LLM_API_KEY",
  "MARKETING_COMMENTS_MONITOR_ENABLED",
] as const;

/** The marketing publisher's two variables (S2 plan, S2d1). */
const MARKETING_PUBLISHER_VARIABLES = ["MARKETING_PUBLISH_SECRET", "MARKETING_PUBLISH_URL"] as const;

/**
 * The AMUX orchestrator's variables (development-agent-orchestration.md,
 * version 28): three of the four it had in production when it moved here,
 * and TOMVERSE_AMUX_CLAIM, which the claim-only mode reads (version 15). The
 * names that make it run commands -- TOMVERSE_AMUX_EXECUTE,
 * TOMVERSE_AMUX_EXECUTOR_COMMANDS_JSON and the TOMVERSE_AMUX_WSL_* names -- are
 * absent, so an apply deletes any of them set here: commands run on the
 * dedicated runner (version 23), never in this service. The fourth,
 * TOMVERSE_AMUX_WORKER_CATALOG_JSON, left the list at stage R2e (version 35,
 * section 5): the orchestrator binary never read it and the app no longer
 * does, so the next apply deletes it here too, as R2e requires.
 */
const AMUX_ORCHESTRATOR_VARIABLES = [
  "TOMVERSE_AMUX_ENABLED",
  "TOMVERSE_AMUX_SYNC_SECRET",
  "TOMVERSE_INTERNAL_URL",
  "TOMVERSE_AMUX_CLAIM",
] as const;

/**
 * The sre-ops page service's variables (docs/policy/sre-ops.md §7, §8): the
 * page service's list in scripts/ops-observer/runtime-variables-core.mjs, all
 * of it. OPS_OBSERVER_PAGE_WEBHOOK_URL is declared so an apply keeps it; only
 * the owner sets it, at S2, and a preserved name creates nothing until then.
 * The supervisor refuses to start on any other name; the IaC test holds the two
 * lists equal. RAILWAY_DOCKERFILE_PATH points the build at
 * docker/ops-observer.Dockerfile, which the operator sets.
 */
const OPS_OBSERVER_PAGE_VARIABLES = [
  "OPS_OBSERVER_SECRET",
  "OPS_OBSERVER_HEARTBEAT_URL",
  "OPS_OBSERVER_PAGE_WEBHOOK_URL",
  "OPS_OBSERVER_S3_PAGES",
  "OPS_OBSERVER_ENABLED",
  "OPS_OBSERVER_APP_URL",
  "RAILWAY_DOCKERFILE_PATH",
] as const;

/**
 * The sre-ops digest service's variables (docs/policy/sre-ops.md §7): the
 * digest list in scripts/ops-observer/runtime-variables-core.mjs, all of it --
 * the digest notice goes to the owner's Slack channel from S1b on. The IaC
 * test holds the two equal.
 */
const OPS_OBSERVER_DIGEST_VARIABLES = [
  "OPS_OBSERVER_DIGEST_SECRET",
  "OPS_OBSERVER_DIGEST_WEBHOOK_URL",
  "OPS_OBSERVER_DIGEST_HEARTBEAT_URL",
  "OPS_OBSERVER_ENABLED",
  "OPS_OBSERVER_APP_URL",
  "RAILWAY_DOCKERFILE_PATH",
] as const;

/**
 * The trust-safety observer service's variables
 * (docs/policy/trust-safety-compliance-agent.md §4): two, and the section says
 * that is all of them -- the internal route's secret and the route's URL.
 *
 * No product database credential, no GitHub token, no model key, and **not**
 * the dead-man ping URL, which stays in the main app so this service cannot
 * reach the monitor. No enable switch either: the switch is the activation row
 * (§6), and a third name would be an amendment of that section. The build
 * setting is the `dockerfile` field below rather than
 * `RAILWAY_DOCKERFILE_PATH`, for the same reason.
 *
 * The list equals `SERVICE_VARIABLES` in
 * scripts/trust-safety/runtime-variables-core.mjs -- the supervisor refuses to
 * start on any other name, and tests/trustSafetyServiceIac.test.mjs holds the
 * two lists equal.
 */
const TRUST_SAFETY_OBSERVER_VARIABLES = [
  "TRUST_SAFETY_OBSERVER_SECRET",
  "TRUST_SAFETY_OBSERVER_URL",
] as const;

/**
 * The engineering agent's two services (docs/policy/engineering-agent.md §8,
 * §12): production only, each a cron that runs one cycle and stops. They are
 * not built by Railway: they run the image .github/workflows/engineering-
 * agent-image.yml builds on main, by digest, with automatic updates off.
 *
 * `digest` is null until a person records the digest that workflow printed,
 * in a pull request they merge; while it is null the service is not declared
 * at all, so nothing is deployed and nothing is owned. Changing it is that PR
 * and an operator's apply -- never the agent (§13).
 *
 * Each environment list is the service's whole list. The runner holds no
 * GitHub write, App key or database credential; the publisher holds no model
 * key or database credential; neither holds an AMUX secret. The lists equal
 * RUNNER_VARIABLES and PUBLISHER_VARIABLES in the scripts, which
 * tests/engineeringAgentServices.test.mjs holds.
 *
 * Each schedule is longer than its service's hard deadline, so two cycles
 * never overlap.
 */
export const ENGINEERING_AGENT_IMAGE = "ghcr.io/mposition/tomverse-engineering-agent";

export const ENGINEERING_AGENT_SERVICES: readonly AgentRunnerService[] = [
  {
    key: "engineering_agent_runner",
    service: "Engineering Agent Runner",
    image: {
      reference: ENGINEERING_AGENT_IMAGE,
      digest: "sha256:40af2b3b937ca9a12012dedeb299cd0b0a54ffdfa98f440d078e82a6b71344ca",
    },
    startCommand: "node --experimental-strip-types scripts/engineering-agent-runner.mjs",
    cronSchedule: "*/30 * * * *",
    environments: {
      production: [
        "ENGINEERING_AGENT_APP_URL",
        "ENGINEERING_AGENT_RUNNER_SECRET",
        "ENGINEERING_AGENT_GITHUB_READ_TOKEN",
        "ENGINEERING_AGENT_RUNNER_DEADMAN_URL",
      ],
    },
  },
  {
    key: "engineering_agent_publisher",
    service: "Engineering Agent Publisher",
    image: {
      reference: ENGINEERING_AGENT_IMAGE,
      digest: "sha256:40af2b3b937ca9a12012dedeb299cd0b0a54ffdfa98f440d078e82a6b71344ca",
    },
    startCommand: "node --experimental-strip-types scripts/engineering-agent-publisher.mjs",
    cronSchedule: "*/10 * * * *",
    environments: {
      production: [
        "ENGINEERING_AGENT_APP_URL",
        "ENGINEERING_AGENT_PUBLISHER_SECRET",
        "ENGINEERING_AGENT_PUBLISHER_APP_ID",
        "ENGINEERING_AGENT_PUBLISHER_INSTALLATION_ID",
        "ENGINEERING_AGENT_PUBLISHER_PRIVATE_KEY",
        "ENGINEERING_AGENT_PUBLISHER_DEADMAN_URL",
      ],
    },
  },
];

const IMAGE_DIGEST = /^sha256:[0-9a-f]{64}$/;

export const AGENT_RUNNER_SERVICES: readonly AgentRunnerService[] = [
  {
    key: "product_research_observation",
    service: "Product Research Observation",
    startCommand: "npm run agent:product-research-observation",
    // 21:30 UTC, which is 07:30 Australia/Brisbane -- a restatement of the UTC
    // time for the operator who reads the result, not a second schedule.
    cronSchedule: "30 21 * * *",
    // dev's ingest URL and secret must be dev's app: an agent that writes to
    // another environment's app writes into that environment's data.
    environments: {
      production: PRODUCT_RESEARCH_VARIABLES,
      staging: PRODUCT_RESEARCH_VARIABLES,
      dev: PRODUCT_RESEARCH_VARIABLES,
    },
  },
  {
    key: "qa_release_digest",
    service: "QA Release Digest",
    // Node directly, not npm run: npm adds npm_*, INIT_CWD and NODE to the
    // environment, and the service refuses to start on any name it does not
    // know (lib/qaReleaseServiceEnvCore.ts).
    startCommand: "node --experimental-strip-types scripts/qa-release-digest-service.mjs",
    // Policy section 10: 21:00 UTC daily.
    cronSchedule: "0 21 * * *",
    // Not on dev: lib/qaReleaseDigestEndpointCore.ts knows staging's and
    // production's origins only, and refuses any other environment.
    environments: {
      production: QA_RELEASE_DIGEST_VARIABLES,
      staging: QA_RELEASE_DIGEST_VARIABLES,
    },
  },
  {
    key: "qa_release_monitor",
    service: "QA Release Monitor",
    startCommand: "node --experimental-strip-types scripts/qa-release-monitor-service.mjs",
    // Every 30 minutes: policy section 10's proposed value, approved by the
    // operator on 2026-10-03.
    cronSchedule: "*/30 * * * *",
    // Not on dev, for the digest's reason: it submits through the same
    // staging-or-production endpoint table.
    environments: {
      production: QA_RELEASE_MONITOR_VARIABLES,
      staging: QA_RELEASE_MONITOR_VARIABLES,
    },
  },
  {
    key: "qa_release_merge_lane",
    service: "QA Release Merge Lane",
    startCommand: "node --experimental-strip-types scripts/qa-release-merge-lane-service.mjs",
    // Policy section 10: every 10 minutes, hard timeout 10 minutes.
    cronSchedule: "*/10 * * * *",
    // Production only. The lane merges develop into staging, so its state --
    // the open attempt, the latch, the operator control record -- must not
    // live in the staging database that a failed merge sends to be restored
    // (section 8 item 3): restoring it would erase the latch that asked for
    // the restore. It reads staging through its Railway token, which names
    // the staging environment itself (lib/qaReleaseMergeLaneRailway.ts).
    environments: {
      production: QA_RELEASE_MERGE_LANE_VARIABLES,
    },
  },
  {
    key: "qa_release_train",
    service: "QA Release Train",
    startCommand: "node --experimental-strip-types scripts/qa-release-train-service.mjs",
    // Every 30 minutes (owner, 2026-10-23): it does work only inside a
    // departure hour (QA_RELEASE_TRAIN_SLOTS), so two runs land in each hour,
    // and it departs once per departure.
    cronSchedule: "*/30 * * * *",
    // Production only, beside the lane whose app routes it calls.
    environments: {
      production: QA_RELEASE_TRAIN_VARIABLES,
    },
  },
  {
    key: "billing_finance_ops_deadline",
    service: "Billing Finance Ops Deadline",
    // Node directly, not npm run, for the same reason as the QA-release
    // services: the start check refuses any name it does not know.
    startCommand: "node --experimental-strip-types scripts/billing-finance-ops-trigger-service.mjs",
    // docs/policy/billing-finance-ops.md §1.1: 01:00 UTC daily, two hours
    // before the Maintenance Cron's silence check reads the day.
    cronSchedule: "0 1 * * *",
    // Not on dev: the run endpoint table and the digest schema name staging
    // and production only (lib/billingFinanceOpsServiceCore.ts).
    environments: {
      production: BILLING_FINANCE_OPS_VARIABLES,
      staging: BILLING_FINANCE_OPS_VARIABLES,
    },
  },
  {
    // The marketing publisher (S2 plan, S2d1). A clock and a supervisor: every
    // five minutes it asks the app to run, with a deadline four minutes out,
    // and kills its own worker at that deadline. The contract is
    // `run deadline < cron period`; lib/marketingPublisherRunCore.ts holds the
    // numbers and a test holds this schedule to them. The admin Jobs screen
    // judges it through CRON_TRIGGERS.marketingPublisher in
    // lib/scheduledJobsCore.ts, which a test holds to this schedule.
    //
    // Two variables and no others -- the plan's exhaustive list. No database,
    // platform, object-store, GitHub or LLM credential: the service changes
    // nothing itself, and the app route is where the work happens. Set both
    // after the apply creates the service: this file preserves declared
    // variables, it does not create them, and a service without its secret
    // fails every five minutes.
    key: "marketing_publisher",
    service: "Marketing Publisher",
    startCommand: "npm run maintenance:marketing-publisher",
    cronSchedule: "*/5 * * * *",
    environments: {
      production: MARKETING_PUBLISHER_VARIABLES,
      staging: MARKETING_PUBLISHER_VARIABLES,
      // Not on dev (operator decision, 2026-10-07): the one job that acts on
      // outside accounts, and dev runs every merge before anyone has verified it.
    },
  },
  {
    // The marketing generator (S3 plan, S3e3, S3f): A3's web search per
    // competitor, then A5's drafts, every call through the app's LLM cost
    // ledger. A supervisor that kills its worker at forty minutes
    // (scripts/marketing-generator-service.mjs), once a day at 21:00 UTC --
    // 07:00 in Brisbane, so the drafts wait for a person in the morning.
    //
    // No database, publishing, bucket or GitHub credential. The worker does
    // nothing until a model is pinned and the operator has selected it with a
    // monthly cap in the Admin Console; the ledger refuses every other call.
    //
    // Production runs the generator on the AMUX box
    // (docs/ops/marketing-generator-box.md), so Railway's production service
    // is a no-op. Running the real generator there as well would draft, and
    // spend, twice a day.
    key: "marketing_generator",
    service: "Marketing Generator",
    startCommand: "node --experimental-strip-types scripts/marketing-generator-service.mjs",
    startCommandByEnvironment: {
      production: MARKETING_GENERATOR_PRODUCTION_NOOP_START,
    },
    cronSchedule: "0 21 * * *",
    environments: {
      production: MARKETING_GENERATOR_VARIABLES,
      staging: MARKETING_GENERATOR_VARIABLES,
      // On dev too (operator decision 2026-10-19): the first runs are tried
      // there. Spend is still the ledger's -- nothing runs until a pinned
      // model and a cap are set in that environment's Admin Console.
      dev: MARKETING_GENERATOR_VARIABLES,
    },
  },
  {
    // The comment monitor (marketing S4d, policy 12.1): every hour the worker
    // asks the app for the new comment bodies, classifies them through the
    // LLM cost ledger and hands the verdicts back; the app reads, records and
    // judges. A supervisor that kills its worker at twenty minutes
    // (scripts/marketing-comments-monitor-service.mjs).
    //
    // No database, publishing, bucket or GitHub credential. Off until a person
    // has done 12.1's legal steps and set MARKETING_COMMENTS_MONITOR_ENABLED
    // here and on the app; off, a run starts no worker.
    key: "marketing_comments_monitor",
    service: "Marketing Comments Monitor",
    startCommand: "node --experimental-strip-types scripts/marketing-comments-monitor-service.mjs",
    cronSchedule: "15 * * * *",
    environments: {
      production: MARKETING_COMMENTS_MONITOR_VARIABLES,
      staging: MARKETING_COMMENTS_MONITOR_VARIABLES,
      // Not on dev, like the publisher: it reads outside accounts.
    },
  },
  {
    // docs/policy/sre-ops.md §1 item 1, §8 S1b: every ten minutes, built from
    // docker/ops-observer.Dockerfile. The start command replaces the image's
    // ENTRYPOINT in exec form, so it names the supervisor and its service
    // argument itself, with no shell and nothing npm would add.
    // Production only: the supervisor refuses any app URL but production's
    // (scripts/ops-observer/supervise.mjs), and §3 rule 9's no-restart policy
    // is the deploy setting below.
    key: "ops_observer_page",
    service: "Ops Observer",
    startCommand: "node scripts/ops-observer/supervise.mjs page",
    cronSchedule: "*/10 * * * *",
    environments: {
      production: OPS_OBSERVER_PAGE_VARIABLES,
    },
  },
  {
    // docs/policy/sre-ops.md §1 item 3: once a day at 21:00 UTC, which is
    // 07:00 Australia/Brisbane (decision T-1) -- yesterday's owner date is
    // closed by then. Same image and supervisor as the page service; the
    // argument picks the digest child.
    key: "ops_observer_digest",
    service: "Ops Observer Digest",
    startCommand: "node scripts/ops-observer/supervise.mjs digest",
    cronSchedule: "0 21 * * *",
    environments: {
      production: OPS_OBSERVER_DIGEST_VARIABLES,
    },
  },
  {
    // docs/policy/trust-safety-compliance-agent.md §4 and §12 (1) table A:
    // every thirty minutes, the declared period `P`, which the dead-man
    // window `W` is four times. A schedule change is also a change to that
    // monitor check, and §8 says the pull request that makes one carries the
    // procedure for the other.
    //
    // Built from its own Dockerfile rather than through
    // `RAILWAY_DOCKERFILE_PATH`, so the variable list stays at the two names
    // §4 allows -- the build setting lives here instead of in the service's
    // environment. No restart: the absent `restart` field is never-restart,
    // and a run that failed is not retried (§5.5).
    //
    // Production only. Declaring it creates nothing by itself: the service
    // calls the route every period and the route answers `failed` until a
    // person writes the activation row (§6), so the deploy is dark until the
    // owner turns the switch on in the Admin section.
    key: "trust_safety_observer",
    service: "Trust Safety Observer",
    startCommand: "node scripts/trust-safety/supervise.mjs",
    cronSchedule: "*/30 * * * *",
    dockerfile: {
      path: "docker/trust-safety-observer.Dockerfile",
      watchPatterns: ["docker/trust-safety-observer.Dockerfile", "scripts/trust-safety/**"],
    },
    environments: {
      production: TRUST_SAFETY_OBSERVER_VARIABLES,
    },
  },
  {
    key: "product_research_probe",
    service: "Product Research Probe",
    startCommand: "npm run agent:product-research-observation -- --probe",
    cronSchedule: null,
    // One per environment, because the thing it measures is the image, and
    // each environment builds its own. dev is where develop lands; staging
    // runs the release candidate; production runs main, and until this was
    // added its image was the only one nobody could measure -- S0's git and
    // partial-clone readings were all staging's. The phase that needs the
    // answer is P2, whose first condition is a production run matching a
    // local one (docs/policy/product-research-agent.md §9), and finding out
    // there turns a measurement into a held phase.
    //
    // Adding it to production grants nothing: the probe has no submission URL
    // and no submission secret in any environment, so it cannot write a row
    // wherever it runs, and it has no schedule -- an operator runs it.
    environments: {
      production: PRODUCT_RESEARCH_PROBE_VARIABLES,
      staging: PRODUCT_RESEARCH_PROBE_VARIABLES,
      dev: PRODUCT_RESEARCH_PROBE_VARIABLES,
    },
  },
  {
    // The Scout walker (docs/policy/product-research-agent.md §10, §13): every
    // hour it checks whether the app has a build it has not tried yet (one real
    // turn, scoutRunMode in lib/productResearchScoutBrowserPolicy.mjs); once a
    // day at 18:00 UTC (04:00 Brisbane) it also captures the public pages, generated
    // files and catalogue and posts each to its environment's app, which asks
    // the model; and at 14:00 UTC (00:00 Brisbane), after that hour's build
    // check, it asks the app to review the previous Brisbane day's failed
    // settlements (scoutSettlementHour). Its first run is also the check that Chromium keeps its
    // sandbox in a Railway container. dev first, where it sends to the dev
    // app; production once main carries it. Not staging, which builds from
    // `test` (docs/ops/dev-test-lanes.md).
    key: "product_research_scout",
    service: "Product Research Scout",
    startCommand: "npm run agent:product-research-scout",
    cronSchedule: "0 * * * *",
    dockerfile: {
      path: "docker/product-research-scout.Dockerfile",
      watchPatterns: [
        "docker/product-research-scout.Dockerfile",
        "scripts/agents/product-research-scout.mjs",
        "scripts/report-product-consistency-core.mjs",
        "lib/productResearchScout*",
        "lib/generatedArtifact*",
        "package-lock.json",
      ],
    },
    environments: {
      dev: PRODUCT_RESEARCH_SCOUT_VARIABLES,
      production: PRODUCT_RESEARCH_SCOUT_VARIABLES,
    },
  },
  ...ENGINEERING_AGENT_SERVICES,
  {
    // The AMUX orchestrator (docs/policy/development-agent-orchestration.md,
    // version 28): the long-running claim and recovery loop. It holds no
    // product database credential and reaches the app at its public URL, so it
    // belongs in this project. Built from its Dockerfile, which runs the
    // binary as `nobody`; the start command is that binary.
    //
    // Restarted after a non-zero exit, at most ten times (version 28 replaces
    // version 20 item 9's dashboard setting with this declaration).
    // `checkSuites: false` keeps the deployment it had (version 20 item 10):
    // a merge deploys at once, and an orchestrator that comes up before the
    // web waits on `halt_unreadable` without writing.
    //
    // Production only: staging has no orchestrator service.
    key: "amux_orchestrator",
    service: "AMUX Orchestrator",
    startCommand: "/usr/local/bin/tomverse-orchestrator",
    cronSchedule: null,
    restart: { type: "ON_FAILURE", maxRetries: 10 },
    dockerfile: {
      path: "apps/tomverse-orchestrator/Dockerfile",
      watchPatterns: ["apps/tomverse-orchestrator/**", "crates/amux-core/**", "Cargo.toml", "Cargo.lock"],
    },
    checkSuites: false,
    environments: {
      production: AMUX_ORCHESTRATOR_VARIABLES,
    },
  },
];

type AgentRailwayDsl<Source, Preserved, Resource> = {
  readonly github: (repo: string, options: { branch: string; checkSuites?: false }) => Source;
  readonly image: (reference: string, options: { autoUpdates: { type: "disabled" } }) => Source;
  readonly preserve: () => Preserved;
  readonly service: (
    name: string,
    config: {
      source: Source;
      start: string;
      build?: { builder: "DOCKERFILE"; dockerfilePath: string; watchPatterns: string[] };
      deploy: {
        cronSchedule?: string;
        restartPolicyType: "NEVER" | "ON_FAILURE" | null;
        restartPolicyMaxRetries?: number | null;
      };
      replicas: Record<string, number>;
      env: Record<string, Preserved>;
    }
  ) => Resource;
};

/**
 * Railway's own restart policy: On Failure, at most ten restarts
 * (docs.railway.com/deployments/restart-policy). Railway stores that default
 * as null rather than as the two values, so declaring the values themselves
 * left a plan that never settled -- `null -> 10` after every apply. A runner
 * whose policy is exactly the default declares null, which Railway reads as
 * that same default; a dashboard change away from it still shows in the plan
 * and the next apply puts it back.
 */
export const RAILWAY_DEFAULT_RESTART = { type: "ON_FAILURE", maxRetries: 10 } as const;

const restartPolicyFields = (restart: AgentRunnerService["restart"]) => {
  if (!restart) return { restartPolicyType: "NEVER" as const };
  if (restart.type === RAILWAY_DEFAULT_RESTART.type && restart.maxRetries === RAILWAY_DEFAULT_RESTART.maxRetries) {
    return { restartPolicyType: null, restartPolicyMaxRetries: null };
  }
  return { restartPolicyType: restart.type, restartPolicyMaxRetries: restart.maxRetries };
};

export const buildAgentRunnerResources = <Source, Preserved, Resource>(
  environment: unknown,
  dsl: AgentRailwayDsl<Source, Preserved, Resource>
): Resource[] => {
  // Fail closed, as the cron table does: planning an environment this file
  // says nothing about would delete every service the project has there.
  if (!isAgentRailwayEnvironment(environment)) {
    throw new Error(
      `No agent runner configuration for Railway environment "${String(environment)}". ` +
        "Add it to .railway/agent-runners.ts before planning it."
    );
  }

  return AGENT_RUNNER_SERVICES.flatMap((runner) => {
    const variables = runner.environments[environment];
    // Absent here on purpose. Returning an empty env instead would declare the
    // service with no variables, and the apply would delete the ones it has.
    if (!variables) return [];
    // No image recorded yet: not declared, so nothing is deployed or owned.
    if (runner.image && runner.image.digest === null) return [];
    if (runner.image && !IMAGE_DIGEST.test(runner.image.digest ?? "")) {
      throw new Error(`${runner.service}: the image digest is not a sha256 digest.`);
    }
    return [
      dsl.service(runner.service, {
        source: runner.image
          ? dsl.image(`${runner.image.reference}@${runner.image.digest}`, {
              autoUpdates: { type: "disabled" },
            })
          : dsl.github(AGENT_RAILWAY_REPOSITORY, {
              branch: AGENT_ENVIRONMENT_BRANCHES[environment],
              ...(runner.checkSuites === false ? { checkSuites: false as const } : {}),
            }),
        ...(runner.dockerfile
          ? {
              build: {
                builder: "DOCKERFILE" as const,
                dockerfilePath: runner.dockerfile.path,
                watchPatterns: [...runner.dockerfile.watchPatterns],
              },
            }
          : {}),
        start: runner.startCommandByEnvironment?.[environment] ?? runner.startCommand,
        deploy: {
          ...(runner.cronSchedule === null ? {} : { cronSchedule: runner.cronSchedule }),
          ...restartPolicyFields(runner.restart),
        },
        // One replica, placed. A cron that runs once a day needs no more, and
        // the region is the record's, not Railway's default.
        replicas: { [AGENT_RAILWAY_REGION]: 1 },
        env: Object.fromEntries(variables.map((name) => [name, dsl.preserve()])),
      }),
    ];
  });
};
