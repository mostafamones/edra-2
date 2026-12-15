import { RecordIcon } from "@/components/shared/records/icon";
import { RECORD_KIND_LABELS, recordKey } from "@/components/shared/records/model";

import type { NoteRecord } from "../validation";

/** Records attached to an announcement as recipients see them: the label saved with it and its kind, never a staff link. */
export function NoteRecords({ records }: { records: NoteRecord[] }) {
  if (!records.length) return null;
  return (
    <ul aria-label="Attached records" className="flex flex-col gap-1.5">
      {records.map((record) => (
        <li key={recordKey(record)} className="flex min-w-0 items-center gap-2.5 rounded-lg border bg-muted/40 p-2">
          <RecordIcon record={record} />
          <span className="min-w-0 flex-1">
            <span dir="auto" className="block truncate text-sm font-medium">{record.label}</span>
            <span className="block truncate text-xs text-muted-foreground">{RECORD_KIND_LABELS[record.kind]}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
