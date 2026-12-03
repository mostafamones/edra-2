import { createFileRoute } from "@tanstack/react-router";
import { LearningResults } from "@/modules/learning";
import { searchRecord } from "@/routes/-functions/search";
import { loadStudentResults } from "@/routes/-functions/student";
export const Route = createFileRoute("/learn/results/")({ loaderDeps: ({ search }) => search, loader: ({ location }) => loadStudentResults({ data: searchRecord(location.searchStr) }), component: Page });
function Page() { return <LearningResults data={Route.useLoaderData()} />; }
