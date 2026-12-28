import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react'
import { Pressable, ScrollView, StyleSheet, Switch, TextInput, View } from 'react-native'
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
import {
  RecordCardList, recordKey, RecordPicker, RecordSearchController, toRecordRef,
  type ConcernLinkRecord, type RecordSearchSource,
} from '../records/index.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import { SearchField } from '../teaching/ui.tsx'
import type { StaffMember } from './api.ts'
import { ConcernSectionHeader, HeaderIconButton } from './DetailsSheet.tsx'
import { Face } from './Faces.tsx'
import { RECORD_LIMITS, type CreateModel } from './models.ts'
import { completeMention, encodeMentions, mentionQuery, type MentionPick } from './present.ts'

/**
 * createchat.html: a new concern (Owners, Head Admins, Admins; the server rechecks) with a title, participants or
 * the whole team, optional linked records when an authorized pre-creation candidate source is available, and a text
 * opening message whose composer keeps @ inside the field and a separate send arrow.
 * The title, participants and chosen records stay until the first message succeeds; retries reuse the same ids.
 */
export function CreateConcern({ model, userId, onCreated, onCancel, platform, recordSource = null }: {
  model: CreateModel
  userId: string
  onCreated: (concernId: string, title: string) => void
  onCancel: () => void
  platform: Pick<SessionsPlatform, 'Header' | 'Icon' | 'Sheet' | 'present' | 'useBottomInset'>
  /** Optional authorized pre-creation record candidate source. */
  recordSource?: RecordSearchSource<ConcernLinkRecord> | null
}) {
  const theme = useTheme()
  useModel(model)
  const [title, setTitle] = useState('')
  const [wholeTeam, setWholeTeam] = useState(false)
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set())
  const [records, setRecords] = useState<ConcernLinkRecord[]>([])
  const [recordPickerOpen, setRecordPickerOpen] = useState(false)
  const [filter, setFilter] = useState('')
  const [draft, setDraft] = useState('')
  const [picks, setPicks] = useState<MentionPick[]>([])
  const [staff, setStaff] = useState<readonly StaffMember[] | string | null>(null)
  useEffect(() => void model.staff().then(setStaff), [model])
  const searchController = useMemo(
    () => (recordSource ? new RecordSearchController<ConcernLinkRecord>(recordSource) : null),
    [recordSource],
  )
  useEffect(() => () => searchController?.dispose(), [searchController])
  const viewport = useRef<ComponentRef<typeof View>>(null)
  const keyboard = useKeyboardInset(viewport)
  const safeBottom = platform.useBottomInset()
  const bottom = Math.max(0, safeBottom - keyboard)
  const closeRecordPicker = () => {
    searchController?.cancel()
    setRecordPickerOpen(false)
  }
  const dirty = !!title.trim() || !!draft.trim() || chosen.size > 0 || wholeTeam || records.length > 0
  const cancel = useEditorGuard({ dirty, busy: model.busy, onLeave: onCancel, present: platform.present })
  const others = Array.isArray(staff) ? staff.filter((s) => s.userId !== userId) : []
  const shown = others.filter((s) => (s.name ?? '').toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()))
  const audience = wholeTeam ? others : others.filter((s) => chosen.has(s.userId))
  const query = mentionQuery(draft)
  const suggestions = query === null ? [] : audience.filter((s) => (s.name ?? '').toLocaleLowerCase().includes(query.toLocaleLowerCase())).slice(0, 5)
  const ready = !!title.trim() && !!draft.trim() && (wholeTeam || chosen.size > 0) && !model.busy
  const create = async () => {
    const { body, mentions } = encodeMentions(draft, picks)
    const id = await model.create({
      title,
      body,
      participantIds: wholeTeam ? [] : [...chosen],
      wholeTeam,
      mentions: mentions.filter((m) => wholeTeam || chosen.has(m)),
      records: records.map(toRecordRef),
    })
    if (id) onCreated(id, title.trim())
  }
  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title="New concern" leading={{ title: 'Cancel', role: 'cancel', disabled: model.busy, onPress: cancel }} />
      <View ref={viewport} collapsable={false} style={{ flex: 1, paddingBottom: keyboard }}>
        <View style={styles.flex}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {model.error && <Notice icon="alert-02" tone="warning" title={model.error} />}
          <TextInput value={title} onChangeText={setTitle} placeholder="Title" accessibilityLabel="Title" maxLength={120} placeholderTextColor={theme.muted}
            style={[type.field, styles.input, { color: theme.text, backgroundColor: theme.card, borderColor: theme.border }]} />
          <ConcernSectionHeader gap={12} title="Participants" count={wholeTeam ? 'Whole team' : chosen.size ? String(chosen.size) : undefined} />
          <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <View style={styles.line}>
              <FeatureIcon name="user-group" size={20} color={theme.muted} />
              <Text variant="title" style={styles.flex}>Whole team</Text>
              <Switch value={wholeTeam} onValueChange={setWholeTeam} accessibilityLabel="Whole team" />
            </View>
          </View>
          {!wholeTeam && (staff === null ? <StaffChecklistSkeleton /> : typeof staff === 'string'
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
          {searchController && (
            <>
              <ConcernSectionHeader
                gap={12}
                title="Linked records"
                count={records.length ? `${records.length} / ${RECORD_LIMITS.perConcern}` : undefined}
                trailing={(
                  <HeaderIconButton
                    icon="add-01"
                    label="Link a record"
                    disabled={model.busy || records.length >= RECORD_LIMITS.perConcern}
                    onPress={() => {
                      searchController.setQuery('')
                      setRecordPickerOpen(true)
                    }}
                  />
                )}
              />
              <RecordCardList
                records={records}
                platform={platform}
                surface="grouped"
                onRemoveRecord={(record) => {
                  if (model.busy) return
                  const key = recordKey(record)
                  setRecords((current) => current.filter((item) => recordKey(item) !== key))
                }}
              />
            </>
          )}
        </ScrollView>
        <ScrollEdge edge="top" height={SHEET_TOP_EDGE} homeEdge={false} />
        <ScrollEdge edge="bottom" height={SHEET_BOTTOM_EDGE_BASE} />
        </View>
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
      {searchController && (
        <platform.Sheet visible={recordPickerOpen} onDismiss={closeRecordPicker}>
          {recordPickerOpen && (
            <RecordPicker
              controller={searchController}
              platform={platform}
              title="Link a record"
              selectedRefs={records}
              omitSelected
              bottomInset={safeBottom}
              onSelect={(record) => {
                if (model.busy || record.label === null) return
                setRecords((current) => {
                  if (current.length >= RECORD_LIMITS.perConcern) return current
                  const key = recordKey(record)
                  if (current.some((item) => recordKey(item) === key)) return current
                  return [...current, record]
                })
                closeRecordPicker()
              }}
              onBack={closeRecordPicker}
            />
          )}
        </platform.Sheet>
      )}
    </View>
  )
}

