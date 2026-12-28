import { requireNativeView, requireOptionalNativeModule } from "expo";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { ActivityIndicator, FlatList, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, View, type ViewProps } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { CurriculumArtwork, LessonRow, LessonScope, LessonsService, LibraryAcademy, UnitNode, UnitPage, UnitSummary } from "../../api/studentLessons.ts";
import {
  ArtworkBanner,
  Button,
  FilterChip,
  FilterPill,
  Hairline,
  Icon,
  InlineFeedback,
  LAYOUT,
  RADII,
  SPACING,
  SkeletonBlock,
  Text,
  useTheme,
  type FilterPillItem,
  type IconName,
} from "../../design/index.ts";
import { useHour12, useModel, useServices } from "../../services.tsx";
import { ContextualSearchField } from "../search/ContextualSearchField.tsx";
import { useAnnounce } from "../registration/hooks.ts";
import { AcademiesSheet, AcademySelector, AccountSheet, Avatar, HomeHeader, HOME_INSET, Wordmark } from "../home/HomeChrome.tsx";
import type { HomeContext } from "../home/seams.ts";
import { ALL_ACADEMIES, academySelection, sameSelection, selectionLabel } from "../home/selection.ts";
import type { LessonTarget, UnitTarget } from "./destinations.ts";
import { canOpenLesson, groupBody, isExpiredIncomplete, lessonStatus, lessonTarget, unitProgress } from "./library.ts";
import { LessonsModel } from "./lessonsModel.ts";
import { LESSONS_MESSAGES, PAGE_MESSAGES } from "./messages.ts";
import { useOptionalLessonPages } from "./pagesContext.tsx";
import { unitRows, type UnitRowItem } from "./unitPage.ts";

export type LessonFilterMode = "active" | "expired";

export type LibraryHostProps = {
  context: HomeContext;
  service: LessonsService;
  /** Kept for compatibility with search/deep-links; library units expand inline instead of pushing a page. */
  openUnit?: (target: UnitTarget) => void;
  /** The lesson page; lessons open directly when tapped. */
  openLesson?: (target: LessonTarget) => void;
};

type UnitCacheEntry =
  | { status: "loading" }
  | { status: "ready"; detail: UnitPage }
  | { status: "failed" };

const StatusBlur = Platform.OS === "ios" && requireOptionalNativeModule("EdraStatusBlur")
  ? requireNativeView<ViewProps & { dark: boolean }>("EdraStatusBlur")
  : null;

function matchesLessonFilter(lesson: LessonRow, mode: LessonFilterMode): boolean {
  if (mode === "expired") return isExpiredIncomplete(lesson);
  return lesson.state !== "expired";
}

function filterUnitChildren(children: readonly UnitNode[], mode: LessonFilterMode, needle: string): UnitNode[] {
  const out: UnitNode[] = [];
  for (const child of children) {
    if (child.kind === "lesson") {
      const matchesMode = matchesLessonFilter(child, mode);
      const matchesQuery = !needle || child.title.toLowerCase().includes(needle);
      if (matchesMode && matchesQuery) out.push(child);
    } else {
      const nested = filterUnitChildren(child.children, mode, needle);
      if (nested.length > 0) {
        out.push({ ...child, children: nested });
      }
    }
  }
  return out;
}

type FlatRow =
  | { kind: "heading"; key: string; title: string }
  | { kind: "unit"; key: string; academyId: string; academyName: string; academyArtwork: CurriculumArtwork; unit: UnitSummary; divider: boolean }
  | { kind: "lesson"; key: string; academyId: string; academyName: string; academyArtwork: CurriculumArtwork; lesson: LessonRow; divider: boolean }
  | { kind: "truncated"; key: string }
  | { kind: "unavailable"; key: string; tone: "info" | "danger"; title: string; message?: string }
  | { kind: "failed"; key: string; academyId: string; title: string };

/**
 * The Lessons tab's root: Lessons title aligned with the student's avatar, search bar, Liquid Glass
 * academy select menu + divider + Active / Expired glass chips underneath, and a virtualized lazy-loaded
 * list of collapsible courses (units).
 */
