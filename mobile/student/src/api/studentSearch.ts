import type { AccountScope } from "../core/scope.ts";
import { ACADEMY_ACCESS, type AcademyAccess } from "./academies.ts";
import { ApiError, type ApiClient } from "./client.ts";
import { UUID } from "./publicClient.ts";
import { LESSON_STATES, type CurriculumArtwork, type LessonState, type LockReason } from "./studentLessons.ts";

/**
 * Global student search (`GET /api/v1/student/search?q=&academy_id=&type=all|lessons|work|notes`):
 * searches authorized units, nested sections, lessons, assignments, exams, and shared notes
 * (announcements + explicitly shared academic notes).
 */

export const SEARCH_TYPES = ["all", "lessons", "work", "notes"] as const;
export type SearchType = (typeof SEARCH_TYPES)[number];

export type SearchAcademyStatus = Readonly<{
  id: string;
  name: string;
  slug: string;
  access: AcademyAccess;
  status: "ok" | "unavailable" | "failed";
}>;

export type SearchUnitItem = Readonly<{
  kind: "unit";
  id: string;
  academyId: string;
  academyName: string;
  title: string;
  artwork: CurriculumArtwork;
  completedCount: number;
  totalCount: number;
}>;

export type SearchSectionItem = Readonly<{
  kind: "section";
  id: string;
  unitId: string;
  unitTitle: string;
  academyId: string;
  academyName: string;
  title: string;
  artwork: CurriculumArtwork;
}>;

export type SearchLessonItem = Readonly<{
  kind: "lesson";
  id: string;
  academyId: string;
  academyName: string;
  title: string;
  unitId: string | null;
  unitTitle: string | null;
  sectionId: string | null;
  sectionTitle: string | null;
  state: LessonState;
  lockReason: LockReason | null;
  openable: boolean;
  artwork: CurriculumArtwork;
}>;

export type SearchLearningItem = SearchUnitItem | SearchSectionItem | SearchLessonItem;

export type SearchAssignmentItem = Readonly<{
  kind: "assignment";
  id: string;
  academyId: string;
  academyName: string;
  title: string;
  dueAt: string | null;
  submitted: boolean;
  blockedReason: string | null;
  lessonTitle: string | null;
}>;

export type SearchExamItem = Readonly<{
  kind: "exam";
  id: string;
  academyId: string;
  academyName: string;
  title: string;
  opensAt: string | null;
  closesAt: string | null;
  phase: string;
  action: string;
}>;

export type SearchWorkItem = SearchAssignmentItem | SearchExamItem;

export type SearchNoteItem = Readonly<{
  kind: "announcement" | "academic_note";
  id: string;
  academyId: string;
  academyName: string;
  title: string;
  preview: string;
  authorName: string | null;
  createdAt: string;
  updatedAt: string | null;
  read: boolean;
}>;

export type RecentUnitItem = Readonly<{
  unitId: string;
  academyId: string;
  academyName: string;
  title: string;
  artwork: CurriculumArtwork;
  completedCount: number;
  totalCount: number;
}>;

export type AuthorizedSearchIndex = Readonly<{
  units: ReadonlySet<string>;
  lessons: ReadonlySet<string>;
  assignments: ReadonlySet<string>;
  exams: ReadonlySet<string>;
  announcements: ReadonlySet<string>;
  academicNotes: ReadonlySet<string>;
}>;

export type StudentSearchResponse = Readonly<{
  query: string;
  scope: Readonly<{ academyId: string | null; type: SearchType }>;
  academies: readonly SearchAcademyStatus[];
  lessons: readonly SearchLearningItem[];
  work: readonly SearchWorkItem[];
  notes: readonly SearchNoteItem[];
  recentUnits: readonly RecentUnitItem[];
  authorized: AuthorizedSearchIndex | null;
  truncated: boolean;
}>;

export type SearchErrorCode =
  | "cancelled"
  | "unauthenticated"
  | "student_required"
  | "not_found"
  | "network"
  | "rate_limited"
  | "failed";

