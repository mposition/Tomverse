export async function readSignedTimings(pairs, includeServer = false) {
  const { Client } = await import("pg");
  const { resolvePostgresConnectionConfig } = await import("../lib/postgresConnectionConfigCore.mjs");
  const config = resolvePostgresConnectionConfig(process.env.DATABASE_URL);
  const client = new Client({ connectionString: config.connectionString, options: config.poolOptions,
    connectionTimeoutMillis: 5000, statement_timeout: 10000 });
  await client.connect();
  try {
    await client.query("BEGIN READ ONLY");
    const suffixes = includeServer ? [":client", ":server"] : [":client"];
    const ids = pairs.flatMap(({ off, on }) => suffixes.flatMap(suffix => [off + suffix, on + suffix]));
    const result = await client.query('SELECT id, source, product, mode, "modelId", outcome, timings FROM "ResponseLatencySample" WHERE id = ANY($1::text[])', [ids]);
    await client.query("COMMIT");
    return result.rows;
  } finally { await client.end(); }
}
