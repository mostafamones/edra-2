import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://project.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role");
});

const ACADEMY = "11111111-1111-4111-8111-111111111111";
const LESSON = "77777777-7777-4777-8777-777777777777";
const RECORD = "44444444-4444-4444-8444-444444444444";
const GRANT = "88888888-8888-4888-8888-888888888888";
const ASSIGNMENT = "99999999-9999-4999-8999-999999999999";
const FILE = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const KEY = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

type Call = [string, ...unknown[]];
const state = vi.hoisted(() => ({
  role: "instructor" as string | null,
  assignmentAcademy: "11111111-1111-4111-8111-111111111111" as string | null,
  rpc: {} as Record<string, { data: unknown; error: unknown }>,
  calls: [] as Call[],
  signed: [] as unknown[][],
}));

vi.mock("server-only", () => ({}));
vi.mock("@tanstack/react-start/server-only", () => ({}));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    storage: { from: (bucket: string) => ({ createSignedUrl: async (...args: unknown[]) => { state.signed.push([bucket, ...args]); return { data: { signedUrl: "https://signed.example/file" }, error: null }; } }) },
  }),
}));
vi.mock("@/lib/supabase/authority", () => ({
  bearerAuthority: async (token: string) => token !== "aaa.bbb.ccc" ? null : {
    userId: "user-1",
    db: {
      rpc: async (name: string, args: unknown) => {
        if (name === "consume_api_quota") return { data: { allowed: true }, error: null };
        state.calls.push(["rpc", name, args]);
        return state.rpc[name] ?? { data: null, error: null };
      },
      from: (table: string) => {
        const chain: Record<string, unknown> = {};
        for (const name of ["select", "eq", "is"]) chain[name] = () => chain;
        chain.maybeSingle = async () => ({
          data: table === "academy_memberships" ? (state.role ? { role: state.role } : null)
            : table === "assignments" ? (state.assignmentAcademy ? { academy_id: state.assignmentAcademy } : null) : null,
          error: null,
        });
        return chain;
      },
    },
  },
  cookieAuthority: async () => null,
}));

import * as lessons from "@/lib/api/adapters/v1/academies/[academyId]/lessons/handler.server";
import * as received from "@/lib/api/adapters/v1/assignments/[assignmentId]/received/handler.server";

const auth = { authorization: "Bearer aaa.bbb.ccc" };
const base = `http://app.edra.localhost:3000/api/v1/academies/${ACADEMY}/lessons/${LESSON}/access`;
const p = { academyId: ACADEMY, lessonId: LESSON, recordId: RECORD };
const post = (path: string, body: unknown, key: string | null = KEY) =>
  new Request(`${base}${path}`, { method: "POST", headers: { ...auth, "content-type": "application/json", ...(key ? { "idempotency-key": key } : {}) }, body: JSON.stringify(body) });
const rpcArgs = (name: string) => state.calls.find((c) => c[0] === "rpc" && c[1] === name)?.[2] as Record<string, unknown> | undefined;
const fail = (message: string) => ({ data: null, error: { message } });

beforeEach(() => {
  state.role = "instructor";
  state.assignmentAcademy = ACADEMY;
  state.rpc = {};
  state.calls = [];
  state.signed = [];
});

