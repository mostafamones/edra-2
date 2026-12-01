import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Archive02Icon, ArchiveRestoreIcon, ArrowLeft01Icon, ArrowRight01Icon, Cancel01Icon,
  Delete02Icon, FileUploadIcon, FolderAddIcon, FolderRemoveIcon, GridViewIcon,
  LabelIcon, LeftToRightListBulletIcon, PencilEdit01Icon, ViewIcon,
} from "@hugeicons/core-free-icons";
import { HeaderActions } from "@/components/shared/header-actions";
import Link from "@/components/shared/link";
import { QueryContent } from "@/components/shared/query-content";
import { Segmented } from "@/components/shared/segmented";
import { ActionBar, ActionBarSeparator } from "@/components/ui/action-bar";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ContextMenuItem, ContextMenuSeparator } from "@/components/ui/context-menu";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { FloatingSheet, FloatingSheetContent, FloatingSheetFooter, FloatingSheetHeader, FloatingSheetTitle } from "@/components/ui/floating-sheet";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { staffAcademyHref } from "@/lib/routing";
import { LabelManager, LabelsMenuItems, LabelsSubmenu, labelsQueryKey, useLabels } from "@/modules/labels";
import { useQuestionActions } from "./actions";
import type { BankCollection, BankDetail, BankPage, BankSummary, QuestionEdit } from "./bank-contract";
import { useBankBrowse } from "./browse";
import { CollectionDialog } from "./collection-dialog";
import { collectionIcon, CollectionPicker, CollectionShelf, DocumentsShelf } from "./collections";
import { QuestionEditor } from "./editor";
import { AddToCollection, useMembership } from "./membership";
import { QuestionPreview } from "./preview";
import { BankSearch, QuestionList, type GroupBy, type ViewLayout } from "./question-list";
import { bankDetailOptions, bankKeys, collectionLabel, collectionsOptions, fileTitle, questionTitle, type BankScope } from "./queries";

type ShelfTab = "questions" | "documents" | "topics" | "collections" | "archived";
type GroupPreference = "auto" | GroupBy;

const plural = (count: number) => count === 1 ? "question" : `${count} questions`;
// Open a dialog or popover only after the menu has closed, so its dismissal cannot close the next overlay.
const afterMenu = (open: () => void) => requestAnimationFrame(open);

const CONTEXT_MENU = { Item: ContextMenuItem, Separator: ContextMenuSeparator };
const DROPDOWN_MENU = { Item: DropdownMenuItem, Separator: DropdownMenuSeparator };

function TabCount({ value }: { value: number | undefined }) {
  if (value === undefined) return null;
  return <span className="ms-1 text-xs font-normal text-muted-foreground tabular-nums">{" "}{value.toLocaleString()}</span>;
}

/** Shared row actions rendered inside either a ContextMenu or a DropdownMenu without duplicating handlers. */
function QuestionMenuItems({
  menu, row, academyId, archived, removable, onOpen, onEdit, onAddToCollection, onApplyLabel, onManageLabels, onRemoveFromCollection, onArchive, onDelete,
}: {
  menu: "context" | "dropdown";
  row: BankSummary;
  academyId: string;
  archived: boolean;
  removable?: BankCollection;
  onOpen: () => void;
  onEdit: () => void;
  onAddToCollection: () => void;
  onApplyLabel: (labelId: string, applied: boolean) => void;
  onManageLabels: () => void;
  onRemoveFromCollection: (collection: BankCollection) => void;
  onArchive: (archived: boolean) => void;
  onDelete: () => void;
}) {
  const { Item, Separator } = menu === "context" ? CONTEXT_MENU : DROPDOWN_MENU;
  return <>
    <Item onSelect={onOpen}><HugeiconsIcon icon={ViewIcon} strokeWidth={1.5} />Open</Item>
    <Item onSelect={onEdit}><HugeiconsIcon icon={PencilEdit01Icon} strokeWidth={1.5} />Edit</Item>
    <Item onSelect={() => afterMenu(onAddToCollection)}><HugeiconsIcon icon={FolderAddIcon} strokeWidth={1.5} />Add to collection</Item>
    <LabelsSubmenu menu={menu} academyId={academyId} domain="questions" applied={row.labels}
      onApply={onApplyLabel} onManage={onManageLabels} />
    {removable && <Item onSelect={() => onRemoveFromCollection(removable)}>
      <HugeiconsIcon icon={FolderRemoveIcon} strokeWidth={1.5} />Remove from {removable.kind === "topic" ? "topic" : "collection"}
    </Item>}
    <Separator />
    {archived
      ? <Item onSelect={() => onArchive(false)}><HugeiconsIcon icon={ArchiveRestoreIcon} strokeWidth={1.5} />Restore</Item>
      : <Item onSelect={() => onArchive(true)}><HugeiconsIcon icon={Archive02Icon} strokeWidth={1.5} />Archive</Item>}
    <Item variant="destructive" onSelect={() => afterMenu(onDelete)}><HugeiconsIcon icon={Delete02Icon} strokeWidth={1.5} />Delete</Item>
  </>;
}

