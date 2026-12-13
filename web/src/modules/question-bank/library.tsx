import { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { toast } from "sonner";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Add01Icon, Archive02Icon, ArchiveRestoreIcon, ArrowDown01Icon, ArrowLeft01Icon, ArrowRight01Icon, BookOpen01Icon, Cancel01Icon,
  Delete02Icon, File01Icon, FileUploadIcon, FolderAddIcon, FolderLibraryIcon, FolderRemoveIcon, LabelIcon, Layers01Icon, PencilEdit01Icon, Tag01Icon, UnfoldLessIcon, UnfoldMoreIcon, ViewIcon,
} from "@hugeicons/core-free-icons";
import { ImagesProvider } from "@/components/shared/assessment/images/context";
import { useBreadcrumbTrail, type BreadcrumbSegment } from "@/components/shared/breadcrumb-title";
import { HeaderActions } from "@/components/shared/header-actions";
import Link from "@/components/shared/link";
import { QueryContent } from "@/components/shared/query-content";
import { Segmented, type Choice } from "@/components/shared/segmented";
import { cn } from "@/lib/utils";
import { ActionBar, ActionBarSeparator } from "@/components/ui/action-bar";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { ContextMenuItem, ContextMenuSeparator } from "@/components/ui/context-menu";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { FloatingSheet, FloatingSheetContent, FloatingSheetFooter, FloatingSheetHeader, FloatingSheetTitle } from "@/components/ui/floating-sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { staffAcademyHref } from "@/lib/routing";
import { LabelManager, LabelsMenuItems, LabelsSubmenu, labelsQueryKey, useLabels } from "@/modules/labels";
import { useQuestionActions } from "./actions";
import type { BankCollection, BankDetail, BankPage, BankSummary, QuestionEdit } from "./bank-contract";
import { useBankBrowse } from "./browse";
import { CollectionDialog } from "./collection-dialog";
import { CollectionPicker } from "./collections";
import { QuestionEditor } from "./editor";
import { buildCollectionCrumbs, DocumentSectionsStrip, FolderGroupGrid, folderGroupOf, type LibraryRootTab } from "./folders";
import { AddToCollection, useMembership } from "./membership";
import { QuestionPreview } from "./preview";
import { BankSearch, QuestionList, type GroupBy, type ViewLayout } from "./question-list";
import { bankDetailOptions, bankKeys, collectionLabel, collectionsOptions, fileTitle, originLabel, questionTitle, type BankScope } from "./queries";
import { BankViewOptions, type GroupPreference } from "./view-options";

const EMPTY_COLLECTIONS: BankCollection[] = [];
const ROOT_TAB_ORDER: LibraryRootTab[] = ["sources", "topics", "collections", "all", "archived"];
const VIEW_EASE = [0.22, 1, 0.36, 1] as const;
const plural = (count: number) => count === 1 ? "question" : `${count} questions`;
// Open a dialog or popover only after the menu has closed, so its dismissal cannot close the next overlay.
const afterMenu = (open: () => void) => requestAnimationFrame(open);

const CONTEXT_MENU = { Item: ContextMenuItem, Separator: ContextMenuSeparator };
const DROPDOWN_MENU = { Item: DropdownMenuItem, Separator: DropdownMenuSeparator };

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

