import "@tanstack/react-start/server-only";
import { z } from "zod";

import { listStudentRecords } from "./data";
import { DEFAULT_LIST_PARAMS } from "./list-params";
import type { StudentIndexPage, StudentIndexRow } from "./search-index";
import type { StudentRecordRow } from "./types";

/** The list RPC serves at most 100 rows per page; one call reads up to five of them. */
const RPC_PAGE = 100, RPC_PAGES = 5;
const inputSchema = z.object({ academyId: z.guid(), page: z.number().int().min(0).max(1000) });

function project(row: StudentRecordRow): StudentIndexRow {
  return {
    id: row.id, name: row.fullName, phone: row.studentPhone, parentPhone: row.parentPhone,
    levelId: row.levelId, trackId: row.trackId, groupId: row.primaryGroupId,
    placement: [row.levelName, row.trackName, row.groupName].filter(Boolean).join(" · "),
    archived: row.archivedAt !== null, version: row.version,
  };
}

/**
 * One slice of the open year's records (active and archived) as a minimal projection for the search menu.
 * Authority is listStudentRecords': the caller's membership, RLS and the list RPC.
 */
export async function readStudentSearchIndex(value: unknown): Promise<{ ok: true; data: StudentIndexPage } | { ok: false; status: number }> {
  const parsed = inputSchema.safeParse(value);
  if (!parsed.success) return { ok: false, status: 400 };
  const { academyId, page } = parsed.data;
  const read = (pageIndex: number) => listStudentRecords(academyId, { ...DEFAULT_LIST_PARAMS, status: "all", pageIndex, pageSize: RPC_PAGE });
  const first = await read(page * RPC_PAGES);
  if (!first.ok) return first;
  const { total, academicYearId } = first.data;
  const last = Math.min(RPC_PAGES, Math.ceil(total / RPC_PAGE) - page * RPC_PAGES);
  const rest = await Promise.all(Array.from({ length: Math.max(0, last - 1) }, (_, offset) => read(page * RPC_PAGES + offset + 1)));
  const rows = first.data.rows.map(project);
  for (const result of rest) {
    // A changed year or total mid-read is reported as a failure so the client restarts from the first slice.
    if (!result.ok) return result;
    if (result.data.academicYearId !== academicYearId || result.data.total !== total) return { ok: false, status: 409 };
    rows.push(...result.data.rows.map(project));
  }
  const nextPage = (page + 1) * RPC_PAGES * RPC_PAGE < total ? page + 1 : null;
  return { ok: true, data: { academicYearId, rows, total, nextPage } };
}
