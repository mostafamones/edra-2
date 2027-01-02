import "@tanstack/react-start/server-only";
import { getRequest } from "@/lib/server/request";
import { platformOrigin } from "@/lib/routing";
import { createClient as createTokenClient } from "@supabase/supabase-js";
import { publicEnv } from "@/lib/env/public";
import { cookieAuthority, bearerAuthority } from "@/lib/supabase/authority";
import { createClient } from "@/lib/supabase/server";
import { listStaffAcademies } from "@/modules/academies/server";
import type { GrantNamespace, PendingAction } from "./grants";
import { callbackLabel, callbackMatches, callbackUrl } from "./redirect";

export const mcpPath = "/api/mcp";
export const consentPath = "/auth/chatgpt";
export const protectedPath = "/.well-known/oauth-protected-resource/api/mcp";
export const scope = "edra:lessons:read";
export const draftScope = "edra:lessons:draft";
export const scopes = [scope, draftScope];
const verifierPattern = /^[A-Za-z0-9._~-]{43,128}$/;
const credentialPattern = /^([a-f0-9]{32})\.([a-f0-9]{64})$/;
const oauthFields = ["response_type", "client_id", "redirect_uri", "resource", "scope", "state", "code_challenge", "code_challenge_method"] as const;

/**
 * - trusted: pinned Client ID Metadata Document and callback, shown as verified (ChatGPT, Claude).
 * - operator: the optional EDRA_MCP_CLIENT_ID/EDRA_MCP_REDIRECT_URI registration, also shown as verified.
 * - registered: self-registered at the registration endpoint; its signed client ID carries its name and callbacks.
 * - metadata: any other HTTPS client ID, read from its Client ID Metadata Document at each consent.
 */
type ClientKind = "trusted" | "operator" | "registered" | "metadata";
type Client = { clientId: string; redirectUris: string[]; label: string; kind: ClientKind };
/**
 * Assistants trusted by their pinned Client ID Metadata Document and callback. Each document is fetched from this
 * exact URL (never one supplied by a request) and must still list the callback before a connection is approved.
 */
export const trustedClients: Client[] = [
  { clientId: "https://chatgpt.com/oauth/client.json", redirectUris: ["https://chatgpt.com/connector_platform_oauth_redirect"], label: "ChatGPT", kind: "trusted" },
  { clientId: "https://claude.ai/oauth/mcp-oauth-client-metadata", redirectUris: ["https://claude.ai/api/mcp/auth_callback"], label: "Claude", kind: "trusted" },
];

