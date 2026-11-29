import { AcademyPending } from "@/routes/-components/academy-pending";
import { SidePanelSlot } from "@/components/shared/side-panel";
import { SettingsPage } from "@/routes/-components/settings-page";
import { createFileRoute } from "@tanstack/react-router";
import { StudentBookingSettings, StudentCodesSection, StudentEnrollmentPage } from "@/modules/students";

function Page() { return <div className="flex flex-1"><SettingsPage title="Students"><StudentEnrollmentPage /><StudentBookingSettings /><StudentCodesSection /></SettingsPage><SidePanelSlot /></div>; }

export const Route = createFileRoute("/app/$academySlug/manage/enrollment/")({ component: Page, pendingComponent: AcademyPending, pendingMs: 0 });
