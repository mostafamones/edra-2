import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Authority } from "@/lib/supabase/authority";
import { McpGrantStore, type Grant } from "./grants";
import { draftScope, loadMcpConsent, scope } from "./oauth.server";
import { handleMcp } from "./handler.server";

const { mocks, origin, clientId, redirectUri } = vi.hoisted(() => ({
  mocks: { academies: vi.fn(), bearer: vi.fn(), cookie: vi.fn(), getAttendance: vi.fn(), publishAttendance: vi.fn(), listStudents: vi.fn(), writeNote: vi.fn(), getExam: vi.fn(), listExamStudents: vi.fn(), announceResults: vi.fn(), getSession: vi.fn(), archiveSession: vi.fn(), getReportLink: vi.fn(), changeReportLink: vi.fn(), parentReport: vi.fn(), sendConcern: vi.fn(), listGroups: vi.fn(), saveAnnouncement: vi.fn(), previewAudience: vi.fn(), signIn: vi.fn(), refresh: vi.fn(), signOut: vi.fn(), namespace: { EDRA_MCP_GRANTS: undefined as unknown } },
  origin: "https://app.edra.example",
  clientId: "https://chatgpt.com/oauth/client.json",
  redirectUri: "https://chatgpt.com/connector_platform_oauth_redirect",
}));
vi.mock("cloudflare:workers", () => ({ env: mocks.namespace }));
vi.mock("@/lib/routing", () => ({ platformOrigin: () => origin }));
vi.mock("@/modules/academies/server", () => ({ listStaffAcademies: mocks.academies }));
vi.mock("@/modules/attendance/data", () => ({
  getAttendance: mocks.getAttendance, publishAttendance: mocks.publishAttendance, checkIn: vi.fn(), changeAttendance: vi.fn(), markUnrecordedAbsent: vi.fn(),
}));
vi.mock("@/modules/sessions/data", () => ({ listLiveSessions: vi.fn(), listSessionHistory: vi.fn() }));
vi.mock("@/modules/sessions/server", () => ({ getSession: mocks.getSession, archiveSession: mocks.archiveSession, restoreSession: vi.fn(), runEndSession: vi.fn(), runStartSession: vi.fn() }));
vi.mock("@/modules/family/report.server", () => ({ getReportLinkAs: mocks.getReportLink, changeReportLinkAs: mocks.changeReportLink, getStaffParentReportAs: mocks.parentReport }));
vi.mock("@/modules/concerns/actions.server", () => ({ sendConcernMessage: mocks.sendConcern, createConcern: vi.fn(), settleConcern: vi.fn(), reopenConcern: vi.fn() }));
vi.mock("@/modules/concerns/mcp.server", () => ({ listConcernInbox: vi.fn(), readConcern: vi.fn(), readConcernMessages: vi.fn(), searchConcernThreads: vi.fn() }));
vi.mock("@/modules/groups/actions.server", () => ({ archiveGroup: vi.fn(), createGroup: vi.fn(), restoreGroup: vi.fn(), updateGroup: vi.fn() }));
vi.mock("@/modules/groups/read.server", () => ({ listGroupsAs: mocks.listGroups, getGroupAs: vi.fn() }));
vi.mock("@/modules/schedules/server", () => ({ listStartableSchedules: vi.fn() }));
vi.mock("@/modules/exams/server", () => ({
  getExam: mocks.getExam, listStudents: mocks.listExamStudents, announceResults: mocks.announceResults, getStudent: vi.fn(), listExams: vi.fn(), saveMarks: vi.fn(),
}));
vi.mock("@/modules/students/records/data", () => ({ listStudentRecords: mocks.listStudents, getStudentRecord: vi.fn() }));
vi.mock("@/modules/students/records/list-params", () => ({ readListParams: () => ({ params: { pageSize: 30 }, valid: true }) }));
vi.mock("@/modules/students/records/suspension-operations.server", () => ({ previewStudentSuspensionAs: vi.fn(), setStudentSuspensionAs: vi.fn() }));
vi.mock("@/modules/notes/server", () => ({ writeNote: mocks.writeNote }));
vi.mock("@/modules/assignments/data", () => ({ getAssignment: vi.fn(), listAssignments: vi.fn(), listMarks: vi.fn(), publishResults: vi.fn(), saveMarks: vi.fn() }));
vi.mock("@/modules/content/publication.server", () => ({ loadLessonPublicationAs: vi.fn(), scheduleLessonPublicationAs: vi.fn(), cancelLessonPublicationAs: vi.fn() }));
vi.mock("@/modules/announcements/server", () => ({
  saveAnnouncement: mocks.saveAnnouncement, previewAudience: mocks.previewAudience,
  cancelSchedule: vi.fn(), getAnnouncement: vi.fn(), listAnnouncements: vi.fn(), searchAudience: vi.fn(),
}));
vi.mock("@/lib/supabase/authority", () => ({ bearerAuthority: mocks.bearer, cookieAuthority: mocks.cookie }));
vi.mock("@/lib/server/request", () => ({ getRequest: () => new Request(origin + "/auth/chatgpt") }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ auth: {
  signInWithPassword: mocks.signIn, refreshSession: mocks.refresh, admin: { signOut: mocks.signOut },
} }) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => ({ auth: { getSession: () => ({ data: { session: {
  access_token: "test-supabase-session", user: { phone: "201000000000" }, expires_at: (Date.now() + 180000) / 1000,
} } }) } }) }));

