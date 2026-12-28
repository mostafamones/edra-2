import { library } from './library.generated.ts'
import { normalizeHex, palette, readPrimary, recolor } from './palette.generated.ts'

/** Optional on older Workers. Only bundled, approved SVGs can be rendered. */
export type ArtworkFields = { artwork?: string | null; artwork_color?: string | null }

export function resolveArtwork({ artwork, artwork_color }: ArtworkFields) {
  if (!artwork || !Object.hasOwn(library, artwork)) return null
  const source = library[artwork]
  const primary = normalizeHex(artwork_color) ?? readPrimary(source)
  if (!primary) return null
  const colors = palette(primary)
  return { xml: recolor(source, primary), start: colors['bg-from'], end: colors['bg-to'], accent: colors.accent }
}
