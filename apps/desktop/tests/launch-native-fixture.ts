import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron as electron } from "@playwright/test";

const qaExecutable = process.env.TOMVERSE_DESKTOP_TASK_QA_EXECUTABLE;
const electronPath: string = qaExecutable ?? createRequire(import.meta.url)("electron");
const desktop = resolve(fileURLToPath(new URL("../", import.meta.url)));

export async function launchNativeFixture(descriptor: string, timeout = 20_000) {
  const fixtureArgs = ["--desktop-fixture", descriptor];
  const application = await electron.launch({
    executablePath: electronPath,
    args: qaExecutable ? fixtureArgs : [desktop, ...fixtureArgs],
    chromiumSandbox: !!qaExecutable,
    timeout,
  });
  if (qaExecutable) {
    try {
      assert.deepEqual(await application.evaluate(({ app }) => ({ packaged: app.isPackaged, name: app.getName() })),
        { packaged: true, name: "Tomverse Desktop Task QA" });
    } catch (error) {
      await application.close();
      throw error;
    }
  }
  return application;
}
