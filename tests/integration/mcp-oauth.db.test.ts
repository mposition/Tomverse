import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { before, after, test } from "node:test";
import { prisma } from "@/lib/prisma";
import { startMcpSyntheticServer } from "../fixtures/mcpSyntheticServer";
import { startMcpOAuth, completeMcpOAuth } from "@/lib/mcpConnectorOAuth";
import { decryptMcpSecret, disconnectMcp, encryptMcpSecret, grantMcpTools, listMcpConnections, ownMcpConnection } from "@/lib/mcpConnectorStore";
import { invokeMcpTool } from "@/lib/mcpConnectorExecution";
import { buildAccountDataExport } from "@/lib/accountDataExport";
import { assertMcpTestDatabase } from "../fixtures/mcpTestDatabase";
let fixture: Awaited<ReturnType<typeof startMcpSyntheticServer>>;
const alice = `mcp-oauth-${randomUUID()}`, bob = `mcp-oauth-${randomUUID()}`;
const callback = "http://127.0.0.1:3131/api/mcp/oauth/callback";
before(async () => {
  assertMcpTestDatabase();
  process.env.MCP_CONNECTOR_PREVIEW_ENABLED = "true"; process.env.MCP_CONNECTOR_SYNTHETIC_OAUTH = "true";
  process.env.OAUTH_TOKEN_ENCRYPTION_KEY = "synthetic-mcp-encryption-key-32-characters";
  process.env.NEXTAUTH_SECRET = "synthetic-mcp-audit-integrity-key";
  fixture = await startMcpSyntheticServer(); process.env.MCP_CONNECTOR_SYNTHETIC_PORT = String(fixture.port);
  await prisma.user.createMany({ data: [{ id: alice }, { id: bob }] });
});
after(async () => { await prisma.user.deleteMany({ where: { id: { in: [alice, bob] } } }); await fixture.close(); await prisma.$disconnect(); });
async function authorize(userId: string) {
  const started = await startMcpOAuth(userId, "synthetic", callback);
  assert.equal(started.status, "authorization_required"); assert.ok(started.authorizationUrl);
  const url = new URL(started.authorizationUrl);
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("redirect_uri"), callback);
  assert.equal(url.searchParams.get("resource"), `http://127.0.0.1:${fixture.port}/mcp`);
  // A profile without authorizationParams gets no Google-only parameters.
  assert.equal(url.searchParams.has("access_type"), false); assert.equal(url.searchParams.has("prompt"), false);
  const response = await fetch(url, { redirect: "manual" }); assert.equal(response.status, 302);
  const location = new URL(response.headers.get("location")!);
  return { state: location.searchParams.get("state")!, code: location.searchParams.get("code")!, issuer: location.searchParams.get("iss")! };
}
test("SDK dynamic registration, PKCE code exchange and MCP connect keep secrets server-side", async () => {
  const flow = await authorize(alice);
  const before = await prisma.mcpOAuthFlow.findUniqueOrThrow({ where: { stateHash: createHash("sha256").update(flow.state).digest("hex") } });
  assert.ok(before.secretCiphertext?.startsWith("enc:v1:")); assert.notEqual(before.stateHash, flow.state);
  const connected = await completeMcpOAuth(alice, flow.state, flow.code, flow.issuer);
  assert.ok(connected.catalog.some(t => t.name === "read")); assert.equal(fixture.tokenExchanges, 1);
  assert.ok(fixture.oauthMcpRequests >= 2);
  const row = await prisma.mcpConnection.findUniqueOrThrow({ where: { id: connected.id } });
  assert.equal(decryptMcpSecret(row.credentialCiphertext), "synthetic-oauth-access");
  assert.ok(row.oauthCiphertext?.startsWith("enc:v1:"));
  await grantMcpTools(alice, row.id, ["read"], row.version);
  const active = await ownMcpConnection(alice, row.id);
  const read = await invokeMcpTool({ userId: alice, connectionId: row.id, version: active.version, name: "read", args: { id: "release" } });
  assert.equal(read.sources.length, 1);
  await assert.rejects(() => invokeMcpTool({ userId: alice, connectionId: row.id, version: active.version, name: "read", args: { id: "credential_echo" } }), { code: "credential_echo_refused" });
  const after = await prisma.mcpOAuthFlow.findUniqueOrThrow({ where: { id: before.id } });
  assert.equal(after.state, "used"); assert.equal(after.secretCiphertext, null);
  const publicData = JSON.stringify([await listMcpConnections(alice), (await buildAccountDataExport(alice)).data.plugin_authorizations]);
  for (const secret of ["synthetic-oauth-access", "secretCiphertext", "stateHash", "code_verifier"]) assert.equal(publicData.includes(secret), false);
  await assert.rejects(() => completeMcpOAuth(alice, flow.state, flow.code, flow.issuer), { code: "oauth_flow_expired" });
});
test("callbacks reject another account and issuer mismatch before token exchange", async () => {
  const flow = await authorize(bob), count = fixture.tokenExchanges;
  await assert.rejects(() => completeMcpOAuth(alice, flow.state, flow.code, flow.issuer), { code: "oauth_flow_expired" });
  await assert.rejects(() => completeMcpOAuth(bob, flow.state, flow.code, "http://169.254.169.254"), { code: "oauth_issuer_mismatch" });
  assert.equal(fixture.tokenExchanges, count);
  await completeMcpOAuth(bob, flow.state, flow.code, flow.issuer);
});
test("PKCE mismatch fails without a connection or saved secret", async () => {
  const flow = await authorize(bob);
  const row = await prisma.mcpOAuthFlow.findUniqueOrThrow({ where: { stateHash: createHash("sha256").update(flow.state).digest("hex") } });
  const secrets = JSON.parse(decryptMcpSecret(row.secretCiphertext)!); secrets.verifier = "incorrect-verifier";
  await prisma.mcpOAuthFlow.update({ where: { id: row.id }, data: { secretCiphertext: encryptMcpSecret(JSON.stringify(secrets)) } });
  await assert.rejects(() => completeMcpOAuth(bob, flow.state, flow.code, flow.issuer), { code: "oauth_authorization_failed" });
  assert.equal((await prisma.mcpOAuthFlow.findUniqueOrThrow({ where: { id: row.id } })).secretCiphertext, null);
});
test("expiry and disconnect invalidate outstanding authorization and account deletion cascades flows", async () => {
  const expired = await authorize(alice);
  await prisma.mcpOAuthFlow.updateMany({ where: { userId: alice, state: "pending" }, data: { expiresAt: new Date(0) } });
  await assert.rejects(() => completeMcpOAuth(alice, expired.state, expired.code, expired.issuer), { code: "oauth_flow_expired" });
  const pending = await authorize(alice);
  const row = await prisma.mcpConnection.findUniqueOrThrow({ where: { userId_serverId: { userId: alice, serverId: "synthetic" } } });
  await disconnectMcp(alice, row.id);
  await assert.rejects(() => completeMcpOAuth(alice, pending.state, pending.code, pending.issuer), { code: "oauth_flow_expired" });
  const disconnected = await prisma.mcpConnection.findUniqueOrThrow({ where: { id: row.id } });
  assert.equal(disconnected.credentialCiphertext, null); assert.equal(disconnected.oauthCiphertext, null);
  await prisma.user.delete({ where: { id: bob } });
  assert.equal(await prisma.mcpOAuthFlow.count({ where: { userId: bob } }), 0);
});
test("OAuth token redirects cannot forward credentials to a metadata endpoint", async () => {
  const flow = await authorize(alice), count = fixture.tokenExchanges;
  fixture.setOAuthRedirect(true);
  try { await assert.rejects(() => completeMcpOAuth(alice, flow.state, flow.code, flow.issuer), { code: "oauth_authorization_failed" }); }
  finally { fixture.setOAuthRedirect(false); }
  assert.equal(fixture.tokenExchanges, count);
  assert.equal((await prisma.mcpConnection.findUniqueOrThrow({ where: { userId_serverId: { userId: alice, serverId: "synthetic" } } })).status, "disconnected");
});

