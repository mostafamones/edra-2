import type { AccountScope } from "../core/scope.ts";
import { ApiError, apiPath, type ApiClient, type IdempotencyKey } from "./client.ts";
import { read, UUID } from "./publicClient.ts";

/** Approved 6 curated student reactions in display order. */
export const STUDENT_REACTIONS = ["👍", "❤️", "👏", "🔥", "🙏", "🎉"] as const;
export type StudentReaction = (typeof STUDENT_REACTIONS)[number];

export const INBOX_FILTERS = ["all", "unread", "notes"] as const;
export type InboxFilter = (typeof INBOX_FILTERS)[number];

export const NOTIFICATION_KINDS = [
  "announcement",
  "academic_note",
  "class_reminder",
  "assignment_due",
  "exam_opening",
  "exam_closing",
  "result_published",
  "lesson_published",
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export const NOTIFICATION_CATEGORIES = ["classes", "assignments", "exams", "announcements", "notes"] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export const TARGET_KINDS = ["session", "schedule", "assignment", "exam", "content_lesson", "result"] as const;
export type NotificationTargetKind = (typeof TARGET_KINDS)[number];

export type NotificationTarget = Readonly<{
  kind: NotificationTargetKind;
  id: string | null;
  startsAt: string | null;
}>;

export type InboxItem = Readonly<{
  id: string;
  kind: NotificationKind;
  category: NotificationCategory;
  academyId: string;
  academyName: string;
  title: string;
  preview: string;
  authorName: string | null;
  createdAt: string;
  editedAt: string | null;
  read: boolean;
  target: NotificationTarget | null;
}>;

export type StudentInboxPage = Readonly<{
  scope: Readonly<{ academyId: string | null; filter: InboxFilter }>;
  timeZone: string;
  unread: number;
  items: readonly InboxItem[];
  hasMore: boolean;
}>;

export type ReactionCount = Readonly<{ emoji: string; count: number }>;
export type ReactionSummary = Readonly<{
  reactions: readonly ReactionCount[];
  myReaction: string | null;
}>;

export type LinkedClass = Readonly<{
  academyId: string;
  sessionId: string | null;
  scheduleId: string | null;
  title: string;
  startsAt: string;
  endsAt: string | null;
  location: string | null;
}>;

export type AnnouncementDetail = Readonly<{
  kind: "announcement";
  state: "published";
  id: string;
  academyId: string;
  timeZone: string;
  title: string;
  body: string;
  publishedAt: string;
  editedAt: string | null;
  academy: Readonly<{
    name: string;
    slug: string | null;
    icon: string | null;
    bannerArtwork: string | null;
    bannerColor: string | null;
  }>;
  context: Readonly<{ level?: string; group?: string }> | null;
  author: Readonly<{ name: string | null }>;
  linkedClass: LinkedClass | null;
  read: boolean | null;
  reactions: readonly ReactionCount[];
  myReaction: string | null;
}>;

export type OpenedAnnouncement =
  | AnnouncementDetail
  | Readonly<{ state: "withdrawn" | "unavailable" }>;

export type MarkAllReadResult = Readonly<{
  markedAnnouncements: number;
  markedNotifications: number;
  markedAcademicNotes: number;
  unread: number;
}>;

export type PushPlatform = "ios" | "android";
export type PushProvider = "apns" | "fcm" | "expo";

export type PushDeviceRegistration = Readonly<{
  id: string;
  platform: PushPlatform;
  provider: PushProvider;
  registeredAt: string;
}>;

export type NotificationsFailure =
  | "cancelled"
  | "unauthenticated"
  | "forbidden"
  | "not_found"
  | "withdrawn"
  | "invalid"
  | "rate_limited"
  | "network"
  | "outcome_unknown"
  | "unavailable";

export type NotificationsResult<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; error: NotificationsFailure }>;

type Call = Readonly<{ scope: AccountScope; signal?: AbortSignal }>;

