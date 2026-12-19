import assert from "node:assert/strict";
import { test } from "node:test";

import {
  decodeAcademicNotesPage,
  decodeOpenedAcademicNote,
  type AcademicNoteDetail,
  type AcademicNoteListItem,
  type AcademicNotesService,
} from "../../api/academicNotes.ts";
import { AccountScope } from "../../core/scope.ts";
import { parseDeepLink } from "../../links/deepLinks.ts";
import { AcademicNoteDetailModel } from "./academicNoteDetailModel.ts";
import { AcademicNotesModel } from "./academicNotesModel.ts";

const AC1 = "11111111-1111-4111-8111-111111111111";
const AC2 = "22222222-2222-4222-8222-222222222222";
const NOTE1 = "ffffffff-1111-4111-8111-111111111111";
const NOTE2 = "ffffffff-2222-4222-8222-222222222222";
const SESS1 = "cccccccc-1111-4111-8111-111111111111";

function sampleListItem(overrides: Partial<AcademicNoteListItem> = {}): AcademicNoteListItem {
  return {
    id: NOTE1,
    academyId: AC1,
    academyName: "Newton Academy",
    authorName: "Ms. Salma",
    excerpt: "Strong focus during lab.",
    createdAt: "2026-12-15T09:10:00+02:00",
    updatedAt: null,
    read: false,
    recordCount: 1,
    ...overrides,
  };
}

function sampleDetail(overrides: Partial<AcademicNoteDetail> = {}): AcademicNoteDetail {
  return {
    kind: "academic_note",
    state: "published",
    id: NOTE1,
    academyId: AC1,
    timeZone: "Africa/Cairo",
    title: "Academic note",
    body: "Strong focus during lab.",
    publishedAt: "2026-12-15T09:10:00+02:00",
    updatedAt: null,
    academy: { name: "Newton Academy", slug: "newton", icon: null, bannerArtwork: null, bannerColor: null },
    context: { level: "Secondary 2", group: "Group B" },
    author: { name: "Ms. Salma" },
    links: [
      {
        kind: "session",
        label: "Physics Lab",
        target: {
          kind: "session",
          academyId: AC1,
          sessionId: SESS1,
          startsAt: "2026-12-15T16:30:00+02:00",
          endsAt: "2026-12-15T18:00:00+02:00",
          location: "Room 3",
        },
      },
    ],
    read: true,
    reactionsSupported: false,
    ...overrides,
  };
}

test("decoders enforce reactions_supported: false and decode links", () => {
  const page = decodeAcademicNotesPage({
    scope: { academy_id: AC1 },
    time_zone: "Africa/Cairo",
    unread: 1,
    has_more: false,
    items: [
      {
        id: NOTE1,
        academy_id: AC1,
        academy_name: "Newton Academy",
        author_name: "Ms. Salma",
        excerpt: "Strong focus.",
        created_at: "2026-12-15T09:10:00Z",
        updated_at: "2026-12-15T09:30:00Z",
        read: false,
        record_count: 1,
      },
    ],
  });
  assert.equal(page.unread, 1);
  assert.equal(page.items[0]?.updatedAt, "2026-12-15T09:30:00Z");

  assert.throws(() =>
    decodeOpenedAcademicNote({
      kind: "academic_note",
      state: "published",
      id: NOTE1,
      academy_id: AC1,
      time_zone: "Africa/Cairo",
      title: "Academic note",
      body: "Body",
      published_at: "2026-12-15T09:10:00Z",
      updated_at: null,
      academy: { name: "Newton", slug: null, icon: null, banner_artwork: null, banner_color: null },
      context: null,
      author: { name: "Ms. Salma" },
      links: [],
      read: true,
      reactions_supported: true,
    }),
  );
});

test("AcademicNotesModel filters by academy, updates shared read state, and removes retracted notes", async () => {
  const scope = new AccountScope("student-1");
  const unreadEvents: number[] = [];
  const allItems = [
    sampleListItem({ id: NOTE1, academyId: AC1, read: false }),
    sampleListItem({ id: NOTE2, academyId: AC2, academyName: "Atlas English", read: false }),
  ];

  const service: AcademicNotesService = {
    list: async ({ academyId }) => ({
      ok: true,
      value: {
        scope: { academyId },
        timeZone: "Africa/Cairo",
        unread: allItems.filter((i) => !i.read && (!academyId || i.academyId === academyId)).length,
        items: allItems.filter((i) => !academyId || i.academyId === academyId),
        hasMore: false,
      },
    }),
    open: async ({ noteId }) =>
      noteId === NOTE2 ? { ok: true, value: { state: "withdrawn" } } : { ok: true, value: sampleDetail() },
  };

  const list = new AcademicNotesModel({
    service,
    scope,
    onUnreadChanged: (n) => unreadEvents.push(n),
  });
  list.start();
  await new Promise((r) => setTimeout(r, 0));

  assert.equal(list.phase, "ready");
  assert.equal(list.items.length, 2);
  assert.equal(list.unread, 2);

  // Open NOTE1 -> marks read and syncs unread count to 1.
  const detail = new AcademicNoteDetailModel({
    service,
    scope,
    onOpenedRead: (id) => list.markReadLocally(id),
    onRemoved: (id) => list.removeLocally(id),
  });
  const detailStatus = () => detail.state.status;
  detail.open(AC1, NOTE1);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(detailStatus(), "ready");
  assert.equal(list.unread, 1);
  assert.equal(list.items.find((i) => i.id === NOTE1)?.read, true);

  // Open retracted NOTE2 -> clears detail to withdrawn and removes from list immediately.
  detail.open(AC2, NOTE2);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(detailStatus(), "withdrawn");
  assert.equal(list.items.length, 1);
  assert.equal(list.unread, 0);
  assert.ok(unreadEvents.includes(0));

  // Account isolation: ending scope ignores subsequent responses.
  scope.end();
  detail.open(AC1, NOTE1);
  assert.equal(detailStatus(), "withdrawn");
});

test("deep link parser recognizes edra-student://academic-notes/{academyId}/{noteId}", () => {
  const parsed = parseDeepLink(`edra-student://academic-notes/${AC1}/${NOTE1}`, { scheme: "edra-student" });
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.deepEqual(parsed.link, { type: "academic_note", academyId: AC1, noteId: NOTE1 });
  }
});
