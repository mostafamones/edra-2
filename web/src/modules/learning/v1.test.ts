import { beforeEach, describe, expect, it, vi } from "vitest";

import { ARTWORK_IDS } from "@/lib/artwork/schema";

vi.mock("@tanstack/react-start/server-only", () => ({}));
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), staff: false as boolean }));
vi.mock("@/lib/supabase/authority", () => ({
  cookieAuthority: async () => { throw new Error("cookie authority must not be used by the bearer API"); },
  bearerAuthority: async (token: string) => token === "aaa.bbb.ccc" ? {
    userId: "user-1",
    db: {
      rpc: async (name: string, args?: unknown) => {
        if (name === "consume_api_quota") return { data: { allowed: true }, error: null };
        if (name === "is_staff_account") return { data: mocks.staff, error: null };
        return mocks.rpc(name, args);
      },
    },
  } : null,
}));

const v1 = await import("./v1");

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ACADEMY = id(1), PAUSED = id(2), UNIT = id(100), SECTION = id(101), LESSON = id(10), ITEM = id(20), DOC = id(21), WORK = id(22);
const ART = ARTWORK_IDS[0];
const academies = [
  { id: ACADEMY, name: "Newton", slug: "newton", icon: "atom", access: "active", participationType: "online_only" },
  { id: PAUSED, name: "Atlas", slug: "atlas", icon: "atom", access: "suspended", participationType: "in_person" },
];
const path = [{ id: UNIT, name: "Circular motion" }, { id: SECTION, name: "Centripetal motion" }];
const curriculumLesson = {
  id: LESSON, title: "Centripetal force", path, publishedAt: "2026-12-01T10:00:00Z", upcoming: null,
  access: { status: "active", expiresAt: "2026-12-20T10:00:00Z", grantId: id(900) },
  progress: { completed: 0, total: 2, items: [{ itemId: ITEM, completed: false, watchedSeconds: 30, positionSeconds: 30, durationSeconds: 600 }] },
  blocker: null,
};
const curriculum = (overrides: Record<string, unknown> = {}) => ({
  lessons: [curriculumLesson, { id: id(11), title: "Applications", path: [path[0]], upcoming: { scheduledFor: "2026-12-30T08:00:00Z" } }],
  total: 2, hasMore: false, resume: { id: LESSON, at: "2026-12-10T10:00:00Z", expand: [UNIT, SECTION] }, spotlight: null, ...overrides,
});
const artwork = { academy: { artwork: ART, color: null }, sections: [{ id: UNIT, artwork: ART, color: null }], lessons: [] };
const detail = {
  id: LESSON, title: "Centripetal force", description: "", accessDays: 7, access: curriculumLesson.access, extensionAvailable: true,
  couponType: "Regular", prerequisitesMet: true, progress: curriculumLesson.progress,
  prerequisites: [{ lessonId: id(9), kind: "access", assessmentId: null, lessonTitle: "Angular motion", title: "Previously unlocked", submitted: true }],
  items: [
    { id: ITEM, kind: "explanation", title: "Explanation", available: true, assessmentKind: null, assetId: id(700), playbackId: "secret-playback" },
    { id: DOC, kind: "document", title: "Worksheet", available: true, assessmentKind: null, storagePath: "private/doc.pdf" },
    { id: WORK, kind: "assessment", title: "Homework", available: false, assessmentKind: "assignment", assessmentId: id(30) },
  ],
};
const place = { path, next: { id: id(12), title: "Next" }, blocker: null };

type Answer = { data?: unknown; error?: { message: string; code?: string } | null };
function database(answers: Record<string, Answer | ((args: Record<string, unknown>) => Answer)>) {
  mocks.rpc.mockImplementation(async (name: string, args: Record<string, unknown>) => {
    const answer = answers[name];
    if (!answer) throw new Error(`unexpected rpc ${name}`);
    const value = typeof answer === "function" ? answer(args) : answer;
    return { data: value.data ?? null, error: value.error ?? null };
  });
}
const auth = { authorization: "Bearer aaa.bbb.ccc" };
const get = (url: string, headers: Record<string, string> = auth) => new Request(`http://edra.localhost:3000${url}`, { headers });
const body = async (response: Response) => ({ status: response.status, json: await response.json() });
const calls = (name: string) => mocks.rpc.mock.calls.filter(([called]) => called === name).map(([, args]) => args);

beforeEach(() => {
  vi.clearAllMocks();
  mocks.staff = false;
});

