import { AcademicNotes } from "@/modules/notes";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter, useSearchParams } from "@/lib/navigation";
import { toast } from "sonner";
import { HugeiconsIcon } from "@hugeicons/react";
import { AlertCircleIcon, ArchiveRestoreIcon, CloudSavingDone01Icon, SentIcon, SidebarRight01Icon, Tick02Icon, Undo02Icon } from "@hugeicons/core-free-icons";
import { AcademyGate, useAcademyScope } from "@/modules/auth";
import type { AcademyEntry } from "@/modules/academies";
import { Button } from "@/components/ui/button";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction } from "@/components/ui/alert-dialog";
import { useBreadcrumbTitle } from "@/components/shared/breadcrumb-title";
import { HeaderActions } from "@/components/shared/header-actions";
import { QueryContent } from "@/components/shared/query-content";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { Segmented } from "@/components/shared/segmented";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { changeLesson, loadLesson, publishLessonEdits, saveLesson, saveLessonVersion } from "../actions";
import { refreshVideo } from "../media-actions";
import type { ContentDetail, ContentWorkspace } from "../data";
import { canEditLesson, documentSchema, unwrapContent, type ContentDocument, type ContentItem } from "../types";
import { MaterialList } from "./list";
import { useMaterialUpload } from "./uploader";
import { canAttach, linkMaterial } from "./tree";
import { accessOptions, LessonAccessPanel } from "../access/manager";
import { requirementOptions } from "../requirements/editor";
import { LessonSheet } from "./sheet";
import type { LessonSheetTab } from "./menu";
import { sameDocument } from "../revisions";
import { lessonPanelOptions } from "../panels";
import { PublicationButton, usePublication } from "./publication";
import { LessonDetailsCard } from "./lesson-card";
import { canSetLessonArtwork, useLessonArtwork } from "./lesson-artwork";
import { useLessonTypes } from "../field-actions";
import { LessonRuntime, PlannedDate } from "./planning";
import { useLabels } from "@/modules/labels";

