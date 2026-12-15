import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { HugeiconsIcon } from "@hugeicons/react";
import { Megaphone01Icon } from "@hugeicons/core-free-icons";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";

import type { AnnouncementResult } from "../errors";
import type { AnnouncementNote, OpenedNote, ReactionSummary } from "../validation";
import { AnnouncementNoteView } from "./note";

/**
 * The recipient's announcement in a dialog: centered on wide screens, the whole screen on narrow ones. Opening reads
 * it through `open` (which marks it read for an authorized recipient; the staff preview passes a read-only reader).
 * A withdrawn or unavailable announcement shows that state instead of content. Nothing is kept after closing.
 */
export function NoteDialog({ openKey, open, react, onClose, onChanged, classHref }: {
  /** Identity of the opened announcement (null when closed); it scopes the read so a late response cannot leak into another. */
  openKey: string | null;
  open: () => Promise<AnnouncementResult<OpenedNote>>;
  /** Absent for read-only viewers. */
  react?: (emoji: string | null) => Promise<AnnouncementResult<ReactionSummary>>;
  onClose: () => void;
  onChanged?: () => void;
  classHref?: (note: AnnouncementNote) => string | null;
}) {
  const query = useQuery({
    queryKey: ["announcement-note", openKey],
    queryFn: async () => { const result = await open(); if (!result.ok) throw new Error(result.message); return result.data; },
    enabled: openKey !== null, gcTime: 0, staleTime: Infinity, retry: false, refetchOnWindowFocus: false,
  });
  // Reactions changed in this dialog, kept only for the announcement they belong to.
  const [changed, setChanged] = useState<{ key: string | null; summary: ReactionSummary } | null>(null);
  const reactions = changed?.key === openKey ? changed.summary : null;
  // Opening marked it read: refresh the list's unread state once per opened announcement.
  const notified = useRef<string | null>(null);
  useEffect(() => {
    if (!query.data || !("id" in query.data) || notified.current === openKey) return;
    notified.current = openKey;
    onChanged?.();
  }, [query.data, openKey, onChanged]);
  const reaction = useMutation({
    mutationFn: async (emoji: string | null) => { const result = await react!(emoji); if (!result.ok) throw new Error(result.message); return result.data; },
    onSuccess: (summary) => setChanged({ key: openKey, summary }),
    onError: (error) => toast.error(error.message),
  });
  const note = query.data && "id" in query.data ? query.data : null;
  return (
    <Dialog open={openKey !== null} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="flex max-h-svh flex-col gap-4 overflow-y-auto max-sm:inset-0 max-sm:h-svh max-sm:max-w-none max-sm:translate-0 max-sm:rounded-none sm:max-h-[min(44rem,calc(100svh-2rem))] sm:max-w-lg">
        <DialogHeader><DialogTitle className="text-sm font-medium text-muted-foreground">Shared note</DialogTitle></DialogHeader>
        {query.isPending ? (
          <div role="status" aria-label="Loading announcement" className="flex flex-col gap-4">
            <Skeleton className="h-24 rounded-xl" /><Skeleton className="h-9 w-48" /><Skeleton className="h-6 w-3/4" /><Skeleton className="h-24" />
          </div>
        ) : query.isError ? (
          <Empty>
            <EmptyHeader><EmptyTitle>Couldn’t load this announcement</EmptyTitle></EmptyHeader>
            <EmptyContent><Button variant="outline" onClick={() => void query.refetch()} disabled={query.isFetching}>Retry</Button></EmptyContent>
          </Empty>
        ) : note ? (
          <AnnouncementNoteView note={note} reactions={reactions ?? note} reacting={reaction.isPending}
            onReact={react ? (emoji) => reaction.mutate(emoji) : undefined} classHref={classHref?.(note)} />
        ) : (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon"><HugeiconsIcon icon={Megaphone01Icon} strokeWidth={1.5} aria-hidden="true" /></EmptyMedia>
              <EmptyTitle>{query.data?.state === "withdrawn" ? "This announcement was withdrawn" : "This announcement isn’t available"}</EmptyTitle>
            </EmptyHeader>
          </Empty>
        )}
      </DialogContent>
    </Dialog>
  );
}
