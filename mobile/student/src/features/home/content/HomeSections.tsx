import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Animated, Pressable, ScrollView, StyleSheet, View, useWindowDimensions, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from "react-native";

import type { ConnectedAcademy } from "../../../api/academies.ts";
import { ArtworkBanner, Icon, InlineFeedback, LAYOUT, ListRow, RADII, SPACING, SkeletonBlock, Text, useTheme } from "../../../design/index.ts";
import { accessLabel, academySelection, type HomeSelection } from "../selection.ts";
import { HOME_CONTENT_MESSAGES as M } from "./messages.ts";
import { HERO_LAYOUT, clampIndex, heroActionHeight, heroHeight, todayAccessibilityLabel, type CardView, type RecordRowView, type TodayRowView, type UpNextView } from "./present.ts";

const CARD_GAP = SPACING.sm;
/** The banner's content padding less the content's optical inset, so the card is exactly `heroHeight`. */
const HERO_INSET = SPACING.lg - SPACING.xs;

/** The shared hero geometry (Continue, Up next and their placeholders) at the current text scale. */
function useHeroGeometry() {
  const { fontScale } = useWindowDimensions();
  return { height: heroHeight(fontScale), actionHeight: heroActionHeight(fontScale) };
}

/**
 * Continue learning: an illustrated horizontal carousel, one card per page with a slight gap, and tightly
 * spaced indicators with an active pill (none for a single card). Each card resumes its lesson directly
 * once the lesson destination is bound. Screen readers read each card with its position ("2 of 3") and
 * scroll the pages natively. The position survives refreshes while the carousel stays mounted.
 */
export function ContinueCarousel({ cards, initialIndex }: { cards: readonly CardView[]; initialIndex: number }) {
  const { height, actionHeight } = useHeroGeometry();
  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(() => clampIndex(initialIndex, cards.length));
  const scroller = useRef<ScrollViewInstance>(null);
  const scrollX = useRef(new Animated.Value(0)).current;
  const positioned = useRef(false);
  const current = clampIndex(index, cards.length);
  const page = width + CARD_GAP;

  useEffect(() => {
    if (!width || positioned.current) return;
    positioned.current = true;
    scrollX.setValue(current * page);
    if (current) scroller.current?.scrollTo({ x: current * page, animated: false });
  }, [current, page, width, scrollX]);

  const onLayout = (event: LayoutChangeEvent) => setWidth(Math.round(event.nativeEvent.layout.width));
  const onScroll = useMemo(
    () => Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], { useNativeDriver: true }),
    [scrollX],
  );
  const onSettle = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!page) return;
    setIndex(clampIndex(Math.round(event.nativeEvent.contentOffset.x / page), cards.length));
  };

  return (
    <View style={styles.carousel} onLayout={onLayout}>
      {width ? (
        <Animated.ScrollView
          ref={scroller}
          horizontal
          showsHorizontalScrollIndicator={false}
          snapToInterval={page}
          decelerationRate="fast"
          disableIntervalMomentum
          scrollEnabled={cards.length > 1}
          scrollEventThrottle={16}
          onScroll={onScroll}
          onMomentumScrollEnd={onSettle}
          onScrollEndDrag={onSettle}
          contentContainerStyle={{ gap: CARD_GAP }}
        >
          {cards.map((card) => (
            <View key={card.key} style={{ width }}>
              <LearningCard card={card} height={height} actionHeight={actionHeight} />
            </View>
          ))}
        </Animated.ScrollView>
      ) : (
        <View style={{ height }} />
      )}
      {cards.length > 1 && page > 0 ? <Indicators count={cards.length} page={page} scrollX={scrollX} /> : null}
    </View>
  );
}

/**
 * A fixed-height card: academy and a title of up to two lines with its count at the top, and a quiet
 * Continue pinned to the bottom, so one- and two-line titles keep every page the same height. Every
 * text line is capped and the body has an exact height; the text block shrinks to absorb native
 * sub-point text rounding, so a two-line title never pushes the card past `heroHeight`.
 */