const resource = origin + "/api/mcp";
const academy = { id: "d0d840bc-a742-4fe9-8ca8-991ea5794e13", name: "Algebra Academy", slug: "algebra", role: "instructor" };
const otherAcademy = { ...academy, id: "31dca226-1ef9-444e-b25d-46ba839b776c" };
const lessonId = "05bdfe0a-9084-48a5-8027-ffca7b4d5059";
const otherId = "f63b1f5c-58f1-4edb-91ba-cb5cf2a1a0e4";

function namespace() {
  const entries = new Map<string, McpGrantStore>();
  const grants = new Map<string, Grant>();
  return { grants, idFromName: (name: string) => name, get(name: string) {
    if (!entries.has(name)) {
      let queue = Promise.resolve<unknown>(null);
      const store = {
        get: async <T,>() => grants.get(name) as T | undefined,
        put: async (_: string, grant: Grant) => { grants.set(name, grant); },
        delete: async () => grants.delete(name), setAlarm: async () => {},
      };
      entries.set(name, new McpGrantStore({ storage: { ...store, transaction: callback => {
        const next = queue.then(() => callback(store)); queue = next.catch(() => null); return next;
      } } }));
    }
    return entries.get(name)!;
  } };
}

const verifier = "V".repeat(43);
async function challenge() {
  return Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))).toString("base64url");
}
function post(path: string, data: Record<string, string>, originHeader?: string) {
  return handleMcp(new Request(resource + path, { method: "POST", body: new URLSearchParams(data), headers: originHeader ? { Origin: originHeader } : {} }));
}
async function consent(override: Record<string, string> = {}, source = origin) {
  return post("/authorize", {
    client_id: clientId, redirect_uri: redirectUri, resource, scope, response_type: "code", code_challenge_method: "S256",
    code_challenge: await challenge(), state: "oauth-state", decision: "allow_hour", ...override,
  }, source);
}
async function issueCode(permissions: Record<string, string> = {}) {
  const response = await consent(permissions);
  expect(response.status).toBe(303);
  const url = new URL(response.headers.get("location")!);
  expect(url.searchParams.get("state")).toBe("oauth-state");
  return url.searchParams.get("code")!;
}
function exchange(code: string, override: Record<string, string> = {}) {
  return post("/token", { client_id: clientId, redirect_uri: redirectUri, resource, code, code_verifier: verifier, grant_type: "authorization_code", ...override });
}

beforeEach(() => {
  vi.stubEnv("EDRA_MCP_CLIENT_ID", clientId);
  vi.stubEnv("EDRA_MCP_REDIRECT_URI", redirectUri);
  vi.stubEnv("EDRA_MCP_GRANT_KEY", "ab".repeat(32));
  mocks.namespace.EDRA_MCP_GRANTS = namespace();
  mocks.academies.mockResolvedValue([academy]);
  mocks.bearer.mockResolvedValue({ userId: "staff" });
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ client_id: clientId, redirect_uris: [redirectUri], token_endpoint_auth_methods_supported: ["none", "private_key_jwt"] })));
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetAllMocks(); });

it("challenges unauthenticated clients, publishes discovery, and refuses foreign consent origins and audiences", async () => {
  const response = await handleMcp(new Request(resource, { method: "POST" }));
  expect(response.status).toBe(401);
  expect(response.headers.get("www-authenticate")).toContain(`${origin}/.well-known/oauth-protected-resource/api/mcp`);
  const metadata = await handleMcp(new Request(`${origin}/.well-known/oauth-protected-resource/api/mcp`));
  expect(await metadata.json()).toMatchObject({ resource, authorization_servers: [origin], scopes_supported: [scope, draftScope] });
  expect((await consent({}, "https://foreign.example")).status).toBe(403);
  expect((await consent({ scope: draftScope })).status).toBe(400);
  expect((await consent({ resource: "https://foreign.example/mcp" })).status).toBe(400);
  expect((await consent({ redirect_uri: "https://foreign.example" })).status).toBe(400);
  mocks.academies.mockResolvedValueOnce([]);
  const denied = await consent();
  expect(denied.headers.get("location")).toContain("error=access_denied");
  expect((mocks.namespace.EDRA_MCP_GRANTS as ReturnType<typeof namespace>).grants.size).toBe(0);
});

it("supports an operator-registered public PKCE client with an exact HTTPS callback", async () => {
  const client = { client_id: "inspector-test", redirect_uri: "https://client.example/oauth" };
  vi.stubEnv("EDRA_MCP_CLIENT_ID", client.client_id);
  vi.stubEnv("EDRA_MCP_REDIRECT_URI", client.redirect_uri);
  const response = await consent(client);
  expect(response.status).toBe(303);
  expect(fetch).not.toHaveBeenCalled();
  const code = new URL(response.headers.get("location")!).searchParams.get("code")!;
  expect((await exchange(code, { ...client, redirect_uri: client.redirect_uri + "/other" })).status).toBe(400);
  expect((await exchange(code, client)).status).toBe(200);
});

