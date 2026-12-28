import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View, type LayoutChangeEvent, type ScrollViewInstance, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";

import { ArtworkBanner, Hairline, Icon, InlineFeedback, LAYOUT, SPACING, Text, useTheme } from "../../design/index.ts";
import { useHour12, useModel } from "../../services.tsx";
import type { LessonsDestinationProps, UnitTarget } from "./destinations.ts";
import { lessonTarget, unitProgress } from "./library.ts";
import { LearningHeader } from "./LibraryScreen.tsx";
import { PAGE_MESSAGES } from "./messages.ts";
import { PageFrame, PageGate, PageSkeleton, PAGE_INSET } from "./PageChrome.tsx";
import { UnitModel } from "./pageModels.ts";
import { useLessonPages } from "./pagesContext.tsx";
import { unitRows, type UnitRowItem } from "./unitPage.ts";

/**
 * Milestone 13's unit page (`LessonsDestinations.unit`): the unit's banner and progress, then its nested
 * sections and lessons in authored order, in the library's scope. Sections expand in place; the first visit
 * opens the server's `expand` and scrolls to the Continue lesson, later visits restore the student's own
 * expansion and scroll position. The owning academy is fixed by the target, whatever Home's selection.
 */
export function UnitPage({ target, context, openLesson, close }: LessonsDestinationProps<UnitTarget>) {
  const { service, memory } = useLessonPages();
  const [model] = useState(
    () =>
      new UnitModel({
        service,
        onAccessLost: context.shell.reloadAcademies,
        scope: context.scope,
        academyId: target.academyId,
        unitId: target.unitId,
        show: target.show,
        focusSectionId: target.focusSectionId ?? null,
        memory,
      }),
  );
  useEffect(() => {
    model.start();
    return () => model.dispose();
  }, [model]);
  const academy = context.academies.find((item) => item.id.toLowerCase() === target.academyId.toLowerCase());
  const known = context.academies.length > 0;
  useLayoutEffect(() => model.setContext({ academy, known, refreshCount: context.refreshCount }), [model, academy, known, context.refreshCount]);
  return <UnitView context={context} model={model} academyName={academy?.name ?? ""} backLabel={target.backLabel ?? "Lessons"} openLesson={openLesson} close={close} signOut={context.shell.signOut} />;
}

function UnitView({
  context,
  model,
  academyName,
  backLabel,
  openLesson,
  close,
  signOut,
}: {
  context: LessonsDestinationProps<UnitTarget>["context"];
  model: UnitModel;
  academyName: string;
  backLabel: string;
  openLesson: LessonsDestinationProps<UnitTarget>["openLesson"];
  close: () => void;
  signOut: () => void;
}) {
  const state = useModel(model);
  const { colors } = useTheme();
  const hour12 = useHour12();
  const page = state.phase === "ready" ? state.value : null;
  const name = page?.academy.name ?? academyName;
  const scroll = useRef<ScrollViewInstance>(null);
  const listY = useRef<number | null>(null);
  const rowY = useRef(new Map<string, number>());
  const viewport = useRef(0);

  useLayoutEffect(() => {
    if (!page) {
      listY.current = null;
      rowY.current.clear();
    }
  }, [page]);

  // Applies the pending restore once its target is laid out: the remembered offset, or the Continue lesson.
  const applyRestore = useCallback(() => {
    const restore = model.restore;
    if (!restore || !scroll.current || !viewport.current || listY.current === null) return;
    if (restore.kind === "offset") {
      scroll.current.scrollTo({ y: restore.y, animated: false });
      model.restored();
      return;
    }
    const targetId = restore.kind === "section" ? `section:${restore.sectionId}` : `lesson:${restore.lessonId}`;
    const y = rowY.current.get(targetId);
    if (listY.current === null || y === undefined) return;
    // About a third down the viewport, leaving the row and its section in view.
    scroll.current.scrollTo({ y: Math.max(0, listY.current + y - viewport.current * 0.4), animated: false });
    model.restored();
  }, [model]);

  useLayoutEffect(() => {
    if (!page || !model.restore) return;
    const frame = requestAnimationFrame(applyRestore);
    return () => cancelAnimationFrame(frame);
  }, [model, page, applyRestore]);

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => model.saveOffset(event.nativeEvent.contentOffset.y);
  const rows = page ? unitRows(page.children, state.expanded, name, undefined, hour12) : [];
  const progress = page ? unitProgress(page.unit.lessons) : null;

  return (
    <PageFrame
      customHeader
      scrollRef={scroll}
      refreshing={state.refreshing}
      onRefresh={state.phase === "ready" ? () => model.refresh() : undefined}
      onScroll={state.phase === "ready" ? onScroll : undefined}
      onContentSizeChange={applyRestore}
      onViewportHeight={(height) => {
        viewport.current = height;
        requestAnimationFrame(applyRestore);
      }}
    >
      <View>
        <LearningHeader context={context} onSelectionChange={close} />
        <Pressable onPress={close} accessibilityRole="button" style={styles.back}>
          <Icon name="chevron-left" size={16} color={colors.primary} />
          <Text variant="bodyStrong" tone="primary">{backLabel}</Text>
        </Pressable>
      </View>
      {state.refreshError ? <InlineFeedback tone="warning" title={state.refreshError} actionLabel={PAGE_MESSAGES.retry} onAction={() => model.refresh()} /> : null}
      <PageGate
        state={state}
        academyName={name}
        missingTitle={state.phase === "failed" ? PAGE_MESSAGES.unitFailed : PAGE_MESSAGES.unitMissing}
        skeleton={<PageSkeleton label={PAGE_MESSAGES.loadingUnit} rows={5} />}
        onRetry={() => model.retry()}
        onBack={close}
        onSignOut={signOut}
      />
      {page && progress ? (
        <>
          <ArtworkBanner artwork={page.unit.artwork?.id} color={page.unit.artwork?.color} variant="banner" minHeight={112}>
            <View accessible accessibilityRole="header" accessibilityLabel={`${page.unit.title}, ${page.academy.name}, ${progress.label}`} style={styles.bannerText}>
              <Text variant="caption" tone="onBanner" numberOfLines={1}>
                {page.academy.name}
              </Text>
              <Text variant="title" tone="onBanner" numberOfLines={3}>
                {page.unit.title}
              </Text>
              <Text variant="caption" tone="onBanner">
                {progress.label}
              </Text>
            </View>
          </ArtworkBanner>
          <View
            style={styles.bleed}
            onLayout={(event: LayoutChangeEvent) => {
              listY.current = event.nativeEvent.layout.y;
              requestAnimationFrame(applyRestore);
            }}
          >
            <Hairline />
            {rows.map((row) => (
              <View
                key={row.kind === "section" ? row.id : row.row.id}
                onLayout={(event: LayoutChangeEvent) => {
                  const key = row.kind === "section" ? `section:${row.id}` : `lesson:${row.row.id}`;
                  rowY.current.set(key, event.nativeEvent.layout.y);
                  if (
                    (model.restore?.kind === "lesson" && row.kind === "lesson" && model.restore.lessonId === row.row.id) ||
                    (model.restore?.kind === "section" && row.kind === "section" && model.restore.sectionId === row.id)
                  ) {
                    requestAnimationFrame(applyRestore);
                  }
                }}
              >
                {row.kind === "section" ? (
                  <SectionRow row={row} onToggle={() => model.toggle(row.id)} />
                ) : (
                  <LessonLine
                    row={row}
                    isContinue={row.row.id === page.unit.continueLessonId}
                    onPress={openLesson && row.openable ? () => openLesson(lessonTarget(page.academy.id, row.row, page.unit.artwork ?? page.academy.artwork)) : undefined}
                  />
                )}
                <Hairline />
              </View>
            ))}
          </View>
          {page.truncated ? (
            <Text variant="caption" tone="muted">
              {PAGE_MESSAGES.truncated}
            </Text>
          ) : null}
        </>
      ) : null}
    </PageFrame>
  );
}

