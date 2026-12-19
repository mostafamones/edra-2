import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start/server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  staff: false as boolean,
}));

vi.mock("@/lib/supabase/authority", () => ({
  bearerAuthority: async (token: string) => {
    if (token !== "student.token.ok") return null;
    const db = {
      rpc: async (name: string, args?: unknown) => {
        if (name === "consume_api_quota") return { data: { allowed: true }, error: null };
        if (name === "is_staff_account") return { data: mocks.staff, error: null };
        return mocks.rpc(name, args);
      },
    };
    return { userId: "00000000-0000-4000-8000-000000000101", db };
  },
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: () => { throw new Error("cookie client must not be used"); },
}));

const { studentAcademicNotes, studentAcademicNoteDetail } = await import("./student-v1");

const ACADEMY_ID = "8f1d2c3b-1111-4222-8333-444455556666";
const NOTE_ID = "7f1d2c3b-1111-4222-8333-444455556666";
const SESSION_ID = "6f1d2c3b-1111-4222-8333-444455556666";
const AUTH = { authorization: "Bearer student.token.ok" };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.staff = false;
});

describe("student academic notes v1 API", () => {
  it("lists shared academic notes with academy filter, unread count, update state, and keyset pagination", async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: {
        unread: 1,
        hasMore: false,
        items: [
          {
            id: NOTE_ID,
            academyId: ACADEMY_ID,
            academyName: "Newton Academy",
            authorName: "Ms. Salma",
            excerpt: "Great progress on projectile motion problems today.",
            createdAt: "2026-12-15T11:00:00Z",
            updatedAt: "2026-12-16T09:00:00Z",
            read: false,
            recordCount: 1,
          },
        ],
      },
      error: null,
    });

    const res = await studentAcademicNotes.GET(
      new Request(`https://edra.test/api/v1/student/academic-notes?academy_id=${ACADEMY_ID}`, { headers: AUTH }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.scope).toEqual({ academy_id: ACADEMY_ID });
    expect(body.unread).toBe(1);
    expect(body.items).toHaveLength(1);
    expect(body.items[0]).toMatchObject({
      id: NOTE_ID,
      academy_id: ACADEMY_ID,
      academy_name: "Newton Academy",
      author_name: "Ms. Salma",
      updated_at: "2026-12-16T09:00:00Z",
      read: false,
      record_count: 1,
    });
  });

  it("rejects staff tokens, missing auth, half-pagination, and unknown query params", async () => {
    expect((await studentAcademicNotes.GET(new Request("https://edra.test/api/v1/student/academic-notes"))).status).toBe(401);

    mocks.staff = true;
    expect((await studentAcademicNotes.GET(new Request("https://edra.test/api/v1/student/academic-notes", { headers: AUTH }))).status).toBe(403);
    mocks.staff = false;

    expect((await studentAcademicNotes.GET(
      new Request("https://edra.test/api/v1/student/academic-notes?before=2026-12-15T11:00:00Z", { headers: AUTH }),
    )).status).toBe(400);

    expect((await studentAcademicNotes.GET(
      new Request("https://edra.test/api/v1/student/academic-notes?foo=bar", { headers: AUTH }),
    )).status).toBe(400);
  });

  it("opens one academic note with authorized links and reactions_supported: false", async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: {
        kind: "academic_note",
        state: "published",
        id: NOTE_ID,
        academyId: ACADEMY_ID,
        title: "Academic note",
        body: "Great progress on projectile motion problems today.",
        publishedAt: "2026-12-15T11:00:00Z",
        updatedAt: null,
        academy: {
          name: "Newton Academy",
          slug: "newton",
          icon: null,
          bannerArtwork: "science/atom",
          bannerColor: "#2563EB",
        },
        context: { level: "Secondary 2", group: "Group B" },
        author: { name: "Ms. Salma" },
        links: [
          {
            kind: "session",
            label: "Physics Lab",
            target: {
              kind: "session",
              academyId: ACADEMY_ID,
              sessionId: SESSION_ID,
              startsAt: "2026-12-15T14:00:00Z",
              endsAt: "2026-12-15T15:30:00Z",
              location: "Room 3",
            },
          },
        ],
        read: true,
        reactionsSupported: false,
      },
      error: null,
    });

    const res = await studentAcademicNoteDetail.GET(
      new Request(`https://edra.test/api/v1/student/academic-notes/${NOTE_ID}?academy_id=${ACADEMY_ID}`, { headers: AUTH }),
      { noteId: NOTE_ID },
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.kind).toBe("academic_note");
    expect(body.reactions_supported).toBe(false);
    expect(body).not.toHaveProperty("reactions");
    expect(body).not.toHaveProperty("my_reaction");
    expect(body.links).toHaveLength(1);
    expect(body.links[0].target.session_id).toBe(SESSION_ID);
  });

  it("returns withdrawn or unavailable state for retracted or unauthorized notes", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { state: "withdrawn" }, error: null });
    const res = await studentAcademicNoteDetail.GET(
      new Request(`https://edra.test/api/v1/student/academic-notes/${NOTE_ID}?academy_id=${ACADEMY_ID}`, { headers: AUTH }),
      { noteId: NOTE_ID },
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.state).toBe("withdrawn");
    expect(body).not.toHaveProperty("body");
  });
});
