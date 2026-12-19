import { useEffect, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import type { LessonRow, LessonScope, LessonsService, LibraryAcademy, UnitSummary } from "../../api/studentLessons.ts";
import {
  ArtworkBanner,
  Button,
  Hairline,
  Icon,
  InlineFeedback,
  LAYOUT,
  LabeledSwitch,
  RADII,
  SPACING,
  SkeletonBlock,
  Text,
  useTheme,
  type IconName,
} from "../../design/index.ts";
import { useHour12, useModel, useServices } from "../../services.tsx";
import { ContextualSearchField } from "../search/ContextualSearchField.tsx";
import { useAnnounce } from "../registration/hooks.ts";
import { AcademiesSheet, AcademySelector, AccountSheet, HomeFrame, HomeHeader, HOME_INSET, Wordmark } from "../home/HomeChrome.tsx";
import type { HomeContext } from "../home/seams.ts";
import { sameSelection, selectionLabel } from "../home/selection.ts";
import type { LessonTarget, UnitTarget } from "./destinations.ts";
import { canOpenLesson, groupBody, lessonStatus, lessonTarget, unitProgress, unitTarget } from "./library.ts";
import { LessonsModel } from "./lessonsModel.ts";
import { LESSONS_MESSAGES } from "./messages.ts";

export type LibraryHostProps = {
  context: HomeContext;
  service: LessonsService;
  /** The unit page; rows have no press action while it is unbound. */
  openUnit?: (target: UnitTarget) => void;
  /** The lesson page; standalone lessons have no press action while it is unbound. */
  openLesson?: (target: LessonTarget) => void;
};

/**
 * The Lessons tab's root: the shared academy selector and avatar, the Lessons title with Show all, and the
 * library grouped by academy (units with artwork and progress, and lessons placed at a program root) in
 * Home's selection. One `LessonsModel` per tab mount, which is per account.
 */
export function LibraryHost({ context, service, openUnit, openLesson }: LibraryHostProps) {
  const [model] = useState(() => new LessonsModel({ service, scope: context.scope, selection: context.selection }));
  useEffect(() => {
    model.start();
    return () => model.dispose();
  }, [model]);
  useEffect(() => model.setContext(context.selection, context.refreshCount), [model, context.selection, context.refreshCount]);
  return <LibraryView model={model} context={context} openUnit={openUnit} openLesson={openLesson} />;
}

function LibraryView({ model, context, openUnit, openLesson }: { model: LessonsModel; context: HomeContext; openUnit?: LibraryHostProps["openUnit"]; openLesson?: LibraryHostProps["openLesson"] }) {
  const state = useModel(model);
  const { searchHistory, preferences } = useServices();
  const saveHistory = useModel(preferences).value.saveRecentSearches;
  const [query, setQuery] = useState("");
  const { shell } = context;
  useAnnounce(state.phase === "failed" || state.phase === "blocked" ? state.error : state.refreshError);
  const grouped = context.selection.kind === "all";
  if (!sameSelection(state.selection, context.selection)) return <LibrarySkeleton />;

  const needle = query.trim().toLowerCase();
  const filteredGroups =
    state.phase === "ready" && needle
      ? state.groups.map((group) =>
          group.status === "ok"
            ? { ...group, entries: group.entries.filter((entry) => entry.title.toLowerCase().includes(needle)) }
            : group,
        )
      : state.groups;
  const hasSearchMatch = !needle || filteredGroups.some((g) => g.status !== "ok" || g.entries.length > 0);
  const handleOpenUnit = openUnit
    ? (target: UnitTarget, academyName: string) => {
        void searchHistory.recordViewed({ itemType: "unit", itemId: target.unitId, academyId: target.academyId, title: target.title, academyName, unitId: target.unitId }, saveHistory);
        openUnit(target);
      }
    : undefined;
  const handleOpenLesson = openLesson
    ? (target: LessonTarget, academyName: string) => {
        void searchHistory.recordViewed({ itemType: "lesson", itemId: target.lessonId, academyId: target.academyId, title: target.title, academyName }, saveHistory);
        openLesson(target);
      }
    : undefined;

  return (
    <HomeFrame tabbed refreshing={state.refreshing} onRefresh={state.phase === "ready" ? () => model.refresh() : undefined}>
      <LearningHeader context={context} />
      <View style={styles.titleRow}>
        <Text variant="display" accessibilityRole="header" style={styles.title}>
          {LESSONS_MESSAGES.title}
        </Text>
        <LabeledSwitch label={LESSONS_MESSAGES.showAll} value={state.show === "all"} disabled={state.phase === "blocked"}
          onValueChange={(all) => model.setShow(all ? "all" : "mine")} />
      </View>
      {state.phase === "ready" ? (
        <ContextualSearchField
          value={query}
          onChangeText={setQuery}
          placeholder="Search lessons"
          accessibilityLabel="Search lessons"
        />
      ) : null}
      {state.refreshError ? <InlineFeedback tone="warning" title={state.refreshError} actionLabel={LESSONS_MESSAGES.retry} onAction={() => model.refresh()} /> : null}

      {state.phase === "loading" ? <LibrarySkeleton /> : null}
      {state.phase === "failed" ? <InlineFeedback tone="danger" title={state.error ?? LESSONS_MESSAGES.loadFailed} actionLabel={LESSONS_MESSAGES.retry} onAction={() => model.retry(shell.reloadAcademies)} /> : null}
      {state.phase === "blocked" ? <InlineFeedback tone="warning" title={state.error ?? ""} actionLabel="Sign out" onAction={shell.signOut} /> : null}
      {state.phase === "ready" && needle && !hasSearchMatch ? (
        <View style={styles.group}>
          <Text variant="section" accessibilityRole="header">
            No matching lessons
          </Text>
          <View style={styles.titleRow}>
            <Button label="Clear search" variant="secondary" size="sm" onPress={() => setQuery("")} />
            {state.show === "mine" ? <Button label={LESSONS_MESSAGES.showAll} variant="primary" size="sm" onPress={() => model.setShow("all")} /> : null}
          </View>
        </View>
      ) : null}
      {state.phase === "ready" && hasSearchMatch
        ? filteredGroups
            .filter((group) => !needle || group.status !== "ok" || group.entries.length > 0)
            .map((group) => (
              <AcademyGroup
                key={group.id}
                group={group}
                show={state.show}
                heading={grouped}
                retrying={state.retrying.has(group.id)}
                onRetry={() => model.retryAcademy(group.id)}
                onShowAll={() => model.setShow("all")}
                openUnit={handleOpenUnit ? (target) => handleOpenUnit(target, group.name) : undefined}
                openLesson={handleOpenLesson ? (target) => handleOpenLesson(target, group.name) : undefined}
              />
            ))
        : null}
    </HomeFrame>
  );
}

export function LearningHeader({ context, onSelectionChange }: { context: HomeContext; onSelectionChange?: () => void }) {
  const [choosing, setChoosing] = useState(false);
  const [account, setAccount] = useState(false);
  const label = selectionLabel(context.selection, context.academies);
  const { shell } = context;
  return (
    <>
      <HomeHeader
        leading={label ? <AcademySelector label={label} onPress={() => setChoosing(true)} /> : <Wordmark />}
        preferredName={shell.preferredName}
        avatarUrl={shell.avatarUrl}
        onOpenAccount={shell.openProfile ?? (() => setAccount(true))}
      />
      <AcademiesSheet
        visible={choosing}
        onClose={() => setChoosing(false)}
        academies={context.academies}
        selection={context.selection}
        offersAll={shell.offersAll}
        onSelect={(selection) => {
          if (!context.selection || !sameSelection(selection, context.selection)) onSelectionChange?.();
          shell.select(selection);
        }}
        onScan={shell.openScanner}
        onPaste={shell.openPaste}
      />
      <AccountSheet visible={account} onClose={() => setAccount(false)} onSignOut={shell.signOut} />
    </>
  );
}

type GroupProps = {
  group: LibraryAcademy;
  show: LessonScope;
  /** All academies: each academy gets its own heading. */
  heading: boolean;
  retrying: boolean;
  onRetry: () => void;
  onShowAll: () => void;
  openUnit?: (target: UnitTarget) => void;
  openLesson?: (target: LessonTarget) => void;
};

function AcademyGroup({ group, show, heading, retrying, onRetry, onShowAll, openUnit, openLesson }: GroupProps) {
  const body = groupBody(group, show);
  return (
    <View style={styles.group}>
      {heading ? (
        <Text variant="section" accessibilityRole="header">
          {group.name}
        </Text>
      ) : null}
      {body.kind === "entries" ? (
        <View style={styles.bleed}>
          {body.entries.map((entry, index) => {
            const divider = index < body.entries.length - 1;
            return entry.kind === "unit" ? (
              <UnitRow key={entry.id} unit={entry} divider={divider} onPress={openUnit ? () => openUnit(unitTarget(group.id, entry, show)) : undefined} />
            ) : (
              <LessonEntry
                key={entry.id}
                lesson={entry}
                academyName={group.name}
                divider={divider}
                onPress={openLesson && canOpenLesson(entry) ? () => openLesson(lessonTarget(group.id, entry)) : undefined}
              />
            );
          })}
        </View>
      ) : null}
      {body.kind === "entries" && body.truncated ? (
        <Text variant="caption" tone="muted">
          {LESSONS_MESSAGES.truncated}
        </Text>
      ) : null}
      {body.kind === "empty" ? <EmptyGroup title={body.title} onShowAll={body.broaden ? onShowAll : undefined} /> : null}
      {body.kind === "unavailable" ? <StatusLine icon={body.tone === "danger" ? "lock-password" : "information-circle"} tone={body.tone} title={body.title} message={body.message} /> : null}
      {body.kind === "failed" ? (
        <InlineFeedback tone="danger" title={body.title} actionLabel={retrying ? undefined : LESSONS_MESSAGES.retry} onAction={retrying ? undefined : onRetry} />
      ) : null}
    </View>
  );
}

const TILE = 64;

function RowFrame({ onPress, accessibilityLabel, divider, children }: { onPress?: () => void; accessibilityLabel: string; divider: boolean; children: ReactNode }) {
  const { colors } = useTheme();
  const content = (
    <View style={styles.row}>
      {children}
      {onPress ? <Icon name="chevron-right" size={18} color={colors.mutedForeground} /> : null}
    </View>
  );
  return (
    <View>
      {onPress ? (
        <Pressable
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel}
          style={({ pressed }) => [styles.pressable, pressed ? { backgroundColor: colors.surfaceMuted } : null]}
        >
          {content}
        </Pressable>
      ) : (
        <View accessible accessibilityLabel={accessibilityLabel} style={styles.pressable}>
          {content}
        </View>
      )}
      {divider ? <Hairline /> : null}
    </View>
  );
}

