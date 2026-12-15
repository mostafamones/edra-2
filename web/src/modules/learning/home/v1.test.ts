import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start/server-only", () => ({}));
const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  staff: false as boolean,
  profile: vi.fn(),
  notes: vi.fn(),
  curriculum: vi.fn(),
  db: null as unknown,
}));
vi.mock("@/lib/supabase/authority", () => ({
  bearerAuthority: async (token: string) => {
    if (token !== "aaa.bbb.ccc") return null;
    const db = {
      rpc: async (name: string, args?: unknown) => {
        if (name === "consume_api_quota") return { data: { allowed: true }, error: null };
        if (name === "is_staff_account") return { data: mocks.staff, error: null };
        return mocks.rpc(name, args);
      },
    };
    mocks.db = db;
    return { userId: "user-1", db };
  },
}));
// The cookie client must never be used by the bearer Home.
vi.mock("@/lib/supabase/server", () => ({ createClient: () => { throw new Error("cookie client used"); } }));
vi.mock("@/modules/account/server", () => ({ readOwnProfile: mocks.profile }));
vi.mock("@/modules/announcements/server", () => ({ listMyAnnouncements: mocks.notes }));
vi.mock("@/modules/content/server", async () => ({ readLessonCurriculum: mocks.curriculum, learningErrorCode: (await import("@/modules/content/access/types")).learningErrorCode }));

const { home } = await import("./v1");

const A = "8f1d2c3b-1111-4222-8333-444455556666";
const B = "9f1d2c3b-1111-4222-8333-444455556666";
const C = "af1d2c3b-1111-4222-8333-444455556666";
const UNIT = "bf1d2c3b-1111-4222-8333-444455556666";
const card = (id: string, name: string, access: string, participationType: "in_person" | "online_only" | null, studentCode: string | null = null) => ({
  academy: { id, name, slug: name.toLowerCase(), icon: "school", bannerArtwork: "physics/orbit", bannerColor: null },
  startYear: 2026, access,
  record: participationType ? { fullName: `Mona ${name}`, levelName: "First Secondary", trackName: null, groupName: "A", participationType } : null,
  studentCode,
});
let cards: unknown[] = [];
const failing = new Set<string>();
const get = (query = "", headers: Record<string, string> = { authorization: "Bearer aaa.bbb.ccc" }) =>
  home.GET(new Request(`https://edra.test/api/v1/student/home${query}`, { headers }));
const calls = () => mocks.rpc.mock.calls.map(([name, args]) => [name, (args as { p_academy_id?: string } | undefined)?.p_academy_id ?? null]);

beforeEach(() => {
  vi.clearAllMocks();
  mocks.staff = false;
  failing.clear();
  cards = [card(A, "Nile", "active", "in_person", "0101"), card(B, "Delta", "suspended", "in_person", "S-7"), card(C, "Gone", "no_current_year", null)];
  mocks.profile.mockResolvedValue({ userId: "user-1", name: "Mona", avatarUrl: null, avatarExpiresAt: null });
  mocks.notes.mockImplementation(async ({ academyId }: { academyId: string }) => ({ ok: true, data: { items: [], unread: academyId === A ? 2 : 1 } }));
  mocks.curriculum.mockResolvedValue({
    lessons: [{ id: "l1", title: "Vectors", path: [{ id: UNIT, name: "Forces" }], publishedAt: "x", access: { status: "active", expiresAt: null, grantId: null }, blocker: null, upcoming: null,
      progress: { completed: 1, total: 3, items: [{ completed: true }, { completed: false }, { completed: false }] } }],
    total: 1, hasMore: false, resume: { id: "l1", at: "2026-12-15T08:00:00Z", expand: [] }, spotlight: null,
  });
  mocks.rpc.mockImplementation(async (name: string, args?: { p_academy_id?: string }) => {
    if (failing.has(`${name}:${args?.p_academy_id}`)) return { data: null, error: { message: "boom" } };
    switch (name) {
      case "list_my_student_cards": return { data: cards, error: null };
      case "list_my_curriculum_units": return { data: [{ id: UNIT, name: "Forces", artwork: "physics/atom", artworkColor: "#112233" }], error: null };
      case "list_my_classes": return { data: { sessions: [], planned: [] }, error: null };
      case "list_my_assessment_dates": return { data: { assignments: [], exams: [] }, error: null };
      case "list_my_results": return { data: { items: [] }, error: null };
      case "list_my_attendance": return { data: { items: [] }, error: null };
      default: throw new Error(`unexpected rpc ${name}`);
    }
  });
});

describe("GET /api/v1/student/home authentication", () => {
  it("requires a student bearer session without cookies", async () => {
    expect((await get("", {})).status).toBe(401);
    const mixed = await get("", { authorization: "Bearer aaa.bbb.ccc", cookie: "edra-auth-v1=x" });
    expect((await mixed.json()).error.code).toBe("AMBIGUOUS_AUTHENTICATION");
    mocks.staff = true;
    const staff = await get();
    expect([staff.status, (await staff.json()).error.code]).toEqual([403, "STUDENT_ACCOUNT_REQUIRED"]);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("rejects unknown parameters, malformed ids and academies the caller is not connected to", async () => {
    expect((await (await get("?student_id=x")).json()).error.code).toBe("INVALID_REQUEST");
    expect((await (await get("?academy_id=nile")).json()).error.code).toBe("INVALID_REQUEST");
    const foreign = await get("?academy_id=cf1d2c3b-1111-4222-8333-444455556666");
    expect([foreign.status, (await foreign.json()).error.code]).toEqual([404, "NOT_FOUND"]);
    expect(calls()).toEqual([["list_my_student_cards", null]]);
    expect(mocks.curriculum).not.toHaveBeenCalled();
  });

  it("answers 503 when the academy cards cannot be read", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: "down" } });
    expect((await get()).status).toBe(503);
  });
});

