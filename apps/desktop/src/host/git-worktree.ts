import { execFile } from "node:child_process";
import { lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, delimiter, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import { gitEnv } from "../../../tomverse-cli/src/workspace.js";
import { same } from "../../../tomverse-cli/src/runtime.js";
import { pathIdentity } from "../../../tomverse-cli/src/patch.js";
import { codeWorktreeBase, codeWorktreeCommit, type CodeWorktree, type CodeWorktreeBase } from "../contract";
import { assertProjectRoot, bindProjectRoot, inProjectFolder, type ProjectRoot } from "./project-root";

const exec = promisify(execFile);
const gitOptions = [
  "--no-pager", "-c", "core.fsmonitor=false", "-c", "submodule.recurse=false",
  "-c", "protocol.allow=never", "-c", "core.longpaths=true",
];
const recordSchema = z.object({
  identity: z.string().regex(/^\d+:\d+$/),
  gitDirectory: z.string(),
  base: codeWorktreeBase,
}).strict();

export type GitProject = {
  executable: string;
  root: string;
  commonDirectory: ProjectRoot;
  subdirectory: string;
  bases: CodeWorktreeBase[];
};
export type ManagedWorktree = { project: ProjectRoot; info: CodeWorktree };

function repoFolder(path: string): string | undefined {
  let folder = path;
  for (;;) {
    try {
      lstatSync(join(folder, ".git"));
      return folder;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") return folder;
    }
    const parent = dirname(folder);
    if (parent === folder) return undefined;
    folder = parent;
  }
}

function resolveGit(repo: string) {
  const env: NodeJS.ProcessEnv = gitEnv();
  const executable = process.platform === "win32" ? "git.exe" : "git";
  // Use an absolute executable so Windows does not search the selected project.
  for (const key of Object.keys(env)) {
    if (key.toLowerCase() !== "path") continue;
    for (const entry of (env[key] ?? "").split(delimiter)) {
      const folder = entry.replace(/^"(.*)"$/, "$1");
      if (!isAbsolute(folder)) continue;
      try {
        const path = realpathSync(join(folder, executable));
        if (!inProjectFolder(repo, path) && lstatSync(path).isFile()) return path;
      } catch { /* Try the next configured PATH entry. */ }
    }
  }
  throw new Error("Git is unavailable.");
}

async function git(project: Pick<GitProject, "executable" | "root">, args: string[], timeout = 5_000) {
  const { stdout } = await exec(project.executable, [...gitOptions, "-C", project.root, ...args], {
    env: { ...gitEnv(), GIT_NO_REPLACE_OBJECTS: "1", GIT_NO_LAZY_FETCH: "1", GIT_ALLOW_PROTOCOL: "" },
    windowsHide: true, encoding: "utf8", maxBuffer: 256 * 1024, timeout,
  });
  return stdout.trimEnd();
}

export async function readGitProject(project: ProjectRoot): Promise<GitProject | "unavailable" | null> {
  const root = repoFolder(project.path);
  if (!root) return null;
  try {
    const executable = resolveGit(root);
    const context = { root, executable };
    const [actualRoot, head, refs, currentRef, commonDirectory] = await Promise.all([
      git(context, ["rev-parse", "--show-toplevel"]),
      git(context, ["rev-parse", "--verify", "HEAD^{commit}"]),
      git(context, ["for-each-ref", "--sort=-committerdate", "--count=100", "--format=%(refname)%00%(objectname)", "refs/heads/"]),
      git(context, ["symbolic-ref", "--quiet", "HEAD"]).catch(() => ""),
      gitCommonDirectory(context),
    ]);
    if (!same(root, realpathSync.native(actualRoot))) return "unavailable";
    const base = codeWorktreeBase.parse({ ref: currentRef || "HEAD", commit: head });
    const otherBases = refs.split("\n").flatMap(line => {
      const [ref, commit] = line.trimEnd().split("\0");
      if (!ref?.startsWith("refs/heads/") || ref === base.ref) return [];
      const entry = codeWorktreeBase.safeParse({ ref, commit });
      return entry.success ? [entry.data] : [];
    });
    const identity = pathIdentity(commonDirectory, "directory");
    if (!identity) return "unavailable";
    return { ...context, commonDirectory: { path: commonDirectory, identity },
      subdirectory: relative(root, project.path), bases: [base, ...otherBases] };
  } catch { return "unavailable"; }
}

export const worktreeBranch = (id: string) => "tomverse-task-" + id;
export const worktreePath = (home: string, id: string, subdirectory: string) => join(home, id, "checkout", subdirectory);

export async function createManagedWorktree(source: ProjectRoot, repo: GitProject, home: string, id: string, base: CodeWorktreeBase): Promise<ManagedWorktree> {
  assertProjectRoot(source);
  if (!repo.bases.some(choice => choice.ref === base.ref && choice.commit === base.commit)) throw new Error("Choose a current starting branch.");
  const [commit, keys, commonDirectory] = await Promise.all([
    git(repo, ["rev-parse", "--verify", "--end-of-options", base.ref + "^{commit}"]),
    git(repo, ["config", "--local", "--no-includes", "--name-only", "--list", "-z"]),
    gitCommonDirectory(repo),
  ]);
  if (!same(commonDirectory, repo.commonDirectory.path) || pathIdentity(commonDirectory, "directory") !== repo.commonDirectory.identity) {
    throw new Error("The selected Git repository changed.");
  }
  if (codeWorktreeCommit.parse(commit) !== base.commit) throw new Error("The starting branch changed. Review the new starting commit.");
  // Checkout must not trigger repository-defined programs or nested configuration.
  if (keys.split("\0").some(key => /^(?:include(?:if)?\.|filter\.|extensions\.worktreeconfig$)/i.test(key))) {
    throw new Error("This Git configuration requires a manually prepared worktree.");
  }
  assertProjectRoot(source);
  mkdirSync(home, { recursive: true, mode: 0o700 });
  if (!same(realpathSync(home), home)) throw new Error("The worktree directory changed.");
  const slot = join(home, id);
  mkdirSync(slot, { mode: 0o700 });
  const checkout = join(slot, "checkout");
  const branch = worktreeBranch(id);
  await git(repo, ["-c", "core.hooksPath=" + join(slot, "disabled-hooks"),
    "worktree", "add", "-b", branch, "--", checkout, commit], 120_000);
  const project = bindProjectRoot(worktreePath(home, id, repo.subdirectory));
  if (!same(project.path, worktreePath(home, id, repo.subdirectory))) throw new Error("The selected project path has moved in this branch.");
  const gitDirectory = realpathSync(await git({ ...repo, root: checkout }, ["rev-parse", "--absolute-git-dir"]));
  if (!inProjectFolder(join(commonDirectory, "worktrees"), gitDirectory)) throw new Error("The worktree is attached to a different repository.");
  const managed = { ...project, worktree: { checkout, gitDirectory, branch } };
  assertProjectRoot(managed);
  writeFileSync(join(slot, "worktree.json"), JSON.stringify({ identity: project.identity, gitDirectory, base }), { flag: "wx", mode: 0o600 });
  return { project: managed, info: { path: project.path, branch, base } };
}

async function gitCommonDirectory(repo: Pick<GitProject, "root" | "executable">) {
  return realpathSync.native(resolve(repo.root, await git(repo, ["rev-parse", "--git-common-dir"])));
}

export function readManagedWorktree(home: string, path: string): ManagedWorktree | null {
  const [id, checkoutName] = relative(home, path).split(sep);
  if (!id || !z.uuid().safeParse(id).success || checkoutName !== "checkout") return null;
  const slot = join(home, id);
  const checkout = join(slot, "checkout");
  if (!inProjectFolder(checkout, path) || !isAbsolute(path) || basename(slot) !== id) return null;
  try {
    const marker = join(slot, "worktree.json");
    if (!same(realpathSync(slot), slot) || !lstatSync(marker).isFile() || lstatSync(marker).size > 8192) return null;
    const { identity, gitDirectory, base } = recordSchema.parse(JSON.parse(readFileSync(marker, "utf8")));
    const branch = worktreeBranch(id);
    const project = { path, identity, worktree: { checkout, gitDirectory, branch } };
    const info: CodeWorktree = { path, branch, base };
    try { assertProjectRoot(project); }
    catch { info.unavailable = true; }
    return { project, info };
  } catch { return null; }
}
