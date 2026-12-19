import assert from "node:assert/strict";
import { test } from "node:test";

import {
  STUDENT_REACTIONS,
  type AnnouncementDetail,
  type InboxItem,
  type NotificationsResult,
  type NotificationsService,
  type OpenedAnnouncement,
  type ReactionSummary,
} from "../../api/notifications.ts";
import { AccountScope } from "../../core/scope.ts";
import { AnnouncementDetailModel } from "./announcementModel.ts";
import { NotificationsInboxModel } from "./inboxModel.ts";
import {
  applyOptimisticReaction,
  formatAnnouncementTime,
  formatLinkedClassTime,
  formatRowTime,
  groupInboxByDate,
  itemMetaLine,
} from "./present.ts";
import {
  PushDeviceManager,
  PushListenerCoordinator,
  extractNotificationDeepLink,
  type NativeNotificationEventsAdapter,
  type NativePushToken,
  type NotificationTapEvent,
} from "./pushCore.ts";

const AC1 = "11111111-1111-4111-8111-111111111111";
const AC2 = "22222222-2222-4222-8222-222222222222";
const ANN1 = "aaaaaaaa-1111-4111-8111-111111111111";
const NOTIF1 = "bbbbbbbb-1111-4111-8111-111111111111";
const NOW = new Date("2026-12-15T10:00:00+02:00");

function sampleDetail(overrides: Partial<AnnouncementDetail> = {}): AnnouncementDetail {
  return {
    kind: "announcement",
    state: "published",
    id: ANN1,
    academyId: AC1,
    timeZone: "Africa/Cairo",
    title: "Room change for today",
    body: "Meet in Room 3.",
    publishedAt: "2026-12-15T09:24:00+02:00",
    editedAt: null,
    academy: { name: "Newton Academy", slug: "newton", icon: null, bannerArtwork: null, bannerColor: null },
    context: { level: "Physics", group: "Group B" },
    author: { name: "Omar Ali" },
    linkedClass: null,
    read: true,
    reactions: [
      { emoji: "👍", count: 12 },
      { emoji: "❤️", count: 6 },
    ],
    myReaction: "❤️",
    ...overrides,
  };
}

function stubService(overrides: Partial<NotificationsService> = {}): NotificationsService {
  return {
    list: async ({ academyId, filter }) => ({
      ok: true,
      value: { scope: { academyId, filter }, timeZone: "Africa/Cairo", unread: 0, items: [], hasMore: false },
    }),
    markAllRead: async () => ({ ok: true, value: { markedAnnouncements: 0, markedNotifications: 0, markedAcademicNotes: 0, unread: 0 } }),
    markRead: async () => ({ ok: true, value: { read: true } }),
    openAnnouncement: async () => ({ ok: true, value: sampleDetail() }),
    setReaction: async ({ emoji }) => ({
      ok: true,
      value: {
        reactions: emoji ? [{ emoji, count: 1 }] : [],
        myReaction: emoji,
      },
    }),
    registerPushDevice: async ({ platform, provider }) => ({
      ok: true,
      value: { id: "99999999-1111-4111-8111-111111111111", platform, provider, registeredAt: NOW.toISOString() },
    }),
    unregisterPushDevice: async () => ({ ok: true, value: { removed: true } }),
    ...overrides,
  };
}

test("curated student reactions match the approved six in exact order", () => {
  assert.deepEqual(STUDENT_REACTIONS, ["👍", "❤️", "👏", "🔥", "🙏", "🎉"]);
});

