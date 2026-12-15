import { Attachment01Icon, File01Icon, Image01Icon, Link01Icon, Mic01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { ConcernAttachment } from "../contracts";
import { concernAttachmentsLabel, concernMediaLabel } from "../media";
import type { ConcernMediaSummary } from "../validation";
import { mentionText, type MentionPerson } from "./body";

const ICONS = { voice: Mic01Icon, image: Image01Icon, document: File01Icon, mixed: Attachment01Icon, record: Link01Icon };

/** Icon beside the media's name. `attachments` names the real types; without them the server's summary only says attachment or voice note. A message with records only says record. */
export function MediaMarker({ media, attachments }: { media: ConcernMediaSummary; attachments?: ConcernAttachment[] }) {
  if (!media) return null;
  const named = attachments?.length ? concernAttachmentsLabel(attachments) : null;
  return <span className="flex shrink-0 items-center gap-1"><HugeiconsIcon icon={ICONS[named?.kind ?? (media.voice ? "voice" : media.count === 0 ? "record" : "mixed")]} strokeWidth={1.5} className="size-3.5" aria-hidden="true" />{named?.label ?? concernMediaLabel(media)}</span>;
}

/** Quoted message preview: its text, then the media marker whenever it carries media. */
export function QuotedText({ deleted, body, media, attachments, people, single = false }: { deleted: boolean; body: string | null; media: ConcernMediaSummary; attachments?: ConcernAttachment[]; people: MentionPerson[]; single?: boolean }) {
  const clamp = single ? "truncate" : "line-clamp-2 break-words";
  if (deleted) return <span className={clamp}>Message deleted</span>;
  return <span className="flex min-w-0 items-center gap-1.5">
    {body && <span className={`min-w-0 ${clamp}`} dir="auto">{mentionText(body, people)}</span>}
    <MediaMarker media={media} attachments={attachments} />
  </span>;
}
