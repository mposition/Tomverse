import { z } from "zod";
import { isSecretPath } from "../../../tomverse-cli/src/workspace.js";
import type { CliApproval } from "./provider-cli-exec";
import type { GhRunner } from "./github-cli";

/**
 * A file or folder of a GitHub repository, read by Desktop with the person's own `gh` sign-in on this computer: a private
 * repository the person can see included. It is a GET of one contents path, never a write, and Desktop never holds a token:
 * `gh` reads its own saved sign-in. Every CLI asks for it the same way (a tomverse-project block, or a plain `gh api` read
 * command that the host answers instead of the shell), so Codex, whose sandbox has no network, can read one too.
 */
const repo = z.string().max(141).regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/)
  .refine((value) => ![".", ".."].includes(value.split("/")[1]!));
const path = z.string().min(1).max(512).regex(/^[^\0-\x1f?#\\]+$/)
  .refine((value) => value.split("/").every((part) => part && part !== "." && part !== "..") && !isSecretPath(value));
const ref = z.string().max(200).regex(/^[A-Za-z0-9_][A-Za-z0-9_./-]*$/).refine((value) => !value.includes("..") && !value.endsWith(".lock"));
export const githubRead = z.object({ kind: z.literal("github"), repo, path, ref: ref.optional() }).strict();
export type GithubRead = z.infer<typeof githubRead>;

export const githubReadGuidance = 'To read a file or folder of a GitHub repository (a private one the person can access included, for example a github.com/OWNER/REPO/blob/REF/PATH link), end the pass with just a fenced tomverse-project JSON block: {"kind":"github","repo":"OWNER/REPO","path":"docs/file.md","ref":"main"}. Desktop reads it with this computer\'s own gh sign-in, after the person approves when the permission mode asks, and returns the content in this turn. Use it instead of gh in the shell. Never ask the person for a token or to copy the file.';

export const githubReadSummary = (read: GithubRead) => `github.com/${read.repo}/${read.path}${read.ref ? "@" + read.ref : ""}`;

/** The one `gh` call a read is: a GET of the contents path, the raw file for a file and the listing for a folder. */
export function githubReadArgs(read: GithubRead): string[] {
  const contents = read.path.split("/").map(encodeURIComponent).join("/");
  return ["api", "--method", "GET", "-H", "Accept: application/vnd.github.raw", `repos/${read.repo}/contents/${contents}${read.ref ? "?ref=" + encodeURIComponent(read.ref) : ""}`];
}

const OUTPUT_LIMIT = 64 * 1024;

/** The read's result for the model, as JSON. `gh`'s own error text never passes: only a fixed reason by kind. */
export async function readGithubFile(run: GhRunner | null, read: GithubRead): Promise<string> {
  const source = { repo: read.repo, path: read.path, ...(read.ref ? { ref: read.ref } : {}) };
  if (!run) return JSON.stringify({ ...source, error: "The GitHub CLI (gh) is not installed on this computer, so Desktop cannot read GitHub. Tell the person." });
  const result = await run(githubReadArgs(read), { timeoutMs: 30_000 });
  if (result.code === 0) {
    const truncated = result.stdout.length > OUTPUT_LIMIT;
    return JSON.stringify({ ...source, content: result.stdout.slice(0, OUTPUT_LIMIT), ...(truncated ? { truncated: true } : {}) });
  }
  const detail = result.stderr.toLowerCase();
  const error = result.code === null ? "The GitHub CLI (gh) could not start on this computer."
    : /gh auth login|not logged|authentication|http 401|bad credentials/.test(detail)
      ? "The GitHub CLI on this computer is not signed in to github.com. Ask the person to run gh auth login in their own terminal, then try again."
      : /http 404|not found/.test(detail) ? "Not found, or the GitHub account signed in on this computer cannot see it. Check the repository, path and ref."
      : /http 403|rate limit/.test(detail) ? "GitHub refused the read (HTTP 403 or a rate limit)."
      : "Desktop could not read this from GitHub.";
  return JSON.stringify({ ...source, error });
}

const acceptRaw = /^Accept:\s*application\/vnd\.github(?:\.v3)?\.raw(?:\+json)?$/i;

/**
 * A plain `gh api` read of one contents path in a shell request, answered by the host instead of the shell. Anything else
 * (another endpoint, a method other than GET, a field, a pipe or a shell operator) is not a read and keeps its normal approval.
 */
export function githubReadForShell(approval: CliApproval): GithubRead | null {
  if ((approval.tool !== "Bash" && approval.tool !== "PowerShell") || typeof approval.input.command !== "string") return null;
  const command = approval.input.command.trim();
  if (command.length > 1024 || /[;&|`$<>()\n\r]/.test(command)) return null;
  const words = command.match(/"[^"]*"|'[^']*'|\S+/g)?.map((word) => /^(["']).*\1$/.test(word) ? word.slice(1, -1) : word) ?? [];
  if (!/^gh(?:\.exe)?$/i.test(words[0] ?? "") || words[1] !== "api") return null;
  let endpoint: string | undefined;
  for (let index = 2; index < words.length; index++) {
    const word = words[index]!;
    if (word === "-H" || word === "--header") { if (!acceptRaw.test(words[++index] ?? "")) return null; continue; }
    if (word === "-X" || word === "--method") { if ((words[++index] ?? "").toUpperCase() !== "GET") return null; continue; }
    if (word.startsWith("-") || endpoint !== undefined) return null;
    endpoint = word;
  }
  const match = /^\/?repos\/([^/]+\/[^/]+)\/contents\/([^?]+)(?:\?ref=([^&]+))?$/.exec(endpoint ?? "");
  if (!match) return null;
  try {
    return githubRead.safeParse({ kind: "github", repo: match[1], path: decodeURIComponent(match[2]!), ...(match[3] ? { ref: decodeURIComponent(match[3]) } : {}) }).data ?? null;
  } catch { return null; }
}
