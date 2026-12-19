import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => vi.stubEnv("VITE_SUPABASE_URL", "https://project.supabase.co"));

const ACADEMY = "11111111-1111-4111-8111-111111111111";
const GROUP = "33333333-3333-4333-8333-333333333333";
const SCHEDULE = "22222222-2222-4222-8222-222222222222";
const YEAR = "66666666-6666-4666-8666-666666666666";

type Call = [string, ...unknown[]];
const state = vi.hoisted(() => ({
  role: "instructor" as string | null,
  single: {} as Record<string, unknown>,
  rows: {} as Record<string, Record<string, unknown>[]>,
  rpc: {} as Record<string, { data: unknown; error: unknown }>,
  calls: [] as Call[],
}));

vi.mock("server-only", () => ({}));
vi.mock("@tanstack/react-start/server-only", () => ({}));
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
        let range: [number, number] | null = null;
        let updating = false;
        for (const name of ["select", "eq", "is", "in", "not", "order", "ilike", "gt"]) chain[name] = (...args: unknown[]) => { state.calls.push([table, name, ...args]); return chain; };
        chain.update = (value: unknown) => { updating = true; state.calls.push([table, "update", value]); return chain; };
        chain.range = (from: number, to: number) => { range = [from, to]; return chain; };
        chain.maybeSingle = async () => ({
          data: table === "academy_memberships" ? (state.role ? { role: state.role } : null) : updating ? { id: SCHEDULE } : state.single[table] ?? null,
          error: null,
        });
        chain.then = (resolve: (value: unknown) => unknown) => {
          const all = state.rows[table] ?? [];
          return resolve({ data: range ? all.slice(range[0], range[1] + 1) : all, error: null });
        };
        return chain;
      },
    },
  },
  cookieAuthority: async () => null,
}));

import * as groups from "@/lib/api/adapters/v1/academies/[academyId]/groups/handler.server";
import * as schedules from "@/lib/api/adapters/v1/academies/[academyId]/schedules/handler.server";
import * as sessions from "@/lib/api/adapters/v1/academies/[academyId]/sessions/handler.server";

const auth = { authorization: "Bearer aaa.bbb.ccc" };
const url = (path: string) => `http://app.edra.localhost:3000/api/v1/academies/${ACADEMY}${path}`;
const json = (method: string, body: unknown) => ({ method, headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify(body) });

beforeEach(() => {
  state.role = "instructor";
  state.single = { academic_years: { id: YEAR, start_year: 2026, starts_on: "2026-09-01", ends_on: "2027-06-30" } };
  state.rows = {};
  state.rpc = {};
  state.calls = [];
});

describe("GET /api/v1/academies/{academyId}/sessions?state=ended (history)", () => {
  it("lists ended sessions as the caller, unarchived by default, with day filters", async () => {
    state.rpc.list_past_sessions = { data: [], error: null };
    const response = await sessions.GET(new Request(url("/sessions?state=ended&q=alg&from=2026-12-01&to=2026-12-13"), { headers: auth }), { params: Promise.resolve({ academyId: ACADEMY }) });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ sessions: [], next_cursor: null });
    const call = state.calls.find((c) => c[0] === "rpc" && c[1] === "list_past_sessions")!;
    expect(call[2]).toMatchObject({ p_academy_id: ACADEMY, p_search: "alg", p_from: "2026-12-01", p_to: "2026-12-13", p_archive: "active" });
  });

  it("filters by finalization state only when asked, so older databases keep working", async () => {
    state.rpc.list_past_sessions = { data: [], error: null };
    await sessions.GET(new Request(url("/sessions?state=ended&publication=pending_corrections"), { headers: auth }), { params: Promise.resolve({ academyId: ACADEMY }) });
    await sessions.GET(new Request(url("/sessions?state=ended"), { headers: auth }), { params: Promise.resolve({ academyId: ACADEMY }) });
    const calls = state.calls.filter((c) => c[0] === "rpc" && c[1] === "list_past_sessions").map((c) => c[2] as Record<string, unknown>);
    expect(calls[0]).toMatchObject({ p_publication: "pending_corrections" });
    expect(calls[1]).not.toHaveProperty("p_publication");
    const bad = await sessions.GET(new Request(url("/sessions?state=ended&publication=draft"), { headers: auth }), { params: Promise.resolve({ academyId: ACADEMY }) });
    expect(bad.status).toBe(400);
  });

  it("refuses bad filters, other states and non-members", async () => {
    const get = (query: string) => sessions.GET(new Request(url(`/sessions?${query}`), { headers: auth }), { params: Promise.resolve({ academyId: ACADEMY }) });
    expect((await get("state=ended&from=2026-12-13&to=2026-12-01")).status).toBe(400);
    expect((await get("state=archived")).status).toBe(400);
    state.role = null;
    expect((await get("state=ended")).status).toBe(403);
  });
});

