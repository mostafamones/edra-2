import { useCallback, useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { IconAlertCircle, IconChevronLeft, IconChevronRight, IconFlag, IconFlagFilled, IconLoader2, IconSend } from "@/components/shared/icons";

import { cardVariant } from "@/components/shared/card-variant";
import { ImageSourceProvider } from "@/components/shared/assessment/images/context";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Toggle } from "@/components/ui/toggle";
import { cn } from "@/lib/utils";
import { newUuid } from "@/lib/uuid";

import type { ExamAnsweringLifecycle, ExamAnsweringProps } from "../integration";
import { answeringApi } from "../answering/api";
import { onExamAccountChange } from "../answering/cleanup";
import { AnsweringController } from "../answering/controller";
import { current, isAnswered } from "../answering/drafts";
import { studentImageSource } from "../answering/images";
import { indexedDbJournal } from "../answering/journal";
import { clearRecoveryToken, storeRecoveryToken } from "../answering/ownership";
import { ExamUploads } from "./uploads";
import { useExamFiles } from "./use-exam-files";
import { StudentExamQuestionView } from "./question";
import { StudentExamMap } from "./map";
import { StudentExamSubmitDialog } from "./submission";

/** EDRA-233 surface. Entry holds the browser lock; EDRA-234 supplies departure detection. */
/** `sidebarAction` renders above the map's Submit, such as the development warnings toggle. */
type Props = ExamAnsweringProps & { sidebarAction?: React.ReactNode };

export function StudentExamAnswering(props: Props) {
  return <AnsweringSession key={`${props.academyId}:${props.examId}:${props.attempt.id}`} {...props} />;
}