it("trusts Claude by its pinned metadata document and callback without operator bindings", async () => {
  const claude = { client_id: "https://claude.ai/oauth/mcp-oauth-client-metadata", redirect_uri: "https://claude.ai/api/mcp/auth_callback" };
  vi.stubEnv("EDRA_MCP_CLIENT_ID", "");
  vi.stubEnv("EDRA_MCP_REDIRECT_URI", "");
  // Claude's live document lists a single auth method, not the supported-methods array.
  vi.mocked(fetch).mockResolvedValue(Response.json({ client_id: claude.client_id, redirect_uris: [claude.redirect_uri], token_endpoint_auth_method: "none" }));
  expect((await consent({ ...claude, redirect_uri: "https://claude.ai/other" })).status).toBe(400);
  const response = await consent(claude);
  expect(response.status).toBe(303);
  expect(fetch).toHaveBeenCalledWith(claude.client_id, expect.objectContaining({ redirect: "manual" }));
  const location = new URL(response.headers.get("location")!);
  expect(location.origin + location.pathname).toBe(claude.redirect_uri);
  const code = location.searchParams.get("code")!;
  // A code issued to Claude can't be redeemed as ChatGPT.
  expect((await exchange(code)).status).toBe(400);
  const token = await exchange(code, claude);
  expect(token.status).toBe(200);
  const { access_token: accessToken } = await token.json();
  const query = { eq: () => query, maybeSingle: async () => ({ data: null, error: null }) };
  const db = { rpc: async () => ({ data: { allowed: true }, error: null }), from: () => ({ select: () => query, insert: async () => ({ error: null }) }) };
  mocks.bearer.mockResolvedValue({ userId: "staff", db } as unknown as Authority);
  const client = new Client({ name: "claude", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(new URL(resource), {
    requestInit: { headers: { Authorization: `Bearer ${accessToken}` } },
    fetch: (input, init) => handleMcp(new Request(input, init)),
  }));
  try {
    expect((await client.callTool({ name: "list_academies", arguments: {} })).structuredContent).toEqual({ academies: [academy] });
  } finally { await client.close(); }

  // A document that stops listing the callback, or requires a client secret, blocks approval.
  vi.mocked(fetch).mockResolvedValue(Response.json({ client_id: claude.client_id, redirect_uris: ["https://claude.ai/elsewhere"], token_endpoint_auth_method: "none" }));
  expect((await consent(claude)).status).toBe(403);
  vi.mocked(fetch).mockResolvedValue(Response.json({ client_id: claude.client_id, redirect_uris: [claude.redirect_uri], token_endpoint_auth_method: "client_secret_basic" }));
  expect((await consent(claude)).status).toBe(403);
});

function register(metadata: Record<string, unknown>) {
  return handleMcp(new Request(resource + "/register", { method: "POST", body: JSON.stringify(metadata), headers: { "Content-Type": "application/json" } }));
}
function withDb() {
  const query = { eq: () => query, maybeSingle: async () => ({ data: null, error: null }) };
  const db = { rpc: async () => ({ data: { allowed: true }, error: null }), from: () => ({ select: () => query, insert: async () => ({ error: null }) }) };
  mocks.bearer.mockResolvedValue({ userId: "staff", db } as unknown as Authority);
}
async function listAcademies(token: string, headers: Record<string, string> = {}) {
  const client = new Client({ name: "assistant", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(new URL(resource), {
    requestInit: { headers: { Authorization: `Bearer ${token}`, ...headers } }, fetch: (input, init) => handleMcp(new Request(input, init)),
  }));
  try { return (await client.callTool({ name: "list_academies", arguments: {} })).structuredContent; } finally { await client.close(); }
}

it("registers any public client statelessly and binds its codes and tokens to a registered callback", async () => {
  vi.stubEnv("EDRA_MCP_CLIENT_ID", "");
  vi.stubEnv("EDRA_MCP_REDIRECT_URI", "");
  withDb();
  const discovery = await (await handleMcp(new Request(`${origin}/.well-known/oauth-authorization-server`))).json();
  expect(discovery).toMatchObject({ registration_endpoint: `${resource}/register`, client_id_metadata_document_supported: true });

  for (const redirect_uris of [["javascript:alert(1)"], ["http://evil.example/cb"], ["https://evil.example/cb#x"], [origin + "/steal"], []]) {
    expect((await register({ redirect_uris })).status).toBe(400);
  }
  expect((await register({ redirect_uris: ["https://gemini.example/cb"], grant_types: ["client_credentials"] })).status).toBe(400);

  const response = await register({ client_name: "Gemini\u202e", redirect_uris: ["https://gemini.example/cb", "http://127.0.0.1:4100/callback"], token_endpoint_auth_method: "client_secret_basic" });
  expect(response.status).toBe(201);
  const registration = await response.json();
  expect(registration).toMatchObject({ client_name: "Gemini", token_endpoint_auth_method: "none", grant_types: ["authorization_code"] });
  expect(registration.client_secret).toBeUndefined();
  const client = { client_id: registration.client_id, redirect_uri: "https://gemini.example/cb" };

  // Tampering with the signed registration, or an unregistered callback, is refused.
  const [prefix, payload, signature] = client.client_id.split(".");
  const forged = Buffer.from(JSON.stringify({ n: "Gemini", r: ["https://evil.example/cb"] })).toString("base64url");
  expect((await consent({ ...client, client_id: `${prefix}.${forged}.${signature}`, redirect_uri: "https://evil.example/cb" })).status).toBe(400);
  expect((await consent({ ...client, client_id: `${prefix}.${payload}.${"A".repeat(43)}` })).status).toBe(400);
  expect((await consent({ ...client, redirect_uri: "https://gemini.example/other" })).status).toBe(400);

  // Loopback callbacks accept any port at request time.
  const loopback = await consent({ ...client, redirect_uri: "http://127.0.0.1:51234/callback" });
  expect(loopback.headers.get("location")).toMatch(/^http:\/\/127\.0\.0\.1:51234\/callback\?code=/);

  const issued = await consent(client);
  expect(issued.status).toBe(303);
  expect(fetch).not.toHaveBeenCalled();
  const code = new URL(issued.headers.get("location")!).searchParams.get("code")!;
  expect((await exchange(code, { ...client, redirect_uri: "http://127.0.0.1:4100/callback" })).status).toBe(400);
  const token = await exchange(code, client);
  expect(token.status).toBe(200);
  const { access_token: accessToken } = await token.json();
  expect(await listAcademies(accessToken)).toEqual({ academies: [academy] });
  // Browser requests are limited to Edra and the grant's callback origin.
  expect(await listAcademies(accessToken, { Origin: "https://gemini.example" })).toEqual({ academies: [academy] });
  await expect(listAcademies(accessToken, { Origin: "https://evil.example" })).rejects.toThrow();
});

it("reads any client's metadata document only for signed-in members and labels it unverified", async () => {
  const client = { client_id: "https://assistant.example/oauth/client.json", redirect_uri: "https://assistant.example/callback" };
  const query = new URLSearchParams({ ...client, resource, scope, response_type: "code", code_challenge_method: "S256", code_challenge: await challenge(), state: "s" }).toString();
  vi.mocked(fetch).mockImplementation(async url => Response.json(url === clientId
    ? { client_id: clientId, redirect_uris: [redirectUri], token_endpoint_auth_methods_supported: ["none"] }
    : { client_id: client.client_id, client_name: "Helper", redirect_uris: [client.redirect_uri], token_endpoint_auth_method: "none" }));
  mocks.cookie.mockResolvedValue(null);
  expect(await loadMcpConsent({ query })).toEqual({ status: "sign-in" });
  expect(fetch).not.toHaveBeenCalled();
  mocks.cookie.mockResolvedValue({ userId: "staff" });
  expect(await loadMcpConsent({ query })).toMatchObject({ status: "ready", clientLabel: "Helper", verified: false, destination: "assistant.example" });
  const trusted = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, resource, scope, response_type: "code", code_challenge_method: "S256", code_challenge: await challenge(), state: "s" }).toString();
  expect(await loadMcpConsent({ query: trusted })).toMatchObject({ status: "ready", clientLabel: "ChatGPT", verified: true });

  const issued = await consent(client);
  expect(issued.status).toBe(303);
  const code = new URL(issued.headers.get("location")!).searchParams.get("code")!;
  expect((await exchange(code, client)).status).toBe(200);
  // A document that doesn't list the callback is refused.
  vi.mocked(fetch).mockResolvedValue(Response.json({ client_id: client.client_id, redirect_uris: ["https://assistant.example/other"], token_endpoint_auth_method: "none" }));
  expect((await consent(client)).status).toBe(403);
});

