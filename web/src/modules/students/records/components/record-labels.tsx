import type { AcademyEntry } from "@/modules/academies";
import { RecordLabels } from "@/modules/labels";
import { useStudentLabels } from "../use-labels";

type Props = { academy: AcademyEntry; recordId: string; labelIds: string[]; compact?: boolean };

export function StudentRecordLabels({ academy, recordId, labelIds, compact }: Props) {
  const { applyToRecord, definitionChanges } = useStudentLabels(academy.id);
  return <RecordLabels academy={academy} domain="students" labelIds={labelIds} compact={compact}
    onApply={(labelId, applied) => void applyToRecord(recordId, labelId, applied)} {...definitionChanges} />;
}
