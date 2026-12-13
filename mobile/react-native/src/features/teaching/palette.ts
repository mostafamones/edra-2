import { useColorScheme } from 'react-native'

/** Teaching's Edra green tints from the approved reference; everything else uses the platform's semantic colours. */
const light = { accent: '#008236', brand: '#008236', liveFill: '#DEF5E7' }
const dark: typeof light = { accent: '#30D158', brand: '#026630', liveFill: '#0B2819' }

export function useTeachingPalette() {
  return useColorScheme() === 'dark' ? dark : light
}