export type SearchResult =
  | Readonly<{ ok: true; value: StudentSearchResponse }>
  | Readonly<{ ok: false; error: SearchErrorCode }>;

export interface StudentSearchService {
  search(call: Readonly<{
    scope: AccountScope;
    query: string;
    type: SearchType;
    academyId?: string | null;
    signal?: AbortSignal;
  }>): Promise<SearchResult>;
}

const ACCESS_SET = new Set<string>(ACADEMY_ACCESS);
const LESSON_STATE_SET = new Set<string>(LESSON_STATES);
const TYPE_SET = new Set<string>(SEARCH_TYPES);

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function asText(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function asUuid(value: unknown): string | null {
  return typeof value === "string" && UUID.test(value) ? value : null;
}

function decodeArtwork(value: unknown): CurriculumArtwork | undefined {
  if (value === null || value === undefined) return null;
  const r = asRecord(value);
  if (!r) return undefined;
  const id = asText(r.id);
  const color = r.color === null || r.color === undefined ? null : asText(r.color);
  if (!id || color === undefined) return undefined;
  return { id, color };
}

function decodeAcademy(value: unknown): SearchAcademyStatus | null {
  const r = asRecord(value);
  if (!r) return null;
  const id = asUuid(r.id);
  const name = asText(r.name);
  const slug = asText(r.slug);
  const access = typeof r.access === "string" && ACCESS_SET.has(r.access) ? (r.access as AcademyAccess) : null;
  const status = r.status === "ok" || r.status === "unavailable" || r.status === "failed" ? r.status : null;
  if (!id || !name || !slug || !access || !status) return null;
  return { id, name, slug, access, status };
}

function decodeLearningItem(value: unknown): SearchLearningItem | null {
  const r = asRecord(value);
  if (!r) return null;
  const academyId = asUuid(r.academy_id);
  const academyName = asText(r.academy_name);
  const title = asText(r.title);
  const artwork = decodeArtwork(r.artwork);
  if (!academyId || !academyName || !title || artwork === undefined) return null;

  if (r.kind === "unit") {
    const id = asUuid(r.id);
    const completedCount = typeof r.completed_count === "number" ? r.completed_count : null;
    const totalCount = typeof r.total_count === "number" ? r.total_count : null;
    if (!id || completedCount === null || totalCount === null) return null;
    return { kind: "unit", id, academyId, academyName, title, artwork, completedCount, totalCount };
  }

  if (r.kind === "section") {
    const id = asUuid(r.id);
    const unitId = asUuid(r.unit_id);
    const unitTitle = asText(r.unit_title);
    if (!id || !unitId || !unitTitle) return null;
    return { kind: "section", id, unitId, unitTitle, academyId, academyName, title, artwork };
  }

  if (r.kind === "lesson") {
    const id = asUuid(r.id);
    const unitId = r.unit_id === null ? null : asUuid(r.unit_id);
    const unitTitle = r.unit_title === null ? null : asText(r.unit_title);
    const sectionId = r.section_id === null ? null : asUuid(r.section_id);
    const sectionTitle = r.section_title === null ? null : asText(r.section_title);
    const state = typeof r.state === "string" && LESSON_STATE_SET.has(r.state) ? (r.state as LessonState) : null;
    const lockReason = r.lock_reason === null ? null : r.lock_reason === "access" || r.lock_reason === "lesson_order" ? r.lock_reason : undefined;
    const openable = typeof r.openable === "boolean" ? r.openable : null;
    if (!id || (r.unit_id !== null && !unitId) || (r.unit_title !== null && !unitTitle) || (r.section_id !== null && !sectionId) || (r.section_title !== null && !sectionTitle) || !state || lockReason === undefined || openable === null) {
      return null;
    }
    return { kind: "lesson", id, academyId, academyName, title, unitId, unitTitle, sectionId, sectionTitle, state, lockReason, openable, artwork };
  }

  return null;
}

function decodeWorkItem(value: unknown): SearchWorkItem | null {
  const r = asRecord(value);
  if (!r) return null;
  const id = asUuid(r.id);
  const academyId = asUuid(r.academy_id);
  const academyName = asText(r.academy_name);
  const title = asText(r.title);
  if (!id || !academyId || !academyName || !title) return null;

  if (r.kind === "assignment") {
    const dueAt = r.due_at === null ? null : asText(r.due_at);
    const submitted = typeof r.submitted === "boolean" ? r.submitted : null;
    const blockedReason = r.blocked_reason === null ? null : asText(r.blocked_reason);
    const lessonTitle = r.lesson_title === null ? null : asText(r.lesson_title);
    if ((r.due_at !== null && !dueAt) || submitted === null || (r.blocked_reason !== null && !blockedReason) || (r.lesson_title !== null && !lessonTitle)) return null;
    return { kind: "assignment", id, academyId, academyName, title, dueAt, submitted, blockedReason, lessonTitle };
  }

  if (r.kind === "exam") {
    const opensAt = r.opens_at === null ? null : asText(r.opens_at);
    const closesAt = r.closes_at === null ? null : asText(r.closes_at);
    const phase = asText(r.phase);
    const action = asText(r.action);
    if ((r.opens_at !== null && !opensAt) || (r.closes_at !== null && !closesAt) || !phase || !action) return null;
    return { kind: "exam", id, academyId, academyName, title, opensAt, closesAt, phase, action };
  }

  return null;
}

function decodeRecentUnit(value: unknown): RecentUnitItem | null {
  const r = asRecord(value);
  if (!r) return null;
  const unitId = asUuid(r.unit_id);
  const academyId = asUuid(r.academy_id);
  const academyName = asText(r.academy_name);
  const title = asText(r.title);
  const artwork = decodeArtwork(r.artwork);
  const completedCount = typeof r.completed_count === "number" ? r.completed_count : null;
  const totalCount = typeof r.total_count === "number" ? r.total_count : null;
  if (!unitId || !academyId || !academyName || !title || artwork === undefined || completedCount === null || totalCount === null) {
    return null;
  }
  return { unitId, academyId, academyName, title, artwork, completedCount, totalCount };
}

function decodeStringSet(value: unknown): ReadonlySet<string> | null {
  if (!Array.isArray(value)) return null;
  const out = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string") return null;
    out.add(item);
  }
  return out;
}

