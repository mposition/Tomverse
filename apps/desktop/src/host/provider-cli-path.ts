import { createHash } from "node:crypto";
import { constants, createWriteStream } from "node:fs";
import { lstat, open, realpath, type FileHandle } from "node:fs/promises";
import { basename, extname, isAbsolute, join } from "node:path";
import { pipeline } from "node:stream/promises";
import type { CliPathCheck, CliProvider } from "../code-execution";
import { miniMaxRuntimeSupported, miniMaxVersion, verifyMiniMaxRuntime } from "./minimax-runtime";
import { zCodeRuntimeSupported, zCodeVersion, verifyZCodeRuntime } from "./zcode-runtime";

const executableNames = {
  openai: "codex", anthropic: "claude", google: "agy", xai: "grok", qwen: "qwen", moonshot: "kimi",
  mistral: "vibe-acp", minimax: "mcode", deepseek: "dsh", zhipu: "zcode",
} satisfies Record<CliProvider, string>;

type CliRelease = { version: string; bytes: number; sha256: string; archive?: string };
// Upstream x64 release files verified on the Desktop test hosts.
const x64Releases: Partial<Record<NodeJS.Platform, Partial<Record<CliProvider, CliRelease>>>> = {
  win32: {
    openai: { version: "0.171.0-alpha.13", bytes: 407428400, sha256: "180cc98d8be7b3edc1d881875692444d8462cdc00a8209c6093bc499f0918d30" },
    anthropic: { version: "2.1.278", bytes: 237232800, sha256: "006ea5c8638f67f10a5ae66bb232fd267c9f6af294e3f03f4cfcf1fd3f2cced8" },
    google: { version: "1.5.14", bytes: 238615704, sha256: "34352ef15084b2d6c71bcc6e95a232425203223245e5cae82343d69495c3bd42" },
    xai: { version: "1.0.92", bytes: 187417232, sha256: "060e51f93743b540e59c5cf9c81c0ce7b48b61c263f09235d981a6ababb1c9d7" },
    qwen: { version: "0.28.4", bytes: 75594158, sha256: "81234b13006160d5bd6b9ab2d5a072964d38796c83e23ee3395c626cb141458a", archive: "qwen-code-win-x64.zip" },
    moonshot: { version: "2.7.2", bytes: 162408736, sha256: "d976d17f1ef722fb7cc04532a4ec32dd26eabce1cc27cc77900d783312ed8a04" },
    mistral: { version: "3.1.4", bytes: 95639517, sha256: "4f8681d6e0496a258ba62acf57188961ebdfdc5799f26fe218adb43c637c7b79", archive: "vibe-acp-windows-x86_64-3.1.4.zip" },
    deepseek: { version: "0.2.2-rc.2", bytes: 86959936, sha256: "a791af95a97be205a73354c6819e95b5fe2ff40a57ef8a78d53c188ee33e9aea",
      archive: "deepseek_harness_runtime_bin-0.2.2rc2-py3-none-win_amd64.whl" },
  },
  linux: {
    openai: { version: "0.171.0-alpha.13", bytes: 315250104, sha256: "63279cf1860a285495fa0bad3c40f5eb38c3487f7425adb603bcbd49175fcaf8" },
    anthropic: { version: "2.1.278", bytes: 234119480, sha256: "5c4735937844e84f8a93306e841a5b0e12252909b07870f789b190468da147ab" },
    google: { version: "1.5.14", bytes: 273240776, sha256: "37873b8062391b6202a3d3199ec012abc9e53aab720d26cd65699441497d8c94" },
    qwen: { version: "0.28.4", bytes: 94092856, sha256: "15d471ca7f08eed7898ec9c3dcf2e66dc8c29b61a943d0daece6cb19f48da3e7", archive: "qwen-code-linux-x64.tar.gz" },
    moonshot: { version: "2.7.2", bytes: 193596608, sha256: "7f82148d26467874400d19ee8d23ead13cece9cd0c17648a5622cae480a5a596" },
    mistral: { version: "3.1.4", bytes: 143787163, sha256: "934a79356755821a31e6ce1aee7f7f1eacb6b1e6c78901acf1eb7fc4650aece7", archive: "vibe-acp-linux-x86_64-3.1.4.tar.gz" },
    deepseek: { version: "0.2.2-rc.2", bytes: 97364370, sha256: "3c8f15a7a92b12857032995ec5dbcc105f192c36218e9b6bb2c5b54b4ee7db17",
      archive: "deepseek_harness_runtime_bin-0.2.2rc2-py3-none-manylinux_2_28_x86_64.whl" },
  },
};

