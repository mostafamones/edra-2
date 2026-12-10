import { z } from "zod";
import { createClient } from "@/lib/supabase/client";
import { accessSchema } from "../access/types";
import { lessonProgressSchema } from "./types";
const schema = z.object({ total:z.number(), started:z.number(), completed:z.number(), lessons:z.array(z.object({id:z.string(),title:z.string(),access:accessSchema,progress:lessonProgressSchema})) });
export async function loadStaffStudentLearning(academyId:string,recordId:string,offset:number,signal:AbortSignal) {
  const {data,error} = await createClient().rpc("staff_student_learning",{p_academy_id:academyId,p_record_id:recordId,p_offset:offset}).abortSignal(signal);
  if(error) throw new Error("Couldn’t load student learning. Try again.");
  return schema.parse(data);
}

const lessonSchema = z.object({ unlocked: z.number(), completed: z.number(), averageCompleted: z.number().nullable(), total: z.number() });
/** Progress across every student unlocked for a lesson, against its live publication. */
export async function loadStaffLessonLearning(academyId: string, lessonId: string, signal: AbortSignal) {
  const { data, error } = await createClient().rpc("staff_lesson_learning", { p_academy_id: academyId, p_lesson_id: lessonId }).abortSignal(signal);
  if (error) throw new Error("Couldn’t load lesson progress. Try again.");
  return lessonSchema.parse(data);
}

/** Labels for an expanded staff progress row, from the published snapshot, never the draft.
 * Both reads retain the existing staff RLS and academy boundary. No media URLs are loaded.
 */
export async function loadStaffLessonMaterials(academyId: string, lessonId: string, signal: AbortSignal) {
  z.guid().parse(academyId); z.guid().parse(lessonId);
  const db = createClient();
  const lesson = await db.from("content_lessons").select("published_revision").eq("academy_id", academyId).eq("id", lessonId).abortSignal(signal).single();
  if (lesson.error || !lesson.data?.published_revision) throw new Error("Published materials are unavailable. Refresh and try again.");
  const revision = await db.from("content_revisions").select("document").eq("academy_id", academyId).eq("lesson_id", lessonId).eq("revision", lesson.data.published_revision).abortSignal(signal).single();
  if (revision.error) throw new Error("Couldn’t load published materials. Try again.");
  return z.object({ items: z.array(z.object({ id: z.guid(), title: z.string(), kind: z.enum(["explanation", "document", "assessment", "answer"]) })) }).parse(revision.data.document).items;
}

const viewingSchema = z.object({
  status: z.enum(["watched", "partial", "none", "unavailable"]),
  firstOpenedAt: z.string().nullable(),
  /** The current explanation set's first recorded finish; null when unfinished or finished before finish dates were kept. */
  finishedAt: z.string().nullable(),
  /** Every dated finish, including earlier explanation sets. */
  finishes: z.array(z.object({ at: z.string(), current: z.boolean() })),
});
const lessonStateSchema = z.enum(["draft", "published", "archived"]).catch("draft");
const progressRowSchema = z.object({
  id: z.guid(), title: z.string(), state: lessonStateSchema, inPlacement: z.boolean(), regular: z.boolean(), publishedAt: z.string().nullable(),
  access: accessSchema, progress: lessonProgressSchema.nullable(), viewing: viewingSchema,
  attendance: z.array(z.object({
    sessionId: z.guid(), title: z.string(), startedAt: z.string(), status: z.enum(["unknown", "present", "late", "absent", "excused"]),
    mandatory: z.boolean(), expected: z.boolean(), replacementFor: z.guid().nullable(), replacedBy: z.guid().nullable(),
  })),
  submissions: z.array(z.object({ itemId: z.guid(), kind: z.string(), submittedAt: z.string() })),
});
const progressSchema = z.object({ total: z.number(), lessons: z.array(progressRowSchema) });
export type StaffProgressLesson = z.infer<typeof progressRowSchema>;

/** One page (24) of a student's lessons: current placement plus every lesson evidenced on the annual record. */
export async function loadStaffStudentProgress(academyId: string, recordId: string, offset: number, search: string, signal: AbortSignal) {
  const { data, error } = await createClient().rpc("staff_student_progress", { p_academy_id: academyId, p_record_id: recordId, p_offset: offset, p_search: search }).abortSignal(signal);
  if (error) throw new Error("Couldn’t load student progress. Try again.");
  return progressSchema.parse(data);
}

const activitySchema = z.object({
  placedAt: z.string().nullable(), learningStartedAt: z.string().nullable(), truncated: z.boolean(),
  backlog: z.object({ total: z.number(), locked: z.number(), expired: z.number(), revoked: z.number(), unavailable: z.number() }),
  lessons: z.array(z.object({
    id: z.guid(), title: z.string(), state: lessonStateSchema, inPlacement: z.boolean(), regular: z.boolean(), enteredAt: z.string().nullable(),
    access: accessSchema, viewing: viewingSchema, expiries: z.array(z.string()), revocations: z.array(z.string()), extensions: z.array(z.string()),
  })),
});
export type StaffStudentActivity = z.infer<typeof activitySchema>;

/** The whole record's online timeline and backlog counts, independent of Progress paging. */
export async function loadStaffStudentActivity(academyId: string, recordId: string, signal: AbortSignal) {
  const { data, error } = await createClient().rpc("staff_student_activity", { p_academy_id: academyId, p_record_id: recordId }).abortSignal(signal);
  if (error) throw new Error("Couldn’t load online activity. Try again.");
  return activitySchema.parse(data);
}