it("keeps a password-confirmed connection for 7 days on its own refreshed session and ends that session on revoke", async () => {
  withDb();
  const now = Date.now();
  mocks.signIn.mockImplementation(async ({ phone, password }: { phone: string; password: string }) => password === "correct horse"
    ? { data: { user: { id: "staff" }, session: { access_token: "own-access", refresh_token: "own-refresh", expires_at: (now + 30_000) / 1000 } }, error: null }
    : { data: { user: null, session: null }, error: { message: "Invalid login credentials", phone } });
  mocks.refresh.mockResolvedValue({ data: { session: { access_token: "own-access-2", refresh_token: "own-refresh-2", expires_at: (now + 3_600_000) / 1000 } }, error: null });
  mocks.signOut.mockResolvedValue({ error: null });
  const tokens: string[] = [];
  const { db } = await mocks.bearer();
  mocks.bearer.mockImplementation(async (token: string) => { tokens.push(token); return { userId: "staff", db }; });

  // A wrong or missing password returns to the consent page with an error and issues nothing.
  for (const password of ["wrong", ""]) {
    const retry = await consent({ decision: "allow", password });
    expect(retry.status).toBe(303);
    const location = retry.headers.get("location")!;
    expect(location).toMatch(/^\/auth\/chatgpt\?/);
    expect(new URL(location, origin).searchParams.get("error")).toBe("password");
    expect(location).not.toContain(password || "password=");
  }
  expect((mocks.namespace.EDRA_MCP_GRANTS as ReturnType<typeof namespace>).grants.size).toBe(0);
  // Another member's password session is never accepted.
  mocks.signIn.mockResolvedValueOnce({ data: { user: { id: "someone-else" }, session: { access_token: "x", refresh_token: "y", expires_at: now / 1000 + 3600 } }, error: null });
  expect(new URL((await consent({ decision: "allow", password: "correct horse" })).headers.get("location")!, origin).searchParams.get("error")).toBe("password");

  const issued = await consent({ decision: "allow", password: "correct horse" });
  const code = new URL(issued.headers.get("location")!).searchParams.get("code")!;
  const token = await (await exchange(code)).json();
  expect(token.expires_in).toBeGreaterThan(7 * 24 * 3600 - 60);
  const stored = JSON.stringify([...(mocks.namespace.EDRA_MCP_GRANTS as ReturnType<typeof namespace>).grants]);
  for (const secret of ["own-access", "own-refresh", "correct horse", "test-supabase-session"]) expect(stored).not.toContain(secret);

  // The access token is about to expire, so the first call refreshes the connection's own session and stores it.
  // (Consent checked the browser session once; tool calls must never use it.)
  tokens.length = 0;
  expect(await listAcademies(token.access_token)).toEqual({ academies: [academy] });
  expect(mocks.refresh).toHaveBeenCalledWith({ refresh_token: "own-refresh" });
  expect(tokens).toContain("own-access-2");
  expect(tokens).not.toContain("test-supabase-session");
  mocks.refresh.mockClear();
  await listAcademies(token.access_token);
  expect(mocks.refresh).not.toHaveBeenCalled();

  expect((await post("/revoke", { client_id: clientId, token: token.access_token })).status).toBe(200);
  expect(mocks.signOut).toHaveBeenCalledWith("own-access-2", "local");
  expect((await handleMcp(new Request(resource, { method: "POST", headers: { Authorization: `Bearer ${token.access_token}` } }))).status).toBe(401);
});

