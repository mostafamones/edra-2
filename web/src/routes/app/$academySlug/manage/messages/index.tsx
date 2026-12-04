import { createFileRoute } from "@tanstack/react-router";
import { ParentMessageLog } from "@/modules/family";
import { SettingsPage } from "@/routes/-components/settings-page";

function Page() { return <SettingsPage title="Message log"><ParentMessageLog /></SettingsPage>; }

export const Route = createFileRoute("/app/$academySlug/manage/messages/")({ component: Page });
