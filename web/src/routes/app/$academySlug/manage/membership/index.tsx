import { createFileRoute } from "@tanstack/react-router";
import { MembershipPage } from "@/modules/staff";
import { SettingsPage } from "@/routes/-components/settings-page";

function Page() { return <SettingsPage title="Membership"><MembershipPage /></SettingsPage>; }

export const Route = createFileRoute("/app/$academySlug/manage/membership/")({ component: Page });