export interface NotificationsService {
  list(
    call: Call & Readonly<{
      academyId: string | null;
      filter: InboxFilter;
      before?: string | null;
      beforeId?: string | null;
      limit?: number;
    }>,
  ): Promise<NotificationsResult<StudentInboxPage>>;
  markAllRead(
    call: Call & Readonly<{ academyId: string | null; idempotencyKey?: IdempotencyKey }>,
  ): Promise<NotificationsResult<MarkAllReadResult>>;
  markRead(
    call: Call & Readonly<{ academyId: string; notificationId: string; idempotencyKey?: IdempotencyKey }>,
  ): Promise<NotificationsResult<Readonly<{ read: boolean }>>>;
  openAnnouncement(
    call: Call & Readonly<{ academyId: string; announcementId: string }>,
  ): Promise<NotificationsResult<OpenedAnnouncement>>;
  setReaction(
    call: Call & Readonly<{
      academyId: string;
      announcementId: string;
      emoji: StudentReaction | null;
      idempotencyKey?: IdempotencyKey;
    }>,
  ): Promise<NotificationsResult<ReactionSummary>>;
  registerPushDevice(
    call: Call & Readonly<{
      platform: PushPlatform;
      provider: PushProvider;
      token: string;
      deviceId: string;
    }>,
  ): Promise<NotificationsResult<PushDeviceRegistration>>;
  unregisterPushDevice(
    call: Call & Readonly<{ deviceId: string }>,
  ): Promise<NotificationsResult<Readonly<{ removed: boolean }>>>;
}

const nullable = <T>(value: unknown, decode: (v: unknown) => T): T | null =>
  value === null || value === undefined ? null : decode(value);

const array = (value: unknown): unknown[] => {
  if (!Array.isArray(value)) throw new TypeError("Array expected");
  return value;
};

const nonNegativeInt = (value: unknown): number => {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) throw new TypeError("Non-negative integer expected");
  return value;
};

const bool = (value: unknown): boolean => {
  if (typeof value !== "boolean") throw new TypeError("Boolean expected");
  return value;
};

function assertNoReactorLeak(obj: Record<string, unknown>) {
  for (const forbidden of ["reactors", "reactor_ids", "reactorIds", "users", "user_ids", "names"]) {
    if (forbidden in obj) throw new TypeError("Unexpected reactor identity field");
  }
}

export function decodeReactions(value: unknown): ReactionSummary {
  const obj = read.object(value);
  assertNoReactorLeak(obj);
  const reactions = array(obj.reactions).map((entry): ReactionCount => {
    const item = read.object(entry);
    assertNoReactorLeak(item);
    const count = nonNegativeInt(item.count);
    if (count < 1) throw new TypeError("Reaction count must be positive");
    return { emoji: read.string(item.emoji), count };
  });
  return {
    reactions,
    myReaction: nullable(obj.my_reaction, read.string),
  };
}

function decodeTarget(value: unknown): NotificationTarget {
  const obj = read.object(value);
  return {
    kind: read.oneOf(obj.kind, TARGET_KINDS),
    id: nullable(obj.id, (v) => read.string(v, UUID)),
    startsAt: nullable(obj.starts_at, read.time),
  };
}

function decodeInboxItem(value: unknown): InboxItem {
  const obj = read.object(value);
  const kind = read.oneOf(obj.kind, NOTIFICATION_KINDS);
  return {
    id: read.string(obj.id, UUID),
    kind,
    category: read.oneOf(obj.category, NOTIFICATION_CATEGORIES),
    academyId: read.string(obj.academy_id, UUID),
    academyName: read.string(obj.academy_name),
    title: read.string(obj.title),
    preview: kind === "result_published" ? "Your result is ready." : (typeof obj.preview === "string" ? obj.preview : ""),
    authorName: nullable(obj.author_name, read.string),
    createdAt: read.time(obj.created_at),
    editedAt: nullable(obj.edited_at, read.time),
    read: bool(obj.read),
    target: nullable(obj.target, decodeTarget),
  };
}

export function decodeInboxPage(value: unknown): StudentInboxPage {
  const obj = read.object(value);
  const scope = read.object(obj.scope);
  const timeZone = read.string(obj.time_zone);
  new Intl.DateTimeFormat("en-GB", { timeZone });
  return {
    scope: {
      academyId: nullable(scope.academy_id, (v) => read.string(v, UUID)),
      filter: read.oneOf(scope.filter, INBOX_FILTERS),
    },
    timeZone,
    unread: nonNegativeInt(obj.unread),
    items: array(obj.items).map(decodeInboxItem),
    hasMore: bool(obj.has_more),
  };
}

