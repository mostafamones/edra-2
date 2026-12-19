import { Pressable, StyleSheet, TextInput, View } from "react-native";

import { Icon, LAYOUT, RADII, SPACING, useTheme } from "../../design/index.ts";

/**
 * Compact contextual search bar for Lessons and Work tabs. Filters the current tab in place without
 * leaving its academy/filter context.
 */
export function ContextualSearchField({
  value,
  onChangeText,
  placeholder,
  accessibilityLabel,
}: {
  value: string;
  onChangeText: (text: string) => void;
  placeholder: string;
  accessibilityLabel: string;
}) {
  const { colors } = useTheme();
  return (
    <View style={[styles.field, { backgroundColor: colors.inputBackground, borderColor: colors.border }]}>
      <Icon name="search-01" size={18} color={colors.mutedForeground} opticallyCenter />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.placeholder}
        returnKeyType="search"
        autoCapitalize="none"
        autoCorrect={false}
        accessibilityLabel={accessibilityLabel}
        style={[styles.input, { color: colors.foreground }]}
      />
      {value.length > 0 ? (
        <Pressable
          onPress={() => onChangeText("")}
          accessibilityRole="button"
          accessibilityLabel="Clear search"
          hitSlop={8}
          style={({ pressed }) => [styles.clear, { backgroundColor: colors.mutedForeground, opacity: pressed ? 0.7 : 1 }]}
        >
          <Icon name="cancel-01" size={12} color={colors.background} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: LAYOUT.minTapTarget,
    borderRadius: RADII.pill,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: SPACING.md,
    gap: SPACING.xs,
  },
  input: {
    flex: 1,
    fontSize: 15,
    paddingVertical: 8,
  },
  clear: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
});
