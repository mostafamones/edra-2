import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start/server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  staff: false,
  revoked: false,
  academies: [] as { id: string; name: string; slug: string; access: string }[],
  readLessonCurriculum: vi.fn(),
  readCurriculumArtwork: vi.fn(),
  listMyAssignments: vi.fn(),
  listMyExams: vi.fn(),
  searchStudentSharedNotes: vi.fn(),
}));

vi.mock("@/lib/supabase/authority", () => ({
  bearerAuthority: async (token: string) =>
    token === "aaa.bbb.ccc"
      ? {
          userId: "student-1",
          db: {
            rpc: async (name: string) => {
              if (name === "consume_api_quota") {
                return mocks.revoked ? { error: { code: "EDRA_SESSION_INACTIVE" } } : { data: { allowed: true } };
              }
              if (name === "is_staff_account") return { data: mocks.staff };
              return { data: null, error: null };
            },
          },
        }
      : null,
}));

vi.mock("@/modules/students/server", () => ({
  readStudentAcademies: async () => mocks.academies,
}));

vi.mock("@/modules/content/server", () => ({
  learningErrorCode: () => null,
  readLessonCurriculum: (...args: unknown[]) => mocks.readLessonCurriculum(...args),
  readCurriculumArtwork: (...args: unknown[]) => mocks.readCurriculumArtwork(...args),
}));

vi.mock("@/modules/assignments/server", () => ({
  listMyAssignments: (...args: unknown[]) => mocks.listMyAssignments(...args),
}));

vi.mock("@/modules/exams/server", () => ({
  STUDENT_EXAM_PAGE_SIZE: 20,
  listMyExams: (...args: unknown[]) => mocks.listMyExams(...args),
}));

vi.mock("@/modules/notes/student.server", () => ({
  searchStudentSharedNotes: (...args: unknown[]) => mocks.searchStudentSharedNotes(...args),
}));

const { search } = await import("./v1");

const A1 = "8f1d2c3b-1111-4222-8333-444455556666";
const A2 = "9f1d2c3b-1111-4222-8333-444455556666";
const FOREIGN = "af1d2c3b-1111-4222-8333-444455556666";
const U1 = "11111111-1111-4111-8111-111111111111";
const L1 = "22222222-2222-4222-8222-222222222221";
const AS1 = "33333333-3333-4333-8333-333333333331";

const get = (query = "", headers: Record<string, string> = { authorization: "Bearer aaa.bbb.ccc" }) =>
  search.GET(new Request(`https://edra.test/api/v1/student/search${query}`, { headers }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.staff = false;
  mocks.revoked = false;
  mocks.academies = [
    { id: A1, name: "Atlas English", slug: "atlas", access: "active" },
    { id: A2, name: "Newton Physics", slug: "newton", access: "suspended" },
  ];
  mocks.readLessonCurriculum.mockResolvedValue({
    lessons: [
      {
        id: L1,
        title: "Planning an essay",
        path: [{ id: U1, name: "Essay structure" }],
        upcoming: null,
        publishedAt: "2026-10-01T10:00:00Z",
        access: { status: "active", expiresAt: null },
        progress: { items: [], completed: 0, total: 1 },
        blocker: null,
      },
    ],
    resume: { id: L1, at: "2026-12-01T10:00:00Z", expand: [U1] },
    spotlight: null,
    total: 1,
    hasMore: false,
  });
  mocks.readCurriculumArtwork.mockResolvedValue({
    academy: null,
    sections: [{ id: U1, artwork: "languages/open-book", color: "#5B21B6" }],
    lessons: [],
  });
  mocks.listMyAssignments.mockResolvedValue({
    ok: true,
    data: {
      items: [
        {
          id: AS1,
          title: "Essay planning",
          dueAt: "2026-12-20T18:00:00Z",
          lesson: { id: L1, title: "Planning an essay" },
          blockedReason: null,
          canEdit: true,
          required: true,
          started: false,
          receipt: null,
          result: null,
        },
      ],
      hasMore: false,
    },
  });
  mocks.listMyExams.mockResolvedValue({
    ok: true,
    data: { items: [], total: 0, serverNow: "2026-12-18T12:00:00Z" },
  });
  mocks.searchStudentSharedNotes.mockResolvedValue({
    ok: true,
    data: { items: [], authorizedAnnouncements: [], authorizedAcademicNotes: [] },
  });
});