function decodeNoteItem(value: unknown): SearchNoteItem | null {
  const r = asRecord(value);
  if (!r) return null;
  const kind = r.kind === "announcement" || r.kind === "academic_note" ? r.kind : null;
  const id = asUuid(r.id);
  const academyId = asUuid(r.academy_id);
  const academyName = asText(r.academy_name);
  const title = asText(r.title);
  const preview = typeof r.preview === "string" ? r.preview : null;
  const authorName = r.author_name === null || r.author_name === undefined ? null : asText(r.author_name);
  const createdAt = asText(r.created_at);
  const updatedAt = r.updated_at === null || r.updated_at === undefined ? null : asText(r.updated_at);
  const read = typeof r.read === "boolean" ? r.read : null;
  if (!kind || !id || !academyId || !academyName || !title || preview === null || !createdAt || read === null) return null;
  if ((r.author_name !== null && r.author_name !== undefined && !authorName) || (r.updated_at !== null && r.updated_at !== undefined && !updatedAt)) return null;
  return { kind, id, academyId, academyName, title, preview, authorName, createdAt, updatedAt, read };
}

function decodeAuthorized(value: unknown): AuthorizedSearchIndex | null | undefined {
  if (value === null || value === undefined) return null;
  const r = asRecord(value);
  if (!r) return undefined;
  const units = decodeStringSet(r.units);
  const lessons = decodeStringSet(r.lessons);
  const assignments = decodeStringSet(r.assignments);
  const exams = decodeStringSet(r.exams);
  const announcements = r.announcements === undefined ? new Set<string>() : decodeStringSet(r.announcements);
  const academicNotes = r.academic_notes === undefined ? new Set<string>() : decodeStringSet(r.academic_notes);
  if (!units || !lessons || !assignments || !exams || !announcements || !academicNotes) return undefined;
  return { units, lessons, assignments, exams, announcements, academicNotes };
}