test("date grouping and time formatting respect Cairo timezone and 12h/24h preference", () => {
  const items: InboxItem[] = [
    {
      id: ANN1,
      kind: "announcement",
      category: "announcements",
      academyId: AC1,
      academyName: "Newton Academy",
      title: "Today item",
      preview: "Body",
      authorName: "Omar Ali",
      createdAt: "2026-12-15T09:24:00+02:00",
      editedAt: null,
      read: false,
      target: null,
    },
    {
      id: NOTIF1,
      kind: "lesson_published",
      category: "classes",
      academyId: AC2,
      academyName: "Atlas English",
      title: "Yesterday item",
      preview: "Lesson",
      authorName: null,
      createdAt: "2026-12-14T18:15:00+02:00",
      editedAt: null,
      read: true,
      target: null,
    },
  ];
  const groups = groupInboxByDate(items, NOW, "Africa/Cairo");
  assert.deepEqual(groups.map((g) => g.title), ["Today", "Yesterday"]);
  assert.equal(formatRowTime(items[0]!.createdAt, NOW, true), "36m");
  assert.equal(formatRowTime(items[1]!.createdAt, NOW, true), "6:15 PM");
  assert.equal(formatRowTime(items[1]!.createdAt, NOW, false), "18:15");
  assert.equal(formatAnnouncementTime(items[0]!.createdAt, NOW, true), "Today, 9:24 AM");
  assert.equal(formatAnnouncementTime(items[0]!.createdAt, NOW, false), "Today, 09:24");
  assert.equal(
    formatLinkedClassTime(
      {
        academyId: AC1,
        sessionId: ANN1,
        scheduleId: null,
        title: "Physics class",
        startsAt: "2026-12-15T16:30:00+02:00",
        endsAt: "2026-12-15T18:00:00+02:00",
        location: "Room 3",
      },
      NOW,
      true,
    ),
    "Today · 4:30–6:00 PM",
  );
  assert.equal(
    itemMetaLine({ kind: "announcement", authorName: "Omar Ali", academyName: "Newton", editedAt: "2026-12-15T09:30:00Z" }),
    "Updated · Omar Ali · Newton",
  );
});

test("optimistic reaction helper handles add, replace, remove, and zero-count cleanup", () => {
  // First reaction from empty
  const added = applyOptimisticReaction([], null, "👍");
  assert.deepEqual(added, [{ emoji: "👍", count: 1 }]);
  // Replace reaction
  const replaced = applyOptimisticReaction(added, "👍", "🔥");
  assert.deepEqual(replaced, [{ emoji: "🔥", count: 1 }]);
  // Remove last reaction restores empty
  const cleared = applyOptimisticReaction(replaced, "🔥", null);
  assert.deepEqual(cleared, []);
  // Decrement shared reaction keeps positive count
  const dec = applyOptimisticReaction([{ emoji: "❤️", count: 6 }], "❤️", null);
  assert.deepEqual(dec, [{ emoji: "❤️", count: 5 }]);
});

test("NotificationsInboxModel handles filters, read-on-open, mark-all-read, and withdrawn removal", async () => {
  const scope = new AccountScope("user-1");
  const unreadUpdates: number[] = [];
  const item1: InboxItem = {
    id: ANN1,
    kind: "announcement",
    category: "announcements",
    academyId: AC1,
    academyName: "Newton",
    title: "Room change",
    preview: "Room 3",
    authorName: "Omar",
    createdAt: "2026-12-15T09:24:00+02:00",
    editedAt: null,
    read: false,
    target: null,
  };
  const item2: InboxItem = {
    id: NOTIF1,
    kind: "result_published",
    category: "exams",
    academyId: AC1,
    academyName: "Newton",
    title: "Forces exam",
    preview: "Your result is ready.",
    authorName: null,
    createdAt: "2026-12-15T09:48:00+02:00",
    editedAt: null,
    read: false,
    target: { kind: "result", id: null, startsAt: null },
  };

  const service = stubService({
    list: async ({ academyId, filter }) => ({
      ok: true,
      value: {
        scope: { academyId, filter },
        timeZone: "Africa/Cairo",
        unread: 2,
        items: filter === "notes" ? [item1] : [item2, item1],
        hasMore: false,
      },
    }),
    markAllRead: async () => ({ ok: true, value: { markedAnnouncements: 1, markedNotifications: 1, markedAcademicNotes: 0, unread: 0 } }),
  });

  const model = new NotificationsInboxModel({
    service,
    scope,
    onUnreadChanged: (n) => unreadUpdates.push(n),
  });
  model.start();
  await new Promise((r) => setTimeout(r, 0));

  assert.equal(model.phase, "ready");
  assert.equal(model.unread, 2);
  assert.equal(model.items.length, 2);

  model.markItemReadLocally(ANN1, "announcement");
  assert.equal(model.unread, 1);
  assert.equal(model.items.find((i) => i.id === ANN1)?.read, true);

  await model.markAllRead();
  assert.equal(model.unread, 0);
  assert.equal(unreadUpdates[unreadUpdates.length - 1], 0);

  model.removeAnnouncementLocally(ANN1);
  assert.equal(model.items.some((i) => i.id === ANN1), false);
  scope.end();
});

