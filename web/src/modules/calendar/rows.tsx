import { useEffect, useMemo, useState } from "react";
import { IconChevronDown } from "@/components/shared/icons";

import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Skeleton } from "@/components/ui/skeleton";
import type { AcademyEntry } from "@/modules/academies";
import { academyNow } from "@/modules/schedules";
import { useStartSession } from "@/modules/sessions";
import { EventButton } from "./event";
import { dateLabel, layoutEvents, minutes, shiftDay, type CalendarEvent } from "./events";
import { clockLabel } from "./time";
import { useCalendarEvents } from "./use-events";

/** Height of one lane of overlapping classes: the featured day is the page's centrepiece, week rows are compact. */
const FEATURED_LANE = 92;
const LANE = 56;
// Positions and sizes glide when the axis or row height changes on expanding.
const GLIDE = "transition-[left,width,top,height] duration-300 ease-out motion-reduce:transition-none";

function dayName(day: string, today: string) {
  if (day === today) return "Today";
  if (day === shiftDay(today, 1)) return "Tomorrow";
  return dateLabel(day, { weekday: "long" });
}

/**
 * Today's classes (or the next day that has any) on a horizontal time axis from an hour before the first
 * class to an hour after the last; the rest of the coming week unfolds below on the same axis. Each class
 * opens the calendar's event popover, which starts today's planned classes and links recorded sessions.
 */
export function DayRows({ academy }: { academy: AcademyEntry }) {
  const [wall, setWall] = useState(academyNow);
  useEffect(() => { const timer = setInterval(() => setWall(academyNow()), 60_000); return () => clearInterval(timer); }, []);
  const today = wall.slice(0, 10), now = minutes(wall.slice(11));
  const days = useMemo(() => Array.from({ length: 7 }, (_, index) => shiftDay(today, index)), [today]);
  const { events, failures, loading, year } = useCalendarEvents(academy.id, days, today);
  const { start, pendingId } = useStartSession(academy.id);
  const [expanded, setExpanded] = useState(false);

  const sessions = events.filter((event) => event.kind === "session");
  const first = days.find((day) => sessions.some((event) => event.day === day)) ?? today;
  // Empty days before the featured one are skipped; the rest of the week follows it.
  const rest = days.filter((day) => day > first);
  const shown = expanded ? [first, ...rest] : [first];
  const visible = sessions.filter((event) => shown.includes(event.day));
  // One axis for every shown row, so hours line up down the week.
  const from = visible.length ? Math.max(0, Math.floor(Math.min(...visible.map((event) => event.start)) / 60) - 1) : 8;
  const to = visible.length ? Math.min(24, Math.ceil(Math.max(...visible.map((event) => event.end)) / 60) + 1) : 18;
  const span = (to - from) * 60;
  const hours = Array.from({ length: to - from + 1 }, (_, index) => from + index);
  const left = (value: number) => `${((value - from * 60) / span) * 100}%`;

  const renderEvent = (event: CalendarEvent, featured: boolean) => (
    <EventButton event={event} today={today} now={now} format="12h" academyId={academy.id} role={academy.role} compact={!featured} pending={pendingId !== null} onStart={(id) => void start(id)} />
  );

  if (loading) return <Skeleton role="status" aria-label="Loading classes" className="h-36 rounded-xl" />;
  if (!year) return null;

  return (
    <Collapsible open={expanded} onOpenChange={setExpanded} asChild>
      <section aria-label="Upcoming classes" className="flex flex-col gap-1">
        {failures.length > 0 && (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive/30 p-3 text-sm">
            Couldn’t refresh classes; some may be missing.
            <Button size="sm" variant="outline" onClick={() => failures.forEach((query) => void query.refetch())}>Retry</Button>
          </div>
        )}
        <div className="overflow-x-auto rounded-xl border border-border/60 bg-card/30">
          <div className="min-w-[40rem]">
            <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] border-b border-border/40">
              <span />
              <div className="relative h-7" aria-hidden="true">
                {hours.map((hour) => (
                  <span key={hour} className={`absolute top-1.5 ${GLIDE} -translate-x-1/2 text-[11px] whitespace-nowrap text-muted-foreground tabular-nums first:translate-x-0 last:-translate-x-full`} style={{ left: left(hour * 60) }}>
                    {clockLabel(hour * 60, "12h")}
                  </span>
                ))}
              </div>
            </div>
            <DayRow day={first} label={dayName(first, today)} events={visible.filter((event) => event.day === first)} featured={!expanded}
              hours={hours} left={left} span={span} today={today} now={now} render={renderEvent} />
            <CollapsibleContent className="overflow-hidden data-[state=closed]:animate-collapsible-up data-[state=open]:animate-collapsible-down">
              {rest.map((day) => <DayRow key={day} day={day} label={dayName(day, today)} events={sessions.filter((event) => event.day === day)}
                hours={hours} left={left} span={span} today={today} now={now} render={renderEvent} />)}
            </CollapsibleContent>
          </div>
        </div>
        {rest.length > 0 && (
          <CollapsibleTrigger asChild>
            <Button variant="ghost" size="sm" className="self-start text-muted-foreground">
              <IconChevronDown className={`transition-transform duration-300 ${expanded ? "rotate-180" : ""}`} aria-hidden="true" />
              {expanded ? "Hide the rest of the week" : "Show the rest of the week"}
            </Button>
          </CollapsibleTrigger>
        )}
      </section>
    </Collapsible>
  );
}

