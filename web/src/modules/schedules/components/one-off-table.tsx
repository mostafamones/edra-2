import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { audienceLabel, type AudienceLookup, type SessionRow } from "../derive";
import type { Schedule } from "../queries";
import { formatDate, formatTimeRange } from "../time";
import { RowActions, type ScheduleActions } from "./row-actions";
import { TitleCell } from "./title-cell";

type Props = {
  label: string;
  rows: SessionRow[];
  lookup: AudienceLookup;
  actionsFor: (schedule: Schedule) => ScheduleActions;
};

/** Dated one-off sessions, one row per date. */
export function OneOffTable({ label, rows, lookup, actionsFor }: Props) {
  return (
    <Table aria-label={label}>
      <TableHeader>
        <TableRow>
          <TableHead>Class</TableHead>
          <TableHead>Date</TableHead>
          <TableHead className="hidden sm:table-cell">Time</TableHead>
          <TableHead className="hidden md:table-cell">Audience</TableHead>
          <TableHead className="hidden lg:table-cell">Location</TableHead>
          <TableHead className="w-10"><span className="sr-only">Actions</span></TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map(({ schedule, session, sessionCount }) => {
          const audience = audienceLabel(schedule, lookup);
          return (
            <TableRow key={session.id} className={schedule.archived_at ? "text-muted-foreground" : undefined}>
              <TableCell className="max-w-72">
                <TitleCell schedule={schedule} audience={audience} />
                {sessionCount > 1 && <span className="text-xs text-muted-foreground">{sessionCount} dates</span>}
              </TableCell>
              <TableCell className="whitespace-nowrap tabular-nums">
                {formatDate(session.occurs_on)}
                <span className="block text-xs text-muted-foreground sm:hidden">{formatTimeRange(session.starts_at, session.ends_at)}</span>
              </TableCell>
              <TableCell className="hidden whitespace-nowrap tabular-nums sm:table-cell">{formatTimeRange(session.starts_at, session.ends_at)}</TableCell>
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
