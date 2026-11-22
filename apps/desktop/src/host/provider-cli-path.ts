import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, realpath, type FileHandle } from "node:fs/promises";
import { basename, extname, isAbsolute } from "node:path";
import type { CliPathCheck, CliProvider } from "../code-execution";

const executableNames = {
  openai: "codex", anthropic: "claude", google: "agy", xai: "grok", qwen: "qwen", moonshot: "kimi",
  mistral: "vibe-acp", minimax: "mcode", deepseek: "dsh", zhipu: "zcode",
} satisfies Record<CliProvider, string>;

type CliRelease = { version: string; bytes: number; sha256: string };
// Upstream x64 release binaries verified on the Desktop test hosts.
const x64Releases: Partial<Record<NodeJS.Platform, Partial<Record<CliProvider, CliRelease>>>> = {
  win32: {
    openai: { version: "0.171.0-alpha.13", bytes: 407428400, sha256: "180cc98d8be7b3edc1d881875692444d8462cdc00a8209c6093bc499f0918d30" },
    anthropic: { version: "2.1.278", bytes: 237232800, sha256: "006ea5c8638f67f10a5ae66bb232fd267c9f6af294e3f03f4cfcf1fd3f2cced8" },
    google: { version: "1.5.14", bytes: 238615704, sha256: "34352ef15084b2d6c71bcc6e95a232425203223245e5cae82343d69495c3bd42" },
    xai: { version: "1.0.92", bytes: 187417232, sha256: "060e51f93743b540e59c5cf9c81c0ce7b48b61c263f09235d981a6ababb1c9d7" },
  },
  linux: {
    google: { version: "1.5.14", bytes: 273240776, sha256: "37873b8062391b6202a3d3199ec012abc9e53aab720d26cd65699441497d8c94" },
  },
};

type CliPathInspection = Exclude<CliPathCheck, { status: "pathVerified" }> | { status: "pathVerified"; version: string; executable: string };

const windows = process.platform === "win32";
const windowsShim = /\.(?:cmd|bat|com|ps1|js|vbs|lnk)$/i;

function isLocalPath(path: string) {
  if (!isAbsolute(path) || /[\u0000-\u001f\u007f]/u.test(path)) return false;
  return !windows || (/^[a-z]:[\\/]/i.test(path) && !path.slice(2).includes(":"));
}

async function looksExecutable(file: FileHandle, size: number, nodeBundle: boolean) {
  const header = Buffer.alloc(64);
  const { bytesRead } = await file.read(header, 0, header.length, 0);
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

export async function inspectCliPath(provider: CliProvider, selectedPath: string): Promise<CliPathInspection> {
  if (!isLocalPath(selectedPath)) return { status: "invalidPath" };
  if (windows && windowsShim.test(selectedPath)) return { status: "windowsShim" };
  const filename = basename(selectedPath);
  const name = windows ? basename(filename, extname(filename)).toLowerCase() : filename;
  const zcodeBundle = provider === "zhipu" && filename.toLowerCase() === "zcode.cjs";
  const codexReleaseName = provider === "openai" && /^codex-(?:x86_64|aarch64)-(?:pc-windows-msvc|apple-darwin|unknown-linux-(?:gnu|musl))$/.test(name);
  if (!zcodeBundle && ((windows && extname(filename).toLowerCase() !== ".exe") || (name !== executableNames[provider] && !codexReleaseName))) {
    return { status: "wrongFile" };
  }
  try {
    const target = await realpath(selectedPath);
    if (!isLocalPath(target)) return { status: "invalidPath" };
    if (windows && extname(target).toLowerCase() !== (zcodeBundle ? ".cjs" : ".exe")) return { status: "windowsShim" };
    const before = await lstat(target);
    if (!before.isFile() || (!windows && !zcodeBundle && !(before.mode & 0o111))) return { status: "wrongFile" };
    const file = await open(target, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    try {
      const opened = await file.stat();
      if (!opened.isFile() || opened.dev !== before.dev || opened.ino !== before.ino || !await looksExecutable(file, opened.size, zcodeBundle)) {
        return { status: "wrongFile" };
      }
      const release = process.arch === "x64" ? x64Releases[process.platform]?.[provider] : undefined;
      if (!release || opened.size !== release.bytes) return { status: "versionUnverified" };
      const hash = createHash("sha256");
      // Read only the selected build's declared length, even if the file grows during inspection.
      for await (const chunk of file.createReadStream({ start: 0, end: opened.size - 1, autoClose: false })) hash.update(chunk);
      const current = await lstat(target);
      if (current.dev !== opened.dev || current.ino !== opened.ino || current.size !== opened.size || current.mtimeMs !== opened.mtimeMs ||
          await realpath(selectedPath) !== target) return { status: "checkFailed" };
      return hash.digest("hex") === release.sha256
        ? { status: "pathVerified", version: release.version, executable: target } : { status: "versionUnverified" };
    } finally {
      await file.close();
    }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return { status: code === "ENOENT" || code === "ENOTDIR" ? "fileMissing" : "checkFailed" };
  }
}
