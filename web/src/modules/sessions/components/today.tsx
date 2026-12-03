import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import Link from "@/components/shared/link";
import { IconPlayerPlay } from "@/components/shared/icons";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { academyNow, formatTime } from "@/modules/schedules";
import { useCanonicalHref } from "@/modules/navigation";
import { fetchLiveSessions, fetchSessionHistory, historyQueryKey, liveSessionsQueryKey, type HistoryFilter } from "../queries";
import { upcomingToday } from "../upcoming";
import { academyDate, formatClock } from "./format";
import { useScheduleOptions } from "./use-schedule-options";
import { useStartSession } from "./use-start-session";

// Cards enter one after another, 60ms apart.
const stagger = (index: number) => ({ animationDelay: `${index * 60}ms` });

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

/** "in 25 min" / "in 1 h 5 min" from the academy wall clock ("YYYY-MM-DD HH:mm:ss") to a planned "HH:mm" start. */
export function startsIn(startsAt: string, wall: string) {
  const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
  const left = toMinutes(startsAt) - toMinutes(wall.slice(11));
  if (left <= 0) return "Now";
  return left < 60 ? `in ${left} min` : `in ${Math.floor(left / 60)} h${left % 60 ? ` ${left % 60} min` : ""}`;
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
    <ul aria-label="Today’s sessions" className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3 *:duration-300 *:ease-out *:animate-in *:fade-in *:slide-in-from-bottom-2 *:fill-mode-backwards motion-reduce:*:animate-none">
      {liveSessions.map((session, index) => (
        <li key={session.id} className="grid" style={stagger(index)}>
          <Card className="relative flex-row items-center gap-4 px-5">
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="flex items-center gap-1.5 text-xs font-medium text-primary tabular-nums">
                <span aria-hidden="true" className="size-1.5 rounded-full bg-primary motion-safe:animate-pulse" />
                Live · {Math.max(0, Math.floor((now.getTime() - new Date(session.startedAt).getTime()) / 60_000))} min
              </span>
              <Link href={href(`/app/attendance/${session.id}`)} dir="auto"
                className="truncate text-base font-semibold outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-ring/50">
                {session.scheduleTitle}
              </Link>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1 text-right">
              <span className="text-xs text-muted-foreground tabular-nums">Closes {formatClock(session.autoEndAt)}</span>
              <span className="flex items-baseline gap-1.5">
                <span className="text-xs text-muted-foreground">{session.mandatory ? "expected" : "eligible"}</span>
                <span className="text-base font-semibold tabular-nums">{session.rosterCount}</span>
              </span>
            </div>
          </Card>
        </li>
      ))}
      {upcoming.map(({ schedule, startsAt, endsAt }, index) => (
        <li key={schedule.id} className="grid" style={stagger(liveSessions.length + index)}>
          <Card className="flex-row items-stretch gap-4 px-5">
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="text-xs font-medium text-muted-foreground tabular-nums">
                {formatTime(startsAt)} – {formatTime(endsAt)}{!schedule.mandatory && " · Optional"}
              </span>
              <span dir="auto" className="truncate text-base font-semibold">{schedule.title}</span>
            </div>
            <div className="flex shrink-0 flex-col items-end justify-end gap-1">
              {index === 0 && <span className="text-xs text-muted-foreground tabular-nums">{startsIn(startsAt, academyNow(now))}</span>}
              <Button size="sm" variant="secondary" disabled={pendingId !== null} onClick={() => void start(schedule.id)}>
                <IconPlayerPlay />{pendingId === schedule.id ? "Starting" : "Start"}
              </Button>
            </div>
          </Card>
        </li>
      ))}
      {children && <li className="grid" style={stagger(liveSessions.length + upcoming.length)}>{children}</li>}
    </ul>
  );
}
