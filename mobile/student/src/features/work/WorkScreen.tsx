import { useEffect, useState, useRef } from "react";
import { Alert, AppState, Pressable, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { ApiError } from "../../api/client.ts";
import type { AccountScope } from "../../core/scope.ts";
import type { WorkPage, WorkService } from "../../api/work.ts";
import { Button, Hairline, Icon, LoadingState, SkeletonBlock, Text, useTheme } from "../../design/index.ts";
import { useModel } from "../../services.tsx";
import { HomeFrame, HOME_INSET } from "../home/HomeChrome.tsx";
import type { HomeContext } from "../home/seams.ts";
import { LearningHeader } from "../lessons/LibraryScreen.tsx";
import { Draft } from "./draft.ts";
import { Questions } from "./Questions.tsx";
import { allWork, availability, dateLabel, examDate, reasons, sorted, workRows, type Row, type WorkTarget } from "./work.ts";

type Props = { context: HomeContext; service: WorkService };
// Lost authority (signed out, disconnected, learning unavailable) drops an academy's rows; anything else is temporary.
const lost = (e: unknown) => e instanceof ApiError && (e.kind === "unauthenticated" || e.kind === "forbidden" || (!!e.failure && [401, 403, 404].includes(e.failure.status)));
export function WorkTab({ context, service }: Props) {
  const { colors } = useTheme();
  const { selection, academies } = context;
  const selected = academies.filter((a) => selection.kind === "all" || a.id === selection.academyId);
  const key = JSON.stringify(selected.map((a) => [a.id, a.access, a.name]));
  const [revision, refresh] = useState(0);
  const [submitted, setSubmitted] = useState(false);
  const [filter, setFilter] = useState("All types");
  const [result, setResult] = useState<{ key: string; rows: Row[]; errors: string[] }>();
  const [loading, setLoading] = useState(true);
  const kept = useRef<{ scope?: AccountScope; rows: Map<string, Row[]> }>({ rows: new Map() });
  useEffect(() => {
    const abort = new AbortController();
    setLoading(true);
    const now = Date.now();
    if (kept.current.scope !== context.scope) kept.current = { scope: context.scope, rows: new Map() };
    const cache = kept.current.rows;
    for (const id of cache.keys()) if (!academies.some((a) => a.id === id && a.access === "active")) cache.delete(id);
    void Promise.all(
      selected.map(async (a) => {
        if (a.access !== "active") return { error: `Learning unavailable at ${a.name}` };
        try {
          const rows = workRows(a, await allWork(service, { scope: context.scope, academyId: a.id, signal: abort.signal }), now);
          if (!abort.signal.aborted) cache.set(a.id, rows);
          return { rows };
        } catch (e) {
          if (abort.signal.aborted) return {};
          if (lost(e)) cache.delete(a.id);
          return { rows: cache.get(a.id), error: `Couldn’t load work for ${a.name}.` };
        }
      }),
    ).then((items) => {
      if (!abort.signal.aborted && context.scope.isActive && kept.current.scope === context.scope) {
        setResult({ key, rows: items.flatMap((i) => i.rows ?? []), errors: items.flatMap((i) => (i.error ? [i.error] : [])) });
        setLoading(false);
      }
    });
    return () => abort.abort();
  }, [service, context.scope, key, revision, context.refreshCount]);
  const current = result?.key === key ? result : null;
  const rows = sorted(current?.rows ?? [], submitted, filter);
  const reload = () => refresh((n) => n + 1);
  return (
    <HomeFrame tabbed onRefresh={reload} refreshing={loading && !!current}>
      <LearningHeader context={context} />
      <View style={{ gap: 12 }}>
        <Text variant="display">Work</Text>
        <View style={s.line}>
          {["To do", "Submitted"].map((label, i) => (
            <Button key={label} size="sm" label={label} variant={submitted === !!i ? "secondary" : "ghost"} onPress={() => setSubmitted(!!i)} />
          ))}
          <Button
            size="sm"
            label={filter}
            variant="ghost"
            onPress={() =>
              // Android shows at most three buttons; there the back gesture or an outside tap cancels.
              Alert.alert(
                "Work type",
                undefined,
                [
                  ...["All types", "Assignment", "Exam"].map((label) => ({ text: label, onPress: () => setFilter(label) })),
                  ...(Platform.OS === "android" ? [] : [{ text: "Cancel", style: "cancel" as const }]),
                ],
                { cancelable: true },
              )
            }
          />
        </View>
        {!current ? (
          [1, 2, 3, 4].map((i) => (
            <View key={i} style={s.group}>
              <SkeletonBlock height={18} width="60%" />
              <SkeletonBlock height={14} width="80%" />
            </View>
          ))
        ) : (
          <>
            {current.errors.map((e, i) => (
              <Text key={i} accessibilityRole="alert">
                {e}
              </Text>
            ))}
            {!!current.errors.length && (
              <Button
                label="Try again"
                variant="outline"
                onPress={() => {
                  context.shell.reloadAcademies();
                  reload();
                }}
              />
            )}
            {rows.map((r, i) => (
              <View key={JSON.stringify(r.target)}>
                {rows[i - 1]?.group !== r.group && (
                  <Text variant="section" tone={r.group === "Overdue" ? "destructive" : "default"}>
                    {r.group}
                  </Text>
                )}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${r.title}, ${r.type}, ${r.academy}, ${r.group}, ${r.info || "No deadline"}`}
                  onPress={() => context.openWork?.(r.target)}
                  style={({ pressed }) => [s.row, { opacity: pressed ? 0.6 : 1 }]}
                >
                  <View style={[s.tile, { backgroundColor: r.group === "Overdue" ? colors.status.danger.background : colors.primaryTint }]}>
                    <Icon
                      name={r.type === "Exam" ? "clock-01" : "file-edit"}
                      size={20}
                      color={r.group === "Overdue" ? colors.destructive : colors.primary}
                    />
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <View style={s.rowLine}>
                      <Text variant="bodyStrong" numberOfLines={1} style={{ flex: 1 }}>{r.title}</Text>
                      <Icon name="chevron-right" size={16} color={colors.mutedForeground} />
                    </View>
                    <View style={s.rowLine}>
                      <Text variant="caption" tone="muted" numberOfLines={1} style={{ flex: 1 }}>
                        {r.type} · {r.academy}
                      </Text>
                      <Text variant="caption" tone={r.group === "Overdue" ? "destructive" : "muted"}>
                        {r.stamp}
                      </Text>
                    </View>
                  </View>
                </Pressable>
                <Hairline />
              </View>
            ))}
            {!rows.length && !current.errors.length && (
              <>
                <Text variant="section">
                  {filter !== "All types" ? "No matching work" : submitted ? "No submitted work" : "You’re caught up"}
                </Text>
                {filter !== "All types" ? (
                  <Button label="Show all types" onPress={() => setFilter("All types")} />
                ) : (
                  !submitted && <Button label="View submitted work" onPress={() => setSubmitted(true)} />
                )}
              </>
            )}
          </>
        )}
      </View>
    </HomeFrame>
  );
}

export function WorkModal({ context, service, target, close }: Props & { target: WorkTarget; close: () => void }) {
  const back = useRef(() => {});
  const academy = context.academies.find((a) => a.id === target.academyId && a.access === "active");
  const { colors } = useTheme();
  useEffect(() => {
    if (!academy) close();
  }, [academy]);
  if (!academy) return null;
  return (
    <Modal
      visible
      animationType="slide"
      onRequestClose={() => {
        if ("examId" in target) close();
        else back.current();
      }}
    >
      <SafeAreaProvider>
        <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
          <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
            {"assignmentId" in target ? (
              <AssignmentPage back={back} context={context} service={service} target={target} name={academy.name} close={close} />
            ) : (
              <Exam context={context} service={service} target={target} name={academy.name} close={close} />
            )}
          </KeyboardAvoidingView>
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
}
type Page = Props & { name: string; close: () => void };
function Exam({ context, service, target, name, close }: Page & { target: { academyId: string; examId: string } }) {
  const [exam, set] = useState<WorkPage["exams"][number] | null>();
  const [revision, retry] = useState(0);
  useEffect(() => {
    const a = new AbortController();
    set(undefined);
    const done = (e?: WorkPage["exams"][number]) => {
      if (!a.signal.aborted && context.scope.isActive) set(e ?? null);
    };
    void allWork(service, { scope: context.scope, academyId: target.academyId, signal: a.signal }).then(
      (r) => done(r.exams.find((x) => x.id === target.examId)),
      () => done(),
    );
    return () => a.abort();
  }, [revision]);
  return (
    <ScrollView contentContainerStyle={s.body}>
      <Button label="Close" variant="ghost" onPress={close} />
      <Text tone="muted">{name} · Exam</Text>
      {exam === undefined ? (
        <LoadingState />
      ) : exam === null ? (
        <>
          <Text>Exam unavailable</Text>
          <Button label="Try again" onPress={() => retry((n) => n + 1)} />
        </>
      ) : (
        <>
          <Text variant="title">{exam.title}</Text>
          <Text>{availability[exam.action]}</Text>
          {!!examDate(exam).label && <Text>{examDate(exam).label}</Text>}
          {!!exam.timeLimitMinutes && <Text>{exam.timeLimitMinutes} minutes</Text>}
        </>
      )}
    </ScrollView>
  );
}
function AssignmentPage({
  context,
  service,
  target,
  name,
  close,
  back,
}: Page & { back: { current: () => void }; target: { academyId: string; assignmentId: string } }) {
  const [draft] = useState(() => new Draft(service, { ...target, scope: context.scope }));
  useModel(draft);
  useEffect(() => {
    void draft.load();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void draft.renew();
      else if (draft.editable) void draft.flush();
    });
    return () => {
      sub.remove();
      draft.dispose();
    };
  }, [draft]);
  const d = draft.detail;
  const leave = () => {
    if (draft.working) return;
    const done = () => {
      close();
      context.shell.refreshLearning();
    };
    if (draft.dirty || draft.canRetry || draft.submission) {
      Alert.alert("Leave assignment?", draft.submission ? "Check the receipt when you return." : "Unsaved changes will be lost.", [
        { text: "Stay", style: "cancel" },
        { text: "Leave", style: "destructive", onPress: done },
      ]);
    } else done();
  };
  const requestClose = () => {
    // A failed flush still leaves on the first tap, behind the unsaved-changes confirmation.
    if (draft.dirty && !draft.locked && !draft.failed && !draft.conflicts.length && !draft.submission)
      void draft.flush().then(() => {
        if (draft.active) leave();
      });
    else leave();
  };
  useEffect(() => {
    back.current = requestClose;
  });
  return (
    <>
      <View style={s.bar}>
        <Text variant="cardTitle">Assignment</Text>
        <Button label="Close" size="sm" variant="ghost" disabled={draft.working} onPress={requestClose} />
      </View>
      {draft.stale && draft.doc && !draft.submission && (
        <View style={s.bar}>
          <Button label="Take over here" size="sm" disabled={draft.working} onPress={() => void draft.takeover()} />
        </View>
      )}
      {draft.doc && !draft.submission ? (
        <Questions draft={draft} />
      ) : (
        <ScrollView contentContainerStyle={s.body}>
          <Text tone="muted">{name} · Assignment</Text>
          {d && (
            <>
              <Text variant="title">{d.title}</Text>
              {d.dueAt && <Text tone={d.canEdit && Date.parse(d.dueAt) < Date.now() ? "destructive" : "muted"}>Due {dateLabel(d.dueAt)}</Text>}
            </>
          )}
          {!!draft.error && (
            <Text accessibilityRole="alert" tone="destructive">
              {draft.error}
            </Text>
          )}
          {draft.working ? (
            <LoadingState />
          ) : draft.submission ? (
            <>
              <Text variant="section">Submission unconfirmed</Text>
              <Button label="Check submission" onPress={() => void draft.load()} />
              {draft.error === "No receipt yet." && <Button label="Retry submission" variant="outline" onPress={() => void draft.submit()} />}
            </>
          ) : !d ? (
            !draft.locked && <Button label="Try again" onPress={() => void draft.load()} />
          ) : (
            <>
              {!!d.instructions && <Text>{d.instructions}</Text>}
              {d.receipt && (
                <Text variant="section">
                  {d.receipt.late ? "Submitted late" : "Submitted"} · {dateLabel(d.receipt.submittedAt)}
                </Text>
              )}
              {d.result ? (
                <>
                  <Text variant="title">
                    {d.result.total} / {d.result.maxScore}
                  </Text>
                  {!!d.result.feedback && <Text>{d.result.feedback}</Text>}
                </>
              ) : d.receipt ? (
                <Text>Awaiting marking</Text>
              ) : draft.busy ? (
                <>
                  <Text>This assignment is open elsewhere.</Text>
                  <Button label="Take over here" onPress={() => void draft.takeover()} />
                </>
              ) : d.canEdit && !draft.locked ? (
                <Button label={d.started ? "Continue" : "Start"} onPress={() => void draft.claim()} />
              ) : (
                <Text>{reasons[d.blockedReason ?? ""] ?? "Editing unavailable"}</Text>
              )}
              {d.answerVideos.map((v) => (
                <Text key={v.id}>{v.title}</Text>
              ))}
            </>
          )}
        </ScrollView>
      )}
    </>
  );
}
const s = StyleSheet.create({
  row: { flexDirection: "row", gap: 12, paddingVertical: 14, alignItems: "center" },
  rowLine: { flexDirection: "row", gap: 8, alignItems: "center" },
  tile: { width: 40, height: 44, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  body: { padding: HOME_INSET, gap: 16 },
  group: { gap: 8, paddingVertical: 8 },
  line: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", justifyContent: "space-between" },
  bar: { flexDirection: "row", paddingHorizontal: HOME_INSET, alignItems: "center", justifyContent: "space-between" },
});
