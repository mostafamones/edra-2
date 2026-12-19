import "@tanstack/react-start/server-only";

import { z } from "zod";

import { ACADEMY_TIME_ZONE } from "@/lib/academy-time";
import { withStudentApi, type StaffApiContext } from "@/lib/api/handler";
import { apiError, apiJson, preflight, snakeKeys } from "@/lib/api/http";

import {
  listStudentAcademicNotes,
  openStudentAcademicNote,
  type StudentAcademicNotesError,
} from "./student.server";

/**
 * Bearer `/api/v1/student/academic-notes*` handlers for Profile -> Academic notes and Shared note detail.
 * Read-only for students: no student composer and no reactions on academic notes.
 */

const READ = "GET, OPTIONS";

const listQuery = z.object({
  academy_id: z.guid().optional(),
  before: z.iso.datetime({ offset: true }).optional(),
  before_id: z.guid().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(30),
}).strict().refine((value) => (value.before === undefined) === (value.before_id === undefined));

const detailQuery = z.object({
  academy_id: z.guid(),
}).strict();

function queryEntries(request: Request): Record<string, string> | null {
  const entries = [...new URL(request.url).searchParams.entries()];
  if (new Set(entries.map(([key]) => key)).size !== entries.length) return null;
  return Object.fromEntries(entries);
}

function fail(context: StaffApiContext, code: StudentAcademicNotesError): Response {
  switch (code) {
    case "validation":
      return apiError(context, "INVALID_REQUEST");
    case "unauthenticated":
      return apiError(context, "UNAUTHENTICATED");
    case "not_found":
      return apiError(context, "NOT_FOUND");
    default:
      return apiError(context, "SERVICE_UNAVAILABLE");
  }
}

/** GET /api/v1/student/academic-notes — Profile -> Academic notes history with shared read state and academy filter. */
export const studentAcademicNotes = {
  GET: (request: Request) => withStudentApi(request, READ, "read", async (context) => {
    const raw = queryEntries(request);
    if (!raw) return apiError(context, "INVALID_REQUEST");
    const parsed = listQuery.safeParse(raw);
    if (!parsed.success) return apiError(context, "INVALID_REQUEST");
    const result = await listStudentAcademicNotes(context.authority, {
      academyId: parsed.data.academy_id ?? null,
      before: parsed.data.before ?? null,
      beforeId: parsed.data.before_id ?? null,
      limit: parsed.data.limit,
    });
    if (!result.ok) return fail(context, result.code);
    return apiJson(context, snakeKeys({
      scope: { academyId: parsed.data.academy_id ?? null },
      timeZone: ACADEMY_TIME_ZONE,
      ...result.data,
    }));
  }),
  OPTIONS: (request: Request) => preflight(request, READ),
};

/** GET /api/v1/student/academic-notes/{noteId}?academy_id= — opens one explicitly shared academic note (marks read, rechecks links). */
export const studentAcademicNoteDetail = {
  GET: (request: Request, params: { noteId: string }) => withStudentApi(request, READ, "read", async (context) => {
    if (!z.guid().safeParse(params.noteId).success) return apiError(context, "NOT_FOUND");
    const raw = queryEntries(request);
    if (!raw) return apiError(context, "INVALID_REQUEST");
    const parsed = detailQuery.safeParse(raw);
    if (!parsed.success) return apiError(context, "INVALID_REQUEST");
    const result = await openStudentAcademicNote(context.authority, parsed.data.academy_id, params.noteId);
    if (!result.ok) return fail(context, result.code);
    return apiJson(context, snakeKeys({ timeZone: ACADEMY_TIME_ZONE, ...result.data }));
  }),
  OPTIONS: (request: Request) => preflight(request, READ),
};
