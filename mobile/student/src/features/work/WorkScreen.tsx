import { useEffect, useMemo, useState, useRef } from "react";
import { Alert, AppState, Pressable, KeyboardAvoidingView, Modal, Platform, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { ApiError } from "../../api/client.ts";
import type { AccountScope } from "../../core/scope.ts";
import type { WorkPage, WorkService } from "../../api/work.ts";
import { ExamScreen } from "../exams/ExamScreen.tsx";
import { AwaitingResult, BackHeader, ExamHero, FactRow, Footer, FooterButton, ResultRing } from "../exams/ExamSummary.tsx";
import { scoreView } from "../exams/overview.ts";
import { Button, FilterPill, Hairline, Icon, LoadingState, SPACING, SkeletonBlock, Text, useTheme, type FilterPillItem } from "../../design/index.ts";
import { useHour12, useModel, useServices } from "../../services.tsx";
import { AccountSheet, Avatar, HomeFrame, HOME_INSET } from "../home/HomeChrome.tsx";
import type { HomeContext } from "../home/seams.ts";
import { ALL_ACADEMIES, academySelection, sameSelection, selectionLabel } from "../home/selection.ts";
import { ContextualSearchField } from "../search/ContextualSearchField.tsx";
import { Draft } from "./draft.ts";
import { Questions } from "./Questions.tsx";
import { dateLabel, reasons, sorted, workRows, type Row, type WorkOrigin, type WorkTarget } from "./work.ts";

type AcademyWorkState = {
  academy: { id: string; name: string };
  page: Omit<WorkPage, "hasMore">;
  nextPage: number;
  hasMore: boolean;
};

function mergeWorkPage(prev: Omit<WorkPage, "hasMore"> | null, next: WorkPage): Omit<WorkPage, "hasMore"> {
  const assignments = new Map<string, WorkPage["assignments"][number]>();
  const exams = new Map<string, WorkPage["exams"][number]>();
  for (const a of prev?.assignments ?? []) assignments.set(a.id, a);
  for (const e of prev?.exams ?? []) exams.set(e.id, e);
  for (const a of next.assignments) assignments.set(a.id, a);
  for (const e of next.exams) exams.set(e.id, e);
  return { assignments: [...assignments.values()], exams: [...exams.values()] };
}

type Props = { context: HomeContext; service: WorkService };
// Lost authority (signed out, disconnected, learning unavailable) drops an academy's rows; anything else is temporary.
const lost = (e: unknown) => e instanceof ApiError && (e.kind === "unauthenticated" || e.kind === "forbidden" || (!!e.failure && [401, 403, 404].includes(e.failure.status)));
export function WorkTab({ context, service }: Props) {
  const { colors } = useTheme();
  const { selection, academies, shell } = context;
  const selected = academies.filter((a) => selection.kind === "all" || a.id === selection.academyId);
  const key = JSON.stringify(selected.map((a) => [a.id, a.access, a.name]));
  const [revision, refresh] = useState(0);
  const [manualRefreshing, setManualRefreshing] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [filter, setFilter] = useState("All types");
  const [query, setQuery] = useState("");
  const [accountOpen, setAccountOpen] = useState(false);
  const { searchHistory, preferences } = useServices();
  const saveHistory = useModel(preferences).value.saveRecentSearches;
  const hour12 = useHour12();
  const [result, setResult] = useState<{ key: string; now: number; pages: AcademyWorkState[]; errors: string[] }>();
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const kept = useRef<{ scope?: AccountScope; pages: Map<string, AcademyWorkState> }>({ pages: new Map() });
  useEffect(() => {
    const abort = new AbortController();
    setLoading(true);
    setLoadingMore(false);
    const now = Date.now();
    if (kept.current.scope !== context.scope) kept.current = { scope: context.scope, pages: new Map() };
    const cache = kept.current.pages;
    for (const id of cache.keys()) if (!academies.some((a) => a.id === id && a.access === "active")) cache.delete(id);
    void Promise.all(
      selected.map(async (a) => {
        if (a.access !== "active") return { error: `Learning unavailable at ${a.name}` };
        try {
          // Load page 1 immediately instead of draining all pages serially before first paint.
          const first = await service.list({ scope: context.scope, academyId: a.id, signal: abort.signal }, 1);
          const entry: AcademyWorkState = {
            academy: { id: a.id, name: a.name },
            page: { assignments: first.assignments, exams: first.exams },
            nextPage: 2,
            hasMore: first.hasMore,
          };
          if (!abort.signal.aborted) cache.set(a.id, entry);
          return { entry };
        } catch (e) {
          if (abort.signal.aborted) return {};
          if (lost(e)) cache.delete(a.id);
          const cached = cache.get(a.id);
          return { entry: cached, error: `Couldn’t load work for ${a.name}.` };
        }
      }),
    ).then((items) => {
      if (!abort.signal.aborted && context.scope.isActive && kept.current.scope === context.scope) {
        setResult({ key, now, pages: items.flatMap((i) => (i.entry ? [i.entry] : [])), errors: items.flatMap((i) => (i.error ? [i.error] : [])) });
        setLoading(false);
        setManualRefreshing(false);
      }
    });
    return () => abort.abort();
  }, [service, context.scope, key, revision, context.refreshCount]);
  const current = result?.key === key ? result : null;
  const hasMorePages = Boolean(current?.pages.some((p) => p.hasMore));
  const loadMore = () => {
    if (!current || loadingMore || !hasMorePages) return;
    setLoadingMore(true);
    const activeKey = key;
    const scope = context.scope;
    const abort = new AbortController();
    void Promise.all(
      current.pages.map(async (entry) => {
        if (!entry.hasMore) return entry;
        try {
          const next = await service.list({ scope, academyId: entry.academy.id, signal: abort.signal }, entry.nextPage);
          const merged = mergeWorkPage(entry.page, next);
          const grew = merged.assignments.length + merged.exams.length > entry.page.assignments.length + entry.page.exams.length;
          const updated: AcademyWorkState = {
            academy: entry.academy,
            page: merged,
            nextPage: entry.nextPage + 1,
            hasMore: next.hasMore && grew,
          };
          kept.current.pages.set(entry.academy.id, updated);
          return updated;
        } catch {
          return entry;
        }
      }),
    ).then((pages) => {
      if (scope.isActive && kept.current.scope === scope) {
        setResult((prev) => (prev && prev.key === activeKey ? { ...prev, pages } : prev));
        setLoadingMore(false);
      }
    });
  };
  const needle = query.trim().toLowerCase();
  const rows: Row[] = useMemo(() => {
    const base = sorted(current ? current.pages.flatMap(({ academy, page }) => workRows(academy, page, current.now, hour12)) : [], submitted, filter);
    return needle ? base.filter((row) => row.title.toLowerCase().includes(needle)) : base;
  }, [current, hour12, submitted, filter, needle]);
  const reload = () => {
    setManualRefreshing(true);
    refresh((n) => n + 1);
  };
  const academyLabel = selectionLabel(selection, academies) ?? "Academies";
  const statusLabel = submitted ? "Submitted" : "To do";
  const academyItems: FilterPillItem[] = [
    ...(shell.offersAll
      ? [{ key: "all", title: "All academies", icon: "home-07" as const, checked: sameSelection(selection, ALL_ACADEMIES), onPress: () => shell.select(ALL_ACADEMIES) }]
      : []),
    ...academies.map((a) => ({
      key: a.id,
      title: a.name,
      icon: "school-01" as const,
      checked: sameSelection(selection, academySelection(a.id)),
      onPress: () => shell.select(academySelection(a.id)),
    })),
  ];

  return (
    <HomeFrame tabbed onRefresh={reload} refreshing={manualRefreshing}>
      <View style={s.headerBlock}>
        <View style={s.titleRow}>
          <Text variant="display" accessibilityRole="header" style={s.title}>
            Work
          </Text>
          <Avatar
            preferredName={shell.preferredName}
            avatarUrl={shell.avatarUrl}
            onPress={shell.openProfile ?? (() => setAccountOpen(true))}
          />
        </View>

        <ContextualSearchField
          value={query}
          onChangeText={setQuery}
          placeholder="Search work"
          accessibilityLabel="Search work"
        />

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={s.filterScroll}
          contentContainerStyle={s.filterRow}
        >
          <FilterPill
            title={academyLabel}
            icon="school-01"
            accessibilityLabel={`${academyLabel}, change academy`}
            items={academyItems}
          />
          <View style={[s.filterDivider, { backgroundColor: colors.border }]} />
          <FilterPill
            title={statusLabel}
            accessibilityLabel={`Work status, ${statusLabel}`}
            items={[
              { key: "todo", title: "To do", checked: !submitted, onPress: () => setSubmitted(false) },
              { key: "submitted", title: "Submitted", checked: submitted, onPress: () => setSubmitted(true) },
            ]}
          />
          <FilterPill
            title={filter}
            accessibilityLabel={`Work type, ${filter}`}
            items={["All types", "Assignment", "Exam"].map((label) => ({
              key: label,
              title: label,
              checked: filter === label,
              onPress: () => setFilter(label),
            }))}
          />
        </ScrollView>
      </View>

      <View>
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
            {rows.map((r, i) => {
              const startsGroup = rows[i - 1]?.group !== r.group;
              const nextInGroup = rows[i + 1]?.group === r.group;
              return (
                <View key={JSON.stringify(r.target)}>
                  {startsGroup && (
                    <Text
                      variant="section"
                      tone={r.group === "Overdue" ? "destructive" : "default"}
                      style={i > 0 ? s.groupHeading : s.firstGroupHeading}
                    >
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
                    <View
                      style={[
                        s.tile,
                        {
                          backgroundColor:
                            r.group === "Overdue"
                              ? colors.status.danger.background
                              : r.inPersonOnly
                                ? colors.surfaceMuted
                                : r.type === "Exam"
                                  ? colors.status.info.background
                                  : colors.primaryTint,
                        },
                      ]}
                    >
                      <Icon
                        name={r.type === "Exam" ? "timer-02" : "file-edit"}
                        size={20}
                        color={
                          r.group === "Overdue"
                            ? colors.destructive
                            : r.inPersonOnly
                              ? colors.mutedForeground
                              : r.type === "Exam"
                                ? colors.status.info.foreground
                                : colors.primary
                        }
                      />
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text variant="bodyStrong" numberOfLines={1}>{r.title}</Text>
                      <Text variant="caption" tone="muted" numberOfLines={1}>
                        {selection.kind === "all" ? `${r.type} · ${r.academy}` : r.type}
                      </Text>
                    </View>
                    {r.stamp ? (
                      <Text variant="caption" tone={r.group === "Overdue" ? "destructive" : "muted"}>
                        {r.stamp}
                      </Text>
                    ) : null}
                    <Icon name="chevron-right" size={16} color={colors.mutedForeground} />
                  </Pressable>
                  {nextInGroup ? <Hairline /> : null}
                </View>
              );
            })}
            {hasMorePages ? (
              <View style={s.group}>
                <Button
                  label={loadingMore ? "Loading…" : "Load more"}
                  variant="secondary"
                  disabled={loadingMore}
                  onPress={loadMore}
                />
              </View>
            ) : null}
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

      <AccountSheet visible={accountOpen} onClose={() => setAccountOpen(false)} onSignOut={shell.signOut} />
    </HomeFrame>
  );
}

export function WorkModal({
  context,
  service,
  target,
  origin,
  onOpenLesson,
  close,
}: Props & {
  target: WorkTarget;
  origin: WorkOrigin;
  onOpenLesson?: (target: { academyId: string; lessonId: string; title: string }) => void;
  close: () => void;
}) {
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
              <AssignmentPage
                back={back}
                context={context}
                service={service}
                target={target}
                name={academy.name}
                origin={origin}
                onOpenLesson={onOpenLesson}
                close={returnToOrigin}
              />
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
  onOpenLesson,
}: Page & {
  back: { current: () => void };
  origin: WorkOrigin;
  target: { academyId: string; assignmentId: string };
  onOpenLesson?: (target: { academyId: string; lessonId: string; title: string }) => void;
}) {
  const hour12 = useHour12();
  const { lessons } = useServices();
  const [draft] = useState(() => new Draft(service, { ...target, scope: context.scope }));
  const [lessonArtwork, setLessonArtwork] = useState<{ id: string; color: string | null } | null>(null);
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
  useEffect(() => {
    const attachedLesson = d?.lesson;
    if (!attachedLesson) {
      setLessonArtwork(null);
      return;
    }
    if (attachedLesson.artwork) {
      setLessonArtwork({ id: attachedLesson.artwork, color: attachedLesson.artworkColor ?? null });
      return;
    }
    if (!lessons || !context.scope.isActive) return;
    const controller = new AbortController();
    void lessons
      .lesson({ scope: context.scope, academyId: target.academyId, lessonId: attachedLesson.id, signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted || !context.scope.isActive || !res.ok) return;
        const art = res.value.lesson.artwork;
        setLessonArtwork(art ? { id: art.id, color: art.color ?? null } : null);
      });
    return () => controller.abort();
  }, [d?.lesson?.id, d?.lesson?.artwork, d?.lesson?.artworkColor, lessons, context.scope, target.academyId]);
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

  if (draft.doc && !draft.submission) {
    return (
      <>
        <View style={s.bar}>
          <BackHeader label={origin} onPress={requestClose} />
          {draft.stale ? (
            <Button label="Take over here" size="sm" disabled={draft.working} onPress={() => void draft.takeover()} />
          ) : null}
        </View>
        <Questions draft={draft} />
      </>
    );
  }

  const score = d?.result ? scoreView(d.result) : null;
  const heroStatus = d?.result
    ? "Graded"
    : d?.receipt
      ? d.receipt.late
        ? "Submitted late"
        : "Submitted"
      : d?.canEdit
        ? d.started
          ? "In progress"
          : "Open"
        : (reasons[d?.blockedReason ?? ""] ?? "Closed");
  const heroLive = Boolean(d?.receipt || d?.result || d?.canEdit);
  const heroClosed = Boolean(d && !d.receipt && !d.result && !d.canEdit && (d.blockedReason === "assignment_closed" || heroStatus.toLowerCase().includes("closed")));
  const recheck = () => void draft.load();

  const factItems: {
    key: string;
    icon: Parameters<typeof FactRow>[0]["icon"];
    label: string;
    value?: string;
    detail?: string;
    singleLineValue?: boolean;
    onPress?: () => void;
  }[] = [];
  if (d) {
    if (d.receipt) {
      factItems.push({
        key: "receipt",
        icon: "checkmark-circle-02",
        label: d.receipt.late ? "Submitted late" : "Submitted by you",
        value: dateLabel(d.receipt.submittedAt, hour12),
      });
    }
    factItems.push({
      key: "assignment",
      icon: "file-edit",
      label: "Assignment",
      value: d.dueAt ? `Due ${dateLabel(d.dueAt, hour12)}` : heroStatus,
    });
    if (d.lesson) {
      const lesson = d.lesson;
      factItems.push({
        key: "lesson",
        icon: "book-open-01",
        label: "Lesson",
        value: lesson.title,
        singleLineValue: true,
        onPress: onOpenLesson
          ? () => onOpenLesson({ academyId: target.academyId, lessonId: lesson.id, title: lesson.title })
          : undefined,
      });
    }
    if (d.instructions) {
      factItems.push({
        key: "instructions",
        icon: "information-circle",
        label: "Instructions",
        detail: d.instructions,
      });
    }
    if (d.result?.feedback) {
      factItems.push({
        key: "feedback",
        icon: "notebook",
        label: "Feedback",
        detail: d.result.feedback,
      });
    }
    if (!d.receipt && !d.result && !d.canEdit && !draft.busy) {
      factItems.push({
        key: "blocked",
        icon: "lock-password",
        label: reasons[d.blockedReason ?? ""] ?? "Editing unavailable",
      });
    }
    if (draft.busy) {
      factItems.push({
        key: "busy",
        icon: "alert-circle",
        label: "Open elsewhere",
        detail: "This assignment is open on another device.",
      });
    }
    for (const v of d.answerVideos) {
      factItems.push({ key: `video:${v.id}`, icon: "play", label: v.title });
    }
  }

  return (
    <View style={s.page}>
      <BackHeader label={origin} onPress={requestClose} />
      <ScrollView
        style={s.grow}
        contentContainerStyle={s.scroll}
        refreshControl={!draft.working ? <RefreshControl refreshing={false} onRefresh={recheck} /> : undefined}
      >
        {d ? (
          <ExamHero
            academy={name}
            title={d.title}
            status={heroStatus}
            live={heroLive}
            tone={heroClosed ? "danger" : "default"}
            artwork={d.lesson?.artwork ?? lessonArtwork?.id ?? null}
            artworkColor={d.lesson?.artworkColor ?? lessonArtwork?.color ?? null}
          />
        ) : null}

        {!!draft.error ? (
          <Text accessibilityRole="alert" tone="destructive" style={s.notice}>
            {draft.error}
          </Text>
        ) : null}

        {draft.working ? (
          <LoadingState />
        ) : draft.submission ? (
          <AwaitingResult
            title="Submission unconfirmed"
            detail={draft.error === "No receipt yet." ? "Tap below to retry or recheck." : "Check the receipt again."}
            onRefresh={recheck}
          />
        ) : !d ? null : (
          <>
            {score && d.result ? (
              <ResultRing {...score} onRefresh={recheck} />
            ) : d.receipt ? (
              <AwaitingResult title="Awaiting result" detail="Your assignment has been submitted and is pending review" onRefresh={recheck} />
            ) : null}

            <View style={s.facts}>
              {factItems.map((item, index) => (
                <FactRow
                  key={item.key}
                  icon={item.icon}
                  label={item.label}
                  value={item.value}
                  detail={item.detail}
                  singleLineValue={item.singleLineValue}
                  onPress={item.onPress}
                  top={index > 0}
                />
              ))}
            </View>
          </>
        )}
      </ScrollView>

      <Footer>
        {draft.submission ? (
          draft.error === "No receipt yet." ? (
            <FooterButton label="Retry submission" onPress={() => void draft.submit()} disabled={draft.working} />
          ) : (
            <FooterButton label="Check submission" onPress={recheck} disabled={draft.working} />
          )
        ) : !d ? (
          !draft.locked ? (
            <FooterButton label="Try again" onPress={recheck} disabled={draft.working} />
          ) : (
            <FooterButton label={`Back to ${origin}`} variant="secondary" onPress={requestClose} />
          )
        ) : draft.busy ? (
          <FooterButton label="Take over here" onPress={() => void draft.takeover()} disabled={draft.working} />
        ) : d.canEdit && !draft.locked && !d.receipt && !d.result ? (
          <FooterButton label={d.started ? "Continue assignment" : "Start assignment"} onPress={() => void draft.claim()} disabled={draft.working} />
        ) : (
          <FooterButton label={`Back to ${origin}`} variant="secondary" onPress={requestClose} />
        )}
      </Footer>
    </View>
  );
}
const s = StyleSheet.create({
  headerBlock: { gap: SPACING.sm },
  titleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACING.sm },
  title: { flex: 1 },
  filterScroll: { marginHorizontal: -HOME_INSET },
  filterRow: { flexDirection: "row", alignItems: "center", gap: SPACING.xs, paddingHorizontal: HOME_INSET, paddingVertical: 4 },
  filterDivider: { width: StyleSheet.hairlineWidth, height: 20, marginHorizontal: 2 },
  firstGroupHeading: { marginBottom: SPACING.xxs },
  groupHeading: { marginTop: SPACING.md, marginBottom: SPACING.xxs },
  row: { flexDirection: "row", gap: 12, paddingVertical: 10, alignItems: "center" },
  tile: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  page: { flex: 1 },
  grow: { flex: 1 },
  scroll: { flexGrow: 1, paddingBottom: 24 },
  facts: {},
  notice: { paddingHorizontal: 19, paddingVertical: 12 },
  group: { gap: 8, paddingVertical: 8 },
  line: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", justifyContent: "space-between", gap: 8 },
  bar: { flexDirection: "row", paddingEnd: HOME_INSET, alignItems: "center", justifyContent: "space-between" },
});
