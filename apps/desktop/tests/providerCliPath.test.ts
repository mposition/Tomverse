import assert from "node:assert/strict";
import { access, chmod, copyFile, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { inspectCliPath } from "../src/host/provider-cli-path";

const windows = process.platform === "win32";
const codex = windows ? "codex.exe" : "codex";

test("CLI path checks use only the selected file and leave unknown binaries unverified", async () => {
  const root = await mkdtemp(join(tmpdir(), "tomverse-cli-path-"));
  try {
    const directory = join(root, "경로 with spaces & literal characters");
    await mkdir(directory);
    const file = join(directory, codex);
    assert.deepEqual(await inspectCliPath("openai", codex), { status: "invalidPath" });
    assert.deepEqual(await inspectCliPath("openai", file), { status: "fileMissing" });
    await writeFile(file, "This is the wrong binary.", { mode: 0o755 });
    assert.deepEqual(await inspectCliPath("openai", file), { status: "wrongFile" });
    await copyFile(process.execPath, file);
    await chmod(file, 0o755);
    assert.deepEqual(await inspectCliPath("anthropic", file), { status: "wrongFile" });
    assert.deepEqual(await inspectCliPath("openai", file), { status: "versionUnverified" });
    assert.deepEqual(await inspectCliPath("openai", `${file} --version`), { status: "wrongFile" });
    const bundle = join(directory, "zcode.cjs");
    await writeFile(bundle, "#!/usr/bin/env node\n");
    assert.deepEqual(await inspectCliPath("zhipu", bundle), { status: "versionUnverified" });

    if (windows) {
      const shim = join(directory, "codex.cmd");
      await writeFile(shim, '@echo off\r\necho ran>"%~dp0wrapper-ran.txt"\r\n');
      assert.deepEqual(await inspectCliPath("openai", shim), { status: "windowsShim" });
      assert.deepEqual(await inspectCliPath("openai", `${shim}" & whoami.exe`), { status: "wrongFile" });
      await assert.rejects(access(join(directory, "wrapper-ran.txt")), { code: "ENOENT" });
      assert.deepEqual(await inspectCliPath("openai", "\\\\example.invalid\\share\\codex.exe"), { status: "invalidPath" });
      assert.deepEqual(await inspectCliPath("openai", `${file}:codex.exe`), { status: "invalidPath" });
    } else {
      const alias = join(root, codex);
      await symlink(file, alias);
      assert.deepEqual(await inspectCliPath("openai", alias), { status: "versionUnverified" });
      await chmod(file, 0o644);
      assert.deepEqual(await inspectCliPath("openai", alias), { status: "wrongFile" });
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
