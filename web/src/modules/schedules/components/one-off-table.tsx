import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { LevelSection, SessionRow } from "../derive";
import type { Schedule } from "../queries";
import { formatDate, formatTimeRange } from "../time";
import { LevelRows } from "./level-rows";
import { RowActions, type ScheduleActions } from "./row-actions";
import { TitleCell } from "./title-cell";

const COLUMNS = 5;

type Props = { label: string; sections: LevelSection<SessionRow>[]; actionsFor: (schedule: Schedule) => ScheduleActions };

/** Dated one-off sessions, one row per date, under level and group headings. */
export function OneOffTable({ label, sections, actionsFor }: Props) {
  const row = ({ schedule, session, sessionCount }: SessionRow, indent: string, track?: string) => (
    <TableRow key={session.id} className={schedule.archived_at ? "text-muted-foreground" : undefined}>
      <TableCell className={`max-w-80 ${indent}`}>
        <TitleCell schedule={schedule} track={track}>
          {sessionCount > 1 && <span className="text-xs text-muted-foreground">{sessionCount} dates</span>}
        </TitleCell>
      </TableCell>
      <TableCell className="whitespace-nowrap tabular-nums">
        {formatDate(session.occurs_on)}
        <span className="block text-xs text-muted-foreground sm:hidden">{formatTimeRange(session.starts_at, session.ends_at)}</span>
      </TableCell>
      <TableCell className="hidden whitespace-nowrap tabular-nums sm:table-cell">{formatTimeRange(session.starts_at, session.ends_at)}</TableCell>
      <TableCell className="hidden max-w-40 truncate text-muted-foreground md:table-cell">{schedule.location ?? "—"}</TableCell>
      <TableCell className="text-right"><RowActions title={schedule.title} {...actionsFor(schedule)} /></TableCell>
    </TableRow>
  );
  return (
    <Table aria-label={label}>
      <TableHeader>
        <TableRow>
          <TableHead>Class</TableHead>
          <TableHead>Date</TableHead>
          <TableHead className="hidden sm:table-cell">Time</TableHead>
          <TableHead className="hidden md:table-cell">Location</TableHead>
          <TableHead className="w-10"><span className="sr-only">Actions</span></TableHead>
        </TableRow>
      </TableHeader>
      <TableBody><LevelRows sections={sections} columns={COLUMNS} renderRow={row} /></TableBody>
    </Table>
  );
}
