import "@tanstack/react-start/server-only";
import { z } from "zod";
import { getRequest } from "@/lib/server/request";
import { platformOrigin } from "@/lib/routing";
import { cookieAuthority, bearerAuthority } from "@/lib/supabase/authority";
import { createClient } from "@/lib/supabase/server";
import { listStaffAcademies } from "@/modules/academies/server";
import type { Approval, ApprovalInput } from "./approval";
import type { GrantNamespace } from "./grants";
import { optionalScopes, scope, scopes, selectScopes } from "./scopes";
export { draftScope, scope } from "./scopes";

export const mcpPath = "/api/mcp";
export const consentPath = "/auth/chatgpt";
export const protectedPath = "/.well-known/oauth-protected-resource/api/mcp";
const verifierPattern = /^[A-Za-z0-9._~-]{43,128}$/;
const credentialPattern = /^([a-f0-9]{64})\.([a-f0-9]{32})\.([a-f0-9]{64})$/;
const oauthFields = ["response_type", "client_id", "redirect_uri", "resource", "scope", "state", "code_challenge", "code_challenge_method"] as const;

const localClient = "edra-local-inspector";
const localCallback = "http://127.0.0.1:6274/oauth/callback";
const chatGptClientId = "https://chatgpt.com/oauth/client.json";
const registration = z.strictObject({ id: z.string().max(200), redirect_uri: z.string().max(800), name: z.string().trim().min(1).max(100).optional() });

export function config() {
  const { EDRA_MCP_CLIENT_ID, EDRA_MCP_REDIRECT_URI, EDRA_MCP_CLIENTS, EDRA_MCP_GRANT_KEY: key } = process.env;
  if (!key || !/^[a-f0-9]{64}$/i.test(key)) return null;
  try {
    const staff = new URL(platformOrigin("staff"));
    const { origin } = staff;
    const local = import.meta.env.DEV && process.env.EDRA_MCP_LOCAL_TEST === "true"
      && staff.protocol === "http:" && staff.hostname === "app.lvh.me" && staff.port !== "";
    if (!local && staff.protocol !== "https:") return null;
    const values = EDRA_MCP_CLIENTS ? JSON.parse(EDRA_MCP_CLIENTS) : [{ id: EDRA_MCP_CLIENT_ID, redirect_uri: EDRA_MCP_REDIRECT_URI }];
    const parsed = z.array(registration).min(1).max(20).parse(values);
    const clients = new Map(parsed.map(entry => {
      const callback = new URL(entry.redirect_uri);
      const usesClientMetadata = entry.id === chatGptClientId;
      const loopbackCallback = local && entry.id === localClient && entry.redirect_uri === localCallback;
      if ((local && !loopbackCallback) || (!usesClientMetadata && !/^[a-zA-Z0-9_-]{3,100}$/.test(entry.id))
        || (callback.protocol !== "https:" && !loopbackCallback)
        || (usesClientMetadata && callback.origin !== "https://chatgpt.com") || callback.username || callback.password || callback.hash) throw Error("Invalid MCP client registration.");
      return [entry.id, { clientId: entry.id, usesClientMetadata, redirectUri: entry.redirect_uri, redirectOrigin: callback.origin,
        label: usesClientMetadata ? "ChatGPT" : entry.name ?? entry.id }];
    }));
    if (clients.size !== parsed.length) return null;
    return { clients, key, origin, resource: origin + mcpPath };
  } catch { return null; }
}
type Config = NonNullable<ReturnType<typeof config>>;
type Client = NonNullable<ReturnType<Config["clients"]["get"]>>;

function parseConsent(params: URLSearchParams, cfg: Config) {
  if (oauthFields.some(key => params.getAll(key).length > 1)) return null;
  const client = cfg.clients.get(params.get("client_id") ?? "");
  const challenge = params.get("code_challenge");
  const state = params.get("state");
  const requested = (params.get("scope") ?? scope).split(" ");
  if (params.get("response_type") !== "code" || !client
    || params.get("redirect_uri") !== client.redirectUri || params.get("code_challenge_method") !== "S256"
    || !challenge || !/^[A-Za-z0-9_-]{43}$/.test(challenge) || !state || state.length > 256
    || params.get("resource") !== cfg.resource || !requested.includes(scope) || requested.some(item => !scopes.includes(item))) return null;
  return { client, challenge, state, requested, fields: oauthFields.flatMap(key => params.has(key) ? [[key, params.get(key)!] as const] : []) };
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
    return { status: "ready", fields: consent.fields, permissions: optionalScopes.filter(item => consent.requested.includes(item.scope)), clientLabel: consent.client.label, academies } as const;
  } catch { return { status: "unavailable" } as const; }
}

const noStore = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
function oauthError(error: string, status = 400) { return Response.json({ error }, { status, headers: noStore }); }
async function form(request: Request, repeatable = new Set<string>()) {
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
  return [...params.keys()].some(key => !repeatable.has(key) && params.getAll(key).length > 1) ? null : params;
}

