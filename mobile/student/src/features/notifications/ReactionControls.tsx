import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import type { ReactionCount, StudentReaction } from "../../api/notifications.ts";
import { Icon, InlineFeedback, LAYOUT, RADII, SPACING, Text, useTheme } from "../../design/index.ts";
import { REACTION_META, isStudentReaction, reactionLabel } from "./present.ts";

export type ReactionControlsProps = {
  reactions: readonly ReactionCount[];
  myReaction: string | null;
  busy?: boolean;
  error?: string | null;
  onSelect: (emoji: StudentReaction) => void;
  onRetry?: () => void;
  /** Preview-only helper to open the picker initially (e.g., dev gallery). */
  initialPickerOpen?: boolean;
};

/**
 * Announcement reaction controls implementing all six approved states:
 * 1. No reactions: "+ React" without counts.
 * 2. Existing reactions: compact emoji chips with positive counts + "+" button.
 * 3. Picker: compact row above controls with 👍 ❤️ 👏 🔥 🙏 🎉 in exact order; dismiss without changing.
 * 4. Selected: tinted fill, outline, and checkmark; announces emoji name, count, and selected state.
 * 5. Change / 6. Remove: tapping a chip or picker item selects/replaces/clears directly.
 *
 * Never exposes other reactors' names, identifiers, avatars, or a reactor list (no long press).
 */
export function ReactionControls({
  reactions,
  myReaction,
  busy = false,
  error = null,
  onSelect,
  onRetry,
  initialPickerOpen = false,
}: ReactionControlsProps) {
  const { colors } = useTheme();
  const [pickerOpen, setPickerOpen] = useState(initialPickerOpen);

  const visibleReactions = reactions.filter((entry) => entry.count > 0);
  const hasReactions = visibleReactions.length > 0;

  const choose = (emoji: StudentReaction) => {
    setPickerOpen(false);
    onSelect(emoji);
  };

  return (
    <View style={styles.root}>
      {pickerOpen ? (
        <View style={styles.pickerWrap}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Dismiss reaction picker"
            onPress={() => setPickerOpen(false)}
            style={styles.dismissBackdrop}
          />
          <View
            accessibilityRole="toolbar"
            accessibilityLabel="Choose a reaction"
            style={[
              styles.picker,
              {
                backgroundColor: colors.surfaceElevated,
                borderColor: colors.border,
              },
            ]}
          >
            {REACTION_META.map(({ emoji, label }) => {
              const selected = myReaction === emoji;
              return (
                <Pressable
                  key={emoji}
                  disabled={busy}
                  onPress={() => choose(emoji)}
                  accessibilityRole="button"
                  accessibilityLabel={selected ? `${label}, selected, tap to remove` : `React with ${label}`}
                  accessibilityState={{ selected, disabled: busy }}
                  hitSlop={4}
                  style={({ pressed }) => [
                    styles.pickerOption,
                    selected ? { backgroundColor: colors.primaryTint } : null,
                    pressed && !busy ? { opacity: 0.7 } : null,
                  ]}
                >
                  <Text style={styles.pickerEmoji} maxFontSizeMultiplier={1.3}>
                    {emoji}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

      <View style={styles.row}>
        {hasReactions ? (
          <>
            {visibleReactions.map((entry) => {
              const selected = myReaction === entry.emoji;
              const supported = isStudentReaction(entry.emoji);
              const name = reactionLabel(entry.emoji);
              const a11yLabel = `${name}, ${entry.count} ${entry.count === 1 ? "reaction" : "reactions"}${selected ? ", selected" : ""}`;
              return (
                <Pressable
                  key={entry.emoji}
                  disabled={busy || !supported}
                  onPress={() => {
                    if (supported) choose(entry.emoji);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={a11yLabel}
                  accessibilityState={{ selected, disabled: busy || !supported }}
                  hitSlop={4}
                  style={({ pressed }) => [
                    styles.chip,
                    {
                      backgroundColor: selected ? colors.primaryTint : colors.surfaceMuted,
                      borderColor: selected ? colors.primary : "transparent",
                    },
                    pressed && !busy && supported ? { opacity: 0.75 } : null,
                  ]}
                >
                  <Text style={styles.chipEmoji} maxFontSizeMultiplier={1.3}>
                    {entry.emoji}
                  </Text>
                  <Text
                    variant="label"
                    style={{ color: selected ? colors.primaryTintForeground : colors.foreground }}
                    maxFontSizeMultiplier={1.4}
                  >
                    {entry.count}
                  </Text>
                  {selected ? (
                    <Icon name="tick-02" size={14} color={colors.primaryTintForeground} />
                  ) : null}
                </Pressable>
              );
            })}
            <Pressable
              disabled={busy}
              onPress={() => setPickerOpen((open) => !open)}
              accessibilityRole="button"
              accessibilityLabel={pickerOpen ? "Close reaction picker" : "Add reaction"}
              accessibilityState={{ expanded: pickerOpen, disabled: busy }}
              hitSlop={4}
              style={({ pressed }) => [
                styles.addCircle,
                { backgroundColor: colors.surfaceMuted },
                pressed && !busy ? { opacity: 0.75 } : null,
              ]}
            >
              <Icon name="add-01" size={18} color={colors.foreground} />
            </Pressable>
          </>
        ) : (
          <Pressable
            disabled={busy}
            onPress={() => setPickerOpen((open) => !open)}
            accessibilityRole="button"
            accessibilityLabel={pickerOpen ? "Close reaction picker" : "React to announcement"}
            accessibilityState={{ expanded: pickerOpen, disabled: busy }}
            hitSlop={4}
            style={({ pressed }) => [
              styles.firstReact,
              { backgroundColor: colors.surfaceMuted },
              pressed && !busy ? { opacity: 0.75 } : null,
            ]}
          >
            <Icon name="add-01" size={16} color={colors.foreground} />
            <Text variant="label" maxFontSizeMultiplier={1.4}>
              React
            </Text>
          </Pressable>
        )}
      </View>

      {error ? (
        <InlineFeedback
          tone="danger"
          title={error}
          actionLabel={onRetry ? "Try again" : undefined}
          onAction={onRetry}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: SPACING.sm },
  pickerWrap: { position: "relative" },
  dismissBackdrop: {
    position: "absolute",
    top: -400,
    left: -100,
    right: -100,
    bottom: -400,
  },
  picker: {
    alignSelf: "flex-start",
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: SPACING.xxs,
    paddingHorizontal: SPACING.xs,
    paddingVertical: SPACING.xxs,
    borderRadius: RADII.pill,
    borderWidth: 1,
    zIndex: 2,
  },
  pickerOption: {
    minWidth: 40,
    minHeight: 40,
    borderRadius: RADII.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  pickerEmoji: {
    fontSize: 22,
    lineHeight: 26,
  },
  row: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: SPACING.xs,
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 38,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 6,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  chipEmoji: {
    fontSize: 16,
    lineHeight: 20,
  },
  addCircle: {
    width: 38,
    height: 38,
    borderRadius: RADII.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  firstReact: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.xs,
    minHeight: LAYOUT.minTapTarget - 4,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
    borderRadius: RADII.pill,
  },
});
