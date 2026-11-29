import { useState } from "react";
import { IconChevronDown } from "@/components/shared/icons";

import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { audienceLabel, laneLayout, occurrencesOn, type AudienceLookup, type Occurrence } from "../derive";
import type { Schedule, ScheduleSession, ScheduleSlot } from "../queries";
import { academyNow, formatTime, formatTimeRange } from "../time";

/** Lane heights: the featured day is the page's centrepiece; its neighbours and the week are compact. */
const FEATURED_LANE = 92;
const LANE = 52;
/** Days after the featured day's neighbour that "Show the rest of the week" reveals. */
const WEEK_AFTER = 4;
// Positions and sizes glide when the axis or a row's height changes.
const GLIDE = "transition-[left,width,top,height] duration-300 ease-out motion-reduce:transition-none";

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const hourLabel = (hour: number) => formatTime(`${hour % 24}:00`).replace(":00 ", " ");

function shiftDay(day: string, amount: number) {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}
const dateLabel = (day: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));

function dayName(day: string, today: string) {
  if (day === today) return "Today";
  if (day === shiftDay(today, 1)) return "Tomorrow";
  if (day === shiftDay(today, -1)) return "Yesterday";
  return dateLabel(day, { weekday: "long" });
}

type Props = { schedules: Schedule[]; slots: ScheduleSlot[]; dates: ScheduleSession[]; lookup: AudienceLookup; now: Date };

/**
 * Planned classes on a horizontal time axis from an hour before the first class to an hour after the last.
 * Shows the featured day (today, or the next day within a week that has classes) between the day before
 * and the day after; the rest of the week unfolds below on the same axis.
 */
export function DayRows({ schedules, slots, dates, lookup, now }: Props) {
  const wall = academyNow(now);
  const today = wall.slice(0, 10);
  const [expanded, setExpanded] = useState(false);
  const featured = Array.from({ length: 7 }, (_, index) => shiftDay(today, index))
    .find((day) => occurrencesOn(day, schedules, slots, dates).length > 0) ?? today;

  const around = [shiftDay(featured, -1), featured, shiftDay(featured, 1)];
  const rest = Array.from({ length: WEEK_AFTER }, (_, index) => shiftDay(featured, index + 2));
  const byDay = new Map([...around, ...rest].map((day) => [day, occurrencesOn(day, schedules, slots, dates)]));
  // One axis for every shown row, so hours line up.
  const shown = [...around, ...(expanded ? rest : [])].flatMap((day) => byDay.get(day)!);
  const from = shown.length ? Math.max(0, Math.floor(Math.min(...shown.map((item) => minutesOf(item.startsAt))) / 60) - 1) : 8;
  const to = shown.length ? Math.min(24, Math.ceil(Math.max(...shown.map((item) => minutesOf(item.endsAt))) / 60) + 1) : 18;
  const hours = Array.from({ length: to - from + 1 }, (_, index) => from + index);
  const left = (minutes: number) => `${((minutes - from * 60) / ((to - from) * 60)) * 100}%`;
  const nowMinutes = minutesOf(wall.slice(11));

  const row = (day: string, size: "featured" | "compact") => (
    <DayRow key={day} day={day} label={dayName(day, today)} items={byDay.get(day)!} size={size} hours={hours} left={left}
      today={today} nowMinutes={nowMinutes} lookup={lookup} />
  );

  return (
    <Collapsible open={expanded} onOpenChange={setExpanded} asChild>
      <section aria-label="Classes this week" className="flex flex-col gap-1">
        <div className="overflow-x-auto rounded-xl border border-border/60 bg-card/30">
          <div className="min-w-[40rem]">
            <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] border-b border-border/40">
              <span />
              <div className="relative h-7" aria-hidden="true">
                {hours.map((hour) => (
                  <span key={hour} className={`absolute top-1.5 -translate-x-1/2 text-[11px] whitespace-nowrap text-muted-foreground tabular-nums first:translate-x-0 last:-translate-x-full ${GLIDE}`} style={{ left: left(hour * 60) }}>
                    {hourLabel(hour)}
                  </span>
                ))}
              </div>
            </div>
            {row(around[0], "compact")}
            {row(around[1], expanded ? "compact" : "featured")}
            {row(around[2], "compact")}
            <CollapsibleContent className="overflow-hidden data-[state=closed]:animate-collapsible-up data-[state=open]:animate-collapsible-down">
              {rest.map((day) => row(day, "compact"))}
            </CollapsibleContent>
          </div>
        </div>
        <CollapsibleTrigger asChild>
          <Button variant="ghost" size="sm" className="self-start text-muted-foreground">
            <IconChevronDown className={`transition-transform duration-300 ${expanded ? "rotate-180" : ""}`} aria-hidden="true" />
            {expanded ? "Hide the rest of the week" : "Show the rest of the week"}
          </Button>
        </CollapsibleTrigger>
      </section>
    </Collapsible>
  );
}

