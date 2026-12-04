import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { auth, type OAuthClientProvider, type OAuthDiscoveryState } from "@modelcontextprotocol/sdk/client/auth.js";
import type { OAuthClientInformationMixed, OAuthTokens } from "@modelcontextprotocol/sdk/shared/auth.js";
import { prisma } from "@/lib/prisma";
import { takeAuditChainLock } from "@/lib/adminAudit";
import { guardedMcpFetch, resolvePublicMcpEndpoint, validateMcpEndpoint } from "@/lib/mcpConnectorClient";
import { MCP_LIMITS, McpConnectorError, isCustomMcpServerId, mcpAuthorizationRedirect, mcpScopedServer, splitMcpScope, type McpServerPolicy } from "@/lib/mcpConnectorPolicy";
import { mcpServerFor } from "@/lib/mcpCustomServers";
import { auditMcp, connectMcp, decryptMcpSecret, encryptMcpSecret, mcpPolicyDigest } from "@/lib/mcpConnectorStore";
import { githubOAuthTokenRequest } from "@/lib/mcpConnectorGitHub";

// `scopes` is the user's choice; it rides in the encrypted (AES-GCM) flow secret.
type OAuthSecrets = { verifier?: string; clientInformation?: OAuthClientInformationMixed; tokens?: OAuthTokens; scopes?: string[] };
const stateDigest = (state: string) => createHash("sha256").update(state).digest("hex");
const ownOAuth = (server: McpServerPolicy) => {
  if (server.auth !== "oauth" || !server.oauth) throw new McpConnectorError("oauth_not_configured");
  const oauth = server.oauth;
  for (const url of [oauth.issuer, oauth.authorizationUrl, oauth.tokenUrl, ...(oauth.registrationUrl ? [oauth.registrationUrl] : [])]) {
    validateMcpEndpoint({ ...server, url }, true);
  }
  if (!oauth.clientId && !oauth.registrationUrl) throw new McpConnectorError("oauth_client_required");
  if (oauth.clientSecretEnv && (!oauth.clientId || !process.env[oauth.clientSecretEnv])) throw new McpConnectorError("oauth_client_required");
  if (oauth.clientId && oauth.tokenAuthMethod && oauth.tokenAuthMethod !== "none" && !oauth.clientSecretEnv) throw new McpConnectorError("oauth_client_required");
  return oauth;
};

// Explicit operator-registered metadata replaces untrusted discovery. Every
// token/registration destination is checked and pinned by the same egress code.
function discovery(server: McpServerPolicy): OAuthDiscoveryState {
  const oauth = ownOAuth(server);
  return { authorizationServerUrl: oauth.issuer,
    authorizationServerMetadata: {
      issuer: oauth.issuer, authorization_endpoint: oauth.authorizationUrl, token_endpoint: oauth.tokenUrl,
      ...(oauth.registrationUrl ? { registration_endpoint: oauth.registrationUrl } : {}),
      response_types_supported: ["code"], grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"], token_endpoint_auth_methods_supported: oauth.tokenAuthMethod ? [oauth.tokenAuthMethod] : ["client_secret_post", "none"],
    }, resourceMetadata: { resource: server.url, authorization_servers: [oauth.issuer], scopes_supported: oauth.scope.split(/\s+/).filter(Boolean) } };
}

