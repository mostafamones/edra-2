import { DIVIDER } from '../../design/divider.ts'
import { useEffect, useState } from 'react'
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native'
import { Card, Notice, PrimaryButton, SecondaryButton, Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import type { AcademyContext } from '../sessions/port.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import { useRefresh } from '../sessions/screens/SessionsHomeScreen.tsx'
import type { GroupChangePreview, GroupDetail, GroupsPage, GroupStudent, StudentRow } from './contract.ts'
import { GroupCommands, groupEvents, problemSummary, StudentDirectory } from './groupManagement.ts'
import { enrollment, groupLabel, matchStudent, shortDate } from './groups.ts'
import { AcademyResource, type TeachingDeps } from './models.ts'
import { Empty, hm, LiveBadge, Pending, Row, SearchField, SectionTitle, Tile, WEEKDAYS_SHORT } from './ui.tsx'

export type GroupScreenProps = Readonly<{
  context: AcademyContext
  deps: TeachingDeps
  groupId: string
  name: string
  liveSchedules: ReadonlySet<string>
  onOpenSchedule: (scheduleId: string, title: string) => void
  onEdit: () => void
  /** Opens a student's profile; without it roster rows stay plain rows. */
  onOpenStudent?: (student: GroupStudent) => void
  platform: Pick<SessionsPlatform, 'Header' | 'PillMenu' | 'Sheet' | 'present' | 'useBottomInset'>
}>

/** `heading` names where the students go (\u201cTo Group B\u201d) or what leaves (\u201cFrom Group A\u201d when removing from the group). */
type Placement = { title: string; records: { id: string; version: number }[]; groupId: string | null; heading: string }

/**
 * managegroups.html: a group's enrollment against capacity, its schedules and its active roster, searchable by name or
 * code. Managers edit the group, add students from the grade, and select students (long press, or Move students) to
 * move them to another group or remove them from it. Every placement is previewed first; conflicts are shown, never
 * overwritten.
 */
export function GroupScreen({ context, deps, groupId, name, liveSchedules, onOpenSchedule, onEdit, onOpenStudent, platform }: GroupScreenProps) {
  const theme = useTheme()
  const [model] = useState(() => new AcademyResource<GroupDetail>(context, { ...deps, path: (c) => `api/v1/academies/${c.academyId}/groups/${groupId}` }))
  useModel(model)
  useEffect(() => void model.load(), [model])
  useEffect(() => groupEvents.subscribe(() => void model.load()), [model])
  const [search, setSearch] = useState('')
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [adding, setAdding] = useState(false)
  const [placement, setPlacement] = useState<Placement | null>(null)
  const [members] = useState(() => new StudentDirectory(context, deps))
  useModel(members)
  const [groups] = useState(() => new AcademyResource<GroupsPage>(context, { ...deps, path: (c) => `api/v1/academies/${c.academyId}/groups` }))
  useModel(groups)
  // The groups page says whether this person manages groups (Owners, Head Admins, Admins); the server re-checks.
  useEffect(() => void groups.load(), [groups])
  useEffect(() => groupEvents.subscribe(() => void groups.load()), [groups])
  const canManage = groups.value?.can_manage === true
  // Refreshing while selecting also rereads the members' versions the move will send.
  const refresh = useRefresh(() => Promise.all([model.load(), selecting ? members.load({ group: groupId }, { all: true }) : null]))
  const bottom = platform.useBottomInset()
  const detail = model.value

  if (!detail) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.canvas }}>
        <platform.Header title={name} />
        {model.state.kind === 'failed' ? <Empty text={model.state.message} action="Retry" onAction={() => void model.load()} /> : <Pending label="Loading group" />}
      </View>
    )
  }
  const { group, students } = detail
  const visible = students.filter((s) => matchStudent(s, search))
  const schedules = [...new Map(group.meetings.map((m) => [m.schedule_id, m.schedule_title])).entries()]
  const startSelecting = (first?: string) => {
    setSelecting(true)
    setSelected(new Set(first ? [first] : []))
    // Versions for the move come from the directory, read when selection starts.
    void members.load({ group: group.id }, { all: true })
  }
  const stopSelecting = () => { setSelecting(false); setSelected(new Set()) }
  const toggle = (id: string) => setSelected((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next })
  const destinations = (groups.value?.groups ?? []).filter((g) => g.id !== group.id && g.level_id === group.level_id)
  const move = (target: { id: string; name: string } | null) => {
    const versions = new Map(members.rows.map((row) => [row.id, row.version]))
    const records = [...selected].flatMap((id) => (versions.has(id) ? [{ id, version: versions.get(id)! }] : []))
    if (records.length !== selected.size) {
      return platform.present({ style: 'alert', title: 'Couldn’t read these students', message: 'Pull to refresh the group and select them again.', actions: [{ title: 'OK' }] })
    }
    const count = `${records.length} ${records.length === 1 ? 'student' : 'students'}`
    setPlacement(target
      ? { title: `Move ${count}`, records, groupId: target.id, heading: `To ${target.name}` }
      : { title: `Remove ${count}`, records, groupId: null, heading: `From ${groupLabel(group)}` })
  }
  const remaining = group.capacity ? group.capacity - group.active_students : null

  const header = (
    <View style={styles.header}>
      <Card padded>
        <View style={styles.line}>
          <Text variant="title">{group.capacity ? `${group.active_students} / ${group.capacity} students` : enrollment(group)}</Text>
          <Text variant="small" color={theme.muted}>
            {remaining === null ? 'No capacity limit' : remaining >= 0 ? `${remaining} ${remaining === 1 ? 'place' : 'places'} left` : `${-remaining} over capacity`}
          </Text>
        </View>
        {group.capacity ? (
          <View style={[styles.meter, { backgroundColor: theme.fill }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <View style={{ width: `${Math.min(100, (group.active_students / group.capacity) * 100)}%`, height: '100%', borderRadius: 3, backgroundColor: remaining !== null && remaining < 0 ? theme.danger : theme.accent }} />
          </View>
        ) : null}
        <Text variant="small" color={theme.muted} style={styles.facts}>{[group.level_name, group.track_name ?? 'All tracks'].join(' · ')}</Text>
      </Card>
      {canManage && !selecting && (
        <View style={styles.actions}>
          <View style={styles.flex}><PrimaryButton title="Add students" onPress={() => setAdding(true)} /></View>
          <View style={styles.flex}><SecondaryButton title="Move students" onPress={() => startSelecting()} /></View>
        </View>
      )}
      {schedules.length > 0 && (
        <>
          <SectionTitle gap={12} title="Schedule" />
          <Tile>
            {schedules.map(([scheduleId, title]) => {
              const meetings = group.meetings.filter((m) => m.schedule_id === scheduleId)
              const when = meetings.map((m) => `${m.weekday ? WEEKDAYS_SHORT[m.weekday - 1] : shortDate(m.occurs_on!)} ${hm(m.starts_at)}–${hm(m.ends_at)}`).join(', ')
              const live = liveSchedules.has(scheduleId)
              return <Row key={scheduleId} title={title} detail={when} trailing={live ? <LiveBadge /> : null} onPress={() => onOpenSchedule(scheduleId, title)}
                label={[title, live ? 'Live' : null, when].filter(Boolean).join(', ')} />
            })}
          </Tile>
        </>
      )}
      <SectionTitle gap={12} title="Students" detail={String(students.length)} />
      {students.length > 0 && <SearchField value={search} onChange={setSearch} label="Name or student code" />}
      {model.state.kind === 'failed' && <Notice icon="wifi-off-01" title="Couldn't refresh this group" action="Retry" onAction={() => void model.load()} />}
    </View>
  )

  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title={groupLabel(group)}
        leading={selecting ? { title: 'Done', role: 'cancel', onPress: stopSelecting } : undefined}
        trailing={canManage && !selecting && group.updated_at ? { title: 'Edit group', icon: 'hugeicons-pencil-edit-02', onPress: onEdit } : undefined} />
      <FlatList
        data={visible}
        keyExtractor={(s) => s.id}
        ListHeaderComponent={header}
        ListEmptyComponent={<Empty text={students.length ? 'No matching students' : 'No students'} />}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: bottom + (selecting ? 110 : 24) }}
        refreshControl={<RefreshControl {...refresh} />}
        renderItem={({ item, index }) => {
          const checked = selected.has(item.id)
          const detailText = [item.code ? `#${item.code}` : null, item.participation_type === 'online_only' ? 'Online' : null].filter(Boolean).join(' · ') || null
          return (
            <View style={[styles.student, { backgroundColor: theme.card, borderColor: theme.border }, index === 0 && styles.first, index === visible.length - 1 && styles.last]}>
              {index > 0 && <View style={[styles.hairline, { backgroundColor: theme.border }]} />}
              {selecting ? (
                <Pressable accessibilityRole="checkbox" accessibilityState={{ checked }} accessibilityLabel={[item.name, detailText].filter(Boolean).join(', ')}
                  onPress={() => toggle(item.id)} style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.fill }]}>
                  <FeatureIcon name={checked ? 'checkmark-square-02' : 'square'} size={24} color={checked ? theme.accentText : theme.muted} />
                  <View style={styles.flex}>
                    <Text variant="title" numberOfLines={2}>{item.name}</Text>
                    {!!detailText && <Text variant="small" color={theme.muted}>{detailText}</Text>}
                  </View>
                </Pressable>
              ) : (
                <Pressable disabled={!canManage && !onOpenStudent} onPress={onOpenStudent ? () => onOpenStudent(item) : undefined}
                  onLongPress={canManage ? () => startSelecting(item.id) : undefined}
                  accessibilityRole={onOpenStudent ? 'button' : undefined} accessibilityLabel={[item.name, detailText].filter(Boolean).join(', ')}
                  accessibilityActions={canManage ? [{ name: 'longpress', label: 'Select to move' }] : undefined}
                  onAccessibilityAction={(e) => e.nativeEvent.actionName === 'longpress' && startSelecting(item.id)}
                  style={({ pressed }) => [styles.row, pressed && onOpenStudent && { backgroundColor: theme.fill }]}>
                  <View style={[styles.initials, { backgroundColor: theme.soft }]}><Text variant="label" allowFontScaling={false} color={theme.accentText}>{initials(item.name)}</Text></View>
                  <View style={styles.flex}>
                    <Text variant="title" numberOfLines={2}>{item.name}</Text>
                    {!!detailText && <Text variant="small" color={theme.muted}>{detailText}</Text>}
                  </View>
                  {onOpenStudent && <FeatureIcon name="chevron-right" size={16} color={theme.muted} />}
                </Pressable>
              )}
            </View>
          )
        }}
      />
      {selecting && (
        <View style={[styles.bar, { backgroundColor: theme.card, borderColor: theme.border, bottom: bottom + 12 }]}>
          <Text variant="callout" style={styles.flex}>{selected.size ? `${selected.size} selected` : 'Select students'}</Text>
          {members.state === 'loading' ? <Pending label="Loading" /> : selected.size > 0 && (
            <platform.PillMenu title="Move to" accessibilityLabel={`Move ${selected.size} selected ${selected.size === 1 ? 'student' : 'students'} to`}
              items={[...destinations.map((g) => ({ key: g.id, title: groupLabel(g), onPress: () => move({ id: g.id, name: groupLabel(g) }) })),
                { key: 'none', divider: true as const }, { key: 'remove', title: 'Remove from group', destructive: true, onPress: () => move(null) }]} />
          )}
        </View>
      )}
      <platform.Sheet visible={adding} onDismiss={() => setAdding(false)}>
        {adding && <AddStudents context={context} deps={deps} group={group} members={students} platform={platform} onClose={() => setAdding(false)}
          onReview={(records) => { setAdding(false); setPlacement({ title: `Add ${records.length} ${records.length === 1 ? 'student' : 'students'}`, records, groupId: group.id, heading: `To ${groupLabel(group)}` }) }} />}
      </platform.Sheet>
      <platform.Sheet visible={!!placement} onDismiss={() => setPlacement(null)}>
        {placement && <PlacementReview context={context} deps={deps} placement={placement} platform={platform}
          onClose={() => setPlacement(null)} onDone={() => { setPlacement(null); stopSelecting(); groupEvents.emit() }} />}
      </platform.Sheet>
    </View>
  )
}

