import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import test from "node:test";

import { parse as parseYaml } from "yaml";

import {
  assertCompletePartition,
  chunkByLength,
  parseUnitTestShard,
  partitionUnitTestFiles,
} from "../scripts/unit-test-shards.mjs";

/**
 * On a develop push the unit suite runs as two CI jobs (UNIT_TEST_SHARD=1/2, 2/2). The
 * risk in any split is a file that lands in no shard: every job is green and
 * the file never ran. These tests hold the split against the real tree and
 * the workflows against the split.
 */

const LANES = [
  { directory: "tests", suffixes: [".test.mjs", ".test.ts"] },
  { directory: "tests/client", suffixes: [".test.tsx", ".test.ts"] },
];

const realFiles = () =>
  LANES.flatMap(({ directory, suffixes }) =>
    readdirSync(directory)
      .filter((name) => suffixes.some((suffix) => name.endsWith(suffix)))
      .map((name) => `${directory}/${name}`)
  );

const realEntries = () => realFiles().map((path) => ({ path, weight: statSync(path).size }));

test("a shard is read as index/total, and anything else is refused", () => {
  assert.equal(parseUnitTestShard(undefined), null);
  assert.equal(parseUnitTestShard(""), null);
  assert.deepEqual(parseUnitTestShard("2/3"), { index: 2, total: 3 });
  for (const bad of ["0/3", "4/3", "1/0", "a/b", "1", "1/3/5", "-1/3"]) {
    assert.throws(() => parseUnitTestShard(bad), undefined, bad);
  }
});

test("every real test file is in exactly one shard, for any shard count", () => {
  const paths = realFiles();
  assert.ok(paths.length > 100, `expected the real suite, found ${paths.length} file(s)`);
  for (const total of [1, 2, 3, 4, 5]) {
    const shards = partitionUnitTestFiles(realEntries(), total);
    assert.equal(shards.length, total);
    assertCompletePartition(paths, shards);
    const sum = shards.reduce((count, shard) => count + shard.paths.length, 0);
    assert.equal(sum, paths.length);
  }
});

test("security, billing and audit-chain tests are all scheduled", () => {
  // Implied by the completeness test above; stated on its own because these
  // are the files a split must never drop.
  const shards = partitionUnitTestFiles(realEntries(), 2);
  const scheduled = new Set(shards.flatMap((shard) => shard.paths));
  const sensitive = realFiles().filter((path) =>
    /security|credit|billing|stripe|audit|ledger|pricing/i.test(path)
  );
  assert.ok(sensitive.length > 20, `expected many such files, found ${sensitive.length}`);
  for (const path of sensitive) assert.ok(scheduled.has(path), `${path} is in no shard`);
});

test("the split does not depend on the order files were listed in", () => {
  const entries = realEntries();
  const forward = partitionUnitTestFiles(entries, 2);
  const backward = partitionUnitTestFiles([...entries].reverse(), 2);
  assert.deepEqual(backward, forward);
});

test("shards are balanced to within one file's weight", () => {
  // The greedy rule's guarantee: the heaviest shard exceeds the lightest by at
  // most the heaviest single file.
  const entries = realEntries();
  const heaviest = Math.max(...entries.map((entry) => entry.weight));
  const weights = partitionUnitTestFiles(entries, 2).map((shard) => shard.weight);
  assert.ok(Math.max(...weights) - Math.min(...weights) <= heaviest, JSON.stringify(weights));
});

test("the self-check refuses a dropped, doubled or foreign file", () => {
  const paths = ["a", "b", "c"];
  assert.throws(() => assertCompletePartition(paths, [{ paths: ["a"] }, { paths: ["b"] }]), /in no shard/);
  assert.throws(() => assertCompletePartition(paths, [{ paths: ["a", "b"] }, { paths: ["b", "c"] }]), /shard 1 and shard 2/);
  assert.throws(() => assertCompletePartition(paths, [{ paths: ["a", "b", "c", "d"] }]), /not listed/);
  assert.throws(() => partitionUnitTestFiles([{ path: "a", weight: 1 }, { path: "a", weight: 2 }], 2), /twice/);
});

test("long path lists are chunked under the limit without losing any", () => {
  const items = Array.from({ length: 50 }, (_, i) => `tests/file-${i}.test.mjs`);
  const chunks = chunkByLength(items, 100);
  assert.deepEqual(chunks.flat(), items);
  for (const chunk of chunks) assert.ok(chunk.join(" ").length < 100, chunk.join(" "));
  assert.deepEqual(chunkByLength(items, Number.POSITIVE_INFINITY), [items]);
});

test("the develop push lane runs every shard index from 1 to N and tells the runner which", () => {
  // Same matrix shape as Admin Console E2E: `shard` lists the indices,
  // `shards` the one total, and both reach the runner.
  const job = parseYaml(readFileSync(".github/workflows/develop-push-unit-tests.yml", "utf8")).jobs["unit-shard"];
  const { shard, shards } = job.strategy.matrix;
  assert.equal(shards.length, 1, "one total for the whole matrix");
  assert.deepEqual(
    shard,
    Array.from({ length: shards[0] }, (_, i) => i + 1),
    "the matrix must list 1..shards with no gaps, or part of the suite runs nowhere"
  );
  assert.equal(job.strategy["fail-fast"], false);
  assert.match(job.name, /shard \$\{\{ matrix\.shard \}\}\/\$\{\{ matrix\.shards \}\}\)$/);
  const step = job.steps.find((candidate) => candidate.run === "npm run test:unit");
  assert.ok(step, "the job must run the whole-suite command, sharded by environment");
  assert.equal(step.env.UNIT_TEST_SHARD, "${{ matrix.shard }}/${{ matrix.shards }}");
});

test("the runner refuses file arguments and malformed shards instead of running everything", () => {
  const runner = (args, env = {}) =>
    spawnSync(process.execPath, ["scripts/run-unit-tests.mjs", ...args], {
      encoding: "utf8",
      env: { ...process.env, UNIT_TEST_SHARD: "", ...env },
      timeout: 30_000,
    });

  const withFile = runner(["tests/unitTestShards.test.mjs"]);
  assert.equal(withFile.status, 1);
  assert.match(withFile.stderr, /takes no arguments/);

  const badShard = runner([], { UNIT_TEST_SHARD: "4/3" });
  assert.equal(badShard.status, 1);
  assert.match(badShard.stderr, /does not exist/);
});