async function connectClient(token: string) {
  const client = new Client({ name: "assistant", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(new URL(resource), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } }, fetch: (input, init) => handleMcp(new Request(input, init)),
  }));
  return client;
}

it("runs announcement sends only through a single-use, connection-bound confirmation of the previewed input", async () => {
  withDb();
  const recipients = { students: 12, parents: 9, staff: 0 };
  mocks.previewAudience.mockResolvedValue({ ok: true, data: recipients });
  const saved = { id: "8c4b7c8e-6a8e-4c1f-9d61-3f2f5f8d3a11", state: "published", title: "Exam moved", mode: "students", delivery: "both", version: 1,
    scheduledFor: null, publishedAt: "2026-12-29T10:00:00Z", updatedAt: "2026-12-29T10:00:00Z", targets: [{ kind: "academy", id: null, label: "Everyone" }] };
  mocks.saveAnnouncement.mockResolvedValue({ ok: true, data: saved });
  const editToken = (await (await exchange(await issueCode({ scope: [scope, draftScope].join(" "), allow_draft_edits: "yes" }))).json()).access_token;
  const readToken = (await (await exchange(await issueCode())).json()).access_token;

  const reader = await connectClient(readToken);
  try {
    const names = (await reader.listTools()).tools.map(tool => tool.name);
    expect(names).toContain("list_announcements");
    for (const write of ["prepare_send_announcement", "confirm_action", "save_announcement_draft"]) expect(names).not.toContain(write);
  } finally { await reader.close(); }

  const client = await connectClient(editToken);
  try {
    const send = { academyId: academy.id, title: "Exam moved", body: "The exam is now on Sunday.", mode: "students", delivery: "both", targets: [{ kind: "academy" }] };
    const prepared = await client.callTool({ name: "prepare_send_announcement", arguments: send });
    const { confirmationId, preview } = prepared.structuredContent as { confirmationId: string; preview: Record<string, unknown> };
    expect(preview).toMatchObject({ action: "Publish announcement now", title: "Exam moved", recipients, academy: academy.name });
    expect(mocks.saveAnnouncement).not.toHaveBeenCalled();

    // Another connection of the same member can't use this confirmation.
    const other = await connectClient(readToken);
    try { expect((await other.listTools()).tools.map(tool => tool.name)).not.toContain("confirm_action"); } finally { await other.close(); }
    const secondEdit = await connectClient((await (await exchange(await issueCode({ scope: [scope, draftScope].join(" "), allow_draft_edits: "yes" }))).json()).access_token);
    try { expect((await secondEdit.callTool({ name: "confirm_action", arguments: { confirmationId } })).isError).toBe(true); } finally { await secondEdit.close(); }

    const confirmed = await client.callTool({ name: "confirm_action", arguments: { confirmationId } });
    expect(confirmed.isError).toBeFalsy();
    expect(confirmed.structuredContent).toMatchObject({ confirmed: "announcement.send", announcement: { id: saved.id, state: "published" } });
    expect(mocks.saveAnnouncement).toHaveBeenCalledTimes(1);
    const [value, authority] = mocks.saveAnnouncement.mock.calls[0];
    expect(value).toMatchObject({ academyId: academy.id, action: "publish", scheduledFor: null, expectedVersion: null,
      input: { title: "Exam moved", body: "The exam is now on Sunday.", mode: "students", delivery: "both", targets: [{ kind: "academy", id: null }] } });
    expect(authority).toMatchObject({ userId: "staff" });

    // Single use.
    const again = await client.callTool({ name: "confirm_action", arguments: { confirmationId } });
    expect(again.isError).toBe(true);
    expect(JSON.stringify(again.content)).toContain("already used");
    expect(mocks.saveAnnouncement).toHaveBeenCalledTimes(1);

    // Domain messages (permission, stale version) reach the assistant as written; nothing else leaks.
    mocks.saveAnnouncement.mockResolvedValueOnce({ ok: false, message: "Someone changed this announcement. Reload and try again." });
    const stale = await client.callTool({ name: "save_announcement_draft", arguments: { ...send, id: saved.id, expectedVersion: 1 } });
    expect(JSON.stringify(stale.content)).toContain("Someone changed this announcement.");
    mocks.saveAnnouncement.mockRejectedValueOnce(new Error("relation secret_table does not exist"));
    const crash = await client.callTool({ name: "save_announcement_draft", arguments: send });
    expect(JSON.stringify(crash.content)).not.toContain("secret_table");
  } finally { await client.close(); }
});

