import { notFound, redirect } from "@/lib/navigation";
import { staffAcademyPath } from "@/lib/routing";

/**
 * Quizzes were consolidated into exams. A staff quiz URL resolves only through the recorded
 * conversion of this academy's quiz; an arbitrary id is never assumed to be an exam.
 */
export async function legacyQuizRedirect(parent: { status: string; academy?: { id: string } } | undefined, academySlug: string, quizId: string, suffix: "" | "/edit") {
  if (parent?.status !== "ok" || !parent.academy) return;
  const { findRetiredQuizExam } = await import("@/modules/exams/actions");
  const examId = await findRetiredQuizExam({ academyId: parent.academy.id, quizId });
  if (!examId) notFound();
  redirect(staffAcademyPath(academySlug, `/exams/${examId}${suffix}`));
}
