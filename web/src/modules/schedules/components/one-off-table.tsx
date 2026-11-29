import { Fragment } from "react";

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { LevelSection, SessionRow } from "../derive";
import type { Schedule } from "../queries";
import { formatDate, formatTimeRange } from "../time";
import { EntryLabel, LevelHeading, usualLocation } from "./level-entry";
import { RowActions, type ScheduleActions } from "./row-actions";

type Props = { label: string; sections: LevelSection<SessionRow>[]; actionsFor: (schedule: Schedule) => ScheduleActions };

/** Dated one-off sessions, one row per date, under level headings. */
export function OneOffTable({ label, sections, actionsFor }: Props) {
  return (
    <Table aria-label={label}>
      <TableHeader>
        <TableRow>
          <TableHead>Class</TableHead>
          <TableHead>Date</TableHead>
          <TableHead className="hidden sm:table-cell">Time</TableHead>
          <TableHead className="w-10"><span className="sr-only">Actions</span></TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {sections.map((section) => {
          const usual = usualLocation(section.entries.map(({ row }) => row.schedule));
          return (
            <Fragment key={section.levelId ?? "unknown"}>
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={4} className="pt-4 pb-1.5"><LevelHeading name={section.name} count={section.entries.length} location={usual} /></TableCell>
              </TableRow>
              {section.entries.map(({ row: { schedule, session }, label: name }) => (
                <TableRow key={session.id} className={schedule.archived_at ? "opacity-60" : undefined}>
                  <TableCell className="max-w-80"><EntryLabel schedule={schedule} label={name} usual={usual} /></TableCell>
                  <TableCell className="tabular-nums">
                    {formatDate(session.occurs_on)}
                    <span className="block text-xs text-muted-foreground sm:hidden">{formatTimeRange(session.starts_at, session.ends_at)}</span>
                  </TableCell>
                  <TableCell className="hidden tabular-nums sm:table-cell">{formatTimeRange(session.starts_at, session.ends_at)}</TableCell>
                  <TableCell className="text-right"><RowActions title={schedule.title} {...actionsFor(schedule)} /></TableCell>
                </TableRow>
              ))}
            </Fragment>
          );
        })}
      </TableBody>
    </Table>
  );
}
