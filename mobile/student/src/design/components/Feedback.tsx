import { useEffect, useRef } from "react";
import {
  ActivityIndicator,
  Animated,
  StyleSheet,
  View,
  type DimensionValue,
  type StyleProp,
  type ViewStyle,
} from "react-native";

import { Icon, type IconName } from "../icons/Icon.tsx";
import { useTheme } from "../theme.tsx";
import { RADII, SPACING } from "../tokens/spacing.ts";
import { Button } from "./Button.tsx";
import { Text } from "./Text.tsx";

export type StatusTone = "neutral" | "success" | "warning" | "info" | "danger";

const DEFAULT_STATUS_ICONS: Record<StatusTone, IconName> = {
  neutral: "information-circle",
  success: "checkmark-circle-02",
  warning: "alert-circle",
  info: "information-circle",
  danger: "alert-circle",
};

export type StatusBadgeProps = {
  label: string;
  tone?: StatusTone;
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
};

/**
 * Semantic status pill that always pairs color with an icon and text label
 * so state is never communicated by color alone.
 */
export function StatusBadge({ label, tone = "neutral", icon, style }: StatusBadgeProps) {
  const { colors } = useTheme();
  const palette = colors.status[tone];

  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={label}
      style={[
        styles.badge,
        {
          backgroundColor: palette.background,
          borderColor: palette.border,
        },
        style,
      ]}
    >
      <Icon name={icon ?? DEFAULT_STATUS_ICONS[tone]} size={14} color={palette.foreground} />
      <Text variant="overline" style={{ color: palette.foreground }}>
        {label}
      </Text>
    </View>
  );
}

export type InlineFeedbackProps = {
  tone?: Exclude<StatusTone, "neutral">;
  title: string;
  message?: string;
  icon?: IconName;
  actionLabel?: string;
  onAction?: () => void;
  style?: StyleProp<ViewStyle>;
};

/** Inline status/feedback banner for actionable errors, warnings, or confirmations. */
export function InlineFeedback({
  tone = "info",
  title,
  message,
  icon,
  actionLabel,
  onAction,
  style,
}: InlineFeedbackProps) {
  const { colors } = useTheme();
  const palette = colors.status[tone];

  return (
    <View
      accessibilityRole={tone === "danger" || tone === "warning" ? "alert" : "summary"}
      accessibilityLiveRegion={tone === "danger" ? "assertive" : "polite"}
      style={[
        styles.feedback,
        {
          backgroundColor: palette.background,
          borderColor: palette.border,
        },
        style,
      ]}
    >
      <View style={styles.feedbackRow}>
        <View style={styles.feedbackIcon}>
          <Icon name={icon ?? DEFAULT_STATUS_ICONS[tone]} size={20} color={palette.foreground} />
        </View>
        <View style={styles.feedbackBody}>
          <Text variant="bodyStrong" style={{ color: palette.foreground }}>
            {title}
          </Text>
          {message ? (
            <Text variant="caption" style={[styles.feedbackMessage, { color: palette.foreground }]}>
              {message}
            </Text>
          ) : null}
        </View>
      </View>
      {actionLabel && onAction ? (
        <Button label={actionLabel} onPress={onAction} variant="outline" size="sm" />
      ) : null}
    </View>
  );
}

export type LoadingStateProps = {
  label?: string;
  style?: StyleProp<ViewStyle>;
};

export function LoadingState({ label = "Loading", style }: LoadingStateProps) {
  const { colors } = useTheme();
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityLiveRegion="polite"
      style={[styles.loading, style]}
    >
      <ActivityIndicator size="small" color={colors.primary} />
      {label ? (
        <Text variant="caption" tone="muted">
          {label}
        </Text>
      ) : null}
    </View>
  );
}

export type SkeletonBlockProps = {
  width?: DimensionValue;
  height: number;
  radius?: number;
  style?: StyleProp<ViewStyle>;
};

/** Loading placeholder block; stays static when system reduced motion is enabled. */
export function SkeletonBlock({
  width = "100%",
  height,
  radius = RADII.sm,
  style,
}: SkeletonBlockProps) {
  const { colors, reducedMotion } = useTheme();
  const opacity = useRef(new Animated.Value(reducedMotion ? 0.7 : 0.45)).current;

  useEffect(() => {
    if (reducedMotion) {
      opacity.setValue(0.7);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 0.85, duration: 750, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.45, duration: 750, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [opacity, reducedMotion]);

  return (
    <Animated.View
      accessible={false}
      style={[
        {
          width,
          height,
          borderRadius: radius,
          backgroundColor: colors.surfaceElevated,
          opacity,
        },
        style,
      ]}
    />
  );
}

export type EmptyStateProps = {
  icon: IconName;
  title: string;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
  style?: StyleProp<ViewStyle>;
};

export function EmptyState({
  icon,
  title,
  message,
  actionLabel,
  onAction,
  style,
}: EmptyStateProps) {
  const { colors } = useTheme();
  return (
    <View style={[styles.empty, style]}>
      <View style={[styles.emptyIconWrap, { backgroundColor: colors.surfaceMuted }]}>
        <Icon name={icon} size={24} color={colors.mutedForeground} />
      </View>
      <Text variant="cardTitle" style={styles.emptyCenter}>
        {title}
      </Text>
      {message ? (
        <Text variant="caption" tone="muted" style={styles.emptyCenter}>
          {message}
        </Text>
      ) : null}
      {actionLabel && onAction ? (
        <View style={styles.emptyAction}>
          <Button label={actionLabel} onPress={onAction} variant="secondary" size="sm" />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 5,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
    borderRadius: RADII.pill,
    borderWidth: StyleSheet.hairlineWidth * 2,
  },
  feedback: {
    borderRadius: RADII.md,
    borderWidth: StyleSheet.hairlineWidth * 2,
    padding: SPACING.md,
    gap: SPACING.sm,
  },
  feedbackRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: SPACING.sm,
  },
  feedbackIcon: {
    paddingTop: 1,
  },
  feedbackBody: {
    flex: 1,
    gap: 2,
  },
  feedbackMessage: {
    opacity: 0.9,
  },
  loading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: SPACING.xs,
    paddingVertical: SPACING.md,
  },
  empty: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: SPACING.xl,
    paddingHorizontal: SPACING.lg,
    gap: SPACING.xs,
  },
  emptyIconWrap: {
    width: 48,
    height: 48,
    borderRadius: RADII.lg,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: SPACING.xxs,
  },
  emptyCenter: {
    textAlign: "center",
  },
  emptyAction: {
    marginTop: SPACING.xs,
  },
});
