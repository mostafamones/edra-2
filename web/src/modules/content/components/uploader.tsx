import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { RefreshIcon, Upload04Icon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { readTransfer, receiveTransfers, startTransfer, subscribeTransfers, transferKey } from "../transfers";
import { DOCUMENT_TYPES, type ContentItem } from "../types";

export type MaterialUpload = ReturnType<typeof useMaterialUpload>;
export { isVideo } from "../transfers";

/**
 * The lesson's upload: a video becomes an explanation and anything else a document; `parent` is where it was dropped.
 * The transfer itself lives outside the editor, so it keeps going while staff navigate elsewhere in the app.
 */
export function useMaterialUpload({ academyId, lessonId, onUploaded }: { academyId: string; lessonId: string; onUploaded: (item: ContentItem, parent?: ContentItem) => void }) {
  const key = transferKey(academyId, lessonId);
  const transfer = useSyncExternalStore(subscribeTransfers, () => readTransfer(key), () => null);
  const receiver = useRef(onUploaded);
  useEffect(() => { receiver.current = onUploaded; });
  useEffect(() => receiveTransfers(key, (item, parent) => receiver.current(item, parent)), [key]);
  const busy = transfer?.status === "uploading" || transfer?.status === "done";
  return {
    busy, progress: transfer?.progress ?? 0, error: transfer?.status === "failed" ? transfer.error : "",
    pending: transfer ? { file: transfer.file, id: transfer.id, parent: transfer.parent } : null,
    start: (file: File, parent?: ContentItem) => { if (!busy) startTransfer({ academyId, lessonId, file, parent }); },
    retry: () => { if (transfer?.status === "failed") startTransfer({ academyId, lessonId, file: transfer.file, parent: transfer.parent, id: transfer.id }); },
  };
}

/** A detached action tile under the material list. */
export const TILE = "group flex w-full items-center gap-3 rounded-lg bg-card px-3 py-3 text-start text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60";
export function TileIcon({ icon, active }: { icon: typeof Upload04Icon; active?: boolean }) {
  return <span className={`flex size-10 shrink-0 items-center justify-center rounded-lg transition-colors ${active ? "bg-primary/10" : "bg-muted"}`}><HugeiconsIcon icon={icon} strokeWidth={1.5} className="size-5" aria-hidden="true" /></span>;
}

/** Drop or browse for a video (explanation) or document; shows the upload's progress in place. */
export function MaterialUploader({ upload, disabled }: { upload: MaterialUpload; disabled: boolean }) {
  const [dragging, setDragging] = useState(false);
  const { busy, progress, error, pending } = upload;
  const pick = (file?: File) => { if (file && !disabled && !busy) upload.start(file); };
  return <div className="space-y-1.5">
    {busy ? <div role="status" className={`${TILE} hover:bg-card hover:text-muted-foreground`}>
      <TileIcon icon={Upload04Icon} />
      <div className="min-w-0 flex-1 space-y-1.5">
        <p className="flex items-center gap-1.5 text-sm text-foreground"><span dir="auto" className="min-w-0 truncate font-medium">{pending?.file.name}</span><span className="ms-auto shrink-0 text-xs text-muted-foreground tabular-nums">{progress < 100 ? `${progress}%` : "Finishing…"}</span></p>
        <Progress value={progress} className="h-1" />
      </div>
    </div>
    : <label onDragOver={event => { if (!event.dataTransfer.types.includes("Files")) return; event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)}
      onDrop={event => { event.preventDefault(); setDragging(false); pick(event.dataTransfer.files[0]); }}
      className={`${TILE} focus-within:ring-[3px] focus-within:ring-ring/50 ${disabled ? "pointer-events-none opacity-60" : dragging ? "cursor-copy bg-primary/5 text-primary" : "cursor-pointer"}`}>
      <TileIcon icon={Upload04Icon} active={dragging} />
      <span className="text-sm font-medium">{dragging ? "Drop to upload" : "Upload a video or document"}</span>
      <input aria-label="Upload video or document" type="file" className="sr-only" disabled={disabled} accept={["video/*", ...DOCUMENT_TYPES].join(",")} onChange={event => { pick(event.target.files?.[0]); event.target.value = ""; }} />
    </label>}
    {error && <div role="alert" className="flex flex-wrap items-center gap-2 px-2"><p className="text-sm text-destructive">{error}</p>{pending && <Button variant="ghost" size="sm" disabled={disabled} onClick={upload.retry}><HugeiconsIcon icon={RefreshIcon} strokeWidth={1.5} aria-hidden="true" />Retry</Button>}</div>}
  </div>;
}
