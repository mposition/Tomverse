import { statSync } from "node:fs";
import { normalizeRoot, same } from "../../../tomverse-cli/src/runtime.js";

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