export function ContentEditorPage({ lessonId }: { lessonId: string }) { return <AcademyGate>{academy => <Editor academy={academy} lessonId={lessonId} />}</AcademyGate>; }
function Editor({ academy, lessonId }: { academy: AcademyEntry; lessonId: string }) {
  const query = useQuery({ queryKey: ["content", academy.id, "lesson", lessonId], queryFn: () => loadLesson(academy.id, lessonId), refetchOnWindowFocus: false });
  // The library already fetched this lesson's title; use it so the breadcrumb doesn't flash "Lesson" while the lesson loads.
  const cache = useQueryClient();
  const [listedTitle] = useState(() => cache.getQueryData<ContentWorkspace>(["content", academy.id, "workspace"])?.lessons.find(lesson => lesson.id === lessonId)?.draft.title);
  useBreadcrumbTitle(query.data?.lesson.draft.title ?? listedTitle ?? "Lesson");
  // The details card shows types and labels, so wait for them too instead of filling the badges in afterwards.
  const catalogs = [useLessonTypes(academy.id), useLabels(academy.id, "content")];
  if (query.isPending || catalogs.some(catalog => catalog.isPending)) return <main role="status" aria-label="Loading lesson" className="page-shell min-w-0">
    <HeaderActions><div className="flex items-center gap-2"><Skeleton className="h-9 w-32" /><Skeleton className="size-9" /></div></HeaderActions>
    {/* The details card: title and badges, then the program and material counts. */}
    <div className="flex flex-col gap-2.5 rounded-xl bg-card p-4">
      <div className="flex items-center gap-2"><Skeleton className="size-2.5 rounded-xs" /><Skeleton className="h-6 w-56 max-w-1/2" /><Skeleton className="h-6 w-10 rounded-full" /><Skeleton className="h-6 w-16 rounded-full" /><Skeleton className="h-6 w-16" /></div>
      <div className="flex gap-4"><Skeleton className="h-5 w-36" /><Skeleton className="h-5 w-10" /><Skeleton className="h-5 w-10" /></div>
    </div>
    <div className="flex flex-col gap-4">
      <Skeleton className="h-9 w-full rounded-lg" />
      <div className="flex flex-col gap-2">{[0, 1, 2].map(i => <div key={i} className="flex items-center gap-3 rounded-lg bg-card px-3 py-3"><Skeleton className="size-10 shrink-0 rounded-lg" /><div className="min-w-0 flex-1 space-y-1.5"><Skeleton className="h-4 w-48 max-w-full" /><Skeleton className="h-3.5 w-28 max-w-full" /></div></div>)}</div>
    </div>
  </main>;
  return <div className="flex min-w-0 flex-1 flex-col gap-4">
    <QueryContent query={query} label="lesson" isEmpty={() => false} emptyTitle="No lesson">
      {data => <LessonEditor key={lessonId} academy={academy} data={data} />}
    </QueryContent>
  </div>;
}
// Typing in a text field is saved once the field loses focus (Enter does that for material titles).
const TYPING = "input:not([type=file]):not([type=checkbox]):not([type=radio]), textarea";
function LessonEditor({ academy, data }: { academy: AcademyEntry; data: ContentDetail }) {
  const cache = useQueryClient();
  const saveArtwork = useLessonArtwork(academy.id);
  // The lesson menu's Add/Change artwork lands here with ?artwork=1: the card shows its picker, and the parameter is dropped.
  const search = useSearchParams(), pathname = usePathname(), router = useRouter();
  const [pickArtwork] = useState(() => search.get("artwork") === "1");
  useEffect(() => { if (search.get("artwork")) router.replace(pathname); }, [search, pathname, router]);
  const isCurrent = useAcademyScope();
  const { lesson, program } = data;
  const [saved, setSaved] = useState({ version: lesson.version, draft: lesson.draft });
  const [document, setDocument] = useState<ContentDocument>(lesson.draft);
  // Saved drafts to step back through; each autosave is one step, so a burst of moves undoes together.
  const [undo, setUndo] = useState<ContentDocument[]>([]);
  const [saving, setSaving] = useState(false), [failed, setFailed] = useState<ContentDocument | null>(null), [focusTick, setFocusTick] = useState(0);
  const undoing = useRef(false);
  // A change made elsewhere (an action, another editor, an assessment created in the lesson) replaces the local draft.
  // Versions only grow; the cache can briefly lag behind our own save, which must not count as an outside change.
  if (lesson.version > saved.version && !saving) { setSaved({ version: lesson.version, draft: lesson.draft }); setDocument(lesson.draft); setUndo([]); }
  const [assets, setAssets] = useState(data.assets);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const upload = useMaterialUpload({ academyId: academy.id, lessonId: lesson.id, onUploaded: uploaded });
  const uploading = upload.busy;
  const [archiving, setArchiving] = useState(false), [sheet, setSheet] = useState<{ tab: LessonSheetTab; opener: HTMLElement | null } | null>(null), [tab, setTab] = useState("material");
  const closed = !!program.academic_years.closed_at;
  const editable = canEditLesson(lesson, data.userId, data.manager) && !closed;
  const disabled = busy || uploading || !editable;
  const dirty = JSON.stringify(document) !== JSON.stringify(saved.draft);
  const canManage = data.manager && !closed;
  // A draft that matches the live publication (for example after undoing every edit) has nothing to publish or review.
  const unpublished = !lesson.published_revision || !sameDocument(document, data.revisions[0]?.document);
  const publication = usePublication({ academyId: academy.id, lessonId: lesson.id, userId: data.userId, enabled: data.manager, dirty });
  useEffect(() => {
    // Panels and tabs fetch in the background so they open without a loading state.
    void cache.prefetchQuery(lessonPanelOptions(academy.id, lesson.id));
    void cache.prefetchQuery(requirementOptions(academy.id, lesson.id, data.userId));
  }, [cache, academy.id, lesson.id, data.userId]);
  useEffect(() => {
    if (!dirty && !uploading && !saving) return;
    const protect = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener("beforeunload", protect); return () => window.removeEventListener("beforeunload", protect);
  }, [dirty, uploading, saving]);
  useEffect(() => {
    if (!assets.some(a => a.kind === "video" && !a.deletion_token && ["uploading", "processing"].includes(a.status))) return;
    let stopped = false;
    const timer = setInterval(async () => {
      for (const asset of assets.filter(a => a.kind === "video" && !a.deletion_token && ["uploading", "processing"].includes(a.status))) {
        try {
          const status = unwrapContent(await refreshVideo(academy.id, asset.id));
          if (!stopped && status !== asset.status) {
            const latest = await loadLesson(academy.id, lesson.id);
            if (!stopped) setAssets(latest.assets);
          }
        } catch { /* Keep the last confirmed state; the explicit refresh action reports errors. */ }
      }
    }, 8000);
    return () => { stopped = true; clearInterval(timer); };
  }, [assets, academy.id, lesson.id]);
  async function reload() { await cache.invalidateQueries({ queryKey: ["content", academy.id] }); }
  async function refreshAssets() { setAssets((await loadLesson(academy.id, lesson.id)).assets); }
  async function save() {
    const sent = document, parsed = documentSchema.safeParse(sent);
    if (!parsed.success) { setFailed(sent); setError(parsed.error.issues[0]?.message ?? "Check the fields."); return; }
    setSaving(true); setError("");
    try {
      unwrapContent(await saveLesson({ academyId: academy.id, lessonId: lesson.id, version: saved.version, document: parsed.data }));
      const latest = await loadLesson(academy.id, lesson.id);
      if (!undoing.current) setUndo(stack => [...stack.slice(-49), saved.draft]);
      undoing.current = false;
      setSaved({ version: latest.lesson.version, draft: sent });
      // A late answer must not repopulate a cache that an account change cleared.
      if (isCurrent(academy.id)) cache.setQueryData(["content", academy.id, "lesson", lesson.id], latest);
      void reload();
    } catch (e) { setFailed(sent); setError(e instanceof Error ? e.message : "Could not save the draft."); }
    finally { setSaving(false); }
  }
  function revert() {
    if (dirty) { setDocument(saved.draft); return; }
    const previous = undo.at(-1);
    if (!previous) return;
    undoing.current = true; setUndo(undo.slice(0, -1)); setDocument(previous);
  }
  const autosave = useEffectEvent(() => void save());
  useEffect(() => {
    // A failed draft is retried by the next edit or Retry, not in a loop.
    if (!dirty || !editable || busy || saving || failed === document) return;
    const timer = setTimeout(() => { if (!globalThis.document.activeElement?.matches(TYPING)) autosave(); }, 800);
    return () => clearTimeout(timer);
  }, [document, dirty, editable, busy, saving, failed, focusTick]);
  async function perform(action: string) {
    setBusy(true); setError("");
    try {
      if (action === "publish" && dirty) {
        const parsed = documentSchema.safeParse(document);
        if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Check the fields.");
        unwrapContent(await publishLessonEdits({ academyId: academy.id, lessonId: lesson.id, version: saved.version, document: parsed.data }));
      }
      else {
        if (dirty) throw new Error("Wait for your edits to save before this action.");
        unwrapContent(action === "version" ? await saveLessonVersion({ academyId: academy.id, lessonId: lesson.id, version: saved.version }) : await changeLesson({ academyId: academy.id, lessonId: lesson.id, version: saved.version, action }));
      }
      toast.success("Changes saved."); await reload();
    } catch (e) { setError(e instanceof Error ? e.message : "Could not complete the action."); }
    finally { setBusy(false); }
  }
  const add = (item: ContentItem) => setDocument(current => item.assetId && current.items.some(existing => existing.assetId === item.assetId && existing.kind === item.kind && existing.assessmentId === item.assessmentId && existing.assessmentKind === item.assessmentKind) ? current : ({ ...current, items: [...current.items, item] }));
  async function uploaded(item: ContentItem, parent?: ContentItem) {
    // A fresh upload's kind already says whether it is a document.
    if (parent && canAttach(item, parent, i => i.kind === "document")) setDocument(current => ({ ...current, items: linkMaterial(current.items, item, parent, i => i.kind === "document") }));
    else add(item);
    try { await refreshAssets(); } catch { setError("Upload finished. Refresh processing status if it does not appear yet."); }
  }
  // Opening waits for pending edits to save, so the sheet starts from the latest draft.
  // As in the assessment editor: one button opens the lesson's sheet on Overview, with Edit and History as its tabs.
  const sheetButton = <Tooltip delayDuration={350}><TooltipTrigger asChild>
    <Button variant="outline" size="icon" aria-label="Open lesson sheet" disabled={dirty || saving} onClick={event => setSheet({ tab: "overview", opener: event.currentTarget })}><HugeiconsIcon icon={SidebarRight01Icon} strokeWidth={1.5} aria-hidden="true" /></Button>
  </TooltipTrigger><TooltipContent>Open lesson sheet</TooltipContent></Tooltip>;
  const academicNotes = <AcademicNotes variant="popover" source={{ kind: "content_lesson", academyId: academy.id, id: lesson.id }} addTarget={!closed && lesson.state !== "archived" ? { record: { kind: "content_lesson", id: lesson.id, label: lesson.draft.title } } : undefined} />;
  const actions = <>
    <div className="flex items-center">
    {editable && (saving ? <span role="status" className="text-xs text-muted-foreground">Saving…</span>
      : failed === document ? <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={() => setFailed(null)}>Not saved · Retry</Button>
      : dirty ? <span role="status" className="text-xs text-muted-foreground">Unsaved</span>
      : <span role="status" aria-label="Saved" title="Saved" className="flex size-9 items-center justify-center text-muted-foreground"><HugeiconsIcon icon={CloudSavingDone01Icon} strokeWidth={1.5} className="size-4" aria-hidden="true" /></span>)}
    {editable && <Tooltip><TooltipTrigger asChild><Button variant="ghost" size="icon" aria-label="Undo" disabled={disabled || saving || (!dirty && !undo.length)} onClick={revert}><HugeiconsIcon icon={Undo02Icon} strokeWidth={1.5} /></Button></TooltipTrigger><TooltipContent>Undo</TooltipContent></Tooltip>}
    </div>
    {canManage && lesson.state !== "archived" && <PublicationButton academyId={academy.id} lessonId={lesson.id} query={publication} dirty={dirty || saving} />}
    {/* Publishing is the review, so whoever can publish only publishes; everyone else submits for review. */}
    {editable && unpublished && !(canManage && lesson.state !== "archived") && <Button disabled={disabled || dirty} onClick={() => perform("submit")}><HugeiconsIcon icon={SentIcon} strokeWidth={1.5} aria-hidden="true" />Submit for review</Button>}
    {canManage && lesson.state !== "archived" && unpublished && <Button disabled={disabled} onClick={() => perform("publish")}><HugeiconsIcon icon={Tick02Icon} strokeWidth={1.5} aria-hidden="true" />{lesson.published_revision ? "Publish changes" : "Publish lesson"}</Button>}
    {canManage && lesson.state === "archived" && <Button variant="outline" disabled={busy} onClick={() => perform("restore")}><HugeiconsIcon icon={ArchiveRestoreIcon} strokeWidth={1.5} aria-hidden="true" />Restore as draft</Button>}
    {sheetButton}
  </>;
  // Mounted on first visit, then kept so its search and paging survive switching back.
  const [studentsSeen, setStudentsSeen] = useState(false);
  const warmStudents = () => { if (lesson.published_revision > 0) void cache.prefetchQuery(accessOptions(academy.id, lesson.id, data.userId)); };
  // Panels stay mounted so in-flight uploads and field state survive switching tabs.
  const panel = "data-[state=inactive]:hidden";
  return <div className="relative flex flex-1" onBlur={() => setFocusTick(focusTick + 1)}>
  <main className="page-shell min-w-0 duration-300 ease-out animate-in fade-in slide-in-from-bottom-2 motion-reduce:animate-none">
    <HeaderActions><div className="flex items-center gap-2">{actions}</div></HeaderActions>
    {/* The card's title is a smaller heading, so the page keeps its own for assistive technology. */}
    <h1 dir="auto" className="sr-only">{document.title.trim() || lesson.draft.title}</h1>
    <LessonDetailsCard academyId={academy.id} lesson={lesson} document={document} programLabel={data.programLabel} labelIds={data.labelIds} expandLabels actions={academicNotes} className="w-full"
      artwork={{ layout: "tile", openOnMount: pickArtwork, inherited: data.inheritedArtwork, editable: canSetLessonArtwork(lesson, data.userId, data.manager, closed), onChange: value => void saveArtwork(lesson, value) }}
      meta={<><LessonRuntime items={document.items} assets={assets} />
        {!lesson.published_revision && <PlannedDate academyId={academy.id} lessonId={lesson.id} value={lesson.planned_publication_date} editable={editable && lesson.state !== "archived"} />}</>} />
    {closed && <Alert><HugeiconsIcon icon={AlertCircleIcon} strokeWidth={1.5} /><AlertTitle>This academic year is closed. The lesson is read-only.</AlertTitle></Alert>}
    {error && <Alert variant="destructive" role="alert"><HugeiconsIcon icon={AlertCircleIcon} strokeWidth={1.5} /><AlertTitle>Couldn’t complete the action</AlertTitle><AlertDescription>{error}</AlertDescription></Alert>}
    <Tabs value={tab} onValueChange={setTab} className="gap-4">
      {/* Students load once the switch is reached for, so the tab is usually ready by the time it's chosen. */}
      <div onPointerEnter={warmStudents} onFocus={warmStudents}><Segmented label="Lesson view" value={tab} onChange={value => { setTab(value); if (value === "students") setStudentsSeen(true); }} fill className="h-9"
        options={[{ value: "material", label: <span className="flex items-center gap-1.5">Material<Count value={document.items.length} /></span> }, ...(lesson.published_revision > 0 ? [{ value: "students", label: "Students" }] : [])]} /></div>
      <TabsContent value="material" forceMount className={panel}>
        <MaterialList academyId={academy.id} lessonId={lesson.id} version={saved.version} items={document.items} assets={assets} editable={editable} disabled={disabled} dirty={dirty} upload={upload}
          onItems={change => setDocument(current => ({ ...current, items: change(current.items) }))} onAdd={add} onUploaded={uploaded} onChanged={reload} onRefreshAssets={refreshAssets} onError={setError} />
      </TabsContent>
      {lesson.published_revision > 0 && <TabsContent value="students" forceMount className={panel}>{studentsSeen && <LessonAccessPanel title={!closed && lesson.state !== "archived" ? lesson.draft.title : undefined} academy={academy} lessonId={lesson.id} userId={data.userId} />}</TabsContent>}
    </Tabs>
    <AlertDialog open={archiving} onOpenChange={setArchiving}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Archive this lesson?</AlertDialogTitle><AlertDialogDescription>It leaves active student learning. Material and history are preserved, and restoring returns it as a draft.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={() => perform("archive")}>Archive lesson</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </main>
    {/* The sheet keeps its own draft and saves it; the editor picks the new version up from the shared lesson query. */}
    {sheet && <LessonSheet academyId={academy.id} lessonId={lesson.id} tab={sheet.tab} opener={sheet.opener} onClose={() => setSheet(null)} onArchive={() => { setSheet(null); setArchiving(true); }} />}
  </div>;
}

function Count({ value }: { value: number }) { return <span className="text-xs font-normal text-muted-foreground tabular-nums">{value}</span>; }
