import type { AccountScope } from "../core/scope.ts";
import { ApiError, apiPath, type ApiClient } from "./client.ts";
import { read, UUID } from "./publicClient.ts";

/**
 * Student academic notes API (`GET /api/v1/student/academic-notes`,
 * `GET /api/v1/student/academic-notes/{noteId}?academy_id=`).
 *
 * Read-only for students: no student composer and no reactions on academic notes.
 * Returns only the latest explicitly shared student version (never private edits)
 * and rechecks authority for every linked record on open.
 */

export type AcademicNoteListItem = Readonly<{
  id: string;
  academyId: string;
  academyName: string;
  authorName: string;
  excerpt: string;
  createdAt: string;
  updatedAt: string | null;
  read: boolean;
  recordCount: number;
}>;

export type StudentAcademicNotesPage = Readonly<{
  scope: Readonly<{ academyId: string | null }>;
  timeZone: string;
  unread: number;
  items: readonly AcademicNoteListItem[];
  hasMore: boolean;
}>;

export type AcademicNoteLinkTarget =
  | Readonly<{
      kind: "session";
      academyId: string;
      sessionId: string;
      startsAt: string | null;
      endsAt: string | null;
      location: string | null;
    }>
  | Readonly<{
      kind: "assignment";
      academyId: string;
      assignmentId: string;
    }>
  | Readonly<{
      kind: "exam";
      academyId: string;
      examId: string;
    }>
  | Readonly<{
      kind: "content_lesson";
      academyId: string;
      lessonId: string;
      title: string;
    }>
  | Readonly<{
      kind: "result";
      academyId: string;
    }>;

export type AcademicNoteLink = Readonly<{
  kind: AcademicNoteLinkTarget["kind"];
  label: string;
  target: AcademicNoteLinkTarget;
}>;

export type AcademicNoteDetail = Readonly<{
  kind: "academic_note";
  state: "published";
  id: string;
  academyId: string;
  timeZone: string;
  title: string;
  body: string;
  publishedAt: string;
  updatedAt: string | null;
  academy: Readonly<{
    name: string;
    slug: string | null;
    icon: string | null;
    bannerArtwork: string | null;
    bannerColor: string | null;
  }>;
  context: Readonly<{ level?: string; group?: string }> | null;
  author: Readonly<{ name: string | null }>;
  links: readonly AcademicNoteLink[];
  read: boolean;
  reactionsSupported: false;
}>;

export type OpenedAcademicNote =
  | AcademicNoteDetail
  | Readonly<{ state: "withdrawn" | "unavailable" }>;

export type AcademicNotesFailure =
  | "cancelled"
  | "unauthenticated"
  | "forbidden"
  | "not_found"
  | "invalid"
  | "rate_limited"
  | "network"
  | "unavailable";

export type AcademicNotesResult<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; error: AcademicNotesFailure }>;

type Call = Readonly<{ scope: AccountScope; signal?: AbortSignal }>;

export interface AcademicNotesService {
  list(
    call: Call & Readonly<{
      academyId: string | null;
      before?: string | null;
      beforeId?: string | null;
      limit?: number;
    }>,
  ): Promise<AcademicNotesResult<StudentAcademicNotesPage>>;
  open(
    call: Call & Readonly<{ academyId: string; noteId: string }>,
  ): Promise<AcademicNotesResult<OpenedAcademicNote>>;
}

const nullable = <T>(value: unknown, decode: (v: unknown) => T): T | null =>
  value === null || value === undefined ? null : decode(value);

const array = (value: unknown): unknown[] => {
  if (!Array.isArray(value)) throw new TypeError("Array expected");
  return value;
};

const nonNegativeInt = (value: unknown): number => {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new TypeError("Non-negative integer expected");
  }
  return value;
};

const bool = (value: unknown): boolean => {
  if (typeof value !== "boolean") throw new TypeError("Boolean expected");
  return value;
};

function decodeListItem(value: unknown): AcademicNoteListItem {
  const obj = read.object(value);
  return {
    id: read.string(obj.id, UUID),
    academyId: read.string(obj.academy_id, UUID),
    academyName: read.string(obj.academy_name),
    authorName: read.string(obj.author_name),
    excerpt: typeof obj.excerpt === "string" ? obj.excerpt : "",
    createdAt: read.time(obj.created_at),
    updatedAt: nullable(obj.updated_at, read.time),
    read: bool(obj.read),
    recordCount: nonNegativeInt(obj.record_count),
  };
}

export function decodeAcademicNotesPage(value: unknown): StudentAcademicNotesPage {
  const obj = read.object(value);
  const scope = read.object(obj.scope);
  const timeZone = read.string(obj.time_zone);
  new Intl.DateTimeFormat("en-GB", { timeZone });
  return {
    scope: {
      academyId: nullable(scope.academy_id, (v) => read.string(v, UUID)),
    },
    timeZone,
    unread: nonNegativeInt(obj.unread),
    items: array(obj.items).map(decodeListItem),
    hasMore: bool(obj.has_more),
  };
}

