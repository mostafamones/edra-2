import { createFileRoute } from "@tanstack/react-router";
import { CouponsPage } from "@/modules/content";
import { SettingsPage } from "@/routes/-components/settings-page";

function Page() { return <SettingsPage title="Coupons"><CouponsPage /></SettingsPage>; }

export const Route = createFileRoute("/app/$academySlug/manage/access/")({ component: Page });
