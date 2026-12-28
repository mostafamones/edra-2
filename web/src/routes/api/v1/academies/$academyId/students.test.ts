import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => vi.stubEnv("VITE_SUPABASE_URL", "https://project.supabase.co"));

const ACADEMY = "11111111-1111-4111-8111-111111111111";
const RECORD = "44444444-4444-4444-8444-444444444444";
const YEAR = "66666666-6666-4666-8666-666666666666";
const GROUP = "33333333-3333-4333-8333-333333333333";

type Call = [string, ...unknown[]];
const state = vi.hoisted(() => ({
  role: "instructor" as string | null,
  single: {} as Record<string, unknown>,
  rows: {} as Record<string, Record<string, unknown>[]>,
  count: {} as Record<string, number>,
  rpc: {} as Record<string, { data: unknown; error: unknown }>,
  update: null as null | { data: unknown; error: unknown },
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
        let writing = false;
        for (const name of ["select", "eq", "is", "in", "not", "order", "ilike", "gt"]) chain[name] = (...args: unknown[]) => { state.calls.push([table, name, ...args]); return chain; };
        for (const name of ["update", "insert"]) chain[name] = (value: unknown) => { writing = true; state.calls.push([table, name, value]); return chain; };
        chain.range = (from: number, to: number) => { range = [from, to]; return chain; };
        const one = async () => (writing && state.update ? state.update : {
          data: table === "academy_memberships" ? (state.role ? { role: state.role } : null) : state.single[table] ?? null, error: null,
        });
        chain.maybeSingle = one;
        chain.single = one;
        chain.then = (resolve: (value: unknown) => unknown) => {
          const all = state.rows[table] ?? [];
          return resolve({ data: range ? all.slice(range[0], range[1] + 1) : all, error: null, count: state.count[table] ?? null });
        };
        return chain;
      },
    },
  },
  cookieAuthority: async () => null,
}));

import * as students from "@/lib/api/adapters/v1/academies/[academyId]/students/handler.server";
import * as groups from "@/lib/api/adapters/v1/academies/[academyId]/groups/handler.server";

const auth = { authorization: "Bearer aaa.bbb.ccc" };
const url = (path: string) => `http://app.edra.localhost:3000/api/v1/academies/${ACADEMY}${path}`;
const send = (method: string, path: string, body: unknown) => new Request(url(path), { method, headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify(body) });
const get = (path: string) => new Request(url(path), { headers: auth });
const p = { academyId: ACADEMY, recordId: RECORD };
const rpcCalled = (name: string) => state.calls.some((c) => c[0] === "rpc" && c[1] === name);
const dbError = (message: string) => ({ data: null, error: { code: "P0001", message } });

const listRow = {
  id: RECORD, academy_student_profile_id: "p1", full_name: "Laila Hassan", student_phone: "+201000000001", parent_phone: "+201000000002",
  level_id: "g10", level_name: "Grade 10", track_id: null, track_name: null, primary_group_id: GROUP, group_name: "10 A",
  participation_type: "in_person", archived_at: null, created_at: "x", updated_at: "x", version: 3, online_account: "connected",
  manually_suspended: false, suspension_revision: 0, account_name: null, label_ids: [],
};
const record = {
  id: RECORD, academy_id: ACADEMY, academic_year_id: YEAR, academy_student_profile_id: "p1", full_name: "Laila Hassan",
  student_phone: "+201000000001", parent_phone: "+201000000002", level_id: "g10", track_id: null, primary_group_id: GROUP,
  participation_type: "in_person", archived_at: null, created_at: "x", updated_at: "x", version: 3,
};
const body = { academic_year_id: YEAR, full_name: "Laila Hassan", student_phone: "01000000001", parent_phone: "01000000002", level_id: "g10", participation_type: "in_person" };

