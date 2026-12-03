import { AlertRetry } from "@/components/shared/alert-retry";
import { useEffect, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowLeft01Icon, ArrowRight01Icon, Calendar02Icon, Calendar03Icon, LeftToRightListBulletIcon, PreferenceHorizontalIcon } from "@hugeicons/core-free-icons";
import { cn } from "cn";
import { rise } from "@/lib/rise";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { FilterPopover } from "@/components/shared/filter-popover";
import { LateSkeleton } from "@/components/shared/late-skeleton";
import { HeaderActions } from "@/components/shared/header-actions";
import { Segmented } from "@/components/shared/segmented";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ToggleBadge, ToggleBadgeGroup } from "@/components/shared/toggle-badge";
import { AcademyGate, useAuth } from "@/modules/auth";
import { clockLabel } from "./time";
import type { AcademyEntry } from "@/modules/academies";
import { academyNow } from "@/modules/schedules";
import { useStartSession } from "@/modules/sessions";
import { dateLabel, type CalendarEvent, layoutEvents, minutes, monthGrid, shiftDay, shiftMonth, weekDays } from "./events";
import { EventButton } from "./event";
import { useCalendarEvents } from "./use-events";

import { useCalendarOptions } from "./use-options";

const HOUR = 72;
const SHOWN = [
  { kind: "session", label: "Sessions" },
  { kind: "assignment", label: "Assignment dues" },
  { kind: "exam", label: "Exams" },
] as const;
// Share of the visible grid above the now line when a week opens.
const NOW_POSITION = 0.3;
const VIEWS = [
  { value: "month", label: "Month", icon: Calendar03Icon },
  { value: "week", label: "Week", icon: Calendar02Icon },
  { value: "agenda", label: "Agenda", icon: LeftToRightListBulletIcon },
] as const;
// Every desktop view shares one viewport-bound frame and scrolls inside it.
const FRAME = "max-h-[calc(100svh-15rem)] min-h-96";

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
  // The period button only offers a tooltip when it would actually move the view.
  const onNow = view === "month" ? selected.slice(0, 7) === today.slice(0, 7) : days.includes(today);
  const { events, failures, loading, year, structure, groups, archivedGroups, assessments, live, history } = useCalendarEvents(academy.id, range, today);
  const { start, pendingId } = useStartSession(academy.id);
  const visible = events.filter(event => !hidden.has(event.kind)
    && (level === "all" || event.levelIds.includes(level)) && (track === "all" || event.trackIds?.includes(track)) && (group === "all" || event.groupIds?.includes(group)));
  const timed = visible.filter(event => !event.deadline && !event.window);
  const firstHour = 0, lastHour = 24;
  const hourLabel = (hour: number) => hour24 ? `${String(hour % 24).padStart(2, "0")}:00` : `${hour % 12 || 12} ${hour % 24 < 12 ? "AM" : "PM"}`;
  const scroller = useRef<HTMLDivElement>(null);
  const weekStart = days[0];
  // Put the now line near the top so the grid favours what is coming over what has passed (or 8 AM on other weeks) once the grid exists; the user scrolls freely afterwards.
  useEffect(() => {
    const box = scroller.current; if (!box) return;
    const now = box.querySelector<HTMLElement>("[data-now]");
    const head = box.firstElementChild?.getBoundingClientRect().height ?? 0;
    box.scrollTop = now ? now.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - head - (box.clientHeight - head) * NOW_POSITION : 8 * HOUR;
  }, [weekStart, loading, view, year]);
  const height = (lastHour - firstHour) * HOUR;
  const renderEvent = (event: (typeof events)[number], compact = false) => <EventButton key={event.id} event={event} format={timeFormat} now={minutes(wall.slice(11))} academyId={academy.id} role={academy.role} compact={compact} today={today} pending={pendingId !== null} onStart={id => void start(id)} />;
  const renderRow = (event: (typeof events)[number]) => <EventButton key={event.id} event={event} format={timeFormat} now={minutes(wall.slice(11))} academyId={academy.id} role={academy.role} row today={today} pending={pendingId !== null} onStart={id => void start(id)} />;
  const step = (delta: number) => setSelected(day => view === "month" ? shiftMonth(day, delta) : shiftDay(day, delta * 7));
  const unit = view === "month" ? "month" : "week";

  return <main className="page-shell">
    <div className="rise-in flex flex-wrap items-center gap-x-3 gap-y-2">
      <div className="mr-auto flex flex-col"><h1 className="text-2xl font-semibold tracking-tight">{dateLabel(selected, { month: "long", year: "numeric" })}</h1></div>
      <HeaderActions>
        <div className="hidden max-w-[calc(100vw-10rem)] overflow-x-auto md:block">
          <Segmented label="Calendar view" value={view} className="h-9" hideSelectedHint onChange={setView} options={VIEWS.map(item => ({
            value: item.value, hint: item.label,
            label: <><HugeiconsIcon icon={item.icon} strokeWidth={1.5} className="size-4" aria-hidden="true" /><span className={cn("grid transition-[grid-template-columns,margin-left] duration-200 ease-out motion-reduce:transition-none", view === item.value ? "ml-1.5 grid-cols-[1fr]" : "grid-cols-[0fr]")}><span className="overflow-hidden">{item.label}</span></span></>,
          }))} />
        </div>
      </HeaderActions>
      <div className="flex items-center rounded-lg bg-card p-1">
        <Button variant="ghost" size="icon-sm" aria-label={`Previous ${unit}`} onClick={() => step(-1)}><HugeiconsIcon icon={ArrowLeft01Icon} strokeWidth={1.5} /></Button>
        <Tooltip><TooltipTrigger asChild><Button variant="ghost" size="sm" aria-label="Go to today" onClick={() => setSelected(today)}>{view === "month" ? dateLabel(selected, { month: "short", year: "numeric" }) : `${dateLabel(days[0], { day: "numeric", month: "short" })} – ${dateLabel(days[6], { day: "numeric", month: "short" })}`}</Button></TooltipTrigger>{!onNow && <TooltipContent>Return to now</TooltipContent>}</Tooltip>
        <Button variant="ghost" size="icon-sm" aria-label={`Next ${unit}`} onClick={() => step(1)}><HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} /></Button>
      </div>
      <FilterPopover iconOnly icon={PreferenceHorizontalIcon} label="View options" sections={[{ id: "show", active: hidden.size > 0, onReset: () => setHidden(new Set()),
        content: <ToggleBadgeGroup legend="Show">{SHOWN.map(item => <ToggleBadge key={item.kind} pressed={!hidden.has(item.kind)} onPressedChange={on => setHidden(current => { const next = new Set(current); if (on) next.delete(item.kind); else next.add(item.kind); return next; })}>{item.label}</ToggleBadge>)}</ToggleBadgeGroup> },
        { id: "time", active: hour24, onReset: () => setHour24(false), content: <ToggleBadgeGroup legend="Time"><ToggleBadge pressed={hour24} onPressedChange={setHour24}>24-hour</ToggleBadge></ToggleBadgeGroup> }]} fields={[
        { id: "grade", label: "Grade", value: level, defaultValue: "all", onChange: value => { setLevel(value); setTrack("all"); setGroup("all"); }, options: [{ value: "all", label: "All grades" }, ...(structure.data?.historicalLevels.map(item => ({ value: item.level_id, label: structure.data.levelNames[item.level_id] ?? item.level_id })) ?? [])] },
        { id: "track", label: "Track", value: track, defaultValue: "all", onChange: value => { setTrack(value); setGroup("all"); }, options: [{ value: "all", label: "All tracks" }, ...(structure.data?.historicalTracks.filter(item => level === "all" || item.level_id === level).map(item => ({ value: item.id, label: item.name })) ?? [])] },
        { id: "group", label: "Group", value: group, defaultValue: "all", onChange: setGroup, options: [{ value: "all", label: "All groups" }, ...[...(groups.data?.groups ?? []), ...(archivedGroups.data?.groups ?? [])].filter(item => (level === "all" || item.level_id === level) && (track === "all" || item.track_id === track)).map(item => ({ value: item.id, label: item.name }))] },
      ]} />
    </div>
    {failures.length > 0 && <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive/30 p-4 text-sm"><span>Couldn’t refresh {failures.map(query => query === assessments ? "assessments" : query === live || query === history ? "sessions" : "schedules").filter((name, index, names) => names.indexOf(name) === index).join(" and ")}. Calendar may be incomplete.</span><AlertRetry onClick={() => failures.forEach(query => void query.refetch())} source="calendar/page" /></div>}
    <div className="relative flex flex-col gap-(--page-section-gap)">
    <LateSkeleton pending={loading} skeleton={<CalendarSkeleton view={view} />} />
    {loading && <span role="status" className="sr-only">Loading calendar</span>}
    {!loading && !year && <div className="rounded-xl bg-card p-8 text-center">No open academic year</div>}
    {!loading && year && <>
      <div className="rise-in space-y-4 md:hidden" style={rise(1)}>
        <div className="grid grid-cols-7 gap-1" aria-label="Choose a day">{days.map(day => <Button key={day} variant={selected === day ? "default" : "ghost"} className="h-auto flex-col gap-2 px-1 py-3" aria-pressed={selected === day} onClick={() => setSelected(day)}><span className="text-xs">{dateLabel(day, { weekday: "narrow" })}</span>{Number(day.slice(-2))}</Button>)}</div>
        <h2 className="font-medium">{dateLabel(selected, { weekday: "long", day: "numeric", month: "long" })}</h2>
        {visible.some(event => event.day === selected) ? <div className="-mx-3">{visible.filter(event => event.day === selected).map(renderRow)}</div>
          : <div className="rounded-xl bg-card p-8 text-center text-sm text-muted-foreground">{failures.length ? "Calendar unavailable" : "No events"}</div>}
      </div>
      {view === "agenda" && <div className="hidden md:block">
        {visible.length ? <div className={`rise-in ${FRAME} divide-y divide-border/40 overflow-y-auto rounded-xl border border-border/60`} style={rise(1)}>{days.map((day, dayIndex) => {
          const dayEvents = visible.filter(event => event.day === day);
          return <section key={day} aria-label={dateLabel(day, { weekday: "long", day: "numeric", month: "long" })} className={`rise-in grid grid-cols-[7rem_minmax(0,1fr)] gap-4 px-4 py-3 ${day === selected ? "bg-muted/30" : ""}`} style={rise(1.5 + dayIndex * 0.5)}>
            <div className="flex items-center gap-2 self-start py-2">
              <span className={`flex size-9 items-center justify-center rounded-full text-lg font-semibold tabular-nums ${day === today ? "bg-primary text-primary-foreground" : ""}`}>{Number(day.slice(-2))}</span>
              <span className="flex flex-col text-xs leading-tight"><span className={`font-medium uppercase tracking-wide ${day === today ? "text-primary" : "text-muted-foreground"}`}>{dateLabel(day, { weekday: "short" })}</span><span className="text-muted-foreground">{dateLabel(day, { month: "short" })}</span></span>
            </div>
            {dayEvents.length ? <div className="flex flex-col">{dayEvents.map(renderRow)}</div> : <p className="self-center py-2 text-sm text-muted-foreground">No events</p>}
          </section>;
        })}</div> : <div className="rounded-xl bg-card p-8 text-center text-sm text-muted-foreground">{failures.length ? "Calendar unavailable" : "No events this week"}</div>}
      </div>}
      {view === "month" && <div className="rise-in hidden h-[calc(100svh-15rem)] min-h-[30rem] flex-col overflow-hidden rounded-xl border border-border/60 md:flex" style={rise(1)}>
        <div className="grid grid-cols-7 border-b border-border/40 bg-muted/20">{days.map(day => <span key={day} className="px-2 py-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">{dateLabel(day, { weekday: "short" })}</span>)}</div>
        <div className="grid min-h-0 flex-1 grid-cols-7 grid-rows-6">{range.map((day, index) => {
          const dayEvents = visible.filter(event => event.day === day), inMonth = day.slice(0, 7) === selected.slice(0, 7);
          return <div key={day} className={`rise-children flex min-h-0 min-w-0 flex-col gap-0.5 overflow-hidden border-t border-border/40 p-1.5 ${index % 7 ? "border-l" : ""} ${inMonth ? "" : "bg-muted/20 text-muted-foreground"}`} style={rise(1.5 + (Math.floor(index / 7) + index % 7) * 0.35)}>
            <button type="button" aria-label={`Show agenda for ${day}`} onClick={() => { setSelected(day); setView("agenda"); }} className={`mb-0.5 flex size-6 items-center justify-center self-start rounded-full text-xs font-medium tabular-nums outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring ${day === today ? "bg-primary text-primary-foreground hover:bg-primary" : ""}`}>{day.slice(-2).replace(/^0/, "")}</button>
            {dayEvents.slice(0, 3).map(event => <EventButton key={event.id} event={event} format={timeFormat} now={minutes(wall.slice(11))} academyId={academy.id} role={academy.role} chip today={today} pending={pendingId !== null} onStart={id => void start(id)} />)}
            {dayEvents.length > 3 && <button type="button" className="self-start rounded px-1.5 text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring" onClick={() => { setSelected(day); setView("agenda"); }}>+{dayEvents.length - 3} more</button>}
          </div>;
        })}</div>
      </div>}
      {view === "week" && <div ref={scroller} style={rise(1)} className={`rise-in hidden ${FRAME} overflow-y-auto rounded-xl border border-border/60 bg-card/30 md:block`}>
        <div className="sticky top-0 z-20 grid grid-cols-[4.5rem_repeat(7,minmax(0,1fr))] bg-background">
          <div className="bg-muted/20" />{days.map(day => <button key={day} type="button" aria-label={`Show agenda for ${day}`} onClick={() => { setSelected(day); setView("agenda"); }} className={`flex items-center justify-center gap-2 border-l border-border/40 px-2 py-3 outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring ${day === today ? "bg-primary/5" : "bg-muted/20"}`}><span className={`text-xs font-medium uppercase tracking-wide ${day === today ? "text-primary" : "text-muted-foreground"}`}>{dateLabel(day, { weekday: "short" })}</span><span className={`flex size-8 items-center justify-center rounded-full text-base font-semibold tabular-nums ${day === today ? "bg-primary text-primary-foreground" : ""}`}>{Number(day.slice(-2))}</span></button>)}
          <span className="border-t border-border/40 bg-muted/20 px-2 py-2 text-[11px] leading-4 whitespace-nowrap text-muted-foreground">All day</span>{days.map(day => <div key={day} className={`min-h-12 space-y-1 border-l border-t border-border/40 p-1.5 ${day === today ? "bg-primary/5" : "bg-muted/20"}`}>{visible.filter(event => (event.deadline || event.window) && event.day === day).map(event => renderEvent(event, true))}</div>)}
        </div>
        <div className="grid grid-cols-[4.5rem_repeat(7,minmax(0,1fr))]">
          <div className="relative border-t border-border/50" style={{ height }}>{Array.from({ length: lastHour - firstHour }, (_, index) => <span key={index} className="absolute left-2 text-[11px] tabular-nums text-muted-foreground" style={{ top: index * HOUR + 4 }}>{hourLabel(firstHour + index)}</span>)}</div>
          {days.map((day, dayIndex) => <div key={day} className={`relative border-l border-border/30 ${day === today ? "bg-primary/5" : ""}`} style={{ height }}>
            {Array.from({ length: lastHour - firstHour }, (_, index) => <div key={index} className="absolute inset-x-0 border-t border-border/40" style={{ top: index * HOUR }} />)}
            {layoutEvents(timed.filter(event => event.day === day)).map(({ event, lane, lanes }) => <div key={event.id} className="rise-in absolute z-10 px-1" style={{ ...rise(2 + dayIndex * 0.5), top: (event.start / 60 - firstHour) * HOUR + 2, height: Math.max(28, (event.end - event.start) / 60 * HOUR - 4), left: `${lane / lanes * 100}%`, width: `${100 / lanes}%` }}>{renderEvent(event, event.end - event.start < 75 || lanes > 1)}</div>)}
            {day === today && minutes(wall.slice(11)) >= firstHour * 60 && minutes(wall.slice(11)) < lastHour * 60 && <div data-now aria-label={`Current time ${clock(minutes(wall.slice(11)))}`} className="pointer-events-none absolute inset-x-0 border-t border-destructive before:absolute before:-left-0.5 before:-top-1 before:size-1.5 before:rounded-full before:bg-destructive" style={{ top: (minutes(wall.slice(11)) / 60 - firstHour) * HOUR }} />}
          </div>)}
        </div>
        {!visible.length && <p className="pt-4 text-center text-sm text-muted-foreground">{failures.length ? "Calendar unavailable" : "No events this week"}</p>}
      </div>}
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
