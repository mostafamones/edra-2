import { useIsFocused } from "@react-navigation/native";
import { useCallback, useLayoutEffect, useState } from "react";
import { FlatList, Pressable, RefreshControl, StyleSheet, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  ATTENDANCE_STATUSES, type AttendanceHistory, type AttendanceRow,
  type AttendanceService, type AttendanceStatus, type ClassTarget,
} from "../../api/attendance.ts";
import type { AccountScope } from "../../core/scope.ts";
import { Button, EmptyState, Hairline, Icon, LAYOUT, LoadingState, RADII, SPACING, Text, useTheme } from "../../design";
import { useHour12 } from "../../services.tsx";
import type { HomeContext, HomeNavigation } from "../home/seams.ts";
import { RecordsHeader, type RecordsPeriod } from "../records/RecordsHeader.tsx";
import { ClassSheet } from "./ClassSheet.tsx";
import { AttendanceError, Mark, SuspendedAttendance } from "./Feedback.tsx";
import { classDate, classHistory, chronological, MARKS } from "./present.ts";
import { attendanceAcademies, classAcademy, classReadKey, historyReadKey } from "./read.ts";
import { useRead } from "./useRead.ts";

type OpenLesson = NonNullable<HomeNavigation["openLesson"]>;
type Props = Readonly<{
  context: HomeContext;
  academyId: string | null;
  service: AttendanceService;
  close: () => void;
  openLesson: OpenLesson;
  initialClass?: Parameters<NonNullable<HomeNavigation["openClass"]>>[0];
}>;

export function AttendanceScreen({ context, academyId, service, close, openLesson, initialClass }: Props) {
  const { scope, refreshCount, shell: { reloadAcademies } } = context;
  const academies = attendanceAcademies(context.academies);
  const [selection, setSelection] = useState(initialClass?.academyId ?? academyId);
  const selected = academies.some((academy) => academy.id === selection) ? selection
    : academies.length === 1 ? academies[0]!.id : null;
  const [period, setPeriod] = useState<RecordsPeriod>("30_days");
  const [status, setStatus] = useState<AttendanceStatus | null>(null);
  const [opened, setOpened] = useState<{ scope: AccountScope; target: ClassTarget } | null>(
    () => initialClass ? { scope, target: initialClass } : null,
  );
  const candidate = scope.isActive && opened?.scope === scope ? opened.target : null;
  const targetAcademy = classAcademy(context.academies, candidate);
  const target = targetAcademy ? candidate : null;
  const focused = useIsFocused();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  useLayoutEffect(() => {
    if (opened && !target) setOpened(null);
  }, [opened, target]);

  const historyKey = historyReadKey(context.academies, selected, period, status);
  const detailKey = target && targetAcademy ? classReadKey(target, targetAcademy) : null;
  const loadHistory = useCallback((signal: AbortSignal) =>
    service.history({ scope, academyId: selected, period, signal }), [service, scope, selected, period]);
  const loadDetail = useCallback((signal: AbortSignal) =>
    target ? service.detail({ scope, ...target, signal }) : Promise.resolve({ ok: false, error: "not_found" } as const),
  [service, scope, target]);
  const history = useRead(scope, historyKey, loadHistory, focused && academies.length > 0, refreshCount, reloadAcademies);
  const detail = useRead(scope, detailKey, loadDetail, focused, refreshCount, reloadAcademies);
  const rows = history.data ? classHistory(history.data.items, status) : [];
  const suspended = academies.filter((academy) => academy.access === "suspended" && (selected === null || academy.id === selected));
  const academyFor = (id: string) => academies.find((academy) => academy.id === id);
  const changeStatus = (value: AttendanceStatus | null) => {
    setOpened(null);
    setStatus(value);
  };
  const closeClass = () => {
    setOpened(null);
    if (initialClass) close();
  };
  const openRow = (row: AttendanceRow) => {
    if (scope.isActive && academyFor(row.academyId)) {
      const target = { academyId: row.academyId, sessionId: row.sessionId, scheduleId: null };
      setOpened({ scope, target });
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <RecordsHeader
        title="Attendance" close={close} academies={academies} academyId={selected}
        onAcademyChange={(id) => { setSelection(id); changeStatus(null); }}
        period={period} onPeriodChange={(value) => { setPeriod(value); changeStatus(null); }}
      />
      {history.data && history.error ? (
        <View style={styles.feedback}>
          <AttendanceError kind="attendance" error={history.error} retry={history.retry} refreshFailed />
        </View>
      ) : null}
      <FlatList
        key={historyKey}
        data={rows}
        keyExtractor={(row) => row.sessionId}
        renderItem={({ item }) => <HistoryRow row={item} academy={academyFor(item.academyId)?.name} onPress={() => openRow(item)} />}
        ItemSeparatorComponent={Hairline}
        refreshControl={<RefreshControl refreshing={history.retrying} onRefresh={history.retry} tintColor={colors.primary} colors={[colors.primary]} />}
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, SPACING.lg) }}
        ListHeaderComponent={
          <>
            {suspended.length > 0 ? (
              <View style={styles.feedback}>
                <SuspendedAttendance academy={suspended.map(({ name }) => name).join(", ")} />
              </View>
            ) : null}
            {history.data && history.data.items.length > 0 ? (
              <>
                <Summary history={history.data} status={status} setStatus={changeStatus} open={openRow} />
                <Hairline />
              </>
            ) : null}
            {status || history.data?.items.length ? (
              <View style={styles.historyTitle}>
                <Text variant="section">Class history</Text>
                {status ? <Button variant="ghost" size="sm" label="Clear filter" onPress={() => changeStatus(null)} /> : null}
              </View>
            ) : null}
          </>
        }
        ListEmptyComponent={
          history.error && !history.data ? (
            <View style={styles.feedback}><AttendanceError kind="attendance" error={history.error} retry={history.retry} /></View>
          ) : !history.data && academies.length > 0 ? (
            <LoadingState label="Loading attendance" />
          ) : <EmptyState icon="calendar-clock" title={status ? "No matching classes" : "No attendance recorded"} />
        }
      />
      {target && targetAcademy && detailKey ? (
        <ClassSheet
          readKey={detailKey}
          visible={focused}
          detail={detail.data}
          error={detail.error}
          academy={targetAcademy}
          close={closeClass}
          retry={detail.retry}
          openClass={(sessionId) => setOpened({ scope, target: { academyId: target.academyId, sessionId, scheduleId: null } })}
          openLesson={(lesson) => {
            if (scope.isActive && focused && targetAcademy.access === "active") openLesson(lesson);
          }}
        />
      ) : null}
    </View>
  );
}

