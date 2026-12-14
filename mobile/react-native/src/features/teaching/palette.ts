import { useTheme } from '../../design/theme.ts'
import { webTokens } from '../../design/tokens.generated.ts'

/** Teaching's Edra green from the design theme (web tokens): text accent, contrast-safe primary fill, live fill. */
export function useTeachingPalette() {
  const theme = useTheme()
  const brand = theme.dark ? webTokens.dark.primary : webTokens.light.primary
  return { accent: theme.accentText, brand, onBrand: theme.onAccent, liveFill: theme.soft }
}
