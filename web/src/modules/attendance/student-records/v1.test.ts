import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start/server-only", () => ({}));
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), cards: vi.fn(), staff: false }));
vi.mock("@/lib/supabase/authority", () => ({
  bearerAuthority: async (token: string) => token === "test.bearer.token" ? {
    userId: "test-student",
    db: { rpc: async (name: string, args: unknown) => {
      if (name === "consume_api_quota") return { data: { allowed: true }, error: null };
      if (name === "is_staff_account") return { data: mocks.staff, error: null };
      return mocks.rpc(name, args);
    } },
  } : null,
}));
vi.mock("@/modules/students/server", () => ({ readMyStudentCards: mocks.cards }));

const { studentAttendance } = await import("./v1");
const A = "80000000-0000-4000-8000-000000000001";
const B = "80000000-0000-4000-8000-000000000002";
const ONLINE = "80000000-0000-4000-8000-000000000003";
const FOREIGN = "80000000-0000-4000-8000-000000000004";
const ORIGINAL = "80000000-0000-4000-8000-000000000005";
const REPLACEMENT = "80000000-0000-4000-8000-000000000006";
const at = (day: number) => `2026-12-${String(day).padStart(2, "0")}T09:00:00+00:00`;
const row = (sessionId: string, day: number, status: string) => ({
  sessionId, title: `Class ${day}`, startsAt: at(day), status, mandatory: true, expected: true,
  madeUp: false, replacementFor: [],
});
const get = (query = "", headers: Record<string, string> = { authorization: "Bearer test.bearer.token" }) =>
  studentAttendance.GET(new Request(`https://edra.test/api/v1/student/attendance${query}`, { headers }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.staff = false;
  mocks.cards.mockResolvedValue([
    { academy: { id: A }, access: "active", record: { participationType: "in_person" } },
    { academy: { id: B }, access: "suspended", record: { participationType: "in_person" } },
    { academy: { id: ONLINE }, access: "active", record: { participationType: "online_only" } },
  ]);
  mocks.rpc.mockImplementation(async (_name, args) => ({
    data: args.p_academy_id === A ? [
      { ...row(ORIGINAL, 7, "absent"), madeUp: true },
      { ...row(REPLACEMENT, 12, "present"), mandatory: false, expected: false, replacementFor: [at(7)] },
      { ...row("80000000-0000-4000-8000-000000000007", 13, "present"), expected: false },
      row("80000000-0000-4000-8000-000000000008", 14, "excused"),
    ] : [row("80000000-0000-4000-8000-000000000009", 8, "late")],
    error: null,
  }));
});

describe("student attendance API", () => {
  it("uses the student bearer boundary and strict target parameters", async () => {
    expect((await get("", {})).status).toBe(401);
    expect((await get("", { authorization: "Bearer test.bearer.token", cookie: "edra-auth-v1=x" })).status).toBe(400);
    mocks.staff = true;
    expect((await get()).status).toBe(403);
    mocks.staff = false;
    expect((await get("?period=old")).status).toBe(400);
    expect((await get("?period=30_days&period=90_days")).status).toBe(400);
    expect((await get(`?session_id=${ORIGINAL}`)).status).toBe(400);
    expect((await get(`?academy_id=${A}&session_id=${ORIGINAL}&starts_at=${encodeURIComponent(at(7))}`)).status).toBe(400);
    expect((await get(`?academy_id=${A}&session_id=${ORIGINAL}&schedule_id=${REPLACEMENT}`)).status).toBe(400);
    expect((await get(`?academy_id=${FOREIGN}&session_id=${ORIGINAL}`)).status).toBe(404);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("reads official marks during suspension and preserves the original marks and mandatory counts", async () => {
    const response = await get("?period=90_days");
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.items.map((item: { status: string }) => item.status)).toEqual(["excused", "present", "present", "late", "absent"]);
    expect(body.items.at(-1)).toMatchObject({ status: "absent", made_up: true });
    expect(body.summary).toEqual({ attended: 1, expected: 2, rate: 50, counts: { present: 2, late: 1, absent: 1, excused: 1 } });
    expect(mocks.rpc.mock.calls).toEqual([
      ["list_my_student_attendance", { p_academy_id: A, p_period: "90_days" }],
      ["list_my_student_attendance", { p_academy_id: B, p_period: "90_days" }],
    ]);
  });

  it("has no rate when there are no qualifying records and withholds misleading partial totals", async () => {
    const empty = await (await get(`?academy_id=${ONLINE}`)).json();
    expect(empty).toMatchObject({ items: [], summary: { attended: 0, expected: 0, rate: null } });
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: "timeout" } });
    expect((await get()).status).toBe(503);
  });

  it("passes the exact target through the bearer RPC and strips fields outside the student contract", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: {
      sessionId: ORIGINAL, scheduleId: null, title: "Original", startsAt: at(7), endsAt: null, location: null,
      state: "ended", status: "absent", mandatory: true, instructorNote: "private",
      related: [{ ...row(REPLACEMENT, 12, "present"), relationship: "replacement" }],
      materials: [{ title: "Writing", madeUp: true, lesson: null, document: "private" }],
    }, error: null });
    const answer = await get(`?academy_id=${B}&session_id=${ORIGINAL}`);
    expect(answer.status).toBe(200);
    const body = await answer.json();
    expect(body).toMatchObject({ academy_id: B, detail: {
      status: "absent", related: [{ session_id: REPLACEMENT, relationship: "replacement" }],
      materials: [{ title: "Writing", made_up: true, lesson: null }],
    } });
    expect(mocks.rpc).toHaveBeenLastCalledWith("list_my_student_attendance", { p_academy_id: B, p_session_id: ORIGINAL });
    expect(JSON.stringify(body)).not.toContain("private");

    mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: "not_found" } });
    expect((await get(`?academy_id=${A}&schedule_id=${REPLACEMENT}&starts_at=${encodeURIComponent(at(7))}`)).status).toBe(404);
    expect(mocks.rpc).toHaveBeenLastCalledWith("list_my_student_attendance", { p_academy_id: A, p_schedule_id: REPLACEMENT, p_starts_at: at(7) });
  });
});
