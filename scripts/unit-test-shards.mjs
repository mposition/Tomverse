/**
 * How the unit suite is split across CI jobs.
 *
 * On a develop push the suite ran as one job of about 13.5 minutes on a 4-core
 * runner, and that one job was the last check Railway waited for before
 * deploying. Splitting it across `UNIT_TEST_SHARD=<index>/<total>` jobs runs
 * the same files on parallel machines; nothing is skipped, only spread out.
 *
 * The split is by file size, largest first, each file going to the shard with
 * the least weight so far (longest-processing-time greedy). Size is a proxy for
 * run time: the CI log does not say which file a test came from, so there is no
 * per-file timing to read. The rule is deterministic -- the same tree always
 * gives the same split, on any machine -- and every file lands in exactly one
 * shard, which `assertCompletePartition` re-checks on every sharded run and
 * tests/unitTestShards.test.mjs checks against the real tree.
 *
 * Pure: callers supply the file list and the weights.
 */

const SHARD_PATTERN = /^([1-9][0-9]*)\/([1-9][0-9]*)$/;

/**
 * Reads `"<index>/<total>"`, 1-based. Empty or missing means "not sharded" and
 * returns null; anything else that is not a valid shard throws, so a typo in a
 * workflow fails the job instead of quietly running the whole suite (or none).
 */
export function parseUnitTestShard(value) {
  if (value === undefined || value === null || value === "") return null;
  const match = SHARD_PATTERN.exec(String(value).trim());
  if (!match) {
    throw new Error(`A unit test shard must look like "2/3"; received "${value}".`);
  }
  const index = Number(match[1]);
  const total = Number(match[2]);
  if (index > total) {
    throw new Error(`Unit test shard ${index}/${total} does not exist: the index is larger than the total.`);
  }
  return { index, total };
}

/**
 * Splits `entries` (`{ path, weight }`) into `total` arrays of paths.
 *
 * Heaviest first; ties broken by path so the order never depends on how the
 * caller listed them. Each entry goes to the lightest shard, ties to the lowest
 * index. Each returned shard is sorted by path for readable logs.
 */
export function partitionUnitTestFiles(entries, total) {
  if (!Number.isInteger(total) || total < 1) {
    throw new Error(`A unit test partition needs a positive shard total; received ${total}.`);
  }
  const seen = new Set();
  for (const { path, weight } of entries) {
    if (seen.has(path)) throw new Error(`${path} is listed twice.`);
    seen.add(path);
    if (!Number.isFinite(weight) || weight < 0) {
      throw new Error(`${path} has an invalid weight: ${weight}.`);
    }
  }

  const ordered = [...entries].sort((a, b) => b.weight - a.weight || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const shards = Array.from({ length: total }, () => ({ paths: [], weight: 0 }));
  for (const entry of ordered) {
    let lightest = 0;
    for (let i = 1; i < total; i += 1) {
      if (shards[i].weight < shards[lightest].weight) lightest = i;
    }
    shards[lightest].paths.push(entry.path);
    shards[lightest].weight += entry.weight;
  }
  return shards.map((shard) => ({ paths: shard.paths.sort(), weight: shard.weight }));
}

/**
 * Throws unless every path is in exactly one shard and no shard holds a path
 * that was not asked for. This is the self-check: a sharded run that dropped
 * or doubled a file would otherwise still go green.
 */
export function assertCompletePartition(paths, shards) {
  const owner = new Map();
  shards.forEach((shard, index) => {
    for (const path of shard.paths) {
      if (owner.has(path)) {
        throw new Error(`${path} is in shard ${owner.get(path) + 1} and shard ${index + 1}.`);
      }
      owner.set(path, index);
    }
  });
  const missing = paths.filter((path) => !owner.has(path));
  if (missing.length > 0) {
    throw new Error(`${missing.length} unit test file(s) are in no shard: ${missing.slice(0, 10).join(", ")}`);
  }
  const expected = new Set(paths);
  const extra = [...owner.keys()].filter((path) => !expected.has(path));
  if (extra.length > 0) {
    throw new Error(`Shards hold ${extra.length} file(s) that were not listed: ${extra.slice(0, 10).join(", ")}`);
  }
}

/**
 * Splits a list of command-line arguments into runs whose joined length stays
 * under `limit` characters. Only Windows needs it (32,767-character command
 * line); a sharded run passes explicit paths, which a third of the suite can
 * push past that.
 */
export function chunkByLength(items, limit) {
  const chunks = [];
  let current = [];
  let length = 0;
  for (const item of items) {
    const cost = item.length + 1;
    if (current.length > 0 && length + cost > limit) {
      chunks.push(current);
      current = [];
      length = 0;
    }
    current.push(item);
    length += cost;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}
