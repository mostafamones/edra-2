import { NavigationContext } from "@react-navigation/native";
import { LinearGradient } from "expo-linear-gradient";
import { useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type ScrollViewInstance,
  type TextInputInstance,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { SearchBarCommands } from "react-native-screens";

import type { AcademicNotesService } from "../../api/academicNotes.ts";
import type { NotificationsService } from "../../api/notifications.ts";
import type {
  RecentUnitItem,
  SearchLearningItem,
  SearchNoteItem,
  SearchType,
  SearchWorkItem,
  StudentSearchService,
} from "../../api/studentSearch.ts";
import {
  ArtworkBanner,
  Button,
  Hairline,
  Icon,
  InlineFeedback,
  LAYOUT,
  RADII,
  SPACING,
  SkeletonBlock,
  Text,
  useTheme,
  type IconName,
} from "../../design/index.ts";
import { useHour12, useModel, useServices } from "../../services.tsx";
import { AcademiesSheet, HOME_INSET } from "../home/HomeChrome.tsx";
import type { HomeContext } from "../home/seams.ts";
import { selectionLabel } from "../home/selection.ts";
import type { LessonTarget, UnitTarget } from "../lessons/destinations.ts";
import { AcademicNoteSheet } from "../notes/AcademicNoteSheet.tsx";
import { AcademicNoteDetailModel } from "../notes/academicNoteDetailModel.ts";
import { AnnouncementSheet } from "../notifications/AnnouncementSheet.tsx";
import { AnnouncementDetailModel } from "../notifications/announcementModel.ts";
import { useAnnounce } from "../registration/hooks.ts";
import type { SearchHistoryEntry, SearchHistoryStore } from "../settings/searchHistory.ts";
import { highlightSegments } from "./highlight.ts";
import { hasHorizontalOverflow, hasLeadingOverflow, SEARCH_FILTER_ROW_SEGMENTS, SearchModel } from "./searchModel.ts";

const FILTER_OPTIONS: readonly { key: SearchType; label: string }[] = [
  { key: "all", label: "All" },
  { key: "lessons", label: "Lessons" },
  { key: "work", label: "Work" },
  { key: "notes", label: "Notes" },
];

export type SearchScreenProps = Readonly<{
  context: HomeContext;
  service: StudentSearchService;
  notificationsService?: NotificationsService | null;
  academicNotesService?: AcademicNotesService | null;
  /** Optional override for dev previews; defaults to `useServices().searchHistory`. */
  history?: SearchHistoryStore;
  /** Optional override for dev previews; defaults to `preferences.value.saveRecentSearches`. */
  saveRecentSearches?: boolean;
  /** Initial query for previews/tests. */
  initialQuery?: string;
  /** Called when the user closes search (Android back / iOS bottom close button). */
  onClose?: () => void;
  openUnit?: (target: UnitTarget) => void;
  openLesson?: (target: LessonTarget) => void;
  /** Inside the native tab shell on iOS (adds bottom clearance for the floating bar). */
  tabbed?: boolean;
}>;

export function SearchScreen({
  context,
  service,
  notificationsService: notifOverride,
  academicNotesService: notesOverride,
  history: historyOverride,
  saveRecentSearches: saveOverride,
  initialQuery,
  onClose,
  openUnit,
  openLesson,
  tabbed = false,
}: SearchScreenProps) {
  const { searchHistory: appHistory, preferences, notifications: appNotifications, academicNotes: appAcademicNotes, notifyAccountChanged } = useServices();
  const hour12 = useHour12();
  const history = historyOverride ?? appHistory;
  const notificationsService = notifOverride === undefined ? appNotifications : notifOverride;
  const academicNotesService = notesOverride === undefined ? appAcademicNotes : notesOverride;
  const prefs = useModel(preferences).value;
  useModel(history);
  const saveHistory = saveOverride ?? prefs.saveRecentSearches;
  const saveHistoryRef = useRef(saveHistory);
  saveHistoryRef.current = saveHistory;

  const [model] = useState(
    () =>
      new SearchModel({
        service,
        scope: context.scope,
        selection: context.selection,
        academies: context.academies,
        history,
        shouldSaveHistory: () => saveHistoryRef.current,
        onAccessLost: context.shell.reloadAcademies,
      }),
  );

  useEffect(() => {
    if (initialQuery) model.setQuery(initialQuery);
    model.start();
    return () => model.dispose();
  }, [model, initialQuery]);

  useEffect(() => {
    model.setContext(context.academies, context.selection, context.refreshCount);
  }, [model, context.academies, context.selection, context.refreshCount]);

  // Android hardware back closes global search when onClose is provided.
  useEffect(() => {
    if (Platform.OS !== "android" || !onClose) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [onClose]);

  return (
    <SearchView
      model={model}
      context={context}
      notificationsService={notificationsService}
      academicNotesService={academicNotesService}
      hour12={hour12}
      onReadChanged={notifyAccountChanged}
      onClose={onClose}
      openUnit={openUnit}
      openLesson={openLesson}
      tabbed={tabbed}
    />
  );
}

function SearchView({
  model,
  context,
  notificationsService,
  academicNotesService,
  hour12,
  onReadChanged,
  onClose,
  openUnit,
  openLesson,
  tabbed,
}: {
  model: SearchModel;
  context: HomeContext;
  notificationsService: NotificationsService | null;
  academicNotesService: AcademicNotesService | null;
  hour12: boolean;
  onReadChanged: () => void;
  onClose?: () => void;
  openUnit?: (target: UnitTarget) => void;
  openLesson?: (target: LessonTarget) => void;
  tabbed: boolean;
}) {
  const state = useModel(model);
  const { colors, scheme } = useTheme();
  const insets = useSafeAreaInsets();
  const [choosingAcademy, setChoosingAcademy] = useState(false);
  const [chipMetrics, setChipMetrics] = useState({ viewportWidth: 0, contentWidth: 0, scrollX: 0 });
  const chipScrollRef = useRef<ScrollViewInstance>(null);
  const selectionKey = state.selection.kind === "academy" ? state.selection.academyId : "all";
  const prevSelectionKeyRef = useRef(selectionKey);
  const [annSheetOpen, setAnnSheetOpen] = useState(false);
  const [noteSheetOpen, setNoteSheetOpen] = useState(false);
  const activeNoteAcademyIdRef = useRef<string | null>(null);
  const inputRef = useRef<TextInputInstance>(null);
  const navigation = useContext(NavigationContext);
  const useNativeIosSearch = Platform.OS === "ios" && navigation !== undefined;
  const searchBarRef = useRef<SearchBarCommands>(null);
  const nativeTextRef = useRef(state.query);
  const activeSearchRef = useRef(false);

  useLayoutEffect(() => {
    if (!useNativeIosSearch || !navigation) return;
    activeSearchRef.current = true;
    navigation.setOptions({
      headerShown: true,
      title: "Search",
      headerLargeTitleEnabled: true,
      headerSearchBarOptions: {
        ref: searchBarRef,
        placeholder: "Search",
        autoCapitalize: "none",
        hideWhenScrolling: false,
        hideNavigationBar: false,
        tintColor: colors.primary,
        onChangeText: ({ nativeEvent: { text } }: { nativeEvent: { text: string } }) => {
          if (!activeSearchRef.current || text === nativeTextRef.current) return;
          nativeTextRef.current = text;
          model.setQuery(text);
        },
        onSearchButtonPress: () => model.submit(),
        onCancelButtonPress: () => {
          if (!activeSearchRef.current) return;
          nativeTextRef.current = "";
          model.clearQuery();
        },
      },
    });
    return () => {
      activeSearchRef.current = false;
    };
  }, [useNativeIosSearch, navigation, colors.primary, model]);

  useEffect(() => {
    if (!useNativeIosSearch) return;
    if (state.query !== nativeTextRef.current) {
      nativeTextRef.current = state.query;
      searchBarRef.current?.setText(state.query);
    }
  }, [useNativeIosSearch, state.query]);

  const [announcementDetail] = useState(() =>
    notificationsService
      ? new AnnouncementDetailModel({
          service: notificationsService,
          scope: context.scope,
          onOpenedRead: () => onReadChanged(),
          onRemoved: (id) => {
            if (activeNoteAcademyIdRef.current) {
              model.removeNoteLocally("announcement", activeNoteAcademyIdRef.current, id);
            }
          },
        })
      : null,
  );

  const [academicNoteDetail] = useState(() =>
    academicNotesService
      ? new AcademicNoteDetailModel({
          service: academicNotesService,
          scope: context.scope,
          onOpenedRead: () => onReadChanged(),
          onRemoved: (id) => {
            if (activeNoteAcademyIdRef.current) {
              model.removeNoteLocally("academic_note", activeNoteAcademyIdRef.current, id);
            }
          },
        })
      : null,
  );

  useEffect(() => {
    return () => {
      announcementDetail?.dispose();
      academicNoteDetail?.dispose();
    };
  }, [announcementDetail, academicNoteDetail]);

  useAnnounce(state.phase === "failed" || state.phase === "blocked" ? state.error : null);

  useEffect(() => {
    if (prevSelectionKeyRef.current === selectionKey) return;
    prevSelectionKeyRef.current = selectionKey;
    chipScrollRef.current?.scrollTo({ x: 0, animated: false });
    setChipMetrics((prev) => (prev.scrollX === 0 ? prev : { ...prev, scrollX: 0 }));
  }, [selectionKey]);

  const label = selectionLabel(state.selection, context.academies) ?? "All academies";
  const academyScoped = state.selection.kind === "academy";
  const showLeadingFade = hasLeadingOverflow(
    chipMetrics.contentWidth,
    chipMetrics.viewportWidth,
    chipMetrics.scrollX,
  );
  const showTrailingFade = hasHorizontalOverflow(
    chipMetrics.contentWidth,
    chipMetrics.viewportWidth,
    chipMetrics.scrollX,
  );
  const query = state.activeQuery;
  const isAndroid = Platform.OS === "android";

  const unavailableAcademies =
    state.response?.academies.filter((a) => a.status === "unavailable") ?? [];
  const failedAcademies =
    state.response?.academies.filter((a) => a.status === "failed") ?? [];

  const handleOpenLearning = (item: SearchLearningItem) => {
    if (item.kind === "unit") {
      model.recordViewed({
        itemType: "unit",
        itemId: item.id,
        academyId: item.academyId,
        title: item.title,
        academyName: item.academyName,
        unitId: item.id,
      });
      openUnit?.({ academyId: item.academyId, unitId: item.id, show: "mine", title: item.title, backLabel: "Search" });
      return;
    }
    if (item.kind === "section") {
      model.recordViewed({
        itemType: "unit",
        itemId: item.unitId,
        academyId: item.academyId,
        title: item.title,
        academyName: item.academyName,
        unitId: item.unitId,
        sectionId: item.id,
      });
      openUnit?.({
        academyId: item.academyId,
        unitId: item.unitId,
        show: "mine",
        title: item.unitTitle,
        focusSectionId: item.id,
        backLabel: "Search",
      });
      return;
    }
    if (!item.openable) return;
    model.recordViewed({
      itemType: "lesson",
      itemId: item.id,
      academyId: item.academyId,
      title: item.title,
      academyName: item.academyName,
      unitId: item.unitId,
      sectionId: item.sectionId,
    });
    openLesson?.({ academyId: item.academyId, lessonId: item.id, title: item.title });
  };

  const handleOpenWork = (item: SearchWorkItem) => {
    if (item.kind === "assignment") {
      model.recordViewed({
        itemType: "assignment",
        itemId: item.id,
        academyId: item.academyId,
        title: item.title,
        academyName: item.academyName,
      });
      context.openWork?.({ academyId: item.academyId, assignmentId: item.id }, "Search");
      return;
    }
    model.recordViewed({
      itemType: "exam",
      itemId: item.id,
      academyId: item.academyId,
      title: item.title,
      academyName: item.academyName,
    });
    context.openWork?.({ academyId: item.academyId, examId: item.id }, "Search");
  };

  const handleOpenRecentUnit = (unit: RecentUnitItem) => {
    model.recordViewed({
      itemType: "unit",
      itemId: unit.unitId,
      academyId: unit.academyId,
      title: unit.title,
      academyName: unit.academyName,
      unitId: unit.unitId,
    });
    openUnit?.({ academyId: unit.academyId, unitId: unit.unitId, show: "mine", title: unit.title, backLabel: "Search" });
  };

  const handleOpenNote = (item: SearchNoteItem) => {
    model.recordViewed({
      itemType: item.kind,
      itemId: item.id,
      academyId: item.academyId,
      title: item.kind === "academic_note" && item.authorName ? `${item.title} · ${item.authorName}` : item.title,
      academyName: item.academyName,
    });
    activeNoteAcademyIdRef.current = item.academyId;
    if (item.kind === "announcement" && announcementDetail) {
      setNoteSheetOpen(false);
      setAnnSheetOpen(true);
      announcementDetail.open(item.academyId, item.id);
    } else if (item.kind === "academic_note" && academicNoteDetail) {
      setAnnSheetOpen(false);
      setNoteSheetOpen(true);
      academicNoteDetail.open(item.academyId, item.id);
    }
  };

  const handleOpenViewed = (entry: Extract<SearchHistoryEntry, { kind: "viewed" }>) => {
    if (entry.itemType === "note") return;
    if (entry.itemType === "announcement" && announcementDetail) {
      activeNoteAcademyIdRef.current = entry.academyId;
      setNoteSheetOpen(false);
      setAnnSheetOpen(true);
      announcementDetail.open(entry.academyId, entry.itemId);
      return;
    }
    if (entry.itemType === "academic_note" && academicNoteDetail) {
      activeNoteAcademyIdRef.current = entry.academyId;
      setAnnSheetOpen(false);
      setNoteSheetOpen(true);
      academicNoteDetail.open(entry.academyId, entry.itemId);
      return;
    }
    if (entry.itemType === "unit") {
      openUnit?.({
        academyId: entry.academyId,
        unitId: entry.unitId ?? entry.itemId,
        show: "mine",
        title: entry.title,
        focusSectionId: entry.sectionId ?? null,
        backLabel: "Search",
      });
      return;
    }
    if (entry.itemType === "lesson") {
      openLesson?.({ academyId: entry.academyId, lessonId: entry.itemId, title: entry.title });
      return;
    }
    if (entry.itemType === "assignment") {
      context.openWork?.({ academyId: entry.academyId, assignmentId: entry.itemId }, "Search");
      return;
    }
    if (entry.itemType === "exam") {
      context.openWork?.({ academyId: entry.academyId, examId: entry.itemId }, "Search");
    }
  };

  const recentQueries = state.recentQueries;
  const recentUnits = state.visibleRecentUnits;
  const recentlyViewed = state.recentlyViewed;
  const hasAnyRecents = recentQueries.length > 0 || recentUnits.length > 0 || recentlyViewed.length > 0;

  return (
    <KeyboardAvoidingView
      style={[styles.screen, { backgroundColor: colors.background }]}
      behavior={Platform.OS === "ios" && !useNativeIosSearch ? "padding" : undefined}
    >
      {/* Android top app bar search */}
      {isAndroid ? (
        <View style={[styles.androidBar, { paddingTop: insets.top + SPACING.xs, backgroundColor: colors.background }]}>
          {onClose ? (
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Back"
              hitSlop={6}
              style={({ pressed }) => [styles.iconButton, { opacity: pressed ? 0.65 : 1 }]}
            >
              <Icon name="arrow-left-02" size={22} color={colors.foreground} />
            </Pressable>
          ) : null}
          <View style={[styles.androidInputPill, { backgroundColor: colors.inputBackground, borderColor: colors.border }]}>
            <TextInput
              ref={inputRef}
              value={state.query}
              onChangeText={(text) => model.setQuery(text)}
              onSubmitEditing={() => model.submit()}
              placeholder="Search lessons, work, and notes"
              placeholderTextColor={colors.placeholder}
              returnKeyType="search"
              autoCapitalize="none"
              autoCorrect={false}
              accessibilityLabel="Search"
              style={[styles.inputText, { color: colors.foreground }]}
            />
            {state.query.length > 0 ? (
              <Pressable
                onPress={() => {
                  model.clearQuery();
                  inputRef.current?.focus();
                }}
                accessibilityRole="button"
                accessibilityLabel="Clear search"
                hitSlop={6}
                style={({ pressed }) => [styles.clearCircle, { backgroundColor: colors.mutedForeground, opacity: pressed ? 0.7 : 1 }]}
              >
                <Icon name="cancel-01" size={12} color={colors.background} />
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: useNativeIosSearch ? SPACING.xs : isAndroid ? SPACING.sm : insets.top + SPACING.sm,
            paddingBottom: (isAndroid ? insets.bottom : 0) + SPACING.xl,
          },
        ]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentInsetAdjustmentBehavior={useNativeIosSearch ? "automatic" : "never"}
      >
        {!useNativeIosSearch ? (
          <View style={styles.titleRow}>
            <Text variant="display" accessibilityRole="header" style={styles.titleText}>
              Search
            </Text>
          </View>
        ) : null}

        {/* Academy switcher + divider + filter chips (All / Lessons / Work / Notes) */}
        <View style={styles.filterScrollWrap}>
          <ScrollView
            ref={chipScrollRef}
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.filterScroll}
            contentContainerStyle={styles.filterRow}
            scrollEventThrottle={16}
            onLayout={({ nativeEvent: { layout } }) => {
              setChipMetrics((prev) => {
                const maxScroll = prev.contentWidth > 0 ? Math.max(0, prev.contentWidth - layout.width) : prev.scrollX;
                const nextScrollX = Math.min(prev.scrollX, maxScroll);
                if (prev.viewportWidth === layout.width && prev.scrollX === nextScrollX) return prev;
                return { ...prev, viewportWidth: layout.width, scrollX: nextScrollX };
              });
            }}
            onContentSizeChange={(width) => {
              setChipMetrics((prev) => {
                const maxScroll = prev.viewportWidth > 0 ? Math.max(0, width - prev.viewportWidth) : prev.scrollX;
                const nextScrollX = Math.min(prev.scrollX, maxScroll);
                if (prev.contentWidth === width && prev.scrollX === nextScrollX) return prev;
                return { ...prev, contentWidth: width, scrollX: nextScrollX };
              });
            }}
            onScroll={({ nativeEvent: { contentOffset } }) => {
              setChipMetrics((prev) =>
                Math.abs(prev.scrollX - contentOffset.x) < 1 ? prev : { ...prev, scrollX: contentOffset.x },
              );
            }}
          >
            {SEARCH_FILTER_ROW_SEGMENTS.map((segment) => {
              if (segment === "academy") {
                return (
                  <Pressable
                    key={segment}
                    onPress={() => setChoosingAcademy(true)}
                    accessibilityRole="button"
                    accessibilityLabel={`${label}, change academy`}
                    hitSlop={{ top: 4, bottom: 4 }}
                    style={({ pressed }) => [
                      styles.academyChip,
                      {
                        backgroundColor: academyScoped ? colors.primaryTint : colors.surfaceMuted,
                        borderColor: academyScoped ? colors.primary : colors.border,
                        opacity: pressed ? 0.75 : 1,
                      },
                    ]}
                  >
                    <Icon name="school-01" size={16} color={academyScoped ? colors.primaryTintForeground : colors.foreground} />
                    <Text
                      variant="label"
                      numberOfLines={1}
                      style={[styles.academyChipLabel, { color: academyScoped ? colors.primaryTintForeground : colors.foreground }]}
                    >
                      {label}
                    </Text>
                    <Icon
                      name="arrow-down-01"
                      size={16}
                      color={academyScoped ? colors.primaryTintForeground : colors.mutedForeground}
                    />
                  </Pressable>
                );
              }
              if (segment === "divider") {
                return (
                  <View
                    key={segment}
                    accessible={false}
                    importantForAccessibility="no"
                    style={[styles.filterDivider, { backgroundColor: colors.border }]}
                  />
                );
              }
              return (
                <View key={segment} accessibilityRole="tablist" style={styles.filterTabs}>
                  {FILTER_OPTIONS.map((option) => {
                    const active = state.filter === option.key;
                    const activeBg = scheme === "dark" ? colors.foreground : colors.primary;
                    const activeFg = scheme === "dark" ? colors.background : colors.primaryForeground;
                    return (
                      <Pressable
                        key={option.key}
                        onPress={() => model.setFilter(option.key)}
                        accessibilityRole="tab"
                        accessibilityState={{ selected: active }}
                        accessibilityLabel={option.label}
                        hitSlop={{ top: 4, bottom: 4 }}
                        style={({ pressed }) => [
                          styles.filterPill,
                          {
                            backgroundColor: active ? activeBg : colors.surfaceMuted,
                            opacity: pressed ? 0.75 : 1,
                          },
                        ]}
                      >
                        <Text variant="label" style={{ color: active ? activeFg : colors.foreground }}>
                          {option.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              );
            })}
          </ScrollView>
          {showLeadingFade ? (
            <LinearGradient
              pointerEvents="none"
              accessible={false}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              colors={[colors.background, `${colors.background}00`]}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={styles.filterLeadingFade}
            />
          ) : null}
          {showTrailingFade ? (
            <LinearGradient
              pointerEvents="none"
              accessible={false}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              colors={[`${colors.background}00`, colors.background]}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={styles.filterTrailingFade}
            />
          ) : null}
        </View>

        {/* Global errors & blocked states */}
        {state.phase === "blocked" ? (
          <InlineFeedback tone="warning" title={state.error ?? ""} actionLabel="Sign out" onAction={context.shell.signOut} />
        ) : null}

        {state.phase === "failed" ? (
          <InlineFeedback tone="danger" title={state.error ?? ""} actionLabel="Try again" onAction={() => model.retry()} />
        ) : null}

        {/* Partial academy warnings */}
        {state.phase === "ready" && unavailableAcademies.length > 0 ? (
          <InlineFeedback
            tone="info"
            title={
              unavailableAcademies.length === 1
                ? `Learning is unavailable at ${unavailableAcademies[0]!.name}.`
                : `Learning is unavailable at ${unavailableAcademies.length} academies.`
            }
          />
        ) : null}

        {state.phase === "ready" && failedAcademies.length > 0 ? (
          <InlineFeedback
            tone="warning"
            title={
              failedAcademies.length === 1
                ? `Couldn’t search ${failedAcademies[0]!.name}.`
                : `Couldn’t search ${failedAcademies.length} academies.`
            }
            actionLabel="Try again"
            onAction={() => model.retry()}
          />
        ) : null}

        {/* Loading skeletons */}
        {state.phase === "loading" ? <SearchSkeleton /> : null}

        {/* Active query results */}
        {state.phase === "ready" && state.hasQuery ? (
          state.totalResults > 0 ? (
            <>
              {state.lessons.length > 0 ? (
                <View style={styles.section}>
                  <Text variant="section" accessibilityRole="header">
                    Lessons
                  </Text>
                  <View style={styles.bleed}>
                    {state.lessons.map((item, idx) => (
                      <LearningResultRow
                        key={`${item.kind}:${item.academyId}:${item.id}`}
                        item={item}
                        query={query}
                        showAcademy={state.selection.kind === "all"}
                        showDivider={idx < state.lessons.length - 1}
                        onPress={item.kind === "lesson" && !item.openable ? undefined : () => handleOpenLearning(item)}
                      />
                    ))}
                  </View>
                </View>
              ) : null}

              {state.work.length > 0 ? (
                <View style={styles.section}>
                  <Text variant="section" accessibilityRole="header">
                    Work
                  </Text>
                  <View style={styles.bleed}>
                    {state.work.map((item, idx) => (
                      <WorkResultRow
                        key={`${item.kind}:${item.academyId}:${item.id}`}
                        item={item}
                        query={query}
                        showDivider={idx < state.work.length - 1}
                        onPress={() => handleOpenWork(item)}
                      />
                    ))}
                  </View>
                </View>
              ) : null}

              {state.notes.length > 0 ? (
                <View style={styles.section}>
                  <Text variant="section" accessibilityRole="header">
                    Notes
                  </Text>
                  <View style={styles.bleed}>
                    {state.notes.map((item, idx) => (
                      <NoteResultRow
                        key={`${item.kind}:${item.academyId}:${item.id}`}
                        item={item}
                        query={query}
                        showDivider={idx < state.notes.length - 1}
                        onPress={() => handleOpenNote(item)}
                      />
                    ))}
                  </View>
                </View>
              ) : null}
            </>
          ) : (
            <View style={styles.emptyBox}>
              <Text variant="section" accessibilityRole="header">
                No results for “{query}”
              </Text>
              <View style={styles.emptyActions}>
                <Button label="Clear search" variant="secondary" size="sm" onPress={() => model.clearQuery()} />
                {state.canBroaden ? (
                  <Button label="Broaden search" variant="primary" size="sm" onPress={() => model.broaden()} />
                ) : null}
              </View>
            </View>
          )
        ) : null}

        {/* Empty query: Recent searches, Recent units, Recently viewed */}
        {state.phase === "ready" && !state.hasQuery ? (
          hasAnyRecents ? (
            <>
              {recentQueries.length > 0 ? (
                <View style={styles.section}>
                  <Text variant="section" accessibilityRole="header">
                    Recent searches
                  </Text>
                  <View style={styles.bleed}>
                    {recentQueries.map((entry, idx) => (
                      <View key={entry.id}>
                        <View style={styles.recentRow}>
                          <Pressable
                            onPress={() => model.selectRecentQuery(entry.text)}
                            accessibilityRole="button"
                            accessibilityLabel={`Search ${entry.text}`}
                            style={({ pressed }) => [styles.recentMain, pressed ? { backgroundColor: colors.surfaceMuted } : null]}
                          >
                            <Icon name="search-01" size={18} color={colors.mutedForeground} opticallyCenter />
                            <Text variant="bodyMedium" numberOfLines={1} style={styles.grow}>
                              {entry.text}
                            </Text>
                          </Pressable>
                          <Pressable
                            onPress={() => model.removeHistoryItem(entry.id)}
                            accessibilityRole="button"
                            accessibilityLabel={`Remove recent search ${entry.text}`}
                            hitSlop={8}
                            style={({ pressed }) => [styles.removeButton, { opacity: pressed ? 0.6 : 1 }]}
                          >
                            <Icon name="cancel-01" size={16} color={colors.mutedForeground} />
                          </Pressable>
                        </View>
                        {idx < recentQueries.length - 1 ? <Hairline /> : null}
                      </View>
                    ))}
                  </View>
                </View>
              ) : null}

              {recentUnits.length > 0 ? (
                <View style={styles.section}>
                  <Text variant="section" accessibilityRole="header">
                    Recent units
                  </Text>
                  <View style={styles.bleed}>
                    {recentUnits.map((unit, idx) => (
                      <View key={`${unit.academyId}:${unit.unitId}`}>
                        <Pressable
                          onPress={() => handleOpenRecentUnit(unit)}
                          accessibilityRole="button"
                          accessibilityLabel={`${unit.title}, Unit, ${unit.academyName}`}
                          style={({ pressed }) => [styles.resultRow, pressed ? { backgroundColor: colors.surfaceMuted } : null]}
                        >
                          <ArtworkBanner
                            artwork={unit.artwork?.id}
                            color={unit.artwork?.color}
                            variant="tile"
                            style={styles.artTile}
                          />
                          <View style={styles.resultBody}>
                            <Text variant="bodyStrong" numberOfLines={2}>
                              {unit.title}
                            </Text>
                            <Text variant="caption" tone="muted" numberOfLines={1}>
                              Unit · {unit.academyName}
                            </Text>
                          </View>
                          <Icon name="chevron-right" size={16} color={colors.mutedForeground} />
                        </Pressable>
                        {idx < recentUnits.length - 1 ? <Hairline /> : null}
                      </View>
                    ))}
                  </View>
                </View>
              ) : null}

              {recentlyViewed.length > 0 ? (
                <View style={styles.section}>
                  <Text variant="section" accessibilityRole="header">
                    Recently viewed
                  </Text>
                  <View style={styles.bleed}>
                    {recentlyViewed.map((entry, idx) => {
                      const typeLabel = viewedTypeLabel(entry.itemType);
                      const academyName =
                        entry.academyName ??
                        context.academies.find((a) => a.id === entry.academyId)?.name ??
                        "";
                      return (
                        <View key={entry.id}>
                          <View style={styles.recentRow}>
                            <Pressable
                              onPress={() => handleOpenViewed(entry)}
                              accessibilityRole="button"
                              accessibilityLabel={`${entry.title}, ${typeLabel}${academyName ? `, ${academyName}` : ""}`}
                              style={({ pressed }) => [styles.viewedMain, pressed ? { backgroundColor: colors.surfaceMuted } : null]}
                            >
                              <ViewedTile itemType={entry.itemType} />
                              <View style={styles.resultBody}>
                                <Text variant="bodyStrong" numberOfLines={2}>
                                  {entry.title}
                                </Text>
                                <Text variant="caption" tone="muted" numberOfLines={1}>
                                  {academyName ? `${typeLabel} · ${academyName}` : typeLabel}
                                </Text>
                              </View>
                            </Pressable>
                            <Pressable
                              onPress={() => model.removeHistoryItem(entry.id)}
                              accessibilityRole="button"
                              accessibilityLabel={`Remove ${entry.title} from recently viewed`}
                              hitSlop={8}
                              style={({ pressed }) => [styles.removeButton, { opacity: pressed ? 0.6 : 1 }]}
                            >
                              <Icon name="cancel-01" size={16} color={colors.mutedForeground} />
                            </Pressable>
                          </View>
                          {idx < recentlyViewed.length - 1 ? <Hairline /> : null}
                        </View>
                      );
                    })}
                  </View>
                </View>
              ) : null}
            </>
          ) : (
            <View style={styles.emptyBox}>
              <Text variant="body" tone="muted">
                Search units, lessons, assignments, exams, and shared notes.
              </Text>
            </View>
          )
        ) : null}
      </ScrollView>

      {/* Fallback iOS bottom search bar when rendered outside a native stack */}
      {!isAndroid && !useNativeIosSearch ? (
        <View
          style={[
            styles.iosBarWrap,
            {
              paddingBottom: (tabbed ? SPACING.sm : Math.max(insets.bottom, SPACING.sm)),
              backgroundColor: colors.background,
            },
          ]}
        >
          <View
            style={[
              styles.iosSearchField,
              {
                backgroundColor: colors.surfaceMuted,
                borderColor: colors.primary,
              },
            ]}
          >
            <Icon name="search-01" size={18} color={colors.mutedForeground} opticallyCenter />
            <TextInput
              ref={inputRef}
              value={state.query}
              onChangeText={(text) => model.setQuery(text)}
              onSubmitEditing={() => model.submit()}
              placeholder="Search"
              placeholderTextColor={colors.placeholder}
              returnKeyType="search"
              autoCapitalize="none"
              autoCorrect={false}
              accessibilityLabel="Search"
              style={[styles.inputText, { color: colors.foreground }]}
            />
            {state.query.length > 0 ? (
              <Pressable
                onPress={() => {
                  model.clearQuery();
                  inputRef.current?.focus();
                }}
                accessibilityRole="button"
                accessibilityLabel="Clear search"
                hitSlop={6}
                style={({ pressed }) => [styles.clearCircle, { backgroundColor: colors.mutedForeground, opacity: pressed ? 0.7 : 1 }]}
              >
                <Icon name="cancel-01" size={12} color={colors.background} />
              </Pressable>
            ) : null}
          </View>
          {onClose ? (
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close search"
              style={({ pressed }) => [
                styles.iosCloseCircle,
                {
                  backgroundColor: colors.surfaceMuted,
                  borderColor: colors.border,
                  opacity: pressed ? 0.7 : 1,
                },
              ]}
            >
              <Icon name="cancel-01" size={18} color={colors.foreground} />
            </Pressable>
          ) : null}
        </View>
      ) : null}

      <AcademiesSheet
        visible={choosingAcademy}
        onClose={() => setChoosingAcademy(false)}
        academies={context.academies}
        selection={state.selection}
        offersAll={context.shell.offersAll}
        onSelect={(selection) => model.setSelection(selection)}
        onScan={context.shell.openScanner}
        onPaste={context.shell.openPaste}
      />

      {announcementDetail ? (
        <AnnouncementSheet
          visible={annSheetOpen}
          model={announcementDetail}
          hour12={hour12}
          onClose={() => {
            setAnnSheetOpen(false);
            announcementDetail.close();
          }}
        />
      ) : null}

      {academicNoteDetail ? (
        <AcademicNoteSheet
          visible={noteSheetOpen}
          model={academicNoteDetail}
          hour12={hour12}
          onClose={() => {
            setNoteSheetOpen(false);
            academicNoteDetail.close();
          }}
        />
      ) : null}
    </KeyboardAvoidingView>
  );
}

function HighlightedText({ text, query, variant = "bodyStrong" }: { text: string; query: string; variant?: "bodyStrong" | "caption" }) {
  const { colors } = useTheme();
  const segments = highlightSegments(text, query);
  return (
    <Text variant={variant} numberOfLines={2}>
      {segments.map((seg, i) => (
        <Text
          key={i}
          variant={variant}
          style={seg.match ? { color: colors.primary } : undefined}
        >
          {seg.text}
        </Text>
      ))}
    </Text>
  );
}

function LearningResultRow({
  item,
  query,
  showAcademy,
  showDivider,
  onPress,
}: {
  item: SearchLearningItem;
  query: string;
  showAcademy: boolean;
  showDivider: boolean;
  onPress?: () => void;
}) {
  const { colors } = useTheme();

  let subtitle = "";
  let badge: string | null = null;
  if (item.kind === "unit") {
    subtitle = `Unit · ${item.academyName}`;
  } else if (item.kind === "section") {
    subtitle = showAcademy ? `Section · ${item.unitTitle} · ${item.academyName}` : `Section · ${item.unitTitle}`;
  } else {
    subtitle = item.unitTitle
      ? showAcademy
        ? `Lesson · ${item.unitTitle} · ${item.academyName}`
        : `Lesson · ${item.unitTitle}`
      : `Lesson · ${item.academyName}`;
    if (item.state === "locked") badge = "Locked";
    else if (item.state === "expired") badge = "Expired";
    else if (item.state === "revoked") badge = "Unavailable";
    else if (item.state === "upcoming") badge = "Upcoming";
  }

  const leading =
    item.kind === "unit" ? (
      <ArtworkBanner artwork={item.artwork?.id} color={item.artwork?.color} variant="tile" style={styles.artTile} />
    ) : (
      <View style={[styles.iconTile, { backgroundColor: colors.status.info.background }]}>
        <Icon name={item.kind === "section" ? "folder-01" : "book-open-01"} size={20} color={colors.status.info.foreground} />
      </View>
    );

  const accessibilityLabel = [item.title, subtitle, badge].filter(Boolean).join(", ");
  const content = (
    <>
      {leading}
      <View style={styles.resultBody}>
        <HighlightedText text={item.title} query={query} />
        <Text variant="caption" tone="muted" numberOfLines={1}>
          {subtitle}
        </Text>
      </View>
      {badge ? (
        <Text variant="label" tone="muted">
          {badge}
        </Text>
      ) : null}
      {onPress ? <Icon name="chevron-right" size={16} color={colors.mutedForeground} /> : null}
    </>
  );

  return (
    <View>
      {onPress ? (
        <Pressable
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel}
          style={({ pressed }) => [styles.resultRow, pressed ? { backgroundColor: colors.surfaceMuted } : null]}
        >
          {content}
        </Pressable>
      ) : (
        <View accessible accessibilityLabel={accessibilityLabel} style={styles.resultRow}>
          {content}
        </View>
      )}
      {showDivider ? <Hairline /> : null}
    </View>
  );
}

function WorkResultRow({
  item,
  query,
  showDivider,
  onPress,
}: {
  item: SearchWorkItem;
  query: string;
  showDivider: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const isExam = item.kind === "exam";
  const subtitle = `${isExam ? "Exam" : "Assignment"} · ${item.academyName}`;
  const tileBg = isExam ? colors.primaryTint : colors.status.warning.background;
  const tileFg = isExam ? colors.primaryTintForeground : colors.status.warning.foreground;

  return (
    <View>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`${item.title}, ${subtitle}`}
        style={({ pressed }) => [styles.resultRow, pressed ? { backgroundColor: colors.surfaceMuted } : null]}
      >
        <View style={[styles.iconTile, { backgroundColor: tileBg }]}>
          <Icon name={isExam ? "clock-01" : "file-edit"} size={20} color={tileFg} />
        </View>
        <View style={styles.resultBody}>
          <HighlightedText text={item.title} query={query} />
          <Text variant="caption" tone="muted" numberOfLines={1}>
            {subtitle}
          </Text>
        </View>
        <Icon name="chevron-right" size={16} color={colors.mutedForeground} />
      </Pressable>
      {showDivider ? <Hairline /> : null}
    </View>
  );
}

function NoteResultRow({
  item,
  query,
  showDivider,
  onPress,
}: {
  item: SearchNoteItem;
  query: string;
  showDivider: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const isAcademic = item.kind === "academic_note";
  const metaParts: string[] = [];
  if (item.updatedAt) metaParts.push("Updated");
  if (item.authorName) metaParts.push(item.authorName);
  metaParts.push(item.academyName);
  const subtitle = metaParts.join(" · ");

  return (
    <View>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`${item.title}. ${item.preview}. ${subtitle}`}
        style={({ pressed }) => [styles.resultRow, pressed ? { backgroundColor: colors.surfaceMuted } : null]}
      >
        <View style={[styles.iconTile, { backgroundColor: colors.status.info.background }]}>
          <Icon name={isAcademic ? "notebook" : "megaphone-01"} size={20} color={colors.status.info.foreground} />
        </View>
        <View style={styles.resultBody}>
          <HighlightedText text={item.title} query={query} />
          {item.preview ? (
            <Text variant="caption" tone="muted" numberOfLines={2}>
              {item.preview}
            </Text>
          ) : null}
          <Text variant="caption" tone="muted" numberOfLines={1}>
            {subtitle}
          </Text>
        </View>
        <Icon name="chevron-right" size={16} color={colors.mutedForeground} />
      </Pressable>
      {showDivider ? <Hairline /> : null}
    </View>
  );
}

function viewedTypeLabel(itemType: Extract<SearchHistoryEntry, { kind: "viewed" }>["itemType"]): string {
  switch (itemType) {
    case "unit":
      return "Unit";
    case "lesson":
      return "Lesson";
    case "assignment":
      return "Assignment";
    case "exam":
      return "Exam";
    case "announcement":
      return "Announcement";
    case "academic_note":
      return "Academic note";
    default:
      return "Item";
  }
}

function ViewedTile({ itemType }: { itemType: Extract<SearchHistoryEntry, { kind: "viewed" }>["itemType"] }) {
  const { colors } = useTheme();
  let icon: IconName = "book-open-01";
  let bg = colors.status.info.background;
  let fg = colors.status.info.foreground;
  if (itemType === "unit") {
    icon = "folder-01";
  } else if (itemType === "assignment") {
    icon = "file-edit";
    bg = colors.status.warning.background;
    fg = colors.status.warning.foreground;
  } else if (itemType === "exam") {
    icon = "clock-01";
    bg = colors.primaryTint;
    fg = colors.primaryTintForeground;
  } else if (itemType === "announcement") {
    icon = "megaphone-01";
  } else if (itemType === "academic_note") {
    icon = "notebook";
  }
  return (
    <View style={[styles.iconTile, { backgroundColor: bg }]}>
      <Icon name={icon} size={20} color={fg} />
    </View>
  );
}

function SearchSkeleton() {
  return (
    <View style={styles.skeletonList} accessible accessibilityLabel="Searching">
      {[0, 1, 2, 3].map((row) => (
        <View key={row} style={styles.skeletonRow}>
          <SkeletonBlock height={44} width={44} />
          <View style={styles.skeletonText}>
            <SkeletonBlock height={16} width="58%" />
            <SkeletonBlock height={12} width="38%" />
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scroll: { flex: 1 },
  content: {
    flexGrow: 1,
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
    paddingHorizontal: HOME_INSET,
    gap: SPACING.md,
  },
  androidBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.xs,
    paddingHorizontal: LAYOUT.screenInset,
    paddingBottom: SPACING.xs,
  },
  iconButton: {
    width: LAYOUT.minTapTarget,
    height: LAYOUT.minTapTarget,
    alignItems: "center",
    justifyContent: "center",
  },
  androidInputPill: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    minHeight: LAYOUT.minTapTarget,
    borderRadius: RADII.pill,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: SPACING.md,
    gap: SPACING.xs,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACING.sm,
  },
  titleText: { flexShrink: 1 },
  filterScrollWrap: {
    marginHorizontal: -HOME_INSET,
    position: "relative",
  },
  filterScroll: {
    flexGrow: 0,
    flexShrink: 0,
  },
  filterRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: HOME_INSET,
    gap: 6,
  },
  filterTabs: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  filterPill: {
    minHeight: 36,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 6,
    borderRadius: RADII.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  filterDivider: {
    width: 1,
    height: 20,
    marginHorizontal: 2,
  },
  academyChip: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 36,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 6,
    borderRadius: RADII.pill,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 6,
    maxWidth: 220,
  },
  academyChipLabel: {
    flexShrink: 1,
  },
  filterLeadingFade: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    width: 24,
  },
  filterTrailingFade: {
    position: "absolute",
    top: 0,
    bottom: 0,
    right: 0,
    width: 24,
  },
  section: { gap: SPACING.xs },
  bleed: { marginHorizontal: -HOME_INSET },
  resultRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    paddingHorizontal: HOME_INSET,
    paddingVertical: SPACING.sm,
    minHeight: 60,
  },
  recentRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  recentMain: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    paddingStart: HOME_INSET,
    paddingEnd: SPACING.xs,
    paddingVertical: SPACING.sm,
    minHeight: LAYOUT.minTapTarget,
  },
  viewedMain: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    paddingStart: HOME_INSET,
    paddingEnd: SPACING.xs,
    paddingVertical: SPACING.sm,
    minHeight: 60,
  },
  removeButton: {
    width: LAYOUT.minTapTarget,
    height: LAYOUT.minTapTarget,
    alignItems: "center",
    justifyContent: "center",
    marginEnd: SPACING.xs,
  },
  artTile: {
    width: 44,
    height: 44,
    borderRadius: RADII.md,
  },
  iconTile: {
    width: 44,
    height: 44,
    borderRadius: RADII.md,
    alignItems: "center",
    justifyContent: "center",
  },
  resultBody: { flex: 1, gap: 2 },
  grow: { flex: 1 },
  emptyBox: {
    paddingVertical: SPACING.lg,
    gap: SPACING.md,
    alignItems: "flex-start",
  },
  emptyActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: SPACING.sm,
  },
  iosBarWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    paddingHorizontal: HOME_INSET,
    paddingTop: SPACING.xs,
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
  },
  iosSearchField: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    minHeight: 46,
    borderRadius: RADII.pill,
    borderWidth: 1,
    paddingHorizontal: SPACING.md,
    gap: SPACING.xs,
  },
  iosCloseCircle: {
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  inputText: {
    flex: 1,
    fontSize: 16,
    paddingVertical: 8,
  },
  clearCircle: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  skeletonList: { gap: SPACING.md, paddingTop: SPACING.xs },
  skeletonRow: { flexDirection: "row", alignItems: "center", gap: SPACING.sm },
  skeletonText: { flex: 1, gap: SPACING.xs },
});
