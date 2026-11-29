import { createFileRoute } from "@tanstack/react-router";
import { SchedulesPage } from "@/modules/schedules/components/schedules-page";
import { SessionHistory } from "@/modules/sessions";

function Page() {
  return <SchedulesPage bottom={(academy) => <SessionHistory academy={academy} />} />;
}

export const Route = createFileRoute("/app/$academySlug/schedules/")({ component: Page });
