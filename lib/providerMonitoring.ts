import "server-only";

import { prisma } from "@/lib/prisma";
import { usageBucketCount } from "@/lib/chatUsageBucketCount";
import { AVAILABLE_MODELS, type AiProvider, type ModelTier } from "@/lib/models";
import { getRuntimeModel, getRuntimeModels } from "@/lib/modelRegistry";
import { PROVIDER_API_KEY_ENV_NAMES } from "@/lib/modelRegistryShared";
import { sendManagedSlackMessage } from "@/lib/managedSlack";
import { emailProvider } from "@/lib/emailProviderPort";
import type { ProviderSendResult } from "@/lib/emailProviderPortCore";
import {
  operatorAlertProbeResult,
  type OperatorAlertProbeResult,
} from "@/lib/operatorAlertProbeCore";
import {
  getProviderCreditSummaries,
  type ProviderCreditSummary,
} from "@/lib/providerCredits";
import { getProviderBillingProfiles } from "@/lib/providerBilling";
import type { ProviderBillingProfile } from "@/lib/providerBillingTypes";
import {
  providerCreditAlertLevel,
  providerCreditRemainingPercent,
  type ProviderCreditAlertLevel,
} from "@/lib/providerCreditAlertsCore";
import {
  parseDeepSeekBalance,
  parseMoonshotBalance,
  type ProviderBalanceSnapshot,
} from "@/lib/providerBalanceCore";
import {
  evaluateProviderFailureHealth,
  isEmptyResponseDiagnostic,
} from "@/lib/providerHealthPolicyCore";
import {
  INSUFFICIENT_BALANCE_MARKER,
  classifyProviderFailure,
  isProviderScopedFailureCategory,
  redactProviderText,
  type ProviderFailureScope,
} from "@/lib/providerErrorClassification";
import {
  DEFAULT_INCIDENT_CONSECUTIVE_FAILURE_THRESHOLD,
  DEFAULT_PROBE_INCIDENT_CONSECUTIVE_FAILURE_THRESHOLD,
  DEFAULT_PUBLIC_STATUS_FRESHNESS_MINUTES,
  evaluatePublicProviderStatus,
  type PublicProviderStatus,
  type PublicStatusReasonCode,
} from "@/lib/providerPublicStatusCore";
import { probeDailyCostCapMicroUsd } from "@/lib/providerProbe";
import { getVerificationModelFor } from "@/lib/providerVerification";
import { getProbeUsageCostTodayMicroUsd } from "@/lib/providerUsageAccounting";
import {
  PROVIDER_FALLBACKS,
  type ProviderFallback,
} from "@/lib/providerFallbackCandidates";

export type { ProviderFallback };

export type ProviderHealthStatus = "available" | "limited" | "outage";

export type ProviderStatusReason = {
  code: string;
  title: string;
  detail: string;
};

export type ProviderErrorEventRow = {
  id: string;
  provider: AiProvider;
  modelId: string | null;
  phase: string;
  diagnosticCode: string;
  traceId: string;
  errorName: string | null;
  errorCode: string | null;
  httpStatus: number | null;
  retryable: boolean | null;
  message: string | null;
  createdAt: string;
};

export type ProviderHealthRow = {
  provider: AiProvider;
  displayName: string;
  apiKeyConfigured: boolean;
  status: ProviderHealthStatus;
  statusReasons: ProviderStatusReason[];
  successCount24h: number;
  failureCount24h: number;
  successRate24h: number | null;
  healthWindowMinutes: number;
  windowSuccessCount: number;
  windowFailureCount: number;
  windowFailureRatePercent: number | null;
  consecutiveSuccesses: number;
  recentErrorCode: string | null;
  recentErrors: Array<{
    code: string;
    count: number;
    updatedAt: string;
    explanation: string;
  }>;
  recentErrorEvents: ProviderErrorEventRow[];
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  consecutiveFailures: number;
  /** AUD-R001: synthetic-probe evidence, kept separate from the real-traffic
   *  fields above -- see recordProviderProbeSuccess/Failure. */
  lastProbeSuccessAt: string | null;
  lastProbeFailureAt: string | null;
  consecutiveProbeFailures: number;
  publicStatus: PublicProviderStatus;
  publicStatusReasonCode: PublicStatusReasonCode;
  publicStatusReasonText: string;
  publicStatusIsFresh: boolean;
  publicStatusFreshnessMinutes: number;
  todayCostMicroUsd: number;
  monthCostMicroUsd: number;
  providerReportedMonthCostMicroUsd: number | null;
  usageVariancePercent: number | null;
  usageSource: "internal" | "provider_api" | "internal+provider_api" | "manual";
  lastUsageSyncAt: string | null;
  monthBudgetMicroUsd: number;
  dayBudgetMicroUsd: number;
  budgetUsagePercent: number;
  balanceUsd: number | null;
  balanceAmount: number | null;
  balanceCurrency: string;
  balanceAvailable: boolean | null;
  balanceGrantedAmount: number | null;
  balanceToppedUpAmount: number | null;
  balanceSource: "api" | "db_estimate" | "env_manual" | "unavailable";
  credit: ProviderCreditSummary;
  creditRemainingPercent: number | null;
  creditAlertLevel: ProviderCreditAlertLevel;
  billingProfile: ProviderBillingProfile;
  projectedMonthEndMicroUsd: number;
  internalBudgetSource: ProviderBudgetConfigSource;
  providerBillingHeadroomMicroUsd: number | null;
  internalBudgetHeadroomMicroUsd: number;
  expectedEffectiveCeilingMicroUsd: number;
  expectedEffectiveHeadroomMicroUsd: number;
  limitAlignment:
    | "provider_not_configured"
    | "provider_lower"
    | "tomverse_lower"
    | "aligned";
  alertLevel: "none" | "50" | "80" | "95";
  fallback: ProviderFallback;
  modelIncidents: Array<{
    modelId: string;
    modelName: string;
    failureCount5m: number;
    recentErrorCode: string | null;
    updatedAt: string;
    /** STG-R002: whether this model's failures are evidence about the whole
     *  provider ("provider", e.g. 401/5xx) or about this model alone
     *  ("model", e.g. a 400 request-contract rejection). Only provider-scoped
     *  incidents escalate the provider itself -- one model's malformed
     *  requests must not take its siblings down with it. */
    scope: ProviderFailureScope;
  }>;
  /** STG-R002: administrator verification evidence for this provider. */
  lastVerificationSuccessAt: string | null;
  lastVerificationFailureAt: string | null;
  lastRecoveryAt: string | null;
  /** Whether a live verification call against this provider is possible at
   *  all, and therefore whether the recovery path is available. */
  verificationModelId: string | null;
};

export type ProviderHealthDashboard = {
  generatedAt: string;
  providers: ProviderHealthRow[];
  tierLimits: Record<ModelTier, string>;
  notificationChannels: {
    email: boolean;
    slack: boolean;
    discord: boolean;
  };
  /** AUD-R001: today's synthetic-probe spend against the configured daily
   *  cap, so operators can see probe cost without a direct DB query -- see
   *  app/api/internal/provider-probe/check/route.ts, which enforces this
   *  same cap before running each cycle. */
  probeCostTodayMicroUsd: number;
  probeCostCapMicroUsd: number;
};

export const PROVIDER_DISPLAY_NAMES: Record<AiProvider, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  cohere: "Cohere",
  google: "Google Gemini",
  groq: "Groq",
  xai: "xAI",
  deepseek: "DeepSeek",
  mistral: "Mistral",
  moonshot: "Moonshot Kimi",
  minimax: "MiniMax",
  qwen: "Qwen",
  zhipu: "Zhipu GLM",
  perplexity: "Perplexity",
  deepinfra: "DeepInfra",
  together: "Together",
  openrouter: "OpenRouter",
  sail: "Sail Research",
};

/**
 * Re-exported rather than declared, because this module's copy disagreed with
 * the one the provider clients read: it listed GOOGLE_API_KEY, which nothing
 * used for a call, and omitted GEMINI_API_KEY, which the image adapter did.
 * Whatever answers "is this provider configured?" has to be the same list the
 * call itself resolves from. See lib/modelRegistryShared.ts.
 */
export const PROVIDER_API_KEY_ENV = PROVIDER_API_KEY_ENV_NAMES;

const NON_PROVIDER_HEALTH_DIAGNOSTIC_CODES = new Set([
  "AI_STREAM_FAILED.ERR_INVALID_STATE",
]);

const PROVIDER_HEALTH_WINDOW_MINUTES = 15;
const PROVIDER_HEALTH_RECOVERY_SUCCESSES = 3;

