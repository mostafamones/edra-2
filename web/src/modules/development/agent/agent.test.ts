import { createHash } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start/server-only", () => ({}));

const api = vi.hoisted(() => ({
  config: vi.fn(),
  origin: vi.fn((platform: string): string => platform === "student" ? "http://learn.edra.localhost:3000" : "http://app.edra.localhost:3000"),
  rpc: vi.fn(),
  cookieSession: vi.fn(),
  revokeSession: vi.fn(),
  cookie: vi.fn(),
  signIn: vi.fn(),
  setSession: vi.fn(),
}));
vi.mock("../config", () => ({ developmentConfig: api.config, CONTROL_COOKIE: "edra-dev-control" }));
vi.mock("@/lib/routing", () => ({
  platformOrigin: api.origin,
  staffAcademyHref: (slug: string) => `http://app.edra.localhost:3000/${slug}`,
  studentAcademyHref: (slug: string) => `http://learn.edra.localhost:3000/${slug}`,
}));
vi.mock("@/lib/supabase/authority", () => ({ bearerAuthority: vi.fn() }));
vi.mock("@/lib/server/request", () => ({ cookies: async () => ({ get: (name: string) => api.cookie(name) }) }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ auth: { signInWithPassword: api.signIn } }) }));
vi.mock("../service", () => ({
  rpc: api.rpc, cookieSession: api.cookieSession, revokeSession: api.revokeSession, registeredRuns: vi.fn(),
  sessionIdOf: (token: string) => JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString()).session_id,
}));

import { open, seal } from "../crypto";
import { agentCommandsPost, agentHealthGet } from "./http";
import { agentAuthorizePost, agentRevokePost, agentTokenPost, loadAgentConsent } from "./runners";
import { agentHandoffGet, destinationFor } from "./sessions";

const ORIGIN = "http://app.edra.localhost:3000";
const developer = "d0000000-0000-4000-8000-000000000001";
const runnerId = "a0000000-0000-4000-8000-000000000001";
const runId = "e0000000-0000-4000-8000-000000000001";
const sessionId = "b0000000-0000-4000-8000-000000000001";
const config = {
  url: "https://abcdefghijklmnopqrst.supabase.co", publishableKey: "pk", projectRef: "abcdefghijklmnopqrst", key: Buffer.alloc(32, 7),
  developerIds: new Set([developer]),
};
const secret = "s".repeat(43);
const token = `${runnerId}.${secret}`;
const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const jwt = (session: string) => `h.${Buffer.from(JSON.stringify({ session_id: session })).toString("base64url")}.s`;
const consent = {
  response_type: "code", redirect_uri: "http://127.0.0.1:51235/callback", state: "s".repeat(24), code_challenge: "c".repeat(43),
  code_challenge_method: "S256", label: "Claude local verifier",
};
const run = { id: runId, academy_id: "x", academy_slug: "code", academy_name: "Code", recipe_version: "edra-dev-v8", ready_at: "t", refreshed_at: null, staff: 5, students: 300 };
const targets = {
  staff: [
    { logical_id: "account:staff:owner", role: "owner", display_name: "Owner" },
    { logical_id: "account:staff:instructor-1", role: "instructor", display_name: "Instructor One" },
  ],
  students: [{ logical_id: "account:student:s1", display_name: "Student One", annual_student_record_id: "c0000000-0000-4000-8000-000000000001", participation_type: "in_person" }],
};
const command = (body: unknown, headers: Record<string, string> = { Authorization: `Bearer ${token}` }, origin = ORIGIN) =>
  new Request(`${origin}/api/development/agent/commands`, { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json", ...headers } });
const handoffUrl = (params: Record<string, string>) => new Request(`${ORIGIN}/api/development/agent/handoff?${new URLSearchParams(params)}`);
const runnerState = { id: runnerId, developer_id: developer, label: "Claude", created_at: "c", expires_at: "e" };

/** Registry responses by function name, with call recording. */
function registry(overrides: Record<string, unknown> = {}) {
  const responses: Record<string, unknown> = { dev_agent_runner_state: runnerState, dev_agent_runs: [run], dev_run_targets: targets, ...overrides };
  api.rpc.mockImplementation(async (_config: unknown, name: string) => {
    const value = responses[name];
    if (value instanceof Error) throw value;
    return typeof value === "function" ? (value as () => unknown)() : value;
  });
}
const calls = (name: string) => api.rpc.mock.calls.filter(([, fn]) => fn === name).map(([, , args]) => args);

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  api.config.mockReturnValue(config);
  api.origin.mockImplementation((platform: string) => platform === "student" ? "http://learn.edra.localhost:3000" : ORIGIN);
  api.cookie.mockReturnValue(undefined);
  api.revokeSession.mockResolvedValue(undefined);
});

