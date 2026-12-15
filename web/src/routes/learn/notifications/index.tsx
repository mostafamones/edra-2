import { createFileRoute } from "@tanstack/react-router";
import { StudentNotifications } from "@/modules/announcements";

function Page() { return <StudentNotifications />; }

export const Route = createFileRoute("/learn/notifications/")({ component: Page });
