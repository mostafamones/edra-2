import type { AcademicNotesService } from "../api/academicNotes.ts";
import type {
  AnnouncementDetail,
  InboxFilter,
  InboxItem,
  LinkedClass,
  NotificationsService,
  OpenedAnnouncement,
  ReactionSummary,
  StudentReaction,
} from "../api/notifications.ts";
import { applyOptimisticReaction } from "../features/notifications/present.ts";
import {
  PREVIEW_NOTE_LINKED,
  PREVIEW_NOTE_PERSONAL,
  PREVIEW_NOTE_RETRACTED,
  createPreviewAcademicNotesService,
} from "./previewAcademicNotes.ts";
import type { PreviewNotificationsScenario } from "./samples.ts";

const AC_NEWTON = "11111111-1111-4111-8111-111111111111";
const AC_ATLAS = "22222222-2222-4222-8222-222222222222";
export const PREVIEW_ANN_ROOM = "aaaaaaaa-1111-4111-8111-111111111111";
export const PREVIEW_ANN_REVISION = "aaaaaaaa-2222-4222-8222-222222222222";
export const PREVIEW_ANN_WITHDRAWN = "aaaaaaaa-3333-4333-8333-333333333333";
const NOTIF_RESULT = "bbbbbbbb-1111-4111-8111-111111111111";
const NOTIF_EXAM = "bbbbbbbb-2222-4222-8222-222222222222";
const NOTIF_LESSON = "bbbbbbbb-3333-4333-8333-333333333333";
const SESSION_PHYSICS = "cccccccc-1111-4111-8111-111111111111";

export const PREVIEW_NOTIFICATIONS_NOW = new Date("2026-12-15T10:00:00+02:00");

export const PREVIEW_NOTIFICATIONS_ACADEMIES = [
  { id: AC_NEWTON, name: "Preview Newton Academy" },
  { id: AC_ATLAS, name: "Preview Atlas English" },
] as const;

const LINKED_PHYSICS: LinkedClass = {
  academyId: AC_NEWTON,
  sessionId: SESSION_PHYSICS,
  scheduleId: null,
  title: "Physics class",
  startsAt: "2026-12-15T16:30:00+02:00",
  endsAt: "2026-12-15T18:00:00+02:00",
  location: "Room 3",
};

function baseItems(): InboxItem[] {
  return [
    {
      id: NOTIF_RESULT,
      kind: "result_published",
      category: "exams",
      academyId: AC_NEWTON,
      academyName: "Preview Newton Academy",
      title: "Forces exam result",
      preview: "Your result is ready.",
      authorName: null,
      createdAt: "2026-12-15T09:48:00+02:00",
      editedAt: null,
      read: false,
      target: { kind: "result", id: null, startsAt: null },
    },
    {
      id: PREVIEW_ANN_ROOM,
      kind: "announcement",
      category: "announcements",
      academyId: AC_NEWTON,
      academyName: "Preview Newton Academy",
      title: "Room change for today",
      preview: "We're meeting in Room 3 on the second floor today. Class starts at 4:30 PM as usual.",
      authorName: "Omar Ali",
      createdAt: "2026-12-15T09:24:00+02:00",
      editedAt: null,
      read: false,
      target: null,
    },
    {
      id: PREVIEW_NOTE_LINKED,
      kind: "academic_note",
      category: "notes",
      academyId: AC_NEWTON,
      academyName: "Preview Newton Academy",
      title: "Academic note",
      preview: "Strong focus during projectile motion lab. Review the force diagram before next class.",
      authorName: "Ms. Salma",
      createdAt: "2026-12-15T09:10:00+02:00",
      editedAt: "2026-12-15T09:30:00+02:00",
      read: false,
      target: null,
    },
    {
      id: PREVIEW_NOTE_PERSONAL,
      kind: "academic_note",
      category: "notes",
      academyId: AC_ATLAS,
      academyName: "Preview Atlas English",
      title: "Academic note",
      preview: "Consistent improvement in essay introductions this month. Keep practicing transitions.",
      authorName: "Mr. Tarek",
      createdAt: "2026-12-14T16:40:00+02:00",
      editedAt: null,
      read: false,
      target: null,
    },
    {
      id: NOTIF_EXAM,
      kind: "exam_opening",
      category: "exams",
      academyId: AC_ATLAS,
      academyName: "Preview Atlas English",
      title: "Reading comprehension",
      preview: "Exam opens at 3:00 PM.",
      authorName: null,
      createdAt: "2026-12-15T08:00:00+02:00",
      editedAt: null,
      read: false,
      target: { kind: "exam", id: "dddddddd-1111-4111-8111-111111111111", startsAt: null },
    },
    {
      id: NOTIF_LESSON,
      kind: "lesson_published",
      category: "classes",
      academyId: AC_NEWTON,
      academyName: "Preview Newton Academy",
      title: "New lesson",
      preview: "Centripetal acceleration",
      authorName: null,
      createdAt: "2026-12-14T18:15:00+02:00",
      editedAt: null,
      read: true,
      target: { kind: "content_lesson", id: "eeeeeeee-1111-4111-8111-111111111111", startsAt: null },
    },
    {
      id: PREVIEW_ANN_REVISION,
      kind: "announcement",
      category: "announcements",
      academyId: AC_NEWTON,
      academyName: "Preview Newton Academy",
      title: "Revision session",
      preview: "I've moved our revision session to Thursday at 5 PM. We'll meet in Room 2.",
      authorName: "Omar Ali",
      createdAt: "2026-12-13T17:10:00+02:00",
      editedAt: "2026-12-13T17:30:00+02:00",
      read: true,
      target: null,
    },
  ];
}

