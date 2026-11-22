import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { mkdir, open, opendir, realpath, writeFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";

export const miniMaxVersion = "0.7.9";
export const miniMaxRuntimeSupported = process.platform === "win32" && process.arch === "x64";
const nodeLocation = join("runtime", "node-v22.19.0-win-x64", "node.exe");
const packageLocation = join("node_modules", "@minimax-ai", "code");
const nodeBytes = 85_268_464;
const nodeSha256 = "995a3fb3cefad590cd3f4b321532a4b9582fb9c6575320ed2e3e894caac3e362";
const packageFileCount = 1206;
const packageBytes = 329_717_021;
const packageFileLimit = 37_296_160;
const packageSha256 = "580114d495a96c8b9a9e5d4bc0739df2d6e5ba6664c19a884c8de868e2a9d721";

async function requireUnlinkedPath(path: string) {
  if ((await realpath(path)).toLowerCase() !== path.toLowerCase()) throw new Error("The MiniMax runtime contains a linked path.");
}

async function readRuntimeFile(path: string, limit: number, signal?: AbortSignal) {
  signal?.throwIfAborted();
  await requireUnlinkedPath(path);
  const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > limit) throw new Error("The MiniMax runtime file size is invalid.");
    const bytes = Buffer.allocUnsafe(stat.size);
    let offset = 0;
    while (offset < bytes.length) {
      signal?.throwIfAborted();
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) throw new Error("The MiniMax runtime file changed while being read.");
      offset += bytesRead;
    }
    if ((await file.stat()).size !== stat.size) throw new Error("The MiniMax runtime file changed while being read.");
    return bytes;
  } finally {
    await file.close();
  }
}

async function packageFiles(root: string, signal?: AbortSignal) {
  const files: string[] = [];
  let entryCount = 0;
  async function visit(directory: string, depth: number) {
    signal?.throwIfAborted();
    if (depth > 32) throw new Error("The MiniMax package directory is too deep.");
    await requireUnlinkedPath(directory);
    for await (const entry of await opendir(directory)) {
      if (++entryCount > 2400) throw new Error("The MiniMax package contains too many entries.");
      const path = join(directory, entry.name);
      const name = relative(root, path).split(sep).join("/");
      // This npm installation receipt can contain paths specific to the installer.
      if (name === "node_modules/.package-lock.json") continue;
      if (entry.isDirectory()) await visit(path, depth + 1);
      else if (entry.isFile()) files.push(name);
      else throw new Error("The MiniMax package contains a linked or special file.");
    }
  }
  await visit(root, 0);
  return files.sort();
}

export async function verifyMiniMaxRuntime(root: string, options: { destination?: string; signal?: AbortSignal } = {}) {
  if (!miniMaxRuntimeSupported) throw new Error("No verified MiniMax runtime for this platform.");
  const { destination, signal } = options;
  const release = (await readRuntimeFile(join(root, "current"), 128, signal)).toString("utf8").trim();
  if (!/^0\.7\.9(?:-repair-\d+-[0-9a-f]{32})?$/i.test(release)) throw new Error("Unknown MiniMax release.");
  const sourcePackage = join(root, "releases", release, packageLocation);
  const files = await packageFiles(sourcePackage, signal);
  if (files.length !== packageFileCount) throw new Error("The MiniMax package file count did not match its release.");
  const node = await readRuntimeFile(join(root, nodeLocation), nodeBytes, signal);
  if (node.length !== nodeBytes || createHash("sha256").update(node).digest("hex") !== nodeSha256) {
    throw new Error("The MiniMax Node.js runtime did not match its release.");
  }
  const digest = createHash("sha256");
  let remaining = packageBytes;
  for (const name of files) {
    const data = await readRuntimeFile(join(sourcePackage, name), Math.min(remaining, packageFileLimit), signal);
    remaining -= data.length;
    const item = [name, data.length, createHash("sha256").update(data).digest("hex")];
    digest.update(JSON.stringify(item) + "\n");
    if (destination) {
      const output = join(destination, packageLocation, name);
      await mkdir(dirname(output), { recursive: true, mode: 0o700 });
      await writeFile(output, data, { flag: "wx", mode: 0o600, signal });
    }
  }
  if (remaining !== 0 || digest.digest("hex") !== packageSha256) throw new Error("The MiniMax package did not match its release.");
  if (destination) await writeFile(join(destination, "node.exe"), node, { flag: "wx", mode: 0o700, signal });
}

export async function stageMiniMaxRuntime(root: string, destination: string, signal: AbortSignal) {
  await verifyMiniMaxRuntime(root, { destination, signal });
  return { executable: join(destination, "node.exe"), entry: join(destination, packageLocation, "cli.js") };
}
