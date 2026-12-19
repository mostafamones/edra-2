import { StyleSheet, View } from "react-native";

import type { LinkedClass } from "../../api/notifications.ts";
import {
  ArtworkBanner,
  EmptyState,
  Hairline,
  InlineFeedback,
  LAYOUT,
  ListRow,
  RADII,
  SPACING,
  Sheet,
  SkeletonBlock,
  Text,
  useTheme,
} from "../../design/index.ts";
import { useModel } from "../../services.tsx";
import type { AnnouncementDetailModel } from "./announcementModel.ts";
import { authorInitials, formatAnnouncementTime, formatLinkedClassTime } from "./present.ts";
import { ReactionControls } from "./ReactionControls.tsx";

export type AnnouncementSheetProps = {
  visible: boolean;
  model: AnnouncementDetailModel;
  hour12: boolean;
  now?: Date;
  onClose: () => void;
  /** Called when the student taps the permitted linked class row. */
  onOpenClass?: (linked: LinkedClass) => void;
  /** Preview-only helper to open the emoji picker initially. */
  initialPickerOpen?: boolean;
};

/**
 * Announcement-only native detail sheet. Shows academy artwork, level/group context, author initials
 * and name, publication timestamp, title, plain-text body paragraphs, reaction controls, and any
 * permitted linked class row. Clears content immediately on withdrawal or lost authority.
 */
export function AnnouncementSheet({
  visible,
  model,
  hour12,
  now = new Date(),
  onClose,
  onOpenClass,
  initialPickerOpen = false,
}: AnnouncementSheetProps) {
  const { colors } = useTheme();
  const state = useModel(model).state;
  const reactionBusy = model.reactionBusy;
  const reactionError = model.reactionError;

  return (
    <Sheet visible={visible} title="Shared note" onClose={onClose} scrollable>
      {state.status === "loading" || state.status === "idle" ? (
        <View style={styles.skeleton} accessible accessibilityLabel="Loading announcement">
          <SkeletonBlock height={108} width="100%" />
          <View style={styles.authorSkeleton}>
            <SkeletonBlock height={38} width={38} radius={RADII.pill} />
            <View style={styles.authorSkeletonText}>
              <SkeletonBlock height={15} width="45%" />
              <SkeletonBlock height={12} width="32%" />
            </View>
          </View>
          <SkeletonBlock height={24} width="78%" />
          <SkeletonBlock height={16} width="100%" />
          <SkeletonBlock height={16} width="92%" />
          <SkeletonBlock height={16} width="68%" />
        </View>
      ) : state.status === "failed" ? (
        <InlineFeedback
          tone="danger"
          title={state.message}
          actionLabel="Try again"
          onAction={() => model.retry()}
        />
      ) : state.status === "withdrawn" ? (
        <EmptyState
          icon="megaphone-01"
          title="Announcement withdrawn"
          actionLabel="Close"
          onAction={onClose}
        />
      ) : state.status === "unavailable" ? (
        <EmptyState
          icon="megaphone-01"
          title="This announcement is no longer available"
          actionLabel="Close"
          onAction={onClose}
        />
      ) : (
        <View style={styles.content}>
          <ArtworkBanner
            artwork={state.announcement.academy.bannerArtwork ?? state.announcement.academy.icon}
            color={state.announcement.academy.bannerColor}
            variant="banner"
            minHeight={104}
            accessibilityLabel=""
          >
            <View style={styles.bannerText}>
              <Text variant="section" tone="onBanner" numberOfLines={2}>
                {state.announcement.academy.name}
              </Text>
              {contextSubtitle(state.announcement.context) ? (
                <Text variant="caption" tone="onBanner" numberOfLines={1}>
                  {contextSubtitle(state.announcement.context)}
                </Text>
              ) : null}
            </View>
          </ArtworkBanner>

          <View style={styles.authorRow}>
            <View style={[styles.avatar, { backgroundColor: colors.primaryTint }]}>
              <Text variant="label" style={{ color: colors.primaryTintForeground }} maxFontSizeMultiplier={1.3}>
                {authorInitials(state.announcement.author.name)}
              </Text>
            </View>
            <View style={styles.authorMeta}>
              <Text variant="bodyStrong" numberOfLines={1}>
                {state.announcement.author.name ?? "Academy staff"}
              </Text>
              <Text variant="caption" tone="muted" numberOfLines={1}>
                {formatAnnouncementTime(state.announcement.publishedAt, now, hour12, state.announcement.timeZone)}
                {state.announcement.editedAt ? " · Edited" : ""}
              </Text>
            </View>
          </View>

          <View style={styles.bodyBlock}>
            <Text variant="title" accessibilityRole="header">
              {state.announcement.title}
            </Text>
            {state.announcement.body
              .split(/\n{2,}/)
              .map((paragraph) => paragraph.trim())
              .filter(Boolean)
              .map((paragraph, index) => (
                <Text key={index} variant="body" style={styles.paragraph}>
                  {paragraph}
                </Text>
              ))}
          </View>

          <ReactionControls
            reactions={state.announcement.reactions}
            myReaction={state.announcement.myReaction}
            busy={reactionBusy}
            error={reactionError}
            onSelect={(emoji) => void model.toggleReaction(emoji)}
            onRetry={model.pendingRetryChoice !== undefined ? () => void model.retryReaction() : undefined}
            initialPickerOpen={initialPickerOpen}
          />

          {state.announcement.linkedClass && onOpenClass ? (
            <View style={styles.classWrap}>
              <Hairline />
              <ListRow
                title={state.announcement.linkedClass.title}
                subtitle={formatLinkedClassTime(
                  state.announcement.linkedClass,
                  now,
                  hour12,
                  state.announcement.timeZone,
                )}
                leadingIcon="calendar-clock"
                showChevron
                onPress={() => {
                  if (state.announcement.linkedClass) onOpenClass(state.announcement.linkedClass);
                }}
              />
            </View>
          ) : null}
        </View>
      )}
    </Sheet>
  );
}

function contextSubtitle(context: Readonly<{ level?: string; group?: string }> | null): string | null {
  if (!context) return null;
  const parts = [context.level, context.group].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

const styles = StyleSheet.create({
  skeleton: { gap: SPACING.md, paddingBottom: SPACING.sm },
  authorSkeleton: { flexDirection: "row", alignItems: "center", gap: SPACING.sm },
  authorSkeletonText: { flex: 1, gap: SPACING.xs },
  content: { gap: SPACING.md, paddingBottom: SPACING.sm },
  bannerText: { gap: SPACING.xxs },
  authorRow: { flexDirection: "row", alignItems: "center", gap: SPACING.sm },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: RADII.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  authorMeta: { flex: 1, minWidth: 0, gap: 2 },
  bodyBlock: { gap: SPACING.sm },
  paragraph: { lineHeight: 22 },
  classWrap: { marginHorizontal: -LAYOUT.screenInset, marginTop: SPACING.xs },
});
