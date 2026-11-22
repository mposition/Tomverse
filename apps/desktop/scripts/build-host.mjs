import { copyFile } from "node:fs/promises";
import { build } from "esbuild";

const updateOrigin = process.env.TOMVERSE_DESKTOP_UPDATE_ORIGIN ?? "";
if (updateOrigin && !/^https:\/\/[A-Za-z0-9.-]+$/.test(updateOrigin)) {
  throw new Error("Set TOMVERSE_DESKTOP_UPDATE_ORIGIN to the HTTPS release origin without a port or path.");
}

await build({
  entryPoints: ["main", "preload", "runner-process"].map((name) => ({
    in: `src/host/${name}.ts`,
    out: name,
  })),
  bundle: true,
  platform: "node",
  target: "node22",
  format: "cjs",
  external: ["electron"],
  outExtension: { ".js": ".cjs" },
  outdir: "dist/host",
  define: {
    DESKTOP_UPDATE_ORIGIN: JSON.stringify(updateOrigin),
    DESKTOP_FIXTURE_ALLOWED: String(!process.argv.includes("--packaged")),
    DESKTOP_AUTH_ALLOWED: String(process.env.TOMVERSE_DESKTOP_AUTH_ENABLED === "true"),
  },
  minifySyntax: process.argv.includes("--packaged"),
});

await copyFile("../../public/tomverse-logo.png", "dist/host/tomverse-icon.png");
