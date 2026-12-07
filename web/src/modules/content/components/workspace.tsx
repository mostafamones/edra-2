import { newUuid } from "@/lib/uuid";
import { useCallback, useRef, useState } from "react";
import Link from "@/components/shared/link";
import { useRouter } from "@/lib/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon, AlertCircleIcon, Archive02Icon, ArrowDown01Icon, AssignmentsIcon, Books01Icon, Cancel01Icon, CheckmarkCircle02Icon, Copy01Icon, FilterIcon, LabelIcon, LockIcon, Note01Icon, PencilEdit01Icon, PreferenceHorizontalIcon, Search01Icon, ViewIcon } from "@hugeicons/core-free-icons";
import { formatAcademyLong, formatAcademyRelative, formatElapsed } from "@/lib/academy-time";
import { cn } from "@/lib/utils";
import { AcademyGate, useAcademyScope } from "@/modules/auth";
import { canManageLabels, LabelEditor, LabelManager, LabelOverflow, labelsQueryKey, useLabels, type Label } from "@/modules/labels";
import type { AcademyEntry } from "@/modules/academies";
import { useCanonicalHref } from "@/modules/navigation";
import { activeFilters, FilterPanel, type FilterField } from "@/components/shared/filter-popover";
import { ToolbarPopover, type ToolbarPanel } from "@/components/shared/toolbar-popover";
import { HeaderActions } from "@/components/shared/header-actions";
import { Segmented } from "@/components/shared/segmented";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { changeLesson, createLesson, copyLesson, loadWorkspace, saveLesson } from "../actions";
import { setLessonLabel } from "../labels";
import { DEFAULT_LESSON_VIEW, canEditLesson, STATE_LABELS, LESSON_STATUSES, arrangeLessons, isLessonInReview, matchesLabels, matchesStatuses, materialSummary, prerequisiteName, unwrapContent, type ContentLesson, type LessonView } from "../types";
import type { ContentWorkspace } from "../data";
import { LessonFacts, type LessonFact } from "./facts";
import { KIND_ICONS } from "./kind-icon";
import { LessonActions, LessonMenu, type LessonMenuActions, type LessonSheetTab } from "./menu";
import { ScheduleLessonDialog } from "./publication";
import { LessonSheet } from "./sheet";
import { runLessonAction, LESSON_ACTIONS, type LessonAction } from "./lesson-action";
import { LessonViewPanel, viewChanged } from "./view-options";
import { CATALOGS, CatalogManager } from "./catalog-manager";
import { LessonStatusSquare } from "./status-square";
import { LessonClassBadges } from "./class-badges";
import { useLessonFields, useLessonTypes } from "../field-actions";
import { classify, matchesFields, type ClassifyChange, type LessonField, type LessonType } from "../fields";

const GRID = "grid gap-3 sm:grid-cols-2 xl:grid-cols-3";
const ALL = "all";
const TABS = [
  { value: "active", label: "Active", match: (u: ContentLesson) => u.state !== "archived" },
  { value: "draft", label: STATE_LABELS.draft, icon: PencilEdit01Icon, match: (u: ContentLesson) => u.state === "draft" },
  { value: "review", label: STATE_LABELS.review, icon: ViewIcon, match: isLessonInReview },
  { value: "published", label: STATE_LABELS.published, icon: CheckmarkCircle02Icon, match: (u: ContentLesson) => u.state === "published" },
  { value: "archived", label: STATE_LABELS.archived, icon: Archive02Icon, match: (u: ContentLesson) => u.state === "archived" },
];