describe("GET /api/v1/student/lessons", () => {
  it("returns units per academy in the requested scope and reports academies that cannot learn now", async () => {
    database({ list_my_student_academies: { data: academies }, list_my_lesson_curriculum: { data: curriculum() }, list_my_curriculum_artwork: { data: artwork } });
    const { status, json } = await body(await v1.library.GET(get("/api/v1/student/lessons?show=all")));
    expect(status).toBe(200);
    expect(json.scope).toBe("all");
    expect(json.academies).toEqual([
      { id: ACADEMY, name: "Newton", slug: "newton", access: "active", status: "ok", artwork: { id: ART, color: null }, truncated: false, entries: [
        { kind: "unit", id: UNIT, title: "Circular motion", artwork: { id: ART, color: null }, lessons: { completed: 0, total: 1, upcoming: 1 }, continue_lesson_id: LESSON },
      ] },
      { id: PAUSED, name: "Atlas", slug: "atlas", access: "suspended", status: "unavailable", artwork: null, truncated: false, entries: [] },
    ]);
    // Only the active academy is read, as the caller, in the requested scope.
    expect(calls("list_my_lesson_curriculum")).toEqual([{ p_academy_id: ACADEMY, p_scope: "all", p_search: "", p_offset: 0, p_limit: 100 }]);
    expect(calls("list_my_curriculum_artwork")).toEqual([{ p_academy_id: ACADEMY, p_scope: "all" }]);
  });

  it("defaults to My lessons, filters by academy and reads every page", async () => {
    database({
      list_my_student_academies: { data: academies },
      list_my_lesson_curriculum: (args) => ({ data: curriculum({ hasMore: args.p_offset === 0, lessons: args.p_offset === 0 ? [curriculumLesson] : [] }) }),
      list_my_curriculum_artwork: { error: { message: "boom" } },
    });
    const { json } = await body(await v1.library.GET(get(`/api/v1/student/lessons?academy_id=${ACADEMY}`)));
    expect(json.scope).toBe("mine");
    expect(json.academies).toHaveLength(1);
    expect(json.academies[0]).toMatchObject({ status: "ok", artwork: null, entries: [{ id: UNIT, artwork: null, lessons: { total: 1 } }] });
    expect(calls("list_my_lesson_curriculum").map((args) => (args as { p_offset: number }).p_offset)).toEqual([0, 100]);
  });

  it("flags a curriculum larger than the page cap", async () => {
    database({ list_my_student_academies: { data: [academies[0]] }, list_my_lesson_curriculum: { data: curriculum({ hasMore: true }) }, list_my_curriculum_artwork: { data: artwork } });
    const { json } = await body(await v1.library.GET(get("/api/v1/student/lessons")));
    expect(json.academies[0].truncated).toBe(true);
    expect(calls("list_my_lesson_curriculum")).toHaveLength(20);
  });

  it("keeps other academies usable when one refuses or fails", async () => {
    database({
      list_my_student_academies: { data: [academies[0], { ...academies[1], id: id(3), access: "active" }] },
      list_my_lesson_curriculum: (args) => args.p_academy_id === ACADEMY ? { error: { message: "student_unavailable" } } : { error: { message: "timeout" } },
      list_my_curriculum_artwork: { data: artwork },
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { status, json } = await body(await v1.library.GET(get("/api/v1/student/lessons")));
    expect(status).toBe(200);
    expect(json.academies.map((group: { status: string }) => group.status)).toEqual(["unavailable", "failed"]);
  });

  it("rejects bad parameters, unknown academies, missing or mixed credentials and staff accounts", async () => {
    database({ list_my_student_academies: { data: academies } });
    expect((await body(await v1.library.GET(get("/api/v1/student/lessons?show=everything")))).json.error.code).toBe("INVALID_REQUEST");
    expect((await body(await v1.library.GET(get("/api/v1/student/lessons?academy_id=nope")))).json.error.code).toBe("INVALID_REQUEST");
    expect((await body(await v1.library.GET(get(`/api/v1/student/lessons?academy_id=${id(99)}`)))).status).toBe(404);
    expect((await body(await v1.library.GET(get("/api/v1/student/lessons", {})))).json.error.code).toBe("UNAUTHENTICATED");
    expect((await body(await v1.library.GET(get("/api/v1/student/lessons", { ...auth, cookie: "edra-auth-v1=x" })))).json.error.code).toBe("AMBIGUOUS_AUTHENTICATION");
    mocks.staff = true;
    expect((await body(await v1.library.GET(get("/api/v1/student/lessons")))).json.error.code).toBe("STUDENT_ACCOUNT_REQUIRED");
    expect(calls("list_my_lesson_curriculum")).toHaveLength(0);
  });
});

describe("GET /api/v1/student/academies/{academyId}/units/{unitId}", () => {
  const unitUrl = (academy = ACADEMY, unit = UNIT, query = "") => get(`/api/v1/student/academies/${academy}/units/${unit}${query}`);
  const params = (academyId = ACADEMY, unitId = UNIT) => ({ academyId, unitId });

  it("cannot establish a missing unit from an incomplete read", async () => {
    database({
      list_my_student_academies: { data: academies },
      get_my_curriculum_unit: { error: { code: "PGRST202", message: "missing" } },
      list_my_lesson_curriculum: { data: curriculum({ total: 3 }) },
      list_my_curriculum_artwork: { data: artwork },
    });
    expect((await v1.unit.GET(unitUrl(ACADEMY, id(99)), params(ACADEMY, id(99)))).status).toBe(503);
  });

  it("returns the banner, nested sections and lesson states in one RPC via get_my_curriculum_unit", async () => {
    database({ list_my_student_academies: { data: academies }, get_my_curriculum_unit: { data: curriculum() }, list_my_curriculum_artwork: { data: artwork } });
    const { status, json } = await body(await v1.unit.GET(unitUrl(), params()));
    expect(status).toBe(200);
    expect(calls("get_my_curriculum_unit")).toEqual([{ p_academy_id: ACADEMY, p_unit_id: UNIT, p_scope: "mine" }]);
    expect(calls("list_my_lesson_curriculum")).toHaveLength(0);
    expect(json).toMatchObject({
      scope: "mine", truncated: false, expand: [SECTION],
      academy: { id: ACADEMY, name: "Newton", artwork: { id: ART, color: null } },
      unit: { id: UNIT, title: "Circular motion", lessons: { completed: 0, total: 1, upcoming: 1 }, continue_lesson_id: LESSON },
    });
    expect(json.children[0]).toMatchObject({ kind: "section", id: SECTION, title: "Centripetal motion", lessons: { completed: 0, total: 1, upcoming: 0 } });
    expect(json.children[0].children[0]).toEqual({
      kind: "lesson", id: LESSON, title: "Centripetal force", state: "resume", lock_reason: null, blocker: null,
      access: { status: "active", expires_at: "2026-12-20T10:00:00Z" }, progress: { completed: 0, total: 2 },
      published_at: "2026-12-01T10:00:00Z", scheduled_for: null, artwork: { id: ART, color: null }, continue: true,
    });
    expect(json.children[1]).toMatchObject({ kind: "lesson", state: "upcoming", access: null, progress: null, scheduled_for: "2026-12-30T08:00:00Z" });
  });

  it("refuses suspended, unknown and unconnected academies before reading content", async () => {
    database({ list_my_student_academies: { data: academies } });
    const paused = await body(await v1.unit.GET(unitUrl(PAUSED), params(PAUSED)));
    expect([paused.status, paused.json.error.code, paused.json.error.details]).toEqual([403, "LEARNING_UNAVAILABLE", { reason: "suspended" }]);
    expect((await body(await v1.unit.GET(unitUrl(id(99)), params(id(99))))).status).toBe(404);
    expect((await body(await v1.unit.GET(unitUrl("x"), params("x")))).status).toBe(404);
    expect(calls("get_my_curriculum_unit")).toHaveLength(0);
    expect(calls("list_my_lesson_curriculum")).toHaveLength(0);
  });

  it("answers 404 for a unit with nothing visible and maps a database refusal", async () => {
    database({ list_my_student_academies: { data: academies }, get_my_curriculum_unit: { data: curriculum() }, list_my_curriculum_artwork: { data: artwork } });
    expect((await body(await v1.unit.GET(unitUrl(ACADEMY, SECTION), params(ACADEMY, SECTION)))).status).toBe(404);
    database({ list_my_student_academies: { data: academies }, get_my_curriculum_unit: { error: { message: "student_unavailable" } }, list_my_curriculum_artwork: { data: artwork } });
    const refused = await body(await v1.unit.GET(unitUrl(), params()));
    expect([refused.status, refused.json.error.details]).toEqual([403, { reason: "unavailable" }]);
    expect((await body(await v1.unit.GET(unitUrl(ACADEMY, UNIT, "?show=x"), params()))).status).toBe(400);
  });
});

describe("GET /api/v1/student/academies/{academyId}/lessons/{lessonId}", () => {
  const lessonUrl = (lesson = LESSON) => get(`/api/v1/student/academies/${ACADEMY}/lessons/${lesson}`);
  const params = (lessonId = LESSON) => ({ academyId: ACADEMY, lessonId });

  it("returns material and related work metadata without playback ids or storage paths", async () => {
    database({ list_my_student_academies: { data: academies }, get_my_content_lesson: { data: detail }, get_my_lesson_place: { data: place } });
    const response = await v1.lesson.GET(lessonUrl(), params());
    const text = await response.clone().text();
    expect(text).not.toContain("secret-playback");
    expect(text).not.toContain("private/doc.pdf");
    expect(text).not.toContain("asset_id");
    const { status, json } = await body(response);
    expect(status).toBe(200);
    expect(json.lesson).toMatchObject({
      id: LESSON, state: "resume", lock_reason: null, access: { status: "active", expires_at: "2026-12-20T10:00:00Z" }, extension_available: true,
      prerequisites_met: true, prerequisites: [{ kind: "access", lesson_id: id(9), lesson_title: "Angular motion", assessment_id: null, title: "Previously unlocked", satisfied: true }],
    });
    expect(json.lesson.access).not.toHaveProperty("grant_id");
    expect(json.lesson.items).toEqual([
      { id: ITEM, kind: "explanation", title: "Explanation", available: true, assessment_kind: null, assessment_id: null,
        progress: { completed: false, watched_seconds: 30, duration_seconds: 600, position_seconds: 30 } },
      { id: DOC, kind: "document", title: "Worksheet", available: true, assessment_kind: null, assessment_id: null, progress: null },
      { id: WORK, kind: "assessment", title: "Homework", available: false, assessment_kind: "assignment", assessment_id: id(30), progress: null },
    ]);
    expect(json.place).toEqual({ path: [{ id: UNIT, title: "Circular motion" }, { id: SECTION, title: "Centripetal motion" }], next: { id: id(12), title: "Next" } });
    expect(calls("get_my_content_lesson")).toEqual([{ p_academy_id: ACADEMY, p_lesson_id: LESSON }]);
  });

  it("hides other tracks before reading details that would report a placement error", async () => {
    database({ list_my_student_academies: { data: academies }, get_my_content_lesson: { error: { message: "student_unavailable" } }, get_my_lesson_place: { error: { message: "not_found" } } });
    expect((await v1.lesson.GET(lessonUrl(), params())).status).toBe(404);
    expect(calls("get_my_content_lesson")).toHaveLength(0);
  });

  it("retains unavailable legacy exams without a converted assessment id", async () => {
    const items = [{ ...detail.items[2], assessmentKind: "exam", assessmentId: null }];
    database({ list_my_student_academies: { data: academies }, get_my_content_lesson: { data: { ...detail, items } }, get_my_lesson_place: { data: place } });
    const { json } = await body(await v1.lesson.GET(lessonUrl(), params()));
    expect(json.lesson.items).toMatchObject([{ available: false, assessment_kind: "exam", assessment_id: null }]);
  });

  it("locks an active lesson behind an earlier required lesson", async () => {
    database({ list_my_student_academies: { data: academies }, get_my_content_lesson: { data: detail }, get_my_lesson_place: { data: { ...place, blocker: {} } } });
    const { json } = await body(await v1.lesson.GET(lessonUrl(), params()));
    expect(json.lesson).toMatchObject({ state: "locked", lock_reason: "lesson_order", blocker: { lesson_id: null, title: null } });
  });

  it("answers 404 for lessons the student cannot see and 503 for outages", async () => {
    database({ list_my_student_academies: { data: academies }, get_my_content_lesson: { error: { message: "content_unavailable" } }, get_my_lesson_place: { error: { message: "not_found" } } });
    expect((await body(await v1.lesson.GET(lessonUrl(), params()))).status).toBe(404);
    expect((await body(await v1.lesson.GET(lessonUrl("x"), params("x")))).status).toBe(404);
    database({ list_my_student_academies: { data: academies }, get_my_content_lesson: { data: detail }, get_my_lesson_place: { error: { message: "timeout" } } });
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await body(await v1.lesson.GET(lessonUrl(), params()))).status).toBe(503);
  });
});
