import { StyleSheet } from "react-native";

export const SPACING = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  xl: 24,
  xxl: 32,
  xxxl: 40,
} as const;

export const LAYOUT = {
  screenInset: 16,
  sectionGap: 24,
  rowMinHeight: 56,
  minTapTarget: 44,
  hairlineWidth: StyleSheet.hairlineWidth,
} as const;

export const RADII = {
  xs: 6,
  sm: 10,
  md: 14,
  lg: 18,
  xl: 22,
  pill: 9999,
} as const;
