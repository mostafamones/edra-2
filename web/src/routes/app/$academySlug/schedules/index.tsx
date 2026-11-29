import { createFileRoute } from "@tanstack/react-router";
import { TodayEvents } from "@/modules/calendar";
import { SchedulesPage } from "@/modules/schedules/components/schedules-page";
import { SessionHistory } from "@/modules/sessions";

function Page() {
  return (
    <SchedulesPage
      header={(academy) => <TodayEvents academy={academy} />}
      bottom={(academy) => <SessionHistory academy={academy} />}
    />
  );
}

export const Route = createFileRoute("/app/$academySlug/schedules/")({ component: Page });