/** An optional operator-registered public client (EDRA_MCP_CLIENT_ID + EDRA_MCP_REDIRECT_URI) besides the trusted ones. */
function operatorClient(): Client | null | undefined {
  const { EDRA_MCP_CLIENT_ID: clientId, EDRA_MCP_REDIRECT_URI: redirectUri } = process.env;
  if (!clientId && !redirectUri) return undefined;
  const trusted = trustedClients.find(client => client.clientId === clientId);
  if (trusted) return redirectUri === trusted.redirectUris[0] ? trusted : null;
  if (!clientId || !/^[a-zA-Z0-9_-]{3,100}$/.test(clientId) || !redirectUri) return null;
  try {
    const callback = new URL(redirectUri);
    if (callback.protocol !== "https:" || callback.username || callback.password || callback.hash) return null;
    return { clientId, redirectUris: [redirectUri], label: clientId, kind: "operator" };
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

const registeredPrefix = "edra_dyn.";
const encoder = new TextEncoder();
const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const unbase64url = (value: string) => Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/")), char => char.charCodeAt(0));
async function signingKey(cfg: Config) {
  // Separate from the AES grant key by purpose: HMAC over a labeled message, never reused as an encryption key.
  const bytes = Uint8Array.from(cfg.key.match(/../g)!, hex => Number.parseInt(hex, 16));
  return crypto.subtle.importKey("raw", bytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
const signedMessage = (payload: string) => encoder.encode("edra-mcp-client:" + payload);

/** Self-registered clients are stateless: the client ID is the signed registration, so registering stores nothing. */
async function registeredClient(cfg: Config, clientId: string): Promise<Client | undefined> {
  const [payload, signature, extra] = clientId.slice(registeredPrefix.length).split(".");
  if (!payload || !signature || extra !== undefined || clientId.length > 4096) return undefined;
  try {
    if (!await crypto.subtle.verify("HMAC", await signingKey(cfg), unbase64url(signature), signedMessage(payload))) return undefined;
    const { n: name, r: redirectUris } = JSON.parse(new TextDecoder().decode(unbase64url(payload))) as { n?: string; r: string[] };
    return { clientId, redirectUris, label: name || callbackLabel(redirectUris[0]), kind: "registered" };
  } catch { return undefined; }
}

/** A Client ID Metadata Document URL: HTTPS with a path, no credentials, query or fragment, and not Edra itself. */
function metadataUrl(cfg: Config, clientId: string) {
  if (clientId.length > 512) return null;
  try {
    const url = new URL(clientId);
    if (url.href !== clientId || url.protocol !== "https:" || url.pathname === "/" || url.search || url.hash || url.username || url.password || url.origin === cfg.origin) return null;
    return url;
  } catch { return null; }
}

async function findClient(cfg: Config, clientId: string | null | undefined): Promise<Client | undefined> {
  if (!clientId) return undefined;
  const known = cfg.clients.find(client => client.clientId === clientId);
  if (known) return known;
  if (clientId.startsWith(registeredPrefix)) return registeredClient(cfg, clientId);
  const url = metadataUrl(cfg, clientId);
  // Callbacks are unknown until the document is read at consent; later steps rely on the callback bound to the grant.
  return url ? { clientId, redirectUris: [], label: url.host, kind: "metadata" } : undefined;
}

/** Whether a callback may be used with this client before (or without) reading its metadata document. */
function allowsCallback(client: Client, redirectUri: string | null) {
  if (!redirectUri || !callbackUrl(redirectUri)) return false;
  return client.kind === "metadata" || client.redirectUris.some(registered => callbackMatches(registered, redirectUri));
}
const verifiedClient = (client: Client) => client.kind === "trusted" || client.kind === "operator";

async function parseConsent(params: URLSearchParams, cfg: Config) {
  if (oauthFields.some(key => params.getAll(key).length > 1)) return null;
  const client = await findClient(cfg, params.get("client_id"));
  const redirectUri = params.get("redirect_uri");
  const challenge = params.get("code_challenge");
  const state = params.get("state");
  const requested = (params.get("scope") ?? scope).split(" ");
  if (!client || !redirectUri || params.get("response_type") !== "code"
    || !allowsCallback(client, redirectUri) || params.get("code_challenge_method") !== "S256"
    || !challenge || !/^[A-Za-z0-9_-]{43}$/.test(challenge) || !state || state.length > 256
    || params.get("resource") !== cfg.resource || !requested.includes(scope) || requested.some(item => !scopes.includes(item))) return null;
  return { client, redirectUri, challenge, state, canRequestEdits: requested.includes(draftScope), fields: oauthFields.flatMap(key => params.has(key) ? [[key, params.get(key)!] as const] : []) };
}

export async function loadMcpConsent(data: { query: string }) {
  const cfg = config();
  if (!cfg || new URL(getRequest().url).origin !== cfg.origin) return { status: "unavailable" } as const;
  const query = new URLSearchParams(data.query);
  const consent = await parseConsent(query, cfg);
  if (!consent) return { status: "invalid" } as const;
  // Sign-in comes first so anonymous visitors can't make Edra fetch metadata documents.
  const authority = await cookieAuthority();
  if (!authority) return { status: "sign-in" } as const;
  const client = await approvedClient(consent.client, consent.redirectUri);
  if (!client) return { status: "unavailable" } as const;
  try {
    const academies = (await listStaffAcademies(authority)).map(({ id, name }) => ({ id, name }));
    return { status: "ready", fields: consent.fields, canRequestEdits: consent.canRequestEdits, clientLabel: client.label,
      verified: verifiedClient(client), destination: callbackLabel(consent.redirectUri), passwordError: query.get("error") === "password", academies } as const;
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
function callback(cfg: Config, redirectUri: string, state: string, result: { code: string } | { error: string }) {
  const url = new URL(redirectUri);
  for (const [key, value] of Object.entries({ ...result, state, iss: cfg.origin })) url.searchParams.set(key, value);
  return new Response(null, { status: 303, headers: { ...noStore, Location: url.href } });
}
/** How long a password-confirmed connection lasts. Each request still rechecks the session and current memberships. */
export const connectionLifetime = 7 * 24 * 60 * 60_000;
/** The sealed session: access token, its expiry (ms), and for 7-day connections the connection's own refresh token. */
type SealedSession = { a: string; e: number; r?: string };
const tokenClient = () => createTokenClient(publicEnv.supabaseUrl!, publicEnv.supabasePublishableKey!, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});

/** Signs the member in again with their password to create a session owned by this connection. */
async function passwordSession(phone: string | undefined, password: string | null, userId: string): Promise<SealedSession | null> {
  if (!phone || !password || password.length > 512) return null;
  try {
    const { data, error } = await tokenClient().auth.signInWithPassword({ phone, password });
    // The new session must belong to the member who is approving; anything else is discarded.
    if (error || !data.session || data.user?.id !== userId) return null;
    return { a: data.session.access_token, r: data.session.refresh_token, e: (data.session.expires_at ?? 0) * 1000 };
  } catch { return null; }
}

/** Back to the consent page with the same request, showing that the password was not accepted. */
function retryConsent(fields: readonly (readonly [string, string])[]) {
  const query = new URLSearchParams([...fields.map(([key, value]) => [key, value]), ["error", "password"]]);
  return new Response(null, { status: 303, headers: { ...noStore, Location: `${consentPath}?${query}` } });
}

function parseSealed(value: string): SealedSession | null {
  try {
    const parsed = JSON.parse(value) as SealedSession;
    return typeof parsed?.a === "string" && typeof parsed.e === "number" ? parsed : null;
  } catch { return null; }
}

/**
 * The connection's current access token, refreshing a 7-day connection's own session when its access token is about to
 * expire. Rotation is stored with a compare-and-swap, so concurrent requests keep one session chain.
 */
async function currentSession(cfg: Config, store: GrantNamespace, id: string, accessHash: string,
  grant: { clientId: string; redirectUri: string; scope: string; sealedSession: number[] }): Promise<SealedSession | null> {
  const binding = [id, grant.scope];
  const decoded = await unseal(cfg, grant.clientId, grant.redirectUri, binding, grant.sealedSession);
  const sealed = decoded ? parseSealed(decoded) : null;
  if (!sealed) return null;
  if (sealed.e > Date.now() + 60_000 || !sealed.r) return sealed;
  const { data, error } = await tokenClient().auth.refreshSession({ refresh_token: sealed.r });
  if (error || !data.session) {
    // Another request may have rotated it first; use the stored session if it changed.
    const latest = await grantRequest(store, id, "read", { hash: accessHash });
    if (!latest.ok) return null;
    const current = await latest.json() as { sealedSession: number[] };
    if (JSON.stringify(current.sealedSession) === JSON.stringify(grant.sealedSession)) return null;
    const value = await unseal(cfg, grant.clientId, grant.redirectUri, binding, current.sealedSession);
    return value ? parseSealed(value) : null;
  }
  const next: SealedSession = { a: data.session.access_token, r: data.session.refresh_token, e: (data.session.expires_at ?? 0) * 1000 };
  const sealedSession = await seal(cfg, grant.clientId, grant.redirectUri, binding, JSON.stringify(next));
  await grantRequest(store, id, "rotate", { hash: accessHash, previous: grant.sealedSession, sealedSession });
  return next;
}

/** Ends a 7-day connection's own Supabase session after its grant is removed. Best effort: the grant is already gone. */
export async function endGrantSession(id: string, grant: { clientId: string; redirectUri: string; scope: string; sealedSession: number[] }) {
  const cfg = config();
  if (!cfg) return;
  try {
    const decoded = await unseal(cfg, grant.clientId, grant.redirectUri, [id, grant.scope], grant.sealedSession);
    const sealed = decoded ? parseSealed(decoded) : null;
    if (!sealed?.r) return;
    const client = tokenClient();
    let access = sealed.a;
    if (sealed.e <= Date.now() + 10_000) {
      const { data } = await client.auth.refreshSession({ refresh_token: sealed.r });
      if (!data.session) return;
      access = data.session.access_token;
    }
    await client.auth.admin.signOut(access, "local");
  } catch { console.warn("edra.mcp.session_end_failed"); }
}

async function consent(request: Request, cfg: Config, store: GrantNamespace) {
  if (request.headers.get("origin") !== cfg.origin) return oauthError("invalid_request", 403);
  const input = await form(request);
  const authorization = input && await parseConsent(input, cfg);
  if (!input || !authorization) return oauthError("invalid_request");
  const { redirectUri, state, challenge } = authorization;
  const db = await createClient();
  // Only the verified access token is retained. The user's refresh token and session cookies never leave Edra.
  const { data: { session } } = await db.auth.getSession();
  const verified = session && await bearerAuthority(session.access_token);
  // Without a session, stop before fetching any metadata document.
  if (!session || !verified || !session.expires_at) return oauthError("access_denied", 401);
  const client = await approvedClient(authorization.client, redirectUri);
  if (!client) return oauthError("invalid_client", 403);
  const decision = input.get("decision");
  if (decision === "deny") return callback(cfg, redirectUri, state, { error: "access_denied" });
  if (decision !== "allow" && decision !== "allow_hour") return oauthError("invalid_request");
  // A connection covers every academy where the member is staff; each request rechecks current memberships.
  if (!(await listStaffAcademies(verified)).length) return callback(cfg, redirectUri, state, { error: "access_denied" });
  const grantedScope = authorization.canRequestEdits && input.get("allow_draft_edits") === "yes"
    ? scopes.join(" ") : scope;
  const id = random(), secret = random() + random(), now = Date.now();
  let sealed: SealedSession, sessionExpires: number;
  if (decision === "allow") {
    // A 7-day connection gets its own Supabase session from the member's password, so refreshing it never rotates the
    // browser's refresh token. The password is used once here and never stored or logged.
    const own = await passwordSession(session.user?.phone, input.get("password"), verified.userId);
    if (!own) return retryConsent(authorization.fields);
    sealed = own;
    sessionExpires = now + connectionLifetime;
  } else {
    // A 1-hour connection borrows the browser session's access token only; its refresh token never leaves Edra.
    sealed = { a: session.access_token, e: session.expires_at * 1000 };
    sessionExpires = Math.min(session.expires_at * 1000, now + 60 * 60_000);
  }
  const result = await grantRequest(store, id, "create", { grant: {
    clientId: client.clientId, sealedSession: await seal(cfg, client.clientId, redirectUri, [id, grantedScope], JSON.stringify(sealed)), sessionExpires, challenge, redirectUri, resource: cfg.resource, scope: grantedScope,
    codeHash: await hash(JSON.stringify([client.clientId, secret])), codeExpires: Math.min(now + 120_000, sessionExpires),
  } });
  if (!result.ok) return oauthError("server_error", 500);
  // The record lets the member see and disconnect this assistant from Account. A failed write leaves the connection
  // working; it still ends with its session or the client's revocation.
  try {
    const recorded = await verified.db.from("mcp_connections").insert({
      id, user_id: verified.userId, academy_id: null, client_label: (verifiedClient(client) ? client.label : `${client.label} (unverified)`).slice(0, 100), scope: grantedScope, expires_at: new Date(sessionExpires).toISOString(),
    });
    if (recorded.error) console.error("MCP connection record failed", recorded.error.code);
  } catch { console.error("MCP connection record failed"); }
  return callback(cfg, redirectUri, state, { code: `${id}.${secret}` });
}
/** Reads a client's metadata document, when it has one, and returns the client (with its published name) if approved. */
async function approvedClient(client: Client, redirectUri: string): Promise<Client | null> {
  if (client.kind === "operator" || client.kind === "registered") return client;
  try {
    // Fetch exactly the client ID URL. Workers reject redirect "error", so a redirect comes back unfollowed as a
    // non-OK response and fails the check below.
    const response = await fetch(client.clientId, { redirect: "manual", signal: AbortSignal.timeout(5000), headers: { Accept: "application/json" } });
    if (!response.ok) { console.warn("MCP client metadata fetch failed", response.status); return null; }
    const text = await response.text();
    if (text.length > 5120) return null;
    const metadata = JSON.parse(text) as Record<string, unknown>;
    const methods = metadata.token_endpoint_auth_methods_supported ?? [metadata.token_endpoint_auth_method];
    const callbacks = Array.isArray(metadata.redirect_uris) ? metadata.redirect_uris.filter(item => typeof item === "string") : [];
    // Trusted clients must still list their pinned callback; others must list the requested one.
    const allowed = client.kind === "trusted" ? client.redirectUris.includes(redirectUri) && callbacks.includes(redirectUri)
      : callbacks.some(registered => callbackMatches(registered, redirectUri));
    if (metadata.client_id !== client.clientId || !allowed || !Array.isArray(methods) || !methods.includes("none")) return null;
    return client.kind === "trusted" ? client : { ...client, label: clientName(metadata.client_name) || client.label };
  } catch (error) { console.warn("MCP client metadata fetch failed", error instanceof Error ? error.name : "error"); return null; }
}

/** A display name from client-supplied metadata: printable, trimmed and short. */
function clientName(value: unknown) {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "").replace(/\s+/g, " ").trim().slice(0, 60);
}

/** Dynamic Client Registration (RFC 7591) for public clients. Nothing is stored; the signed client ID is the record. */
async function register(request: Request, cfg: Config) {
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") return oauthError("invalid_client_metadata");
  const text = await request.text();
  if (text.length > 8192) return oauthError("invalid_client_metadata");
  let input: Record<string, unknown>;
  try { input = JSON.parse(text); } catch { return oauthError("invalid_client_metadata"); }
  if (!input || typeof input !== "object" || Array.isArray(input)) return oauthError("invalid_client_metadata");
  const redirectUris = input.redirect_uris;
  if (!Array.isArray(redirectUris) || !redirectUris.length || redirectUris.length > 5
    || redirectUris.some(uri => typeof uri !== "string" || !callbackUrl(uri) || new URL(uri).origin === cfg.origin)) return oauthError("invalid_redirect_uri");
  const listed = (key: string, required: string) => input[key] === undefined || Array.isArray(input[key]) && (input[key] as unknown[]).includes(required);
  if (!listed("grant_types", "authorization_code") || !listed("response_types", "code")) return oauthError("invalid_client_metadata");
  const name = clientName(input.client_name);
  const payload = base64url(encoder.encode(JSON.stringify({ n: name || undefined, r: redirectUris })));
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", await signingKey(cfg), signedMessage(payload)));
  // Edra issues public clients only: any requested secret-based method is replaced with "none", as RFC 7591 allows.
  return Response.json({
    client_id: `${registeredPrefix}${payload}.${base64url(signature)}`, client_id_issued_at: Math.floor(Date.now() / 1000),
    ...(name ? { client_name: name } : {}), redirect_uris: redirectUris, grant_types: ["authorization_code"], response_types: ["code"],
    token_endpoint_auth_method: "none",
  }, { status: 201, headers: noStore });
}

const aesKeyCache = new Map<string, Promise<CryptoKey>>();

function encryptionKey(cfg: Config) {
  let cached = aesKeyCache.get(cfg.key);
  if (!cached) {
    const bytes = Uint8Array.from(cfg.key.match(/../g)!, hex => Number.parseInt(hex, 16));
    cached = crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]).catch((err) => {
      aesKeyCache.delete(cfg.key);
      throw err;
    });
    if (aesKeyCache.size >= 8) aesKeyCache.delete(aesKeyCache.keys().next().value!);
    aesKeyCache.set(cfg.key, cached);
  }
  return cached;
}
function additionalData(cfg: Config, clientId: string, redirectUri: string, binding: string[]) {
  return new TextEncoder().encode(JSON.stringify([cfg.resource, clientId, redirectUri, ...binding]));
}
async function seal(cfg: Config, clientId: string, redirectUri: string, binding: string[], token: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: additionalData(cfg, clientId, redirectUri, binding) }, await encryptionKey(cfg), new TextEncoder().encode(token));
  return [...iv, ...new Uint8Array(encrypted)];
}
async function unseal(cfg: Config, clientId: string, redirectUri: string, binding: string[], value: number[]) {
  try {
    const bytes = Uint8Array.from(value);
    const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12), additionalData: additionalData(cfg, clientId, redirectUri, binding) }, await encryptionKey(cfg), bytes.slice(12));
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
  const accessHash = await hash(parts[2]);
  const response = await grantRequest(store, parts[1], "read", { hash: accessHash });
  if (!response.ok) { console.warn("edra.mcp.denied", "grant"); return null; }
  const grant = await response.json() as { clientId: string; redirectUri: string; sealedSession: number[]; resource: string; scope: string };
  const client = await findClient(cfg, grant.clientId);
  if (!client || !allowsCallback(client, grant.redirectUri) || grant.resource !== cfg.resource || ![scope, scopes.join(" ")].includes(grant.scope)) { console.warn("edra.mcp.denied", "audience"); return null; }
  const sealed = await currentSession(cfg, store, parts[1], accessHash, grant);
  if (!sealed) { console.warn("edra.mcp.denied", "seal"); return null; }
  // Browser-origin requests are accepted only from Edra or the HTTPS origin of the callback this grant was issued for.
  const origin = request.headers.get("origin"), callback = callbackUrl(grant.redirectUri);
  if (origin && origin !== cfg.origin && !(callback?.protocol === "https:" && callback.origin === origin)) return { error: 403 } as const;
  const authority = await bearerAuthority(sealed.a);
  if (!authority) { console.warn("edra.mcp.denied", "session"); return null; }
  // Disconnect also marks the connection record; honoring it covers a Disconnect made where this Worker's grant store
  // isn't reachable (a development server listing this deployment's connections). The grant drop stays the primary path.
  // Independent checks run together: one database round trip instead of three.
  const [revoked, quota, academies] = await Promise.all([
    connectionRevoked(authority, parts[1]),
    authority.db.rpc("consume_api_quota", { p_bucket: "api:mcp", p_limit: 120, p_window_seconds: 60 }),
    listStaffAcademies(authority),
  ]);
  if (revoked) { console.warn("edra.mcp.denied", "revoked"); return null; }
  if (quota.error?.code === "EDRA_SESSION_INACTIVE") { console.warn("edra.mcp.denied", "inactive"); return null; }
  if (quota.error) { console.warn("edra.mcp.quota_failed", quota.error.code, quota.error.message); return { error: 503 } as const; }
  if ((quota.data as { allowed?: boolean } | null)?.allowed !== true) return { error: 429 } as const;
  if (!academies.length) { console.warn("edra.mcp.denied", "academies"); return null; }
  // Prepared risky actions are stored with this grant, bound to its member, for ten minutes and a single use.
  const id = parts[1];
  const pending = {
    async put(action: string, academyId: string, input: unknown, preview: Record<string, unknown>) {
      const confirmationId = random(), expires = Date.now() + 10 * 60_000;
      const stored = await grantRequest(store, id, "pending-put", { hash: accessHash, pendingId: confirmationId, pending: { action, academyId, userId: authority.userId, input, expires } });
      if (!stored.ok) throw new Error("Unable to prepare this action.");
      return { confirmationId, expiresAt: new Date(expires).toISOString(), preview };
    },
    async take(confirmationId: string) {
      const taken = await grantRequest(store, id, "pending-take", { hash: accessHash, pendingId: confirmationId });
      if (!taken.ok) return null;
      const item = await taken.json() as PendingAction;
      return item.userId === authority.userId ? item : null;
    },
  };
  return { authority, academies, canEdit: grant.scope.split(" ").includes(draftScope), pending };
}

