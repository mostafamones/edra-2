import { useIsFocused, usePreventRemove } from "@react-navigation/native";
import { useEffect, useState, type ReactNode } from "react";
import { AppState, Platform, Pressable, RefreshControl, ScrollView, SectionList, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { PublishedResult, ResultAcademy, ResultItem, ResultKind, ResultsPeriod, ResultsService, StudentResults } from "../../api/results.ts";
import type { AccountScope } from "../../core/scope.ts";
import { EmptyState, Icon, InlineFeedback, LAYOUT, RADII, SkeletonBlock, Text, useTheme } from "../../design/index.ts";
import { useHour12 } from "../../services.tsx";
import { BackHeader, ExamHero, FactRow, Footer, FooterButton, ResultRing } from "../exams/ExamSummary.tsx";
import { points } from "../exams/overview.ts";
import type { HomeContext } from "../home/seams.ts";
import { RecordsHeader } from "../records/RecordsHeader.tsx";
import type { WorkTarget } from "../work/work.ts";
import { ResultsChart } from "./ResultsChart.tsx";
import { losesResults, recordDateTime, resultKey, shortDate } from "./present.ts";

type Props = {
  context: HomeContext;
  academyId: string | null;
  service: ResultsService;
  close: () => void;
  openWork: (target: WorkTarget) => void;
};
type ReadState = { key: string; scope: AccountScope; data: StudentResults | null; loading: boolean; failed: boolean };
const TYPES: readonly { label: string; kind: ResultKind | null }[] = [
  { label: "All", kind: null }, { label: "Assignments", kind: "assignment" }, { label: "Exams", kind: "exam" },
];
const itemType = (item: ResultItem) => item.kind === "exam" ? "Exam" : "Assignment";

export function ResultsScreen({ context, academyId, service, close, openWork }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const { scope } = context;
  const [filter, setFilter] = useState({ academyId, period: "30_days" as ResultsPeriod, kind: null as ResultKind | null });
  const academies = context.academies.filter((academy) => academy.access !== "no_current_year");
  const selected = filter.academyId && academies.some((academy) => academy.id === filter.academyId) ? filter.academyId : null;
  const [state, setState] = useState<ReadState>();
  const [revision, retry] = useState(0);
  const [selectedResult, setSelectedResult] = useState<{ scope: AccountScope; key: string; id: string } | null>(null);
  const membership = JSON.stringify(context.academies.map(({ id, access }) => [id, access]));
  const key = JSON.stringify([membership, selected, filter.period, filter.kind]);
  const current = scope.isActive && state?.scope === scope && state.key === key ? state : null;
  const data = current?.data ?? null;
  const detail = selectedResult?.scope === scope && selectedResult.key === key
    ? data?.items.find((item) => resultKey(item) === selectedResult.id) : undefined;

  const refresh = () => retry((n) => n + 1);
  const hideDetail = () => setSelectedResult(null);
  usePreventRemove(!!detail, hideDetail);

  useEffect(() => {
    if (!focused) return;
    const subscription = AppState.addEventListener("change", (status) => {
      if (status === "active") refresh();
    });
    return () => subscription.remove();
  }, [focused]);

  useEffect(() => {
    if (!focused || !scope.isActive) return;
    const controller = new AbortController();
    const isCurrent = () => !controller.signal.aborted && scope.isActive;
    setState((last) => ({
      key, scope, data: last?.key === key && last.scope === scope ? last.data : null, loading: true, failed: false,
    }));
    void service.read({ scope, academyId: selected, period: filter.period, kind: filter.kind, signal: controller.signal }).then(
      (data) => {
        if (isCurrent()) setState({ key, scope, data, loading: false, failed: false });
      },
      (error: unknown) => {
        if (isCurrent()) setState((last) => ({
          key, scope, data: !losesResults(error) && last?.key === key && last.scope === scope ? last.data : null, loading: false, failed: true,
        }));
      },
    );
    return () => controller.abort();
  }, [context.refreshCount, filter.kind, filter.period, focused, key, revision, scope, selected, service]);

  useEffect(() => {
    if (selectedResult && current && !current.loading && !detail) setSelectedResult(null);
  }, [current, detail, selectedResult]);

  const update = (patch: Partial<typeof filter>) => {
    setSelectedResult(null);
    setState(undefined);
    setFilter((last) => ({ ...last, ...patch }));
  };
  const errorRetry = () => {
    context.shell.reloadAcademies();
    refresh();
  };
  const error = current?.failed ? (
    <InlineFeedback title={data ? "Couldn’t refresh results" : "Couldn’t load results"} actionLabel="Try again" onAction={errorRetry} tone="warning" />
  ) : null;
  const published = data?.items.filter((item) => item.status === "published") ?? [];
  const pending = data?.items.filter((item) => item.status === "pending") ?? [];
  const sections = [
    { title: "Recent results", data: published },
    { title: "Awaiting result", data: pending },
  ].filter((section) => section.data.length > 0);
  const academyFor = (item: ResultItem) => data?.academies.find((academy) => academy.id === item.academyId);
  const detailAcademy = detail ? academyFor(detail) : undefined;
  const canOpenWork = detail && detailAcademy?.access === "active" && detail.openWork && context.openWork
    && context.academies.some((academy) => academy.id === detail.academyId && academy.access === "active");

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <View style={styles.root} accessibilityElementsHidden={!!detail} importantForAccessibility={detail ? "no-hide-descendants" : "auto"}>
        <RecordsHeader
          academyId={selected}
          academies={academies}
          onAcademyChange={(value) => update({ academyId: value })}
          period={filter.period}
          onPeriodChange={(period) => update({ period })}
          title="Results"
          close={close}
        />
        <View style={styles.filters} accessibilityRole="tablist">
          <View pointerEvents="none" style={[styles.filterTrack, { backgroundColor: colors.scheme === "dark" ? colors.surface : colors.surfaceMuted }]} />
          {TYPES.map((type) => (
            <Pressable
              key={type.label}
              accessibilityRole="tab"
              hitSlop={{ top: 6, bottom: 6 }}
              accessibilityState={{ selected: filter.kind === type.kind }}
              onPress={() => filter.kind !== type.kind && update({ kind: type.kind })}
              style={({ pressed }) => [styles.filter, { backgroundColor: filter.kind === type.kind ? colors.background : "transparent", opacity: pressed ? 0.65 : 1 }]}
            >
              <Text variant="label" tone={filter.kind === type.kind ? "default" : "muted"} style={styles.filterText}>{type.label}</Text>
            </Pressable>
          ))}
        </View>

        <SectionList
          key={key}
          style={styles.root}
          contentContainerStyle={{ paddingBottom: insets.bottom + 18 }}
          sections={sections}
          stickySectionHeadersEnabled={false}
          keyExtractor={resultKey}
          refreshControl={<RefreshControl refreshing={!!data && !!current?.loading} onRefresh={refresh} tintColor={colors.primary} colors={[colors.primary]} />}
          ListHeaderComponent={
            <View>
              {error && <View style={styles.inset}>{error}</View>}
              {data ? <ResultsSummary data={data} published={published} /> : null}
            </View>
          }
          ListEmptyComponent={
            !current || current.loading && !data ? <ResultsSkeleton /> :
            !data ? undefined :
            <EmptyState
              style={styles.inset}
              title={filter.kind ? "No matching results" : "No results yet"}
              icon="trophy"
              actionLabel={filter.kind ? "Show all types" : undefined}
              onAction={filter.kind ? () => update({ kind: null }) : undefined}
            />
          }
          renderSectionHeader={({ section }) => <Text variant="section" style={[styles.recent, { borderColor: colors.hairline }]}>{section.title}</Text>}
          renderItem={({ item }) => <ResultRow item={item} name={academyFor(item)?.name ?? ""} onPress={() => setSelectedResult({ scope, key, id: resultKey(item) })} />}
        />
      </View>
      {detail && detailAcademy && data ? (
        <View style={[StyleSheet.absoluteFill, { paddingTop: insets.top, paddingBottom: insets.bottom, backgroundColor: colors.background }]} accessibilityViewIsModal>
          <ResultDetail
            item={detail}
            academy={detailAcademy}
            timeZone={data.timeZone}
            close={hideDetail}
            error={error}
            refresh={refresh}
            refreshing={!!current?.loading}
            workDisabled={!!(current?.loading || current?.failed)}
            onOpenWork={canOpenWork ? () => {
              hideDetail();
              openWork(detail.kind === "exam" ? { academyId: detail.academyId, examId: detail.id } : { academyId: detail.academyId, assignmentId: detail.id });
            } : undefined}
          />
        </View>
      ) : null}
    </View>
  );
}

