import { LessonAccess } from "./access/LessonAccess.tsx";
import { LessonMedia } from "./LessonMedia.tsx";
import { yearSpan } from "../academy/messages.ts";
import type { HomeContext } from "../home/seams.ts";
import { useEffect, useLayoutEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import type { LessonPage as LessonPageData } from "../../api/studentLessons.ts";
import { ArtworkBanner, Button, Hairline, Icon, InlineFeedback, LAYOUT, RADII, SPACING, Text, useTheme, type IconName } from "../../design/index.ts";
import { useHour12, useModel } from "../../services.tsx";
import type { LessonActionContext, LessonActions } from "./actions.ts";
import type { LessonsDestinationProps, LessonTarget } from "./destinations.ts";
import { lessonTarget } from "./library.ts";
import {
  canExtend,
  canRedeemCoupon,
  itemHandler,
  itemView,
  lessonAccess,
  prerequisiteViews,
  primaryPlay,
  type ItemView,
  type PrerequisiteView,
} from "./lessonPage.ts";
import { PAGE_MESSAGES } from "./messages.ts";
import { PageFrame, PageGate, PageSkeleton, PAGE_INSET } from "./PageChrome.tsx";
import { LessonModel } from "./pageModels.ts";
import { useLessonPages } from "./pagesContext.tsx";

/**
 * Milestone 13's lesson page (`LessonsDestinations.lesson`): the lesson's place, access and progress, unmet
 * prerequisites, its ordered material and related work, and the Next lesson. The same scoped playback and access services serve both tabs. Unbound actions hide their controls. The owning academy is fixed by the target, whatever Home's selection.
 */
export function LessonPage({ target, context, openLesson, close }: LessonsDestinationProps<LessonTarget>) {
  const { service, actions } = useLessonPages();
  const [model] = useState(() => new LessonModel({ service, onAccessLost: context.shell.reloadAcademies, scope: context.scope, academyId: target.academyId, lessonId: target.lessonId }));
  useEffect(() => {
    model.start();
    return () => model.dispose();
  }, [model]);
  const academy = context.academies.find((item) => item.id.toLowerCase() === target.academyId.toLowerCase());
  const known = context.academies.length > 0;
  useLayoutEffect(() => model.setContext({ academy, known, refreshCount: context.refreshCount }), [model, academy, known, context.refreshCount]);
  const state = useModel(model);
  const page = state.phase === "ready" ? state.value : null;
  const name = page?.academy.name ?? academy?.name ?? "";

  const nextLesson = page?.place.next ?? null;
  const currentArtwork = page?.lesson.artwork ?? target.artwork;
  const footer = nextLesson && openLesson ? (
    <>
      <Hairline />
      <NextLessonRow
        title={nextLesson.title}
        onPress={() => openLesson(lessonTarget(page!.academy.id, nextLesson, currentArtwork))}
      />
      <Hairline />
    </>
  ) : undefined;

  return (
    <PageFrame refreshing={state.refreshing} onRefresh={state.phase === "ready" ? () => model.refresh() : undefined} footer={footer}>
      {state.refreshError ? <InlineFeedback tone="warning" title={state.refreshError} actionLabel={PAGE_MESSAGES.retry} onAction={() => model.refresh()} /> : null}
      <PageGate
        state={state}
        academyName={name}
        missingTitle={state.phase === "failed" ? PAGE_MESSAGES.lessonFailed : PAGE_MESSAGES.lessonMissing}
        skeleton={<PageSkeleton label={PAGE_MESSAGES.loadingLesson} rows={4} />}
        onRetry={() => model.retry()}
        onBack={close}
        onSignOut={context.shell.signOut}
      />
      {page ? <LessonBody context={context} page={page} artwork={target.artwork} actions={actions} openLesson={openLesson} reload={() => model.reload()} /> : null}
    </PageFrame>
  );
}

function LessonBody({
  context,
  page,
  artwork: targetArtwork,
  actions: bindings,
  openLesson,
  reload,
}: {
  context: HomeContext;
  page: LessonPageData;
  artwork?: LessonTarget["artwork"];
  actions: LessonActions;
  openLesson?: (target: LessonTarget) => void;
  reload: () => void;
}) {
  const { colors } = useTheme();
  const hour12 = useHour12();
  const { lesson, academy } = page;
  const artwork = lesson.artwork ?? targetArtwork;
  const [mediaId, setMediaId] = useState<string | null>(null);
  const media: LessonActions = bindings.playback ? {
    ...bindings,
    play: ({ itemId }) => setMediaId(itemId),
    openDocument: ({ itemId }) => setMediaId(itemId),
  } : bindings;
  const actions: LessonActions = media.openAssessment || !context.openWork ? media : {
    ...media,
    openAssessment: ({ academyId, assessmentId, assessmentKind }) => context.openWork?.(assessmentKind === "assignment" ? { academyId, assignmentId: assessmentId } : { academyId, examId: assessmentId }, "Lesson"),
  };
  const accessService = bindings.lessonAccess;
  const showActions = accessService && (lesson.state === "expired" || lesson.state === "revoked" || lesson.lockReason === "access");
  const owning = context.academies.find((row) => row.id === academy.id);
  const year = context.detail?.academy.id === academy.id ? context.detail.startYear : null;
  const base: LessonActionContext = { academyId: academy.id, academyName: academy.name, lessonId: lesson.id, lessonTitle: lesson.title, reload };
  const access = lessonAccess(lesson, academy.name, undefined, hour12);
  const palette = colors.status[access.tone];
  const tint = access.tone === "neutral" ? colors.mutedForeground : palette.foreground;
  const play = actions.play ? primaryPlay(lesson) : null;
  const coupon = actions.redeemCoupon && canRedeemCoupon(lesson) ? lesson.couponType : null;
  const extend = actions.extendAccess && canExtend(lesson);
  const prerequisites = prerequisiteViews(lesson);
  const items = lesson.items.map((item) => itemView(item, lesson));
  const open = (target: { id: string; title: string }) => (openLesson ? () => openLesson(lessonTarget(academy.id, target, artwork)) : undefined);
  const completed = lesson.progress?.completed ?? 0;
  const total = lesson.progress?.total ?? 0;
  const hasProgress = total > 0;
  const progressPercent = hasProgress ? Math.floor((completed / total) * 100) : 0;
  const showStatus = lesson.state === "locked" || lesson.state === "expired" || lesson.state === "revoked";
  const heroPlay = play && !showActions ? play : null;

  const openItem = (view: ItemView) => {
    if (bindings.playback && !view.locked && view.item.kind === "answer") return () => setMediaId(view.item.id);
    if (!itemHandler(view, actions)) return undefined;
    const { item } = view;
    switch (view.action) {
      case "play":
        return () => actions.play?.({ ...base, itemId: item.id, itemTitle: item.title, positionSeconds: item.progress?.positionSeconds ?? null });
      case "document":
        return () => actions.openDocument?.({ ...base, itemId: item.id, itemTitle: item.title });
      case "assessment":
      case "answers":
        return () =>
          item.assessmentId && item.assessmentKind
            ? actions.openAssessment?.({ ...base, assessmentId: item.assessmentId, assessmentKind: item.assessmentKind, title: item.title, answers: view.action === "answers" })
            : undefined;
    }
  };

  const openPrerequisite = (view: PrerequisiteView) => {
    const { prerequisite } = view;
    if (prerequisite.kind === "access") return open({ id: prerequisite.lessonId, title: prerequisite.lessonTitle || prerequisite.title });
    const assessmentId = prerequisite.assessmentId;
    if (!actions.openAssessment || !assessmentId) return undefined;
    const kind = prerequisite.kind;
    return () =>
      actions.openAssessment?.({
        ...base,
        lessonId: prerequisite.lessonId,
        lessonTitle: prerequisite.lessonTitle,
        assessmentId,
        assessmentKind: kind,
        title: prerequisite.title,
        answers: false,
      });
  };

  return (
    <>
      <View style={styles.summary}>
        <ArtworkBanner
          artwork={artwork?.id}
          color={artwork?.color}
          minHeight={156}
          contentStyle={styles.artworkContent}
          accessibilityLabel={lesson.title}
        >
          <View
            accessible
            accessibilityRole="header"
            accessibilityLabel={[
              lesson.title,
              academy.name,
              hasProgress ? `Progress ${progressPercent} percent, ${PAGE_MESSAGES.activities(completed, total)}` : null,
            ].filter(Boolean).join(", ")}
            style={styles.artworkCopy}
          >
            <View style={styles.heroHeader}>
              <Text variant="caption" tone="onBanner" style={styles.heroOverline} numberOfLines={1}>
                {academy.name}
              </Text>
              <Text
                variant="title"
                tone="onBanner"
                style={
                  lesson.title.length > 34
                    ? styles.heroTitleCompact
                    : lesson.title.length > 20
                      ? styles.heroTitleMedium
                      : styles.heroTitle
                }
                numberOfLines={2}
                adjustsFontSizeToFit
                minimumFontScale={0.7}
              >
                {lesson.title}
              </Text>
            </View>
            {heroPlay || hasProgress ? (
              <View style={styles.heroFooter}>
                {heroPlay ? (
                  <Button
                    label={heroPlay.label}
                    variant="secondary"
                    size="sm"
                    leadingIcon="play"
                    style={styles.heroButton}
                    onPress={() => actions.play?.({ ...base, itemId: heroPlay.item.id, itemTitle: heroPlay.item.title, positionSeconds: heroPlay.item.progress?.positionSeconds ?? null })}
                  />
                ) : null}
                {hasProgress ? (
                  <View style={styles.heroProgress}>
                    <Text variant="caption" tone="onBanner" style={[styles.heroProgressLabel, styles.tabular]} numberOfLines={1}>
                      {progressPercent}% · {completed}/{total}
                    </Text>
                    <View style={styles.heroProgressTrack} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
                      <View style={[styles.heroProgressFill, { width: `${progressPercent}%` }]} />
                    </View>
                  </View>
                ) : null}
              </View>
            ) : null}
          </View>
        </ArtworkBanner>

        {showStatus ? (
          <View style={styles.status} accessible accessibilityRole={access.tone === "danger" || access.tone === "warning" ? "alert" : "summary"} accessibilityLabel={[access.title, access.detail, !hasProgress ? access.activities : null].filter(Boolean).join(". ")}>
            <View style={[styles.statusIcon, { backgroundColor: access.tone === "neutral" ? colors.surfaceMuted : palette.background }]}>
              <Icon name={access.icon} size={20} color={tint} opticallyCenter={access.icon === "play"} />
            </View>
            <View style={styles.grow}>
              <Text variant="bodyStrong">{access.title}</Text>
              {access.detail || (!hasProgress && access.activities) ? (
                <Text variant="caption" tone="muted">
                  {[access.detail, !hasProgress ? access.activities : null].filter(Boolean).join(" · ")}
                </Text>
              ) : null}
            </View>
          </View>
        ) : null}
      </View>

      {mediaId && bindings.playback && owning?.access === "active" ? (
        <LessonMedia page={page} scope={context.scope} playback={bindings.playback} itemId={mediaId}
          onSelect={setMediaId} onClose={() => { setMediaId(null); context.shell.refreshLearning(); }} onReload={reload} />
      ) : null}
      {showActions && accessService ? (
        <LessonAccess key={`${context.scope.userId}|${academy.id}|${lesson.id}`}
          input={{ ...lesson, lessonId: lesson.id, academyId: academy.id, academyName: academy.name,
            academyAccess: owning?.access ?? "no_current_year", yearLabel: year ? yearSpan(year) : null }}
          service={accessService} scope={context.scope} hideStatus={showStatus}
          onGranted={context.shell.refreshLearning} onReread={context.shell.refreshLearning}
          onOpenPrerequisite={openLesson ? (item) => openLesson({ academyId: academy.id, lessonId: item.lessonId, title: item.lessonTitle }) : undefined}
        />
      ) : null}

      {!heroPlay && (play || coupon || extend || (access.blocker && openLesson)) ? (
        <View style={styles.actions}>
          {play ? (
            <Button
              label={play.label}
              leadingIcon="play"
              fullWidth
              onPress={() => actions.play?.({ ...base, itemId: play.item.id, itemTitle: play.item.title, positionSeconds: play.item.progress?.positionSeconds ?? null })}
            />
          ) : null}
          {access.blocker && openLesson ? (
            <Button label={PAGE_MESSAGES.openBlocker(access.blocker.title)} variant="secondary" fullWidth onPress={open({ id: access.blocker.lessonId, title: access.blocker.title })} />
          ) : null}
          {extend ? (
            <Button label={PAGE_MESSAGES.extend} leadingIcon="calendar-03" fullWidth onPress={() => actions.extendAccess?.({ ...base, expiredAt: lesson.access.expiresAt })} />
          ) : null}
          {coupon ? (
            <Button label={PAGE_MESSAGES.redeemCoupon} variant="secondary" fullWidth onPress={() => actions.redeemCoupon?.({ ...base, couponType: coupon })} />
          ) : null}
        </View>
      ) : null}

      {!showActions && prerequisites.length ? (
        <View style={styles.section}>
          <Text variant="section" accessibilityRole="header">
            {PAGE_MESSAGES.prerequisites}
          </Text>
          <View style={styles.bleed}>
            <Hairline />
            {prerequisites.map((view) => (
              <View key={`${view.prerequisite.kind}:${view.prerequisite.lessonId}:${view.prerequisite.assessmentId ?? ""}`}>
                <Row
                  icon={view.satisfied ? "checkmark-circle-02" : "lock-password"}
                  iconTone={view.satisfied ? "success" : "neutral"}
                  title={view.title}
                  subtitle={view.subtitle}
                  trailing={view.status}
                  onPress={openPrerequisite(view)}
                />
                <Hairline />
              </View>
            ))}
          </View>
        </View>
      ) : null}

      <View style={styles.section}>
        <View style={styles.sectionHeading}>
          <Text variant="section" accessibilityRole="header">Course content</Text>
          <Text variant="caption" tone="muted" style={styles.tabular}>{items.length} {items.length === 1 ? "item" : "items"}</Text>
        </View>
        {items.length ? (
          <View style={styles.bleed}>
            <Hairline />
            {items.map((view, index) => {
              const isNextItem = heroPlay?.item.id === view.item.id && lesson.state !== "completed";
              return (
                <View key={view.item.id}>
                  <Row
                    icon={view.locked ? "lock-password" : view.completed ? "checkmark-circle-02" : view.icon}
                    iconTone={view.locked ? "muted" : view.completed ? "success" : isNextItem ? "primary" : "neutral"}
                    title={view.item.title}
                    subtitle={view.subtitle}
                    trailing={view.locked ? PAGE_MESSAGES.unavailableItem : null}
                    muted={view.locked}
                    highlighted={isNextItem}
                    onPress={openItem(view)}
                  />
                  {index < items.length - 1 ? <Hairline /> : null}
                </View>
              );
            })}
          </View>
        ) : (
          <Text variant="body" tone="muted">
            {PAGE_MESSAGES.noMaterial}
          </Text>
        )}
      </View>
    </>
  );
}

/** Compact Next lesson footer row: label on the left, single-line title and chevron on the right, no icon tile. */
function NextLessonRow({ title, onPress }: { title: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${PAGE_MESSAGES.nextLesson}, ${title}`}
      style={({ pressed }) => [styles.nextRow, pressed ? { backgroundColor: colors.surfaceMuted } : null]}
    >
      <Text variant="label" tone="muted" style={styles.nextLabel}>
        {PAGE_MESSAGES.nextLesson}
      </Text>
      <View style={styles.nextTrailing}>
        <Text variant="bodyStrong" numberOfLines={1} ellipsizeMode="tail" style={styles.nextTitle}>
          {title}
        </Text>
        <Icon name="chevron-right" size={16} color={colors.mutedForeground} />
      </View>
    </Pressable>
  );
}

/** A full-width activity row: icon tile, title and facts, optional state text, and a chevron only when it opens. */
function Row({
  icon,
  iconTone,
  title,
  subtitle,
  overline,
  trailing,
  muted = false,
  highlighted = false,
  onPress,
}: {
  icon: IconName;
  iconTone: "success" | "primary" | "neutral" | "muted";
  title: string;
  subtitle?: string | null;
  overline?: string;
  trailing?: string | null;
  muted?: boolean;
  highlighted?: boolean;
  onPress?: () => void;
}) {
  const { colors } = useTheme();
  const tileBackground =
    iconTone === "success"
      ? colors.status.success.background
      : iconTone === "primary"
        ? colors.primaryTint
        : colors.surfaceMuted;
  const tint =
    iconTone === "success"
      ? colors.status.success.foreground
      : iconTone === "primary"
        ? colors.primaryTintForeground
        : iconTone === "muted"
          ? colors.mutedForeground
          : colors.foreground;
  const label = [overline, title, subtitle, trailing].filter(Boolean).join(", ");
  const content = (
    <>
      <View style={[styles.tile, { backgroundColor: tileBackground }]}>
        <Icon name={icon} size={20} color={tint} />
      </View>
      <View style={styles.grow}>
        {overline ? (
          <Text variant="caption" tone="muted">
            {overline}
          </Text>
        ) : null}
        <Text variant="bodyStrong" tone={muted ? "muted" : "default"} numberOfLines={2}>
          {title}
        </Text>
        {subtitle ? (
          <Text variant="caption" tone="muted" numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing ? (
        <Text variant="label" tone="muted">
          {trailing}
        </Text>
      ) : null}
      {onPress ? <Icon name="chevron-right" size={16} color={colors.mutedForeground} /> : null}
    </>
  );
  const rowStyle = [styles.row, highlighted ? { backgroundColor: colors.surfaceMuted } : null];
  return onPress ? (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        ...rowStyle,
        pressed ? { backgroundColor: highlighted ? colors.secondaryPressed : colors.surfaceMuted } : null,
      ]}
    >
      {content}
    </Pressable>
  ) : (
    <View accessible accessibilityLabel={label} style={rowStyle}>
      {content}
    </View>
  );
}

const styles = StyleSheet.create({
  summary: { gap: SPACING.md, marginHorizontal: -SPACING.xxs },
  heading: { gap: SPACING.xxs },
  artworkContent: { flexGrow: 1, paddingHorizontal: SPACING.lg, paddingVertical: SPACING.md, maxWidth: "100%", justifyContent: "space-between" },
  artworkCopy: { flexGrow: 1, justifyContent: "space-between", gap: SPACING.md },
  heroHeader: { flexGrow: 1, justifyContent: "center", maxWidth: "74%", gap: 2 },
  heroOverline: { opacity: 0.6 },
  heroTitle: { fontSize: 26, lineHeight: 30 },
  heroTitleMedium: { fontSize: 22, lineHeight: 26 },
  heroTitleCompact: { fontSize: 18, lineHeight: 22 },
  heroFooter: { flexDirection: "row", alignItems: "center", gap: SPACING.sm },
  heroButton: { flexShrink: 0, minHeight: 34, paddingHorizontal: SPACING.sm + 2 },
  heroProgress: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: SPACING.xs },
  heroProgressTrack: { flex: 1, height: 4, borderRadius: RADII.pill, backgroundColor: "rgba(255, 255, 255, 0.24)", overflow: "hidden" },
  heroProgressFill: { height: "100%", borderRadius: RADII.pill, backgroundColor: "#FFFFFF" },
  heroProgressLabel: { opacity: 0.88, flexShrink: 0 },
  status: { flexDirection: "row", alignItems: "center", gap: SPACING.sm, marginHorizontal: SPACING.xxs },
  statusIcon: { width: 40, height: 40, borderRadius: RADII.md, alignItems: "center", justifyContent: "center" },
  grow: { flex: 1, minWidth: 0, gap: 2 },
  actions: { gap: SPACING.sm },
  tabular: { fontVariant: ["tabular-nums"] },
  section: { gap: SPACING.xs },
  sectionHeading: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: SPACING.sm },
  bleed: { marginHorizontal: -PAGE_INSET },
  row: { flexDirection: "row", alignItems: "center", gap: SPACING.sm, minHeight: LAYOUT.rowMinHeight, paddingHorizontal: PAGE_INSET, paddingVertical: SPACING.sm },
  nextRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACING.md, minHeight: LAYOUT.minTapTarget + 8, paddingHorizontal: PAGE_INSET, paddingVertical: SPACING.sm },
  nextLabel: { flexShrink: 0 },
  nextTrailing: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: SPACING.xs },
  nextTitle: { flexShrink: 1, textAlign: "right" },
  tile: { width: 40, height: 40, borderRadius: RADII.md, alignItems: "center", justifyContent: "center" },
});
