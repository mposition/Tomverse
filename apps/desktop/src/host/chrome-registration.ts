import { posix, win32 } from "node:path";
import { CHROME_HOST_NAME, chromeExtensionOrigin } from "./chrome-protocol";

/**
 * Registers the Chrome native messaging host for this user when the person turns "Control Chrome too" on, and removes it when they turn
 * it off. Chrome finds the host through a manifest that names one launcher and allows one extension id; on Windows the manifest is named
 * by a key under HKCU (never HKLM), elsewhere it sits in Chrome's own per-user folder. Nothing is written for other users or browsers.
 */

export type HostCommand = { file: string; args: string[]; env?: Record<string, string> };
export type RegistrationIo = {
  platform: NodeJS.Platform;
  /** Desktop's own data folder: the manifest, the launcher and the session file live in its chrome-host folder. */
  userData: string;
  home: string;
  mkdir(path: string): void;
  writeFile(path: string, text: string, mode?: number): void;
  remove(path: string): void;
  /** Runs reg.exe with these arguments (Windows only). */
  reg(args: string[]): Promise<void>;
};

export const CHROME_REGISTRY_KEY = `HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\${CHROME_HOST_NAME}`;

export function chromeHostFiles(io: Pick<RegistrationIo, "platform" | "userData" | "home">) {
  const join = io.platform === "win32" ? win32.join : posix.join;
  const dir = join(io.userData, "chrome-host");
  const launcher = join(dir, io.platform === "win32" ? "tomverse-chrome-host.cmd" : "tomverse-chrome-host.sh");
  const session = join(dir, "session.json");
  const manifest = io.platform === "win32" ? join(dir, `${CHROME_HOST_NAME}.json`)
    : io.platform === "darwin" ? join(io.home, "Library", "Application Support", "Google", "Chrome", "NativeMessagingHosts", `${CHROME_HOST_NAME}.json`)
      : join(io.home, ".config", "google-chrome", "NativeMessagingHosts", `${CHROME_HOST_NAME}.json`);
  return { dir, launcher, session, manifest };
}

/** The launcher script Chrome runs. A path a script cannot quote safely is refused instead of being written. */
export function launcherText(platform: NodeJS.Platform, command: HostCommand, session: string): string {
  const parts = [command.file, ...command.args, "--session", session];
  const env = Object.entries(command.env ?? {});
  if (platform === "win32") {
    if (parts.some((part) => /["%\r\n^&|<>!]/.test(part)) || env.some(([name, value]) => !/^[A-Z_][A-Z0-9_]*$/.test(name) || /["%\r\n^&|<>!]/.test(value))) {
      throw new Error("The Chrome host path cannot be written to a launcher.");
    }
    return ["@echo off", ...env.map(([name, value]) => `set "${name}=${value}"`), parts.map((part) => `"${part}"`).join(" ") + " %*", ""].join("\r\n");
  }
  if (parts.some((part) => /["$`\\\r\n]/.test(part)) || env.some(([name, value]) => !/^[A-Z_][A-Z0-9_]*$/.test(name) || /["$`\\\r\n]/.test(value))) {
    throw new Error("The Chrome host path cannot be written to a launcher.");
  }
  return ["#!/bin/sh", ...env.map(([name, value]) => `export ${name}="${value}"`), `exec ${parts.map((part) => `"${part}"`).join(" ")} "$@"`, ""].join("\n");
}

export function hostManifest(launcher: string, extensionId: string) {
  return { name: CHROME_HOST_NAME, description: "Tomverse Desktop", path: launcher, type: "stdio", allowed_origins: [chromeExtensionOrigin(extensionId)] };
}

export async function registerChromeHost(io: RegistrationIo, command: HostCommand, extensionId: string) {
  const files = chromeHostFiles(io);
  io.mkdir(files.dir);
  io.writeFile(files.launcher, launcherText(io.platform, command, files.session), 0o700);
  if (io.platform !== "win32") io.mkdir(posix.dirname(files.manifest));
  io.writeFile(files.manifest, JSON.stringify(hostManifest(files.launcher, extensionId), null, 2), 0o600);
  if (io.platform === "win32") await io.reg(["add", CHROME_REGISTRY_KEY, "/ve", "/t", "REG_SZ", "/d", files.manifest, "/f"]);
  return files;
}

export async function unregisterChromeHost(io: RegistrationIo) {
  const files = chromeHostFiles(io);
  // A key that is not there is already what turning off asks for.
  if (io.platform === "win32") await io.reg(["delete", CHROME_REGISTRY_KEY, "/f"]).catch(() => undefined);
  for (const path of [files.manifest, files.launcher, files.session]) io.remove(path);
}
