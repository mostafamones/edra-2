import { useEffect, useState } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon, AlertCircleIcon, Mail01Icon, Megaphone01Icon, NoteEditIcon, Search01Icon, SentIcon } from "@hugeicons/core-free-icons";
import { cn } from "cn";

import { FilterPopover } from "@/components/shared/filter-popover";
import { HeaderActions } from "@/components/shared/header-actions";
import { Segmented } from "@/components/shared/segmented";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { formatAcademyDateTime } from "@/lib/academy-time";
import { useRouter, useSearchParams, usePathname } from "@/lib/navigation";
import type { AcademyEntry } from "@/modules/academies";
import { AcademyGate, useAuth } from "@/modules/auth";

import { fetchAnnouncements, fetchStaffContext, fetchUnread } from "../actions";
import { announcementKeys } from "../queries";
import { nextCursor, type AnnouncementListItem, type Box, type Cursor, type StaffAnnouncement } from "../validation";
import { AnnouncementComposer, type ComposerPrefill } from "./composer";
import { prefillFromSearch } from "./prefill";
import { AnnouncementSheet } from "./sheet";
import { StatusBadge } from "./status";

const PAGE = 25;
const BOX_VIEWS: { value: Box; label: string; icon: typeof SentIcon }[] = [
  { value: "sent", label: "Sent", icon: SentIcon },
  { value: "drafts", label: "Drafts", icon: NoteEditIcon },
  { value: "received", label: "Received", icon: Mail01Icon },
];
const STATUS_OPTIONS = { sent: [{ value: "all", label: "All" }, { value: "published", label: "Published" }, { value: "withdrawn", label: "Withdrawn" }],
  drafts: [{ value: "all", label: "All" }, { value: "draft", label: "Drafts" }, { value: "scheduled", label: "Scheduled" }, { value: "failed", label: "Not published" }] };

/** `/app/<slug>/announcements`: sent history, drafts and schedules, and staff announcements received. */
export function AnnouncementsPage() {
  return <AcademyGate>{(academy) => <Content key={academy.id} academy={academy} />}</AcademyGate>;
}

type Composing = { editing: StaffAnnouncement | null; prefill: ComposerPrefill | null; correcting: boolean };

