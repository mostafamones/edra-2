import { StyleSheet, View } from 'react-native'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import type { StudentsNavigator } from './navigation.ts'

/** The Students header: an academy menu (Coupons) beside Add student. Coupons are academy-level, not a student action. */
export function StudentsActions({ diameter, navigator, platform }: {
  diameter: number; navigator: Pick<StudentsNavigator, 'openForm' | 'openCoupons'>; platform: Pick<SessionsPlatform, 'Menu' | 'GlassButton'>
}) {
  return (
    <View style={styles.row}>
      <platform.Menu accessibilityLabel="Academy" items={[{ key: 'coupons', title: 'Coupons', onPress: () => navigator.openCoupons() }]}>
        <platform.GlassButton icon="hugeicons-more-horizontal" accessibilityLabel="Academy" diameter={diameter} />
      </platform.Menu>
      <platform.GlassButton icon="hugeicons-user-add-01" accessibilityLabel="Add student" diameter={diameter} onPress={() => navigator.openForm(null)} />
    </View>
  )
}

const styles = StyleSheet.create({ row: { flexDirection: 'row', alignItems: 'center', gap: 10 } })
