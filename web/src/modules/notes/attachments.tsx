import { HugeiconsIcon } from "@hugeicons/react";
import { RECORD_KIND_ICONS, RECORD_KIND_LABELS, type RecordKind } from "@/components/shared/records/model";

type Attachment = { kind: RecordKind; label: string | null };

export function SharedAttachments({ records }: { records: Attachment[] }) {
  return records.map((record, index) => <SharedAttachment key={index} record={record} />);
}

/** Shared audiences receive a frozen title and type, with no staff links. */
export function SharedAttachment({ record, inline }: { record: Attachment; inline?: boolean }) {
  return <div className={`flex items-center gap-2.5 text-sm ${inline ? "" : "rounded-lg border p-2"}`}>
    <span className={inline ? "grid size-8 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground" : undefined}>
      <HugeiconsIcon icon={RECORD_KIND_ICONS[record.kind]} strokeWidth={1.5} size={inline ? 16 : 18} aria-hidden="true" />
    </span>
    <div className="min-w-0"><p className="font-medium wrap-anywhere" dir="auto">{record.label}</p>
      <p className="text-xs text-muted-foreground">{RECORD_KIND_LABELS[record.kind]}</p></div>
  </div>;
}
