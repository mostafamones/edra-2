import { newUuid } from "@/lib/uuid";
import { useCallback, useRef, useState } from "react";
import { useRouter } from "@/lib/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon, AlertCircleIcon, Archive02Icon, Books01Icon, Cancel01Icon, CenterFocusIcon, CheckmarkCircle02Icon, Copy01Icon, FileAddIcon, FilterIcon, FolderAddIcon, LabelIcon, PencilEdit01Icon, Search01Icon, ViewIcon } from "@hugeicons/core-free-icons";
import { cn } from "@/lib/utils";
import { AcademyGate, useAcademyScope } from "@/modules/auth";
import { canManageLabels, LabelEditor, LabelManager, labelsQueryKey, useLabels } from "@/modules/labels";
import type { AcademyEntry } from "@/modules/academies";
import { useCanonicalHref } from "@/modules/navigation";
import { activeFilters, FilterPanel, type FilterField, type FilterSection } from "@/components/shared/filter-popover";
import { ToolbarPopover, type ToolbarPanel } from "@/components/shared/toolbar-popover";
import { LateSkeleton } from "@/components/shared/late-skeleton";
import { HeaderActions } from "@/components/shared/header-actions";
import { Segmented } from "@/components/shared/segmented";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import type { ArtworkId } from "@/lib/artwork/schema";
import { changeLesson, createLesson, copyLesson, loadWorkspace, saveLesson } from "../actions";
import { setLessonLabel } from "../labels";
import { DEFAULT_LESSON_VIEW, STATE_LABELS, LESSON_STATUSES, isLessonInReview, matchesLabels, matchesStatuses, unwrapContent, type ContentLesson, type LessonView } from "../types";
import type { ContentWorkspace } from "../data";
import type { LessonMenuActions, LessonSheetTab } from "./menu";
import { ScheduleLessonDialog } from "./publication";
import { LessonSheet } from "./sheet";
import { runLessonAction, LESSON_ACTIONS, type LessonAction } from "./lesson-action";
import { LessonViewPanel, viewChanged } from "./view-options";
import { CATALOGS, CatalogManager } from "./catalog-manager";
import { useLessonTypes } from "../field-actions";
import { classify } from "../fields";
import { applyMove, buildCurriculum, findNode, pruneCurriculum, samePlace, searchCurriculum, sectionPath, type CurriculumSection, type Destination } from "../curriculum";
import { changeCurriculum, createScopedSection, type CurriculumCommand } from "../curriculum-actions";
import { AddMenu, CurriculumTree, type CurriculumOps, type CurriculumSelection, type Node } from "./curriculum";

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
  // Rows show types and labels, so wait for them too instead of filling the badges in afterwards.
  const catalogs = [useLessonTypes(academy.id), useLabels(academy.id, "content")];
  const pending = query.isPending || catalogs.some(catalog => catalog.isPending);
  // A late skeleton fades out over the rows rising in, instead of swapping to rows of a different height.
  return <div className="relative">
    <LateSkeleton pending={pending} skeleton={<WorkspaceSkeleton header={pending} />} />
    {pending ? null : query.isError ? <main className="page-shell"><Alert variant="destructive"><HugeiconsIcon icon={AlertCircleIcon} strokeWidth={1.5} aria-hidden="true" /><AlertTitle>Couldn’t load content</AlertTitle><AlertDescription className="flex flex-wrap items-center gap-3">{query.error.message}<Button variant="outline" size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}>{query.isFetching ? "Retrying…" : "Retry"}</Button></AlertDescription></Alert></main> : <WorkspaceContent academy={academy} data={query.data} />}
  </div>;
}
/** Placeholder curricula: sections with their lessons, laid out like `CurriculumTree` rows with artwork. */
const SKELETON_TREES = [
  { title: "w-28", rows: [["section", "w-32"], ["lesson", "w-48"], ["lesson", "w-40"], ["lesson", "w-56"], ["section", "w-24"], ["lesson", "w-44"], ["lesson", "w-36"]] },
  { title: "w-36", rows: [["section", "w-28"], ["lesson", "w-52"], ["lesson", "w-40"], ["section", "w-36"], ["lesson", "w-44"]] },
] as const;
/** The library's layout while it loads: status tabs, toolbar and program curricula. */
function WorkspaceSkeleton({ header }: { header: boolean }) {
  return <main role="status" aria-label="Loading content" className="page-shell min-w-0">
    {/* The tabs live in the page header, outside the fading cover, so they go as soon as the real ones arrive. */}
    {header && <HeaderActions><Skeleton className="h-9 w-52 rounded-lg" /></HeaderActions>}
    <div className="flex flex-col gap-2 sm:grid sm:grid-cols-2 sm:items-center sm:gap-3 xl:grid-cols-3">
      <Skeleton className="h-9 w-full" />
      <div className="flex items-center justify-between gap-2 sm:justify-end xl:col-span-2"><Skeleton className="size-9" /><Skeleton className="h-9 w-20" /></div>
    </div>
    <div className="flex flex-col gap-5">{SKELETON_TREES.map((tree, t) => <div key={t} className="flex flex-col gap-1.5">
      <div className="flex min-h-8 items-center gap-2 ps-3"><Skeleton className={cn("h-4", tree.title)} /><Skeleton className="size-3.5 rounded-sm" /></div>
      <ol className="overflow-hidden rounded-lg bg-card [&>li+li]:border-t [&>li+li]:border-border/60">{tree.rows.map(([kind, width], k) => <li key={k} className="flex min-h-10 items-center gap-2 py-2 pe-2" style={{ paddingInlineStart: kind === "section" ? "0.75rem" : "2.75rem" }}>
        {kind === "section"
          ? <><Skeleton className="size-7 shrink-0 rounded-md" /><Skeleton className={cn("h-4", width)} /><Skeleton className="h-3 w-3" /></>
          : <><Skeleton className="size-7 shrink-0 rounded-md" /><Skeleton className={cn("h-4", width)} /><Skeleton className="size-2.5 rounded-[3px]" />{k % 3 === 1 && <Skeleton className="hidden h-5 w-16 rounded-full sm:block" />}</>}
      </li>)}</ol>
    </div>)}</div>
  </main>;
}
const keyFor = (level: string, track: string | null) => `${level}/${track ?? "all"}`;
type Program = ContentWorkspace["programs"][number];
/** A dialog for one curriculum step. `parentId` null is the program root. */
type Located = { program: Program; parentId: string | null };
type Chosen = { program: Program; section: CurriculumSection };
type Step = Located & { kind: "lesson" } | Located & { kind: "section" } | Chosen & { kind: "rename" } | Chosen & { kind: "place" } | { kind: "title"; program: Program; lesson: ContentLesson };
function WorkspaceContent({ academy, data }: { academy: AcademyEntry; data: ContentWorkspace }) {
  const href = useCanonicalHref(), router = useRouter(), cache = useQueryClient();
  const defaultYear = data.years.find(y => !y.closed_at)?.id ?? data.years[0]?.id ?? "";
  const [yearId, setYear] = useState(defaultYear);
  const [program, setProgram] = useState(ALL);
  const [tab, setTab] = useState("active");
  const [search, setSearch] = useState("");
  const [savedView, setView] = useState<LessonView>(DEFAULT_LESSON_VIEW);
  const [scope, setScope] = useState<{ programId: string; sectionId: string } | null>(null);
  // One selection and one cut across every program's tree: moves stay inside a program.
  const [selection, setSelection] = useState<CurriculumSelection & { programId: string } | null>(null);
  const [cut, setCut] = useState<{ programId: string; ids: string[] } | null>(null);
  const catalog = useLabels(academy.id, "content").data ?? [];
  const typeCatalog = useLessonTypes(academy.id).data ?? [];
  // A deleted label can no longer be unselected, so it stops counting as selected.
  const view: LessonView = { ...savedView, labels: savedView.labels.filter(id => catalog.some(label => label.id === id)) };
  const [managing, setManaging] = useState<{ open: boolean; opener: HTMLElement | null }>({ open: false, opener: null });
  const applying = useRef(0);
  const labelWrites = useRef(new Map<string, Promise<Awaited<ReturnType<typeof setLessonLabel>>>>());
  const draftWrites = useRef(new Map<string, Promise<boolean>>());
  const curriculumWrites = useRef(new Map<string, Promise<unknown>>());
  const isCurrent = useAcademyScope();
  const [modal, setModal] = useState<"new" | "copy" | "section" | null>(null);
  const [step, setStep] = useState<Step | null>(null);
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
  // A level without a chosen track shows all of its tracks.
  const programs = data.programs.filter(p => p.academic_year_id === yearId && (!selected || (p.level_id === selected.level && (!selected.track || p.track_id === selected.track))) && (!scope || scope.programId === p.id));
  const tabMatch = TABS.find(t => t.value === tab)?.match ?? TABS[0].match;
  // Status toggles narrow only the Active tab; every other tab already is one status.
  const statusesHidden = tab === "active" && view.statuses.length < LESSON_STATUSES.length;
  const keep = (u: ContentLesson) => tabMatch(u) && (tab !== "active" || matchesStatuses(u, view.statuses)) && matchesLabels(data.labelIds[u.id] ?? [], view);
  // Empty sections are part of the curriculum, so they show until a status or label narrows it.
  const narrowed = tab !== "active" || statusesHidden || view.labels.length > 0 || view.unlabeled;
  const filterFields: FilterField[] = [
    { id: "year", label: "Year", value: yearId, defaultValue: defaultYear, options: data.years.map(y => ({ value: y.id, label: y.id === defaultYear ? "Current" : `${y.start_year}–${y.start_year + 1}${y.closed_at ? " · closed" : ""}` })), onChange: value => { setYear(value); setProgram(ALL); setScope(null); } },
    { id: "level", label: "Level", value: selected?.level ?? ALL, defaultValue: ALL, options: [{ value: ALL, label: "All levels" }, ...data.levels.map(l => ({ value: l.level_id, label: data.levelNames[l.level_id] ?? l.level_id }))], onChange: value => { setProgram(value === ALL ? ALL : keyFor(value, null)); setScope(null); } },
  ];
  const levelTracks = selected ? data.tracks.filter(t => t.level_id === selected.level) : [];
  if (selected && levelTracks.length) filterFields.push({ id: "track", label: "Track", value: selected.track ?? ALL, defaultValue: ALL, options: [{ value: ALL, label: "All tracks" }, ...levelTracks.map(t => ({ value: t.id, label: t.name }))],
    // Functional, so Reset (which runs every field) doesn't bring back the level it just cleared.
    onChange: value => { setProgram(current => current === ALL ? ALL : keyFor(selected.level, value === ALL ? null : value)); setScope(null); } });
  // The status and label badges.
  const viewSection: FilterSection = { id: "view", active: viewChanged(view), onReset: () => setView(DEFAULT_LESSON_VIEW), content: <LessonViewPanel view={view} showStatuses={tab === "active"} labels={catalog} onChange={setView} /> };
  const filterSections = tab === "active" || catalog.length ? [viewSection] : [];
  const filterCount = activeFilters(filterFields, filterSections);
  const filtered = !!search.trim() || program !== ALL || yearId !== defaultYear || narrowed || !!scope;
  function describe(p: Program) {
    const trackName = data.trackYearLabels.find(label => label.track_id === p.track_id && label.academic_year_id === p.academic_year_id)?.name
      ?? data.historicalTracks.find(t => t.id === p.track_id)?.name ?? p.original_track_name;
    return `${data.levelNames[p.level_id] ?? p.level_id}${p.track_id ? ` · ${trackName ?? "Track"}` : ""}`;
  }
  const trees = programs.map(p => {
    const tree = buildCurriculum(p.id, data.placements, data.sections, data.lessons);
    const scoped = scope?.programId === p.id ? [findNode(tree, scope.sectionId)].filter((n): n is Node => !!n) : tree;
    const nodes = pruneCurriculum(scoped, keep, !narrowed);
    return { program: p, tree, nodes, results: search.trim() ? searchCurriculum(scoped, search, keep) : null };
  }).filter(t => (t.results ?? t.nodes).length > 0).sort((a, b) => describe(a.program).localeCompare(describe(b.program), undefined, { numeric: true }));
  const scopedPath = scope && (() => { const tree = buildCurriculum(scope.programId, data.placements, data.sections, data.lessons); const node = findNode(tree, scope.sectionId); return node?.kind === "section" ? [...sectionPath(tree, node.id), node.section].map(s => s.name) : null; })();
  function clearFilters() { setSearch(""); setProgram(ALL); setYear(defaultYear); setScope(null); setTab("active"); setView(current => ({ ...current, statuses: LESSON_STATUSES, labels: [], unlabeled: false })); }
  function open(kind: "new" | "copy" | "section", lesson?: ContentLesson, from: HTMLElement | null = null) {
    opener.current = from;
    const p = lesson && data.programs.find(p => p.id === lesson.program_id);
    const key = p && keyFor(p.level_id, p.track_id);
    setTarget(key && options.some(o => o.key === key) ? key : selected?.key ?? ""); setTitle(""); setSource(lesson?.id ?? ""); setError(""); setRequestId(newUuid()); setModal(kind);
  }
  function openStep(next: Step) { setStep(next); setSource(""); setError(""); setRequestId(newUuid()); }
  function refocus(event: Event) { if (opener.current?.isConnected) { event.preventDefault(); opener.current.focus({ preventScroll: true }); } }
  async function change(lesson: ContentLesson, action: "archive" | "restore") {
    setChanging(true);
    try {
      unwrapContent(await changeLesson({ academyId: academy.id, lessonId: lesson.id, version: lesson.version, action }));
      toast.success(action === "archive" ? "Lesson archived." : "Lesson restored as draft.");
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not complete this change. Please retry."); }
    // A refusal usually means the row is out of date, so refresh either way.
    finally { setArchiving(null); setChanging(false); void cache.invalidateQueries({ queryKey: ["content", academy.id] }); }
  }
  const workspaceKey = ["content", academy.id, "workspace"];
  /**
   * Runs curriculum commands for one program in order, each from the revision the previous one left. A move shows at once;
   * a refusal (usually someone else's change) reloads the authoritative tree.
   */
  function curriculum(programId: string, command: (revision: number) => CurriculumCommand, show?: (current: ContentWorkspace) => ContentWorkspace) {
    const write = async () => {
      await cache.cancelQueries({ queryKey: workspaceKey, exact: true });
      const current = cache.getQueryData<ContentWorkspace>(workspaceKey);
      const revision = current?.programs.find(p => p.id === programId)?.curriculum_revision;
      if (!current || revision === undefined) return false;
      if (show) cache.setQueryData<ContentWorkspace>(workspaceKey, show(current));
      try {
        const result = await changeCurriculum(command(revision));
        if (result.ok) {
          if (isCurrent(academy.id)) cache.setQueryData<ContentWorkspace>(workspaceKey, latest => latest && { ...latest, programs: latest.programs.map(p => p.id === programId ? { ...p, curriculum_revision: result.value } : p) });
          return true;
        }
        if (isCurrent(academy.id)) toast.error(result.message);
      } catch { if (isCurrent(academy.id)) toast.error("Could not reach the server. Check your connection and try again."); }
      // The queue's end reloads the authoritative tree.
      if (isCurrent(academy.id)) cache.setQueryData(workspaceKey, current);
      return false;
    };
    const queued = (curriculumWrites.current.get(programId) ?? Promise.resolve()).then(write);
    curriculumWrites.current.set(programId, queued);
    void queued.finally(() => {
      if (curriculumWrites.current.get(programId) !== queued) return;
      curriculumWrites.current.delete(programId);
      // Refreshing between quick moves would bring back the order before the later ones.
      if (isCurrent(academy.id)) void cache.invalidateQueries({ queryKey: ["content", academy.id] });
    });
    return queued;
  }
  /** Moves run in order; each is checked against the placements the previous ones leave. */
  function move(moves: { node: Node; to: Destination }[]) {
    let placements = data.placements;
    for (const { node, to } of moves) {
      const programId = node.kind === "lesson" ? node.lesson.program_id : node.section.program_id;
      if (samePlace(placements, programId, node.id, to)) continue;
      placements = applyMove(placements, programId, node.id, to);
      void curriculum(programId, revision => ({ kind: "move", academyId: academy.id, programId, revision, itemKind: node.kind, itemId: node.id, ...to }),
        current => ({ ...current, placements: applyMove(current.placements, programId, node.id, to) }));
    }
  }
  function canMove(node: Node) {
    if (!writable) return false;
    if (data.manager) return true;
    const own = (lesson: ContentLesson) => lesson.created_by === data.userId && lesson.state !== "archived";
    const lessons = (n: Node): ContentLesson[] => n.kind === "lesson" ? [n.lesson] : n.children.flatMap(lessons);
    return node.kind === "lesson" ? own(node.lesson) : node.section.created_by === data.userId && lessons(node).every(own);
  }
  const programOf = (id: string) => data.programs.find(p => p.id === id)!;
  const placementOf = (lessonId: string) => data.placements.find(p => p.lesson_id === lessonId);
  const ops: CurriculumOps = {
    writable, manager: data.manager, userId: data.userId, canMove, onMove: move,
    onAddLesson: parentId => openStep({ kind: "lesson", program: programOf(sectionProgram(parentId)), parentId }),
    onAddSection: parentId => openStep({ kind: "section", program: programOf(sectionProgram(parentId)), parentId }),
    onPlace: section => openStep({ kind: "place", program: programOf(section.program_id), section }),
    onRename: section => openStep({ kind: "rename", program: programOf(section.program_id), section }),
    editing: !step || step.kind === "place" ? null : step.kind === "rename" ? { kind: "rename", id: step.section.id } : step.kind === "title" ? { kind: "rename", id: step.lesson.id } : { kind: step.kind, programId: step.program.id, parentId: step.parentId },
    onCommit: commitStep, onCancel: () => setStep(null),
    onRequireOrder: (section, required) => void curriculum(section.program_id, revision => ({ kind: "update", academyId: academy.id, programId: section.program_id, revision, sectionId: section.id, name: null, requireLessonOrder: required }),
      current => ({ ...current, sections: current.sections.map(s => s.id === section.id ? { ...s, require_lesson_order: required } : s) })),
    onArtwork: (section, { artwork, color }) => void curriculum(section.program_id, revision => ({ kind: "artwork", academyId: academy.id, programId: section.program_id, revision, sectionId: section.id, artwork: artwork as ArtworkId | null, color }),
      current => ({ ...current, sections: current.sections.map(s => s.id === section.id ? { ...s, artwork, artwork_color: color } : s) })),
    onScope: section => setScope({ programId: section.program_id, sectionId: section.id }),
  };
  // Section actions name their own program; root actions are wired per tree below.
  function sectionProgram(parentId: string | null) { return data.sections.find(s => s.id === parentId)?.program_id ?? ""; }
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
  /** Saves one change to the lesson's draft, shown at once. Changes to one lesson queue, each on the draft and version the previous one left. */
  function editDraft(lesson: ContentLesson, change: (draft: ContentLesson["draft"]) => ContentLesson["draft"]) {
    const put = (draft: ContentLesson["draft"], version: number) => cache.setQueryData<ContentWorkspace>(workspaceKey, current =>
      current && { ...current, lessons: current.lessons.map(u => u.id === lesson.id ? { ...u, draft, version } : u) });
    const write = async () => {
      await cache.cancelQueries({ queryKey: workspaceKey, exact: true });
      const current = cache.getQueryData<ContentWorkspace>(workspaceKey)?.lessons.find(u => u.id === lesson.id) ?? lesson;
      const draft = change(current.draft);
      put(draft, current.version);
      try {
        const result = await saveLesson({ academyId: academy.id, lessonId: lesson.id, version: current.version, document: draft });
        // Each draft save moves the version on by one.
        if (result.ok) { put(draft, current.version + 1); return true; }
        put(current.draft, current.version);
        if (isCurrent(academy.id)) toast.error(result.message);
      } catch {
        put(current.draft, current.version);
        if (isCurrent(academy.id)) toast.error("Could not reach the server. Check your connection and try again.");
      }
      return false;
    };
    const queued = (draftWrites.current.get(lesson.id) ?? Promise.resolve()).then(write);
    draftWrites.current.set(lesson.id, queued);
    void queued.finally(() => {
      if (draftWrites.current.get(lesson.id) !== queued) return;
      draftWrites.current.delete(lesson.id);
      // Refreshing between quick changes would bring back the state before the later ones.
      void cache.invalidateQueries({ queryKey: ["content", academy.id] });
    });
    return queued;
  }
  function act(lesson: ContentLesson, action: LessonAction) {
    return runLessonAction({ academyId: academy.id, lessonId: lesson.id, version: lesson.version }, action)
      .then(() => toast.success(LESSON_ACTIONS[action].done), e => toast.error(e instanceof Error ? e.message : "Could not complete this change. Please retry."))
      // A refusal usually means the row is out of date, so refresh either way.
      .finally(() => void cache.invalidateQueries({ queryKey: ["content", academy.id] }));
  }
  const menuActions: LessonMenuActions = {
    academyId: academy.id, labelIds: data.labelIds,
    onApplyLabel: (lesson, labelId, applied) => void applyLabel(lesson, labelId, applied),
    onManageLabels: canManageLabels(academy.role) ? from => setManaging({ open: true, opener: from }) : undefined,
    onClassify: (lesson, change) => void editDraft(lesson, draft => classify(draft, change)),
    onRename: lesson => openStep({ kind: "title", program: programOf(lesson.program_id), lesson }),
    writable, manager: data.manager, userId: data.userId,
    // Publishing reaches students, so a row's menu asks first.
    onAction: (lesson, action, from) => { if (action === "publish") { opener.current = from; setPublishing(lesson); } else void act(lesson, action); },
    onClone: (lesson, from) => open("copy", lesson, from),
    onArchive: (lesson, from) => { opener.current = from; setArchiving(lesson); },
    onSchedule: (lesson, from) => { opener.current = from; setScheduling(lesson.id); },
    onRestore: lesson => void change(lesson, "restore"),
    // Lesson artwork is chosen in the editor: the menu opens it with the picker showing.
    hasArtwork: lesson => !!lesson.artwork,
    onArtwork: lesson => router.push(`${href(`/app/content/${lesson.id}`)}?artwork=1`),
    onSheet: (lesson, from, tab) => setSheet({ lessonId: lesson.id, tab, opener: from }),
    optionalReview: lesson => placementOf(lesson.id)?.optional_review,
    onOptionalReview: (lesson, optional) => void curriculum(lesson.program_id, revision => ({ kind: "review", academyId: academy.id, programId: lesson.program_id, revision, lessonId: lesson.id, optional }),
      current => ({ ...current, placements: current.placements.map(p => p.lesson_id === lesson.id ? { ...p, optional_review: optional } : p) })),
  };
  async function submit() {
    const choice = options.find(p => p.key === target);
    if (!choice || !writable) return;
    setBusy(true); setError("");
    try {
      const ids = { academyId: academy.id, yearId, levelId: choice.level, trackId: choice.track };
      if (modal === "section") {
        unwrapContent(await createScopedSection({ ...ids, sectionId: requestId, name: title }));
        void cache.invalidateQueries({ queryKey: ["content", academy.id] }); setModal(null); setBusy(false); return;
      }
      const id = unwrapContent(modal === "copy" ? await copyLesson({ ...ids, lessonId: requestId, sourceId: source }) : await createLesson({ ...ids, lessonId: requestId, title }));
      router.push(href(`/app/content/${id}`));
    } catch (e) { setError(e instanceof Error ? e.message : "Could not create it. Retry with the same action."); setBusy(false); }
  }
  /** Creates or renames from an inline row; a refused write keeps the row and its text for a retry with the same id. */
  async function commitStep(name: string) {
    if (!step || step.kind === "place") return false;
    // A title is part of the draft, saved like any draft edit and shown at once.
    if (step.kind === "title") { const done = await editDraft(step.lesson, draft => ({ ...draft, title: name })); if (done) setStep(null); return done; }
    const s = step, programId = s.program.id, id = requestId;
    const done = await curriculum(programId, (revision): CurriculumCommand => {
      const base = { academyId: academy.id, programId, revision };
      if (s.kind === "rename") return { kind: "update", ...base, sectionId: s.section.id, name, requireLessonOrder: null };
      return s.kind === "lesson" ? { kind: "lesson", ...base, lessonId: id, title: name, parentId: s.parentId, position: null }
        : { kind: "section", ...base, sectionId: id, name, parentId: s.parentId, position: null };
    });
    // The row stays until the new or renamed item is in the tree, so it doesn't blink out.
    if (done) { await cache.invalidateQueries({ queryKey: workspaceKey }); setStep(null); }
    return done;
  }
  async function submitPlace() {
    if (step?.kind !== "place") return;
    const s = step, programId = s.program.id;
    setBusy(true); setError("");
    const done = await curriculum(programId, revision => ({ kind: "move", academyId: academy.id, programId, revision, itemKind: "lesson", itemId: source, parentId: s.section.id, position: null }));
    setBusy(false);
    if (done) setStep(null);
  }
  const placing = step?.kind === "place" ? step : null;
  const placeable = placing ? data.lessons.filter(u => u.program_id === placing.program.id && placementOf(u.id)?.parent_section_id !== placing.section.id
    && (data.manager || (u.created_by === data.userId && u.state !== "archived"))) : [];
    const shown = { labels: catalog, labelIds: data.labelIds, types: typeCatalog, schedules: data.schedules, href: (id: string) => href(`/app/content/${id}`), menu: menuActions };
  const rootActions = (p: Program) => writable && !scope && <AddMenu label={`Add to ${describe(p)}`} onAdd={kind => openStep({ kind, program: p, parentId: null })} />;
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
        <InputGroupInput type="search" className="[&::-webkit-search-cancel-button]:appearance-none" placeholder="Search lessons and sections..." aria-label="Search lessons and sections" value={search} onChange={e => setSearch(e.target.value)} />
        <InputGroupAddon><HugeiconsIcon icon={Search01Icon} strokeWidth={1.5} aria-hidden="true" /></InputGroupAddon>
        {search && <InputGroupAddon align="inline-end"><InputGroupButton size="icon-xs" className="text-muted-foreground hover:text-foreground" aria-label="Clear search" onClick={() => setSearch("")}><HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.5} className="size-3.5" aria-hidden="true" /></InputGroupButton></InputGroupAddon>}
      </InputGroup>
      <div className="flex items-center justify-between gap-2 sm:justify-end xl:col-span-2">
        <ToolbarPopover panels={[
          { key: "filters", label: "Filters", icon: FilterIcon, name: filterCount ? `Filters, ${filterCount} applied` : "Filters", mark: filterCount > 0 && <span aria-hidden="true" className="absolute -top-1.5 -right-1.5 z-1 flex size-4 items-center justify-center rounded-full bg-primary text-[10px] font-medium text-primary-foreground">{filterCount}</span>,
            content: <FilterPanel fields={filterFields} sections={filterSections} /> },
          ...canManageLabels(academy.role) ? [{ key: "type", label: CATALOGS.type.title, icon: CATALOGS.type.icon, name: `Manage ${CATALOGS.type.title.toLowerCase()}`, autoFocus: "[data-autofocus]",
            content: <CatalogManager academyId={academy.id} kind="type" /> } satisfies ToolbarPanel, { key: "labels", label: "Labels", icon: LabelIcon, name: "Manage labels", autoFocus: "input[data-new-label]",
            content: <LabelEditor academyId={academy.id} domain="content" onChanged={() => void cache.invalidateQueries({ queryKey: workspaceKey })} /> }] : [],
        ]} />
        {/* A lesson menu's Manage labels opens the editor beside that lesson. */}
        {canManageLabels(academy.role) && <LabelManager hideTrigger academyId={academy.id} domain="content" open={managing.open} opener={managing.opener} onChanged={() => void cache.invalidateQueries({ queryKey: workspaceKey })}
          onOpenChange={next => setManaging(current => next ? { open: next, opener: null } : { ...current, open: false })} />}
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button disabled={!writable} className="shrink-0"><HugeiconsIcon icon={Add01Icon} strokeWidth={1.5} aria-hidden="true" />New</Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuItem onSelect={() => open("new")}><HugeiconsIcon icon={FileAddIcon} strokeWidth={1.5} aria-hidden="true" />Start from scratch</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => open("copy")}><HugeiconsIcon icon={Copy01Icon} strokeWidth={1.5} aria-hidden="true" />Clone an existing lesson</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => open("section")}><HugeiconsIcon icon={FolderAddIcon} strokeWidth={1.5} aria-hidden="true" />New section</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
    {scopedPath && <div className="flex min-w-0 items-center gap-2 text-sm">
      <HugeiconsIcon icon={CenterFocusIcon} strokeWidth={1.5} className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span dir="auto" className="truncate">{scopedPath.join(" › ")}</span>
      <Button variant="ghost" size="icon-xs" className="text-muted-foreground" aria-label="Show the whole curriculum" onClick={() => setScope(null)}><HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.5} /></Button>
    </div>}
    {trees.length === 0
      ? <Empty className="min-h-56 rounded-xl border border-dashed bg-card/20"><EmptyHeader><EmptyMedia variant="icon"><HugeiconsIcon icon={Books01Icon} strokeWidth={1.5} aria-hidden="true" /></EmptyMedia><EmptyTitle>{filtered ? "No matching lessons" : "No lessons yet"}</EmptyTitle></EmptyHeader>{filtered && <EmptyContent><Button variant="outline" size="sm" onClick={clearFilters}>Clear filters</Button></EmptyContent>}</Empty>
      : <div className="flex flex-col gap-5">{trees.map(t => <CurriculumTree key={t.program.id} programId={t.program.id} title={describe(t.program)} tree={t.tree} nodes={t.nodes} results={t.results} ops={ops} shown={shown} actions={rootActions(t.program)}
        selection={selection?.programId === t.program.id ? selection : null} onSelection={next => setSelection(next && { ...next, programId: t.program.id })}
        cut={cut?.programId === t.program.id ? cut.ids : []} onCut={ids => setCut(ids.length ? { programId: t.program.id, ids } : null)} />)}</div>}
    {scheduling && <ScheduleLessonDialog academyId={academy.id} lessonId={scheduling} userId={data.userId} onClose={closeSchedule} onCloseAutoFocus={refocus} />}
    {sheet && <LessonSheet academyId={academy.id} lessonId={sheet.lessonId} tab={sheet.tab} opener={sheet.opener} onClose={() => setSheet(null)}
      onArchive={lesson => { opener.current = sheet.opener; setSheet(null); setArchiving(lesson); }} />}
    <Dialog open={modal !== null} onOpenChange={open => { if (!busy && !open) setModal(null); }}><DialogContent onCloseAutoFocus={refocus}><DialogHeader><DialogTitle>{modal === "copy" ? "Copy a published lesson" : modal === "section" ? "New section" : "New lesson"}</DialogTitle><DialogDescription>{yearLabel}</DialogDescription></DialogHeader>
      <FieldGroup>
        <Field><FieldLabel htmlFor="lesson-program">Program</FieldLabel><Select value={target} onValueChange={setTarget} disabled={busy}><SelectTrigger id="lesson-program" className="w-full"><SelectValue placeholder="Choose a program" /></SelectTrigger><SelectContent>{options.map(p => <SelectItem key={p.key} value={p.key}>{p.label}</SelectItem>)}</SelectContent></Select></Field>
        {modal === "copy"
          ? <Field><FieldLabel htmlFor="lesson-source">Published lesson</FieldLabel><Select value={source} onValueChange={setSource} disabled={busy}><SelectTrigger id="lesson-source" className="w-full"><SelectValue placeholder="Choose a published lesson" /></SelectTrigger><SelectContent>{data.lessons.filter(u => u.state === "published").map(u => <SelectItem key={u.id} value={u.id}>{u.draft.title} · {describe(programOf(u.program_id))}</SelectItem>)}</SelectContent></Select></Field>
          : <Field><FieldLabel htmlFor="lesson-title">{modal === "section" ? "Name" : "Title"}</FieldLabel><Input id="lesson-title" value={title} maxLength={200} onChange={e => setTitle(e.target.value)} disabled={busy} /></Field>}
      </FieldGroup>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}<DialogFooter><Button variant="outline" disabled={busy} onClick={() => setModal(null)}>Cancel</Button><Button disabled={busy || !target || (modal === "copy" ? !source : !title.trim())} onClick={submit}>{busy ? "Creating…" : modal === "copy" ? "Copy as draft" : modal === "section" ? "Create section" : "Create draft"}</Button></DialogFooter>
    </DialogContent></Dialog>
    <Dialog open={placing !== null} onOpenChange={open => { if (!busy && !open) setStep(null); }}><DialogContent><DialogHeader><DialogTitle>Move a lesson here</DialogTitle><DialogDescription>{placing && `${describe(placing.program)} › ${placing.section.name}`}</DialogDescription></DialogHeader>
      <FieldGroup>
        <Field><FieldLabel htmlFor="curriculum-lesson">Lesson</FieldLabel><Select value={source} onValueChange={setSource} disabled={busy}><SelectTrigger id="curriculum-lesson" className="w-full"><SelectValue placeholder="Choose a lesson" /></SelectTrigger><SelectContent>{placeable.map(u => <SelectItem key={u.id} value={u.id}>{u.draft.title}</SelectItem>)}</SelectContent></Select></Field>
      </FieldGroup>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}<DialogFooter><Button variant="outline" disabled={busy} onClick={() => setStep(null)}>Cancel</Button><Button disabled={busy || !source} onClick={submitPlace}>{busy ? "Saving…" : "Move here"}</Button></DialogFooter>
    </DialogContent></Dialog>
    <AlertDialog open={publishing !== null} onOpenChange={open => { if (!open) setPublishing(null); }}><AlertDialogContent onCloseAutoFocus={refocus}><AlertDialogHeader><AlertDialogTitle>{publishing?.published_revision ? "Publish these changes?" : "Publish this lesson?"}</AlertDialogTitle><AlertDialogDescription>Students with access see {publishing?.published_revision ? "the changes" : "it"} right away.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={() => { if (publishing) void act(publishing, "publish"); }}>Publish</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
    <AlertDialog open={archiving !== null} onOpenChange={open => { if (!open && !changing) setArchiving(null); }}><AlertDialogContent onCloseAutoFocus={refocus}><AlertDialogHeader><AlertDialogTitle>Archive this lesson?</AlertDialogTitle><AlertDialogDescription>It leaves active student learning. Material and history are preserved, and restoring returns it as a draft.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={changing}>Cancel</AlertDialogCancel><AlertDialogAction variant="destructive" disabled={changing} onClick={event => { event.preventDefault(); if (archiving) void change(archiving, "archive"); }}>{changing ? "Archiving…" : "Archive lesson"}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </main>;
}
