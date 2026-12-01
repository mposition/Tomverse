import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { VOICE_MODEL_PRICE_REGISTER } from "../lib/voiceInputPricing.ts";

// Drives the notifier as a process, the way the scheduled workflow runs it.
//
// The unit test beside this one covers the rule; this covers the script --
// grouping, the de-duplication marker, and what the comment actually says.
// A notice that is computed correctly and then posted twice, or posted with
// a marker that cannot be matched again, is still a broken notice.

const deadline = "2027-01-15";
const script = "scripts/notify-voice-price-reverification.mjs";
let fixture;

before(() => {
  fixture = mkdtempSync(join(tmpdir(), "voice-price-notifier-"));
  for (const directory of ["lib", "scripts"]) mkdirSync(join(fixture, directory));
  for (const file of [script, "lib/voiceTranscriptionPortCore.ts"]) {
    copyFileSync(file, join(fixture, file));
  }
  const register = VOICE_MODEL_PRICE_REGISTER.map((row) => ({
    ...row,
    verifiedAt: "2026-12-01",
    reverifyBy: deadline,
  }));
  writeFileSync(
    join(fixture, "lib/voiceInputPricing.ts"),
    `import { voicePriceReverificationNotices as noticesFor } from ${JSON.stringify(new URL("../lib/voiceInputPricing.ts", import.meta.url).href)};\n` +
      `export const VOICE_MODEL_PRICE_REGISTER = ${JSON.stringify(register)};\n` +
      "export const voicePriceReverificationNotices = (input) => noticesFor({ ...input, register: VOICE_MODEL_PRICE_REGISTER });\n"
  );
});
after(() => {
  if (fixture) rmSync(fixture, { recursive: true, force: true });
});

const run = (cwd, date) => {
  const result = spawnSync(
    process.execPath,
    [
      "--import",
      import.meta.resolve("tsx"),
      script,
      "--dry-run",
      `--now=${date}`,
    ],
    { cwd, encoding: "utf8", env: { ...process.env, GITHUB_TOKEN: "", GITHUB_REPOSITORY: "" } }
  );
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
};

const runDaysBeforeDeadline = (days) => {
  const now = new Date(`${deadline}T00:00:00Z`);
  now.setUTCDate(now.getUTCDate() - days);
  return run(fixture, now.toISOString().slice(0, 10));
};

test("nothing is sent while every deadline is outside the window", () => {
  const output = runDaysBeforeDeadline(31);
  assert.match(output, /Nothing to send/);
  assert.doesNotMatch(output, /would post/);
});

test("the thirty-day mark posts once, to the ticket the register names", () => {
  const output = runDaysBeforeDeadline(30);
  assert.match(output, /would post to #1247 \(30-day mark\)/);
  assert.equal(
    output.match(/would post to/g)?.length,
    1,
    "two models sharing a ticket and a deadline get one comment, not two"
  );
  assert.match(output, /gpt-4o-mini-transcribe/);
  assert.match(output, /gpt-4o-transcribe/);
});

test("each mark carries its own marker, or a later notice is suppressed by an earlier one", () => {
  // The defect this pins: matching on a marker that does not name the mark
  // meant the 30-day comment already on the thread would suppress the 14- and
  // 7-day ones, and the notice nearest the deadline is the one that matters.
  const marker = (output) =>
    /<!-- voice-price-reverification-notice:([^ ]+) -->/.exec(output)?.[1];
  const thirty = marker(runDaysBeforeDeadline(30));
  const fourteen = marker(runDaysBeforeDeadline(14));
  const seven = marker(runDaysBeforeDeadline(7));
  assert.equal(thirty, `${deadline}:30d`);
  assert.equal(fourteen, `${deadline}:14d`);
  assert.equal(seven, `${deadline}:7d`);
  assert.equal(new Set([thirty, fourteen, seven]).size, 3);
});

test("the marker carries the deadline, so moving it re-arms the notices", () => {
  // A deadline that moves is a new deadline. Keying the marker on the mark
  // alone would leave the next cycle silent because the last one had spoken.
  assert.ok(runDaysBeforeDeadline(30).includes(`notice:${deadline}:30d`));
});

test("the notice says what closes it, and does not offer to close it itself", () => {
  const output = runDaysBeforeDeadline(7);
  assert.match(output, /re-read the provider's own pricing page/);
  assert.match(output, /Moving the deadline without re-reading the price/);
  assert.match(
    output,
    /it does not block anything/,
    "the warning window has to say it is not the gate, or it reads as one"
  );
});

test("the deadline is still described as a gate, because it is one", () => {
  const output = runDaysBeforeDeadline(7);
  assert.match(output, /check:voice-price-register/);
  assert.match(output, /every pull request is blocked/);
});

test("the shipped register produces no notice near the previous deadline", () => {
  assert.match(run(process.cwd(), "2026-11-24"), /Nothing to send/);
});