it("publishes attendance only after confirmation against the previewed revision, keeps private notes direct and hides phones", async () => {
  withDb();
  const sessionId = "4d6a0b1e-2f5c-4b7a-9a3e-1c2d3e4f5a6b", recordId = "7e8f9a0b-1c2d-4e3f-8a5b-6c7d8e9f0a1b";
  const counts = { unknown: 1, present: 18, late: 2, absent: 3, excused: 0, total: 24 };
  mocks.getAttendance.mockResolvedValue({ ok: true, data: {
    session: { scheduleTitle: "Algebra A", groupName: "A1", startedAt: "2026-12-29T08:00:00Z" }, revision: 41, publishedRevision: null,
    lastPublishedAt: null, counts, entries: [{ annualStudentRecordId: recordId, fullName: "Mona", status: "unknown", archived: false, version: 3 }],
  } });
  mocks.publishAttendance.mockResolvedValue({ ok: true, outcome: "published", publicationId: "p", revision: 41, itemCount: 24, replayed: false });
  mocks.listStudents.mockResolvedValue({ ok: true, data: { academicYearId: "y", total: 1, pageSize: 30, rows: [{
    id: recordId, fullName: "Mona", studentPhone: "+201111111111", parentPhone: "+201222222222", levelId: "g10", levelName: "Grade 10", primaryGroupId: null,
    participationType: "regular", archivedAt: null, version: 3, onlineAccount: "connected", manuallySuspended: false, suspensionRevision: 0, labelIds: [], standing: null,
  }] } });
  mocks.writeNote.mockResolvedValue(null);
  const client = await connectClient((await (await exchange(await issueCode({ scope: [scope, draftScope].join(" "), allow_draft_edits: "yes" }))).json()).access_token);
  try {
    const listed = await client.callTool({ name: "list_students", arguments: { academyId: academy.id, search: "Mona" } });
    expect(JSON.stringify(listed.structuredContent)).toContain("Mona");
    expect(JSON.stringify(listed.content)).not.toMatch(/\+20111|\+20122/);
    expect(mocks.listStudents.mock.calls[0][1]).toMatchObject({ search: "Mona", status: "active", pageIndex: 0 });

    const prepared = await client.callTool({ name: "prepare_publish_attendance", arguments: { academyId: academy.id, sessionId } });
    const { confirmationId, preview } = prepared.structuredContent as { confirmationId: string; preview: Record<string, unknown> };
    expect(preview).toMatchObject({ action: "Publish attendance", session: "Algebra A", counts });
    expect(mocks.publishAttendance).not.toHaveBeenCalled();
    expect((await client.callTool({ name: "confirm_action", arguments: { confirmationId } })).structuredContent)
      .toMatchObject({ confirmed: "attendance.publish", outcome: "published", students: 24 });
    expect(mocks.publishAttendance.mock.calls[0][0]).toMatchObject({ academyId: academy.id, sessionId, expectedRevision: 41 });

    // A private note saves directly and is never shared; a shared one needs confirmation.
    await client.callTool({ name: "add_student_note", arguments: { academyId: academy.id, studentRecordId: recordId, body: "Needs help with factoring." } });
    expect(mocks.writeNote.mock.calls[0][0].note).toMatchObject({ studentId: recordId, student: false, parent: false });
    const tools = (await client.listTools()).tools.map(tool => tool.name);
    for (const name of ["prepare_share_student_note", "prepare_set_student_suspension", "prepare_publish_assignment_results", "save_student_marks", "set_attendance"]) expect(tools).toContain(name);
  } finally { await client.close(); }
});

it("announces exam results only through a confirmation pinned to the scoring revision, and defaults the academy for single-academy staff", async () => {
  withDb();
  const examId = "2b3c4d5e-6f70-4a81-9b2c-3d4e5f607182", done = "8a9b0c1d-2e3f-4a5b-8c6d-7e8f9a0b1c2d", marking = "9b0c1d2e-3f4a-4b5c-9d6e-8f9a0b1c2d3e";
  const row = (recordId: string, complete: boolean) => ({
    recordId, fullName: complete ? "Mona" : "Omar", groupName: null, studentCode: null, archived: false, eligible: true, version: 5, attempt: null, physicalDraft: null,
    submission: { id: "s", source: "online", reason: "submitted", submittedAt: "2026-12-28T10:00:00Z", processedAt: "2026-12-28T10:00:00Z", originalDeadlineAt: null, scoringRevision: 2 },
    result: { complete, total: "17", maxScore: "20", marked: complete ? 2 : 1, required: 2 }, feedback: "", publication: null, publicationState: "unpublished", solutionsQualified: false, updatedAt: null,
  });
  mocks.getExam.mockResolvedValue({ ok: true, data: { title: "Midterm", scoringRevision: 2, effectiveMaxScore: "20" } });
  mocks.listExamStudents.mockResolvedValue({ ok: true, data: { total: 2, students: [row(done, true), row(marking, false)] } });
  mocks.announceResults.mockResolvedValue({ ok: true, outcome: "published", results: [{ recordId: done, outcome: "published", revision: 1 }], replayed: false });
  mocks.getSession.mockResolvedValue({ ok: true, data: {
    scheduleTitle: "Algebra A", groupName: "A1", startedAt: "2026-12-29T08:00:00Z", state: "ended", metadataVersion: 4, sessionArchivedAt: null,
    permittedActions: { archive: false, restore: false }, archiveImpact: null, roster: [],
  } });
  const client = await connectClient((await (await exchange(await issueCode({ scope: [scope, draftScope].join(" "), allow_draft_edits: "yes" }))).json()).access_token);
  try {
    expect(client.getInstructions()).toContain(`"Algebra Academy" (id ${academy.id}, instructor)`);
    const prepared = await client.callTool({ name: "prepare_announce_exam_results", arguments: { examId } });
    const { confirmationId, preview } = prepared.structuredContent as { confirmationId: string; preview: Record<string, unknown> };
    expect(preview).toMatchObject({ action: "Announce exam results", exam: "Midterm", students: 1, results: [{ name: "Mona", total: "17" }] });
    expect(mocks.announceResults).not.toHaveBeenCalled();
    expect((await client.callTool({ name: "confirm_action", arguments: { confirmationId } })).structuredContent)
      .toMatchObject({ confirmed: "exam.announce_results", outcome: "published", published: 1 });
    expect(mocks.announceResults.mock.calls[0][0]).toMatchObject({ academyId: academy.id, examId, expectedScoringRevision: 2, items: [{ recordId: done, expectedVersion: 5 }] });

    // Archiving is refused at preview time when the member may not archive; nothing is stored or run.
    const archive = await client.callTool({ name: "prepare_archive_session", arguments: { sessionId: "4d6a0b1e-2f5c-4b7a-9a3e-1c2d3e4f5a6b" } });
    expect(archive.isError).toBe(true);
    expect(mocks.archiveSession).not.toHaveBeenCalled();
  } finally { await client.close(); }
  // With two academies the academy must be named.
  mocks.academies.mockResolvedValue([academy, otherAcademy]);
  const second = await connectClient((await (await exchange(await issueCode({ scope: [scope, draftScope].join(" "), allow_draft_edits: "yes" }))).json()).access_token);
  try {
    const refused = await second.callTool({ name: "list_exam_students", arguments: { examId } });
    expect(refused).toMatchObject({ isError: true, content: [{ text: "Pass an academyId; you are staff at more than one academy." }] });
  } finally { await second.close(); }
});

