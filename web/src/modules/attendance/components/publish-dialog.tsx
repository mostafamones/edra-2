import { newUuid } from "@/lib/uuid";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { IconCheck, IconUserX } from "@/components/shared/icons";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useAcademyScope } from "@/modules/auth";
import { ContentTaughtReview, taughtRootKey } from "@/modules/content";
import { markRemainingAbsent, publishReviewedAttendance } from "../actions";
import { attendanceQueryKey } from "../queries";
import { invalidateStudentProgress } from "@/modules/students/contract";
import type { AttendanceSheet } from "../types";
import { INPUT_STATUSES, STATUS_DOTS, statusName } from "./labels";
import { StatusBar } from "./overview";

type Props = {
  sheet: AttendanceSheet;
  /** Expected students still untracked that this user may mark absent; 0 hides the action. */
  untracked: number;
  onClose: () => void;
};

const RETRYABLE = new Set(["unavailable", "throttled"]);

/**
 * Reviews and finalizes the attendance revision shown when the dialog opened. Mount it only while
 * open. If anyone saves in the meantime, finalizing that review is rejected as stale and the dialog
 * asks for a fresh review of the latest values. Choosing to mark the untracked absent only takes
 * effect on Finalize: it saves against the reviewed revision first, then finalizes the revision it
 * produced, so our own change never asks for a second review.
 */
export function PublishDialog({ sheet, untracked, onClose }: Props) {
  const queryClient = useQueryClient();
  const isCurrentAcademy = useAcademyScope();
  const [busy, setBusy] = useState(false);
  const [markUntracked, setMarkUntracked] = useState(false);
  const [error, setError] = useState("");
  const [reviewed, setReviewed] = useState(sheet.revision);
  const [key, setKey] = useState(() => newUuid());
  const [absentKey, setAbsentKey] = useState(() => newUuid());
  const [stale, setStale] = useState(false);
  const changedSinceReview = stale || sheet.revision !== reviewed;
  const academyId = sheet.session.academyId;
  const correction = sheet.publicationCount > 0;
  const changes = sheet.entries.filter((entry) => entry.correctionPending).length;
  const marking = markUntracked && untracked > 0;
  // Preview the counts as they will be finalized.
  const counts = marking
    ? { ...sheet.counts, absent: sheet.counts.absent + untracked, unknown: sheet.counts.unknown - untracked }
    : sheet.counts;

  async function finalize() {
    if (busy) return;
    setError(""); setBusy(true);
    try {
      let revision = reviewed;
      if (marking) {
        const marked = await markRemainingAbsent({ academyId, sessionId: sheet.session.id, expectedRevision: reviewed, idempotencyKey: absentKey });
        if (!isCurrentAcademy(academyId)) return;
        if (!marked.ok) {
          setError(marked.message);
          // A definitive rejection ends this command; an uncertain one keeps it for Retry.
          if (!RETRYABLE.has(marked.code)) setAbsentKey(newUuid());
          return;
        }
        if (marked.outcome === "stale") { setStale(true); return; }
        // Saved: the review now covers the revision our own change produced.
        revision = marked.revision;
        setReviewed(revision); setMarkUntracked(false); setAbsentKey(newUuid());
      }
      // One key per reviewed revision, reused if the same review is retried.
      const result = await publishReviewedAttendance({
        academyId, sessionId: sheet.session.id, expectedRevision: revision, idempotencyKey: key,
      });
      if (!isCurrentAcademy(academyId)) return;
      if (!result.ok) { setError(result.message); return; }
      toast.success(result.outcome === "published"
        ? correction ? "Corrections finalized." : "Attendance finalized."
        : "Attendance was already up to date.");
      onClose();
    } catch {
      if (isCurrentAcademy(academyId)) setError("Could not finalize. Check your connection and try again.");
    } finally {
      setBusy(false);
      await queryClient.invalidateQueries({ queryKey: attendanceQueryKey(academyId, sheet.session.id) });
      await queryClient.invalidateQueries({ queryKey: taughtRootKey(academyId, sheet.session.id) });
      await invalidateStudentProgress(queryClient, academyId, sheet.entries.map(entry => entry.annualStudentRecordId));
    }
  }

  function reviewLatest() {
    setReviewed(sheet.revision);
    setKey(newUuid());
    setAbsentKey(newUuid());
    setStale(false);
    setError("");
  }

  return (
    <Dialog open onOpenChange={(next) => { if (!next && !busy) onClose(); }}>
      <DialogContent className="gap-5 sm:max-w-lg" showCloseButton={!busy} aria-describedby={undefined}
        // Focus the dialog itself, not its first button, so no tooltip opens on arrival.
        onOpenAutoFocus={(event) => { event.preventDefault(); (event.currentTarget as HTMLElement).focus(); }}>
        <DialogHeader>
          <DialogTitle>{correction ? "Finalize corrections" : "Finalize attendance"}</DialogTitle>
        </DialogHeader>

        <div className="flex flex-col gap-3">
          <ul aria-label="Status counts" className="grid grid-cols-5 divide-x rounded-lg border text-sm">
            {INPUT_STATUSES.map((status) => (
              <li key={status} className="flex min-w-0 flex-col gap-0.5 px-3 py-2">
                <span className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
                  <span className={cn("size-1.5 shrink-0 rounded-full", STATUS_DOTS[status])} aria-hidden="true" />{statusName(status)}
                </span>
                <span className="font-semibold tabular-nums">{counts[status]}</span>
              </li>
            ))}
          </ul>
          <StatusBar counts={counts} />
        </div>

        {correction && (
          <p className="text-sm text-muted-foreground">
            {changes} {changes === 1 ? "student has" : "students have"} a change since the last finalize.
          </p>
        )}

        {untracked > 0 && (
          <div className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
            <span className="text-sm">
              <span className="font-semibold tabular-nums">{untracked}</span> untracked {untracked === 1 ? "student" : "students"}
            </span>
            <Tooltip delayDuration={500}>
              <TooltipTrigger asChild>
                <Button size="sm" variant={markUntracked ? "secondary" : "outline"} aria-pressed={markUntracked}
                  className={cn(!markUntracked && "text-destructive hover:text-destructive")} disabled={busy || changedSinceReview}
                  onClick={() => setMarkUntracked(!markUntracked)}>
                  {markUntracked ? <IconCheck /> : <IconUserX />}{markUntracked ? "Marked absent" : "Mark absent"}
                </Button>
              </TooltipTrigger>
              <TooltipContent>{markUntracked ? "Saved when you finalize. Click to undo." : "Mark them absent when you finalize"}</TooltipContent>
            </Tooltip>
          </div>
        )}

        <ContentTaughtReview academyId={academyId} sessionId={sheet.session.id} correction={correction} />

        {changedSinceReview && (
          <p role="status" className="text-sm text-muted-foreground">
            Attendance changed while you were reviewing. The counts above are the latest values.
          </p>
        )}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>Cancel</Button>
          {changedSinceReview ? (
            <Button onClick={reviewLatest} disabled={busy}>I’ve reviewed the latest</Button>
          ) : (
            <Button onClick={() => void finalize()} disabled={busy}>{busy ? "Finalizing…" : "Finalize"}</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
