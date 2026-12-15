import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import Link from "@/components/shared/link";
import { useOpenSheet } from "@/components/shared/sheet-stack";
import { IconChevronRight, IconEye, IconListDetails, IconPencil, IconPlayerPlay, IconPlayerStop } from "@/components/shared/icons";

import { HugeiconsIcon } from "@hugeicons/react";
import { Megaphone01Icon } from "@hugeicons/core-free-icons";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu";
import type { AcademyEntry } from "@/modules/academies";
import { academyInstant } from "@/lib/academy-time";
import { useAnnouncementComposer } from "@/modules/announcements";
import { academyNow, canEditSchedule, formatTime, type Schedule } from "@/modules/schedules";
import { useCanonicalHref } from "@/modules/navigation";
import { fetchLiveSessions, fetchSessionHistory, historyQueryKey, liveSessionsQueryKey, type HistoryFilter } from "../queries";
import { upcomingToday } from "../upcoming";
import { academyDate, formatClock, formatDayMonth } from "./format";
import type { LiveSession } from "../types";
import { EndSessionDialog } from "./end-dialog";
import { NameInput, occurrenceName, ScheduleHint, useSessionName } from "./name";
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
export function TodaySessions({ academy, children }: { academy: AcademyEntry; children?: ReactNode }) {
  const academyId = academy.id;
  const now = useMinuteClock();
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
  const names = options.schedules.data?.names;
  const today = academyDate(now.toISOString());
  const liveSessions = useMemo(() => live.data?.pages.flatMap((page) => page.sessions) ?? [], [live.data]);
  const upcoming = useMemo(() => {
    const data = options.schedules.data;
    if (!data || !live.data || !history.data) return [];
    // shortcut: reads only the loaded newest-first page, so a day with more sessions than one page may miss its earliest ones.
    const done = history.data.pages.flatMap((page) => page.sessions).filter((session) => academyDate(session.startedAt) === today);
    const taken = new Set([...liveSessions, ...done].map((session) => session.scheduleId));
    return upcomingToday(data.schedules, data.slots, data.sessions, academyNow(now), taken);
  }, [options.schedules.data, live.data, history.data, liveSessions, now, today]);

  return (
    <ul aria-label="Today’s sessions" className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3 *:duration-300 *:ease-out *:animate-in *:fade-in *:slide-in-from-bottom-2 *:fill-mode-backwards motion-reduce:*:animate-none">
      {liveSessions.map((session, index) => (
        <li key={session.id} className="grid" style={stagger(index)}>
          <LiveSessionCard academy={academy} session={session} now={now} />
        </li>
      ))}
      {upcoming.map(({ schedule, startsAt, endsAt }, index) => (
        <li key={schedule.id} className="grid" style={stagger(liveSessions.length + index)}>
          <UpcomingCard academy={academy} schedule={schedule} startsAt={startsAt} endsAt={endsAt} today={today}
            name={occurrenceName(names, schedule.id, today)} startsLabel={index === 0 ? startsIn(startsAt, academyNow(now)) : null}
            pending={pendingId} onStart={() => void start(schedule.id)} />
        </li>
      ))}
      {children && <li className="grid" style={stagger(liveSessions.length + upcoming.length)}>{children}</li>}
    </ul>
  );
}

