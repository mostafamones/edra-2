import { createFileRoute } from "@tanstack/react-router";
import { LearningCalendar } from "@/modules/learning";
import { loadStudentCalendar } from "@/routes/-functions/student";
export const Route = createFileRoute("/learn/calendar/")({ component: Page });
function Page() { return <LearningCalendar load={(query) => loadStudentCalendar({ data: query })} />; }
