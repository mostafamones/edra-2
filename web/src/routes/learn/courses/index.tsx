import { createFileRoute } from "@tanstack/react-router";
import { LearningLessons } from "@/modules/learning";
import { searchRecord } from "@/routes/-functions/search";
import { loadStudentLessons } from "@/routes/-functions/student";
export const Route = createFileRoute("/learn/courses/")({ loaderDeps: ({ search }) => search, loader: ({ location }) => loadStudentLessons({ data: { query: searchRecord(location.searchStr), started: true } }), component: Page });
function Page() { return <LearningLessons data={Route.useLoaderData()} />; }
