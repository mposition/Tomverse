import { z } from "zod";
import { isSecretPath } from "../../../tomverse-cli/src/workspace.js";
import type { CliApproval } from "./provider-cli-exec";
import type { GhRunner } from "./github-cli";

/**
 * A file or folder of a GitHub repository, read by Desktop with the person's own `gh` sign-in on this computer: a private
 * repository the person can see included. It is one read query, never a write, and Desktop never holds a token: `gh` reads
 * its own saved sign-in. Every CLI asks for it the same way (a tomverse-project block, or a plain `gh api` contents read
 * command that the host answers instead of the shell), so Codex, whose sandbox has no network, can read one too.
 */
const repo = z.string().max(141).regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/)
  .refine((value) => ![".", ".."].includes(value.split("/")[1]!));
/** A path in the repository, or "." for its root folder. */
const path = z.string().min(1).max(512).regex(/^[^\0-\x1f?#\\:]+$/)
  .refine((value) => value === "." || (value.split("/").every((part) => part && part !== "." && part !== "..") && !isSecretPath(value)));
const ref = z.string().max(200).regex(/^[A-Za-z0-9_][A-Za-z0-9_./-]*$/).refine((value) => !value.includes("..") && !value.endsWith(".lock"));
export const githubRead = z.object({ kind: z.literal("github"), repo, path, ref: ref.optional() }).strict();
export type GithubRead = z.infer<typeof githubRead>;

export const githubReadGuidance = 'To read a file or folder of a GitHub repository (a private one the person can access included, for example a github.com/OWNER/REPO/blob/REF/PATH link), end the pass with just a fenced tomverse-project JSON block: {"kind":"github","repo":"OWNER/REPO","path":"docs/file.md","ref":"main"} (path "." lists the repository root). Desktop reads it with this computer\'s own gh sign-in, after the person approves when the permission mode asks, and returns the content in this turn. Use it instead of gh in the shell. Never ask the person for a token or to copy the file.';

export const githubReadSummary = (read: GithubRead) => `github.com/${read.repo}/${read.path}${read.ref ? "@" + read.ref : ""}`;

const GIT_SYMLINK_MODE = 0o120000;
// The Git object at the path, as stored: a symlink is a blob holding its target's name, never the target's content (the REST
// contents endpoint follows an in-repository link to its target file). The parent folder's entry gives the path's mode.
const QUERY = "query($owner:String!,$name:String!,$target:String!,$parent:String!){repository(owner:$owner,name:$name){" +
  "target:object(expression:$target){__typename ...on Blob{text isBinary isTruncated} ...on Tree{entries{name path type mode}}} " +
  "parent:object(expression:$parent){...on Tree{entries{name mode}}}}}";

/** The one `gh` call a read is: a GraphQL read query, every value its own raw string field (`-f`, which never reads a file). */
export function githubReadArgs(read: GithubRead): string[] {
  const [owner, name] = read.repo.split("/") as [string, string];
  const at = (read.ref ?? "HEAD") + ":";
  const inRoot = read.path === "." ? "" : read.path;
  const parent = inRoot.includes("/") ? inRoot.slice(0, inRoot.lastIndexOf("/")) : "";
  return ["api", "graphql", "-f", "query=" + QUERY, "-f", "owner=" + owner, "-f", "name=" + name, "-f", "target=" + at + inRoot, "-f", "parent=" + at + parent];
}

const OUTPUT_LIMIT = 64 * 1024;
const treeEntries = z.array(z.object({ name: z.string(), mode: z.number() }).passthrough());
const answer = z.object({ data: z.object({ repository: z.object({
  target: z.union([
    z.object({ __typename: z.literal("Blob"), text: z.string().nullable(), isBinary: z.boolean().nullable(), isTruncated: z.boolean() }),
    z.object({ __typename: z.literal("Tree"), entries: z.array(z.object({ name: z.string(), path: z.string(), type: z.string(), mode: z.number() })) }),
    z.object({ __typename: z.string() }),
  ]).nullable(),
  parent: z.object({ entries: treeEntries.optional() }).nullable(),
}).nullable() }) });

/**
 * The read's result for the model, as JSON. A file is returned only when its folder lists it as a regular file (a symlink,
 * a submodule or anything unconfirmed is refused), and a folder lists only names a project listing would show. `withhold`
 * sees the file's text itself, before any JSON escaping. `gh`'s own error text never passes: only a fixed reason by kind.
 */
export async function readGithubFile(run: GhRunner | null, read: GithubRead,
    options: { signal?: AbortSignal; withhold?: (text: string) => boolean } = {}): Promise<string> {
  const source = { repo: read.repo, path: read.path, ...(read.ref ? { ref: read.ref } : {}) };
  const refuse = (error: string) => JSON.stringify({ ...source, error });
  const notFound = "Not found, or the GitHub account signed in on this computer cannot see it. Check the repository, path and ref.";
  if (!run) return refuse("The GitHub CLI (gh) is not installed on this computer, so Desktop cannot read GitHub. Tell the person.");
  const result = await run(githubReadArgs(read), { timeoutMs: 30_000, signal: options.signal });
  options.signal?.throwIfAborted();
  if (result.code === 0) {
    let body: z.infer<typeof answer>;
    try { body = answer.parse(JSON.parse(result.stdout)); } catch { return refuse("GitHub returned an answer Desktop could not read."); }
    const target = body.data.repository?.target;
    if (!target) return refuse(notFound);
    if (target.__typename === "Tree" && "entries" in target) {
      const entries = target.entries.filter((item) => !isSecretPath(item.path)).slice(0, 500).map((item) => ({ name: item.name,
        type: item.mode === GIT_SYMLINK_MODE ? "symlink" : item.type === "tree" ? "dir" : item.type === "commit" ? "submodule" : "file" }));
      return JSON.stringify({ ...source, entries });
    }
    if (target.__typename !== "Blob" || !("text" in target)) return refuse("This path is not a regular file or folder (a submodule or other link), so Desktop did not read it.");
    const name = read.path.slice(read.path.lastIndexOf("/") + 1);
    const listed = body.data.repository?.parent?.entries?.find((item) => item.name === name);
    if (!listed || listed.mode === GIT_SYMLINK_MODE) return refuse("This path is a symlink or could not be confirmed as a regular file, so Desktop did not read it.");
    if (target.isBinary || target.text === null) return refuse("This is a binary file, so Desktop did not return it.");
    if (options.withhold?.(target.text)) return refuse("The content looks like it holds a credential, so Desktop withheld it.");
    const truncated = target.isTruncated || target.text.length > OUTPUT_LIMIT;
    return JSON.stringify({ ...source, content: target.text.slice(0, OUTPUT_LIMIT), ...(truncated ? { truncated: true } : {}) });
  }
  const detail = result.stderr.toLowerCase();
  const error = result.code === null ? "The GitHub CLI (gh) could not start on this computer."
    : /gh auth login|not logged|authentication|http 401|bad credentials/.test(detail)
      ? "The GitHub CLI on this computer is not signed in to github.com. Ask the person to run gh auth login in their own terminal, then try again."
      : /http 404|not found|could not resolve/.test(detail) ? notFound
      : /http 403|rate limit/.test(detail) ? "GitHub refused the read (HTTP 403 or a rate limit)."
      : "Desktop could not read this from GitHub.";
  return refuse(error);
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
  // `contents` alone (or with a trailing slash) is the repository root.
  const match = /^\/?repos\/([^/]+\/[^/]+)\/contents(?:\/([^?]*))?(?:\?ref=([^&]+))?$/.exec(endpoint ?? "");
  if (!match) return null;
  try {
    return githubRead.safeParse({ kind: "github", repo: match[1], path: match[2] ? decodeURIComponent(match[2]) : ".", ...(match[3] ? { ref: decodeURIComponent(match[3]) } : {}) }).data ?? null;
  } catch { return null; }
}
