import { useCallback, useState } from "react";

import { FloatingSheet, FloatingSheetContent, FloatingSheetDescription, FloatingSheetHeader, FloatingSheetTitle } from "@/components/ui/floating-sheet";
import type { AcademyEntry } from "@/modules/academies";
import type { Schedule, ScheduleSession, ScheduleSlot } from "../queries";
import { DiscardDialog } from "./discard-dialog";
import { ScheduleForm, type FormStatus } from "./schedule-form";

type Props = {
  academy: AcademyEntry;
  /** The schedule being edited; null closes the sheet. */
  editing: { schedule: Schedule; slots: ScheduleSlot[]; sessions: ScheduleSession[] } | null;
  onClose: () => void;
};

/** Floating sheet that edits a whole schedule. Saving blocks dismissal; unsaved edits ask first. */
export function ScheduleEditSheet({ academy, editing, onClose }: Props) {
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
        <FloatingSheetContent showCloseButton={!status.saving} className="w-xl gap-0">
          <FloatingSheetHeader className="shrink-0 border-b px-6 py-5 pr-16">
            <FloatingSheetTitle className="text-xl">Edit schedule</FloatingSheetTitle>
            <FloatingSheetDescription className="wrap-break-words">{editing?.schedule.title}</FloatingSheetDescription>
          </FloatingSheetHeader>
          <div className="flex min-h-0 flex-1 flex-col">
            {editing && (
              <ScheduleForm
                key={editing.schedule.id}
                academy={academy}
                schedule={editing.schedule}
                slots={editing.slots}
                sessions={editing.sessions}
                variant="sheet"
                onSaved={close}
                onCancel={requestClose}
                onStatusChange={onStatusChange}
              />
            )}
          </div>
        </FloatingSheetContent>
      </FloatingSheet>
      <DiscardDialog open={confirming} onOpenChange={setConfirming} onDiscard={close} />
    </>
  );
}