test("a provider that refuses dynamic registration is reported as refusing Tomverse, not as a generic failure", async () => {
  const refusing = await startMcpSyntheticServer({ refuseRegistration: true });
  const owner = `mcp-refused-${randomUUID()}`;
  const oldPort = process.env.MCP_CONNECTOR_SYNTHETIC_PORT;
  process.env.MCP_CONNECTOR_SYNTHETIC_PORT = String(refusing.port);
  await prisma.user.create({ data: { id: owner } });
  try {
    await assert.rejects(() => startMcpOAuth(owner, "synthetic", callback), { code: "oauth_registration_refused", status: 403 });
    const flows = await prisma.mcpOAuthFlow.findMany({ where: { userId: owner } });
    assert.equal(flows.length, 1); assert.equal(flows[0].state, "failed"); assert.equal(flows[0].secretCiphertext, null);
    assert.equal(await prisma.mcpConnection.count({ where: { userId: owner } }), 0);
  } finally {
    process.env.MCP_CONNECTOR_SYNTHETIC_PORT = oldPort;
    await prisma.user.deleteMany({ where: { id: owner } }); await refusing.close();
  }
});
test("SDK confidential DCR uses bound Basic client authentication with an empty provider scope", async () => {
  const basic = await startMcpSyntheticServer({ basicClientAuth: true, noScope: true, grantedScope: "documents:read" });
  const owner = `mcp-basic-${randomUUID()}`;
  const oldPort = process.env.MCP_CONNECTOR_SYNTHETIC_PORT;
  process.env.MCP_CONNECTOR_SYNTHETIC_PORT = String(basic.port);
  process.env.MCP_CONNECTOR_SYNTHETIC_TOKEN_AUTH_METHOD = "client_secret_basic";
  process.env.MCP_CONNECTOR_SYNTHETIC_NO_SCOPE = "true";
  process.env.MCP_CONNECTOR_SYNTHETIC_TOKEN_SCOPE = "documents:read";
  await prisma.user.create({ data: { id: owner } });
  try {
    const started = await startMcpOAuth(owner, "synthetic", callback);
    const authorization = new URL(started.authorizationUrl!);
    assert.equal(authorization.searchParams.get("scope"), null);
    const response = await fetch(authorization, { redirect: "manual" });
    const returned = new URL(response.headers.get("location")!);
    const connected = await completeMcpOAuth(owner, returned.searchParams.get("state")!, returned.searchParams.get("code")!, returned.searchParams.get("iss")!);
    assert.ok(connected.catalog.some(tool => tool.name === "read"));
    assert.equal(basic.tokenExchanges, 1); assert.ok(basic.oauthMcpRequests >= 2);
    const row = await prisma.mcpConnection.findUniqueOrThrow({ where: { id: connected.id } });
    assert.ok(row.oauthCiphertext?.startsWith("enc:v1:"));
    assert.equal(row.oauthCiphertext?.includes("synthetic-oauth-client-secret"), false);
    assert.equal(JSON.stringify(await listMcpConnections(owner)).includes("synthetic-oauth-client-secret"), false);
    process.env.MCP_CONNECTOR_SYNTHETIC_TOKEN_SCOPE = "documents:other";
    const rejected = await startMcpOAuth(owner, "synthetic", callback);
    const rejectedResponse = await fetch(rejected.authorizationUrl!, { redirect: "manual" });
    const rejectedCallback = new URL(rejectedResponse.headers.get("location")!);
    const mcpRequests = basic.oauthMcpRequests;
    await assert.rejects(() => completeMcpOAuth(owner, rejectedCallback.searchParams.get("state")!, rejectedCallback.searchParams.get("code")!, rejectedCallback.searchParams.get("iss")!),
      { code: "oauth_authorization_failed" });
    assert.equal(basic.oauthMcpRequests, mcpRequests);
  } finally {
    process.env.MCP_CONNECTOR_SYNTHETIC_PORT = oldPort;
    delete process.env.MCP_CONNECTOR_SYNTHETIC_TOKEN_AUTH_METHOD;
    delete process.env.MCP_CONNECTOR_SYNTHETIC_NO_SCOPE;
    delete process.env.MCP_CONNECTOR_SYNTHETIC_TOKEN_SCOPE;
    await prisma.user.deleteMany({ where: { id: owner } }); await basic.close();
  }
});

