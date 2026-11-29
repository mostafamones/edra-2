import { createFileRoute } from "@tanstack/react-router";
import { DayRows } from "@/modules/calendar";
import { SchedulesPage } from "@/modules/schedules/components/schedules-page";
import { SessionHistory } from "@/modules/sessions";

function Page() {
  return <SchedulesPage top={(academy) => <DayRows academy={academy} />} bottom={(academy) => <SessionHistory academy={academy} />} />;
}

export const Route = createFileRoute("/app/$academySlug/schedules/")({ component: Page });