const isNonProviderHealthDiagnostic = (code: string | null | undefined) =>
  Boolean(code && NON_PROVIDER_HEALTH_DIAGNOSTIC_CODES.has(code));


const providerSet = new Set<AiProvider>(
  AVAILABLE_MODELS.map((model) => model.provider)
);

// providerSet is built from AVAILABLE_MODELS, so every provider in it is by
// construction one that AVAILABLE_MODELS contains at least one model for.
// The zhipu-specific guard that used to sit here restated exactly that
// condition and could therefore never exclude anything.
export const MONITORED_PROVIDERS = Array.from(providerSet);

const positiveInteger = (value: string | undefined, fallback: number) => {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
};

const positiveNumber = (value: string | undefined) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
};

const envProvider = (provider: AiProvider) => provider.toUpperCase();

// How many minutes a recorded success stays usable as "recent" evidence for
// the public status page. Success is driven by real production traffic
// through recordProviderSuccess (not a fixed-interval synthetic probe), so
// this is a single explicit, tunable default rather than a probe-cadence
// number -- see PROVIDER_PUBLIC_STATUS_FRESHNESS_MINUTES in the report for
// the reasoning. A per-provider override is supported for cases where one
// provider is known to see much lower traffic than the rest.
const INCIDENT_CONSECUTIVE_FAILURE_THRESHOLD = positiveInteger(
  process.env.PROVIDER_PUBLIC_STATUS_INCIDENT_CONSECUTIVE_FAILURES,
  DEFAULT_INCIDENT_CONSECUTIVE_FAILURE_THRESHOLD
);

// AUD-R001: how many consecutive synthetic-probe failures (with no fresh
// real-traffic success) escalate probe evidence to "incident" rather than
// just "degraded" -- see evaluatePublicProviderStatus's probe merge policy.
const PROBE_INCIDENT_CONSECUTIVE_FAILURE_THRESHOLD = positiveInteger(
  process.env.PROVIDER_PROBE_INCIDENT_THRESHOLD,
  DEFAULT_PROBE_INCIDENT_CONSECUTIVE_FAILURE_THRESHOLD
);

const publicStatusFreshnessMinutesFor = (provider: AiProvider) =>
  positiveInteger(
    process.env[`PROVIDER_${envProvider(provider)}_PUBLIC_STATUS_FRESHNESS_MINUTES`],
    positiveInteger(
      process.env.PROVIDER_PUBLIC_STATUS_FRESHNESS_MINUTES,
      DEFAULT_PUBLIC_STATUS_FRESHNESS_MINUTES
    )
  );

export type ProviderBudgetConfigSource =
  | "railway_environment"
  | "code_default"
  | "unconfigured";

const providerMonthlyBudgetConfig = (
  provider: AiProvider
): { amountMicroUsd: number; source: ProviderBudgetConfigSource } => {
  const raw = process.env[
    `CHAT_PROVIDER_${envProvider(provider)}_COST_MICROUSD_PER_MONTH`
  ];
  const parsed = Number(raw);
  const hasValidEnvironmentValue =
    Number.isSafeInteger(parsed) && parsed > 0;

  if (hasValidEnvironmentValue) {
    return { amountMicroUsd: parsed, source: "railway_environment" };
  }
  // The enforcement layer (lib/providerCostBudget.ts) treats a missing
  // production budget as a readiness failure; monitoring must not paper over
  // the same state with an invented number that makes the dashboard look
  // funded. In production the state is reported as unconfigured (and
  // notifyProviderBudgetIfNeeded alerts on it); the code default remains a
  // development convenience only.
  if (process.env.NODE_ENV === "production") {
    return { amountMicroUsd: 0, source: "unconfigured" };
  }
  return { amountMicroUsd: 100_000_000, source: "code_default" };
};

const providerDailyBudgetMicroUsd = (provider: AiProvider) => {
  const configured = positiveInteger(
    process.env[`CHAT_PROVIDER_${envProvider(provider)}_COST_MICROUSD_PER_DAY`],
    0
  );
  if (configured > 0) return configured;
  return process.env.NODE_ENV === "production" ? 0 : 10_000_000;
};

const parseThresholds = (value: string | null | undefined) => {
  if (!value) return [50, 80, 95];
  try {
    const parsed = JSON.parse(value) as unknown;
    if (Array.isArray(parsed)) {
      const thresholds = parsed
        .map((item) => Number(item))
        .filter((item) => Number.isInteger(item) && item > 0 && item <= 100)
        .sort((a, b) => a - b);
      return thresholds.length > 0 ? thresholds : [50, 80, 95];
    }
  } catch {
    return [50, 80, 95];
  }
  return [50, 80, 95];
};

const alertPolicyFor = async (provider: AiProvider) => {
  const policy = await prisma.adminAlertPolicy.findFirst({
    where: {
      isActive: true,
      OR: [{ provider }, { provider: null }],
    },
    orderBy: [{ provider: "desc" }, { createdAt: "asc" }],
    select: {
      budgetThresholds: true,
      providerFailureThreshold: true,
      modelFailureThreshold: true,
      notifyEmail: true,
      notifySlack: true,
      notifyDiscord: true,
    },
  });
  return {
    budgetThresholds: parseThresholds(policy?.budgetThresholds),
    providerFailureThreshold: policy?.providerFailureThreshold || 5,
    modelFailureThreshold: policy?.modelFailureThreshold || modelFailureThresholdFromEnv(),
    notifyEmail: policy?.notifyEmail ?? true,
    notifySlack: policy?.notifySlack ?? Boolean(process.env.SLACK_WEBHOOK_URL),
    notifyDiscord:
      policy?.notifyDiscord ?? Boolean(process.env.DISCORD_WEBHOOK_URL),
  };
};

const balanceUsdFor = (provider: AiProvider) =>
  positiveNumber(process.env[`PROVIDER_${envProvider(provider)}_BALANCE_USD`]);

export const errorExplanationFor = (code: string | null) => {
  if (!code) return "No provider error code was recorded.";
  if (isEmptyResponseDiagnostic(code)) {
    return "The model stream completed without producing displayable text. This is tracked as a model-level transient warning and does not by itself limit the entire provider.";
  }
  if (code.split(".").includes(INSUFFICIENT_BALANCE_MARKER)) {
    return "The provider account has no balance or resource package left. Retrying will not help; recharge the provider account.";
  }
  if (/429|RATE.?LIMIT/i.test(code)) {
    return "The provider rejected the request because a rate or quota limit was reached.";
  }
  if (/401|403|AUTH|KEY/i.test(code)) {
    return "The provider rejected authentication or authorization for the configured API key.";
  }
  if (/5\d\d|TIMEOUT|ECONN|NETWORK/i.test(code)) {
    return "The error is consistent with a transient provider or network availability failure.";
  }
  if (code.startsWith("AI_STREAM_FAILED")) {
    return "The response stream ended before a complete answer was received. This commonly indicates a transient provider, timeout, network, or SDK streaming failure.";
  }
  if (code.startsWith("AI_REQUEST_FAILED")) {
    return "The provider request failed before a response stream could be established.";
  }
  return "The code was recorded from the provider request path; inspect provider logs with the matching time for additional detail.";
};

/**
 * Wall-clock window boundaries, and a known consequence of them.
 *
 * Failure counters are keyed by the window a call landed in, and the dashboard
 * reads the newest bucket row rather than summing them. So a model that failed
 * five times inside one minute can read healthy for up to five minutes if
 * those failures straddled a boundary: four stay in the old bucket and the
 * read sees a bucket holding one. A model failing steadily trips again on the
 * next window, so the effect is a delay rather than a miss. It is reproducible
 * on demand -- the same five failures give `unavailable` inside one window and
 * `available` split 4/1 across two -- and it is what
 * `tests/integration/provider-failure-scope.db.test.ts` starts each scenario
 * clear of a boundary to avoid asserting around.
 *
 * mposition's decision, 2026-08-27: **leave the aggregation as it is.** Summing
 * the current window with the previous one would let an old success mask a
 * live incident, and it would change what every existing alerting threshold
 * means -- a threshold calibrated against one window's count is not the same
 * threshold against two.
 *
 * If five minutes ever becomes unacceptable, the direction is to split the two
 * readers rather than to change this number:
 *
 * - the **routing hard filter** takes the newest probe and real dispatch
 *   failures immediately, so entering an incident is fast;
 * - **operational alerting and recovery** keep this rolling window and its
 *   hysteresis, so leaving an incident stays conservative and needs
 *   consecutive successes.
 *
 * Shortening the probe interval or adding a dispatch-driven circuit breaker
 * are the levers for the first. Changing what these buckets mean is not.
 */
