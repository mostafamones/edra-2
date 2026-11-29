import "@tanstack/react-start/server-only";

import type { StaffApiContext } from "@/lib/api/handler";
import { apiError, apiJson } from "@/lib/api/http";
import { academyMember } from "@/lib/supabase/membership";
import { readStudentAttendance, studentAttendanceSummary } from "@/modules/attendance/student";
import { getStudentRecord, listStudentRecords } from "./records/data";
import { DEFAULT_LIST_PARAMS, type StatusFilter } from "./records/list-params";

export async function listMcpStudents(context: StaffApiContext, academyId: string, input: { search: string; page: number; status: StatusFilter }) {
  const result = await listStudentRecords(academyId, { ...DEFAULT_LIST_PARAMS, search: input.search, status: input.status, pageIndex: input.page, pageSize: 20 }, context.authority);
  if (!result.ok) return apiError(context, result.status === 403 ? "FORBIDDEN" : result.status === 400 ? "INVALID_REQUEST" : "INTERNAL");
  const { rows, pageIndex, pageSize, total, academicYearId } = result.data;
  return apiJson(context, {
    academicYearId, total, nextPage: (pageIndex + 1) * pageSize < total ? pageIndex + 1 : null,
    students: rows.map(({ id, fullName, levelName, trackName, groupName, participationType, archivedAt, onlineAccount }) =>
      ({ id, fullName, levelName, trackName, groupName, participationType, archivedAt, onlineAccount })),
  });
}

export async function getMcpStudent(context: StaffApiContext, academyId: string, id: string) {
  const result = await getStudentRecord(academyId, id, context.authority);
  if (!result.ok) return apiError(context, result.status === 404 ? "NOT_FOUND" : result.status === 403 ? "FORBIDDEN" : "INTERNAL");
  const { fullName, academicYearId, levelId, trackId, primaryGroupId, participationType, archivedAt, onlineAccount, version } = result.data;
  return apiJson(context, { id, fullName, academicYearId, levelId, trackId, primaryGroupId, participationType, archivedAt, onlineAccount, version });
}

export async function getMcpStudentAttendance(context: StaffApiContext, academyId: string, id: string, recentLimit: number) {
  const member = await academyMember(academyId, context.authority);
  if (!member) return apiError(context, "FORBIDDEN");
  const { data: student, error } = await member.db.from("annual_student_records").select("academic_year_id")
    .eq("academy_id", academyId).eq("id", id).maybeSingle();
  if (error) return apiError(context, "INTERNAL");
  if (!student) return apiError(context, "NOT_FOUND");

  const rows = await readStudentAttendance(member.db, academyId, student.academic_year_id, id);
  const mandatory = rows.filter(row => row.mandatory);
  const { rate, ...counts } = studentAttendanceSummary(rows);
  const denominator = counts.present + counts.late + counts.absent;
  return apiJson(context, {
    student_record_id: id, academic_year_id: student.academic_year_id,
    source: "latest_published_mandatory_attendance", ...counts,
    rate_denominator: denominator,
    attendance_rate_percent: rate === null ? null : Math.round(rate * 100) / 100,
    displayed_attendance_percent: rate === null ? null : Math.round(rate),
    published_mandatory_sessions: mandatory.length, recent_sessions: mandatory.slice(0, recentLimit),
  });
}
