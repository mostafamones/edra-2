import { AddNote } from "@/modules/notes";
import { useState } from "react";
import { SheetName } from "@/components/shared/sheet-stack";
import { IconChevronLeft, IconChevronRight, IconFilterOff, IconUsers } from "@/components/shared/icons";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { AttendanceStatus, SheetEntry } from "../types";
import { cn } from "@/lib/utils";
import { formatClock, STATUS_DOTS, STATUS_LABELS } from "./labels";
import { StatusInput } from "./status-input";
import type { PendingEdits } from "./use-edits";

type Props = {
  noteSession?: { id: string; label: string };
  /** Every roster entry, before search and filters. */
  total: number;
  rows: SheetEntry[];
  editable: boolean;
  pending: PendingEdits;
  selected: Set<string>;
  onSelect: (ids: string[], checked: boolean) => void;
  onStatus: (entry: SheetEntry, status: AttendanceStatus) => void;
  onClearFilters: () => void;
};

/** The roster with each student's draft input and official value. Empty states replace the table. */
const PAGE_SIZE = 15;

export function SheetTable({ noteSession, total, rows, editable, pending, selected, onSelect, onStatus, onClearFilters }: Props) {
  const [page, setPage] = useState(0);
  if (total === 0) {
    return (
      <Empty className="min-h-48 py-14">
        <EmptyHeader className="gap-1">
          <EmptyMedia variant="icon"><IconUsers aria-hidden="true" /></EmptyMedia>
          <EmptyTitle>No students on this roster</EmptyTitle>
          <EmptyDescription>No active in-person students matched this class when the session started.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  if (rows.length === 0) {
    return (
      <Empty className="min-h-48 py-14">
        <EmptyHeader className="gap-1">
          <EmptyMedia variant="icon"><IconFilterOff aria-hidden="true" /></EmptyMedia>
          <EmptyTitle>No matching students</EmptyTitle>
          <EmptyDescription>Try a different search or status, or clear the filters to see the whole roster.</EmptyDescription>
        </EmptyHeader>
        <EmptyContent><Button size="sm" variant="outline" onClick={onClearFilters}>Clear filters</Button></EmptyContent>
      </Empty>
    );
  }

  const pages = Math.ceil(rows.length / PAGE_SIZE);
  // Clamp so a narrower search or filter never leaves an empty page.
  const current = Math.min(page, pages - 1);
  const shown = rows.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE);
  const ids = shown.map((row) => row.annualStudentRecordId);
  const selectedHere = ids.filter((id) => selected.has(id)).length;
  return (
    <>
    <div className="overflow-x-auto px-4 pb-3">
      <Table>
        <TableHeader>
          <TableRow>
            {editable && (
              <TableHead className="w-10 pl-4">
                <Checkbox
                  aria-label="Select all shown students"
                  checked={selectedHere === 0 ? false : selectedHere === ids.length ? true : "indeterminate"}
                  onCheckedChange={(checked) => onSelect(ids, checked === true)}
                />
              </TableHead>
            )}
            <TableHead className={editable ? undefined : "pl-4"}>Student</TableHead>
            <TableHead>Attendance</TableHead>
            <TableHead className="w-90 pr-4">Finalized</TableHead>
            {noteSession && <TableHead className="w-12"><span className="sr-only">Notes</span></TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody className="[&>tr:last-child]:after:hidden">
          {shown.map((entry) => (
            <TableRow key={entry.annualStudentRecordId} data-state={selected.has(entry.annualStudentRecordId) ? "selected" : undefined}>
              {editable && (
                <TableCell className="pl-4">
                  <Checkbox
                    aria-label={`Select ${entry.fullName}`}
                    checked={selected.has(entry.annualStudentRecordId)}
                    onCheckedChange={(checked) => onSelect([entry.annualStudentRecordId], checked === true)}
                  />
                </TableCell>
              )}
              <TableCell className={editable ? undefined : "pl-4"}>
                <div className="flex min-h-10 flex-col justify-center gap-0.5">
                  <span className="flex flex-wrap items-center gap-1.5 font-medium">
                    <SheetName request={{ kind: "student", recordId: entry.annualStudentRecordId }}>{entry.fullName}</SheetName>
                    {entry.origin === "unexpected" && <Badge variant="outline" className="text-[11px] text-muted-foreground">Added</Badge>}
                    {entry.archived && <Badge variant="outline" className="text-[11px] text-muted-foreground">Archived</Badge>}
                  </span>
                  {entry.updatedAt && (
                    <span className="text-xs text-muted-foreground">
                      {entry.source === "check_in" ? "Checked in" : "Set"} by {entry.updatedByName ?? "staff"} · {formatClock(entry.updatedAt)}
                    </span>
                  )}
                </div>
              </TableCell>
              <TableCell>
                {editable ? (
                  <StatusInput
                    studentName={entry.fullName}
                    value={entry.status}
                    pending={pending[entry.annualStudentRecordId]}
                    disabled={false}
                    onChange={(status) => onStatus(entry, status)}
                  />
                ) : (
                  <Badge variant={entry.status === "absent" ? "destructive" : "secondary"}>{STATUS_LABELS[entry.status]}</Badge>
                )}
              </TableCell>
              <TableCell>
                <div className="flex flex-wrap items-center gap-1.5">
                  {entry.publishedStatus
                    ? <Badge variant="outline" className="gap-1.5"><span className={cn("size-1.5 rounded-full", STATUS_DOTS[entry.publishedStatus])} aria-hidden="true" />{STATUS_LABELS[entry.publishedStatus]}</Badge>
                    : <span className="text-muted-foreground" aria-label="Not finalized">—</span>}
                  {entry.correctionPending && <Badge variant="secondary">Correction pending</Badge>}
                </div>
              </TableCell>
              {noteSession && <TableCell className="pr-3">{!entry.archived && <AddNote compact reveal name={entry.fullName}
                target={{ studentId: entry.annualStudentRecordId, record: { kind: "session", ...noteSession } }} />}</TableCell>}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
    {pages > 1 && (
      <nav aria-label="Roster pages" className="flex items-center justify-between gap-3 border-t px-4 py-3 text-sm">
        <span className="tabular-nums text-muted-foreground" aria-live="polite">
          Showing {current * PAGE_SIZE + 1}–{current * PAGE_SIZE + shown.length} of {rows.length}
        </span>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon-sm" aria-label="Previous page" disabled={current === 0} onClick={() => setPage(current - 1)}><IconChevronLeft /></Button>
          <Button variant="outline" size="icon-sm" aria-label="Next page" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}><IconChevronRight /></Button>
        </div>
      </nav>
    )}
    </>
  );
}
