import { useState } from "react";
import { useRouter } from "@/lib/navigation";
import { IconAlertCircle, IconPlayerPlay } from "@/components/shared/icons";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { AcademyEntry } from "@/modules/academies";
import { AcademyGate } from "@/modules/auth";
import { useCanonicalHref } from "@/modules/navigation";
import { SessionHistory } from "./history";
import { StartSessionDialog } from "./start-dialog";
import { TodayTimeline } from "./today";
import { useSessionsData } from "./use-start-data";
import { useStartSession } from "./use-start-session";

/** `startOpen` opens the start dialog on load (the /attendance/new route). */
export function SessionsPage({ startOpen = false }: { startOpen?: boolean }) {
  return <AcademyGate>{(academy) => <SessionsContent academy={academy} startOpen={startOpen} />}</AcademyGate>;
}

function SectionHeading({ id, children }: { id: string; children: React.ReactNode }) {
  return <h2 id={id} className="text-sm font-semibold">{children}</h2>;
}

function SessionsContent({ academy, startOpen }: { academy: AcademyEntry; startOpen: boolean }) {
  const router = useRouter();
  const href = useCanonicalHref();
  const [dialogOpen, setDialogOpen] = useState(startOpen);
  const { live, liveSessions, liveBySchedule, doneToday, upcoming, options, now } = useSessionsData(academy.id);
  const { start, pendingId } = useStartSession(academy.id);

  const startButton = <Button size="sm" onClick={() => setDialogOpen(true)}><IconPlayerPlay />Start session</Button>;
  const onDialogChange = (open: boolean) => {
    setDialogOpen(open);
    if (!open && startOpen) router.replace(href("/app/attendance"));
  };

  return (
    <main className="page-shell">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight">Sessions</h1>
        {startButton}
      </div>
      <StartSessionDialog academyId={academy.id} open={dialogOpen} onOpenChange={onDialogChange} liveBySchedule={liveBySchedule} />

      <section aria-labelledby="today-heading" className="flex flex-col gap-2.5">
        <SectionHeading id="today-heading">Today</SectionHeading>

        {live.isError && (
          <Alert variant="destructive">
            <IconAlertCircle />
            <AlertTitle>{live.data ? "Couldn’t refresh live sessions" : "Couldn’t load live sessions"}</AlertTitle>
            <AlertDescription className="flex flex-wrap items-center gap-3">
              {live.data ? "Showing the last loaded sessions." : "Check your connection and try again."}
              <Button variant="outline" size="sm" onClick={() => void live.refetch()} disabled={live.isFetching}>
                {live.isFetching ? "Retrying…" : "Retry"}
              </Button>
            </AlertDescription>
          </Alert>
        )}

        {live.isPending && (
          <div role="status" aria-label="Loading today’s sessions" className="grid gap-1">
            {[0, 1, 2].map((index) => <Skeleton key={index} className="h-12 rounded-lg" />)}
          </div>
        )}

        {live.data && (
          <>
            <TodayTimeline
              live={liveSessions}
              done={doneToday}
              upcoming={upcoming}
              lookup={options.lookup}
              now={now}
              pendingId={pendingId}
              onStart={(id) => void start(id)}
            />
            {live.hasNextPage && (
              <Button variant="ghost" size="sm" className="self-center" onClick={() => void live.fetchNextPage()} disabled={live.isFetchingNextPage}>
                {live.isFetchingNextPage ? "Loading…" : "Show more live sessions"}
              </Button>
            )}
          </>
        )}
      </section>

      <SessionHistory academy={academy} />
    </main>
  );
}
