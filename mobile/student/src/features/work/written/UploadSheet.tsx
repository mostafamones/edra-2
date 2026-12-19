import type { ReactNode } from "react";
import { Modal, Platform, Pressable, StyleSheet, View } from "react-native";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";

import { Hairline, Icon, LAYOUT, ListRow, RADII, Sheet, SheetRows, SPACING, Text, useTheme, type IconName } from "../../../design/index.ts";

export type UploadOption = { label: string; icon: IconName; onPress: () => void; disabled: boolean };

// Android needs its own modal above Work because the root SheetHost is beneath it.
export function UploadSheet({ visible, options, onClose }: { visible: boolean; options: UploadOption[]; onClose: () => void }) {
  const { reducedMotion } = useTheme();
  const rows = options.map((option, i) => (
    <ListRow
      key={option.label}
      title={option.label}
      leadingIcon={option.icon}
      onPress={option.onPress}
      disabled={option.disabled}
      showDivider={i < options.length - 1}
    />
  ));
  if (Platform.OS === "ios") {
    return <Sheet visible={visible} title="Upload" onClose={onClose}><SheetRows>{rows}</SheetRows></Sheet>;
  }
  return (
    <Modal
      visible={visible}
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      animationType={reducedMotion ? "none" : "fade"}
      onRequestClose={onClose}
    >
      <SafeAreaProvider>
        <AndroidUploadContent rows={rows} onClose={onClose} />
      </SafeAreaProvider>
    </Modal>
  );
}

function AndroidUploadContent({ rows, onClose }: { rows: ReactNode; onClose: () => void }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.root}>
      <Pressable
        style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]}
        onPress={onClose}
        accessible={false}
        importantForAccessibility="no"
      />
      <View
        accessibilityViewIsModal
        style={[styles.card, { backgroundColor: colors.surface, paddingBottom: insets.bottom + SPACING.md }]}
      >
        <View style={styles.handleWrap} accessible={false} importantForAccessibility="no-hide-descendants">
          <View style={[styles.handle, { backgroundColor: colors.sheetHandle }]} />
        </View>
        <View style={styles.header}>
          <Text variant="section" accessibilityRole="header" style={styles.title}>
            Upload
          </Text>
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close Upload"
            hitSlop={8}
            style={({ pressed }) => [styles.close, pressed ? { backgroundColor: colors.surfaceMuted } : null]}
          >
            <Icon name="cancel-01" size={20} color={colors.foreground} />
          </Pressable>
        </View>
        <Hairline />
        {rows}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: "flex-end" },
  card: { borderTopLeftRadius: RADII.xl, borderTopRightRadius: RADII.xl, overflow: "hidden" },
  handleWrap: { alignItems: "center", paddingTop: SPACING.xs, paddingBottom: SPACING.xxs },
  handle: { width: 36, height: 4, borderRadius: RADII.pill },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACING.sm,
    paddingHorizontal: LAYOUT.screenInset,
    paddingVertical: SPACING.xs,
  },
  title: { flex: 1 },
  close: {
    width: LAYOUT.minTapTarget,
    height: LAYOUT.minTapTarget,
    borderRadius: RADII.pill,
    alignItems: "center",
    justifyContent: "center",
    marginEnd: -SPACING.xs,
  },
});
