import { createFileRoute } from "@tanstack/react-router";
import { redirect } from "@/lib/navigation";

import { staffAcademyPath } from "@/lib/routing";

// Quizzes were consolidated into exams; an older "new quiz" link creates an exam.
export const Route = createFileRoute("/app/$academySlug/quizzes/new/")({ loader: async ({ params: { academySlug }, parentMatchPromise }) => (await parentMatchPromise).loaderData?.status === "ok" ? redirect(staffAcademyPath(academySlug, "/exams/new")) : undefined });
