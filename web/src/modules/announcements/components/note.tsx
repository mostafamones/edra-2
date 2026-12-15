import type { ReactNode } from "react";

import { ArtworkArt } from "@/components/shared/artwork/art";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { formatAcademyDateTime } from "@/lib/academy-time";
import { AcademyIcon } from "@/modules/navigation";

import type { AnnouncementNote, ReactionSummary } from "../validation";
import { ClassRow } from "./class-row";
import { ReactionBar } from "./reactions";

export const initials = (name: string | null | undefined) =>
  (name ?? "").split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "E";

/** Plain text with its paragraphs and line breaks kept; never rendered as HTML. */
export function NoteBody({ body }: { body: string }) {
  return (
    <div dir="auto" className="flex flex-col gap-3 text-[15px] leading-relaxed">
      {body.split(/\n{2,}/).map((paragraph, index) => <p key={index} className="whitespace-pre-line break-words">{paragraph}</p>)}
    </div>
  );
}

/**
 * The shared-note presentation of one announcement, as students and parents see it: academy banner, the viewer's
 * own grade or group, author, publication time, title, body, reactions and the linked class. Staff previews use it
 * read-only. It never shows the audience or other recipients.
 */
export function AnnouncementNoteView({ note, reactions = { reactions: [], myReaction: null }, onReact, reacting, classHref, footer }: {
  note: Pick<AnnouncementNote, "academy" | "context" | "publishedAt" | "editedAt" | "title" | "body" | "class"> & {
    author: AnnouncementNote["author"] & { avatarUrl?: string | null };
  };
  reactions?: ReactionSummary;
  onReact?: (emoji: string | null) => void;
  reacting?: boolean;
  classHref?: string | null;
  footer?: ReactNode;
}) {
  const context = [note.context?.level, note.context?.group].filter(Boolean).join(" · ");
  return (
    <article className="flex flex-col gap-4">
      <ArtworkArt artwork={note.academy.bannerArtwork} color={note.academy.bannerColor} className="flex h-24 items-end rounded-xl p-3">
        <span className="flex min-w-0 items-center gap-2 rounded-full bg-black/25 py-1 ps-1 pe-3 text-white backdrop-blur-sm">
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-white/20"><AcademyIcon icon={note.academy.icon ?? undefined} className="size-3.5" /></span>
          <span dir="auto" className="truncate text-xs font-medium">{note.academy.name}</span>
        </span>
      </ArtworkArt>
      {context && <p dir="auto" className="text-xs font-medium text-muted-foreground">{context}</p>}
      <div className="flex items-center gap-2.5">
        <Avatar className="size-9"><AvatarImage src={note.author.avatarUrl ?? undefined} alt="" /><AvatarFallback className="text-xs">{initials(note.author.name)}</AvatarFallback></Avatar>
        <div className="flex min-w-0 flex-col">
          <span dir="auto" className="truncate text-sm font-medium">{note.author.name ?? "Staff"}</span>
          <span className="text-xs text-muted-foreground tabular-nums">
            {formatAcademyDateTime(note.publishedAt)}{note.editedAt && <> · Edited</>}
          </span>
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <h2 dir="auto" className="font-heading text-xl leading-snug font-semibold tracking-tight break-words">{note.title}</h2>
        <NoteBody body={note.body} />
      </div>
      {(reactions.reactions.length > 0 || onReact) && <ReactionBar summary={reactions} onReact={onReact} pending={reacting} />}
      {note.class && <ClassRow linked={note.class} href={classHref} />}
      {footer}
    </article>
  );
}
