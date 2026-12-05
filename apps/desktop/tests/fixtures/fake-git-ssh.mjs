#!/usr/bin/env node
// A stand-in for ssh as Git's core.sshCommand (with ssh.variant=simple), for tests: `git@github.com git-receive-pack 'owner/repo.git'`
// runs that pack command on the local bare repository named by the first argument. A remote that looks like GitHub
// (git@github.com:owner/repo.git, so a pull request can be opened for it) is then pushed to and read from on this computer.
import { spawnSync } from "node:child_process";

const [bare, ...rest] = process.argv.slice(2);
const command = rest.at(-1) ?? "";
const match = /^git-(receive-pack|upload-pack) /.exec(command);
if (!bare || !match) {
  process.stderr.write("fake-git-ssh: unsupported command " + command + "\n");
  process.exit(2);
}
const result = spawnSync("git", [match[1], bare], { stdio: "inherit" });
process.exit(result.status ?? 1);
