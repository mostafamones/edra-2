import "@tanstack/react-start/server-only";

import { z } from "zod";

import type { Authority, Db } from "@/lib/supabase/authority";

/**
 * Student academic notes domain operations for the bearer `/api/v1/student/*` contract.
 * Reuses the database SECURITY DEFINER RPCs enforcing account isolation, latest explicitly
 * shared version, private-edit isolation, retraction removal, shared read state, and
 * per-record link authority rechecks.
 */

export const academicNoteListItemSchema = z.object({
  id: z.guid(),
  academyId: z.guid(),
  academyName: z.string(),
  authorName: z.string(),
  excerpt: z.string(),
  createdAt: z.string(),
  updatedAt: z.string().nullable(),
  read: z.boolean(),
  recordCount: z.number().int().min(0),
});
export type StudentAcademicNoteListItem = z.infer<typeof academicNoteListItemSchema>;

export const academicNotesPageSchema = z.object({
  unread: z.number().int().min(0),
  items: z.array(academicNoteListItemSchema),
  hasMore: z.boolean(),
});
export type StudentAcademicNotesPage = z.infer<typeof academicNotesPageSchema>;

export const academicNoteLinkSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("session"),
    label: z.string(),
    target: z.object({
      kind: z.literal("session"),
      academyId: z.guid(),
      sessionId: z.guid(),
      startsAt: z.string().nullable(),
      endsAt: z.string().nullable(),
      location: z.string().nullable(),
    }),
  }),
  z.object({
    kind: z.literal("assignment"),
    label: z.string(),
    target: z.object({
      kind: z.literal("assignment"),
      academyId: z.guid(),
      assignmentId: z.guid(),
    }),
  }),
  z.object({
    kind: z.literal("exam"),
    label: z.string(),
    target: z.object({
      kind: z.literal("exam"),
      academyId: z.guid(),
      examId: z.guid(),
    }),
  }),
  z.object({
    kind: z.literal("content_lesson"),
    label: z.string(),
    target: z.object({
      kind: z.literal("content_lesson"),
      academyId: z.guid(),
      lessonId: z.guid(),
      title: z.string(),
    }),
  }),
  z.object({
    kind: z.literal("result"),
    label: z.string(),
    target: z.object({
      kind: z.literal("result"),
      academyId: z.guid(),
    }),
  }),
]);
export type StudentAcademicNoteLink = z.infer<typeof academicNoteLinkSchema>;

export const openedAcademicNoteSchema = z.union([
  z.object({
    kind: z.literal("academic_note"),
    state: z.literal("published"),
    id: z.guid(),
    academyId: z.guid(),
    title: z.string(),
    body: z.string(),
    publishedAt: z.string(),
    updatedAt: z.string().nullable(),
    academy: z.object({
      name: z.string(),
      slug: z.string().nullable(),
      icon: z.string().nullable(),
      bannerArtwork: z.string().nullable(),
      bannerColor: z.string().nullable(),
    }),
    context: z.object({ level: z.string().optional(), group: z.string().optional() }).nullable(),
    author: z.object({ name: z.string().nullable() }),
    links: z.array(academicNoteLinkSchema),
    read: z.boolean(),
    reactionsSupported: z.literal(false),
  }),
  z.object({ state: z.enum(["unavailable", "withdrawn"]) }),
]);
export type OpenedStudentAcademicNote = z.infer<typeof openedAcademicNoteSchema>;

export const sharedNoteSearchItemSchema = z.object({
  kind: z.enum(["announcement", "academic_note"]),
  id: z.guid(),
  academyId: z.guid(),
  academyName: z.string(),
  title: z.string(),
  preview: z.string(),
  authorName: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string().nullable(),
  read: z.boolean(),
});
export type SharedNoteSearchItem = z.infer<typeof sharedNoteSearchItemSchema>;

export const sharedNotesSearchSchema = z.object({
  items: z.array(sharedNoteSearchItemSchema),
  authorizedAnnouncements: z.array(z.string()),
  authorizedAcademicNotes: z.array(z.string()),
});
export type SharedNotesSearchResult = z.infer<typeof sharedNotesSearchSchema>;

export type StudentAcademicNotesError = "validation" | "unauthenticated" | "not_found" | "unavailable";
export type StudentAcademicNotesResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: StudentAcademicNotesError };

type RpcResult = { data: unknown; error: { code?: string; message?: string } | null };
const rpc = (db: Db, name: string, args: Record<string, unknown>) =>
  (db.rpc as unknown as (n: string, a: Record<string, unknown>) => PromiseLike<RpcResult>)(name, args);

function mapError(error: { code?: string; message?: string }): StudentAcademicNotesError {
  if (error.code === "EDRA_SESSION_INACTIVE" || error.message === "student_unavailable") return "unauthenticated";
  if (error.message === "validation") return "validation";
  if (error.message === "not_found") return "not_found";
  return "unavailable";
}

export async function listStudentAcademicNotes(
  authority: Authority,
  input: {
    academyId: string | null;
    before: string | null;
    beforeId: string | null;
    limit: number;
  },
): Promise<StudentAcademicNotesResult<StudentAcademicNotesPage>> {
  try {
    const { data, error } = await rpc(authority.db, "list_my_student_academic_notes", {
      p_academy_id: input.academyId,
      p_before: input.before,
      p_before_id: input.beforeId,
      p_limit: input.limit,
    });
    if (error) return { ok: false, code: mapError(error) };
    const parsed = academicNotesPageSchema.safeParse(data);
    return parsed.success ? { ok: true, data: parsed.data } : { ok: false, code: "unavailable" };
  } catch {
    return { ok: false, code: "unavailable" };
  }
}

export async function openStudentAcademicNote(
  authority: Authority,
  academyId: string,
  id: string,
): Promise<StudentAcademicNotesResult<OpenedStudentAcademicNote>> {
  try {
    const { data, error } = await rpc(authority.db, "open_my_student_academic_note", {
      p_academy_id: academyId,
      p_id: id,
    });
    if (error) return { ok: false, code: mapError(error) };
    const parsed = openedAcademicNoteSchema.safeParse(data);
    return parsed.success ? { ok: true, data: parsed.data } : { ok: false, code: "unavailable" };
  } catch {
    return { ok: false, code: "unavailable" };
  }
}

export async function searchStudentSharedNotes(
  authority: Authority,
  input: { academyId: string | null; query: string; limit?: number },
): Promise<StudentAcademicNotesResult<SharedNotesSearchResult>> {
  try {
    const { data, error } = await rpc(authority.db, "search_my_student_shared_notes", {
      p_academy_id: input.academyId,
      p_query: input.query,
      p_limit: input.limit ?? 60,
    });
    if (error) return { ok: false, code: mapError(error) };
    const parsed = sharedNotesSearchSchema.safeParse(data);
    return parsed.success ? { ok: true, data: parsed.data } : { ok: false, code: "unavailable" };
  } catch {
    return { ok: false, code: "unavailable" };
  }
}
