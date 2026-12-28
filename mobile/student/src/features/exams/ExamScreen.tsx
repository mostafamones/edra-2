import { useCallback, useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Alert, AppState, Platform, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import type { ExamReview, FinalizationReason } from "../../api/exams.ts";
import { ApiExamUploadsService, type ExamUploadsService } from "../../api/examUploads.ts";
import type { WorkService } from "../../api/work.ts";
import type { AccountScope } from "../../core/scope.ts";
import { Button, LoadingState, Text } from "../../design/index.ts";
import { useHour12, useServices } from "../../services.tsx";
import { Prompt } from "../work/QuestionImage.tsx";
import { availability, dateLabel, type WorkOrigin } from "../work/work.ts";
import { ExamQuestions } from "./ExamQuestions.tsx";
import { entryAction, reviewEntry, type ExamFlow, type FlowDeps } from "./flow.ts";
import { entrySchedule, examClosed, formatRemaining, moment, overviewView, receiptView, reviewLock, scoreView } from "./overview.ts";
import { AwaitingResult, BackHeader, ExamHero, FactRow, Footer, FooterButton, ResultRing, ReviewButton } from "./ExamSummary.tsx";
import type { ExamSession } from "./session.ts";
import { fileReadiness } from "./submission.ts";
import { ExamUploads } from "./uploads/model.ts";
import { useExamUploads } from "./uploads/useExamUploads.ts";
import { ExamUploadsPanel } from "./uploads/ExamUploadsPanel.tsx";
import { examPresentations } from "./uploads/exemption.ts";

type Props = {
  scope: AccountScope;
  service: WorkService & {
    previewExams?: {
      uploads: ExamUploadsService;
      createFlow(call: FlowDeps["call"], extra?: Pick<FlowDeps, "attachments">): ExamFlow;
      simulateDeparture(examId: string): boolean;
    };
  };
  target: { academyId: string; examId: string };
  name: string;
  origin: WorkOrigin;
  close: () => void;
  back: { current: () => void };
};
type ExamBinding = { flow: ExamFlow; uploads: ExamUploads | null };
type Page = Pick<Props, "back" | "close" | "name" | "origin"> & ExamBinding & { warnings: boolean };
type Released = Extract<ExamReview, { status: "available" }>;
const reasons: Record<FinalizationReason, string> = {
  timer: "Time expired",
  window_closed: "Exam closed",
  kicked: "Attempt ended after three departures",
  physical: "Paper submission received",
  submitted: "Submitted",
};

export function ExamScreen({ scope, service, target: { academyId, examId }, ...page }: Props) {
  const { exams, api, configuration } = useServices();
  const preview = service.previewExams;
  const uploader = useMemo(() => {
    if (preview) return preview.uploads;
    return api && configuration.status === "configured"
      ? new ApiExamUploadsService(
          api,
          (url, file, signal) => service.upload(url, file, signal),
          new URL(configuration.configuration.supabaseUrl).origin,
        )
      : null;
  }, [api, configuration, preview, service]);
  const [binding, setBinding] = useState<ExamBinding>();
  useEffect(() => {
    const source = preview ?? exams;
    if (!source) return;
    const call = { scope, academyId, examId };
    const controller = new AbortController();
    const uploads: ExamUploads | null =
      uploader &&
      new ExamUploads({
        service: uploader,
        call: { ...call, signal: controller.signal },
        fence: () => flow.getSnapshot().session?.credential() ?? null,
        onFence: (reason) => (reason === "forbidden" ? flow.revoke() : flow.getSnapshot().session?.resync()),
      });
    const flow: ExamFlow = source.createFlow(call, { attachments: uploads ?? undefined });
    const monotonicToEpoch = Date.now() - performance.now();
    const unregister = !preview && exams?.addPresentationSource({ covers: (time) => examPresentations.covers(time + monotonicToEpoch) });
    setBinding({ flow, uploads });
    void flow.load();
    return () => {
      controller.abort();
      uploads?.dispose();
      flow.dispose();
      if (unregister) unregister();
      examPresentations.clear();
    };
  }, [scope, academyId, examId, exams, preview, uploader]);
  if (!binding)
    return preview || exams ? (
      <LoadingState />
    ) : (
      <View style={styles.body}>
        <BackHeader label={page.origin} onPress={page.close} />
        <Text>Exam unavailable</Text>
      </View>
    );
  return <ExamPage {...page} {...binding} warnings={!!preview?.simulateDeparture(examId)} />;
}

function ExamPage(page: Page) {
  const { flow, name, close, back, origin } = page;
  const hour12 = useHour12();
  const state = useSyncExternalStore(flow.subscribe, flow.getSnapshot);
  const { stage, overview, refreshing, session, receipt, failure } = state;
  const review = reviewEntry(state);
  const visibleReview = review.status === "open" ? review.review : null;
  const received = stage === "failed" ? null : receiptView(overview, receipt, hour12);
  const now = received?.now ?? overview?.serverNow;
  const transition = received ? (received.closure === "Closed" ? null : overview?.actualClosesAt)
    : overview?.action === "start" ? overview.closesAt
    : overview?.action === "not_yet_open" ? overview.opensAt
    : overview?.action === "resume" ? overview.attempt?.cutoffAt
    : null;
  const [unconfirmed, setUnconfirmed] = useState<number[]>([]);
  // Whether this attempt had Written Work, captured while its session was live; held only for this screen.
  const [written, setWritten] = useState(false);
  const markWritten = useCallback(() => setWritten(true), []);
  useEffect(() => {
    if (stage === "finished" || (stage === "failed" && session)) page.uploads?.dispose();
  }, [stage, session, page.uploads]);
  useEffect(() => {
    if (!now || (stage !== "overview" && stage !== "finished")) return;
    const delay = transition ? Date.parse(transition) - Date.parse(now) : 0;
    const timer = delay > 0 && delay < 2147483000 ? setTimeout(() => void flow.load(), delay + 250) : undefined;
    return () => clearTimeout(timer);
  }, [stage, flow, overview, now, transition]);
  useEffect(() => {
    if (stage !== "overview" && stage !== "finished") return;
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active") void flow.load();
      else {
        const gate = flow.getSnapshot().review;
        if (gate.status === "loading" || (gate.status === "loaded" && gate.review.status === "available")) flow.clearReview();
      }
    });
    return () => listener.remove();
  }, [stage, flow]);
  useLayoutEffect(() => {
    if (!visibleReview && stage !== "answering") back.current = close;
  }, [stage, visibleReview, back, close]);
  if (stage === "answering" && session) return <Attempt {...page} session={session} onExpired={setUnconfirmed} onWritten={markWritten} />;
  if (visibleReview) return <Review flow={flow} review={visibleReview} back={back} done={flow.clearReview} />;
  const summary = overview && overviewView(overview);
  const submission = received?.submission;
  const result = received && overview?.result;
  const pending =
    submission?.source === "physical"
      ? "Paper answers pending review"
      : written || session?.getSnapshot().parts.some((part) => part.kind === "written_work")
        ? "Written answers pending review"
        : "Result not yet published";
  const closed = overview && examClosed(overview);
  const lock = overview && reviewLock({ ...overview, serverNow: received?.now ?? overview.serverNow, phase: received?.closure === "Closed" ? "closed" : overview.phase }, hour12);
  const score = result && scoreView(result);
  const schedule = overview && entrySchedule(overview, hour12);
  const primary = entryAction(state);
  const settled = stage !== "busy" && stage !== "loading" && stage !== "entering";
  const recheck = () => void flow.load();
  return (
    <View style={styles.page}>
      <BackHeader label={origin} onPress={close} />
      <ScrollView
        style={styles.grow}
        contentContainerStyle={styles.scroll}
        refreshControl={settled ? <RefreshControl refreshing={refreshing} onRefresh={recheck} /> : undefined}
      >
        {overview && (
          <ExamHero
            academy={name}
            title={overview.title}
            status={submission ? "Submitted" : closed && overview.action === "no_new_starts" ? "Closed" : availability[overview.action]}
            live={!!submission || !!summary?.primary}
            tone={!submission && closed && overview.action === "no_new_starts" ? "danger" : "default"}
          />
        )}
        {!!failure && (
          <Text accessibilityRole="alert" style={styles.notice}>
            {failure.message}
          </Text>
        )}
        {stage === "loading" || stage === "entering" ? (
          <LoadingState />
        ) : stage === "busy" ? (
          <Text variant="section" style={styles.notice}>
            Exam open elsewhere
          </Text>
        ) : received ? (
          <>
            {score && result ? (
              <ResultRing
                {...score}
                corrected={result.corrected ? `Corrected${result.correctedAt ? ` ${moment(result.correctedAt, received.now, hour12)}` : ""}` : undefined}
                onRefresh={recheck}
              />
            ) : (
              <AwaitingResult title="Awaiting result" detail={pending} onRefresh={recheck} />
            )}
            {!!unconfirmed.length && (
              <Text accessibilityRole="alert" style={styles.notice}>
                Changes not confirmed before expiry: {unconfirmed.map((number) => `Q${number}`).join(", ")}
              </Text>
            )}
            <FactRow
              icon="checkmark-circle-02"
              label={received.submission.reason === "submitted" ? "Submitted by you" : reasons[received.submission.reason]}
              value={moment(received.submission.submittedAt, received.now, hour12)}
            />
            {received.closure && <FactRow top icon="calendar-clock" label="Exam" value={received.closure} />}
            {review.status !== "locked" ? (
              <ReviewButton loading={review.status === "checking"} onPress={() => void flow.review()} />
            ) : (
              <FactRow top icon="square-lock-01" label="Exam review locked" detail={review.detail ?? lock ?? undefined} />
            )}
            {review.status === "ready" && !!review.warning && (
              <Text accessibilityRole="alert" style={styles.notice}>
                {review.warning}
              </Text>
            )}
          </>
        ) : stage === "finished" ? (
          <Text accessibilityRole="alert" style={styles.notice}>
            Submission unconfirmed
          </Text>
        ) : overview && summary && schedule && stage === "overview" ? (
          <>
            {overview.timeLimitMinutes != null && (
              <FactRow icon="timer-02" label="Time limit" value={`${overview.timeLimitMinutes} ${overview.timeLimitMinutes === 1 ? "minute" : "minutes"}`} />
            )}
            {schedule.timing && (
              <FactRow
                top={overview.timeLimitMinutes != null}
                icon="calendar-clock"
                label={schedule.timing.label}
                value={schedule.timing.value}
                trailing={
                  schedule.timing.range ? (
                    <View style={styles.windowRange}>
                      <View style={styles.windowLine}>
                        <Text variant="caption" tone="muted">
                          from
                        </Text>
                        <Text variant="bodyStrong" numberOfLines={1}>
                          {schedule.timing.range.from}
                        </Text>
                      </View>
                      <View style={styles.windowLine}>
                        <Text variant="caption" tone="muted">
                          to
                        </Text>
                        <Text variant="bodyStrong" numberOfLines={1}>
                          {schedule.timing.range.to}
                        </Text>
                      </View>
                    </View>
                  ) : undefined
                }
              />
            )}
            <FactRow top={overview.timeLimitMinutes != null || !!schedule.timing} icon="file-edit" label="Attempts" value="1" />
            {!!summary.cutoffAt && !!overview.attempt?.departureCount && (
              <FactRow
                top
                icon="alert-circle"
                label="Departures"
                value={`${overview.attempt.departureCount} of 3`}
                detail={overview.attempt.departureCount === 2 ? "Leaving again ends your exam" : undefined}
              />
            )}
            {(!!overview.instructions || !!schedule.policy.length) && (
              <View style={styles.copy}>
                <Text variant="section" style={styles.copyHeading}>
                  Instructions
                </Text>
                {!!overview.instructions && <Text style={styles.paragraph}>{overview.instructions}</Text>}
                {schedule.policy.map((line) => (
                  <Text key={line} style={styles.paragraph}>{line}</Text>
                ))}
              </View>
            )}
          </>
        ) : null}
      </ScrollView>
      {settled && (
        <Footer>
          {primary ? (
            <FooterButton
              label={failure?.outcomeUnknown ? "Retry exam entry" : primary === "start" ? "Start exam" : "Resume exam"}
              trailingIcon="chevron-right"
              disabled={refreshing}
              onPress={() => void flow.start()}
            />
          ) : received ? (
            <FooterButton label={`Back to ${origin}`} variant="secondary" onPress={close} />
          ) : (
            <FooterButton label="Check status" variant="outline" disabled={refreshing} onPress={recheck} />
          )}
        </Footer>
      )}
      {stage === "busy" && (
        <Footer>
          <FooterButton label="Check status" onPress={() => void flow.recheck()} />
        </Footer>
      )}
    </View>
  );
}

