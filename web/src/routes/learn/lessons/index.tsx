import { createFileRoute } from "@tanstack/react-router";
import { LearningLessons } from "@/modules/learning";
import { searchRecord } from "@/routes/-functions/search";
import { loadStudentLessons } from "@/routes/-functions/student";
// `?show=all` adds eligible releases to My lessons.
export const Route = createFileRoute("/learn/lessons/")({ loaderDeps: ({ search }) => search, loader: ({ location }) => { const query = searchRecord(location.searchStr); return loadStudentLessons({ data: { query, started: query.show !== "all" } }); }, component: Page });
function Page() { return <LearningLessons data={Route.useLoaderData()} />; }
