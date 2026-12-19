import { useInfiniteQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { RecordCard } from "@/components/shared/records/card";
import { recordKey } from "@/components/shared/records/model";
import { formatAcademyLong } from "@/lib/academy-time";
import { listNotes } from "./actions";
import { SharedAttachments } from "./attachments";
import type { NoteSource } from "./model";

export function AcademicNotes({ source, initial }: { source: NoteSource; initial?: Awaited<ReturnType<typeof listNotes>> }) {
  const query = useInfiniteQuery({
    queryKey: ["academic-notes", source], gcTime: 0, retry: false,
    initialData: initial ? { pages: [initial], pageParams: [0] } : undefined, staleTime: initial ? 30000 : 0,
    initialPageParam: 0, queryFn: ({ pageParam }) => listNotes({ data: { source, offset: pageParam } }),
    getNextPageParam: (last, _, offset) => last.length === 10 ? offset + 10 : undefined,
  });
  if (query.isPending) return <Skeleton className="h-16" aria-label="Loading notes" />;
  const items = query.data?.pages.flatMap(page => [...page]) ?? [];
  if (!items.length && !query.isError) return null;
  return <Card className="min-w-0 gap-3 p-5 shadow-none">
    <h2 className="font-heading text-lg font-semibold">Academic notes</h2>
    <div className="divide-y">
      {items.map(item => <article key={item.id} className="grid min-w-0 gap-2 py-4 text-sm first:pt-0 last:pb-0">
        <header className="flex flex-wrap items-center gap-2">
          {"subject" in item && source.kind !== "student" && <strong dir="auto">{item.subject}</strong>}
          <span dir="auto" className="font-medium">{item.author}</span>
          <time className="text-xs text-muted-foreground" dateTime={item.created}>{formatAcademyLong(item.created)}</time>
          {"student" in item && <Badge variant="secondary">{item.student ? item.parent ? "Student and parent" : "Student" : item.parent ? "Parent" : "Staff only"}</Badge>}
        </header>
        <p dir="auto" className="whitespace-pre-wrap wrap-anywhere">{item.body}</p>
        {"subject" in item && "academyId" in source
          ? item.records.map(record => <RecordCard key={recordKey(record)} academyId={source.academyId} record={record} variant="inline" />)
          : <SharedAttachments records={item.records} />}
      </article>)}
    </div>
    {query.isError ? <div role="alert" className="text-sm">Couldn’t load notes. <Button variant="ghost" size="sm"
      onClick={() => query.isFetchNextPageError ? void query.fetchNextPage() : void query.refetch()}>Retry</Button></div>
      : query.hasNextPage && <Button variant="ghost" size="sm" className="self-start" disabled={query.isFetching} onClick={() => void query.fetchNextPage()}>Show older</Button>}
  </Card>;
}
