import { createFileRoute } from "@tanstack/react-router";
import { StudentRegistrations } from "@/modules/students";
import { SettingsPage } from "@/routes/-components/settings-page";

function Page() { return <SettingsPage title="Registrations"><StudentRegistrations /></SettingsPage>; }

export const Route = createFileRoute("/app/$academySlug/manage/bookings/")({ component: Page });
