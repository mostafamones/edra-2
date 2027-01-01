import "@tanstack/react-start/server-only";

import { z } from "zod";

import type { StaffApiContext } from "@/lib/api/handler";
import { apiError, apiJson, readJson, snakeKeys, type ApiErrorCode } from "@/lib/api/http";
import { fetchAllPages } from "@/lib/supabase/paginate";
import { isAcademyManager } from "@/modules/academies/roles";
import { changeReportLinkAs, getReportLinkAs, getStaffParentReportAs, getStaffParentReportAttendanceAs } from "@/modules/family/report.server";
import {
  createStudentRecordAs, previewStudentGroupChangeAs, setStudentRecordsArchivedAs, setStudentRecordsGroupAs, updateStudentRecordAs,
} from "./operations.server";
import { getStudentRecord, listStudentRecords, staffContext } from "./data";
import { readListParams } from "./list-params";
import { canArchiveStudentRecords, canChangeStudentGroups, canEditStudentPlacement, canManageStudentSuspension } from "./permissions";
import { previewStudentSuspensionAs, setStudentSuspensionAs } from "./suspension-operations.server";
import type { StudentRecordErrorCode, StudentRecordFailure } from "./types";

/**
 * Staff student records for the bearer `/api/v1` contract (snake_case JSON), documented in
 * docs/api/students.openapi.yaml. Every operation runs as the token's user through the same server functions,
 * RPCs and RLS as the web pages (`staffContext` checks active membership; the RPCs recheck role, academy, year,
 * versions and revisions). The directory omits phone numbers; the record read returns them as the web record does.
 */

const guid = (value: string) => z.guid().safeParse(value).success;

const READ: Record<400 | 401 | 403 | 404 | 500, ApiErrorCode> = { 400: "INVALID_REQUEST", 401: "UNAUTHENTICATED", 403: "FORBIDDEN", 404: "NOT_FOUND", 500: "INTERNAL" };

/** Command failure codes → API codes. The web message travels with it; field errors as `details.fields`. */
const COMMAND: Record<StudentRecordErrorCode, ApiErrorCode> = {
  validation: "INVALID_REQUEST",
  forbidden: "FORBIDDEN",
  duplicate_student_phone: "DUPLICATE_STUDENT_PHONE",
  invalid_placement: "INVALID_PLACEMENT",
  stale_record: "STALE_RECORD",
  archived_record: "ARCHIVED_RECORD",
  year_unavailable: "YEAR_CLOSED",
  not_found: "NOT_FOUND",
  unavailable: "INTERNAL",
  incompatible_selection: "INVALID_PLACEMENT",
  import_state: "INVALID_REQUEST",
  stale_revision: "STALE_RECORD",
  stage_conflict: "INVALID_REQUEST",
  incomplete_staging: "INVALID_REQUEST",
  outcome_changed: "STALE_RECORD",
  stale_suspension: "STALE_SUSPENSION",
};

function commandFailure(context: StaffApiContext, result: StudentRecordFailure) {
  const code = COMMAND[result.code] ?? "INTERNAL";
  if (code === "INTERNAL") return apiError(context, code);
  return apiError(context, code, {
    message: result.message,
    ...(result.fieldErrors ? { details: { fields: snakeKeys(result.fieldErrors) } } : {}),
  });
}

const intParam = (value: string | null, fallback: number, min: number, max: number) => {
  if (value === null) return fallback;
  const number = Number(value);
  return Number.isInteger(number) && number >= min && number <= max ? number : null;
};

/**
 * GET /api/v1/academies/{academyId}/students — the open year's records with the web table's parameters
 * (`q`, `status`, `level`, `track`, `group`, `type`, `labels`, `access`, `standing`, `sort`, `page` from 1, `size`).
 */
