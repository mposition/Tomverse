import { spawn, type SpawnOptionsWithoutStdio } from "node:child_process";

const launchAfterParentCheck = 'test "$PPID" = "$1" || exit 125\nshift\nexec "$@"';

export function spawnNativeFixture(
  executable: string,
  args: readonly string[],
  options: Pick<SpawnOptionsWithoutStdio, "cwd" | "env">,
) {
  const linux = process.platform === "linux";
  // Bind the CLI's lifetime to the Linux worker even if it crashes before
  // its JavaScript cleanup. Check the parent after arming the kernel signal.
  const launchArgs = linux
    ? ["--pdeathsig", "KILL", "--", "/bin/sh", "-c", launchAfterParentCheck, "tomverse-cli-parent", String(process.pid), executable, ...args]
    : args;
  return spawn(linux ? "/usr/bin/setpriv" : executable, launchArgs, {
    ...options, detached: process.platform !== "win32", windowsHide: true, shell: false, stdio: ["pipe", "pipe", "ignore"],
  });
}
