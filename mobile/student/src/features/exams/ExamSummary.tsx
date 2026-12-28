import type { ReactNode } from "react";
import { ActivityIndicator, Image, Platform, Pressable, StyleSheet, View, useWindowDimensions, type AccessibilityActionEvent } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { ArtworkBanner, Button, FONT_FAMILIES, Icon, LIGHT_COLORS, Text, useTheme, type IconName } from "../../design/index.ts";

/**
 * Native exam overview and receipt pieces from the Dec 15 Edra Student prototype (`examPage`, `cube`, `pending`,
 * `resultX`, `solutionButton`): illustrated hero, icon-led hairline rows, awaiting-result paper and result ring.
 */
const CUBE = require("../../design/illustrations/generated/exam-cube.png");
const PAPER = {
  dark: require("../../design/illustrations/generated/exam-pending-dark.png"),
  light: require("../../design/illustrations/generated/exam-pending-light.png"),
};
const INSET = 19;

/**
 * Scale for the receipt's centrepiece so the hero, rows and pinned footer fit at the default text size on
 * phones of ~850pt or taller; shorter screens shrink it (never below 72%) and keep scrolling.
 */
function useFit() {
  const { height, fontScale } = useWindowDimensions();
  return Math.max(0.72, Math.min(1, (height - 640 * Math.max(1, fontScale)) / 206));
}

/** A custom "Check status" accessibility action, so assistive tech can refresh without a visible control. */
function refreshAction(onRefresh?: () => void) {
  return onRefresh
    ? {
        accessibilityActions: [{ name: "refresh", label: "Check status" }],
        onAccessibilityAction: (event: AccessibilityActionEvent) => {
          if (event.nativeEvent.actionName === "refresh") onRefresh();
        },
      }
    : {};
}

/** `‹ Work` on iOS, `← Work` on Android. */
export function BackHeader({ label, onPress }: { label: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <View style={styles.header}>
      <Pressable
        onPress={onPress}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={`Back to ${label}`}
        style={({ pressed }) => [styles.back, pressed && { opacity: 0.6 }]}
      >
        <Icon name={Platform.OS === "android" ? "arrow-left-02" : "chevron-left"} size={Platform.OS === "android" ? 24 : 19} color={colors.foreground} />
        <Text variant="cardTitle" style={styles.backLabel}>
          {label}
        </Text>
      </Pressable>
    </View>
  );
}

/** The always-dark exam hero with the cube artwork, academy, exam title and status. */
export function ExamHero({
  academy,
  title,
  status,
  live,
  tone,
  artwork,
  artworkColor,
}: {
  academy: string;
  title: string;
  status: string;
  live: boolean;
  tone?: "default" | "danger";
  artwork?: string | null;
  artworkColor?: string | null;
}) {
  const isDanger = tone === "danger" || status.toLowerCase().includes("closed");
  const statusColor = isDanger ? "#f87171" : live ? "#9df4bb" : "#c2ebd5";
  const body = (
    <View style={styles.heroText}>
      <View style={styles.heroHeader}>
        <Text variant="caption" style={styles.heroAcademy} numberOfLines={1}>
          {academy}
        </Text>
        <Text
          variant="title"
          style={styles.heroTitle}
          numberOfLines={2}
          adjustsFontSizeToFit
          minimumFontScale={0.7}
        >
          {title}
        </Text>
      </View>
      <View style={styles.status}>
        <View style={[styles.dot, { backgroundColor: statusColor }]} />
        <Text variant="label" style={{ color: statusColor }}>
          {status}
        </Text>
      </View>
    </View>
  );
  if (artwork) {
    return (
      <View style={styles.heroWrap} accessible accessibilityRole="header" accessibilityLabel={`${title}, ${academy}, ${status}`}>
        <ArtworkBanner
          artwork={artwork}
          color={artworkColor}
          variant="banner"
          minHeight={128}
          contentStyle={styles.heroBannerContent}
          accessibilityLabel={title}
        >
          {body}
        </ArtworkBanner>
      </View>
    );
  }
  return (
    <View style={styles.hero} accessible accessibilityRole="header" accessibilityLabel={`${title}, ${academy}, ${status}`}>
      <LinearGradient colors={["#102720", "#104432"]} start={{ x: 0, y: 0.23 }} end={{ x: 1, y: 0.77 }} style={StyleSheet.absoluteFill} />
      <Image source={CUBE} accessible={false} resizeMode="contain" style={styles.cube} />
      {body}
    </View>
  );
}