export async function studentsResponse(context: StaffApiContext, academyId: string, params: URLSearchParams) {
  if (!guid(academyId)) return apiError(context, "NOT_FOUND");
  const { params: list, valid } = readListParams(params, 50);
  if (!valid) return apiError(context, "INVALID_REQUEST");
  const result = await listStudentRecords(academyId, list, context.authority);
  if (!result.ok) return apiError(context, READ[result.status]);
  const { academicYearId, rows, total, yearTotal, pageIndex, pageSize } = result.data;
  return apiJson(context, snakeKeys({
    academicYearId, total, yearTotal, page: pageIndex + 1, size: pageSize,
    students: rows.map((row) => ({
      id: row.id, fullName: row.fullName, studentPhone: row.studentPhone, parentPhone: row.parentPhone, levelId: row.levelId, levelName: row.levelName, trackId: row.trackId, trackName: row.trackName,
      primaryGroupId: row.primaryGroupId, groupName: row.groupName, participationType: row.participationType, archivedAt: row.archivedAt,
      version: row.version, onlineAccount: row.onlineAccount, manuallySuspended: row.manuallySuspended, suspensionRevision: row.suspensionRevision,
      labelIds: row.labelIds, standing: row.standing,
    })),
  }));
}

/** Valid ids, an active staff member and a record in this academy (any year); 404 otherwise. */
async function withRecord(
  context: StaffApiContext, academyId: string, recordId: string,
  handler: (record: { id: string; academic_year_id: string }, role: string) => Promise<Response>,
) {
  if (!guid(academyId) || !guid(recordId)) return apiError(context, "NOT_FOUND");
  const actor = await staffContext(academyId, context.authority);
  if (!actor) return apiError(context, "FORBIDDEN");
  const { data, error } = await actor.db.from("annual_student_records").select("id,academic_year_id")
    .eq("academy_id", academyId).eq("id", recordId).maybeSingle();
  if (error) return apiError(context, "INTERNAL");
  return data ? handler(data, actor.role) : apiError(context, "NOT_FOUND");
}

/**
 * GET /api/v1/academies/{academyId}/students/{recordId} — the record with resolved placement names, its year,
 * contacts, current code (only while the academy uses codes), standing, labels, access suspension and the
 * caller's permission hints.
 */
export async function studentResponse(context: StaffApiContext, academyId: string, recordId: string) {
  if (!guid(academyId) || !guid(recordId)) return apiError(context, "NOT_FOUND");
  const result = await getStudentRecord(academyId, recordId, context.authority);
  if (!result.ok) return apiError(context, READ[result.status]);
  const actor = await staffContext(academyId, context.authority);
  if (!actor) return apiError(context, "FORBIDDEN");
  const record = result.data;
  const { db } = actor;
  const [year, level, track, group, settings, code] = await Promise.all([
    db.from("academic_years").select("id,start_year,closed_at").eq("academy_id", academyId).eq("id", record.academicYearId).maybeSingle(),
    db.from("global_levels").select("name").eq("id", record.levelId).maybeSingle(),
    record.trackId ? db.from("academy_tracks").select("name").eq("academy_id", academyId).eq("id", record.trackId).maybeSingle() : null,
    record.primaryGroupId ? db.from("groups").select("name").eq("academy_id", academyId).eq("id", record.primaryGroupId).maybeSingle() : null,
    db.rpc("get_student_code_settings", { p_academy_id: academyId }),
    db.rpc("get_student_code_state", { p_academy_id: academyId, p_record_id: recordId }),
  ]);
  if (year.error || !year.data || level.error || track?.error || group?.error) return apiError(context, "INTERNAL");
  // Codes show only while the academy uses them, as on the web; an unreadable setting hides the code.
  const enabled = !settings.error && z.object({ enabled: z.boolean() }).safeParse(settings.data).data?.enabled === true;
  const currentCode = enabled && !code.error ? z.object({ code: z.string().nullable() }).safeParse(code.data).data?.code ?? null : null;
  const manager = isAcademyManager(actor.role);
  return apiJson(context, snakeKeys({
    id: record.id,
    academyStudentProfileId: record.academyStudentProfileId,
    fullName: record.fullName,
    studentPhone: record.studentPhone,
    parentPhone: record.parentPhone,
    academicYear: { id: year.data.id, startYear: year.data.start_year, closed: year.data.closed_at !== null },
    levelId: record.levelId, levelName: level.data?.name ?? record.levelId,
    trackId: record.trackId, trackName: track?.data?.name ?? null,
    primaryGroupId: record.primaryGroupId, groupName: group?.data?.name ?? null,
    participationType: record.participationType,
    archivedAt: record.archivedAt,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    version: record.version,
    studentCodes: { enabled, code: currentCode },
    onlineAccount: record.onlineAccount,
    manuallySuspended: record.manuallySuspended,
    suspensionRevision: record.suspensionRevision,
    latestSuspensionChange: record.latestSuspensionChange,
    labelIds: record.labelIds,
    standing: record.standing,
    actions: {
      editContact: true,
      editPlacement: canEditStudentPlacement(actor.role),
      archive: canArchiveStudentRecords(actor.role),
      changeGroup: canChangeStudentGroups(actor.role),
      suspend: canManageStudentSuspension(actor.role),
      previewParentReport: true,
      manageParentReportLink: manager,
    },
  }));
}

