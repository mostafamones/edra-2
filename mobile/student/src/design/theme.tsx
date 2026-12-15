import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { AccessibilityInfo, useColorScheme } from "react-native";
import { useFonts } from "expo-font";

import {
  colorsForScheme,
  resolveColorScheme,
  type ColorScheme,
  type SemanticColors,
  type ThemePreference,
} from "./tokens/colors.ts";
import { FONT_FAMILIES } from "./tokens/typography.ts";

export type ThemeContextValue = Readonly<{
  scheme: ColorScheme;
  preference: ThemePreference;
  setPreference: (preference: ThemePreference) => void;
  colors: SemanticColors;
  reducedMotion: boolean;
  boldText: boolean;
  fontsLoaded: boolean;
}>;

const ThemeContext = createContext<ThemeContextValue | null>(null);

const BUNDLED_FONT_ASSETS = {
  [FONT_FAMILIES.headingMedium]: require("../../assets/fonts/Poppins_500Medium.ttf"),
  [FONT_FAMILIES.headingSemiBold]: require("../../assets/fonts/Poppins_600SemiBold.ttf"),
  [FONT_FAMILIES.headingBold]: require("../../assets/fonts/Poppins_700Bold.ttf"),
  [FONT_FAMILIES.bodyRegular]: require("../../assets/fonts/Figtree_400Regular.ttf"),
  [FONT_FAMILIES.bodyMedium]: require("../../assets/fonts/Figtree_500Medium.ttf"),
  [FONT_FAMILIES.bodySemiBold]: require("../../assets/fonts/Figtree_600SemiBold.ttf"),
  [FONT_FAMILIES.bodyBold]: require("../../assets/fonts/Figtree_700Bold.ttf"),
} as const;

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (active) setReduced(value);
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduced);
    return () => {
      active = false;
      sub.remove();
    };
  }, []);

  return reduced;
}

export function useBoldText(): boolean {
  const [bold, setBold] = useState(false);

  useEffect(() => {
    let active = true;
    AccessibilityInfo.isBoldTextEnabled()
      .then((value) => {
        if (active) setBold(value);
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener("boldTextChanged", setBold);
    return () => {
      active = false;
      sub.remove();
    };
  }, []);

  return bold;
}

export function ThemeProvider({
  initialPreference = "system",
  children,
}: {
  initialPreference?: ThemePreference;
  children: ReactNode;
}) {
  const systemScheme = useColorScheme();
  const [preference, setPreference] = useState<ThemePreference>(initialPreference);
  const reducedMotion = useReducedMotion();
  const boldText = useBoldText();
  const [fontsLoaded] = useFonts(BUNDLED_FONT_ASSETS);

  const scheme = resolveColorScheme(preference, systemScheme);
  const colors = colorsForScheme(scheme);

  const value = useMemo<ThemeContextValue>(
    () => ({
      scheme,
      preference,
      setPreference,
      colors,
      reducedMotion,
      boldText,
      fontsLoaded,
    }),
    [scheme, preference, colors, reducedMotion, boldText, fontsLoaded],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error("useTheme must be used within a ThemeProvider");
  }
  return ctx;
}
