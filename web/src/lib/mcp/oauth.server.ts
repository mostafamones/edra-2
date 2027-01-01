import "@tanstack/react-start/server-only";
import { getRequest } from "@/lib/server/request";
import { platformOrigin } from "@/lib/routing";
import { cookieAuthority, bearerAuthority } from "@/lib/supabase/authority";
import { createClient } from "@/lib/supabase/server";
import { listStaffAcademies } from "@/modules/academies/server";
import type { GrantNamespace } from "./grants";

export const mcpPath = "/api/mcp";
export const consentPath = "/auth/chatgpt";
export const protectedPath = "/.well-known/oauth-protected-resource/api/mcp";
export const scope = "edra:lessons:read";
export const draftScope = "edra:lessons:draft";
export const scopes = [scope, draftScope];
const verifierPattern = /^[A-Za-z0-9._~-]{43,128}$/;
const credentialPattern = /^([a-f0-9]{32})\.([a-f0-9]{64})$/;
const oauthFields = ["response_type", "client_id", "redirect_uri", "resource", "scope", "state", "code_challenge", "code_challenge_method"] as const;

type Client = { clientId: string; redirectUri: string; label: string; usesClientMetadata: boolean };
/**
 * Assistants trusted by their pinned Client ID Metadata Document and callback. Each document is fetched from this
 * exact URL (never one supplied by a request) and must still list the callback before a connection is approved.
 */
export const trustedClients: Client[] = [
  { clientId: "https://chatgpt.com/oauth/client.json", redirectUri: "https://chatgpt.com/connector_platform_oauth_redirect", label: "ChatGPT", usesClientMetadata: true },
  { clientId: "https://claude.ai/oauth/mcp-oauth-client-metadata", redirectUri: "https://claude.ai/api/mcp/auth_callback", label: "Claude", usesClientMetadata: true },
];

/** An optional operator-registered public client (EDRA_MCP_CLIENT_ID + EDRA_MCP_REDIRECT_URI) besides the trusted ones. */
function operatorClient(): Client | null | undefined {
  const { EDRA_MCP_CLIENT_ID: clientId, EDRA_MCP_REDIRECT_URI: redirectUri } = process.env;
  if (!clientId && !redirectUri) return undefined;
  const trusted = trustedClients.find(client => client.clientId === clientId);
  if (trusted) return redirectUri === trusted.redirectUri ? trusted : null;
  if (!clientId || !/^[a-zA-Z0-9_-]{3,100}$/.test(clientId) || !redirectUri) return null;
  try {
    const callback = new URL(redirectUri);
    if (callback.protocol !== "https:" || callback.username || callback.password || callback.hash) return null;
    return { clientId, redirectUri, label: clientId, usesClientMetadata: false };
  } catch { return null; }
}

export function config() {
  const key = process.env.EDRA_MCP_GRANT_KEY;
  if (!key || !/^[a-f0-9]{64}$/i.test(key)) return null;
  const operator = operatorClient();
  if (operator === null) return null;
  try {
    const origin = new URL(platformOrigin("staff")).origin;
    if (!origin.startsWith("https://")) return null;
    const clients = operator && !trustedClients.includes(operator) ? [...trustedClients, operator] : trustedClients;
    return { key, origin, resource: origin + mcpPath, clients };
  } catch { return null; }
}
type Config = NonNullable<ReturnType<typeof config>>;
const findClient = (cfg: Config, clientId: string | null | undefined) => cfg.clients.find(client => client.clientId === clientId);

function parseConsent(params: URLSearchParams, cfg: Config) {
  if (oauthFields.some(key => params.getAll(key).length > 1)) return null;
  const client = findClient(cfg, params.get("client_id"));
  const challenge = params.get("code_challenge");
  const state = params.get("state");
  const requested = (params.get("scope") ?? scope).split(" ");
  if (!client || params.get("response_type") !== "code"
    || params.get("redirect_uri") !== client.redirectUri || params.get("code_challenge_method") !== "S256"
    || !challenge || !/^[A-Za-z0-9_-]{43}$/.test(challenge) || !state || state.length > 256
    || params.get("resource") !== cfg.resource || !requested.includes(scope) || requested.some(item => !scopes.includes(item))) return null;
  return { client, challenge, state, canRequestEdits: requested.includes(draftScope), fields: oauthFields.flatMap(key => params.has(key) ? [[key, params.get(key)!] as const] : []) };
}

