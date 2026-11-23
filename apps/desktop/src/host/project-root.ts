import { lstatSync, mkdirSync, realpathSync, statSync, unlinkSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { normalizeRoot, same, sha256 } from "../../../tomverse-cli/src/runtime.js";
import { claimLock } from "../../../tomverse-cli/src/session.js";

export type ProjectRoot = { path: string; identity: string };

export function bindProjectRoot(path: string): ProjectRoot {
  if (process.platform === "win32" && /^[\\/]{2}/.test(path)) throw new Error("Choose a local project folder.");
  const canonical = normalizeRoot(path);
  if (process.platform === "win32" && /^[\\/]{2}/.test(canonical)) throw new Error("Choose a local project folder.");
  const { dev, ino } = statSync(canonical, { bigint: true });
  return { path: canonical, identity: `${dev}:${ino}` };
}

export function assertProjectRoot(project: ProjectRoot) {
  try {
    const current = bindProjectRoot(project.path);
    if (same(current.path, project.path) && current.identity === project.identity) return;
  } catch { /* Missing or inaccessible projects also require reselection. */ }
  throw new Error("The project folder changed. Open it again before running Code.");
}

export function claimCodeProject(project: ProjectRoot, directory: string) {
  assertProjectRoot(project);
  mkdirSync(dirname(directory), { recursive: true, mode: 0o700 });
  const home = join(realpathSync(dirname(directory)), basename(directory));
  mkdirSync(home, { recursive: true, mode: 0o700 });
  if (!lstatSync(home).isDirectory() || !same(realpathSync(home), home)) throw new Error("The Code workspace lock folder changed.");
  const lock = join(home, sha256(project.identity) + ".lock");
  claimLock(lock, "Code workspace");
  return () => {
    try { unlinkSync(lock); } catch { /* Preserve the lock if the filesystem cannot confirm removal. */ }
  };
}