/** Saved-question library: Segmented root over Drive-style box folders, site-header breadcrumbs, and FloatingSheet inspector. */
export function QuestionLibraryPage({ scope, manage = true }: { scope: BankScope; manage?: boolean }) {
  const importHref = staffAcademyHref(scope.academySlug, "/question-bank/import");
  const collections = useQuery(collectionsOptions(scope));
  const browse = useBankBrowse(scope);
  const [rootTab, setRootTab] = useState<LibraryRootTab>("sources");
  const [activeCollectionId, setActiveCollectionId] = useState<string | null>(null);
  const [navDirection, setNavDirection] = useState<-1 | 0 | 1>(0);
  const [layout, setLayout] = useState<ViewLayout>("list");
  const [groupPref, setGroupPref] = useState<GroupPreference>("auto");
  const [groupState, setGroupState] = useState<{ canToggle: boolean; anyCollapsed: boolean }>({ canToggle: false, anyCollapsed: false });
  const [groupToggleSignal, setGroupToggleSignal] = useState<{ expand: boolean; seq: number } | null>(null);
  const handleGroupStateChange = useCallback((next: { canToggle: boolean; anyCollapsed: boolean }) => {
    setGroupState(prev => prev.canToggle === next.canToggle && prev.anyCollapsed === next.anyCollapsed ? prev : next);
  }, []);
  const reduceMotion = useReducedMotion();
  const [active, setActive] = useState<BankSummary>();
  const [editing, setEditing] = useState(false);
  const [editError, setEditError] = useState("");
  const [pending, setPending] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [adding, setAdding] = useState<string[] | null>(null);
  const [deleting, setDeleting] = useState<string[] | null>(null);
  const [creating, setCreating] = useState<"topic" | "custom" | null>(null);
  const [renamingCurrent, setRenamingCurrent] = useState(false);
  const update = useMembership(scope);
  const actions = useQuestionActions(scope);
  const client = useQueryClient();
  const detail = useQuery({ ...bankDetailOptions(scope, active?.id ?? ""), enabled: !!active });
  const labels = useLabels(scope.academyId, "questions").data ?? [];
  const [managing, setManaging] = useState<{ open: boolean; opener: HTMLElement | null }>({ open: false, opener: null });

  const list = collections.data?.collections ?? EMPTY_COLLECTIONS;
  const current = activeCollectionId ? list.find(collection => collection.id === activeCollectionId) : undefined;
  const childSections = current?.kind === "source_document"
    ? list.filter(collection => collection.kind === "source_section" && collection.parentId === current.id)
    : EMPTY_COLLECTIONS;
  const removable = current && (current.kind === "topic" || current.kind === "custom") ? current : undefined;

  const heading = current
    ? collectionLabel(current)
    : rootTab === "archived" ? "Archived" : rootTab === "all" ? "All questions" : "Question bank";

  const effectiveGroupBy: GroupBy = groupPref !== "auto"
    ? groupPref
    : current?.kind === "source_document" || current?.kind === "source_section" ? "page" : "document";

  function open(row: BankSummary | undefined) {
    setActive(row);
    setEditing(false);
    setEditError("");
  }

  function switchRootTab(next: LibraryRootTab, options?: { keepSearch?: boolean }) {
    if (activeCollectionId) setNavDirection(-1);
    else {
      const from = ROOT_TAB_ORDER.indexOf(rootTab);
      const to = ROOT_TAB_ORDER.indexOf(next);
      setNavDirection(to > from ? 1 : to < from ? -1 : 0);
    }
    setActiveCollectionId(null);
    setRootTab(next);
    setSelected(new Set());
    if (!options?.keepSearch) browse.setText("");
    if (next === "archived") browse.setArchived();
    else browse.setCollection(null);
  }

  function openCollection(collection: BankCollection) {
    const steppingUp = Boolean(current?.parentId && current.parentId === collection.id);
    setNavDirection(steppingUp ? -1 : 1);
    setRootTab(folderGroupOf(collection.kind));
    setActiveCollectionId(collection.id);
    setSelected(new Set());
    browse.setText("");
    browse.setCollection(collection.id);
  }

  function chooseCollection(collection: BankCollection | null) {
    if (collection) openCollection(collection);
    else switchRootTab("all");
  }

  const headerTrail = useMemo<BreadcrumbSegment[] | null>(() => {
    if (!activeCollectionId) return null;
    const crumbs = buildCollectionCrumbs(activeCollectionId, list, "header");
    return crumbs.map((crumb, index) => index === crumbs.length - 1
      ? { label: crumb.label }
      : {
          label: crumb.label,
          onClick: () => {
            const target = crumb.target;
            if (target.kind === "root") switchRootTab(target.tab ?? rootTab);
            else {
              const found = list.find(c => c.id === target.id);
              if (found) openCollection(found);
            }
          },
        });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCollectionId, list, rootTab]);
  useBreadcrumbTrail(headerTrail);

  const rootOptions = useMemo<Choice<LibraryRootTab>[]>(() => {
    const specs: { value: LibraryRootTab; label: string; icon: typeof BookOpen01Icon }[] = [
      { value: "sources", label: "Sources", icon: BookOpen01Icon },
      { value: "topics", label: "Topics", icon: Tag01Icon },
      { value: "collections", label: "Collections", icon: FolderLibraryIcon },
      { value: "all", label: "All", icon: Layers01Icon },
    ];
    if (manage) specs.push({ value: "archived", label: "Archived", icon: Archive02Icon });
    return specs.map(spec => ({
      value: spec.value,
      hint: spec.label,
      label: (
        <>
          <HugeiconsIcon icon={spec.icon} strokeWidth={1.5} className="size-4" aria-hidden="true" />
          <span className={cn("grid transition-[grid-template-columns,margin-left] duration-200 ease-out motion-reduce:transition-none",
            rootTab === spec.value ? "ml-1.5 grid-cols-[1fr]" : "grid-cols-[0fr]")}>
            <span className="overflow-hidden">{spec.label}</span>
          </span>
        </>
      ),
    }));
  }, [manage, rootTab]);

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

  const showingFolders = !activeCollectionId && !browse.query && (rootTab === "sources" || rootTab === "topics" || rootTab === "collections");
  const showingQuestions = !showingFolders;
  const importButton = manage ? (
    <Button asChild size="sm"><Link href={importHref}><HugeiconsIcon icon={FileUploadIcon} strokeWidth={1.5} />Import PDF</Link></Button>
  ) : undefined;

  return <ImagesProvider academyId={scope.academyId}><main className="page-shell">
    <h1 className="sr-only">{heading}</h1>

    <HeaderActions>
      <div className="max-w-[calc(100vw-10rem)] overflow-x-auto">
        <Segmented
          label="Browse question bank"
          value={rootTab}
          options={rootOptions}
          hideSelectedHint
          onChange={next => switchRootTab(next)}
          className="h-9"
        />
      </div>
    </HeaderActions>

    <div className="flex min-w-0 flex-col gap-5">
      <div className="rise-in flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <div className="min-w-0 flex-1 sm:max-w-xs"><BankSearch browse={browse} id="qb-library-search" /></div>
          {rootTab !== "archived" && (
            <CollectionPicker collections={list} total={collections.data?.total ?? browse.total}
              activeId={browse.collectionId} disabled={collections.isPending && !collections.data} onChoose={chooseCollection} />
          )}
          {manage && current && (current.kind === "topic" || current.kind === "custom") && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button type="button" variant="ghost" size="icon-sm" aria-label={`Rename ${current.name}`} onClick={() => setRenamingCurrent(true)}>
                  <HugeiconsIcon icon={PencilEdit01Icon} strokeWidth={1.5} />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Rename {current.name}</TooltipContent>
            </Tooltip>
          )}
          {activeCollectionId && browse.query && (
            <Button type="button" variant="ghost" size="sm" className="text-muted-foreground"
              onClick={() => switchRootTab("all", { keepSearch: true })}>
              Search all questions
            </Button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 lg:ms-auto">
          <ButtonGroup>
            {showingQuestions && groupState.canToggle && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button type="button" variant="outline" size="icon"
                    aria-label={groupState.anyCollapsed ? "Expand all groups" : "Collapse all groups"}
                    onClick={() => setGroupToggleSignal(prev => ({ expand: groupState.anyCollapsed, seq: (prev?.seq ?? 0) + 1 }))}>
                    <HugeiconsIcon icon={groupState.anyCollapsed ? UnfoldMoreIcon : UnfoldLessIcon} strokeWidth={1.5} />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{groupState.anyCollapsed ? "Expand all" : "Collapse all"}</TooltipContent>
              </Tooltip>
            )}
            {showingQuestions && <BankViewOptions layout={layout} onLayout={setLayout} groupPref={groupPref} effectiveGroupBy={effectiveGroupBy} onGroupPref={setGroupPref} />}
            {manage && <LabelManager academyId={scope.academyId} domain="questions" open={managing.open} opener={managing.opener}
              onOpenChange={next => setManaging(currentState => next ? { open: next, opener: currentState.opener } : { ...currentState, open: false })}
              onChanged={() => void client.invalidateQueries({ queryKey: bankKeys.root(scope) })} />}
          </ButtonGroup>
          {manage && (
            <>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button type="button" variant="outline">
                    <HugeiconsIcon icon={Add01Icon} strokeWidth={1.5} />New
                    <HugeiconsIcon icon={ArrowDown01Icon} strokeWidth={1.5} className="size-3.5 text-muted-foreground" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-44">
                  <DropdownMenuItem onSelect={() => afterMenu(() => setCreating("topic"))}>
                    <HugeiconsIcon icon={Tag01Icon} strokeWidth={1.5} />Topic
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => afterMenu(() => setCreating("custom"))}>
                    <HugeiconsIcon icon={FolderLibraryIcon} strokeWidth={1.5} />Collection
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button type="button">
                    <HugeiconsIcon icon={FileUploadIcon} strokeWidth={1.5} />Import
                    <HugeiconsIcon icon={ArrowDown01Icon} strokeWidth={1.5} className="size-3.5" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                  <DropdownMenuItem asChild>
                    <Link href={importHref}><HugeiconsIcon icon={BookOpen01Icon} strokeWidth={1.5} />From document (PDF)</Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem disabled>
                    <HugeiconsIcon icon={File01Icon} strokeWidth={1.5} />From JSON file
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          )}
        </div>
      </div>

      <AnimatePresence mode="wait" initial={false} custom={navDirection}>
        <motion.div
          key={showingFolders ? `folders:${rootTab}` : `view:${activeCollectionId ?? rootTab}`}
          custom={navDirection}
          initial={reduceMotion ? { opacity: 0 } : { opacity: 0, x: navDirection * 14 }}
          animate={{ opacity: 1, x: 0 }}
          exit={reduceMotion ? { opacity: 0 } : { opacity: 0, x: navDirection * -10 }}
          transition={{ duration: reduceMotion ? 0.08 : 0.18, ease: VIEW_EASE }}
          className="min-w-0">
          {showingFolders ? (
            <FolderGroupGrid
              key={rootTab}
              group={rootTab}
              collections={list}
              pending={collections.isPending && !collections.data}
              scope={scope}
              manage={manage}
              surface="filled"
              onOpenCollection={openCollection}
              importAction={rootTab === "sources" ? importButton : undefined}
            />
          ) : (
            <section aria-label="Questions" className="flex min-w-0 flex-col gap-5">
              {current?.kind === "source_document" && childSections.length > 0 && !browse.query && (
                <DocumentSectionsStrip
                  documentName={current.name}
                  sections={childSections}
                  surface="filled"
                  onOpenSection={openCollection}
                />
              )}

              <QuestionList
                browse={browse}
                activeId={active?.id}
                selected={selected}
                collections={list}
                labels={labels}
                layout={layout}
                groupBy={effectiveGroupBy}
                defaultCollapsed={rootTab === "all" && !activeCollectionId && !browse.query}
                groupToggleSignal={groupToggleSignal}
                onGroupStateChange={handleGroupStateChange}
                menu={manage ? row => renderMenu("context", row) : undefined}
                rowMenu={manage ? row => renderMenu("dropdown", row) : undefined}
                onSelect={manage ? select : undefined}
                onOpen={row => selected.size ? select(row.id, !selected.has(row.id)) : open(row)}
                onBroadenSearch={activeCollectionId && browse.query ? () => switchRootTab("all", { keepSearch: true }) : undefined}
                emptyAction={manage ? <Button asChild size="sm"><Link href={importHref}>Import PDF</Link></Button> : undefined}
              />
            </section>
          )}
        </motion.div>
      </AnimatePresence>
    </div>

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
                {manage && <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
                  <HugeiconsIcon icon={PencilEdit01Icon} strokeWidth={1.5} />Edit
                </Button>}
              </div>
            )}
          </div>
          {active && <p className="truncate text-sm text-muted-foreground" dir="auto">
            {[active.file && fileTitle(active.file), active.page && `Page ${active.page}`].filter(Boolean).join(" · ") || originLabel(active.origin)}
          </p>}
        </FloatingSheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-6">
          {active && <QueryContent query={detail} label="question" isEmpty={() => false} emptyTitle="">
            {data => editing
              ? <QuestionEditor key={data.id} detail={data} formId="qb-edit" error={editError} pending={pending} onSubmit={changes => void save(data, changes)} />
              : <QuestionPreview detail={data} collections={list} labels={labels} academySlug={scope.academySlug}
                  onAnswer={pending || !manage ? undefined : key => void answer(data, key)}
                  onRemove={manage ? collection => void remove(collection, [data.id]) : undefined} />}
          </QueryContent>}
        </div>
        {manage && detail.data && <FloatingSheetFooter className="shrink-0 flex-row items-center gap-2 border-t px-6 py-4">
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

    {manage && creating && (
      <CollectionDialog scope={scope} target={{ kind: creating }} open onOpenChange={next => { if (!next) setCreating(null); }} />
    )}

    {manage && current && (current.kind === "topic" || current.kind === "custom") && renamingCurrent && (
      <CollectionDialog scope={scope} target={{ kind: current.kind, collection: current }} open onOpenChange={next => { if (!next) setRenamingCurrent(false); }} />
    )}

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

    {manage && selected.size > 0 && <ActionBar aria-label="Selected questions">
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
  </main></ImagesProvider>;
}
