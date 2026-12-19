import { useEffect, useEffectEvent, useRef, useState, type MouseEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { HugeiconsIcon } from "@hugeicons/react";
import { AlertCircleIcon, Archive02Icon, CloudSavingDone01Icon } from "@hugeicons/core-free-icons";
import { AcademicNotes } from "@/modules/notes";
import { useAcademyScope } from "@/modules/auth";
import { useCanonicalHref } from "@/modules/navigation";
import { rise } from "@/lib/rise";
import { DiscardDialog } from "@/components/shared/assessment/discard";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useLeaveSheets, useSheetGuard } from "@/components/shared/sheet-stack";
import { TabbedSheet, TabbedSheetPanel, type SheetTabItem } from "@/components/shared/tabbed-sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { loadLesson, saveLesson } from "../actions";
import { sameDocument } from "../revisions";
import { canEditLesson, documentSchema, unwrapContent, type ContentDocument, type ContentLesson } from "../types";
import { LessonHistoryList } from "./history";
import { MaterialReadOnly } from "./list";
import { LessonDetailsCard } from "./lesson-card";
import { canSetLessonArtwork, useLessonArtwork } from "./lesson-artwork";
import { LessonStats } from "./lesson-stats";
import type { LessonSheetTab } from "./menu";
import { LessonSettings } from "./settings";
import { runLessonAction, LESSON_ACTIONS, lessonAction, type LessonAction } from "./lesson-action";

const TABS: SheetTabItem<LessonSheetTab>[] = [{ value: "overview", label: "Overview" }, { value: "edit", label: "Edit" }, { value: "history", label: "History" }];
// Typing in a text field is saved once the field loses focus, as in the editor.
const TYPING = "input:not([type=file]):not([type=checkbox]):not([type=radio]), textarea";

