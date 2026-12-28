import { createContext, useContext, useMemo } from 'react'
import { StyleSheet, View } from 'react-native'
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg'
import { resolveArtwork, type ArtworkFields } from '../../design/artwork/resolve.ts'
import { useTheme } from '../../design/theme.ts'
import { webTokens } from '../../design/tokens.generated.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'

/** The selected academy's banner artwork and color (`GET /api/v1/academies`), for the Staff room's academy mark. */
export const AcademyLookContext = createContext<ArtworkFields>({})

/**
 * The academy's mark (the Staff room): its icon on the banner's gradient in the banner's accent, as the web academy
 * switcher. Without a known banner (older servers, no artwork) it keeps the primary color with the on-accent icon.
 */
export function AcademyFace({ icon, size, iconSize = size * 0.46 }: { icon: string; size: number; iconSize?: number }) {
  const theme = useTheme()
  const { artwork, artwork_color } = useContext(AcademyLookContext)
  const look = useMemo(() => resolveArtwork({ artwork, artwork_color }), [artwork, artwork_color])
  const circle = { width: size, height: size, borderRadius: size / 2 }
  if (!look) {
    return (
      <View style={[styles.center, circle, { backgroundColor: webTokens[theme.dark ? 'dark' : 'light'].primary }]}>
        <FeatureIcon name={icon} size={iconSize} color={theme.onAccent} />
      </View>
    )
  }
  return (
    <View style={[styles.center, circle, styles.clip]}>
      <Svg width="100%" height="100%" style={StyleSheet.absoluteFill} pointerEvents="none">
        <Defs>
          <LinearGradient id="academy" x1="0%" y1="0%" x2="100%" y2="50%">
            <Stop offset="0" stopColor={look.start} />
            <Stop offset="1" stopColor={look.end} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#academy)" />
      </Svg>
      <FeatureIcon name={icon} size={iconSize} color={look.accent} />
    </View>
  )
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  clip: { overflow: 'hidden' },
})
