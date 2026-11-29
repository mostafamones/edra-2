import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Authority } from "@/lib/supabase/authority";
import { McpGrantStore } from "./grants";
import type { ConnectionGrant } from "./account-store";
import { attendanceScope, draftScope, publicationScope, scope, scopes, studentsScope, teachingScope } from "./scopes";
import { connectionSettings, decideApproval, revokeConnection } from "./settings.server";
import { handleMcp } from "./handler.server";
import { config } from "./oauth.server";
import "./tools.server";

const { mocks, history, origin, clientId, redirectUri } = vi.hoisted(() => ({
  mocks: { academies: vi.fn(), bearer: vi.fn(), cookie: vi.fn(), request: vi.fn(), session: vi.fn(), academyForSession: vi.fn(), getAttendance: vi.fn(), publishAttendance: vi.fn(), bulkAttendance: vi.fn(), namespace: { EDRA_MCP_GRANTS: undefined as unknown } },
  history: vi.fn(),
  origin: "https://app.edra.example",
  clientId: "https://chatgpt.com/oauth/client.json",
  redirectUri: "https://chatgpt.com/connector_platform_oauth_redirect",
}));
vi.mock(import("@/modules/sessions/server"), async original => ({ ...await original(), getSession: mocks.session, listSessionHistory: history }));
vi.mock(import("@/modules/sessions/v1"), async original => ({ ...await original(), withSessionAcademy: mocks.academyForSession }));
vi.mock(import("@/modules/attendance/data"), async original => ({ ...await original(), getAttendance: mocks.getAttendance }));
vi.mock(import("@/modules/attendance/v1"), async original => ({ ...await original(), publishResponse: mocks.publishAttendance, bulkResponse: mocks.bulkAttendance }));
vi.mock("cloudflare:workers", () => ({ env: mocks.namespace }));
vi.mock(import("@/lib/server/request"), async original => ({ ...await original(), getRequest: mocks.request }));
vi.mock(import("@/lib/routing"), async original => ({ ...await original(), platformOrigin: () => process.env.MCP_TEST_STAFF_ORIGIN ?? origin }));
vi.mock(import("@/modules/academies/server"), async original => ({ ...await original(), listStaffAcademies: mocks.academies }));
vi.mock("@/lib/supabase/authority", () => ({ bearerAuthority: mocks.bearer, cookieAuthority: mocks.cookie }));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => ({ auth: { getSession: () => ({ data: { session: {
  access_token: "test-supabase-session", expires_at: (Date.now() + 180000) / 1000,
} } }) } }) }));

const resource = origin + "/api/mcp";
const academy = { id: "d0d840bc-a742-4fe9-8ca8-991ea5794e13", name: "Algebra Academy", slug: "algebra", role: "instructor" };
const otherAcademy = { ...academy, id: "31dca226-1ef9-444e-b25d-46ba839b776c" };
const unitId = "05bdfe0a-9084-48a5-8027-ffca7b4d5059";
const otherId = "f63b1f5c-58f1-4edb-91ba-cb5cf2a1a0e4";

