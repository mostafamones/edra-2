import { newUuid } from "@/lib/uuid";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { IconChecklist, IconLoader2, IconUserX } from "@/components/shared/icons";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { useAcademyScope } from "@/modules/auth";
import { ContentTaughtReview, taughtRootKey } from "@/modules/content";
import { markRemainingAbsent, publishReviewedAttendance } from "../actions";
import { attendanceQueryKey } from "../queries";
import type { AttendanceSheet } from "../types";
import { INPUT_STATUSES, STATUS_DOTS, statusName } from "./labels";
import { AttendanceOverview } from "./overview";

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
 * asks for a fresh review of the latest values. Marking the untracked absent from here counts as
 * reviewed, because it is checked against the same revision.
 */
export function PublishDialog({ sheet, untracked, onClose }: Props) {
  const queryClient = useQueryClient();
  const isCurrentAcademy = useAcademyScope();
  const [busy, setBusy] = useState<"publish" | "absent" | null>(null);
  const [error, setError] = useState("");
  const [reviewed, setReviewed] = useState(sheet.revision);
  const [key, setKey] = useState(() => newUuid());
  const [absentKey, setAbsentKey] = useState(() => newUuid());
  const [stale, setStale] = useState(false);
  const changedSinceReview = stale || sheet.revision !== reviewed;
  const academyId = sheet.session.academyId;
  const correction = sheet.publicationCount > 0;
  const changes = sheet.entries.filter((entry) => entry.correctionPending).length;

  async function publish() {
    if (busy) return;
    setError(""); setBusy("publish");
    try {
      // One key per reviewed revision, reused if the same review is retried.
      const result = await publishReviewedAttendance({
        academyId, sessionId: sheet.session.id, expectedRevision: reviewed, idempotencyKey: key,
      });
      await queryClient.invalidateQueries({ queryKey: attendanceQueryKey(academyId, sheet.session.id) });
      await queryClient.invalidateQueries({ queryKey: taughtRootKey(academyId, sheet.session.id) });
      if (!isCurrentAcademy(academyId)) return;
      if (!result.ok) { setError(result.message); return; }
      toast.success(result.outcome === "published"
        ? correction ? "Corrections finalized." : "Attendance finalized."
        : "Attendance was already up to date.");
      onClose();
    } catch {
      if (isCurrentAcademy(academyId)) setError("Could not finalize. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  }

  async function markAbsent() {
    if (busy) return;
    setError(""); setBusy("absent");
    try {
      const result = await markRemainingAbsent({ academyId, sessionId: sheet.session.id, expectedRevision: reviewed, idempotencyKey: absentKey });
      await queryClient.invalidateQueries({ queryKey: attendanceQueryKey(academyId, sheet.session.id) });
      if (!isCurrentAcademy(academyId)) return;
      if (!result.ok) {
        setError(result.message);
        // A definitive rejection ends this command; an uncertain one keeps it for Retry.
        if (!RETRYABLE.has(result.code)) setAbsentKey(newUuid());
        return;
      }
      if (result.outcome === "stale") { setStale(true); return; }
      // Our own change moved the sheet forward; the new revision is what this review now covers.
      setReviewed(result.revision); setKey(newUuid()); setAbsentKey(newUuid());
      toast.success(`${result.changed} ${result.changed === 1 ? "student" : "students"} marked absent.`);
    } catch {
      if (isCurrentAcademy(academyId)) setError("Could not save. Check your connection and try again.");
    } finally {
      setBusy(null);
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
      <DialogContent className="gap-5 sm:max-w-lg" showCloseButton={!busy} aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{correction ? "Finalize corrections" : "Finalize attendance"}</DialogTitle>
        </DialogHeader>

        <AttendanceOverview counts={sheet.counts} />

        <ul aria-label="Status counts" className="grid grid-cols-5 divide-x rounded-lg border text-sm">
          {INPUT_STATUSES.map((status) => (
            <li key={status} className="flex min-w-0 flex-col gap-0.5 px-3 py-2">
              <span className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
                <span className={cn("size-1.5 shrink-0 rounded-full", STATUS_DOTS[status])} aria-hidden="true" />{statusName(status)}
              </span>
              <span className="font-semibold tabular-nums">{sheet.counts[status]}</span>
            </li>
          ))}
        </ul>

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
            <Button size="sm" variant="outline" className="text-destructive hover:text-destructive" disabled={busy !== null || changedSinceReview} onClick={() => void markAbsent()}>
              {busy === "absent" ? <IconLoader2 className="animate-spin" /> : <IconUserX />}Mark absent
            </Button>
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
          <Button variant="outline" disabled={busy !== null} onClick={onClose}>Cancel</Button>
          {changedSinceReview ? (
            <Button onClick={reviewLatest} disabled={busy !== null}>I’ve reviewed the latest</Button>
          ) : (
            <Button onClick={() => void publish()} disabled={busy !== null}>
              {busy === "publish" ? <IconLoader2 className="animate-spin" /> : <IconChecklist />}
              {busy === "publish" ? "Finalizing…" : "Finalize"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
