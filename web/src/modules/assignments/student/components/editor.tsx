import { cardVariant } from "@/components/shared/card-variant";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { useRouter } from "@/lib/navigation";
import { IconAlertCircle, IconChevronLeft, IconChevronRight, IconCircleCheck, IconCloudOff, IconDeviceFloppy, IconLoader2 } from "@/components/shared/icons";

import { ImageSourceProvider, type ImageSource } from "@/components/shared/assessment/images/context";
import { HeaderActions } from "@/components/shared/header-actions";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { newUuid } from "@/lib/uuid";
import { cn } from "@/lib/utils";

import { changeWrittenMode, claimAssignmentEditor, readAssignmentEditor, renewAssignmentEditor, saveAssignmentAnswers, signAssignmentImages, submitAssignment } from "../actions";
import { blockedMessage } from "../errors";
import { clearLocalDraft, conflictsAgainst, editorToken, loadLocalDraft, reconcile, storeLocalDraft, type PendingOperation } from "../local";
import { answerableParts, type Answers, type EditorDocument, type StudentAssignmentErrorCode, type StudentAssignmentFailure, type WrittenMode } from "../types";
import { StudentAssignmentPart } from "./part";
import { assignmentSteps, StudentAssignmentQuestions } from "./questions";
import { StudentAssignmentSubmit } from "./submit";
import { StudentAssignmentWrittenWork } from "./written";

type Props = { academyId: string; assignmentId: string; userId: string; dueAt: string | null;
  /** The assignment title (shown in the question map), its status badge (shown on the question card) and the rest of the page header. */
  heading?: React.ReactNode; badge?: React.ReactNode; intro?: React.ReactNode;
  /** Shown in a tooltip beside each question rather than on the page. */
  instructions?: string | null };
type Phase = "claiming" | "busy" | "editing" | "stale" | "blocked" | "failed";
type SaveState = "idle" | "saving" | "retrying" | "failed";

const BLOCKING = new Set<StudentAssignmentErrorCode>([
  "submitted", "result_announced", "assignment_closed", "online_unavailable", "not_recipient", "in_person_disabled", "entitlement_required",
  "not_found", "student_unavailable", "forbidden",
]);
const RENEW_MS = 30_000;
// Starts at the page top and sticks there, running to the bottom edge of the inset page (its 0.5rem
// top and bottom margins included) past the page's bottom padding.
const ASIDE = "md:sticky md:top-[calc(var(--header-height,4rem)+var(--page-padding-y))] md:-mb-(--page-padding-y) md:h-[calc(100svh-var(--header-height,4rem)-var(--page-padding-y)-(--spacing(4)))]";

/** Conflicts only for questions still answerable (an excluded question cannot be resolved or saved). */
function answerable(conflicts: Answers, doc: EditorDocument): Answers {
  const ids = new Set(answerableParts(doc.parts).flatMap((part) => part.questions.map((question) => question.id)));
  return Object.fromEntries(Object.entries(conflicts).filter(([id]) => ids.has(id)));
}

/** The web editor skips excluded questions; their numbers stay as authored. */
function withoutExcluded(doc: EditorDocument): EditorDocument {
  return { ...doc, parts: doc.parts.map((part) => ({ ...part, questions: part.questions.filter((question) => !question.excluded) })) };
}

/**
 * The single active editor for one assignment draft: claims an expiring server-owned generation,
 * autosaves choices (kept on this device until acknowledged), uploads Written Work and submits once.
 * Another tab or device stays read-blocked until the student explicitly moves editing to it.
 */
