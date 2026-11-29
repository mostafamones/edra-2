import { useState, type CSSProperties } from "react";
import { IconArchive, IconChevronDown, IconEdit } from "@/components/shared/icons";

import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Popover, PopoverContent, PopoverHeader, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { audienceLabel, laneLayout, occurrencesOn, type AudienceLookup, type Occurrence } from "../derive";
import type { Schedule, ScheduleSession, ScheduleSlot } from "../queries";
import { academyNow, formatTime, formatTimeRange } from "../time";

/** Lane height shared by every row. */
const LANE = 60;
const GAP = 6;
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

function relativeDay(day: string, today: string) {
  if (day === today) return "Today";
  if (day === shiftDay(today, 1)) return "Tomorrow";
  if (day === shiftDay(today, -1)) return "Yesterday";
  return undefined;
}

/** Each action is set only when the viewer may take it. */
export type ScheduleActions = { onEdit?: () => void; onArchive?: () => void };

type Props = {
  schedules: Schedule[]; slots: ScheduleSlot[]; dates: ScheduleSession[]; lookup: AudienceLookup; now: Date;
  actionsFor: (schedule: Schedule) => ScheduleActions;
};

/**
 * Planned classes on a horizontal time axis from an hour before the first class to an hour after the last.
 * Shows the featured day (today, or the next day within a week that has classes) between the day before
 * and the day after; the rest of the week unfolds below on the same axis.
 */
export function DayRows({ schedules, slots, dates, lookup, now, actionsFor }: Props) {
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
  // Every row is as tall as the busiest one, so all rows share one height.
  const lanes = Math.max(1, ...[...around, ...rest].map((day) => laneLayout(byDay.get(day)!).lanes));

  const row = (day: string) => (
    <DayRow key={day} day={day} label={dateLabel(day, { weekday: "long" })} items={byDay.get(day)!} featured={day === featured}
      lanes={lanes} hours={hours} left={left} today={today} lookup={lookup} actionsFor={actionsFor} />
  );

  return (
    <Collapsible open={expanded} onOpenChange={setExpanded} asChild>
      <section aria-label="Classes this week" className="relative">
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
            {around.map(row)}
            <CollapsibleContent className="overflow-hidden data-[state=closed]:animate-collapsible-up data-[state=open]:animate-collapsible-down">
              {rest.map(row)}
            </CollapsibleContent>
          </div>
        </div>
        <Tooltip>
          <TooltipTrigger asChild>
            <CollapsibleTrigger asChild>
              <Button variant="outline" size="icon-sm" aria-label={expanded ? "Hide the rest of the week" : "Show the rest of the week"}
                className="absolute right-2 bottom-2 z-20 rounded-full bg-background/90 text-muted-foreground shadow-sm backdrop-blur">
                <IconChevronDown className={`transition-transform duration-300 ${expanded ? "rotate-180" : ""}`} aria-hidden="true" />
              </Button>
            </CollapsibleTrigger>
          </TooltipTrigger>
          <TooltipContent>{expanded ? "Hide the rest of the week" : "Show the rest of the week"}</TooltipContent>
        </Tooltip>
      </section>
    </Collapsible>
  );
}

type RowProps = {
  day: string; label: string; items: Occurrence[]; featured: boolean; lanes: number; hours: number[];
  left: (minutes: number) => string; today: string; lookup: AudienceLookup; actionsFor: Props["actionsFor"];
};

function DayRow({ day, label, items, featured, lanes, hours, left, today, lookup, actionsFor }: RowProps) {
  const { placed } = laneLayout(items);
  const span = (hours[hours.length - 1] - hours[0]) * 60;
  return (
    <div role="group" aria-label={`${label}, ${dateLabel(day, { day: "numeric", month: "long" })}`}
      className={`grid grid-cols-[7.5rem_minmax(0,1fr)] border-b border-border/40 last:border-b-0 ${featured ? "bg-primary/[0.03]" : ""}`}>
      <div className={`flex flex-col justify-center px-3 py-2 ${day === today ? "text-primary" : ""}`}>
        <span className="text-sm font-semibold">{label}</span>
        {relativeDay(day, today) && <span className="text-xs text-muted-foreground">{relativeDay(day, today)}</span>}
      </div>
      <div className={`relative ${GLIDE}`} style={{ height: lanes * LANE + GAP }}>
        {hours.map((hour) => <div key={hour} aria-hidden="true" className={`absolute inset-y-0 border-l border-border/30 ${GLIDE}`} style={{ left: left(hour * 60) }} />)}
        {items.length === 0 && <span className="absolute inset-0 grid place-items-center text-xs text-muted-foreground">No classes</span>}
        {placed.map(({ item, lane: index }) => {
          const start = minutesOf(item.startsAt), end = minutesOf(item.endsAt);
          return (
            <ScheduleBlock key={`${item.schedule.id}-${item.startsAt}`} item={item} day={label} lookup={lookup} actions={actionsFor(item.schedule)}
              style={{ left: left(start), width: `max(4.5rem, ${((Math.max(end, start + 30) - start) / span) * 100}%)`, top: GAP + index * LANE, height: LANE - GAP }} />
          );
        })}
      </div>
    </div>
  );
}

type BlockProps = { item: Occurrence; day: string; lookup: AudienceLookup; actions: ScheduleActions; style: CSSProperties };

/** A class on the axis; opens a read-only summary with the actions the viewer may take. */
function ScheduleBlock({ item, day, lookup, actions, style }: BlockProps) {
  const [open, setOpen] = useState(false);
  const { schedule } = item;
  const time = formatTimeRange(item.startsAt, item.endsAt);
  const run = (action: () => void) => () => { setOpen(false); action(); };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={`${schedule.title}, ${day} ${time}`}
          className={`absolute z-10 overflow-hidden rounded-md bg-background text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50 ${GLIDE}`} style={style}>
          <span className={`flex h-full flex-col justify-center gap-0.5 border-l-[3px] px-2 text-xs leading-snug transition-colors ${schedule.mandatory ? "border-primary bg-primary/15 hover:bg-primary/25" : "border-muted-foreground/50 bg-muted hover:bg-muted/70"}`}>
            <span dir="auto" className="truncate text-sm font-semibold">{schedule.title}</span>
            <span className="truncate text-muted-foreground tabular-nums">{time}</span>
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72">
        <PopoverHeader>
          <PopoverTitle dir="auto">{schedule.title}</PopoverTitle>
        </PopoverHeader>
        <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
          <dt className="text-muted-foreground">Time</dt><dd className="tabular-nums">{day}, {time}</dd>
          <dt className="text-muted-foreground">Audience</dt><dd dir="auto">{audienceLabel(schedule, lookup)}</dd>
          {schedule.location && <><dt className="text-muted-foreground">Location</dt><dd dir="auto">{schedule.location}</dd></>}
          <dt className="text-muted-foreground">Attendance</dt><dd>{schedule.mandatory ? "Mandatory" : "Optional"}</dd>
        </dl>
        {(actions.onEdit || actions.onArchive) && (
          <div className="mt-4 flex gap-2">
            {actions.onEdit && <Button size="sm" variant="outline" onClick={run(actions.onEdit)}><IconEdit />Edit</Button>}
            {actions.onArchive && <Button size="sm" variant="ghost" className="text-destructive" onClick={run(actions.onArchive)}><IconArchive />Archive</Button>}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
