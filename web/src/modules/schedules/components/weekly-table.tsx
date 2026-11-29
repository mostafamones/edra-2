import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { audienceLabel, type AudienceLookup, type WeeklyRow } from "../derive";
import type { Schedule, ScheduleSlot } from "../queries";
import { formatTimeRange, WEEK_ORDER, weekdayName } from "../time";
import { RowActions, type ScheduleActions } from "./row-actions";
import { TitleCell } from "./title-cell";

/** Sunday-first pills, filled on the days the class meets. */
function Days({ slots }: { slots: ScheduleSlot[] }) {
  const days = new Set(slots.map((slot) => slot.weekday));
  return (
    <div className="flex gap-0.5" role="img" aria-label={WEEK_ORDER.filter((day) => days.has(day)).map(weekdayName).join(", ") || "No days"}>
      {WEEK_ORDER.map((day) => (
        <span
          key={day}
          aria-hidden="true"
          className={`grid size-5 place-items-center rounded text-[10px] font-medium ${days.has(day) ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground/60"}`}
        >
          {weekdayName(day)[0]}
        </span>
      ))}
    </div>
  );
}

/** One time when every day shares it; otherwise one line per distinct time, naming its days. */
function Times({ slots }: { slots: ScheduleSlot[] }) {
  const byTime = new Map<string, ScheduleSlot[]>();
  for (const slot of slots) {
    const key = formatTimeRange(slot.starts_at, slot.ends_at);
    byTime.set(key, [...(byTime.get(key) ?? []), slot]);
  }
  if (byTime.size <= 1) return <>{[...byTime.keys()][0] ?? "—"}</>;
  return (
    <div className="flex flex-col gap-0.5">
      {[...byTime].map(([time, own]) => (
        <span key={time}>
          <span className="text-muted-foreground">{own.map((slot) => weekdayName(slot.weekday).slice(0, 3)).join(", ")}</span> {time}
        </span>
      ))}
    </div>
  );
}

type Props = { rows: WeeklyRow[]; lookup: AudienceLookup; actionsFor: (schedule: Schedule) => ScheduleActions };

/** Weekly schedules, one row each. */
export function WeeklyTable({ rows, lookup, actionsFor }: Props) {
  return (
    <Table aria-label="Weekly schedules">
      <TableHeader>
        <TableRow>
          <TableHead>Class</TableHead>
          <TableHead className="hidden sm:table-cell">Days</TableHead>
          <TableHead>Time</TableHead>
          <TableHead className="hidden md:table-cell">Audience</TableHead>
          <TableHead className="hidden lg:table-cell">Location</TableHead>
          <TableHead className="w-10"><span className="sr-only">Actions</span></TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map(({ schedule, slots }) => {
          const audience = audienceLabel(schedule, lookup);
          return (
            <TableRow key={schedule.id} className={schedule.archived_at ? "text-muted-foreground" : undefined}>
              <TableCell className="max-w-72"><TitleCell schedule={schedule} audience={audience} /></TableCell>
              <TableCell className="hidden sm:table-cell"><Days slots={slots} /></TableCell>
              <TableCell className="whitespace-nowrap tabular-nums"><Times slots={slots} /></TableCell>
              <TableCell className="hidden max-w-64 truncate md:table-cell">{audience}</TableCell>
              <TableCell className="hidden max-w-40 truncate text-muted-foreground lg:table-cell">{schedule.location ?? "—"}</TableCell>
              <TableCell className="text-right"><RowActions title={schedule.title} {...actionsFor(schedule)} /></TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
