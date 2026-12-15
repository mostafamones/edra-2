import type { TextStyle } from "react-native";

/**
 * Bundled font family names registered via `expo-font` (Poppins headings, Figtree body).
 * Native chrome omits `fontFamily` so iOS uses SF Pro and Android uses Roboto.
 * Arabic text automatically falls back to the OS Arabic font (SF Arabic / Noto Sans Arabic).
 */
export const FONT_FAMILIES = {
  headingMedium: "Poppins_500Medium",
  headingSemiBold: "Poppins_600SemiBold",
  headingBold: "Poppins_700Bold",
  bodyRegular: "Figtree_400Regular",
  bodyMedium: "Figtree_500Medium",
  bodySemiBold: "Figtree_600SemiBold",
  bodyBold: "Figtree_700Bold",
} as const;

export type TypographyRole =
  | "display"
  | "title"
  | "section"
  | "cardTitle"
  | "body"
  | "bodyMedium"
  | "bodyStrong"
  | "label"
  | "caption"
  | "overline"
  | "chromeTitle"
  | "chromeAction"
  | "chromeTab";

/**
 * Accessible, Dynamic Type / Android font-scaling friendly text styles.
 * Avoid fixed heights so enlarged text wraps cleanly without clipping.
 */
export const TYPOGRAPHY: Record<TypographyRole, TextStyle> = {
  display: {
    fontFamily: FONT_FAMILIES.headingBold,
    fontSize: 28,
    lineHeight: 36,
    letterSpacing: -0.4,
  },
  title: {
    fontFamily: FONT_FAMILIES.headingBold,
    fontSize: 22,
    lineHeight: 30,
    letterSpacing: -0.3,
  },
  section: {
    fontFamily: FONT_FAMILIES.headingSemiBold,
    fontSize: 18,
    lineHeight: 25,
    letterSpacing: -0.2,
  },
  cardTitle: {
    fontFamily: FONT_FAMILIES.headingSemiBold,
    fontSize: 16,
    lineHeight: 22,
    letterSpacing: -0.1,
  },
  body: {
    fontFamily: FONT_FAMILIES.bodyRegular,
    fontSize: 15,
    lineHeight: 22,
  },
  bodyMedium: {
    fontFamily: FONT_FAMILIES.bodyMedium,
    fontSize: 15,
    lineHeight: 22,
  },
  bodyStrong: {
    fontFamily: FONT_FAMILIES.bodySemiBold,
    fontSize: 15,
    lineHeight: 22,
  },
  label: {
    fontFamily: FONT_FAMILIES.bodySemiBold,
    fontSize: 14,
    lineHeight: 20,
  },
  caption: {
    fontFamily: FONT_FAMILIES.bodyRegular,
    fontSize: 13,
    lineHeight: 18,
  },
  overline: {
    fontFamily: FONT_FAMILIES.bodyMedium,
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 0.2,
  },
  // Native system typography for platform navigation and controls
  chromeTitle: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: "600",
  },
  chromeAction: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: "600",
  },
  chromeTab: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: "600",
  },
};

export const HEADING_ROLES = new Set<TypographyRole>(["display", "title", "section", "cardTitle"]);
