import { Pressable, StyleSheet, View } from "react-native";

import type { LevelId, SetupLevel, Stage } from "../../api/studentSetup.ts";
import { Icon, LAYOUT, RADII, SPACING, Text, useTheme } from "../../design/index.ts";

export const STAGE_LABELS: Record<Stage, string> = { preparatory: "Preparatory", secondary: "Secondary" };

/** Stage switch: a native-feeling segmented control announced as tabs with a selected state. */
export function StageControl({
  stages,
  value,
  onChange,
  disabled = false,
}: {
  stages: readonly Stage[];
  value: Stage | null;
  onChange: (stage: Stage) => void;
  disabled?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View accessibilityRole="tablist" style={[styles.track, { backgroundColor: colors.surfaceMuted, borderColor: colors.border }]}>
      {stages.map((stage) => {
        const selected = stage === value;
        return (
          <Pressable
            key={stage}
            onPress={() => onChange(stage)}
            disabled={disabled}
            accessibilityRole="tab"
            accessibilityState={{ selected, disabled }}
            style={({ pressed }) => [
              styles.segment,
              selected ? { backgroundColor: colors.background, borderColor: colors.border } : null,
              { opacity: disabled ? 0.55 : pressed && !selected ? 0.7 : 1 },
            ]}
          >
            <Text variant={selected ? "bodyStrong" : "bodyMedium"} tone={selected ? "default" : "muted"} numberOfLines={1}>
              {STAGE_LABELS[stage]}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** The levels of one stage as a single-choice list (radio group). */
export function LevelChoices({
  stage,
  levels,
  value,
  onChange,
  error,
  disabled = false,
}: {
  stage: Stage;
  levels: readonly SetupLevel[];
  value: LevelId | null;
  onChange: (level: LevelId) => void;
  error?: string | null;
  disabled?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.choices}>
      <View accessibilityRole="radiogroup" accessibilityLabel={STAGE_LABELS[stage]} style={styles.choices}>
        {levels.map((level) => {
          const checked = level.id === value;
          return (
            <Pressable
              key={level.id}
              onPress={() => onChange(level.id)}
              disabled={disabled}
              accessibilityRole="radio"
              accessibilityLabel={level.label}
              accessibilityState={{ checked, disabled }}
              style={({ pressed }) => [
                styles.choice,
                {
                  backgroundColor: checked ? colors.primaryTint : colors.surfaceMuted,
                  borderColor: checked ? colors.primary : error ? colors.destructive : colors.border,
                  opacity: disabled ? 0.55 : pressed ? 0.75 : 1,
                },
              ]}
            >
              <Text variant="bodyStrong" style={styles.choiceLabel}>
                {level.label}
              </Text>
              <View
                style={[
                  styles.radio,
                  checked
                    ? { backgroundColor: colors.primary, borderColor: colors.primary }
                    : { borderColor: colors.mutedForeground },
                ]}
              >
                {checked ? <Icon name="tick-02" size={14} color={colors.primaryForeground} /> : null}
              </View>
            </Pressable>
          );
        })}
      </View>
      {error ? (
        <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.errorRow}>
          <Icon name="alert-circle" size={16} color={colors.destructive} />
          <Text variant="caption" tone="destructive" style={styles.errorText}>
            {error}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: "row", padding: SPACING.xxs, borderRadius: RADII.md, borderWidth: LAYOUT.hairlineWidth, gap: SPACING.xxs },
  segment: {
    flex: 1,
    minHeight: LAYOUT.minTapTarget - SPACING.xxs,
    paddingHorizontal: SPACING.xs,
    borderRadius: RADII.sm,
    borderWidth: LAYOUT.hairlineWidth,
    borderColor: "transparent",
    alignItems: "center",
    justifyContent: "center",
  },
  choices: { gap: SPACING.sm },
  choice: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    minHeight: LAYOUT.rowMinHeight,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.md,
    borderWidth: 1,
  },
  choiceLabel: { flex: 1 },
  radio: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  errorRow: { flexDirection: "row", alignItems: "center", gap: 6, marginStart: 2 },
  errorText: { flex: 1 },
});