function Content({ academy }: { academy: AcademyEntry }) {
  const { user } = useAuth();
  const userId = user?.id ?? "";
  const client = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const [box, setBox] = useState<Box>(search.get("box") === "received" ? "received" : search.get("box") === "drafts" ? "drafts" : "sent");
  const [status, setStatus] = useState("all");
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    if (text.trim() === query) return;
    const timer = setTimeout(() => setQuery(text.trim()), 250);
    return () => clearTimeout(timer);
  }, [text, query]);
  const [openId, setOpenId] = useState<string | null>(search.get("id"));
  const [composing, setComposing] = useState<Composing | null>(null);

  const context = useQuery({
    queryKey: announcementKeys.context(userId, academy.id),
    queryFn: async () => { const result = await fetchStaffContext({ academyId: academy.id }); if (!result.ok) throw new Error(result.message); return result.data; },
    enabled: Boolean(userId),
  });
  const unread = useQuery({
    queryKey: announcementKeys.unread(userId, academy.id),
    queryFn: async () => { const result = await fetchUnread({ academyId: academy.id }); if (!result.ok) throw new Error(result.message); return result.data; },
    enabled: Boolean(userId),
  });
  const list = useInfiniteQuery({
    queryKey: [...announcementKeys.list(userId, academy.id, box, status === "all" ? null : status), query],
    initialPageParam: null as Cursor,
    queryFn: async ({ pageParam }) => {
      const result = await fetchAnnouncements({ academyId: academy.id, box, status: (status === "all" ? null : status) as never, cursor: pageParam, limit: PAGE, query });
      if (!result.ok) throw new Error(result.message);
      return result.data;
    },
    getNextPageParam: (last) => nextCursor(last.items, PAGE),
    enabled: Boolean(userId), staleTime: 0,
  });

  // A contextual "Create announcement" link (session or calendar) opens the composer with its class and audience.
  const prefillKey = search.get("compose");
  const canPublish = context.data?.canPublish;
  useEffect(() => {
    if (prefillKey === null || canPublish === undefined) return;
    let live = true;
    void prefillFromSearch(academy.id, search).catch(() => null).then((prefill) => {
      if (!live) return;
      if (canPublish) setComposing({ editing: null, prefill, correcting: false });
      router.replace(pathname);
    });
    return () => { live = false; };
  }, [prefillKey, canPublish, academy.id, search, router, pathname]);

  const refresh = () => client.invalidateQueries({ queryKey: announcementKeys.root(userId, academy.id) });
  const items = list.data?.pages.flatMap((page) => page.items) ?? [];
  const filtered = status !== "all" || query !== "";
  const clearFilters = () => { setStatus("all"); setText(""); setQuery(""); };
  const compose = () => setComposing({ editing: null, prefill: null, correcting: false });
  const canCreate = context.data?.canPublish ?? false;
  const openItem = (id: string) => setOpenId(id);

  return (
    <main className="page-shell min-w-0">
      <h1 className="sr-only">Announcements</h1>
      <HeaderActions>
        <div className="max-w-[calc(100vw-10rem)] overflow-x-auto">
          <Segmented label="Announcements" value={box} className="h-9" hideSelectedHint onChange={(next) => { setBox(next); setStatus("all"); }}
            options={BOX_VIEWS.map((view) => ({
              value: view.value, hint: view.label,
              label: <>
                <span className="relative flex">
                  <HugeiconsIcon icon={view.icon} strokeWidth={1.5} className="size-4" aria-hidden="true" />
                  {view.value === "received" && unread.data ? <span className="absolute -top-1 -right-1.5 size-2 rounded-full bg-primary" aria-label={`${unread.data} unread`} /> : null}
                </span>
                <span className={cn("grid transition-[grid-template-columns,margin-left] duration-200 ease-out motion-reduce:transition-none", box === view.value ? "ml-1.5 grid-cols-[1fr]" : "grid-cols-[0fr]")}>
                  <span className="overflow-hidden whitespace-nowrap">{view.label}</span>
                </span>
              </>,
            }))} />
        </div>
      </HeaderActions>
      <div className="flex flex-col gap-2 sm:grid sm:grid-cols-2 sm:items-center sm:gap-3 lg:grid-cols-3">
        <InputGroup>
          <InputGroupInput type="search" placeholder="Search announcements" aria-label="Search announcements" maxLength={100}
            value={text} onChange={(event) => setText(event.target.value)} />
          <InputGroupAddon><HugeiconsIcon icon={Search01Icon} strokeWidth={1.5} aria-hidden="true" /></InputGroupAddon>
        </InputGroup>
        <div className="flex flex-wrap items-center gap-2 sm:ml-auto lg:col-span-2">
          {box !== "received" && (
            <FilterPopover iconOnly fields={[{ id: "status", label: "Status", value: status, defaultValue: "all", options: STATUS_OPTIONS[box], onChange: setStatus }]} />
          )}
          {canCreate && <Button className="gap-1" onClick={compose}><HugeiconsIcon icon={Add01Icon} strokeWidth={1.5} aria-hidden="true" />New</Button>}
        </div>
      </div>

      {list.isPending ? (
        <div role="status" aria-label="Loading announcements" className="flex flex-col gap-2">{[0, 1, 2, 3].map((key) => <Skeleton key={key} className="h-12" />)}</div>
      ) : list.isError && !list.data ? (
        <Alert variant="destructive">
          <HugeiconsIcon icon={AlertCircleIcon} strokeWidth={1.5} />
          <AlertTitle>Couldn’t load announcements</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center gap-3">Check your connection and try again.
            <Button variant="outline" size="sm" onClick={() => void list.refetch()} disabled={list.isFetching}>Retry</Button></AlertDescription>
        </Alert>
      ) : items.length === 0 ? (
        <Empty className="min-h-64 rounded-xl border border-dashed">
          <EmptyHeader>
            <EmptyMedia variant="icon"><HugeiconsIcon icon={Megaphone01Icon} strokeWidth={1.5} aria-hidden="true" /></EmptyMedia>
            <EmptyTitle>{filtered ? "No matching announcements" : box === "received" ? "No announcements received" : box === "drafts" ? "No drafts or scheduled announcements" : "No announcements yet"}</EmptyTitle>
          </EmptyHeader>
          {(filtered || (canCreate && box !== "received")) && (
            <EmptyContent>
              {filtered ? <Button variant="outline" size="sm" onClick={clearFilters}>Clear filters</Button>
                : <Button size="sm" onClick={compose}>New announcement</Button>}
            </EmptyContent>
          )}
        </Empty>
      ) : (
        <div className="flex flex-col gap-3">
          <AnnouncementTable items={items} box={box} onOpen={openItem} />
          {list.hasNextPage && (
            <Button variant="outline" size="sm" className="self-center" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
              {list.isFetchingNextPage ? "Loading…" : "Load more"}
            </Button>
          )}
        </div>
      )}

      {openId && (
        <AnnouncementSheet key={openId} academy={academy} userId={userId} id={openId}
          onClose={() => { setOpenId(null); if (search.get("id")) router.replace(pathname); }}
          onEdit={(announcement) => { setOpenId(null); setComposing({ editing: announcement, prefill: null, correcting: false }); }}
          onCorrect={(announcement) => { setOpenId(null); setComposing({ editing: announcement, prefill: null, correcting: true }); }} />
      )}
      {composing && context.data && (
        <AnnouncementComposer academy={academy} userId={userId} context={context.data} editing={composing.editing} prefill={composing.prefill}
          correcting={composing.correcting} onClose={() => setComposing(null)}
          onSaved={(saved) => {
            setComposing(null);
            void refresh();
            setBox(saved.state === "published" || saved.state === "withdrawn" ? "sent" : "drafts");
            setStatus("all");
            setOpenId(saved.id);
          }} />
      )}
    </main>
  );
}

