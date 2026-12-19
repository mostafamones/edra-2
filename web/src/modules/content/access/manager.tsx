import { AddNote } from "@/modules/notes";
import { useEffect, useState } from "react";
import { keepPreviousData, queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { HugeiconsIcon } from "@hugeicons/react";
import { AlertCircleIcon, ArrowLeft01Icon, ArrowLeftDoubleIcon, ArrowRight01Icon, SearchRemoveIcon, Calendar03Icon, Cancel01Icon, Clock01Icon, FilterHorizontalIcon, MoreHorizontalIcon, Search01Icon, UserAdd01Icon, UserIcon, UserGroupIcon } from "@hugeicons/core-free-icons";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { AcademyEntry } from "@/modules/academies";
import { useCanonicalHref } from "@/modules/navigation";
import { StudentSheet, type StudentSheetTab } from "@/modules/students";
import { unwrapContent } from "../types";
import { loadAccessWorkspace } from "./actions";
import { accessFilterLabels, accessLabels, learningDate, type AccessFilter, type AccessRecord } from "./types";
import { GrantDialog } from "./grant-dialog";
import { AccessHistoryDialog } from "./history";

/** Shared with the editor's background prefetch of the first page. */
export function accessOptions(academyId: string, lessonId: string, userId: string, search = "", recordPage = 0, statuses: AccessFilter[] = []) {
  return queryOptions({ queryKey: ["content-access", userId, academyId, lessonId, search, recordPage, statuses], staleTime: 30_000, queryFn: async () => unwrapContent(await loadAccessWorkspace({ academyId, lessonId, search, recordPage, statuses })) });
}

function accessKeys(userId: string, academyId: string, lessonId: string) { return [["content-access", userId, academyId, lessonId], ["content-access-history", userId, academyId, lessonId], ["learning"]]; }
const FILTERS = Object.keys(accessFilterLabels) as AccessFilter[];

export function LessonAccessPanel({ academy, lessonId, userId, title }: { title?: string; academy: AcademyEntry; lessonId: string; userId: string }) {
  const academyId = academy.id;
  const cache = useQueryClient();
  const href = useCanonicalHref();
  // The id outlives `open` so the sheet keeps its content while it animates closed.
  const [student, setStudent] = useState<{ id: string; open: boolean; tab: StudentSheetTab } | null>(null);
  const [draft, setDraft] = useState(""), [search, setSearch] = useState("");
  // Searches as you type, once typing pauses.
  useEffect(() => { const timer = setTimeout(() => setSearch(draft.trim()), 300); return () => clearTimeout(timer); }, [draft]);
  const [statuses, setStatuses] = useState<AccessFilter[]>([]);
  // A new search or filter starts back on the first page.
  const scope = `${search}|${statuses.join()}`;
  const [paging, setPaging] = useState({ scope, page: 0 });
  const recordPage = paging.scope === scope ? paging.page : 0;
  const setRecordPage = (page: number) => setPaging({ scope, page });
  const [selection, setSelection] = useState<{ kind: "grant" | "extend" | "revoke"; record: AccessRecord } | null>(null);
  const [history, setHistory] = useState<AccessRecord | null>(null);
  // Grants made elsewhere show up without a manual refresh.
  const query = useQuery({ ...accessOptions(academyId, lessonId, userId, search, recordPage, statuses), refetchOnWindowFocus: true, refetchInterval: 30_000, placeholderData: keepPreviousData });
  // The search lives in the table header; when nothing matches, the empty state carries it so typing can continue.
  const searchBox = (moved: boolean) => <InputGroup className={moved ? "w-60" : "h-8 max-w-60 border-transparent bg-transparent shadow-none dark:bg-transparent"}><InputGroupInput type="search" className="[&::-webkit-search-cancel-button]:appearance-none" aria-label="Search students" placeholder="Student" maxLength={100} value={draft} onChange={e => setDraft(e.target.value)}
    autoFocus={moved && !!draft} onFocus={e => e.currentTarget.setSelectionRange(draft.length, draft.length)} /><InputGroupAddon><HugeiconsIcon icon={Search01Icon} strokeWidth={1.5} /></InputGroupAddon></InputGroup>;
  const clear = () => { setDraft(""); setSearch(""); setStatuses([]); };
  async function refresh() { await Promise.all(accessKeys(userId, academyId, lessonId).map(queryKey => cache.invalidateQueries({ queryKey }))); }
  if (query.isPending) return <Skeleton role="status" aria-label="Loading access" className="h-56 rounded-xl" />;
  if (query.isError) return <Alert variant="destructive"><HugeiconsIcon icon={AlertCircleIcon} strokeWidth={1.5} /><AlertTitle>Couldn’t load student access</AlertTitle><AlertDescription className="flex flex-wrap items-center gap-3">{query.error.message}<Button variant="outline" size="sm" onClick={() => query.refetch()}>Retry access</Button></AlertDescription></Alert>;
  const workspace = query.data;
  return <section aria-label="Student access" className="space-y-3">
        {!workspace.records.length ? (search || statuses.length ? <Empty className="min-h-48 rounded-lg border py-14"><EmptyHeader className="gap-1"><EmptyMedia variant="icon"><HugeiconsIcon icon={SearchRemoveIcon} strokeWidth={1.5} aria-hidden="true" /></EmptyMedia><EmptyTitle>No matching students</EmptyTitle></EmptyHeader><EmptyContent className="flex-row flex-wrap justify-center">{search && searchBox(true)}<Button variant="outline" size="sm" onClick={clear}>{statuses.length ? "Clear filters" : "Clear search"}</Button></EmptyContent></Empty>
          : <Empty className="min-h-48 rounded-lg border py-14"><EmptyHeader className="gap-1"><EmptyMedia variant="icon"><HugeiconsIcon icon={UserGroupIcon} strokeWidth={1.5} aria-hidden="true" /></EmptyMedia><EmptyTitle>No students</EmptyTitle></EmptyHeader></Empty>)
          : <><div className={query.isPlaceholderData ? "opacity-60 transition-opacity" : "transition-opacity"} aria-busy={query.isPlaceholderData}><Table><TableHeader><TableRow>
            <TableHead className="pl-2">{searchBox(false)}</TableHead>
            <TableHead><DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="sm" className="-ml-2.5 font-medium">Access{statuses.length > 0 && <Badge variant="secondary" className="tabular-nums">{statuses.length}</Badge>}<HugeiconsIcon icon={FilterHorizontalIcon} strokeWidth={1.5} data-icon="inline-end" aria-hidden="true" /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="min-w-44">
                {FILTERS.map(filter => <DropdownMenuCheckboxItem key={filter} checked={statuses.includes(filter)} onSelect={e => e.preventDefault()}
                  onCheckedChange={on => setStatuses(current => on ? [...current, filter] : current.filter(s => s !== filter))}>{accessFilterLabels[filter]}</DropdownMenuCheckboxItem>)}
                {statuses.length > 0 && <><DropdownMenuSeparator /><DropdownMenuItem onSelect={() => setStatuses([])}>Clear filters</DropdownMenuItem></>}
              </DropdownMenuContent></DropdownMenu></TableHead><TableHead>Expires</TableHead><TableHead className={title ? "w-20" : "w-12"}><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader><TableBody>{workspace.records.map(record => {
            const disabled = !workspace.canIssue || !record.connected || record.suspended;
            const status = record.suspended ? "Suspended" : !record.connected ? "Not connected" : accessLabels[record.access.status];
            return <TableRow key={record.id}><TableCell className="pl-4"><p dir="auto" className="font-medium">{record.name}</p><p dir="ltr" className="text-xs text-muted-foreground tabular-nums">{record.phone}</p></TableCell><TableCell><Badge variant={record.access.status === "active" && !disabled ? "default" : "secondary"}>{status}</Badge></TableCell><TableCell className="text-muted-foreground">{learningDate(record.access.expiresAt)}</TableCell><TableCell className="pr-3 text-right">
              {title && <AddNote compact reveal name={record.name} target={{ studentId: record.id, record: { kind: "content_lesson", id: lessonId, label: title } }} />}
              <DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label={`Access actions for ${record.name}`}><HugeiconsIcon icon={MoreHorizontalIcon} strokeWidth={1.5} /></Button></DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-fit">
                  <DropdownMenuItem onSelect={() => setStudent({ id: record.id, open: true, tab: "overview" })}><HugeiconsIcon icon={UserIcon} strokeWidth={1.5} />Overview</DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem disabled={disabled} onSelect={() => setSelection({ kind: "grant", record })}><HugeiconsIcon icon={UserAdd01Icon} strokeWidth={1.5} />Grant access</DropdownMenuItem>
                  <DropdownMenuItem disabled={disabled || record.access.status === "locked" || record.access.status === "revoked"} onSelect={() => setSelection({ kind: "extend", record })}><HugeiconsIcon icon={Calendar03Icon} strokeWidth={1.5} />Extend</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setHistory(record)}><HugeiconsIcon icon={Clock01Icon} strokeWidth={1.5} />History</DropdownMenuItem>
                  {workspace.manager && <><DropdownMenuSeparator /><DropdownMenuItem variant="destructive" disabled={disabled || !record.access.grantId || record.access.status === "revoked"} onSelect={() => setSelection({ kind: "revoke", record })}><HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.5} />Revoke</DropdownMenuItem></>}
                </DropdownMenuContent></DropdownMenu>
            </TableCell></TableRow>;
          })}</TableBody></Table></div>
          {(recordPage > 0 || workspace.recordsHasMore) && <nav aria-label="Student pages" className="flex items-center justify-end gap-4 px-2 text-sm">
            <span className="tabular-nums text-muted-foreground">Page {recordPage + 1}</span>
            <div className="flex items-center gap-1">
              <Button variant="outline" size="icon-sm" aria-label="First page" disabled={recordPage === 0 || query.isPlaceholderData} onClick={() => setRecordPage(0)}><HugeiconsIcon icon={ArrowLeftDoubleIcon} strokeWidth={1.5} /></Button>
              <Button variant="outline" size="icon-sm" aria-label="Previous page" disabled={recordPage === 0 || query.isPlaceholderData} onClick={() => setRecordPage(recordPage - 1)}><HugeiconsIcon icon={ArrowLeft01Icon} strokeWidth={1.5} /></Button>
              <Button variant="outline" size="icon-sm" aria-label="Next page" disabled={!workspace.recordsHasMore || query.isPlaceholderData} onClick={() => setRecordPage(recordPage + 1)}><HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} /></Button>
            </div>
          </nav>}</>}
    {selection && <GrantDialog key={`${selection.kind}:${selection.record.id}`} academyId={academyId} lessonId={lessonId} record={selection.record} kind={selection.kind} defaultDays={workspace.defaultDays} revision={workspace.publishedRevision} onClose={() => setSelection(null)} onSaved={refresh} />}
    {student && <StudentSheet academy={academy} recordId={student.id} base={href("/app")} tab={student.tab} onTabChange={tab => setStudent({ ...student, tab })} open={student.open} onOpenChange={open => setStudent({ ...student, open })} recordLink />}
    {history && <AccessHistoryDialog academyId={academyId} lessonId={lessonId} userId={userId} record={history} onClose={() => setHistory(null)} />}
  </section>;
}
