import { AcademyPending } from "@/routes/-components/academy-pending";
import { SettingsPage } from "@/routes/-components/settings-page";
import { createFileRoute } from "@tanstack/react-router";
import { StudentBookingSettings, StudentCodesSection, StudentEnrollmentPage } from "@/modules/students";

function Page() { return <div className="relative flex flex-1"><SettingsPage title="Students"><StudentEnrollmentPage /><StudentBookingSettings /><StudentCodesSection /></SettingsPage></div>; }

export const Route = createFileRoute("/app/$academySlug/manage/enrollment/")({ component: Page, pendingComponent: AcademyPending, pendingMs: 0 });
