import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

/**
 * Compiles the Chrome native messaging host of a packaged Windows Desktop (src/chrome-host/host.cs) with the C# compiler of the
 * .NET Framework 4 that ships with Windows, so the build needs no SDK and the program needs no runtime beyond Windows itself.
 */

const source = resolve(dirname(fileURLToPath(import.meta.url)), "../src/chrome-host/host.cs");
export const CHROME_HOST_EXE = "tomverse-chrome-host.exe";

export function windowsCSharpCompiler() {
  const compiler = join(process.env.WINDIR ?? "C:\\Windows", "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe");
  return process.platform === "win32" && existsSync(compiler) ? compiler : null;
}

export async function buildChromeHostExe(out) {
  const compiler = windowsCSharpCompiler();
  if (!compiler) throw new Error("Build the Windows Desktop package on Windows: the Chrome host needs the .NET Framework C# compiler.");
  await mkdir(dirname(out), { recursive: true });
  await promisify(execFile)(compiler, [
    "/nologo", "/target:exe", "/platform:x64", "/optimize+", "/r:System.Web.Extensions.dll", `/out:${out}`, source,
  ], { windowsHide: true, timeout: 120_000 });
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(await buildChromeHostExe(resolve(process.argv[2] ?? join("dist", "chrome-host", CHROME_HOST_EXE))));
}