const random = () => crypto.randomUUID().replaceAll("-", "");
async function hash(value: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export async function accountKey(cfg: Config, userId: string) {
  const bytes = Uint8Array.from(cfg.key.match(/../g)!, hex => Number.parseInt(hex, 16));
  const key = await crypto.subtle.importKey("raw", bytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode("edra-mcp-account:" + userId));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

export function accountRequest(store: GrantNamespace, owner: string, operation: string, payload: object = {}) {
  return store.get(store.idFromName("mcp:" + owner)).fetch(new Request("https://grant.internal/account/" + operation, {
    method: "POST", body: JSON.stringify(payload),
  }));
}

function callback(cfg: Config, client: Client, state: string, result: { code: string } | { error: string }) {
  const url = new URL(client.redirectUri);
  for (const [key, value] of Object.entries({ ...result, state, iss: cfg.origin })) url.searchParams.set(key, value);
  return new Response(null, { status: 303, headers: { ...noStore, Location: url.href } });
}
async function consent(request: Request, cfg: Config, store: GrantNamespace) {
  if (request.headers.get("origin") !== cfg.origin) return oauthError("invalid_request", 403);
  const input = await form(request, new Set(["permissions"]));
  const authorization = input && parseConsent(input, cfg);
  if (!input || !authorization) return oauthError("invalid_request");
  const { client, state, challenge } = authorization;
  if (!await approvedClient(client)) return oauthError("invalid_client", 403);
  if (input.get("decision") === "deny") return callback(cfg, client, state, { error: "access_denied" });
  const academyId = input.get("academy_id");
  if (input.get("decision") !== "allow" || !z.guid().safeParse(academyId).success) return oauthError("invalid_request");
  const db = await createClient();
  // Only the verified access token is retained. The user's refresh token and session cookies never leave Edra.
  const { data: { session } } = await db.auth.getSession();
  const verified = session && await bearerAuthority(session.access_token);
  if (!session || !verified || !session.expires_at || !academyId) return callback(cfg, client, state, { error: "access_denied" });
  const academies = await listStaffAcademies(verified);
  const academy = academies.find(item => item.id === academyId);
  if (!academy) return callback(cfg, client, state, { error: "access_denied" });
  const grantedScope = selectScopes(authorization.requested, input.getAll("permissions")).join(" ");
  const owner = await accountKey(cfg, verified.userId);
  const id = random(), secret = random() + random(), now = Date.now();
  const sessionExpires = Math.min(session.expires_at * 1000, now + 60 * 60_000);
  const result = await accountRequest(store, owner, "create", { id, grant: {
    id, academyId, academyName: academy.name, clientId: client.clientId, clientName: client.label, createdAt: now,
    sealedSession: await seal(cfg, [client.clientId, client.redirectUri, owner, id, academyId, grantedScope], session.access_token),
    sessionExpires, challenge, redirectUri: client.redirectUri, resource: cfg.resource, scope: grantedScope,
    codeHash: await hash(JSON.stringify([client.clientId, secret])), codeExpires: Math.min(now + 120_000, sessionExpires),
  } });
  if (result.status === 429) return oauthError("temporarily_unavailable", 429);
  if (!result.ok) return oauthError("server_error", 500);
  return callback(cfg, client, state, { code: [owner, id, secret].join(".") });
}
async function approvedClient(client: Client) {
  if (!client.usesClientMetadata) return true;
  try {
    // Pin the metadata URL; never fetch a URL supplied by an OAuth request.
    const response = await fetch(client.clientId, { redirect: "manual", signal: AbortSignal.timeout(5000), headers: { Accept: "application/json" } });
    if (!response.ok) return false;
    const metadata = await response.json() as Record<string, unknown>;
    const methods = metadata.token_endpoint_auth_methods_supported ?? [metadata.token_endpoint_auth_method];
    return metadata.client_id === client.clientId && Array.isArray(metadata.redirect_uris) && metadata.redirect_uris.includes(client.redirectUri)
      && Array.isArray(methods) && methods.includes("none");
  } catch { return false; }
}

async function encryptionKey(cfg: Config) {
  const bytes = Uint8Array.from(cfg.key.match(/../g)!, hex => Number.parseInt(hex, 16));
  return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}
function additionalData(cfg: Config, binding: string[]) {
  return new TextEncoder().encode(JSON.stringify([cfg.resource, ...binding]));
}
async function seal(cfg: Config, binding: string[], token: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: additionalData(cfg, binding) }, await encryptionKey(cfg), new TextEncoder().encode(token));
  return [...iv, ...new Uint8Array(encrypted)];
}
async function unseal(cfg: Config, binding: string[], value: number[]) {
  try {
    const bytes = Uint8Array.from(value);
    const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12), additionalData: additionalData(cfg, binding) }, await encryptionKey(cfg), bytes.slice(12));
    return new TextDecoder().decode(decrypted);
  } catch { return null; }
}

