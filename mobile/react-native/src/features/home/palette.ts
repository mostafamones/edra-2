import { useColorScheme } from 'react-native'

/**
 * Home's accent colours from the owner-approved Home concept (light/dark). Page, tile, label, separator and
 * secondary text stay the platform's semantic colours (`useColors`); these are the extra tints Home adds.
 */
const light = {
  green: '#007941',
  softGreen: '#DEF5E7',
  blue: '#415BB3',
  softBlue: '#E7EDFF',
  /** Students to watch figures. */
  decline: '#C75629',
  /** Initials fallback behind a missing staff picture (shadcn `muted`). */
  avatar: '#F5F5F5',
  avatarText: '#0A0A0A',
  /** Overview cards: the web Staff Home stat card (shadcn `card`, `muted-foreground`, emerald/rose deltas). */
  card: '#FFFFFF',
  cardText: '#0A0A0A',
  cardMuted: '#737373',
  /** `cardMuted` as RGB, for the sparkline gradient. */
  cardMutedRgb: '115, 115, 115',
  up: '#007A55',
  down: '#C70036',
}
const dark: typeof light = {
  green: '#68E09C',
  softGreen: '#153827',
  blue: '#ADBDFF',
  softBlue: '#272F4B',
  decline: '#FF997A',
  avatar: '#262626',
  avatarText: '#FAFAFA',
  card: '#171717',
  cardText: '#FAFAFA',
  cardMuted: '#A1A1A1',
  cardMutedRgb: '161, 161, 161',
  up: '#00D492',
  down: '#FF637E',
}

export type HomePalette = typeof light

export function useHomePalette(): HomePalette {
  return useColorScheme() === 'dark' ? dark : light
}