function baseDetails(): Map<string, AnnouncementDetail> {
  return new Map([
    [
      PREVIEW_ANN_ROOM,
      {
        kind: "announcement",
        state: "published",
        id: PREVIEW_ANN_ROOM,
        academyId: AC_NEWTON,
        timeZone: "Africa/Cairo",
        title: "Room change for today",
        body: "We're meeting in Room 3 on the second floor today. Class starts at 4:30 PM as usual.\n\nBring your workbook and a calculator. We'll use the last 20 minutes to go over the questions you flagged on circular motion.",
        publishedAt: "2026-12-15T09:24:00+02:00",
        editedAt: null,
        academy: {
          name: "Preview Newton Academy",
          slug: "preview-newton",
          icon: "school",
          bannerArtwork: "physics/orbit",
          bannerColor: "#0F3D2E",
        },
        context: { level: "Physics", group: "Group B" },
        author: { name: "Omar Ali" },
        linkedClass: LINKED_PHYSICS,
        read: true,
        reactions: [
          { emoji: "👍", count: 12 },
          { emoji: "❤️", count: 6 },
          { emoji: "🙏", count: 3 },
        ],
        myReaction: "❤️",
      },
    ],
    [
      PREVIEW_ANN_REVISION,
      {
        kind: "announcement",
        state: "published",
        id: PREVIEW_ANN_REVISION,
        academyId: AC_NEWTON,
        timeZone: "Africa/Cairo",
        title: "Revision session",
        body: "I've moved our revision session to Thursday at 5 PM. We'll meet in Room 2.\n\nBring your questions on momentum and collisions. We'll work through them together.",
        publishedAt: "2026-12-13T17:10:00+02:00",
        editedAt: "2026-12-13T17:30:00+02:00",
        academy: {
          name: "Preview Newton Academy",
          slug: "preview-newton",
          icon: "school",
          bannerArtwork: "physics/orbit",
          bannerColor: "#0F3D2E",
        },
        context: { level: "Physics", group: "Group B" },
        author: { name: "Omar Ali" },
        linkedClass: null,
        read: true,
        reactions: [],
        myReaction: null,
      },
    ],
  ]);
}