function namespace() {
  const entries = new Map<string, McpGrantStore>();
  const grants = new Map<string, unknown>();
  return { grants, idFromName: (name: string) => name, get(name: string) {
    if (!entries.has(name)) {
      let queue = Promise.resolve<unknown>(null);
      const store = {
        get: async <T,>(key: string) => structuredClone(grants.get(name + key)) as T | undefined,
        put: async <T,>(key: string, grant: T) => { grants.set(name + key, structuredClone(grant)); },
        delete: async (key: string) => grants.delete(name + key), setAlarm: async () => {},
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
function post(path: string, data: Record<string, string> | URLSearchParams, originHeader?: string) {
  return handleMcp(new Request(resource + path, { method: "POST", body: new URLSearchParams(data), headers: originHeader ? { Origin: originHeader } : {} }));
}
async function consent(override: Record<string, string> = {}, source = origin, grants: string[] = []) {
  const params = new URLSearchParams({
    client_id: clientId, redirect_uri: redirectUri, resource, scope, response_type: "code", code_challenge_method: "S256",
    code_challenge: await challenge(), state: "oauth-state", academy_id: academy.id, decision: "allow", ...override,
  });
  for (const permission of grants) params.append("permissions", permission);
  return post("/authorize", params, source);
}
async function issueCode(permissions: Record<string, string> = {}, grants: string[] = []) {
  const response = await consent(permissions, origin, grants);
  expect(response.status).toBe(303);
  const url = new URL(response.headers.get("location")!);
  expect(url.searchParams.get("state")).toBe("oauth-state");
  return url.searchParams.get("code")!;
}
function exchange(code: string, override: Record<string, string> = {}) {
  return post("/token", { client_id: clientId, redirect_uri: redirectUri, resource, code, code_verifier: verifier, grant_type: "authorization_code", ...override });
}

beforeEach(() => {
  vi.stubEnv("EDRA_MCP_CLIENTS", "");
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
  expect(await metadata.json()).toMatchObject({ resource, authorization_servers: [origin], scopes_supported: scopes });
  expect((await consent({}, "https://foreign.example")).status).toBe(403);
  expect((await consent({ scope: draftScope })).status).toBe(400);
  expect((await consent({ resource: "https://foreign.example/mcp" })).status).toBe(400);
  expect((await consent({ redirect_uri: "https://foreign.example" })).status).toBe(400);
  const denied = await consent({ academy_id: otherAcademy.id });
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

it("allows the exact loopback inspector client only in opted-in development", () => {
  const staff = "http://app.lvh.me:3001";
  const callback = "http://127.0.0.1:6274/oauth/callback";
  vi.stubEnv("MCP_TEST_STAFF_ORIGIN", staff);
  vi.stubEnv("EDRA_MCP_CLIENT_ID", "edra-local-inspector");
  vi.stubEnv("EDRA_MCP_REDIRECT_URI", callback);
  vi.stubEnv("EDRA_MCP_LOCAL_TEST", "");
  expect(config()).toBeNull();

  vi.stubEnv("EDRA_MCP_LOCAL_TEST", "true");
  expect(config()?.clients.get("edra-local-inspector")?.redirectUri).toBe(callback);
  vi.stubEnv("EDRA_MCP_REDIRECT_URI", callback + "/other");
  expect(config()).toBeNull();
  vi.stubEnv("EDRA_MCP_REDIRECT_URI", callback);
  vi.stubEnv("MCP_TEST_STAFF_ORIGIN", origin);
  expect(config()).toBeNull();
  vi.stubEnv("MCP_TEST_STAFF_ORIGIN", staff);
  vi.stubEnv("DEV", false);
  expect(config()).toBeNull();
});

it("registers ChatGPT and a preregistered client together and rejects cross-client exchange", async () => {
  const inspector = { id: "inspector-test", redirect_uri: "https://client.example/oauth" };
  vi.stubEnv("EDRA_MCP_CLIENTS", JSON.stringify([{ id: clientId, redirect_uri: redirectUri }, inspector]));
  const code = await issueCode({ client_id: inspector.id, redirect_uri: inspector.redirect_uri });
  expect((await exchange(code)).status).toBe(400);
  expect((await exchange(code, { client_id: inspector.id, redirect_uri: inspector.redirect_uri })).status).toBe(200);
  expect((await exchange(await issueCode())).status).toBe(200);
});

it("fails closed when the pinned ChatGPT client metadata redirects", async () => {
  vi.mocked(fetch).mockResolvedValueOnce(new Response(null, {
    status: 302, headers: { Location: "https://foreign.example/oauth/client.json" },
  }));
  expect((await consent()).status).toBe(403);
  expect(fetch).toHaveBeenCalledExactlyOnceWith(clientId, expect.objectContaining({ redirect: "manual" }));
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
  expect(stored).not.toContain(token.split(".")[2]);
});

it("round-trips the SDK through Edra OAuth and guards a versioned write, other academies, and revocation", async () => {
  mocks.academies.mockResolvedValue([academy, otherAcademy]);
  const draft = { title: "Roots", description: "", items: [], accessDays: 11 };
  const row = { id: unitId, version: 3, state: "draft", draft };
  const otherRow = { ...row, id: otherId };
  const rpc = vi.fn(async (name: string, args?: { p_bucket?: string }) => {
    if (name !== "consume_api_quota") return { data: 4, error: null };
    if (args?.p_bucket !== "api:read" && args?.p_bucket !== "api:write") {
      return { data: null, error: { code: "P0001" } };
    }
    return { data: { allowed: true }, error: null };
  });
  const page = Array.from({ length: 21 }, (_, index) => ({ id: String(index), title: "Roots" }));
  const listQuery = {
    eq: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(),
    gt: vi.fn().mockReturnThis(), ilike: vi.fn().mockResolvedValue({ data: page, error: null }),
  };
  const db = { rpc, from: () => ({ select: (columns: string) => {
    if (columns.includes("title:draft")) return listQuery;
    const filters = new Map<string, unknown>();
    const query = { eq(key: string, value: unknown) { filters.set(key, value); return query; }, maybeSingle: async () => ({
      data: filters.get("academy_id") === academy.id && filters.get("id") === unitId ? row
        : filters.get("academy_id") === otherAcademy.id && filters.get("id") === otherId ? otherRow : null, error: null,
    }) };
    return query;
  } }) };
  mocks.bearer.mockImplementation(async (token: string) => token === "test-supabase-session" ? { userId: "staff", db } as unknown as Authority : null);
  const { access_token: token } = await (await exchange(await issueCode({ scope: [scope, draftScope].join(" "), permissions: draftScope }))).json();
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
      const names = (await readonly.listTools()).tools.map(tool => tool.name);
      expect(names).not.toContain("update_lesson_draft");
      expect(names).not.toContain("get_attendance_summary");
      expect((await readonly.callTool({ name: "update_lesson_draft", arguments: { id: unitId, version: 3, title: "Denied" } })).isError).toBe(true);
    } finally { await readonly.close(); }
    expect((await client.listTools()).tools.map(tool => tool.name)).toContain("update_lesson_draft");
    expect(rpc).toHaveBeenCalledWith("consume_api_quota", { p_bucket: "api:write", p_limit: 120, p_window_seconds: 60 });
    expect((await client.callTool({ name: "list_lessons", arguments: { cursor: unitId, search: " Roots " } })).structuredContent).toEqual({
      lessons: page.slice(0, 20), nextCursor: page[19].id,
    });
    expect(listQuery.eq).toHaveBeenCalledWith("academy_id", academy.id);
    expect(listQuery.gt).toHaveBeenCalledWith("id", unitId);
    expect(listQuery.ilike).toHaveBeenCalledWith("draft->>title", "%Roots%");
    expect(listQuery.limit).toHaveBeenCalledWith(21);
    expect((await client.callTool({ name: "get_lesson", arguments: { id: unitId } })).structuredContent).toMatchObject({ title: "Roots", version: 3 });
    expect((await client.callTool({ name: "update_lesson_draft", arguments: { id: otherId, version: 3, title: "Wrong academy" } })).isError).toBe(true);
    expect((await client.callTool({ name: "update_lesson_draft", arguments: { id: unitId, version: 2, title: "Stale" } })).isError).toBe(true);
    expect(rpc.mock.calls.filter(([name]) => name === "save_content_unit")).toHaveLength(0);
    expect((await client.callTool({ name: "update_lesson_draft", arguments: { id: unitId, version: 3, title: "Square roots" } })).structuredContent).toEqual({ id: unitId, version: 4, title: "Square roots" });
    expect(rpc).toHaveBeenCalledWith("save_content_unit", { p_academy_id: academy.id, p_unit_id: unitId, p_version: 3, p_document: { ...draft, title: "Square roots" } });
    const grants = (mocks.namespace.EDRA_MCP_GRANTS as ReturnType<typeof namespace>).grants;
    const [owner, readId] = readToken.split(".");
    const readGrant = (grants.get("mcp:" + owner + "account") as { grants: ConnectionGrant[] }).grants.find(item => item.id === readId)!;
    readGrant.scope = [scope, draftScope].join(" ");
    const alteredGrant = await handleMcp(new Request(resource, { method: "POST", headers: { Authorization: "Bearer " + readToken } }));
    expect(alteredGrant.status).toBe(401);
    mocks.academies.mockResolvedValueOnce([otherAcademy]);
    const authenticated = () => handleMcp(new Request(resource, { method: "POST", headers: { Authorization: `Bearer ${token}` } }));
    expect((await authenticated()).status).toBe(401);
    rpc.mockResolvedValueOnce({ data: { allowed: false }, error: null });
    expect((await authenticated()).status).toBe(429);
    const [, connectionId] = token.split(".");
    mocks.request.mockReturnValue(new Request(origin + "/account", { method: "POST", headers: { Origin: origin } }));
    mocks.cookie.mockResolvedValue({ userId: "other-staff", db });
    expect(await connectionSettings()).toMatchObject({ enabled: true, connections: [], activity: [] });
    expect(rpc).toHaveBeenCalledWith("consume_api_quota", { p_bucket: "api:read", p_limit: 300, p_window_seconds: 60 });
    await revokeConnection(connectionId);
    expect((await client.listTools()).tools.length).toBeGreaterThan(0);
    mocks.cookie.mockResolvedValue({ userId: "staff", db });
    const account = await connectionSettings();
    expect(account).toMatchObject({ connections: expect.arrayContaining([expect.objectContaining({ id: connectionId, scope: scope + " " + draftScope })]),
      activity: expect.arrayContaining([expect.objectContaining({ action: "update_lesson_draft", result: "succeeded" })]) });
    expect(JSON.stringify(account)).not.toContain("Square roots");
    await revokeConnection(connectionId);
    expect((await authenticated()).status).toBe(401);
    expect((await post("/revoke", { client_id: clientId, token: readToken })).ok).toBe(true);
    expect(await connectionSettings()).toMatchObject({ enabled: true, connections: [],
      activity: expect.arrayContaining([expect.objectContaining({ action: "revoked", connectionId })]) });
  } finally { await client.close(); }
}, 20000);

it("requires a same-origin signed-in approval for publication and claims it once", async () => {
  const db = { rpc: vi.fn(async () => ({ data: { allowed: true }, error: null })) };
  const ownAuthority = { userId: "staff", db };
  mocks.bearer.mockResolvedValue(ownAuthority);
  mocks.cookie.mockResolvedValue(ownAuthority);
  mocks.session.mockResolvedValue({ ok: true, data: { scheduleTitle: "Algebra" } });
  mocks.academyForSession.mockImplementation(async (_context, _id, invoke) => invoke(academy.id));
  mocks.publishAttendance.mockResolvedValue(Response.json({ outcome: "published" }));
  const permissions = [teachingScope, publicationScope];
  const { access_token: token } = await (await exchange(await issueCode({ scope: [scope, ...permissions].join(" ") }, permissions))).json();
  const client = new Client({ name: "approval-test", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(new URL(resource), {
    requestInit: { headers: { Authorization: "Bearer " + token } }, fetch: (input, init) => handleMcp(new Request(input, init)),
  }));
  try {
    const args = { session_id: unitId, expected_revision: 4, idempotency_key: otherId };
    const queue = async (arguments_: typeof args) => client.callTool({ name: "request_attendance_publication", arguments: arguments_ });
    const first = await queue(args);
    expect(first.structuredContent).toMatchObject({ status: "approval_required" });
    const approvalId = (first.structuredContent as { approval_id: string }).approval_id;
    expect((await queue(args)).structuredContent).toMatchObject({ approval_id: approvalId });
    expect((await queue({ ...args, expected_revision: 8 })).structuredContent).toMatchObject({ error: { code: "IDEMPOTENCY_CONFLICT" } });
    expect(mocks.publishAttendance).not.toHaveBeenCalled();
    mocks.request.mockReturnValue(new Request(origin + "/account", { method: "POST", headers: { Origin: "https://foreign.example" } }));
    await expect(decideApproval(approvalId, true)).rejects.toThrow("Invalid request origin");
    mocks.request.mockReturnValue(new Request(origin + "/account", { method: "POST", headers: { Origin: origin } }));
    mocks.cookie.mockResolvedValue({ userId: "other-staff", db });
    expect(await decideApproval(approvalId, true)).toMatchObject({ ok: false });
    mocks.cookie.mockResolvedValue(ownAuthority);
    const results = await Promise.all([decideApproval(approvalId, true), decideApproval(approvalId, true)]);
    expect(results.filter(result => result.ok)).toHaveLength(1);
    expect(mocks.publishAttendance).toHaveBeenCalledTimes(1);
    const [context, request, academyId, sessionId] = mocks.publishAttendance.mock.calls[0];
    expect(context.authority).toBe(ownAuthority);
    expect([academyId, sessionId]).toEqual([academy.id, unitId]);
    expect(request.headers.get("idempotency-key")).toBe(otherId);
    expect(await request.json()).toEqual({ expected_revision: 4 });
    expect(await connectionSettings()).toMatchObject({ approvals: [], activity: expect.arrayContaining([
      expect.objectContaining({ action: "approve_publish_attendance", result: "succeeded" }),
    ]) });
  } finally { await client.close(); }
}, 20000);

it("returns only aggregate attendance totals and limits bulk changes to the connected academy", async () => {
  const db = { rpc: vi.fn(async () => ({ data: { allowed: true }, error: null })) };
  const authority = { userId: "staff", db };
  mocks.bearer.mockResolvedValue(authority);
  mocks.academies.mockResolvedValue([academy, otherAcademy]);
  mocks.academyForSession.mockImplementation(async (_context, sessionId, invoke) => invoke(sessionId === otherId ? otherAcademy.id : academy.id));
  const counts = { unknown: 1, present: 9, late: 2, absent: 1, excused: 0, total: 13 };
  mocks.getAttendance.mockResolvedValue({ ok: true, data: {
    session: { id: unitId, scheduleTitle: "Algebra", archivedAt: null },
    publication: "pending_corrections", counts, entries: [{ fullName: "Private roster name" }],
  } });
  mocks.bulkAttendance.mockResolvedValue(Response.json({ changed: 1 }));
  const scopes = [scope, teachingScope, attendanceScope];
  const { access_token: token } = await (await exchange(await issueCode({ scope: scopes.join(" ") }, scopes))).json();
  const client = new Client({ name: "attendance-test", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(new URL(resource), {
    requestInit: { headers: { Authorization: "Bearer " + token } }, fetch: (input, init) => handleMcp(new Request(input, init)),
  }));
  try {
    const summary = (session_id: string) => client.callTool({ name: "get_attendance_summary", arguments: { session_id } });
    expect((await summary(otherId)).structuredContent).toMatchObject({ error: { code: "NOT_FOUND" } });
    expect(mocks.getAttendance).not.toHaveBeenCalled();
    expect((await summary(unitId)).structuredContent).toEqual({
      session_id: unitId, title: "Algebra", archived_at: null, publication: "pending_corrections", counts,
    });
    expect(mocks.getAttendance).toHaveBeenCalledExactlyOnceWith(academy.id, unitId, authority);
    const changes = [{ annual_student_record_id: unitId, status: "present", expected_version: 4 }];
    const args = { idempotency_key: otherId, changes };
    expect((await client.callTool({ name: "record_attendance", arguments: { ...args, session_id: otherId } })).structuredContent)
      .toMatchObject({ error: { code: "NOT_FOUND" } });
    expect(mocks.bulkAttendance).not.toHaveBeenCalled();
    expect((await client.callTool({ name: "record_attendance", arguments: { ...args, session_id: unitId } })).structuredContent).toEqual({ changed: 1 });
    const [context, request, academyId, sessionId] = mocks.bulkAttendance.mock.calls[0];
    expect(context.authority).toBe(authority);
    expect([academyId, sessionId]).toEqual([academy.id, unitId]);
    expect(request.headers.get("idempotency-key")).toBe(otherId);
    expect(await request.json()).toEqual({ changes });
  } finally { await client.close(); }
}, 20000);

it("reports published attendance and requires student-read permission for individual follow-up", async () => {
  const active = { id: unitId, academicYearId: academy.id, scheduleId: unitId, groupId: null,
    scheduleTitle: "Algebra", startedAt: "2026-11-01T22:10:00Z", mandatory: true, rosterCount: 4 };
  const second = { ...active, id: otherId, rosterCount: 1, startedAt: "2026-11-03T11:00:00Z" };
  const optional = { ...active, id: otherAcademy.id, mandatory: false };
  history.mockResolvedValue({ ok: true, data: { sessions: [second, active, optional], nextCursor: "next-page" } });
  const entries = [
    { session_id: unitId, annual_student_record_id: academy.id, status: "absent" },
    { session_id: otherId, annual_student_record_id: academy.id, status: "absent" },
    { session_id: unitId, annual_student_record_id: otherId, status: "late" },
    { session_id: unitId, annual_student_record_id: unitId, status: "excused" },
  ];
  const select = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(), range: vi.fn().mockReturnThis(),
    overrideTypes: vi.fn().mockResolvedValue({ data: entries, error: null }),
  };
  const db = { rpc: vi.fn(async () => ({ data: { allowed: true }, error: null })), from: vi.fn<(table: string) => object>().mockReturnValue(select) };
  mocks.bearer.mockResolvedValue({ userId: "staff", db });
  const clientFor = async (...permissions: string[]) => {
    const { access_token: token } = await (await exchange(await issueCode({ scope: [scope, ...permissions].join(" ") }, permissions))).json();
    const client = new Client({ name: "attendance-report-test", version: "1" });
    await client.connect(new StreamableHTTPClientTransport(new URL(resource), {
      requestInit: { headers: { Authorization: "Bearer " + token } }, fetch: (input, init) => handleMcp(new Request(input, init)),
    }));
    return client;
  };
  const reportOnly = await clientFor(teachingScope);
  try {
    const tools = (await reportOnly.listTools()).tools.map(tool => tool.name);
    expect(tools).toContain("analyze_attendance");
    expect(tools).not.toContain("list_attendance_follow_up");
    expect(tools).not.toContain("get_student_attendance");
    const result = await reportOnly.callTool({ name: "analyze_attendance", arguments: { include_sessions: true } });
    expect(result.structuredContent).toMatchObject({
      source: "latest_published_attendance",
      overall: { absent: 2, late: 1, excused: 1, rate_denominator: 3, attendance_rate_percent: 33.33 },
      coverage: { completed_sessions_read: 3, included_sessions: 2, roster_entries_without_published_value: 1, next_cursor: "next-page" },
      by_class: [{ label: "Algebra", sessions: 2 }],
      by_week: [{ week_start: "2026-11-02", sessions: 2 }],
    });
    expect(JSON.stringify(result.structuredContent)).not.toContain("annual_student_record_id");
    expect(history).toHaveBeenCalledWith(expect.objectContaining({ academyId: academy.id, archive: "active", limit: 50 }), expect.anything());
    expect(db.from).toHaveBeenCalledWith("counted_attendance");
    expect(select.eq).toHaveBeenCalledWith("academy_id", academy.id);
    expect(select.in).toHaveBeenCalledWith("session_id", [otherId, unitId]);
    expect(select.select).toHaveBeenCalledWith("session_id,status");
    expect((await reportOnly.callTool({ name: "analyze_attendance", arguments: { from: "2026-11-04", to: "2026-11-03" } })).isError).toBe(true);
  } finally { await reportOnly.close(); }

  const followUp = await clientFor(teachingScope, studentsScope);
  try {
    expect((await followUp.callTool({ name: "list_attendance_follow_up", arguments: {} })).structuredContent).toMatchObject({
      matched_students: 1, students: [{ student_record_id: academy.id, absent: 2 }],
    });
    const membership = {
      select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), is: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: { role: academy.role }, error: null }),
    };
    const records = {
      select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: { academic_year_id: academy.id }, error: null }),
    };
    const attendance = {
      select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
      range: vi.fn().mockResolvedValue({ error: null, data: [
        { session_id: unitId, session_started_at: active.startedAt, status: "late", mandatory: true },
        { session_id: otherId, session_started_at: second.startedAt, status: "present", mandatory: true },
        { session_id: otherAcademy.id, session_started_at: active.startedAt, status: "absent", mandatory: false },
      ] }),
    };
    // Supabase checks the connected membership, resolves the annual record in that academy,
    // then reads the same counted view and denominator as the student's page.
    const sources: Record<string, object> = { academy_memberships: membership, annual_student_records: records, counted_attendance: attendance };
    db.from.mockImplementation(table => sources[table] ?? select);
    const getAttendance = (id: string) => followUp.callTool({
      name: "get_student_attendance", arguments: { annual_student_record_id: id, recent_limit: 1 },
    });
    expect((await getAttendance(unitId)).structuredContent).toMatchObject({
      student_record_id: unitId, academic_year_id: academy.id, attendance_rate_percent: 100,
      displayed_attendance_percent: 100, present: 1, late: 1, absent: 0, rate_denominator: 2,
      published_mandatory_sessions: 2, recent_sessions: [{ session_id: unitId, status: "late", mandatory: true }],
    });
    expect(attendance.eq).toHaveBeenCalledWith("academy_id", academy.id);
    expect(attendance.eq).toHaveBeenCalledWith("academic_year_id", academy.id);
    expect(attendance.eq).toHaveBeenCalledWith("annual_student_record_id", unitId);
    expect(records.select).toHaveBeenCalledWith("academic_year_id");
    records.maybeSingle.mockResolvedValueOnce({ data: null, error: null });
    expect((await getAttendance(otherId)).structuredContent).toMatchObject({ error: { code: "NOT_FOUND" } });
    expect(attendance.range).toHaveBeenCalledTimes(1);
  } finally { await followUp.close(); }
}, 20000);
