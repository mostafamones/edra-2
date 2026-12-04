import { createFileRoute } from "@tanstack/react-router";
import { Skeleton } from "@/components/ui/skeleton";
import { StudentAssignmentPage } from "@/modules/assignments/student/components/page";
import { loadStudentAssignmentRoute } from "@/routes/-functions/student";
export const Route = createFileRoute("/learn/academy/$academySlug/assignments/$assignmentId")({ loader: ({ params }) => loadStudentAssignmentRoute({ data: params }), pendingMs: 0, pendingComponent: () => <main className="page-shell" aria-busy="true"><Skeleton className="h-8 w-40" /><Skeleton className="h-20 rounded-xl" /><Skeleton className="h-20 rounded-xl" /></main>, component: Page });
function Page() { const { academy, data } = Route.useLoaderData(); return <StudentAssignmentPage academy={academy} data={data} />; }