export function StudentAssignmentEditor({ academyId, assignmentId, userId, dueAt, heading, badge, intro, instructions }: Props) {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("claiming");
  const [doc, setDoc] = useState<EditorDocument | null>(null);
  const [pending, setPending] = useState<Answers>({});
  const [conflicts, setConflicts] = useState<Answers>({});
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [kept, setKept] = useState(true);
  const [online, setOnline] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [stepIndex, setStepIndex] = useState(0);
  const [forward, setForward] = useState(true);
  const [uploading, setUploading] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const token = useRef<string | null>(null);
  const docRef = useRef<EditorDocument | null>(null);
  const pendingRef = useRef<Answers>({});
  const conflictsRef = useRef<Answers>({});
  const operation = useRef<PendingOperation | null>(null);
  const saving = useRef(false);
  const alive = useRef(false);
  const queue = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const inOrder = useCallback(<T,>(run: () => Promise<T>): Promise<T> => {
    const result = queue.current.then(run);
    queue.current = result.then(() => undefined, () => undefined);
    return result;
  }, []);
  // Refs mirror the latest state for async save/submit callbacks.
  const applyDoc = useCallback((value: EditorDocument | null) => { const next = value && withoutExcluded(value); docRef.current = next; setDoc(next); }, []);
  const applyPending = useCallback((next: Answers) => { pendingRef.current = next; setPending(next); }, []);
  const applyConflicts = useCallback((next: Answers) => { conflictsRef.current = next; setConflicts(next); }, []);

  const base = useCallback(() => ({ academyId, assignmentId, token: token.current! }), [academyId, assignmentId]);
  const persist = useCallback((next: Answers, current: EditorDocument | null = docRef.current) => {
    if (!alive.current || !current) return;
    setKept(storeLocalDraft(userId, current.recordId, assignmentId, {
      generation: current.generation, baseVersion: current.version, pending: next, conflicts: conflictsRef.current, operation: operation.current,
    }));
  }, [userId, assignmentId]);
  const forget = useCallback(() => { const current = docRef.current; if (alive.current && current) clearLocalDraft(userId, current.recordId, assignmentId); }, [userId, assignmentId]);

  const reclaim = useRef<(() => void) | null>(null);
  const fail = useCallback((failure: StudentAssignmentFailure) => {
    // A lapsed lease (e.g. a throttled background tab) recovers with this tab's own token; a live
    // editor elsewhere answers busy, and a newer generation turns pending choices into conflicts.
    if (failure.code === "editor_stale") { if (reclaim.current) reclaim.current(); else setPhase("stale"); }
    else if (BLOCKING.has(failure.code)) { setProblem(failure.message); setPhase("blocked"); }
    return failure;
  }, []);

  const claim = useCallback(async (transfer: boolean, recovering = false) => {
    token.current ??= editorToken(userId, assignmentId);
    const result = await claimAssignmentEditor({ ...base(), operation: "claim", ...(transfer ? { transfer: true } : {}) });
    if (!alive.current) return;
    if (!result.ok) {
      if (BLOCKING.has(result.code)) fail(result);
      else { setProblem(result.message); setPhase("failed"); }
      return;
    }
    if ("busy" in result.data) { setPhase(recovering ? "stale" : "busy"); return; }
    const claimed = withoutExcluded(result.data);
    const outcome = reconcile(loadLocalDraft(userId, claimed.recordId, assignmentId), claimed);
    operation.current = outcome.kind === "resume" ? outcome.draft.operation : null;
    applyDoc(claimed);
    applyPending(outcome.kind === "resume" ? outcome.draft.pending : {});
    applyConflicts(answerable(outcome.kind === "resume" ? outcome.draft.conflicts : outcome.kind === "conflicts" ? outcome.conflicts : {}, claimed));
    persist(pendingRef.current, claimed);
    setPhase("editing");
  }, [applyConflicts, applyDoc, applyPending, assignmentId, base, fail, persist, userId]);

  // A repeated claim with this tab's token is harmless (StrictMode probes run it twice).
  const start = useEffectEvent(() => { void claim(false); });
  useEffect(() => { const timer = setTimeout(start, 0); return () => clearTimeout(timer); }, []);
  const retryClaim = (transfer: boolean) => { setPhase("claiming"); void claim(transfer); };
  useEffect(() => { reclaim.current = () => { setPhase("claiming"); void claim(false, true); }; }, [claim]);

  // Keep the claim alive; a lost lease or a transfer elsewhere stops editing here.
  useEffect(() => {
    if (phase !== "editing") return;
    const timer = setInterval(async () => {
      const result = await renewAssignmentEditor({ ...base(), operation: "renew" });
      if (alive.current && !result.ok) fail(result);
    }, RENEW_MS);
    return () => clearInterval(timer);
  }, [phase, base, fail]);

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update); };
  }, []);

  // Newer saved work wins the display; this device's differing choices wait as conflicts.
  const reload = useCallback(async () => {
    const result = await inOrder(() => readAssignmentEditor({ ...base(), operation: "read" }));
    if (!alive.current) return;
    if (!result.ok) { fail(result); return; }
    operation.current = null;
    applyConflicts(answerable(conflictsAgainst({ ...conflictsRef.current, ...pendingRef.current }, result.data.answers), withoutExcluded(result.data)));
    applyDoc(result.data);
    applyPending({});
    persist({}, result.data);
  }, [applyConflicts, applyDoc, applyPending, base, fail, inOrder, persist]);

  // One save in flight. An uncertain save is retried with its exact payload until answered.
  const flush = useCallback(async () => {
    const current = docRef.current;
    if (saving.current || !current || phase !== "editing") return;
    if (!operation.current) {
      const answers = pendingRef.current;
      if (Object.keys(answers).length === 0) return;
      operation.current = { kind: "save", payload: { ...base(), operation: "save", generation: current.generation, version: current.version, key: newUuid(), answers } };
      persist(answers, current);
    }
    if (operation.current.kind !== "save") return;
    const sent = operation.current.payload as { answers: Answers };
    saving.current = true;
    setSaveState("saving");
    const payload = operation.current.payload;
    const result = await inOrder(() => saveAssignmentAnswers(payload));
    if (!alive.current) return;
    saving.current = false;
    if (result.ok) {
      operation.current = null;
      const next = Object.fromEntries(Object.entries(pendingRef.current).filter(([id, value]) => sent.answers[id] !== value));
      const latest = docRef.current ?? current;
      const acknowledged = { ...latest, version: result.data.version, answers: { ...latest.answers, ...sent.answers } };
      applyDoc(acknowledged);
      applyPending(next);
      persist(next, acknowledged);
      setSaveState("idle");
      return;
    }
    if (result.code === "unavailable" || result.code === "throttled") { setSaveState("retrying"); setAttempt((count) => count + 1); return; }
    operation.current = null;
    setSaveState("failed");
    if (result.code === "draft_conflict" || result.code === "question_excluded" || result.code === "idempotency_conflict") {
      if (result.code === "question_excluded") setNotice(result.message);
      await reload();
      setSaveState("idle");
      return;
    }
    fail(result);
    setProblem(result.message);
  }, [applyDoc, applyPending, base, fail, inOrder, persist, phase, reload]);

  useEffect(() => {
    if (phase !== "editing" || Object.keys(pending).length === 0) return;
    const timer = setTimeout(() => { void flush(); }, saveState === "retrying" ? 4000 : 600);
    return () => clearTimeout(timer);
  }, [pending, phase, flush, saveState, online, attempt]);

  const choose = (questionId: string, choiceId: string | null) => {
    const next = { ...pendingRef.current, [questionId]: choiceId };
    if (questionId in conflictsRef.current) applyConflicts(Object.fromEntries(Object.entries(conflictsRef.current).filter(([id]) => id !== questionId)));
    applyPending(next);
    persist(next);
  };
  // Explicit per-question resolution; keeping this device's answer saves it under the current editor.
  const resolve = (questionId: string, keep: "saved" | "mine") => {
    const mine = conflictsRef.current[questionId] ?? null;
    applyConflicts(Object.fromEntries(Object.entries(conflictsRef.current).filter(([id]) => id !== questionId)));
    if (keep === "mine") choose(questionId, mine);
    else persist(pendingRef.current);
  };

  // A response switch is fenced by the saved version, so it runs only once saves have settled.
  const changeMode = useCallback(async (partId: string, mode: WrittenMode, discard: boolean): Promise<string | null> => {
    const current = docRef.current;
    if (!current) return null;
    const result = await inOrder(() => changeWrittenMode({
      ...base(), operation: "mode", generation: current.generation, version: current.version, key: newUuid(), partId, mode, ...(discard ? { discard: true } : {}),
    }));
    if (!alive.current) return null;
    if (!result.ok) {
      if (result.code === "draft_conflict" || result.code === "idempotency_conflict" || result.code === "unavailable") await reload();
      else fail(result);
      return result.message;
    }
    // The server cleared this part's other response; drop any local copy of it too.
    const cleared = new Set(current.parts.find((part) => part.id === partId)?.questions.map((question) => question.id) ?? []);
    const keep = (answers: Answers) => Object.fromEntries(Object.entries(answers).filter(([id]) => !cleared.has(id)));
    applyConflicts(keep(conflictsRef.current));
    applyDoc(result.data);
    applyPending(keep(pendingRef.current));
    persist(pendingRef.current, docRef.current);
    return null;
  }, [applyConflicts, applyDoc, applyPending, base, fail, inOrder, persist, reload]);

  const images = useMemo<ImageSource>(() => ({
    scope: `assignment:${userId}:${assignmentId}:${doc?.generation ?? 0}`,
    lifetimeSeconds: 60,
    resolve: async (id) => {
      const result = await signAssignmentImages({ ...base(), imageIds: [id] });
      if (!result.ok || !result.data[id]) throw new Error("Image unavailable");
      return result.data[id];
    },
  }), [assignmentId, base, doc?.generation, userId]);

  const submit = useCallback(async () => {
    const current = docRef.current;
    if (!current) return null;
    if (operation.current?.kind !== "submit") {
      operation.current = { kind: "submit", payload: { ...base(), operation: "submit", generation: current.generation, version: current.version, key: newUuid(), scoringRevision: current.scoringRevision } };
      persist({}, current);
    }
    const payload = operation.current.payload;
    const result = await inOrder(() => submitAssignment(payload));
    if (!alive.current) return null;
    if (result.ok) {
      operation.current = null;
      forget();
      router.refresh();
      return null;
    }
    // A lost response keeps the same identity for the next attempt; other answers end this one.
    if (result.code !== "unavailable" && result.code !== "throttled") { operation.current = null; persist({}, current); }
    if (result.code === "draft_conflict") await reload();
    if (!alive.current) return null;
    if (result.code === "editor_stale" || result.code === "submitted" || BLOCKING.has(result.code)) fail(result);
    if (result.code === "submitted") router.refresh();
    return result.message;
  }, [base, fail, forget, inOrder, persist, reload, router]);

  // Before the question map exists, the header sits on the page as usual.
  // Without a question card (claiming elsewhere or blocked), the instructions stay on the page.
  const header = (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">{heading}{badge}</div>
      {instructions && <p className="max-w-prose whitespace-pre-wrap text-sm leading-6 break-words">{instructions}</p>}
      {intro}
    </>
  );
  if (phase === "claiming") return <StudentAssignmentSkeleton />;
  if (phase === "busy" || phase === "stale") {
    return (
      <>{header}<Alert>
        <IconAlertCircle aria-hidden="true" />
        <AlertTitle>{phase === "busy" ? "This assignment is open on another device or tab" : "Editing moved to another device or tab"}</AlertTitle>
        <AlertDescription className="flex flex-col items-start gap-3">
          {phase === "stale" && Object.keys(pending).length > 0 && <span>Answers not yet saved here are kept on this device. If you continue here, you can choose which to keep.</span>}
          <Button onClick={() => retryClaim(true)}>Continue on this device</Button>
        </AlertDescription>
      </Alert></>
    );
  }
  if (phase === "blocked" || phase === "failed" || !doc) {
    return (
      <>{header}<Alert variant={phase === "failed" ? "destructive" : "default"}>
        <IconAlertCircle aria-hidden="true" />
        <AlertTitle>{problem ?? blockedMessage("unavailable")}</AlertTitle>
        {phase === "failed" && <AlertDescription><Button variant="outline" onClick={() => retryClaim(false)}>Try again</Button></AlertDescription>}
      </Alert></>
    );
  }

  const answers = { ...doc.answers, ...pending };
  const steps = assignmentSteps(doc.parts);
  // An excluded question can shrink the list after a reload.
  const index = Math.min(stepIndex, steps.length - 1);
  const { part, question } = steps[index];
  const go = (next: number) => { setForward(next >= index); setStepIndex(next); };
  // Pending choices stay listed until acknowledged, including those of an uncertain save.
  const unsaved = Object.keys(pending).length > 0;
  return (
    <ImageSourceProvider source={images}>
      <HeaderActions>
        <StudentAssignmentSubmit doc={doc} answers={answers} dueAt={dueAt} conflicts={Object.keys(conflicts).length}
          busy={unsaved || saveState === "saving" || uploading > 0} onSubmit={submit} />
      </HeaderActions>
      <div className="grid items-start gap-6 md:grid-cols-[16rem_minmax(0,1fr)]">
        <aside className={ASIDE}>
          <StudentAssignmentQuestions steps={steps} current={index} doc={doc} answers={answers} conflicts={conflicts} onSelect={go} header={heading}
            className="max-md:rounded-b-xl max-md:border-b"
            status={<SaveStatus key={String(unsaved)} unsaved={unsaved} state={saveState} online={online} kept={kept} />} />
        </aside>
        <div className="flex min-w-0 flex-col gap-6">
          {intro}
          {Object.keys(conflicts).length > 0 && (
            <Alert>
              <IconAlertCircle aria-hidden="true" />
              <AlertTitle>Some answers on this device differ from your saved work</AlertTitle>
              <AlertDescription>Choose which answer to keep for each marked question.</AlertDescription>
            </Alert>
          )}
          {notice && (
            <Alert>
              <IconAlertCircle aria-hidden="true" />
              <AlertTitle>{notice}</AlertTitle>
              <AlertDescription><Button variant="outline" size="sm" onClick={() => setNotice(null)}>Dismiss</Button></AlertDescription>
            </Alert>
          )}
          {/* Keyed per step so each move replays the slide from the side being navigated toward. */}
          <Card key={question?.id ?? part.id} className={cn(cardVariant("border"), "px-5 duration-200 ease-out animate-in fade-in-0 motion-reduce:animate-none", forward ? "slide-in-from-end-4" : "slide-in-from-start-4")}>
            {part.kind === "file_upload" ? (
              <StudentAssignmentWrittenWork part={part} doc={doc} editor={base} answers={answers} conflicts={conflicts} inOrder={inOrder} alive={alive}
                busy={unsaved || saveState === "saving" || uploading > 0} badge={badge} instructions={instructions} onDocument={applyDoc}
                onUploading={(delta) => setUploading((count) => count + delta)} onFailure={fail} onChoose={choose} onResolve={resolve} onMode={changeMode} />
            ) : (
              <StudentAssignmentPart part={{ ...part, questions: question ? [question] : [] }} answers={answers} conflicts={conflicts} onChoose={choose} onResolve={resolve} badge={badge} instructions={instructions} />
            )}
          </Card>
          <div className="flex items-center justify-between gap-2">
            <Button type="button" variant="outline" disabled={index === 0} onClick={() => go(index - 1)}><IconChevronLeft aria-hidden="true" />Previous</Button>
            <Button type="button" variant="outline" disabled={index >= steps.length - 1} onClick={() => go(index + 1)}>Next<IconChevronRight aria-hidden="true" /></Button>
          </div>
        </div>
      </div>
    </ImageSourceProvider>
  );
}

