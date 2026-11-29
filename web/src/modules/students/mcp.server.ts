import "@tanstack/react-start/server-only";

import type { StaffApiContext } from "@/lib/api/handler";
import { apiError, apiJson } from "@/lib/api/http";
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