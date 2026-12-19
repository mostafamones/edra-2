
import type { ReactNode } from "react";

import { MarkingGuard } from "./guard";
import { FloatingSheet, FloatingSheetContent, FloatingSheetDescription, FloatingSheetHeader, FloatingSheetTitle } from "@/components/ui/floating-sheet";

type Row = { recordId: string; fullName: string; studentCode: string | null; groupName: string | null };

type Props<R extends Row> = {
  action?: (row: R) => ReactNode;
  student: R | null;
  onClose: () => void;
  /** The marks form of the student; call `onSaved` to close the sheet. */
  form: (row: R, api: { onSaved: () => void }) => ReactNode;
};

/** All of one student's parts and feedback, opened from the student list. */
export function StudentMarkSheet<R extends Row>({ student, onClose, form, action }: Props<R>) {
  return (
    <MarkingGuard>{(request) => <FloatingSheet open={student !== null} onOpenChange={(open) => { if (!open) request(onClose); }}>
      <FloatingSheetContent className="w-xl gap-0">
        {student && (
          <>
            <FloatingSheetHeader>
              {/* The page font: the heading font's fallback (Arial) would draw Arabic names before Noto Sans Arabic. */}
              <div className="flex items-center justify-between gap-2 pe-9"><FloatingSheetTitle className="text-lg font-semibold" style={{ fontFamily: "inherit" }}>{student.fullName}</FloatingSheetTitle>{action?.(student)}</div>
              <FloatingSheetDescription>{[student.studentCode, student.groupName].filter(Boolean).join(" · ") || "No code or group"}</FloatingSheetDescription>
            </FloatingSheetHeader>
            {form(student, { onSaved: onClose })}
          </>
        )}
      </FloatingSheetContent>
    </FloatingSheet>}</MarkingGuard>
  );
}
