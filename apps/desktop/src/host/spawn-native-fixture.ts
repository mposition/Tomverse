import { spawn, type SpawnOptionsWithoutStdio } from "node:child_process";

const superviseLinuxFixture = [
  'trap \'kill -KILL "-$$"\' USR1',
  'test "$PPID" = "$1" || exit 125',
  "shift",
  "exec 3<&0",
  '"$@" <&3 3<&- &',
  "exec 3<&- 0<&-",
  'wait "$!"',
].join("\n");

export function spawnNativeFixture(
  executable: string,
  args: readonly string[],
  options: Pick<SpawnOptionsWithoutStdio, "cwd" | "env">,
) {
  const linux = process.platform === "linux";
  // The kernel notifies the supervisor when the worker dies. Keep the CLI and
  // its session children in the supervisor's dedicated process group.
  const launchArgs = linux
    ? ["--pdeathsig", "USR1", "--", "/bin/sh", "-c", superviseLinuxFixture, "tomverse-cli-parent", String(process.pid), executable, ...args]
    : args;
  const child = spawn(linux ? "/usr/bin/setpriv" : executable, launchArgs, {
    ...options, detached: process.platform !== "win32", windowsHide: true, shell: false, stdio: ["pipe", "pipe", "ignore"],
  });
  // A failed request write can leave the other pipe open even though no reply can arrive.
  child.stdin.on("error", () => child.stdout.destroy());
  return child;
}