function Summary({ history, status, setStatus, open }: {
  history: AttendanceHistory;
  status: AttendanceStatus | null;
  setStatus: (status: AttendanceStatus | null) => void;
  open: (row: AttendanceRow) => void;
}) {
  const { colors } = useTheme();
  const { attended, expected, rate, counts } = history.summary;
  return (
    <View style={styles.summary}>
      <View style={styles.rateRow}>
        <View style={styles.flex}>
          <Text variant="caption" tone="muted">Attendance rate</Text>
          <Text variant="display" style={styles.rate} accessibilityLabel={rate === null ? "Attendance rate unavailable" : `${rate} percent`}>
            {rate === null ? "—" : `${rate}%`}
          </Text>
        </View>
        {rate !== null ? (
          <View style={styles.rateCaption}>
            <Text variant="bodyStrong" style={styles.alignEnd}>{attended} of {expected} attended</Text>
            <Text variant="caption" tone="muted" style={styles.alignEnd}>Mandatory classes</Text>
          </View>
        ) : null}
      </View>
      <Timeline items={history.items} status={status} open={open} />
      <View style={styles.counts}>
        {ATTENDANCE_STATUSES.filter((mark) => counts[mark] > 0).map((mark) => {
          const info = MARKS[mark];
          const chosen = status === mark;
          return (
            <Pressable
              key={mark}
              style={({ pressed }) => [styles.count, (chosen || pressed) && { backgroundColor: colors.status[info.tone].background }]}
              accessibilityRole="button"
              accessibilityLabel={`${info.label}, ${counts[mark]}`}
              accessibilityHint={chosen ? "Clears the history filter" : "Filters class history"}
              accessibilityState={{ selected: chosen }}
              onPress={() => setStatus(chosen ? null : mark)}
            >
              <Text variant="section" accessibilityRole="text" style={{ color: colors.status[info.tone].foreground }}>{counts[mark]}</Text>
              <Text variant="label">{info.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function Timeline({ items, status, open }: {
  items: readonly AttendanceRow[];
  status: AttendanceStatus | null;
  open: (row: AttendanceRow) => void;
}) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const ordered = chronological(items);
  const columns = Math.min(7, Math.max(3, Math.floor((width - 2 * LAYOUT.screenInset) / 46)));
  const gap = SPACING.xxs;
  const cellWidth = `${100 / columns}%` as const;
  return (
    <View style={styles.timeline}>
      <View style={styles.timelineGrid}>
        {ordered.map((row) => {
          const info = MARKS[row.status];
          const palette = colors.status[info.tone];
          const filtered = status !== null && status !== row.status;
          return (
            <View key={row.sessionId} style={{ width: cellWidth, padding: gap / 2 }}>
              <Pressable
                style={({ pressed }) => [
                  styles.marker,
                  { backgroundColor: colors.scheme === "dark" ? palette.indicator : palette.background },
                  (filtered || pressed) && styles.dimmed,
                ]}
                accessibilityRole="button"
                accessibilityLabel={`${classDate(row.startsAt).longDate}, ${row.title}, ${info.label}`}
                onPress={() => open(row)}
              >
                <Icon name={info.icon} size={15} color={colors.scheme === "dark" ? colors.background : palette.foreground} />
              </Pressable>
            </View>
          );
        })}
      </View>
      <View style={styles.dateLegend}>
        <Text variant="overline" tone="muted">{classDate(ordered[0]!.startsAt).date}</Text>
        {ordered.length > 1 ? <Text variant="overline" tone="muted">{classDate(ordered[ordered.length - 1]!.startsAt).date}</Text> : null}
      </View>
    </View>
  );
}

function HistoryRow({ row, academy, onPress }: { row: AttendanceRow; academy?: string; onPress: () => void }) {
  const { colors } = useTheme();
  const hour12 = useHour12();
  const date = classDate(row.startsAt, hour12);
  return (
    <Pressable
      style={({ pressed }) => [styles.historyRow, pressed && { backgroundColor: colors.surfaceMuted }]}
      accessibilityRole="button"
      onPress={onPress}
    >
      <View style={styles.dateColumn}>
        <Text variant="bodyStrong" style={styles.lineTight}>{date.day}</Text>
        <Text variant="overline" tone="muted">{date.month}</Text>
      </View>
      <View style={styles.flex}>
        <Text variant="bodyStrong">{row.title}</Text>
        <Text variant="caption" tone="muted">{[academy, date.time].filter(Boolean).join(" · ")}</Text>
        {row.replacementFor.length > 0 || row.madeUp ? (
          <View style={styles.linkLine}>
            <Icon name="link-01" size={14} color={colors.mutedForeground} />
            <Text variant="caption" style={styles.flex}>
              {row.replacementFor.length > 0 ? `Replacement for ${row.replacementFor.map((start) => classDate(start).date).join(", ")}` : "Make-up recorded"}
            </Text>
          </View>
        ) : null}
      </View>
      <Mark status={row.status} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  feedback: { paddingHorizontal: LAYOUT.screenInset, paddingBottom: SPACING.sm },
  summary: { paddingHorizontal: LAYOUT.screenInset, paddingBottom: SPACING.md, gap: SPACING.md },
  rateRow: { flexDirection: "row", alignItems: "center", gap: SPACING.md },
  rate: { fontSize: 41, lineHeight: 47, letterSpacing: -1.6 },
  rateCaption: { flexShrink: 1, alignItems: "flex-end" },
  alignEnd: { textAlign: "right" },
  timeline: { gap: SPACING.xxs },
  timelineGrid: { flexDirection: "row", flexWrap: "wrap", marginHorizontal: -2 },
  marker: { alignItems: "center", justifyContent: "center", minHeight: 30, borderRadius: RADII.xs },
  dimmed: { opacity: 0.35 },
  dateLegend: { flexDirection: "row", justifyContent: "space-between" },
  counts: { flexDirection: "row", justifyContent: "space-around", flexWrap: "wrap", gap: SPACING.xxs },
  count: { alignItems: "center", borderRadius: RADII.sm, minWidth: 62, paddingHorizontal: SPACING.xs, paddingVertical: SPACING.xxs },
  historyTitle: { minHeight: 44, flexDirection: "row", justifyContent: "space-between", alignItems: "center",
    paddingHorizontal: LAYOUT.screenInset, paddingVertical: SPACING.xs, gap: SPACING.xs },
  historyRow: { flexDirection: "row", alignItems: "center", minHeight: LAYOUT.rowMinHeight, paddingHorizontal: LAYOUT.screenInset,
    paddingVertical: SPACING.sm, gap: SPACING.sm },
  dateColumn: { minWidth: 34, alignItems: "center" },
  lineTight: { lineHeight: 18 },
  linkLine: { flexDirection: "row", alignItems: "center", gap: SPACING.xxs },
});
