import { Attachment01Icon, File01Icon, Image01Icon, Mic01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { ConcernAttachment } from "../contracts";
import { concernAttachmentsLabel, concernMediaLabel } from "../media";
import type { ConcernMediaSummary } from "../validation";

const ICONS = { voice: Mic01Icon, image: Image01Icon, document: File01Icon, mixed: Attachment01Icon };

/** Icon beside the media's name. `attachments` names the real types; without them the server's summary only says attachment or voice note. */
export function MediaMarker({ media, attachments }: { media: ConcernMediaSummary; attachments?: ConcernAttachment[] }) {
  if (!media) return null;
  const named = attachments?.length ? concernAttachmentsLabel(attachments) : null;
  return <span className="flex shrink-0 items-center gap-1"><HugeiconsIcon icon={ICONS[named?.kind ?? (media.voice ? "voice" : "mixed")]} strokeWidth={1.5} className="size-3.5" aria-hidden="true" />{named?.label ?? concernMediaLabel(media)}</span>;
}

/** Quoted message preview: its text, then the media marker whenever it carries media. */
export function QuotedText({ deleted, body, media, attachments }: { deleted: boolean; body: string | null; media: ConcernMediaSummary; attachments?: ConcernAttachment[] }) {
  if (deleted) return <span className="line-clamp-2 break-words">Message deleted</span>;
  return <span className="flex min-w-0 items-center gap-1.5">
    {body && <span className="line-clamp-2 min-w-0 break-words" dir="auto">{body}</span>}
    <MediaMarker media={media} attachments={attachments} />
  </span>;
}
