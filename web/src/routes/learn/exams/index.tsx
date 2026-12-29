import { createFileRoute } from "@tanstack/react-router";
import { LearningExams } from "@/modules/learning";
import { StudentExamsLoading } from "@/modules/exams/fallback";
import { searchRecord } from "@/routes/-functions/search";
import { loadStudentExams } from "@/routes/-functions/student";
export const Route = createFileRoute("/learn/exams/")({ loaderDeps: ({ search }) => search, loader: ({ location }) => loadStudentExams({ data: searchRecord(location.searchStr) }), pendingMs: 0, pendingComponent: StudentExamsLoading, component: Page });
function Page() { return <LearningExams data={Route.useLoaderData()} />; }
