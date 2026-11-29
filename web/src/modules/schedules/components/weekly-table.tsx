import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { LevelSection, WeeklyRow } from "../derive";
import type { Schedule, ScheduleSlot } from "../queries";
import { formatTimeRange, WEEK_ORDER, weekdayName } from "../time";
import { LevelRows } from "./level-rows";
import { RowActions, type ScheduleActions } from "./row-actions";
import { TitleCell } from "./title-cell";

const COLUMNS = 4;

/** Each day's class times, e.g. Sunday → "4:00–5:30 PM". */
function timesByDay(slots: ScheduleSlot[]) {
  const times = new Map<number, string[]>();
  for (const slot of slots) times.set(slot.weekday, [...(times.get(slot.weekday) ?? []), formatTimeRange(slot.starts_at, slot.ends_at)]);
  return times;
}

/** Sunday-first boxes, filled on class days; a filled box shows its times on hover or focus. */
function Days({ times }: { times: Map<number, string[]> }) {
  return (
    <div className="flex gap-0.5">
      {WEEK_ORDER.map((day) => {
        const own = times.get(day);
        const letter = weekdayName(day)[0];
        if (!own) {
          return <span key={day} aria-hidden="true" className="grid size-6 place-items-center rounded text-[11px] bg-muted text-muted-foreground/60">{letter}</span>;
        }
        return (
          <Tooltip key={day} delayDuration={400}>
            <TooltipTrigger asChild>
              <span
                role="img"
                tabIndex={0}
                aria-label={`${weekdayName(day)} ${own.join(", ")}`}
                className="grid size-6 cursor-default place-items-center rounded bg-primary text-[11px] font-medium text-primary-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                {letter}
              </span>
            </TooltipTrigger>
            <TooltipContent className="tabular-nums">{weekdayName(day)} · {own.join(", ")}</TooltipContent>
          </Tooltip>
        );
      })}
    </div>
  );
}

type Props = { sections: LevelSection<WeeklyRow>[]; actionsFor: (schedule: Schedule) => ScheduleActions };

/** Weekly schedules, one row each, under level and group headings. */
export function WeeklyTable({ sections, actionsFor }: Props) {
  const row = ({ schedule, slots }: WeeklyRow, indent: string, track?: string) => {
    const times = timesByDay(slots);
    return (
      <TableRow key={schedule.id} className={schedule.archived_at ? "text-muted-foreground" : undefined}>
        <TableCell className={`max-w-80 ${indent}`}>
          <TitleCell schedule={schedule} track={track}>
            {/* Touch screens have no hover, so narrow widths list the times too. */}
            <span className="text-xs text-muted-foreground tabular-nums sm:hidden">
              {WEEK_ORDER.filter((day) => times.has(day)).map((day) => `${weekdayName(day).slice(0, 3)} ${times.get(day)!.join(", ")}`).join(" · ")}
            </span>
          </TitleCell>
        </TableCell>
        <TableCell className="hidden sm:table-cell"><Days times={times} /></TableCell>
        <TableCell className="hidden max-w-40 truncate text-muted-foreground md:table-cell">{schedule.location ?? "—"}</TableCell>
        <TableCell className="text-right"><RowActions title={schedule.title} {...actionsFor(schedule)} /></TableCell>
      </TableRow>
    );
  };
  return (
    <Table aria-label="Weekly schedules">
      <TableHeader>
        <TableRow>
          <TableHead>Class</TableHead>
          <TableHead className="hidden sm:table-cell">Days</TableHead>
          <TableHead className="hidden md:table-cell">Location</TableHead>
          <TableHead className="w-10"><span className="sr-only">Actions</span></TableHead>
        </TableRow>
      </TableHeader>
      <TableBody><LevelRows sections={sections} columns={COLUMNS} renderRow={row} /></TableBody>
    </Table>
  );
}
