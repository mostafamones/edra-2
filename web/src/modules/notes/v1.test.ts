import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => vi.stubEnv("VITE_SUPABASE_URL", "https://project.supabase.co"));

const state = vi.hoisted(() => ({ calls: [] as [string, Record<string, unknown>][], result: { data: null as unknown, error: null as unknown } }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/authority", () => ({
  bearerAuthority: async (token: string) => token === "aaa.bbb.ccc" ? {
    userId: "user-1",
    db: {
      rpc: async (name: string, args: Record<string, unknown>) => {
        if (name === "consume_api_quota") return { data: { allowed: true }, error: null };
        state.calls.push([name, args]);
        return state.result;
      },
    },
  } : null,
  cookieAuthority: async () => null,
}));

import { notes, records, shared, students } from "./v1";

const A = "11111111-1111-4111-8111-111111111111";
const N = "22222222-2222-4222-8222-222222222222";
const S = "33333333-3333-4333-8333-333333333333";
const X = "44444444-4444-4444-8444-444444444444";
const auth = { authorization: "Bearer aaa.bbb.ccc" };
const post = (body: unknown, headers: Record<string, string> = {}) => new Request("http://x/", {
  method: "POST", headers: { ...auth, "content-type": "application/json", ...headers }, body: JSON.stringify(body),
});
const note = { body: "Great work", student_id: S, share_with_parent: true, records: [{ kind: "exam", id: X }] };

beforeEach(() => { state.calls = []; state.result = { data: null, error: null }; });

describe("notes v1", () => {
  it("requires a bearer token and refuses non-UUID path ids before any database call", async () => {
    expect((await notes.GET(new Request(`http://x/?kind=student&id=${S}`), { academyId: A })).status).toBe(401);
    expect((await notes.GET(new Request(`http://x/?kind=student&id=${S}`, { headers: auth }), { academyId: "nope" })).status).toBe(404);
    expect(state.calls).toEqual([]);
  });

  it("creates a note with the Idempotency-Key as its id", async () => {
    expect((await notes.POST(post(note), { academyId: A })).status).toBe(400);
    state.result = { data: N, error: null };
    const response = await notes.POST(post(note, { "idempotency-key": N }), { academyId: A });
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ id: N });
    expect(state.calls).toEqual([["save_academic_note", { p_academy_id: A, p_id: N, p_note: {
      body: "Great work", studentId: S, sessionId: null, student: false, parent: true, records: [{ kind: "exam", id: X }],
    } }]]);
  });

  it("rejects invalid notes before the database: shared session notes, two subjects, unknown fields", async () => {
    for (const body of [
      { body: "Class", session_id: S, share_with_student: true },
      { body: "Both", student_id: S, session_id: X },
      { body: "  " , student_id: S },
      { ...note, extra: 1 },
    ]) expect((await notes.POST(post(body, { "idempotency-key": N }), { academyId: A })).status).toBe(400);
    expect(state.calls).toEqual([]);
  });

  it("maps database refusals to contract errors", async () => {
    for (const [message, status, code] of [
      ["note_conflict", 409, "IDEMPOTENCY_CONFLICT"], ["invalid_records", 409, "RECORD_UNAVAILABLE"],
      ["invalid_subject", 422, "TARGET_UNAVAILABLE"], ["forbidden", 403, "FORBIDDEN"],
    ] as const) {
      state.result = { data: null, error: { message } };
      const response = await notes.POST(post(note, { "idempotency-key": N }), { academyId: A });
      expect(response.status).toBe(status);
      expect((await response.json()).error.code).toBe(code);
    }
  });

  it("lists a subject's notes in snake_case pages", async () => {
    state.result = { data: [{ id: N, body: "Great", author: "Ms Huda", created: "2026-12-18T10:00:00Z", subject: "Ali", student: false, parent: true, records: [] }], error: null };
    const response = await notes.GET(new Request(`http://x/?kind=content_lesson&id=${X}&offset=10`, { headers: auth }), { academyId: A });
    expect(response.status).toBe(200);
    expect((await response.json()).items[0]).toMatchObject({ id: N, parent: true });
    expect(state.calls[0]).toEqual(["staff_academic_notes", { p_academy_id: A, p_id: X, p_kind: "content_lesson", p_offset: 10 }]);
    expect((await notes.GET(new Request(`http://x/?kind=group&id=${X}`, { headers: auth }), { academyId: A })).status).toBe(400);
  });

  it("finds students and previews parent-visible notes", async () => {
    state.result = { data: [{ id: S, label: "Ali Hassan", level: "Secondary 2", groupName: null, code: "S-042" }], error: null };
    const found = await students.GET(new Request("http://x/?q=ali", { headers: auth }), { academyId: A });
    expect((await found.json()).items[0]).toEqual({ id: S, label: "Ali Hassan", level: "Secondary 2", group_name: null, code: "S-042" });
    state.result = { data: [], error: null };
    expect((await shared.GET(new Request(`http://x/?student_id=${S}`, { headers: auth }), { academyId: A })).status).toBe(200);
    expect(state.calls[1]).toEqual(["staff_academic_notes", { p_academy_id: A, p_id: S, p_kind: "preview", p_offset: 0 }]);
    state.result = { data: null, error: { message: "forbidden" } };
    expect((await students.GET(new Request("http://x/", { headers: auth }), { academyId: A })).status).toBe(403);
  });

  it("searches attachable records, dropping kinds a note cannot attach", async () => {
    state.result = { data: { items: [
      { kind: "exam", id: X, label: "Term exam" }, { kind: "schedule", id: S, label: "Group A" },
    ], hasMore: true }, error: null };
    const response = await records.GET(new Request("http://x/?q=term", { headers: auth }), { academyId: A });
    const body = await response.json();
    expect(body.has_more).toBe(true);
    expect(body.items.map((item: { kind: string }) => item.kind)).toEqual(["exam"]);
  });
});