function Review({ flow, review, back, done }: Pick<Page, "flow" | "back"> & { review: Released; done: () => void }) {
  const [current, go] = useState<string | null>(null);
  const questions = useMemo(() => new Map(review.parts.flatMap((part) => part.questions.map((item) => [item.id, item] as const))), [review]);
  const images = useMemo(
    () => ({
      loadImage: async (id: string) => {
        const result = await flow.reviewImages([id]);
        if (result?.kind !== "urls") throw Error("Review unavailable");
        return result;
      },
    }),
    [flow],
  );
  return (
    <ExamQuestions
      parts={review.parts}
      current={current}
      go={go}
      back={back}
      done={done}
      images={images}
      files={() => null}
      hasFiles={() => false}
      value={(id) => {
        const answer = questions.get(id)!.answer;
        return answer.state === "choice" ? answer.choiceId : answer.state === "text" ? answer.text : null;
      }}
      solution={(id) => {
        const item = questions.get(id)!;
        return { correctChoiceId: item.correctChoiceId, modelAnswer: item.modelAnswer, paper: item.answer.state === "paper_work" };
      }}
      header={
        <View style={styles.header}>
          <Button
            label="Back to result"
            variant="ghost"
            leadingIcon={Platform.OS === "android" ? "arrow-left-02" : "chevron-left"}
            onPress={done}
          />
        </View>
      }
      notes={!!review.notes && <Prompt text={review.notes} draft={images} />}
    />
  );
}

