import type { Theme } from "@react-navigation/native";

import type { SemanticColors } from "../design/tokens/colors.ts";

type Fonts = Theme["fonts"];

/** React Navigation theme from the semantic design tokens, so native bars match the true-black canvas. */
export function navigationTheme(colors: SemanticColors, fonts: Fonts): Theme {
  return {
    dark: colors.scheme === "dark",
    colors: {
      primary: colors.primary,
      background: colors.background,
      card: colors.background,
      text: colors.foreground,
      border: colors.hairline,
      notification: colors.destructive,
    },
    fonts,
  };
}