const periodStart = (period: "day" | "month" | "five-minute", now = new Date()) => {
  if (period === "five-minute") {
    return new Date(
      Date.UTC(
        now.getUTCFullYear(),
        now.getUTCMonth(),
        now.getUTCDate(),
        now.getUTCHours(),
        Math.floor(now.getUTCMinutes() / 5) * 5
      )
    );
  }
  return period === "day"
    ? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
    : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
};

const incrementBucket = async (
  key: string,
  period: string,
  amount = 1,
  start = periodStart("day")
) => {
  await prisma.$executeRaw`
    INSERT INTO "ChatUsageBucket" ("key", "period", "periodStart", "count", "updatedAt")
    VALUES (${key}, ${period}, ${start}, ${amount}, NOW())
    ON CONFLICT ("key", "period", "periodStart")
    DO UPDATE SET
      "count" = "ChatUsageBucket"."count" + ${amount},
      "updatedAt" = NOW()
  `;
};

const setBucketCount = async (
  key: string,
  period: string,
  count: number,
  start = periodStart("day")
) => {
  await prisma.$executeRaw`
    INSERT INTO "ChatUsageBucket" ("key", "period", "periodStart", "count", "updatedAt")
    VALUES (${key}, ${period}, ${start}, ${Math.max(0, Math.floor(count))}, NOW())
    ON CONFLICT ("key", "period", "periodStart")
    DO UPDATE SET
      "count" = EXCLUDED."count",
      "updatedAt" = NOW()
  `;
};

const reserveDailyAlert = async (key: string) => {
  const rows = await prisma.$queryRaw<Array<{ count: number }>>`
    INSERT INTO "ChatUsageBucket" ("key", "period", "periodStart", "count", "updatedAt")
    VALUES (${key}, 'provider-alert-day', ${periodStart("day")}, 1, NOW())
    ON CONFLICT ("key", "period", "periodStart")
    DO NOTHING
    RETURNING "count"
  `;
  return rows.length > 0;
};

const recordNotificationLog = async ({
  channel,
  title,
  detail,
  status,
  targetType,
  targetId,
  error,
}: {
  channel: string;
  title: string;
  detail: string;
  status: "sent" | "failed" | "skipped";
  targetType?: string | null;
  targetId?: string | null;
  error?: string | null;
}) => {
  await prisma.adminNotificationLog
    .create({
      data: {
        channel,
        title,
        detail,
        status,
        targetType: targetType || null,
        targetId: targetId || null,
        error: error?.slice(0, 1_000) || null,
      },
    })
    .catch((logError) => {
      console.error("Admin notification log write failed:", logError);
    });
};

const sendWebhook = async (
  channel: "slack" | "discord",
  url: string | undefined,
  payload: unknown,
  log: { title: string; detail: string; targetType: string; targetId: string }
) => {
  if (!url) {
    await recordNotificationLog({
      channel,
      title: log.title,
      detail: log.detail,
      status: "skipped",
      targetType: log.targetType,
      targetId: log.targetId,
      error: "Webhook URL is not configured.",
    });
    return;
  }
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      throw new Error(`Webhook returned ${response.status}.`);
    }
    await recordNotificationLog({
      channel,
      title: log.title,
      detail: log.detail,
      status: "sent",
      targetType: log.targetType,
      targetId: log.targetId,
    });
  } catch (error) {
    console.error("Provider alert webhook failed:", error);
    await recordNotificationLog({
      channel,
      title: log.title,
      detail: log.detail,
      status: "failed",
      targetType: log.targetType,
      targetId: log.targetId,
      error: error instanceof Error ? error.message : "Webhook failed.",
    });
  }
};

const sendEmailAlert = async (
  title: string,
  detail: string,
  log: { targetType: string; targetId: string }
): Promise<{ to: string | null; send: ProviderSendResult | null }> => {
  const to = process.env.ADMIN_ALERT_EMAIL?.trim() || null;
  if (!to) {
    await recordNotificationLog({
      channel: "email",
      title,
      detail,
      status: "skipped",
      targetType: log.targetType,
      targetId: log.targetId,
      error: "ADMIN_ALERT_EMAIL is not configured.",
    });
    return { to: null, send: null };
  }

  // Sent through the one provider port (docs/policy/email-notifications.md
  // §8.2), which resolves both the account key and the From address for the
  // transactional stream. This path built its own request until 2026-08-21, and
  // carried its own From variable before that, which is why it stayed on the
  // old sending domain when the transactional sender moved
  // (docs/ops/email-sending-domains.md §1.2).
  //
  // The SendGrid branch that used to sit here is gone. That document's §8.2
  // rules out multi-provider routing while there is one implementation, and
  // nothing configured it: no environment example named `SENDGRID_API_KEY`, no
  // readiness check looked for it, and no runbook mentioned it. A second wire
  // call in the path that alerts about providers is the one place a silent
  // divergence costs the most.
  const result = await emailProvider().send(
    { to, subject: `[Tomverse Admin] ${title}`, text: `${title}\n\n${detail}` },
    // Operator alert, so the operations sender -- the same one the operational
    // incident path uses. The two are told apart by their subject prefix, not
    // by their address (docs/policy/email-notifications.md §14.1a).
    { stream: "transactional", senderRole: "operations" }
  );

  if (result.ok) {
    await recordNotificationLog({
      channel: "email",
      title,
      detail,
      status: "sent",
      targetType: log.targetType,
      targetId: log.targetId,
    });
    return { to, send: result };
  }

  if (result.notConfigured) {
    console.warn(
      JSON.stringify({
        event: "provider_email_alert_not_configured",
        title,
        stream: "transactional",
        senderRole: "operations",
        email: to,
      })
    );
    await recordNotificationLog({
      channel: "email",
      title,
      detail,
      status: "skipped",
      targetType: log.targetType,
      targetId: log.targetId,
      error: "Email provider is not configured.",
    });
    return { to, send: result };
  }

  // Recorded and returned rather than thrown: this is one delivery channel
  // among several, and an email it cannot send must not take the rest of the
  // alert with it.
  const reason = result.identityRefusal
    ? `Sending identity unusable: ${result.identityRefusal}`
    : `Resend returned ${result.status ?? "no response"}.`;
  console.error("Provider alert email failed:", reason);
  await recordNotificationLog({
    channel: "email",
    title,
    detail,
    status: "failed",
    targetType: log.targetType,
    targetId: log.targetId,
    error: reason,
  });
  return { to, send: result };
};

/**
 * Sends one test message through this path, on purpose.
 *
 * Runs the real `sendEmailAlert`, so the `AdminNotificationLog` row is written
 * exactly as a genuine provider alert writes one. That is the point rather than
 * a side effect: if this path fails, the failure belongs in the operator's
 * alert log and on the badge that counts unacknowledged failures, which is
 * where a real failure would have gone (lib/operatorAlertProbeCore.ts).
 */
export const probeProviderAlertEmail =
  async (): Promise<OperatorAlertProbeResult> => {
    const { to, send } = await sendEmailAlert(
      "Sending path test",
      [
        "This is a test of the provider alert email path.",
        "It was requested from the Admin Console and reports no real provider problem.",
      ].join("\n"),
      { targetType: "sending-path-probe", targetId: "provider-alert-email" }
    );
    return operatorAlertProbeResult({ path: "provider", recipient: to, send });
  };

const sendProviderAlert = async (
  provider: AiProvider,
  title: string,
  detail: string
) => {
  const displayName = PROVIDER_DISPLAY_NAMES[provider];
  const policy = await alertPolicyFor(provider);
  const log = {
    title,
    detail: `Provider: ${displayName}\n${detail}`,
    targetType: "Provider",
    targetId: provider,
  };
  await Promise.all([
    ...(policy.notifySlack
      ? [
          sendManagedSlackMessage({
            key: "provider_alert" as const,
            variables: { title, provider: displayName, detail },
            webhookUrl: process.env.SLACK_WEBHOOK_URL,
            targetType: log.targetType,
            targetId: log.targetId,
          }),
        ]
      : []),
    ...(policy.notifyDiscord
      ? [
          sendWebhook(
            "discord",
            process.env.DISCORD_WEBHOOK_URL,
            { content: `**${title}**\nProvider: ${displayName}\n${detail}` },
            log
          ),
        ]
      : []),
    ...(policy.notifyEmail
      ? [
          sendEmailAlert(title, `Provider: ${displayName}\n${detail}`, {
            targetType: "Provider",
            targetId: provider,
          }),
        ]
      : []),
  ]);
};

const modelFailureThresholdFromEnv = () =>
  positiveInteger(process.env.CHAT_MODEL_FAILURES_PER_5_MIN_ALERT, 3);

