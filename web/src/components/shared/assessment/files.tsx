import { useEffect, useMemo, useRef, useState } from "react";
import { IconFileText, IconFileUpload, IconPhoto } from "@/components/shared/icons";

import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

/** Signed preview URLs for one stored file: a resized transform (also converts HEIC) and the original for browser image types. */
export type FileThumbnail = { thumbnail: string | null; original: string | null };

const LOCAL_PREVIEW = new Set(["image/jpeg", "image/png", "image/webp"]);

/** The Written Work file grid shared by assignments and exams: an Add files card first, then one card per file. */
export function FileGrid({ label, addDisabled, onAdd, children }: { label: string; addDisabled?: boolean; onAdd: () => void; children?: React.ReactNode }) {
  return (
    <ul aria-label={label} className="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-3">
      <li>
        <button type="button" disabled={addDisabled} onClick={onAdd}
          className="flex h-40 w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed text-sm font-medium text-muted-foreground outline-none transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50">
          <IconFileUpload className="size-6" aria-hidden="true" />Add files
        </button>
      </li>
      {children}
    </ul>
  );
}

type CardProps = {
  name: string; mime: string;
  /** A file still on this device: browser image types preview from it directly. */
  file?: File;
  /** Signed preview URLs, tried in order; the type's icon shows when none loads. */
  previews?: string[];
  detail: React.ReactNode;
  /** 0–1 while uploading; the bar sits inside the card. */
  progress?: number;
  actions?: React.ReactNode;
};

/** A fixed-height file card with a photo preview when one loads, otherwise the file type's icon. */
export function FileCard({ name, mime, file, previews = [], detail, progress, actions }: CardProps) {
  const local = useObjectUrl(file && LOCAL_PREVIEW.has(mime) ? file : undefined);
  const candidates = local ? [local, ...previews] : previews;
  const [failed, setFailed] = useState(0);
  const src = candidates[failed];
  const Icon = mime === "application/pdf" ? IconFileText : IconPhoto;
  return (
    <li className="flex h-40 min-w-0 flex-col overflow-hidden rounded-lg border">
      <div className="flex min-h-0 flex-1 items-center justify-center bg-muted/50">
        {src
          ? <img key={src} src={src} alt="" className="size-full object-cover" onError={() => setFailed((count) => count + 1)} />
          : <Icon className="size-7 text-muted-foreground" aria-hidden="true" />}
      </div>
      <div className="flex shrink-0 flex-col gap-1.5 px-2.5 py-2">
        <div className="flex items-center gap-1">
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-sm font-medium" title={name}>{name}</span>
            <span className="truncate text-xs text-muted-foreground">{detail}</span>
          </div>
          {actions && <div className="flex shrink-0 items-center">{actions}</div>}
        </div>
        {progress !== undefined && <Progress value={progress * 100} aria-label={`Uploading ${name}`} className="h-1" />}
      </div>
    </li>
  );
}

/** An icon button on a file card, with its accessible label and a short-delay tooltip. */
export function FileAction({ label, tooltip, disabled, onClick, children }: { label: string; tooltip: string; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <TooltipProvider delayDuration={450}>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button type="button" variant="ghost" size="icon-sm" aria-label={label} disabled={disabled} onClick={onClick}>{children}</Button>
        </TooltipTrigger>
        <TooltipContent>{tooltip}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

/**
 * Preview URL candidates for accepted files, fetched once per file id. Signed URLs are short-lived; an
 * image that has loaded stays shown. `sign` returns null on failure, leaving the icon.
 */
export function useFileThumbnails(ids: string[], sign: (ids: string[]) => Promise<Record<string, FileThumbnail> | null>) {
  const [thumbnails, setThumbnails] = useState<Record<string, string[]>>({});
  const missing = ids.filter((id) => !(id in thumbnails)).slice(0, 20).join(",");
  const signer = useRef(sign);
  useEffect(() => { signer.current = sign; });
  useEffect(() => {
    if (!missing) return;
    let current = true;
    void signer.current(missing.split(",")).then((result) => {
      if (!current || !result) return;
      const next = Object.fromEntries(missing.split(",").map((id) => [id, [result[id]?.thumbnail, result[id]?.original].filter((url): url is string => !!url)]));
      setThumbnails((previous) => ({ ...previous, ...next }));
    }).catch(() => undefined);
    return () => { current = false; };
  }, [missing]);
  return thumbnails;
}

function useObjectUrl(file: File | undefined) {
  // One URL per File, released when the file changes or the card unmounts.
  const url = useMemo(() => file ? URL.createObjectURL(file) : undefined, [file]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  return url;
}
