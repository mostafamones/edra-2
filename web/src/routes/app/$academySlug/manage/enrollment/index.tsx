import { AcademyPending } from "@/routes/-components/academy-pending";
import { SettingsPage } from "@/routes/-components/settings-page";
import { createFileRoute } from "@tanstack/react-router";
import { StudentBookingSettings, StudentEnrollmentPage } from "@/modules/students";

function Page() { return <SettingsPage title="Students"><StudentEnrollmentPage /><StudentBookingSettings /></SettingsPage>; }

export const Route = createFileRoute("/app/$academySlug/manage/enrollment/")({ component: Page, pendingComponent: AcademyPending, pendingMs: 0 });
