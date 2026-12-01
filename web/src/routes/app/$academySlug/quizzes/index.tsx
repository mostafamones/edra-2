import { createFileRoute } from "@tanstack/react-router";
import { redirect } from "@/lib/navigation";

import { staffAcademyPath } from "@/lib/routing";

// Quizzes were consolidated into exams; older list links open the exams in the shared Assessments list.
export const Route = createFileRoute("/app/$academySlug/quizzes/")({ loader: async ({ params: { academySlug }, parentMatchPromise }) => (await parentMatchPromise).loaderData?.status === "ok" ? redirect(staffAcademyPath(academySlug, "/assessments?type=exam")) : undefined });
