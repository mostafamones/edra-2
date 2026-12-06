import { createFileRoute } from "@tanstack/react-router";
import { LearningHome } from "@/modules/learning";
import { loadStudentHome } from "@/routes/-functions/student";
// Home loads every academy and filters in the browser, so `?academy` changes never rerun the loader.
export const Route = createFileRoute("/learn/")({ loader: () => loadStudentHome(), shouldReload: ({ cause }) => cause !== "stay", component: Page });
function Page() { return <LearningHome data={Route.useLoaderData()} />; }
