import { Host, Rectangle } from '@expo/ui/swift-ui'
import { foregroundStyle, frame } from '@expo/ui/swift-ui/modifiers'
import { StyleSheet, View } from 'react-native'

/**
 * Frosted material backdrop behind the composer tray when a reply, edit, or attachment is staged,
 * separating the attached preview cleanly from scrolling messages beneath.
 */
export function ComposerBackdrop({ dark }: { dark: boolean }) {
  return (
    // Extends past the bottom edge so iOS 26's rounded keyboard top corners sit over the same blur.
    <View pointerEvents="none" style={styles.backdrop}>
      <Host colorScheme={dark ? 'dark' : 'light'} ignoreSafeArea="all" style={StyleSheet.absoluteFill}>
        <Rectangle modifiers={[frame({ maxWidth: Infinity, maxHeight: Infinity }), foregroundStyle({ type: 'material', material: 'thin' })]} />
      </Host>
    </View>
  )
}

const styles = StyleSheet.create({
  backdrop: { position: 'absolute', left: 0, right: 0, top: 0, bottom: -40 },
})