/** Search the group's grade and pick students to add. Students already in the group are not offered. */
function AddStudents({ context, deps, group, members, platform, onClose, onReview }: {
  context: AcademyContext; deps: TeachingDeps; group: GroupDetail['group']; members: readonly GroupStudent[]
  platform: Pick<SessionsPlatform, 'Header'>; onClose: () => void; onReview: (records: { id: string; version: number }[]) => void
}) {
  const theme = useTheme()
  const [directory] = useState(() => new StudentDirectory(context, deps))
  useModel(directory)
  const [search, setSearch] = useState('')
  const [picked, setPicked] = useState<ReadonlyMap<string, StudentRow>>(new Map())
  useEffect(() => {
    const timer = setTimeout(() => void directory.load({ search, level: group.level_id }), search ? 300 : 0)
    return () => clearTimeout(timer)
  }, [directory, search, group.level_id])
  const inGroup = new Set(members.map((m) => m.id))
  const rows = directory.rows.filter((row) => !inGroup.has(row.id) && row.primary_group_id !== group.id)
  const toggle = (row: StudentRow) => setPicked((current) => { const next = new Map(current); if (next.has(row.id)) next.delete(row.id); else next.set(row.id, row); return next })
  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title="Add students" leading={{ title: 'Cancel', role: 'cancel', onPress: onClose }}
        trailing={{ title: picked.size ? `Review ${picked.size}` : 'Review', role: 'confirm', disabled: !picked.size, onPress: () => onReview([...picked.values()].map((r) => ({ id: r.id, version: r.version }))) }} />
      <View style={styles.sheetSearch}><SearchField value={search} onChange={setSearch} label="Name or student code" /></View>
      {directory.state === 'failed' ? <Notice icon="cloud-off" title="Couldn't load students" detail={directory.message} action="Retry" onAction={() => void directory.load({ search, level: group.level_id })} />
        : directory.state === 'loading' && !directory.rows.length ? <Pending label="Loading students" />
          : (
            <FlatList data={rows} keyExtractor={(r) => r.id} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.sheetList}
              ListEmptyComponent={<Empty text={search ? 'No matching students' : 'No other students in this grade'} />}
              renderItem={({ item }) => {
                const checked = picked.has(item.id)
                const where = [item.track_name, item.group_name].filter(Boolean).join(' · ')
                return (
                  <Pressable accessibilityRole="checkbox" accessibilityState={{ checked }} accessibilityLabel={[item.full_name, where].filter(Boolean).join(', ')} onPress={() => toggle(item)}
                    style={({ pressed }) => [styles.row, styles.pickRow, { borderColor: theme.border, backgroundColor: pressed ? theme.fill : theme.card }]}>
                    <FeatureIcon name={checked ? 'checkmark-square-02' : 'square'} size={24} color={checked ? theme.accentText : theme.muted} />
                    <View style={styles.flex}>
                      <Text variant="title" numberOfLines={2}>{item.full_name}</Text>
                      {!!where && <Text variant="small" color={theme.muted}>{where}</Text>}
                    </View>
                  </Pressable>
                )
              }} />
          )}
    </View>
  )
}

