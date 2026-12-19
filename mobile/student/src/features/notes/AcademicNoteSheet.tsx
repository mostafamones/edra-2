import { StyleSheet, View } from "react-native";

import type { AcademicNoteLink } from "../../api/academicNotes.ts";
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
  type IconName,
} from "../../design/index.ts";
import { useModel } from "../../services.tsx";
import { authorInitials, formatAnnouncementTime, formatLinkedClassTime } from "../notifications/present.ts";
import type { AcademicNoteDetailModel } from "./academicNoteDetailModel.ts";

export type AcademicNoteSheetProps = {
  visible: boolean;
  model: AcademicNoteDetailModel;
  hour12: boolean;
  now?: Date;
  onClose: () => void;
  /** Called when the student taps a permitted subject link row (rechecked before navigation). */
  onOpenLink?: (link: AcademicNoteLink) => void;
};

function linkIcon(kind: AcademicNoteLink["kind"]): IconName {
  switch (kind) {
    case "session":
      return "calendar-clock";
    case "assignment":
      return "file-edit";
    case "exam":
      return "clock-01";
    case "content_lesson":
      return "book-open-01";
    case "result":
      return "trophy";
  }
}

function linkSubtitle(link: AcademicNoteLink, now: Date, hour12: boolean, timeZone: string): string | undefined {
  switch (link.target.kind) {
    case "session":
      return link.target.startsAt
        ? formatLinkedClassTime(
            {
              academyId: link.target.academyId,
              sessionId: link.target.sessionId,
              scheduleId: null,
              title: link.label,
              startsAt: link.target.startsAt,
              endsAt: link.target.endsAt,
              location: link.target.location,
            },
            now,
            hour12,
            timeZone,
          )
        : "Class";
    case "assignment":
      return "Assignment";
    case "exam":
      return "Exam";
    case "content_lesson":
      return "Lesson";
    case "result":
      return "Result";
  }
}

/**
 * Shared note native detail sheet for explicitly shared academic notes.
 * Shows academy artwork, level/group context, author initials and name, publication timestamp
 * (and Updated state when explicitly re-shared), plain-text body paragraphs, and any permitted
 * subject link rows. Never renders reactions, reaction picker, add button, or reserved space.
 */
export function AcademicNoteSheet({
  visible,
  model,
  hour12,
  now = new Date(),
  onClose,
  onOpenLink,
}: AcademicNoteSheetProps) {
  const { colors } = useTheme();
  const state = useModel(model).state;

  return (
    <Sheet visible={visible} title="Shared note" onClose={onClose} scrollable>
      {state.status === "loading" || state.status === "idle" ? (
        <View style={styles.skeleton} accessible accessibilityLabel="Loading shared note">
          <SkeletonBlock height={108} width="100%" />
          <View style={styles.authorSkeleton}>
            <SkeletonBlock height={38} width={38} radius={RADII.pill} />
            <View style={styles.authorSkeletonText}>
              <SkeletonBlock height={15} width="45%" />
              <SkeletonBlock height={12} width="32%" />
            </View>
          </View>
          <SkeletonBlock height={24} width="64%" />
          <SkeletonBlock height={16} width="100%" />
          <SkeletonBlock height={16} width="88%" />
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
          icon="notebook"
          title="Note withdrawn"
          actionLabel="Close"
          onAction={onClose}
        />
      ) : state.status === "unavailable" ? (
        <EmptyState
          icon="notebook"
          title="This note is no longer available"
          actionLabel="Close"
          onAction={onClose}
        />
      ) : (
        <View style={styles.content}>
          <ArtworkBanner
            artwork={state.note.academy.bannerArtwork ?? state.note.academy.icon}
            color={state.note.academy.bannerColor}
            variant="banner"
            minHeight={104}
            accessibilityLabel=""
          >
            <View style={styles.bannerText}>
              <Text variant="section" tone="onBanner" numberOfLines={2}>
                {state.note.academy.name}
              </Text>
              {contextSubtitle(state.note.context) ? (
                <Text variant="caption" tone="onBanner" numberOfLines={1}>
                  {contextSubtitle(state.note.context)}
                </Text>
              ) : null}
            </View>
          </ArtworkBanner>

          <View style={styles.authorRow}>
            <View style={[styles.avatar, { backgroundColor: colors.primaryTint }]}>
              <Text variant="label" style={{ color: colors.primaryTintForeground }} maxFontSizeMultiplier={1.3}>
                {authorInitials(state.note.author.name)}
              </Text>
            </View>
            <View style={styles.authorMeta}>
              <Text variant="bodyStrong" numberOfLines={1}>
                {state.note.author.name ?? "Academy staff"}
              </Text>
              <Text variant="caption" tone="muted" numberOfLines={1}>
                {formatAnnouncementTime(state.note.publishedAt, now, hour12, state.note.timeZone)}
                {state.note.updatedAt ? " · Updated" : ""}
              </Text>
            </View>
          </View>

          <View style={styles.bodyBlock}>
            <Text variant="title" accessibilityRole="header">
              {state.note.title}
            </Text>
            {state.note.body
              .split(/\n{2,}/)
              .map((paragraph) => paragraph.trim())
              .filter(Boolean)
              .map((paragraph, index) => (
                <Text key={index} variant="body" style={styles.paragraph}>
                  {paragraph}
                </Text>
              ))}
          </View>

          {state.note.links.length > 0 && onOpenLink ? (
            <View style={styles.linksWrap}>
              <Hairline />
              {state.note.links.map((link, index) => (
                <ListRow
                  key={`${link.kind}:${index}`}
                  title={link.label}
                  subtitle={linkSubtitle(link, now, hour12, state.note.timeZone)}
                  leadingIcon={linkIcon(link.kind)}
                  showChevron
                  showDivider={index < state.note.links.length - 1}
                  onPress={() => onOpenLink(link)}
                />
              ))}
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
  linksWrap: { marginHorizontal: -LAYOUT.screenInset, marginTop: SPACING.xs },
});