function UnitRow({ unit, divider, onPress }: { unit: UnitSummary; divider: boolean; onPress?: () => void }) {
  const progress = unitProgress(unit.lessons);
  return (
    <RowFrame onPress={onPress} accessibilityLabel={`${unit.title}, ${progress.label}`} divider={divider}>
      <ArtworkBanner artwork={unit.artwork?.id} color={unit.artwork?.color} variant="tile" style={styles.tile} />
      <View style={styles.body}>
        <Text variant="bodyStrong" numberOfLines={2}>
          {unit.title}
        </Text>
        <Text variant="caption" tone="muted" numberOfLines={2}>
          {progress.label}
        </Text>
        {progress.fraction !== null ? <ProgressBar fraction={progress.fraction} /> : null}
      </View>
    </RowFrame>
  );
}

function LessonEntry({ lesson, academyName, divider, onPress }: { lesson: LessonRow; academyName: string; divider: boolean; onPress?: () => void }) {
  const { colors } = useTheme();
  const hour12 = useHour12();
  const status = lessonStatus(lesson, academyName, undefined, hour12);
  const palette = colors.status[status.tone];
  const tint = status.tone === "neutral" ? colors.mutedForeground : palette.foreground;
  return (
    <RowFrame onPress={onPress} accessibilityLabel={[lesson.title, status.label, status.detail].filter(Boolean).join(", ")} divider={divider}>
      <ArtworkBanner artwork={lesson.artwork?.id} color={lesson.artwork?.color} variant="tile" style={styles.tile} />
      <View style={styles.body}>
        <Text variant="bodyStrong" numberOfLines={2}>
          {lesson.title}
        </Text>
        {status.detail ? (
          <Text variant="caption" tone="muted" numberOfLines={2}>
            {status.detail}
          </Text>
        ) : null}
      </View>
      <View style={styles.state}>
        <Icon name={status.icon} size={16} color={tint} />
        <Text variant="label" style={{ color: tint }}>
          {status.label}
        </Text>
      </View>
    </RowFrame>
  );
}