type RowProps = {
  day: string; label: string; items: Occurrence[]; size: "featured" | "compact"; hours: number[];
  left: (minutes: number) => string; today: string; nowMinutes: number; lookup: AudienceLookup;
};

function DayRow({ day, label, items, size, hours, left, today, nowMinutes, lookup }: RowProps) {
  const featured = size === "featured";
  const lane = featured ? FEATURED_LANE : LANE;
  const gap = featured ? 8 : 4;
  const { placed, lanes } = laneLayout(items);
  const span = (hours[hours.length - 1] - hours[0]) * 60;
  const showNow = day === today && nowMinutes >= hours[0] * 60 && nowMinutes <= hours[hours.length - 1] * 60;
  return (
    <div role="group" aria-label={`${label}, ${dateLabel(day, { day: "numeric", month: "long" })}`}
      className={`grid grid-cols-[7.5rem_minmax(0,1fr)] border-b border-border/40 last:border-b-0 ${featured ? "bg-primary/[0.03]" : ""}`}>
      <div className={`flex flex-col justify-center px-3 py-2 ${day === today ? "text-primary" : ""}`}>
        <span className={`font-semibold transition-[font-size] duration-300 ${featured ? "text-lg" : "text-sm"}`}>{label}</span>
        <span className="text-xs text-muted-foreground">{dateLabel(day, { day: "numeric", month: "short" })}</span>
      </div>
      <div className={`relative ${GLIDE}`} style={{ height: lanes * lane + gap * 2 }}>
        {hours.map((hour) => <div key={hour} aria-hidden="true" className={`absolute inset-y-0 border-l border-border/30 ${GLIDE}`} style={{ left: left(hour * 60) }} />)}
        {items.length === 0 && <span className="absolute inset-0 grid place-items-center text-xs text-muted-foreground">No classes</span>}
        {placed.map(({ item, lane: index }) => {
          const start = minutesOf(item.startsAt), end = minutesOf(item.endsAt);
          const past = day < today || (day === today && end <= nowMinutes);
          const time = formatTimeRange(item.startsAt, item.endsAt);
          const audience = audienceLabel(item.schedule, lookup);
          return (
            <div key={`${item.schedule.id}-${item.startsAt}`} title={`${item.schedule.title} · ${time} · ${audience}`}
              className={`absolute z-10 overflow-hidden rounded-md bg-background ${GLIDE}`}
              style={{ left: left(start), width: `max(4.5rem, ${((Math.max(end, start + 30) - start) / span) * 100}%)`, top: gap + index * lane, height: lane - gap }}>
              <div className={`flex h-full flex-col justify-center gap-0.5 border-l-[3px] px-2 text-xs leading-snug ${item.schedule.mandatory ? "border-primary bg-primary/15" : "border-muted-foreground/50 bg-muted"} ${past ? "opacity-55" : ""}`}>
                <span dir="auto" className={`truncate font-semibold ${featured ? "text-sm" : ""}`}>{item.schedule.title}</span>
                <span className="truncate text-muted-foreground tabular-nums">{time}</span>
                {featured && <span className="truncate text-muted-foreground">{[audience, item.schedule.location].filter(Boolean).join(" · ")}</span>}
              </div>
            </div>
          );
        })}
        {showNow && (
          <div aria-label={`Current time ${formatTime(`${Math.floor(nowMinutes / 60)}:${nowMinutes % 60}`)}`}
            className={`pointer-events-none absolute inset-y-0 z-20 border-l border-destructive before:absolute before:-top-0.5 before:-left-[3.5px] before:size-1.5 before:rounded-full before:bg-destructive ${GLIDE}`}
            style={{ left: left(nowMinutes) }} />
        )}
      </div>
    </div>
  );
}
