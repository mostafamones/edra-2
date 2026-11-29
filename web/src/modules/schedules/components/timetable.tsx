import { Fragment } from "react";

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { LevelSection, WeeklyRow } from "../derive";
import type { Schedule, ScheduleSlot } from "../queries";
import { formatTimeRange, WEEK_ORDER, weekdayName } from "../time";
import { EntryLabel, LevelHeading, usualLocation } from "./level-entry";
import { RowActions, type ScheduleActions } from "./row-actions";

const timesOn = (slots: ScheduleSlot[], day: number) =>
  slots.filter((slot) => slot.weekday === day).map((slot) => formatTimeRange(slot.starts_at, slot.ends_at));

const Chip = ({ children }: { children: string }) => (
  <span className="inline-block rounded-md bg-primary/15 px-1.5 py-0.5 text-[11px] font-medium text-foreground tabular-nums">{children}</span>
);

type Props = { sections: LevelSection<WeeklyRow>[]; actionsFor: (schedule: Schedule) => ScheduleActions };

/**
 * Weekly schedules as a timetable per level: one row per audience, one column per weekday, times in the
 * cells. Narrow screens get one line per audience with its days and times instead.
 */
export function Timetable({ sections, actionsFor }: Props) {
  const levels = sections.map((section) => ({ ...section, usual: usualLocation(section.entries.map(({ row }) => row.schedule)) }));
  return (
    <>
      <div className="hidden md:block">
        <Table aria-label="Weekly timetable" className="table-fixed">
          <TableHeader>
            <TableRow>
              <TableHead className="w-[26%]">Class</TableHead>
              {WEEK_ORDER.map((day) => (
                <TableHead key={day} className="text-center"><abbr title={weekdayName(day)} className="no-underline">{weekdayName(day).slice(0, 3)}</abbr></TableHead>
              ))}
              <TableHead className="w-10"><span className="sr-only">Actions</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {levels.map((level) => (
              <Fragment key={level.levelId ?? "unknown"}>
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={WEEK_ORDER.length + 2} className="pt-4 pb-1.5">
                    <LevelHeading name={level.name} count={level.entries.length} location={level.usual} />
                  </TableCell>
                </TableRow>
                {level.entries.map(({ row: { schedule, slots }, label }) => (
                  <TableRow key={schedule.id} className={schedule.archived_at ? "opacity-60" : undefined}>
                    <TableCell><EntryLabel schedule={schedule} label={label} usual={level.usual} /></TableCell>
                    {WEEK_ORDER.map((day) => (
                      <TableCell key={day} className="text-center">
                        <div className="flex flex-col items-center gap-1">
                          {timesOn(slots, day).map((time) => <Chip key={time}>{time}</Chip>)}
                        </div>
                      </TableCell>
                    ))}
                    <TableCell className="text-right"><RowActions title={schedule.title} {...actionsFor(schedule)} /></TableCell>
                  </TableRow>
                ))}
              </Fragment>
            ))}
          </TableBody>
        </Table>
      </div>

      <div className="flex flex-col gap-5 md:hidden">
        {levels.map((level) => (
          <section key={level.levelId ?? "unknown"} className="flex flex-col gap-1">
            <LevelHeading name={level.name} count={level.entries.length} location={level.usual} />
            <ul className="divide-y divide-border/60">
              {level.entries.map(({ row: { schedule, slots }, label }) => (
                <li key={schedule.id} className={`flex items-start gap-2 py-2.5 ${schedule.archived_at ? "opacity-60" : ""}`}>
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <EntryLabel schedule={schedule} label={label} usual={level.usual} />
                    <div className="flex flex-wrap gap-1">
                      {WEEK_ORDER.flatMap((day) => timesOn(slots, day).map((time) => (
                        <Chip key={`${day}-${time}`}>{`${weekdayName(day).slice(0, 3)} ${time}`}</Chip>
                      )))}
                    </div>
                  </div>
                  <RowActions title={schedule.title} {...actionsFor(schedule)} />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