function decodeLink(value: unknown): AcademicNoteLink {
  const obj = read.object(value);
  const label = read.string(obj.label);
  const target = read.object(obj.target);
  const kind = read.oneOf(obj.kind, ["session", "assignment", "exam", "content_lesson", "result"] as const);
  const academyId = read.string(target.academy_id, UUID);

  switch (kind) {
    case "session":
      return {
        kind,
        label,
        target: {
          kind: "session",
          academyId,
          sessionId: read.string(target.session_id, UUID),
          startsAt: nullable(target.starts_at, read.time),
          endsAt: nullable(target.ends_at, read.time),
          location: nullable(target.location, read.string),
        },
      };
    case "assignment":
      return {
        kind,
        label,
        target: {
          kind: "assignment",
          academyId,
          assignmentId: read.string(target.assignment_id, UUID),
        },
      };
    case "exam":
      return {
        kind,
        label,
        target: {
          kind: "exam",
          academyId,
          examId: read.string(target.exam_id, UUID),
        },
      };
    case "content_lesson":
      return {
        kind,
        label,
        target: {
          kind: "content_lesson",
          academyId,
          lessonId: read.string(target.lesson_id, UUID),
          title: read.string(target.title),
        },
      };
    case "result":
      return {
        kind,
        label,
        target: {
          kind: "result",
          academyId,
        },
      };
  }
}

export function decodeOpenedAcademicNote(value: unknown): OpenedAcademicNote {
  const obj = read.object(value);
  const state = read.oneOf(obj.state, ["published", "withdrawn", "unavailable"] as const);
  if (state !== "published") return { state };
  const kind = read.oneOf(obj.kind, ["academic_note"] as const);
  if (obj.reactions_supported !== false) {
    throw new TypeError("Academic notes must not enable reactions");
  }
  const timeZone = read.string(obj.time_zone);
  new Intl.DateTimeFormat("en-GB", { timeZone });
  const academy = read.object(obj.academy);
  const author = read.object(obj.author);
  const rawContext = obj.context === null || obj.context === undefined ? null : read.object(obj.context);
  return {
    kind,
    state: "published",
    id: read.string(obj.id, UUID),
    academyId: read.string(obj.academy_id, UUID),
    timeZone,
    title: read.string(obj.title),
    body: read.string(obj.body),
    publishedAt: read.time(obj.published_at),
    updatedAt: nullable(obj.updated_at, read.time),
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
    links: array(obj.links).map(decodeLink),
    read: bool(obj.read),
    reactionsSupported: false,
  };
}

function mapFailure(error: unknown): AcademicNotesFailure {
  if (!(error instanceof ApiError)) return "unavailable";
  if (error.kind === "cancelled") return "cancelled";
  if (error.kind === "unauthenticated") return "unauthenticated";
  if (error.kind === "forbidden") return "forbidden";
  if (error.kind === "network") return "network";
  if (error.failure?.code === "NOT_FOUND") return "not_found";
  if (error.failure?.code === "INVALID_REQUEST") return "invalid";
  if (error.failure?.code === "THROTTLED" || error.failure?.status === 429) return "rate_limited";
  return "unavailable";
}

export class ApiAcademicNotesService implements AcademicNotesService {
  private readonly api: ApiClient;

  constructor(api: ApiClient) {
    this.api = api;
  }

  async list(
    call: Call & Readonly<{
      academyId: string | null;
      before?: string | null;
      beforeId?: string | null;
      limit?: number;
    }>,
  ): Promise<AcademicNotesResult<StudentAcademicNotesPage>> {
    try {
      const value = await this.api.get("api/v1/student/academic-notes", {
        scope: call.scope,
        signal: call.signal,
        query: {
          academy_id: call.academyId,
          before: call.before,
          before_id: call.beforeId,
          limit: call.limit,
        },
        decode: decodeAcademicNotesPage,
      });
      return { ok: true, value };
    } catch (error) {
      return { ok: false, error: mapFailure(error) };
    }
  }

  async open(
    call: Call & Readonly<{ academyId: string; noteId: string }>,
  ): Promise<AcademicNotesResult<OpenedAcademicNote>> {
    try {
      const value = await this.api.get(
        apiPath("api", "v1", "student", "academic-notes", call.noteId),
        {
          scope: call.scope,
          signal: call.signal,
          query: { academy_id: call.academyId },
          decode: decodeOpenedAcademicNote,
        },
      );
      return { ok: true, value };
    } catch (error) {
      return { ok: false, error: mapFailure(error) };
    }
  }
}