type RowProps = {
  day: string; label: string; events: CalendarEvent[]; hours: number[]; span: number; today: string; now: number;
  featured?: boolean; left: (value: number) => string; render: (event: CalendarEvent, featured: boolean) => React.ReactNode;
};

function DayRow({ day, label, events, hours, span, today, now, featured = false, left, render }: RowProps) {
  const lane = featured ? FEATURED_LANE : LANE;
  const placed = layoutEvents(events);
  const lanes = Math.max(1, ...placed.map((item) => item.lanes));
  const showNow = day === today && now >= hours[0] * 60 && now <= hours[hours.length - 1] * 60;
  return (
    <div role="group" aria-label={`${label}, ${dateLabel(day, { day: "numeric", month: "long" })}`} className="grid grid-cols-[7.5rem_minmax(0,1fr)] border-b border-border/40 last:border-b-0">
      <div className={`flex flex-col justify-center px-3 py-2 ${day === today ? "text-primary" : ""}`}>
        <span className={`font-semibold transition-[font-size] duration-300 ${featured ? "text-lg" : "text-sm"}`}>{label}</span>
        <span className="text-xs text-muted-foreground">{dateLabel(day, { day: "numeric", month: "short" })}</span>
      </div>
      <div className={`relative ${GLIDE}`} style={{ height: lanes * lane + (featured ? 16 : 8) }}>
        {hours.map((hour) => <div key={hour} aria-hidden="true" className={`absolute inset-y-0 border-l border-border/30 ${GLIDE}`} style={{ left: left(hour * 60) }} />)}
        {events.length === 0 && <span className="absolute inset-0 grid place-items-center text-xs text-muted-foreground">No classes</span>}
        {placed.map(({ event, lane: index }) => (
          // A solid backing keeps hour lines from showing through the translucent event tones.
          <div key={event.id} className={`absolute z-10 rounded-md bg-background [&>button]:h-full ${GLIDE}`} style={{
            left: left(event.start), width: `max(4.5rem, ${((Math.max(event.end, event.start + 30) - event.start) / span) * 100}%)`,
            top: (featured ? 8 : 4) + index * lane, height: lane - (featured ? 8 : 4),
          }}>
            {render(event, featured)}
          </div>
        ))}
        {showNow && (
          <div aria-label={`Current time ${clockLabel(now, "12h")}`} className={`pointer-events-none absolute inset-y-0 z-20 ${GLIDE} border-l border-destructive before:absolute before:-top-0.5 before:-left-[3.5px] before:size-1.5 before:rounded-full before:bg-destructive`} style={{ left: left(now) }} />
        )}
      </div>
    </div>
  );
}
