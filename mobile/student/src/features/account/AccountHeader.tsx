import { requireNativeView, requireOptionalNativeModule } from "expo";
import type { ReactNode } from "react";
import { Platform, Pressable, RefreshControl, ScrollView, StyleSheet, View, type ViewProps } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon, LAYOUT, RADII, SPACING, Text, useTheme, type IconName } from "../../design/index.ts";
import { HOME_INSET } from "../home/HomeChrome.tsx";

const StatusBlur =
  Platform.OS === "ios" && requireOptionalNativeModule("EdraStatusBlur")
    ? requireNativeView<ViewProps & { dark: boolean }>("EdraStatusBlur")
    : null;

/** Circular header button matching the Profile and Settings design references. */
export function CircleIconButton({
  icon,
  label,
  onPress,
  disabled = false,
  size = 20,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  size?: number;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      hitSlop={4}
      style={({ pressed }) => [
        styles.circle,
        { backgroundColor: colors.surfaceMuted, opacity: disabled ? 0.45 : pressed ? 0.7 : 1 },
      ]}
    >
      <Icon name={icon} size={size} color={colors.foreground} />
    </Pressable>
  );
}

/** Focused account/settings header: circular back button, centered title, optional right circular action. */
export function AccountHeader({
  title,
  onBack,
  backLabel = "Back",
  right,
}: {
  title: string;
  onBack: () => void;
  backLabel?: string;
  right?: ReactNode;
}) {
  return (
    <View style={styles.header}>
      <CircleIconButton
        icon={Platform.OS === "android" ? "arrow-left-02" : "chevron-left"}
        label={backLabel}
        onPress={onBack}
      />
      <Text variant="section" accessibilityRole="header" numberOfLines={1} style={styles.title}>
        {title}
      </Text>
      <View style={styles.rightSlot}>{right ?? null}</View>
    </View>
  );
}

/** Scrolling canvas for focused Profile and Settings screens, matching Home's inset and iOS status blur. */
export function AccountFrame({
  children,
  refreshing = false,
  onRefresh,
  gap = SPACING.lg,
}: {
  children: ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
  gap?: number;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const isAndroid = Platform.OS === "android";
  return (
    <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: isAndroid ? insets.top : 0 }]}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: (isAndroid ? 0 : insets.top) + SPACING.sm,
            paddingBottom: insets.bottom + SPACING.xl,
            gap,
          },
        ]}
        contentInsetAdjustmentBehavior="never"
        keyboardShouldPersistTaps="handled"
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.mutedForeground}
              colors={[colors.primary]}
              progressBackgroundColor={colors.surfaceElevated}
            />
          ) : undefined
        }
      >
        {children}
      </ScrollView>
      {StatusBlur && insets.top > 0 ? (
        <StatusBlur
          pointerEvents="none"
          dark={colors.scheme === "dark"}
          style={[styles.status, { height: insets.top }]}
        />
      ) : null}
    </View>
  );
}

const BUTTON_SIZE = 40;

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: {
    flexGrow: 1,
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
    paddingHorizontal: HOME_INSET,
  },
  status: { position: "absolute", top: 0, left: 0, right: 0 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: LAYOUT.minTapTarget,
    gap: SPACING.sm,
  },
  circle: {
    width: BUTTON_SIZE,
    height: BUTTON_SIZE,
    borderRadius: RADII.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  title: { flex: 1, textAlign: "center" },
  rightSlot: { width: BUTTON_SIZE, alignItems: "flex-end", justifyContent: "center" },
});
