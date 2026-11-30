import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { CheckmarkCircle02Icon, Message01Icon, NotificationOff01Icon, Search01Icon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarGroup, AvatarGroupCount, AvatarImage } from "@/components/ui/avatar";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { accountName, resolveProfileAvatars } from "@/modules/account/browser";
import { fetchTeamMembers, staffQueryKeys } from "@/modules/staff";
import { useAuth } from "@/modules/auth";
import type { ConcernPerson } from "./create";
import { concernName } from "./title";
import { concernKeys, useConcernInbox, useConcernSearch, type ConcernEverywhere, type ConcernScope, type ConcernStatusFilter } from "../queries";
import type { ConcernInboxEntry, ConcernSearchHit } from "../validation";
import { concernMediaLabel } from "../media";
import { MediaMarker } from "./quote";
import { splitMentions } from "./body";
import { ConcernFeedback } from "./feedback";

const DAY = 86_400_000;

/** Compact list timestamp: time today, "Yesterday", weekday within a week, otherwise a date. */
export function shortWhen(iso: string, now = new Date()) {
  const date = new Date(iso);
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(date).setHours(0, 0, 0, 0)) / DAY);
  if (days <= 0) return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (days === 1) return "Yesterday";
  if (days < 7) return date.toLocaleDateString([], { weekday: "short" });
  return date.toLocaleDateString([], { day: "numeric", month: "short", ...(date.getFullYear() !== now.getFullYear() && { year: "numeric" }) });
}

const NEW_FOR = 3 * 3_600_000;
/** New: created within the last three hours, or never opened (nothing read yet). The staff room is never new. */
export const isNew = (entry: ConcernInboxEntry, now = Date.now()) => !entry.pinned
  && (entry.lastReadSeq === 0 || (!!entry.createdAt && now - new Date(entry.createdAt).getTime() < NEW_FOR));

const initials = (name: string | null) => (name ?? "Staff").split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
const row = "h-auto w-full items-center justify-start gap-3 rounded-lg px-3 py-2.5 text-start font-normal whitespace-normal focus-visible:outline-2 focus-visible:outline-ring";

function When({ at, className }: { at: string; className?: string }) {
  return <time dateTime={at} title={new Date(at).toLocaleString()} className={cn("shrink-0 text-xs tabular-nums text-muted-foreground", className)}>{shortWhen(at)}</time>;
}

