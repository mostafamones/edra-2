import { useState } from "react";
import Link from "@/components/shared/link";
import { IconArchive, IconArchiveOff, IconChevronDown, IconClipboardList, IconDots } from "@/components/shared/icons";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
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

/**
 * Finished sessions in collapsible academy-clock days, newest first. The title link covers its row;
 * the menu views attendance and, for managers, archives or restores (the server re-checks role and year).
 */
export function HistoryTable({ sessions, canManage, now, staff }: { sessions: PastSession[]; canManage: boolean; now: Date; staff: StaffLookup }) {
  const today = academyDate(now.toISOString());
  const yesterday = dayBefore(today);
  const heading = (date: string, iso: string) => (date === today ? "Today" : date === yesterday ? "Yesterday" : formatDay(iso));

  const days: { date: string; sessions: PastSession[] }[] = [];
  for (const session of sessions) {
    const date = academyDate(session.startedAt);
    if (days.at(-1)?.date === date) days.at(-1)!.sessions.push(session);
    else days.push({ date, sessions: [session] });
  }

  return (
    <div className="flex flex-col">
      {days.map((day, index) => (
        <Collapsible key={day.date} defaultOpen className="group/day border-b border-border/60 last:border-b-0">
          <h3>
            <CollapsibleTrigger className="flex w-full items-center gap-2 py-2.5 text-left text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
              <IconChevronDown aria-hidden="true" className="size-4 text-muted-foreground transition-transform duration-200 group-data-[state=closed]/day:-rotate-90" />
              {heading(day.date, day.sessions[0].startedAt)}
              <span className="text-muted-foreground tabular-nums">{day.sessions.length}</span>
            </CollapsibleTrigger>
          </h3>
          <CollapsibleContent className="overflow-hidden data-[state=closed]:animate-collapsible-up data-[state=open]:animate-collapsible-down">
            <Table aria-label={`Sessions, ${heading(day.date, day.sessions[0].startedAt)}`} className="table-fixed">
              <TableHeader className={index === 0 ? "" : "sr-only"}>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Class</TableHead>
                  <TableHead className="w-32">Time</TableHead>
                  <TableHead className="hidden w-48 lg:table-cell">Started by</TableHead>
                  <TableHead className="hidden w-24 text-right sm:table-cell">Students</TableHead>
                  <TableHead className="w-12"><span className="sr-only">Actions</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {day.sessions.map((session) => <HistoryRow key={session.id} session={session} canManage={canManage} staff={staff} />)}
              </TableBody>
            </Table>
          </CollapsibleContent>
        </Collapsible>
      ))}
    </div>
  );
}

/** Keeps its archive dialog mounted so an unanswered request reuses its retry key when reopened. */
function HistoryRow({ session, canManage, staff }: { session: PastSession; canManage: boolean; staff: StaffLookup }) {
  const starter = staff.get(session.startedBy);
  const href = useCanonicalHref();
  const [changing, setChanging] = useState(false);
  const archived = session.sessionArchivedAt !== null;
  const detailsHref = href(`/app/attendance/${session.id}`);
  return (
    <TableRow className={`relative ${archived ? "text-muted-foreground" : ""}`}>
      <TableCell>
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
        <span className="block truncate text-xs text-muted-foreground">{sessionAudience(session)}</span>
      </TableCell>
      <TableCell className="tabular-nums">
        <time dateTime={session.startedAt}>{formatClock(session.startedAt)}</time>–<time dateTime={session.endedAt}>{formatClock(session.endedAt)}</time>
      </TableCell>
      <TableCell className="relative z-10 hidden lg:table-cell">
        <StaffPreview name={startedByLabel(session.startedByName)} avatarUrl={starter?.avatarUrl} role={starter?.role} withAvatar />
      </TableCell>
      <TableCell className="hidden text-right tabular-nums sm:table-cell">
        {session.attendedCount ?? "—"}<span className="text-muted-foreground">/{session.rosterCount}</span>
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