function ResultsSummary({ data, published }: { data: StudentResults; published: readonly PublishedResult[] }) {
  const suspended = data.academies.filter((academy) => academy.access === "suspended");
  const { from, through } = data.window;
  const crossesYear = from !== null && from.slice(0, 4) !== through.slice(0, 4);
  return (
    <View style={[styles.inset, styles.summary]}>
      {suspended.length > 0 && (
        <InlineFeedback
          title={suspended.map(({ name }) => name).join(", ")}
          message="Online access is suspended. Contact your academy to restore access."
          icon="lock-password"
        />
      )}
      <View style={styles.summaryLine}>
        <View style={styles.summaryText}>
          <Text variant="caption" tone="muted">Average score</Text>
          <Text variant="display" style={styles.bigScore} accessibilityLabel={data.summary.averagePercent === null ? "No published average" : `${data.summary.averagePercent} percent`}>
            {data.summary.averagePercent === null ? "—" : `${data.summary.averagePercent}%`}
          </Text>
        </View>
        <View style={[styles.summaryText, styles.summaryCount]}>
          <Text variant="bodyStrong">{data.summary.count === 0 ? "No published results" : `${data.summary.count} ${data.summary.count === 1 ? "result" : "results"}`}</Text>
          {from && <Text variant="caption" tone="muted" style={styles.endText}>{shortDate(from, crossesYear)} – {shortDate(through, crossesYear)}</Text>}
        </View>
      </View>
      {published.length > 0 && <ResultsChart items={published} />}
    </View>
  );
}