function LearningCard({ card, height, actionHeight }: { card: CardView; height: number; actionHeight: number }) {
  return (
    <ArtworkBanner artwork={card.artwork} color={card.artworkColor} variant="banner" minHeight={height}>
      <View style={[styles.cardBody, { height: height - 2 * HERO_INSET }]}>
        <View style={styles.cardText} accessible accessibilityLabel={card.accessibilityLabel}>
          {card.academyName ? (
            <Text variant="caption" tone="onBanner" style={styles.cardAcademy} numberOfLines={1}>
              {card.academyName}
            </Text>
          ) : null}
          <Text
            variant="title"
            tone="onBanner"
            numberOfLines={HERO_LAYOUT.titleLines}
            adjustsFontSizeToFit
            minimumFontScale={0.68}
            style={styles.cardTitle}
          >
            {card.title}
          </Text>
        </View>
        <View style={styles.cardFooter}>
          {card.onResume ? <ResumeAction label={card.resumeLabel} height={actionHeight} onPress={card.onResume} /> : null}
          <Text variant="caption" tone="onBanner" numberOfLines={1} style={styles.count}>
            {card.progress}
          </Text>
        </View>
      </View>
    </ArtworkBanner>
  );
}

/**
 * A translucent pill over the artwork, like the auth hero's actions. Its exact height keeps label rounding
 * out of the card; slop restores the full tap target when the pill is shorter than it.
 */
function ResumeAction({ label, height, onPress }: { label: string; height: number; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={Math.max(0, (LAYOUT.minTapTarget - height) / 2)}
      style={({ pressed }) => [styles.resume, { height }, pressed ? styles.resumePressed : null]}
    >
      <Text variant="label" tone="onBanner" numberOfLines={1} style={styles.resumeLabel}>
        {M.continueAction}
      </Text>
      <Icon name="chevron-right" size={16} color="#FFFFFF" />
    </Pressable>
  );
}

const DOT_SIZE = 6;
const DOT_GAP = 6;
const DOT_STRIDE = DOT_SIZE + DOT_GAP;
const ACTIVE_PILL_WIDTH = 16;
const PILL_OVERHANG = (ACTIVE_PILL_WIDTH - DOT_SIZE) / 2;

/** Fluid native-driver sliding pill indicator tracking the horizontal carousel scroll offset at 60/120fps. */
function Indicators({ count, page, scrollX }: { count: number; page: number; scrollX: Animated.Value }) {
  const { colors } = useTheme();
  const translateRange = useMemo(() => {
    const inputRange = Array.from({ length: count }, (_, i) => i * page);
    const outputRange = Array.from({ length: count }, (_, i) => i * DOT_STRIDE);
    return { inputRange, outputRange };
  }, [count, page]);
  const stretchRange = useMemo(() => {
    const inputRange: number[] = [];
    const outputRange: number[] = [];
    for (let i = 0; i < count; i += 1) {
      inputRange.push(i * page);
      outputRange.push(1);
      if (i < count - 1) {
        inputRange.push((i + 0.5) * page);
        outputRange.push(1.35);
      }
    }
    return { inputRange, outputRange };
  }, [count, page]);

  const translateX = scrollX.interpolate({ ...translateRange, extrapolate: "clamp" });
  const scaleX = scrollX.interpolate({ ...stretchRange, extrapolate: "clamp" });

  return (
    <View style={styles.indicators} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={styles.indicatorTrack}>
        {Array.from({ length: count }, (_, dot) => (
          <View key={dot} style={[styles.dot, { backgroundColor: colors.border }]} />
        ))}
        <Animated.View
          style={[
            styles.activePill,
            {
              backgroundColor: colors.foreground,
              transform: [{ translateX }, { scaleX }],
            },
          ]}
        />
      </View>
    </View>
  );
}