function Entry({ entry, userId, urls, academy, team, onSelect }: { entry: ConcernInboxEntry; userId: string; urls: Record<string, string>; academy?: string; team: { userId: string; name: string | null }[]; onSelect: () => void }) {
  const unread = entry.unread > 0;
  const last = entry.last?.deleted ? null : entry.last;
  // A private chat shows only the other person.
  const people = entry.direct ? entry.participants.filter((person) => person.userId !== userId).slice(0, 1) : entry.participants.slice(0, 2);
  return <Button type="button" variant="ghost" className={row} onClick={onSelect}>
    <span className="relative block size-12 shrink-0" aria-hidden="true">
      {people.length > 0 ? people.map((person, index) => <Avatar key={person.userId}
        className={cn("absolute after:border-0 ring-2 ring-background", people.length === 1 ? "inset-0 size-12" : index === 0 ? "start-0 top-0 size-8" : "end-0 bottom-0 size-8")}>
        <AvatarImage src={urls[person.avatarPath ?? ""]} alt="" />
        <AvatarFallback className="text-xs">{initials(person.name)}</AvatarFallback>
      </Avatar>) : <Avatar size="lg" className="after:border-0 data-[size=lg]:size-12">
        <AvatarFallback><HugeiconsIcon icon={entry.status === "settled" ? CheckmarkCircle02Icon : Message01Icon} strokeWidth={1.5} className="size-6" /></AvatarFallback>
      </Avatar>}
    </span>
    <span className="block min-w-0 flex-1">
      <span className="flex items-baseline gap-2">
        <span className={cn("min-w-0 truncate font-heading text-base leading-tight", unread ? "font-semibold" : "font-medium")} dir="auto">{concernName(entry, userId)}</span>
        {isNew(entry) && <Badge className="h-4 shrink-0 self-center px-1.5 text-[10px]">NEW</Badge>}
        {academy && <span className="ms-auto min-w-0 truncate text-xs text-muted-foreground" dir="auto">{academy}</span>}
        {!academy && <When at={last?.createdAt ?? entry.updatedAt} className="ms-auto" />}
      </span>
      <span className="mt-0.5 flex items-center gap-2">
        <span className={cn("flex min-w-0 flex-1 items-center gap-1.5 text-sm leading-tight", unread ? "text-foreground" : "text-muted-foreground")} dir="auto">
          {last ? <><span className="min-w-0 truncate">{last.authorName && <span className="font-medium">{last.authorId === userId ? "You" : last.authorName}: </span>}{last.body && splitMentions(last.body, [...last.mentions.filter((mention) => mention.name), ...entry.participants, ...team])
            .map((part, index) => typeof part === "string" ? part : <span key={index} className="font-semibold">@{part.name ?? "Staff"}</span>)}</span><MediaMarker media={last.media} /></> : <span className="truncate">No messages yet</span>}
        </span>
        {last?.authorId === userId && last.readerCount > 0 && <AvatarGroup aria-hidden="true" title={`Seen by ${last.readers.map((reader) => reader.name ?? "Staff").join(", ")}${last.readerCount > last.readers.length ? ` and ${last.readerCount - last.readers.length} more` : ""}`} className="shrink-0">
          {last.readers.map((reader) => <Avatar key={reader.userId} size="sm" className="after:border-0 data-[size=sm]:size-3.5"><AvatarImage src={urls[reader.avatarPath ?? ""]} alt="" /><AvatarFallback className="text-[7px]">{initials(reader.name)}</AvatarFallback></Avatar>)}
          {last.readerCount > last.readers.length && <AvatarGroupCount className="group-has-data-[size=sm]/avatar-group:size-3.5 text-[7px]">+{last.readerCount - last.readers.length}</AvatarGroupCount>}
        </AvatarGroup>}
        {entry.muted && <HugeiconsIcon icon={NotificationOff01Icon} strokeWidth={1.5} className="size-4 shrink-0 text-muted-foreground" aria-label="Muted" />}
        {(unread || entry.unreadMentions > 0) && <span className="flex shrink-0 items-center gap-1 text-sm leading-tight font-semibold tabular-nums text-primary">
          {unread && <span aria-label={`${entry.unread} unread messages`}>+{entry.unread > 99 ? "99" : entry.unread}</span>}
          {entry.unreadMentions > 0 && <span aria-label={`${entry.unreadMentions} unread mentions`}>@</span>}
        </span>}
        {academy && <When at={last?.createdAt ?? entry.updatedAt} />}
      </span>
    </span>
  </Button>;
}

