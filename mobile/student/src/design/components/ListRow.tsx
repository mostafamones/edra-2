import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Icon, type IconName } from "../icons/Icon.tsx";
import { useTheme } from "../theme.tsx";
import { LAYOUT, RADII, SPACING } from "../tokens/spacing.ts";
import { Hairline } from "./Hairline.tsx";
import { Text } from "./Text.tsx";

export type ListRowProps = {
  title: string;
  subtitle?: string;
  compactSubtitle?: boolean;
  leadingIcon?: IconName;
  leading?: ReactNode;
  trailingTitle?: string;
  trailingSubtitle?: string;
  trailing?: ReactNode;
  showChevron?: boolean;
  showDivider?: boolean;
  onPress?: () => void;
  disabled?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  /**
   * A secondary text action beside the row, separate from the row's own press: its own button for
   * VoiceOver/TalkBack and its own tap target, never nested inside the row's pressable.
   */
  trailingAction?: Readonly<{ label: string; onPress: () => void; accessibilityLabel?: string }>;
};

/**
 * Compact Edra row with full-width hairline, optional leading icon tile,
 * trailing value/meta and generous tap target.
 */
export function ListRow({
  title,
  subtitle,
  compactSubtitle = false,
  leadingIcon,
  leading,
  trailingTitle,
  trailingSubtitle,
  trailing,
  showChevron = false,
  showDivider = false,
  onPress,
  disabled = false,
  accessibilityLabel,
  accessibilityHint,
  trailingAction,
}: ListRowProps) {
  const { colors } = useTheme();

  const content = (
    <View style={styles.row}>
      {leading ? (
        <View style={styles.leadingWrap}>{leading}</View>
      ) : leadingIcon ? (
        <View style={[styles.iconTile, { backgroundColor: colors.surfaceMuted }]}>
          <Icon name={leadingIcon} size={20} color={colors.foreground} />
        </View>
      ) : null}

      <View style={styles.body}>
        <Text variant="bodyStrong" numberOfLines={2}>
          {title}
        </Text>
        {subtitle ? (
          <Text variant="caption" tone="muted" numberOfLines={2} style={compactSubtitle ? styles.compactSubtitle : styles.subtitle}>
            {subtitle}
          </Text>
        ) : null}
      </View>

      {(trailing || trailingTitle || trailingSubtitle || showChevron) ? (
        <View style={styles.trailingWrap}>
          {trailing}
          {trailingTitle || trailingSubtitle ? (
            <View style={styles.trailingText}>
              {trailingTitle ? (
                <Text variant="bodyStrong" style={styles.trailingAlign}>
                  {trailingTitle}
                </Text>
              ) : null}
              {trailingSubtitle ? (
                <Text variant="caption" tone="muted" style={styles.trailingAlign}>
                  {trailingSubtitle}
                </Text>
              ) : null}
            </View>
          ) : null}
          {showChevron ? (
            <Icon name="chevron-right" size={18} color={colors.mutedForeground} />
          ) : null}
        </View>
      ) : null}
    </View>
  );

  const main = onPress ? (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? [title, subtitle, trailingTitle, trailingSubtitle].filter(Boolean).join(", ")}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [
        styles.pressable,
        trailingAction ? styles.mainWithAction : null,
        pressed && !disabled ? { backgroundColor: colors.surfaceMuted } : null,
        disabled ? styles.disabled : null,
      ]}
    >
      {content}
    </Pressable>
  ) : (
    <View style={[styles.pressable, trailingAction ? styles.mainWithAction : null, disabled ? styles.disabled : null]}>
      {content}
    </View>
  );

  return (
    <View>
      {trailingAction ? (
        <View style={styles.withAction}>
          {main}
          <Pressable
            onPress={trailingAction.onPress}
            disabled={disabled}
            accessibilityRole="button"
            accessibilityLabel={trailingAction.accessibilityLabel ?? trailingAction.label}
            accessibilityState={{ disabled }}
            style={({ pressed }) => [
              styles.action,
              pressed && !disabled ? { backgroundColor: colors.surfaceMuted } : null,
              disabled ? styles.disabled : null,
            ]}
          >
            <Text variant="label" tone="primary" style={styles.actionLabel}>
              {trailingAction.label}
            </Text>
          </Pressable>
        </View>
      ) : (
        main
      )}
      {showDivider ? <Hairline /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  pressable: {
    minHeight: LAYOUT.rowMinHeight,
    paddingHorizontal: LAYOUT.screenInset,
    paddingVertical: SPACING.sm,
    justifyContent: "center",
  },
  disabled: {
    opacity: 0.5,
  },
  withAction: {
    flexDirection: "row",
    alignItems: "stretch",
  },
  mainWithAction: {
    flex: 1,
    paddingEnd: SPACING.xs,
  },
  action: {
    minWidth: LAYOUT.minTapTarget,
    minHeight: LAYOUT.minTapTarget,
    justifyContent: "center",
    paddingStart: SPACING.sm,
    paddingEnd: LAYOUT.screenInset,
  },
  actionLabel: {
    textAlign: "right",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
  },
  leadingWrap: {
    alignItems: "center",
    justifyContent: "center",
  },
  iconTile: {
    width: 40,
    height: 40,
    borderRadius: RADII.md,
    alignItems: "center",
    justifyContent: "center",
  },
  body: {
    flex: 1,
    minWidth: 0,
  },
  compactSubtitle: { marginTop: 1 },
  subtitle: {
    marginTop: 2,
  },
  trailingWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.xs,
    flexShrink: 0,
  },
  trailingText: {
    alignItems: "flex-end",
  },
  trailingAlign: {
    textAlign: "right",
  },
});
