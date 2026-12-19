import { DynamicColorIOS, Platform, PlatformColor, StyleSheet, type ColorValue } from 'react-native'
import { useTheme } from '../../../design/theme.ts'
import { webTokens } from '../../../design/tokens.generated.ts'
import type { AttendanceStatus } from '../contract.ts'

export interface Colors {
  label: ColorValue
  secondary: ColorValue
  background: ColorValue
  /** `systemGroupedBackground` behind inset-grouped lists. */
  grouped: ColorValue
  /** `.fill.tertiary` card fill. */
  fill: ColorValue
  /** `secondarySystemGroupedBackground` tile/camera box. */
  tile: ColorValue
  /** `.thinMaterial` banners (opaque approximation; glass belongs to the foundation). */
  material: ColorValue
  separator: ColorValue
  accent: ColorValue
  /** Accent for text and glyphs on plain backgrounds; the dark AccentColor is too dim for that. */
  accentText: ColorValue
  onAccent: ColorValue
  red: ColorValue
  orange: ColorValue
  green: ColorValue
  cyan: ColorValue
  blue: ColorValue
}

// AccentColor from the iOS asset catalog: light #008236, dark #026630.
const ios: Colors = {
  label: PlatformColor('label'),
  secondary: PlatformColor('secondaryLabel'),
  background: PlatformColor('systemBackground'),
  grouped: PlatformColor('systemGroupedBackground'),
  fill: PlatformColor('tertiarySystemFill'),
  tile: PlatformColor('secondarySystemGroupedBackground'),
  material: PlatformColor('secondarySystemBackground'),
  separator: PlatformColor('separator'),
  accent: PlatformColor('AccentColor'),
  // DynamicColorIOS throws off iOS; this object is built on every platform.
  accentText: Platform.OS === 'ios' ? DynamicColorIOS({ light: '#008236', dark: '#30D158' }) : '#008236',
  onAccent: '#FFFFFF',
  red: PlatformColor('systemRed'),
  orange: PlatformColor('systemOrange'),
  green: PlatformColor('systemGreen'),
  cyan: PlatformColor('systemCyan'),
  blue: PlatformColor('systemBlue'),
}

/** Semantic colors: iOS system colors (dark mode and contrast handled natively); shared design tokens on Android. */
export function useColors(): Colors {
  const theme = useTheme()
  if (Platform.OS === 'ios') return ios
  const primary = theme.dark ? webTokens.dark.primary : webTokens.light.primary
  return {
    label: theme.text,
    secondary: theme.muted,
    background: theme.canvas,
    grouped: theme.dark ? theme.canvas : theme.fill,
    fill: theme.fill,
    tile: theme.card,
    material: theme.card,
    separator: theme.border,
    accent: primary,
    accentText: theme.accentText,
    onAccent: theme.onAccent,
    red: theme.danger,
    orange: theme.dark ? '#FDB863' : '#9A5B00',
    green: theme.accentText,
    cyan: theme.accentText,
    blue: theme.dark ? '#8AB4F8' : '#1A73E8',
  }
}

export function statusTint(status: AttendanceStatus, colors: Colors): ColorValue {
  switch (status) {
    case 'late':
      return colors.orange
    case 'absent':
      return colors.red
    case 'excused':
      return colors.blue
    case 'present':
      return colors.accentText
    default:
      return colors.secondary
  }
}

/** iOS default text styles at the Large content size; RN scales them with the system text size. */
export const type = StyleSheet.create({
  title: { fontSize: 28, lineHeight: 34, fontWeight: '700' },
  title2: { fontSize: 22, lineHeight: 28, fontWeight: '700' },
  title3: { fontSize: 20, lineHeight: 25, fontWeight: '700' },
  headline: { fontSize: 17, lineHeight: 22, fontWeight: '600' },
  body: { fontSize: 17, lineHeight: 22 },
  subheadline: { fontSize: 15, lineHeight: 20 },
  footnote: { fontSize: 13, lineHeight: 18 },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '600' },
})
