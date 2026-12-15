import "@tanstack/react-start/server-only";
import { cookies } from "@/lib/server/request";
import { requestCache } from "@/lib/server/request";

import { z } from "zod";
import type { Db } from "@/lib/supabase/authority";
import { createClient } from "@/lib/supabase/server";

import { PENDING_STUDENT_INVITE_COOKIE, parsePendingStudentEntry, type PendingStudentEntry } from "./pending";
import { parseStudentJoinState, studentAcademySchema, type StudentAcademy, type StudentJoinState } from "./types";

export { PENDING_STUDENT_INVITE_COOKIE, pendingStudentInviteCookie } from "./pending";
export type { PendingStudentEntry } from "./pending";

/** The pending invite or booking entry, or null when none is pending or it is malformed. */
export async function pendingStudentEntry(): Promise<PendingStudentEntry | null> {
  const entry = parsePendingStudentEntry((await cookies()).get(PENDING_STUDENT_INVITE_COOKIE)?.value);
  return entry === "invalid" ? null : entry;
}

/** The raw pending entry value, if any; callers use it to know that academy onboarding is waiting. */
export async function pendingStudentInviteToken() {
  return (await cookies()).get(PENDING_STUDENT_INVITE_COOKIE)?.value ?? null;
}

/** Read-only preview of the pending entry for the signed-in account. Never links. */
export async function getStudentJoinState(): Promise<StudentJoinState> {
  const entry = parsePendingStudentEntry((await cookies()).get(PENDING_STUDENT_INVITE_COOKIE)?.value);
  if (!entry) return { kind: "none" };
  if (entry === "invalid") return { kind: "invalid" };
  const db = await createClient();
  const { data, error } = entry.kind === "booking"
    ? await db.rpc("preview_student_booking_entry", { p_token: entry.token })
    : await db.rpc("preview_student_invite", { p_token: entry.token });
  return error ? { kind: "error" } : parseStudentJoinState(data);
}

const academyLinkSchema = studentAcademySchema.shape.academy.pick({ id: true, name: true, slug: true }).extend({ access: studentAcademySchema.shape.access, participationType: z.enum(["in_person", "online_only"]).nullable() });
/** A connected academy and whether the student's current year allows online learning there. */
export type StudentAcademyLink = z.infer<typeof academyLinkSchema>;

/** Academies the given caller's client is connected to; the student bearer API passes its verified client. */
export async function readStudentAcademies(db: Pick<Db, "rpc">): Promise<StudentAcademyLink[]> {
  const { data, error } = await db.rpc("list_my_student_academies");
  if (error) throw error;
  return academyLinkSchema.array().parse(data);
}

/** Academies the signed-in account is connected to, for student navigation. Read once per request. */
export const listMyStudentAcademies = requestCache(async (): Promise<StudentAcademyLink[]> => readStudentAcademies((await createClient()) as unknown as Db));

/** The signed-in account's view of one connected academy, or null when not connected. */
export async function getMyStudentAcademy(slug: string): Promise<StudentAcademy | null> {
  const db = await createClient();
  const { data, error } = await db.rpc("get_my_student_academy", { p_slug: slug });
  if (error) throw error;
  return data === null ? null : studentAcademySchema.parse(data);
}
