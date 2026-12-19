import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start/server-only", () => ({}));
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), staff: false, revoked: false }));
vi.mock("@/lib/supabase/authority", () => ({
  bearerAuthority: async (token: string) => token === "aaa.bbb.ccc" ? {
    userId: "student",
    db: {
      rpc: async (name: string, args?: unknown) => {
        if (name === "consume_api_quota") return mocks.revoked ? { error: { code: "EDRA_SESSION_INACTIVE" } } : { data: { allowed: true } };
        if (name === "is_staff_account") return { data: mocks.staff };
        return mocks.rpc(name, args);
      },
    },
  } : null,
}));

const { results } = await import("./v1");
const a = "8f1d2c3b-1111-4222-8333-444455556666";
const b = "9f1d2c3b-1111-4222-8333-444455556666";
const u = (n: number) => `af1d2c3b-1111-4222-8333-44445555666${n}`;
const academies = [
  { id: a, name: "Newton", startsOn: "2026-09-01", access: "active" },
  { id: b, name: "Atlas", startsOn: "2026-09-01", access: "suspended" },
];
const items = [
  { id: u(1), academyId: a, kind: "exam", status: "published", title: "Light", submittedAt: "2026-12-14T19:00:00+00:00",
    publishedAt: "2026-12-14T22:30:00+00:00", correctedAt: null, total: "8.00", maxScore: "10.00", feedback: null, review: "locked", openWork: true },
  { id: u(2), academyId: a, kind: "exam", status: "pending", title: "Optics", submittedAt: "2026-12-15T07:00:00+00:00",
    review: "locked", openWork: true, privateMarks: ["should never leave the server"] },
  { id: u(3), academyId: b, kind: "assignment", status: "published", title: "Essay", submittedAt: null, publishedAt: "2026-11-15T22:01:00+00:00",
    correctedAt: "2026-12-15T07:00:00+00:00", total: "36.00", maxScore: "40.00", feedback: "Clear opening.", review: "not_applicable", openWork: false },
  { id: u(4), academyId: a, kind: "exam", status: "published", title: "Mechanics", submittedAt: null, publishedAt: "2026-11-15T21:59:00+00:00",
    correctedAt: "2026-12-15T07:00:00+00:00", total: "5.00", maxScore: "10.00", feedback: null, review: "released", openWork: true },
  { id: u(5), academyId: a, kind: "assignment", status: "published", title: "Waves", submittedAt: null, publishedAt: "2026-09-02T08:00:00+00:00",
    correctedAt: null, total: "0.00", maxScore: "20.00", feedback: null, review: "not_applicable", openWork: true },
];

const get = (query = "", headers: Record<string, string> = { authorization: "Bearer aaa.bbb.ccc" }) =>
  results.GET(new Request(`https://edra.test/api/v1/student/results${query}`, { headers }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.staff = false;
  mocks.revoked = false;
  mocks.rpc.mockImplementation(async (_name: string, args: { p_academy_id?: string }) => ({
    data: {
      today: "2026-12-15",
      academies: academies.filter((academy) => !args.p_academy_id || academy.id === args.p_academy_id),
      items: items.filter((item) => !args.p_academy_id || item.academyId === args.p_academy_id),
    },
    error: null,
  }));
});

describe("student Results bearer API", () => {
  it("uses the student bearer gate before consulting Results", async () => {
    expect((await get("", {})).status).toBe(401);
    expect((await get("", { authorization: "Bearer aaa.bbb.ccc", cookie: "edra-auth-v1=x" })).status).toBe(400);
    mocks.staff = true;
    expect((await get()).status).toBe(403);
    mocks.revoked = true;
    expect((await get()).status).toBe(401);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("rejects malformed, arbitrary, and duplicate selectors, and refuses a disconnected academy", async () => {
    for (const query of ["?period=last_week", "?kind=quiz", "?student_id=x", "?kind=exam&kind=assignment", "?academy_id=academy"]) {
      expect((await get(query)).status).toBe(400);
    }
    expect(mocks.rpc).not.toHaveBeenCalled();
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "P0001", message: "academy_not_found" } });
    expect((await get(`?academy_id=${u(9)}`)).status).toBe(404);
  });

  it("aggregates published percentages equally and dates corrections by first publication in Cairo", async () => {
    const response = await get();
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const body = await response.json();
    expect(mocks.rpc).toHaveBeenCalledWith("list_my_student_results", {});
    expect(body.window).toEqual({ from: "2026-11-16", through: "2026-12-15" });
    expect(body.summary).toEqual({ count: 2, average_percent: 85 });
    expect(body.items.map((item: { title: string; date: string; percentage: number | null }) => [item.title, item.date, item.percentage])).toEqual([
      ["Optics", "2026-12-15", null], ["Light", "2026-12-15", 80], ["Essay", "2026-11-16", 90],
    ]);
    expect(body.items[0]).not.toHaveProperty("total");
    expect(body.items[0]).not.toHaveProperty("private_marks");
    expect(body.items[2]).toMatchObject({ corrected_at: "2026-12-15T07:00:00+00:00", open_work: false, submitted_at: null, total: "36.00" });
  });

  it("combines the academy, type, and period selections, retaining explicit zeroes", async () => {
    const past90 = await (await get(`?academy_id=${a}&period=90_days&kind=exam`)).json();
    expect(past90.scope).toEqual({ academy_id: a, period: "90_days", kind: "exam" });
    expect(past90.summary).toEqual({ count: 2, average_percent: 65 });
    expect(past90.items.map((item: { title: string }) => item.title)).toEqual(["Optics", "Light", "Mechanics"]);
    expect(mocks.rpc).toHaveBeenCalledWith("list_my_student_results", { p_academy_id: a });
    const year = await (await get(`?academy_id=${a}&period=academic_year&kind=assignment`)).json();
    expect(year.window.from).toBe("2026-09-01");
    expect(year.summary).toEqual({ count: 1, average_percent: 0 });
    const empty = await (await get(`?academy_id=${b}&kind=exam`)).json();
    expect(empty.summary).toEqual({ count: 0, average_percent: null });
    expect(empty.items).toEqual([]);
  });

  it("returns an error when the authoritative read fails or a snapshot is malformed", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: "lookup failed" } });
    expect((await get()).status).toBe(503);
    mocks.rpc.mockResolvedValueOnce({ data: { items: [] }, error: null });
    expect((await get()).status).toBe(503);
  });
});