describe("local-only availability", () => {
  it("answers only on the local staff origin with Developer mode configured", async () => {
    expect((await agentHealthGet(new Request(`${ORIGIN}/api/development/agent/health`))).status).toBe(200);
    for (const origin of ["http://tunnel.example:3000", "https://app.edra.example"]) {
      expect((await agentCommandsPost(command({ command: "status" }, undefined, origin))).status).toBe(404);
      expect(agentHealthGet(new Request(`${origin}/api/development/agent/health`)).status).toBe(404);
    }
    api.origin.mockReturnValue("https://app.edra.example");
    expect((await agentHandoffGet(new Request("https://app.edra.example/api/development/agent/handoff"))).status).toBe(404);
    api.origin.mockImplementation(() => ORIGIN);
    api.config.mockReturnValue(null);
    expect((await agentTokenPost(new Request(`${ORIGIN}/api/development/agent/token`, { method: "POST" }))).status).toBe(404);
    expect(api.rpc).not.toHaveBeenCalled();
  });
});

describe("runner authorization", () => {
  it("shows consent only to an allowlisted developer and validates the label", async () => {
    api.cookieSession.mockResolvedValueOnce({ claims: null });
    expect((await loadAgentConsent(new URLSearchParams(consent).toString())).status).toBe("sign-in");
    api.cookieSession.mockResolvedValueOnce({ claims: { sub: "00000000-0000-4000-8000-000000000009", session_id: "x" } });
    expect((await loadAgentConsent(new URLSearchParams(consent).toString())).status).toBe("forbidden");
    api.cookieSession.mockResolvedValueOnce({ claims: { sub: developer, session_id: "x" } });
    expect(await loadAgentConsent(new URLSearchParams(consent).toString())).toMatchObject({ status: "ready", label: "Claude local verifier" });
    expect((await loadAgentConsent(new URLSearchParams({ ...consent, label: "<script>" }).toString())).status).toBe("invalid");
  });

  it("issues a code to the loopback callback only for the developer's same-origin consent", async () => {
    const form = (fields: Record<string, string>, origin = ORIGIN) => new Request(`${ORIGIN}/api/development/agent/authorize`, {
      method: "POST", body: new URLSearchParams(fields).toString(), headers: { Origin: origin, "Content-Type": "application/x-www-form-urlencoded" },
    });
    expect((await agentAuthorizePost(form({ ...consent, decision: "allow" }, "http://evil.example"))).status).toBe(403);
    api.cookieSession.mockResolvedValueOnce({ claims: { sub: "00000000-0000-4000-8000-000000000009", session_id: "x" } });
    expect((await agentAuthorizePost(form({ ...consent, decision: "allow" }))).headers.get("location")).toContain("error=access_denied");
    api.cookieSession.mockResolvedValueOnce({ claims: { sub: developer, session_id: sessionId } });
    registry({ dev_agent_runner_open: "opened" });
    const location = new URL((await agentAuthorizePost(form({ ...consent, decision: "allow" }))).headers.get("location")!);
    expect(location.origin + location.pathname).toBe("http://127.0.0.1:51235/callback");
    expect(location.searchParams.get("code")).toMatch(/^[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}$/);
    expect(calls("dev_agent_runner_open")[0]).toMatchObject({ p_developer_id: developer, p_project_ref: config.projectRef, p_session_id: sessionId, p_label: "Claude local verifier" });
  });

  it("exchanges a code once for an opaque token and stores only hashes", async () => {
    const request = (body: unknown, headers: Record<string, string> = {}) => new Request(`${ORIGIN}/api/development/agent/token`, {
      method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json", ...headers },
    });
    const body = { code: `${runnerId}.${secret}`, code_verifier: "v".repeat(43), redirect_uri: "http://127.0.0.1:51235/callback" };
    expect((await agentTokenPost(request(body, { Origin: ORIGIN }))).status).toBe(400);
    registry({ dev_agent_runner_exchange: null });
    expect((await agentTokenPost(request(body))).status).toBe(400);
    registry({ dev_agent_runner_exchange: { expires_at: "2027-01-11T00:00:00Z" } });
    const reply = await (await agentTokenPost(request(body))).json();
    expect(reply.access_token).toMatch(new RegExp(`^${runnerId}\\.`));
    const args = calls("dev_agent_runner_exchange").at(-1)!;
    expect(args.p_code_hash).toBe(sha(secret));
    expect(args.p_token_hash).toBe(sha(reply.access_token.split(".")[1]));
  });

  it("revokes the runner, ends its sessions and signs them out", async () => {
    const pair = { access_token: jwt("s1"), refresh_token: "r" };
    const receipt = seal(config.key, JSON.stringify(pair), { purpose: "agent-session", projectRef: config.projectRef, runId, subject: sessionId });
    registry({ dev_agent_runner_revoke: [{ id: sessionId, run_id: runId, receipt }], dev_agent_session_revoked: null });
    const response = await agentRevokePost(new Request(`${ORIGIN}/api/development/agent/revoke`, { method: "POST", headers: { Authorization: `Bearer ${token}` } }));
    expect(await response.json()).toMatchObject({ ok: true, data: { sessionsEnded: 1, providerSignOutPending: 0 } });
    expect(api.revokeSession).toHaveBeenCalledWith(config, pair);
    expect(calls("dev_agent_session_revoked")).toEqual([{ p_id: sessionId }]);
    expect((await agentRevokePost(new Request(`${ORIGIN}/api/development/agent/revoke`, { method: "POST" }))).status).toBe(401);
  });
});

