import { execFile } from "node:child_process";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { parseArgs, promisify } from "node:util";
import { extractFile } from "@electron/asar";
import sharp from "sharp";

const { values } = parseArgs({
  options: { publisher: { type: "string" }, makeappx: { type: "string" }, out: { type: "string" } },
});
if (process.platform !== "win32" || !values.publisher?.trim()) {
  throw new Error("Use Windows and specify the matching signing certificate subject with --publisher.");
}

const name = "Tomverse Desktop";
const out = resolve(values.out ?? "dist/package");
const bundle = join(out, `${name}-win32-x64`);
const archive = join(bundle, "resources", "app.asar");
const manifest = JSON.parse(extractFile(archive, "package.json").toString("utf8"));
const versionParts = /^\d+\.\d+\.\d+$/.test(manifest.version) ? manifest.version.split(".").map(Number) : [];
if (manifest.productName !== name || versionParts.length !== 3 || versionParts.some((part) => part > 65535)) {
  throw new Error("Build the Windows x64 Desktop bundle with a numeric x.y.z version before making the MSIX.");
}
const version = [...versionParts, 0].join(".");
const publisher = values.publisher.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");
const destination = join(out, `Tomverse-Desktop-${version}-x64.msix`);
const stage = await mkdtemp(join(tmpdir(), "tomverse-msix-"));
const logos = [["StoreLogo.png", 50], ["Square44x44.png", 44], ["Square150x150.png", 150]];
try {
  const manifestPath = join(stage, "AppxManifest.xml");
  await writeFile(manifestPath, String.raw`<?xml version="1.0" encoding="utf-8"?>
<Package xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10"
  xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10"
  xmlns:uap10="http://schemas.microsoft.com/appx/manifest/uap/windows10/10"
  xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities"
  IgnorableNamespaces="uap uap10 rescap">
  <Identity Name="Tomverse.Desktop" Publisher="${publisher}" Version="${version}" ProcessorArchitecture="x64" />
  <Properties>
    <DisplayName>${name}</DisplayName>
    <PublisherDisplayName>Tomverse</PublisherDisplayName>
    <Logo>Assets\StoreLogo.png</Logo>
  </Properties>
  <Dependencies>
    <TargetDeviceFamily Name="Windows.Desktop" MinVersion="10.0.19041.0" MaxVersionTested="10.0.19045.0" />
  </Dependencies>
  <Resources><Resource Language="en" /></Resources>
  <Applications>
    <Application Id="Desktop" Executable="${name}.exe" uap10:RuntimeBehavior="packagedClassicApp" uap10:TrustLevel="mediumIL">
      <uap:VisualElements DisplayName="${name}" Description="${name}" BackgroundColor="transparent"
        Square150x150Logo="Assets\Square150x150.png" Square44x44Logo="Assets\Square44x44.png" />
    </Application>
  </Applications>
  <Capabilities><rescap:Capability Name="runFullTrust" /></Capabilities>
</Package>
`);

  const icon = extractFile(archive, join("dist", "host", "tomverse-icon.png"));
  await Promise.all(logos.map(([file, size]) =>
    sharp(icon).resize(size, size, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png().toFile(join(stage, file))));

  const mappings = [[manifestPath, "AppxManifest.xml"], ...logos.map(([file]) => [join(stage, file), join("Assets", file)])];
  for (const entry of await readdir(bundle, { recursive: true, withFileTypes: true })) {
    if (entry.isDirectory()) continue;
    if (!entry.isFile()) throw new Error(`Unexpected Windows bundle entry ${entry.name}.`);
    const file = join(entry.parentPath, entry.name);
    mappings.push([file, relative(bundle, file)]);
  }
  const mapFile = join(stage, "mapping.txt");
  await writeFile(mapFile, `[Files]\r\n${mappings.map(([source, target]) => `"${source}" "${target}"`).join("\r\n")}\r\n`);
  const { stdout } = await promisify(execFile)(values.makeappx ?? "makeappx.exe",
    ["pack", "/o", "/h", "SHA256", "/f", mapFile, "/p", destination], { windowsHide: true, timeout: 120_000 });
  console.log(stdout.trim());
  console.log(destination);
} finally {
  await rm(stage, { recursive: true, force: true });
}
