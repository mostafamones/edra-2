export type ColorScheme = "light" | "dark";
export type ThemePreference = ColorScheme | "system";

export type StatusColorSet = Readonly<{
  background: string;
  foreground: string;
  border: string;
  indicator: string;
}>;

export type SemanticColors = Readonly<{
  scheme: ColorScheme;
  background: string;
  surface: string;
  surfaceMuted: string;
  surfaceElevated: string;
  foreground: string;
  mutedForeground: string;
  primary: string;
  primaryForeground: string;
  primaryPressed: string;
  primaryTint: string;
  primaryTintForeground: string;
  secondary: string;
  secondaryForeground: string;
  secondaryPressed: string;
  destructive: string;
  destructiveForeground: string;
  destructivePressed: string;
  border: string;
  hairline: string;
  inputBackground: string;
  inputBorder: string;
  inputFocusBorder: string;
  placeholder: string;
  ring: string;
  scrim: string;
  sheetHandle: string;
  bannerCtaBackground: string;
  bannerCtaForeground: string;
  status: Readonly<{
    neutral: StatusColorSet;
    success: StatusColorSet;
    warning: StatusColorSet;
    info: StatusColorSet;
    danger: StatusColorSet;
  }>;
}>;

/**
 * Provisional Edra Student palette derived from web semantic OKLCH tokens
 * (`web/src/styles/globals.css`), adapted to a crisp light canvas and true-black dark canvas.
 */
export const LIGHT_COLORS: SemanticColors = {
  scheme: "light",
  background: "#FFFFFF",
  surface: "#FFFFFF",
  surfaceMuted: "#F5F5F5",
  surfaceElevated: "#F4F4F5",
  foreground: "#0A0A0A",
  mutedForeground: "#595959",
  primary: "#008236",
  primaryForeground: "#F0FDF4",
  primaryPressed: "#006B2C",
  primaryTint: "#E6F6EC",
  primaryTintForeground: "#00662B",
  secondary: "#F4F4F5",
  secondaryForeground: "#18181B",
  secondaryPressed: "#E4E4E7",
  destructive: "#D4181F",
  destructiveForeground: "#FFFFFF",
  destructivePressed: "#B41319",
  border: "#E5E5E5",
  hairline: "rgba(10, 10, 10, 0.10)",
  inputBackground: "#F5F5F5",
  inputBorder: "#D4D4D4",
  inputFocusBorder: "#008236",
  placeholder: "#737373",
  ring: "#008236",
  scrim: "rgba(0, 0, 0, 0.45)",
  sheetHandle: "#D4D4D8",
  bannerCtaBackground: "#DCFCE7",
  bannerCtaForeground: "#052E16",
  status: {
    neutral: {
      background: "#F4F4F5",
      foreground: "#3F3F46",
      border: "#E4E4E7",
      indicator: "#71717A",
    },
    success: {
      background: "#E8F8EE",
      foreground: "#00662B",
      border: "#B8E6C8",
      indicator: "#008236",
    },
    warning: {
      background: "#FEF3C7",
      foreground: "#92400E",
      border: "#FCD34D",
      indicator: "#D97706",
    },
    info: {
      background: "#E0F2FE",
      foreground: "#075985",
      border: "#BAE6FD",
      indicator: "#0284C7",
    },
    danger: {
      background: "#FEE2E2",
      foreground: "#991B1B",
      border: "#FCA5A5",
      indicator: "#D4181F",
    },
  },
};

export const DARK_COLORS: SemanticColors = {
  scheme: "dark",
  background: "#000000",
  surface: "#171717",
  surfaceMuted: "#1E1E20",
  surfaceElevated: "#262626",
  foreground: "#FAFAFA",
  mutedForeground: "#A1A1A1",
  primary: "#73D99B",
  primaryForeground: "#052E16",
  primaryPressed: "#58C883",
  primaryTint: "#0D2B1B",
  primaryTintForeground: "#73D99B",
  secondary: "#27272A",
  secondaryForeground: "#FAFAFA",
  secondaryPressed: "#3F3F46",
  destructive: "#FF6467",
  destructiveForeground: "#2B0608",
  destructivePressed: "#F24C50",
  border: "rgba(255, 255, 255, 0.14)",
  hairline: "rgba(255, 255, 255, 0.12)",
  inputBackground: "#171717",
  inputBorder: "rgba(255, 255, 255, 0.16)",
  inputFocusBorder: "#73D99B",
  placeholder: "#8E8E93",
  ring: "#73D99B",
  scrim: "rgba(0, 0, 0, 0.70)",
  sheetHandle: "#52525B",
  bannerCtaBackground: "#D5F5E3",
  bannerCtaForeground: "#052E16",
  status: {
    neutral: {
      background: "#262626",
      foreground: "#E4E4E7",
      border: "rgba(255, 255, 255, 0.14)",
      indicator: "#A1A1AA",
    },
    success: {
      background: "#0B2918",
      foreground: "#86EFAC",
      border: "#166534",
      indicator: "#4ADE80",
    },
    warning: {
      background: "#2B1E06",
      foreground: "#FDE68A",
      border: "#854D0E",
      indicator: "#FBBF24",
    },
    info: {
      background: "#0B2239",
      foreground: "#7DD3FC",
      border: "#075985",
      indicator: "#38BDF8",
    },
    danger: {
      background: "#311014",
      foreground: "#FCA5A5",
      border: "#991B1B",
      indicator: "#FF6467",
    },
  },
};

export function resolveColorScheme(
  preference: ThemePreference,
  systemScheme: string | null | undefined,
): ColorScheme {
  if (preference === "light" || preference === "dark") {
    return preference;
  }
  return systemScheme === "dark" ? "dark" : "light";
}

export function colorsForScheme(scheme: ColorScheme): SemanticColors {
  return scheme === "dark" ? DARK_COLORS : LIGHT_COLORS;
}
