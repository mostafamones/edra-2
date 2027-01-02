import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { AccessibilityInfo, useColorScheme } from "react-native";

import {
  colorsForScheme,
  resolveColorScheme,
  type ColorScheme,
  type SemanticColors,
  type ThemePreference,
} from "./tokens/colors.ts";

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
  // Fonts are natively embedded via the `expo-font` config plugin in app.config.ts.
  const fontsLoaded = true;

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