/** An icon-led fact row: `[icon] Label ........ Value`, divided by hairlines. */
export function FactRow({
  icon,
  label,
  value,
  detail,
  trailing,
  top,
  singleLineValue,
  onPress,
}: {
  icon: IconName;
  label: string;
  value?: string;
  detail?: string;
  trailing?: ReactNode;
  top?: boolean;
  singleLineValue?: boolean;
  onPress?: () => void;
}) {
  const { colors } = useTheme();
  const content = (
    <>
      <Icon name={icon} size={20} color={colors.mutedForeground} />
      <View style={styles.rowText}>
        <Text variant="bodyMedium">
          {label}
        </Text>
        {!!detail && (
          <Text variant="caption" tone="muted">
            {detail}
          </Text>
        )}
      </View>
      {trailing ?? (
        !!value && (
          <Text
            variant="bodyStrong"
            numberOfLines={singleLineValue || onPress ? 1 : undefined}
            style={styles.rowValue}
          >
            {value}
          </Text>
        )
      )}
      {onPress ? <Icon name="chevron-right" size={16} color={colors.mutedForeground} /> : null}
    </>
  );
  const borderStyle = top ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline } : undefined;
  const a11yLabel = [label, value, detail].filter(Boolean).join(", ");
  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={a11yLabel}
        style={({ pressed }) => [styles.row, borderStyle, pressed && { backgroundColor: colors.surfaceMuted }]}
      >
        {content}
      </Pressable>
    );
  }
  return (
    <View accessible accessibilityLabel={a11yLabel} style={[styles.row, borderStyle]}>
      {content}
    </View>
  );
}