const maybeNotifyProviderFailure = async (
  provider: AiProvider,
  sanitizedCode: string
) => {
  const dayStart = periodStart("day");
  const failure = await prisma.chatUsageBucket.findUnique({
    where: {
      key_period_periodStart: {
        key: `provider:${provider}:failure`,
        period: "provider-health-day",
        periodStart: dayStart,
      },
    },
    select: { count: true },
  });
  const failureCount = usageBucketCount(failure?.count);
  const policy = await alertPolicyFor(provider);
  if (failureCount < policy.providerFailureThreshold) return;

  const reserved = await reserveDailyAlert(`provider-alert:${provider}:failure-surge`);
  if (!reserved) return;

  await sendProviderAlert(
    provider,
    "Provider failure surge",
    `Recent failures reached ${failureCount}. Last error: ${sanitizedCode}`
  );
};

export const notifyProviderBudgetIfNeeded = async (provider: AiProvider) => {
  const monthStart = periodStart("month");
  const usage = await prisma.chatUsageBucket.findUnique({
    where: {
      key_period_periodStart: {
        key: `provider:${provider}`,
        period: "provider-cost-month",
        periodStart: monthStart,
      },
    },
    select: { count: true },
  });
  const budgetConfig = providerMonthlyBudgetConfig(provider);
  // An unconfigured production budget is itself the alert: silently skipping
  // the percentage thresholds here is exactly the contradiction with the
  // fail-closed enforcement layer this branch removes.
  if (budgetConfig.source === "unconfigured") {
    const reserved = await reserveDailyAlert(
      `provider-alert:${provider}:budget:unconfigured`
    );
    if (reserved) {
      await sendProviderAlert(
        provider,
        "Provider budget unconfigured",
        "No spend budget is configured for this provider in production; enforcement is failing closed."
      );
    }
    return;
  }
  const budget = budgetConfig.amountMicroUsd;
  const used = usageBucketCount(usage?.count);
  const percent = budget > 0 ? (used / budget) * 100 : 0;
  const policy = await alertPolicyFor(provider);
  const level =
    [...policy.budgetThresholds].reverse().find((threshold) => percent >= threshold) ||
    null;
  if (!level) return;

  const reserved = await reserveDailyAlert(`provider-alert:${provider}:budget:${level}`);
  if (!reserved) return;

  await sendProviderAlert(
    provider,
    `Provider budget ${level}% reached`,
    `Estimated monthly usage is ${moneyMicroUsd(used)} of ${moneyMicroUsd(budget)}.`
  );
};

export const notifyProviderCreditIfNeeded = async (provider: AiProvider) => {
  if (provider !== "zhipu") return;
  const summaries = await getProviderCreditSummaries([provider]);
  const credit = summaries.get(provider);
  if (!credit) return;
  const remainingPercent = providerCreditRemainingPercent(credit);
  const level = providerCreditAlertLevel(remainingPercent);
  if (level === "none" || remainingPercent === null) return;

  const reserved = await reserveDailyAlert(
    `provider-alert:${provider}:credit-remaining:${level}`
  );
  if (!reserved) return;

  await sendProviderAlert(
    provider,
    `Provider credit ${level}% remaining`,
    `Estimated remaining credit is ${moneyMicroUsd(
      credit.estimatedBalanceMicroUsd || 0
    )} (${remainingPercent.toFixed(1)}%) from the ${moneyMicroUsd(
      credit.configuredCreditMicroUsd || 0
    )} checkpoint. Verify the provider dashboard before recharging or changing routing.`
  );
};

const moneyMicroUsd = (value: number) => `$${(value / 1_000_000).toFixed(2)}`;

// ProviderHealthState is the durable "when did we last actually hear from
// this provider" heartbeat used by the public status page's freshness check
// (see lib/providerPublicStatusCore.ts). It's separate from the
// ChatUsageBucket day/5-minute counters above, which reset on their own
// schedule and can't distinguish "no traffic since midnight" from "no
// traffic in months". Only ever writes provider name, success/failure, and
// timestamps -- no prompt content, no request/response bodies.
const recordProviderHealthHeartbeat = async (
  provider: AiProvider,
  outcome: "success" | "failure"
) => {
  if (outcome === "success") {
    await prisma.$executeRaw`
      INSERT INTO "ProviderHealthState" ("provider", "lastSuccessAt", "consecutiveFailures", "updatedAt")
      VALUES (${provider}, NOW(), 0, NOW())
      ON CONFLICT ("provider")
      DO UPDATE SET
        "lastSuccessAt" = NOW(),
        "consecutiveFailures" = 0,
        "updatedAt" = NOW()
    `;
    return;
  }
  await prisma.$executeRaw`
    INSERT INTO "ProviderHealthState" ("provider", "lastFailureAt", "consecutiveFailures", "updatedAt")
    VALUES (${provider}, NOW(), 1, NOW())
    ON CONFLICT ("provider")
    DO UPDATE SET
      "lastFailureAt" = NOW(),
      "consecutiveFailures" = "ProviderHealthState"."consecutiveFailures" + 1,
      "updatedAt" = NOW()
  `;
};

// AUD-R001: the synthetic-probe counterpart to recordProviderHealthHeartbeat.
// Deliberately touches only the probe-specific columns -- never the
// lastSuccessAt/lastFailureAt/consecutiveFailures fields real chat traffic
// writes to -- so the two evidence streams can never overwrite each other.
const recordProviderHealthProbeHeartbeat = async (
  provider: AiProvider,
  outcome: "success" | "failure"
) => {
  if (outcome === "success") {
    await prisma.$executeRaw`
      INSERT INTO "ProviderHealthState" ("provider", "lastProbeSuccessAt", "consecutiveProbeFailures", "updatedAt")
      VALUES (${provider}, NOW(), 0, NOW())
      ON CONFLICT ("provider")
      DO UPDATE SET
        "lastProbeSuccessAt" = NOW(),
        "consecutiveProbeFailures" = 0,
        "updatedAt" = NOW()
    `;
    return;
  }
  await prisma.$executeRaw`
    INSERT INTO "ProviderHealthState" ("provider", "lastProbeFailureAt", "consecutiveProbeFailures", "updatedAt")
    VALUES (${provider}, NOW(), 1, NOW())
    ON CONFLICT ("provider")
    DO UPDATE SET
      "lastProbeFailureAt" = NOW(),
      "consecutiveProbeFailures" = "ProviderHealthState"."consecutiveProbeFailures" + 1,
      "updatedAt" = NOW()
  `;
};

/** Records a successful synthetic probe attempt (AUD-R001). Never called from
 *  real chat traffic -- see recordProviderSuccess for that. */
export const recordProviderProbeSuccess = async (provider: AiProvider) => {
  await Promise.all([
    incrementBucket(`provider:${provider}:probe-success`, "provider-health-day"),
    incrementBucket(
      `provider:${provider}:probe-success`,
      "provider-health-5m",
      1,
      periodStart("five-minute")
    ),
    recordProviderHealthProbeHeartbeat(provider, "success"),
  ]);
};

/** Records a failed synthetic probe attempt (AUD-R001). Deliberately has no
 *  Slack/email alerting side effect -- a single probe failure must never
 *  page anyone (that would violate "one probe failure never alone means an
 *  outage"); repeated probe failures surface through the public/admin
 *  status pages via evaluatePublicProviderStatus instead. */
export const recordProviderProbeFailure = async (provider: AiProvider) => {
  await Promise.all([
    incrementBucket(`provider:${provider}:probe-failure`, "provider-health-day"),
    recordProviderHealthProbeHeartbeat(provider, "failure"),
  ]);
};

export const recordProviderSuccess = async (provider: AiProvider) => {
  await Promise.all([
    incrementBucket(`provider:${provider}:success`, "provider-health-day"),
    incrementBucket(
      `provider:${provider}:success`,
      "provider-health-5m",
      1,
      periodStart("five-minute")
    ),
    incrementBucket(
      `provider:${provider}:recovery-successes`,
      "provider-health-day"
    ),
    recordProviderHealthHeartbeat(provider, "success"),
  ]);
};

export const recordModelSuccess = async (modelId: string) => {
  const windowStart = periodStart("five-minute");
  await incrementBucket(
    `model:${modelId}:success`,
    "model-health-5m",
    1,
    windowStart
  );
};