/** A lesson's compact sheet: overview with read-only material, settings and history, opened over the current page. Without `onArchive` there is no Archive action. */
export function LessonSheet({ academyId, lessonId, tab: initialTab, opener, onClose, onArchive }: {
  academyId: string; lessonId: string; tab: LessonSheetTab; opener: HTMLElement | null; onClose: () => void; onArchive?: (lesson: ContentLesson) => void;
}) {
  const cache = useQueryClient();
  const saveArtwork = useLessonArtwork(academyId);
  const isCurrent = useAcademyScope();
  const href = useCanonicalHref();
  const lessonKey = ["content", academyId, "lesson", lessonId];
  const query = useQuery({ queryKey: lessonKey, queryFn: () => loadLesson(academyId, lessonId), refetchOnWindowFocus: false });
  const data = query.data;
  const [tab, setTab] = useState(initialTab);
  const [saved, setSaved] = useState<{ version: number; draft: ContentDocument } | null>(null);
  const [document, setDocument] = useState<ContentDocument | null>(null);
  const [saving, setSaving] = useState(false), [failed, setFailed] = useState<ContentDocument | null>(null), [error, setError] = useState("");
  const [focusTick, setFocusTick] = useState(0);
  // `resolve` answers a route change that would drop this sheet; without it, confirming closes the sheet.
  const [leaving, setLeaving] = useState<{ resolve?: (leave: boolean) => void } | null>(null);
  const pending = useRef<Promise<boolean> | null>(null);
  const leaveSheets = useLeaveSheets();
  const page = href(`/app/content/${lessonId}`);
  // The first load, or a change made elsewhere, replaces the local draft. The cache can briefly lag behind our own save.
  if (data && !saving && (!saved || data.lesson.version > saved.version)) { setSaved({ version: data.lesson.version, draft: data.lesson.draft }); setDocument(data.lesson.draft); }
  const closed = !!data?.program.academic_years.closed_at;
  const editable = !!data && canEditLesson(data.lesson, data.userId, data.manager) && !closed;
  const dirty = JSON.stringify(document) !== JSON.stringify(saved?.draft ?? null);
  const [busy, setBusy] = useState(false);
  const canManage = !!data?.manager && !closed;
  // A draft that matches the live publication has nothing to publish or review.
  const unpublished = !!data && (!data.lesson.published_revision || !sameDocument(document, data.revisions[0]?.document));

  async function save() {
    if (!document || !saved) return false;
    const sent = document, parsed = documentSchema.safeParse(sent);
    if (!parsed.success) { setFailed(sent); setError(parsed.error.issues[0]?.message ?? "Check the fields."); return false; }
    setSaving(true); setError("");
    try {
      unwrapContent(await saveLesson({ academyId, lessonId, version: saved.version, document: parsed.data }));
      const latest = await loadLesson(academyId, lessonId);
      setSaved({ version: latest.lesson.version, draft: sent });
      if (isCurrent(academyId)) cache.setQueryData(lessonKey, latest);
      void cache.invalidateQueries({ queryKey: ["content", academyId] });
      return true;
    } catch (e) { setFailed(sent); setError(e instanceof Error ? e.message : "Could not save the draft."); return false; }
    finally { setSaving(false); }
  }
  const autosave = useEffectEvent(() => { pending.current = save(); });
  useEffect(() => {
    // A failed draft is retried by the next edit or Retry, not in a loop.
    if (!dirty || !editable || saving || failed === document) return;
    const timer = setTimeout(() => { if (!globalThis.document.activeElement?.matches(TYPING)) autosave(); }, 800);
    return () => clearTimeout(timer);
  }, [document, dirty, editable, saving, failed, focusTick]);
  useEffect(() => {
    if (!dirty && !saving) return;
    const protect = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener("beforeunload", protect);
    return () => window.removeEventListener("beforeunload", protect);
  }, [dirty, saving]);
  async function perform(action: LessonAction) {
    if (!saved) return;
    setBusy(true); setError("");
    try {
      await runLessonAction({ academyId, lessonId, version: saved.version }, action);
      toast.success(LESSON_ACTIONS[action].done);
      await cache.invalidateQueries({ queryKey: ["content", academyId] });
    } catch (e) { setError(e instanceof Error ? e.message : "Could not complete the action."); }
    finally { setBusy(false); }
  }
  // Closing saves what's still pending; if that fails, the draft is only dropped on confirmation.
  async function leave() {
    if (saving) return;
    if (dirty && editable && !(await save())) { setLeaving({}); return; }
    onClose();
  }
  // A route change drops this sheet: as on close, a pending draft is saved first and only dropped on confirmation.
  useSheetGuard(dirty || saving ? async () => {
    if (!saving && editable && await save()) return true;
    return new Promise<boolean>(resolve => setLeaving({ resolve }));
  } : null);
  function openPage(event: MouseEvent<HTMLAnchorElement>) {
    if (!leaveSheets || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    leaveSheets(page, onClose);
  }

  const failure = error && <Alert variant="destructive" role="alert"><HugeiconsIcon icon={AlertCircleIcon} strokeWidth={1.5} /><AlertTitle>Couldn’t complete the action</AlertTitle><AlertDescription>{error}</AlertDescription></Alert>;

  const status = editable && tab === "edit" && (saving ? <span role="status" className="text-xs text-muted-foreground">Saving…</span>
    : failed === document ? <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={() => setFailed(null)}>Not saved · Retry</Button>
    : dirty ? <span role="status" className="text-xs text-muted-foreground">Unsaved</span>
    : <span role="status" aria-label="Saved" title="Saved" className="flex size-7 items-center justify-center text-muted-foreground"><HugeiconsIcon icon={CloudSavingDone01Icon} strokeWidth={1.5} className="size-4" aria-hidden="true" /></span>);

  return <>
    <TabbedSheet title={document?.title.trim() || data?.lesson.draft.title || "Lesson"} tabs={TABS} tab={tab} onTabChange={setTab} opener={opener} status={status} closeDisabled={saving}
      onOpenChange={next => { if (!next) void leave(); }}>
          {!data || !document ? (query.isError
            ? <div className="flex flex-col items-start gap-3 p-6"><p role="alert">Couldn’t load this lesson.</p><Button variant="outline" onClick={() => void query.refetch()}>Retry</Button></div>
            : <div role="status" aria-label="Loading lesson" className="space-y-4 p-6"><Skeleton className="h-10" /><Skeleton className="h-32" /></div>)
            : <>
              <TabbedSheetPanel value="overview" className="flex flex-col gap-4">
                {failure}
                <LessonDetailsCard academyId={academyId} lesson={data.lesson} document={document} programLabel={data.programLabel} labelIds={data.labelIds} href={page} onOpen={openPage} actions={<AcademicNotes variant="popover" source={{ kind: "content_lesson", academyId, id: lessonId }} addTarget={closed || data.lesson.state === "archived" ? undefined : { record: { kind: "content_lesson", id: lessonId, label: data.lesson.draft.title } }} />} variant="border" className="rise-in" style={rise(1)}
                  artwork={{ layout: "banner", inherited: data.inheritedArtwork, editable: canSetLessonArtwork(data.lesson, data.userId, data.manager, closed), onChange: value => void saveArtwork(data.lesson, value) }} />
                {data.lesson.published_revision > 0 && <LessonStats academyId={academyId} lessonId={lessonId} variant="border" />}
                <section aria-labelledby="lesson-material" className="flex flex-col gap-2">
                  <h4 id="lesson-material" className="text-sm font-semibold">Material</h4>
                  <MaterialReadOnly academyId={academyId} items={document.items} assets={data.assets} onRefreshed={() => cache.invalidateQueries({ queryKey: lessonKey })} onError={setError} />
                </section>
                <AcademicNotes source={{ kind: "content_lesson", academyId, id: lessonId }} variant="overview" />
              </TabbedSheetPanel>
              <TabbedSheetPanel value="edit" keepMounted onBlur={() => setFocusTick(focusTick + 1)} className="flex flex-col gap-4">
                {closed && <Alert><HugeiconsIcon icon={AlertCircleIcon} strokeWidth={1.5} /><AlertTitle>This academic year is closed. The lesson is read-only.</AlertTitle></Alert>}
                {failure}
                <LessonSettings academyId={academyId} lessonId={lessonId} userId={data.userId} document={document} disabled={!editable} onChange={setDocument}>
                  {onArchive && data.manager && !closed && data.lesson.state !== "archived" && <Button variant="outline" className="mt-auto self-end text-destructive hover:text-destructive" disabled={saving || dirty} onClick={() => onArchive(data.lesson)}><HugeiconsIcon icon={Archive02Icon} strokeWidth={1.5} aria-hidden="true" />Archive lesson</Button>}
                </LessonSettings>
              </TabbedSheetPanel>
              <TabbedSheetPanel value="history" className="flex flex-col gap-4">
                {failure}
                <LessonHistoryList academyId={academyId} lessonId={lessonId} userId={data.userId} live={data.lesson.state !== "archived"} disabled={busy || saving || dirty}
                  action={lessonAction(data.lesson, { editable, manager: canManage, changed: unpublished })} onAction={action => void perform(action)} />
              </TabbedSheetPanel>
            </>}
    </TabbedSheet>
    <DiscardDialog noun="lesson" open={leaving !== null} saving={saving} onOpenChange={open => { if (!open) { leaving?.resolve?.(false); setLeaving(null); } }}
      onDiscard={async () => {
        if (!leaving?.resolve) { setLeaving(null); onClose(); return; }
        await pending.current; // An autosave in flight finishes before the page changes.
        leaving.resolve(true); setLeaving(null);
      }} />
  </>;
}
