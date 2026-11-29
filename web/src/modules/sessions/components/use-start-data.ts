import { useEffect, useMemo, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";

import { academyNow } from "@/modules/schedules";
import { fetchLiveSessions, fetchSessionHistory, historyQueryKey, liveSessionsQueryKey, type HistoryFilter } from "../queries";
import { upcomingToday } from "../upcoming";
import { academyDate } from "./format";
import { useScheduleOptions } from "./use-schedule-options";

/** Live sessions refresh on this interval so sessions started on other devices appear. */
const LIVE_REFRESH_MS = 30_000;

/** Re-renders every minute so the upcoming list follows the clock. */
function useMinuteClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

const UNFILTERED: HistoryFilter = { search: "", from: null, to: null, archive: "active" };

/** Live sessions, today's finished and upcoming classes for the Sessions page. */
export function useSessionsData(academyId: string) {
  const now = useMinuteClock();
  const live = useInfiniteQuery({
    queryKey: liveSessionsQueryKey(academyId),
    queryFn: ({ pageParam, signal }) => fetchLiveSessions(academyId, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    refetchInterval: LIVE_REFRESH_MS,
  });
  // Unsearched, unarchived history, newest first, tells which schedules already ran today.
  const history = useInfiniteQuery({
    queryKey: historyQueryKey(academyId, UNFILTERED),
    queryFn: ({ pageParam, signal }) => fetchSessionHistory(academyId, UNFILTERED, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });
  const options = useScheduleOptions(academyId);

  const liveSessions = useMemo(() => live.data?.pages.flatMap((page) => page.sessions) ?? [], [live.data]);
  const liveBySchedule = useMemo(
    () => new Map(liveSessions.map((session) => [session.scheduleId, session.id])),
    [liveSessions],
  );
  // Today's finished, unarchived sessions; an archived (mistaken) session does not count as the schedule having run.
  // shortcut: reads only the loaded newest-first pages, so a day with more sessions than one page may miss its earliest ones.
  const doneToday = useMemo(() => {
    const today = academyDate(now.toISOString());
    const finished = history.data?.pages.flatMap((page) => page.sessions) ?? [];
    return finished.filter((session) => !session.sessionArchivedAt && academyDate(session.startedAt) === today);
  }, [history.data, now]);
  const upcoming = useMemo(() => {
    const data = options.schedules.data;
    if (!data || !live.data) return [];
    const taken = new Set([...liveSessions, ...doneToday].map((session) => session.scheduleId));
    return upcomingToday(data.schedules, data.slots, data.sessions, academyNow(now), taken);
  }, [options.schedules.data, live.data, liveSessions, doneToday, now]);

  return { live, liveSessions, liveBySchedule, doneToday, upcoming, options, now };
}
