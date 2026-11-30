import { useEffect, useMemo, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import Link from "@/components/shared/link";
import { IconPlayerPlay } from "@/components/shared/icons";

import { academyNow, formatTime } from "@/modules/schedules";
import { useCanonicalHref } from "@/modules/navigation";
import { fetchLiveSessions, fetchSessionHistory, historyQueryKey, liveSessionsQueryKey, type HistoryFilter } from "../queries";
import { upcomingToday } from "../upcoming";
import { academyDate } from "./format";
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

const chip = "flex shrink-0 items-center gap-2 rounded-lg border px-3 py-1.5 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50";

/** Live sessions, then today's classes still to start, in one compact row. */
export function TodaySessions({ academyId }: { academyId: string }) {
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

  if (!live.data || !options.schedules.data) return null;
  if (liveSessions.length === 0 && upcoming.length === 0) {
    return <p className="text-sm text-muted-foreground">No live or upcoming sessions today</p>;
  }
  return (
    <ul aria-label="Today’s sessions" className="-mx-1 flex gap-2 overflow-x-auto px-1 py-0.5">
      {liveSessions.map((session) => (
        <li key={session.id}>
          <Link href={href(`/app/attendance/${session.id}`)} className={`${chip} border-primary/30 bg-primary/5 hover:bg-primary/10`}>
            <span aria-hidden="true" className="size-2 rounded-full bg-primary motion-safe:animate-pulse" />
            <span dir="auto" className="max-w-48 truncate font-medium">{session.scheduleTitle}</span>
            <span className="text-xs text-muted-foreground tabular-nums">
              Live · {Math.max(0, Math.floor((now.getTime() - new Date(session.startedAt).getTime()) / 60_000))} min
            </span>
          </Link>
        </li>
      ))}
      {upcoming.map(({ schedule, startsAt }) => (
        <li key={schedule.id}>
          <button type="button" aria-label={`Start ${schedule.title}`} disabled={pendingId !== null} onClick={() => void start(schedule.id)}
            className={`${chip} border-border hover:bg-muted disabled:opacity-60`}>
            <span className="text-xs text-muted-foreground tabular-nums">{formatTime(startsAt)}</span>
            <span dir="auto" className="max-w-48 truncate font-medium">{schedule.title}</span>
            <IconPlayerPlay aria-hidden="true" className="size-3.5 text-muted-foreground" />
          </button>
        </li>
      ))}
    </ul>
  );
}