test("AnnouncementDetailModel ignores out-of-order reaction responses and reconciles unknown outcomes", async () => {
  const scope = new AccountScope("user-1");
  const resolvers: Array<(res: NotificationsResult<ReactionSummary>) => void> = [];
  let openCalls = 0;

  const service = stubService({
    openAnnouncement: async (): Promise<NotificationsResult<OpenedAnnouncement>> => {
      openCalls += 1;
      if (openCalls === 1) return { ok: true, value: sampleDetail({ reactions: [], myReaction: null }) };
      // Second call (reconciliation): server actually saved 🎉.
      return { ok: true, value: sampleDetail({ reactions: [{ emoji: "🎉", count: 1 }], myReaction: "🎉" }) };
    },
    setReaction: () =>
      new Promise((resolve) => {
        resolvers.push(resolve);
      }),
  });

  const model = new AnnouncementDetailModel({ service, scope });
  model.open(AC1, ANN1);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(model.state.status, "ready");

  // Rapidly tap 👍 then 🔥; resolve 🔥 first, then stale 👍 later.
  const first = model.toggleReaction("👍");
  const second = model.toggleReaction("🔥");
  resolvers[1]!({ ok: true, value: { reactions: [{ emoji: "🔥", count: 1 }], myReaction: "🔥" } });
  await second;
  resolvers[0]!({ ok: true, value: { reactions: [{ emoji: "👍", count: 1 }], myReaction: "👍" } });
  await first;

  assert.equal(model.state.status, "ready");
  assert.equal(model.state.announcement.myReaction, "🔥");
  assert.deepEqual(model.state.announcement.reactions, [{ emoji: "🔥", count: 1 }]);

  // Unknown outcome reconciles against server and discovers 🎉 was saved.
  const third = model.toggleReaction("🎉");
  resolvers[2]!({ ok: false, error: "outcome_unknown" });
  await third;
  assert.equal(model.state.status, "ready");
  assert.equal(model.state.announcement.myReaction, "🎉");
  assert.equal(model.reactionError, null);
  scope.end();
});

test("AnnouncementDetailModel clears content and notifies inbox when withdrawn", async () => {
  const scope = new AccountScope("user-1");
  const removed: string[] = [];
  const service = stubService({
    openAnnouncement: async () => ({ ok: true, value: { state: "withdrawn" } }),
  });

  const model = new AnnouncementDetailModel({
    service,
    scope,
    onRemoved: (id) => removed.push(id),
  });
  model.open(AC1, ANN1);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(model.state.status, "withdrawn");
  assert.deepEqual(removed, [ANN1]);
  scope.end();
});