it("replaces a parent report link only after confirmation, keeps concern messages direct and hides link tools from read-only connections", async () => {
  withDb();
  const recordId = "7e8f9a0b-1c2d-4e3f-8a5b-6c7d8e9f0a1b", concernId = "5c6d7e8f-9a0b-4c1d-8e2f-3a4b5c6d7e8f";
  mocks.getReportLink.mockResolvedValue({ ok: true, data: { available: true, link: { url: "https://edra.example/report/OLDLINK12345", createdAt: "2026-12-01T00:00:00Z" } } });
  mocks.changeReportLink.mockResolvedValue({ ok: true, data: { available: true, link: { url: "https://edra.example/report/NEWLINK12345", createdAt: "2026-12-29T00:00:00Z" } } });
  mocks.parentReport.mockResolvedValue({ ok: true, data: { student: { name: "Mona", participation: "in_person" }, academy: { name: "Algebra Academy", icon: "x" } } });
  mocks.sendConcern.mockResolvedValue({ ok: true, message: { id: "m", seq: 4, authorName: "Staff", body: "On it.", createdAt: "2026-12-29T00:00:00Z", editedAt: null, deletedAt: null, replyTo: null, attachments: [], records: [] } });
  mocks.listGroups.mockResolvedValue({ ok: true, data: { academicYear: null, levels: [], tracks: [], groups: [], canManage: false } });

  const readOnly = await connectClient((await (await exchange(await issueCode())).json()).access_token);
  try {
    const tools = (await readOnly.listTools()).tools.map(tool => tool.name);
    expect(tools).toEqual(expect.arrayContaining(["get_parent_report", "list_concerns", "get_concern", "list_groups", "get_group"]));
    for (const name of ["get_parent_report_link", "prepare_replace_parent_report_link", "send_concern_message", "create_group"]) expect(tools).not.toContain(name);
    expect((await readOnly.callTool({ name: "list_groups", arguments: {} })).structuredContent).toMatchObject({ groups: [] });
  } finally { await readOnly.close(); }

  const client = await connectClient((await (await exchange(await issueCode({ scope: [scope, draftScope].join(" "), allow_draft_edits: "yes" }))).json()).access_token);
  try {
    const prepared = await client.callTool({ name: "prepare_replace_parent_report_link", arguments: { studentRecordId: recordId } });
    const { confirmationId, preview } = prepared.structuredContent as { confirmationId: string; preview: Record<string, unknown> };
    expect(preview).toMatchObject({ action: "Replace parent report link", student: "Mona", currentLinkCreatedAt: "2026-12-01T00:00:00Z" });
    expect(JSON.stringify(preview)).not.toContain("OLDLINK");
    expect(mocks.changeReportLink).not.toHaveBeenCalled();
    expect((await client.callTool({ name: "confirm_action", arguments: { confirmationId } })).structuredContent)
      .toMatchObject({ confirmed: "report.replace_link", link: { url: "https://edra.example/report/NEWLINK12345" } });
    expect(mocks.changeReportLink.mock.calls[0][1]).toEqual({ academyId: academy.id, recordId, action: "replace" });

    const sent = await client.callTool({ name: "send_concern_message", arguments: { concernId, body: "On it." } });
    expect(sent.structuredContent).toMatchObject({ message: { seq: 4, body: "On it." } });
    expect(mocks.sendConcern.mock.calls[0][0]).toMatchObject({ academyId: academy.id, concernId, body: "On it.", replyToId: null, mentions: [] });
  } finally { await client.close(); }
});

it("checks PKCE, spends a code once under a race, and stores neither raw credential nor Supabase bearer", async () => {
  const code = await issueCode();
  expect((await exchange(code, { code_verifier: "X".repeat(43) })).status).toBe(400);
  expect((await exchange(code, { resource: origin })).status).toBe(400);
  const results = await Promise.all([exchange(code), exchange(code)]);
  expect(results.map(result => result.status).sort()).toEqual([200, 400]);
  const { access_token: token } = await results.find(result => result.ok)!.json();
  expect(token).not.toBe(code);
  const stored = JSON.stringify([...(mocks.namespace.EDRA_MCP_GRANTS as ReturnType<typeof namespace>).grants]);
  expect(stored).not.toContain("test-supabase-session");
  expect(stored).not.toContain(token.split(".")[1]);
});