/** The web student page's summary rule (attendance `studentAttendanceSummary`): mandatory official values; no rate without any. */
function attendanceSummary(rows: { mandatory: boolean; status: string }[]) {
  const mandatory = rows.filter((row) => row.mandatory);
  const count = (status: string) => mandatory.filter((row) => row.status === status).length;
  const present = count("present"), late = count("late"), absent = count("absent");
  const denominator = present + late + absent;
  return { present, late, absent, excused: count("excused"), unknown: count("unknown"), rate: denominator ? ((present + late) / denominator) * 100 : null };
}

const attendanceRow = z.object({
  session_id: z.string(), session_started_at: z.string(), status: z.enum(["present", "late", "absent", "excused", "unknown"]),
  mandatory: z.boolean(), schedule_id: z.string().nullable(), origin: z.string().nullable(),
});

const attendancePageRpcSchema = z.object({
  academic_year_id: z.string(),
  total: z.number().int().nonnegative(),
  summary: z.object({
    present: z.number().int().nonnegative(),
    late: z.number().int().nonnegative(),
    absent: z.number().int().nonnegative(),
    excused: z.number().int().nonnegative(),
    unknown: z.number().int().nonnegative(),
    rate: z.number().nullable(),
  }),
  sessions: z.array(z.object({
    session_id: z.string(),
    title: z.string().nullable(),
    started_at: z.string(),
    status: z.enum(["present", "late", "absent", "excused", "unknown"]),
    mandatory: z.boolean(),
    origin: z.string().nullable(),
  })),
});

/**
 * GET /api/v1/academies/{academyId}/students/{recordId}/attendance?limit=&offset= — official (finalized, counted)
 * attendance of the record's own year, newest first. The summary covers the whole year; rows are paged.
 */
export async function studentAttendanceResponse(context: StaffApiContext, academyId: string, recordId: string, params: URLSearchParams) {
  const limit = intParam(params.get("limit"), 50, 1, 100);
  const offset = intParam(params.get("offset"), 0, 0, 100000);
  if (limit === null || offset === null) return apiError(context, "INVALID_REQUEST");
  return withRecord(context, academyId, recordId, async (record) => {
    const db = context.authority.db;
    try {
      // Single-query SQL summary + paginated rows + session titles; fall back to full scan if un-migrated.
      const rpc = await (db as unknown as {
        rpc: (name: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { code?: string; message?: string } | null }>;
      }).rpc("get_student_attendance_page", {
        p_academy_id: academyId,
        p_record_id: recordId,
        p_limit: limit,
        p_offset: offset,
      });
      if (!rpc.error && rpc.data) {
        const parsed = attendancePageRpcSchema.parse(rpc.data);
        return apiJson(context, {
          academic_year_id: parsed.academic_year_id,
          summary: parsed.summary,
          total: parsed.total,
          limit,
          offset,
          sessions: parsed.sessions,
        });
      }
      if (rpc.error && rpc.error.code !== "PGRST202") return apiError(context, "INTERNAL");

      const rows = (await fetchAllPages((from, to) => db.from("counted_attendance")
        .select("session_id,session_started_at,status,mandatory,schedule_id,origin")
        .eq("academy_id", academyId).eq("academic_year_id", record.academic_year_id).eq("annual_student_record_id", recordId)
        .order("session_started_at", { ascending: false }).order("session_id").range(from, to))).map((row) => attendanceRow.parse(row));
      const page = rows.slice(offset, offset + limit);
      const ids = [...new Set(page.map((row) => row.session_id))];
      const titles = new Map<string, string>();
      if (ids.length) {
        const { data, error } = await db.from("sessions").select("id,schedule_title").eq("academy_id", academyId).in("id", ids);
        if (error) return apiError(context, "INTERNAL");
        for (const session of data ?? []) titles.set(session.id, session.schedule_title);
      }
      return apiJson(context, snakeKeys({
        academicYearId: record.academic_year_id,
        summary: attendanceSummary(rows),
        total: rows.length, limit, offset,
        sessions: page.map((row) => ({
          sessionId: row.session_id, title: titles.get(row.session_id) ?? null, startedAt: row.session_started_at,
          status: row.status, mandatory: row.mandatory, origin: row.origin,
        })),
      }));
    } catch {
      return apiError(context, "INTERNAL");
    }
  });
}

