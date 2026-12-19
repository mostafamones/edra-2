import { LessonAccess } from "./access/LessonAccess.tsx";
import { LessonMedia } from "./LessonMedia.tsx";
import { yearSpan } from "../academy/messages.ts";
import type { HomeContext } from "../home/seams.ts";
import { useEffect, useLayoutEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import type { LessonPage as LessonPageData } from "../../api/studentLessons.ts";
import { Button, Hairline, Icon, InlineFeedback, LAYOUT, RADII, SPACING, Text, useTheme, type IconName } from "../../design/index.ts";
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

  return (
    <PageFrame refreshing={state.refreshing} onRefresh={state.phase === "ready" ? () => model.refresh() : undefined}>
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
      {page ? <LessonBody context={context} page={page} actions={actions} openLesson={openLesson} reload={() => model.reload()} /> : null}
    </PageFrame>
  );
}

function LessonBody({
  context,
  page,
  actions: bindings,
  openLesson,
  reload,
}: {
  context: HomeContext;
  page: LessonPageData;
  actions: LessonActions;
  openLesson?: (target: LessonTarget) => void;
  reload: () => void;
}) {
  const { colors } = useTheme();
  const hour12 = useHour12();
  const { lesson, academy, place } = page;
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
  const path = place.path.map((section) => section.title).join(" · ");
  const open = (target: { id: string; title: string }) => (openLesson ? () => openLesson(lessonTarget(academy.id, target)) : undefined);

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
      {/* Lesson reads carry no artwork, so a plain heading replaces a banner that could only show unrelated fallback art. */}
      <View style={styles.summary}>
        <View accessible accessibilityRole="header" accessibilityLabel={[lesson.title, academy.name, path].filter(Boolean).join(", ")} style={styles.heading}>
          <Text variant="caption" tone="muted" numberOfLines={1}>
            {academy.name}
          </Text>
          <Text variant="title" numberOfLines={3}>
            {lesson.title}
          </Text>
          {path ? (
            <Text variant="caption" tone="muted" numberOfLines={2}>
              {path}
            </Text>
          ) : null}
        </View>

        {showActions && accessService ? null : (
          <View style={styles.status} accessible accessibilityRole={access.tone === "danger" || access.tone === "warning" ? "alert" : "summary"} accessibilityLabel={[access.title, access.detail, access.activities].filter(Boolean).join(". ")}>
            <View style={[styles.statusIcon, { backgroundColor: access.tone === "neutral" ? colors.surfaceMuted : palette.background }]}>
              <Icon name={access.icon} size={18} color={tint} opticallyCenter={access.icon === "play"} />
            </View>
            <View style={styles.grow}>
              <Text variant="bodyStrong">{access.title}</Text>
              {access.detail || access.activities ? (
                <Text variant="caption" tone="muted">
                  {[access.detail, access.activities].filter(Boolean).join(" · ")}
                </Text>
              ) : null}
            </View>
          </View>
        )}
      </View>

      {mediaId && bindings.playback && owning?.access === "active" ? (
        <LessonMedia page={page} scope={context.scope} playback={bindings.playback} itemId={mediaId}
          onSelect={setMediaId} onClose={() => { setMediaId(null); context.shell.refreshLearning(); }} onReload={reload} />
      ) : null}
      {showActions && accessService ? (
        <LessonAccess key={`${context.scope.userId}|${academy.id}|${lesson.id}`}
          input={{ ...lesson, lessonId: lesson.id, academyId: academy.id, academyName: academy.name,
            academyAccess: owning?.access ?? "no_current_year", yearLabel: year ? yearSpan(year) : null }}
          service={accessService} scope={context.scope} onGranted={context.shell.refreshLearning} onReread={context.shell.refreshLearning}
          onOpenPrerequisite={openLesson ? (item) => openLesson({ academyId: academy.id, lessonId: item.lessonId, title: item.lessonTitle }) : undefined}
        />
      ) : null}

      {lesson.description.trim() ? <Text variant="body">{lesson.description.trim()}</Text> : null}

      {play || coupon || extend || (access.blocker && openLesson) ? (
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
        <Text variant="section" accessibilityRole="header">
          {PAGE_MESSAGES.material}
        </Text>
        {items.length ? (
          <View style={styles.bleed}>
            <Hairline />
            {items.map((view) => (
              <View key={view.item.id}>
                <Row
                  icon={view.locked ? "lock-password" : view.completed ? "checkmark-circle-02" : view.icon}
                  iconTone={!view.locked && view.completed ? "success" : "neutral"}
                  title={view.item.title}
                  subtitle={view.subtitle}
                  trailing={view.locked ? PAGE_MESSAGES.unavailableItem : null}
                  onPress={openItem(view)}
                />
                <Hairline />
              </View>
            ))}
          </View>
        ) : (
          <Text variant="body" tone="muted">
            {PAGE_MESSAGES.noMaterial}
          </Text>
        )}
      </View>

      {place.next && openLesson ? (
        <View style={styles.bleed}>
          <Hairline />
          <Row icon="book-open-01" iconTone="neutral" title={place.next.title} overline={PAGE_MESSAGES.nextLesson} onPress={open(place.next)} />
          <Hairline />
        </View>
      ) : null}
    </>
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
  onPress,
}: {
  icon: IconName;
  iconTone: "success" | "neutral";
  title: string;
  subtitle?: string | null;
  overline?: string;
  trailing?: string | null;
  onPress?: () => void;
}) {
  const { colors } = useTheme();
  const tint = iconTone === "success" ? colors.status.success.foreground : colors.foreground;
  const label = [overline, title, subtitle, trailing].filter(Boolean).join(", ");
  const content = (
    <>
      <View style={[styles.tile, { backgroundColor: colors.surfaceMuted }]}>
        <Icon name={icon} size={20} color={tint} opticallyCenter={icon === "play"} />
      </View>
      <View style={styles.grow}>
        {overline ? (
          <Text variant="caption" tone="muted">
            {overline}
          </Text>
        ) : null}
        <Text variant="bodyStrong" numberOfLines={2}>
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
  return onPress ? (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [styles.row, pressed ? { backgroundColor: colors.surfaceMuted } : null]}>
      {content}
    </Pressable>
  ) : (
    <View accessible accessibilityLabel={label} style={styles.row}>
      {content}
    </View>
  );
}

const styles = StyleSheet.create({
  summary: { gap: SPACING.md },
  heading: { gap: SPACING.xxs },
  status: { flexDirection: "row", alignItems: "center", gap: SPACING.sm },
  statusIcon: { width: 32, height: 32, borderRadius: RADII.sm, alignItems: "center", justifyContent: "center" },
  grow: { flex: 1, minWidth: 0, gap: 2 },
  actions: { gap: SPACING.sm },
  section: { gap: SPACING.xs },
  bleed: { marginHorizontal: -PAGE_INSET },
  row: { flexDirection: "row", alignItems: "center", gap: SPACING.sm, minHeight: LAYOUT.rowMinHeight, paddingHorizontal: PAGE_INSET, paddingVertical: SPACING.sm },
  tile: { width: 40, height: 40, borderRadius: RADII.md, alignItems: "center", justifyContent: "center" },
});
