import { createFileRoute } from "@tanstack/react-router";
import { redirect } from "@/lib/navigation";
import { staffAcademyPath } from "@/lib/routing";

/** The pre-split Enrollment address; keeps its query string. */
export const Route = createFileRoute("/app/$academySlug/manage/academy/enrollment/")({
  loader: ({ params: { academySlug }, location }) => redirect(staffAcademyPath(academySlug, `/manage/enrollment${location.searchStr}`)),
});
