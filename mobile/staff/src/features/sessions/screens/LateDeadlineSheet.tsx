import { useState } from 'react'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { Text } from '../../../design/components.tsx'
import { SheetIdentity } from '../../../design/SheetIdentity.tsx'
import { useTheme } from '../../../design/theme.ts'
import { ScrollEdge } from '../../../platform/chrome/StatusBarBlur'
import { SHEET_TOP_EDGE } from '../../../platform/chrome/scrollEdgeLayout.ts'
import { type } from '../../../design/type.ts'
import { MAX_LATE_AFTER_MINUTES, parseLateAfter } from '../detail.ts'
import { GroupTile, GroupTitle } from './attendanceUi.tsx'
import type { SessionsPlatform } from './platform.ts'
import { useHalfSheetTop } from '../../../platform/chrome/halfSheetEdge.ts'

const TITLE = 'Late deadline'

/** Per-session Late-after minutes (medium detent). Mount inside a `Sheet` with `detent="medium"`. */
export function LateDeadlineSheet({ initialMinutes, onSave, onClose, platform, sessionTitle }: {
  initialMinutes: number
  onSave: (minutes: number) => void
  onClose: () => void
  platform: SessionsPlatform
  /** The session the deadline belongs to, under the sheet title. */
  sessionTitle?: string
}) {
  // In the half sheet the content scrolls under its bar and clear of the home indicator.
  const { bottom: sheetBottom } = useSafeAreaInsets()
  const sheetTop = useHalfSheetTop()
  const theme = useTheme()
  const [text, setText] = useState(initialMinutes > 0 ? String(initialMinutes) : '')
  const minutes = parseLateAfter(text)
  const save = () => {
    if (minutes === null) return
    onSave(minutes)
    onClose()
  }
  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header
        title={TITLE}
        leading={{ title: 'Cancel', role: 'cancel', onPress: onClose }}
        trailing={{ title: 'Save', role: 'confirm', onPress: save, disabled: minutes === null }}
      />
      <View style={{ flex: 1 }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentInsetAdjustmentBehavior="automatic" contentContainerStyle={[styles.content, { paddingTop: 16 + sheetTop, paddingBottom: sheetBottom }]} scrollIndicatorInsets={{ top: sheetTop }}>
        <SheetIdentity title={TITLE} name={sessionTitle} />
        <View>
          <GroupTitle title="Late after" />
          <GroupTile>
            <View style={styles.field}>
              <TextInput
                value={text}
                onChangeText={setText}
                onSubmitEditing={save}
                placeholder="Minutes"
                placeholderTextColor={theme.muted}
                keyboardType="number-pad"
                returnKeyType="done"
                autoFocus
                accessibilityLabel="Late after, minutes"
                style={[type.field, styles.input, { color: theme.text }]}
              />
            </View>
          </GroupTile>
          <Text variant="caption" color={theme.muted} style={styles.footnote}>
            {`Students whose first check-in is more than this many minutes after the session started are marked Late. Leave empty or 0 to never mark Late. Maximum ${MAX_LATE_AFTER_MINUTES}.`}
          </Text>
        </View>
        {minutes === null && (
          <Text accessibilityLiveRegion="polite" variant="small" color={theme.danger} style={styles.footnote}>
            {`Enter a whole number from 0 to ${MAX_LATE_AFTER_MINUTES}.`}
          </Text>
        )}
      </ScrollView>
      <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 32, gap: 8 },
  field: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, minHeight: 52 },
  input: { flex: 1, paddingVertical: 12, fontVariant: ['tabular-nums'] },
  footnote: { marginHorizontal: 16, marginTop: 8 },
})