export async function oauth(request: Request, path: string, cfg: Config, store: GrantNamespace) {
  if (request.method === "GET" || request.method === "HEAD") {
    const metadata = path === protectedPath || path === "/.well-known/oauth-protected-resource" ? {
      resource: cfg.resource, authorization_servers: [cfg.origin], scopes_supported: scopes, bearer_methods_supported: ["header"],
    } : path === "/.well-known/oauth-authorization-server" ? {
      issuer: cfg.origin, authorization_response_iss_parameter_supported: true, client_id_metadata_document_supported: true, registration_endpoint: `${cfg.resource}/register`, authorization_endpoint: cfg.origin + consentPath, token_endpoint: `${cfg.resource}/token`,
      revocation_endpoint: `${cfg.resource}/revoke`, scopes_supported: scopes, response_types_supported: ["code"],
      grant_types_supported: ["authorization_code"], code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      revocation_endpoint_auth_methods_supported: ["none"],
    } : null;
    if (metadata) return request.method === "GET" ? Response.json(metadata, { headers: noStore }) : new Response(null, { headers: noStore });
  }
  if (request.method !== "POST") return new Response(null, { status: 405 });
  if (path === `${mcpPath}/authorize`) return consent(request, cfg, store);
  if (path === `${mcpPath}/register`) return register(request, cfg);
  if (path !== `${mcpPath}/token` && path !== `${mcpPath}/revoke`) return new Response(null, { status: 405 });
  const input = await form(request);
  if (!input) return oauthError("invalid_request");
  const client = await findClient(cfg, input.get("client_id"));
  if (request.headers.has("authorization") || !client || input.has("client_secret") || input.has("client_assertion")) return oauthError("invalid_client", 401);
  if (path === `${mcpPath}/revoke`) {
    const parts = credentialPattern.exec(input.get("token") ?? "");
    const revoked = parts && await grantRequest(store, parts[1], "revoke", { hash: await hash(parts[2]) });
    if (parts && revoked && revoked.status === 200) await endGrantSession(parts[1], await revoked.json());
    return new Response(null, { headers: noStore });
  }
  if (input.get("grant_type") !== "authorization_code") return oauthError("unsupported_grant_type");
  const resource = input.get("resource");
  if (resource !== cfg.resource) return oauthError("invalid_target");
  const parts = credentialPattern.exec(input.get("code") ?? ""), verifier = input.get("code_verifier") ?? "";
  const redirectUri = input.get("redirect_uri");
  // The grant store also requires the exact callback the code was issued for.
  if (!parts || !verifierPattern.test(verifier) || !redirectUri || !allowsCallback(client, redirectUri)) return oauthError("invalid_grant");
  const token = random() + random();
  const result = await grantRequest(store, parts[1], "exchange", {
    hash: await hash(JSON.stringify([client.clientId, parts[2]])), challenge: await hash(verifier), redirectUri, resource, accessHash: await hash(token),
  });
  if (!result.ok) return oauthError("invalid_grant");
  const { expiresIn, scope: grantedScope } = await result.json() as { expiresIn: number; scope: string };
  return Response.json({ access_token: `${parts[1]}.${token}`, token_type: "Bearer", expires_in: expiresIn, scope: grantedScope }, { headers: noStore });
}
