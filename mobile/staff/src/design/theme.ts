import { useColorScheme } from 'react-native'
import { themes, type Theme } from './palette.ts'

export { themes, type Theme } from './palette.ts'

/** The current appearance's theme (follows the system, or the in-app Appearance choice). */
export function useTheme(): Theme {
  return useColorScheme() === 'dark' ? themes.dark : themes.light
}