type CliPathInspection = Exclude<CliPathCheck, { status: "pathVerified" }> | { status: "pathVerified"; version: string; file: string };

const windows = process.platform === "win32";
const windowsShim = /\.(?:cmd|bat|com|ps1|js|vbs|lnk)$/i;
const localReadFlags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
const releases = process.arch === "x64" ? x64Releases[process.platform] : undefined;
export const releaseArchiveName = (provider: CliProvider) => releases?.[provider]?.archive;

export function supportsCliPath(provider: CliProvider): boolean {
  if (provider === "minimax") return miniMaxRuntimeSupported;
  if (provider === "zhipu") return zCodeRuntimeSupported;
  return Boolean(releases?.[provider]);
}

function isLocalPath(path: string) {
  if (!isAbsolute(path) || /[\u0000-\u001f\u007f]/u.test(path)) return false;
  return !windows || (/^[a-z]:[\\/]/i.test(path) && !path.slice(2).includes(":"));
}

async function matchesFileFormat(file: FileHandle, size: number, nodeBundle: boolean, archive?: string) {
  const header = Buffer.alloc(64);
  const { bytesRead } = await file.read(header, 0, header.length, 0);
  if (archive) return archive.endsWith(".tar.gz") ? header.toString("hex", 0, 2) === "1f8b" : header.toString("hex", 0, 4) === "504b0304";
  if (nodeBundle) return /^#![^\r\n]*\bnode\b/.test(header.toString("utf8"));
  if (windows) {
    if (bytesRead < header.length || header.toString("ascii", 0, 2) !== "MZ") return false;
    const offset = header.readUInt32LE(60);
    const pe = Buffer.alloc(24);
    if (offset < header.length || offset > size - pe.length) return false;
    await file.read(pe, 0, pe.length, offset);
    const flags = pe.readUInt16LE(22);
    return pe.toString("ascii", 0, 4) === "PE\0\0" && (flags & 0x0002) !== 0 && (flags & 0x2000) === 0;
  }
  if (header.toString("ascii", 0, 2) === "#!") return true;
  if (process.platform === "linux") return header.toString("hex", 0, 4) === "7f454c46";
  return process.platform === "darwin" && ["cffaedfe", "feedfacf", "cafebabe", "cafebabf"].includes(header.toString("hex", 0, 4));
}