export async function loadMcpConsent(data: { query: string }) {
  const cfg = config();
  if (!cfg || new URL(getRequest().url).origin !== cfg.origin) return { status: "unavailable" } as const;
  const consent = parseConsent(new URLSearchParams(data.query), cfg);
  if (!consent) return { status: "invalid" } as const;
  if (!await approvedClient(consent.client)) return { status: "unavailable" } as const;
  const authority = await cookieAuthority();
  if (!authority) return { status: "sign-in" } as const;
  try {
    const academies = (await listStaffAcademies(authority)).map(({ id, name }) => ({ id, name }));
    return { status: "ready", fields: consent.fields, canRequestEdits: consent.canRequestEdits, clientLabel: consent.client.label, academies } as const;
  } catch { return { status: "unavailable" } as const; }
}

const noStore = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
function oauthError(error: string, status = 400) { return Response.json({ error }, { status, headers: noStore }); }
async function form(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0] !== "application/x-www-form-urlencoded" || !request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0, text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 8192) { await reader.cancel(); return null; }
    text += decoder.decode(value, { stream: true });
  }
  const params = new URLSearchParams(text + decoder.decode());
  return [...params.keys()].some(key => params.getAll(key).length > 1) ? null : params;
}

const random = () => crypto.randomUUID().replaceAll("-", "");
async function hash(value: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}
export function grantRequest(store: GrantNamespace, id: string, operation: string, payload: object) {
  return store.get(store.idFromName(id)).fetch(new Request(`https://grant.internal/${operation}`, { method: "POST", body: JSON.stringify(payload) }));
}
function callback(cfg: Config, client: Client, state: string, result: { code: string } | { error: string }) {
  const url = new URL(client.redirectUri);
  for (const [key, value] of Object.entries({ ...result, state, iss: cfg.origin })) url.searchParams.set(key, value);
  return new Response(null, { status: 303, headers: { ...noStore, Location: url.href } });
}
async function consent(request: Request, cfg: Config, store: GrantNamespace) {
  if (request.headers.get("origin") !== cfg.origin) return oauthError("invalid_request", 403);
  const input = await form(request);
  const authorization = input && parseConsent(input, cfg);
  if (!input || !authorization) return oauthError("invalid_request");
  const { client, state, challenge } = authorization;
  if (!await approvedClient(client)) return oauthError("invalid_client", 403);
  if (input.get("decision") === "deny") return callback(cfg, client, state, { error: "access_denied" });
  if (input.get("decision") !== "allow") return oauthError("invalid_request");
  const db = await createClient();
  // Only the verified access token is retained. The user's refresh token and session cookies never leave Edra.
  const { data: { session } } = await db.auth.getSession();
  const verified = session && await bearerAuthority(session.access_token);
  if (!session || !verified || !session.expires_at) return callback(cfg, client, state, { error: "access_denied" });
  // A connection covers every academy where the member is staff; each request rechecks current memberships.
  if (!(await listStaffAcademies(verified)).length) return callback(cfg, client, state, { error: "access_denied" });
  const grantedScope = authorization.canRequestEdits && input.get("allow_draft_edits") === "yes"
    ? scopes.join(" ") : scope;
  const id = random(), secret = random() + random(), now = Date.now();
  const sessionExpires = Math.min(session.expires_at * 1000, now + 60 * 60_000);
  const result = await grantRequest(store, id, "create", { grant: {
    clientId: client.clientId, sealedSession: await seal(cfg, client, [id, grantedScope], session.access_token), sessionExpires, challenge, redirectUri: client.redirectUri, resource: cfg.resource, scope: grantedScope,
    codeHash: await hash(JSON.stringify([client.clientId, secret])), codeExpires: Math.min(now + 120_000, sessionExpires),
  } });
  if (!result.ok) return oauthError("server_error", 500);
  // The record lets the member see and disconnect this assistant from Account. A failed write leaves the connection
  // working; it still ends with its session or the client's revocation.
  try {
    const recorded = await verified.db.from("mcp_connections").insert({
      id, user_id: verified.userId, academy_id: null, client_label: client.label, scope: grantedScope, expires_at: new Date(sessionExpires).toISOString(),
    });
    if (recorded.error) console.error("MCP connection record failed", recorded.error.code);
  } catch { console.error("MCP connection record failed"); }
  return callback(cfg, client, state, { code: `${id}.${secret}` });
}
async function approvedClient(cfg: Client) {
  if (!cfg.usesClientMetadata) return true;
  try {
    // Pin the metadata URL; never fetch a URL supplied by an OAuth request. Workers reject redirect "error", so a
    // redirect comes back unfollowed as a non-OK response and fails the check below.
    const response = await fetch(cfg.clientId, { redirect: "manual", signal: AbortSignal.timeout(5000), headers: { Accept: "application/json" } });
    if (!response.ok) { console.warn("MCP client metadata fetch failed", response.status); return false; }
    const metadata = await response.json() as Record<string, unknown>;
    const methods = metadata.token_endpoint_auth_methods_supported ?? [metadata.token_endpoint_auth_method];
    return metadata.client_id === cfg.clientId && Array.isArray(metadata.redirect_uris) && metadata.redirect_uris.includes(cfg.redirectUri)
      && Array.isArray(methods) && methods.includes("none");
  } catch (error) { console.warn("MCP client metadata fetch failed", error instanceof Error ? error.name : "error"); return false; }
}

