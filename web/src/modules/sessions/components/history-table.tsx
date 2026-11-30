import { Fragment, useState } from "react";
import Link from "@/components/shared/link";
import { IconArchive, IconArchiveOff, IconChevronDown, IconClipboardList, IconDots } from "@/components/shared/icons";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useCanonicalHref } from "@/modules/navigation";
import { StaffPreview, type TeamMember } from "@/modules/staff";
import type { PastSession } from "../types";
import { ArchiveSessionDialog } from "./archive-dialog";
import { academyDate, formatClock, formatDay, sessionAudience, startedByLabel } from "./format";

/** The "YYYY-MM-DD" before a calendar date. */
function dayBefore(date: string) {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - 1);
  return day.toISOString().slice(0, 10);
}

export type StaffLookup = ReadonlyMap<string, TeamMember>;

const COLUMNS = 5;

/**
 * Finished sessions in one table, sectioned by academy-clock day (newest first); a day's heading row
 * folds its sessions. The title link covers its row; the menu views attendance and, for managers,
 * archives or restores (the server re-checks role and year).
 */
type Props = { sessions: PastSession[]; canManage: boolean; now: Date; staff: StaffLookup; folded: ReadonlySet<string>; onFoldedChange: (folded: ReadonlySet<string>) => void };

export function HistoryTable({ sessions, canManage, now, staff, folded, onFoldedChange }: Props) {
  const today = academyDate(now.toISOString());
  const yesterday = dayBefore(today);
  const heading = (date: string, iso: string) => (date === today ? "Today" : date === yesterday ? "Yesterday" : formatDay(iso));
  const toggle = (date: string) => {
    const next = new Set(folded);
    if (!next.delete(date)) next.add(date);
    onFoldedChange(next);
  };

  const days: { date: string; sessions: PastSession[] }[] = [];
  for (const session of sessions) {
    const date = academyDate(session.startedAt);
    if (days.at(-1)?.date === date) days.at(-1)!.sessions.push(session);
    else days.push({ date, sessions: [session] });
  }

  return (
    <Table aria-label="Session history">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="pl-2.5">Class</TableHead>
          <TableHead>Time</TableHead>
          <TableHead className="hidden lg:table-cell">Started by</TableHead>
          <TableHead className="hidden text-right sm:table-cell">Students</TableHead>
          <TableHead className="w-12"><span className="sr-only">Actions</span></TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {days.map((day) => {
          const open = !folded.has(day.date);
          return (
            <Fragment key={day.date}>
              <TableRow className={open ? "border-b-0" : undefined}>
                {/* The row primitive tints cells on hover and while a control in it is expanded. */}
                <TableCell colSpan={COLUMNS} className="bg-transparent! p-0">
                  <h3>
                    <button type="button" aria-expanded={open} onClick={() => toggle(day.date)}
                      className="flex w-full items-center gap-1.5 pr-2 pl-4 py-1.5 text-left text-xs font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:text-foreground">
                      {heading(day.date, day.sessions[0].startedAt)}
                      <span className="font-normal opacity-70 tabular-nums">{day.sessions.length}</span>
                      <IconChevronDown aria-hidden="true" className={`size-3.5 transition-transform duration-200 ${open ? "" : "-rotate-90"}`} />
                    </button>
                  </h3>
                </TableCell>
              </TableRow>
              {open && day.sessions.map((session) => <HistoryRow key={session.id} session={session} canManage={canManage} staff={staff} />)}
            </Fragment>
          );
        })}
      </TableBody>
    </Table>
  );
}

/** Keeps its archive dialog mounted so an unanswered request reuses its retry key when reopened. */
function HistoryRow({ session, canManage, staff }: { session: PastSession; canManage: boolean; staff: StaffLookup }) {
  const starter = staff.get(session.startedBy);
  const href = useCanonicalHref();
  const [changing, setChanging] = useState(false);
  const archived = session.sessionArchivedAt !== null;
  const detailsHref = href(`/app/attendance/${session.id}`);
  // A class often carries its group's name; don't repeat it in the audience line.
  const audience = sessionAudience(session).split(" · ").filter((part) => part !== session.scheduleTitle).join(" · ");
  return (
    <TableRow className={`relative ${archived ? "text-muted-foreground" : ""}`}>
      <TableCell className="pl-2.5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <Link
            href={detailsHref}
            dir="auto"
            className="min-w-0 truncate font-medium outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring/50"
          >
            {session.scheduleTitle}
          </Link>
          {session.endReason === "auto" && <Badge variant="secondary" className="text-[11px]">Auto-closed</Badge>}
          {archived && <Badge variant="outline" className="text-[11px]"><IconArchive aria-hidden="true" />Archived · not counted</Badge>}
        </div>
        <span dir="auto" className="block truncate text-xs text-muted-foreground">{audience}</span>
      </TableCell>
      <TableCell className="whitespace-nowrap text-muted-foreground tabular-nums">
        <time dateTime={session.startedAt}>{formatClock(session.startedAt)}</time>–<time dateTime={session.endedAt}>{formatClock(session.endedAt)}</time>
      </TableCell>
      <TableCell className="relative z-10 hidden lg:table-cell">
        <StaffPreview name={startedByLabel(session.startedByName)} avatarUrl={starter?.avatarUrl} role={starter?.role} withAvatar />
      </TableCell>
      <TableCell className="hidden text-right tabular-nums sm:table-cell">
        <span className="font-medium">{session.attendedCount ?? "—"}</span>
        <span className="text-muted-foreground"> / {session.rosterCount}</span>
      </TableCell>
      <TableCell className="relative z-10 text-right">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label={`Actions for ${session.scheduleTitle}`}>
              <IconDots />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-fit">
            <DropdownMenuItem asChild className="whitespace-nowrap">
              <Link href={detailsHref}><IconClipboardList />View attendance</Link>
            </DropdownMenuItem>
            {canManage && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="whitespace-nowrap" onSelect={() => setChanging(true)}>
                  {archived ? <><IconArchiveOff />Restore</> : <><IconArchive />Archive</>}
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        {canManage && (
          <ArchiveSessionDialog
            academyId={session.academyId}
            sessionId={session.id}
            mode={archived ? "restore" : "archive"}
            open={changing}
            onClose={() => setChanging(false)}
          />
        )}
      </TableCell>
    </TableRow>
  );
}
