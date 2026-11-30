import { createFileRoute } from "@tanstack/react-router";
import { useRouter, useSearchParams } from "@/lib/navigation";
import { TodayEvents } from "@/modules/calendar";
import { useCanonicalHref } from "@/modules/navigation";
import { SchedulesPage } from "@/modules/schedules/components/schedules-page";
import { SessionsSection } from "@/modules/sessions";

/** The Sessions page: planned classes, starting a session, and session history. */
function Page() {
  const router = useRouter();
  const href = useCanonicalHref();
  // `?start=open` (the Start session command and older /attendance/new links) opens the start dialog.
  const startOpen = useSearchParams().get("start") === "open";
  return (
    <SchedulesPage
      header={(academy) => <TodayEvents academy={academy} />}
      bottom={(academy) => (
        <SessionsSection academy={academy} startOpen={startOpen}
          onStartClose={() => { if (startOpen) router.replace(href("/app/schedules")); }} />
      )}
    />
  );
}

export const Route = createFileRoute("/app/$academySlug/schedules/")({ component: Page });
