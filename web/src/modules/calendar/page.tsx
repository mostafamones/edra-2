import { useEffect, useState } from "react";
import { PreferenceHorizontalIcon } from "@hugeicons/core-free-icons";
import { rise } from "@/lib/rise";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { FilterPopover } from "@/components/shared/filter-popover";
import { LateSkeleton } from "@/components/shared/late-skeleton";
import { ToggleBadge, ToggleBadgeGroup } from "@/components/shared/toggle-badge";
import { AcademyGate, useAuth } from "@/modules/auth";
import { clockLabel } from "./time";
import type { AcademyEntry } from "@/modules/academies";
import { academyNow } from "@/modules/schedules";
import { useStartSession } from "@/modules/sessions";
import { type CalendarEvent, minutes, monthGrid, shiftDay, shiftMonth, weekDays } from "./events";
import { EventButton } from "./event";
import type { FaceVariant } from "./face";
import { CalendarToolbar, CalendarViews, type CalendarView } from "./views";
import { useCalendarEvents } from "./use-events";

import { useCalendarOptions } from "./use-options";

const SHOWN = [
  { kind: "session", label: "Sessions" },
  { kind: "assignment", label: "Assignment dues" },
  { kind: "exam", label: "Exams" },
] as const;

export function StaffCalendarPage() {
  return <AcademyGate>{academy => <CalendarContent key={academy.id} academy={academy} />}</AcademyGate>;
}

