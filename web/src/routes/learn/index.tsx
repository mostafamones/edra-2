import { createFileRoute } from "@tanstack/react-router";
import { LearningHome } from "@/modules/learning";
import { searchRecord } from "@/routes/-functions/search";
import { loadStudentHome } from "@/routes/-functions/student";
export const Route = createFileRoute("/learn/")({ loaderDeps: ({ search }) => search, loader: ({ location }) => loadStudentHome({ data: searchRecord(location.searchStr) }), component: Page });
function Page() { return <LearningHome data={Route.useLoaderData()} />; }