/** One staff RPC page (`p_offset`), parsed as-is; the RPC rechecks staff membership and the record's academy. */
async function rpcPage(
  context: StaffApiContext, academyId: string, recordId: string, params: URLSearchParams,
  name: "staff_student_assessments" | "staff_student_learning", schema: z.ZodType,
) {
  const offset = intParam(params.get("offset"), 0, 0, 100000);
  // Only the assessment history pages by `limit` (1–50, default 24); learning keeps its fixed page.
  const limit = name === "staff_student_assessments" ? intParam(params.get("limit"), 24, 1, 50) : 24;
  if (offset === null || limit === null) return apiError(context, "INVALID_REQUEST");
  return withRecord(context, academyId, recordId, async () => {
    const { data, error } = name === "staff_student_assessments"
      ? await context.authority.db.rpc(name, { p_academy_id: academyId, p_record_id: recordId, p_offset: offset, p_limit: limit })
      : await context.authority.db.rpc(name, { p_academy_id: academyId, p_record_id: recordId, p_offset: offset });
    if (error) return apiError(context, error.message === "forbidden" ? "FORBIDDEN" : error.message === "not_found" ? "NOT_FOUND" : "INTERNAL");
    const parsed = schema.safeParse(data);
    return parsed.success ? apiJson(context, snakeKeys({ offset, ...(parsed.data as object) })) : apiError(context, "INTERNAL");
  });
}

const score = z.union([z.string(), z.number()]).transform(String);
const assessmentItem = z.object({
  id: z.string(), title: z.string(), kind: z.enum(["assignment", "exam"]), work: z.string().nullable(), complete: z.boolean(),
  score: score.nullable(), maximum: score.nullable(), publicationState: z.string().nullable(),
  publication: z.object({ total: score, max_score: score.optional(), published_at: z.string() }).nullable(),
  action: z.enum(["mark", "announce"]).nullable().default(null), version: z.number().nullable().default(null),
  scoringRevision: z.number().nullable().default(null),
});
const assessmentsSchema = z.object({
  total: z.number(),
  /** First page only: the year's counts and every item that needs action (marking first). */
  counts: z.object({ mark: z.number(), announce: z.number(), announced: z.number() }).nullable().default(null),
  needsAction: z.array(assessmentItem).nullable().default(null),
  items: z.array(assessmentItem),
});

/**
 * GET .../students/{recordId}/assessments?offset=&limit= — the web student page's assessment history
 * (`staff_student_assessments`): private marking (`score`/`maximum`) and the announced result (`publication`)
 * stay separate, so a pending correction never replaces the official result. Each item names its `action`
 * (mark / announce) and the versions an announcement sends; the first page adds the year's `counts` and `needs_action`.
 */
export const studentAssessmentsResponse = (context: StaffApiContext, academyId: string, recordId: string, params: URLSearchParams) =>
  rpcPage(context, academyId, recordId, params, "staff_student_assessments", assessmentsSchema);

const learningSchema = z.object({
  total: z.number(), started: z.number(), completed: z.number(),
  lessons: z.array(z.object({ id: z.string(), title: z.string(), access: z.unknown(), progress: z.unknown() })),
});

/** GET .../students/{recordId}/learning?offset= — lessons in the record's scope with access and progress (`staff_student_learning`). */
export const studentLearningResponse = (context: StaffApiContext, academyId: string, recordId: string, params: URLSearchParams) =>
  rpcPage(context, academyId, recordId, params, "staff_student_learning", learningSchema);