test("PushDeviceManager registers when granted, unregisters when all prefs disabled or on sign-out, and isolates accounts", async () => {
  const calls: string[] = [];
  const memory = new Map<string, string>();
  const store = {
    getItemAsync: async (k: string) => memory.get(k) ?? null,
    setItemAsync: async (k: string, v: string) => { memory.set(k, v); },
    deleteItemAsync: async (k: string) => { memory.delete(k); },
  };
  let token: NativePushToken | null = { platform: "ios", provider: "apns", token: "apns_token_1234567890abcdef" };

  const service = stubService({
    registerPushDevice: async ({ token: tok, deviceId }) => {
      calls.push(`register:${tok}:${deviceId}`);
      return { ok: true, value: { id: "99999999-1111-4111-8111-111111111111", platform: "ios", provider: "apns", registeredAt: NOW.toISOString() } };
    },
    unregisterPushDevice: async ({ deviceId }) => {
      calls.push(`unregister:${deviceId}`);
      return { ok: true, value: { removed: true } };
    },
  });

  const manager = new PushDeviceManager({
    service,
    store,
    adapter: { getDeviceToken: async () => token },
    newId: () => "device-install-1234",
  });

  const scope1 = new AccountScope("student-1");
  const allOn = { pushClasses: true, pushAssignments: true, pushExams: true, pushAnnouncements: true };
  const allOff = { pushClasses: false, pushAssignments: false, pushExams: false, pushAnnouncements: false };

  // Denied permission does not register.
  await manager.sync(scope1, "denied", allOn);
  assert.deepEqual(calls, []);

  // Granted registers once; identical second sync is a no-op.
  await manager.sync(scope1, "granted", allOn);
  await manager.sync(scope1, "granted", allOn);
  assert.deepEqual(calls, ["register:apns_token_1234567890abcdef:device-install-1234"]);

  // Disabling all categories unregisters.
  await manager.sync(scope1, "granted", allOff);
  assert.deepEqual(calls, [
    "register:apns_token_1234567890abcdef:device-install-1234",
    "unregister:device-install-1234",
  ]);

  // Re-enable and sign out: unregisterBeforeSignOut unregisters before credentials clear.
  await manager.sync(scope1, "granted", allOn);
  scope1.end();
  await manager.unregisterBeforeSignOut(scope1);
  assert.equal(calls[calls.length - 1], "unregister:device-install-1234");

  // Switching to student-2 registers cleanly for student-2 without leaking student-1 state.
  token = { platform: "ios", provider: "apns", token: "apns_token_2222222222abcdef" };
  const scope2 = new AccountScope("student-2");
  await manager.sync(scope2, "granted", allOn);
  assert.equal(calls[calls.length - 1], "register:apns_token_2222222222abcdef:device-install-1234");
  scope2.end();
});

test("PushDeviceManager handles live token refresh without re-fetching getDeviceToken and respects scope", async () => {
  const calls: string[] = [];
  let getTokenCalls = 0;
  const listenerRef: { current: ((tok: NativePushToken) => void) | null } = { current: null };
  const memory = new Map<string, string>();
  const store = {
    getItemAsync: async (k: string) => memory.get(k) ?? null,
    setItemAsync: async (k: string, v: string) => { memory.set(k, v); },
    deleteItemAsync: async (k: string) => { memory.delete(k); },
  };
  const service = stubService({
    registerPushDevice: async ({ token, deviceId }) => {
      calls.push(`register:${token}:${deviceId}`);
      return { ok: true, value: { id: "99999999-1111-4111-8111-111111111111", platform: "android", provider: "fcm", registeredAt: NOW.toISOString() } };
    },
  });

  const manager = new PushDeviceManager({
    service,
    store,
    adapter: {
      getDeviceToken: async () => {
        getTokenCalls += 1;
        return { platform: "android", provider: "fcm", token: "fcm_initial_token_1234567890" };
      },
      onTokenRefresh: (listener) => {
        listenerRef.current = listener;
        return () => {
          if (listenerRef.current === listener) listenerRef.current = null;
        };
      },
    },
    newId: () => "device-install-refresh",
  });

  const scope = new AccountScope("student-refresh");
  const allOn = { pushClasses: true, pushAssignments: true, pushExams: true, pushAnnouncements: true };
  await manager.sync(scope, "granted", allOn);
  assert.equal(getTokenCalls, 1);

  const stop = manager.listenForTokenRefresh(scope, "granted", allOn);
  assert.ok(listenerRef.current);
  listenerRef.current({ platform: "android", provider: "fcm", token: "fcm_rotated_token_9876543210" });
  await new Promise((r) => setTimeout(r, 0));

  assert.equal(getTokenCalls, 1);
  assert.deepEqual(calls, [
    "register:fcm_initial_token_1234567890:device-install-refresh",
    "register:fcm_rotated_token_9876543210:device-install-refresh",
  ]);

  // Ended scope ignores late token refresh events.
  scope.end();
  listenerRef.current({ platform: "android", provider: "fcm", token: "fcm_stale_after_signout_1234" });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(calls.length, 2);

  stop();
  assert.equal(listenerRef.current, null);
});