/** Fresh preview of a placement, its conflicts, and the explicit confirmation. Nothing is written before Confirm. */
function PlacementReview({ context, deps, placement, platform, onClose, onDone }: {
  context: AcademyContext; deps: TeachingDeps; placement: Placement; platform: Pick<SessionsPlatform, 'Header'>; onClose: () => void; onDone: () => void
}) {
  const theme = useTheme()
  const [commands] = useState(() => new GroupCommands(context, deps))
  useModel(commands)
  const [year] = useState(() => new StudentDirectory(context, deps))
  const [preview, setPreview] = useState<GroupChangePreview | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [records, setRecords] = useState(placement.records)
  const removing = placement.groupId === null
  const outcome = (changes: boolean) => (changes ? (removing ? 'Will leave' : 'Will move') : (removing ? 'Not in a group' : 'Already there'))
  const load = async (target = records) => {
    setMessage(null)
    setPreview(null)
    if (!target.length) return setMessage('None of the selected students can be moved.')
    if (!year.academicYearId) await year.load({}, { size: 15 })
    // A failed read is not "no open year": report it with its own retry.
    if (year.state === 'failed') return setMessage(year.message ?? "Couldn't load the academic year.")
    if (!year.academicYearId) return setMessage('No open academic year.')
    const result = await commands.preview(year.academicYearId, target, placement.groupId)
    if (result.ok) setPreview(result.preview)
    else setMessage(result.message)
  }
  useEffect(() => void load(), [])
  const blocked = preview ? problemSummary(preview.problems) : null
  const confirm = async () => {
    if (!preview || blocked || !year.academicYearId) return
    const outcome = await commands.move(year.academicYearId, records, placement.groupId)
    if (!outcome) return
    if (outcome.ok) return onDone()
    setMessage(outcome.message)
    void load()
  }
  // Drop the blocked students (and take the fresh versions of the rest) for another review.
  const keepEligible = () => {
    if (!preview) return
    const next = preview.rows.filter((row) => !row.problem && row.version !== null).map((row) => ({ id: row.id, version: row.version! }))
    setRecords(next)
    void load(next)
  }
  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title={placement.title} leading={{ title: 'Cancel', role: 'cancel', onPress: onClose, disabled: commands.busy }}
        trailing={{ title: 'Confirm', role: 'confirm', busy: commands.busy, disabled: !preview || !!blocked || !preview.changed || commands.busy || !records.length, onPress: () => void confirm() }} />
      <FlatList
        data={preview?.rows ?? []}
        keyExtractor={(row) => row.id}
        contentContainerStyle={styles.sheetList}
        ListHeaderComponent={(
          <View style={styles.reviewHead}>
            <Text variant="section">{placement.heading}</Text>
            {preview && <Text variant="small" color={theme.muted}>{removing ? `${preview.changed} will leave · ${preview.unchanged} not in a group` : `${preview.changed} will move · ${preview.unchanged} already there`}</Text>}
            {message && <Notice icon="alert-02" tone="warning" title={message} action={records.length ? 'Retry' : undefined} onAction={records.length ? () => void load() : undefined} />}
            {blocked && <Notice icon="alert-02" tone="warning" title="Some students can’t be moved" detail={blocked} action="Remove them" onAction={keepEligible} />}
            {!preview && !message && <Pending label="Checking students" />}
          </View>
        )}
        renderItem={({ item }) => (
          <View style={[styles.row, styles.pickRow, { borderColor: theme.border, backgroundColor: theme.card }]} accessible
            accessibilityLabel={[item.full_name ?? 'Missing student', item.current_group_name, item.problem ? 'Blocked' : outcome(item.changes)].filter(Boolean).join(', ')}>
            <View style={styles.flex}>
              <Text variant="title">{item.full_name ?? 'Missing student'}</Text>
              {item.current_group_name && <Text variant="small" color={theme.muted}>{`Now ${item.current_group_name}`}</Text>}
            </View>
            <Text variant="label" color={item.problem ? theme.danger : item.changes ? theme.accentText : theme.muted}>
              {item.problem ? PROBLEM_LABELS[item.problem] : outcome(item.changes)}
            </Text>
          </View>
        )}
      />
    </View>
  )
}

