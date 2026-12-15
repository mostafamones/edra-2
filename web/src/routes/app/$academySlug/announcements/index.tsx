import { createFileRoute } from "@tanstack/react-router";
import { AnnouncementsPage } from "@/modules/announcements";

function Page() { return <AnnouncementsPage />; }

export const Route = createFileRoute("/app/$academySlug/announcements/")({ component: Page });