function ResultRow({ item, name, onPress }: { item: ResultItem; name: string; onPress: () => void }) {
  const { colors } = useTheme();
  const tint = item.kind === "exam"
    ? { background: colors.scheme === "dark" ? "#151526" : "#ECEBFA", foreground: colors.scheme === "dark" ? "#C3CAFF" : "#47488E" }
    : colors.status.success;
  const date = shortDate(item.date);
  const score = item.status === "published" ? `${points(item.total)} / ${points(item.maxScore)}` : null;
  const status = item.status === "published" ? `${Math.round(item.percentage)}%` : "Awaiting result";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[item.title, itemType(item), name, date, score, status, item.status === "published" && item.correctedAt ? "Corrected" : null].filter(Boolean).join(", ")}
      onPress={onPress}
      style={({ pressed }) => [styles.row, { borderColor: colors.hairline, backgroundColor: pressed ? colors.surface : colors.background }]}
    >
      <View style={[styles.tile, { backgroundColor: tint.background }]}>
        <Icon name={item.kind === "exam" ? "clock-01" : "file-edit"} size={19} color={tint.foreground} />
      </View>
      <View style={styles.rowTitle}>
        <Text variant="bodyStrong">{item.title}</Text>
        <Text variant="caption" tone="muted">{name} · {date}{item.status === "published" && item.correctedAt ? " · Corrected" : ""}</Text>
      </View>
      <View style={styles.rowScore}>
        {score && <Text variant="bodyStrong" style={styles.endText}>{score}</Text>}
        <Text variant="caption" tone="muted" style={styles.endText}>{status}</Text>
      </View>
      <Icon name="chevron-right" size={14} color={colors.mutedForeground} />
    </Pressable>
  );
}

