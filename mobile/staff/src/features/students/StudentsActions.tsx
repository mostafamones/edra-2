import { StyleSheet, View } from 'react-native'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { StudentsNavigator } from './navigation.ts'

/** The Students top bar: Select (managers; every bulk action is a manager command) beside Add student. */
export function StudentsActions({ diameter, navigator, manager, platform }: {
  diameter: number
  navigator: Pick<StudentsNavigator, 'openForm' | 'selection'>
  manager: boolean
  platform: Pick<SessionsPlatform, 'GlassButton'>
}) {
  const selection = useModel(navigator.selection)
  return (
    <View style={styles.row}>
      {manager && (
        <platform.GlassButton icon="hugeicons-checkmark-circle-02" accessibilityLabel={selection.selecting ? 'Done selecting' : 'Select students'}
          prominent={selection.selecting} diameter={diameter} onPress={() => selection.setSelecting(!selection.selecting)} />
      )}
      <platform.GlassButton icon="hugeicons-user-add-01" accessibilityLabel="Add student" diameter={diameter} onPress={() => navigator.openForm(null)} />
    </View>
  )
}

const styles = StyleSheet.create({ row: { flexDirection: 'row', alignItems: 'center', gap: 10 } })