async function encryptionKey(cfg: Config) {
  const bytes = Uint8Array.from(cfg.key.match(/../g)!, hex => Number.parseInt(hex, 16));
  return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}
function additionalData(cfg: Config, client: Client, binding: string[]) {
  return new TextEncoder().encode(JSON.stringify([cfg.resource, client.clientId, client.redirectUri, ...binding]));
}
async function seal(cfg: Config, client: Client, binding: string[], token: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: additionalData(cfg, client, binding) }, await encryptionKey(cfg), new TextEncoder().encode(token));
  return [...iv, ...new Uint8Array(encrypted)];
}
async function unseal(cfg: Config, client: Client, binding: string[], value: number[]) {
  try {
    const bytes = Uint8Array.from(value);
    const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12), additionalData: additionalData(cfg, client, binding) }, await encryptionKey(cfg), bytes.slice(12));
    return new TextDecoder().decode(decrypted);
  } catch { return null; }
}

async function connectionRevoked(authority: NonNullable<Awaited<ReturnType<typeof bearerAuthority>>>, id: string) {
  try {
    const { data } = await authority.db.from("mcp_connections").select("revoked_at").eq("id", id).maybeSingle();
    return Boolean(data?.revoked_at);
  } catch { return false; }
}

export async function authorizeTools(request: Request, cfg: Config, store: GrantNamespace) {
  const match = /^Bearer (\S+)$/i.exec(request.headers.get("authorization") ?? "");
  const parts = match && credentialPattern.exec(match[1]);
  if (!parts) return null;
  const response = await grantRequest(store, parts[1], "read", { hash: await hash(parts[2]) });
  if (!response.ok) { console.warn("edra.mcp.denied", "grant"); return null; }
  const grant = await response.json() as { clientId: string; redirectUri: string; sealedSession: number[]; resource: string; scope: string };
  const client = findClient(cfg, grant.clientId);
  if (!client || grant.redirectUri !== client.redirectUri || grant.resource !== cfg.resource || ![scope, scopes.join(" ")].includes(grant.scope)) { console.warn("edra.mcp.denied", "audience"); return null; }
  const decoded = await unseal(cfg, client, [parts[1], grant.scope], grant.sealedSession);
  if (!decoded) { console.warn("edra.mcp.denied", "seal"); return null; }
  const authority = await bearerAuthority(decoded);
  if (!authority) { console.warn("edra.mcp.denied", "session"); return null; }
  // Disconnect also marks the connection record; honoring it covers a Disconnect made where this Worker's grant store
  // isn't reachable (a development server listing this deployment's connections). The grant drop stays the primary path.
  if (await connectionRevoked(authority, parts[1])) { console.warn("edra.mcp.denied", "revoked"); return null; }
  const quota = await authority.db.rpc("consume_api_quota", { p_bucket: "api:mcp", p_limit: 120, p_window_seconds: 60 });
  if (quota.error?.code === "EDRA_SESSION_INACTIVE") { console.warn("edra.mcp.denied", "inactive"); return null; }
  if (quota.error) { console.warn("edra.mcp.quota_failed", quota.error.code, quota.error.message); return { error: 503 } as const; }
  if ((quota.data as { allowed?: boolean } | null)?.allowed !== true) return { error: 429 } as const;
  const academies = await listStaffAcademies(authority);
  if (!academies.length) { console.warn("edra.mcp.denied", "academies"); return null; }
  return { authority, academies, canEdit: grant.scope.split(" ").includes(draftScope) };
}