export function createPreviewNotificationsService(scenario: PreviewNotificationsScenario): {
  service: NotificationsService;
  academicNotesService: AcademicNotesService;
  initialFilter: InboxFilter;
  initialAnnouncement: Readonly<{ academyId: string; announcementId: string }> | null;
  initialAcademicNote: Readonly<{ academyId: string; noteId: string }> | null;
  initialPickerOpen: boolean;
} {
  let items = scenario === "inboxEmpty" ? [] : baseItems();
  const details = baseDetails();
  let failListOnce = scenario === "inboxError";
  let failReactOnce = scenario === "announcementReactionFails";
  const academicNotesService = createPreviewAcademicNotesService({
    onOpenedRead: (noteId) => {
      items = items.map((item) => (item.id === noteId && item.kind === "academic_note" ? { ...item, read: true } : item));
    },
  });

  const unreadCount = (academyId: string | null) =>
    items.filter((item) => !item.read && (academyId === null || item.academyId === academyId)).length;

  const service: NotificationsService = {
    async list({ academyId, filter }) {
      if (failListOnce) {
        failListOnce = false;
        return { ok: false, error: "network" };
      }
      const filtered = items.filter((item) => {
        if (academyId && item.academyId !== academyId) return false;
        if (filter === "unread" && item.read) return false;
        if (filter === "notes" && item.kind !== "announcement" && item.kind !== "academic_note") return false;
        return true;
      });
      return {
        ok: true,
        value: {
          scope: { academyId, filter },
          timeZone: "Africa/Cairo",
          unread: unreadCount(academyId),
          items: filtered,
          hasMore: false,
        },
      };
    },
    async markAllRead({ academyId }) {
      let markedAnnouncements = 0;
      let markedNotifications = 0;
      let markedAcademicNotes = 0;
      items = items.map((item) => {
        if (!item.read && (academyId === null || item.academyId === academyId)) {
          if (item.kind === "announcement") markedAnnouncements += 1;
          else if (item.kind === "academic_note") markedAcademicNotes += 1;
          else markedNotifications += 1;
          return { ...item, read: true };
        }
        return item;
      });
      return {
        ok: true,
        value: { markedAnnouncements, markedNotifications, markedAcademicNotes, unread: unreadCount(null) },
      };
    },
    async markRead({ notificationId }) {
      items = items.map((item) => (item.id === notificationId ? { ...item, read: true } : item));
      return { ok: true, value: { read: true } };
    },
    async openAnnouncement({ announcementId }): Promise<{ ok: true; value: OpenedAnnouncement }> {
      if (announcementId === PREVIEW_ANN_WITHDRAWN) {
        return { ok: true, value: { state: "withdrawn" } };
      }
      const detail = details.get(announcementId);
      if (!detail) return { ok: true, value: { state: "unavailable" } };
      items = items.map((item) => (item.id === announcementId ? { ...item, read: true } : item));
      return { ok: true, value: detail };
    },
    async setReaction({ announcementId, emoji }): Promise<{ ok: true; value: ReactionSummary } | { ok: false; error: "network" | "not_found" }> {
      if (failReactOnce) {
        failReactOnce = false;
        return { ok: false, error: "network" };
      }
      const current = details.get(announcementId);
      if (!current) return { ok: false, error: "not_found" };
      const nextReactions = applyOptimisticReaction(current.reactions, current.myReaction, emoji as StudentReaction | null);
      const updated: AnnouncementDetail = { ...current, reactions: nextReactions, myReaction: emoji };
      details.set(announcementId, updated);
      return { ok: true, value: { reactions: nextReactions, myReaction: emoji } };
    },
    async registerPushDevice({ platform, provider }) {
      return { ok: true, value: { id: "99999999-1111-4111-8111-111111111111", platform, provider, registeredAt: PREVIEW_NOTIFICATIONS_NOW.toISOString() } };
    },
    async unregisterPushDevice() {
      return { ok: true, value: { removed: true } };
    },
  };

  const initialFilter: InboxFilter =
    scenario === "announcementSelected" ||
    scenario === "announcementPicker" ||
    scenario === "announcementNoReactions" ||
    scenario === "announcementReactionFails" ||
    scenario === "academicNoteLinked"
      ? "notes"
      : "all";

  const initialAnnouncement =
    scenario === "announcementSelected" || scenario === "announcementPicker" || scenario === "announcementReactionFails"
      ? { academyId: AC_NEWTON, announcementId: PREVIEW_ANN_ROOM }
      : scenario === "announcementNoReactions"
        ? { academyId: AC_NEWTON, announcementId: PREVIEW_ANN_REVISION }
        : scenario === "announcementWithdrawn"
          ? { academyId: AC_NEWTON, announcementId: PREVIEW_ANN_WITHDRAWN }
          : null;

  const initialAcademicNote =
    scenario === "academicNoteLinked"
      ? { academyId: AC_NEWTON, noteId: PREVIEW_NOTE_LINKED }
      : scenario === "academicNoteRetracted"
        ? { academyId: AC_NEWTON, noteId: PREVIEW_NOTE_RETRACTED }
        : null;

  return {
    service,
    academicNotesService,
    initialFilter,
    initialAnnouncement,
    initialAcademicNote,
    initialPickerOpen: scenario === "announcementPicker",
  };
}
