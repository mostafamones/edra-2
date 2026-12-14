import { useEffect, useState } from 'react'
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Switch, TextInput, View } from 'react-native'
import { Text } from '../../design/components.tsx'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import type { StartableSchedule } from '../sessions/contract.ts'
import type { AcademyContext } from '../sessions/port.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import { useThemeColors as useColors } from '../../design/colors.ts'
import { addDays } from './calendar.ts'
import type { GroupsPage } from './contract.ts'
import { groupLabel, shortDate } from './groups.ts'
import { AcademyResource, ScheduleCommands, type TeachingDeps } from './models.ts'
import { useTeachingPalette } from './palette.ts'
import { creatableKinds, draftFrom, draftProblem, inputFrom, TIMES, type Draft } from './schedules.ts'
import type { TimetableModel } from './timetable.ts'
import { Pending, SectionTitle, WEEKDAYS_SHORT } from './ui.tsx'
import { useEditorGuard } from '../../design/useEditorGuard.ts'

export type ScheduleEditorProps = Readonly<{
  context: AcademyContext
  deps: TeachingDeps
  /** The caller's academy role, for which kinds it may create (the server re-checks). */
  role: string
  /** Null for a new schedule. */
  schedule: StartableSchedule | null
  directory: TimetableModel
  onChanged: () => void
  /** Leaves the editor; `createdId` opens the new schedule. */
  onDone: (createdId: string | null) => void
  platform: Pick<SessionsPlatform, 'Header' | 'PillMenu' | 'present' | 'useBottomInset'>
}>

const AUDIENCES = { group: 'Group', level: 'Whole grade', program: 'Track' } as const

