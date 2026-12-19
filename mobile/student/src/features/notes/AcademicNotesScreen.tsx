import { requireNativeView, requireOptionalNativeModule } from "expo";
import { useEffect, useMemo, useState } from "react";
import {
  Platform,
  Pressable,
  RefreshControl,
  SectionList,
  StyleSheet,
  View,
  type ViewProps,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type {
  AcademicNoteLink,
  AcademicNoteListItem,
  AcademicNotesService,
} from "../../api/academicNotes.ts";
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
import { AccountHeader } from "../account/AccountHeader.tsx";
import { HOME_INSET } from "../home/HomeChrome.tsx";
import {
  formatDayHeading,
  formatRowTime,
  CAIRO_TIME_ZONE,
} from "../notifications/present.ts";
import { AcademicNoteSheet } from "./AcademicNoteSheet.tsx";
import { AcademicNoteDetailModel } from "./academicNoteDetailModel.ts";
import { AcademicNotesModel } from "./academicNotesModel.ts";

const StatusBlur =
  Platform.OS === "ios" && requireOptionalNativeModule("EdraStatusBlur")
    ? requireNativeView<ViewProps & { dark: boolean }>("EdraStatusBlur")
    : null;

export type AcademicNotesAcademy = Readonly<{ id: string; name: string }>;

export type AcademicNotesScreenProps = {
  service: AcademicNotesService;
  scope: AccountScope;
  academies: readonly AcademicNotesAcademy[];
  initialAcademyId?: string | null;
  initialNote?: Readonly<{ academyId: string; noteId: string }> | null;
  hour12: boolean;
  now?: Date;
  onOpenLink?: (link: AcademicNoteLink) => void;
  onUnreadChanged?: (unread: number) => void;
  onContextLost?: () => void;
  onBack: () => void;
  focused?: boolean;
};

type NotesSection = Readonly<{
  key: string;
  title: string;
  data: readonly AcademicNoteListItem[];
}>;

function dayKeyInZone(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value ?? "0000";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

function groupNotesByDate(
  items: readonly AcademicNoteListItem[],
  now: Date,
  timeZone = CAIRO_TIME_ZONE,
): NotesSection[] {
  const groups = new Map<string, AcademicNoteListItem[]>();
  for (const item of items) {
    const instant = new Date(item.createdAt);
    const key = Number.isNaN(instant.getTime()) ? "unknown" : dayKeyInZone(instant, timeZone);
    const bucket = groups.get(key);
    if (bucket) bucket.push(item);
    else groups.set(key, [item]);
  }
  return [...groups.entries()].map(([key, data]) => ({
    key,
    title: key === "unknown" ? "Earlier" : formatDayHeading(key, now, timeZone),
    data,
  }));
}

/**
 * Profile -> Academic notes screen.
 * Shows explicitly shared academic notes across connected academies with academy filtering,
 * shared read state with Notifications, author/time/academy/excerpt/update state, and
 * Shared note detail (without reactions).
 */
export function AcademicNotesScreen({
  service,
  scope,
  academies,
  initialAcademyId = null,
  initialNote = null,
  hour12,
  now: fixedNow,
  onOpenLink,
  onUnreadChanged,
  onContextLost,
  onBack,
  focused = true,
}: AcademicNotesScreenProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [academyPicker, setAcademyPicker] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);

  const [list] = useState(
    () =>
      new AcademicNotesModel({
        service,
        scope,
        initialAcademyId,
        onUnreadChanged,
        onContextLost,
      }),
  );

  const [detail] = useState(
    () =>
      new AcademicNoteDetailModel({
        service,
        scope,
        onOpenedRead: (noteId) => list.markReadLocally(noteId),
        onRemoved: (noteId) => list.removeLocally(noteId),
      }),
  );

  useEffect(() => {
    list.start();
    return () => {
      list.dispose();
      detail.dispose();
    };
  }, [list, detail]);

  useEffect(() => {
    if (!initialNote || !scope.isActive) return;
    setSheetOpen(true);
    detail.open(initialNote.academyId, initialNote.noteId);
  }, [initialNote?.academyId, initialNote?.noteId, detail, scope]);

  useModel(list);
  const now = fixedNow ?? new Date();
  const sections = useMemo(
    () => groupNotesByDate(list.items, now, list.timeZone),
    [list.items, list.timeZone, fixedNow ? fixedNow.getTime() : Math.floor(now.getTime() / 60_000)],
  );

  const selectedAcademyName =
    academies.find((academy) => academy.id === list.academyId)?.name ?? "All academies";

  const openNote = (academyId: string, noteId: string) => {
    setSheetOpen(true);
    detail.open(academyId, noteId);
  };

  const closeSheet = () => {
    setSheetOpen(false);
    detail.close();
  };

  const header = (
    <View style={styles.headerBlock}>
      <AccountHeader title="Academic notes" onBack={onBack} backLabel="Back to Profile" />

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

      {list.refreshError ? (
        <InlineFeedback
          tone="warning"
          title={list.refreshError}
          actionLabel="Try again"
          onAction={() => list.refresh()}
        />
      ) : null}
      {list.actionError ? (
        <InlineFeedback
          tone="danger"
          title={list.actionError}
          actionLabel="Dismiss"
          onAction={() => list.clearActionError()}
        />
      ) : null}
    </View>
  );

  const renderBody = () => {
    if (list.phase === "loading") {
      return (
        <View style={styles.bodyPad} accessible accessibilityLabel="Loading academic notes">
          <SkeletonBlock height={18} width="28%" />
          {[0, 1, 2].map((row) => (
            <View key={row} style={styles.skeletonRow}>
              <SkeletonBlock height={40} width={40} radius={RADII.md} />
              <View style={styles.skeletonText}>
                <SkeletonBlock height={15} width="54%" />
                <SkeletonBlock height={13} width="92%" />
                <SkeletonBlock height={11} width="42%" />
              </View>
            </View>
          ))}
        </View>
      );
    }

    if (list.phase === "failed") {
      return (
        <View style={styles.bodyPad}>
          <InlineFeedback
            tone="danger"
            title={list.error ?? "Couldn't load academic notes."}
            actionLabel="Try again"
            onAction={() => list.retry()}
          />
        </View>
      );
    }

    if (sections.length === 0) {
      return (
        <View style={styles.bodyPad}>
          <EmptyState
            icon="notebook"
            title={list.academyId ? "No academic notes for this academy" : "No academic notes yet"}
            actionLabel={list.academyId ? "All academies" : undefined}
            onAction={list.academyId ? () => list.setAcademy(null) : undefined}
          />
        </View>
      );
    }

    return null;
  };

  const isAndroid = Platform.OS === "android";

  return (
    <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: isAndroid ? insets.top : 0 }]}>
      <SectionList<AcademicNoteListItem, NotesSection>
        sections={list.phase === "ready" ? sections : []}
        keyExtractor={(item) => item.id}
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
          list.phase === "ready" && list.hasMore ? (
            <View style={styles.loadMore}>
              <Button
                label={list.loadingMore ? "Loading…" : "Load more"}
                variant="secondary"
                size="sm"
                disabled={list.loadingMore}
                onPress={() => void list.loadMore()}
              />
            </View>
          ) : undefined
        }
        refreshControl={
          <RefreshControl
            refreshing={list.refreshing}
            onRefresh={() => list.refresh()}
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
          <AcademicNoteRow
            item={item}
            now={now}
            hour12={hour12}
            timeZone={list.timeZone}
            showDivider={index < section.data.length - 1}
            onPress={() => openNote(item.academyId, item.id)}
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

      <AcademicNoteSheet
        visible={sheetOpen && focused}
        model={detail}
        hour12={hour12}
        now={fixedNow}
        onClose={closeSheet}
        onOpenLink={onOpenLink}
      />

      <Sheet visible={academyPicker} title="Academies" onClose={() => setAcademyPicker(false)}>
        <SheetRows>
          <ListRow
            title="All academies"
            accessibilityLabel={list.academyId === null ? "All academies, selected" : "All academies"}
            trailing={list.academyId === null ? <Icon name="tick-02" size={20} color={colors.primary} /> : undefined}
            showDivider={academies.length > 0}
            onPress={() => {
              setAcademyPicker(false);
              list.setAcademy(null);
            }}
          />
          {academies.map((academy, index) => {
            const selected = list.academyId === academy.id;
            return (
              <ListRow
                key={academy.id}
                title={academy.name}
                accessibilityLabel={selected ? `${academy.name}, selected` : academy.name}
                trailing={selected ? <Icon name="tick-02" size={20} color={colors.primary} /> : undefined}
                showDivider={index < academies.length - 1}
                onPress={() => {
                  setAcademyPicker(false);
                  list.setAcademy(academy.id);
                }}
              />
            );
          })}
        </SheetRows>
      </Sheet>
    </View>
  );
}

