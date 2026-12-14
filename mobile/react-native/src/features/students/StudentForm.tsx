import { useEffect, useState } from 'react'
import { KeyboardAvoidingView, Platform as RNPlatform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { Notice, PrimaryButton, Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import { type } from '../../design/type.ts'
import { useEditorGuard } from '../../design/useEditorGuard.ts'
import type { AcademyContext } from '../sessions/port.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { MenuItem, SessionsPlatform } from '../sessions/screens/platform.ts'
import type { GroupsPage } from '../teaching/contract.ts'
import { AcademyResource, type TeachingDeps } from '../teaching/models.ts'
import { Pending, SectionTitle } from '../teaching/ui.tsx'
import type { Participation, StudentRecord } from './contract.ts'
import { studentEvents } from './events.ts'
import { StudentCommands } from './models.ts'
import {
  draftFrom, draftProblems, EMPTY_DRAFT, fieldErrors, inputFrom, isGroupCompatible, PARTICIPATION, yearLabel, type DraftField, type StudentDraft,
} from './present.ts'
import { Field, Group } from './ui.tsx'

type Platform = Pick<SessionsPlatform, 'Header' | 'PillMenu' | 'present' | 'useBottomInset'>

/**
 * addstudent.html: add a student (every staff role) or edit one. Details, then participation, then placement;
 * the group is hidden for online-only students (a new one is created without a group; an edit leaves the
 * record's group as it is). Instructors edit names and phones only. Unsaved changes are protected.
 */
export function StudentForm({ context, deps, recordId, onDone, platform }: {
  context: AcademyContext
  deps: TeachingDeps
  /** Null adds a student. */
  recordId: string | null
  /** `created` names a new student to open; null after an edit or cancel. */
  onDone: (created: { id: string; name: string } | null) => void
  platform: Platform
}) {
  const theme = useTheme()
  const [structure] = useState(() => new AcademyResource<GroupsPage>(context, { ...deps, path: (c) => `api/v1/academies/${c.academyId}/groups` }))
  useModel(structure)
  const [recordModel] = useState(() => recordId ? new AcademyResource<StudentRecord>(context, { ...deps, path: (c) => `api/v1/academies/${c.academyId}/students/${recordId}` }) : null)
  useModel(recordModel ?? structure)
  const [commands] = useState(() => new StudentCommands(context, deps))
  useModel(commands)
  useEffect(() => {
    void structure.load()
    void recordModel?.load()
  }, [structure, recordModel])
  const record = recordModel?.value ?? null
  const [initial, setInitial] = useState<StudentDraft | null>(recordId ? null : EMPTY_DRAFT)
  const [draft, setDraft] = useState<StudentDraft | null>(initial)
  const [errors, setErrors] = useState<Partial<Record<DraftField, string>>>({})
  const [message, setMessage] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  useEffect(() => {
    if (!record || initial) return
    const loaded = draftFrom(record)
    setInitial(loaded)
    setDraft(loaded)
  }, [record, initial])
  const dirty = !!draft && !!initial && JSON.stringify(draft) !== JSON.stringify(initial)
  const cancel = useEditorGuard({ dirty, busy: commands.busy, onLeave: () => onDone(null), present: platform.present })
  const bottom = platform.useBottomInset()
  const page = structure.value
  const set = (patch: Partial<StudentDraft>) => {
    setDraft((d) => (d ? { ...d, ...patch } : d))
    setSaved(null)
  }
  const placementEditable = !record || record.actions.edit_placement
  const yearId = record?.academic_year.id ?? page?.academic_year?.id ?? null

  const save = async (another: boolean) => {
    if (!draft || !yearId) return
    const problems = draftProblems(draft, page)
    setErrors(problems)
    if (Object.keys(problems).length) return setMessage('Check the highlighted fields.')
    setMessage(null)
    const input = inputFrom(draft, yearId, !!record)
    const outcome = record ? await commands.update(record.id, input, record.version) : await commands.create(input)
    if (!outcome) return
    if (!outcome.ok) {
      setErrors(fieldErrors(outcome.details))
      if (outcome.code === 'DUPLICATE_STUDENT_PHONE') setErrors({ studentPhone: outcome.message })
      // A stale edit: reload the record so the next save names the latest version; the typed changes stay.
      if (outcome.code === 'STALE_RECORD') void recordModel?.load()
      return setMessage(outcome.uncertain && !record ? "Couldn't confirm the new student. Check the students list before adding them again." : outcome.message)
    }
    studentEvents.emit()
    if (record) return onDone(null)
    if (another) {
      // Keep the program and participation for the next student; clear who they are.
      const next = { ...EMPTY_DRAFT, participation: draft.participation, levelId: draft.levelId, trackId: draft.trackId, groupId: draft.groupId }
      setInitial(next)
      setDraft(next)
      setErrors({})
      return setSaved(`Saved ${input.full_name}`)
    }
    setInitial(draft)
    onDone({ id: outcome.value.id, name: input.full_name })
  }

  const levels = page?.levels ?? []
  const tracks = (page?.tracks ?? []).filter((t) => t.level_id === draft?.levelId)
  const groups = (page?.groups ?? []).filter((g) => isGroupCompatible(g, draft?.levelId ?? null, draft?.trackId ?? null))
  const levelName = levels.find((l) => l.id === draft?.levelId)?.name ?? record?.level_name ?? 'Choose grade'
  const trackName = tracks.find((t) => t.id === draft?.trackId)?.name ?? (draft?.trackId ? record?.track_name ?? 'Track' : tracks.length ? 'Choose track' : 'All tracks')
  const groupName = draft?.groupId ? (page?.groups.find((g) => g.id === draft.groupId)?.name ?? record?.group_name ?? 'Group') : 'No group'
  const title = recordId ? 'Edit student' : 'Add student'

  let body
  if (!draft) {
    const failed = recordModel?.state.kind === 'failed' ? recordModel.state : structure.state.kind === 'failed' ? structure.state : null
    body = failed ? <Notice icon="cloud-off" title="Couldn't load the student" detail={failed.message} action="Retry" onAction={() => { void structure.load(); void recordModel?.load() }} /> : <Pending label="Loading" />
  } else if (!recordId && page && !page.academic_year) {
    body = <Notice icon="alert-02" title="No open academic year" />
  } else {
    body = (
      <>
        {message && <Notice icon="alert-02" tone="warning" title={message} />}
        {saved && <Notice icon="tick-02" title={saved} />}
        <SectionTitle title="Student details" />
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Input label="Full name" value={draft.fullName} error={errors.fullName} onChange={(fullName) => set({ fullName })} autoCapitalize="words" textContentType="name" />
          <View style={[styles.hairline, { backgroundColor: theme.border }]} />
          <Input label="Student mobile" value={draft.studentPhone} error={errors.studentPhone} onChange={(studentPhone) => set({ studentPhone })} keyboardType="phone-pad" textContentType="telephoneNumber" />
          <View style={[styles.hairline, { backgroundColor: theme.border }]} />
          <Input label="Guardian mobile" value={draft.parentPhone} error={errors.parentPhone} onChange={(parentPhone) => set({ parentPhone })} keyboardType="phone-pad" textContentType="telephoneNumber" />
        </View>
        <SectionTitle title="Participation" />
        {placementEditable ? (
          <View style={[styles.segments, { backgroundColor: theme.fill }]} accessibilityRole="radiogroup">
            {(Object.keys(PARTICIPATION) as Participation[]).map((p) => {
              const on = draft.participation === p
              return (
                <Pressable key={p} accessibilityRole="radio" accessibilityState={{ selected: on }} onPress={() => set({ participation: p })}
                  style={[styles.segment, on && { backgroundColor: theme.soft }]}>
                  <Text variant="button" color={on ? theme.accentText : theme.muted}>{PARTICIPATION[p]}</Text>
                </Pressable>
              )
            })}
          </View>
        ) : <Group><Field label="Participation" value={PARTICIPATION[draft.participation]} /></Group>}
        <SectionTitle title="Placement" />
        {placementEditable ? (
          <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <MenuRow platform={platform} label="Grade" value={levelName}
              items={levels.map((l) => ({ key: l.id, title: l.name, checked: l.id === draft.levelId, onPress: () => set({ levelId: l.id, trackId: null, groupId: null }) }))} />
            {tracks.length > 0 && (
              <>
                <View style={[styles.hairline, { backgroundColor: theme.border }]} />
                <MenuRow platform={platform} label="Track" value={trackName}
                  items={tracks.map((t) => ({ key: t.id, title: t.name, checked: t.id === draft.trackId, onPress: () => set({ trackId: t.id, groupId: null }) }))} />
              </>
            )}
            {draft.participation === 'in_person' && draft.levelId && (
              <>
                <View style={[styles.hairline, { backgroundColor: theme.border }]} />
                <MenuRow platform={platform} label="Primary group" value={groupName}
                  items={[{ key: 'none', title: 'No group', checked: !draft.groupId, onPress: () => set({ groupId: null }) },
                    ...groups.map((g) => ({ key: g.id, title: g.name, checked: g.id === draft.groupId, onPress: () => set({ groupId: g.id }) }))]} />
              </>
            )}
          </View>
        ) : (
          <Group>
            <Field label="Program" value={[record?.level_name, record?.track_name].filter(Boolean).join(' · ')} />
            {draft.participation === 'in_person' && <Field label="Primary group" value={record?.group_name ?? 'No group'} />}
          </Group>
        )}
        {(errors.levelId || errors.trackId || errors.groupId) && <Text variant="small" color={theme.danger}>{errors.levelId ?? errors.trackId ?? errors.groupId}</Text>}
        <View style={styles.footer}>
          <PrimaryButton title={recordId ? 'Save changes' : 'Save student'} disabled={commands.busy || (!!recordId && !dirty) || !yearId} onPress={() => void save(false)} />
          {!recordId && (
            <Pressable accessibilityRole="button" disabled={commands.busy || !yearId} onPress={() => void save(true)} style={({ pressed }) => [styles.another, pressed && { opacity: 0.6 }]}>
              <Text variant="button" color={theme.accentText}>Save and add another</Text>
            </Pressable>
          )}
        </View>
      </>
    )
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title={title} leading={{ title: 'Cancel', role: 'cancel', disabled: commands.busy, onPress: cancel }}
        trailing={commands.busy ? { title: 'Saving', busy: true, onPress: () => {} } : undefined} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={RNPlatform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]}>
          {page?.academic_year && <Text variant="callout" color={theme.muted}>{yearLabel(record?.academic_year.start_year ?? page.academic_year.start_year)}</Text>}
          {body}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  )
}

/** A placement line (addstudent.html's Program and Primary group rows): the label, and the choice as a menu pill. */
function MenuRow({ platform, label, value, items }: { platform: Platform; label: string; value: string; items: MenuItem[] }) {
  return (
    <View style={styles.menuRow}>
      <Text variant="title" style={styles.menuLabel}>{label}</Text>
      <View style={styles.menuValue}><platform.PillMenu title={value} accessibilityLabel={`${label}, ${value}`} items={items} /></View>
    </View>
  )
}

function Input({ label, value, error, onChange, ...props }: {
  label: string; value: string; error?: string; onChange: (text: string) => void
  keyboardType?: 'phone-pad'; autoCapitalize?: 'words'; textContentType?: 'name' | 'telephoneNumber'
}) {
  const theme = useTheme()
  return (
    <View style={styles.input}>
      <Text variant="label" color={error ? theme.danger : theme.muted}>{label}</Text>
      <TextInput value={value} onChangeText={onChange} accessibilityLabel={error ? `${label}, ${error}` : label} maxLength={200}
        style={[type.field, styles.text, { color: theme.text }]} placeholderTextColor={theme.muted} {...props} />
      {!!error && <Text variant="small" color={theme.danger} accessibilityLiveRegion="polite">{error}</Text>}
    </View>
  )
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 10 },
  card: { borderRadius: 20, borderWidth: StyleSheet.hairlineWidth * 2, overflow: 'hidden' },
  hairline: { height: StyleSheet.hairlineWidth, marginLeft: 16 },
  input: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 8, gap: 2 },
  text: { paddingVertical: 6, paddingHorizontal: 0, minHeight: 36 },
  segments: { flexDirection: 'row', borderRadius: 22, padding: 3 },
  segment: { flex: 1, minHeight: 40, borderRadius: 19, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 13, minHeight: 52 },
  menuLabel: { flex: 1, minWidth: 90 },
  menuValue: { flexShrink: 1, alignItems: 'flex-end' },
  footer: { marginTop: 18, gap: 6 },
  another: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
})