const PROBLEM_LABELS = { missing: 'Missing', stale: 'Changed', archived: 'Archived', incompatible: 'Other grade or track' } as const

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase()

const styles = StyleSheet.create({
  header: { paddingTop: 12, paddingBottom: 4, gap: 12 },
  line: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
  meter: { height: 6, borderRadius: 3, overflow: 'hidden', marginTop: 12 },
  facts: { marginTop: 10 },
  actions: { flexDirection: 'row', gap: 10 },
  flex: { flex: 1, minWidth: 0, gap: 2 },
  student: { overflow: 'hidden', borderLeftWidth: StyleSheet.hairlineWidth * 2, borderRightWidth: StyleSheet.hairlineWidth * 2 },
  first: { borderTopLeftRadius: 20, borderTopRightRadius: 20, borderTopWidth: StyleSheet.hairlineWidth * 2 },
  last: { borderBottomLeftRadius: 20, borderBottomRightRadius: 20, borderBottomWidth: StyleSheet.hairlineWidth * 2 },
  hairline: DIVIDER,
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: 60 },
  initials: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  bar: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 22, borderWidth: StyleSheet.hairlineWidth * 2 },
  sheetSearch: { padding: 16, paddingBottom: 8 },
  sheetList: { padding: 16, gap: 8 },
  pickRow: { borderRadius: 16, borderWidth: StyleSheet.hairlineWidth * 2 },
  reviewHead: { gap: 10, marginBottom: 8 },
})
