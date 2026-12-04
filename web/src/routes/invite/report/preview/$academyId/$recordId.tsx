import { createFileRoute } from "@tanstack/react-router";
import { ParentReportPreviewPage } from "@/modules/family";

function Page() {
  const { academyId, recordId } = Route.useParams();
  return <ParentReportPreviewPage key={`${academyId}:${recordId}`} academyId={academyId} recordId={recordId} />;
}

// Outside the staff shell so staff see exactly the parent's page; the server function checks staff membership.
export const Route = createFileRoute("/invite/report/preview/$academyId/$recordId")({
  head: () => ({ meta: [{ title: "Report preview · Edra" }, { name: "robots", content: "noindex, nofollow" }] }),
  component: Page,
});
