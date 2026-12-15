import type { ReactNode } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "../icons/Icon.tsx";
import { useTheme } from "../theme.tsx";
import { LAYOUT, RADII, SPACING } from "../tokens/spacing.ts";
import { Hairline } from "./Hairline.tsx";
import { Text } from "./Text.tsx";

export type SheetProps = {
  visible: boolean;
  title: string;
  onClose: () => void;
  scrollable?: boolean;
  dismissDisabled?: boolean;
  children: ReactNode;
  footer?: ReactNode;
};

/**
 * Platform-native sheet modal:
 * - iOS uses native `presentationStyle="pageSheet"` with system swipe-to-dismiss.
 * - Android uses a bottom-anchored Material-style sheet with scrim, drag handle, and back button support.
 */
export function Sheet({
  visible,
  title,
  onClose,
  scrollable = true,
  dismissDisabled = false,
  children,
  footer,
}: SheetProps) {
  const { colors, reducedMotion } = useTheme();
  const insets = useSafeAreaInsets();
  const isIOS = Platform.OS === "ios";

  const handleRequestClose = () => {
    if (!dismissDisabled) {
      onClose();
    }
  };

  const body = scrollable ? (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.scrollContent}
      showsVerticalScrollIndicator={false}
    >
      {children}
    </ScrollView>
  ) : (
    <View style={styles.staticContent}>{children}</View>
  );

  const sheetCard = (
    <View
      style={[
        styles.sheet,
        isIOS ? styles.sheetIOS : styles.sheetAndroid,
        {
          backgroundColor: colors.surface,
          paddingBottom: Math.max(insets.bottom, SPACING.md),
        },
      ]}
    >
      {!isIOS ? (
        <View style={styles.handleWrap} accessible={false}>
          <View style={[styles.handle, { backgroundColor: colors.sheetHandle }]} />
        </View>
      ) : null}

      <View style={styles.header}>
        <Text variant="section" style={styles.title} numberOfLines={2}>
          {title}
        </Text>
        <Pressable
          onPress={handleRequestClose}
          disabled={dismissDisabled}
          accessibilityRole="button"
          accessibilityLabel={`Close ${title}`}
          hitSlop={8}
          style={({ pressed }) => [
            styles.closeButton,
            pressed && !dismissDisabled ? { backgroundColor: colors.surfaceMuted } : null,
            dismissDisabled ? styles.disabled : null,
          ]}
        >
          <Icon name="cancel-01" size={20} color={colors.foreground} />
        </Pressable>
      </View>

      <Hairline />
      <View style={styles.bodyWrap}>{body}</View>

      {footer ? (
        <>
          <Hairline />
          <View style={styles.footer}>{footer}</View>
        </>
      ) : null}
    </View>
  );

  return (
    <Modal
      visible={visible}
      transparent={!isIOS}
      presentationStyle={isIOS ? "pageSheet" : "overFullScreen"}
      animationType={reducedMotion ? "none" : "slide"}
      onRequestClose={handleRequestClose}
    >
      <KeyboardAvoidingView
        behavior={isIOS ? "padding" : undefined}
        style={styles.flex}
      >
        {isIOS ? (
          sheetCard
        ) : (
          <View style={[styles.backdrop, { backgroundColor: colors.scrim }]}>
            <Pressable
              style={styles.scrimTap}
              onPress={handleRequestClose}
              accessible={false}
            />
            {sheetCard}
          </View>
        )}
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  backdrop: {
    flex: 1,
    justifyContent: "flex-end",
  },
  scrimTap: {
    flex: 1,
  },
  sheet: {
    overflow: "hidden",
  },
  sheetIOS: {
    flex: 1,
  },
  sheetAndroid: {
    maxHeight: "88%",
    borderTopLeftRadius: RADII.xl,
    borderTopRightRadius: RADII.xl,
  },
  handleWrap: {
    alignItems: "center",
    paddingTop: SPACING.xs,
    paddingBottom: SPACING.xxs,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: RADII.pill,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: LAYOUT.screenInset,
    paddingVertical: SPACING.sm,
    gap: SPACING.sm,
  },
  title: {
    flex: 1,
  },
  closeButton: {
    width: LAYOUT.minTapTarget,
    height: LAYOUT.minTapTarget,
    borderRadius: RADII.pill,
    alignItems: "center",
    justifyContent: "center",
    marginEnd: -SPACING.xs,
  },
  disabled: {
    opacity: 0.4,
  },
  bodyWrap: {
    flexShrink: 1,
  },
  scrollContent: {
    padding: LAYOUT.screenInset,
    gap: SPACING.md,
  },
  staticContent: {
    padding: LAYOUT.screenInset,
    gap: SPACING.md,
  },
  footer: {
    paddingHorizontal: LAYOUT.screenInset,
    paddingTop: SPACING.sm,
    gap: SPACING.xs,
  },
});