describe("learning access", () => {
  it("lists eligible students with access state and filters, without phones", async () => {
    state.rpc.get_content_access_workspace = { data: {
      records: [{ id: RECORD, name: "Laila", phone: "+201000000001", connected: true, suspended: false, access: { status: "expired", expiresAt: "2026-12-01T00:00:00Z", grantId: GRANT } }],
      recordsHasMore: false, defaultDays: 7, publishedRevision: 3, canIssue: true, manager: false,
    }, error: null };
    const response = await lessons.access.GET(new Request(`${base}?q=lai&page=1&status=expired,revoked`, { headers: auth }), p);
    expect(response.status).toBe(200);
    const json = await response.json();
    expect(json).toMatchObject({ default_days: 7, published_revision: 3, can_issue: true, page: 1, page_size: 10, records: [{ id: RECORD, access: { status: "expired", grant_id: GRANT } }] });
    expect(JSON.stringify(json)).not.toContain("+20100");
    expect(rpcArgs("get_content_access_workspace")).toEqual({ p_academy_id: ACADEMY, p_lesson_id: LESSON, p_search: "lai", p_record_offset: 10, p_record_limit: 10, p_statuses: ["expired", "revoked"] });
    expect((await lessons.access.GET(new Request(`${base}?status=draft`, { headers: auth }), p)).status).toBe(400);
  });

  it("denies non-members before any RPC", async () => {
    state.role = null;
    expect((await lessons.access.GET(new Request(base, { headers: auth }), p)).status).toBe(403);
    expect(state.calls).toEqual([]);
  });

  it("grants or extends with the reviewed grant and revision under the Idempotency-Key", async () => {
    state.rpc.confirm_content_access = { data: { grantId: GRANT, issuedAt: "x", expiresAt: "y", previousExpiry: "2026-12-01T00:00:00Z" }, error: null };
    const response = await lessons.grant.POST(post(`/${RECORD}/grant`, { expected_grant_id: GRANT, expected_revision: 3, extension_hours: 48 }), p);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ grant_id: GRANT, issued_at: "x", expires_at: "y", previous_expiry: "2026-12-01T00:00:00Z" });
    expect(rpcArgs("confirm_content_access")).toEqual({
      p_academy_id: ACADEMY, p_lesson_id: LESSON, p_record_id: RECORD, p_request_id: KEY, p_expected_grant_id: GRANT, p_expected_revision: 3, p_extension_hours: 48,
    });
  });

  it("requires a key and reports stale reviews and prerequisites with the web messages", async () => {
    expect((await lessons.grant.POST(post(`/${RECORD}/grant`, { expected_grant_id: null, expected_revision: 3 }, null), p)).status).toBe(400);
    state.rpc.confirm_content_access = fail("content_conflict");
    const stale = await lessons.grant.POST(post(`/${RECORD}/grant`, { expected_grant_id: null, expected_revision: 3 }), p);
    expect(stale.status).toBe(409);
    expect((await stale.json()).error).toMatchObject({ code: "ACCESS_CONFLICT", message: expect.stringContaining("changed") });
    state.rpc.confirm_content_access = fail("prerequisites_required");
    expect((await (await lessons.grant.POST(post(`/${RECORD}/grant`, { expected_grant_id: null, expected_revision: 3 }), p)).json()).error.code).toBe("PREREQUISITES_REQUIRED");
    state.rpc.confirm_content_access = fail("request_conflict");
    expect((await lessons.grant.POST(post(`/${RECORD}/grant`, { expected_grant_id: null, expected_revision: 3 }), p)).status).toBe(409);
  });

  it("keeps revocation to managers and requires a reason", async () => {
    expect((await lessons.revoke.POST(post(`/${RECORD}/revoke`, { grant_id: GRANT, reason: "Refunded" }), p)).status).toBe(403);
    expect(rpcArgs("revoke_content_access")).toBeUndefined();
    state.role = "admin";
    expect((await lessons.revoke.POST(post(`/${RECORD}/revoke`, { grant_id: GRANT, reason: " " }), p)).status).toBe(400);
    const response = await lessons.revoke.POST(post(`/${RECORD}/revoke`, { grant_id: GRANT, reason: "Refunded" }), p);
    expect(await response.json()).toEqual({ revoked: true });
    expect(rpcArgs("revoke_content_access")).toMatchObject({ p_grant_id: GRANT, p_reason: "Refunded", p_request_id: KEY });
  });
});

describe("online submission review", () => {
  const work = (path: string) => new Request(`http://app.edra.localhost:3000/api/v1/assignments/${ASSIGNMENT}${path}`, { headers: auth });

  it("lists accepted work for the assignment's academy", async () => {
    state.rpc.list_assignment_received_files = { data: { essays: { [LESSON]: "My answer" }, submittedAt: "2026-12-13T10:00:00Z", files: [{ id: FILE, partId: LESSON, name: "a.pdf", size: 10, mime: "application/pdf" }] }, error: null };
    const json = await (await received.GET_WORK(work(`/students/${RECORD}/received`), { assignmentId: ASSIGNMENT, recordId: RECORD })).json();
    expect(json).toMatchObject({ submitted_at: "2026-12-13T10:00:00Z", essays: { [LESSON]: "My answer" }, files: [{ id: FILE, mime: "application/pdf" }] });
    expect(rpcArgs("list_assignment_received_files")).toEqual({ p_academy_id: ACADEMY, p_assignment_id: ASSIGNMENT, p_record_id: RECORD });
  });

  it("signs a 60-second URL only after the database authorizes the file", async () => {
    state.rpc.authorize_assignment_received_file = { data: { path: "a/b/c.pdf", name: "c.pdf", mime: "application/pdf" }, error: null };
    const json = await (await received.GET_FILE(work(`/received-files/${FILE}`), { assignmentId: ASSIGNMENT, fileId: FILE })).json();
    expect(json).toEqual({ url: "https://signed.example/file", name: "c.pdf", mime: "application/pdf", expires_in: 60 });
    expect(state.signed).toEqual([["assignment-work", "a/b/c.pdf", 60, undefined]]);
    state.rpc.authorize_assignment_received_file = { data: null, error: { code: "P0001", message: "forbidden" } };
    state.signed = [];
    expect((await received.GET_FILE(work(`/received-files/${FILE}`), { assignmentId: ASSIGNMENT, fileId: FILE })).status).toBe(403);
    expect(state.signed).toEqual([]);
  });

  it("404s an assignment the caller can't see", async () => {
    state.assignmentAcademy = null;
    expect((await received.GET_FILE(work(`/received-files/${FILE}`), { assignmentId: ASSIGNMENT, fileId: FILE })).status).toBe(404);
    expect(state.signed).toEqual([]);
  });
});
