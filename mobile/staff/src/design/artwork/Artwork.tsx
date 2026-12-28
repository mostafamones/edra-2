import { memo, useMemo, type ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import Svg, { Defs, LinearGradient, Rect, Stop, SvgAst, parse } from 'react-native-svg'
import { resolveArtwork, type ArtworkFields } from './resolve.ts'

/** `flush` drops the banner's own corners when it sits at the top of a card that already clips them. */
type Props = ArtworkFields & { banner?: boolean; flush?: boolean; size?: number; radius?: number; children?: ReactNode; fallback?: ReactNode }

// A section and its lessons commonly show the same art. Limit retained custom palettes.
function prepareArtwork(fields: ArtworkFields) {
  const look = resolveArtwork(fields)
  if (!look) return null
  try {
    return { start: look.start, end: look.end, ast: parse(look.xml) }
  } catch {
    return null
  }
}

const cache = new Map<string, ReturnType<typeof prepareArtwork>>()
function cachedArtwork(fields: ArtworkFields) {
  if (!fields.artwork) return null
  const key = `${fields.artwork}|${fields.artwork_color ?? ''}`
  if (!cache.has(key)) {
    if (cache.size >= 64) cache.delete(cache.keys().next().value!)
    cache.set(key, prepareArtwork(fields))
  }
  return cache.get(key)
}

/** Section and overview banners keep the illustration at the trailing edge, clear of the title. */
export const Artwork = memo(function Artwork({ artwork, artwork_color, banner, flush, size = 48, radius, children, fallback }: Props) {
  const look = useMemo(() => cachedArtwork({ artwork, artwork_color }), [artwork, artwork_color])
  if (!look) return <>{fallback}</>
  const artSize = banner ? 106 : size
  const tileStyle = banner ? styles.banner : { width: size, height: size, borderRadius: radius ?? (size === 48 ? 14 : Math.round(size / 4)) }
  return (
    <View style={[styles.frame, tileStyle, flush && styles.flush]}>
      <View style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Svg width="100%" height="100%">
          <Defs><LinearGradient id="base" x1="0%" y1="0%" x2="100%" y2="50%">
            <Stop offset="0" stopColor={look.start} /><Stop offset="1" stopColor={look.end} />
          </LinearGradient></Defs>
          <Rect width="100%" height="100%" fill="url(#base)" />
        </Svg>
        <View style={banner ? styles.trailing : StyleSheet.absoluteFill}>
          <SvgAst ast={look.ast} override={{ width: artSize, height: artSize }} />
        </View>
      </View>
      {children}
    </View>
  )
})

const styles = StyleSheet.create({
  frame: { overflow: 'hidden', borderRadius: 14 },
  flush: { borderRadius: 0 },
  banner: { minHeight: 90, justifyContent: 'center', paddingVertical: 14, paddingStart: 16, paddingEnd: 114, gap: 5 },
  trailing: { position: 'absolute', end: 4, top: '50%', marginTop: -53 },
})
