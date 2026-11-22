import { createHash } from "node:crypto";
import { constants, createWriteStream } from "node:fs";
import { mkdir, open, realpath } from "node:fs/promises";
import { basename, join } from "node:path";
import { Writable } from "node:stream";
import { pipeline } from "node:stream/promises";

export const zCodeVersion = "0.17.1";
export const zCodeRuntimeSupported = process.platform === "win32" && process.arch === "x64";
const cliEntry = "resources/glm/zcode.cjs";
const providerConfig = "resources/config/provider/zcode-builtin.json";

// Files extracted from the publisher's checksum-verified ZCode 3.18.2 Windows x64 release.
const runtimeFiles = [
  ["ZCode.exe", 246_332_312, "c94539a947f41ad9535763f44c4b21ae84c0b253f602eb450782d7fca3fd26ec"],
  ["ffmpeg.dll", 3_125_656, "da610de6269c3a5877d2aee39bcf8c8c4500fc3cb8b8449d17f51fd29614eb5e"],
  ["icudtl.dat", 10_875_024, "da53f0b69843aaa43315f0f210a67e4a874b0be338f3dae08ff57b8afe76ab0d"],
  ["snapshot_blob.bin", 368_768, "ec901619d6c0d2589d30e94cb60c313b49dd9c2e4334b6deeb454ac97a67ce21"],
  ["v8_context_snapshot.bin", 742_200, "883f08309bf436fb442d1903452a69c03747ed77c5f502e88667d9aa1b706556"],
  [cliEntry, 15_634_742, "c6942c037a4c86df7d4ca3b195c2dc3c594cc490fbde0b77ee835c881651aadb"],
  [providerConfig, 261_659, "ef3d64656cb5281cce292b77ef12e96b5251582cfb00cdf9eb08e3d4565abb69"],
] as const;

export async function verifyZCodeRuntime(root: string, options: { destination?: string; signal?: AbortSignal } = {}) {
  if (!zCodeRuntimeSupported) throw new Error("No verified ZCode runtime for this platform.");
  const { destination, signal } = options;
  if (destination) await mkdir(destination, { mode: 0o700 });
  for (const [name, size, digest] of runtimeFiles) {
    signal?.throwIfAborted();
    const source = join(root, name);
    if ((await realpath(source)).toLowerCase() !== source.toLowerCase()) throw new Error("The ZCode runtime contains a linked path.");
    const file = await open(source, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.size !== size) throw new Error("The ZCode runtime file size is invalid.");
      const hash = createHash("sha256");
      const input = file.createReadStream({ start: 0, end: size - 1, autoClose: false });
      input.on("data", (chunk) => hash.update(chunk));
      const output = destination ? createWriteStream(join(destination, basename(name)), { flags: "wx", mode: 0o600 })
        : new Writable({ write(_chunk, _encoding, done) { done(); } });
      await pipeline(input, output, { signal });
      if (hash.digest("hex") !== digest) throw new Error("The ZCode runtime file did not match its release.");
    } finally {
      await file.close();
    }
  }
}

export async function stageZCodeRuntime(root: string, destination: string, signal: AbortSignal) {
  await verifyZCodeRuntime(root, { destination, signal });
  return { executable: join(destination, "ZCode.exe"), entry: join(destination, basename(cliEntry)),
    config: join(destination, basename(providerConfig)) };
}