/** A new term without progress: the next class leads instead of Continue learning. */
export function UpNextCard({ view, artwork, artworkColor }: { view: UpNextView; artwork: string | null; artworkColor: string | null }) {
  const { colors } = useTheme();
  const { height } = useHeroGeometry();
  const body = (
    <ArtworkBanner artwork={artwork} color={artworkColor} variant="banner" minHeight={height}>
      <View style={styles.upNextLabel}>
        <Icon name="calendar-03" size={18} color={colors.bannerCtaBackground} />
        <Text variant="label" style={{ color: colors.bannerCtaBackground }}>
          {M.upNext}
        </Text>
      </View>
      <Text variant="section" tone="onBanner" numberOfLines={2}>
        {view.title}
      </Text>
      <Text variant="caption" tone="onBanner">
        {[view.academyName, view.when].filter(Boolean).join(" · ")}
      </Text>
      {view.location ? (
        <Text variant="caption" tone="onBanner">
          {view.location}
        </Text>
      ) : null}
    </ArtworkBanner>
  );
  if (!view.onPress) {
    return (
      <View accessible accessibilityLabel={view.accessibilityLabel}>
        {body}
      </View>
    );
  }
  return (
    <Pressable onPress={view.onPress} accessibilityRole="button" accessibilityLabel={view.accessibilityLabel} style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}>
      {body}
    </Pressable>
  );
}

/** Today: classes, deadlines and exam windows by time, a meaningful empty value, or the source's error. */
export function TodaySection({ rows, failed, onRetry }: { rows: readonly TodayRowView[]; failed: boolean; onRetry: () => void }) {
  return (
    <View style={styles.section}>
      <SectionTitle title={M.today} />
      {failed ? (
        <InlineFeedback tone="danger" title={M.todayUnavailable} actionLabel={M.tryAgain} onAction={onRetry} />
      ) : null}
      {rows.length ? (
        <Rows>
          {rows.map((row, index) => (
            <Row
              key={row.key}
              icon={row.icon}
              title={row.title}
              subtitle={row.subtitle}
              value={row.value}
              meta={row.meta}
              onPress={row.onPress}
              label={todayAccessibilityLabel(row)}
              divider={index < rows.length - 1}
            />
          ))}
        </Rows>
      ) : failed ? null : (
        <Text variant="body" tone="muted">
          {M.nothingToday}
        </Text>
      )}
    </View>
  );
}

/** My records: Results and Attendance summaries, and any record source that failed (never shown as empty). */
export function RecordsSection({ rows, failures, onRetry }: { rows: readonly RecordRowView[]; failures: readonly string[]; onRetry: () => void }) {
  if (!rows.length && !failures.length) return null;
  return (
    <View style={styles.section}>
      <SectionTitle title={M.records} />
      {failures.map((failure) => (
        <InlineFeedback key={failure} tone="danger" title={failure} actionLabel={M.tryAgain} onAction={onRetry} />
      ))}
      {rows.length ? (
        <Rows>
          {rows.map((row, index) => (
            <Row
              key={row.key}
              icon={row.icon}
              title={row.title}
              subtitle={row.subtitle}
              value={row.value}
              meta={null}
              onPress={row.onPress}
              label={[row.title, row.subtitle, row.value].filter(Boolean).join(", ")}
              divider={index < rows.length - 1}
            />
          ))}
        </Rows>
      ) : null}
    </View>
  );
}

export function AcademyRows({ title, academies, onSelect }: { title: string; academies: readonly ConnectedAcademy[]; onSelect: (selection: HomeSelection) => void }) {
  return (
    <View style={styles.section}>
      <SectionTitle title={title} />
      <Rows>
        {academies.map((academy, index) => (
          <ListRow
            compactSubtitle
            key={academy.id}
            title={academy.name}
            subtitle={accessLabel(academy.access) ?? undefined}
            leadingIcon="school-01"
            showChevron
            showDivider={index < academies.length - 1}
            onPress={() => onSelect(academySelection(academy.id))}
          />
        ))}
      </Rows>
    </View>
  );
}

function SectionTitle({ title }: { title: string }) {
  return (
    <Text variant="section" accessibilityRole="header">
      {title}
    </Text>
  );
}

/** Offset ListRow padding so leading icons align with the section heading. */
function Rows({ children }: { children: ReactNode }) {
  return <View style={styles.bleed}>{children}</View>;
}

type RowProps = {
  icon: TodayRowView["icon"];
  title: string;
  subtitle: string | null;
  value: string;
  meta: string | null;
  onPress?: () => void;
  label: string;
  divider: boolean;
};