/** Saved-question library: shelf directories, searchable scope picker, dual-view grouped questions, and stepper inspector. */
export function QuestionLibraryPage({ scope }: { scope: BankScope }) {
  const importHref = staffAcademyHref(scope.academySlug, "/question-bank/import");
  const collections = useQuery(collectionsOptions(scope));
  const browse = useBankBrowse(scope);
  const [tab, setTab] = useState<ShelfTab>("questions");
  const [layout, setLayout] = useState<ViewLayout>("list");
  const [groupPref, setGroupPref] = useState<GroupPreference>("auto");
  const [active, setActive] = useState<BankSummary>();
  const [editing, setEditing] = useState(false);
  const [editError, setEditError] = useState("");
  const [pending, setPending] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [adding, setAdding] = useState<string[] | null>(null);
  const [deleting, setDeleting] = useState<string[] | null>(null);
  const update = useMembership(scope);
  const actions = useQuestionActions(scope);
  const client = useQueryClient();
  const detail = useQuery({ ...bankDetailOptions(scope, active?.id ?? ""), enabled: !!active });
  const labels = useLabels(scope.academyId, "questions").data ?? [];
  const [managing, setManaging] = useState<{ open: boolean; opener: HTMLElement | null }>({ open: false, opener: null });

  const list = collections.data?.collections ?? [];
  const current = list.find(collection => collection.id === browse.collectionId);
  const parentDoc = current?.kind === "source_section" && current.parentId ? list.find(c => c.id === current.parentId) : undefined;
  const removable = current && (current.kind === "topic" || current.kind === "custom") ? current : undefined;
  const heading = browse.archived ? "Archived" : current ? collectionLabel(current) : "All questions";

  const topicCount = collections.data ? list.filter(c => c.kind === "topic").length : undefined;
  const docCount = collections.data ? list.filter(c => c.kind === "source_document").length : undefined;
  const customCount = collections.data ? list.filter(c => c.kind === "custom").length : undefined;

  const effectiveGroupBy: GroupBy = groupPref !== "auto"
    ? groupPref
    : current?.kind === "source_document" || current?.kind === "source_section" ? "page" : "document";

  function open(row: BankSummary | undefined) {
    setActive(row);
    setEditing(false);
    setEditError("");
  }

  function choose(collection: BankCollection | null) {
    browse.setCollection(collection?.id ?? null);
    setSelected(new Set());
    setTab("questions");
  }

  function handleTabChange(next: string) {
    const value = next as ShelfTab;
    setTab(value);
    if (value === "archived") {
      browse.setArchived();
      setSelected(new Set());
    } else if (value === "questions" && browse.archived) {
      browse.setCollection(null);
      setSelected(new Set());
    }
  }

  const forget = (ids: string[]) => {
    setSelected(previous => new Set([...previous].filter(id => !ids.includes(id))));
    if (active && ids.includes(active.id)) open(undefined);
  };

  async function remove(collection: BankCollection, ids: string[]) {
    const message = await update(collection.id, ids, false);
    if (message) toast.error(message);
    else if (message === undefined) setSelected(previous => new Set([...previous].filter(id => !ids.includes(id))));
  }

  async function archive(ids: string[], archived: boolean) {
    const message = await actions.archive(ids, archived);
    if (message === null) return;
    if (message) { toast.error(message); return; }
    forget(ids);
    toast.success(`${archived ? "Archived" : "Restored"} ${plural(ids.length)}`, {
      action: { label: "Undo", onClick: () => void actions.archive(ids, !archived) },
    });
  }

  async function destroy(ids: string[]) {
    setPending(true);
    const message = await actions.remove(ids);
    setPending(false);
    if (message === null) return;
    if (message) { toast.error(message); return; }
    setDeleting(null);
    forget(ids);
    toast.success(`Deleted ${plural(ids.length)}`);
  }

  async function save(question: BankDetail, changes: QuestionEdit) {
    if (pending) return;
    setPending(true); setEditError("");
    const message = await actions.update(question.id, changes);
    setPending(false);
    if (message === null) return;
    if (message) { setEditError(message); if (!editing) toast.error(message); return; }
    setEditing(false);
  }

  // Optimistic: the choice shows at once and rolls back if the save fails.
  async function answer(question: BankDetail, key: string | null) {
    const { prompt, choices, modelAnswer } = question.payload;
    const cacheKey = bankKeys.detail(scope, question.id);
    client.setQueryData(cacheKey, { ...question, payload: { ...question.payload, answer: key } });
    const message = await actions.update(question.id, { prompt, choices, answer: key, modelAnswer: modelAnswer ?? "" });
    if (message === undefined) return;
    client.setQueryData(cacheKey, question);
    if (message) toast.error(message);
  }

  // Optimistic: rows and the open preview show the change at once; the command's refresh settles it.
  async function label(ids: string[], labelId: string, applied: boolean) {
    const change = (currentIds: string[]) => applied ? [...new Set([...currentIds, labelId])] : currentIds.filter(id => id !== labelId);
    client.setQueriesData<BankPage>({ queryKey: bankKeys.lists(scope) }, page => page && {
      ...page, rows: page.rows.map(row => ids.includes(row.id) ? { ...row, labels: change(row.labels) } : row),
    });
    for (const id of ids) client.setQueryData<BankDetail>(bankKeys.detail(scope, id), question => question && { ...question, labels: change(question.labels) });
    const message = await actions.label(ids, labelId, applied);
    if (message === "This label no longer exists.") void client.invalidateQueries({ queryKey: labelsQueryKey(scope.academyId, "questions") });
    if (message) toast.error(message);
  }

  const manageLabels = () => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    afterMenu(() => setManaging({ open: true, opener }));
  };

  const rows = browse.page.data?.rows ?? [];
  const pageRows = rows.filter(row => selected.has(row.id));
  const common = labels.filter(item => pageRows.length > 0 && pageRows.every(row => row.labels.includes(item.id))).map(item => item.id);

  const select = (id: string, on: boolean) => setSelected(previous => {
    const next = new Set(previous);
    if (on && next.size < 100) next.add(id);
    else if (!on) next.delete(id);
    return next;
  });

  const selectPage = (pageIds: string[], on: boolean) => setSelected(previous => {
    const next = new Set(previous);
    if (on) {
      for (const id of pageIds) {
        if (next.size >= 100) break;
        next.add(id);
      }
    } else {
      for (const id of pageIds) next.delete(id);
    }
    return next;
  });

  const renderMenu = (menu: "context" | "dropdown", row: BankSummary) => (
    <QuestionMenuItems
      menu={menu}
      row={row}
      academyId={scope.academyId}
      archived={browse.archived}
      removable={removable}
      onOpen={() => open(row)}
      onEdit={() => { open(row); setEditing(true); }}
      onAddToCollection={() => setAdding([row.id])}
      onApplyLabel={(labelId, on) => void label([row.id], labelId, on)}
      onManageLabels={manageLabels}
      onRemoveFromCollection={collection => void remove(collection, [row.id])}
      onArchive={on => void archive([row.id], on)}
      onDelete={() => setDeleting([row.id])}
    />
  );

  const ids = [...selected];
  const activeIndex = active ? rows.findIndex(row => row.id === active.id) : -1;
  const prevRow = activeIndex > 0 ? rows[activeIndex - 1] : undefined;
  const nextRow = activeIndex >= 0 && activeIndex < rows.length - 1 ? rows[activeIndex + 1] : undefined;

  // Warm the two questions on each side of the open one so stepping feels instant.
  const neighborIds = activeIndex < 0 ? "" : rows.slice(Math.max(0, activeIndex - 2), activeIndex + 3)
    .filter(row => row.id !== active?.id).map(row => row.id).join(",");
  useEffect(() => {
    for (const id of neighborIds ? neighborIds.split(",") : []) void client.prefetchQuery(bankDetailOptions(scope, id));
  }, [neighborIds, client, scope]);

  const questionsView = (
    <section aria-label="Questions" className="flex min-w-0 flex-col gap-4">
      {current && !browse.archived && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-muted/30 px-3 py-2 text-sm">
          <Button type="button" variant="ghost" size="xs" className="gap-1 text-muted-foreground" onClick={() => choose(null)}>
            <HugeiconsIcon icon={ArrowLeft01Icon} strokeWidth={1.5} className="size-3.5" />All questions
          </Button>
          {parentDoc && <>
            <span aria-hidden="true" className="text-muted-foreground">/</span>
            <Button type="button" variant="ghost" size="xs" className="max-w-52 text-muted-foreground" onClick={() => choose(parentDoc)}>
              <span dir="auto" className="truncate">{parentDoc.name}</span>
            </Button>
          </>}
          <span aria-hidden="true" className="text-muted-foreground">/</span>
          <span className="flex min-w-0 items-center gap-1.5 font-medium">
            <HugeiconsIcon icon={collectionIcon(current.kind)} strokeWidth={1.5} className="size-4 shrink-0 text-muted-foreground" />
            <span dir="auto" className="truncate">{collectionLabel(current)}</span>
            <Badge variant="secondary" className="h-5 px-1.5 text-[11px] font-normal tabular-nums">{current.count.toLocaleString()}</Badge>
          </span>
          {(current.kind === "topic" || current.kind === "custom") && (
            <CollectionDialog scope={scope} target={{ kind: current.kind, collection: current }}
              trigger={<Button type="button" variant="ghost" size="icon-xs" aria-label={`Rename ${current.name}`}><HugeiconsIcon icon={PencilEdit01Icon} strokeWidth={1.5} /></Button>} />
          )}
          <Button type="button" variant="ghost" size="xs" className="ms-auto text-muted-foreground" aria-label="Clear collection filter" onClick={() => choose(null)}>
            <HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.5} />Clear
          </Button>
        </div>
      )}

      <div className="flex flex-col gap-2.5 md:flex-row md:items-center">
        <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1 sm:max-w-xs"><BankSearch browse={browse} id="qb-library-search" /></div>
          {!browse.archived && (
            <CollectionPicker collections={list} total={collections.data?.total ?? browse.total}
              activeId={browse.collectionId} disabled={collections.isPending && !collections.data} onChoose={choose} />
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 md:ms-auto">
          <Select value={groupPref} onValueChange={value => setGroupPref(value as GroupPreference)}>
            <SelectTrigger size="sm" aria-label="Group by" className="h-9 w-auto min-w-36 gap-2">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              <SelectItem value="auto">Group: Auto ({effectiveGroupBy === "page" ? "Page" : "Document"})</SelectItem>
              <SelectItem value="document">Group: Document</SelectItem>
              <SelectItem value="page">Group: Source page</SelectItem>
              <SelectItem value="topic">Group: Topic</SelectItem>
              <SelectItem value="status">Group: Answer status</SelectItem>
              <SelectItem value="none">No grouping</SelectItem>
            </SelectContent>
          </Select>
          <Segmented label="View" value={layout} className="h-9" hideSelectedHint onChange={setLayout} options={[
            { value: "list", hint: "List view", label: <HugeiconsIcon icon={LeftToRightListBulletIcon} strokeWidth={1.5} className="size-4" aria-hidden="true" /> },
            { value: "cards", hint: "Card view", label: <HugeiconsIcon icon={GridViewIcon} strokeWidth={1.5} className="size-4" aria-hidden="true" /> },
          ]} />
        </div>
      </div>

      <QuestionList
        browse={browse}
        activeId={active?.id}
        selected={selected}
        collections={list}
        labels={labels}
        layout={layout}
        groupBy={effectiveGroupBy}
        menu={row => renderMenu("context", row)}
        rowMenu={row => renderMenu("dropdown", row)}
        onSelect={select}
        onSelectPage={selectPage}
        onOpen={row => selected.size ? select(row.id, !selected.has(row.id)) : open(row)}
        emptyAction={<Button asChild size="sm"><Link href={importHref}>Import PDF</Link></Button>}
      />
    </section>
  );

  return <main className="page-shell">
    <h1 className="sr-only">{heading}</h1>
    <HeaderActions>
      <LabelManager academyId={scope.academyId} domain="questions" open={managing.open} opener={managing.opener}
        onOpenChange={next => setManaging(currentState => next ? { open: next, opener: currentState.opener } : { ...currentState, open: false })}
        onChanged={() => void client.invalidateQueries({ queryKey: bankKeys.root(scope) })} />
      <Button asChild size="sm"><Link href={importHref}><HugeiconsIcon icon={FileUploadIcon} strokeWidth={1.5} />Import PDF</Link></Button>
    </HeaderActions>

    <Tabs value={tab} onValueChange={handleTabChange} className="gap-5">
      <TabsList variant="line" aria-label="Library sections" className="w-full justify-start overflow-x-auto border-b">
        <TabsTrigger value="questions" className="flex-none">Questions<TabCount value={collections.data?.total} /></TabsTrigger>
        <TabsTrigger value="documents" className="flex-none">Documents<TabCount value={docCount} /></TabsTrigger>
        <TabsTrigger value="topics" className="flex-none">Topics<TabCount value={topicCount} /></TabsTrigger>
        <TabsTrigger value="collections" className="flex-none">Collections<TabCount value={customCount} /></TabsTrigger>
        <TabsTrigger value="archived" className="flex-none">Archived<TabCount value={collections.data?.archived} /></TabsTrigger>
      </TabsList>

      <TabsContent value="questions">{questionsView}</TabsContent>
      <TabsContent value="documents">
        <DocumentsShelf query={collections} onChoose={choose}
          importAction={<Button asChild size="sm"><Link href={importHref}><HugeiconsIcon icon={FileUploadIcon} strokeWidth={1.5} />Import PDF</Link></Button>} />
      </TabsContent>
      <TabsContent value="topics"><CollectionShelf scope={scope} kind="topic" query={collections} onChoose={choose} /></TabsContent>
      <TabsContent value="collections"><CollectionShelf scope={scope} kind="custom" query={collections} onChoose={choose} /></TabsContent>
      <TabsContent value="archived">{questionsView}</TabsContent>
    </Tabs>

    <FloatingSheet open={!!active} onOpenChange={next => { if (!next && !pending) open(undefined); }}>
      <FloatingSheetContent className="w-xl gap-0" showCloseButton={!pending}>
        <FloatingSheetHeader className="shrink-0 gap-1 border-b px-6 py-5 pr-14">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <FloatingSheetTitle className="flex min-w-0 items-center gap-2 text-xl font-semibold" dir="auto">
              <span className="truncate">{editing ? `Edit ${questionTitle(active?.printedNumber).toLowerCase()}` : questionTitle(active?.printedNumber)}</span>
              {detail.data?.archived && <Badge variant="secondary" className="font-normal">Archived</Badge>}
            </FloatingSheetTitle>
            {detail.data && !editing && (
              <div className="flex items-center gap-1">
                {rows.length > 1 && activeIndex >= 0 && (
                  <div className="flex items-center gap-0.5 pe-1">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button type="button" variant="ghost" size="icon-xs" aria-label="Previous question" disabled={!prevRow} onClick={() => prevRow && open(prevRow)}>
                          <HugeiconsIcon icon={ArrowLeft01Icon} strokeWidth={1.5} />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>Previous question</TooltipContent>
                    </Tooltip>
                    <span className="px-1 text-xs text-muted-foreground tabular-nums">{activeIndex + 1}/{rows.length}</span>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button type="button" variant="ghost" size="icon-xs" aria-label="Next question" disabled={!nextRow} onClick={() => nextRow && open(nextRow)}>
                          <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>Next question</TooltipContent>
                    </Tooltip>
                  </div>
                )}
                <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
                  <HugeiconsIcon icon={PencilEdit01Icon} strokeWidth={1.5} />Edit
                </Button>
              </div>
            )}
          </div>
          {active && <p className="truncate text-sm text-muted-foreground" dir="auto">
            {[active.file && fileTitle(active.file), active.page && `Page ${active.page}`].filter(Boolean).join(" · ")}
          </p>}
        </FloatingSheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-6">
          {active && <QueryContent query={detail} label="question" isEmpty={() => false} emptyTitle="">
            {data => editing
              ? <QuestionEditor key={data.id} detail={data} formId="qb-edit" error={editError} pending={pending} onSubmit={changes => void save(data, changes)} />
              : <QuestionPreview detail={data} collections={list} labels={labels} academySlug={scope.academySlug}
                  onAnswer={pending ? undefined : key => void answer(data, key)}
                  onRemove={collection => void remove(collection, [data.id])} />}
          </QueryContent>}
        </div>
        {detail.data && <FloatingSheetFooter className="shrink-0 flex-row items-center gap-2 border-t px-6 py-4">
          {editing ? <>
            <Button variant="ghost" className="ms-auto" disabled={pending} onClick={() => { setEditing(false); setEditError(""); }}>Cancel</Button>
            <Button type="submit" form="qb-edit" disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
          </> : <>
            {(() => {
              const id = detail.data.id;
              const restoring = detail.data.archived;
              return <>
                <Tooltip>
                  <TooltipTrigger asChild><Button variant="ghost" size="icon-sm" aria-label={restoring ? "Restore" : "Archive"} onClick={() => void archive([id], !restoring)}>
                    <HugeiconsIcon icon={restoring ? ArchiveRestoreIcon : Archive02Icon} strokeWidth={1.5} />
                  </Button></TooltipTrigger>
                  <TooltipContent>{restoring ? "Restore" : "Archive"}</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild><Button variant="ghost" size="icon-sm" aria-label="Delete" className="text-destructive hover:text-destructive" onClick={() => setDeleting([id])}>
                    <HugeiconsIcon icon={Delete02Icon} strokeWidth={1.5} />
                  </Button></TooltipTrigger>
                  <TooltipContent>Delete</TooltipContent>
                </Tooltip>
              </>;
            })()}
            <span className="ms-auto" />
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button size="sm" variant="ghost"><HugeiconsIcon icon={LabelIcon} strokeWidth={1.5} />Labels</Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="max-h-80 min-w-44 overflow-y-auto">
                <LabelsMenuItems menu="dropdown" academyId={scope.academyId} domain="questions" applied={detail.data.labels}
                  onApply={(labelId, on) => void label([detail.data.id], labelId, on)} onManage={manageLabels} />
              </DropdownMenuContent>
            </DropdownMenu>
            <AddToCollection scope={scope} collections={list} questionIds={[detail.data.id]} label="Collection" variant="ghost" />
          </>}
        </FloatingSheetFooter>}
      </FloatingSheetContent>
    </FloatingSheet>

    <AddToCollection scope={scope} collections={list} questionIds={adding ?? []} open={!!adding} onOpenChange={next => { if (!next) setAdding(null); }} />

    <AlertDialog open={!!deleting} onOpenChange={next => { if (!next && !pending) setDeleting(null); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {plural(deleting?.length ?? 1)}?</AlertDialogTitle>
          <AlertDialogDescription>This permanently removes {deleting?.length === 1 ? "it" : "them"} from the question bank. Copies already added to assessments stay.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" disabled={pending} onClick={event => { event.preventDefault(); if (deleting) void destroy(deleting); }}>
            {pending ? "Deleting…" : "Delete"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>

    {selected.size > 0 && <ActionBar aria-label="Selected questions">
      <span role="status" className="px-2 font-medium tabular-nums">{selected.size} selected</span>
      <ActionBarSeparator />
      <AddToCollection scope={scope} collections={list} questionIds={ids} variant="ghost" label="Collection" onDone={() => setSelected(new Set())} />
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button size="sm" variant="ghost"><HugeiconsIcon icon={LabelIcon} strokeWidth={1.5} />Labels</Button></DropdownMenuTrigger>
        <DropdownMenuContent className="max-h-80 min-w-44 overflow-y-auto">
          <LabelsMenuItems menu="dropdown" academyId={scope.academyId} domain="questions" applied={common}
            onApply={(labelId, on) => void label(ids, labelId, on)} onManage={manageLabels} />
        </DropdownMenuContent>
      </DropdownMenu>
      {removable && <Button size="sm" variant="ghost" onClick={() => void remove(removable, ids)}>
        <HugeiconsIcon icon={FolderRemoveIcon} strokeWidth={1.5} />Remove from {removable.kind === "topic" ? "topic" : "collection"}
      </Button>}
      {browse.archived
        ? <Button size="sm" variant="ghost" onClick={() => void archive(ids, false)}><HugeiconsIcon icon={ArchiveRestoreIcon} strokeWidth={1.5} />Restore</Button>
        : <Button size="sm" variant="ghost" onClick={() => void archive(ids, true)}><HugeiconsIcon icon={Archive02Icon} strokeWidth={1.5} />Archive</Button>}
      <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setDeleting(ids)}>
        <HugeiconsIcon icon={Delete02Icon} strokeWidth={1.5} />Delete
      </Button>
      <Button size="icon-sm" variant="ghost" aria-label="Clear selection" onClick={() => setSelected(new Set())}>
        <HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.5} />
      </Button>
    </ActionBar>}
  </main>;
}