export function ContentWorkspacePage() {
  return <AcademyGate>{academy => <Workspace academy={academy} />}</AcademyGate>;
}
function Workspace({ academy }: { academy: AcademyEntry }) {
  const query = useQuery({ queryKey: ["content", academy.id, "workspace"], queryFn: () => loadWorkspace(academy.id) });
  // Cards show fields, types and labels, so wait for them too instead of filling the badges in afterwards.
  const catalogs = [useLessonFields(academy.id), useLessonTypes(academy.id), useLabels(academy.id, "content")];
  if (query.isPending || catalogs.some(catalog => catalog.isPending)) return <WorkspaceSkeleton />;
  if (query.isError) return <main className="page-shell"><Alert variant="destructive"><HugeiconsIcon icon={AlertCircleIcon} strokeWidth={1.5} aria-hidden="true" /><AlertTitle>Couldn’t load content</AlertTitle><AlertDescription className="flex flex-wrap items-center gap-3">{query.error.message}<Button variant="outline" size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}>{query.isFetching ? "Retrying…" : "Retry"}</Button></AlertDescription></Alert></main>;
  return <WorkspaceContent academy={academy} data={query.data} />;
}
/** The library's layout while it loads: status tabs, toolbar and a few lesson cards. */
function WorkspaceSkeleton() {
  return <main role="status" aria-label="Loading content" className="page-shell min-w-0">
    <HeaderActions><Skeleton className="h-9 w-52 rounded-lg" /></HeaderActions>
    <div className="flex flex-col gap-2 sm:grid sm:grid-cols-2 sm:items-center sm:gap-3 xl:grid-cols-3">
      <Skeleton className="h-9 w-full" />
      <div className="flex items-center justify-between gap-2 sm:justify-end xl:col-span-2"><Skeleton className="size-9" /><Skeleton className="h-9 w-20" /></div>
    </div>
    <ul className={GRID}>{[0, 1, 2, 3, 4, 5].map(k => <li key={k} className="flex h-44 flex-col rounded-lg bg-card">
      <div className="flex flex-col gap-2 p-4"><div className="flex items-center gap-2"><Skeleton className="size-2.5 rounded-xs" /><Skeleton className="h-5 w-2/3" /></div><Skeleton className="h-3 w-1/3" /><Skeleton className="mt-1 h-4 w-5/6" /></div>
      <div className="mt-auto mb-3 flex gap-1.5 px-4"><Skeleton className="h-5 w-16 rounded-full" /><Skeleton className="h-5 w-14 rounded-full" /></div>
      <div className="flex h-10 items-center justify-between border-t border-border/70 px-4"><Skeleton className="h-3.5 w-24" /><Skeleton className="h-3.5 w-8" /></div>
    </li>)}</ul>
  </main>;
}
const keyFor = (level: string, track: string | null) => `${level}/${track ?? "all"}`;
function WorkspaceContent({ academy, data }: { academy: AcademyEntry; data: ContentWorkspace }) {
  const href = useCanonicalHref(), router = useRouter(), cache = useQueryClient();
  const defaultYear = data.years.find(y => !y.closed_at)?.id ?? data.years[0]?.id ?? "";
  const [yearId, setYear] = useState(defaultYear);
  const [program, setProgram] = useState(ALL);
  const [tab, setTab] = useState("active");
  const [search, setSearch] = useState("");
  const [savedView, setView] = useState<LessonView>(DEFAULT_LESSON_VIEW);
  const catalog = useLabels(academy.id, "content").data ?? [];
  // A deleted label can no longer be unselected, so it stops counting as selected.
  const fieldCatalog = useLessonFields(academy.id).data ?? [];
  const typeCatalog = useLessonTypes(academy.id).data ?? [];
  // Filters offer active fields plus retired ones lessons still use; a vanished field stops counting as selected.
  const used = new Set(data.lessons.map(u => u.draft.fieldId));
  const viewFields = fieldCatalog.filter(f => !f.retired || used.has(f.id));
  const view: LessonView = { ...savedView, labels: savedView.labels.filter(id => catalog.some(label => label.id === id)),
    group: savedView.group === "field" && viewFields.length === 0 ? "none" : savedView.group,
    fields: savedView.fields.filter(id => viewFields.some(f => f.id === id)) };
  const [managing, setManaging] = useState<{ open: boolean; opener: HTMLElement | null }>({ open: false, opener: null });
  const applying = useRef(0);
  const labelWrites = useRef(new Map<string, Promise<Awaited<ReturnType<typeof setLessonLabel>>>>());
  const classifyWrites = useRef(new Map<string, Promise<void>>());
  const isCurrent = useAcademyScope();
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [modal, setModal] = useState<"new" | "copy" | null>(null);
  const [target, setTarget] = useState("");
  const [title, setTitle] = useState("");
  const [source, setSource] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [requestId, setRequestId] = useState("");
  const [archiving, setArchiving] = useState<ContentLesson | null>(null), [changing, setChanging] = useState(false);
  const [scheduling, setScheduling] = useState<string | null>(null), [publishing, setPublishing] = useState<ContentLesson | null>(null);
  const closeSchedule = useCallback(() => setScheduling(null), []);
  const [sheet, setSheet] = useState<{ lessonId: string; tab: LessonSheetTab; opener: HTMLElement | null } | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const year = data.years.find(y => y.id === yearId);
  const writable = !!year && !year.closed_at;
  const yearLabel = year ? `${year.start_year}–${year.start_year + 1}` : "";
  const options = data.levels.flatMap(l => [
    { key: keyFor(l.level_id, null), level: l.level_id, track: null as string | null, label: data.levelNames[l.level_id] ?? l.level_id },
    ...data.tracks.filter(t => t.level_id === l.level_id).map(t => ({ key: keyFor(l.level_id, t.id), level: l.level_id, track: t.id, label: `${data.levelNames[l.level_id] ?? l.level_id} · ${t.name}` })),
  ]);
  const selected = options.find(p => p.key === program);
  const programIds = new Set(data.programs.filter(p => p.academic_year_id === yearId && (!selected || (p.level_id === selected.level && p.track_id === selected.track))).map(p => p.id));
  const scoped = data.lessons.filter(u => programIds.has(u.program_id) && `${u.draft.title} ${u.draft.description}`.toLowerCase().includes(search.trim().toLowerCase()));
  // Status toggles narrow only the Active tab; every other tab already is one status.
  const lessons = scoped.filter(TABS.find(t => t.value === tab)?.match ?? TABS[0].match).filter(u => (tab !== "active" || matchesStatuses(u, view.statuses)) && matchesLabels(data.labelIds[u.id] ?? [], view) && matchesFields(u.draft.fieldId, view.fields));
  const statusesHidden = tab === "active" && view.statuses.length < LESSON_STATUSES.length;
  const filterFields: FilterField[] = [
    { id: "year", label: "Year", value: yearId, defaultValue: defaultYear, options: data.years.map(y => ({ value: y.id, label: `${y.start_year}–${y.start_year + 1}${y.closed_at ? " · closed" : ""}` })), onChange: value => { setYear(value); setProgram(ALL); } },
    { id: "program", label: "Program", value: program, defaultValue: ALL, options: [{ value: ALL, label: "All programs" }, ...options.map(p => ({ value: p.key, label: p.label }))], onChange: setProgram },
  ];
  const filterCount = activeFilters(filterFields);
  const filtered = !!search.trim() || program !== ALL || yearId !== defaultYear || statusesHidden || view.labels.length > 0 || view.unlabeled || view.fields.length > 0;
  function describe(lesson: ContentLesson) {
    const p = data.programs.find(p => p.id === lesson.program_id);
    const trackName = p && (data.trackYearLabels.find(label => label.track_id === p.track_id && label.academic_year_id === p.academic_year_id)?.name
      ?? data.historicalTracks.find(t => t.id === p.track_id)?.name);
    return p ? `${data.levelNames[p.level_id] ?? p.level_id}${p.track_id ? ` · ${trackName ?? "Track"}` : ""}` : "Program";
  }
  function clearFilters() { setSearch(""); setProgram(ALL); setYear(defaultYear); setView(current => ({ ...current, statuses: LESSON_STATUSES, labels: [], unlabeled: false, fields: [] })); }
  function open(kind: "new" | "copy", lesson?: ContentLesson, from: HTMLElement | null = null) {
    opener.current = from;
    const p = lesson && data.programs.find(p => p.id === lesson.program_id);
    const key = p && keyFor(p.level_id, p.track_id);
    setTarget(key && options.some(o => o.key === key) ? key : selected?.key ?? ""); setTitle(""); setSource(lesson?.id ?? ""); setError(""); setRequestId(newUuid()); setModal(kind);
  }
  function refocus(event: Event) { if (opener.current?.isConnected) { event.preventDefault(); opener.current.focus({ preventScroll: true }); } }
  async function change(lesson: ContentLesson, action: "archive" | "restore") {
    setChanging(true);
    try {
      unwrapContent(await changeLesson({ academyId: academy.id, lessonId: lesson.id, version: lesson.version, action }));
      toast.success(action === "archive" ? "Lesson archived." : "Lesson restored as draft.");
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not complete this change. Please retry."); }
    // A refusal usually means the card is out of date, so refresh either way.
    finally { setArchiving(null); setChanging(false); void cache.invalidateQueries({ queryKey: ["content", academy.id] }); }
  }
  const workspaceKey = ["content", academy.id, "workspace"];
  async function applyLabel(lesson: ContentLesson, labelId: string, applied: boolean) {
    const key = `${lesson.id}:${labelId}`;
    const previous = labelWrites.current.get(key);
    const originalQuery = cache.getQueryCache().find({ queryKey: workspaceKey, exact: true });
    const isActive = () => isCurrent(academy.id) && !!originalQuery && cache.getQueryCache().find({ queryKey: workspaceKey, exact: true }) === originalQuery;
    // Preserve the user's order for repeated changes to the same label. Server functions
    // can otherwise finish in a different order from the clicks that issued them.
    const request = (previous ? previous.catch(() => undefined) : Promise.resolve()).then(() =>
      setLessonLabel({ academyId: academy.id, lessonId: lesson.id, labelId, applied }));
    void request.catch(() => {});
    labelWrites.current.set(key, request);
    applying.current += 1;
    const show = (on: boolean) => {
      if (!isActive()) return;
      cache.setQueryData<ContentWorkspace>(workspaceKey, current => {
        if (!current) return current;
        const others = (current.labelIds[lesson.id] ?? []).filter(id => id !== labelId);
        return { ...current, labelIds: { ...current.labelIds, [lesson.id]: on ? [...others, labelId] : others } };
      });
    };
    await cache.cancelQueries({ queryKey: workspaceKey });
    show(applied);
    try {
      const result = await request;
      if (!result.ok) {
        if (labelWrites.current.get(key) === request) show(!applied);
        if (isActive() && result.code === "label_not_found") void cache.invalidateQueries({ queryKey: labelsQueryKey(academy.id, "content") });
        if (isActive()) toast.error(result.message);
      }
    } catch {
      if (labelWrites.current.get(key) === request) show(!applied);
      if (isActive()) toast.error("Could not reach the server. Check your connection and try again.");
    } finally {
      if (labelWrites.current.get(key) === request) labelWrites.current.delete(key);
      applying.current -= 1;
      // Refreshing between quick changes would bring back the state before the later ones.
      if (applying.current === 0 && isActive()) void cache.invalidateQueries({ queryKey: workspaceKey });
    }
  }
  /** Saves one type or field change to the lesson's draft. Changes to one lesson queue, each on the draft and version the previous one left. */
  function classifyLesson(lesson: ContentLesson, change: ClassifyChange) {
    const put = (draft: ContentLesson["draft"], version: number) => cache.setQueryData<ContentWorkspace>(workspaceKey, current =>
      current && { ...current, lessons: current.lessons.map(u => u.id === lesson.id ? { ...u, draft, version } : u) });
    const write = async () => {
      await cache.cancelQueries({ queryKey: workspaceKey, exact: true });
      const current = cache.getQueryData<ContentWorkspace>(workspaceKey)?.lessons.find(u => u.id === lesson.id) ?? lesson;
      const draft = classify(current.draft, change);
      put(draft, current.version);
      try {
        const result = await saveLesson({ academyId: academy.id, lessonId: lesson.id, version: current.version, document: draft });
        // Each draft save moves the version on by one.
        if (result.ok) { put(draft, current.version + 1); return; }
        put(current.draft, current.version);
        if (isCurrent(academy.id)) toast.error(result.message);
      } catch {
        put(current.draft, current.version);
        if (isCurrent(academy.id)) toast.error("Could not reach the server. Check your connection and try again.");
      }
    };
    const queued = (classifyWrites.current.get(lesson.id) ?? Promise.resolve()).then(write);
    classifyWrites.current.set(lesson.id, queued);
    void queued.finally(() => {
      if (classifyWrites.current.get(lesson.id) !== queued) return;
      classifyWrites.current.delete(lesson.id);
      // Refreshing between quick changes would bring back the state before the later ones.
      void cache.invalidateQueries({ queryKey: ["content", academy.id] });
    });
  }
  function act(lesson: ContentLesson, action: LessonAction) {
    return runLessonAction({ academyId: academy.id, lessonId: lesson.id, version: lesson.version }, action)
      .then(() => toast.success(LESSON_ACTIONS[action].done), e => toast.error(e instanceof Error ? e.message : "Could not complete this change. Please retry."))
      // A refusal usually means the card is out of date, so refresh either way.
      .finally(() => void cache.invalidateQueries({ queryKey: ["content", academy.id] }));
  }
  const menuActions: LessonMenuActions = {
    academyId: academy.id, labelIds: data.labelIds,
    onApplyLabel: (lesson, labelId, applied) => void applyLabel(lesson, labelId, applied),
    onManageLabels: canManageLabels(academy.role) ? from => setManaging({ open: true, opener: from }) : undefined,
    onClassify: classifyLesson,
    writable, manager: data.manager, userId: data.userId,
    // Publishing reaches students, so a card's menu asks first.
    onAction: (lesson, action, from) => { if (action === "publish") { opener.current = from; setPublishing(lesson); } else void act(lesson, action); },
    onClone: (lesson, from) => open("copy", lesson, from),
    onArchive: (lesson, from) => { opener.current = from; setArchiving(lesson); },
    onSchedule: (lesson, from) => { opener.current = from; setScheduling(lesson.id); },
    onRestore: lesson => void change(lesson, "restore"),
    onSheet: (lesson, from, tab) => setSheet({ lessonId: lesson.id, tab, opener: from }),
  };
  async function submit() {
    const scope = options.find(p => p.key === target);
    if (!scope || !writable) return;
    setBusy(true); setError("");
    try {
      const ids = { academyId: academy.id, yearId, levelId: scope.level, trackId: scope.track, lessonId: requestId };
      const id = unwrapContent(modal === "copy" ? await copyLesson({ ...ids, sourceId: source }) : await createLesson({ ...ids, title }));
      router.push(href(`/app/content/${id}`));
    } catch (e) { setError(e instanceof Error ? e.message : "Could not create the lesson. Retry with the same action."); setBusy(false); }
  }
  const cards = (list: ContentLesson[]) => <ul className={cn(GRID, "*:duration-300 *:ease-out *:animate-in *:fade-in *:slide-in-from-bottom-2 *:fill-mode-backwards motion-reduce:*:animate-none")}>{list.map((u, index) => <LessonMenu key={u.id} lesson={u} href={href(`/app/content/${u.id}`)} actions={menuActions}><li style={{ animationDelay: `${Math.min(index, 12) * 35}ms` }} className="min-w-0 rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50"><LessonCard schedule={data.schedules[u.id]} lesson={u} program={describe(u)} href={href(`/app/content/${u.id}`)} actions={menuActions} lessons={data.lessons} labels={catalog.filter(label => data.labelIds[u.id]?.includes(label.id))} types={typeCatalog} fields={fieldCatalog} /></li></LessonMenu>)}</ul>;
  return <main className="page-shell min-w-0 duration-300 ease-out animate-in fade-in motion-reduce:animate-none">
    {year?.closed_at && <Alert><HugeiconsIcon icon={AlertCircleIcon} strokeWidth={1.5} aria-hidden="true" /><AlertTitle>{yearLabel} is closed</AlertTitle><AlertDescription>Its lessons are read-only.</AlertDescription></Alert>}
    <HeaderActions>
      <div className="max-w-[calc(100vw-10rem)] overflow-x-auto">
        <Segmented label="Status" value={tab} className="h-9" hideSelectedHint onChange={setTab} options={TABS.map(t => ({
          value: t.value, hint: t.icon && t.label,
          label: <>{t.icon && <HugeiconsIcon icon={t.icon} strokeWidth={1.5} className="size-4" aria-hidden="true" />}<span className={cn("grid transition-[grid-template-columns,margin-left] duration-200 ease-out motion-reduce:transition-none", !t.icon ? "grid-cols-[1fr]" : tab === t.value ? "ml-1.5 grid-cols-[1fr]" : "grid-cols-[0fr]")}><span className="overflow-hidden">{t.label}</span></span></>,
        }))} />
      </div>
    </HeaderActions>
    <div className="flex flex-col gap-2 sm:grid sm:grid-cols-2 sm:items-center sm:gap-3 xl:grid-cols-3">
      <InputGroup>
        <InputGroupInput type="search" className="[&::-webkit-search-cancel-button]:appearance-none" placeholder="Search lessons..." aria-label="Search lessons" value={search} onChange={e => setSearch(e.target.value)} />
        <InputGroupAddon><HugeiconsIcon icon={Search01Icon} strokeWidth={1.5} aria-hidden="true" /></InputGroupAddon>
        {search && <InputGroupAddon align="inline-end"><InputGroupButton size="icon-xs" className="text-muted-foreground hover:text-foreground" aria-label="Clear search" onClick={() => setSearch("")}><HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.5} className="size-3.5" aria-hidden="true" /></InputGroupButton></InputGroupAddon>}
      </InputGroup>
      <div className="flex items-center justify-between gap-2 sm:justify-end xl:col-span-2">
        <ToolbarPopover panels={[
          { key: "filters", label: "Filters", icon: FilterIcon, name: filterCount ? `Filters, ${filterCount} applied` : "Filters", mark: filterCount > 0 && <span aria-hidden="true" className="absolute -top-1.5 -right-1.5 z-1 flex size-4 items-center justify-center rounded-full bg-primary text-[10px] font-medium text-primary-foreground">{filterCount}</span>,
            content: <FilterPanel fields={filterFields} /> },
          { key: "view", label: "View options", icon: PreferenceHorizontalIcon, name: viewChanged(view) ? "View options, changed" : "View options", mark: viewChanged(view) && <span aria-hidden="true" className="absolute -top-1 -right-1 z-1 size-2.5 rounded-full bg-primary" />,
            content: <LessonViewPanel view={view} showStatuses={tab === "active"} labels={catalog} fields={viewFields} onChange={setView} /> },
          ...canManageLabels(academy.role) ? [...(["type", "field"] as const).map((kind): ToolbarPanel => ({ key: kind, label: CATALOGS[kind].title, icon: CATALOGS[kind].icon, name: `Manage ${CATALOGS[kind].title.toLowerCase()}`, autoFocus: "[data-autofocus]",
            content: <CatalogManager academyId={academy.id} kind={kind} /> })), { key: "labels", label: "Labels", icon: LabelIcon, name: "Manage labels", autoFocus: "input[data-new-label]",
            content: <LabelEditor academyId={academy.id} domain="content" onChanged={() => void cache.invalidateQueries({ queryKey: workspaceKey })} /> }] : [],
        ]} />
        {/* A lesson menu's Manage labels opens the editor beside that lesson. */}
        {canManageLabels(academy.role) && <LabelManager hideTrigger academyId={academy.id} domain="content" open={managing.open} opener={managing.opener} onChanged={() => void cache.invalidateQueries({ queryKey: workspaceKey })}
          onOpenChange={next => setManaging(current => next ? { open: next, opener: null } : { ...current, open: false })} />}
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button disabled={!writable} className="shrink-0"><HugeiconsIcon icon={Add01Icon} strokeWidth={1.5} aria-hidden="true" />New</Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuItem onSelect={() => open("new")}><HugeiconsIcon icon={Add01Icon} strokeWidth={1.5} aria-hidden="true" />Start from scratch</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => open("copy")}><HugeiconsIcon icon={Copy01Icon} strokeWidth={1.5} aria-hidden="true" />Clone an existing lesson</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
    {lessons.length === 0
      ? <Empty className="min-h-56 rounded-xl border border-dashed bg-card/20"><EmptyHeader><EmptyMedia variant="icon"><HugeiconsIcon icon={Books01Icon} strokeWidth={1.5} aria-hidden="true" /></EmptyMedia><EmptyTitle>{filtered ? "No matching lessons" : "No lessons yet"}</EmptyTitle></EmptyHeader>{filtered && <EmptyContent><Button variant="outline" size="sm" onClick={clearFilters}>Clear filters</Button></EmptyContent>}</Empty>
      : <div className="flex flex-col gap-5">{arrangeLessons(lessons, view, describe, viewFields).map(group => {
        if (!group.label) return <div key="all">{cards(group.lessons)}</div>;
        const open = !collapsed.has(group.key);
        return <Collapsible key={group.key} open={open} onOpenChange={() => setCollapsed(current => { const next = new Set(current); if (open) next.add(group.key); else next.delete(group.key); return next; })} className="flex flex-col gap-2">
          <h2><CollapsibleTrigger asChild><button type="button" className="flex items-center gap-1.5 rounded-sm text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50"><HugeiconsIcon icon={ArrowDown01Icon} strokeWidth={1.5} aria-hidden="true" className={cn("size-4 text-muted-foreground transition-transform motion-reduce:transition-none", !open && "-rotate-90")} />{group.label}</button></CollapsibleTrigger></h2>
          <CollapsibleContent>{cards(group.lessons)}</CollapsibleContent>
        </Collapsible>;
      })}</div>}
    {scheduling && <ScheduleLessonDialog academyId={academy.id} lessonId={scheduling} userId={data.userId} onClose={closeSchedule} onCloseAutoFocus={refocus} />}
    {sheet && <LessonSheet academyId={academy.id} lessonId={sheet.lessonId} tab={sheet.tab} opener={sheet.opener} onClose={() => setSheet(null)}
      onArchive={lesson => { opener.current = sheet.opener; setSheet(null); setArchiving(lesson); }} />}
    <Dialog open={modal !== null} onOpenChange={open => { if (!busy && !open) setModal(null); }}><DialogContent onCloseAutoFocus={refocus}><DialogHeader><DialogTitle>{modal === "copy" ? "Copy a published lesson" : "New lesson"}</DialogTitle><DialogDescription>{yearLabel}</DialogDescription></DialogHeader>
      <FieldGroup>
        <Field><FieldLabel htmlFor="lesson-program">Program</FieldLabel><Select value={target} onValueChange={setTarget} disabled={busy}><SelectTrigger id="lesson-program" className="w-full"><SelectValue placeholder="Choose a program" /></SelectTrigger><SelectContent>{options.map(p => <SelectItem key={p.key} value={p.key}>{p.label}</SelectItem>)}</SelectContent></Select></Field>
        {modal === "new"
          ? <Field><FieldLabel htmlFor="lesson-title">Title</FieldLabel><Input id="lesson-title" value={title} maxLength={200} onChange={e => setTitle(e.target.value)} disabled={busy} /></Field>
          : <Field><FieldLabel htmlFor="lesson-source">Published lesson</FieldLabel><Select value={source} onValueChange={setSource} disabled={busy}><SelectTrigger id="lesson-source" className="w-full"><SelectValue placeholder="Choose a published lesson" /></SelectTrigger><SelectContent>{data.lessons.filter(u => u.state === "published").map(u => <SelectItem key={u.id} value={u.id}>{u.draft.title} · {describe(u)}</SelectItem>)}</SelectContent></Select></Field>}
      </FieldGroup>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}<DialogFooter><Button variant="outline" disabled={busy} onClick={() => setModal(null)}>Cancel</Button><Button disabled={busy || !target || (modal === "new" ? !title.trim() : !source)} onClick={submit}>{busy ? "Creating…" : modal === "copy" ? "Copy as draft" : "Create draft"}</Button></DialogFooter>
    </DialogContent></Dialog>
    <AlertDialog open={publishing !== null} onOpenChange={open => { if (!open) setPublishing(null); }}><AlertDialogContent onCloseAutoFocus={refocus}><AlertDialogHeader><AlertDialogTitle>{publishing?.published_revision ? "Publish these changes?" : "Publish this lesson?"}</AlertDialogTitle><AlertDialogDescription>Students with access see {publishing?.published_revision ? "the changes" : "it"} right away.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={() => { if (publishing) void act(publishing, "publish"); }}>Publish</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
    <AlertDialog open={archiving !== null} onOpenChange={open => { if (!open && !changing) setArchiving(null); }}><AlertDialogContent onCloseAutoFocus={refocus}><AlertDialogHeader><AlertDialogTitle>Archive this lesson?</AlertDialogTitle><AlertDialogDescription>It leaves active student learning. Material and history are preserved, and restoring returns it as a draft.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={changing}>Cancel</AlertDialogCancel><AlertDialogAction variant="destructive" disabled={changing} onClick={event => { event.preventDefault(); if (archiving) void change(archiving, "archive"); }}>{changing ? "Archiving…" : "Archive lesson"}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </main>;
}

