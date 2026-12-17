import { Modal, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Hairline, Icon, LAYOUT, ListRow, RADII, SPACING, Text, useTheme, type IconName } from "../../../design/index.ts";

export type UploadOption = { label: string; icon: IconName; onPress: () => void; disabled: boolean };

/**
 * Compact, content-height bottom sheet for the Upload choices.
 *
 * It is its own transparent native modal so it stacks above the assignment modal on both platforms; the shared
 * `Sheet` draws Android sheets in the root `SheetHost`, which sits under any open native modal, and is a
 * full-height page sheet on iOS. Android Back and the scrim close this sheet before anything beneath it.
 */
export function UploadSheet({ visible, options, onClose }: { visible: boolean; options: UploadOption[]; onClose: () => void }) {
  const { colors, reducedMotion } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal
      visible={visible}
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      animationType={reducedMotion ? "none" : "fade"}
      onRequestClose={onClose}
    >
      <View style={styles.root}>
        <Pressable
          style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]}
          onPress={onClose}
          accessible={false}
          importantForAccessibility="no"
        />
        <View
          accessibilityViewIsModal
          style={[styles.card, { backgroundColor: colors.surface, paddingBottom: Math.max(insets.bottom, SPACING.md) }]}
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
          {options.map((option, i) => (
            <ListRow
              key={option.label}
              title={option.label}
              leadingIcon={option.icon}
              onPress={option.onPress}
              disabled={option.disabled}
              showDivider={i < options.length - 1}
            />
          ))}
        </View>
      </View>
    </Modal>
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