/** Create or edit a schedule through the web commands; the form mirrors the web rules and the server decides. */
export function ScheduleEditor({ context, deps, role, schedule, directory, onChanged, onDone, platform }: ScheduleEditorProps) {
  const colors = useColors()
  const palette = useTeachingPalette()
  const today = directory.today ?? new Date().toISOString().slice(0, 10)
  const kinds = creatableKinds(role)
  const [initial] = useState<Draft>(() => draftFrom(schedule, schedule?.kind ?? kinds[kinds.length - 1], today))
  const [draft, setDraft] = useState<Draft>(initial)
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }))
  const setItem = (index: number, patch: Partial<Draft['items'][number]>) =>
    setDraft((d) => ({ ...d, items: d.items.map((item, i) => (i === index ? { ...item, ...patch } : item)) }))
  const [structure] = useState(() => new AcademyResource<GroupsPage>(context, { ...deps, path: (c) => `api/v1/academies/${c.academyId}/groups` }))
  useModel(structure)
  useEffect(() => void structure.load(), [structure])
  const [commands] = useState(() => new ScheduleCommands(context, deps))
  useModel(commands)
  const [message, setMessage] = useState<string | null>(null)
  const bottom = platform.useBottomInset()
  // Unsaved edits are protected: the route has no back button or swipe, and Cancel / Android back ask first.
  const cancel = useEditorGuard({ dirty: JSON.stringify(draft) !== JSON.stringify(initial), busy: commands.busy, onLeave: () => onDone(null), present: platform.present })

  const save = async () => {
    const problem = draftProblem(draft)
    if (problem) return setMessage(problem)
    setMessage(null)
    const outcome = schedule ? await commands.update(schedule.id, inputFrom(draft)) : await commands.create(inputFrom(draft))
    if (!outcome) return
    if (!outcome.ok) {
      setMessage(outcome.message)
      // An unanswered create may have been saved: reload so the list shows it before anything is sent again.
      if (outcome.uncertain) { void directory.load(); onChanged() }
      return
    }
    await directory.load()
    onChanged()
    onDone(schedule ? null : outcome.id)
  }

  const page = structure.value
  const groups = page?.groups ?? []
  const levels = page?.levels ?? []
  const tracks = (page?.tracks ?? []).filter((t) => t.level_id === draft.levelId)
  const pick = <T extends string | number>(label: string, value: string, options: readonly { key: T; title: string }[], current: T | null, onPick: (key: T) => void) => (
    <platform.PillMenu title={value} accessibilityLabel={`${label}, ${value}`}
      items={options.map((o) => ({ key: String(o.key), title: o.title, checked: o.key === current, onPress: () => onPick(o.key) }))} />
  )
  const dates = [...new Set([...draft.items.map((i) => i.date), ...Array.from({ length: 120 }, (_, i) => addDays(today, i))])].sort()
  const times = (value: string) => (TIMES.includes(value) ? TIMES : [...TIMES, value].sort()).map((t) => ({ key: t, title: t }))

  return (
    <View style={{ flex: 1, backgroundColor: colors.grouped }}>
      <platform.Header title={schedule ? 'Edit schedule' : kinds.length > 1 ? 'New schedule' : 'New one-off schedule'}
        leading={{ title: 'Cancel', role: 'cancel', disabled: commands.busy, onPress: cancel }}
        trailing={{ title: schedule ? 'Save' : 'Create', role: 'confirm', busy: commands.busy, disabled: commands.busy, onPress: () => void save() }} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]}>
          {message && <Text accessibilityLiveRegion="polite" style={[styles.message, { color: colors.red }]}>{message}</Text>}
          <Field label="Name">
            <TextInput value={draft.title} onChangeText={(title) => set({ title })} accessibilityLabel="Name" maxLength={100} style={[styles.input, { color: colors.label, backgroundColor: colors.tile, borderColor: colors.separator }]} />
          </Field>
          {!schedule && kinds.length > 1 && (
            <Field label="Schedule">
              {pick('Schedule', draft.kind === 'recurring' ? 'Weekly' : 'One-off', [{ key: 'one_off', title: 'One-off' }, { key: 'recurring', title: 'Weekly' }] as const,
                draft.kind, (kind) => set({ kind, items: draftFrom(null, kind, today).items }))}
            </Field>
          )}
          <Field label="Audience">
            {!page ? <Pending label="Loading groups" /> : (
              <View style={styles.pills}>
                {pick('Audience', AUDIENCES[draft.audience], (Object.keys(AUDIENCES) as Draft['audience'][]).map((k) => ({ key: k, title: AUDIENCES[k] })), draft.audience,
                  (audience) => set({ audience, groupId: null, levelId: null, trackId: null }))}
                {draft.audience === 'group' && pick('Group', groups.find((g) => g.id === draft.groupId) ? groupLabel(groups.find((g) => g.id === draft.groupId)!) : 'Choose group',
                  groups.map((g) => ({ key: g.id, title: `${groupLabel(g)} · ${g.level_name}` })), draft.groupId, (groupId) => set({ groupId }))}
                {draft.audience !== 'group' && pick('Grade', levels.find((l) => l.id === draft.levelId)?.name ?? 'Choose grade',
                  levels.map((l) => ({ key: l.id, title: l.name })), draft.levelId, (levelId) => set({ levelId, trackId: null }))}
                {draft.audience === 'program' && draft.levelId && pick('Track', tracks.find((t) => t.id === draft.trackId)?.name ?? 'Choose track',
                  tracks.map((t) => ({ key: t.id, title: t.name })), draft.trackId, (trackId) => set({ trackId }))}
              </View>
            )}
          </Field>
          <View style={[styles.switchRow, { backgroundColor: colors.tile, borderColor: colors.separator }]}>
            <Text style={[styles.body, { color: colors.label }]}>Mandatory attendance</Text>
            <Switch value={draft.mandatory} onValueChange={(mandatory) => set({ mandatory })} accessibilityLabel="Mandatory attendance" trackColor={{ true: palette.brand }} />
          </View>
          <Field label="Location">
            <TextInput value={draft.location} onChangeText={(location) => set({ location })} accessibilityLabel="Location" maxLength={120} style={[styles.input, { color: colors.label, backgroundColor: colors.tile, borderColor: colors.separator }]} />
          </Field>
          <SectionTitle gap={14} title={draft.kind === 'recurring' ? 'Weekly slots' : 'Sessions'} detail={directory.timeZone ? `${(directory.timeZone.split('/').pop() ?? '').replace(/_/g, ' ')} time` : undefined} />
          {draft.items.map((item, index) => (
            <View key={index} style={[styles.item, { backgroundColor: colors.tile, borderColor: colors.separator }]}>
              <View style={styles.pills}>
                {draft.kind === 'recurring'
                  ? pick('Day', WEEKDAYS_SHORT[item.weekday - 1], WEEKDAYS_SHORT.map((d, i) => ({ key: i + 1, title: d })), item.weekday, (weekday) => setItem(index, { weekday }))
                  : pick('Date', `${shortDate(item.date)} ${item.date.slice(0, 4)}`, dates.map((d) => ({ key: d, title: `${shortDate(d)} ${d.slice(0, 4)}` })), item.date, (date) => setItem(index, { date }))}
                {pick('Starts', item.startsAt, times(item.startsAt), item.startsAt, (startsAt) => setItem(index, { startsAt }))}
                {pick('Ends', item.endsAt, times(item.endsAt), item.endsAt, (endsAt) => setItem(index, { endsAt }))}
              </View>
              {draft.items.length > 1 && (
                <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${draft.kind === 'recurring' ? 'slot' : 'session'} ${index + 1}`} hitSlop={8}
                  onPress={() => setDraft((d) => ({ ...d, items: d.items.filter((_, i) => i !== index) }))}>
                  <FeatureIcon name="cancel-01" size={18} color={colors.secondary} />
                </Pressable>
              )}
            </View>
          ))}
          <Pressable accessibilityRole="button" onPress={() => setDraft((d) => ({ ...d, items: [...d.items, { ...d.items[d.items.length - 1] ?? draftFrom(null, d.kind, today).items[0] }] }))} style={styles.add}>
            <FeatureIcon name="add-01" size={18} color={palette.accent} />
            <Text style={[styles.body, { color: palette.accent, fontWeight: '600' }]}>{draft.kind === 'recurring' ? 'Add slot' : 'Add session'}</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  const colors = useColors()
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.secondary }]}>{label}</Text>
      {children}
    </View>
  )
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 14 },
  message: { fontSize: 15, lineHeight: 20 },
  field: { gap: 6 },
  label: { fontSize: 14, fontWeight: '500', marginHorizontal: 4 },
  input: { minHeight: 46, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth * 2, paddingHorizontal: 14, fontSize: 16 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, flex: 1 },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 52, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth * 2, paddingHorizontal: 14 },
  body: { fontSize: 16 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth * 2, padding: 12 },
  add: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', minHeight: 44, paddingHorizontal: 4 },
})
