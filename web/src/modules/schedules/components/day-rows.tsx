import { useRef, useState, type CSSProperties } from "react";
import { IconArchive, IconChevronDown, IconEdit, IconMapPin, IconSchool, IconUsersGroup } from "@/components/shared/icons";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { audienceDetails, clockTime, dragRange, laneLayout, occurrencesOn, type AudienceLookup, type Occurrence } from "../derive";
import type { Schedule, ScheduleSession, ScheduleSlot } from "../queries";
import type { ScheduleDraft } from "../validation";
import { academyNow, formatTime, formatTimeRange } from "../time";

/** Height of one lane; a row has as many lanes as its overlapping classes need. */
const LANE = 60;
const GAP = 4;
/** Days after the featured day's neighbour that "Show the rest of the week" reveals. */
const WEEK_AFTER = 4;
// Positions and sizes glide when the axis or a row's height changes.
const GLIDE = "transition-[left,width,top,height,opacity] duration-300 ease-out motion-reduce:transition-none";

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
  /** Schedules the filters leave out; they stay in place, faded. */
  dimmed?: (schedule: Schedule) => boolean;
  /** Dragging across a row sketches a class; naming it and pressing Enter hands it here. Omit to disable. */
  onCreate?: (draft: ScheduleDraft) => void;
  /** A handed-over sketch that stays drawn while it is being created. */
  pending?: ScheduleDraft | null;
};

/** A class being sketched: drag positions in minutes, then its name once the drag ends. */
type Sketch = { day: string; anchor: number; current: number; naming: boolean; title: string };

/**
 * Planned classes on a horizontal time axis from an hour before the first class to an hour after the last.
 * Shows the featured day (today, or the next day within a week that has classes) between the day before
 * and the day after; the rest of the week unfolds below on the same axis.
 */