const MATERIALS = [
  { key: "videos", icon: KIND_ICONS.explanation, label: "Videos" },
  { key: "assignments", icon: AssignmentsIcon, label: "Assignments" },
  { key: "exams", icon: Note01Icon, label: "Exams" },
  { key: "files", icon: KIND_ICONS.document, label: "Files" },
] as const;

function LessonCard({ lesson, program, href, actions, lessons, labels, types, fields, schedule }: { lesson: ContentLesson; program: string; href: string; actions: LessonMenuActions; lessons: ContentLesson[]; labels: Label[]; types: LessonType[]; fields: LessonField[]; schedule?: ContentWorkspace["schedules"][string] }) {
  const { title, description, items, prerequisites = [] } = lesson.draft;
  const summary = materialSummary(items);
  const facts: LessonFact[] = MATERIALS.filter(m => summary[m.key].length > 0).map(m => ({ ...m, rows: summary[m.key] }));
  if (prerequisites.length > 0) facts.push({ key: "prerequisites", icon: LockIcon, label: "Prerequisites", rows: prerequisites.map(p => ({ title: prerequisiteName(p, lessons) })) });
  return <Card size="sm" className={cn("relative h-full gap-0 rounded-lg py-0 ring-0 transition-colors has-[a:focus-visible]:ring-3 has-[a:focus-visible]:ring-ring/50 hover:bg-muted/30", lesson.state === "archived" && "opacity-60")}>
    <div className="flex items-start gap-3 p-4">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex items-baseline gap-2">
          {/* Above the stretched link so its tooltip can open. */}
          <LessonStatusSquare lesson={lesson} className="relative z-10 -translate-y-px" />
          <h3 dir="auto" className="line-clamp-2 min-w-0 text-base font-semibold text-foreground"><Link href={href} className="outline-none after:absolute after:inset-0 after:rounded-lg">{title}</Link></h3>
        </div>
        <p className="truncate text-xs text-muted-foreground">{program}</p>
        {description && <p dir="auto" className="mt-2 line-clamp-2 text-sm text-muted-foreground">{description}</p>}
      </div>
      {/* Above the stretched link so it can be clicked. */}
      <div className="relative z-10 -mt-1 -mr-1"><LessonActions lesson={lesson} href={href} actions={actions} /></div>
    </div>
    {/* A fixed-height line, bottom-aligned across the grid, so the first type, field or label doesn't resize the card. */}
    <div className="mt-auto mb-3 flex min-h-5 flex-wrap items-center gap-1.5 px-4">
      {/* Above the stretched link so Add field can be clicked. */}
      <LessonClassBadges value={lesson.draft} types={types} fields={fields} className="relative z-10"
        onField={actions.writable && lesson.state !== "archived" && canEditLesson(lesson, actions.userId, actions.manager) ? fieldId => actions.onClassify(lesson, { fieldId }) : undefined} />
      {schedule?.state === "pending" && <Badge variant="outline">Scheduled {formatAcademyRelative(schedule.scheduledFor)}</Badge>}
      {schedule?.state === "stopped" && <Badge variant="destructive">Publication stopped</Badge>}
      {labels.length > 0 && (lesson.draft.typeId || lesson.draft.fieldId || schedule?.state === "pending" || schedule?.state === "stopped") && <Separator orientation="vertical" className="h-3 data-vertical:self-auto" />}
      <LabelOverflow labels={labels} />
    </div>
    <div className="flex h-10 shrink-0 items-center gap-x-0.5 border-t border-border/70 pr-2.5 pl-4 text-xs text-muted-foreground">
      {items.length === 0 && <span>No materials</span>}
      <LessonFacts facts={facts} />
      <Tooltip delayDuration={500}>
        <TooltipTrigger asChild>
          <span className="relative z-10 ml-auto cursor-default px-1.5 whitespace-nowrap"><span aria-hidden="true">{formatElapsed(lesson.updated_at)}</span><span className="sr-only">Updated {formatAcademyLong(lesson.updated_at)}</span></span>
        </TooltipTrigger>
        <TooltipContent>Updated {formatAcademyLong(lesson.updated_at)}</TooltipContent>
      </Tooltip>
    </div>
  </Card>;
}
