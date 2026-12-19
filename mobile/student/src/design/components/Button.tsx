import { ActivityIndicator, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { Icon, type IconName } from "../icons/Icon.tsx";
import { useTheme } from "../theme.tsx";
import { LAYOUT, RADII, SPACING } from "../tokens/spacing.ts";
import { Text } from "./Text.tsx";

export type ButtonVariant = "primary" | "secondary" | "outline" | "ghost" | "destructive" | "banner";
export type ButtonSize = "md" | "sm";

export type ButtonProps = {
  label: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  leadingIcon?: IconName;
  trailingIcon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  fullWidth?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  /** A segment in a tab-like switch: announced as a tab with its selected state. */
  tab?: { selected: boolean };
  style?: StyleProp<ViewStyle>;
};

export function Button({
  label,
  onPress,
  variant = "primary",
  size = "md",
  leadingIcon,
  trailingIcon,
  loading = false,
  disabled = false,
  fullWidth = false,
  accessibilityLabel,
  accessibilityHint,
  tab,
  style,
}: ButtonProps) {
  const { colors } = useTheme();
  const isDisabled = disabled || loading;
  const mutedDisabled = disabled && !loading;

  const palette = (() => {
    if (mutedDisabled) {
      if (variant === "ghost") {
        return {
          bg: "transparent",
          bgPressed: "transparent",
          fg: colors.mutedForeground,
          border: "transparent",
        };
      }
      if (variant === "outline") {
        return {
          bg: "transparent",
          bgPressed: "transparent",
          fg: colors.mutedForeground,
          border: colors.border,
        };
      }
      const disabledBg = colors.scheme === "dark" ? colors.surfaceElevated : colors.secondary;
      return {
        bg: disabledBg,
        bgPressed: disabledBg,
        fg: colors.mutedForeground,
        border: "transparent",
      };
    }
    switch (variant) {
      case "primary":
        return {
          bg: colors.primary,
          bgPressed: colors.primaryPressed,
          fg: colors.primaryForeground,
          border: "transparent",
        };
      case "secondary":
        return {
          bg: colors.secondary,
          bgPressed: colors.secondaryPressed,
          fg: colors.secondaryForeground,
          border: "transparent",
        };
      case "outline":
        return {
          bg: "transparent",
          bgPressed: colors.surfaceMuted,
          fg: colors.foreground,
          border: colors.border,
        };
      case "ghost":
        return {
          bg: "transparent",
          bgPressed: colors.surfaceMuted,
          fg: colors.primary,
          border: "transparent",
        };
      case "destructive":
        return {
          bg: colors.destructive,
          bgPressed: colors.destructivePressed,
          fg: colors.destructiveForeground,
          border: "transparent",
        };
      case "banner":
        return {
          bg: colors.bannerCtaBackground,
          bgPressed: colors.primary,
          fg: colors.bannerCtaForeground,
          border: "transparent",
        };
    }
  })();

  const minHeight = size === "sm" ? LAYOUT.minTapTarget : 50;
  const paddingHorizontal = size === "sm" ? SPACING.md : SPACING.lg;
  const iconSize = size === "sm" ? 16 : 18;

  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      accessibilityRole={tab ? "tab" : "button"}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: isDisabled, busy: loading, selected: tab?.selected }}
      style={({ pressed }) => [
        styles.base,
        {
          minHeight,
          paddingHorizontal,
          backgroundColor: pressed && !isDisabled ? palette.bgPressed : palette.bg,
          borderColor: palette.border,
          borderWidth: variant === "outline" ? StyleSheet.hairlineWidth * 2 : 0,
          alignSelf: fullWidth ? "stretch" : "flex-start",
        },
        loading && !disabled ? styles.loading : null,
        style,
      ]}
    >
      <View style={styles.content}>
        {loading ? (
          <ActivityIndicator size="small" color={palette.fg} />
        ) : leadingIcon ? (
          <Icon name={leadingIcon} size={iconSize} color={palette.fg} opticallyCenter />
        ) : null}
        <Text variant={size === "sm" ? "label" : "bodyStrong"} style={[styles.label, { color: palette.fg }]}>
          {label}
        </Text>
        {!loading && trailingIcon ? (
          <Icon name={trailingIcon} size={iconSize} color={palette.fg} opticallyCenter />
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    maxWidth: "100%",
    borderRadius: RADII.pill,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: SPACING.xs,
  },
  content: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: SPACING.xs,
    flexShrink: 1,
    maxWidth: "100%",
  },
  // Labels wrap (centered) at large Dynamic Type / font scale instead of truncating.
  label: {
    flexShrink: 1,
    textAlign: "center",
  },
  loading: {
    opacity: 0.8,
  },
});
