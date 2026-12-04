import { createFileRoute } from "@tanstack/react-router";
import { ParentNotificationSettings } from "@/modules/family";
import { SettingsPage } from "@/routes/-components/settings-page";

function Page() { return <SettingsPage title="Parent notifications"><ParentNotificationSettings /></SettingsPage>; }

export const Route = createFileRoute("/app/$academySlug/manage/notifications/")({ component: Page });
