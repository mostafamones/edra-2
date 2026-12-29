import { useEffect, useRef, type ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowLeft01Icon, ArrowRight01Icon, Calendar02Icon, Calendar03Icon, LeftToRightListBulletIcon } from "@hugeicons/core-free-icons";
import { cn } from "cn";
import { rise } from "@/lib/rise";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleBadge, ToggleBadgeGroup } from "@/components/shared/toggle-badge";
import { HeaderActions } from "@/components/shared/header-actions";
import { Segmented } from "@/components/shared/segmented";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { type CalendarEvent, dateLabel, layoutEvents, weekDays } from "./events";
import type { useCalendar } from "./use-calendar";
import type { FaceVariant } from "./face";
import { useWeekStart } from "@/modules/account/browser";

export const HOUR = 72;
// Share of the visible grid above the now line when a week opens.
const NOW_POSITION = 0.3;
export const VIEWS = [
  { value: "month", label: "Month", icon: Calendar03Icon },
  { value: "week", label: "Week", icon: Calendar02Icon },
  { value: "agenda", label: "Agenda", icon: LeftToRightListBulletIcon },
] as const;
export type CalendarView = (typeof VIEWS)[number]["value"];
// Every desktop view shares one viewport-bound frame and scrolls inside it.
export const FRAME = "max-h-[calc(100svh-15rem)] min-h-96";

/** Month title, the view switcher in the site header, period navigation and the page's own controls. */
export function CalendarToolbar({ view, selected, today, onView, onStep, onToday, children }: {
  view: CalendarView; selected: string; today: string; onView: (view: CalendarView) => void; onStep: (delta: number) => void; onToday: () => void; children?: ReactNode;
}) {
  const days = weekDays(selected, useWeekStart().day), lesson = view === "month" ? "month" : "week";
  // The period button only offers a tooltip when it would actually move the view.
  const onNow = view === "month" ? selected.slice(0, 7) === today.slice(0, 7) : days.includes(today);
  return <div className="rise-in flex flex-wrap items-center gap-x-3 gap-y-2">
    <div className="mr-auto flex flex-col"><h1 className="text-2xl font-semibold tracking-tight">{dateLabel(selected, { month: "long", year: "numeric" })}</h1></div>
    <HeaderActions>
      <div className="hidden max-w-[calc(100vw-10rem)] overflow-x-auto md:block">
        <Segmented label="Calendar view" value={view} className="h-9" hideSelectedHint onChange={onView} options={VIEWS.map(item => ({
          value: item.value, hint: item.label,
          label: <><HugeiconsIcon icon={item.icon} strokeWidth={1.5} className="size-4" aria-hidden="true" /><span className={cn("grid transition-[grid-template-columns,margin-left] duration-200 ease-out motion-reduce:transition-none", view === item.value ? "ml-1.5 grid-cols-[1fr]" : "grid-cols-[0fr]")}><span className="overflow-hidden">{item.label}</span></span></>,
        }))} />
      </div>
    </HeaderActions>
    <div className="flex items-center rounded-lg bg-card p-1">
      <Button variant="ghost" size="icon-sm" aria-label={`Previous ${lesson}`} onClick={() => onStep(-1)}><HugeiconsIcon icon={ArrowLeft01Icon} strokeWidth={1.5} /></Button>
      <Tooltip><TooltipTrigger asChild><Button variant="ghost" size="sm" aria-label="Go to today" onClick={onToday}>{view === "month" ? dateLabel(selected, { month: "short", year: "numeric" }) : `${dateLabel(days[0], { day: "numeric", month: "short" })} – ${dateLabel(days[6], { day: "numeric", month: "short" })}`}</Button></TooltipTrigger>{!onNow && <TooltipContent>Return to now</TooltipContent>}</Tooltip>
      <Button variant="ghost" size="icon-sm" aria-label={`Next ${lesson}`} onClick={() => onStep(1)}><HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} /></Button>
    </div>
    {children}
  </div>;
}

type Item = { id: string; day: string; start: number; end: number };

/**
 * The phone day list and the desktop month, week and agenda views over already-filtered events.
 * `range` is the month grid in month view and the selected week otherwise; `now` is minutes since midnight today.
 */