function ResultDetail({ item, academy, timeZone, close, error, refresh, refreshing, workDisabled, onOpenWork }: {
  item: ResultItem;
  academy: ResultAcademy;
  timeZone: string;
  close: () => void;
  error: ReactNode;
  refresh: () => void;
  refreshing: boolean;
  workDisabled: boolean;
  onOpenWork?: () => void;
}) {
  const { colors } = useTheme();
  const hour12 = useHour12();
  return (
    <>
      <BackHeader label="Results" onPress={close} />
      <ScrollView refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} colors={[colors.primary]} />}>
        {error && <View style={styles.inset}>{error}</View>}
        {item.kind === "exam" ? <ExamHero academy={academy.name} title={item.title} status={item.submittedAt ? "Submitted" : "Exam"} live={false} /> : (
          <View style={[styles.inset, styles.detailHeading]}>
            <Text variant="caption" tone="muted">{academy.name}</Text>
            <Text variant="title">{item.title}</Text>
            <Text variant="label" tone="muted">{itemType(item)}</Text>
          </View>
        )}
        {item.status === "published" ? (
          <ResultRing
            ratio={item.percentage / 100}
            percent={Math.round(item.percentage)}
            total={points(item.total)}
            max={points(item.maxScore)}
            corrected={item.correctedAt ? `Corrected ${recordDateTime(item.correctedAt, timeZone, hour12)}` : undefined}
            onRefresh={refresh}
          />
        ) : <Text variant="title" style={styles.pending}>Awaiting result</Text>}
        {item.submittedAt && <FactRow top icon="checkmark-circle-02" label="Submitted" value={recordDateTime(item.submittedAt, timeZone, hour12)} />}
        {item.status === "published" && <FactRow top icon="calendar-clock" label="Published" value={recordDateTime(item.publishedAt, timeZone, hour12)} />}
        {item.status === "published" && item.feedback && (
          <View style={[styles.inset, styles.feedback, { borderColor: colors.hairline }]}>
            <Text variant="bodyStrong">Feedback</Text>
            <Text>{item.feedback}</Text>
          </View>
        )}
        {item.review === "released" && <FactRow top icon="book-open-01" label="Exam review available" />}
        {item.review === "locked" && <FactRow top icon="lock-password" label="Exam review locked" />}
        {item.review === "unavailable" && academy.access === "active" && <FactRow top icon="lock-password" label="Exam review unavailable" />}
        {academy.access === "suspended" && (
          <View style={styles.inset}>
            <InlineFeedback title="Online access suspended" message={`Contact ${academy.name} to restore access.`} icon="lock-password" />
          </View>
        )}
      </ScrollView>
      <Footer>
        <FooterButton label={onOpenWork ? `Open ${itemType(item).toLowerCase()}` : "Back to Results"} onPress={onOpenWork ?? close} disabled={!!onOpenWork && workDisabled} />
      </Footer>
    </>
  );
}

function ResultsSkeleton() {
  return (
    <View accessibilityRole="progressbar" accessibilityLabel="Loading results" accessible style={[styles.inset, styles.skeleton]}>
      <View style={styles.summaryLine}>
        <SkeletonBlock width="27%" height={41} />
        <SkeletonBlock width="32%" height={30} />
      </View>
      <SkeletonBlock height={132} />
      {[1, 2, 3].map((id) => <SkeletonBlock key={id} height={46} />)}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  inset: { marginHorizontal: LAYOUT.screenInset },
  filters: { marginHorizontal: LAYOUT.screenInset, flexDirection: "row", paddingHorizontal: 4, paddingVertical: Platform.OS === "ios" ? 6 : 4, marginBottom: 8 },
  filterTrack: { ...StyleSheet.absoluteFill, marginVertical: Platform.OS === "ios" ? 2 : 0, borderRadius: RADII.md },
  filter: { flex: 1, minHeight: Platform.OS === "ios" ? 32 : LAYOUT.minTapTarget, justifyContent: "center", alignItems: "center", borderRadius: RADII.sm, paddingHorizontal: 2 },
  filterText: { textAlign: "center" },
  summary: { paddingTop: 10, paddingBottom: 13, gap: 5 },
  summaryLine: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", gap: 8 },
  summaryText: { flexShrink: 1 },
  summaryCount: { alignItems: "flex-end" },
  bigScore: { fontSize: 36, lineHeight: 44, letterSpacing: -1 },
  endText: { textAlign: "right", fontVariant: ["tabular-nums"] },
  recent: { paddingHorizontal: LAYOUT.screenInset, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 15, paddingBottom: 6 },
  row: {
    minHeight: 65, paddingHorizontal: LAYOUT.screenInset, paddingVertical: 9, flexDirection: "row",
    alignItems: "center", borderBottomWidth: StyleSheet.hairlineWidth, gap: 9,
  },
  tile: { width: 36, height: 38, borderRadius: RADII.sm, alignItems: "center", justifyContent: "center" },
  rowTitle: { flex: 1 },
  rowScore: { maxWidth: "35%", alignItems: "flex-end" },
  detailHeading: { paddingVertical: 22, gap: 4 },
  feedback: { paddingVertical: 14, gap: 5, borderTopWidth: StyleSheet.hairlineWidth },
  pending: { textAlign: "center", paddingVertical: 37, marginHorizontal: LAYOUT.screenInset },
  skeleton: { paddingTop: 12, gap: 14 },
});