export function LibraryHost({ context, service, openLesson }: LibraryHostProps) {
  const [model] = useState(() => new LessonsModel({ service, scope: context.scope, selection: context.selection }));
  useEffect(() => {
    model.start();
    return () => model.dispose();
  }, [model]);
  useEffect(() => model.setContext(context.selection, context.refreshCount), [model, context.selection, context.refreshCount]);
  return <LibraryView model={model} context={context} openLesson={openLesson} />;
}

function LibraryView({ model, context, openLesson }: { model: LessonsModel; context: HomeContext; openLesson?: LibraryHostProps["openLesson"] }) {
  const state = useModel(model);
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { searchHistory, preferences } = useServices();
  const saveHistory = useModel(preferences).value.saveRecentSearches;
  const pages = useOptionalLessonPages();
  const [query, setQuery] = useState("");
  const [filterMode, setFilterMode] = useState<LessonFilterMode>("active");
  const [accountOpen, setAccountOpen] = useState(false);
  const [manualRefreshing, setManualRefreshing] = useState(false);
  useEffect(() => {
    if (manualRefreshing && !state.refreshing) {
      setManualRefreshing(false);
    }
  }, [manualRefreshing, state.refreshing]);
  const [expandedUnits, setExpandedUnits] = useState<ReadonlySet<string>>(() => new Set());
  const [expandedSections, setExpandedSections] = useState<ReadonlySet<string>>(() => new Set());
  const [unitCache, setUnitCache] = useState<Record<string, UnitCacheEntry>>({});
  const { shell } = context;
  const isAndroid = Platform.OS === "android";

  useEffect(() => {
    setUnitCache({});
  }, [context.scope, context.refreshCount]);

  const loadUnit = useCallback(
    (academyId: string, unitId: string) => {
      if (!pages) return;
      const cacheKey = `${academyId}:${unitId}`;
      setUnitCache((prev) => {
        if (prev[cacheKey]?.status === "loading" || prev[cacheKey]?.status === "ready") return prev;
        return { ...prev, [cacheKey]: { status: "loading" } };
      });
      void pages.service
        .unit({ scope: context.scope, academyId, unitId, show: state.show })
        .then((res) => {
          if (!context.scope.isActive) return;
          setUnitCache((prev) => ({
            ...prev,
            [cacheKey]: res.ok ? { status: "ready", detail: res.value } : { status: "failed" },
          }));
          if (res.ok && res.value.expand.length) {
            setExpandedSections((prev) => {
              const next = new Set(prev);
              for (const id of res.value.expand) next.add(id);
              return next;
            });
          }
        })
        .catch(() => {
          if (!context.scope.isActive) return;
          setUnitCache((prev) => ({ ...prev, [cacheKey]: { status: "failed" } }));
        });
    },
    [pages, context.scope, state.show],
  );

  // Lazily prefetch unit contents in the background once the library is ready so Active/Expired
  // filters accurately hide empty units and expansions open instantaneously.
  useEffect(() => {
    if (state.phase !== "ready" || !pages) return;
    for (const group of state.groups) {
      if (group.status !== "ok") continue;
      for (const entry of group.entries) {
        if (entry.kind === "unit") {
          loadUnit(group.id, entry.id);
        }
      }
    }
  }, [state.phase, state.groups, pages, loadUnit]);

  const toggleUnit = useCallback(
    (academyId: string, unit: UnitSummary) => {
      const key = `${academyId}:${unit.id}`;
      setExpandedUnits((prev) => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      });
      loadUnit(academyId, unit.id);
    },
    [loadUnit],
  );

  const toggleSection = useCallback((sectionId: string) => {
    setExpandedSections((prev) => {
      const next = new Set(prev);
      if (next.has(sectionId)) next.delete(sectionId);
      else next.add(sectionId);
      return next;
    });
  }, []);

  useAnnounce(state.phase === "failed" || state.phase === "blocked" ? state.error : state.refreshError);
  const grouped = context.selection.kind === "all";
  const academyLabel = selectionLabel(context.selection, context.academies) ?? "Academies";
  const needle = query.trim().toLowerCase();

  const academyItems: FilterPillItem[] = useMemo(
    () => [
      ...(shell.offersAll
        ? [{ key: "all", title: "All academies", icon: "home-07" as const, checked: sameSelection(context.selection, ALL_ACADEMIES), onPress: () => shell.select(ALL_ACADEMIES) }]
        : []),
      ...context.academies.map((a) => ({
        key: a.id,
        title: a.name,
        icon: "school-01" as const,
        checked: sameSelection(context.selection, academySelection(a.id)),
        onPress: () => shell.select(academySelection(a.id)),
      })),
    ],
    [context.academies, context.selection, shell],
  );

  const flatRows: FlatRow[] = useMemo(() => {
    if (state.phase !== "ready" || !sameSelection(state.selection, context.selection)) return [];
    const items: FlatRow[] = [];
    for (const group of state.groups) {
      const body = groupBody(group, state.show);
      if (body.kind === "unavailable") {
        if (grouped) items.push({ kind: "heading", key: `h:${group.id}`, title: group.name });
        items.push({ kind: "unavailable", key: `u:${group.id}`, tone: body.tone, title: body.title, message: body.message });
        continue;
      }
      if (body.kind === "failed") {
        if (grouped) items.push({ kind: "heading", key: `h:${group.id}`, title: group.name });
        items.push({ kind: "failed", key: `f:${group.id}`, academyId: group.id, title: body.title });
        continue;
      }
      if (body.kind !== "entries") continue;

      const visibleEntries = body.entries.filter((entry) => {
        if (entry.kind === "lesson") {
          return matchesLessonFilter(entry, filterMode) && (!needle || entry.title.toLowerCase().includes(needle));
        }
        const cacheKey = `${group.id}:${entry.id}`;
        const cached = unitCache[cacheKey];
        if (filterMode === "expired") {
          if (entry.lessons.completed >= entry.lessons.total) return false;
          if (cached?.status === "ready") {
            return filterUnitChildren(cached.detail.children, "expired", needle).length > 0;
          }
          return !needle || entry.title.toLowerCase().includes(needle);
        }
        // Active mode: once loaded, hide units that only contain expired lessons
        if (cached?.status === "ready") {
          return filterUnitChildren(cached.detail.children, "active", needle).length > 0;
        }
        return !needle || entry.title.toLowerCase().includes(needle);
      });

      if (!visibleEntries.length) continue;
      if (grouped) items.push({ kind: "heading", key: `h:${group.id}`, title: group.name });
      visibleEntries.forEach((entry, index) => {
        const divider = index < visibleEntries.length - 1;
        if (entry.kind === "unit") {
          items.push({
            kind: "unit",
            key: `unit:${group.id}:${entry.id}`,
            academyId: group.id,
            academyName: group.name,
            academyArtwork: group.artwork,
            unit: entry,
            divider,
          });
        } else {
          items.push({
            kind: "lesson",
            key: `lesson:${group.id}:${entry.id}`,
            academyId: group.id,
            academyName: group.name,
            academyArtwork: group.artwork,
            lesson: entry,
            divider,
          });
        }
      });
      if (body.truncated) items.push({ kind: "truncated", key: `t:${group.id}` });
    }
    return items;
  }, [state.phase, state.selection, state.groups, state.show, context.selection, grouped, filterMode, needle, unitCache]);

  const handleOpenLesson = useCallback(
    (target: LessonTarget, academyName: string) => {
      if (!openLesson) return;
      void searchHistory.recordViewed({ itemType: "lesson", itemId: target.lessonId, academyId: target.academyId, title: target.title, academyName }, saveHistory);
      openLesson(target);
    },
    [openLesson, searchHistory, saveHistory],
  );

  const selectionSynced = sameSelection(state.selection, context.selection);

  const header = (
    <View style={styles.headerBlock}>
      <View style={styles.titleRow}>
        <Text variant="display" accessibilityRole="header" style={styles.title}>
          {LESSONS_MESSAGES.title}
        </Text>
        <Avatar
          preferredName={shell.preferredName}
          avatarUrl={shell.avatarUrl}
          onPress={shell.openProfile ?? (() => setAccountOpen(true))}
        />
      </View>

      {state.phase !== "blocked" ? (
        <ContextualSearchField
          value={query}
          onChangeText={setQuery}
          placeholder="Search lessons"
          accessibilityLabel="Search lessons"
        />
      ) : null}

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.filterScroll}
        contentContainerStyle={styles.filterRow}
      >
        <FilterPill
          title={academyLabel}
          icon="school-01"
          accessibilityLabel={`${academyLabel}, change academy`}
          items={academyItems}
        />
        <View style={[styles.filterDivider, { backgroundColor: colors.border }]} />
        <FilterChip label="Active" selected={filterMode === "active"} onPress={() => setFilterMode("active")} />
        <FilterChip label="Expired" selected={filterMode === "expired"} onPress={() => setFilterMode("expired")} />
      </ScrollView>

      {state.refreshError ? (
        <InlineFeedback tone="warning" title={state.refreshError} actionLabel={LESSONS_MESSAGES.retry} onAction={() => model.refresh()} />
      ) : null}
      {state.phase === "loading" || !selectionSynced ? <LibrarySkeleton /> : null}
      {state.phase === "failed" ? (
        <InlineFeedback tone="danger" title={state.error ?? LESSONS_MESSAGES.loadFailed} actionLabel={LESSONS_MESSAGES.retry} onAction={() => model.retry(shell.reloadAcademies)} />
      ) : null}
      {state.phase === "blocked" ? (
        <InlineFeedback tone="warning" title={state.error ?? ""} actionLabel="Sign out" onAction={shell.signOut} />
      ) : null}
    </View>
  );

  const empty =
    state.phase === "ready" && selectionSynced ? (
      <View style={styles.empty}>
        <View style={[styles.emptyIcon, { backgroundColor: colors.surfaceMuted }]}>
          <Icon name="book-open-01" size={20} color={colors.mutedForeground} />
        </View>
        <Text variant="bodyStrong" style={styles.emptyText}>
          {needle ? "No matching lessons" : filterMode === "expired" ? "No expired incomplete lessons" : LESSONS_MESSAGES.emptyMine}
        </Text>
        {needle ? (
          <Button label="Clear search" variant="secondary" size="sm" onPress={() => setQuery("")} />
        ) : filterMode === "expired" ? (
          <Button label="Show active lessons" variant="secondary" size="sm" onPress={() => setFilterMode("active")} />
        ) : null}
      </View>
    ) : null;

  return (
    <View collapsable={false} style={[styles.screen, { backgroundColor: colors.background, paddingTop: isAndroid ? insets.top : 0 }]}>
      <FlatList
        data={flatRows}
        keyExtractor={(item) => item.key}
        ListHeaderComponent={header}
        ListEmptyComponent={empty ?? undefined}
        initialNumToRender={10}
        maxToRenderPerBatch={8}
        windowSize={5}
        removeClippedSubviews={Platform.OS === "android"}
        keyboardShouldPersistTaps="handled"
        contentInset={isAndroid ? undefined : { top: insets.top }}
        contentOffset={isAndroid ? undefined : { x: 0, y: -insets.top }}
        scrollIndicatorInsets={isAndroid ? undefined : { top: insets.top }}
        contentInsetAdjustmentBehavior="never"
        automaticallyAdjustContentInsets={false}
        automaticallyAdjustsScrollIndicatorInsets={false}
        contentContainerStyle={[
          styles.listContent,
          {
            paddingTop: SPACING.xs,
            paddingBottom: (isAndroid ? 0 : Math.max(insets.bottom, 84)) + SPACING.xl,
          },
        ]}
        refreshControl={
          state.phase === "ready" ? (
            <RefreshControl
              refreshing={manualRefreshing}
              onRefresh={() => {
                setManualRefreshing(true);
                model.refresh();
              }}
              tintColor={colors.mutedForeground}
              colors={[colors.primary]}
              progressBackgroundColor={colors.surfaceElevated}
            />
          ) : undefined
        }
        renderItem={({ item }) => {
          switch (item.kind) {
            case "heading":
              return (
                <View style={styles.groupHeading}>
                  <Text variant="section" accessibilityRole="header">
                    {item.title}
                  </Text>
                </View>
              );
            case "unit": {
              const cacheKey = `${item.academyId}:${item.unit.id}`;
              return (
                <View style={styles.bleed}>
                  <CollapsibleUnitRow
                    academyId={item.academyId}
                    academyName={item.academyName}
                    academyArtwork={item.academyArtwork}
                    unit={item.unit}
                    expanded={expandedUnits.has(cacheKey)}
                    cache={unitCache[cacheKey]}
                    filterMode={filterMode}
                    needle={needle}
                    expandedSections={expandedSections}
                    divider={item.divider}
                    onToggle={() => toggleUnit(item.academyId, item.unit)}
                    onToggleSection={toggleSection}
                    onRetry={() => loadUnit(item.academyId, item.unit.id)}
                    openLesson={openLesson ? (target) => handleOpenLesson(target, item.academyName) : undefined}
                  />
                </View>
              );
            }
            case "lesson":
              return (
                <View style={styles.bleed}>
                  <LessonEntry
                    lesson={item.lesson}
                    academyName={item.academyName}
                    academyArtwork={item.academyArtwork}
                    divider={item.divider}
                    onPress={openLesson && canOpenLesson(item.lesson) ? () => handleOpenLesson(lessonTarget(item.academyId, item.lesson, item.academyArtwork), item.academyName) : undefined}
                  />
                </View>
              );
            case "truncated":
              return (
                <Text variant="caption" tone="muted" style={styles.truncated}>
                  {LESSONS_MESSAGES.truncated}
                </Text>
              );
            case "unavailable":
              return (
                <View style={styles.statusWrap}>
                  <StatusLine icon={item.tone === "danger" ? "lock-password" : "information-circle"} tone={item.tone} title={item.title} message={item.message} />
                </View>
              );
            case "failed":
              return (
                <View style={styles.statusWrap}>
                  <InlineFeedback
                    tone="danger"
                    title={item.title}
                    actionLabel={state.retrying.has(item.academyId) ? undefined : LESSONS_MESSAGES.retry}
                    onAction={state.retrying.has(item.academyId) ? undefined : () => model.retryAcademy(item.academyId)}
                  />
                </View>
              );
          }
        }}
      />
      {StatusBlur && insets.top > 0 ? (
        <StatusBlur pointerEvents="none" dark={colors.scheme === "dark"} style={[styles.statusBlur, { height: insets.top }]} />
      ) : null}
      <AccountSheet visible={accountOpen} onClose={() => setAccountOpen(false)} onSignOut={shell.signOut} />
    </View>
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

const TILE = 64;
const INDENT = SPACING.lg;

function CollapsibleUnitRow({
  academyId,
  academyName,
  academyArtwork,
  unit,
  expanded,
  cache,
  filterMode,
  needle,
  expandedSections,
  divider,
  onToggle,
  onToggleSection,
  onRetry,
  openLesson,
}: {
  academyId: string;
  academyName: string;
  academyArtwork: CurriculumArtwork;
  unit: UnitSummary;
  expanded: boolean;
  cache?: UnitCacheEntry;
  filterMode: LessonFilterMode;
  needle: string;
  expandedSections: ReadonlySet<string>;
  divider: boolean;
  onToggle: () => void;
  onToggleSection: (sectionId: string) => void;
  onRetry: () => void;
  openLesson?: (target: LessonTarget) => void;
}) {
  const { colors } = useTheme();
  const hour12 = useHour12();
  const progress = unitProgress(unit.lessons);
  const artworkId = unit.artwork?.id ?? academyArtwork?.id ?? null;
  const artworkColor = unit.artwork ? (unit.artwork.color ?? null) : (academyArtwork?.color ?? null);
  const filteredChildren = cache?.status === "ready" ? filterUnitChildren(cache.detail.children, filterMode, needle) : [];
  const rows = cache?.status === "ready" ? unitRows(filteredChildren, expandedSections, academyName, undefined, hour12) : [];

  return (
    <View>
      <Pressable
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={`${unit.title}, ${progress.label}`}
        accessibilityHint={expanded ? PAGE_MESSAGES.collapse : PAGE_MESSAGES.expand}
        style={({ pressed }) => [styles.pressable, pressed ? { backgroundColor: colors.surfaceMuted } : null]}
      >
        <View style={styles.row}>
          <ArtworkBanner artwork={artworkId} color={artworkColor} variant="tile" style={styles.tile} />
          <View style={styles.body}>
            <Text variant="bodyStrong" numberOfLines={1}>
              {unit.title}
            </Text>
            <Text variant="caption" tone="muted" numberOfLines={1}>
              {progress.label}
            </Text>
            {progress.fraction !== null ? <ProgressBar fraction={progress.fraction} /> : null}
          </View>
          <Icon name="chevron-right" size={18} color={colors.mutedForeground} style={expanded ? styles.chevronOpen : undefined} />
        </View>
      </Pressable>

      {expanded ? (
        <View style={styles.expandedBody}>
          {!cache || cache.status === "loading" ? (
            <View style={styles.unitLoading}>
              <ActivityIndicator size="small" color={colors.mutedForeground} />
              <Text variant="caption" tone="muted">
                {PAGE_MESSAGES.loadingUnit}
              </Text>
            </View>
          ) : cache.status === "failed" ? (
            <View style={styles.unitFeedback}>
              <InlineFeedback tone="danger" title={PAGE_MESSAGES.unitFailed} actionLabel={PAGE_MESSAGES.retry} onAction={onRetry} />
            </View>
          ) : rows.length === 0 ? (
            <View style={styles.unitLoading}>
              <Text variant="caption" tone="muted">
                {filterMode === "expired" ? "No expired incomplete lessons in this course" : "No lessons in this course"}
              </Text>
            </View>
          ) : (
            rows.map((item) => (
              <View key={item.kind === "section" ? `s:${item.id}` : `l:${item.row.id}`}>
                <Hairline />
                {item.kind === "section" ? (
                  <InlineSectionRow row={item} onToggle={() => onToggleSection(item.id)} />
                ) : (
                  <InlineLessonLine
                    row={item}
                    isContinue={item.row.id === cache.detail.unit.continueLessonId}
                    onPress={openLesson && item.openable ? () => openLesson(lessonTarget(academyId, item.row, unit.artwork ?? academyArtwork)) : undefined}
                  />
                )}
              </View>
            ))
          )}
        </View>
      ) : null}

      {divider ? <Hairline /> : null}
    </View>
  );
}

function InlineSectionRow({ row, onToggle }: { row: Extract<UnitRowItem, { kind: "section" }>; onToggle: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onToggle}
      accessibilityRole="button"
      accessibilityState={{ expanded: row.expanded }}
      accessibilityLabel={`${row.title}, ${row.progressLabel}`}
      accessibilityHint={row.expanded ? PAGE_MESSAGES.collapse : PAGE_MESSAGES.expand}
      style={({ pressed }) => [
        styles.inlineRow,
        { paddingStart: HOME_INSET + (row.depth + 1) * INDENT },
        pressed ? { backgroundColor: colors.surfaceMuted } : null,
      ]}
    >
      <Icon name="chevron-right" size={16} color={colors.mutedForeground} style={row.expanded ? styles.chevronOpen : undefined} />
      <Text variant="bodyStrong" style={styles.grow} numberOfLines={1}>
        {row.title}
      </Text>
      {row.count ? (
        <Text variant="label" tone="muted">
          {row.count}
        </Text>
      ) : null}
    </Pressable>
  );
}

