import "@tanstack/react-start/server-only";

import { z } from "zod";

import type { Db } from "@/lib/supabase/authority";
import { createClient } from "@/lib/supabase/server";

/** The student has no usable record there (not connected this year, or online learning unavailable for dated work). Not a failure. */
export class StudentUnavailable extends Error {}

function check<T>(schema: z.ZodType<T>, { data, error }: { data: unknown; error: { message: string } | null }): T {
  if (error) throw error.message === "student_unavailable" ? new StudentUnavailable() : new Error(error.message);
  return schema.parse(data);
}

const classesSchema = z.object({
  sessions: z.array(z.object({ id: z.string(), title: z.string(), startedAt: z.string(), endsAt: z.string(), live: z.boolean(), location: z.string().nullable() })),
  planned: z.array(z.object({ scheduleId: z.string(), title: z.string(), day: z.string(), startsAt: z.string(), endsAt: z.string(), location: z.string().nullable() })),
});
export type MyClasses = z.infer<typeof classesSchema>;

const datesSchema = z.object({
  assignments: z.array(z.object({ id: z.string(), title: z.string(), dueAt: z.string() })),
  exams: z.array(z.object({ id: z.string(), title: z.string(), opensAt: z.string(), closesAt: z.string().nullable() })),
});
export type MyAssessmentDates = z.infer<typeof datesSchema>;

const resultsSchema = z.object({ items: z.array(z.object({
  kind: z.enum(["assignment", "exam"]), id: z.string(), title: z.string(), total: z.string(), maxScore: z.string(),
  feedback: z.string().nullable(), publishedAt: z.string(), correctedAt: z.string().nullable(),
})) });
export type MyResult = z.infer<typeof resultsSchema>["items"][number];

const attendanceSchema = z.object({ items: z.array(z.object({
  sessionId: z.string(), title: z.string(), startedAt: z.string(), status: z.enum(["present", "late", "absent", "excused"]),
  mandatory: z.boolean(), origin: z.enum(["expected", "eligible", "unexpected"]),
})) });
export type MyAttendance = z.infer<typeof attendanceSchema>["items"][number];

/** The caller's client: the cookie session by default, or a verified bearer client (native API) acting as the same student. */
const client = async (db?: Db) => db ?? (await createClient()) as unknown as Db;

/** Classes from the student's own current-year audience and rosters, `from`–`to` Cairo dates inclusive. */
export async function readMyClasses(academyId: string, from: string, to: string, db?: Db) {
  return check(classesSchema, await (await client(db)).rpc("list_my_classes", { p_academy_id: academyId, p_from: from, p_to: to }));
}
/** Assignment deadlines and exam availability windows visible to the student between two instants. */
export async function readMyAssessmentDates(academyId: string, from: string, to: string, db?: Db) {
  return check(datesSchema, await (await client(db)).rpc("list_my_assessment_dates", { p_academy_id: academyId, p_from: from, p_to: to }));
}
/** Latest announced current-year results; readable during suspension. */
export async function readMyResults(academyId: string, db?: Db) {
  return check(resultsSchema, await (await client(db)).rpc("list_my_results", { p_academy_id: academyId })).items;
}
/** Finalized current-year attendance of non-archived sessions; readable during suspension. */
export async function readMyAttendance(academyId: string, db?: Db) {
  return check(attendanceSchema, await (await client(db)).rpc("list_my_attendance", { p_academy_id: academyId })).items;
}
