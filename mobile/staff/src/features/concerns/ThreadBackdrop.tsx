import { memo, useContext, useMemo } from 'react'
import { Image, StyleSheet, View } from 'react-native'
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg'
import { library } from '../../design/artwork/library.generated.ts'
import { normalizeHex, palette, readPrimary } from '../../design/artwork/palette.generated.ts'
import { useTheme } from '../../design/theme.ts'
import { AcademyLookContext } from '../access/AcademyFace.tsx'

const WAVE_TEXTURE = require('./thread-bg-dark.jpg')

/**
 * Subtle grainy 3D sculptural wave backdrop behind conversation threads, gently washed with the selected
 * academy's artwork color so the canvas has tactile depth without competing with bubbles or timestamps.
 */
export const ThreadBackdrop = memo(function ThreadBackdrop() {
  const theme = useTheme()
  const { artwork, artwork_color } = useContext(AcademyLookContext)

  const tint = useMemo(() => {
    const source = artwork && Object.hasOwn(library, artwork) ? library[artwork] : null
    const primary = normalizeHex(artwork_color) ?? (source ? readPrimary(source) : null)
    if (!primary) return { base: theme.accent, deep: theme.accent }
    const p = palette(primary)
    return { base: p.base, deep: p['bg-to'] }
  }, [artwork, artwork_color, theme.accent])

  const dark = theme.dark

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Image
        source={WAVE_TEXTURE}
        resizeMode="cover"
        style={[StyleSheet.absoluteFill, { opacity: dark ? 0.34 : 0.08 }]}
      />
      <Svg width="100%" height="100%" viewBox="0 0 390 844" preserveAspectRatio="xMidYMid slice" style={StyleSheet.absoluteFill}>
        <Defs>
          <RadialGradient id="tb-wash-a" cx="72%" cy="18%" r="58%">
            <Stop offset="0" stopColor={tint.base} stopOpacity={dark ? 0.045 : 0.03} />
            <Stop offset="0.55" stopColor={tint.deep} stopOpacity={dark ? 0.015 : 0.01} />
            <Stop offset="1" stopColor={tint.deep} stopOpacity="0" />
          </RadialGradient>
          <RadialGradient id="tb-wash-b" cx="76%" cy="58%" r="54%">
            <Stop offset="0" stopColor={tint.base} stopOpacity={dark ? 0.04 : 0.025} />
            <Stop offset="0.6" stopColor={tint.deep} stopOpacity={dark ? 0.014 : 0.008} />
            <Stop offset="1" stopColor={tint.deep} stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="390" height="844" fill="url(#tb-wash-a)" />
        <Rect x="0" y="0" width="390" height="844" fill="url(#tb-wash-b)" />
      </Svg>
    </View>
  )
})