const recordBody = z.object({
  academic_year_id: z.string(), full_name: z.string(), student_phone: z.string(), parent_phone: z.string(),
  level_id: z.string(), track_id: z.string().nullable().default(null), primary_group_id: z.string().nullable().default(null),
  participation_type: z.string(),
});
const toInput = (academyId: string, body: z.infer<typeof recordBody>) => ({
  academyId, academicYearId: body.academic_year_id, fullName: body.full_name, studentPhone: body.student_phone, parentPhone: body.parent_phone,
  levelId: body.level_id, trackId: body.track_id, primaryGroupId: body.primary_group_id, participationType: body.participation_type,
});

/**
 * POST /api/v1/academies/{academyId}/students — create a record in the named open year (`createStudentRecordAs`;
 * every staff role, placement validated by the database). Not idempotent: the student phone is unique per year, so
 * a repeat after a lost answer returns DUPLICATE_STUDENT_PHONE instead of a second record.
 */
export async function createStudentResponse(context: StaffApiContext, request: Request, academyId: string) {
  if (!guid(academyId)) return apiError(context, "NOT_FOUND");
  const body = recordBody.safeParse(await readJson(request));
  if (!body.success) return apiError(context, "INVALID_REQUEST");
  const result = await createStudentRecordAs(context.authority, toInput(academyId, body.data));
  return result.ok ? apiJson(context, snakeKeys(result.data), 201) : commandFailure(context, result);
}

/**
 * PATCH /api/v1/academies/{academyId}/students/{recordId} — the full record with `expected_version`
 * (`updateStudentRecordAs`). A changed record is STALE_RECORD and nothing is written; instructors may change name
 * and phones only (the database compares placement against the stored record).
 */
export async function updateStudentResponse(context: StaffApiContext, request: Request, academyId: string, recordId: string) {
  if (!guid(academyId) || !guid(recordId)) return apiError(context, "NOT_FOUND");
  const body = recordBody.extend({ expected_version: z.number().int().positive() }).safeParse(await readJson(request));
  if (!body.success) return apiError(context, "INVALID_REQUEST");
  const result = await updateStudentRecordAs(context.authority, recordId, body.data.expected_version, toInput(academyId, body.data));
  return result.ok ? apiJson(context, snakeKeys(result.data)) : commandFailure(context, result);
}

const versions = z.array(z.object({ id: z.string(), version: z.number().int() }));

/** POST .../students/archive — archive or restore records atomically with their versions (managers). */
export async function archiveStudentsResponse(context: StaffApiContext, request: Request, academyId: string) {
  const body = z.object({ academic_year_id: z.string(), records: versions, archived: z.boolean() }).safeParse(await readJson(request));
  if (!guid(academyId) || !body.success) return apiError(context, "INVALID_REQUEST");
  const result = await setStudentRecordsArchivedAs(context.authority, academyId, body.data.academic_year_id, body.data.records, body.data.archived);
  return result.ok ? apiJson(context, snakeKeys(result.data)) : commandFailure(context, result);
}

const groupBody = z.object({ academic_year_id: z.string(), records: versions, group_id: z.string().nullable() });

/**
 * POST .../students/group-preview — fresh current → proposed placement of the selected records and every blocking
 * problem (missing, changed since selection, archived, outside the group's level or track), before a group change.
 */
export async function previewStudentGroupResponse(context: StaffApiContext, request: Request, academyId: string) {
  const body = groupBody.partial({ group_id: true }).safeParse(await readJson(request));
  if (!guid(academyId) || !body.success) return apiError(context, "INVALID_REQUEST");
  const result = await previewStudentGroupChangeAs(context.authority, { academyId, academicYearId: body.data.academic_year_id }, body.data.records, body.data.group_id);
  return result.ok ? apiJson(context, snakeKeys(result.data)) : commandFailure(context, result);
}

/**
 * POST .../students/group — add or move records into one group, or remove their group (`group_id: null`), all or
 * nothing with their versions (managers). Records already there are reported unchanged; capacity is not checked.
 */
export async function setStudentGroupResponse(context: StaffApiContext, request: Request, academyId: string) {
  const body = groupBody.safeParse(await readJson(request));
  if (!guid(academyId) || !body.success) return apiError(context, "INVALID_REQUEST");
  const result = await setStudentRecordsGroupAs(context.authority, { academyId, academicYearId: body.data.academic_year_id }, body.data.records, body.data.group_id);
  return result.ok ? apiJson(context, snakeKeys(result.data)) : commandFailure(context, result);
}