function InlineLessonLine({ row, isContinue, onPress }: { row: Extract<UnitRowItem, { kind: "lesson" }>; isContinue: boolean; onPress?: () => void }) {
  const { colors } = useTheme();
  const { status } = row;
  const tint = status.tone === "neutral" ? colors.mutedForeground : colors.status[status.tone].foreground;
  const leading =
    row.row.state === "completed" ? (
      <Icon name="checkmark-circle-02" size={18} color={colors.status.success.foreground} />
    ) : row.row.state === "upcoming" ? (
      <Icon name="calendar-03" size={18} color={colors.mutedForeground} />
    ) : (
      <Text variant="label" tone={isContinue ? "primary" : "muted"} style={styles.number}>
        {row.number}
      </Text>
    );
  const label = [row.row.title, status.label, status.detail, isContinue ? PAGE_MESSAGES.continue : null].filter(Boolean).join(", ");
  const content = (
    <>
      <View style={styles.leading}>{leading}</View>
      <View style={styles.grow}>
        <Text variant="bodyMedium" numberOfLines={1}>
          {row.row.title}
        </Text>
        {status.detail ? (
          <Text variant="caption" tone="muted" numberOfLines={1}>
            {status.detail}
          </Text>
        ) : null}
      </View>
      <Text variant="label" style={{ color: tint }}>
        {status.label}
      </Text>
      {onPress ? <Icon name="chevron-right" size={16} color={colors.mutedForeground} /> : null}
    </>
  );
  const rowStyle = [
    styles.inlineRow,
    { paddingStart: HOME_INSET + (row.depth + 1) * INDENT },
    isContinue ? { backgroundColor: colors.primaryTint } : null,
  ];
  return onPress ? (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [...rowStyle, pressed ? { backgroundColor: colors.surfaceMuted } : null]}>
      {content}
    </Pressable>
  ) : (
    <View accessible accessibilityLabel={label} style={rowStyle}>
      {content}
    </View>
  );
}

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