function Timer({ session }: { session: ExamSession }) {
  const [remaining, setRemaining] = useState(() => session.remaining());
  useEffect(() => {
    const interval = setInterval(() => setRemaining(session.remaining()), 500);
    return () => clearInterval(interval);
  }, [session]);
  if (remaining == null) return null;
  return (
    <Text variant="section" tone={remaining < 60000 ? "destructive" : "default"} accessibilityLabel={`${formatRemaining(remaining)} remaining`}>
      {formatRemaining(remaining)}
    </Text>
  );
}

function Attempt({
  session,
  back,
  close,
  warnings,
  onExpired,
  onWritten,
  uploads,
}: Page & { session: ExamSession; onExpired: (numbers: number[]) => void; onWritten: () => void }) {
  const hour12 = useHour12();
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const { phase, departure, currentId, drafts } = state;
  const credential = session.credential();
  const written = state.parts.some((part) => part.kind === "written_work");
  useEffect(() => {
    if (written) onWritten();
  }, [written, onWritten]);
  const files = useExamUploads(written ? uploads : null, credential ? `${credential.generation}:${credential.token}` : null);
  useEffect(() => {
    if (!files) return;
    const listener = AppState.addEventListener("change", (status) => {
      if (status === "active" && session.editable) void files.refresh();
    });
    return () => listener.remove();
  }, [files, session]);
  useEffect(() => {
    if (phase === "expired") onExpired(state.questions.filter((item) => drafts.drafts[item.id]).map((item) => item.number));
  }, [phase, drafts, state.questions, onExpired]);
  const images = useMemo(
    () => ({
      loadImage: async (id: string) => {
        const response = await session.images([id]);
        if (response?.kind !== "urls") throw Error("Image unavailable");
        return response;
      },
    }),
    [session],
  );
  const parts = useMemo(
    () =>
      state.parts.map((part) => ({
        ...part,
        questions: part.questions.map((item) => ({ ...item, excluded: item.excluded || state.excluded.has(item.id) })),
      })),
    [state.parts, state.excluded],
  );
  function leave() {
    Alert.alert(
      "Leave exam?",
      departure.count === 2
        ? "Leaving will submit your saved answers and end the exam."
        : "This counts as a departure. The timer will keep running.",
      [
        { text: "Stay", style: "cancel" },
        {
          text: "Leave",
          onPress: async () => {
            if (!session.departureArmed) return;
            const outcome = await session.recordDeparture(session.departureQuestion);
            if (outcome?.kind === "warned" || outcome?.kind === "duplicate") close();
          },
        },
      ],
    );
  }
  useEffect(() => {
    if (phase !== "ready" || departure.paused || departure.pending) back.current = phase === "ready" ? () => {} : close;
  });
  const header = (
    <View style={[styles.row, styles.header]}>
      <Text numberOfLines={2} style={styles.grow} variant="bodyStrong">
        {state.title}
      </Text>
      <Timer session={session} />
      <Button size="sm" variant="ghost" label="Leave" onPress={leave} />
    </View>
  );
  if (phase === "loading")
    return (
      <View style={styles.body}>
        <LoadingState />
        {state.network === "offline" && <Text accessibilityRole="alert">Connection lost. Trying again…</Text>}
        <Button label="Close" variant="ghost" onPress={close} />
      </View>
    );
  if (phase === "blocked")
    return (
      <View style={styles.body}>
        <Text accessibilityRole="alert">{state.block?.message}</Text>
        {state.block?.reason === "busy" && <Button label="Check status" onPress={() => session.resync()} />}
        <Button label="Close" variant="ghost" onPress={close} />
      </View>
    );
  if (phase === "expired")
    return (
      <ScrollView contentContainerStyle={styles.body}>
        <Text variant="title">Time expired</Text>
        <Text accessibilityLiveRegion="polite">{state.submitStage === "saving" ? "Saving answers…" : "Submission unconfirmed"}</Text>
        {!!state.notice && <Text>{state.notice}</Text>}
        {!!session.pendingCount() && <Text>{session.pendingCount()} changes not confirmed</Text>}
        <Button label="Check status" onPress={() => void session.resync()} />
        <Button label="Close" variant="ghost" onPress={close} />
      </ScrollView>
    );
  if (phase !== "ready")
    return (
      <View style={styles.body}>
        <LoadingState />
      </View>
    );
  if (departure.paused || departure.pending)
    return (
      <ScrollView contentContainerStyle={styles.body}>
        <Timer session={session} />
        <Text variant="title" accessibilityRole="alert">
          {departure.pending ? "Checking exam status" : `Warning ${departure.count} of 2`}
        </Text>
        <Text>
          {departure.message ||
            (departure.pending
              ? "Your timer is still running."
              : departure.count === 2
                ? "Leaving again will end your exam."
                : "Two more departures will end your exam. Your timer is still running.")}
        </Text>
        {departure.pending ? (
          <Button label="Check status" onPress={() => void session.resync()} />
        ) : (
          <Button label="Return to exam" onPress={() => session.continueAfterDeparture()} />
        )}
      </ScrollView>
    );
  const question = state.questions.find((item) => item.id === currentId);
  const conflict = currentId && drafts.conflicts[currentId];
  const issue = (id: string) => (drafts.conflicts[id] ? "Conflict" : session.questionState(id) === "pending" ? "Pending" : null);
  const status = currentId && issue(currentId);
  const attached = new Set(
    state.parts
      .filter((part) => files?.rows(part.id).some((row) => row.status === "attached"))
      .flatMap((part) => part.questions.map((item) => item.id)),
  );
  const incomplete = files?.pendingCount() ?? 0;
  const readiness = fileReadiness(state.parts, files);
  function canSubmit() {
    const latest = session.getSnapshot();
    return session.editable && !Object.keys(latest.drafts.conflicts).length && fileReadiness(latest.parts, files) === "ready";
  }
  function confirmSubmission() {
    if (canSubmit()) void session.confirmSubmit();
  }
  return (
    <ExamQuestions
      parts={parts}
      current={currentId}
      go={(id) => session.goTo(id)}
      back={back}
      done={leave}
      images={images}
      flagged={state.flagged}
      lastByPart={state.lastByPart}
      toggleFlag={(id) => session.toggleFlag(id)}
      issue={issue}
      value={(id) => {
        const answer = session.answer(id);
        return answer.choiceId ?? answer.text;
      }}
      status={status === "Pending" && state.saving ? "Saving…" : (status ?? "Saved")}
      edit={
        session.editable && !conflict
          ? (id, value) =>
              value === null
                ? session.clearAnswer(id)
                : session.setAnswer(id, question?.kind === "written_work" ? { text: value, choiceId: null } : { choiceId: value, text: null })
          : undefined
      }
      files={() =>
        files && question && <ExamUploadsPanel key={question.partId} uploads={files} partId={question.partId} disabled={!session.editable} />
      }
      hasFiles={(id) => attached.has(id)}
      submit={canSubmit() ? confirmSubmission : undefined}
      reviewStatus={
        <>
          {readiness === "loading" && <Text accessibilityLiveRegion="polite">Checking exam files…</Text>}
          {readiness === "removing" && <Text accessibilityLiveRegion="polite">Removing file…</Text>}
          {readiness === "unavailable" && <Text accessibilityRole="alert">Exam files unavailable. Reopen the exam to try again.</Text>}
          {readiness === "failed" && files && (
            <>
              <Text accessibilityRole="alert">Couldn’t check exam files.</Text>
              <Button label="Retry file check" variant="outline" onPress={() => void files.refresh()} />
            </>
          )}
        </>
      }
      header={header}
      details={
        <>
          {__DEV__ && warnings && (
            <Button
              variant="outline"
              size="sm"
              label="Simulate departure"
              onPress={() => void session.recordDeparture(session.departureQuestion)}
            />
          )}
          {state.journal === "unavailable" && <Text accessibilityRole="alert">Pending changes can’t be backed up on this device.</Text>}
          {!!incomplete && (
            <Text accessibilityLiveRegion="polite">
              {incomplete} {incomplete === 1 ? "file" : "files"} not yet attached
            </Text>
          )}
          {state.network === "offline" && (
            <>
              <Text accessibilityRole="alert">Connection lost · {session.pendingCount()} changes pending</Text>
              {!!state.attempt && <Text>Ends {dateLabel(state.attempt.cutoffAt, hour12)}</Text>}
              <Button label="Reconnect" variant="outline" onPress={() => void session.resync()} />
            </>
          )}
          {!!state.notice && <Text accessibilityLiveRegion="polite">{state.notice}</Text>}
          {!!state.editBlock && <Text accessibilityRole="alert">{state.editBlock}</Text>}
          {conflict && currentId && (
            <>
              <Text accessibilityRole="alert">
                Saved elsewhere: {conflict.text ?? question?.choices.find((item) => item.id === conflict.choiceId)?.label ?? "Blank"}
              </Text>
              <View style={styles.row}>
                <Button label="Keep mine" onPress={() => session.resolveConflict(currentId, "mine")} />
                <Button label="Use saved" variant="outline" onPress={() => session.resolveConflict(currentId, "saved")} />
              </View>
            </>
          )}
        </>
      }
    />
  );
}
const styles = StyleSheet.create({
  page: { flex: 1 },
  scroll: { paddingBottom: 24 },
  windowRange: { alignItems: "flex-end", gap: 2, flexShrink: 1 },
  windowLine: { flexDirection: "row", alignItems: "baseline", gap: 6 },
  notice: { paddingHorizontal: 19, paddingVertical: 8 },
  copy: { paddingHorizontal: 20, marginTop: 8 },
  copyHeading: { marginTop: 18, marginBottom: 7 },
  paragraph: { fontSize: 14, lineHeight: 20, marginBottom: 12 },
  body: { padding: 20, gap: 16 },
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10 },
  header: { paddingHorizontal: 20, gap: 8 },
  grow: { flex: 1 },
});
