import { requireNativeView, requireOptionalNativeModule } from "expo";
import { useEffect, useMemo, useState } from "react";
import {
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  SectionList,
  StyleSheet,
  View,
  type ViewProps,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { AcademicNoteLink, AcademicNotesService } from "../../api/academicNotes.ts";
import type { ClassTarget } from "../../api/attendance.ts";
import {
  INBOX_FILTERS,
  type InboxFilter,
  type InboxItem,
  type LinkedClass,
  type NotificationsService,
} from "../../api/notifications.ts";
import type { AccountScope } from "../../core/scope.ts";
import {
  Button,
  EmptyState,
  Hairline,
  Icon,
  InlineFeedback,
  LAYOUT,
  ListRow,
  RADII,
  SPACING,
  Sheet,
  SheetRows,
  SkeletonBlock,
  Text,
  useTheme,
} from "../../design/index.ts";
import { useModel } from "../../services.tsx";
import { AccountHeader, CircleIconButton } from "../account/AccountHeader.tsx";
import { HOME_INSET } from "../home/HomeChrome.tsx";
import type { HomeContext, HomeNavigation } from "../home/seams.ts";
import { AcademicNoteSheet } from "../notes/AcademicNoteSheet.tsx";
import { AcademicNoteDetailModel } from "../notes/academicNoteDetailModel.ts";
import { canFollowRecordsLink, canOpenRecords } from "../records/navigation.ts";
import { AnnouncementSheet } from "./AnnouncementSheet.tsx";
import { AnnouncementDetailModel } from "./announcementModel.ts";
import { NotificationsInboxModel } from "./inboxModel.ts";
import {
  emptyCopy,
  filterLabel,
  formatRowTime,
  groupInboxByDate,
  itemMetaLine,
  notificationIcon,
  safeItemPreview,
  type InboxSection,
} from "./present.ts";

const StatusBlur =
  Platform.OS === "ios" && requireOptionalNativeModule("EdraStatusBlur")
    ? requireNativeView<ViewProps & { dark: boolean }>("EdraStatusBlur")
    : null;

export type NotificationsAcademy = Readonly<{ id: string; name: string }>;

export type NotificationsDestinations = Readonly<{
  openClass?: (target: ClassTarget) => void;
  openResults?: (target: Readonly<{ academyId: string | null }>) => void;
  openAssignment?: (target: Readonly<{ academyId: string; assignmentId: string }>) => void;
  openExam?: (target: Readonly<{ academyId: string; examId: string }>) => void;
  openLesson?: (target: Readonly<{ academyId: string; lessonId: string; title: string; unitId: string | null }>) => void;
}>;

export type NotificationsScreenProps = {
  service: NotificationsService;
  academicNotesService?: AcademicNotesService | null;
  scope: AccountScope;
  /** Connected academies for optional academy context switching and destination access checks. */
  academies: readonly NotificationsAcademy[];
  /** Optional Home context for rechecking access before following non-announcement destinations. */
  homeContext?: HomeContext | null;
  /** Initial academy scope (`null` for All academies). */
  initialAcademyId?: string | null;
  /** Initial filter (`all`, `unread`, or `notes`). */
  initialFilter?: InboxFilter;
  /** Optional announcement deep link to open immediately on mount. */
  initialAnnouncement?: Readonly<{ academyId: string; announcementId: string }> | null;
  /** Optional academic note deep link to open immediately on mount. */
  initialAcademicNote?: Readonly<{ academyId: string; noteId: string }> | null;
  hour12: boolean;
  /** Fixed clock for deterministic previews. */
  now?: Date;
  destinations?: NotificationsDestinations;
  onUnreadChanged?: (unread: number) => void;
  onContextLost?: () => void;
  onClose: () => void;
  /** True while this screen is focused (used to temporarily hide iOS pageSheet when pushing a linked class). */
  focused?: boolean;
  /** Preview-only helper to open the emoji picker initially when an announcement opens. */
  initialPickerOpen?: boolean;
};

/**
 * Focused Notifications inbox (no tab bar): All / Unread / Announcements filters, optional academy
 * context switcher, date-grouped rows, read-on-open, mark-all-read, announcement detail sheet with
 * reactions and permitted linked class navigation preserving sheet, filter, and scroll position.
 */
export function NotificationsScreen({
  service,
  academicNotesService = null,
  scope,
  academies,
  homeContext = null,
  initialAcademyId = null,
  initialFilter = "all",
  initialAnnouncement = null,
  initialAcademicNote = null,
  hour12,
  now: fixedNow,
  destinations,
  onUnreadChanged,
  onContextLost,
  onClose,
  focused = true,
  initialPickerOpen = false,
}: NotificationsScreenProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [academyPicker, setAcademyPicker] = useState(false);
  const [destinationNotice, setDestinationNotice] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [noteSheetOpen, setNoteSheetOpen] = useState(false);

  const [inbox] = useState(
    () =>
      new NotificationsInboxModel({
        service,
        scope,
        initialAcademyId,
        initialFilter,
        onUnreadChanged,
        onContextLost,
      }),
  );

  const [detail] = useState(
    () =>
      new AnnouncementDetailModel({
        service,
        scope,
        onOpenedRead: (announcementId) => inbox.markItemReadLocally(announcementId, "announcement"),
        onRemoved: (announcementId) => inbox.removeAnnouncementLocally(announcementId),
      }),
  );

  const [noteDetail] = useState(() =>
    academicNotesService
      ? new AcademicNoteDetailModel({
          service: academicNotesService,
          scope,
          onOpenedRead: (noteId) => inbox.markItemReadLocally(noteId, "academic_note"),
          onRemoved: (noteId) => inbox.removeAcademicNoteLocally(noteId),
        })
      : null,
  );

  useEffect(() => {
    inbox.start();
    return () => {
      inbox.dispose();
      detail.dispose();
      noteDetail?.dispose();
    };
  }, [inbox, detail, noteDetail]);

  useEffect(() => {
    if (!initialAnnouncement || !scope.isActive) return;
    setNoteSheetOpen(false);
    setSheetOpen(true);
    detail.open(initialAnnouncement.academyId, initialAnnouncement.announcementId);
  }, [initialAnnouncement?.academyId, initialAnnouncement?.announcementId, detail, scope]);

  useEffect(() => {
    if (!initialAcademicNote || !noteDetail || !scope.isActive) return;
    setSheetOpen(false);
    setNoteSheetOpen(true);
    noteDetail.open(initialAcademicNote.academyId, initialAcademicNote.noteId);
  }, [initialAcademicNote?.academyId, initialAcademicNote?.noteId, noteDetail, scope]);

  useModel(inbox);
  const now = fixedNow ?? new Date();
  const sections: readonly InboxSection[] = useMemo(
    () => groupInboxByDate(inbox.items, now, inbox.timeZone),
    [inbox.items, inbox.timeZone, fixedNow ? fixedNow.getTime() : Math.floor(now.getTime() / 60_000)],
  );

  const selectedAcademyName =
    academies.find((academy) => academy.id === inbox.academyId)?.name ?? "All academies";

  const openAnnouncement = (academyId: string, announcementId: string) => {
    setDestinationNotice(null);
    setNoteSheetOpen(false);
    setSheetOpen(true);
    detail.open(academyId, announcementId);
  };

  const openAcademicNote = (academyId: string, noteId: string) => {
    if (!noteDetail) {
      setDestinationNotice("This note isn't available to open right now.");
      return;
    }
    setDestinationNotice(null);
    setSheetOpen(false);
    setNoteSheetOpen(true);
    noteDetail.open(academyId, noteId);
  };

  const closeSheet = () => {
    setSheetOpen(false);
    detail.close();
  };

  const closeNoteSheet = () => {
    setNoteSheetOpen(false);
    noteDetail?.close();
  };

  const handleOpenNoteLink = (link: AcademicNoteLink) => {
    const target = link.target;
    if (target.kind === "session") {
      if (!destinations?.openClass) {
        setDestinationNotice("This class isn't available to open right now.");
        return;
      }
      if (homeContext && !canOpenRecords(homeContext, target.academyId, "attendance")) {
        setDestinationNotice("This class is no longer accessible for your account.");
        return;
      }
      setDestinationNotice(null);
      destinations.openClass({
        academyId: target.academyId,
        sessionId: target.sessionId,
        scheduleId: null,
      });
      return;
    }
    if (target.kind === "result") {
      if (homeContext && !canOpenRecords(homeContext, target.academyId, "results")) {
        setDestinationNotice("Results aren't available for this academy right now.");
        return;
      }
      setDestinationNotice(null);
      destinations?.openResults?.({ academyId: target.academyId });
      return;
    }
    if (homeContext && !canFollowRecordsLink(homeContext, target.academyId)) {
      setDestinationNotice("This item isn't available while academy access is restricted.");
      return;
    }
    setDestinationNotice(null);
    if (target.kind === "assignment") {
      destinations?.openAssignment?.({ academyId: target.academyId, assignmentId: target.assignmentId });
    } else if (target.kind === "exam") {
      destinations?.openExam?.({ academyId: target.academyId, examId: target.examId });
    } else if (target.kind === "content_lesson") {
      destinations?.openLesson?.({ academyId: target.academyId, lessonId: target.lessonId, title: target.title, unitId: null });
    }
  };

  const handleOpenLinkedClass = (linked: LinkedClass) => {
    if (!destinations?.openClass) {
      setDestinationNotice("This class isn't available to open right now.");
      return;
    }
    if (homeContext && !canOpenRecords(homeContext, linked.academyId, "attendance")) {
      setDestinationNotice("This class is no longer accessible for your account.");
      return;
    }
    setDestinationNotice(null);
    destinations.openClass({
      academyId: linked.academyId,
      sessionId: linked.sessionId,
      scheduleId: linked.scheduleId,
      startsAt: linked.scheduleId ? linked.startsAt : undefined,
    });
  };

  const handlePressItem = (item: InboxItem) => {
    setDestinationNotice(null);
    if (item.kind === "announcement") {
      openAnnouncement(item.academyId, item.id);
      return;
    }
    if (item.kind === "academic_note") {
      openAcademicNote(item.academyId, item.id);
      return;
    }
    void inbox.markNotificationRead(item);
    const target = item.target;
    if (!target) return;

    if (target.kind === "result") {
      if (homeContext && !canOpenRecords(homeContext, item.academyId, "results")) {
        setDestinationNotice("Results aren't available for this academy right now.");
        return;
      }
      destinations?.openResults?.({ academyId: item.academyId });
      return;
    }

    if (target.kind === "session" || target.kind === "schedule") {
      if (homeContext && !canOpenRecords(homeContext, item.academyId, "attendance")) {
        setDestinationNotice("This class isn't available for your academy right now.");
        return;
      }
      if (target.id) {
        destinations?.openClass?.({
          academyId: item.academyId,
          sessionId: target.kind === "session" ? target.id : null,
          scheduleId: target.kind === "schedule" ? target.id : null,
          startsAt: target.startsAt ?? undefined,
        });
      }
      return;
    }

    if (homeContext && !canFollowRecordsLink(homeContext, item.academyId)) {
      setDestinationNotice("This item isn't available while academy access is restricted.");
      return;
    }

    if (target.kind === "assignment" && target.id) {
      destinations?.openAssignment?.({ academyId: item.academyId, assignmentId: target.id });
    } else if (target.kind === "exam" && target.id) {
      destinations?.openExam?.({ academyId: item.academyId, examId: target.id });
    } else if (target.kind === "content_lesson" && target.id) {
      destinations?.openLesson?.({ academyId: item.academyId, lessonId: target.id, title: item.title, unitId: null });
    }
  };

  const header = (
    <View style={styles.headerBlock}>
      <AccountHeader
        title="Notifications"
        onBack={onClose}
        backLabel="Back to Home"
        right={
          <CircleIconButton
            icon="tick-02"
            label={inbox.unread > 0 ? `Mark all ${inbox.unread} as read` : "All notifications read"}
            disabled={inbox.unread === 0 || inbox.markingAllRead || inbox.phase === "loading"}
            onPress={() => void inbox.markAllRead()}
          />
        }
      />

      {academies.length > 1 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Academy filter, ${selectedAcademyName}`}
          accessibilityState={{ expanded: academyPicker }}
          onPress={() => setAcademyPicker(true)}
          style={({ pressed }) => [styles.academyChip, { backgroundColor: colors.surfaceMuted, opacity: pressed ? 0.7 : 1 }]}
        >
          <Icon name="school-01" size={16} color={colors.foreground} />
          <Text variant="label" numberOfLines={1} style={styles.academyChipLabel}>
            {selectedAcademyName}
          </Text>
          <Icon name="arrow-down-01" size={14} color={colors.mutedForeground} />
        </Pressable>
      ) : null}

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.segmentedScroll}
        contentContainerStyle={styles.segmentedScrollContent}
      >
        <View
          accessibilityRole="tablist"
          style={[styles.segmented, { backgroundColor: colors.surfaceMuted }]}
        >
          {INBOX_FILTERS.map((filter) => {
            const active = inbox.filter === filter;
            const showCount = filter === "unread" && inbox.unread > 0;
            const label = filterLabel(filter);
            return (
              <Pressable
                key={filter}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                accessibilityLabel={showCount ? `${label}, ${inbox.unread}` : label}
                onPress={() => inbox.setFilter(filter)}
                style={({ pressed }) => [
                  styles.segment,
                  active ? { backgroundColor: colors.background } : null,
                  pressed && !active ? { opacity: 0.7 } : null,
                ]}
              >
                <Text
                  variant="label"
                  style={{ color: active ? colors.foreground : colors.mutedForeground }}
                >
                  {label}
                </Text>
                {showCount ? (
                  <Text variant="label" style={{ color: colors.primary }}>
                    {inbox.unread}
                  </Text>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      </ScrollView>

      {inbox.refreshError ? (
        <InlineFeedback
          tone="warning"
          title={inbox.refreshError}
          actionLabel="Try again"
          onAction={() => inbox.refresh()}
        />
      ) : null}
      {inbox.actionError ? (
        <InlineFeedback
          tone="danger"
          title={inbox.actionError}
          actionLabel="Dismiss"
          onAction={() => inbox.clearActionError()}
        />
      ) : null}
      {destinationNotice ? (
        <InlineFeedback
          tone="warning"
          title={destinationNotice}
          actionLabel="Dismiss"
          onAction={() => setDestinationNotice(null)}
        />
      ) : null}
    </View>
  );

  const renderBody = () => {
    if (inbox.phase === "loading") {
      return (
        <View style={styles.bodyPad} accessible accessibilityLabel="Loading notifications">
          <SkeletonBlock height={18} width="28%" />
          {[0, 1, 2, 3].map((row) => (
            <View key={row} style={styles.skeletonRow}>
              <SkeletonBlock height={40} width={40} radius={RADII.md} />
              <View style={styles.skeletonText}>
                <SkeletonBlock height={15} width="64%" />
                <SkeletonBlock height={13} width="90%" />
                <SkeletonBlock height={11} width="42%" />
              </View>
            </View>
          ))}
        </View>
      );
    }

    if (inbox.phase === "failed") {
      return (
        <View style={styles.bodyPad}>
          <InlineFeedback
            tone="danger"
            title={inbox.error ?? "Couldn't load notifications."}
            actionLabel="Try again"
            onAction={() => inbox.retry()}
          />
        </View>
      );
    }

    if (sections.length === 0) {
      const copy = emptyCopy(inbox.filter);
      return (
        <View style={styles.bodyPad}>
          <EmptyState
            icon={inbox.filter === "notes" ? "notebook" : "notification-02"}
            title={copy.title}
            actionLabel={copy.showReset ? "Show all" : undefined}
            onAction={copy.showReset ? () => inbox.setFilter("all") : undefined}
          />
        </View>
      );
    }

    return null;
  };

  const isAndroid = Platform.OS === "android";

  return (
    <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: isAndroid ? insets.top : 0 }]}>
      <SectionList<InboxItem, InboxSection>
        sections={inbox.phase === "ready" ? sections : []}
        keyExtractor={(item) => `${item.kind}:${item.id}`}
        stickySectionHeadersEnabled={false}
        contentInsetAdjustmentBehavior="never"
        contentContainerStyle={[
          styles.listContent,
          {
            paddingTop: (isAndroid ? 0 : insets.top) + SPACING.sm,
            paddingBottom: insets.bottom + SPACING.xl,
          },
        ]}
        ListHeaderComponent={header}
        ListEmptyComponent={renderBody}
        ListFooterComponent={
          inbox.phase === "ready" && inbox.hasMore ? (
            <View style={styles.loadMore}>
              <Button
                label={inbox.loadingMore ? "Loading…" : "Load more"}
                variant="secondary"
                size="sm"
                disabled={inbox.loadingMore}
                onPress={() => void inbox.loadMore()}
              />
            </View>
          ) : undefined
        }
        refreshControl={
          <RefreshControl
            refreshing={inbox.refreshing}
            onRefresh={() => inbox.refresh()}
            tintColor={colors.mutedForeground}
            colors={[colors.primary]}
            progressBackgroundColor={colors.surfaceElevated}
          />
        }
        renderSectionHeader={({ section }) => (
          <View style={styles.sectionHeader}>
            <Text variant="section" accessibilityRole="header">
              {section.title}
            </Text>
          </View>
        )}
        renderItem={({ item, index, section }) => (
          <InboxRow
            item={item}
            now={now}
            hour12={hour12}
            timeZone={inbox.timeZone}
            showDivider={index < section.data.length - 1}
            onPress={() => handlePressItem(item)}
          />
        )}
      />

      {StatusBlur && insets.top > 0 ? (
        <StatusBlur
          pointerEvents="none"
          dark={colors.scheme === "dark"}
          style={[styles.status, { height: insets.top }]}
        />
      ) : null}

      <AnnouncementSheet
        visible={sheetOpen && focused}
        model={detail}
        hour12={hour12}
        now={fixedNow}
        onClose={closeSheet}
        onOpenClass={destinations?.openClass ? handleOpenLinkedClass : undefined}
        initialPickerOpen={initialPickerOpen}
      />

      {noteDetail ? (
        <AcademicNoteSheet
          visible={noteSheetOpen && focused}
          model={noteDetail}
          hour12={hour12}
          now={fixedNow}
          onClose={closeNoteSheet}
          onOpenLink={destinations ? handleOpenNoteLink : undefined}
        />
      ) : null}

      <Sheet visible={academyPicker} title="Academies" onClose={() => setAcademyPicker(false)}>
        <SheetRows>
          <ListRow
            title="All academies"
            accessibilityLabel={inbox.academyId === null ? "All academies, selected" : "All academies"}
            trailing={inbox.academyId === null ? <Icon name="tick-02" size={20} color={colors.primary} /> : undefined}
            showDivider={academies.length > 0}
            onPress={() => {
              setAcademyPicker(false);
              inbox.setAcademy(null);
            }}
          />
          {academies.map((academy, index) => {
            const selected = inbox.academyId === academy.id;
            return (
              <ListRow
                key={academy.id}
                title={academy.name}
                accessibilityLabel={selected ? `${academy.name}, selected` : academy.name}
                trailing={selected ? <Icon name="tick-02" size={20} color={colors.primary} /> : undefined}
                showDivider={index < academies.length - 1}
                onPress={() => {
                  setAcademyPicker(false);
                  inbox.setAcademy(academy.id);
                }}
              />
            );
          })}
        </SheetRows>
      </Sheet>
    </View>
  );
}

function InboxRow({
  item,
  now,
  hour12,
  timeZone,
  showDivider,
  onPress,
}: {
  item: InboxItem;
  now: Date;
  hour12: boolean;
  timeZone: string;
  showDivider: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const { icon, tone } = notificationIcon(item.kind);
  const palette = colors.status[tone];
  const preview = safeItemPreview(item);
  const meta = itemMetaLine(item);
  const stamp = formatRowTime(item.createdAt, now, hour12, timeZone);

  return (
    <View>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`${item.title}. ${preview ? `${preview}. ` : ""}${meta}. ${stamp}${item.read ? "" : ". Unread"}`}
        style={({ pressed }) => [styles.rowPressable, pressed ? { backgroundColor: colors.surfaceMuted } : null]}
      >
        <View style={styles.rowInner}>
          <View style={[styles.iconTile, { backgroundColor: palette.background }]}>
            <Icon name={icon} size={20} color={palette.foreground} />
          </View>
          <View style={styles.rowBody}>
            <View style={styles.rowTop}>
              <Text variant="bodyStrong" numberOfLines={1} style={styles.rowTitle}>
                {item.title}
              </Text>
              <View style={styles.rowStampWrap}>
                <Text variant="caption" tone="muted">
                  {stamp}
                </Text>
                {!item.read ? (
                  <View style={[styles.unreadDot, { backgroundColor: colors.primary }]} />
                ) : null}
              </View>
            </View>
            {preview ? (
              <Text variant="caption" tone="muted" numberOfLines={2} style={styles.rowPreview}>
                {preview}
              </Text>
            ) : null}
            <Text variant="caption" tone="muted" numberOfLines={1} style={styles.rowMeta}>
              {meta}
            </Text>
          </View>
        </View>
      </Pressable>
      {showDivider ? <Hairline /> : null}
    </View>
  );
}

export type NotificationsNavigationHook = Pick<HomeNavigation, "openClass" | "openResults" | "openAssignment" | "openExam" | "openLesson">;

const styles = StyleSheet.create({
  screen: { flex: 1 },
  status: { position: "absolute", top: 0, left: 0, right: 0 },
  listContent: {
    flexGrow: 1,
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
  },
  headerBlock: {
    paddingHorizontal: HOME_INSET,
    gap: SPACING.md,
    paddingBottom: SPACING.sm,
  },
  academyChip: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.xs,
    minHeight: 36,
    paddingHorizontal: SPACING.sm,
    borderRadius: RADII.pill,
  },
  academyChipLabel: { flexShrink: 1 },
  segmentedScroll: {
    flexGrow: 0,
    flexShrink: 0,
  },
  segmentedScrollContent: {
    flexGrow: 1,
  },
  segmented: {
    flexGrow: 1,
    flexDirection: "row",
    alignItems: "center",
    padding: 4,
    borderRadius: RADII.pill,
    gap: 4,
  },
  segment: {
    flexGrow: 1,
    flexShrink: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    minHeight: LAYOUT.minTapTarget,
    paddingHorizontal: SPACING.sm,
    borderRadius: RADII.pill,
  },
  sectionHeader: {
    paddingHorizontal: HOME_INSET,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.xs,
  },
  rowPressable: {
    minHeight: LAYOUT.rowMinHeight,
    paddingHorizontal: HOME_INSET,
    paddingVertical: SPACING.sm,
  },
  rowInner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: SPACING.sm,
  },
  iconTile: {
    width: 40,
    height: 40,
    borderRadius: RADII.md,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
  },
  rowBody: { flex: 1, minWidth: 0, gap: 2 },
  rowTop: { flexDirection: "row", alignItems: "center", gap: SPACING.xs },
  rowTitle: { flex: 1 },
  rowStampWrap: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 },
  unreadDot: { width: 8, height: 8, borderRadius: 4 },
  rowPreview: { lineHeight: 18 },
  rowMeta: { marginTop: 2 },
  bodyPad: { paddingHorizontal: HOME_INSET, paddingTop: SPACING.md, gap: SPACING.md },
  skeletonRow: { flexDirection: "row", alignItems: "flex-start", gap: SPACING.sm },
  skeletonText: { flex: 1, gap: SPACING.xs },
  loadMore: { alignItems: "center", paddingVertical: SPACING.md },
});
