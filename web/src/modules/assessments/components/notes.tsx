import { AcademicNotes } from "@/modules/notes";
import type { AssessmentDetails } from "../details";

export function AssessmentNotes({ academyId, details, compact }: { academyId: string; details: AssessmentDetails; compact?: boolean }) {
  const { type, value } = details;
  return <AcademicNotes variant="popover" compact={compact} source={{ kind: type, academyId, id: value.id }}
    addTarget={value.yearOpen && !value.archivedAt ? { record: { kind: type, id: value.id, label: value.title } } : undefined} />;
}
