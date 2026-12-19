import type {
  AcademicNoteDetail,
  AcademicNoteListItem,
  AcademicNotesService,
  OpenedAcademicNote,
} from "../api/academicNotes.ts";

const AC_NEWTON = "11111111-1111-4111-8111-111111111111";
const AC_ATLAS = "22222222-2222-4222-8222-222222222222";
export const PREVIEW_NOTE_LINKED = "ffffffff-1111-4111-8111-111111111111";
export const PREVIEW_NOTE_PERSONAL = "ffffffff-2222-4222-8222-222222222222";
export const PREVIEW_NOTE_RETRACTED = "ffffffff-3333-4333-8333-333333333333";
const SESSION_PHYSICS = "cccccccc-1111-4111-8111-111111111111";
const ASSIGNMENT_ESSAY = "dddddddd-2222-4222-8222-222222222222";

function baseItems(): AcademicNoteListItem[] {
  return [
    {
      id: PREVIEW_NOTE_LINKED,
      academyId: AC_NEWTON,
      academyName: "Preview Newton Academy",
      authorName: "Ms. Salma",
      excerpt: "Strong focus during projectile motion lab. Review the force diagram before next class.",
      createdAt: "2026-12-15T09:10:00+02:00",
      updatedAt: "2026-12-15T09:30:00+02:00",
      read: false,
      recordCount: 2,
    },
    {
      id: PREVIEW_NOTE_PERSONAL,
      academyId: AC_ATLAS,
      academyName: "Preview Atlas English",
      authorName: "Mr. Tarek",
      excerpt: "Consistent improvement in essay introductions this month. Keep practicing transitions.",
      createdAt: "2026-12-14T16:40:00+02:00",
      updatedAt: null,
      read: false,
      recordCount: 0,
    },
  ];
}

function baseDetails(): Map<string, AcademicNoteDetail> {
  return new Map([
    [
      PREVIEW_NOTE_LINKED,
      {
        kind: "academic_note",
        state: "published",
        id: PREVIEW_NOTE_LINKED,
        academyId: AC_NEWTON,
        timeZone: "Africa/Cairo",
        title: "Academic note",
        body: "Strong focus during projectile motion lab.\n\nReview the force diagram on the attached assignment before next class.",
        publishedAt: "2026-12-15T09:10:00+02:00",
        updatedAt: "2026-12-15T09:30:00+02:00",
        academy: {
          name: "Preview Newton Academy",
          slug: "preview-newton",
          icon: null,
          bannerArtwork: "physics/orbit",
          bannerColor: "#0F766E",
        },
        context: { level: "Secondary 2", group: "Group B" },
        author: { name: "Ms. Salma" },
        links: [
          {
            kind: "session",
            label: "Physics class",
            target: {
              kind: "session",
              academyId: AC_NEWTON,
              sessionId: SESSION_PHYSICS,
              startsAt: "2026-12-15T16:30:00+02:00",
              endsAt: "2026-12-15T18:00:00+02:00",
              location: "Room 3",
            },
          },
          {
            kind: "assignment",
            label: "Projectile motion worksheet",
            target: {
              kind: "assignment",
              academyId: AC_NEWTON,
              assignmentId: ASSIGNMENT_ESSAY,
            },
          },
        ],
        read: true,
        reactionsSupported: false,
      },
    ],
    [
      PREVIEW_NOTE_PERSONAL,
      {
        kind: "academic_note",
        state: "published",
        id: PREVIEW_NOTE_PERSONAL,
        academyId: AC_ATLAS,
        timeZone: "Africa/Cairo",
        title: "Academic note",
        body: "Consistent improvement in essay introductions this month. Keep practicing transitions between body paragraphs.",
        publishedAt: "2026-12-14T16:40:00+02:00",
        updatedAt: null,
        academy: {
          name: "Preview Atlas English",
          slug: "preview-atlas",
          icon: null,
          bannerArtwork: "languages/open-book",
          bannerColor: "#5B21B6",
        },
        context: { level: "Secondary 2" },
        author: { name: "Mr. Tarek" },
        links: [],
        read: true,
        reactionsSupported: false,
      },
    ],
  ]);
}

export function createPreviewAcademicNotesService(options?: {
  onOpenedRead?: (noteId: string) => void;
}): AcademicNotesService {
  let items = baseItems();
  const details = baseDetails();

  const unreadCount = (academyId: string | null) =>
    items.filter((item) => !item.read && (academyId === null || item.academyId === academyId)).length;

  return {
    async list({ academyId }) {
      const filtered = items.filter((item) => academyId === null || item.academyId === academyId);
      return {
        ok: true,
        value: {
          scope: { academyId },
          timeZone: "Africa/Cairo",
          unread: unreadCount(academyId),
          items: filtered,
          hasMore: false,
        },
      };
    },
    async open({ noteId }): Promise<{ ok: true; value: OpenedAcademicNote }> {
      if (noteId === PREVIEW_NOTE_RETRACTED) {
        return { ok: true, value: { state: "withdrawn" } };
      }
      const detail = details.get(noteId);
      if (!detail) return { ok: true, value: { state: "unavailable" } };
      items = items.map((item) => (item.id === noteId ? { ...item, read: true } : item));
      options?.onOpenedRead?.(noteId);
      return { ok: true, value: detail };
    },
  };
}
