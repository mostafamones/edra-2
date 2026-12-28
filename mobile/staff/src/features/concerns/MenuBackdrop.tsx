import { StyleSheet, View } from 'react-native'

/** Behind the message menu (Android): a dim over the thread. */
export function MenuBackdrop({ dark }: { dark: boolean }) {
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: dark ? 'rgba(0,0,0,0.6)' : 'rgba(0,0,0,0.32)' }]} />
}
