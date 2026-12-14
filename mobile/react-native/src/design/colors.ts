import { useTheme } from './theme.ts'

/**
 * The design theme under the color names screens written against the older system palette use (`useColors` in
 * sessions/screens/theme.ts), so a screen moves to the web-derived tokens by changing one import.
 */
export function useThemeColors() {
  const theme = useTheme()
  return {
    label: theme.text,
    secondary: theme.muted,
    background: theme.canvas,
    grouped: theme.canvas,
    tile: theme.card,
    fill: theme.fill,
    material: theme.card,
    separator: theme.border,
    accent: theme.accent,
    accentText: theme.accentText,
    onAccent: theme.onAccent,
    red: theme.danger,
    orange: theme.dark ? '#FDB863' : '#9A5B00',
    green: theme.accentText,
    cyan: theme.accentText,
    blue: theme.dark ? '#8AB4F8' : '#1A73E8',
  }
}
