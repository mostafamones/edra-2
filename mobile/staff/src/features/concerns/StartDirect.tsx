import { useEffect, useRef, useState, type ComponentRef } from 'react'
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { Bone, BoneLine, Notice, Text } from '../../design/components.tsx'
import { DIVIDER } from '../../design/divider.ts'
import { useKeyboardInset } from '../../platform/chrome/useKeyboardInset.ts'
import { useTheme } from '../../design/theme.ts'
import { type } from '../../design/type.ts'
import { useEditorGuard } from '../../design/useEditorGuard.ts'
import { GlassCapsule } from '../../platform/chrome/Controls'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { ScrollEdge } from '../../platform/chrome/StatusBarBlur'
import { SHEET_BOTTOM_EDGE_BASE, SHEET_TOP_EDGE } from '../../platform/chrome/scrollEdgeLayout.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import { SearchField } from '../teaching/ui.tsx'
import type { StaffMember } from './api.ts'
import { Face } from './Faces.tsx'
import type { DirectModel } from './models.ts'

/**
 * A private chat with one staff member: choose the person, then write the first message (text only). Starting a
 * chat that already exists continues it.
 */
export function StartDirect({ model, userId, onStarted, onCancel, platform }: {
  model: DirectModel
  userId: string
  onStarted: (concernId: string, academyId: string, name: string) => void
  onCancel: () => void
  platform: Pick<SessionsPlatform, 'Header' | 'present' | 'useBottomInset'>
}) {
  const theme = useTheme()
  useModel(model)
  const [staff, setStaff] = useState<readonly StaffMember[] | string | null>(null)
  const [filter, setFilter] = useState('')
  const [chosen, setChosen] = useState<StaffMember | null>(null)
  const [draft, setDraft] = useState('')
  useEffect(() => void model.staff().then(setStaff), [model])
  const viewport = useRef<ComponentRef<typeof View>>(null)
  const keyboard = useKeyboardInset(viewport)
  const bottom = Math.max(0, platform.useBottomInset() - keyboard)
  const cancel = useEditorGuard({ dirty: !!draft.trim(), busy: model.busy, onLeave: onCancel, present: platform.present })
  const others = Array.isArray(staff) ? staff.filter((s) => s.userId !== userId) : []
  const shown = others.filter((s) => (s.name ?? '').toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()))
  const ready = !!chosen && !!draft.trim() && !model.busy
  const send = async () => {
    if (!chosen) return
    const started = await model.start({ userId: chosen.userId, body: draft, mentions: [] })
    if (started) onStarted(started.concernId, started.academyId, chosen.name ?? 'Staff')
  }
  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title="New message" leading={{ title: 'Cancel', role: 'cancel', disabled: model.busy, onPress: cancel }} />
      <View ref={viewport} collapsable={false} style={{ flex: 1, paddingBottom: keyboard }}>
        <View style={styles.flex}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {model.error && <Notice icon="alert-02" tone="warning" title={model.error} />}
          {chosen ? (
            <View style={[styles.card, styles.line, { backgroundColor: theme.card, borderColor: theme.border }]}>
              <Face person={chosen} size={36} />
              <Text variant="title" numberOfLines={1} style={styles.flex}>{chosen.name ?? 'Staff'}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Choose someone else" hitSlop={8} disabled={model.busy} onPress={() => setChosen(null)}>
                <FeatureIcon name="cancel-01" size={18} color={theme.muted} />
              </Pressable>
            </View>
          ) : staff === null ? <StaffListSkeleton /> : typeof staff === 'string'
            ? <Notice icon="cloud-off" title={staff} action="Retry" onAction={() => { setStaff(null); void model.staff().then(setStaff) }} /> : (
            <>
              <SearchField value={filter} onChange={setFilter} label="Search staff" />
              {!shown.length ? <Text variant="small" color={theme.muted}>{others.length ? 'No matches' : 'No other staff yet'}</Text> : (
                <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                  {shown.map((s, i) => (
                    <View key={s.userId}>
                      {i > 0 && <View style={[DIVIDER, { backgroundColor: theme.border }]} />}
                      <Pressable accessibilityRole="button" accessibilityLabel={s.name ?? 'Staff'} style={styles.line} onPress={() => setChosen(s)}>
                        <Face person={s} size={30} />
                        <Text variant="title" numberOfLines={1} style={styles.flex}>{s.name ?? 'Staff'}</Text>
                      </Pressable>
                    </View>
                  ))}
                </View>
              )}
            </>
          )}
        </ScrollView>
        <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
        {chosen && <ScrollEdge edge="bottom" height={SHEET_BOTTOM_EDGE_BASE} />}
        </View>
        {chosen && (
          <View style={[styles.composer, { paddingBottom: bottom + 8 }]}>
            <GlassCapsule style={styles.field}>
              <TextInput value={draft} onChangeText={setDraft} placeholder="Message" placeholderTextColor={theme.muted} multiline maxLength={4000} autoFocus
                accessibilityLabel="Message" style={[type.field, styles.message, { color: theme.text }]} />
              <Pressable accessibilityRole="button" accessibilityLabel="Send" disabled={!ready} onPress={() => void send()}
                style={[styles.send, { backgroundColor: theme.accent, opacity: ready ? 1 : 0.4 }]}>
                <FeatureIcon name="arrow-up-02" size={20} color={theme.dark ? '#000000' : theme.onAccent} />
              </Pressable>
            </GlassCapsule>
          </View>
        )}
      </View>
    </View>
  )
}

/** Matches StartDirect's grouped staff rows: 30pt face circle and name line. */
function StaffListSkeleton() {
  const theme = useTheme()
  return (
    <View accessible accessibilityLabel="Loading staff" style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
      {(['56%', '44%', '66%', '50%', '60%'] as const).map((w, i) => (
        <View key={i}>
          {i > 0 && <View style={[DIVIDER, { backgroundColor: theme.border }]} />}
          <View style={styles.line}>
            <Bone style={styles.skeletonFace} />
            <BoneLine height={20} size={14} width={w} />
          </View>
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 12 },
  card: { borderRadius: 20, borderWidth: StyleSheet.hairlineWidth * 2, overflow: 'hidden' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10, minHeight: 48 },
  flex: { flex: 1, minWidth: 0 },
  composer: { paddingHorizontal: 12 },
  field: { flexDirection: 'row', alignItems: 'flex-end', borderRadius: 24, paddingLeft: 15, paddingRight: 4, minHeight: 46 },
  message: { flex: 1, alignSelf: 'center', maxHeight: 140, paddingVertical: 10 },
  send: { width: 38, height: 38, borderRadius: 19, marginBottom: 4, alignItems: 'center', justifyContent: 'center' },
  skeletonFace: { width: 30, height: 30, borderRadius: 15 },
})
