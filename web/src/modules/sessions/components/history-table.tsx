import { Fragment, useState } from "react";
import Link from "@/components/shared/link";
import { IconArchive, IconArchiveOff, IconChevronDown, IconClipboardList, IconDots } from "@/components/shared/icons";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useCanonicalHref } from "@/modules/navigation";
import type { PastSession } from "../types";
import { ArchiveSessionDialog } from "./archive-dialog";
import { academyDate, formatClock, formatDay, sessionAudience, startedByLabel } from "./format";

/** The "YYYY-MM-DD" before a calendar date. */
function dayBefore(date: string) {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - 1);
  return day.toISOString().slice(0, 10);
}

const COLUMNS = 5;

/**
 * Finished sessions under collapsible academy-clock date headings, newest first. The title link covers its row;
 * the menu views attendance and, for managers, archives or restores (the server re-checks role and year).
 */
export function HistoryTable({ sessions, canManage, now }: { sessions: PastSession[]; canManage: boolean; now: Date }) {
  const today = academyDate(now.toISOString());
  const yesterday = dayBefore(today);
  const heading = (date: string, iso: string) => (date === today ? "Today" : date === yesterday ? "Yesterday" : formatDay(iso));
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const toggle = (date: string) => setCollapsed((current) => {
    const next = new Set(current);
    if (!next.delete(date)) next.add(date);
    return next;
  });

  const days: { date: string; sessions: PastSession[] }[] = [];
  for (const session of sessions) {
    const date = academyDate(session.startedAt);
    if (days.at(-1)?.date === date) days.at(-1)!.sessions.push(session);
    else days.push({ date, sessions: [session] });
  }

  return (
    <Table aria-label="Session history">
      <TableHeader>
        <TableRow>
          <TableHead>Class</TableHead>
          <TableHead>Time</TableHead>
          <TableHead className="hidden lg:table-cell">Started by</TableHead>
          <TableHead className="hidden text-right sm:table-cell">Students</TableHead>
          <TableHead className="w-10"><span className="sr-only">Actions</span></TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {days.map((day) => {
          const open = !collapsed.has(day.date);
          return (
            <Fragment key={day.date}>
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={COLUMNS} className="pt-3 pb-1">
                  <h3>
                    <Button variant="ghost" size="sm" aria-expanded={open} onClick={() => toggle(day.date)}
                      className="-ml-2 text-xs font-semibold text-muted-foreground">
                      <IconChevronDown className={`transition-transform duration-200 ${open ? "" : "-rotate-90"}`} aria-hidden="true" />
                      {heading(day.date, day.sessions[0].startedAt)}
                      <span className="font-normal tabular-nums">{day.sessions.length}</span>
                    </Button>
                  </h3>
                </TableCell>
              </TableRow>
              {open && day.sessions.map((session) => <HistoryRow key={session.id} session={session} canManage={canManage} />)}
            </Fragment>
          );
        })}
      </TableBody>
    </Table>
  );
}

/** Keeps its archive dialog mounted so an unanswered request reuses its retry key when reopened. */
function HistoryRow({ session, canManage }: { session: PastSession; canManage: boolean }) {
  const href = useCanonicalHref();
  const [changing, setChanging] = useState(false);
  const archived = session.sessionArchivedAt !== null;
  const detailsHref = href(`/app/attendance/${session.id}`);
  return (
    <TableRow className={`relative ${archived ? "text-muted-foreground" : ""}`}>
      <TableCell className="max-w-72">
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
      <TableCell className="hidden max-w-48 truncate lg:table-cell">{startedByLabel(session.startedByName)}</TableCell>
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
                  {archived ? <><IconArchiveOff />Restore…</> : <><IconArchive />Archive…</>}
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
