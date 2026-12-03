import { createFileRoute } from "@tanstack/react-router";
import { LearningAttendance } from "@/modules/learning";
import { searchRecord } from "@/routes/-functions/search";
import { loadStudentAttendance } from "@/routes/-functions/student";
export const Route = createFileRoute("/learn/attendance/")({ loaderDeps: ({ search }) => search, loader: ({ location }) => loadStudentAttendance({ data: searchRecord(location.searchStr) }), component: Page });
function Page() { return <LearningAttendance data={Route.useLoaderData()} />; }