describe("schedule commands", () => {
  const oneOff = { title: "Revision", kind: "one_off", audience: "group", group_id: GROUP, mandatory: false, location: "Hall 1", meetings: [{ date: "2026-12-18", starts_at: "14:00", ends_at: "15:30" }] };

  it("lets an instructor create a one-off through the shared command", async () => {
    state.rpc.create_schedule = { data: SCHEDULE, error: null };
    const response = await schedules.POST(new Request(url("/schedules"), json("POST", oneOff)), { params: Promise.resolve({ academyId: ACADEMY }) });
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ id: SCHEDULE });
    const call = state.calls.find((c) => c[1] === "create_schedule")!;
    expect(call[2]).toMatchObject({ p_kind: "one_off", p_mandatory: false, p_sessions: [{ date: "2026-12-18", startsAt: "14:00", endsAt: "15:30" }] });
  });

  it("refuses a weekly schedule from an instructor before writing", async () => {
    const response = await schedules.POST(new Request(url("/schedules"), json("POST", {
      ...oneOff, kind: "recurring", meetings: [], slots: [{ weekday: 1, starts_at: "09:00", ends_at: "10:00" }],
    })), { params: Promise.resolve({ academyId: ACADEMY }) });
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("NOT_PERMITTED");
    expect(state.calls.some((c) => c[1] === "create_schedule")).toBe(false);
  });

  it("reports invalid input with the form's message", async () => {
    const response = await schedules.POST(new Request(url("/schedules"), json("POST", { ...oneOff, meetings: [] })), { params: Promise.resolve({ academyId: ACADEMY }) });
    expect(response.status).toBe(400);
    expect((await response.json()).error.message).toBe("Add at least one session.");
  });

  it("archives only an instructor's own one-off", async () => {
    state.single.schedules = { kind: "one_off", archived_at: null, created_by: "someone-else" };
    const refused = await schedules.ARCHIVE_ONE(new Request(url(`/schedules/${SCHEDULE}/archive`), { method: "POST", headers: auth }), { academyId: ACADEMY, scheduleId: SCHEDULE });
    expect(refused.status).toBe(403);
    expect(state.calls.some((c) => c[1] === "update")).toBe(false);
    state.single.schedules = { kind: "one_off", archived_at: null, created_by: "user-1" };
    const archived = await schedules.ARCHIVE_ONE(new Request(url(`/schedules/${SCHEDULE}/archive`), { method: "POST", headers: auth }), { academyId: ACADEMY, scheduleId: SCHEDULE });
    expect(archived.status).toBe(200);
  });

  it("lets an instructor edit a one-off but not a weekly schedule", async () => {
    state.single.schedules = { kind: "recurring", archived_at: null };
    const weekly = await schedules.PATCH_ONE(new Request(url(`/schedules/${SCHEDULE}`), json("PATCH", {
      ...oneOff, kind: "recurring", meetings: [], slots: [{ weekday: 1, starts_at: "09:00", ends_at: "10:00" }],
    })), { academyId: ACADEMY, scheduleId: SCHEDULE });
    expect(weekly.status).toBe(403);
    state.single.schedules = { kind: "one_off", archived_at: null };
    state.rpc.update_schedule = { data: true, error: null };
    const edited = await schedules.PATCH_ONE(new Request(url(`/schedules/${SCHEDULE}`), json("PATCH", oneOff)), { academyId: ACADEMY, scheduleId: SCHEDULE });
    expect(edited.status).toBe(200);
  });

  it("requires a bearer token", async () => {
    const response = await schedules.POST(new Request(url("/schedules"), { method: "POST", body: "{}" }), { params: Promise.resolve({ academyId: ACADEMY }) });
    expect(response.status).toBe(401);
  });
});

describe("groups", () => {
  it("lists open-year groups with active enrollment, capacity and meetings", async () => {
    state.rows = {
      academy_levels: [{ level_id: "g10", sort_order: 1 }],
      academy_tracks: [],
      global_levels: [{ id: "g10", name: "Grade 10" }],
      groups: [{ id: GROUP, name: "10 A", level_id: "g10", track_id: null, capacity: 28 }],
      annual_student_records: [{ id: "r1", primary_group_id: GROUP }, { id: "r2", primary_group_id: GROUP }],
      schedules: [{ id: SCHEDULE, title: "Algebra", group_id: GROUP }],
      schedule_slots: [{ schedule_id: SCHEDULE, weekday: 7, starts_at: "09:00:00", ends_at: "10:15:00" }],
      schedule_sessions: [],
    };
    const response = await groups.GET(new Request(url("/groups"), { headers: auth }), { academyId: ACADEMY });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.can_manage).toBe(false);
    expect(body.tracks).toEqual([]);
    expect(body.groups[0]).toMatchObject({ name: "10 A", level_name: "Grade 10", capacity: 28, active_students: 2,
      meetings: [{ schedule_title: "Algebra", weekday: 7, occurs_on: null, starts_at: "09:00:00" }] });
    // Restricted to the academy and its open year.
    expect(state.calls).toContainEqual(["groups", "eq", "academic_year_id", YEAR]);
    expect(state.calls).toContainEqual(["groups", "eq", "academy_id", ACADEMY]);
  });

  it("returns a group roster with codes and without contact details", async () => {
    state.single.groups = { id: GROUP, name: "10 A", level_id: "g10", track_id: null, capacity: null };
    state.rows = { annual_student_records: [{ id: "r1", full_name: "Laila Hassan", participation_type: "in_person", student_phone: "+20100" }] };
    state.rpc.get_student_codes = { data: { r1: "4102" }, error: null };
    const response = await groups.GET_ONE(new Request(url(`/groups/${GROUP}`), { headers: auth }), { academyId: ACADEMY, groupId: GROUP });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.students).toEqual([{ id: "r1", name: "Laila Hassan", code: "4102", participation_type: "in_person" }]);
    expect(JSON.stringify(body)).not.toContain("+20100");
  });

  it("denies non-members and hides unknown groups", async () => {
    expect((await groups.GET_ONE(new Request(url(`/groups/${GROUP}`), { headers: auth }), { academyId: ACADEMY, groupId: GROUP })).status).toBe(404);
    state.role = null;
    expect((await groups.GET(new Request(url("/groups"), { headers: auth }), { academyId: ACADEMY })).status).toBe(403);
  });
});