export const recordModelFailure = async (
  modelId: string | undefined,
  provider: AiProvider | undefined,
  code: string
) => {
  if (!modelId || isNonProviderHealthDiagnostic(code)) return;
  const model = await getRuntimeModel(modelId);
  const resolvedProvider = provider || model?.provider;
  const sanitizedCode = code.replace(/[^A-Za-z0-9_.-]/g, "_").slice(0, 80) || "UNKNOWN";
  const windowStart = periodStart("five-minute");
  await Promise.all([
    incrementBucket(`model:${modelId}:failure`, "model-health-5m", 1, windowStart),
    incrementBucket(`model:${modelId}:error:${sanitizedCode}`, "model-error-5m", 1, windowStart),
  ]);

  if (!resolvedProvider) return;

  const failure = await prisma.chatUsageBucket.findUnique({
    where: {
      key_period_periodStart: {
        key: `model:${modelId}:failure`,
        period: "model-health-5m",
        periodStart: windowStart,
      },
    },
    select: { count: true },
  });
  const failureCount = usageBucketCount(failure?.count);
  const policy = await alertPolicyFor(resolvedProvider);
  if (failureCount < policy.modelFailureThreshold) return;

  const reserved = await reserveDailyAlert(
    `model-alert:${modelId}:${windowStart.toISOString()}`
  );
  if (!reserved) return;

  await sendProviderAlert(
    resolvedProvider,
    "Model failure for 5 minutes",
    `Model: ${model?.name || modelId}\nRecent 5-minute failures: ${failureCount}\nLast error: ${sanitizedCode}`
  );
};

export const recordProviderFailure = async (
  provider: AiProvider | undefined,
  code: string,
  event?: {
    modelId?: string;
    phase: "request" | "stream";
    traceId: string;
    errorName?: string;
    errorCode?: string;
    httpStatus?: number;
    retryable?: boolean;
    message?: string;
  }
) => {
  if (!provider || isNonProviderHealthDiagnostic(code)) return;
  const sanitizedCode = code.replace(/[^A-Za-z0-9_.-]/g, "_").slice(0, 80) || "UNKNOWN";
  // STG-R002: what this failure is evidence *of*. A provider answering
  // "400 invalid_message" is rejecting the request we built, not reporting an
  // outage -- counting those five rejections as provider failures is what
  // pinned Perplexity (and every model under it) to Incident with no way out,
  // since only a real success clears consecutiveFailures and no request could
  // succeed while the provider was blocked.
  const classification = classifyProviderFailure({
    diagnosticCode: sanitizedCode,
    httpStatus: event?.httpStatus,
  });
  const scope: ProviderFailureScope = classification.scope;
  const countsAgainstProvider = scope === "provider";
  const safeText = (value: string | undefined, maxLength: number) =>
    redactProviderText(value, maxLength);
  const writes: Array<Promise<unknown>> = [
    // A locally rejected request never reached the provider, so it is not part
    // of the provider's 24-hour success rate either -- only its diagnostic
    // trail is kept, so the rejection is still investigable.
    scope === "none"
      ? Promise.resolve(null)
      : incrementBucket(`provider:${provider}:failure`, "provider-health-day"),
    incrementBucket(`provider:${provider}:error:${sanitizedCode}`, "provider-error-day"),
    event
      ? prisma.providerErrorEvent.create({
          data: {
            provider,
            modelId: safeText(event.modelId, 120),
            phase: event.phase,
            diagnosticCode: sanitizedCode,
            traceId: safeText(event.traceId, 120) || "unknown",
            errorName: safeText(event.errorName, 80),
            errorCode: safeText(event.errorCode, 80),
            httpStatus:
              Number.isSafeInteger(event.httpStatus) && event.httpStatus! >= 100 && event.httpStatus! <= 599
                ? event.httpStatus
                : null,
            retryable: typeof event.retryable === "boolean" ? event.retryable : null,
            message: safeText(event.message, 500),
          },
        })
      : Promise.resolve(null),
  ];
  if (countsAgainstProvider) {
    writes.push(
      incrementBucket(
        `provider:${provider}:failure`,
        "provider-health-5m",
        1,
        periodStart("five-minute")
      ),
      setBucketCount(
        `provider:${provider}:recovery-successes`,
        "provider-health-day",
        0
      ),
      recordProviderHealthHeartbeat(provider, "failure")
    );
  }
  await Promise.all(writes);
  if (countsAgainstProvider) {
    await maybeNotifyProviderFailure(provider, sanitizedCode);
  }
};

const valueAtPath = (data: unknown, path: string) => {
  const parts = path.split(".").filter(Boolean);
  let value = data;
  for (const part of parts) {
    if (!value || typeof value !== "object") return undefined;
    value = (value as Record<string, unknown>)[part];
  }
  return value;
};

const firstNumericValue = (data: unknown, paths: string[]) => {
  for (const path of paths) {
    const value = valueAtPath(data, path);
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string") {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return null;
};

const automaticBalanceFor = async (
  provider: AiProvider
): Promise<ProviderBalanceSnapshot | null> => {
  const providerKey = envProvider(provider);
  const url =
    process.env[`PROVIDER_${providerKey}_BALANCE_URL`] ||
    (provider === "deepseek"
      ? "https://api.deepseek.com/user/balance"
      : provider === "moonshot"
        ? "https://api.moonshot.ai/v1/users/me/balance"
      : undefined);
  if (!url) return null;

  const apiKey = PROVIDER_API_KEY_ENV[provider].map((key) => process.env[key]).find(Boolean);
  const authHeader =
    process.env[`PROVIDER_${providerKey}_BALANCE_AUTH_HEADER`] ||
    (apiKey ? `Bearer ${apiKey}` : undefined);
  const jsonPath = process.env[`PROVIDER_${providerKey}_BALANCE_JSON_PATH`];

  try {
    const response = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
      headers: {
        Accept: "application/json",
        ...(authHeader ? { Authorization: authHeader } : {}),
      },
    });
    if (!response.ok) return null;
    const data = await response.json();
    if (provider === "deepseek") return parseDeepSeekBalance(data);
    if (provider === "moonshot") return parseMoonshotBalance(data);
    const value = firstNumericValue(
      data,
      jsonPath
        ? [jsonPath]
        : [
            "balance_usd",
            "balanceUsd",
            "balance",
            "credit",
            "credits",
            "data.balance_usd",
            "data.balance",
            "data.credit",
          ]
    );
    return value === null
      ? null
      : {
          amount: value,
          currency:
            process.env[`PROVIDER_${providerKey}_BALANCE_CURRENCY`]
              ?.trim()
              .toUpperCase() || "USD",
          available: null,
          grantedAmount: null,
          toppedUpAmount: null,
        };
  } catch (error) {
    console.error(`Provider balance lookup failed for ${provider}:`, error);
    return null;
  }
};

type BucketRow = {
  key: string;
  period: string;
  count: number;
  updatedAt: Date;
};

type ProviderDailyUsageRow = {
  provider: string;
  source: string;
  date: Date;
  requestCount: number;
  inputTokens: number;
  outputTokens: number;
  estimatedCostMicroUsd: number;
  providerReportedCostMicroUsd: number | null;
  syncedAt: Date | null;
};

const latestFor = (rows: BucketRow[], prefix: string) =>
  rows
    .filter((row) => row.key.startsWith(prefix))
    .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())[0];

const countFor = (rows: BucketRow[], key: string, period: string) =>
  usageBucketCount(
    rows.find((row) => row.key === key && row.period === period)?.count
  );

const sumFor = (rows: BucketRow[], key: string, period: string) =>
  rows
    .filter((row) => row.key === key && row.period === period)
    .reduce((total, row) => total + usageBucketCount(row.count), 0);

const eventContextFor = (event: ProviderErrorEventRow | undefined) => {
  if (!event) return "No event-level diagnostic was retained for this failure.";
  const retryability =
    event.retryable === null
      ? "Retryability unknown"
      : event.retryable
        ? "Retryable"
        : "Not marked retryable";
  return [
    `Model: ${event.modelId || "provider-level"}.`,
    `Phase: ${event.phase}.`,
    `Time: ${event.createdAt.replace("T", " ").replace("Z", " UTC")}.`,
    `${retryability}.`,
    `Trace: ${event.traceId}.`,
  ].join(" ");
};

const sumInternalCost = (
  rows: ProviderDailyUsageRow[],
  provider: AiProvider,
  from: Date,
  to?: Date
) =>
  rows
    .filter(
      (row) =>
        row.provider === provider &&
        row.source === "internal" &&
        row.date.getTime() >= from.getTime() &&
        (!to || row.date.getTime() < to.getTime())
    )
    .reduce((total, row) => total + row.estimatedCostMicroUsd, 0);