export function decodeStudentSearch(body: unknown): StudentSearchResponse | null {
  const r = asRecord(body);
  if (!r || typeof r.query !== "string" || typeof r.truncated !== "boolean") return null;
  const scopeRec = asRecord(r.scope);
  if (!scopeRec) return null;
  const academyId = scopeRec.academy_id === null ? null : asUuid(scopeRec.academy_id);
  const type = typeof scopeRec.type === "string" && TYPE_SET.has(scopeRec.type) ? (scopeRec.type as SearchType) : null;
  if ((scopeRec.academy_id !== null && !academyId) || !type) return null;

  if (!Array.isArray(r.academies) || !Array.isArray(r.lessons) || !Array.isArray(r.work) || !Array.isArray(r.recent_units)) {
    return null;
  }
  const academies: SearchAcademyStatus[] = [];
  for (const item of r.academies) {
    const decoded = decodeAcademy(item);
    if (!decoded) return null;
    academies.push(decoded);
  }
  const lessons: SearchLearningItem[] = [];
  for (const item of r.lessons) {
    const decoded = decodeLearningItem(item);
    if (!decoded) return null;
    lessons.push(decoded);
  }
  const work: SearchWorkItem[] = [];
  for (const item of r.work) {
    const decoded = decodeWorkItem(item);
    if (!decoded) return null;
    work.push(decoded);
  }
  const notes: SearchNoteItem[] = [];
  if (r.notes !== undefined) {
    if (!Array.isArray(r.notes)) return null;
    for (const item of r.notes) {
      const decoded = decodeNoteItem(item);
      if (!decoded) return null;
      notes.push(decoded);
    }
  }
  const recentUnits: RecentUnitItem[] = [];
  for (const item of r.recent_units) {
    const decoded = decodeRecentUnit(item);
    if (!decoded) return null;
    recentUnits.push(decoded);
  }
  const authorized = decodeAuthorized(r.authorized);
  if (authorized === undefined) return null;

  return {
    query: r.query,
    scope: { academyId, type },
    academies,
    lessons,
    work,
    notes,
    recentUnits,
    authorized,
    truncated: r.truncated,
  };
}

function mapError(error: unknown): SearchErrorCode {
  if (error instanceof ApiError) {
    if (error.kind === "cancelled") return "cancelled";
    if (error.kind === "unauthenticated") return "unauthenticated";
    if (error.kind === "network") return "network";
    if (error.failure) {
      if (error.failure.code === "STUDENT_ACCOUNT_REQUIRED") return "student_required";
      if (error.failure.status === 404) return "not_found";
      if (error.failure.status === 429) return "rate_limited";
    }
  }
  return "failed";
}

export class ApiStudentSearchService implements StudentSearchService {
  private readonly api: ApiClient;

  constructor(api: ApiClient) {
    this.api = api;
  }

  async search({
    scope,
    query,
    type,
    academyId = null,
    signal,
  }: Readonly<{
    scope: AccountScope;
    query: string;
    type: SearchType;
    academyId?: string | null;
    signal?: AbortSignal;
  }>): Promise<SearchResult> {
    if (academyId !== null && !UUID.test(academyId)) return { ok: false, error: "not_found" };
    const trimmed = query.trim();
    const params: Record<string, string> = {};
    if (trimmed) params.q = trimmed;
    if (type !== "all") params.type = type;
    if (academyId) params.academy_id = academyId;
    try {
      const value = await this.api.get("/api/v1/student/search", {
        scope,
        signal,
        query: Object.keys(params).length ? params : undefined,
        decode: (body) => {
          const decoded = decodeStudentSearch(body);
          if (!decoded) throw new Error("Invalid search payload");
          return decoded;
        },
      });
      return { ok: true, value };
    } catch (error) {
      return { ok: false, error: mapError(error) };
    }
  }
}
