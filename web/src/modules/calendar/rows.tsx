import { useEffect, useMemo, useState } from "react";
import { IconChevronDown } from "@/components/shared/icons";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { AcademyEntry } from "@/modules/academies";
import { academyNow } from "@/modules/schedules";
import { useStartSession } from "@/modules/sessions";
import { EventButton } from "./event";
import { dateLabel, layoutEvents, minutes, shiftDay, type CalendarEvent } from "./events";
import { clockLabel } from "./time";
import { useCalendarEvents } from "./use-events";

/** Height of one lane of overlapping classes in a day row. */
const LANE = 56;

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
  const shown = expanded ? days : [first];
  const visible = sessions.filter((event) => shown.includes(event.day));
  // One axis for every shown row, so hours line up down the week.
  const from = visible.length ? Math.max(0, Math.floor(Math.min(...visible.map((event) => event.start)) / 60) - 1) : 8;
  const to = visible.length ? Math.min(24, Math.ceil(Math.max(...visible.map((event) => event.end)) / 60) + 1) : 18;
  const span = (to - from) * 60;
  const hours = Array.from({ length: to - from + 1 }, (_, index) => from + index);
  const left = (value: number) => `${((value - from * 60) / span) * 100}%`;

  if (loading) return <Skeleton role="status" aria-label="Loading classes" className="h-24 rounded-xl" />;
  if (!year) return null;

  return (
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
                <span key={hour} className="absolute top-1.5 -translate-x-1/2 text-[11px] whitespace-nowrap text-muted-foreground tabular-nums first:translate-x-0 last:-translate-x-full" style={{ left: left(hour * 60) }}>
                  {clockLabel(hour * 60, "12h")}
                </span>
              ))}
            </div>
          </div>
          {shown.map((day) => <DayRow key={day} day={day} label={dayName(day, today)} events={visible.filter((event) => event.day === day)}
            hours={hours} left={left} span={span} today={today} now={now} render={(event) => (
              <EventButton event={event} today={today} now={now} format="12h" academyId={academy.id} role={academy.role} compact pending={pendingId !== null} onStart={(id) => void start(id)} />
            )} />)}
        </div>
      </div>
      <Button variant="ghost" size="sm" className="self-start text-muted-foreground" aria-expanded={expanded} onClick={() => setExpanded((open) => !open)}>
        <IconChevronDown className={`transition-transform ${expanded ? "rotate-180" : ""}`} aria-hidden="true" />
        {expanded ? "Hide the rest of the week" : "Show the rest of the week"}
      </Button>
    </section>
  );
}

type RowProps = {
  day: string; label: string; events: CalendarEvent[]; hours: number[]; span: number; today: string; now: number;
  left: (value: number) => string; render: (event: CalendarEvent) => React.ReactNode;
};

function DayRow({ day, label, events, hours, span, today, now, left, render }: RowProps) {
  const placed = layoutEvents(events);
  const lanes = Math.max(1, ...placed.map((item) => item.lanes));
  const showNow = day === today && now >= hours[0] * 60 && now <= hours[hours.length - 1] * 60;
  return (
    <div role="group" aria-label={`${label}, ${dateLabel(day, { day: "numeric", month: "long" })}`} className="grid grid-cols-[7.5rem_minmax(0,1fr)] border-b border-border/40 last:border-b-0">
      <div className={`flex flex-col justify-center px-3 py-2 ${day === today ? "text-primary" : ""}`}>
        <span className="text-sm font-medium">{label}</span>
        <span className="text-xs text-muted-foreground">{dateLabel(day, { day: "numeric", month: "short" })}</span>
      </div>
      <div className="relative" style={{ height: lanes * LANE + 8 }}>
        {hours.map((hour) => <div key={hour} aria-hidden="true" className="absolute inset-y-0 border-l border-border/30" style={{ left: left(hour * 60) }} />)}
        {events.length === 0 && <span className="absolute inset-0 grid place-items-center text-xs text-muted-foreground">No classes</span>}
        {placed.map(({ event, lane }) => (
          <div key={event.id} className="absolute px-0.5" style={{
            left: left(event.start), width: `max(4.5rem, ${((Math.max(event.end, event.start + 30) - event.start) / span) * 100}%)`,
            top: 4 + lane * LANE, height: LANE - 4,
          }}>
            {render(event)}
          </div>
        ))}
        {showNow && (
          <div aria-label={`Current time ${clockLabel(now, "12h")}`} className="pointer-events-none absolute inset-y-0 z-20 border-l border-destructive before:absolute before:-top-0.5 before:-left-[3.5px] before:size-1.5 before:rounded-full before:bg-destructive" style={{ left: left(now) }} />
        )}
      </div>
    </div>
  );
}
