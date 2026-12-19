import type { Ref } from "react";
import { Text as RNText, type HostInstance, type TextProps as RNTextProps } from "react-native";

import { useTheme } from "../theme.tsx";
import { HEADING_ROLES, TYPOGRAPHY, type TypographyRole } from "../tokens/typography.ts";

export type TextTone = "default" | "muted" | "primary" | "destructive" | "onBanner";

export type TextProps = RNTextProps & {
  /** The native text, e.g. to move accessibility focus to it. */
  ref?: Ref<HostInstance>;
  variant?: TypographyRole;
  tone?: TextTone;
};

export function Text({
  variant = "body",
  tone = "default",
  accessibilityRole,
  style,
  ...rest
}: TextProps) {
  const { colors, fontsLoaded } = useTheme();
  const baseStyle = TYPOGRAPHY[variant];

  const color =
    tone === "muted"
      ? colors.mutedForeground
      : tone === "primary"
        ? colors.primary
        : tone === "destructive"
          ? colors.destructive
          : tone === "onBanner"
            ? "#FFFFFF"
            : colors.foreground;

  // Before bundled fonts resolve, fall back gracefully to system weight without throwing.
  const fontStyle =
    !fontsLoaded && baseStyle.fontFamily
      ? {
          ...baseStyle,
          fontFamily: undefined,
          fontWeight: HEADING_ROLES.has(variant) ? ("700" as const) : ("400" as const),
        }
      : baseStyle;

  return (
    <RNText
      accessibilityRole={accessibilityRole ?? (HEADING_ROLES.has(variant) ? "header" : undefined)}
      style={[fontStyle, { color }, style]}
      {...rest}
    />
  );
}