function CalendarContent({ academy }: { academy: AcademyEntry }) {
  // 12-hour AM/PM unless the viewer opts into 24-hour here; the account time setting does not apply to the calendar.
  const { user } = useAuth();
  const { options, update } = useCalendarOptions(user?.id, academy.id);
  const { hour24, view, level, track, group } = options;
  const setHour24 = (hour24: boolean) => update(current => ({ ...current, hour24 }));
  const setView = (view: string) => update(current => ({ ...current, view }));
  const setLevel = (level: string) => update(current => ({ ...current, level }));
  const setTrack = (track: string) => update(current => ({ ...current, track }));
  const setGroup = (group: string) => update(current => ({ ...current, group }));
  const hidden = new Set(options.hidden);
  const setHidden = (change: ReadonlySet<CalendarEvent["kind"]> | ((current: ReadonlySet<CalendarEvent["kind"]>) => ReadonlySet<CalendarEvent["kind"]>)) => update(current => ({
    ...current, hidden: [...(typeof change === "function" ? change(new Set(current.hidden as CalendarEvent["kind"][])) : change)],
  }));
  const timeFormat = hour24 ? "24h" : "12h";
  const clock = (value: number) => clockLabel(value, timeFormat);
  const [wall, setWall] = useState(academyNow);
  const [selected, setSelected] = useState(() => academyNow().slice(0, 10));
  useEffect(() => { const timer = setInterval(() => setWall(academyNow()), 60_000); return () => clearInterval(timer); }, []);
  const today = wall.slice(0, 10), days = weekDays(selected), range = view === "month" ? monthGrid(selected) : days;
  const { events, failures, loading, year, structure, groups, archivedGroups, assessments, live, history } = useCalendarEvents(academy.id, range, today);
  const { start, pendingId } = useStartSession(academy.id);
  const visible = events.filter(event => !hidden.has(event.kind)
    && (level === "all" || event.levelIds.includes(level)) && (track === "all" || event.trackIds?.includes(track)) && (group === "all" || event.groupIds?.includes(group)));
  const hourLabel = (hour: number) => hour24 ? `${String(hour % 24).padStart(2, "0")}:00` : `${hour % 12 || 12} ${hour % 24 < 12 ? "AM" : "PM"}`;
  const renderEvent = (event: CalendarEvent, variant: FaceVariant, compact = false) => <EventButton key={event.id} event={event} variant={variant} compact={compact} format={timeFormat} now={minutes(wall.slice(11))} academyId={academy.id} role={academy.role} today={today} pending={pendingId !== null} onStart={id => void start(id)} />;
  const step = (delta: number) => setSelected(day => view === "month" ? shiftMonth(day, delta) : shiftDay(day, delta * 7));

  return <main className="page-shell">
    <CalendarToolbar view={view as CalendarView} selected={selected} today={today} onView={setView} onStep={step} onToday={() => setSelected(today)}>
      <FilterPopover iconOnly icon={PreferenceHorizontalIcon} label="View options" sections={[{ id: "show", active: hidden.size > 0, onReset: () => setHidden(new Set()),
        content: <ToggleBadgeGroup legend="Show">{SHOWN.map(item => <ToggleBadge key={item.kind} pressed={!hidden.has(item.kind)} onPressedChange={on => setHidden(current => { const next = new Set(current); if (on) next.delete(item.kind); else next.add(item.kind); return next; })}>{item.label}</ToggleBadge>)}</ToggleBadgeGroup> },
        { id: "time", active: hour24, onReset: () => setHour24(false), content: <ToggleBadgeGroup legend="Time"><ToggleBadge pressed={hour24} onPressedChange={setHour24}>24-hour</ToggleBadge></ToggleBadgeGroup> }]} fields={[
        { id: "grade", label: "Grade", value: level, defaultValue: "all", onChange: value => { setLevel(value); setTrack("all"); setGroup("all"); }, options: [{ value: "all", label: "All grades" }, ...(structure.data?.historicalLevels.map(item => ({ value: item.level_id, label: structure.data.levelNames[item.level_id] ?? item.level_id })) ?? [])] },
        { id: "track", label: "Track", value: track, defaultValue: "all", onChange: value => { setTrack(value); setGroup("all"); }, options: [{ value: "all", label: "All tracks" }, ...(structure.data?.historicalTracks.filter(item => level === "all" || item.level_id === level).map(item => ({ value: item.id, label: item.name })) ?? [])] },
        { id: "group", label: "Group", value: group, defaultValue: "all", onChange: setGroup, options: [{ value: "all", label: "All groups" }, ...[...(groups.data?.groups ?? []), ...(archivedGroups.data?.groups ?? [])].filter(item => (level === "all" || item.level_id === level) && (track === "all" || item.track_id === track)).map(item => ({ value: item.id, label: item.name }))] },
      ]} />
    </CalendarToolbar>
    {failures.length > 0 && <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive/30 p-4 text-sm"><span>Couldn’t refresh {failures.map(query => query === assessments ? "assessments" : query === live || query === history ? "sessions" : "schedules").filter((name, index, names) => names.indexOf(name) === index).join(" and ")}. Calendar may be incomplete.</span><Button size="sm" variant="outline" onClick={() => failures.forEach(query => void query.refetch())}>Retry</Button></div>}
    <div className="relative flex flex-col gap-(--page-section-gap)">
    <LateSkeleton pending={loading} skeleton={<CalendarSkeleton view={view} />} />
    {loading && <span role="status" className="sr-only">Loading calendar</span>}
    {!loading && !year && <div className="rounded-xl bg-card p-8 text-center">No open academic year</div>}
    {!loading && year && <>
      <CalendarViews view={view as CalendarView} selected={selected} today={today} now={minutes(wall.slice(11))} range={range} events={visible} failed={failures.length > 0}
        allDay={event => event.deadline || !!event.window} hourLabel={hourLabel} nowLabel={`Current time ${clock(minutes(wall.slice(11)))}`}
        onSelect={setSelected} onOpenDay={day => { setSelected(day); setView("agenda"); }} renderEvent={renderEvent} />
    </>}
    </div>
  </main>;
}

/** Placeholder shaped like the view it stands in for (day row included), at the same viewport-bound height. */
function CalendarSkeleton({ view }: { view: string }) {
  const frame = "hidden h-[calc(100svh-15rem)] min-h-96 flex-col overflow-hidden rounded-xl border border-border/60 md:flex";
  const cols = "grid-cols-[4.5rem_repeat(7,minmax(0,1fr))]";
  return <div aria-hidden="true">
    <Skeleton className="rise-in h-96 w-full md:hidden" style={rise(1)} />
    {view === "month" ? <div className={`rise-in ${frame} min-h-[30rem]`} style={rise(1)}>
      <div className="grid grid-cols-7 border-b border-border/40 bg-muted/20">{Array.from({ length: 7 }, (_, index) => <div key={index} className="px-2 py-2.5"><Skeleton className="h-3.5 w-8" /></div>)}</div>
      <div className="grid min-h-0 flex-1 grid-cols-7 grid-rows-6 gap-px bg-border/40">{Array.from({ length: 42 }, (_, index) =>
        <div key={index} className="rise-children flex flex-col gap-1.5 bg-background p-1.5" style={rise(1.5 + (Math.floor(index / 7) + index % 7) * 0.35)}><Skeleton className="size-6 rounded-full" />{index % 3 !== 1 && <Skeleton className="h-4 w-4/5" />}{index % 4 === 0 && <Skeleton className="h-4 w-3/5" />}</div>)}</div>
    </div> : view === "week" ? <div className={`rise-in ${frame}`} style={rise(1)}>
      <div className={`grid ${cols} border-b border-border/40 bg-muted/20`}><div />{Array.from({ length: 7 }, (_, index) =>
        <div key={index} className="flex items-center justify-center gap-2 border-l border-border/40 px-2 py-3"><Skeleton className="h-3.5 w-8" /><Skeleton className="size-8 rounded-full" /></div>)}</div>
      <div className={`grid min-h-0 flex-1 ${cols}`}><div className="flex flex-col gap-14 p-2 pt-3">{Array.from({ length: 5 }, (_, index) => <Skeleton key={index} className="h-3 w-8" />)}</div>{Array.from({ length: 7 }, (_, index) =>
        <div key={index} className="flex flex-col gap-3 border-l border-border/40 p-2">{index % 2 === 0 && <Skeleton className="h-24 w-full" />}<Skeleton className="h-16 w-full" />{index % 3 === 0 && <Skeleton className="h-20 w-full" />}</div>)}</div>
    </div> : <div className={`rise-in ${frame} divide-y divide-border/40`} style={rise(1)}>{Array.from({ length: 7 }, (_, index) =>
      <div key={index} className="grid flex-1 grid-cols-[7rem_minmax(0,1fr)] gap-4 px-4 py-3"><Skeleton className="size-9 rounded-full" /><div className="flex flex-col gap-2">{index % 2 === 0 && <Skeleton className="h-10 w-full" />}<Skeleton className="h-10 w-full" /></div></div>)}</div>}
  </div>;
}