describe("runner commands", () => {
  it("refuses missing, unknown or de-allowlisted runners on every command", async () => {
    registry();
    expect((await agentCommandsPost(command({ command: "status" }, {}))).status).toBe(401);
    registry({ dev_agent_runner_state: null });
    expect((await agentCommandsPost(command({ command: "status" }))).status).toBe(401);
    registry({ dev_agent_runner_state: { ...runnerState, developer_id: "00000000-0000-4000-8000-000000000009" } });
    expect((await agentCommandsPost(command({ command: "academies" }))).status).toBe(401);
    registry();
    expect((await agentCommandsPost(command({ command: "sql", input: {} }))).status).toBe(400);
    expect((await agentCommandsPost(command({ command: "status" }, { Authorization: `Bearer ${token}`, Origin: ORIGIN }))).status).toBe(400);
  });

  it("lists academies and personas of the developer's ready runs only", async () => {
    registry();
    expect((await (await agentCommandsPost(command({ command: "academies" }))).json()).data[0]).toMatchObject({ runId, slug: "code", recipe: "edra-dev-v8" });
    const personas = (await (await agentCommandsPost(command({ command: "personas", input: { academy: "code" } }))).json()).data;
    expect(personas.staff.map((entry: { role: string }) => entry.role)).toEqual(["owner", "instructor"]);
    expect(personas.students[0]).toEqual({ logicalId: "account:student:s1", displayName: "Student One", recordId: targets.students[0].annual_student_record_id, participationType: "in_person" });
    expect((await agentCommandsPost(command({ command: "personas", input: { academy: "someone-else" } }))).status).toBe(404);
  });

  const credential = seal(config.key, "pw", { purpose: "account-password", projectRef: config.projectRef, runId, subject: "u1" });
  const openInput = { academy: "code", persona: "account:staff:instructor-1", requestId: "f0000000-0000-4000-8000-000000000001", path: "/code/students?level=x" };

  it("refuses foreign personas, other origins and unknown academies before signing in", async () => {
    registry();
    for (const [input, status] of [
      [{ ...openInput, persona: "account:staff:not-here" }, 404], [{ ...openInput, academy: "other" }, 404],
      [{ ...openInput, path: "//evil.example/x" }, 400], [{ ...openInput, path: "https://evil.example/" }, 400],
    ] as const) {
      expect((await agentCommandsPost(command({ command: "open", input }))).status).toBe(status);
    }
    expect(api.signIn).not.toHaveBeenCalled();
  });

  it("mints an ordinary session, seals it and returns a single-use handoff", async () => {
    const pair = { access_token: jwt("sess-1"), refresh_token: "r1" };
    api.signIn.mockResolvedValue({ data: { session: { ...pair, user: { id: "u1" } } }, error: null });
    registry({
      dev_agent_session_reissue: { result: "none" }, dev_account: { user_id: "u1", phone: "+201000000001", credential },
      dev_agent_session_open: { result: "opened", expires_at: "2026-12-12T10:00:00Z" },
    });
    const reply = await (await agentCommandsPost(command({ command: "open", input: openInput }))).json();
    expect(reply.data).toMatchObject({ portal: "staff", url: `${ORIGIN}/code/students?level=x`, persona: { role: "instructor" }, reissued: false });
    const handoff = new URL(reply.data.handoffUrl);
    expect(handoff.origin + handoff.pathname).toBe(`${ORIGIN}/api/development/agent/handoff`);
    const args = calls("dev_agent_session_open")[0];
    expect(args).toMatchObject({ p_session_id: "sess-1", p_user_id: "u1", p_run_id: runId, p_logical_id: "account:staff:instructor-1", p_handoff_hash: sha(handoff.searchParams.get("code")!) });
    expect(JSON.parse(open(config.key, args.p_receipt, { purpose: "agent-session", projectRef: config.projectRef, runId, subject: args.p_id }))).toEqual(pair);
    expect(JSON.stringify(reply)).not.toContain('"refresh_token":"r1"');
    expect(api.signIn).toHaveBeenCalledWith({ phone: "+201000000001", password: "pw" });
  });

  it("signs out a minted session the registry refused, and reissues a retried request instead of minting again", async () => {
    const pair = { access_token: jwt("sess-2"), refresh_token: "r2" };
    api.signIn.mockResolvedValue({ data: { session: { ...pair, user: { id: "u1" } } }, error: null });
    registry({ dev_agent_session_reissue: { result: "none" }, dev_account: { user_id: "u1", phone: "+2010", credential }, dev_agent_session_open: { result: "limit" } });
    expect((await agentCommandsPost(command({ command: "open", input: openInput }))).status).toBe(429);
    expect(api.revokeSession).toHaveBeenCalledWith(config, pair);

    api.signIn.mockClear();
    registry({ dev_agent_session_reissue: { result: "reissued", id: sessionId, destination: `${ORIGIN}/code`, expires_at: "e" } });
    const reply = await (await agentCommandsPost(command({ command: "open", input: openInput }))).json();
    expect(reply.data).toMatchObject({ sessionId, reissued: true, url: `${ORIGIN}/code` });
    expect(new URL(reply.data.handoffUrl).searchParams.get("session")).toBe(sessionId);
    expect(api.signIn).not.toHaveBeenCalled();

    registry({ dev_agent_session_reissue: { result: "redeemed", id: sessionId } });
    expect((await agentCommandsPost(command({ command: "open", input: openInput }))).status).toBe(409);
  });

  it("reports a failed generated sign-in without recording anything", async () => {
    api.signIn.mockResolvedValue({ data: { session: null }, error: new Error("bad") });
    registry({ dev_agent_session_reissue: { result: "none" }, dev_account: { user_id: "u1", phone: "+2010", credential } });
    expect(await (await agentCommandsPost(command({ command: "open", input: openInput }))).json()).toEqual({ ok: false, error: "sign_in_failed" });
    expect(calls("dev_agent_session_open")).toEqual([]);
  });

  it("opens a shared multi-academy student using credential_run_id AAD and exposes shared metadata", async () => {
    const sourceRunId = "e0000000-0000-4000-8000-000000000099";
    const sharedUserId = "u-shared";
    const sharedCred = seal(config.key, "shared-pw", { purpose: "account-password", projectRef: config.projectRef, runId: sourceRunId, subject: sharedUserId });
    const sharedTargets = {
      ...targets,
      students: [{ logical_id: "account:student:shared-01", display_name: "Shared Student", annual_student_record_id: "c0000000-0000-4000-8000-000000000099", participation_type: "in_person", shared: true, academies: ["code", "edra-dev-aa0f29a1"] }],
    };
    api.signIn.mockResolvedValue({ data: { session: { access_token: jwt("sess-shared"), refresh_token: "rt", user: { id: sharedUserId } } }, error: null });
    registry({
      dev_run_targets: sharedTargets,
      dev_agent_session_reissue: { result: "none" },
      dev_account: { user_id: sharedUserId, phone: "+201099999999", credential: sharedCred, credential_run_id: sourceRunId, shared: true },
      dev_agent_session_open: { result: "opened", id: sessionId, expires_at: "2026-12-20T20:00:00Z" },
    });

    const personasRes = await (await agentCommandsPost(command({ command: "personas", input: { academy: "code" } }))).json();
    expect(personasRes).toMatchObject({ ok: true, data: { students: [{ logicalId: "account:student:shared-01", shared: true, academies: ["code", "edra-dev-aa0f29a1"] }] } });

    const openRes = await (await agentCommandsPost(command({ command: "open", input: { academy: "code", persona: "account:student:shared-01", requestId: "f0000000-0000-4000-8000-000000000099" } }))).json();
    expect(openRes).toMatchObject({ ok: true, data: { portal: "student", academy: "code" } });
    expect(api.signIn).toHaveBeenCalledWith({ phone: "+201099999999", password: "shared-pw" });
  });
});

