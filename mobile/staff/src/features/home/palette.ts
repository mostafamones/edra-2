import { useColorScheme } from 'react-native'

/**
 * Home's accent colours from the owner-approved Home concept (light/dark). Page, tile, label, separator and
 * secondary text stay the platform's semantic colours (`useColors`); these are the extra tints Home adds.
 */
const light = {
  /** Restrained Edra green for icon accents and links. */
  green: '#008236',
  /** The academy staff room circle: Edra brand green (AccentColor). */
  brand: '#008236',
  /** Pending outgoing message bubble. */
  softGreen: '#DEF5E7',
  /** Students to watch figures. */
  decline: '#C75629',
  /** Initials fallback behind a missing staff picture (shadcn `muted`). */
  avatar: '#F5F5F5',
  avatarText: '#0A0A0A',
  /** Overview cards: web `muted-foreground` for the sparkline, emerald/rose deltas. */
  cardMuted: '#737373',
  up: '#007A55',
  down: '#C70036',
}
const dark: typeof light = {
  green: '#30D158',
  brand: '#026630',
  softGreen: '#153827',
  decline: '#FF997A',
  avatar: '#262626',
  avatarText: '#FAFAFA',
  cardMuted: '#A1A1A1',
  up: '#00D492',
  down: '#FF637E',
}

export type HomePalette = typeof light

export function useHomePalette(): HomePalette {
  return useColorScheme() === 'dark' ? dark : light
}
