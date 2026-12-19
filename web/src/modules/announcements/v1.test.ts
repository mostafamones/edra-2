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

import { announcement, announcements, audience, prefill, records, reaction, reactions, withdrawal } from "./v1";

const A = "11111111-1111-4111-8111-111111111111";
const N = "22222222-2222-4222-8222-222222222222";
const K = "33333333-3333-4333-8333-333333333333";
const auth = { authorization: "Bearer aaa.bbb.ccc" };
const json = (body: unknown, headers: Record<string, string> = {}) => ({ headers: { ...auth, "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
const draft = { title: "Room change", body: "Room 4", mode: "students", delivery: "both", targets: [{ kind: "group", id: K }], records: [], publishOn: null };

const staffRow = {
  id: N, state: "published", mode: "students", delivery: "both", title: "Room change", body: "Room 4", version: 2, revision: 1,
  author: { id: "u", name: "Ms Huda", avatarPath: null }, createdAt: "2026-12-15T10:00:00Z", updatedAt: "2026-12-15T10:00:00Z",
  scheduledFor: null, publishedAt: "2026-12-15T10:00:00Z", editedAt: null, editedBy: null, withdrawnAt: null, withdrawnBy: null,
  failure: null, failedAt: null, targets: [{ kind: "group", id: K, label: "Physics B" }], records: [], publishOn: null, manages: true,
  recipients: { students: 2, parents: 2, staff: 0, read: { students: 1, parents: 0, staff: 0 } }, received: false, canSeeReactors: true,
  revisions: [], actions: { edit: false, delete: false, cancelSchedule: false, correct: true, withdraw: true, react: false },
  reactions: [{ emoji: "👍", count: 2 }], myReaction: null,
};

beforeEach(() => { state.calls = []; state.result = { data: null, error: null }; });

describe("announcements v1", () => {
  it("requires a bearer token and refuses non-UUID path ids before any database call", async () => {
    expect((await announcement.GET(new Request("http://x/"), { academyId: A, announcementId: N })).status).toBe(401);
    expect((await announcement.GET(new Request("http://x/", { headers: auth }), { academyId: A, announcementId: "nope" })).status).toBe(404);
    expect(state.calls).toEqual([]);
  });

  it("searches live records in the caller's academy and returns the artwork and release state", async () => {
    state.result.data = { items: [{ kind: "content_lesson", id: K, label: "Optics", artwork: "physics/prism", artworkColor: "#113366", pending: true }], hasMore: true };
    const response = await records.GET(new Request("http://x/?q=Optics&offset=20", { headers: auth }), { academyId: A });
    expect(await response.json()).toMatchObject({ items: [{ id: K, artwork_color: "#113366", pending: true }], has_more: true });
    expect(state.calls).toEqual([["announcement_record_search", { p_academy_id: A, p_query: "Optics", p_offset: 20 }]]);
  });

  it("resolves session and class prefill without accepting caller-supplied audiences", async () => {
    const read = (q: string) => prefill.GET(new Request("http://x/?" + q, { headers: auth }), { academyId: A });
    state.result.data = { target: { kind: "group", id: N, label: "Group A" }, records: [{ kind: "session", id: K, label: "Optics" }] };
    expect((await (await read("session_id=" + K)).json()).target.id).toBe(N);
    state.result.data = null;
    expect((await read(`schedule_id=${K}&date=2026-12-19&time=13:45`)).status).toBe(409);
    expect(state.calls).toEqual([
      ["announcement_class_prefill", { p_academy_id: A, p_session_id: K, p_schedule_id: null, p_date: null, p_time: null }],
      ["announcement_class_prefill", { p_academy_id: A, p_session_id: null, p_schedule_id: K, p_date: "2026-12-19", p_time: "13:45" }],
    ]);
  });

  it("rejects malformed or unauthenticated picker reads before lookup", async () => {
    expect((await records.GET(new Request("http://x/"), { academyId: A })).status).toBe(401);
    expect((await records.GET(new Request("http://x/?offset=-1", { headers: auth }), { academyId: A })).status).toBe(400);
    for (const q of ["", "session_id=bad", "schedule_id=" + K, "session_id=" + K + "&schedule_id=" + N]) {
      expect((await prefill.GET(new Request("http://x/?" + q, { headers: auth }), { academyId: A })).status).toBe(400);
    }
    expect(state.calls).toEqual([]);
  });

  it("creates with the Idempotency-Key as the announcement id and returns snake_case", async () => {
    state.result = { data: staffRow, error: null };
    const missing = await announcements.POST(new Request("http://x/", { method: "POST", ...json({ announcement: draft, action: "publish" }) }), { academyId: A });
    expect(missing.status).toBe(400);
    const response = await announcements.POST(new Request("http://x/", { method: "POST", ...json({ announcement: draft, action: "publish" }, { "idempotency-key": N }) }), { academyId: A });
    expect(response.status).toBe(201);
    expect(state.calls[0]).toEqual(["save_announcement", expect.objectContaining({ p_academy_id: A, p_id: N, p_expected_version: null, p_action: "publish" })]);
    const body = await response.json();
    expect(body).toMatchObject({ id: N, can_see_reactors: true, recipients: { read: { students: 1 } } });
  });

  it("maps domain refusals to stable error codes", async () => {
    state.result = { data: null, error: { code: "P0001", message: "audience_rejected" } };
    const rejected = await announcements.POST(new Request("http://x/", { method: "POST", ...json({ announcement: draft, action: "publish" }, { "idempotency-key": N }) }), { academyId: A });
    expect(rejected.status).toBe(403);
    expect((await rejected.json()).error.code).toBe("AUDIENCE_REJECTED");
    state.result = { data: null, error: { code: "P0001", message: "stale" } };
    const stale = await withdrawal.POST(new Request("http://x/", { method: "POST", ...json({ expected_version: 1 }) }), { academyId: A, announcementId: N });
    expect(stale.status).toBe(409);
    expect((await stale.json()).error.code).toBe("ANNOUNCEMENT_STALE");
    state.result = { data: null, error: { code: "XX000", message: "secret detail" } };
    const internal = await announcement.GET(new Request("http://x/", { headers: auth }), { academyId: A, announcementId: N });
    expect(internal.status).toBe(500);
    expect(JSON.stringify(await internal.json())).not.toContain("secret detail");
  });

  it("validates bodies before calling the database", async () => {
    expect((await withdrawal.POST(new Request("http://x/", { method: "POST", ...json({}) }), { academyId: A, announcementId: N })).status).toBe(400);
    expect((await reaction.PUT(new Request("http://x/", { method: "PUT", ...json({ emoji: "not an emoji" }) }), { academyId: A, announcementId: N })).status).toBe(400);
    expect((await audience.POST(new Request("http://x/", { method: "POST", ...json({ mode: "students", delivery: "both", targets: [{ kind: "staff" }] }) }), { academyId: A })).status).toBe(400);
    expect(state.calls).toEqual([]);
  });

  it("passes reaction changes and reactor reads through as the caller", async () => {
    state.result = { data: { reactions: [{ emoji: "👍", count: 1 }], myReaction: "👍" }, error: null };
    const set = await reaction.PUT(new Request("http://x/", { method: "PUT", ...json({ emoji: "👍" }) }), { academyId: A, announcementId: N });
    expect(set.status).toBe(200);
    expect(await set.json()).toEqual({ reactions: [{ emoji: "👍", count: 1 }], my_reaction: "👍" });
    await reaction.DELETE(new Request("http://x/", { method: "DELETE", headers: auth }), { academyId: A, announcementId: N });
    expect(state.calls.map(([name, args]) => [name, args.p_emoji])).toEqual([["set_announcement_reaction", "👍"], ["set_announcement_reaction", null]]);
    state.result = { data: [{ kind: "parent", emoji: "🙏", reactedAt: "2026-12-15T10:00:00Z", name: "Student r1" }], error: null };
    expect(await (await reactions.GET(new Request("http://x/", { headers: auth }), { academyId: A, announcementId: N })).json())
      .toEqual({ items: [{ kind: "parent", emoji: "🙏", reacted_at: "2026-12-15T10:00:00Z", name: "Student r1" }] });
  });
});