beforeEach(() => {
  state.role = "instructor";
  state.single = { academic_years: { id: YEAR, start_year: 2026, closed_at: null }, annual_student_records: record, global_levels: { name: "Grade 10" }, groups: { name: "10 A" } };
  state.rows = {};
  state.count = { annual_student_records: 40 };
  state.rpc = {
    get_student_access_suspension: { data: { connected: true, suspended: false, revision: 2, latest: null }, error: null },
    get_student_standing: { data: null, error: null },
    get_student_code_settings: { data: { enabled: true, defaultPattern: null, version: 1, levels: [] }, error: null },
    get_student_code_state: { data: { code: "4102", version: 1 }, error: null },
  };
  state.update = null;
  state.calls = [];
});

describe("student directory and record", () => {
  it("lists the open year with the web filters and phone numbers", async () => {
    state.rpc.list_student_records = { data: { rows: [listRow], total: 1 }, error: null };
    const response = await students.students.GET(get("/students?q=lai&status=all&type=in_person&page=1&size=50"), p);
    expect(response.status).toBe(200);
    const json = await response.json();
    expect(json).toMatchObject({ academic_year_id: YEAR, total: 1, year_total: 40, page: 1, size: 50, students: [{ id: RECORD, full_name: "Laila Hassan", group_name: "10 A", version: 3 }] });
    expect(json).toMatchObject({ students: [{ student_phone: "+201000000001", parent_phone: "+201000000002" }] });
    const call = state.calls.find((c) => c[1] === "list_student_records")!;
    expect(call[2]).toMatchObject({ p_academy_id: ACADEMY, p_academic_year_id: YEAR, p_search: "lai", p_status: "all", p_participation_type: "in_person", p_page_index: 0, p_page_size: 50 });
  });

  it("rejects bad list parameters and non-members", async () => {
    expect((await students.students.GET(get("/students?size=7"), p)).status).toBe(400);
    expect((await students.students.GET(get("/students?track=" + GROUP), p)).status).toBe(400);
    state.role = null;
    expect((await students.students.GET(get("/students"), p)).status).toBe(403);
  });

  it("reads one record with contacts, the current code, access state and the caller's permissions", async () => {
    const json = await (await students.record.GET(get(`/students/${RECORD}`), p)).json();
    expect(json).toMatchObject({
      id: RECORD, student_phone: "+201000000001", group_name: "10 A", version: 3, student_codes: { enabled: true, code: "4102" },
      suspension_revision: 2, academic_year: { id: YEAR, closed: false },
      actions: { edit_contact: true, edit_placement: false, archive: false, suspend: false, manage_parent_report_link: false },
    });
  });

  it("hides the code while the academy doesn't use codes, and 404s a record of another academy", async () => {
    state.rpc.get_student_code_settings = { data: { enabled: false, defaultPattern: null, version: 1, levels: [] }, error: null };
    expect((await (await students.record.GET(get(`/students/${RECORD}`), p)).json()).student_codes).toEqual({ enabled: false, code: null });
    state.single.annual_student_records = null;
    expect((await students.record.GET(get(`/students/${RECORD}`), p)).status).toBe(404);
    expect((await students.attendance.GET(get(`/students/${RECORD}/attendance`), p)).status).toBe(404);
  });

  it("summarises the whole official year and pages the sessions", async () => {
    state.rows.counted_attendance = [
      { session_id: "s1", session_started_at: "2026-12-10", status: "present", mandatory: true, schedule_id: null, origin: "expected" },
      { session_id: "s2", session_started_at: "2026-12-09", status: "absent", mandatory: true, schedule_id: null, origin: "expected" },
      { session_id: "s3", session_started_at: "2026-12-08", status: "late", mandatory: false, schedule_id: null, origin: "eligible" },
    ];
    state.rows.sessions = [{ id: "s2", schedule_title: "Algebra" }];
    const json = await (await students.attendance.GET(get(`/students/${RECORD}/attendance?limit=1&offset=1`), p)).json();
    expect(json.summary).toEqual({ present: 1, late: 0, absent: 1, excused: 0, unknown: 0, rate: 50 });
    expect(json).toMatchObject({ total: 3, limit: 1, offset: 1, sessions: [{ session_id: "s2", title: "Algebra", status: "absent" }] });
    expect(state.calls).toContainEqual(["counted_attendance", "eq", "academic_year_id", YEAR]);
  });

  it("passes the web history RPCs through with private marking separate from the announced result", async () => {
    state.rpc.staff_student_assessments = { data: { total: 1, items: [{ id: "a1", title: "Quadratics", kind: "assignment", work: "submitted", complete: true, score: "7", maximum: "10", publicationState: "pending_corrections", publication: { total: "6", max_score: "10", published_at: "x" } }] }, error: null };
    const json = await (await students.assessments.GET(get(`/students/${RECORD}/assessments?offset=0`), p)).json();
    expect(json.items[0]).toMatchObject({ score: "7", publication: { total: "6" }, publication_state: "pending_corrections" });
    expect((await students.assessments.GET(get(`/students/${RECORD}/assessments?offset=-1`), p)).status).toBe(400);
  });

  it("pages the assessment history by limit and passes counts, needs action and announce versions through", async () => {
    const item = { id: "e1", title: "Midterm", kind: "exam", work: "submitted", complete: true, score: "18", maximum: "20", publicationState: "unpublished", publication: null, action: "announce", version: 3, scoringRevision: 2 };
    state.rpc.staff_student_assessments = { data: { total: 30, counts: { mark: 0, announce: 1, announced: 4 }, needsAction: [item], items: [item] }, error: null };
    const json = await (await students.assessments.GET(get(`/students/${RECORD}/assessments?offset=0&limit=8`), p)).json();
    expect(state.calls.find((c) => c[1] === "staff_student_assessments")![2]).toMatchObject({ p_offset: 0, p_limit: 8 });
    expect(json).toMatchObject({ counts: { announce: 1 }, needs_action: [{ action: "announce", version: 3, scoring_revision: 2 }], items: [{ id: "e1" }] });
    expect((await students.assessments.GET(get(`/students/${RECORD}/assessments?limit=51`), p)).status).toBe(400);
  });
});