const sumProviderReportedCost = (
  rows: ProviderDailyUsageRow[],
  provider: AiProvider,
  from: Date
) => {
  const providerRows = rows.filter(
    (row) =>
      row.provider === provider &&
      row.source === "provider_api" &&
      row.date.getTime() >= from.getTime()
  );
  if (providerRows.length === 0) return null;
  return providerRows
    .reduce((sum, row) => sum + (row.providerReportedCostMicroUsd || 0), 0);
};

const latestUsageSyncAt = (rows: ProviderDailyUsageRow[], provider: AiProvider) =>
  rows
    .filter((row) => row.provider === provider && row.source === "provider_api" && row.syncedAt)
    .sort((a, b) => (b.syncedAt?.getTime() || 0) - (a.syncedAt?.getTime() || 0))[0]
    ?.syncedAt?.toISOString() || null;

const usageSourceFor = (
  internalCost: number,
  providerReportedCost: number | null
): ProviderHealthRow["usageSource"] => {
  if (internalCost > 0 && providerReportedCost !== null) return "internal+provider_api";
  if (internalCost > 0) return "internal";
  if (providerReportedCost !== null) return "provider_api";
  return "manual";
};

const configuredTierLimit = (tier: ModelTier) =>
  ({
    Free: process.env.CHAT_FREE_TIER_COST_MICROUSD_PER_DAY || "shared",
    Pro: process.env.CHAT_PRO_TIER_COST_MICROUSD_PER_DAY || "shared",
    Max: process.env.CHAT_MAX_TIER_COST_MICROUSD_PER_DAY || "shared",
  })[tier];

