import { useState, type ReactNode } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { Icon, type IconName } from "../icons/Icon.tsx";
import { useTheme } from "../theme.tsx";
import { Text } from "./Text.tsx";

export type FilterPillItem =
  | { key: string; divider: true }
  | {
      key: string;
      title: string;
      icon?: IconName;
      checked?: boolean;
      disabled?: boolean;
      destructive?: boolean;
      onPress: () => void;
    };

export type FilterPillProps = {
  title: string;
  accessibilityLabel: string;
  icon?: IconName;
  items?: readonly FilterPillItem[];
  onPress?: () => void;
  active?: boolean;
};

export type FilterChipProps = {
  label: string;
  selected: boolean;
  onPress: () => void;
  icon?: IconName;
  accessibilityLabel?: string;
};

export function GlassCapsule({
  tintColor,
  children,
  style,
}: {
  interactive?: boolean;
  tintColor?: string;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  return <View style={[{ backgroundColor: tintColor ?? colors.surfaceMuted, borderRadius: 999 }, style]}>{children}</View>;
}

/** Tonal pill selector with modal menu fallback for Android and non-iOS environments. */
export function FilterPill({ title, accessibilityLabel, items, onPress, icon, active = false }: FilterPillProps) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const fg = active ? colors.primary : colors.foreground;

  const handlePress = () => {
    if (onPress) {
      onPress();
      return;
    }
    if (items?.length) setOpen(true);
  };

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={items ? { expanded: open } : undefined}
        hitSlop={4}
        onPress={handlePress}
        style={({ pressed }) => [
          styles.pillFace,
          { backgroundColor: colors.surfaceMuted, opacity: pressed ? 0.7 : 1 },
        ]}
      >
        {icon !== undefined ? <Icon name={icon} size={18} color={fg} /> : null}
        <Text variant="label" numberOfLines={1} style={[styles.pillText, { color: fg }]}>
          {title}
        </Text>
        <View style={styles.down}>
          <Icon name="chevron-right" size={12} color={active ? colors.primary : colors.mutedForeground} />
        </View>
      </Pressable>
      {open && items ? (
        <Modal transparent visible animationType="fade" onRequestClose={() => setOpen(false)}>
          <Pressable style={styles.backdrop} onPress={() => setOpen(false)}>
            <View style={[styles.menu, { backgroundColor: colors.surfaceElevated, borderColor: colors.border }]}>
              <ScrollView bounces={false} contentContainerStyle={styles.menuList}>
                {items.map((item) => {
                  if ("divider" in item) return <View key={item.key} style={[styles.divider, { backgroundColor: colors.hairline }]} />;
                  const tint = item.destructive ? colors.destructive : colors.foreground;
                  return (
                    <Pressable
                      key={item.key}
                      accessibilityRole="menuitem"
                      accessibilityLabel={item.title}
                      accessibilityState={{ selected: !!item.checked, disabled: !!item.disabled }}
                      disabled={item.disabled}
                      onPress={() => {
                        setOpen(false);
                        item.onPress();
                      }}
                      style={({ pressed }) => [styles.item, pressed && { backgroundColor: colors.surfaceMuted }, item.disabled && styles.dimmed]}
                    >
                      {item.icon ? <Icon name={item.icon} size={18} color={tint} /> : null}
                      <Text variant="bodyStrong" numberOfLines={2} style={[styles.itemText, { color: tint }]}>
                        {item.title}
                      </Text>
                      {item.checked ? <Icon name="tick-02" size={18} color={colors.primary} /> : null}
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          </Pressable>
        </Modal>
      ) : null}
    </>
  );
}

export function FilterChip({ label, selected, onPress, icon, accessibilityLabel }: FilterChipProps) {
  const { colors, scheme } = useTheme();
  const accent = scheme === "dark" ? "#026630" : "#008236";
  const fg = selected ? "#FFFFFF" : colors.foreground;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected }}
      hitSlop={4}
      style={({ pressed }) => [
        styles.pillFace,
        {
          backgroundColor: selected ? accent : colors.surfaceMuted,
          opacity: pressed ? 0.7 : 1,
        },
      ]}
    >
      {icon ? <Icon name={icon} size={16} color={fg} /> : null}
      <Text variant="label" numberOfLines={1} style={[styles.pillText, { color: fg }]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pillFace: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 32,
    paddingHorizontal: 12,
    borderRadius: 999,
  },
  pillText: { flexShrink: 1 },
  down: { transform: [{ rotate: "90deg" }] },
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.35)",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  menu: {
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    maxHeight: 360,
    overflow: "hidden",
  },
  menuList: { paddingVertical: 5 },
  item: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 42, paddingHorizontal: 16, paddingVertical: 7 },
  itemText: { flex: 1 },
  dimmed: { opacity: 0.4 },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: 5 },
});
