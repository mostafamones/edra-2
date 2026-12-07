import { createFileRoute } from "@tanstack/react-router";
import { Skeleton } from "@/components/ui/skeleton";
import { StudentLearningLesson } from "@/modules/content";
import { LessonRouteError } from "@/routes/-components/student-errors";
import { loadStudentLessonRoute } from "@/routes/-functions/student";
export const Route = createFileRoute("/learn/academy/$academySlug/lessons/$lessonId")({ loader: ({ params }) => loadStudentLessonRoute({ data: params }), pendingMs: 0, pendingComponent: () => <main className="page-shell"><Skeleton className="h-10 w-64" /><Skeleton className="h-48" /><Skeleton className="h-64" /></main>, errorComponent: LessonRouteError, component: Page });
function Page() { const { academyId, academySlug, userId, lesson, place } = Route.useLoaderData(); return <StudentLearningLesson academyId={academyId} academySlug={academySlug} userId={userId} initial={lesson} place={place} />; }
