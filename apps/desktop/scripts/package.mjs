import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { flipFuses, FuseVersion, FuseV1Options } from "@electron/fuses";
import { packager } from "@electron/packager";

const { values } = parseArgs({ options: { platform: { type: "string" }, arch: { type: "string" } } });
const platform = values.platform ?? process.platform;
const arch = values.arch ?? process.arch;
if (!["win32-x64", "darwin-x64", "darwin-arm64", "linux-x64"].includes(`${platform}-${arch}`)) {
  throw new Error("Choose Windows x64, macOS x64/arm64, or Linux x64.");
}
const manifest = JSON.parse(await readFile("package.json", "utf8"));
const stage = await mkdtemp(join(tmpdir(), "tomverse-desktop-package-"));
try {
  await writeFile(join(stage, "package.json"), JSON.stringify({
    name: "tomverse-desktop", productName: "Tomverse Desktop", version: manifest.version, main: manifest.main,
  }));
  await cp("dist/host", join(stage, "dist", "host"), { recursive: true });
  await cp("dist/renderer", join(stage, "dist", "renderer"), { recursive: true });
  const targetIcon = join(stage, "tomverse-icon.icns");
  if (platform === "darwin") {
    const image = await readFile("../../public/pwa/icon-512.png");
    const header = Buffer.alloc(16);
    header.write("icns");
    header.writeUInt32BE(header.length + image.length, 4);
    header.write("ic09", 8);
    header.writeUInt32BE(8 + image.length, 12);
    await writeFile(targetIcon, Buffer.concat([header, image]));
  }
  const out = resolve("dist/package");
  await mkdir(out, { recursive: true });
  const bundles = await packager({
    dir: stage, out, platform, arch, asar: true, prune: false, name: "Tomverse Desktop",
    appBundleId: "app.tomverse.desktop", executableName: "Tomverse Desktop",
    electronVersion: manifest.devDependencies.electron,
    icon: platform === "win32" ? resolve("../../app/favicon.ico") : platform === "darwin" ? targetIcon : undefined,
    win32metadata: { CompanyName: "Tomverse", ProductName: "Tomverse Desktop" },
    ignore: [/tomverse-icon\.icns$/],
    afterExtract: [async ({ buildPath, platform: target }) => {
      const executable = target === "darwin" ? "Electron.app" : target === "win32" ? "electron.exe" : "electron";
      // Packager writes the archive integrity metadata and restores the macOS signature after extraction.
      await flipFuses(join(buildPath, executable), {
        version: FuseVersion.V1,
        [FuseV1Options.RunAsNode]: false,
        [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
        [FuseV1Options.EnableNodeCliInspectArguments]: false,
        [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: target !== "linux",
        [FuseV1Options.OnlyLoadAppFromAsar]: true,
      });
    }],
  });
  if (bundles.length !== 1) throw new Error(`No fresh package was produced for ${platform}-${arch}. Use a supported host and a fresh output folder.`);
  console.log(bundles[0]);
} finally {
  await rm(stage, { recursive: true, force: true });
}
