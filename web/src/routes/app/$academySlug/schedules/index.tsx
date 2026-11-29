import { createFileRoute } from "@tanstack/react-router";
import { useRouter, useSearchParams } from "@/lib/navigation";
import { TodayEvents } from "@/modules/calendar";
import { useCanonicalHref } from "@/modules/navigation";
import { SchedulesPage } from "@/modules/schedules/components/schedules-page";
import { SessionHistory, StartSessionButton } from "@/modules/sessions";

/** The Sessions page: planned classes, starting a session, and session history. */
function Page() {
  const router = useRouter();
  const href = useCanonicalHref();
  // `?start=open` (the Start session command and older /attendance/new links) opens the start dialog.
  const startOpen = useSearchParams().get("start") === "open";
  return (
    <SchedulesPage
      header={(academy) => <TodayEvents academy={academy} />}
      actions={(academy) => (
        <StartSessionButton academyId={academy.id} defaultOpen={startOpen}
          onClose={() => { if (startOpen) router.replace(href("/app/schedules")); }} />
      )}
      bottom={(academy) => <SessionHistory academy={academy} />}
    />
  );
}

export const Route = createFileRoute("/app/$academySlug/schedules/")({ component: Page });
