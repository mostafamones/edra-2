import { useEffect, useRef, type ReactNode } from "react";
import { Animated, Easing, type StyleProp, type ViewStyle } from "react-native";

import { WELCOME_MOTION, stageDelay, type LandingStage } from "./motion.ts";

/**
 * One staged section of the landing. When `enabled` (only right after the welcome, without reduced motion)
 * it fades and rises into its final place; its layout box is final from the first frame. Otherwise it
 * renders as is.
 */
export function Reveal({ stage, enabled, children, style }: { stage: LandingStage; enabled: boolean; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const progress = useRef(new Animated.Value(enabled ? 0 : 1)).current;
  useEffect(() => {
    if (!enabled) return;
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: WELCOME_MOTION.stageMs,
      delay: stageDelay(stage),
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    animation.start();
    return () => {
      animation.stop();
      progress.setValue(1);
    };
  }, [enabled, progress, stage]);
  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [WELCOME_MOTION.stageOffset, 0] });
  return <Animated.View style={[style, { opacity: progress, transform: [{ translateY }] }]}>{children}</Animated.View>;
}
