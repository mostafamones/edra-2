import { StyleSheet, Switch, View } from "react-native";

import { useTheme } from "../theme.tsx";
import { LAYOUT, SPACING } from "../tokens/spacing.ts";
import { Text } from "./Text.tsx";

type Props = {
  label: string;
  value: boolean;
  disabled?: boolean;
  onValueChange: (value: boolean) => void;
};

export function LabeledSwitch({ label, value, disabled, onValueChange }: Props) {
  const { colors } = useTheme();
  return (
    <View style={styles.row}>
      <Text variant="label" style={styles.label} importantForAccessibility="no" accessibilityElementsHidden>
        {label}
      </Text>
      <Switch
        style={styles.control}
        value={value}
        disabled={disabled}
        onValueChange={onValueChange}
        accessibilityLabel={label}
        trackColor={{ false: colors.surfaceMuted, true: colors.primary }}
        ios_backgroundColor={colors.surfaceMuted}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: SPACING.xs, minHeight: LAYOUT.minTapTarget },
  label: { flexShrink: 1 },
  // React Native gives the iOS switch alignSelf: flex-start, overriding its parent row.
  control: { alignSelf: "center" },
});
