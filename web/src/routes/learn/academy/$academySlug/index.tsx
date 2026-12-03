import { createFileRoute } from "@tanstack/react-router";
import { redirect } from "@/lib/navigation";
import { studentListPath } from "@/lib/routing";
import { loadStudentAcademy } from "@/routes/-functions/student";

// The academy page is retired: a connected academy opens Home filtered to it; others are not found.
export const Route = createFileRoute("/learn/academy/$academySlug/")({
  loader: async ({ params }) => { await loadStudentAcademy({ data: params.academySlug }); redirect(studentListPath("", params.academySlug)); },
});