/** The released-review entry: `[book] Answers and solutions ›`. */
export function ReviewButton({ loading, onPress }: { loading: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={loading}
      accessibilityRole="button"
      accessibilityState={{ busy: loading }}
      style={({ pressed }) => [
        styles.row,
        { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
        pressed && { backgroundColor: colors.surfaceMuted },
      ]}
    >
      <Icon name="book-open-01" size={20} color={colors.mutedForeground} />
      <Text variant="bodyStrong" style={styles.reviewLabel}>
        Answers and solutions
      </Text>
      {loading ? <ActivityIndicator size="small" color={colors.mutedForeground} /> : <Icon name="chevron-right" size={17} color={colors.mutedForeground} />}
    </Pressable>
  );
}

/** The centered paper and clock illustration with the receipt's headline. */
export function AwaitingResult({ title, detail, onRefresh }: { title: string; detail: string; onRefresh?: () => void }) {
  const { colors } = useTheme();
  const fit = useFit();
  return (
    <View
      style={[styles.pending, { borderBottomColor: colors.hairline }]}
      accessible
      accessibilityLabel={`${title}. ${detail}`}
      {...refreshAction(onRefresh)}
    >
      <View style={[styles.papers, fit < 1 && { transform: [{ scale: fit }], marginVertical: (-156 * (1 - fit)) / 2 }]}>
        <Image source={PAPER[colors.scheme]} accessible={false} resizeMode="contain" style={styles.paper} />
        <View style={[styles.clock, { borderColor: colors.background }]}>
          <Icon name="clock-01" size={39} color="#c1ffd9" />
        </View>
      </View>
      <Text variant="title" style={styles.pendingTitle}>
        {title}
      </Text>
      <Text variant="body" tone="muted" style={styles.pendingDetail}>
        {detail}
      </Text>
    </View>
  );
}

const RING = 206;
const STROKE = 9;
const RADIUS = (RING - STROKE) / 2;

/** One half ring (left or right), drawn by clipping a bordered circle. */
function HalfRing({ side, color }: { side: "left" | "right"; color: string }) {
  return (
    <View style={[styles.halfClip, side === "left" ? { left: 0 } : { left: RING / 2 }]}>
      <View style={[styles.ringCircle, { borderColor: color, left: side === "left" ? 0 : -RING / 2 }]} />
    </View>
  );
}

/** A clockwise arc from 12 o'clock with round caps, matching the prototype's SVG ring. */
function Arc({ ratio, color }: { ratio: number; color: string }) {
  if (ratio <= 0) return null;
  const turn = Math.min(ratio, 1) * 360;
  const cap = (degrees: number) => {
    const angle = (degrees * Math.PI) / 180;
    return { left: RING / 2 + RADIUS * Math.sin(angle) - STROKE / 2, top: RING / 2 - RADIUS * Math.cos(angle) - STROKE / 2, backgroundColor: color };
  };
  return (
    <>
      {/* 0–180°: a left half ring rotated into the right clip. */}
      <View style={[styles.halfClip, { left: RING / 2 }]}>
        <View style={[styles.ringBox, { left: -RING / 2, transform: [{ rotate: `${Math.min(turn, 180)}deg` }] }]}>
          <HalfRing side="left" color={color} />
        </View>
      </View>
      {/* 180–360°: a right half ring rotated into the left clip. */}
      {turn > 180 && (
        <View style={[styles.halfClip, { left: 0 }]}>
          <View style={[styles.ringBox, { transform: [{ rotate: `${turn - 180}deg` }] }]}>
            <HalfRing side="right" color={color} />
          </View>
        </View>
      )}
      {turn < 360 && (
        <>
          <View style={[styles.cap, cap(0)]} />
          <View style={[styles.cap, cap(turn)]} />
        </>
      )}
    </>
  );
}

/** The published official total: `Your result`, a circular percentage and earned / max points. */
export function ResultRing({
  ratio,
  percent,
  total,
  max,
  corrected,
  onRefresh,
}: {
  ratio: number | null;
  percent: number | null;
  total: string;
  max: string;
  corrected?: string;
  onRefresh?: () => void;
}) {
  const { colors, fontsLoaded } = useTheme();
  const fit = useFit();
  const heading = fontsLoaded ? null : { fontFamily: undefined, fontWeight: "600" as const };
  const summary = `${percent === null ? "" : `${percent} percent, `}${total} of ${max} points`;
  return (
    <View style={[styles.result, { borderBottomColor: colors.hairline }]}>
      <Text variant="cardTitle" style={styles.resultHeading}>
        Your result
      </Text>
      {/* The ring is drawn at full size and scaled, so its clipped halves and caps stay aligned. */}
      <View
        style={[styles.ring, fit < 1 && { transform: [{ scale: fit }], marginVertical: (-RING * (1 - fit)) / 2 }]}
        accessible
        accessibilityRole="text"
        accessibilityLabel={summary}
        {...refreshAction(onRefresh)}
      >
        <View style={[styles.ringCircle, { borderColor: colors.border }]} />
        <Arc ratio={ratio ?? 0} color={colors.primary} />
        <View style={styles.ringText}>
          {percent !== null ? (
            <Text style={[styles.percent, heading, { color: colors.foreground }]} maxFontSizeMultiplier={1.2}>
              {percent}
              <Text style={[styles.percentSign, heading, { color: colors.foreground }]} maxFontSizeMultiplier={1.2}>
                %
              </Text>
            </Text>
          ) : null}
          <Text variant="bodyMedium" tone="muted" style={styles.points} maxFontSizeMultiplier={1.3}>
            {total} / {max} points
          </Text>
        </View>
      </View>
      {!!corrected && (
        <Text variant="caption" tone="muted" style={styles.corrected}>
          {corrected}
        </Text>
      )}
    </View>
  );
}

/** The fixed bottom action bar above the safe area. */
export function Footer({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  return <View style={[styles.footer, { borderTopColor: colors.border, backgroundColor: colors.background }]}>{children}</View>;
}

/** The prototype's `.cta`: dark emerald with white text in both themes (the light theme's brand green). */
const CTA = { background: LIGHT_COLORS.primary, pressed: LIGHT_COLORS.primaryPressed, foreground: "#FFFFFF" };

export function FooterButton({
  label,
  onPress,
  trailingIcon,
  variant = "primary",
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  trailingIcon?: IconName;
  variant?: "primary" | "secondary" | "outline";
  disabled?: boolean;
}) {
  const { colors } = useTheme();
  if (variant === "outline") return <Button fullWidth style={styles.cta} label={label} onPress={onPress} variant="outline" disabled={disabled} />;
  if (variant === "secondary") {
    return (
      <Pressable
        onPress={onPress}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled }}
        style={({ pressed }) => [
          styles.cta,
          styles.emerald,
          { backgroundColor: pressed ? colors.surfaceElevated : colors.surfaceMuted },
          disabled && { opacity: 0.5 },
        ]}
      >
        <Text variant="bodyStrong" style={{ color: colors.foreground }}>
          {label}
        </Text>
        {trailingIcon && <Icon name={trailingIcon} size={18} color={colors.foreground} />}
      </Pressable>
    );
  }
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [styles.cta, styles.emerald, { backgroundColor: pressed ? CTA.pressed : CTA.background }, disabled && { opacity: 0.5 }]}
    >
      <Text variant="bodyStrong" style={{ color: CTA.foreground }}>
        {label}
      </Text>
      {trailingIcon && <Icon name={trailingIcon} size={18} color={CTA.foreground} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: 18, paddingVertical: 6, flexDirection: "row" },
  back: { flexDirection: "row", alignItems: "center", gap: 15, minHeight: 44 },
  backLabel: { fontSize: 18, lineHeight: 24 },
  heroWrap: {
    marginHorizontal: 14,
    marginTop: 4,
    marginBottom: 12,
  },
  heroBannerContent: {
    flexGrow: 1,
    paddingHorizontal: 0,
    paddingVertical: 0,
    maxWidth: "100%",
  },
  hero: {
    marginHorizontal: 14,
    marginTop: 4,
    marginBottom: 12,
    borderRadius: 20,
    overflow: "hidden",
    minHeight: 128,
    justifyContent: "center",
  },
  cube: { position: "absolute", top: 0, bottom: 0, right: -4, width: "39%", height: "100%" },
  heroText: { flexGrow: 1, justifyContent: "space-between", paddingVertical: 16, paddingHorizontal: 18, maxWidth: "70%", gap: 8 },
  heroHeader: { flexGrow: 1, justifyContent: "center" },
  heroAcademy: { color: "#c2ebd5", opacity: 0.62, lineHeight: 16 },
  heroTitle: { color: "#FFFFFF", fontFamily: FONT_FAMILIES.headingBold, fontSize: 22, lineHeight: 26, letterSpacing: -0.3, marginTop: 1 },
  status: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  row: { flexDirection: "row", alignItems: "center", gap: 11, paddingVertical: 13, paddingHorizontal: INSET, minHeight: 50 },
  rowText: { flex: 1, gap: 1 },
  reviewLabel: { flex: 1 },
  rowValue: { textAlign: "right", flexShrink: 1, maxWidth: "55%" },
  pending: { alignItems: "center", paddingTop: 8, paddingBottom: 24, paddingHorizontal: INSET, borderBottomWidth: StyleSheet.hairlineWidth },
  papers: { width: 195, height: 156 },
  paper: { width: 195, height: 156 },
  clock: {
    position: "absolute",
    right: 32,
    bottom: 17,
    width: 59,
    height: 59,
    borderRadius: 30,
    borderWidth: 3,
    backgroundColor: "#114f36",
    alignItems: "center",
    justifyContent: "center",
  },
  pendingTitle: { fontSize: 23, lineHeight: 30, marginTop: 12, marginBottom: 5, textAlign: "center" },
  pendingDetail: { textAlign: "center" },
  result: { alignItems: "center", paddingTop: 4, paddingBottom: 20, borderBottomWidth: StyleSheet.hairlineWidth },
  resultHeading: { marginBottom: 12 },
  ring: { width: RING, height: RING, alignItems: "center", justifyContent: "center" },
  ringBox: { position: "absolute", top: 0, width: RING, height: RING },
  ringCircle: { position: "absolute", top: 0, width: RING, height: RING, borderRadius: RING / 2, borderWidth: STROKE },
  halfClip: { position: "absolute", top: 0, width: RING / 2, height: RING, overflow: "hidden" },
  cap: { position: "absolute", width: STROKE, height: STROKE, borderRadius: STROKE / 2 },
  ringText: { alignItems: "center", marginTop: -2 },
  percent: { fontFamily: FONT_FAMILIES.headingSemiBold, fontSize: 55, lineHeight: 64, letterSpacing: -2 },
  percentSign: { fontFamily: FONT_FAMILIES.headingSemiBold, fontSize: 33, letterSpacing: -1 },
  points: { fontSize: 16, lineHeight: 20, marginTop: -10 },
  corrected: { marginTop: 14, textAlign: "center" },
  footer: { paddingTop: 12, paddingHorizontal: 20, paddingBottom: 12, borderTopWidth: StyleSheet.hairlineWidth },
  cta: { minHeight: 49 },
  emerald: { borderRadius: 9999, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingHorizontal: 20, paddingVertical: 8 },
});