describe("student Search bearer API", () => {
  it("enforces student bearer auth and rejects staff/revoked/mixed credentials", async () => {
    expect((await get("", {})).status).toBe(401);
    expect((await get("", { authorization: "Bearer aaa.bbb.ccc", cookie: "edra-auth-v1=x" })).status).toBe(400);
    mocks.staff = true;
    expect((await get("?q=Essay")).status).toBe(403);
    mocks.staff = false;
    mocks.revoked = true;
    expect((await get("?q=Essay")).status).toBe(401);
    expect(mocks.readLessonCurriculum).not.toHaveBeenCalled();
  });

  it("rejects invalid filters, unknown params, duplicate params, and disconnected academies", async () => {
    for (const bad of ["?type=invalid", "?academy_id=bad", "?foo=bar", "?type=all&type=work"]) {
      expect((await get(bad)).status).toBe(400);
    }
    expect((await get(`?academy_id=${FOREIGN}&q=Essay`)).status).toBe(404);
    expect(mocks.readLessonCurriculum).not.toHaveBeenCalled();
  });

  it("supports type=notes to search shared announcements and academic notes", async () => {
    const NOTE_ID = "44444444-4444-4444-8444-444444444441";
    mocks.searchStudentSharedNotes.mockResolvedValueOnce({
      ok: true,
      data: {
        items: [
          {
            kind: "academic_note",
            id: NOTE_ID,
            academyId: A1,
            academyName: "Atlas English",
            title: "Academic note",
            preview: "Strong essay thesis.",
            authorName: "Ms. Salma",
            createdAt: "2026-12-15T10:00:00Z",
            updatedAt: null,
            read: false,
          },
        ],
        authorizedAnnouncements: [],
        authorizedAcademicNotes: [],
      },
    });
    const res = await get("?q=essay&type=notes");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(mocks.readLessonCurriculum).not.toHaveBeenCalled();
    expect(body.notes).toHaveLength(1);
    expect(body.notes[0]).toMatchObject({ kind: "academic_note", id: NOTE_ID, academy_id: A1 });
  });

  it("searches active academies only and never queries suspended academies", async () => {
    const res = await get("?q=Essay");
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const body = await res.json();

    // Only A1 (active) was queried; A2 (suspended) was skipped and marked unavailable.
    expect(mocks.readLessonCurriculum).toHaveBeenCalledTimes(1);
    expect(mocks.readLessonCurriculum).toHaveBeenCalledWith(
      expect.objectContaining({ academyId: A1 }),
      expect.anything(),
    );
    expect(body.academies).toEqual([
      { id: A1, name: "Atlas English", slug: "atlas", access: "active", status: "ok" },
      { id: A2, name: "Newton Physics", slug: "newton", access: "suspended", status: "unavailable" },
    ]);
    expect(body.lessons.map((item: { kind: string; title: string }) => [item.kind, item.title])).toEqual([
      ["unit", "Essay structure"],
      ["lesson", "Planning an essay"],
    ]);
    expect(body.work.map((item: { kind: string; title: string }) => [item.kind, item.title])).toEqual([
      ["assignment", "Essay planning"],
    ]);
    expect(body.notes).toEqual([]);
  });

  it("returns recent_units and authorized index for an empty query", async () => {
    const res = await get("");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.recent_units).toEqual([
      expect.objectContaining({ unit_id: U1, academy_id: A1, title: "Essay structure" }),
    ]);
    expect(body.authorized).toEqual({
      units: [`${A1}:${U1}`],
      lessons: [`${A1}:${L1}`],
      assignments: [`${A1}:${AS1}`],
      exams: [],
      announcements: [],
      academic_notes: [],
    });
  });
});
