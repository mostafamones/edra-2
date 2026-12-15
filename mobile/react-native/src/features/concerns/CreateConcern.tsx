import { useEffect, useRef, useState, type ComponentRef } from 'react'
import { Pressable, ScrollView, StyleSheet, Switch, TextInput, View } from 'react-native'
import { Notice, Text } from '../../design/components.tsx'
import { DIVIDER } from '../../design/divider.ts'
import { useKeyboardInset } from '../../platform/chrome/useKeyboardInset.ts'
import { useTheme } from '../../design/theme.ts'
import { type } from '../../design/type.ts'
import { useEditorGuard } from '../../design/useEditorGuard.ts'
import { GlassCapsule } from '../../platform/chrome/Controls'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { useModel } from '../sessions/screens/hooks.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import { Pending, SearchField, SectionTitle } from '../teaching/ui.tsx'
import type { StaffMember } from './api.ts'
import { Face } from './Faces.tsx'
import type { CreateModel } from './models.ts'
import { completeMention, encodeMentions, mentionQuery, type MentionPick } from './present.ts'

/**
 * createchat.html: a new concern (Owners, Head Admins, Admins; the server rechecks) with a title, participants or
 * the whole team, and a text opening message whose composer keeps @ inside the field and a separate send arrow.
 * The title and participants stay until the first message succeeds; retries reuse the same ids.
 */