/** A row with an action only when its destination is bound; otherwise one readable element without a chevron. */
function Row({ icon, title, subtitle, value, meta, onPress, label, divider }: RowProps) {
  const row = (
    <ListRow
      compactSubtitle
      title={title}
      subtitle={subtitle ?? undefined}
      leadingIcon={icon}
      trailingTitle={value}
      trailingSubtitle={meta ?? undefined}
      showChevron={Boolean(onPress)}
      showDivider={divider}
      onPress={onPress}
      accessibilityLabel={label}
    />
  );
  if (onPress) return row;
  return (
    <View accessible accessibilityLabel={label}>
      {row}
    </View>
  );
}

/** Layout-matched placeholders for the hero (with its indicator) while Home's content loads. */
export function HeroSkeleton() {
  const { height } = useHeroGeometry();
  return (
    <View style={styles.carousel} accessible accessibilityLabel="Loading">
      <SkeletonBlock height={height} width="100%" radius={RADII.lg} />
      <View style={styles.indicators}>
        <SkeletonBlock height={4} width={16} radius={RADII.pill} />
      </View>
    </View>
  );
}

/** A section title with two placeholder rows (Today, My records). */
export function RowsSkeleton({ title }: { title: string }) {
  return (
    <View style={styles.section}>
      <SectionTitle title={title} />
      <View accessible accessibilityLabel="Loading" style={styles.skeletonRows}>
        {[0, 1].map((row) => (
          <View key={row} style={styles.skeletonRow}>
            <SkeletonBlock height={40} width={40} />
            <View style={styles.skeletonText}>
              <SkeletonBlock height={16} width="60%" />
              <SkeletonBlock height={12} width="80%" />
            </View>
            <View style={styles.skeletonTrailing}>
              <SkeletonBlock height={14} width={48} />
              <SkeletonBlock height={10} width={36} />
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  carousel: { gap: SPACING.xs, marginHorizontal: -SPACING.xxs },
  cardBody: { justifyContent: "space-between", gap: HERO_LAYOUT.actionGap, marginHorizontal: -SPACING.xxs, marginVertical: -SPACING.xs },
  cardText: { flexGrow: 1, flexShrink: 1, justifyContent: "center" },
  cardAcademy: { opacity: 0.62 },
  cardTitle: { fontSize: 25, lineHeight: HERO_LAYOUT.titleLineHeight, letterSpacing: -0.35 },
  cardFooter: { flexDirection: "row", alignItems: "center", gap: SPACING.xs },
  count: { flexShrink: 1, opacity: 0.9 },
  resume: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.xxs,
    maxWidth: "100%",
    paddingStart: SPACING.sm,
    paddingEnd: SPACING.xs,
    borderRadius: RADII.pill,
    backgroundColor: "rgba(255, 255, 255, 0.16)",
  },
  resumePressed: { backgroundColor: "rgba(255, 255, 255, 0.28)" },
  resumeLabel: { flexShrink: 1 },
  indicators: { flexDirection: "row", justifyContent: "center", alignItems: "center", minHeight: DOT_SIZE, marginBottom: -SPACING.sm },
  indicatorTrack: { flexDirection: "row", alignItems: "center", gap: DOT_GAP, paddingHorizontal: PILL_OVERHANG, position: "relative" },
  dot: { width: DOT_SIZE, height: DOT_SIZE, borderRadius: DOT_SIZE / 2 },
  activePill: { position: "absolute", left: 0, width: ACTIVE_PILL_WIDTH, height: DOT_SIZE, borderRadius: DOT_SIZE / 2 },
  upNextLabel: { flexDirection: "row", alignItems: "center", gap: SPACING.xs, marginBottom: SPACING.xs },
  section: { gap: SPACING.xs },
  bleed: { marginHorizontal: -LAYOUT.screenInset },
  skeletonRows: { gap: SPACING.md, paddingVertical: SPACING.xs },
  skeletonRow: { flexDirection: "row", alignItems: "center", gap: SPACING.sm },
  skeletonText: { flex: 1, gap: SPACING.xs },
  skeletonTrailing: { alignItems: "flex-end", gap: SPACING.xs },
});