test("PushListenerCoordinator configures foreground presentation, routes cold-start and warm taps, and deduplicates", async () => {
  assert.equal(extractNotificationDeepLink({ deepLink: " edra-student://notifications " }), "edra-student://notifications");
  assert.equal(extractNotificationDeepLink({ url: "https://learn.edra.app/learn/notifications" }), "https://learn.edra.app/learn/notifications");
  assert.equal(extractNotificationDeepLink({ deepLink: "" }), null);
  assert.equal(extractNotificationDeepLink(null), null);

  let configuredForeground = false;
  let ensuredChannel = false;
  let clearedLast = 0;
  let foregroundCalls = 0;
  const receivedUrls: string[] = [];
  const fgRef: { current: ((data: unknown) => void) | null } = { current: null };
  const tapRef: { current: ((event: NotificationTapEvent) => void) | null } = { current: null };

  const coldEvent: NotificationTapEvent = {
    id: "notif-cold-1",
    data: { deepLink: `edra-student://announcements/${AC1}/${ANN1}` },
  };

  const events: NativeNotificationEventsAdapter = {
    configureForegroundPresentation: () => { configuredForeground = true; },
    ensureDefaultChannel: async () => { ensuredChannel = true; },
    getLastNotificationResponse: () => coldEvent,
    clearLastNotificationResponse: () => { clearedLast += 1; },
    onForegroundReceived: (listener) => {
      fgRef.current = listener;
      return () => { fgRef.current = null; };
    },
    onNotificationTap: (listener) => {
      tapRef.current = listener;
      return () => { tapRef.current = null; };
    },
  };

  const coordinator = new PushListenerCoordinator({
    events,
    links: { receive: async (url) => { receivedUrls.push(url); } },
    onForegroundNotification: () => { foregroundCalls += 1; },
  });

  coordinator.start();
  await new Promise((r) => setTimeout(r, 0));

  assert.equal(configuredForeground, true);
  assert.equal(ensuredChannel, true);
  assert.equal(clearedLast, 1);
  assert.deepEqual(receivedUrls, [`edra-student://announcements/${AC1}/${ANN1}`]);

  // Duplicate live delivery of the same cold-start response ID is ignored.
  tapRef.current?.(coldEvent);
  assert.equal(receivedUrls.length, 1);

  // Foreground receipt triggers refresh callback.
  fgRef.current?.({ deepLink: "edra-student://notifications" });
  assert.equal(foregroundCalls, 1);

  // Distinct warm tap routes to LinkIntake and clears last response.
  tapRef.current?.({ id: "notif-warm-2", data: { deepLink: "edra-student://notifications" } });
  assert.deepEqual(receivedUrls, [
    `edra-student://announcements/${AC1}/${ANN1}`,
    "edra-student://notifications",
  ]);
  assert.equal(clearedLast, 2);

  coordinator.stop();
  assert.equal(fgRef.current, null);
  assert.equal(tapRef.current, null);
});