it("round-trips the SDK through Edra OAuth across the member's academies and guards a versioned write, unknown academies, and revocation", async () => {
  mocks.academies.mockResolvedValue([academy, otherAcademy]);
  const draft = { title: "Roots", description: "", items: [], accessDays: 11 };
  const row = { id: lessonId, version: 3, state: "draft", draft };
  const otherRow = { ...row, id: otherId };
  const rpc = vi.fn(async (name: string) => name === "consume_api_quota" ? { data: { allowed: true }, error: null } : { data: 4, error: null });
  const page = Array.from({ length: 21 }, (_, index) => ({ id: String(index), title: "Roots" }));
  const listQuery = {
    eq: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(),
    gt: vi.fn().mockReturnThis(), ilike: vi.fn().mockResolvedValue({ data: page, error: null }),
  };
  const db = { rpc, from: () => ({ select: (columns: string) => {
    if (columns.includes("title:draft")) return listQuery;
    const filters = new Map<string, unknown>();
    const query = { eq(key: string, value: unknown) { filters.set(key, value); return query; }, maybeSingle: async () => ({
      data: filters.get("academy_id") === academy.id && filters.get("id") === lessonId ? row
        : filters.get("academy_id") === otherAcademy.id && filters.get("id") === otherId ? otherRow : null, error: null,
    }) };
    return query;
  } }) };
  mocks.bearer.mockImplementation(async (token: string) => token === "test-supabase-session" ? { userId: "staff", db } as unknown as Authority : null);
  const { access_token: token } = await (await exchange(await issueCode({ scope: [scope, draftScope].join(" "), allow_draft_edits: "yes" }))).json();
  const transport = new StreamableHTTPClientTransport(new URL(resource), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
    fetch: (input, init) => handleMcp(new Request(input, init)),
  });
  const client = new Client({ name: "test", version: "1" });
  await client.connect(transport);
  try {
    const { access_token: readToken, scope: grantedScope } = await (await exchange(await issueCode({ scope: [scope, draftScope].join(" ") }))).json();
    expect(grantedScope).toBe(scope);
    const readonly = new Client({ name: "read-only", version: "1" });
    await readonly.connect(new StreamableHTTPClientTransport(new URL(resource), {
      requestInit: { headers: { Authorization: "Bearer " + readToken } },
      fetch: (input, init) => handleMcp(new Request(input, init)),
    }));
    try {
      expect((await readonly.listTools()).tools.map(tool => tool.name)).not.toContain("update_lesson_draft");
      expect((await readonly.callTool({ name: "update_lesson_draft", arguments: { id: lessonId, version: 3, title: "Denied" } })).isError).toBe(true);
    } finally { await readonly.close(); }
    expect((await client.listTools()).tools.map(tool => tool.name)).toContain("update_lesson_draft");
    expect((await client.callTool({ name: "list_academies", arguments: {} })).structuredContent).toEqual({ academies: [academy, otherAcademy] });
    expect((await client.callTool({ name: "get_staff_context", arguments: {} })).structuredContent).toMatchObject({
      data: { academies: [{ id: academy.id }, { id: otherAcademy.id }], capabilities: { crossAcademyAnalysis: true } },
      scope: { audience: "staff", academyIds: [academy.id, otherAcademy.id], mode: "all_active_staff_academies" },
    });
    expect((await client.callTool({ name: "list_lessons", arguments: { academyId: "11111111-1111-4111-8111-111111111111" } })).isError).toBe(true);
    expect((await client.callTool({ name: "list_lessons", arguments: { academyId: academy.id, cursor: lessonId, search: " Roots " } })).structuredContent).toMatchObject({
      lessons: page.slice(0, 20), nextCursor: page[19].id,
      scope: { audience: "staff", academyIds: [academy.id], mode: "single_academy" },
      provenance: [{ source: "content_lessons", academyId: academy.id, recordCount: 20 }],
    });
    expect(listQuery.eq).toHaveBeenCalledWith("academy_id", academy.id);
    expect(listQuery.gt).toHaveBeenCalledWith("id", lessonId);
    expect(listQuery.ilike).toHaveBeenCalledWith("draft->>title", "%Roots%");
    expect(listQuery.limit).toHaveBeenCalledWith(21);
    expect((await client.callTool({ name: "get_lesson", arguments: { academyId: academy.id, id: lessonId } })).structuredContent).toMatchObject({ title: "Roots", version: 3 });
    expect((await client.callTool({ name: "update_lesson_draft", arguments: { academyId: academy.id, id: otherId, version: 3, title: "Wrong academy" } })).isError).toBe(true);
    expect((await client.callTool({ name: "update_lesson_draft", arguments: { academyId: academy.id, id: lessonId, version: 2, title: "Stale" } })).isError).toBe(true);
    expect(rpc.mock.calls.filter(([name]) => name === "save_content_lesson")).toHaveLength(0);
    expect((await client.callTool({ name: "update_lesson_draft", arguments: { academyId: academy.id, id: lessonId, version: 3, title: "Square roots" } })).structuredContent).toEqual({ id: lessonId, version: 4, title: "Square roots" });
    expect(rpc).toHaveBeenCalledWith("save_content_lesson", { p_academy_id: academy.id, p_lesson_id: lessonId, p_version: 3, p_document: { ...draft, title: "Square roots" } });
    const grants = (mocks.namespace.EDRA_MCP_GRANTS as ReturnType<typeof namespace>).grants;
    const readId = readToken.split(".")[0];
    const readGrant = grants.get(readId)!;
    grants.set(readId, { ...readGrant, scope: [scope, draftScope].join(" ") });
    const alteredGrant = await handleMcp(new Request(resource, { method: "POST", headers: { Authorization: "Bearer " + readToken } }));
    expect(alteredGrant.status).toBe(401);
    mocks.academies.mockResolvedValueOnce([]);
    const authenticated = () => handleMcp(new Request(resource, { method: "POST", headers: { Authorization: `Bearer ${token}` } }));
    expect((await authenticated()).status).toBe(401);
    rpc.mockResolvedValueOnce({ data: { allowed: false }, error: null });
    expect((await authenticated()).status).toBe(429);
    expect((await post("/revoke", { client_id: clientId, token })).ok).toBe(true);
    expect((await authenticated()).status).toBe(401);
  } finally { await client.close(); }
});
