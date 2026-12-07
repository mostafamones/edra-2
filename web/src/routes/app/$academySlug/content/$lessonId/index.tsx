import { createFileRoute } from "@tanstack/react-router";
import { ContentEditorPage } from "@/modules/content";
function Page() {
  const { lessonId } = Route.useParams();
  return <ContentEditorPage lessonId={lessonId} />;
}

export const Route = createFileRoute("/app/$academySlug/content/$lessonId/")({ component: Page });
