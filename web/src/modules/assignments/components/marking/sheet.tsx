import { AddNote } from "@/modules/notes";
import { MarkingSheet } from "@/components/shared/assessment/marking/sheet";
import { formatScore } from "@/lib/score";
import { useMarks } from "../../hooks/use-marks";
import type { Assignment, StudentWork } from "../../types";
import { AssignmentMarks } from "./form";

const STATE_LABELS: Record<StudentWork["marking"], string> = { unmarked: "Not marked", partial: "Partly marked", complete: "Marked" };

/** The marking flow of the assignment, on the shared sheet. */
export function AssignmentMarking({ assignment, embedded, selectedStudent }: {
  assignment: Assignment;
  embedded?: (action: () => void) => void;
  selectedStudent?: { id: string; seq: number } | null;
}) {
  const { query, replace } = useMarks(assignment);
  return (
    <MarkingSheet
      action={row => <AddNote target={{ studentId: row.recordId, record: { kind: "assignment", id: assignment.id, label: assignment.title } }} />}
      embedded={embedded}
      selectedStudent={selectedStudent}
      roster={{ isPending: query.isPending, isError: query.isError, rows: query.data?.students ?? [] }}
      summary={(row) => (row.total === null ? STATE_LABELS[row.marking] : `${formatScore(row.total)} / ${formatScore(assignment.maxScore)}`)}
      form={(student, { onSaved }) => (
        <AssignmentMarks key={student.recordId} assignment={assignment} student={student} onChanged={replace} onSaved={onSaved} />
      )}
    />
  );
}