function decodeLinkedClass(value: unknown): LinkedClass {
  const obj = read.object(value);
  return {
    academyId: read.string(obj.academy_id, UUID),
    sessionId: nullable(obj.session_id, (v) => read.string(v, UUID)),
    scheduleId: nullable(obj.schedule_id, (v) => read.string(v, UUID)),
    title: read.string(obj.title),
    startsAt: read.time(obj.starts_at),
    endsAt: nullable(obj.ends_at, read.time),
    location: nullable(obj.location, read.string),
  };
}

export function decodeOpenedAnnouncement(value: unknown): OpenedAnnouncement {
  const obj = read.object(value);
  assertNoReactorLeak(obj);
  const state = read.oneOf(obj.state, ["published", "withdrawn", "unavailable"] as const);
  if (state !== "published") return { state };
  const kind = read.oneOf(obj.kind, ["announcement"] as const);
  const timeZone = read.string(obj.time_zone);
  new Intl.DateTimeFormat("en-GB", { timeZone });
  const academy = read.object(obj.academy);
  const author = read.object(obj.author);
  const rawContext = obj.context === null || obj.context === undefined ? null : read.object(obj.context);
  const summary = decodeReactions(obj);
  return {
    kind,
    state: "published",
    id: read.string(obj.id, UUID),
    academyId: read.string(obj.academy_id, UUID),
    timeZone,
    title: read.string(obj.title),
    body: read.string(obj.body),
    publishedAt: read.time(obj.published_at),
    editedAt: nullable(obj.edited_at, read.time),
    academy: {
      name: read.string(academy.name),
      slug: nullable(academy.slug, read.string),
      icon: nullable(academy.icon, read.string),
      bannerArtwork: nullable(academy.banner_artwork, read.string),
      bannerColor: nullable(academy.banner_color, read.string),
    },
    context: rawContext
      ? {
          level: typeof rawContext.level === "string" ? rawContext.level : undefined,
          group: typeof rawContext.group === "string" ? rawContext.group : undefined,
        }
      : null,
    author: { name: nullable(author.name, read.string) },
    linkedClass: nullable(obj.linked_class, decodeLinkedClass),
    read: nullable(obj.read, bool),
    reactions: summary.reactions,
    myReaction: summary.myReaction,
  };
}

function decodeMarkAllRead(value: unknown): MarkAllReadResult {
  const obj = read.object(value);
  return {
    markedAnnouncements: nonNegativeInt(obj.marked_announcements),
    markedNotifications: nonNegativeInt(obj.marked_notifications),
    markedAcademicNotes: obj.marked_academic_notes === undefined ? 0 : nonNegativeInt(obj.marked_academic_notes),
    unread: nonNegativeInt(obj.unread),
  };
}

function decodePushRegistration(value: unknown): PushDeviceRegistration {
  const obj = read.object(value);
  return {
    id: read.string(obj.id, UUID),
    platform: read.oneOf(obj.platform, ["ios", "android"] as const),
    provider: read.oneOf(obj.provider, ["apns", "fcm", "expo"] as const),
    registeredAt: read.time(obj.registered_at),
  };
}

function mapFailure(error: unknown, isMutation = false): NotificationsFailure {
  if (!(error instanceof ApiError)) return "unavailable";
  if (error.kind === "cancelled") return "cancelled";
  if (error.kind === "unauthenticated") return "unauthenticated";
  if (error.kind === "forbidden") return "forbidden";
  if (isMutation && error.outcomeUnknown) return "outcome_unknown";
  if (error.kind === "network") return "network";
  if (error.failure?.code === "ANNOUNCEMENT_WITHDRAWN") return "withdrawn";
  if (error.failure?.code === "NOT_FOUND") return "not_found";
  if (error.failure?.code === "INVALID_REQUEST") return "invalid";
  if (error.failure?.code === "THROTTLED" || error.failure?.status === 429) return "rate_limited";
  return "unavailable";
}

export class ApiNotificationsService implements NotificationsService {
  private readonly api: ApiClient;

  constructor(api: ApiClient) {
    this.api = api;
  }

  async list(
    call: Call & Readonly<{
      academyId: string | null;
      filter: InboxFilter;
      before?: string | null;
      beforeId?: string | null;
      limit?: number;
    }>,
  ): Promise<NotificationsResult<StudentInboxPage>> {
    try {
      const value = await this.api.get("api/v1/student/notifications", {
        scope: call.scope,
        signal: call.signal,
        query: {
          academy_id: call.academyId,
          filter: call.filter,
          before: call.before,
          before_id: call.beforeId,
          limit: call.limit,
        },
        decode: decodeInboxPage,
      });
      return { ok: true, value };
    } catch (error) {
      return { ok: false, error: mapFailure(error) };
    }
  }