export function DayRows({ schedules, slots, dates, lookup, now, actionsFor, dimmed, onCreate, pending }: Props) {
  const wall = academyNow(now);
  const today = wall.slice(0, 10);
  const [expanded, setExpanded] = useState(false);
  const [sketch, setSketch] = useState<Sketch | null>(null);
  const featured = Array.from({ length: 7 }, (_, index) => shiftDay(today, index))
    .find((day) => occurrencesOn(day, schedules, slots, dates).length > 0) ?? today;

  const around = [shiftDay(featured, -1), featured, shiftDay(featured, 1)];
  const rest = Array.from({ length: WEEK_AFTER }, (_, index) => shiftDay(featured, index + 2));
  const byDay = new Map([...around, ...rest].map((day) => [day, occurrencesOn(day, schedules, slots, dates)]));
  // One axis for every shown row, so hours line up.
  const shown = [...around, ...(expanded ? rest : [])].flatMap((day) => byDay.get(day)!);
  // Whole hours from the first start's hour to the last end's hour, with half an hour of margin either side.
  const first = shown.length ? Math.floor(Math.min(...shown.map((item) => minutesOf(item.startsAt))) / 60) : 8;
  const last = shown.length ? Math.ceil(Math.max(...shown.map((item) => minutesOf(item.endsAt))) / 60) : 18;
  const hours = Array.from({ length: last - first + 1 }, (_, index) => first + index);
  const from = first * 60 - 30, span = (last - first) * 60 + 60;
  const left = (minutes: number) => `${((minutes - from) / span) * 100}%`;
  const width = (minutes: number) => `${(minutes / span) * 100}%`;

  const row = (day: string) => (
    <DayRow key={day} day={day} label={dateLabel(day, { weekday: "long" })} items={byDay.get(day)!} featured={day === featured}
      hours={hours} left={left} width={width} at={(fraction) => from + fraction * span} today={today} lookup={lookup}
      actionsFor={actionsFor} dimmed={dimmed} sketch={sketch?.day === day ? sketch : null} pending={pending?.day === day ? pending : null} onSketch={onCreate && setSketch}
      onName={(title, range) => { setSketch(null); if (title) onCreate?.({ title, day, startsAt: clockTime(range.start), endsAt: clockTime(range.end) }); }} />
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
                  <span key={hour} className={`absolute top-1.5 -translate-x-1/2 text-[11px] whitespace-nowrap text-muted-foreground tabular-nums ${GLIDE}`} style={{ left: left(hour * 60) }}>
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
              <Button variant="secondary" size="icon-sm" aria-label={expanded ? "Hide the rest of the week" : "Show the rest of the week"}
                className="absolute right-2 bottom-2 z-20 border border-border shadow-md">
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
  day: string; label: string; items: Occurrence[]; featured: boolean; hours: number[];
  left: (minutes: number) => string; width: (minutes: number) => string; today: string; lookup: AudienceLookup; actionsFor: Props["actionsFor"]; dimmed: Props["dimmed"];
  /** Minutes since midnight at a fraction of the row's width. */
  at: (fraction: number) => number;
  sketch: Sketch | null;
  pending: ScheduleDraft | null;
  /** Unset when the viewer cannot sketch classes. */
  onSketch?: (sketch: Sketch | null) => void;
  /** The sketch's name ("" to discard it) and its snapped range. */
  onName: (title: string, range: { start: number; end: number }) => void;
};

function DayRow({ day, label, items, featured, hours, left, width, at, today, lookup, actionsFor, dimmed, sketch, pending, onSketch, onName }: RowProps) {
  // One lane is the standard height; only a day with overlapping classes grows.
  const { placed, lanes: used } = laneLayout(items);
  const lanes = Math.max(1, used);
  const track = useRef<HTMLDivElement>(null);
  const position = (clientX: number) => {
    const rect = track.current!.getBoundingClientRect();
    // Clamped to the row so a drag never runs past the first or last hour shown.
    return at(Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)));
  };
  const range = (sketch && dragRange(sketch.anchor, sketch.current))
    ?? (pending && { start: minutesOf(pending.startsAt), end: minutesOf(pending.endsAt) });
  return (
    <div role="group" aria-label={`${label}, ${dateLabel(day, { day: "numeric", month: "long" })}`}
      className={`grid grid-cols-[7.5rem_minmax(0,1fr)] border-b border-border/40 last:border-b-0 ${featured ? "bg-primary/[0.03]" : ""}`}>
      <div className={`flex flex-col justify-center px-3 py-2 ${day === today ? "text-primary" : ""}`}>
        <span className="text-sm font-semibold">{label}</span>
        {relativeDay(day, today) && <span className="text-xs text-muted-foreground">{relativeDay(day, today)}</span>}
      </div>
      <div ref={track} className={`relative select-none ${onSketch ? "cursor-cell" : ""} ${GLIDE}`} style={{ height: lanes * LANE + GAP }}
        onPointerDown={(event) => {
          // Mouse and pen only: touch keeps scrolling the calendar sideways.
          if (!onSketch || event.pointerType === "touch" || event.button !== 0 || (event.target as Element).closest("button, input")) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          const minutes = position(event.clientX);
          onSketch({ day, anchor: minutes, current: minutes, naming: false, title: "" });
        }}
        onPointerMove={(event) => {
          if (sketch && !sketch.naming && event.currentTarget.hasPointerCapture(event.pointerId)) onSketch?.({ ...sketch, current: position(event.clientX) });
        }}
        onPointerUp={(event) => {
          if (!sketch || sketch.naming) return;
          const next = { ...sketch, current: position(event.clientX) };
          onSketch?.(dragRange(next.anchor, next.current) ? { ...next, naming: true } : null);
        }}
        onPointerCancel={() => { if (sketch && !sketch.naming) onSketch?.(null); }}>
        {hours.map((hour) => <div key={hour} aria-hidden="true" className={`absolute inset-y-0 border-l border-border/30 ${GLIDE}`} style={{ left: left(hour * 60) }} />)}
        {items.length === 0 && <span className="absolute inset-0 grid place-items-center text-xs text-muted-foreground">No classes</span>}
        {placed.map(({ item, lane: index }) => {
          const start = minutesOf(item.startsAt), end = minutesOf(item.endsAt);
          return (
            <ScheduleBlock key={`${item.schedule.id}-${item.startsAt}`} item={item} day={label} lookup={lookup} actions={actionsFor(item.schedule)}
              // 2px inset on each side leaves a 4px gap between back-to-back classes.
              style={{ left: `calc(${left(start)} + 2px)`, width: `calc(max(4.5rem, ${width(Math.max(end, start + 30) - start)}) - 4px)`, top: GAP + index * LANE, height: LANE - GAP, opacity: dimmed?.(item.schedule) ? 0.3 : undefined }} />
          );
        })}
        {range && (
          <div className="absolute z-30 flex flex-col justify-center gap-0.5 rounded-md border-2 border-dashed border-muted-foreground/60 bg-background/90 px-2 text-xs"
            style={{ left: `calc(${left(range.start)} + 2px)`, width: `calc(max(${sketch?.naming || pending ? "10rem" : "0rem"}, ${width(range.end - range.start)}) - 4px)`, top: GAP, bottom: GAP }}>
            {pending && <span dir="auto" className="truncate text-sm font-semibold">{pending.title}</span>}
            {sketch?.naming && (
              <input autoFocus aria-label="Class name" placeholder="Class name" value={sketch.title} dir="auto"
                className="w-full min-w-0 bg-transparent text-sm font-semibold outline-none placeholder:text-muted-foreground"
                onChange={(event) => onSketch?.({ ...sketch, title: event.target.value })}
                onKeyDown={(event) => {
                  if (event.key === "Enter") { event.preventDefault(); onName(sketch.title.trim(), range); }
                  if (event.key === "Escape") onName("", range);
                }}
                onBlur={() => onName("", range)} />
            )}
            <span className="truncate text-muted-foreground tabular-nums">{formatTimeRange(clockTime(range.start), clockTime(range.end))}</span>
          </div>
        )}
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
  const byGroup = schedule.audience === "group";
  const audience = audienceDetails(schedule, lookup);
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
      <PopoverContent align="start" className="w-80 gap-0 overflow-hidden p-0">
        <div className="flex gap-3 p-4">
          <span aria-hidden="true" className={`w-1 shrink-0 rounded-full ${schedule.mandatory ? "bg-primary" : "bg-muted-foreground/50"}`} />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <div className="flex items-start justify-between gap-2">
              <p dir="auto" className="text-base leading-tight font-semibold">{schedule.title}</p>
              <Badge variant="secondary" className="shrink-0">{schedule.mandatory ? "Mandatory" : "Optional"}</Badge>
            </div>
            <p className="text-sm text-muted-foreground tabular-nums">{day} · {time}</p>
          </div>
        </div>
        <ul className="flex flex-col gap-2 border-t border-border/60 px-4 py-3 text-sm">
          <li className="flex items-center gap-2.5">
            {byGroup
              ? <IconUsersGroup aria-label="Group" className="size-4 shrink-0 text-muted-foreground" />
              : <IconSchool aria-label="Level and track" className="size-4 shrink-0 text-muted-foreground" />}
            <span dir="auto" className="min-w-0 truncate">{byGroup ? audience.group : [audience.level, audience.track].filter(Boolean).join(" · ")}</span>
          </li>
          {schedule.location && (
            <li className="flex items-center gap-2.5">
              <IconMapPin aria-label="Location" className="size-4 shrink-0 text-muted-foreground" />
              <span dir="auto" className="min-w-0 truncate">{schedule.location}</span>
            </li>
          )}
        </ul>
        {(actions.onEdit || actions.onArchive) && (
          <div className="flex gap-2 px-4 pb-4">
            {actions.onEdit && <Button size="sm" variant="outline" className="flex-1" onClick={run(actions.onEdit)}><IconEdit />Edit</Button>}
            {actions.onArchive && <Button size="sm" variant="outline" className="flex-1" onClick={run(actions.onArchive)}><IconArchive />Archive</Button>}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