async function runOAuth(input: { flowId: string; userId: string; server: McpServerPolicy; redirectUri: string; state: string;
  secrets: OAuthSecrets; code?: string; signal?: AbortSignal }) {
  const oauth = ownOAuth(input.server), state = input.secrets;
  const signal = AbortSignal.any([AbortSignal.timeout(MCP_LIMITS.requestMs), ...(input.signal ? [input.signal] : [])]);
  await resolvePublicMcpEndpoint({ ...input.server, url: oauth.authorizationUrl }, signal, true);
  let redirect: string | undefined;
  const save = async () => {
    const serialized = JSON.stringify(state);
    if (Buffer.byteLength(serialized) > 32_768) throw new McpConnectorError("oauth_response_limit");
    const updated = await prisma.mcpOAuthFlow.updateMany({ where: { id: input.flowId, userId: input.userId, state: { in: ["pending", "running"] }, expiresAt: { gt: new Date() } },
      data: { secretCiphertext: encryptMcpSecret(serialized) } });
    if (!updated.count) throw new McpConnectorError("oauth_flow_expired");
  };
  const provider: OAuthClientProvider = {
    redirectUrl: input.redirectUri,
    clientMetadata: { client_name: "Tomverse", redirect_uris: [input.redirectUri], grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"], token_endpoint_auth_method: oauth.tokenAuthMethod || (oauth.clientSecretEnv ? "client_secret_post" : "none"), scope: oauth.scope || undefined },
    state: () => input.state,
    clientInformation: () => oauth.clientId ? { client_id: oauth.clientId, issuer: oauth.issuer,
      token_endpoint_auth_method: oauth.tokenAuthMethod || (oauth.clientSecretEnv ? "client_secret_post" : "none"),
      ...(oauth.clientSecretEnv ? { client_secret: process.env[oauth.clientSecretEnv] } : {}) } : state.clientInformation,
    saveClientInformation: async info => {
      if (info.issuer !== oauth.issuer) throw new McpConnectorError("oauth_issuer_mismatch");
      if (oauth.tokenAuthMethod && oauth.tokenAuthMethod !== "none" && !info.client_secret) throw new McpConnectorError("oauth_client_required");
      state.clientInformation = info; await save();
    },
    tokens: () => state.tokens,
    saveTokens: async tokens => {
      if (tokens.issuer !== oauth.issuer || tokens.token_type.toLowerCase() !== "bearer" || tokens.access_token.length > 4096 || /\s/.test(tokens.access_token)) throw new McpConnectorError("oauth_token_refused");
      const allowed = new Set((oauth.tokenScope ?? oauth.scope).split(/\s+/).filter(Boolean));
      // A custom server that advertises no scope has no bound to compare;
      // all of its tool calls still need the user's confirmation.
      const unbounded = isCustomMcpServerId(input.server.id) && !allowed.size;
      if (tokens.scope && !unbounded && tokens.scope.split(/\s+/).some(scope => !allowed.has(scope))) throw new McpConnectorError("oauth_scope_expanded");
      state.tokens = tokens; await save();
    },
    redirectToAuthorization: url => {
      const allowed = new URL(oauth.authorizationUrl);
      if (url.origin !== allowed.origin || url.pathname !== allowed.pathname || url.username || url.password || url.hash || url.searchParams.get("redirect_uri") !== input.redirectUri || url.searchParams.get("state") !== input.state || url.searchParams.get("code_challenge_method") !== "S256")
        throw new McpConnectorError("oauth_redirect_refused");
      redirect = mcpAuthorizationRedirect(url, oauth.authorizationParams);
    },
    saveCodeVerifier: async verifier => { state.verifier = verifier; await save(); },
    codeVerifier: () => { if (!state.verifier) throw new McpConnectorError("oauth_verifier_missing"); return state.verifier; },
    discoveryState: () => discovery(input.server),
    // Never let discovery invalidation broaden the configured issuer/endpoints.
    invalidateCredentials: async kind => {
      if (kind === "all" || kind === "tokens") delete state.tokens;
      if (kind === "all" || kind === "client") delete state.clientInformation;
      if (kind === "all" || kind === "verifier") delete state.verifier;
      await save();
    },
  };
  const endpoints = [oauth.tokenUrl, ...(oauth.registrationUrl ? [oauth.registrationUrl] : [])];
  const registeredEndpoints = new Set(endpoints.map(url => new URL(url).href));
  // Only a registration endpoint distinct from the token endpoint identifies a registration request by URL.
  const registrationEndpoint = oauth.registrationUrl && new URL(oauth.registrationUrl).href !== new URL(oauth.tokenUrl).href ? new URL(oauth.registrationUrl).href : undefined;
  let oauthRequests = 0;
  const outcome = await auth(provider, { serverUrl: input.server.url, scope: oauth.scope, authorizationCode: input.code,
    fetchFn: async (url, init) => {
      const target = String(url instanceof Request ? url.url : url);
      if (!registeredEndpoints.has(target)) throw new McpConnectorError("oauth_discovery_refused");
      if (++oauthRequests > 8) throw new McpConnectorError("request_limit");
      const info = await provider.clientInformation();
      const basic = target === new URL(oauth.tokenUrl).href && oauth.tokenAuthMethod === "client_secret_basic" && info && "client_secret" in info && info.client_secret
        ? `Basic ${Buffer.from(`${info.client_id}:${info.client_secret}`, "latin1").toString("base64")}` : undefined;
      const fetcher = guardedMcpFetch({ ...input.server, url: target }, null, signal, true, basic);
      try { return await fetcher(url, githubOAuthTokenRequest(input.server, target, init)); }
      catch (error) {
        // The guarded fetch reports 401/403 as reauth_required. At dynamic registration that is a
        // provider admitting only clients it approved (Figma's remote MCP): the person is told the
        // service refuses Tomverse, since retrying cannot help.
        if (target === registrationEndpoint && error instanceof McpConnectorError && error.code === "reauth_required") throw new McpConnectorError("oauth_registration_refused", 403);
        throw error;
      }
    } });
  return { outcome, redirect, secrets: state };
}

/** Validated user scope choice for a new flow; undefined when the server's scope is fixed. */
function chosenMcpScopes(server: McpServerPolicy, scopes: string[] | undefined) {
  if (!server.oauth?.selectableScopes) {
    if (scopes) throw new McpConnectorError("oauth_scope_not_allowed");
    return undefined;
  }
  const chosen = scopes ?? splitMcpScope(server.oauth.scope);
  if (!chosen.length) throw new McpConnectorError("oauth_scope_required");
  mcpScopedServer(server, chosen);
  const selectable = server.oauth.selectableScopes;
  return selectable.filter(scope => chosen.includes(scope));
}

export async function startMcpOAuth(userId: string, serverId: string, redirectUri: string, signal?: AbortSignal, scopes?: string[]) {
  const policy = await mcpServerFor(userId, serverId); ownOAuth(policy);
  const chosen = chosenMcpScopes(policy, scopes), server = mcpScopedServer(policy, chosen), policyDigest = mcpPolicyDigest(policy, chosen);
  const previous = await prisma.mcpConnection.findUnique({ where: { userId_serverId: { userId, serverId } }, select: { version: true, oauthCiphertext: true, policyDigest: true } });
  const state = randomBytes(32).toString("base64url");
  // Saved tokens are reused only under the identical policy and scope choice.
  const secrets: OAuthSecrets = previous?.policyDigest === policyDigest && previous.oauthCiphertext ? JSON.parse(decryptMcpSecret(previous.oauthCiphertext) || "{}") : {};
  if (chosen) secrets.scopes = chosen; else delete secrets.scopes;
  const flow = await prisma.$transaction(async tx => {
    await takeAuditChainLock(tx);
    if (await tx.mcpOAuthFlow.count({ where: { userId, expiresAt: { gt: new Date() } } }) >= 8) throw new McpConnectorError("oauth_flow_limit", 429);
    const row = await tx.mcpOAuthFlow.create({ data: { userId, serverId, policyDigest, connectionVersion: previous?.version,
      stateHash: stateDigest(state), redirectUri, secretCiphertext: encryptMcpSecret(JSON.stringify(secrets)), expiresAt: new Date(Date.now() + MCP_LIMITS.pendingMs) } });
    await auditMcp(tx, userId, "authorization_started", row.id, "McpOAuthFlow");
    return row;
  });
  try {
    const result = await runOAuth({ flowId: flow.id, userId, server, redirectUri, state, secrets, signal });
    if (result.outcome === "AUTHORIZED" && result.secrets.tokens) {
      await prisma.mcpOAuthFlow.update({ where: { id: flow.id }, data: { state: "used", secretCiphertext: null } });
      return { status: "connected", connection: await connectMcp(userId, serverId, undefined, signal,
        { tokens: result.secrets.tokens, clientInformation: result.secrets.clientInformation, expectedVersion: previous?.version ?? null, scopes: chosen }) };
    }
    if (!result.redirect) throw new McpConnectorError("oauth_redirect_missing");
    return { status: "authorization_required", authorizationUrl: result.redirect };
  } catch (error) {
    await prisma.mcpOAuthFlow.updateMany({ where: { id: flow.id }, data: { state: "failed", secretCiphertext: null } });
    if (error instanceof McpConnectorError && error.code === "oauth_registration_refused") throw error;
    throw new McpConnectorError("oauth_authorization_failed", 502);
  }
}

function flowPolicyCurrent(server: McpServerPolicy, digest: string, scopes?: string[]) {
  try { return digest === mcpPolicyDigest(server, scopes); } catch { return false; }
}

export async function completeMcpOAuth(userId: string, state: string, code: string, issuer?: string, signal?: AbortSignal) {
  const flow = await prisma.$transaction(async tx => {
    await takeAuditChainLock(tx);
    const row = await tx.mcpOAuthFlow.findFirst({ where: { userId, stateHash: stateDigest(state), state: "pending", expiresAt: { gt: new Date() } } });
    if (!row?.secretCiphertext) throw new McpConnectorError("oauth_flow_expired", 409);
    const server = await mcpServerFor(userId, row.serverId, tx);
    const secrets: OAuthSecrets = JSON.parse(decryptMcpSecret(row.secretCiphertext) || "{}");
    if (!flowPolicyCurrent(server, row.policyDigest, secrets.scopes) || (issuer && issuer !== server.oauth?.issuer)) throw new McpConnectorError("oauth_issuer_mismatch");
    const claimed = await tx.mcpOAuthFlow.updateMany({ where: { id: row.id, userId, state: "pending" }, data: { state: "running" } });
    if (!claimed.count) throw new McpConnectorError("oauth_flow_expired", 409);
    await auditMcp(tx, userId, "authorization_claimed", row.id, "McpOAuthFlow");
    return { ...row, secrets };
  });
  try {
    const server = mcpScopedServer(await mcpServerFor(userId, flow.serverId), flow.secrets.scopes);
    const result = await runOAuth({ flowId: flow.id, userId, server, redirectUri: flow.redirectUri, state,
      secrets: flow.secrets, code, signal });
    if (result.outcome !== "AUTHORIZED" || !result.secrets.tokens) throw new McpConnectorError("oauth_token_missing");
    const connection = await connectMcp(userId, flow.serverId, undefined, signal,
      { tokens: result.secrets.tokens, clientInformation: result.secrets.clientInformation, expectedVersion: flow.connectionVersion, scopes: flow.secrets.scopes });
    await prisma.mcpOAuthFlow.update({ where: { id: flow.id }, data: { state: "used", secretCiphertext: null } });
    return connection;
  } catch { await prisma.mcpOAuthFlow.updateMany({ where: { id: flow.id }, data: { state: "failed", secretCiphertext: null } }); throw new McpConnectorError("oauth_authorization_failed", 502); }
}