/** POST .../students/suspension-preview — each record's profile suspension state and revision (managers). */
export async function previewSuspensionResponse(context: StaffApiContext, request: Request, academyId: string) {
  const body = z.object({ record_ids: z.array(z.string()) }).safeParse(await readJson(request));
  if (!guid(academyId) || !body.success) return apiError(context, "INVALID_REQUEST");
  const result = await previewStudentSuspensionAs(context.authority, { academyId, recordIds: body.data.record_ids });
  return result.ok ? apiJson(context, snakeKeys({ records: result.data })) : commandFailure(context, result);
}

/**
 * POST .../students/suspension — suspend or restore online access for the records' profiles with their revisions
 * and one optional reason (managers). A stale revision rejects the whole call (STALE_SUSPENSION), so a delayed
 * retry can't undo a newer opposite change; profiles already in the desired state are reported unchanged.
 */
export async function setSuspensionResponse(context: StaffApiContext, request: Request, academyId: string) {
  const body = z.object({
    records: z.array(z.object({ id: z.string(), revision: z.number().int() })), suspended: z.boolean(), reason: z.string().nullable().default(null),
  }).safeParse(await readJson(request));
  if (!guid(academyId) || !body.success) return apiError(context, "INVALID_REQUEST");
  const result = await setStudentSuspensionAs(context.authority, { academyId, ...body.data });
  return result.ok ? apiJson(context, snakeKeys(result.data)) : commandFailure(context, result);
}

const FAMILY: Record<string, ApiErrorCode> = {
  forbidden: "FORBIDDEN", not_found: "NOT_FOUND", archived_record: "ARCHIVED_RECORD", year_unavailable: "YEAR_CLOSED", validation: "INVALID_REQUEST",
};
const familyFailure = (context: StaffApiContext, failure: { code: string; message: string }) =>
  FAMILY[failure.code] ? apiError(context, FAMILY[failure.code], { message: failure.message }) : apiError(context, "INTERNAL");

/** GET .../students/{recordId}/parent-report — the staff preview of the parent's report (every staff role). */
export async function parentReportResponse(context: StaffApiContext, academyId: string, recordId: string) {
  if (!guid(academyId) || !guid(recordId)) return apiError(context, "NOT_FOUND");
  const result = await getStaffParentReportAs(context.authority, { academyId, recordId });
  return result.ok ? apiJson(context, snakeKeys(result.data)) : familyFailure(context, result);
}

/** GET .../students/{recordId}/parent-report/attendance?before=&before_id= — older report attendance (20 rows). */
export async function parentReportAttendanceResponse(context: StaffApiContext, academyId: string, recordId: string, params: URLSearchParams) {
  if (!guid(academyId) || !guid(recordId)) return apiError(context, "NOT_FOUND");
  const result = await getStaffParentReportAttendanceAs(context.authority, { academyId, recordId }, { before: params.get("before"), beforeId: params.get("before_id") });
  if (!result.ok) return apiError(context, result.reason === "error" ? "INTERNAL" : "INVALID_REQUEST");
  return apiJson(context, snakeKeys({ items: result.items }));
}

/**
 * GET / POST .../students/{recordId}/parent-report/link — the private parent link (Owners, Head Admins, Admins).
 * Reading creates the record's link on first use, as on the web; POST `{ "action": "replace" }` closes it and issues
 * a new one (the old link never reopens). The URL is a credential: show it only to the manager who asked.
 */
export async function reportLinkResponse(context: StaffApiContext, request: Request, academyId: string, recordId: string) {
  if (!guid(academyId) || !guid(recordId)) return apiError(context, "NOT_FOUND");
  if (request.method === "GET") {
    const result = await getReportLinkAs(context.authority, { academyId, recordId });
    return result.ok ? apiJson(context, snakeKeys(result.data)) : familyFailure(context, result);
  }
  const body = z.object({ action: z.literal("replace") }).safeParse(await readJson(request));
  if (!body.success) return apiError(context, "INVALID_REQUEST");
  const result = await changeReportLinkAs(context.authority, { academyId, recordId, action: body.data.action });
  return result.ok ? apiJson(context, snakeKeys(result.data)) : familyFailure(context, result);
}
