import "@tanstack/react-start/server-only";

import { z } from "zod";

import { withStaffApi, type StaffApiContext } from "@/lib/api/handler";
import { apiError, apiJson, preflight, readJson, snakeKeys, type ApiErrorCode } from "@/lib/api/http";

import { searchRecords } from "@/modules/announcements/server";

import { linkKind, saveInput } from "./model";
import { findStudents, NoteReadError, readNotes, writeNote, type NoteFailure } from "./server";

/**
 * The academic-notes part of the bearer `/api/v1` contract (snake_case JSON), documented in
 * docs/api/notes.openapi.yaml. Handlers call the same domain operations as the web composer and history, as the
 * token's user, so membership, tenant, year and record rules stay in the database. Staff only: students read shared
 * notes in the cookie learning portal and parents in their private report.
 */

const CODES: Record<NoteFailure, ApiErrorCode> = {
  forbidden: "FORBIDDEN",
  invalid_note: "INVALID_REQUEST",
  invalid_subject: "TARGET_UNAVAILABLE",
  invalid_records: "RECORD_UNAVAILABLE",
  note_conflict: "IDEMPOTENCY_CONFLICT",
  unavailable: "INTERNAL",
};
const MESSAGES: Partial<Record<NoteFailure, string>> = {
  invalid_subject: "The student or session is not active in this academy's open year.",
};

const fail = (context: StaffApiContext, code: NoteFailure) =>
  apiError(context, CODES[code], MESSAGES[code] ? { message: MESSAGES[code] } : undefined);

async function read<T>(context: StaffApiContext, load: () => Promise<T>) {
  try {
    return apiJson(context, snakeKeys({ items: await load() }));
  } catch (error) {
    return fail(context, error instanceof NoteReadError ? error.code : "unavailable");
  }
}

type Params = Record<string, string>;
type Run = (context: StaffApiContext, request: Request, params: Params) => Promise<Response>;
type Method = "GET" | "POST";
function route<M extends Method>(methods: string, handlers: Record<M, ["read" | "write", Run]>) {
  const out = {} as Record<M, (request: Request, params: Params) => Promise<Response>>;
  for (const method of Object.keys(handlers) as M[]) {
    const [kind, run] = handlers[method];
    out[method] = (request, params) => withStaffApi(request, methods, kind, (context) => {
      if (!Object.values(params).every((value) => z.guid().safeParse(value).success)) return Promise.resolve(apiError(context, "NOT_FOUND"));
      return run(context, request, params);
    });
  }
  return { ...out, OPTIONS: (request: Request) => preflight(request, methods) };
}

const query = (request: Request) => Object.fromEntries(new URL(request.url).searchParams);
const offset = z.coerce.number().int().min(0).max(100_000).default(0);
const listQuery = z.object({
  kind: z.enum(["student", "session", "exam", "assignment", "content_lesson"]),
  id: z.guid(),
  offset,
});
const createBody = z.object({
  body: z.string(),
  student_id: z.guid().nullable().default(null),
  session_id: z.guid().nullable().default(null),
  share_with_student: z.boolean().default(false),
  share_with_parent: z.boolean().default(false),
  records: z.array(z.object({ kind: linkKind, id: z.guid() }).strict()).max(10).default([]),
}).strict();

/**
 * GET /api/v1/academies/{academyId}/notes?kind=&id=&offset= lists a student's, a session's or a record's notes,
 * newest first, ten per page. POST creates one; the `Idempotency-Key` header (a UUID) is the note id.
 */
export const notes = route("GET, POST, OPTIONS", {
  GET: ["read", async (context, request, { academyId }) => {
    const q = listQuery.safeParse(query(request));
    if (!q.success) return apiError(context, "INVALID_REQUEST");
    return read(context, () => readNotes({ kind: q.data.kind, academyId, id: q.data.id }, q.data.offset, context.authority));
  }],
  POST: ["write", async (context, request, { academyId }) => {
    const id = request.headers.get("idempotency-key")?.trim() ?? "";
    if (!z.guid().safeParse(id).success) {
      return apiError(context, "INVALID_REQUEST", { message: "Send an Idempotency-Key header containing a UUID; it becomes the note id. Reuse it when retrying." });
    }
    const input = createBody.safeParse(await readJson(request));
    const value = input.success && saveInput.safeParse({ academyId, id, note: {
      body: input.data.body, studentId: input.data.student_id, sessionId: input.data.session_id,
      student: input.data.share_with_student, parent: input.data.share_with_parent, records: input.data.records,
    } });
    if (!value || !value.success) return apiError(context, "INVALID_REQUEST");
    const failure = await writeNote(value.data, context.authority);
    return failure ? fail(context, failure) : apiJson(context, { id }, 201);
  }],
});

/** GET /api/v1/academies/{academyId}/notes/students?q=&id=&offset= finds active open-year students for a note, thirty per page. */
export const students = route("GET, OPTIONS", {
  GET: ["read", async (context, request, { academyId }) => {
    const q = z.object({ q: z.string().max(100).default(""), id: z.guid().optional(), offset }).safeParse(query(request));
    if (!q.success) return apiError(context, "INVALID_REQUEST");
    return read(context, () => findStudents({ academyId, search: q.data.q, id: q.data.id, offset: q.data.offset }, context.authority));
  }],
});

/** GET /api/v1/academies/{academyId}/notes/shared?student_id=&offset= previews what the student's parent sees. */
export const shared = route("GET, OPTIONS", {
  GET: ["read", async (context, request, { academyId }) => {
    const q = z.object({ student_id: z.guid(), offset }).safeParse(query(request));
    if (!q.success) return apiError(context, "INVALID_REQUEST");
    return read(context, () => readNotes({ kind: "preview", academyId, id: q.data.student_id }, q.data.offset, context.authority));
  }],
});

/**
 * GET /api/v1/academies/{academyId}/notes/records?q=&offset= searches records a note can attach (sessions,
 * assignments, exams and lessons), using the web composer's record search. Pages hold up to 36 records before
 * other kinds are removed, so use `has_more` and the next `offset` rather than counting items.
 */
export const records = route("GET, OPTIONS", {
  GET: ["read", async (context, request, { academyId }) => {
    const q = z.object({ q: z.string().max(100).default(""), offset: z.coerce.number().int().min(0).max(10_000).default(0) }).safeParse(query(request));
    if (!q.success) return apiError(context, "INVALID_REQUEST");
    const result = await searchRecords({ academyId, query: q.data.q, offset: q.data.offset }, context.authority);
    if (!result.ok) return apiError(context, result.code === "validation" ? "INVALID_REQUEST" : result.code === "forbidden" ? "FORBIDDEN" : "INTERNAL");
    const items = result.data.items.filter(item => linkKind.safeParse(item.kind).success);
    return apiJson(context, snakeKeys({ items, hasMore: result.data.hasMore }));
  }],
});