/** A class still to start today; right-click (or the Menu key, or a long press) opens Start, Rename and Announcement. */
function UpcomingCard({ academy, schedule, startsAt, endsAt, today, name, startsLabel, pending, onStart }: {
  academy: AcademyEntry; schedule: Schedule; startsAt: string; endsAt: string; today: string; name: string | undefined;
  startsLabel: string | null; pending: string | null; onStart: () => void;
}) {
  const composer = useAnnouncementComposer();
  const [renaming, setRenaming] = useState(false);
  // Keeps the menu from returning focus to the card, which would blur (and close) the rename field.
  const opening = useRef(false);
  const open = (action: () => void) => { opening.current = true; requestAnimationFrame(action); };
  const canName = canEditSchedule(academy.role, schedule);
  const time = startsAt.slice(0, 5);
  // The occurrence is named by its schedule and Cairo day, like a started session.
  const occurrence = { scheduleId: schedule.id, startedAt: academyInstant(today, time) ?? `${today}T12:00:00Z`, scheduleTitle: schedule.title };
  const shown = name ?? schedule.title;
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <Card className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-5">
          <span className="text-xs font-medium text-muted-foreground tabular-nums">
            {formatTime(startsAt)} – {formatTime(endsAt)}{!schedule.mandatory && " · Optional"}
          </span>
          <span className="justify-self-end pr-1 text-xs text-muted-foreground tabular-nums">{startsLabel}</span>
          {renaming ? (
            <NameInput academyId={academy.id} session={occurrence} saved={name ?? ""} onDone={() => setRenaming(false)} className="text-base font-semibold md:text-base" />
          ) : (
            <span className="flex min-w-0 items-baseline gap-2">
              <span dir="auto" className="truncate text-base font-semibold">{shown}</span>
              <ScheduleHint title={schedule.title} name={name} />
            </span>
          )}
          <Button size="sm" variant="secondary" className="justify-self-end" disabled={pending !== null} onClick={onStart}>
            <IconPlayerPlay />{pending === schedule.id ? "Starting" : "Start"}
          </Button>
        </Card>
      </ContextMenuTrigger>
      <ContextMenuContent onCloseAutoFocus={(event) => { if (opening.current) { event.preventDefault(); opening.current = false; } }}>
        <ContextMenuItem disabled={pending !== null} onSelect={onStart}><IconPlayerPlay />Start</ContextMenuItem>
        {canName && <ContextMenuItem onSelect={() => open(() => setRenaming(true))}><IconPencil />Rename</ContextMenuItem>}
        {composer && (
          <ContextMenuItem disabled={composer.opening} onSelect={() => composer.open({ scheduleId: schedule.id, date: today, time })}>
            <HugeiconsIcon icon={Megaphone01Icon} strokeWidth={1.5} aria-hidden="true" />Announcement
          </ContextMenuItem>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** A live session card; right-click (or the Menu key, or a long press) opens View attendance, Rename and End session. */
function LiveSessionCard({ academy, session, now }: { academy: AcademyEntry; session: LiveSession; now: Date }) {
  const href = useCanonicalHref();
  const { title, canName } = useSessionName(academy, session);
  const [renaming, setRenaming] = useState(false);
  const [ending, setEnding] = useState(false);
  // Keeps the menu from returning focus to the card, which would blur (and close) the rename field or race the dialog.
  const opening = useRef(false);
  const open = (action: () => void) => { opening.current = true; requestAnimationFrame(action); };
  const openSheet = useOpenSheet();
  // The menu item unmounts before the sheet opens, so the title link is the durable element to return focus to.
  const titleRef = useRef<HTMLAnchorElement>(null);
  const shown = title ?? session.scheduleTitle;
  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger asChild>
          {/* Two rows shared by both columns, so the meta lines and the title/button pairs line up. */}
          <Card className="relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-5">
            <span className="flex items-center gap-1.5 text-xs font-medium text-primary tabular-nums">
              <span aria-hidden="true" className="size-1.5 rounded-full bg-primary motion-safe:animate-pulse" />
              Live · {Math.max(0, Math.floor((now.getTime() - new Date(session.startedAt).getTime()) / 60_000))} min
            </span>
            <span className="justify-self-end pr-1 text-xs text-muted-foreground tabular-nums">Closes {formatClock(session.autoEndAt)}</span>
            {renaming ? (
              <NameInput academyId={academy.id} session={session} saved={shown === session.scheduleTitle ? "" : shown}
                onDone={() => setRenaming(false)} className="text-base font-semibold md:text-base" />
            ) : (
              <span className="flex min-w-0 items-baseline gap-2">
                <Link ref={titleRef} href={href(`/app/attendance/${session.id}`)} crumb={`${formatDayMonth(session.startedAt)} - ${shown}`} dir="auto"
                  className="truncate text-base font-semibold outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-ring/50">
                  {shown}
                </Link>
                <ScheduleHint title={session.scheduleTitle} name={title} />
              </span>
            )}
            {/* Visual only: the title link already covers the card, so this adds no second tab stop. */}
            <Button size="sm" className="justify-self-end" asChild><span aria-hidden="true">View<IconChevronRight /></span></Button>
          </Card>
        </ContextMenuTrigger>
        <ContextMenuContent onCloseAutoFocus={(event) => { if (opening.current) { event.preventDefault(); opening.current = false; } }}>
          {openSheet && <ContextMenuItem onSelect={() => open(() => openSheet({ kind: "session", sessionId: session.id }, titleRef.current ?? undefined))}><IconListDetails />Summary</ContextMenuItem>}
          <ContextMenuItem asChild><Link href={href(`/app/attendance/${session.id}`)}><IconEye />View attendance</Link></ContextMenuItem>
          {canName && <ContextMenuItem onSelect={() => open(() => setRenaming(true))}><IconPencil />Rename</ContextMenuItem>}
          <ContextMenuSeparator />
          <ContextMenuItem variant="destructive" onSelect={() => open(() => setEnding(true))}><IconPlayerStop />End session</ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
      <EndSessionDialog academyId={academy.id} sessionId={session.id} title={shown} open={ending} onClose={() => setEnding(false)} />
    </>
  );
}