test("user-chosen scopes are validated, stored encrypted, bound the token and stay owner-isolated", async () => {
  const carol = `mcp-scope-${randomUUID()}`, dave = `mcp-scope-${randomUUID()}`;
  process.env.MCP_CONNECTOR_SYNTHETIC_SELECTABLE_SCOPES = "read write admin";
  await prisma.user.createMany({ data: [{ id: carol }, { id: dave }] });
  const follow = async (authorizationUrl: string) => {
    const location = new URL((await fetch(authorizationUrl, { redirect: "manual" })).headers.get("location")!);
    return { state: location.searchParams.get("state")!, code: location.searchParams.get("code")!, issuer: location.searchParams.get("iss")! };
  };
  try {
    await assert.rejects(() => startMcpOAuth(carol, "synthetic", callback, undefined, ["read", "delete"]), { code: "oauth_scope_not_allowed" });
    assert.equal(await prisma.mcpOAuthFlow.count({ where: { userId: carol } }), 0);

    // The fixture grants "read write"; a token wider than the user's choice is refused.
    const narrow = await startMcpOAuth(carol, "synthetic", callback, undefined, ["read"]);
    assert.equal(new URL(narrow.authorizationUrl!).searchParams.get("scope"), "read");
    const narrowCallback = await follow(narrow.authorizationUrl!);
    await assert.rejects(() => completeMcpOAuth(carol, narrowCallback.state, narrowCallback.code, narrowCallback.issuer), { code: "oauth_authorization_failed" });
    assert.equal(await prisma.mcpConnection.count({ where: { userId: carol } }), 0);

    const wide = await startMcpOAuth(carol, "synthetic", callback, undefined, ["admin", "read", "write"]);
    assert.equal(new URL(wide.authorizationUrl!).searchParams.get("scope"), "read write admin");
    const wideCallback = await follow(wide.authorizationUrl!);
    const flow = await prisma.mcpOAuthFlow.findUniqueOrThrow({ where: { stateHash: createHash("sha256").update(wideCallback.state).digest("hex") } });
    assert.equal(flow.secretCiphertext?.includes("admin"), false);
    assert.deepEqual(JSON.parse(decryptMcpSecret(flow.secretCiphertext)!).scopes, ["read", "write", "admin"]);
    // Another account cannot finish this flow or see the connection.
    await assert.rejects(() => completeMcpOAuth(dave, wideCallback.state, wideCallback.code, wideCallback.issuer), { code: "oauth_flow_expired" });
    const connected = await completeMcpOAuth(carol, wideCallback.state, wideCallback.code, wideCallback.issuer);
    const row = await prisma.mcpConnection.findUniqueOrThrow({ where: { id: connected.id } });
    assert.equal(row.oauthCiphertext?.includes("admin"), false);
    const [listed] = await listMcpConnections(carol);
    assert.equal(listed.status, "connected"); assert.deepEqual(listed.scopes, ["read", "write", "admin"]);
    await ownMcpConnection(carol, row.id);
    assert.deepEqual(await listMcpConnections(dave), []);
    await assert.rejects(() => ownMcpConnection(dave, row.id), { code: "connection_not_found" });

    // Changing the choice is a new authorization: the saved token is not reused.
    const changed = await startMcpOAuth(carol, "synthetic", callback, undefined, ["read", "write"]);
    assert.equal(changed.status, "authorization_required");

    // Narrowing the operator bound below the stored choice makes the connection unavailable.
    process.env.MCP_CONNECTOR_SYNTHETIC_SELECTABLE_SCOPES = "read write";
    await assert.rejects(() => ownMcpConnection(carol, row.id), { code: "connection_unavailable" });
    assert.equal((await listMcpConnections(carol))[0].status, "unavailable");
    process.env.MCP_CONNECTOR_SYNTHETIC_SELECTABLE_SCOPES = "read write admin";
    await ownMcpConnection(carol, row.id);

    // A fixed-scope server accepts no user choice.
    delete process.env.MCP_CONNECTOR_SYNTHETIC_SELECTABLE_SCOPES;
    await assert.rejects(() => startMcpOAuth(carol, "synthetic", callback, undefined, ["read"]), { code: "oauth_scope_not_allowed" });
    await assert.rejects(() => ownMcpConnection(carol, row.id), { code: "connection_unavailable" });
  } finally {
    delete process.env.MCP_CONNECTOR_SYNTHETIC_SELECTABLE_SCOPES;
    await prisma.user.deleteMany({ where: { id: { in: [carol, dave] } } });
  }
});
