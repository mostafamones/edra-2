import { useRef, useState } from "react";
import { StyleSheet, View, type GestureResponderEvent, type LayoutChangeEvent } from "react-native";

import { useTheme } from "../../design/index.ts";
import { PLAYER_MESSAGES, spokenTime } from "./messages.ts";
import { SEEK_BAR_HIT_HEIGHT, SEEK_BAR_TRACK_CENTER_Y } from "./playerLayout.ts";

type Props = {
  position: number;
  duration: number | null;
  disabled?: boolean;
  onSeek: (seconds: number) => void;
  onScrubChange?: (scrubbing: boolean) => void;
};

const JUMP_SECONDS = 10;

/**
 * Tap or drag to seek; the thumb follows the finger and the seek is sent on release. Screen readers get an
 * adjustable control that moves ten seconds per swipe and reads the position and duration.
 */
export function SeekBar({ position, duration, disabled = false, onSeek, onScrubChange }: Props) {
  const { colors } = useTheme();
  const width = useRef(0);
  const [scrub, setScrub] = useState<number | null>(null);
  const known = duration !== null && duration > 0;
  const shown = scrub ?? position;
  const fraction = known ? Math.min(1, Math.max(0, shown / duration)) : 0;

  const at = (event: GestureResponderEvent) => {
    if (!known || width.current <= 0) return 0;
    return Math.min(1, Math.max(0, event.nativeEvent.locationX / width.current)) * duration;
  };

  return (
    <View
      style={styles.hit}
      onLayout={(event: LayoutChangeEvent) => {
        width.current = event.nativeEvent.layout.width;
      }}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={PLAYER_MESSAGES.seek}
      accessibilityState={{ disabled: disabled || !known }}
      accessibilityValue={{ text: known ? `${spokenTime(position)} of ${spokenTime(duration)}` : spokenTime(position) }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={(event) => {
        if (disabled || !known) return;
        if (event.nativeEvent.actionName === "increment") onSeek(Math.min(duration, position + JUMP_SECONDS));
        if (event.nativeEvent.actionName === "decrement") onSeek(Math.max(0, position - JUMP_SECONDS));
      }}
      onStartShouldSetResponder={() => !disabled && known}
      onMoveShouldSetResponder={() => !disabled && known}
      onResponderTerminationRequest={() => false}
      onResponderGrant={(event) => {
        onScrubChange?.(true);
        setScrub(at(event));
      }}
      onResponderMove={(event) => setScrub(at(event))}
      onResponderRelease={(event) => {
        const target = at(event);
        setScrub(null);
        onScrubChange?.(false);
        onSeek(target);
      }}
      onResponderTerminate={() => {
        setScrub(null);
        onScrubChange?.(false);
      }}
    >
      <View style={[styles.track, { backgroundColor: "rgba(255,255,255,0.28)" }]}>
        <View style={[styles.fill, { width: `${fraction * 100}%`, backgroundColor: colors.primary }]} />
      </View>
      <View
        pointerEvents="none"
        style={[styles.thumb, { left: `${fraction * 100}%`, backgroundColor: colors.primary, transform: [{ translateX: -7 }, { scale: scrub !== null ? 1.25 : 1 }] }]}
      />
    </View>
  );
}

const SEEK_BAR_TOP_INSET = Math.max(0, SEEK_BAR_TRACK_CENTER_Y * 2 - SEEK_BAR_HIT_HEIGHT);

const styles = StyleSheet.create({
  hit: { height: SEEK_BAR_HIT_HEIGHT, paddingTop: SEEK_BAR_TOP_INSET, justifyContent: "center" },
  track: { height: 4, borderRadius: 2, overflow: "hidden" },
  fill: { height: 4 },
  thumb: { position: "absolute", width: 14, height: 14, borderRadius: 7, top: SEEK_BAR_TRACK_CENTER_Y - 7 },
});
