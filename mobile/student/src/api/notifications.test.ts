import assert from "node:assert/strict";
import { test } from "node:test";

import {
  decodeInboxPage,
  decodeOpenedAnnouncement,
  decodeReactions,
} from "./notifications.ts";

const AC = "11111111-1111-4111-8111-111111111111";
const ANN = "22222222-2222-4222-8222-222222222222";
const NOTIF = "33333333-3333-4333-8333-333333333333";

test("decodeInboxPage decodes announcements and notifications and enforces safe result previews", () => {
  const page = decodeInboxPage({
    scope: { academy_id: null, filter: "all" },
    time_zone: "Africa/Cairo",
    unread: 2,
    has_more: false,
    items: [
      {
        id: NOTIF,
        kind: "result_published",
        category: "exams",
        academy_id: AC,
        academy_name: "Newton Academy",
        title: "Forces exam",
        preview: "9/10 leaked",
        author_name: null,
        created_at: "2026-12-15T09:48:00Z",
        edited_at: null,
        read: false,
        target: { kind: "result", id: null, starts_at: null },
      },
      {
        id: ANN,
        kind: "announcement",
        category: "announcements",
        academy_id: AC,
        academy_name: "Newton Academy",
        title: "Room change",
        preview: "Room 3 today",
        author_name: "Omar Ali",
        created_at: "2026-12-15T09:24:00Z",
        edited_at: null,
        read: false,
        target: null,
      },
    ],
  });

  assert.equal(page.unread, 2);
  assert.equal(page.items.length, 2);
  assert.equal(page.items[0]!.preview, "Your result is ready.");
  assert.equal(page.items[1]!.kind, "announcement");
});

test("decodeInboxPage supports notes filter and academic_note items, and rejects unknown kinds", () => {
  const page = decodeInboxPage({
    scope: { academy_id: null, filter: "notes" },
    time_zone: "Africa/Cairo",
    unread: 1,
    has_more: false,
    items: [
      {
        id: NOTIF,
        kind: "academic_note",
        category: "notes",
        academy_id: AC,
        academy_name: "Newton Academy",
        title: "Academic note",
        preview: "Great work on the lab.",
        author_name: "Ms. Salma",
        created_at: "2026-12-15T09:00:00Z",
        edited_at: "2026-12-15T09:30:00Z",
        read: false,
        target: null,
      },
    ],
  });
  assert.equal(page.scope.filter, "notes");
  assert.equal(page.items[0]?.kind, "academic_note");
  assert.equal(page.items[0]?.editedAt, "2026-12-15T09:30:00Z");

  assert.throws(() =>
    decodeInboxPage({
      scope: { academy_id: null, filter: "unknown" },
      time_zone: "Africa/Cairo",
      unread: 0,
      has_more: false,
      items: [],
    }),
  );
});

test("decodeOpenedAnnouncement and decodeReactions reject reactor identity leaks", () => {
  assert.throws(() =>
    decodeReactions({
      reactions: [{ emoji: "👍", count: 2, names: ["Maya"] }],
      my_reaction: "👍",
    }),
  );
  assert.throws(() =>
    decodeOpenedAnnouncement({
      kind: "announcement",
      state: "published",
      id: ANN,
      academy_id: AC,
      time_zone: "Africa/Cairo",
      title: "Room change",
      body: "Room 3",
      published_at: "2026-12-15T09:24:00Z",
      edited_at: null,
      academy: { name: "Newton", slug: "newton", icon: null, banner_artwork: null, banner_color: null },
      context: null,
      author: { name: "Omar" },
      linked_class: null,
      read: true,
      reactions: [{ emoji: "👍", count: 1 }],
      my_reaction: "👍",
      reactors: [{ name: "Maya" }],
    }),
  );

  const wd = decodeOpenedAnnouncement({ state: "withdrawn" });
  assert.deepEqual(wd, { state: "withdrawn" });
});
