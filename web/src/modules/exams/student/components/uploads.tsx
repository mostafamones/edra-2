import { useEffect, useRef, useState } from "react";
import { IconFileUpload, IconRefresh, IconTrash } from "@/components/shared/icons";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { WORK_FILE_ACCEPT, WORK_FILE_MAX_COUNT } from "@/modules/assignments/browser";

import { exemptFileInput } from "../../uploads/picker";

export type UploadRow = {
  id: string;
  name: string;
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
      <div className="flex flex-wrap items-center gap-3">
        <input hidden ref={input} type="file" multiple accept={WORK_FILE_ACCEPT} aria-label="Files for this part"
          disabled={cannotChoose}
          onChange={(event) => {
            endPicker();
            const files = Array.from(event.target.files ?? []);
            event.target.value = "";
            if (files.length) onChoose(files);
          }} />
        <Button type="button" variant="outline" disabled={cannotChoose} onClick={() => {
          endPicker();
          if (!input.current) return;
          picker.current = exemptFileInput(input.current);
          try { input.current.click(); } catch { endPicker(); }
        }}>
          <IconFileUpload aria-hidden="true" />Add files
        </Button>
        {children}
        <span className="text-sm text-muted-foreground" role="status">{loading ? "Loading files…" : `${rows.length} of ${WORK_FILE_MAX_COUNT} files for this part`}</span>
      </div>
      {error && <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">{error}
        {onReload && <Button type="button" size="sm" variant="outline" disabled={disabled || loading} onClick={onReload}>Refresh files</Button>}
      </div>}
      {rows.length > 0 && <ul className="flex flex-col gap-2">
        {rows.map(({ id, name, status, progress = 0, problem }) => (
          <li key={id} className="grid min-w-0 gap-2 rounded-md border p-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1 truncate" title={name}>{name}</span>
              <span role="status" className="text-muted-foreground">{status === "accepted" ? "Attached" : status === "pending" ? "Upload incomplete" :
                status === "removing" ? "Removing…" : status === "uploading" ? progress === 1 ? "Checking file…" : `Uploading ${Math.round(progress * 100)}%` : null}</span>
              {(status === "pending" || status === "failed") && <Button type="button" variant="outline" size="sm" disabled={disabled} aria-label={`${status === "pending" ? "Finish" : "Retry"} ${name}`} onClick={() => onRetry(id)}>
                <IconRefresh aria-hidden="true" />{status === "pending" ? "Finish" : "Retry"}
              </Button>}
              {status !== "uploading" && status !== "removing" && <Button type="button" variant="ghost" size="sm" disabled={disabled} aria-label={`Remove ${name}`} onClick={() => status === "accepted" ? setRemoving(id) : onRemove(id)}>
                <IconTrash aria-hidden="true" />Remove
              </Button>}
            </div>
            {status === "uploading" && <Progress value={progress * 100} aria-label={`Uploading ${name}`} />}
            {problem && <p role="alert" className="text-destructive">{problem}</p>}
          </li>
        ))}
      </ul>}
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