const INDENT = SPACING.lg;

function SectionRow({ row, onToggle }: { row: Extract<UnitRowItem, { kind: "section" }>; onToggle: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onToggle}
      accessibilityRole="button"
      accessibilityState={{ expanded: row.expanded }}
      accessibilityLabel={`${row.title}, ${row.progressLabel}`}
      accessibilityHint={row.expanded ? PAGE_MESSAGES.collapse : PAGE_MESSAGES.expand}
      style={({ pressed }) => [styles.row, { paddingStart: PAGE_INSET + row.depth * INDENT }, pressed ? { backgroundColor: colors.surfaceMuted } : null]}
    >
      <Icon name="chevron-right" size={16} color={colors.mutedForeground} style={row.expanded ? styles.open : undefined} />
      <Text variant="bodyStrong" style={styles.grow} numberOfLines={2}>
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

function LessonLine({ row, isContinue, onPress }: { row: Extract<UnitRowItem, { kind: "lesson" }>; isContinue: boolean; onPress?: () => void }) {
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
      {row.depth > 0 ? <View style={[styles.guide, { start: PAGE_INSET + (row.depth - 1) * INDENT + 7, backgroundColor: colors.hairline }]} /> : null}
      <View style={styles.leading}>{leading}</View>
      <View style={styles.grow}>
        <Text variant="bodyMedium" numberOfLines={2}>
          {row.row.title}
        </Text>
        {status.detail ? (
          <Text variant="caption" tone="muted" numberOfLines={2}>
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
  const rowStyle = [styles.row, { paddingStart: PAGE_INSET + row.depth * INDENT }, isContinue ? { backgroundColor: colors.primaryTint } : null];
  return onPress ? (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [...rowStyle, pressed ? { backgroundColor: colors.surfaceMuted } : null]}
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
  back: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", minHeight: LAYOUT.minTapTarget, gap: SPACING.xxs, marginBottom: -SPACING.lg },
  bannerText: { gap: SPACING.xxs },
  bleed: { marginHorizontal: -PAGE_INSET },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    minHeight: LAYOUT.rowMinHeight,
    paddingEnd: PAGE_INSET,
    paddingVertical: SPACING.xs,
  },
  open: { transform: [{ rotate: "90deg" }] },
  grow: { flex: 1, minWidth: 0, gap: 2 },
  leading: { minWidth: 24, alignItems: "center" },
  number: { fontVariant: ["tabular-nums"] },
  guide: { position: "absolute", top: 0, bottom: 0, width: StyleSheet.hairlineWidth },
});