describe("student commands", () => {
  it("creates through the web command and reports a duplicate phone", async () => {
    state.rpc.create_student_record = { data: [{ id: RECORD, version: 1 }], error: null };
    const created = await students.students.POST(send("POST", "/students", body), p);
    expect(created.status).toBe(201);
    expect(await created.json()).toEqual({ id: RECORD, version: 1 });
    state.rpc.create_student_record = dbError("duplicate_student_phone");
    const duplicate = await students.students.POST(send("POST", "/students", body), p);
    expect(duplicate.status).toBe(409);
    expect((await duplicate.json()).error).toMatchObject({ code: "DUPLICATE_STUDENT_PHONE", details: { fields: { student_phone: expect.any(String) } } });
  });

  it("refuses a stale edit without writing anything else", async () => {
    state.rpc.update_student_record = dbError("stale_record");
    const response = await students.record.PATCH(send("PATCH", `/students/${RECORD}`, { ...body, expected_version: 2 }), p);
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe("STALE_RECORD");
    const call = state.calls.find((c) => c[1] === "update_student_record")!;
    expect(call[2]).toMatchObject({ p_record_id: RECORD, p_expected_version: 2, p_academy_id: ACADEMY });
    expect((await students.record.PATCH(send("PATCH", `/students/${RECORD}`, body), p)).status).toBe(400);
  });

  it("keeps placement, archive, group and suspension changes to managers", async () => {
    const records = [{ id: RECORD, version: 3 }];
    expect((await students.archive.POST(send("POST", "/students/archive", { academic_year_id: YEAR, records, archived: true }), p)).status).toBe(403);
    expect((await students.group.POST(send("POST", "/students/group", { academic_year_id: YEAR, records, group_id: GROUP }), p)).status).toBe(403);
    expect((await students.suspension.POST(send("POST", "/students/suspension", { records: [{ id: RECORD, revision: 2 }], suspended: true }), p)).status).toBe(403);
    expect((await students.reportLink.GET(get(`/students/${RECORD}/parent-report/link`), p)).status).toBe(403);
    expect(["set_student_records_archived", "set_student_records_group", "set_student_access_suspension", "get_parent_report_link"].some(rpcCalled)).toBe(false);
  });

  it("moves records all-or-nothing and reports conflicts explicitly", async () => {
    state.role = "admin";
    const records = [{ id: RECORD, version: 3 }];
    state.rpc.set_student_records_group = { data: { changed: [{ id: RECORD, version: 4 }], unchanged: [] }, error: null };
    const moved = await students.group.POST(send("POST", "/students/group", { academic_year_id: YEAR, records, group_id: GROUP }), p);
    expect(await moved.json()).toEqual({ changed: [{ id: RECORD, version: 4 }], unchanged: [] });
    state.rpc.set_student_records_group = dbError("stale_record");
    expect((await students.group.POST(send("POST", "/students/group", { academic_year_id: YEAR, records, group_id: GROUP }), p)).status).toBe(409);
    state.rpc.set_student_records_group = dbError("incompatible_selection");
    expect((await students.group.POST(send("POST", "/students/group", { academic_year_id: YEAR, records, group_id: null }), p)).status).toBe(422);
  });

  it("rejects a stale suspension so a delayed retry can't undo a newer change", async () => {
    state.role = "owner";
    state.rpc.set_student_access_suspension = dbError("stale_suspension");
    const response = await students.suspension.POST(send("POST", "/students/suspension", { records: [{ id: RECORD, revision: 1 }], suspended: false, reason: "Paid" }), p);
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe("STALE_SUSPENSION");
  });

  it("lets every staff role preview the parent report, and managers replace the private link", async () => {
    state.rpc.get_staff_parent_report = { data: null, error: dbError("not_found").error };
    expect((await students.parentReport.GET(get(`/students/${RECORD}/parent-report`), p)).status).toBe(404);
    expect(rpcCalled("get_staff_parent_report")).toBe(true);
    state.role = "head_admin";
    expect((await students.reportLink.POST(send("POST", `/students/${RECORD}/parent-report/link`, { action: "revoke" }), p)).status).toBe(400);
  });

  it("requires a bearer token", async () => {
    expect((await students.students.POST(new Request(url("/students"), { method: "POST", body: "{}" }), p)).status).toBe(401);
  });
});