function AnsweringSession({ academyId, examId, attempt, editor, onFinished, onLifecycle, sidebarAction }: Props) {
  const [controller] = useState(() => new AnsweringController({
    api: answeringApi(academyId, examId), journal: indexedDbJournal, examId, token: editor.token,
    generation: editor.generation, heartbeatSeconds: editor.heartbeatSeconds,
    onToken: (token) => storeRecoveryToken(examId, token), uuid: newUuid, now: () => performance.now(),
    setTimer: (run, ms) => setTimeout(run, ms), clearTimer: (handle) => clearTimeout(handle), online: () => navigator.onLine,
  }));
  // This isolated in-memory cache disappears with the attempt; it never shares or persists signed URLs.
  const [queryClient] = useState(() => new QueryClient());
  const [source] = useState(() => studentImageSource(newUuid(), academyId, examId, () => controller.currentToken(), () => controller.canReadImages()));
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const lifetime = useRef({ epoch: 0 });
  const handedBack = useRef(false);
  const remaining = useCallback(() => controller.remaining(), [controller]);
  const [confirming, setConfirming] = useState(false);
  const [forward, setForward] = useState(true);
  const [flags, setFlags] = useState(() => readFlags(attempt.id));
  const finished = useEffectEvent(onFinished);
  // A question picked from the map takes focus, so keyboard and screen-reader users land on it.
  const focusQuestion = useRef(false);
  useEffect(() => {
    if (!focusQuestion.current || !state.currentId) return;
    focusQuestion.current = false;
    document.getElementById(`question-${state.currentId}`)?.focus();
  }, [state.currentId]);
  const lifecycle = useEffectEvent((value: ExamAnsweringLifecycle | null) => onLifecycle?.(value));

  useEffect(() => {
    // Deferring lets StrictMode's probe cleanup cancel the first start without releasing the real claim.
    const guard = lifetime.current;
    const epoch = ++guard.epoch;
    let cancelled = false;
    const start = setTimeout(() => { if (!cancelled) void controller.start(); }, 0);
    const resync = () => controller.resync();
    const visible = () => { if (document.visibilityState === "visible") resync(); };
    const stop = onExamAccountChange(() => controller.signedOut());
    window.addEventListener("online", resync);
    window.addEventListener("offline", resync);
    window.addEventListener("pageshow", resync);
    document.addEventListener("visibilitychange", visible);
    return () => {
      cancelled = true;
      clearTimeout(start);
      stop();
      window.removeEventListener("online", resync);
      window.removeEventListener("offline", resync);
      window.removeEventListener("pageshow", resync);
      document.removeEventListener("visibilitychange", visible);
      // A subsequent StrictMode setup cancels disposal. Actual unload keeps the claim for safe refresh recovery.
      queueMicrotask(() => { if (guard.epoch === epoch) { controller.dispose(); queryClient.clear(); } });
    };
  }, [controller, queryClient]);

  const attemptId = attempt.id;
  const lifecycleReady = state.phase !== "finished";
  useEffect(() => {
    if (!attemptId || !lifecycleReady) return;
    // The account is verified by the answering read, never taken from browser storage.
    lifecycle({
      attemptId,
      currentQuestionId: () => controller.getSnapshot().currentId,
      departureContext: () => controller.departureContext(),
      currentToken: () => controller.currentToken(),
      recordDeparture: (eventId, context) => controller.recordDeparture(eventId, context),
      setEditBlock: (reason) => controller.setEditBlock(reason),
      getState: () => {
        const snapshot = controller.getSnapshot();
        return { finished: snapshot.phase === "finished", departureCount: snapshot.attempt?.departureCount ?? 0,
          pendingDeparture: snapshot.pendingDeparture, editBlock: snapshot.editBlock ?? snapshot.block?.message ?? null };
      },
      subscribe: controller.subscribe,
    });
    return () => lifecycle(null);
  }, [controller, attemptId, lifecycleReady]);

  useEffect(() => {
    if (state.phase !== "finished" || handedBack.current) return;
    handedBack.current = true;
    clearRecoveryToken(examId);
    try { sessionStorage.removeItem(flagKey(attemptId)); } catch { /* Nothing to clear. */ }
    finished();
  }, [state.phase, examId, attemptId]);

  const eligible = state.questions.filter((question) => !state.excluded.has(question.id));
  const question = eligible.find((item) => item.id === state.currentId);
  const index = eligible.findIndex((item) => item.id === state.currentId);
  const conflicts = new Set(Object.keys(state.drafts.conflicts));
  const uploads = useExamFiles(controller, academyId, examId, state.phase === "ready" && eligible.some((item) => item.kind === "written_work"));
  const answered = new Set(eligible.filter((item) => isAnswered(current(state.drafts, item.id)) ||
    (item.kind === "written_work" && uploads.attached.has(item.partId))).map((item) => item.id));
  const unanswered = eligible.length - answered.size;
  const pendingPart = uploads.unfinished && state.partInstructions[uploads.unfinished.partId]?.title;
  const uploadWarning = uploads.loading ? "Checking attachments…" : uploads.loadError ? "Refresh files before submitting." : uploads.busy ? "Wait for the file changes to finish." :
    uploads.unfinished ? `Finish or remove the incomplete upload in ${pendingPart || "Written Work"} before submitting.` : undefined;

  const flaggedCount = eligible.filter((item) => flags.has(item.id)).length;
  const toggleFlag = (id: string) => setFlags((previous) => {
    const next = new Set(previous);
    if (!next.delete(id)) next.add(id);
    writeFlags(attemptId, next);
    return next;
  });

  const last = index >= 0 && index === eligible.length - 1;
  const submitIcon = state.phase === "submitting" ? <IconLoader2 className="animate-spin" /> : <IconSend />;

  if (state.phase === "finished") return <Centered><p role="status">Returning to exam overview…</p></Centered>;
  if (state.phase === "loading") return <Centered><div role="status" aria-label="Loading exam" className="w-full max-w-xl space-y-4"><Skeleton className="h-8 w-48" /><Skeleton className="h-64 w-full" /></div></Centered>;
  if (state.phase === "blocked") return <Centered><Alert role="alert" className="max-w-xl"><IconAlertCircle /><AlertTitle>{state.block?.message}</AlertTitle></Alert></Centered>;

  return (
    <QueryClientProvider client={queryClient}>
      <ImageSourceProvider source={source}>
        {/* The map sits beside the question as in the assignment editor; on narrow screens it stacks above and the page scrolls. */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-6 overflow-y-auto p-4 md:grid md:grid-cols-[16rem_minmax(0,1fr)] md:grid-rows-[minmax(0,1fr)] md:overflow-hidden md:p-6">
          <aside className="md:min-h-0">
            <StudentExamMap state={state} questions={eligible} unanswered={unanswered} flagged={flags} conflicts={conflicts}
              answered={(id) => answered.has(id)} remaining={remaining} disabled={!controller.editable} submitting={state.phase === "submitting"}
              onSelect={(id) => { setForward(eligible.findIndex((item) => item.id === id) >= index); focusQuestion.current = true; controller.goTo(id); }} onSubmit={() => setConfirming(true)} action={sidebarAction} />
          </aside>
          <div className="md:-my-6 md:min-h-0 md:overflow-y-auto md:py-6">
            <div className="flex w-full flex-col gap-6">
              {(state.notice || state.editBlock || state.journal === "unavailable") && <Alert role="status"><IconAlertCircle /><AlertTitle>
                {state.editBlock ?? state.notice ?? "Pending answers can’t be kept on this device. Keep this page open until they are saved."}
              </AlertTitle></Alert>}
              <div inert={state.editBlock !== null}>
                {/* Keyed per question so each move replays the slide from the side being navigated toward. */}
                <Card key={question?.id ?? "none"} className={cn(cardVariant("border"), "px-5 duration-200 ease-out animate-in fade-in-0 motion-reduce:animate-none", forward ? "slide-in-from-end-4" : "slide-in-from-start-4")}>
                  {question ? <StudentExamQuestionView key={`${question.id}:${state.editBlock !== null}`} question={question} part={state.partInstructions[question.partId]}
                    value={current(state.drafts, question.id)} conflict={state.drafts.conflicts[question.id]} editable={controller.editable}
                    uploads={question.kind === "written_work" ? (write) => <ExamUploads {...uploads.forPart(question.partId)}>{write}</ExamUploads> : undefined}
                    flag={(
                      <Toggle variant="outline" size="sm" pressed={flags.has(question.id)} onPressedChange={() => toggleFlag(question.id)}
                        aria-label={`Flag question ${question.number}`} className="shrink-0 aria-pressed:text-amber-600 dark:aria-pressed:text-amber-400">
                        {flags.has(question.id) ? <IconFlagFilled /> : <IconFlag />}{flags.has(question.id) ? "Flagged" : "Flag"}
                      </Toggle>
                    )}
                    onChange={(value) => controller.setAnswer(question.id, value)} onResolve={(choice) => controller.resolveConflict(question.id, choice)} />
                    : <p role="status">Choose a question or submit your exam.</p>}
                </Card>
              </div>
              <div className="flex items-center justify-between gap-2">
                <Button variant="outline" disabled={!controller.editable || (index <= 0 && state.currentId !== null) || eligible.length === 0}
                  onClick={() => { setForward(false); if (state.currentId === null) controller.goTo(eligible[eligible.length - 1].id); else controller.step(-1); }}><IconChevronLeft />Previous</Button>
                {last
                  ? <Button disabled={!controller.editable} onClick={() => setConfirming(true)}>{submitIcon}Submit exam</Button>
                  : <Button variant="outline" disabled={!controller.editable || index < 0} onClick={() => { setForward(true); controller.step(1); }}>Next<IconChevronRight /></Button>}
              </div>
            </div>
          </div>
        </div>
        <StudentExamSubmitDialog open={confirming && controller.editable} onOpenChange={setConfirming} unanswered={unanswered} flagged={flaggedCount} conflicts={conflicts.size} uploadWarning={uploadWarning} refreshFiles={uploads.loadError ? uploads.reload : undefined}
          onSubmit={() => { setConfirming(false); controller.confirmSubmit(); }} />
      </ImageSourceProvider>
    </QueryClientProvider>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-1 items-center justify-center p-6">{children}</div>;
}

/** Personal flags live only in this tab for this attempt; they never reach the server. */
const flagKey = (attemptId: string) => `edra:exam-flags:${attemptId}`;

function readFlags(attemptId: string): Set<string> {
  try { return new Set(JSON.parse(sessionStorage.getItem(flagKey(attemptId)) ?? "[]") as string[]); } catch { return new Set(); }
}

function writeFlags(attemptId: string, flags: ReadonlySet<string>) {
  try { sessionStorage.setItem(flagKey(attemptId), JSON.stringify([...flags])); } catch { /* Flags are a convenience; storage may be unavailable. */ }
}
