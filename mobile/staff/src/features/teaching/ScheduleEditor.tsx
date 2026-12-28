import { useEffect, useState } from 'react'
import { KeyboardAvoidingView, Platform, Pressable, Text as RNText, ScrollView, StyleSheet, Switch, TextInput, useColorScheme, View } from 'react-native'
import { InlineBone, Text } from '../../design/components.tsx'
import { Popup, Segmented } from '../../platform/chrome/Controls'
import { ScrollEdge } from '../../platform/chrome/StatusBarBlur'
import { SHEET_TOP_EDGE } from '../../platform/chrome/scrollEdgeLayout.ts'
import { FormCard, FormDivider, FormMenuRow } from './form.tsx'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { WhenField } from './WhenField'
import type { StartableSchedule } from '../sessions/contract.ts'
import type { AcademyContext } from '../sessions/port.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import { useThemeColors as useColors } from '../../design/colors.ts'
import { addDays, WEEKDAYS } from './calendar.ts'
import type { GroupsPage } from './contract.ts'
import { groupLabel, shortDate } from './groups.ts'
import { AcademyResource, ScheduleCommands, type TeachingDeps } from './models.ts'
import { useTeachingPalette } from './palette.ts'
import { wallClock } from '../../core/clock.ts'
import { creatableKinds, draftFrom, draftProblem, inputFrom, TIMES, type Draft } from './schedules.ts'
import type { TimetableModel } from './timetable.ts'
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
  const scheme = useColorScheme()
  const palette = useTeachingPalette()
  const today = directory.today ?? new Date().toISOString().slice(0, 10)
  const kinds = creatableKinds(role)
  const [initial] = useState<Draft>(() => draftFrom(schedule, schedule?.kind ?? kinds[0], today))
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
  const times = (value: string) => (TIMES.includes(value) ? TIMES : [...TIMES, value].sort()).map((t) => ({ key: t, title: wallClock(t) }))

  const recurring = draft.kind === 'recurring'
  const group = groups.find((g) => g.id === draft.groupId)
  const level = levels.find((l) => l.id === draft.levelId)
  const track = tracks.find((t) => t.id === draft.trackId)
  const removeItem = (index: number) => setDraft((d) => ({ ...d, items: d.items.filter((_, i) => i !== index) }))
  const addItem = () => setDraft((d) => ({ ...d, items: [...d.items, { ...d.items[d.items.length - 1] ?? draftFrom(null, d.kind, today).items[0] }] }))
  const menuRow = <T extends string | number>(label: string, value: string | null, options: readonly { key: T; title: string }[], current: T | null, onPick: (key: T) => void) => (
    <FormMenuRow label={label} value={value} options={options} current={current} onPick={onPick} />
  )

  return (
    <View style={{ flex: 1, backgroundColor: colors.grouped }}>
      <platform.Header title={schedule ? 'Edit schedule' : kinds.length > 1 ? 'New schedule' : 'New one-off schedule'}
        leading={{ title: 'Cancel', role: 'cancel', disabled: commands.busy, onPress: cancel }}
        trailing={{ title: schedule ? 'Save' : 'Create', role: 'confirm', busy: commands.busy, disabled: commands.busy, onPress: () => void save() }} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={{ flex: 1 }}>
        <ScrollView keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, { paddingBottom: bottom + 32 }]}>
          {message && <Text accessibilityLiveRegion="polite" style={[styles.message, { color: colors.red }]}>{message}</Text>}

          {/* Calendar-style grouped cards: name, then what it is and who it's for, then where, then when. */}
          <FormCard>
            <TextInput value={draft.title} onChangeText={(title) => set({ title })} accessibilityLabel="Name" placeholder="Name"
              placeholderTextColor={colors.secondary} maxLength={100} style={[styles.title, { color: colors.label }]} />
          </FormCard>

          {!schedule && kinds.length > 1 && (
            // Weekly first and by default (managers); instructors only create one-offs and never see this.
            <Segmented values={['Weekly', 'One-off']} selectedIndex={recurring ? 0 : 1} accessibilityLabel="Schedule"
              onChange={(i) => { const kind = i === 0 ? 'recurring' : 'one_off'; if (kind !== draft.kind) set({ kind, items: draftFrom(null, kind, today).items }) }} />
          )}

          <FormCard>
            {/* Loading: the two rows it becomes (label left, value right), at their final height. */}
            {!page ? <View accessible accessibilityLabel="Loading groups">
              {['Audience', 'Group'].map((label, i) => (
                <View key={label}>
                  {i > 0 && <FormDivider />}
                  <View style={styles.row}>
                    <Text style={[styles.body, { color: colors.label }]}>{label}</Text>
                    <InlineBone width={i ? 86 : 64} height={16} radius={8} />
                  </View>
                </View>
              ))}
            </View> : <>
              {menuRow('Audience', AUDIENCES[draft.audience], (Object.keys(AUDIENCES) as Draft['audience'][]).map((k) => ({ key: k, title: AUDIENCES[k] })), draft.audience,
                (audience) => { if (audience !== draft.audience) set({ audience, groupId: null, levelId: null, trackId: null }) })}
              <FormDivider />
              {draft.audience === 'group'
                ? menuRow('Group', group ? groupLabel(group) : null, groups.map((g) => ({ key: g.id, title: `${groupLabel(g)} · ${g.level_name}` })), draft.groupId, (groupId) => set({ groupId }))
                : menuRow('Grade', level?.name ?? null, levels.map((l) => ({ key: l.id, title: l.name })), draft.levelId, (levelId) => set({ levelId, trackId: null }))}
              {draft.audience === 'program' && draft.levelId && <>
                <FormDivider />
                {menuRow('Track', track?.name ?? null, tracks.map((t) => ({ key: t.id, title: t.name })), draft.trackId, (trackId) => set({ trackId }))}
              </>}
            </>}
          </FormCard>

          <FormCard>
            <View style={styles.row}>
              <Text style={[styles.body, { color: colors.label }]}>Location</Text>
              <TextInput value={draft.location} onChangeText={(location) => set({ location })} accessibilityLabel="Location" maxLength={120}
                style={[styles.body, styles.inlineInput, { color: colors.secondary }]} />
            </View>
            <FormDivider />
            <View style={styles.row}>
              <Text style={[styles.body, { color: colors.label }]}>Mandatory attendance</Text>
              <View style={styles.switchSlot}>
                <Switch value={draft.mandatory} onValueChange={(mandatory) => set({ mandatory })} accessibilityLabel="Mandatory attendance" trackColor={{ true: palette.brand }} />
              </View>
            </View>
          </FormCard>

          <View style={styles.sectionHead}>
            <Text variant="section" accessibilityRole="header" color={colors.label}>{recurring ? 'Weekly slots' : 'Sessions'}</Text>
          </View>
          <FormCard>
            {draft.items.map((item, index) => (
              <View key={index}>
                {index > 0 && <FormDivider />}
                {/* One line per session: day, start – end, remove. */}
                <View style={styles.session}>
                  {recurring
                    // A capsule like the system date picker beside it (system font), with the full day name, at one width
                    // for every day so changing days never clips or shifts the row.
                    ? <Popup style={styles.dayHost} accessibilityLabel={`Day, ${WEEKDAYS[item.weekday - 1]}`}
                        items={WEEKDAYS.map((d, i) => ({ key: String(i + 1), title: d, checked: item.weekday === i + 1, onPress: () => setItem(index, { weekday: i + 1 }) }))}>
                        <View style={[styles.dayPill, { backgroundColor: scheme === 'dark' ? 'rgba(118,118,128,0.24)' : 'rgba(118,118,128,0.12)' }]}>
                          <RNText numberOfLines={1} style={[styles.dayText, { color: colors.label }]}>{WEEKDAYS[item.weekday - 1]}</RNText>
                        </View>
                      </Popup>
                    : <WhenField mode="date" value={item.date} minimum={today} label="Date" onChange={(date) => setItem(index, { date })}
                        fallback={pick('Date', `${shortDate(item.date)} ${item.date.slice(0, 4)}`, dates.map((d) => ({ key: d, title: `${shortDate(d)} ${d.slice(0, 4)}` })), item.date, (date) => setItem(index, { date }))} />}
                  <View style={styles.times}>
                    <WhenField mode="time" value={item.startsAt} label="Starts" onChange={(startsAt) => setItem(index, { startsAt })}
                      fallback={pick('Starts', wallClock(item.startsAt), times(item.startsAt), item.startsAt, (startsAt) => setItem(index, { startsAt }))} />
                    <Text style={[styles.body, { color: colors.secondary }]}>–</Text>
                    <WhenField mode="time" value={item.endsAt} label="Ends" onChange={(endsAt) => setItem(index, { endsAt })}
                      fallback={pick('Ends', wallClock(item.endsAt), times(item.endsAt), item.endsAt, (endsAt) => setItem(index, { endsAt }))} />
                  </View>
                  {draft.items.length > 1 && (
                    <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${recurring ? 'slot' : 'session'} ${index + 1}`} hitSlop={10}
                      onPress={() => removeItem(index)} style={styles.remove}>
                      <FeatureIcon name="cancel-01" size={16} color={colors.secondary} />
                    </Pressable>
                  )}
                </View>
              </View>
            ))}
            <FormDivider />
            <Pressable accessibilityRole="button" onPress={addItem} style={({ pressed }) => [styles.row, styles.addRow, pressed && { backgroundColor: colors.fill }]}>
              <FeatureIcon name="add-01" size={18} color={palette.accent} />
              <Text style={[styles.body, { color: palette.accent }]}>{recurring ? 'Add slot' : 'Add session'}</Text>
            </Pressable>
          </FormCard>
        </ScrollView>
        <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
        </View>
      </KeyboardAvoidingView>
    </View>
  )
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 16 },
  message: { fontSize: 15, lineHeight: 20, marginHorizontal: 6 },
  title: { fontSize: 20, fontWeight: '600', minHeight: 56, paddingHorizontal: 16 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 52, paddingHorizontal: 16 },
  inlineInput: { flex: 1, textAlign: 'right', minHeight: 52 },
  body: { fontSize: 16 },
  small: { fontSize: 14 },
  sectionHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: 10, marginHorizontal: 6 },
  session: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 56, paddingHorizontal: 12 },
  times: { flexDirection: 'row', alignItems: 'center', gap: 6, marginStart: 'auto' },
  dayHost: { alignSelf: 'center' },
  // The system compact picker's capsule (measured: 37 pt tall), 17 pt system text. A fixed width that fits "Wednesday": the
  // menu's native host measures its label once, so a label that grew later would be clipped.
  dayPill: { width: 122, height: 37, paddingHorizontal: 10, borderRadius: 18.5, alignItems: 'center', justifyContent: 'center' },
  dayText: { fontSize: 17 },
  remove: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
  addRow: { justifyContent: 'flex-start', gap: 8 },
  switchSlot: { height: 52, justifyContent: 'center' },
})
