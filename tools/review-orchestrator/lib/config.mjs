import { REVIEW_PLANS, isReviewPlan } from "./plan.mjs";
import { amuxUsageEndpoint } from "./amux-usage.mjs";
import { readJson } from "./fsutil.mjs";
import { isName } from "./assign.mjs";
import { STATUS_REPORT_SECRET_ENV } from "./status-report.mjs";

const DEFAULT_CONFIG_PATH = "/etc/review-orchestrator/config.json";

// Internal development flow (owner decisions 2026-11-15 and 2026-11-16): generous
// bounds, no queue length cap, and a review that fails or times out is tried
// again by another reviewer, not ended as unknown. The only size bounds left
// protect this host: disk for a pushed change, memory for a reviewer's answer.
const GIB = 1024 * 1024 * 1024;

const DEFAULTS = {
  timeoutSeconds: 7200,
  waitMaxSeconds: 540,
  // One generous value for what a change may weigh on disk (the bundle on the
  // wire, then its objects after decompression: a small bundle can carry a blob
  // that inflates to gigabytes in the worktree). Not a model limit: the
  // reviewer reads the diff from its checkout, not from the prompt.
  maxBundleBytes: GIB,
  maxChangeBytes: GIB,
  // A reviewer's answer is held in memory. No model writes this much (output
  // token caps are well under 1 MiB of text), so past it the CLI is running
  // away and the review goes to another vendor.
  maxOutputBytes: 8 * 1024 * 1024,
  maxStderrBytes: 1024 * 1024,
  retentionDays: 365,
  // A base must be in the history of one of these protected branches: the
  // reviewer's instruction files come from the base, so a base the submitter
  // pushed to any other branch could carry instructions of its own.
  trustedBaseRefs: ["refs/heads/develop", "refs/heads/main"],
  pollMs: 2000,
};

/**
 * Glob to RegExp for `contractPaths`: `**` spans directories, `*` stays in one
 * segment. Nothing else is special.
 */
export function globToRegExp(glob) {
  let source = "";
  for (let i = 0; i < glob.length; i += 1) {
    const char = glob[i];
    if (char === "*" && glob[i + 1] === "*") {
      source += ".*";
      i += 1;
    } else if (char === "*") {
      source += "[^/]*";
    } else {
      source += char.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
    }
  }
  return new RegExp(`^${source}$`);
}

/**
 * `statusSnapshot` is optional: { dir }. The daemon writes a content-free
 * snapshot.json into `dir` once a minute for the separate status sender. It
 * takes no URL and no secret, because the review account holds no credential
 * for the app, and no interval, because the sender's staleness rule depends on
 * it (lib/status-report.mjs).
 */
function statusSnapshotProblem(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return "an object with dir";
  const unknown = Object.keys(value).filter((key) => key !== "dir");
  if (unknown.length > 0) return `unknown field ${unknown[0]}`;
  if (typeof value.dir !== "string" || !value.dir.startsWith("/") || value.dir.split("/").includes("..")) {
    return "dir must be an absolute path";
  }
  return null;
}

/**
 * Validated configuration. Fails closed: an enabled provider without a known
 * vendor or without a command is a configuration error, not a provider that
 * silently never runs.
 */