export const getProviderHealthDashboard = async (
  options: { includeErrorEvents?: boolean } = {}
): Promise<ProviderHealthDashboard> => {
  const now = new Date();
  const dayStart = periodStart("day", now);
  const monthStart = periodStart("month", now);
  const fiveMinuteStart = periodStart("five-minute", now);
  const healthWindowStart = new Date(
    fiveMinuteStart.getTime() -
      (PROVIDER_HEALTH_WINDOW_MINUTES - 5) * 60 * 1_000
  );
  const [
    rawBucketRows,
    usageRows,
    errorEvents,
    excludedHealthEvents,
    runtimeModels,
    healthStateRows,
  ] = await Promise.all([
    prisma.chatUsageBucket.findMany({
      where: {
        OR: [
          { period: "provider-health-day", periodStart: dayStart },
          {
            period: "provider-health-5m",
            periodStart: { gte: healthWindowStart, lte: fiveMinuteStart },
          },
          { period: "provider-error-day", periodStart: dayStart },
          { period: "provider-cost-month", periodStart: monthStart },
          { period: "provider-cost-day", periodStart: dayStart },
          { period: "model-health-5m", periodStart: fiveMinuteStart },
          { period: "model-error-5m", periodStart: fiveMinuteStart },
        ],
      },
      select: {
        key: true,
        period: true,
        count: true,
        updatedAt: true,
      },
    }),
    prisma.providerDailyUsage.findMany({
      where: {
        provider: { in: MONITORED_PROVIDERS },
        date: { gte: monthStart },
      },
      select: {
        provider: true,
        source: true,
        date: true,
        requestCount: true,
        inputTokens: true,
        outputTokens: true,
        estimatedCostMicroUsd: true,
        providerReportedCostMicroUsd: true,
        syncedAt: true,
      },
    }),
    options.includeErrorEvents
      ? prisma.providerErrorEvent.findMany({
          where: {
            provider: { in: MONITORED_PROVIDERS },
            createdAt: { gte: dayStart },
          },
          orderBy: { createdAt: "desc" },
          take: 200,
        })
      : prisma.providerErrorEvent.findMany({
          where: {
            provider: { in: MONITORED_PROVIDERS },
            createdAt: { gte: healthWindowStart },
          },
          orderBy: { createdAt: "desc" },
          take: 50,
        }),
    prisma.providerErrorEvent.findMany({
      where: {
        createdAt: { gte: dayStart },
        diagnosticCode: {
          in: Array.from(NON_PROVIDER_HEALTH_DIAGNOSTIC_CODES),
        },
      },
      select: {
        provider: true,
        modelId: true,
        createdAt: true,
      },
    }),
    getRuntimeModels(),
    prisma.providerHealthState.findMany({
      where: { provider: { in: MONITORED_PROVIDERS } },
      select: {
        provider: true,
        lastSuccessAt: true,
        lastFailureAt: true,
        consecutiveFailures: true,
        lastProbeSuccessAt: true,
        lastProbeFailureAt: true,
        consecutiveProbeFailures: true,
        lastVerificationSuccessAt: true,
        lastVerificationFailureAt: true,
        lastRecoveryAt: true,
      },
    }),
  ]);
  const healthStateByProvider = new Map(
    healthStateRows.map((row) => [row.provider, row])
  );

  const [balanceEntries, creditByProvider, billingByProvider] = await Promise.all([
    Promise.all(
      MONITORED_PROVIDERS.map(async (provider) => [
        provider,
        await automaticBalanceFor(provider),
      ] as const)
    ),
    getProviderCreditSummaries(MONITORED_PROVIDERS),
    getProviderBillingProfiles(MONITORED_PROVIDERS),
  ]);
  // ChatUsageBucket."count" is a BigInt column (it also carries micro-USD cost
  // guardrails); every reader below works in plain numbers.
  const rows = rawBucketRows.map((row) => ({
    ...row,
    count: usageBucketCount(row.count),
  }));
  const balanceByProvider = new Map(balanceEntries);

  const providers: ProviderHealthRow[] = MONITORED_PROVIDERS.map((provider) => {
    const successKey = `provider:${provider}:success`;
    const failureKey = `provider:${provider}:failure`;
    const successCount24h = countFor(rows, successKey, "provider-health-day");
    const excludedFailureCount24h = excludedHealthEvents.filter(
      (event) => event.provider === provider
    ).length;
    const failureCount24h = Math.max(
      0,
      countFor(rows, failureKey, "provider-health-day") -
        excludedFailureCount24h
    );
    const total = successCount24h + failureCount24h;
    const successRate24h = total > 0 ? Math.round((successCount24h / total) * 1000) / 10 : null;
    const windowSuccessCount = sumFor(rows, successKey, "provider-health-5m");
    const windowFailureCount = sumFor(rows, failureKey, "provider-health-5m");
    const consecutiveSuccesses = countFor(
      rows,
      `provider:${provider}:recovery-successes`,
      "provider-health-day"
    );
    const failureHealth = evaluateProviderFailureHealth({
      successCount: windowSuccessCount,
      failureCount: windowFailureCount,
      consecutiveSuccesses,
      recoverySuccesses: PROVIDER_HEALTH_RECOVERY_SUCCESSES,
    });
    const providerErrorRows = rows.filter((row) => {
      const prefix = `provider:${provider}:error:`;
      return (
        row.key.startsWith(prefix) &&
        !isNonProviderHealthDiagnostic(row.key.slice(prefix.length))
      );
    });
    const recentError = latestFor(providerErrorRows, `provider:${provider}:error:`);
    const recentErrorCode = recentError?.key.split(":error:")[1] || null;
    const recentErrors = providerErrorRows
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
      .slice(0, 4)
      .map((row) => ({
        code: row.key.split(":error:")[1] || "UNKNOWN",
        count: usageBucketCount(row.count),
        updatedAt: row.updatedAt.toISOString(),
        explanation: errorExplanationFor(row.key.split(":error:")[1] || "UNKNOWN"),
      }));
    const recentErrorEvents: ProviderErrorEventRow[] = errorEvents
      .filter(
        (event) =>
          event.provider === provider &&
          !isNonProviderHealthDiagnostic(event.diagnosticCode)
      )
      .map((event) => ({
        id: event.id,
        provider,
        modelId: event.modelId,
        phase: event.phase,
        diagnosticCode: event.diagnosticCode,
        traceId: event.traceId,
        errorName: event.errorName,
        errorCode: event.errorCode,
        httpStatus: event.httpStatus,
        retryable: event.retryable,
        message: event.message,
        createdAt: event.createdAt.toISOString(),
      }));
    const latestHealthFailureEvent = recentErrorEvents.find(
      (event) =>
        new Date(event.createdAt).getTime() >= healthWindowStart.getTime() &&
        !isEmptyResponseDiagnostic(event.diagnosticCode)
    );
    const latestEmptyResponseEvent = recentErrorEvents.find(
      (event) =>
        new Date(event.createdAt).getTime() >= healthWindowStart.getTime() &&
        isEmptyResponseDiagnostic(event.diagnosticCode)
    );
    const internalMonthCost = sumInternalCost(usageRows, provider, monthStart);
    const bucketMonthCost = countFor(rows, `provider:${provider}`, "provider-cost-month");
    const monthCostMicroUsd = internalMonthCost || bucketMonthCost;
    const todayCostMicroUsd =
      sumInternalCost(usageRows, provider, dayStart, new Date(dayStart.getTime() + 86_400_000)) ||
      countFor(rows, `provider:${provider}`, "provider-cost-day");
    const providerReportedMonthCostMicroUsd = sumProviderReportedCost(
      usageRows,
      provider,
      monthStart
    );
    const usageVariancePercent =
      providerReportedMonthCostMicroUsd && providerReportedMonthCostMicroUsd > 0
        ? Math.round(
            ((monthCostMicroUsd - providerReportedMonthCostMicroUsd) /
              providerReportedMonthCostMicroUsd) *
              1000
          ) / 10
        : null;
    const monthlyBudgetConfig = providerMonthlyBudgetConfig(provider);
    const monthBudgetMicroUsd = monthlyBudgetConfig.amountMicroUsd;
    const dayBudgetMicroUsd = providerDailyBudgetMicroUsd(provider);
    const budgetUsagePercent =
      monthBudgetMicroUsd > 0
        ? Math.min(999, Math.round((monthCostMicroUsd / monthBudgetMicroUsd) * 1000) / 10)
        : 0;
    const automaticBalance = balanceByProvider.get(provider) ?? null;
    const automaticBalanceUsd =
      automaticBalance?.currency === "USD" ? automaticBalance.amount : null;
    const credit = creditByProvider.get(provider)!;
    const creditRemainingPercent = providerCreditRemainingPercent(credit);
    const creditAlertLevel = providerCreditAlertLevel(creditRemainingPercent);
    const billingProfile = billingByProvider.get(provider)!;
    const billingBasisMicroUsd =
      providerReportedMonthCostMicroUsd ?? monthCostMicroUsd;
    const nextMonthStart = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)
    );
    const elapsedMonthFraction = Math.max(
      (now.getTime() - monthStart.getTime()) /
        (nextMonthStart.getTime() - monthStart.getTime()),
      1 / 31
    );
    const projectedMonthEndMicroUsd = Math.round(
      billingBasisMicroUsd / elapsedMonthFraction
    );
    const providerBillingLimitMicroUsd = billingProfile.monthlyLimitMicroUsd;
    const providerBillingHeadroomMicroUsd =
      providerBillingLimitMicroUsd === null
        ? null
        : providerBillingLimitMicroUsd - billingBasisMicroUsd;
    const internalBudgetHeadroomMicroUsd =
      monthBudgetMicroUsd - billingBasisMicroUsd;
    const expectedEffectiveCeilingMicroUsd =
      providerBillingLimitMicroUsd === null
        ? monthBudgetMicroUsd
        : Math.min(providerBillingLimitMicroUsd, monthBudgetMicroUsd);
    const expectedEffectiveHeadroomMicroUsd =
      expectedEffectiveCeilingMicroUsd - billingBasisMicroUsd;
    const limitAlignment =
      providerBillingLimitMicroUsd === null
        ? "provider_not_configured" as const
        : providerBillingLimitMicroUsd < monthBudgetMicroUsd
          ? "provider_lower" as const
          : providerBillingLimitMicroUsd > monthBudgetMicroUsd
            ? "tomverse_lower" as const
            : "aligned" as const;
    const databaseEstimatedBalanceUsd =
      credit.estimatedBalanceMicroUsd === null
        ? null
        : credit.estimatedBalanceMicroUsd / 1_000_000;
    const environmentManualBalanceUsd = balanceUsdFor(provider);
    const balanceUsd =
      automaticBalanceUsd ??
      databaseEstimatedBalanceUsd ??
      environmentManualBalanceUsd;
    const balanceAmount = automaticBalance?.amount ?? balanceUsd;
    const balanceCurrency = automaticBalance?.currency ?? "USD";
    const providerModels = runtimeModels.filter(
      (model) => model.provider === provider && !model.catalogDeleted
    );
    // Most recent recorded HTTP status per model, so an incident is classified
    // from the structured status the provider actually returned rather than
    // from pattern-matching its diagnostic string. recentErrorEvents is
    // already newest-first, so the first hit per model is the latest one.
    const modelEventHttpStatus = new Map<string, number | null>();
    for (const event of recentErrorEvents) {
      if (!event.modelId || modelEventHttpStatus.has(event.modelId)) continue;
      modelEventHttpStatus.set(event.modelId, event.httpStatus);
    }
    const modelIncidents = providerModels
      .map((model) => {
        const failure = latestFor(rows, `model:${model.id}:failure`);
        const modelErrorPrefix = `model:${model.id}:error:`;
        const recentError = latestFor(
          rows.filter(
            (row) =>
              row.key.startsWith(modelErrorPrefix) &&
              !isNonProviderHealthDiagnostic(
                row.key.slice(modelErrorPrefix.length)
              )
          ),
          modelErrorPrefix
        );
        const excludedFailureCount5m = excludedHealthEvents.filter(
          (event) =>
            event.modelId === model.id && event.createdAt >= fiveMinuteStart
        ).length;
        const failureCount5m =
          failure?.period === "model-health-5m"
            ? Math.max(
                0,
                usageBucketCount(failure.count) - excludedFailureCount5m
              )
            : 0;
        if (failureCount5m <= 0) return null;
        const recentErrorCode = recentError?.key.split(":error:")[1] || null;
        // STG-R002: the deciding fix for cross-model contamination. A 400
        // rejection of perplexity/sonar-deep-research says the request we
        // built was malformed; it is not evidence that perplexity/sonar
        // cannot answer. Only failures whose category is provider-wide
        // (credentials, billing, rate limiting, 5xx, network) escalate.
        const failureScope = classifyProviderFailure({
          diagnosticCode: recentErrorCode,
          httpStatus: modelEventHttpStatus.get(model.id) ?? null,
        });
        return {
          modelId: model.id,
          modelName: model.name,
          failureCount5m,
          recentErrorCode,
          updatedAt: (failure || recentError)?.updatedAt.toISOString() || now.toISOString(),
          scope: isProviderScopedFailureCategory(failureScope.category)
            ? ("provider" as const)
            : ("model" as const),
        };
      })
      .filter((item): item is NonNullable<typeof item> => Boolean(item))
      .sort((a, b) => b.failureCount5m - a.failureCount5m)
      .slice(0, 5);
    const apiKeyConfigured = PROVIDER_API_KEY_ENV[provider].some((key) => !!process.env[key]);
    const latestHealthCode =
      latestHealthFailureEvent?.diagnosticCode || "UNKNOWN";
    const status: ProviderHealthStatus =
      !apiKeyConfigured ||
      automaticBalance?.available === false ||
      budgetUsagePercent >= 100 ||
      failureHealth.outage
        ? "outage"
        : failureHealth.limited || budgetUsagePercent >= 80
          ? "limited"
          : "available";
    const statusReasons: ProviderStatusReason[] = [];
    if (status === "outage") {
      if (!apiKeyConfigured) {
        statusReasons.push({
          code: "API_KEY_MISSING",
          title: "API key is not configured",
          detail: "No configured provider API key was detected, so requests cannot be sent.",
        });
      }
      if (automaticBalance?.available === false) {
        statusReasons.push({
          code: "PROVIDER_BALANCE_UNAVAILABLE",
          title: "Provider balance is unavailable",
          detail:
            "The provider balance API reports that the account cannot currently fund inference requests.",
        });
      }
      if (budgetUsagePercent >= 100) {
        statusReasons.push({
          code: "MONTHLY_BUDGET_EXHAUSTED",
          title: "Internal monthly budget reached 100%",
          detail: `Estimated usage is ${budgetUsagePercent}% of the configured monthly budget.`,
        });
      }
      if (failureHealth.outage) {
        statusReasons.push({
          code: "FAILURE_OUTAGE_THRESHOLD",
          title: "Provider failure threshold reached",
          detail: `${windowFailureCount} of ${failureHealth.totalCount} calls failed in the last ${PROVIDER_HEALTH_WINDOW_MINUTES} minutes (${failureHealth.failureRatePercent}%). Outage requires at least 5 failures and an 80% failure rate. Latest code: ${latestHealthCode}. ${errorExplanationFor(latestHealthCode)} ${eventContextFor(latestHealthFailureEvent)}`,
        });
      }
    } else if (status === "limited") {
      if (failureHealth.limited) {
        statusReasons.push({
          code: "RECENT_PROVIDER_FAILURES",
          title: "Recent provider failure rate is elevated",
          detail: `${windowFailureCount} of ${failureHealth.totalCount} calls failed in the last ${PROVIDER_HEALTH_WINDOW_MINUTES} minutes (${failureHealth.failureRatePercent}%). Limited requires at least 5 samples, 3 failures, and a 50% failure rate. Latest code: ${latestHealthCode}. ${errorExplanationFor(latestHealthCode)} ${eventContextFor(latestHealthFailureEvent)}`,
        });
      }
      if (budgetUsagePercent >= 80) {
        statusReasons.push({
          code: "MONTHLY_BUDGET_WARNING",
          title: "Internal monthly budget is above 80%",
          detail: `Estimated usage is ${budgetUsagePercent}% of the configured monthly budget.`,
        });
      }
    } else {
      if (failureHealth.recovered && windowFailureCount > 0) {
        statusReasons.push({
          code: "PROVIDER_RECOVERED_AFTER_SUCCESSES",
          title: "Provider recovered after successful calls",
          detail: `${consecutiveSuccesses} consecutive successful calls restored Available status before the ${PROVIDER_HEALTH_WINDOW_MINUTES}-minute health window expired.`,
        });
      } else if (windowFailureCount > 0) {
        statusReasons.push({
          code: "FAILURES_BELOW_HEALTH_THRESHOLD",
          title: "Failures remain below the provider limiting threshold",
          detail: `${windowFailureCount} of ${failureHealth.totalCount} calls failed in the last ${PROVIDER_HEALTH_WINDOW_MINUTES} minutes (${failureHealth.failureRatePercent}%). Available status is retained until there are at least 5 samples, 3 failures, and a 50% failure rate. Latest code: ${latestHealthCode}. ${eventContextFor(latestHealthFailureEvent)}`,
        });
      }
      if (latestEmptyResponseEvent) {
        statusReasons.push({
          code: "MODEL_TRANSIENT_EMPTY_RESPONSE",
          title: "A model returned an empty response",
          detail: `${errorExplanationFor(latestEmptyResponseEvent.diagnosticCode)} ${eventContextFor(latestEmptyResponseEvent)}`,
        });
      }
      if (statusReasons.length === 0) {
        statusReasons.push({
          code: "HEALTHY",
          title: "No limiting condition is active",
          detail: `The API key is configured, the recent ${PROVIDER_HEALTH_WINDOW_MINUTES}-minute failure policy is clear, and internal budget usage is below 80%.`,
        });
      }
    }
    const alertLevel =
      budgetUsagePercent >= 95
        ? "95"
        : budgetUsagePercent >= 80
          ? "80"
          : budgetUsagePercent >= 50
            ? "50"
            : "none";

    // lastSuccessAt/lastFailureAt come from the durable per-provider
    // heartbeat (ProviderHealthState), not the day/5-minute buckets used
    // above for the window failure-rate policy -- those buckets reset on
    // their own schedule and would otherwise make a provider that simply
    // hasn't been called yet today look identical to one with zero success
    // history ever, or hide a success from a few hours ago at a day
    // boundary. This is the single source of truth the public status page's
    // freshness check reads from.
    const healthState = healthStateByProvider.get(provider) ?? null;
    const consecutiveFailures = healthState?.consecutiveFailures ?? 0;
    const consecutiveProbeFailures = healthState?.consecutiveProbeFailures ?? 0;
    const freshnessMinutes = publicStatusFreshnessMinutesFor(provider);
    const publicStatusResult = evaluatePublicProviderStatus({
      now,
      lastSuccessAt: healthState?.lastSuccessAt ?? null,
      lastFailureAt: healthState?.lastFailureAt ?? null,
      freshnessMinutes,
      internalStatus: status,
      consecutiveFailures,
      incidentConsecutiveFailureThreshold: INCIDENT_CONSECUTIVE_FAILURE_THRESHOLD,
      // STG-R002: only a model incident whose cause is provider-wide can
      // escalate the provider. Previously any model failing three times in
      // five minutes marked the whole provider as an incident, which is how a
      // single deep-research model's HTTP 400s made every Perplexity model
      // report unavailable. Model-scoped incidents still block that model --
      // see /api/models/status, which applies them per model.
      hasActiveModelIncident: modelIncidents.some(
        (incident) => incident.failureCount5m >= 3 && incident.scope === "provider"
      ),
      lastProbeSuccessAt: healthState?.lastProbeSuccessAt ?? null,
      lastProbeFailureAt: healthState?.lastProbeFailureAt ?? null,
      consecutiveProbeFailures,
      probeIncidentConsecutiveFailureThreshold: PROBE_INCIDENT_CONSECUTIVE_FAILURE_THRESHOLD,
      lastVerificationSuccessAt: healthState?.lastVerificationSuccessAt ?? null,
      lastVerificationFailureAt: healthState?.lastVerificationFailureAt ?? null,
    });

    return {
      provider,
      displayName: PROVIDER_DISPLAY_NAMES[provider],
      apiKeyConfigured,
      status,
      statusReasons,
      successCount24h,
      failureCount24h,
      successRate24h,
      healthWindowMinutes: PROVIDER_HEALTH_WINDOW_MINUTES,
      windowSuccessCount,
      windowFailureCount,
      windowFailureRatePercent: failureHealth.failureRatePercent,
      consecutiveSuccesses,
      recentErrorCode,
      recentErrors,
      recentErrorEvents,
      lastSuccessAt: healthState?.lastSuccessAt?.toISOString() ?? null,
      lastFailureAt: healthState?.lastFailureAt?.toISOString() ?? null,
      consecutiveFailures,
      lastProbeSuccessAt: healthState?.lastProbeSuccessAt?.toISOString() ?? null,
      lastProbeFailureAt: healthState?.lastProbeFailureAt?.toISOString() ?? null,
      consecutiveProbeFailures,
      publicStatus: publicStatusResult.status,
      publicStatusReasonCode: publicStatusResult.reasonCode,
      publicStatusReasonText: publicStatusResult.reasonText,
      publicStatusIsFresh: publicStatusResult.isFresh,
      publicStatusFreshnessMinutes: publicStatusResult.freshnessMinutes,
      todayCostMicroUsd,
      monthCostMicroUsd,
      providerReportedMonthCostMicroUsd,
      usageVariancePercent,
      usageSource: usageSourceFor(monthCostMicroUsd, providerReportedMonthCostMicroUsd),
      lastUsageSyncAt: latestUsageSyncAt(usageRows, provider),
      monthBudgetMicroUsd,
      dayBudgetMicroUsd,
      budgetUsagePercent,
      balanceUsd,
      balanceAmount,
      balanceCurrency,
      balanceAvailable: automaticBalance?.available ?? null,
      balanceGrantedAmount: automaticBalance?.grantedAmount ?? null,
      balanceToppedUpAmount: automaticBalance?.toppedUpAmount ?? null,
      balanceSource:
        automaticBalance !== null
          ? "api"
          : databaseEstimatedBalanceUsd !== null
            ? "db_estimate"
            : environmentManualBalanceUsd !== null
              ? "env_manual"
              : "unavailable",
      credit,
      creditRemainingPercent,
      creditAlertLevel,
      billingProfile,
      projectedMonthEndMicroUsd,
      internalBudgetSource: monthlyBudgetConfig.source,
      providerBillingHeadroomMicroUsd,
      internalBudgetHeadroomMicroUsd,
      expectedEffectiveCeilingMicroUsd,
      expectedEffectiveHeadroomMicroUsd,
      limitAlignment,
      alertLevel,
      fallback: PROVIDER_FALLBACKS[provider],
      modelIncidents,
      lastVerificationSuccessAt:
        healthState?.lastVerificationSuccessAt?.toISOString() ?? null,
      lastVerificationFailureAt:
        healthState?.lastVerificationFailureAt?.toISOString() ?? null,
      lastRecoveryAt: healthState?.lastRecoveryAt?.toISOString() ?? null,
      verificationModelId: getVerificationModelFor(provider)?.id ?? null,
    };
  });

  // AUD-R001: best-effort -- a failure here must never break the whole
  // dashboard over a secondary operational metric.
  const probeCostTodayMicroUsd = await getProbeUsageCostTodayMicroUsd(now).catch(
    () => 0
  );

  return {
    generatedAt: now.toISOString(),
    providers,
    tierLimits: {
      Free: configuredTierLimit("Free"),
      Pro: configuredTierLimit("Pro"),
      Max: configuredTierLimit("Max"),
    },
    notificationChannels: {
      email: !!process.env.ADMIN_ALERT_EMAIL,
      slack: !!process.env.SLACK_WEBHOOK_URL,
      discord: !!process.env.DISCORD_WEBHOOK_URL,
    },
    probeCostTodayMicroUsd,
    probeCostCapMicroUsd: probeDailyCostCapMicroUsd(),
  };
};