/** The editor's layout while its claim is opening: question map beside the current question. */
export function StudentAssignmentSkeleton() {
  return (
    <div role="status" aria-busy="true" className="grid items-start gap-6 md:grid-cols-[16rem_minmax(0,1fr)]">
      <span className="sr-only">Opening your work</span>
      <aside className={ASIDE}>
        <Card className={cn(cardVariant("border"), "h-full gap-0 py-0 max-md:rounded-b-xl md:rounded-b-none md:border-b-0")}>
          <div className="flex flex-col gap-2 border-b p-4"><Skeleton className="h-5 w-3/4" /><Skeleton className="h-4 w-1/2" /></div>
          <div className="flex flex-col gap-4 p-4">
            <Skeleton className="h-4 w-24" />
            <div className="grid grid-cols-[repeat(auto-fill,minmax(2.25rem,1fr))] gap-1.5">
              {Array.from({ length: 10 }, (_, i) => <Skeleton key={i} className="aspect-square rounded-md" />)}
            </div>
          </div>
        </Card>
      </aside>
      <div className="flex min-w-0 flex-col gap-6">
        <Card className={cn(cardVariant("border"), "gap-4 px-5")}>
          <Skeleton className="h-5 w-2/3" />
          {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-11 rounded-lg" />)}
        </Card>
        <div className="flex items-center justify-between gap-2"><Skeleton className="h-9 w-28" /><Skeleton className="h-9 w-24" /></div>
      </div>
    </div>
  );
}

/** Keyed on `unsaved` by the caller so the buffer restarts with each new change. */
function SaveStatus({ unsaved, state, online, kept }: { unsaved: boolean; state: SaveState; online: boolean; kept: boolean }) {
  // Quick saves keep showing "saved"; a subtle spinner appears only once saving takes a moment.
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    if (!unsaved) return;
    const timer = setTimeout(() => setWaited(true), 1200);
    return () => clearTimeout(timer);
  }, [unsaved]);
  // Only a lost connection (offline, or the server unreachable and retrying) mentions this device.
  const offline = !online || state === "retrying";
  const status = !unsaved || (!waited && !offline && state !== "failed") ? { icon: IconCircleCheck, text: "All answers saved", warn: false, spin: false }
    : state === "failed" ? { icon: IconCloudOff, text: "Not saved", warn: true, spin: false }
    : offline ? (kept ? { icon: IconDeviceFloppy, text: "Offline · Kept on this device", warn: true, spin: false } : { icon: IconCloudOff, text: "Offline · Not saved", warn: true, spin: false })
    : { icon: IconLoader2, text: "Saving…", warn: false, spin: true };
  return (
    <span role="status" aria-live="polite" className={cn("inline-flex items-center gap-1.5 text-xs", status.warn ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground")}>
      <status.icon className={cn("size-4", status.spin && "animate-spin")} aria-hidden="true" />{status.text}
    </span>
  );
}
