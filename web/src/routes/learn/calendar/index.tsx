import { createFileRoute } from "@tanstack/react-router";
import { LearningCalendar } from "@/modules/learning";
import { searchRecord } from "@/routes/-functions/search";
import { loadStudentCalendar } from "@/routes/-functions/student";
export const Route = createFileRoute("/learn/calendar/")({ loaderDeps: ({ search }) => search, loader: ({ location }) => loadStudentCalendar({ data: searchRecord(location.searchStr) }), component: Page });
function Page() { const data = Route.useLoaderData(); return <LearningCalendar key={`${data.view}:${data.date}`} data={data} />; }