export function ProgressBar({ fraction, width = 128 }: { fraction: number; width?: number | `${number}%` }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.track, { width, backgroundColor: colors.surfaceMuted }]} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <View style={[styles.fill, { backgroundColor: colors.primary, width: `${Math.round(Math.min(1, Math.max(0, fraction)) * 100)}%` }]} />
    </View>
  );
}

function EmptyGroup({ title, onShowAll }: { title: string; onShowAll?: () => void }) {
  const { colors } = useTheme();
  return (
    <View style={styles.empty}>
      <View style={[styles.emptyIcon, { backgroundColor: colors.surfaceMuted }]}>
        <Icon name="book-open-01" size={20} color={colors.mutedForeground} />
      </View>
      <Text variant="bodyStrong" style={styles.emptyText}>
        {title}
      </Text>
      {onShowAll ? (
        <Pressable onPress={onShowAll} accessibilityRole="button" hitSlop={8} style={styles.emptyAction}>
          <Text variant="label" tone="primary">
            {LESSONS_MESSAGES.showAll}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** A status line with its icon and text, never colour alone. */
export function StatusLine({ icon, tone, title, message }: { icon: IconName; tone: "info" | "danger"; title: string; message?: string }) {
  const { colors } = useTheme();
  const palette = colors.status[tone];
  return (
    <View style={styles.status} accessible accessibilityRole={tone === "danger" ? "alert" : "summary"} accessibilityLabel={message ? `${title}. ${message}` : title}>
      <View style={[styles.statusIcon, { backgroundColor: palette.background }]}>
        <Icon name={icon} size={20} color={palette.foreground} />
      </View>
      <View style={styles.statusText}>
        <Text variant="bodyStrong">{title}</Text>
        {message ? (
          <Text variant="body" tone="muted">
            {message}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/** Layout-matched placeholders: a heading and four artwork rows. */
function LibrarySkeleton() {
  return (
    <View style={styles.group} accessible accessibilityLabel={LESSONS_MESSAGES.loading}>
      <SkeletonBlock height={22} width="45%" />
      {[0, 1, 2, 3].map((row) => (
        <View key={row} style={styles.skeletonRow}>
          <SkeletonBlock height={TILE} width={TILE} />
          <View style={styles.body}>
            <SkeletonBlock height={16} width="60%" />
            <SkeletonBlock height={12} width="75%" />
            <SkeletonBlock height={4} width={128} />
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  titleRow: { flexDirection: "row", alignItems: "center", gap: SPACING.sm, flexWrap: "wrap" },
  title: { flex: 1, minWidth: 140 },
  group: { gap: SPACING.sm },
  bleed: { marginHorizontal: -HOME_INSET },
  pressable: { minHeight: LAYOUT.rowMinHeight, paddingHorizontal: HOME_INSET, paddingVertical: SPACING.sm, justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: SPACING.sm },
  tile: { width: TILE, borderRadius: RADII.md },
  body: { flex: 1, minWidth: 0, gap: SPACING.xxs },
  state: { flexDirection: "row", alignItems: "center", gap: SPACING.xxs, flexShrink: 0 },
  track: { height: 4, width: 128, maxWidth: "100%", borderRadius: RADII.pill, overflow: "hidden", marginTop: SPACING.xxs },
  fill: { height: "100%", borderRadius: RADII.pill },
  empty: { alignItems: "center", gap: SPACING.xs, paddingVertical: SPACING.lg },
  emptyIcon: { width: 44, height: 44, borderRadius: RADII.pill, alignItems: "center", justifyContent: "center" },
  emptyText: { textAlign: "center" },
  emptyAction: { minHeight: LAYOUT.minTapTarget, justifyContent: "center", paddingHorizontal: SPACING.sm },
  status: { flexDirection: "row", alignItems: "center", gap: SPACING.sm },
  statusIcon: { width: 40, height: 40, borderRadius: RADII.sm, alignItems: "center", justifyContent: "center" },
  statusText: { flex: 1, gap: 2 },
  skeletonRow: { flexDirection: "row", alignItems: "center", gap: SPACING.sm },
});