function LessonEntry({ lesson, academyName, academyArtwork, divider, onPress }: { lesson: LessonRow; academyName: string; academyArtwork: CurriculumArtwork; divider: boolean; onPress?: () => void }) {
  const { colors } = useTheme();
  const hour12 = useHour12();
  const status = lessonStatus(lesson, academyName, undefined, hour12);
  const palette = colors.status[status.tone];
  const tint = status.tone === "neutral" ? colors.mutedForeground : palette.foreground;
  const artworkId = lesson.artwork?.id ?? academyArtwork?.id ?? null;
  const artworkColor = lesson.artwork ? (lesson.artwork.color ?? null) : (academyArtwork?.color ?? null);
  return (
    <RowFrame onPress={onPress} accessibilityLabel={[lesson.title, status.label, status.detail].filter(Boolean).join(", ")} divider={divider}>
      <ArtworkBanner artwork={artworkId} color={artworkColor} variant="tile" style={styles.tile} />
      <View style={styles.body}>
        <Text variant="bodyStrong" numberOfLines={1}>
          {lesson.title}
        </Text>
        {status.detail ? (
          <Text variant="caption" tone="muted" numberOfLines={1}>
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
  screen: { flex: 1 },
  statusBlur: { position: "absolute", top: 0, left: 0, right: 0 },
  listContent: { flexGrow: 1, width: "100%", maxWidth: 560, alignSelf: "center", paddingHorizontal: HOME_INSET },
  headerBlock: { gap: SPACING.sm, marginBottom: SPACING.sm },
  titleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACING.sm },
  title: { flex: 1 },
  filterScroll: { marginHorizontal: -HOME_INSET },
  filterRow: { flexDirection: "row", alignItems: "center", gap: SPACING.xs, paddingHorizontal: HOME_INSET, paddingVertical: 4 },
  filterDivider: { width: StyleSheet.hairlineWidth, height: 20, marginHorizontal: 2 },
  group: { gap: SPACING.sm },
  groupHeading: { paddingTop: SPACING.md, paddingBottom: SPACING.xs },
  bleed: { marginHorizontal: -HOME_INSET },
  pressable: { minHeight: LAYOUT.rowMinHeight, paddingHorizontal: HOME_INSET, paddingVertical: SPACING.sm, justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: SPACING.sm },
  tile: { width: TILE, borderRadius: RADII.md },
  body: { flex: 1, minWidth: 0, gap: SPACING.xxs },
  state: { flexDirection: "row", alignItems: "center", gap: SPACING.xxs, flexShrink: 0 },
  chevronOpen: { transform: [{ rotate: "90deg" }] },
  expandedBody: { paddingBottom: SPACING.xs },
  unitLoading: { flexDirection: "row", alignItems: "center", gap: SPACING.xs, paddingHorizontal: HOME_INSET + INDENT, paddingVertical: SPACING.md },
  unitFeedback: { paddingHorizontal: HOME_INSET, paddingVertical: SPACING.sm },
  inlineRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    minHeight: LAYOUT.rowMinHeight,
    paddingEnd: HOME_INSET,
    paddingVertical: SPACING.xs,
  },
  grow: { flex: 1, minWidth: 0, gap: 2 },
  leading: { minWidth: 24, alignItems: "center" },
  number: { fontVariant: ["tabular-nums"] },
  track: { height: 4, width: 128, maxWidth: "100%", borderRadius: RADII.pill, overflow: "hidden", marginTop: SPACING.xxs },
  fill: { height: "100%", borderRadius: RADII.pill },
  empty: { alignItems: "center", gap: SPACING.xs, paddingVertical: SPACING.lg },
  emptyIcon: { width: 44, height: 44, borderRadius: RADII.pill, alignItems: "center", justifyContent: "center" },
  emptyText: { textAlign: "center" },
  statusWrap: { paddingVertical: SPACING.sm },
  truncated: { paddingVertical: SPACING.sm },
  status: { flexDirection: "row", alignItems: "center", gap: SPACING.sm },
  statusIcon: { width: 40, height: 40, borderRadius: RADII.sm, alignItems: "center", justifyContent: "center" },
  statusText: { flex: 1, gap: 2 },
  skeletonRow: { flexDirection: "row", alignItems: "center", gap: SPACING.sm },
});
