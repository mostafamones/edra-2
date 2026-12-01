import { createFileRoute } from "@tanstack/react-router";

import { legacyQuizRedirect } from "@/routes/-functions/legacy-quiz";

// A converted quiz's workspace link opens its exam; unknown ids are not found.
export const Route = createFileRoute("/app/$academySlug/quizzes/$id/")({
  loader: async ({ params: { academySlug, id }, parentMatchPromise }) => legacyQuizRedirect((await parentMatchPromise).loaderData, academySlug, id, ""),
});
