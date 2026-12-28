import { Host, Rectangle } from '@expo/ui/swift-ui'
import { foregroundStyle, frame } from '@expo/ui/swift-ui/modifiers'
import { StyleSheet, View } from 'react-native'

/**
 * Behind the message menu: a system material in the app's colour scheme (dark stays dark, not a white haze) blurs the
 * thread so only the held message stays legible, comfortable to screenshot on its own.
 */
export function MenuBackdrop({ dark }: { dark: boolean }) {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Host colorScheme={dark ? 'dark' : 'light'} ignoreSafeArea="all" style={StyleSheet.absoluteFill}>
        <Rectangle modifiers={[frame({ maxWidth: Infinity, maxHeight: Infinity }), foregroundStyle({ type: 'material', material: 'regular' })]} />
      </Host>
    </View>
  )
}