describe("GET /api/v1/student/home", () => {
  it("serves All academies with per-academy restrictions, reading only what each access state allows", async () => {
    const response = await get();
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.scope).toEqual({ academy_id: null });
    expect(body.time_zone).toBe("Africa/Cairo");
    expect(body.account).toEqual({ name: "Mona", avatar_url: null, avatar_expires_at: null });
    expect(body.notifications).toEqual({ unread: 3 });
    expect(body.academies.map((academy: { id: string; access: string; allowed: unknown; has_student_code: boolean }) => [academy.id, academy.access, academy.allowed, academy.has_student_code])).toEqual([
      [A, "active", { learning: true, work: true, records: true, id: true }, true],
      [B, "suspended", { learning: false, work: false, records: true, id: true }, true],
      [C, "no_current_year", { learning: false, work: false, records: false, id: false }, false],
    ]);
    expect(JSON.stringify(body)).not.toContain("0101");
    expect(body.continue_learning).toEqual([{ academy_id: A, unit: { id: UNIT, name: "Forces", artwork: "physics/atom", artwork_color: "#112233" },
      lesson: { id: "l1", title: "Vectors" }, progress: { completed: 1, total: 3 }, last_active_at: "2026-12-15T08:00:00Z" }]);
    expect(body.records).toEqual({ results: { count: 0, latest: null }, attendance: { attended: 0, total: 0, counts: { present: 0, late: 0, absent: 0, excused: 0 }, last_class_at: null } });
    expect(body.unavailable).toEqual([]);
    // The suspended academy gets no curriculum or dated work; the academy without a record gets nothing.
    const reads = calls();
    expect(reads.filter(([, academy]) => academy === B).map(([name]) => name).sort()).toEqual(["list_my_attendance", "list_my_classes", "list_my_results"]);
    expect(reads.some(([, academy]) => academy === C)).toBe(false);
    expect(mocks.curriculum).toHaveBeenCalledTimes(1);
    expect(mocks.curriculum.mock.calls[0]).toEqual([{ academyId: A, scope: "mine", search: "", page: 0 }, expect.objectContaining({ db: mocks.db })]);
    expect(mocks.notes.mock.calls.map(([value, authority]) => [value.academyId, authority.db === mocks.db])).toEqual([[A, true], [B, true]]);
  });

  it("narrows reads to the selected academy while keeping the academy list and global unread", async () => {
    const body = await (await get(`?academy_id=${B}`)).json();
    expect(body.scope).toEqual({ academy_id: B });
    expect(body.academies).toHaveLength(3);
    expect(body.notifications.unread).toBe(3);
    expect(body.continue_learning).toEqual([]);
    expect(calls().filter(([name]) => name !== "list_my_student_cards").every(([, academy]) => academy === B)).toBe(true);
    expect(mocks.curriculum).not.toHaveBeenCalled();
  });

  it("names a failed source and keeps the rest of Home", async () => {
    failing.add(`list_my_results:${A}`);
    mocks.notes.mockImplementation(async ({ academyId }: { academyId: string }) => academyId === B ? { ok: false, code: "unavailable" } : { ok: true, data: { items: [], unread: 2 } });
    mocks.profile.mockRejectedValue(new Error("down"));
    const body = await (await get()).json();
    expect(body.unavailable).toEqual(expect.arrayContaining([
      { section: "results", academy_id: A }, { section: "notifications", academy_id: B }, { section: "account", academy_id: null },
    ]));
    expect(body.records.results).toEqual({ count: 0, latest: null });
    expect(body.continue_learning).toHaveLength(1);
    expect(body.account).toEqual({ name: null, avatar_url: null, avatar_expires_at: null });
  });

  it("treats a record lost meanwhile as empty, not a failure", async () => {
    const { readLessonCurriculum } = await import("@/modules/content/access/data");
    mocks.curriculum.mockImplementationOnce(readLessonCurriculum);
    mocks.rpc.mockImplementation(async (name: string) => name === "list_my_student_cards" ? { data: [card(A, "Nile", "active", "online_only")], error: null }
      : name === "list_my_lesson_curriculum" || name === "list_my_curriculum_units" || name === "list_my_assessment_dates" || name === "list_my_results"
        ? { data: null, error: { message: "student_unavailable" } } : { data: null, error: { message: "unexpected" } });
    const body = await (await get()).json();
    expect(calls()).toContainEqual(["list_my_lesson_curriculum", A]);
    expect(body.continue_learning).toEqual([]);
    expect(body.unavailable).toEqual([]);
    expect(body.records).toEqual({ results: { count: 0, latest: null }, attendance: null });
    expect(calls().some(([name]) => name === "list_my_classes" || name === "list_my_attendance")).toBe(false);
  });

  it("returns an empty Home for an account without academies", async () => {
    cards = [];
    const body = await (await get()).json();
    expect(body).toMatchObject({ academies: [], continue_learning: [], today: [], next_class: null, records: { results: null, attendance: null }, notifications: { unread: 0 } });
  });
});