/** Matches CreateConcern's grouped staff checklist: checkbox, 30pt face, and name line. */
function StaffChecklistSkeleton() {
  const theme = useTheme()
  return (
    <View accessible accessibilityLabel="Loading staff" style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
      {(['58%', '46%', '68%', '52%'] as const).map((w, i) => (
        <View key={i}>
          {i > 0 && <View style={[DIVIDER, { backgroundColor: theme.border }]} />}
          <View style={styles.line}>
            <Bone style={styles.skeletonCheck} />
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
  input: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth * 2, paddingHorizontal: 14, minHeight: 48 },
  card: { borderRadius: 20, borderWidth: StyleSheet.hairlineWidth * 2, overflow: 'hidden' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10, minHeight: 48 },
  flex: { flex: 1, minWidth: 0 },
  suggestions: { marginHorizontal: 12, marginBottom: 6, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth * 2, overflow: 'hidden' },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingHorizontal: 12 },
  field: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 22, paddingHorizontal: 14, minHeight: 44 },
  message: { flex: 1, alignSelf: 'center', maxHeight: 140, paddingVertical: 10 },
  send: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  skeletonCheck: { width: 22, height: 22, borderRadius: 6 },
  skeletonFace: { width: 30, height: 30, borderRadius: 15 },
})