export function CalendarViews<T extends Item>({ view, selected, today, now, range, events, allDay, failed, hourLabel, nowLabel, onSelect, onOpenDay, renderEvent }: {
  view: CalendarView; selected: string; today: string; now: number; range: string[]; events: T[];
  allDay: (event: T) => boolean; failed: boolean; hourLabel: (hour: number) => string; nowLabel: string;
  onSelect: (day: string) => void; onOpenDay: (day: string) => void; renderEvent: (event: T, variant: FaceVariant, compact?: boolean) => ReactNode;
}) {
  const days = weekDays(selected, useWeekStart().day), height = 24 * HOUR, empty = failed ? "Calendar unavailable" : "No events this week";
  const timed = events.filter(event => !allDay(event));
  const scroller = useRef<HTMLDivElement>(null);
  const weekStart = days[0];
  // Put the now line near the top so the grid favours what is coming over what has passed (or 8 AM on other weeks); the user scrolls freely afterwards.
  useEffect(() => {
    const box = scroller.current; if (!box) return;
    const line = box.querySelector<HTMLElement>("[data-now]");
    const head = box.firstElementChild?.getBoundingClientRect().height ?? 0;
    box.scrollTop = line ? line.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - head - (box.clientHeight - head) * NOW_POSITION : 8 * HOUR;
  }, [weekStart, view]);

  return <>
    <div className="rise-in space-y-4 md:hidden" style={rise(1)}>
      <div className="grid grid-cols-7 gap-1" role="group" aria-label="Choose a day">{days.map(day => <Button key={day} variant={selected === day ? "default" : "ghost"} className="h-auto flex-col gap-2 px-1 py-3" aria-pressed={selected === day} onClick={() => onSelect(day)}><span className="text-xs">{dateLabel(day, { weekday: "narrow" })}</span>{Number(day.slice(-2))}</Button>)}</div>
      <h2 className="font-medium">{dateLabel(selected, { weekday: "long", day: "numeric", month: "long" })}</h2>
      {events.some(event => event.day === selected) ? <div className="-mx-3">{events.filter(event => event.day === selected).map(event => renderEvent(event, "row"))}</div>
        : <div className="rounded-xl bg-card p-8 text-center text-sm text-muted-foreground">{failed ? "Calendar unavailable" : "No events"}</div>}
    </div>
    {view === "agenda" && <div className="hidden md:block">
      {events.some(event => days.includes(event.day)) ? <div className={`rise-in ${FRAME} divide-y divide-border/40 overflow-y-auto rounded-xl border border-border/60`} style={rise(1)}>{days.map((day, dayIndex) => {
        const dayEvents = events.filter(event => event.day === day);
        return <section key={day} aria-label={dateLabel(day, { weekday: "long", day: "numeric", month: "long" })} className={`rise-in grid grid-cols-[7rem_minmax(0,1fr)] gap-4 px-4 py-3 ${day === selected ? "bg-muted/30" : ""}`} style={rise(1.5 + dayIndex * 0.5)}>
          <div className="flex items-center gap-2 self-start py-2">
            <span className={`flex size-9 items-center justify-center rounded-full text-lg font-semibold tabular-nums ${day === today ? "bg-primary text-primary-foreground" : ""}`}>{Number(day.slice(-2))}</span>
            <span className="flex flex-col text-xs leading-tight"><span className={`font-medium uppercase tracking-wide ${day === today ? "text-primary" : "text-muted-foreground"}`}>{dateLabel(day, { weekday: "short" })}</span><span className="text-muted-foreground">{dateLabel(day, { month: "short" })}</span></span>
          </div>
          {dayEvents.length ? <div className="flex flex-col">{dayEvents.map(event => renderEvent(event, "row"))}</div> : <p className="self-center py-2 text-sm text-muted-foreground">No events</p>}
        </section>;
      })}</div> : <div className="rounded-xl bg-card p-8 text-center text-sm text-muted-foreground">{empty}</div>}
    </div>}
    {view === "month" && <div className="rise-in hidden h-[calc(100svh-15rem)] min-h-[30rem] flex-col overflow-hidden rounded-xl border border-border/60 md:flex" style={rise(1)}>
      <div className="grid grid-cols-7 border-b border-border/40 bg-muted/20">{days.map(day => <span key={day} className="px-2 py-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">{dateLabel(day, { weekday: "short" })}</span>)}</div>
      <div className="grid min-h-0 flex-1 grid-cols-7 grid-rows-6">{range.map((day, index) => {
        const dayEvents = events.filter(event => event.day === day), inMonth = day.slice(0, 7) === selected.slice(0, 7);
        return <div key={day} className={`rise-children flex min-h-0 min-w-0 flex-col gap-0.5 overflow-hidden border-t border-border/40 p-1.5 ${index % 7 ? "border-l" : ""} ${inMonth ? "" : "bg-muted/20 text-muted-foreground"}`} style={rise(1.5 + (Math.floor(index / 7) + index % 7) * 0.35)}>
          <button type="button" aria-label={`Show agenda for ${day}`} onClick={() => onOpenDay(day)} className={`mb-0.5 flex size-6 items-center justify-center self-start rounded-full text-xs font-medium tabular-nums outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring ${day === today ? "bg-primary text-primary-foreground hover:bg-primary" : ""}`}>{day.slice(-2).replace(/^0/, "")}</button>
          {dayEvents.slice(0, 3).map(event => renderEvent(event, "chip"))}
          {dayEvents.length > 3 && <button type="button" className="self-start rounded px-1.5 text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring" onClick={() => onOpenDay(day)}>+{dayEvents.length - 3} more</button>}
        </div>;
      })}</div>
    </div>}
    {view === "week" && <div ref={scroller} style={rise(1)} className={`rise-in hidden ${FRAME} overflow-y-auto rounded-xl border border-border/60 bg-card/30 md:block`}>
      <div className="sticky top-0 z-20 grid grid-cols-[4.5rem_repeat(7,minmax(0,1fr))] bg-background">
        <div className="bg-muted/20" />{days.map(day => <button key={day} type="button" aria-label={`Show agenda for ${day}`} onClick={() => onOpenDay(day)} className={`flex items-center justify-center gap-2 border-l border-border/40 px-2 py-3 outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring ${day === today ? "bg-primary/5" : "bg-muted/20"}`}><span className={`text-xs font-medium uppercase tracking-wide ${day === today ? "text-primary" : "text-muted-foreground"}`}>{dateLabel(day, { weekday: "short" })}</span><span className={`flex size-8 items-center justify-center rounded-full text-base font-semibold tabular-nums ${day === today ? "bg-primary text-primary-foreground" : ""}`}>{Number(day.slice(-2))}</span></button>)}
        <span className="border-t border-border/40 bg-muted/20 px-2 py-2 text-[11px] leading-4 whitespace-nowrap text-muted-foreground">All day</span>{days.map(day => <div key={day} className={`min-h-12 space-y-1 border-l border-t border-border/40 p-1.5 ${day === today ? "bg-primary/5" : "bg-muted/20"}`}>{events.filter(event => allDay(event) && event.day === day).map(event => renderEvent(event, "tile", true))}</div>)}
      </div>
      <div className="grid grid-cols-[4.5rem_repeat(7,minmax(0,1fr))]">
        <div className="relative border-t border-border/50" style={{ height }}>{Array.from({ length: 24 }, (_, index) => <span key={index} className="absolute left-2 text-[11px] tabular-nums text-muted-foreground" style={{ top: index * HOUR + 4 }}>{hourLabel(index)}</span>)}</div>
        {days.map((day, dayIndex) => <div key={day} className={`relative border-l border-border/30 ${day === today ? "bg-primary/5" : ""}`} style={{ height }}>
          {Array.from({ length: 24 }, (_, index) => <div key={index} className="absolute inset-x-0 border-t border-border/40" style={{ top: index * HOUR }} />)}
          {layoutEvents(timed.filter(event => event.day === day)).map(({ event, lane, lanes }) => <div key={event.id} className="rise-in absolute z-10 px-1" style={{ ...rise(2 + dayIndex * 0.5), top: event.start / 60 * HOUR + 2, height: Math.max(28, (event.end - event.start) / 60 * HOUR - 4), left: `${lane / lanes * 100}%`, width: `${100 / lanes}%` }}>{renderEvent(event, "tile", event.end - event.start < 75 || lanes > 1)}</div>)}
          {day === today && <div data-now aria-label={nowLabel} className="pointer-events-none absolute inset-x-0 border-t border-destructive before:absolute before:-left-0.5 before:-top-1 before:size-1.5 before:rounded-full before:bg-destructive" style={{ top: now / 60 * HOUR }} />}
        </div>)}
      </div>
      {!events.some(event => days.includes(event.day)) && <p className="pt-4 text-center text-sm text-muted-foreground">{empty}</p>}
    </div>}
  </>;
}

/** The view options shared by every calendar: which kinds show, and the 24-hour clock. */
export function viewSections({ hidden, setHidden, options, setHour24 }: ReturnType<typeof useCalendar>, shown: readonly { kind: CalendarEvent["kind"]; label: string }[]) {
  return [{ id: "show", active: hidden.size > 0, onReset: () => setHidden(new Set()),
    content: <ToggleBadgeGroup legend="Show">{shown.map(item => <ToggleBadge key={item.kind} pressed={!hidden.has(item.kind)} onPressedChange={on => setHidden(current => { const next = new Set(current); if (on) next.delete(item.kind); else next.add(item.kind); return next; })}>{item.label}</ToggleBadge>)}</ToggleBadgeGroup> },
  { id: "time", active: options.hour24, onReset: () => setHour24(false), content: <ToggleBadgeGroup legend="Time"><ToggleBadge pressed={options.hour24} onPressedChange={setHour24}>24-hour</ToggleBadge></ToggleBadgeGroup> }];
}

/** Placeholder shaped like the view it stands in for (day row included), at the same viewport-bound height. */
export function CalendarSkeleton({ view }: { view: string }) {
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
