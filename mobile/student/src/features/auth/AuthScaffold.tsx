import type { ReactNode } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { StatusBar } from "expo-status-bar";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ArtworkBanner, Icon, LAYOUT, SPACING, Text, resolveArtwork, useTheme } from "../../design/index.ts";

const HERO_ARTWORK = "languages/open-book";
const MAX_FORM_WIDTH = 480;

export type AuthScaffoldProps = {
  /** Sign-in uses the tall hero; the creation and recovery steps a shorter one. */
  compact?: boolean;
  /** Top-left over the hero: the wordmark or a back button. */
  leading: ReactNode;
  /** Top-right over the hero, such as Sign out. */
  trailing?: ReactNode;
  children: ReactNode;
  /** Primary actions pinned to the bottom of the column (they scroll with it on short screens). */
  actions?: ReactNode;
  /** An academy's artwork and tint for the hero (invitations); defaults to the open book. */
  artwork?: string | null;
  artworkColor?: string | null;
};

/**
 * The shared authentication frame: open-book artwork hero under the status bar (always the dark artwork,
 * so the status bar stays light), then a keyboard-aware form column. Content scrolls above the keyboard
 * (iOS keyboard insets, Android `KeyboardAvoidingView`) and taps on controls work while it is open.
 */
export function AuthScaffold({ compact = false, leading, trailing, children, actions, artwork, artworkColor }: AuthScaffoldProps) {
  const heroArtwork = artwork === undefined ? HERO_ARTWORK : artwork;
  const heroPalette = resolveArtwork(heroArtwork, artworkColor).palette;
  const { colors, scheme } = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const heroHeight = compact
    ? Math.round(Math.min(220, Math.max(150, height * 0.22)))
    : Math.round(Math.min(300, Math.max(200, height * 0.3)));

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <StatusBar style="light" />
      <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "android" ? "padding" : undefined}>
        <ScrollView
          contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + SPACING.xl }]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
          automaticallyAdjustKeyboardInsets
          contentInsetAdjustmentBehavior="never"
          showsVerticalScrollIndicator={false}
        >
          <View
            style={{ paddingTop: insets.top, backgroundColor: heroPalette.bgFrom }}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <ArtworkBanner artwork={heroArtwork} color={artworkColor} variant="tile" style={[styles.hero, { height: heroHeight }]} />
            {scheme === "dark" ? (
              <LinearGradient pointerEvents="none" colors={["transparent", colors.background]} style={styles.heroFade} />
            ) : null}
          </View>
          <View style={[styles.leading, { top: insets.top + SPACING.sm }]}>{leading}</View>
          {trailing ? <View style={[styles.trailing, { top: insets.top + SPACING.sm }]}>{trailing}</View> : null}
          <View style={[styles.form, actions ? styles.grow : null]}>
            {children}
            {actions ? <View style={styles.actions}>{actions}</View> : null}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
      {/* Scrolled content (keyboard, feedback) passes under the light status bar instead of colliding with it. */}
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[styles.statusBackdrop, { height: insets.top, backgroundColor: heroPalette.bgFrom }]}
      />
    </View>
  );
}

/** The Edra wordmark over the hero (sign-in). */
export function AuthWordmark() {
  return (
    <Text variant="title" tone="onBanner" accessibilityRole="text">
      Edra
    </Text>
  );
}

/** A text action over the hero (always the dark artwork), such as Sign out. */
export function AuthHeroAction({ label, onPress, disabled = false }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      hitSlop={4}
      style={({ pressed }) => [styles.heroAction, { opacity: disabled ? 0.5 : pressed ? 0.7 : 1 }]}
    >
      <Text variant="label" tone="onBanner">
        {label}
      </Text>
    </Pressable>
  );
}

/** Round back button over the hero for the creation and recovery steps. */
export function AuthBackButton({ onPress, disabled = false }: { onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel="Back"
      accessibilityState={{ disabled }}
      hitSlop={4}
      style={({ pressed }) => [styles.back, { opacity: disabled ? 0.5 : pressed ? 0.7 : 1 }]}
    >
      <Icon name="chevron-left" size={20} color="#FFFFFF" />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scroll: { flexGrow: 1 },
  hero: { aspectRatio: undefined, borderRadius: 0 },
  statusBackdrop: { position: "absolute", top: 0, left: 0, right: 0 },
  heroFade: { position: "absolute", left: 0, right: 0, bottom: 0, height: "35%" },
  leading: { position: "absolute", left: LAYOUT.screenInset + SPACING.xs },
  trailing: { position: "absolute", right: LAYOUT.screenInset },
  heroAction: {
    minHeight: LAYOUT.minTapTarget,
    paddingHorizontal: SPACING.sm,
    borderRadius: LAYOUT.minTapTarget / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255, 255, 255, 0.12)",
  },
  back: {
    width: LAYOUT.minTapTarget,
    height: LAYOUT.minTapTarget,
    marginStart: -SPACING.xxs,
    borderRadius: LAYOUT.minTapTarget / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255, 255, 255, 0.12)",
  },
  form: {
    width: "100%",
    maxWidth: MAX_FORM_WIDTH,
    alignSelf: "center",
    paddingHorizontal: LAYOUT.screenInset + SPACING.xs,
    paddingTop: SPACING.lg,
    gap: SPACING.lg,
  },
  grow: { flexGrow: 1 },
  actions: { marginTop: "auto", paddingTop: SPACING.lg, gap: SPACING.xs },
});