export function CreateConcern({ model, userId, onCreated, onCancel, platform }: {
  model: CreateModel
  userId: string
  onCreated: (concernId: string, title: string) => void
  onCancel: () => void
  platform: Pick<SessionsPlatform, 'Header' | 'present' | 'useBottomInset'>
}) {
  const theme = useTheme()
  useModel(model)
  const [title, setTitle] = useState('')
  const [wholeTeam, setWholeTeam] = useState(false)
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set())
  const [filter, setFilter] = useState('')
  const [draft, setDraft] = useState('')
  const [picks, setPicks] = useState<MentionPick[]>([])
  const [staff, setStaff] = useState<readonly StaffMember[] | string | null>(null)
  useEffect(() => void model.staff().then(setStaff), [model])
  const viewport = useRef<ComponentRef<typeof View>>(null)
  const keyboard = useKeyboardInset(viewport)
  const bottom = Math.max(0, platform.useBottomInset() - keyboard)
  const dirty = !!title.trim() || !!draft.trim() || chosen.size > 0 || wholeTeam
  const cancel = useEditorGuard({ dirty, busy: model.busy, onLeave: onCancel, present: platform.present })
  const others = Array.isArray(staff) ? staff.filter((s) => s.userId !== userId) : []
  const shown = others.filter((s) => (s.name ?? '').toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()))
  const audience = wholeTeam ? others : others.filter((s) => chosen.has(s.userId))
  const query = mentionQuery(draft)
  const suggestions = query === null ? [] : audience.filter((s) => (s.name ?? '').toLocaleLowerCase().includes(query.toLocaleLowerCase())).slice(0, 5)
  const ready = !!title.trim() && !!draft.trim() && (wholeTeam || chosen.size > 0) && !model.busy
  const create = async () => {
    const { body, mentions } = encodeMentions(draft, picks)
    const id = await model.create({ title, body, participantIds: wholeTeam ? [] : [...chosen], wholeTeam, mentions: mentions.filter((m) => wholeTeam || chosen.has(m)) })
    if (id) onCreated(id, title.trim())
  }
  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title="New concern" leading={{ title: 'Cancel', role: 'cancel', disabled: model.busy, onPress: cancel }} />
      <View ref={viewport} collapsable={false} style={{ flex: 1, paddingBottom: keyboard }}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {model.error && <Notice icon="alert-02" tone="warning" title={model.error} />}
          <TextInput value={title} onChangeText={setTitle} placeholder="Title" accessibilityLabel="Title" maxLength={120} placeholderTextColor={theme.muted}
            style={[type.field, styles.input, { color: theme.text, backgroundColor: theme.card, borderColor: theme.border }]} />
          <SectionTitle gap={12} title="Participants" detail={wholeTeam ? 'Whole team' : chosen.size ? String(chosen.size) : undefined} />
          <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <View style={styles.line}>
              <FeatureIcon name="user-group" size={20} color={theme.muted} />
              <Text variant="title" style={styles.flex}>Whole team</Text>
              <Switch value={wholeTeam} onValueChange={setWholeTeam} accessibilityLabel="Whole team" />
            </View>
          </View>
          {!wholeTeam && (staff === null ? <Pending label="Loading staff" /> : typeof staff === 'string'
            ? <Notice icon="cloud-off" title={staff} action="Retry" onAction={() => { setStaff(null); void model.staff().then(setStaff) }} /> : (
            <>
              <SearchField value={filter} onChange={setFilter} label="Search staff" />
              {!shown.length && <Text variant="small" color={theme.muted}>{others.length ? 'No matches' : 'No other staff yet'}</Text>}
              {shown.length > 0 && <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                {shown.map((s, i) => {
                  const on = chosen.has(s.userId)
                  return (
                    <View key={s.userId}>
                      {i > 0 && <View style={[DIVIDER, { backgroundColor: theme.border }]} />}
                      <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={s.name ?? 'Staff'} style={styles.line}
                        onPress={() => setChosen((c) => { const n = new Set(c); if (n.has(s.userId)) n.delete(s.userId); else n.add(s.userId); return n })}>
                        <FeatureIcon name={on ? 'checkmark-square-02' : 'square'} size={22} color={on ? theme.accentText : theme.muted} />
                        <Face person={s} size={30} />
                        <Text variant="title" numberOfLines={1} style={styles.flex}>{s.name ?? 'Staff'}</Text>
                      </Pressable>
                    </View>
                  )
                })}
              </View>}
            </>
          ))}
        </ScrollView>
        <View style={{ paddingBottom: bottom + 8 }}>
          {suggestions.length > 0 && (
            <View style={[styles.suggestions, { backgroundColor: theme.card, borderColor: theme.border }]}>
              {suggestions.map((s) => (
                <Pressable key={s.userId} accessibilityRole="button" accessibilityLabel={`Mention ${s.name ?? 'Staff'}`} style={styles.line}
                  onPress={() => { const pick = { userId: s.userId, name: s.name ?? 'Staff' }; setDraft((d) => completeMention(d, pick)); setPicks((p) => [...p, pick]) }}>
                  <Face person={s} size={28} />
                  <Text variant="title" numberOfLines={1}>{s.name ?? 'Staff'}</Text>
                </Pressable>
              ))}
            </View>
          )}
          <View style={styles.composer}>
            <GlassCapsule style={styles.field}>
              <TextInput value={draft} onChangeText={setDraft} placeholder="Opening message" placeholderTextColor={theme.muted} multiline maxLength={4000}
                accessibilityLabel="Opening message" style={[type.field, styles.message, { color: theme.text }]} />
              <Pressable accessibilityRole="button" accessibilityLabel="Mention someone" hitSlop={8} onPress={() => setDraft((d) => `${d}${d && !d.endsWith(' ') ? ' ' : ''}@`)}>
                <Text variant="title" color={theme.accentText}>@</Text>
              </Pressable>
            </GlassCapsule>
            <Pressable accessibilityRole="button" accessibilityLabel="Send" disabled={!ready} onPress={() => void create()}
              style={[styles.send, { backgroundColor: theme.accent, opacity: ready ? 1 : 0.4 }]}>
              <FeatureIcon name="arrow-up-02" size={22} color={theme.dark ? '#000000' : theme.onAccent} />
            </Pressable>
          </View>
        </View>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 12 },
  input: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth * 2, paddingHorizontal: 14, minHeight: 48 },
  card: { borderRadius: 20, borderWidth: StyleSheet.hairlineWidth * 2, overflow: 'hidden' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10, minHeight: 48 },
  flex: { flex: 1, minWidth: 0 },
  suggestions: { marginHorizontal: 12, marginBottom: 6, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth * 2, overflow: 'hidden' },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingHorizontal: 12 },
  field: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 22, paddingHorizontal: 14, minHeight: 44 },
  message: { flex: 1, alignSelf: 'center', maxHeight: 140, paddingVertical: 10 },
  send: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
})