export function validateConfig(raw) {
  const errors = [];
  const config = { ...DEFAULTS, ...raw };
  if (typeof config.stateDir !== "string" || config.stateDir === "") errors.push("stateDir");
  if (!config.repos || typeof config.repos !== "object") errors.push("repos");
  for (const [name, repo] of Object.entries(config.repos ?? {})) {
    if (!isName(name)) errors.push(`repos.${name}: name`);
    if (typeof repo?.url !== "string" || typeof repo?.mirror !== "string") {
      errors.push(`repos.${name}: url and mirror`);
    }
  }
  if (
    !Array.isArray(config.trustedBaseRefs) ||
    config.trustedBaseRefs.length === 0 ||
    !config.trustedBaseRefs.every((ref) => typeof ref === "string" && /^refs\/heads\/[A-Za-z0-9._/-]+$/.test(ref))
  ) {
    errors.push("trustedBaseRefs: one or more refs/heads/<branch>");
  }
  for (const key of ["maxChangeBytes", "maxStderrBytes", "retentionDays"]) {
    if (!(Number.isInteger(config[key]) && config[key] > 0)) errors.push(`${key}: positive integer`);
  }
  if (config.statusSnapshot !== undefined) {
    const problem = statusSnapshotProblem(config.statusSnapshot);
    if (problem) errors.push(`statusSnapshot: ${problem}`);
    else config.statusSnapshot = { dir: config.statusSnapshot.dir };
  }
  if (config.amuxUsageUrl !== undefined && !amuxUsageEndpoint(config.amuxUsageUrl)) {
    errors.push("amuxUsageUrl: an http(s) URL on a loopback host");
  }
  // AMUX's https is verified against its own self-signed certificate, never
  // read unverified: a copy of ~/.amux/tls/cert.pem the review account can read.
  if (config.amuxCaFile !== undefined &&
      !(typeof config.amuxCaFile === "string" && config.amuxCaFile.startsWith("/") && !config.amuxCaFile.split("/").includes(".."))) {
    errors.push("amuxCaFile: the absolute path of a copy of AMUX's certificate");
  }
  if (amuxUsageEndpoint(config.amuxUsageUrl)?.protocol === "https:" && config.amuxCaFile === undefined) {
    errors.push("amuxCaFile: an https amuxUsageUrl is verified against AMUX's certificate (~/.amux/tls/cert.pem)");
  }
  if (!Array.isArray(config.providers) || config.providers.length === 0) errors.push("providers");
  const ids = new Set();
  for (const provider of config.providers ?? []) {
    const label = `providers.${provider?.id}`;
    if (!isName(provider?.id) || ids.has(provider.id)) errors.push(`${label}: id`);
    ids.add(provider?.id);
    // The status-report secret belongs to the sender's own account. A reviewer
    // reads the change under review, which could ask it to print its environment.
    if (Array.isArray(provider?.passEnv) && provider.passEnv.includes(STATUS_REPORT_SECRET_ENV)) {
      errors.push(`${label}: passEnv must not carry ${STATUS_REPORT_SECRET_ENV}`);
    }
    if (provider?.enabled !== true) continue;
    if (!isName(provider.vendor) || provider.vendor === "unknown") {
      errors.push(`${label}: an enabled provider needs a measured vendor`);
    }
    if (typeof provider.command !== "string" || !Array.isArray(provider.args)) {
      errors.push(`${label}: command and args`);
    }
    if (provider.priority !== undefined && !(Number.isInteger(provider.priority) && provider.priority >= 0)) {
      errors.push(`${label}: priority must be a non-negative integer`);
    }
    if (provider.quotaProbe !== undefined && !["amux", "claude", "codex", "cursor", "copilot", "antigravity", "plan", "manual"].includes(provider.quotaProbe)) {
      errors.push(`${label}: quotaProbe must be amux, claude, codex, cursor, copilot, antigravity or manual`);
    }
    // Spending prepaid credit is the operator's switch, and only Codex reports it.
    if (provider.useCredits !== undefined && (provider.useCredits !== true && provider.useCredits !== false ||
        !["amux", "codex"].includes(provider.quotaProbe))) {
      errors.push(`${label}: useCredits is true or false, with quotaProbe amux or codex`);
    }
    if (provider.quotaGroups !== undefined && (provider.quotaProbe !== "antigravity" ||
        !Array.isArray(provider.quotaGroups) || provider.quotaGroups.length === 0 || provider.quotaGroups.length > 8 ||
        provider.quotaGroups.some((name) => typeof name !== "string" || name.trim() === "" || name.length > 100))) {
      errors.push(`${label}: quotaGroups names 1-8 agy usage groups, with quotaProbe antigravity`);
    }
    if (provider.io !== undefined && provider.io !== "antigravity-stream-json") {
      errors.push(`${label}: io must be antigravity-stream-json`);
    }
    // agy reads the prompt as an event on stdin; a prompt file would go unread.
    if (provider.io !== undefined && Array.isArray(provider.args) &&
        provider.args.some((arg) => arg.includes("{promptFile}") || arg.includes("{promptDir}"))) {
      errors.push(`${label}: io providers take the prompt on stdin, not {promptFile}`);
    }
    if (provider.quotaProbe === "amux" && !amuxUsageEndpoint(config.amuxUsageUrl)) {
      errors.push(`${label}: quotaProbe amux needs amuxUsageUrl, an http(s) URL on this machine`);
    }
    if (provider.amuxProvider !== undefined && (provider.quotaProbe !== "amux" || !isName(provider.amuxProvider))) {
      errors.push(`${label}: amuxProvider names an AMUX usage provider, with quotaProbe amux`);
    }
    if (provider.quotaKey !== undefined && (provider.quotaProbe !== "copilot" ||
        typeof provider.quotaKey !== "string" || !/^[a-z][a-z0-9_]{0,63}$/.test(provider.quotaKey))) {
      errors.push(`${label}: quotaKey must name a Copilot account quota snapshot`);
    }
    if (provider.promptNote !== undefined && !(typeof provider.promptNote === "string" && provider.promptNote.length <= 4000)) {
      errors.push(`${label}: promptNote must be a string of at most 4000 characters`);
    }
    // A coding-plan reviewer (lib/plan.mjs): Claude Code on the plan's own
    // endpoint and key. Its vendor is the plan's, its key a file of the review
    // account, and its quota the plan's own read.
    if (provider.plan !== undefined || provider.planKeyFile !== undefined || provider.quotaProbe === "plan") {
      if (!isReviewPlan(provider.plan)) errors.push(`${label}: plan is zai or kimi`);
      else if (provider.vendor !== REVIEW_PLANS[provider.plan].vendor) {
        errors.push(`${label}: a ${provider.plan} plan reviewer's vendor is ${REVIEW_PLANS[provider.plan].vendor}`);
      }
      if (typeof provider.planKeyFile !== "string" || !provider.planKeyFile.startsWith("/") ||
          provider.planKeyFile.split("/").includes("..")) {
        errors.push(`${label}: planKeyFile is the absolute path of the plan key`);
      }
      if (provider.quotaProbe !== "plan") errors.push(`${label}: a plan reviewer reads its quota with quotaProbe plan`);
      if (typeof provider.model !== "string" || !/^[A-Za-z0-9._-]{1,120}$/.test(provider.model)) {
        errors.push(`${label}: a plan reviewer names its model`);
      }
      if (provider.io !== undefined || provider.passEnv?.length) {
        errors.push(`${label}: a plan reviewer takes the prompt on stdin and no extra environment`);
      }
    }
    if (provider.maxConcurrent !== undefined && !(Number.isInteger(provider.maxConcurrent) && provider.maxConcurrent >= 1)) {
      errors.push(`${label}: maxConcurrent`);
    }
  }
  config.contractPathMatchers = (config.contractPaths ?? []).map(globToRegExp);
  if (errors.length > 0) throw new Error(`config_invalid: ${errors.join("; ")}`);
  return config;
}

export function loadConfig(path = process.env.REVIEW_ORCH_CONFIG || DEFAULT_CONFIG_PATH) {
  return validateConfig(readJson(path));
}

/** Reviewer count after the contract-path floor: a contract change gets two. */
export function requiredReviewers(config, requested, files) {
  const touchesContract = files.some((file) => config.contractPathMatchers.some((re) => re.test(file)));
  return { reviewers: touchesContract ? Math.max(requested, 2) : requested, touchesContract };
}
