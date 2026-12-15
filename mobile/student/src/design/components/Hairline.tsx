import { View, type StyleProp, type ViewStyle } from "react-native";

import { useTheme } from "../theme.tsx";
import { LAYOUT } from "../tokens/spacing.ts";

export type HairlineProps = {
  insetStart?: number;
  style?: StyleProp<ViewStyle>;
};

/** Full-width (or optionally start-inset) hairline divider between rows. */
export function Hairline({ insetStart = 0, style }: HairlineProps) {
  const { colors } = useTheme();
  return (
    <View
      accessible={false}
      style={[
        {
          height: LAYOUT.hairlineWidth,
          backgroundColor: colors.hairline,
          marginStart: insetStart,
          alignSelf: "stretch",
        },
        style,
      ]}
    />
  );
}
