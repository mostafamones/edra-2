import { createFileRoute } from "@tanstack/react-router";
import { StudentAssignmentSkeleton } from "@/modules/assignments/student/components/skeleton";
import { StudentAssignmentPage } from "@/modules/assignments/student/components/page";
import { loadStudentAssignmentRoute } from "@/routes/-functions/student";
export const Route = createFileRoute("/learn/academy/$academySlug/assignments/$assignmentId")({ loader: ({ params }) => loadStudentAssignmentRoute({ data: params }), pendingMs: 0, pendingComponent: () => <main className="page-shell max-w-none"><StudentAssignmentSkeleton /></main>, component: Page });
function Page() { const { academy, data } = Route.useLoaderData(); return <StudentAssignmentPage academy={academy} data={data} />; }
