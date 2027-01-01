import "@tanstack/react-start/server-only";
import { cookies } from "@/lib/server/request";
import { z } from "zod";
import { redirect, notFound } from "@/lib/navigation";
import { staffEntryHref } from "@/lib/routing";
import { cookieAuthority } from "@/lib/supabase/authority";
import { isStaffAccount } from "@/modules/staff/server";
import { getStudentProfile, listMyStudentAcademies, getMyStudentAcademy } from "@/modules/students/server";
import { readLearningLesson, readLessonPlace } from "@/modules/content/server";
import { loadStudentAssignment } from "@/modules/assignments/server";
import { loadStudentExamOverview } from "@/modules/exams/server";
import { loadLearningHome, loadLearningLessons, loadLearningAssignments, loadLearningExams, loadLearningCalendar } from "@/modules/learning/server";
import { scopeParam, lessonListParams } from "@/modules/learning";

export async function studentLayout(path: string) {
  const authority = await cookieAuthority();
  if (!authority) redirect(`/auth/login?next=${encodeURIComponent(path)}`);
  const [staff, profileResult, academies, cookieStore] = await Promise.all([
    isStaffAccount(),
    getStudentProfile(authority.userId),
    listMyStudentAcademies(),
    cookies(),
  ]);
  if (staff) redirect(staffEntryHref());
  const { data: profile, error } = profileResult;
  if (error) { console.error(error); throw new Error("Could not load student profile."); }
  if (!profile?.level_id || !profile.parent_phone || !profile.parent_phone_verified_at) redirect("/onboarding/student");
  return { defaultOpen: cookieStore.get("sidebar_state")?.value !== "false", academies };
}
export async function studentAcademy(academySlug: string) {
  const academy = await getMyStudentAcademy(academySlug);
  if (!academy) notFound();
  return academy;
}
export async function studentAssignment({ academySlug, assignmentId }: { academySlug: string; assignmentId: string }) {
  if (!z.guid().safeParse(assignmentId).success) notFound();
  const connected = await studentAcademy(academySlug);
  if (connected.access !== "active") notFound();
  const { id, slug, name } = connected.academy;
  const academy = { id, slug, name };
  return { academy, data: await loadStudentAssignment({ academy, assignmentId }) };
}
export async function studentExam({ academySlug, examId }: { academySlug: string; examId: string }) {
  const connected = await studentAcademy(academySlug);
  const { id, slug, name } = connected.academy;
  const academy = { id, slug, name, access: connected.access };
  return { academy, data: await loadStudentExamOverview({ academy, examId }) };
}
export async function studentLesson({ academySlug, lessonId }: { academySlug: string; lessonId: string }) {
  if (!z.guid().safeParse(lessonId).success) notFound();
  const connected = await studentAcademy(academySlug);
  if (connected.access !== "active") notFound();
  const input = { academyId: connected.academy.id, lessonId };
  // The curriculum place (path, Next lesson, blocker) can fail alone; the lesson still opens.
  const [lesson, place] = await Promise.all([readLearningLesson(input), readLessonPlace(input).catch((error) => { console.error(error); return null; })]);
  return { academyId: connected.academy.id, academySlug, ...lesson, place };
}
type Query = Record<string, string | string[]>;
export const studentHome = () => loadLearningHome();
export function studentAssignments(query: Query) {
  const lesson = typeof query.lesson === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(query.lesson) ? query.lesson : undefined;
  return loadLearningAssignments({ scope: scopeParam(query), lesson });
}
export function studentExams(query: Query) { return loadLearningExams({ scope: scopeParam(query) }); }
export async function studentLessons({ query }: { query: Query }) {
  const authority = await cookieAuthority();
  if (!authority) redirect("/auth/login?next=%2Flessons");
  return loadLearningLessons({ userId: authority.userId, ...lessonListParams(query), scope: scopeParam(query) });
}
export function studentCalendar(query: Query) {
  return loadLearningCalendar({ scope: scopeParam(query), date: typeof query.date === "string" ? query.date : undefined, view: typeof query.view === "string" ? query.view : undefined });
}
