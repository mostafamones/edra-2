import { z } from "zod";
import { recordLinkSchema } from "@/components/shared/records/model";

export const linkKind = z.enum(["session", "exam", "assignment", "content_lesson"]);
export const saveInput = z.object({
  academyId: z.guid(), id: z.guid(),
  note: z.object({
    studentId: z.guid().nullable(), sessionId: z.guid().nullable(),
    body: z.string().trim().min(1).max(5000), student: z.boolean(), parent: z.boolean(),
    records: z.array(z.object({ kind: linkKind, id: z.guid() }).strict()).max(10),
  }).strict().refine(n => Boolean(n.studentId) !== Boolean(n.sessionId)
    && (!n.sessionId || (!n.student && !n.parent))
    && !n.records.some(r => r.kind === "session" && r.id === n.sessionId)
    && new Set(n.records.map(r => r.kind + r.id)).size === n.records.length),
});
export type NoteTarget =
  | { session: { id: string; title: string; startedAt: string } }
  | { studentId?: string; record?: { kind: z.infer<typeof linkKind>; id: string; label: string } };

export const students = z.array(z.object({
  id: z.guid(), label: z.string(), level: z.string(), groupName: z.string().nullable(), code: z.string().nullable(),
}));
export type NoteStudent = z.infer<typeof students>[number];
export const source = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("report"), token: z.string().regex(/^([A-Za-z0-9]{12}|[A-Za-z0-9_-]{43})$/) }),
  z.object({ kind: z.literal("portal"), academyId: z.guid() }),
  z.object({ kind: z.enum(["student", "session", "exam", "assignment", "content_lesson", "preview"]), academyId: z.guid(), id: z.guid() }),
]);
export type NoteSource = z.infer<typeof source>;
const note = z.object({ id: z.guid(), body: z.string(), author: z.string(), created: z.string() });
export const staffNotes = z.array(note.extend({
  canDelete: z.boolean().optional(), subject: z.string(), student: z.boolean(), parent: z.boolean(), authorAvatarPath: z.string().nullable().optional(), records: z.array(recordLinkSchema),
}));
export const sharedNotes = z.array(note.extend({
  records: z.array(z.object({ kind: linkKind, label: z.string() })),
}));
