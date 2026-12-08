import { useCallback, useState } from "react";

import { FloatingSheet, FloatingSheetContent, FloatingSheetDescription, FloatingSheetHeader, FloatingSheetTitle } from "@/components/ui/floating-sheet";
import type { AcademyEntry } from "@/modules/academies";
import type { Schedule, ScheduleSession, ScheduleSlot } from "../queries";
import type { ScheduleDraft } from "../validation";
import { DiscardChangesDialog } from "@/components/shared/discard-changes";
import { ScheduleForm, type FormStatus } from "./schedule-form";

type Props = {
  academy: AcademyEntry;
  /** The schedule being edited, "new" or a calendar draft to create one; null closes the sheet. */
  editing: { schedule: Schedule; slots: ScheduleSlot[]; sessions: ScheduleSession[] } | "new" | { draft: ScheduleDraft } | null;
  onClose: () => void;
};

/** Floating sheet that creates or edits a whole schedule. Saving blocks dismissal; unsaved edits ask first. */
export function ScheduleEditSheet({ academy, editing, onClose }: Props) {
  const existing = editing && editing !== "new" && "schedule" in editing ? editing : undefined;
  const draft = editing && editing !== "new" && "draft" in editing ? editing.draft : undefined;
  const [status, setStatus] = useState<FormStatus>({ dirty: false, saving: false });
  const [confirming, setConfirming] = useState(false);
  const onStatusChange = useCallback((next: FormStatus) => setStatus(next), []);

  function close() {
    setStatus({ dirty: false, saving: false });
    setConfirming(false);
    onClose();
  }

  function requestClose() {
    if (status.saving) return;
    if (status.dirty) setConfirming(true);
    else close();
  }

  return (
    <>
      <FloatingSheet open={Boolean(editing)} onOpenChange={(open) => { if (!open) requestClose(); }}>
        <FloatingSheetContent showCloseButton={!status.saving} className="w-xl gap-0" {...!existing && { "aria-describedby": undefined }}>
          <FloatingSheetHeader className="shrink-0 border-b px-6 py-5 pr-16">
            <FloatingSheetTitle className="text-xl">{existing ? "Edit schedule" : "Create schedule"}</FloatingSheetTitle>
            {existing && <FloatingSheetDescription className="wrap-break-words">{existing.schedule.title}</FloatingSheetDescription>}
          </FloatingSheetHeader>
          <div className="flex min-h-0 flex-1 flex-col">
            {editing && (
              <ScheduleForm
                key={existing?.schedule.id ?? "new"}
                academy={academy}
                schedule={existing?.schedule}
                slots={existing?.slots}
                sessions={existing?.sessions}
                draft={draft}
                variant="sheet"
                onSaved={close}
                onCancel={requestClose}
                onStatusChange={onStatusChange}
              />
            )}
          </div>
        </FloatingSheetContent>
      </FloatingSheet>
      <DiscardChangesDialog open={confirming} onOpenChange={setConfirming} onDiscard={close} description="Your edits to this schedule haven’t been saved and will be lost." />
    </>
  );
}
