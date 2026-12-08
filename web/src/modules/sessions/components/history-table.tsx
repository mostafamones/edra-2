import { Fragment, useState } from "react";
import { UnfoldLessIcon, UnfoldMoreIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import Link from "@/components/shared/link";
import { useOpenSheet } from "@/components/shared/sheet-stack";
import { IconArchive, IconArchiveOff, IconChevronDown, IconClipboardList, IconDots, IconListDetails } from "@/components/shared/icons";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useCanonicalHref } from "@/modules/navigation";
import { StaffPreview, type TeamMember } from "@/modules/staff";
import type { PastSession } from "../types";
import { ArchiveSessionDialog } from "./archive-dialog";
import { academyDate, formatClock, formatDay, formatDayMonth, sessionAudience, startedByLabel } from "./format";
import { occurrenceName, ScheduleHint, useOccurrenceNames } from "./name";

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
export function HistoryTable({ sessions, canManage, now, staff }: { sessions: PastSession[]; canManage: boolean; now: Date; staff: StaffLookup }) {
  const today = academyDate(now.toISOString());
  const yesterday = dayBefore(today);
  const heading = (date: string, iso: string) => (date === today ? "Today" : date === yesterday ? "Yesterday" : formatDay(iso));
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const toggle = (date: string) => setFolded((current) => {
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

  const allFolded = days.every((day) => folded.has(day.date));
  const foldLabel = allFolded ? "Expand all days" : "Collapse all days";

  return (
    <Table aria-label="Session history">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          {/* No width: Class gets what the 20/20/15% columns and the actions button leave (over 30%). */}
          <TableHead className="pl-2.5">Class</TableHead>
          <TableHead className="w-[20%]">Time</TableHead>
          <TableHead className="hidden w-[20%] lg:table-cell">Started by</TableHead>
          <TableHead className="hidden w-[15%] text-right sm:table-cell">Students</TableHead>
          <TableHead className="w-px text-right">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label={foldLabel}
                  onClick={() => setFolded(allFolded ? new Set() : new Set(days.map((day) => day.date)))}>
                  <HugeiconsIcon icon={allFolded ? UnfoldMoreIcon : UnfoldLessIcon} strokeWidth={1.5} />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{foldLabel}</TooltipContent>
            </Tooltip>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {days.map((day) => {
          const open = !folded.has(day.date);
          return (
            <Fragment key={day.date}>
              <TableRow className="after:hidden">
                {/* The row primitive tints cells on hover and while a control in it is expanded. */}
                <TableCell colSpan={COLUMNS} className="bg-transparent! p-0 align-bottom">
                  <h3>
                    <button type="button" aria-expanded={open} onClick={() => toggle(day.date)}
                      className="flex w-full items-center gap-1.5 pr-2 pl-4 pt-2 pb-0 text-left text-xs font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:text-foreground">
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
  const names = useOccurrenceNames(session.academyId);
  const href = useCanonicalHref();
  const [changing, setChanging] = useState(false);
  const openSheet = useOpenSheet();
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
            crumb={`${formatDayMonth(session.startedAt)} - ${occurrenceName(names, session.scheduleId, academyDate(session.startedAt)) ?? session.scheduleTitle}`}
            dir="auto"
            className="min-w-0 truncate font-medium outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring/50"
          >
            {occurrenceName(names, session.scheduleId, academyDate(session.startedAt)) ?? session.scheduleTitle}
          </Link>
          <ScheduleHint title={session.scheduleTitle} name={occurrenceName(names, session.scheduleId, academyDate(session.startedAt))} />
          {session.endReason === "auto" && <Badge variant="secondary" className="text-[11px]">Auto-closed</Badge>}
          {archived && <Badge variant="outline" className="text-[11px]"><IconArchive aria-hidden="true" />Archived · not counted</Badge>}
        </div>
        <span dir="auto" className="block truncate text-xs text-muted-foreground">{audience}</span>
      </TableCell>
      <TableCell className="whitespace-nowrap text-muted-foreground tabular-nums">
        <time dateTime={session.startedAt}>{formatClock(session.startedAt)}</time>–<time dateTime={session.endedAt}>{formatClock(session.endedAt)}</time>
      </TableCell>
      <TableCell className="relative z-10 hidden lg:table-cell">
        <StaffPreview userId={session.startedBy} name={startedByLabel(session.startedByName)} avatarUrl={starter?.avatarUrl} role={starter?.role} withAvatar />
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
            {openSheet && (
              // After the menu returns focus to its trigger, so closing the sheet lands there.
              <DropdownMenuItem className="whitespace-nowrap" onSelect={() => requestAnimationFrame(() => openSheet({ kind: "session", sessionId: session.id }))}>
                <IconListDetails />Summary
              </DropdownMenuItem>
            )}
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
