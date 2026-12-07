import { createFileRoute } from "@tanstack/react-router";
import { Skeleton } from "@/components/ui/skeleton";
import { LearningAssignments } from "@/modules/learning";
import { searchRecord } from "@/routes/-functions/search";
import { loadStudentAssignments } from "@/routes/-functions/student";
export const Route = createFileRoute("/learn/assignments/")({ loaderDeps: ({ search }) => search, loader: ({ location }) => loadStudentAssignments({ data: searchRecord(location.searchStr) }), pendingMs: 0, pendingComponent: () => <main className="page-shell" aria-busy="true"><Skeleton className="h-8 w-40" /><Skeleton className="h-20 rounded-xl" /><Skeleton className="h-20 rounded-xl" /></main>, component: Page });
function Page() { return <LearningAssignments data={Route.useLoaderData()} />; }