function AcademicNoteRow({
  item,
  now,
  hour12,
  timeZone,
  showDivider,
  onPress,
}: {
  item: AcademicNoteListItem;
  now: Date;
  hour12: boolean;
  timeZone: string;
  showDivider: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const palette = colors.status.info;
  const stamp = formatRowTime(item.createdAt, now, hour12, timeZone);
  const metaParts: string[] = [];
  if (item.updatedAt) metaParts.push("Updated");
  metaParts.push(item.academyName);
  const meta = metaParts.join(" · ");

  return (
    <View>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`${item.authorName}. ${item.excerpt}. ${meta}. ${stamp}${item.read ? "" : ". Unread"}`}
        style={({ pressed }) => [styles.rowPressable, pressed ? { backgroundColor: colors.surfaceMuted } : null]}
      >
        <View style={styles.rowInner}>
          <View style={[styles.iconTile, { backgroundColor: palette.background }]}>
            <Icon name="notebook" size={20} color={palette.foreground} />
          </View>
          <View style={styles.rowBody}>
            <View style={styles.rowTop}>
              <Text variant="bodyStrong" numberOfLines={1} style={styles.rowTitle}>
                {item.authorName}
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
            {item.excerpt ? (
              <Text variant="caption" tone="muted" numberOfLines={2} style={styles.rowPreview}>
                {item.excerpt}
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