export async function authorizeTools(request: Request, cfg: Config, store: GrantNamespace) {
  const match = /^Bearer (\S+)$/i.exec(request.headers.get("authorization") ?? "");
  const parts = match && credentialPattern.exec(match[1]);
  if (!parts) return null;
  const [, owner, id, secret] = parts;
  const tokenHash = await hash(secret);
  const response = await accountRequest(store, owner, "read", { id, hash: tokenHash });
  if (!response.ok) return null;
  const grant = await response.json() as { academyId: string; clientId: string; sealedSession: number[]; resource: string; scope: string };
  const client = cfg.clients.get(grant.clientId);
  const permittedScopes = new Set(grant.scope.split(" "));
  if (!client || grant.resource !== cfg.resource || !permittedScopes.has(scope) || [...permittedScopes].some(item => !scopes.includes(item))) return null;
  const decoded = await unseal(cfg, [client.clientId, client.redirectUri, owner, id, grant.academyId, grant.scope], grant.sealedSession);
  if (!decoded) return null;
  const authority = await bearerAuthority(decoded);
  if (!authority || await accountKey(cfg, authority.userId) !== owner) return null;
  const quota = await authority.db.rpc("consume_api_quota", { p_bucket: "api:mcp", p_limit: 120, p_window_seconds: 60 });
  if (quota.error?.code === "EDRA_SESSION_INACTIVE") return null;
  if (quota.error) return { error: 503 } as const;
  if ((quota.data as { allowed?: boolean } | null)?.allowed !== true) return { error: 429 } as const;
  const academy = (await listStaffAcademies(authority)).find(item => item.id === grant.academyId);
  return academy ? { authority, academy, permittedScopes,
    requestApproval: async (payload: ApprovalInput, subject: string) => {
      const response = await accountRequest(store, owner, "request-approval", { id, hash: tokenHash, payload, subject, academySlug: academy.slug });
      if (response.status === 409) throw new Error("This action key already has different details.");
      if (response.status === 429) throw new Error("Review the existing approval requests before requesting more.");
      if (!response.ok) throw new Error("Connection is no longer available.");
      return await response.json() as Approval;
    },
    audit: async (action: string) => {
      const start = await accountRequest(store, owner, "start", { id, hash: tokenHash, action });
      if (!start.ok) throw new Error("Connection is no longer available.");
      const { eventId } = await start.json() as { eventId: string };
      return async (success: boolean) => {
        const result = await accountRequest(store, owner, "finish", { id, eventId, success });
        if (!result.ok) throw new Error("Could not update MCP activity.");
      };
    },
  } : null;
}

export async function oauth(request: Request, path: string, cfg: Config, store: GrantNamespace) {
  if (request.method === "GET" || request.method === "HEAD") {
    const metadata = path === protectedPath || path === "/.well-known/oauth-protected-resource" ? {
      resource: cfg.resource, authorization_servers: [cfg.origin], scopes_supported: scopes, bearer_methods_supported: ["header"],
    } : path === "/.well-known/oauth-authorization-server" ? {
      issuer: cfg.origin, authorization_response_iss_parameter_supported: true, client_id_metadata_document_supported: cfg.clients.has(chatGptClientId), authorization_endpoint: cfg.origin + consentPath, token_endpoint: `${cfg.resource}/token`,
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
  const client = cfg.clients.get(input.get("client_id") ?? "");
  if (!client || request.headers.has("authorization") || input.has("client_secret") || input.has("client_assertion")) return oauthError("invalid_client", 401);
  if (path === `${mcpPath}/revoke`) {
    const parts = credentialPattern.exec(input.get("token") ?? "");
    if (parts) await accountRequest(store, parts[1], "revoke", { id: parts[2], hash: await hash(parts[3]), clientId: client.clientId });
    return new Response(null, { headers: noStore });
  }
  if (input.get("grant_type") !== "authorization_code") return oauthError("unsupported_grant_type");
  const resource = input.get("resource");
  if (resource !== cfg.resource) return oauthError("invalid_target");
  const parts = credentialPattern.exec(input.get("code") ?? ""), verifier = input.get("code_verifier") ?? "";
  if (!parts || !verifierPattern.test(verifier) || input.get("redirect_uri") !== client.redirectUri) return oauthError("invalid_grant");
  const token = random() + random();
  const result = await accountRequest(store, parts[1], "exchange", {
    id: parts[2], hash: await hash(JSON.stringify([client.clientId, parts[3]])), challenge: await hash(verifier), redirectUri: client.redirectUri, resource, accessHash: await hash(token),
  });
  if (!result.ok) return oauthError("invalid_grant");
  const { expiresIn, scope: grantedScope } = await result.json() as { expiresIn: number; scope: string };
  return Response.json({ access_token: [parts[1], parts[2], token].join("."), token_type: "Bearer", expires_in: expiresIn, scope: grantedScope }, { headers: noStore });
}
