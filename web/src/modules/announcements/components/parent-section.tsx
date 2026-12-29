import { useState } from "react";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { AlertCircleIcon } from "@hugeicons/core-free-icons";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

import { fetchParentNotes, fetchPreviewNotes, openParentNote, openPreviewNote, reactParentNote } from "../actions";
import type { AnnouncementResult } from "../errors";
import type { Cursor, NoteItem, NotePage } from "../validation";
import { NoteDialog } from "./note-dialog";
import { NoteList } from "./note-list";

const RECENT = 5;
const OLDER = 10;

type Source =
  | { kind: "report"; token: string }
  | { kind: "preview"; academyId: string; recordId: string };

/**
 * Announcements in the parent report: a short recent list, older ones on request (bounded pages) and the full note
 * in a dialog. The private link authorizes every read; the parent can react and opening marks it read. The staff
 * preview passes `preview`: same reads by staff membership, read-only, never marking the parent's read state. Hidden
 * entirely when there is nothing to show. Data stays in memory only.
 */
export function ParentAnnouncements({ source }: { source: Source }) {
  const client = useQueryClient();
  const key = source.kind === "report" ? ["parent-notes", source.token] : ["parent-notes-preview", source.academyId, source.recordId];
  const pages = useInfiniteQuery({
    queryKey: key,
    initialPageParam: null as Cursor,
    queryFn: async ({ pageParam }): Promise<NotePage> => {
      const limit = pageParam ? OLDER : RECENT;
      const result = source.kind === "report"
        ? await fetchParentNotes({ token: source.token, cursor: pageParam, limit })
        : await fetchPreviewNotes({ academyId: source.academyId, recordId: source.recordId, cursor: pageParam, limit });
      if (!result.ok) throw new Error(result.message);
      return result.data;
    },
    getNextPageParam: (last, all) => {
      const size = all.length === 1 ? RECENT : OLDER;
      const item = last.items.at(-1);
      return last.items.length < size || !item ? null : { before: item.publishedAt, beforeId: item.id };
    },
    gcTime: 0, staleTime: 60_000, retry: false,
  });
  const [opened, setOpened] = useState<NoteItem | null>(null);

  if (pages.isPending) return <Skeleton className="h-40 w-full rounded-2xl" />;
  if (pages.isError) {
    return (
      <Card className="min-w-0 flex-row items-center gap-3 rounded-2xl p-5 dark:shadow-none sm:p-6" role="alert">
        <HugeiconsIcon icon={AlertCircleIcon} strokeWidth={1.5} className="size-4 text-destructive" aria-hidden="true" />
        <span className="flex-1 text-sm">Couldn’t load announcements</span>
        <Button variant="outline" size="sm" onClick={() => void pages.refetch()} disabled={pages.isFetching}>Retry</Button>
      </Card>
    );
  }
  const items = pages.data.pages.flatMap((page) => page.items);
  if (items.length === 0) return null;

  const open = (): Promise<AnnouncementResult<never>> => {
    if (!opened) return Promise.resolve({ ok: false, code: "not_found", message: "" });
    return (source.kind === "report" ? openParentNote({ token: source.token, id: opened.id })
      : openPreviewNote({ academyId: source.academyId, recordId: source.recordId, id: opened.id })) as Promise<AnnouncementResult<never>>;
  };
  return (
    <Card className="min-w-0 gap-4 rounded-2xl p-5 dark:shadow-none sm:p-6">
      <h2 className="font-heading text-lg font-semibold tracking-tight">Announcements</h2>
      <NoteList items={items} onOpen={setOpened} showRead={source.kind === "report"} />
      {pages.hasNextPage && (
        <Button variant="ghost" size="sm" className="self-start" disabled={pages.isFetchingNextPage} onClick={() => void pages.fetchNextPage()}>
          {pages.isFetchingNextPage ? "Loading…" : "Show older"}
        </Button>
      )}
      <NoteDialog openKey={opened?.id ?? null} open={open} onClose={() => setOpened(null)}
        react={source.kind === "report" && opened ? (emoji) => reactParentNote({ token: source.token, id: opened.id, emoji }) : undefined}
        onChanged={source.kind === "report" ? () => void client.invalidateQueries({ queryKey: key }) : undefined} />
    </Card>
  );
}