describe("group commands", () => {
  const groupBody = { name: "10 C", level_id: "g10", capacity: 28 };

  it("keeps group management to managers", async () => {
    const response = await groups.POST(send("POST", "/groups", groupBody), { academyId: ACADEMY });
    expect(response.status).toBe(403);
    expect(state.calls.some((c) => c[0] === "groups" && c[1] === "insert")).toBe(false);
  });

  it("creates in the open year and returns the version for edits", async () => {
    state.role = "admin";
    state.update = { data: { id: GROUP, updated_at: "2026-12-14T10:00:00Z" }, error: null };
    const response = await groups.POST(send("POST", "/groups", groupBody), { academyId: ACADEMY });
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ id: GROUP, updated_at: "2026-12-14T10:00:00Z" });
  });

  it("refuses an edit of a group changed since it was read", async () => {
    state.role = "owner";
    state.update = { data: null, error: null };
    state.single.groups = { id: GROUP };
    const response = await groups.PATCH_ONE(send("PATCH", `/groups/${GROUP}`, { ...groupBody, expected_updated_at: "2026-12-01T00:00:00Z" }), { academyId: ACADEMY, groupId: GROUP });
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe("STALE_RECORD");
    expect(state.calls).toContainEqual(["groups", "eq", "updated_at", "2026-12-01T00:00:00Z"]);
    expect((await groups.PATCH_ONE(send("PATCH", `/groups/${GROUP}`, groupBody), { academyId: ACADEMY, groupId: GROUP })).status).toBe(400);
  });

  it("reports a group in use and a taken name", async () => {
    state.role = "admin";
    state.update = { data: null, error: { code: "P0001", message: "Group has student records and cannot change program or be archived" } };
    expect((await (await groups.ARCHIVE(send("POST", `/groups/${GROUP}/archive`, {}), { academyId: ACADEMY, groupId: GROUP })).json()).error.code).toBe("GROUP_IN_USE");
    state.update = { data: null, error: { code: "23505", message: "duplicate" } };
    expect((await (await groups.RESTORE(send("POST", `/groups/${GROUP}/restore`, {}), { academyId: ACADEMY, groupId: GROUP })).json()).error.code).toBe("GROUP_NAME_TAKEN");
  });
});
