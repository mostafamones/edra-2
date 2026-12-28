import { StyleSheet, View } from 'react-native'

/** Translucent backdrop behind the composer tray on platforms without SwiftUI materials. */
export function ComposerBackdrop({ dark }: { dark: boolean }) {
  return (
    <View
      pointerEvents="none"
      style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: -40, backgroundColor: dark ? 'rgba(18, 18, 18, 0.92)' : 'rgba(248, 248, 248, 0.94)' }}
    />
  )
}
