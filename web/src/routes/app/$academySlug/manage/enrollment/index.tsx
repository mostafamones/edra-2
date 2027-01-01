import { SidePanelSlot } from "@/components/shared/side-panel";
import { SettingsPage } from "@/routes/-components/settings-page";
import { createFileRoute } from "@tanstack/react-router";
import { StudentBookingSettings, StudentCodesSection, StudentEnrollmentPage, StudentSettingsGate } from "@/modules/students";
import { StudentSettingsSkeleton } from "@/modules/students/settings-skeleton";

function Page() { return <div className="flex flex-1"><SettingsPage title="Students"><StudentSettingsGate><StudentEnrollmentPage /><StudentCodesSection /><StudentBookingSettings /></StudentSettingsGate></SettingsPage><SidePanelSlot /></div>; }

function Pending() { return <SettingsPage title="Students"><StudentSettingsSkeleton /></SettingsPage>; }

export const Route = createFileRoute("/app/$academySlug/manage/enrollment/")({ component: Page, pendingComponent: Pending, pendingMs: 0 });
