import { useEffect, useRef, useState } from "react";
import { IconRefresh, IconTrash } from "@/components/shared/icons";
import { FileAction, FileCard, FileGrid } from "@/components/shared/assessment/files";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { WORK_FILE_ACCEPT, WORK_FILE_MAX_COUNT } from "@/modules/assignments/browser";

import { exemptFileInput } from "../../uploads/picker";

export type UploadRow = {
  id: string;
  name: string;
  mime?: string;
  size?: number;
  /** A file still on this device (previewed locally while it uploads). */
  local?: File;
  /** Signed preview URLs for an attached photo. */
  previews?: string[];
  status: "accepted" | "pending" | "uploading" | "failed" | "removing";
  progress?: number;
  problem?: string;
};

type Props = {
  rows: UploadRow[];
  children?: React.ReactNode;
  disabled: boolean;
  loading: boolean;
  error?: string;
  onChoose: (files: File[]) => void;
  onRetry: (id: string) => void;
  onRemove: (id: string) => void;
  onReload?: () => void;
};

const formatSize = (bytes: number) => bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** Files belong to the whole part, including when moving between its prompts. */
export function ExamUploads({ rows, children, disabled, loading, error, onChoose, onRetry, onRemove, onReload }: Props) {
  const [removing, setRemoving] = useState<string | null>(null);
  const selected = rows.find((row) => row.id === removing && row.status === "accepted");
  const input = useRef<HTMLInputElement>(null);
  const picker = useRef<(() => void) | null>(null);
  function endPicker() {
    picker.current?.();
    picker.current = null;
  }
  useEffect(() => endPicker, []);
  const cannotChoose = disabled || loading || !!(error && onReload) || rows.length >= WORK_FILE_MAX_COUNT;
  return (
    <section aria-label="Files for this part" className="flex min-w-0 flex-col gap-3">
      <input hidden ref={input} type="file" multiple accept={WORK_FILE_ACCEPT} aria-label="Files for this part"
        disabled={cannotChoose}
        onChange={(event) => {
          endPicker();
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          if (files.length) onChoose(files);
        }} />
      {children && <div className="flex flex-wrap items-center gap-3">{children}</div>}
      {error && <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">{error}
        {onReload && <Button type="button" size="sm" variant="outline" disabled={disabled || loading} onClick={onReload}>Refresh files</Button>}
      </div>}
      {loading && <p role="status" className="text-sm text-muted-foreground">Loading files…</p>}
      <FileGrid label="Files for this part" addDisabled={cannotChoose} onAdd={() => {
        endPicker();
        if (!input.current) return;
        picker.current = exemptFileInput(input.current);
        try { input.current.click(); } catch { endPicker(); }
      }}>
        {rows.map(({ id, name, mime, size, local, previews, status, progress = 0, problem }) => (
          <FileCard key={id} name={name} mime={mime ?? ""} file={local} previews={previews}
            progress={status === "uploading" ? progress : undefined}
            detail={<span role={problem ? "alert" : "status"} className={problem ? "text-destructive" : undefined}>
              {problem ?? (status === "accepted" ? size !== undefined && formatSize(size) : status === "pending" ? "Upload incomplete" : status === "removing" ? "Removing…"
                : status === "uploading" ? progress === 1 ? "Checking file…" : `Uploading ${Math.round(progress * 100)}%` : null)}
            </span>}
            actions={<>
              {(status === "pending" || status === "failed") && (
                <FileAction label={`${status === "pending" ? "Finish" : "Retry"} ${name}`} tooltip={status === "pending" ? "Finish" : "Retry"} disabled={disabled} onClick={() => onRetry(id)}>
                  <IconRefresh />
                </FileAction>
              )}
              {status !== "uploading" && status !== "removing" && (
                <FileAction label={`Remove ${name}`} tooltip="Remove" disabled={disabled} onClick={() => status === "accepted" ? setRemoving(id) : onRemove(id)}><IconTrash /></FileAction>
              )}
            </>} />
        ))}
      </FileGrid>
      <AlertDialog open={!!selected && !disabled} onOpenChange={(open) => { if (!open) setRemoving(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove file?</AlertDialogTitle>
            <AlertDialogDescription className="wrap-anywhere">{selected?.name} will be removed from this entire part.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={disabled || !selected} onClick={() => { if (selected) onRemove(selected.id); }}>Remove file</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
