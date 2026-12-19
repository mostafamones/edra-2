import { useEffect, useMemo, useState, useRef } from "react";
import { Alert, AppState, Pressable, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { ApiError } from "../../api/client.ts";
import type { AccountScope } from "../../core/scope.ts";
import type { WorkPage, WorkService } from "../../api/work.ts";
import { ExamScreen } from "../exams/ExamScreen.tsx";
import { Button, Hairline, Icon, LoadingState, SkeletonBlock, Text, useTheme } from "../../design/index.ts";
import { useHour12, useModel, useServices } from "../../services.tsx";
import { HomeFrame, HOME_INSET } from "../home/HomeChrome.tsx";
import type { HomeContext } from "../home/seams.ts";
import { LearningHeader } from "../lessons/LibraryScreen.tsx";
import { ContextualSearchField } from "../search/ContextualSearchField.tsx";
import { Draft } from "./draft.ts";
import { Questions } from "./Questions.tsx";
import { allWork, dateLabel, reasons, sorted, workRows, type Row, type WorkOrigin, type WorkTarget } from "./work.ts";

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
  const [query, setQuery] = useState("");
  const { searchHistory, preferences } = useServices();
  const saveHistory = useModel(preferences).value.saveRecentSearches;
  const hour12 = useHour12();
  const [result, setResult] = useState<{ key: string; now: number; pages: { academy: { id: string; name: string }; page: Omit<WorkPage, "hasMore"> }[]; errors: string[] }>();
  const [loading, setLoading] = useState(true);
  const kept = useRef<{ scope?: AccountScope; pages: Map<string, Omit<WorkPage, "hasMore">> }>({ pages: new Map() });
  useEffect(() => {
    const abort = new AbortController();
    setLoading(true);
    const now = Date.now();
    if (kept.current.scope !== context.scope) kept.current = { scope: context.scope, pages: new Map() };
    const cache = kept.current.pages;
    for (const id of cache.keys()) if (!academies.some((a) => a.id === id && a.access === "active")) cache.delete(id);
    void Promise.all(
      selected.map(async (a) => {
        if (a.access !== "active") return { error: `Learning unavailable at ${a.name}` };
        try {
          const page = await allWork(service, { scope: context.scope, academyId: a.id, signal: abort.signal });
          if (!abort.signal.aborted) cache.set(a.id, page);
          return { entry: { academy: { id: a.id, name: a.name }, page } };
        } catch (e) {
          if (abort.signal.aborted) return {};
          if (lost(e)) cache.delete(a.id);
          const cached = cache.get(a.id);
          return { entry: cached ? { academy: { id: a.id, name: a.name }, page: cached } : undefined, error: `Couldn’t load work for ${a.name}.` };
        }
      }),
    ).then((items) => {
      if (!abort.signal.aborted && context.scope.isActive && kept.current.scope === context.scope) {
        setResult({ key, now, pages: items.flatMap((i) => (i.entry ? [i.entry] : [])), errors: items.flatMap((i) => (i.error ? [i.error] : [])) });
        setLoading(false);
      }
    });
    return () => abort.abort();
  }, [service, context.scope, key, revision, context.refreshCount]);
  const current = result?.key === key ? result : null;
  const needle = query.trim().toLowerCase();
  const rows: Row[] = useMemo(() => {
    const base = sorted(current ? current.pages.flatMap(({ academy, page }) => workRows(academy, page, current.now, hour12)) : [], submitted, filter);
    return needle ? base.filter((row) => row.title.toLowerCase().includes(needle)) : base;
  }, [current, hour12, submitted, filter, needle]);
  const reload = () => refresh((n) => n + 1);
  return (
    <HomeFrame tabbed onRefresh={reload} refreshing={loading && !!current}>
      <LearningHeader context={context} />
      <View style={{ gap: 12 }}>
        <Text variant="display">Work</Text>
        <View style={s.line}>
          <View style={s.tabs} accessibilityRole="tablist">
            {["To do", "Submitted"].map((label, i) => (
              <Button key={label} size="sm" label={label} tab={{ selected: submitted === !!i }} variant={submitted === !!i ? "secondary" : "ghost"} onPress={() => setSubmitted(!!i)} />
            ))}
          </View>
          <Button
            size="sm"
            label={filter}
            trailingIcon="arrow-down-01"
            accessibilityLabel={`Filter by work type, ${filter}`}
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
        {current ? (
          <ContextualSearchField
            value={query}
            onChangeText={setQuery}
            placeholder="Search work"
            accessibilityLabel="Search work"
          />
        ) : null}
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
                  onPress={() => {
                    void searchHistory.recordViewed(
                      {
                        itemType: r.type === "Exam" ? "exam" : "assignment",
                        itemId: "assignmentId" in r.target ? r.target.assignmentId : r.target.examId,
                        academyId: r.target.academyId,
                        title: r.title,
                        academyName: r.academy,
                      },
                      saveHistory,
                    );
                    context.openWork?.(r.target, "Work");
                  }}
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
                    <Text variant="bodyStrong" numberOfLines={1}>{r.title}</Text>
                    <Text variant="caption" tone="muted" numberOfLines={1}>
                      {r.type} · {r.academy}
                    </Text>
                  </View>
                  <Text variant="caption" tone={r.group === "Overdue" ? "destructive" : "muted"}>
                    {r.stamp}
                  </Text>
                  <Icon name="chevron-right" size={16} color={colors.mutedForeground} />
                </Pressable>
                <Hairline />
              </View>
            ))}
            {!rows.length && !current.errors.length && (
              <>
                <Text variant="section">
                  {needle ? "No matching work" : filter !== "All types" ? "No matching work" : submitted ? "No submitted work" : "You’re caught up"}
                </Text>
                {needle ? (
                  <View style={s.line}>
                    <Button label="Clear search" variant="secondary" size="sm" onPress={() => setQuery("")} />
                    {filter !== "All types" ? <Button label="Show all types" size="sm" onPress={() => setFilter("All types")} /> : null}
                  </View>
                ) : filter !== "All types" ? (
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

export function WorkModal({ context, service, target, origin, close }: Props & { target: WorkTarget; origin: WorkOrigin; close: () => void }) {
  const back = useRef(close);
  const academy = context.academies.find((a) => a.id === target.academyId && a.access === "active");
  const { colors } = useTheme();
  useEffect(() => {
    if (!academy) close();
  }, [academy]);
  if (!academy) return null;
  const returnToOrigin = () => {
    close();
    if (origin !== "Results") context.shell.refreshLearning();
  };
  return (
    <Modal
      visible
      animationType="slide"
      onRequestClose={() => back.current()}
    >
      <SafeAreaProvider>
        <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
          <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
            {"assignmentId" in target ? (
              <AssignmentPage back={back} context={context} service={service} target={target} name={academy.name} origin={origin} close={returnToOrigin} />
            ) : (
              <ExamScreen
                key={`${context.scope.userId}/${target.academyId}/${target.examId}`}
                back={back}
                scope={context.scope}
                service={service}
                target={target}
                name={academy.name}
                origin={origin}
                close={returnToOrigin}
              />
            )}
          </KeyboardAvoidingView>
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
}
type Page = Props & { name: string; close: () => void };
function AssignmentPage({
  context,
  service,
  target,
  name,
  close,
  back,
  origin,
}: Page & { back: { current: () => void }; origin: WorkOrigin; target: { academyId: string; assignmentId: string } }) {
  const hour12 = useHour12();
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
    if (draft.dirty || draft.canRetry || draft.submission) {
      Alert.alert("Leave assignment?", draft.submission ? "Check the receipt when you return." : "Unsaved changes will be lost.", [
        { text: "Stay", style: "cancel" },
        { text: "Leave", style: "destructive", onPress: close },
      ]);
    } else close();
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
        <Button label={origin === "Results" ? "Back to Results" : "Close"} size="sm" variant="ghost" disabled={draft.working} onPress={requestClose} />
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
              {d.dueAt && <Text tone={d.canEdit && Date.parse(d.dueAt) < Date.now() ? "destructive" : "muted"}>Due {dateLabel(d.dueAt, hour12)}</Text>}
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
                  {d.receipt.late ? "Submitted late" : "Submitted"} · {dateLabel(d.receipt.submittedAt, hour12)}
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
  tile: { width: 40, height: 44, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  body: { padding: HOME_INSET, gap: 16 },
  group: { gap: 8, paddingVertical: 8 },
  tabs: { flexDirection: "row", alignItems: "center", gap: 4 },
  line: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", justifyContent: "space-between", gap: 8 },
  bar: { flexDirection: "row", paddingHorizontal: HOME_INSET, alignItems: "center", justifyContent: "space-between" },
});
