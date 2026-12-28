import { Host, Rectangle } from '@expo/ui/swift-ui'
import { foregroundStyle, frame } from '@expo/ui/swift-ui/modifiers'
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'

/**
 * A soft scroll edge: the thread fades into the page colour under the navigation bar (`top`) and behind the floating
 * composer (`bottom`), instead of being cut off hard.
 */
export function EdgeFade({ edge, color, style }: { edge: 'top' | 'bottom'; color: string; style?: StyleProp<ViewStyle> }) {
  const hex = color.length === 7
  const clear = hex ? `${color}00` : 'transparent'
  const soft = hex ? `${color}33` : clear
  const mid = hex ? `${color}99` : color
  const strong = hex ? `${color}E6` : color
  // Smooth eased fade: solid at the outer edge (status bar / behind keyboard), feathering gently across the thread.
  const colors = edge === 'top'
    ? [color, strong, mid, soft, clear]
    : [clear, soft, mid, strong, color]
  return (
    <View pointerEvents="none" style={style}>
      <Host ignoreSafeArea="all" style={StyleSheet.absoluteFill}>
        <Rectangle modifiers={[
          frame({ maxWidth: Infinity, maxHeight: Infinity }),
          foregroundStyle({ type: 'linearGradient', colors, startPoint: { x: 0.5, y: 0 }, endPoint: { x: 0.5, y: 1 } }),
        ]} />
      </Host>
    </View>
  )
}