export async function inspectCliPath(provider: CliProvider, selectedPath: string, signal?: AbortSignal): Promise<CliPathInspection> {
  if (!isLocalPath(selectedPath)) return { status: "invalidPath" };
  if (!supportsCliPath(provider)) return { status: "unsupportedPlatform" };
  if (windows && windowsShim.test(selectedPath)) return { status: "windowsShim" };
  const zcodeBundle = provider === "zhipu" && basename(selectedPath).toLowerCase() === "zcode.cjs";
  if (provider === "minimax" || (provider === "zhipu" && !zcodeBundle)) {
    try {
      const root = await realpath(selectedPath);
      if (!isLocalPath(root)) return { status: "invalidPath" };
      if (!(await lstat(root)).isDirectory()) return { status: "wrongFile" };
      try {
        if (provider === "minimax") await verifyMiniMaxRuntime(root, { signal });
        else await verifyZCodeRuntime(root, { signal });
        return { status: "pathVerified", version: provider === "minimax" ? miniMaxVersion : zCodeVersion, file: root };
      } catch {
        return { status: "versionUnverified" };
      }
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      return { status: code === "ENOENT" || code === "ENOTDIR" ? "fileMissing" : "checkFailed" };
    }
  }
  const filename = basename(selectedPath);
  const name = windows ? basename(filename, extname(filename)).toLowerCase() : filename;
  const release = releases?.[provider];
  const archive = filename.toLowerCase() === release?.archive ? release.archive : undefined;
  const codexReleaseName = provider === "openai" && /^codex-(?:x86_64|aarch64)-(?:pc-windows-msvc|apple-darwin|unknown-linux-(?:gnu|musl))$/.test(name);
  if (!zcodeBundle && !archive && ((windows && extname(filename).toLowerCase() !== ".exe") || (name !== executableNames[provider] && !codexReleaseName))) {
    return { status: "wrongFile" };
  }
  try {
    const target = await realpath(selectedPath);
    if (!isLocalPath(target)) return { status: "invalidPath" };
    if (windows && extname(target).toLowerCase() !== extname(filename).toLowerCase()) return { status: "windowsShim" };
    const before = await lstat(target);
    if (!before.isFile() || (!windows && !zcodeBundle && !archive && !(before.mode & 0o111))) return { status: "wrongFile" };
    const file = await open(target, localReadFlags);
    try {
      const opened = await file.stat();
      if (!opened.isFile() || opened.dev !== before.dev || opened.ino !== before.ino || !await matchesFileFormat(file, opened.size, zcodeBundle, archive)) {
        return { status: "wrongFile" };
      }
      if (!release || (release.archive && !archive) || opened.size !== release.bytes) return { status: "versionUnverified" };
      const hash = createHash("sha256");
      // Read only the selected build's declared length, even if the file grows during inspection.
      for await (const chunk of file.createReadStream({ start: 0, end: opened.size - 1, autoClose: false })) {
        signal?.throwIfAborted();
        hash.update(chunk);
      }
      const current = await lstat(target);
      if (current.dev !== opened.dev || current.ino !== opened.ino || current.size !== opened.size || current.mtimeMs !== opened.mtimeMs ||
          await realpath(selectedPath) !== target) return { status: "checkFailed" };
      return hash.digest("hex") === release.sha256
        ? { status: "pathVerified", version: release.version, file: target } : { status: "versionUnverified" };
    } finally {
      await file.close();
    }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return { status: code === "ENOENT" || code === "ENOTDIR" ? "fileMissing" : "checkFailed" };
  }
}

export async function stageCliArchive(provider: CliProvider, source: string, destination: string, version: string, signal: AbortSignal) {
  const release = releases?.[provider];
  if (!release?.archive || release.version !== version || basename(destination) !== release.archive) {
    throw new Error("The CLI release archive could not be verified.");
  }
  await stageCliRelease(provider, release, source, destination, signal);
}

export async function stageCliExecutable(provider: CliProvider, source: string, directory: string, version: string, signal: AbortSignal) {
  const release = releases?.[provider];
  if (!release || release.archive || release.version !== version) throw new Error("The CLI executable release could not be verified.");
  const filename = windows ? executableNames[provider] + ".exe" : executableNames[provider];
  const destination = join(directory, filename);
  await stageCliRelease(provider, release, source, destination, signal);
  return destination;
}

async function stageCliRelease(provider: CliProvider, release: CliRelease, source: string, destination: string, signal: AbortSignal) {
  const asset = release.archive ? "archive" : "executable";
  const file = await open(source, localReadFlags);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size !== release.bytes) throw new Error(`The CLI ${asset} changed before staging.`);
    await pipeline(file.createReadStream({ start: 0, end: release.bytes - 1, autoClose: false }),
      createWriteStream(destination, { flags: "wx", mode: release.archive ? 0o600 : 0o700 }), { signal });
  } finally {
    await file.close();
  }
  signal.throwIfAborted();
  const staged = await inspectCliPath(provider, destination, signal);
  if (staged.status !== "pathVerified" || staged.version !== release.version) throw new Error(`The staged CLI ${asset} did not match its release.`);
}
