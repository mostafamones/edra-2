import { useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Note01Icon, PlusSignIcon, Mortarboard01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { cardVariant } from "@/components/shared/card-variant";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { RecordCard } from "@/components/shared/records/card";
import { recordKey } from "@/components/shared/records/model";
import { formatAcademyLong, formatAcademyRelative } from "@/lib/academy-time";
import { resolveProfileAvatars } from "@/modules/account/browser";
import { DeleteNote } from "./delete";
import { listNotes } from "./actions";
import { SharedAttachments } from "./attachments";
import { useNewNote } from "./trigger";
import type { NoteSource, NoteTarget } from "./model";

export function AcademicNotes({ source, initial, variant = "card", compact = false, outline = false, addTarget }: { variant?: "card" | "popover" | "overview" | "list"; source: NoteSource; initial?: Awaited<ReturnType<typeof listNotes>>; compact?: boolean; outline?: boolean; addTarget?: NoteTarget }) {
  const newNote = useNewNote();
  const [open, setOpen] = useState(false);
  const add = newNote && addTarget ? () => {
    setOpen(false);
    newNote(addTarget);
  } : null;
  const query = useInfiniteQuery({
    queryKey: ["academic-notes", source], gcTime: 0, retry: false,
    initialData: initial ? { pages: [initial], pageParams: [0] } : undefined, staleTime: initial ? 30000 : 0,
    initialPageParam: 0, queryFn: ({ pageParam }) => listNotes({ data: { source, offset: pageParam } }),
    getNextPageParam: (last, _, offset) => last.length === 10 ? offset + 10 : undefined,
  });
  const items = query.data?.pages.flatMap(page => [...page]) ?? [];
  const avatarPaths = [...new Set(items.map(item => "authorAvatarPath" in item ? item.authorAvatarPath : null).filter((path): path is string => !!path))].sort();
  const avatars = useQuery({ queryKey: ["academic-note-avatars", source, avatarPaths], queryFn: () => resolveProfileAvatars(avatarPaths), enabled: avatarPaths.length > 0, staleTime: 45 * 60_000, gcTime: 50 * 60_000 });
  if (query.isPending) return <Skeleton className={variant === "popover" ? outline ? "size-9 rounded-md" : compact ? "size-6" : "size-8" : "h-16"} aria-label="Loading notes" />;
  if (!items.length && !query.isError && !(variant === "popover" && add)) return null;
  const deleteAction = (item: typeof items[number]) =>
    "canDelete" in item && item.canDelete && "academyId" in source && source.kind !== "portal" && source.kind !== "preview"
      ? <DeleteNote academyId={source.academyId} id={item.id} shared={item.student || item.parent} /> : null;
  const footer = (query.isError ? <div role="alert" className="text-sm">Couldn’t load notes. <Button variant="ghost" size="sm"
      onClick={() => query.isFetchNextPageError ? void query.fetchNextPage() : void query.refetch()}>Retry</Button></div>
      : query.hasNextPage && <Button variant="ghost" size="sm" className="self-start" disabled={query.isFetching} onClick={() => void query.fetchNextPage()}>Show older</Button>);
  if (variant === "card") {
    return <Card className="min-w-0 gap-3 p-5 dark:shadow-none">
      <h2 className="font-heading text-lg font-semibold">Academic notes</h2>
      <div className="divide-y">
        {items.map(item => <article key={item.id} className="group/note grid min-w-0 gap-2 py-4 text-sm first:pt-0 last:pb-0">
          <header className="flex flex-wrap items-center gap-2">
            {"subject" in item && source.kind !== "student" && <strong dir="auto">{item.subject}</strong>}
            <span dir="auto" className="font-medium">{item.author}</span>
            <time className="text-[11px] text-muted-foreground" dateTime={item.created} title={formatAcademyLong(item.created)}>{formatAcademyRelative(item.created)}</time>
            {"student" in item && <Badge variant="secondary">{item.student ? item.parent ? "Student and parent" : "Student" : item.parent ? "Parent" : "Staff only"}</Badge>}
            {deleteAction(item)}
          </header>
          <p dir="auto" className="whitespace-pre-wrap wrap-anywhere">{item.body}</p>
          {"subject" in item && "academyId" in source
            ? item.records.map(record => <RecordCard key={recordKey(record)} academyId={source.academyId} record={record} variant="inline" />)
            : <SharedAttachments records={item.records} />}
        </article>)}
      </div>
      {footer}
    </Card>;
  }

  const notes = <div className="divide-y">
    {items.map(item => <article key={item.id} className="group/note flex min-w-0 gap-2.5 py-2.5 first:pt-2 last:pb-2">
      <Avatar aria-hidden="true" className="mt-1 size-8 shrink-0 self-start after:border-0"><AvatarImage src={avatars.data?.["authorAvatarPath" in item ? item.authorAvatarPath ?? "" : ""]} alt="" /><AvatarFallback className="text-[10px]">{item.author.split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase()}</AvatarFallback></Avatar>
      <div className="min-w-0 flex-1">
        <header className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 leading-tight">
          <span dir="auto" className="truncate font-heading text-sm font-semibold">{item.author}</span>
          <time className="text-[11px] text-muted-foreground" dateTime={item.created} title={formatAcademyLong(item.created)}>{formatAcademyRelative(item.created)}</time>
          {deleteAction(item)}
        </header>
        <p dir="auto" className="-mt-0.5 whitespace-pre-wrap wrap-anywhere text-sm leading-relaxed text-foreground/80">{item.body}</p>
        {(source.kind === "assignment" || source.kind === "exam") && "subject" in item && (
          <Card className={`mt-1.5 flex-row items-center gap-1.5 rounded-lg px-2 py-1.5 ${cardVariant("border")}`}>
            <HugeiconsIcon icon={Mortarboard01Icon} strokeWidth={1.5} className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span dir="auto" className="text-xs font-medium wrap-anywhere">{item.subject}</span>
          </Card>
        )}
        {variant === "list" && !("subject" in item) && item.records.length > 0 && <div className="mt-1.5"><SharedAttachments records={item.records} /></div>}
      </div>
    </article>)}
  </div>;
  if (variant === "list") return <div className="flex min-w-0 flex-col gap-1">{notes}{footer}</div>;
  if (variant === "overview") return <Card className="border bg-transparent shadow-none dark:shadow-none min-w-0 gap-2 rounded-xl p-4" aria-label="Academic notes">
    <h4 className="border-b pb-2 text-sm font-semibold">Academic notes</h4>
    {notes}
    {footer}
  </Card>;

  return <Popover open={open} onOpenChange={setOpen}>
    <Tooltip delayDuration={350}><TooltipTrigger asChild><PopoverTrigger asChild>
      <Button type="button" variant={outline ? "outline" : "ghost"} size={outline ? "icon" : compact ? "icon-xs" : "icon-sm"} aria-label={`Open academic notes, ${items.length} ${items.length === 1 ? "note" : "notes"}`}><HugeiconsIcon icon={Note01Icon} strokeWidth={1.5} aria-hidden="true" /></Button>
    </PopoverTrigger></TooltipTrigger><TooltipContent>Academic notes{items.length > 0 && ` · ${items.length}`}</TooltipContent></Tooltip>
    <PopoverContent aria-label="Academic notes" align="end" className="w-[min(22rem,calc(100vw-2rem))] max-h-[min(60vh,var(--radix-popover-content-available-height))] gap-1.5 overflow-y-auto p-2.5">
      <PopoverTitle className="-mx-2.5 flex items-center justify-between border-b px-2.5 pb-2 font-heading text-base font-semibold">
        Academic notes
        {add && <Button type="button" variant="outline" size="xs" onClick={add}><HugeiconsIcon icon={PlusSignIcon} strokeWidth={1.5} aria-hidden="true" />Add</Button>}
      </PopoverTitle>
      {!items.length && !query.isError ? <p className="py-2 text-center text-sm text-muted-foreground">No academic notes</p> : notes}
      {footer}
    </PopoverContent>
  </Popover>;
}