  async markAllRead(
    call: Call & Readonly<{ academyId: string | null; idempotencyKey?: IdempotencyKey }>,
  ): Promise<NotificationsResult<MarkAllReadResult>> {
    try {
      const value = await this.api.post(
        "api/v1/student/notifications/read-all",
        { academy_id: call.academyId },
        call.idempotencyKey ?? this.api.newIdempotencyKey(),
        {
          scope: call.scope,
          signal: call.signal,
          decode: decodeMarkAllRead,
        },
      );
      return { ok: true, value };
    } catch (error) {
      return { ok: false, error: mapFailure(error, true) };
    }
  }

  async markRead(
    call: Call & Readonly<{ academyId: string; notificationId: string; idempotencyKey?: IdempotencyKey }>,
  ): Promise<NotificationsResult<Readonly<{ read: boolean }>>> {
    try {
      const value = await this.api.post(
        apiPath("api", "v1", "student", "notifications", call.notificationId, "read"),
        { academy_id: call.academyId },
        call.idempotencyKey ?? this.api.newIdempotencyKey(),
        {
          scope: call.scope,
          signal: call.signal,
          decode: (body) => ({ read: bool(read.object(body).read) }),
        },
      );
      return { ok: true, value };
    } catch (error) {
      return { ok: false, error: mapFailure(error, true) };
    }
  }

  async openAnnouncement(
    call: Call & Readonly<{ academyId: string; announcementId: string }>,
  ): Promise<NotificationsResult<OpenedAnnouncement>> {
    try {
      const value = await this.api.get(
        apiPath("api", "v1", "student", "announcements", call.announcementId),
        {
          scope: call.scope,
          signal: call.signal,
          query: { academy_id: call.academyId },
          decode: decodeOpenedAnnouncement,
        },
      );
      return { ok: true, value };
    } catch (error) {
      return { ok: false, error: mapFailure(error) };
    }
  }

  async setReaction(
    call: Call & Readonly<{
      academyId: string;
      announcementId: string;
      emoji: StudentReaction | null;
      idempotencyKey?: IdempotencyKey;
    }>,
  ): Promise<NotificationsResult<ReactionSummary>> {
    const key = call.idempotencyKey ?? this.api.newIdempotencyKey();
    const path = apiPath("api", "v1", "student", "announcements", call.announcementId, "reaction");
    try {
      const value =
        call.emoji === null
          ? await this.api.delete(path, key, {
              scope: call.scope,
              signal: call.signal,
              query: { academy_id: call.academyId },
              decode: decodeReactions,
            })
          : await this.api.put(path, { academy_id: call.academyId, emoji: call.emoji }, key, {
              scope: call.scope,
              signal: call.signal,
              decode: decodeReactions,
            });
      return { ok: true, value };
    } catch (error) {
      return { ok: false, error: mapFailure(error, true) };
    }
  }

  async registerPushDevice(
    call: Call & Readonly<{
      platform: PushPlatform;
      provider: PushProvider;
      token: string;
      deviceId: string;
    }>,
  ): Promise<NotificationsResult<PushDeviceRegistration>> {
    try {
      const value = await this.api.post(
        "api/v1/student/push-devices",
        {
          platform: call.platform,
          provider: call.provider,
          token: call.token,
          device_id: call.deviceId,
        },
        this.api.newIdempotencyKey(),
        {
          scope: call.scope,
          signal: call.signal,
          decode: decodePushRegistration,
        },
      );
      return { ok: true, value };
    } catch (error) {
      return { ok: false, error: mapFailure(error, true) };
    }
  }

  async unregisterPushDevice(
    call: Call & Readonly<{ deviceId: string }>,
  ): Promise<NotificationsResult<Readonly<{ removed: boolean }>>> {
    try {
      const value = await this.api.delete("api/v1/student/push-devices", this.api.newIdempotencyKey(), {
        scope: call.scope,
        signal: call.signal,
        query: { device_id: call.deviceId },
        decode: (body) => ({ removed: bool(read.object(body).removed) }),
      });
      return { ok: true, value };
    } catch (error) {
      return { ok: false, error: mapFailure(error, true) };
    }
  }
}
