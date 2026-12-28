import { View, type StyleProp, type ViewStyle } from 'react-native'

const STEPS = 8

/** A soft scroll edge (Android): stacked bands fade the thread into the page colour. */
export function EdgeFade({ edge, color, style }: { edge: 'top' | 'bottom'; color: string; style?: StyleProp<ViewStyle> }) {
  const bands = Array.from({ length: STEPS }, (_, i) => (edge === 'top' ? 1 - i / STEPS : (i + 1) / STEPS))
  return (
    <View pointerEvents="none" style={style}>
      {bands.map((opacity, i) => <View key={i} style={{ flex: 1, backgroundColor: color, opacity }} />)}
    </View>
  )
}
