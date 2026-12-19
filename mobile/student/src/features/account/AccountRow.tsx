import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Hairline, Icon, LAYOUT, SPACING, Text, useTheme, type IconName } from "../../design/index.ts";
import { HOME_INSET } from "../home/HomeChrome.tsx";

/** Full-bleed list row with bare leading icon matching the Profile and Settings design references. */
export function AccountRow({
  title,
  subtitle,
  icon,
  tone = "default",
  trailingText,
  trailing,
  showChevron = false,
  showDivider = false,
  onPress,
  disabled = false,
  accessibilityLabel,
}: {
  title: string;
  subtitle?: string;
  icon?: IconName;
  tone?: "default" | "destructive";
  trailingText?: string;
  trailing?: ReactNode;
  showChevron?: boolean;
  showDivider?: boolean;
  onPress?: () => void;
  disabled?: boolean;
  accessibilityLabel?: string;
}) {
  const { colors } = useTheme();
  const tint = tone === "destructive" ? colors.destructive : colors.foreground;

  const inner = (
    <View style={styles.row}>
      {icon ? <Icon name={icon} size={22} color={tint} /> : null}
      <View style={styles.body}>
        <Text variant="bodyStrong" style={{ color: tint }} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text variant="caption" tone="muted" numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing}
      {trailingText ? (
        <Text variant="body" tone="muted" numberOfLines={1}>
          {trailingText}
        </Text>
      ) : null}
      {showChevron ? <Icon name="chevron-right" size={18} color={colors.mutedForeground} /> : null}
    </View>
  );

  return (
    <View style={styles.bleed}>
      {onPress ? (
        <Pressable
          onPress={onPress}
          disabled={disabled}
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel ?? [title, subtitle, trailingText].filter(Boolean).join(", ")}
          accessibilityState={{ disabled }}
          style={({ pressed }) => [
            styles.pressable,
            pressed && !disabled ? { backgroundColor: colors.surfaceMuted } : null,
            disabled ? styles.disabled : null,
          ]}
        >
          {inner}
        </Pressable>
      ) : (
        <View style={[styles.pressable, disabled ? styles.disabled : null]}>{inner}</View>
      )}
      {showDivider ? <Hairline /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bleed: { marginHorizontal: -HOME_INSET },
  pressable: {
    minHeight: 54,
    paddingHorizontal: HOME_INSET,
    paddingVertical: SPACING.sm,
    justifyContent: "center",
  },
  disabled: { opacity: 0.5 },
  row: { flexDirection: "row", alignItems: "center", gap: SPACING.md },
  body: { flex: 1, minWidth: 0, gap: 2 },
});
