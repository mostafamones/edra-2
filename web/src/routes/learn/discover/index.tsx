import { createFileRoute } from "@tanstack/react-router";
import { LearningLessons } from "@/modules/learning";
import { searchRecord } from "@/routes/-functions/search";
import { loadStudentLessons } from "@/routes/-functions/student";
export const Route = createFileRoute("/learn/discover/")({ loaderDeps: ({ search }) => search, loader: ({ location }) => loadStudentLessons({ data: { query: searchRecord(location.searchStr), started: false } }), component: Page });
function Page() { return <LearningLessons data={Route.useLoaderData()} />; }