function AnnouncementTable({ items, box, onOpen }: { items: AnnouncementListItem[]; box: Box; onOpen: (id: string) => void }) {
  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Title</TableHead>
            <TableHead className="max-md:hidden">Audience</TableHead>
            <TableHead className="max-sm:hidden">Author</TableHead>
            <TableHead>{box === "drafts" ? "Scheduled" : "Published"}</TableHead>
            {box !== "received" && <TableHead>Status</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((item) => (
            <TableRow key={item.id} className="cursor-pointer" onClick={() => onOpen(item.id)}>
              <TableCell className="max-w-80">
                <button type="button" className="flex min-w-0 items-center gap-2 text-start outline-none focus-visible:underline" onClick={(event) => { event.stopPropagation(); onOpen(item.id); }}>
                  {item.unread && <span aria-label="Unread" className="size-2 shrink-0 rounded-full bg-primary" />}
                  <span dir="auto" className={cn("truncate", item.unread ? "font-semibold" : "font-medium")}>{item.title}</span>
                  {item.editedAt && <span className="shrink-0 text-xs text-muted-foreground">Edited</span>}
                </button>
              </TableCell>
              <TableCell className="max-w-64 max-md:hidden">
                <span dir="auto" className="block truncate text-muted-foreground">{item.mode === "staff" ? "Staff" : item.audience}</span>
                {item.recipients !== null && <span className="text-xs text-muted-foreground tabular-nums">{item.recipients} recipients</span>}
              </TableCell>
              <TableCell className="max-sm:hidden"><span dir="auto" className="block max-w-40 truncate">{item.authorName}</span></TableCell>
              <TableCell className="whitespace-nowrap text-sm text-muted-foreground tabular-nums">
                {item.publishedAt ? formatAcademyDateTime(item.publishedAt) : item.scheduledFor ? formatAcademyDateTime(item.scheduledFor) : "—"}
              </TableCell>
              {box !== "received" && <TableCell><StatusBadge state={item.state} /></TableCell>}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
