import { AcademyPending } from "@/routes/-components/academy-pending";
import { SidePanelSlot } from "@/components/shared/side-panel";
import { SettingsPage } from "@/routes/-components/settings-page";
import { createFileRoute } from "@tanstack/react-router";
import { StudentBookingSettings, StudentCodesSection, StudentEnrollmentPage, StudentSettingsGate } from "@/modules/students";

function Page() { return <div className="flex flex-1"><SettingsPage title="Students"><StudentSettingsGate><StudentEnrollmentPage /><StudentBookingSettings /><StudentCodesSection /></StudentSettingsGate></SettingsPage><SidePanelSlot /></div>; }

export const Route = createFileRoute("/app/$academySlug/manage/enrollment/")({ component: Page, pendingComponent: AcademyPending, pendingMs: 0 });