describe("browser handoff", () => {
  const pair = { access_token: jwt("sess-3"), refresh_token: "r3" };
  const receipt = seal(config.key, JSON.stringify(pair), { purpose: "agent-session", projectRef: config.projectRef, runId, subject: sessionId });
  const params = { session: sessionId, code: secret };
  const session = (claims: unknown) => api.cookieSession.mockResolvedValue({ claims, db: { auth: { setSession: api.setSession } } });

  it("signs a clean agent browser in and redirects to the ordinary product URL", async () => {
    session(null);
    api.setSession.mockResolvedValue({ error: null });
    registry({ dev_agent_handoff_redeem: { id: sessionId, run_id: runId, receipt, destination: `${ORIGIN}/code/students` } });
    const response = await agentHandoffGet(handoffUrl(params));
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(`${ORIGIN}/code/students`);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(api.setSession).toHaveBeenCalledWith(pair);
    expect(calls("dev_agent_handoff_redeem")[0]).toEqual({ p_session_id: sessionId, p_handoff_hash: sha(secret) });
  });

  it("never replaces the developer's own or another identity, nor a Developer mode browser", async () => {
    session({ sub: developer, session_id: "owner-session" });
    registry({ dev_agent_cookie_session: { agent_session_id: null, generated: false } });
    expect((await agentHandoffGet(handoffUrl(params))).status).toBe(409);
    session(null);
    api.cookie.mockImplementation((name: string) => name === "edra-dev-control" ? { value: "t" } : undefined);
    expect((await agentHandoffGet(handoffUrl(params))).status).toBe(409);
    expect(calls("dev_agent_handoff_redeem")).toEqual([]);
    expect(api.setSession).not.toHaveBeenCalled();
  });

  it("replaces and ends an earlier agent session in the same agent browser", async () => {
    session({ sub: "u-old", session_id: "old-session" });
    api.setSession.mockResolvedValue({ error: null });
    const old = seal(config.key, JSON.stringify({ access_token: jwt("old-session"), refresh_token: "ro" }), { purpose: "agent-session", projectRef: config.projectRef, runId, subject: "old-id" });
    registry({
      dev_agent_cookie_session: { agent_session_id: "old-id", generated: true },
      dev_agent_handoff_redeem: { id: sessionId, run_id: runId, receipt, destination: `${ORIGIN}/code` },
      dev_agent_session_end: { id: "old-id", run_id: runId, receipt: old, provider_revoked: false }, dev_agent_session_revoked: null,
    });
    expect((await agentHandoffGet(handoffUrl(params))).status).toBe(303);
    expect(calls("dev_agent_session_end")[0]).toMatchObject({ p_id: "old-id", p_reason: "replaced" });
    expect(api.revokeSession).toHaveBeenCalledTimes(1);
  });

  it("refuses used, expired or malformed codes and ends a session whose cookies could not be set", async () => {
    session(null);
    expect((await agentHandoffGet(handoffUrl({ session: sessionId, code: "short" }))).status).toBe(400);
    expect((await agentHandoffGet(handoffUrl({ ...params, extra: "1" }))).status).toBe(400);
    registry({ dev_agent_handoff_redeem: null });
    expect((await agentHandoffGet(handoffUrl(params))).status).toBe(410);
    api.setSession.mockResolvedValue({ error: new Error("cookie") });
    registry({
      dev_agent_handoff_redeem: { id: sessionId, run_id: runId, receipt, destination: `${ORIGIN}/code` },
      dev_agent_session_end: { id: sessionId, run_id: runId, receipt, provider_revoked: false }, dev_agent_session_revoked: null,
    });
    expect((await agentHandoffGet(handoffUrl(params))).status).toBe(502);
    expect(calls("dev_agent_session_end")[0]).toMatchObject({ p_id: sessionId, p_reason: "ended" });
    expect(api.revokeSession).toHaveBeenCalledWith(config, pair);
  });
});

describe("destinations", () => {
  it("keeps each persona on its own portal", () => {
    expect(destinationFor("code", "account:staff:owner", null)).toBe(`${ORIGIN}/code`);
    expect(destinationFor("code", "account:student:s1", undefined)).toBe("http://learn.edra.localhost:3000/code");
    expect(destinationFor("code", "account:student:s1", "/courses?academy=code")).toBe("http://learn.edra.localhost:3000/courses?academy=code");
    for (const path of ["//evil.example", "/\\evil.example", "https://evil.example", "code", "/a b"]) expect(destinationFor("code", "account:staff:owner", path)).toBeNull();
  });
});