/** Bolds every case-insensitive occurrence of `needle`. */
export function Highlight({ text, needle }: { text: string; needle: string }) {
  if (!needle) return text;
  const parts = text.split(new RegExp(`(${needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "i"));
  return parts.map((part, index) => index % 2 ? <strong key={index} className="font-semibold text-foreground">{part}</strong> : part);
}

/** Starts a long body near its first match so the clamped preview shows it. */
export function snippet(body: string, needle: string) {
  const at = body.toLocaleLowerCase().indexOf(needle);
  if (at < 60) return body;
  const from = body.lastIndexOf(" ", at - 30) + 1;
  return `…${body.slice(from || at - 30)}`;
}

type HitProps = { hit: ConcernSearchHit; needle: string; academy?: string; onSelect: () => void };

function ChatHit({ hit, needle, academy, onSelect }: HitProps) {
  return <Button type="button" variant="ghost" className={cn(row, "py-2")} onClick={onSelect}>
    <span className="flex min-w-0 flex-1 items-baseline gap-2">
      <span className="min-w-0 truncate text-sm font-medium" dir="auto"><Highlight text={hit.direct ? hit.peerName ?? "Staff" : hit.title} needle={needle} /></span>
      {hit.status === "settled" && <Badge variant="outline" className="h-4 shrink-0 self-center px-1.5 text-[10px]">Settled</Badge>}
      {academy && <span className="ms-auto min-w-0 truncate text-xs text-muted-foreground" dir="auto">{academy}</span>}
    </span>
  </Button>;
}

function MessageHit({ hit, needle, academy, userId, onSelect }: HitProps & { userId: string }) {
  const name = hit.direct ? hit.peerName ?? "Staff" : hit.title;
  const author = hit.authorId === userId ? "You" : hit.authorName;
  return <Button type="button" variant="ghost" className={cn(row, "py-2")} onClick={onSelect}>
    <span className="block min-w-0 flex-1">
      <span className="flex items-baseline gap-2">
        <span className="min-w-0 truncate text-sm font-medium" dir="auto">{name}</span>
        {hit.status === "settled" && <Badge variant="outline" className="h-4 shrink-0 self-center px-1.5 text-[10px]">Settled</Badge>}
      </span>
      <span className="mt-0.5 block line-clamp-2 text-sm leading-snug break-words text-muted-foreground" dir="auto">
        {author && <span className="font-medium">{author}: </span>}
        {hit.body ? <Highlight text={snippet(hit.body, needle)} needle={needle} /> : concernMediaLabel(hit.media)}
      </span>
    </span>
    <span className="flex max-w-1/3 shrink-0 flex-col items-end gap-0.5 self-start">
      {academy && !hit.direct && <span className="max-w-full truncate text-xs text-muted-foreground" dir="auto">{academy}</span>}
      <When at={hit.createdAt} />
    </span>
  </Button>;
}

function Results({ label, children }: { label: string; children: React.ReactNode }) {
  return <section aria-label={label} className="px-2 pt-2">
    <h3 className="px-3 pt-1 pb-0.5 text-xs font-medium text-muted-foreground">{label}</h3>
    <ul className="space-y-0.5">{children}</ul>
  </section>;
}

function Person({ person, onSelect }: { person: ConcernPerson; onSelect: () => void }) {
  return <Button type="button" variant="ghost" className={row} onClick={onSelect}>
    <Avatar aria-hidden="true" className="after:border-0"><AvatarImage src={person.avatarUrl} alt="" /><AvatarFallback className="text-xs">{initials(person.name)}</AvatarFallback></Avatar>
    <span className="min-w-0 flex-1 truncate font-medium" dir="auto">{person.name ?? "Staff"}</span>
  </Button>;
}

const FILTERS = [["ongoing", "Ongoing"], ["direct", "Individuals"], ["settled", "Settled"]] as const;
const EMPTY = { ongoing: "No ongoing concerns", direct: "No individual chats", settled: "No settled concerns" };

function Loading({ label }: { label: string }) {
  return <div role="status" aria-label={label} className="space-y-1 p-2">
    {Array.from({ length: 5 }, (_, index) => <div key={index} className="flex gap-3 px-3 py-2.5">
      <Skeleton className="size-10 rounded-full" />
      <div className="flex-1 space-y-2 py-1"><Skeleton className="h-4 w-2/3" /><Skeleton className="h-3 w-full" /></div>
    </div>)}
  </div>;
}

/**
 * Chats from every academy in `all`, optionally narrowed to one. `scope` is the active academy,
 * whose staff `onPerson` starts (or opens) a private chat with.
 */
export function ConcernInbox({ scope, all, active, onSelect, onPerson, keyboard }: { keyboard?: { id: number; search: boolean } | null; scope: ConcernScope; all: ConcernEverywhere; active: boolean; onSelect: (hit: Pick<ConcernSearchHit, "academyId" | "concernId" | "messageId" | "seq">) => void; onPerson: (person: ConcernPerson) => void }) {
  const root = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const handled = useRef<number | null>(null);
  const [cursor, setCursor] = useState(0);
  const listId = useId();
  const choice = (index: number, child: ReactNode) => <li role="option" aria-selected={cursor === index} id={`${listId}-${index}`} data-concern-choice={index}
    className={cursor === index ? "[&>button]:bg-accent [&>button]:text-accent-foreground" : undefined}>{child}</li>;
  const [status, setStatus] = useState<Exclude<ConcernStatusFilter, null>>("ongoing");
  const { academies } = useAuth();
  const [academy, setAcademy] = useState<string | null>(null);
  // A private chat belongs to the pair, not an academy, so Individuals always spans every academy.
  const lists = academy && status !== "direct" ? { academyId: academy, userId: scope.userId } : all;
  const names = new Map(academies.map((entry) => [entry.id, entry.name]));
  const [input, setInput] = useState("");
  const searching = input.trim().length > 0;
  const inbox = useConcernInbox(lists, status, active && !searching);
  const search = useConcernSearch(lists, input, active && searching);
  const validSearch = input.trim().length >= 2 && input.trim().length <= 100;
  // Individuals narrowed to an academy: chats with people who are also on that academy's staff.
  const mutualsOf = status === "direct" ? academy : null;
  const mutuals = useQuery({ queryKey: staffQueryKeys.members(scope.userId, mutualsOf ?? ""), queryFn: ({ signal }) => fetchTeamMembers(mutualsOf!, signal), enabled: active && !!mutualsOf, staleTime: 5 * 60_000 });
  const mutualIds = new Set((mutuals.data ?? []).filter((member) => !member.suspended_at).map((member) => member.user_id));
  // shortcut: filters the loaded pages only, so "Load more" may be needed to find older mutual chats; move into concern_inbox if lists grow long.
  const entries = (inbox.data?.pages.flatMap((page) => page.concerns) ?? [])
    .filter((entry) => !mutualsOf || entry.participants.some((person) => mutualIds.has(person.userId)));
  // Rows name their academy only when the list mixes chats from more than one.
  const mixed = new Set(entries.map((entry) => entry.academyId)).size > 1;
  const paths = [...new Set(entries.flatMap((entry) => [...entry.participants.map((person) => person.avatarPath), entry.last?.authorAvatarPath, ...(entry.last?.readers.map((reader) => reader.avatarPath) ?? [])]).filter((path): path is string => !!path))].sort();
  const members = useQuery({ queryKey: staffQueryKeys.members(scope.userId, scope.academyId), queryFn: ({ signal }) => fetchTeamMembers(scope.academyId, signal), enabled: active, staleTime: 5 * 60_000 });
  const team = (members.data ?? []).map((member) => ({ userId: member.user_id, name: accountName(member.profiles) }));
  const needle = input.trim().toLocaleLowerCase();
  const chats = !search.isDebouncing && !search.isLoading && !search.isError ? search.data?.filter((hit) => !hit.messageId) ?? [] : [];
  const messages = search.data?.filter((hit) => hit.messageId) ?? [];
  const hitAcademy = (hit: ConcernSearchHit) => !academy && academies.length > 1 ? names.get(hit.academyId) : undefined;
  const people: ConcernPerson[] = (members.data ?? []).filter((member) => !member.suspended_at && member.user_id !== scope.userId)
    .map((member) => ({ userId: member.user_id, name: accountName(member.profiles), avatarUrl: member.avatarUrl }))
    .filter((person) => person.name?.toLocaleLowerCase().includes(needle)).slice(0, 5);
  const avatars = useQuery({ queryKey: [...concernKeys.inbox(lists, status), "avatars", paths], queryFn: () => resolveProfileAvatars(paths), enabled: active && paths.length > 0, staleTime: 45 * 60_000, gcTime: 50 * 60_000 });
  const resultCount = searching ? people.length + (validSearch && !search.isDebouncing && !search.isLoading && !search.isError ? chats.length + messages.length : 0) : entries.length;
  useEffect(() => {
    if (!keyboard) { handled.current = null; return; }
    if (!active || handled.current === keyboard.id) return;
    if (keyboard.search) {
      searchInput.current?.focus();
      searchInput.current?.select();
      handled.current = keyboard.id;
      return;
    }
    // Wait for the first inbox page; pinned staff rooms need not be the latest chat.
    if (searching || inbox.isLoading || mutuals.isLoading) return;
    const latest = entries.reduce((best, entry, index) => !entries[best] || entry.updatedAt > entries[best].updatedAt ? index : best, 0);
    const button = root.current?.querySelector<HTMLButtonElement>(`[data-concern-choice="${latest}"] > button`);
    (button ?? searchInput.current)?.focus();
    handled.current = keyboard.id;
  }, [active, keyboard, searching, inbox.isLoading, mutuals.isLoading, entries]);
  return <div ref={root} className="flex min-h-0 flex-1 flex-col" onFocusCapture={event => {
    const item = (event.target as HTMLElement).closest<HTMLElement>("[data-concern-choice]");
    if (item) setCursor(Number(item.dataset.concernChoice));
    else if (event.target === searchInput.current) setCursor(0);
  }} onKeyDown={event => {
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    const inSearch = event.target === searchInput.current;
    const item = (event.target as HTMLElement).closest("[data-concern-choice]");
    if (!inSearch && !item) return;
    if (event.key === "Enter" && inSearch && resultCount) {
      event.preventDefault();
      root.current?.querySelector<HTMLButtonElement>(`[data-concern-choice="${Math.min(cursor, resultCount - 1)}"] > button`)?.click();
    }
    if ((event.key === "ArrowDown" || event.key === "ArrowUp") && resultCount) {
      event.preventDefault();
      const next = Math.max(0, Math.min(resultCount - 1, cursor + (event.key === "ArrowDown" ? 1 : -1)));
      setCursor(next);
      const button = root.current?.querySelector<HTMLButtonElement>(`[data-concern-choice="${next}"] > button`);
      button?.scrollIntoView({ block: "nearest" });
      if (!inSearch) button?.focus();
    }
  }}>

    <div className="space-y-2 px-4 pb-2">
      <InputGroup className="w-full">
        <InputGroupAddon><HugeiconsIcon icon={Search01Icon} strokeWidth={1.5} aria-hidden="true" /></InputGroupAddon>
        <InputGroupInput ref={searchInput} role="combobox" aria-autocomplete="list" aria-expanded={resultCount > 0} aria-controls={`${listId}-results`} aria-activedescendant={resultCount ? `${listId}-${Math.min(cursor, resultCount - 1)}` : undefined} aria-label="Search people, concerns and messages" value={input} maxLength={100} onChange={(event) => { setInput(event.target.value); setCursor(0); }} />
      </InputGroup>
      {!searching && <div className="flex flex-wrap items-center gap-1">
        <div role="group" aria-label="Show" className="contents">
          {FILTERS.map(([value, label]) => <Button key={value} type="button" size="xs" variant={status === value ? "default" : "outline"} className="rounded-full px-2.5" aria-pressed={status === value} onClick={() => { setStatus(value); setCursor(0); }}>{label}</Button>)}
        </div>
        {academies.length > 1 && <>
        <Separator orientation="vertical" className="mx-1 h-4 data-vertical:self-center" />
        <div role="group" aria-label="Academies" className="contents">
          {academies.map((each) => <Button key={each.id} type="button" size="xs" variant={academy === each.id ? "default" : "outline"} className="rounded-full px-2.5"
            aria-pressed={academy === each.id} onClick={() => setAcademy((current) => current === each.id ? null : each.id)}>{each.name}</Button>)}
        </div>
        </>}
      </div>}
    </div>
    <div id={`${listId}-results`} role="listbox" className="min-h-0 flex-1 overflow-y-auto overscroll-contain" aria-label={searching ? "Search results" : "Concerns"}>
      {searching ? <>
        {validSearch && !search.isDebouncing && !search.isLoading && !search.isError && chats.length > 0 && <Results label="Concerns">{chats.map((hit, index) => <Fragment key={hit.concernId}>{choice(index, <ChatHit hit={hit} needle={needle} academy={hitAcademy(hit)} onSelect={() => onSelect(hit)} />)}</Fragment>)}</Results>}
        {people.length > 0 && <Results label="People">{people.map((person, index) => <Fragment key={person.userId}>{choice(chats.length + index, <Person person={person} onSelect={() => onPerson(person)} />)}</Fragment>)}</Results>}
        {!validSearch && people.length > 0 ? null : !validSearch ? <ConcernFeedback>Enter at least two characters</ConcernFeedback>
          : search.isDebouncing || search.isLoading ? <Loading label="Searching…" />
          : search.isError ? <ConcernFeedback retry={() => void search.refetch()}>Could not search concerns</ConcernFeedback>
          : !search.data?.length ? (people.length ? null : <ConcernFeedback>No matching people, concerns or messages</ConcernFeedback>)
          : <div className="pb-2">
            {messages.length > 0 && <Results label="Messages">{messages.map((hit, index) => <Fragment key={hit.messageId}>{choice(people.length + chats.length + index, <MessageHit hit={hit} needle={needle} userId={scope.userId} academy={hitAcademy(hit)} onSelect={() => onSelect(hit)} />)}</Fragment>)}</Results>}
          </div>}
      </> : <>
        {inbox.isLoading || mutuals.isLoading ? <Loading label="Loading concerns…" />
          : mutuals.isError ? <ConcernFeedback retry={() => void mutuals.refetch()}>Could not load staff</ConcernFeedback>
          : inbox.isError && !inbox.data ? <ConcernFeedback retry={() => void inbox.refetch()}>Could not load concerns</ConcernFeedback>
          : entries.length === 0 ? <ConcernFeedback>{EMPTY[status]}</ConcernFeedback>
          : <ul className="space-y-0.5 p-2">{entries.map((entry, index) => <Fragment key={entry.id}>
            {choice(index, <Entry entry={entry} userId={scope.userId} urls={avatars.data ?? {}} academy={mixed && !entry.pinned && !entry.direct ? names.get(entry.academyId) : undefined} team={team}
              onSelect={() => onSelect({ academyId: entry.academyId, concernId: entry.id, messageId: null, seq: null })} />)}
            {entry.pinned && index < entries.length - 1 && !entries[index + 1]?.pinned && <li role="none" className="px-3 py-1"><Separator className="bg-border/50" /></li>}
          </Fragment>)}</ul>}
        {inbox.isError && inbox.data && <ConcernFeedback retry={() => void inbox.refetch()}>Could not refresh concerns</ConcernFeedback>}
        {inbox.hasNextPage && <div className="flex justify-center pb-3"><Button variant="ghost" size="sm" disabled={inbox.isFetchingNextPage} onClick={() => void inbox.fetchNextPage()}>{inbox.isFetchingNextPage ? "Loading…" : "Load more"}</Button></div>}
      </>}
    </div>
  </div>;
}
