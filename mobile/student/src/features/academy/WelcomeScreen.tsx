import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { StatusBar } from "expo-status-bar";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ArtworkBanner, SPACING, Text, resolveArtwork } from "../../design/index.ts";
import type { JoinedAcademy } from "../joining/joinFlow.ts";
import { WELCOME_MOTION, welcomeHold } from "./motion.ts";

/** The system reduced-motion setting, or `null` until it is known. `override` fixes it (previews). */
export function useMotionPreference(override?: boolean): boolean | null {
  const [reduced, setReduced] = useState<boolean | null>(override ?? null);
  useEffect(() => {
    if (override !== undefined) return setReduced(override);
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => active && setReduced(value))
      .catch(() => active && setReduced(true));
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduced);
    return () => {
      active = false;
      subscription.remove();
    };
  }, [override]);
  return reduced;
}

/**
 * Shown once, only after the server acknowledged a new connection: the academy artwork settles in, then
 * "Welcome to" and the academy name, then the selected academy opens. Reduced motion shows the same frame
 * statically for a shorter time. Tapping continues at once. The layout is final from the first frame; only
 * opacity and scale animate.
 */
export function WelcomeScreen({ joined, onDone, reduceMotion }: { joined: JoinedAcademy; onDone: () => void; reduceMotion?: boolean }) {
  const reduced = useMotionPreference(reduceMotion);
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const palette = resolveArtwork(joined.artwork, joined.artworkColor).palette;
  const artwork = useRef(new Animated.Value(0)).current;
  const text = useRef(new Animated.Value(0)).current;
  const finished = useRef(false);
  const done = useRef(onDone);
  done.current = onDone;
  const finish = () => {
    if (finished.current) return;
    finished.current = true;
    done.current();
  };

  useEffect(() => {
    if (reduced === null) return;
    AccessibilityInfo.announceForAccessibility(`Welcome to ${joined.academy.name}`);
    let animation: Animated.CompositeAnimation | null = null;
    if (reduced) {
      artwork.setValue(1);
      text.setValue(1);
    } else {
      animation = Animated.parallel([
        Animated.timing(artwork, { toValue: 1, duration: WELCOME_MOTION.artworkMs, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.timing(text, {
          toValue: 1,
          duration: WELCOME_MOTION.textMs,
          delay: WELCOME_MOTION.textDelayMs,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]);
      animation.start();
    }
    const timer = setTimeout(finish, welcomeHold(reduced));
    return () => {
      clearTimeout(timer);
      animation?.stop();
    };
    // `finish` reads refs only, so it is not a dependency.
  }, [reduced, artwork, text, joined.academy.name]);

  const size = Math.round(Math.min(width * 0.72, height * 0.38, 340));
  const scale = artwork.interpolate({ inputRange: [0, 1], outputRange: [0.86, 1] });
  const rise = text.interpolate({ inputRange: [0, 1], outputRange: [10, 0] });

  return (
    <Pressable
      onPress={finish}
      accessibilityRole="button"
      accessibilityLabel={`Welcome to ${joined.academy.name}`}
      accessibilityHint="Opens the academy"
      style={styles.screen}
    >
      <StatusBar style="light" />
      <LinearGradient colors={[palette.bgFrom, "#000000"]} start={{ x: 0.5, y: 0.1 }} end={{ x: 0.5, y: 1 }} style={StyleSheet.absoluteFill} />
      <View style={[styles.body, { paddingTop: insets.top, paddingBottom: insets.bottom + SPACING.lg }]}>
        <View style={styles.center}>
          <Animated.View style={{ width: size, height: size, opacity: artwork, transform: [{ scale }] }}>
            <ArtworkBanner artwork={joined.artwork} color={joined.artworkColor} variant="tile" style={styles.artwork} />
          </Animated.View>
          <Animated.View style={[styles.text, { opacity: text, transform: [{ translateY: rise }] }]}>
            <Text variant="bodyMedium" tone="onBanner" style={styles.centerText}>
              Welcome to
            </Text>
            <Text variant="display" tone="onBanner" style={styles.centerText} numberOfLines={3}>
              {joined.academy.name}
            </Text>
          </Animated.View>
        </View>
        <Text variant="cardTitle" tone="onBanner" style={styles.centerText}>
          Edra
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#000000" },
  body: { flex: 1, justifyContent: "space-between", alignItems: "center", paddingHorizontal: SPACING.xl },
  center: { flex: 1, justifyContent: "center", alignItems: "center", gap: SPACING.xl },
  artwork: { width: "100%", height: "100%", borderRadius: 0, backgroundColor: "transparent" },
  text: { alignItems: "center", gap: SPACING.xs },
  centerText: { textAlign: "center" },
});
