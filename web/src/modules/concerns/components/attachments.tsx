import { useRef, useState, type ComponentProps } from "react";
import { cn } from "cn";
import { Cancel01Icon, Download01Icon, File01Icon, ReplyIcon, Pdf01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import type { ConcernAttachment } from "../contracts";
import { concernMediaUrl, formatBytes } from "../media";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ConcernIconButton } from "./icon-button";
import { ConcernVoicePlayer } from "./voice";

/** A live message's media. URLs are same-origin and recheck access on every request. */
export function ConcernAttachments({ attachments, academyId, concernId, onReply }: { attachments: ConcernAttachment[]; academyId: string; concernId: string; onReply?: () => void }) {
  if (!attachments.length) return null;
  if (attachments.every(attachment => attachment.kind === "voice")) return <div role="group" aria-label="Voice message" className="space-y-2">
    {attachments.map(attachment => <ConcernVoicePlayer key={attachment.id} src={concernMediaUrl(academyId, concernId, attachment.id)} durationSeconds={attachment.durationSeconds} downloadUrl={concernMediaUrl(academyId, concernId, attachment.id, true)} />)}
  </div>;
  return <ul className="mt-2 space-y-2" aria-label="Attachments">
    {attachments.map((attachment) => <li key={attachment.id} className="min-w-0">
      <ConcernAttachmentItem attachment={attachment} url={concernMediaUrl(academyId, concernId, attachment.id)} download={concernMediaUrl(academyId, concernId, attachment.id, true)} onReply={onReply} />
    </li>)}
  </ul>;
}

function ConcernAttachmentItem({ attachment, url, download, onReply }: { attachment: ConcernAttachment; url: string; download: string; onReply?: () => void }) {
  const [broken, setBroken] = useState(false);
  const [open, setOpen] = useState(false);
  const replying = useRef(false);
  if (attachment.kind === "voice") return <ConcernVoicePlayer src={url} durationSeconds={attachment.durationSeconds} downloadUrl={download} />;
  // The server labels a file image/* only after proving the bytes are a safe inline image type.
  if (attachment.contentType.startsWith("image/") && !broken) {
    return <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><button type="button" className="inline-block max-w-full cursor-zoom-in rounded-md focus-visible:outline-2 focus-visible:outline-ring">
        <LoadingImage src={url} alt={attachment.name} loading="lazy" decoding="async" placeholder="h-40 w-56" className="max-h-56 max-w-full rounded-md border object-contain" onError={() => setBroken(true)} />
      </button></DialogTrigger>
      <DialogContent aria-describedby={undefined} showCloseButton={false} className="w-auto max-w-[calc(100vw-2rem)] p-0 sm:max-w-[calc(100vw-4rem)]"
        onOpenAutoFocus={(event) => { event.preventDefault(); (event.currentTarget as HTMLElement).focus(); }}
        onCloseAutoFocus={(event) => { if (!replying.current) return; replying.current = false; event.preventDefault(); document.getElementById("concern-message")?.focus(); }}>
        <DialogTitle className="sr-only">{attachment.name}</DialogTitle>
        <LoadingImage src={url} alt={attachment.name} decoding="async" placeholder="h-[60vh] w-[min(48rem,calc(100vw-2rem))]" className="mx-auto max-h-[85vh] max-w-full rounded-lg object-contain" />
        <div className="absolute end-2 top-2 flex items-center gap-0.5 rounded-md border border-white/10 bg-black/60 p-0.5 text-white shadow-xs backdrop-blur-md [&_button]:text-white [&_a]:text-white [&_button:hover]:bg-white/15 [&_a:hover]:bg-white/15">
          {onReply && <ConcernIconButton label="Reply" icon={ReplyIcon} onClick={() => { replying.current = true; onReply(); setOpen(false); }} />}
          <Tooltip delayDuration={500}><TooltipTrigger asChild><Button asChild size="icon-sm" variant="ghost"><a href={download} aria-label="Download">
            <HugeiconsIcon icon={Download01Icon} strokeWidth={1.5} aria-hidden="true" /></a></Button></TooltipTrigger><TooltipContent>Download</TooltipContent></Tooltip>
          <DialogClose asChild><Button type="button" size="icon-sm" variant="ghost" aria-label="Close"><HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.5} aria-hidden="true" /></Button></DialogClose>
        </div>
      </DialogContent>
    </Dialog>;
  }
  const pdf = attachment.contentType === "application/pdf";
  return <div className="flex min-w-0 items-center gap-2 rounded-lg border px-2 py-1.5">
    <HugeiconsIcon icon={pdf ? Pdf01Icon : File01Icon} strokeWidth={1.5} className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
    <span className="min-w-0 flex-1"><span className="block truncate text-sm" dir="auto" title={attachment.name}>{attachment.name}</span>
      <span className="block text-xs text-muted-foreground">{broken ? "Preview unavailable" : formatBytes(attachment.bytes)}</span></span>
    {pdf && <Button asChild size="sm" variant="ghost"><a href={url} target="_blank" rel="noopener noreferrer">Open</a></Button>}
    <Tooltip><TooltipTrigger asChild><Button asChild size="icon-sm" variant="ghost"><a href={download} aria-label={`Download ${attachment.name}`}>
      <HugeiconsIcon icon={Download01Icon} strokeWidth={1.5} aria-hidden="true" /></a></Button></TooltipTrigger><TooltipContent>Download</TooltipContent></Tooltip>
  </div>;
}

/** Holds a photo-sized skeleton box until the image bytes arrive, instead of a zero-size dot. */
function LoadingImage({ placeholder, className, onLoad, ...props }: ComponentProps<"img"> & { placeholder: string }) {
  const [loaded, setLoaded] = useState(false);
  // A cached image can finish before React attaches onLoad.
  return <img loading="lazy" decoding="async" {...props} ref={(node) => { if (node?.complete && node.naturalWidth) setLoaded(true); }}
    onLoad={(event) => { setLoaded(true); onLoad?.(event); }}
    className={cn(className, !loaded && cn(placeholder, "animate-pulse bg-muted text-transparent"))} />;
}