export async function oauth(request: Request, path: string, cfg: Config, store: GrantNamespace) {
  if (request.method === "GET" || request.method === "HEAD") {
    const metadata = path === protectedPath || path === "/.well-known/oauth-protected-resource" ? {
      resource: cfg.resource, authorization_servers: [cfg.origin], scopes_supported: scopes, bearer_methods_supported: ["header"],
    } : path === "/.well-known/oauth-authorization-server" ? {
      issuer: cfg.origin, authorization_response_iss_parameter_supported: true, client_id_metadata_document_supported: cfg.clients.some(client => client.usesClientMetadata), authorization_endpoint: cfg.origin + consentPath, token_endpoint: `${cfg.resource}/token`,
      revocation_endpoint: `${cfg.resource}/revoke`, scopes_supported: scopes, response_types_supported: ["code"],
      grant_types_supported: ["authorization_code"], code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      revocation_endpoint_auth_methods_supported: ["none"],
    } : null;
    if (metadata) return request.method === "GET" ? Response.json(metadata, { headers: noStore }) : new Response(null, { headers: noStore });
  }
  if (request.method !== "POST") return new Response(null, { status: 405 });
  if (path === `${mcpPath}/authorize`) return consent(request, cfg, store);
  if (path !== `${mcpPath}/token` && path !== `${mcpPath}/revoke`) return new Response(null, { status: 405 });
  const input = await form(request);
  if (!input) return oauthError("invalid_request");
  const client = findClient(cfg, input.get("client_id"));
  if (request.headers.has("authorization") || !client || input.has("client_secret") || input.has("client_assertion")) return oauthError("invalid_client", 401);
  if (path === `${mcpPath}/revoke`) {
    const parts = credentialPattern.exec(input.get("token") ?? "");
    if (parts) await grantRequest(store, parts[1], "revoke", { hash: await hash(parts[2]) });
    return new Response(null, { headers: noStore });
  }
  if (input.get("grant_type") !== "authorization_code") return oauthError("unsupported_grant_type");
  const resource = input.get("resource");
  if (resource !== cfg.resource) return oauthError("invalid_target");
  const parts = credentialPattern.exec(input.get("code") ?? ""), verifier = input.get("code_verifier") ?? "";
  if (!parts || !verifierPattern.test(verifier) || input.get("redirect_uri") !== client.redirectUri) return oauthError("invalid_grant");
  const token = random() + random();
  const result = await grantRequest(store, parts[1], "exchange", {
    hash: await hash(JSON.stringify([client.clientId, parts[2]])), challenge: await hash(verifier), redirectUri: client.redirectUri, resource, accessHash: await hash(token),
  });
  if (!result.ok) return oauthError("invalid_grant");
  const { expiresIn, scope: grantedScope } = await result.json() as { expiresIn: number; scope: string };
  return Response.json({ access_token: `${parts[1]}.${token}`, token_type: "Bearer", expires_in: expiresIn, scope: grantedScope }, { headers: noStore });
}
