import { useTheme } from '../../design/theme.ts'

/** Teaching's Edra green from the design theme (web tokens): text accent, brand fill, live fill. */
export function useTeachingPalette() {
  const theme = useTheme()
  return { accent: theme.accentText, brand: theme.accent, liveFill: theme.soft }
}
