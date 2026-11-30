import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import Link from "@/components/shared/link";
import { IconPlayerPlay } from "@/components/shared/icons";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { academyNow, audienceLabel, formatTime } from "@/modules/schedules";
import { useCanonicalHref } from "@/modules/navigation";
import { fetchLiveSessions, fetchSessionHistory, historyQueryKey, liveSessionsQueryKey, type HistoryFilter } from "../queries";
import { upcomingToday } from "../upcoming";
import { academyDate, formatClock, sessionAudience } from "./format";
import { useScheduleOptions } from "./use-schedule-options";
import { useStartSession } from "./use-start-session";

/** Live sessions refresh on this interval so sessions started on other devices appear. */
const LIVE_REFRESH_MS = 30_000;
const UNFILTERED: HistoryFilter = { search: "", from: null, to: null, archive: "active" };

/** Re-renders every minute so the list follows the clock. */
function useMinuteClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** Live sessions, then today's classes still to start, as cards; `children` closes the grid (Start different session). */
export function TodaySessions({ academyId, children }: { academyId: string; children?: ReactNode }) {
  const now = useMinuteClock();
  const href = useCanonicalHref();
  const { start, pendingId } = useStartSession(academyId);
  const live = useInfiniteQuery({
    queryKey: liveSessionsQueryKey(academyId),
    queryFn: ({ pageParam, signal }) => fetchLiveSessions(academyId, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    refetchInterval: LIVE_REFRESH_MS,
  });
  // Unarchived history, newest first, tells which schedules already ran today.
  const history = useInfiniteQuery({
    queryKey: historyQueryKey(academyId, UNFILTERED),
    queryFn: ({ pageParam, signal }) => fetchSessionHistory(academyId, UNFILTERED, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });
  const options = useScheduleOptions(academyId);
  const liveSessions = useMemo(() => live.data?.pages.flatMap((page) => page.sessions) ?? [], [live.data]);
  const upcoming = useMemo(() => {
    const data = options.schedules.data;
    if (!data || !live.data || !history.data) return [];
    const today = academyDate(now.toISOString());
    // shortcut: reads only the loaded newest-first page, so a day with more sessions than one page may miss its earliest ones.
    const done = history.data.pages.flatMap((page) => page.sessions).filter((session) => academyDate(session.startedAt) === today);
    const taken = new Set([...liveSessions, ...done].map((session) => session.scheduleId));
    return upcomingToday(data.schedules, data.slots, data.sessions, academyNow(now), taken);
  }, [options.schedules.data, live.data, history.data, liveSessions, now]);

  return (
    <ul aria-label="Today’s sessions" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {liveSessions.map((session) => (
        <li key={session.id} className="grid">
          <Card className="relative border border-primary/30 bg-primary/5 transition-colors hover:bg-primary/10">
            <CardHeader>
              <CardDescription className="flex items-center gap-1.5 font-medium text-primary tabular-nums">
                <span aria-hidden="true" className="size-2 rounded-full bg-primary motion-safe:animate-pulse" />
                Live · {Math.max(0, Math.floor((now.getTime() - new Date(session.startedAt).getTime()) / 60_000))} min
              </CardDescription>
              <CardTitle dir="auto" className="truncate">
                <Link href={href(`/app/attendance/${session.id}`)} className="outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-ring/50">
                  {session.scheduleTitle}
                </Link>
              </CardTitle>
              {!session.mandatory && <CardAction><Badge variant="secondary">Optional</Badge></CardAction>}
            </CardHeader>
            <CardContent className="flex flex-col gap-0.5 text-muted-foreground">
              <span dir="auto" className="truncate">{sessionAudience(session)}</span>
              <span className="tabular-nums">Closes {formatClock(session.autoEndAt)} · {session.rosterCount} {session.mandatory ? "expected" : "eligible"}</span>
            </CardContent>
          </Card>
        </li>
      ))}
      {upcoming.map(({ schedule, startsAt, endsAt }) => (
        <li key={schedule.id} className="grid">
          <Card className="border border-border">
            <CardHeader>
              <CardDescription className="tabular-nums">{formatTime(startsAt)} – {formatTime(endsAt)}</CardDescription>
              <CardTitle dir="auto" className="truncate">{schedule.title}</CardTitle>
              {!schedule.mandatory && <CardAction><Badge variant="secondary">Optional</Badge></CardAction>}
            </CardHeader>
            {options.lookup && <CardContent dir="auto" className="truncate text-muted-foreground">{audienceLabel(schedule, options.lookup)}</CardContent>}
            <CardFooter className="mt-auto">
              <Button size="sm" variant="outline" disabled={pendingId !== null} onClick={() => void start(schedule.id)}>
                <IconPlayerPlay />{pendingId === schedule.id ? "Starting" : "Start"}
              </Button>
            </CardFooter>
          </Card>
        </li>
      ))}
      {children && <li className="grid">{children}</li>}
    </ul>
  );
}
