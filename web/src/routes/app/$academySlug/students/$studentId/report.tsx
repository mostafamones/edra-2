import { createFileRoute } from "@tanstack/react-router";
import { ParentReportPreviewPage } from "@/modules/family";

function Page() {
  const { studentId } = Route.useParams();
  return <ParentReportPreviewPage key={studentId} recordId={studentId} />;
}
export const Route = createFileRoute("/app/$academySlug/students/$studentId/report")({ component: Page });
