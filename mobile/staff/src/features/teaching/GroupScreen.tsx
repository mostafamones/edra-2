import { DIVIDER } from '../../design/divider.ts'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Animated, FlatList, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { BottomBarBlur, ScrollEdge, StatusBarBlur } from '../../platform/chrome/StatusBarBlur'
import { OVERLAY_BAR_EDGE_TRIM, pageBottomEdge, SHEET_BOTTOM_EDGE_BASE, SHEET_TOP_EDGE } from '../../platform/chrome/scrollEdgeLayout.ts'
import { useScrollTitle } from '../../chrome/PageTop.tsx'
import { NAV_INSET } from '../../navigation/ShellNav.tsx'
import { Bone, BoneLine, InlineBone, Notice, Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { GlassCapsule } from '../../platform/chrome/Controls'
import { shortLevel } from '../students/present.ts'
import { Initials, LevelBadge } from '../students/ui.tsx'
import type { AcademyContext } from '../sessions/port.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import { useRefresh } from '../sessions/screens/SessionsHomeScreen.tsx'
import type { GroupDetail, GroupsPage, GroupStudent, StudentRow } from './contract.ts'
import { GroupCommands, groupEvents, problemSummary, StudentDirectory } from './groupManagement.ts'
import { enrollment, groupLabel, matchStudent, meetingLine } from './groups.ts'
import { AcademyResource, type TeachingDeps } from './models.ts'
import { Empty, IconBadge, LiveBadge, LivePill, PlainBadge, Row, SearchField, SectionTitle, Tile } from './ui.tsx'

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

type Records = { id: string; version: number }[]

/**
 * managegroups.html: a group's enrollment against capacity, its schedules and its active roster, searchable by name or
 * code. Managers edit the group, add students from the grade, and select students (long press, or Move students) to
 * move them to another group or remove them from it. Each placement is checked against a fresh server preview before it
 * is sent; blocked students are reported, never overwritten. Removing from the group asks first.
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
  const [commands] = useState(() => new GroupCommands(context, deps))
  useModel(commands)
  const [year] = useState(() => new StudentDirectory(context, deps))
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
  const insets = useSafeAreaInsets()
  // iOS: the bar is transparent over the page (`overlayHeader`), and the safe area's top includes it.
  const overlayTop = Platform.OS === 'ios' ? insets.top : 0
  const scrollY = useRef(new Animated.Value(0)).current
  const onScroll = useMemo(() => Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true }), [scrollY])
  // Where the large name ends in the list header: once it passes under the bar, the bar's small title fades in.
  const [heroY, setHeroY] = useState(0)
  const [nameEnd, setNameEnd] = useState<number>()
  const end = nameEnd === undefined ? undefined : heroY + nameEnd
  const titleOpacity = useScrollTitle(scrollY, end === undefined ? undefined : end - 4)
  const detail = model.value
  const barTitle = useMemo(() => (
    <Animated.View style={{ opacity: titleOpacity }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Text variant="title" numberOfLines={1}>{detail?.group.name ?? name}</Text>
    </Animated.View>
  ), [titleOpacity, detail?.group.name, name])

  if (!detail) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.canvas }}>
        <platform.Header title={name} />
        {model.state.kind === 'failed' ? <Empty text={model.state.message} action="Retry" onAction={() => void model.load()} /> : <GroupDetailSkeleton top={overlayTop} />}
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
  const alert = (title: string, message?: string) => platform.present({ style: 'alert', title, message, actions: [{ title: 'OK' }] })
  const noun = (n: number) => `${n} ${n === 1 ? 'student' : 'students'}`
  /**
   * Places `records` in `groupId` (null removes them from their group): a fresh preview first, then the change itself.
   * Blocked students are reported with the option to place the rest. Resolves true once the server has the change.
   */
  const place = async (records: Records, groupId: string | null): Promise<boolean> => {
    const yearId = members.academicYearId ?? year.academicYearId ?? (await year.load({}, { size: 15 }), year.academicYearId)
    if (!yearId) { alert(year.state === 'failed' ? "Couldn't load the academic year" : 'No open academic year', year.message ?? undefined); return false }
    const checked = await commands.preview(yearId, records, groupId)
    if (!checked.ok) { alert("Couldn't check these students", checked.message); return false }
    const send = async (next: Records) => {
      const outcome = await commands.move(yearId, next, groupId)
      if (!outcome) return false
      if (!outcome.ok) { alert("Couldn't save the change", outcome.message); groupEvents.emit(); return false }
      groupEvents.emit()
      return true
    }
    const { preview } = checked
    const blocked = problemSummary(preview.problems)
    if (!blocked) return preview.changed ? send(records) : true
    const rest = preview.rows.filter((row) => !row.problem && row.version !== null).map((row) => ({ id: row.id, version: row.version! }))
    if (!rest.length) { alert(records.length === 1 ? 'This student can’t be moved' : 'These students can’t be moved', blocked); return false }
    return new Promise((resolve) => platform.present({
      style: 'alert', title: `${noun(records.length - rest.length)} can’t be moved`, message: blocked, onDismiss: () => resolve(false),
      actions: [{ title: 'Cancel', role: 'cancel', onPress: () => resolve(false) }, { title: `Continue with ${noun(rest.length)}`, onPress: () => void send(rest).then(resolve) }],
    }))
  }
  const selectedRecords = (): Records | null => {
    const versions = new Map(members.rows.map((row) => [row.id, row.version]))
    const records = [...selected].flatMap((id) => (versions.has(id) ? [{ id, version: versions.get(id)! }] : []))
    if (records.length === selected.size) return records
    alert('Couldn’t read these students', 'Pull to refresh the group and select them again.')
    return null
  }
  const moveTo = async (target: string) => {
    const records = selectedRecords()
    if (records && await place(records, target)) stopSelecting()
  }
  const removeSelected = () => {
    const records = selectedRecords()
    if (!records) return
    platform.present({
      style: 'actionSheet', title: `Remove ${noun(records.length)} from ${groupLabel(group)}?`,
      actions: [{ title: 'Remove from group', role: 'destructive', onPress: () => void place(records, null).then((done) => done && stopSelecting()) }],
    })
  }
  const remaining = group.capacity ? group.capacity - group.active_students : null
  const over = remaining !== null && remaining < 0
  const live = schedules.some(([id]) => liveSchedules.has(id))
  const seats = group.capacity
    ? `${group.active_students} of ${group.capacity} students · ${over ? `${-remaining!} over` : `${remaining} ${remaining === 1 ? 'place' : 'places'} left`}`
    : enrollment(group)

  const header = (
    <View style={styles.header}>
      <View style={styles.hero} onLayout={(e) => setHeroY(e.nativeEvent.layout.y)} accessible accessibilityRole="header"
        accessibilityLabel={[group.name, group.level_name, group.track_name, live && 'Live now', seats].filter(Boolean).join(', ')}>
        <View style={[styles.mark, { backgroundColor: theme.fill }]}>
          <FeatureIcon name="user-group" size={38} color={theme.muted} />
        </View>
        <Text variant="pageTitle" numberOfLines={2} style={styles.name} onLayout={(e) => setNameEnd(e.nativeEvent.layout.y + e.nativeEvent.layout.height)}>{group.name}</Text>
        <View style={styles.facts}>
          {live && <LivePill />}
          <LevelBadge name={shortLevel(group.level_name)} />
          {group.track_name ? <IconBadge icon="git-branch" text={group.track_name} label={`Track ${group.track_name}`} /> : <PlainBadge text="All tracks" />}
        </View>
        {group.capacity ? (
          <View style={[styles.meter, { backgroundColor: theme.fill }]}>
            <View style={{ width: `${Math.min(100, (group.active_students / group.capacity) * 100)}%`, height: '100%', borderRadius: 2, backgroundColor: over ? theme.danger : theme.accent }} />
          </View>
        ) : null}
      </View>
      {canManage && !selecting && (
        <View style={styles.actions}>
          <GroupAction title="Add" icon="user-add-01" label="Add students" onPress={() => setAdding(true)} />
          {students.length > 0 && <GroupAction title="Move" icon="arrow-right-double" label="Move students" onPress={() => startSelecting()} />}
          {!!group.updated_at && <GroupAction title="Edit" icon="pencil-edit-02" label="Edit group" onPress={onEdit} />}
        </View>
      )}
      {model.state.kind === 'failed' && <Notice icon="wifi-off-01" title="Couldn't refresh this group" action="Retry" onAction={() => void model.load()} />}
      {schedules.length > 0 && (
        <View>
          <SectionTitle top={10} title={schedules.length === 1 ? 'Schedule' : 'Schedules'} />
          <Tile>
            {schedules.map(([scheduleId, title]) => {
              const when = meetingLine(group.meetings.filter((m) => m.schedule_id === scheduleId))
              const isLive = liveSchedules.has(scheduleId)
              return (
                <Row key={scheduleId} title={title} onPress={() => onOpenSchedule(scheduleId, title)}
                  meta={(
                    <View style={styles.slots}>
                      {isLive && <LiveBadge />}
                      <Text variant="small" numberOfLines={1} color={theme.muted} style={styles.flex}>{when}</Text>
                    </View>
                  )}
                  label={[title, isLive && 'Live now', when].filter(Boolean).join(', ')} />
              )
            })}
          </Tile>
        </View>
      )}
      <View style={styles.studentsHead}>
        <SectionTitle top={10} title="Students" detail={students.length ? String(students.length) : undefined} />
        {students.length > SEARCH_FROM && <View style={styles.search}><SearchField glass value={search} onChange={setSearch} label="Name or student code" /></View>}
      </View>
    </View>
  )

  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title="" titleView={barTitle}
        leading={selecting ? { title: 'Done', role: 'cancel', onPress: stopSelecting } : undefined} />
      <Animated.FlatList
        data={visible}
        keyExtractor={(s) => s.id}
        ListHeaderComponent={header}
        ListEmptyComponent={<Empty text={students.length ? 'No matching students' : 'No students'} />}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: overlayTop, paddingBottom: bottom + (selecting ? 110 : 24) }}
        scrollIndicatorInsets={{ top: overlayTop }}
        onScroll={onScroll}
        scrollEventThrottle={16}
        refreshControl={<RefreshControl {...refresh} progressViewOffset={overlayTop} />}
        renderItem={({ item, index }) => {
          const checked = selected.has(item.id)
          const online = item.participation_type === 'online_only'
          const name = [item.name, item.code ? `code ${item.code}` : null, online ? 'Online' : null].filter(Boolean).join(', ')
          const first = index === 0
          const last = index === visible.length - 1
          return (
            <View style={[styles.student, { backgroundColor: theme.card, borderColor: theme.border }, first && styles.first, last && styles.last]}>
              {!first && <View style={[styles.hairline, { backgroundColor: theme.border }]} />}
              <Pressable disabled={!selecting && !canManage && !onOpenStudent}
                onPress={selecting ? () => toggle(item.id) : onOpenStudent ? () => onOpenStudent(item) : undefined}
                onLongPress={canManage && !selecting ? () => startSelecting(item.id) : undefined}
                accessibilityRole={selecting ? 'checkbox' : onOpenStudent ? 'button' : undefined}
                accessibilityState={selecting ? { checked } : undefined} accessibilityLabel={name}
                accessibilityActions={canManage && !selecting ? [{ name: 'longpress', label: 'Select to move' }] : undefined}
                onAccessibilityAction={(e) => e.nativeEvent.actionName === 'longpress' && startSelecting(item.id)}
                style={({ pressed }) => [styles.row, pressed && (selecting || onOpenStudent) && { backgroundColor: theme.fill }]}>
                <Initials name={item.name} size={42} />
                <View style={styles.text}>
                  <Text variant="title" numberOfLines={1}>{item.name}</Text>
                  {(item.code || online) && (
                    <View style={styles.badges}>
                      {!!item.code && <PlainBadge text={`#${item.code}`} />}
                      {online && <PlainBadge text="Online" />}
                    </View>
                  )}
                </View>
                {selecting
                  ? <FeatureIcon name={checked ? 'checkmark-circle-02' : 'circle'} size={24} color={checked ? theme.accentText : theme.muted} />
                  : onOpenStudent && <FeatureIcon name="chevron-right" size={16} color={theme.muted} />}
              </Pressable>
            </View>
          )
        }}
      />
      {/* Soft scroll edges under the transparent bar and at the page's bottom (taller only while the bulk bar shows). */}
      <StatusBarBlur extra={-OVERLAY_BAR_EDGE_TRIM} />
      <BottomBarBlur height={selecting ? pageBottomEdge(insets.bottom, 120) : pageBottomEdge(insets.bottom)} />
      {selecting && (
        <View style={[styles.selectBar, { bottom: bottom - 6 }]} pointerEvents="box-none">
          <GlassCapsule style={styles.selectCapsule}>
            {/* The count is centred on the whole bar, whatever the two sides hold. */}
            <View style={styles.selectCenter} pointerEvents="none">
              <Text variant="title" style={styles.tabular}>{selected.size ? `${selected.size} selected` : 'Select students'}</Text>
            </View>
            <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setSelected(selected.size === visible.length ? new Set() : new Set(visible.map((s) => s.id)))}
              style={({ pressed }) => pressed && { opacity: 0.6 }}>
              <Text variant="callout" color={theme.accentText}>{selected.size && selected.size === visible.length ? 'Deselect all' : 'Select all'}</Text>
            </Pressable>
            {/* While the roster versions load (or a change saves) a pill-sized placeholder holds the trigger's place; a
                full skeleton here stretched the glass bar into a tall blob. */}
            {selected.size === 0 ? null : members.state === 'loading' || commands.busy ? (
              <View style={styles.selectTrailing}><InlineBone width={96} height={32} radius={16} label={commands.busy ? 'Saving' : 'Loading'} /></View>
            ) : (
              <View style={styles.selectTrailing}><platform.PillMenu fitTitles title="Move to" accessibilityLabel={`Move ${selected.size} selected ${selected.size === 1 ? 'student' : 'students'} to`}
                items={[...destinations.map((g) => ({ key: g.id, title: groupLabel(g), onPress: () => void moveTo(g.id) })),
                  { key: 'none', divider: true as const }, { key: 'remove', title: 'Remove from group', destructive: true, onPress: removeSelected }]} /></View>
            )}
          </GlassCapsule>
        </View>
      )}
      <platform.Sheet visible={adding} onDismiss={() => setAdding(false)}>
        {adding && <AddStudents context={context} deps={deps} group={group} members={students} platform={platform} busy={commands.busy} onClose={() => setAdding(false)}
          onAdd={async (records) => { if (await place(records, group.id)) setAdding(false) }} />}
      </platform.Sheet>
    </View>
  )
}
/**
 * Search the group's grade and tick students to add; Add places them straight away (the preview check runs first and
 * only speaks up when something blocks). Students already in the group are not offered.
 */
function AddStudents({ context, deps, group, members, platform, busy, onClose, onAdd }: {
  context: AcademyContext; deps: TeachingDeps; group: GroupDetail['group']; members: readonly GroupStudent[]
  platform: Pick<SessionsPlatform, 'Header' | 'PillMenu'>; busy: boolean; onClose: () => void; onAdd: (records: Records) => void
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
  const offered = directory.rows.filter((row) => !inGroup.has(row.id) && row.primary_group_id !== group.id)
  // Filters over the offered students: where they are now (no group or another group), their track (only when this group
  // takes every track) and how they attend. Each menu shows only when it has a real choice.
  const [where, setWhere] = useState<string | null>(null)
  const [track, setTrack] = useState<string | null>(null)
  const [attendance, setAttendance] = useState<string | null>(null)
  const byName = (a: readonly [string, string], b: readonly [string, string]) => a[1].localeCompare(b[1], undefined, { numeric: true })
  const placements = [...new Map(offered.flatMap((row) => (row.primary_group_id ? [[row.primary_group_id, row.group_name ?? 'Group'] as const] : []))).entries()].sort(byName)
  const ungrouped = offered.some((row) => !row.primary_group_id)
  const tracks = group.track_id ? [] : [...new Map(offered.flatMap((row) => (row.track_id ? [[row.track_id, row.track_name ?? 'Track'] as const] : []))).entries()].sort(byName)
  const modes = new Set(offered.map((row) => (row.participation_type === 'online_only' ? 'online_only' : 'in_person')))
  const rows = offered.filter((row) => (where === null || (row.primary_group_id ?? NO_GROUP) === where)
    && (track === null || row.track_id === track)
    && (attendance === null || (row.participation_type === 'online_only' ? 'online_only' : 'in_person') === attendance))
  const filtered = where !== null || track !== null || attendance !== null
  const groupTitle = where === null ? 'All groups' : where === NO_GROUP ? 'No group' : placements.find(([id]) => id === where)?.[1] ?? 'Group'
  const trackTitle = track === null ? 'All tracks' : tracks.find(([id]) => id === track)?.[1] ?? 'Track'
  const attendanceTitle = attendance === null ? 'Any attendance' : attendance === 'online_only' ? 'Online' : 'In person'
  const showGroups = placements.length + (ungrouped ? 1 : 0) > 1 || where !== null
  const showTracks = tracks.length > 1 || track !== null
  const showAttendance = modes.size > 1 || attendance !== null
  const toggle = (row: StudentRow) => setPicked((current) => { const next = new Map(current); if (next.has(row.id)) next.delete(row.id); else next.set(row.id, row); return next })
  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title="Add students" leading={{ title: 'Cancel', role: 'cancel', disabled: busy, onPress: onClose }}
        trailing={{ title: picked.size ? `Add ${picked.size}` : 'Add', role: 'confirm', busy, disabled: !picked.size || busy,
          onPress: () => onAdd([...picked.values()].map((r) => ({ id: r.id, version: r.version }))) }} />
      <View style={styles.sheetSearch}><SearchField glass value={search} onChange={setSearch} label="Name or student code" /></View>
      {(showGroups || showTracks || showAttendance) && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={styles.chipRow} contentContainerStyle={styles.chips}>
          {showGroups && (
            <platform.PillMenu fitTitles title={groupTitle} icon="hugeicons-user-group" accessibilityLabel={`Current group, ${groupTitle}`}
              items={[{ key: 'all', title: 'All groups', checked: where === null, onPress: () => setWhere(null) },
                ...(ungrouped ? [{ key: NO_GROUP, title: 'No group', checked: where === NO_GROUP, onPress: () => setWhere(NO_GROUP) }] : []),
                ...placements.map(([id, title]) => ({ key: id, title, checked: where === id, onPress: () => setWhere(id) }))]} />
          )}
          {showTracks && (
            <platform.PillMenu fitTitles title={trackTitle} icon="hugeicons-git-branch" accessibilityLabel={`Track, ${trackTitle}`}
              items={[{ key: 'all', title: 'All tracks', checked: track === null, onPress: () => setTrack(null) },
                ...tracks.map(([id, title]) => ({ key: id, title, checked: track === id, onPress: () => setTrack(id) }))]} />
          )}
          {showAttendance && (
            <platform.PillMenu fitTitles title={attendanceTitle} accessibilityLabel={`Attendance, ${attendanceTitle}`}
              items={[{ key: 'all', title: 'Any attendance', checked: attendance === null, onPress: () => setAttendance(null) },
                { key: 'in_person', title: 'In person', checked: attendance === 'in_person', onPress: () => setAttendance('in_person') },
                { key: 'online_only', title: 'Online', checked: attendance === 'online_only', onPress: () => setAttendance('online_only') }]} />
          )}
        </ScrollView>
      )}
      {directory.state === 'failed' ? <Notice icon="cloud-off" title="Couldn't load students" detail={directory.message} action="Retry" onAction={() => void directory.load({ search, level: group.level_id })} />
        : directory.state === 'loading' && !directory.rows.length ? <AddStudentsSkeleton />
          : (
            <View style={styles.flex}>
            <FlatList data={rows} keyExtractor={(r) => r.id} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={styles.sheetList}
              ListEmptyComponent={<Empty text={search || filtered ? 'No matching students' : 'No other students in this grade'} />}
              renderItem={({ item, index }) => {
                const checked = picked.has(item.id)
                const online = item.participation_type === 'online_only'
                const spoken = [item.group_name ?? 'No group', item.track_name && `Track ${item.track_name}`, online && 'Online'].filter(Boolean).join(', ')
                const first = index === 0
                return (
                  <View style={[styles.student, { backgroundColor: theme.card, borderColor: theme.border }, first && styles.first, index === rows.length - 1 && styles.last]}>
                    {!first && <View style={[styles.hairline, { backgroundColor: theme.border }]} />}
                    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked, disabled: busy }} accessibilityLabel={`${item.full_name}, ${spoken}`}
                      disabled={busy} onPress={() => toggle(item)} style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.fill }]}>
                      <Initials name={item.full_name} size={42} />
                      <View style={styles.text}>
                        <Text variant="title" numberOfLines={1}>{item.full_name}</Text>
                        <View style={styles.badges}>
                          <PlainBadge text={item.group_name ?? 'No group'} />
                          {!!item.track_name && !group.track_id && <IconBadge icon="git-branch" text={item.track_name} />}
                          {online && <PlainBadge text="Online" />}
                        </View>
                      </View>
                      <FeatureIcon name={checked ? 'checkmark-circle-02' : 'circle'} size={24} color={checked ? theme.accentText : theme.muted} />
                    </Pressable>
                  </View>
                )
              }} />
              {/* Soft scroll edges: rows fade out under the filters and at the sheet's bottom. */}
              <ScrollEdge edge="top" height={SHEET_TOP_EDGE} underBar={false} />
              <ScrollEdge edge="bottom" height={SHEET_BOTTOM_EDGE_BASE} />
            </View>
          )}
    </View>
  )
}

/** The Add sheet's "No group" chip key. */
const NO_GROUP = '__none__'

/** Rosters this long get a search field. */
const SEARCH_FROM = 8

/** A quick action under the group's identity, drawn like the student profile's: the icon over a short label. */
function GroupAction({ title, icon, label, onPress }: { title: string; icon: string; label: string; onPress: () => void }) {
  const theme = useTheme()
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
      style={({ pressed }) => [styles.action, { backgroundColor: theme.card, borderColor: theme.border }, pressed && { backgroundColor: theme.fill }]}>
      <FeatureIcon name={icon} size={22} color={theme.text} />
      <Text variant="label" color={theme.text} numberOfLines={1}>{title}</Text>
    </Pressable>
  )
}

/** Matches GroupScreen's hero mark, name, badges, meter, schedules tile, and roster rows. */
function GroupDetailSkeleton({ top }: { top: number }) {
  const theme = useTheme()
  return (
    <View accessible accessibilityLabel="Loading group" style={[styles.skeletonDetail, { paddingTop: top }]}>
      <View style={styles.hero}>
        <Bone style={styles.mark} />
        <BoneLine height={32} size={20} width="52%" />
        <View style={styles.facts}>
          <Bone style={styles.skeletonBadge} />
          <Bone style={styles.skeletonBadgeWide} />
        </View>
        <Bone style={styles.skeletonMeter} />
      </View>
      <BoneLine height={22} size={14} width={96} />
      <Tile>
        <View style={styles.skeletonScheduleRow}>
          <BoneLine height={20} size={14} width="62%" />
          <BoneLine height={16} size={11} width="44%" />
        </View>
      </Tile>
      <BoneLine height={22} size={14} width={86} />
      <View style={[styles.skeletonList, { backgroundColor: theme.card, borderColor: theme.border }]}>
        {(['58%', '46%', '68%'] as const).map((w, i) => (
          <View key={i}>
            {i > 0 && <View style={[styles.hairline, { backgroundColor: theme.border }]} />}
            <View style={styles.row}>
              <Bone style={styles.skeletonAvatar} />
              <View style={styles.text}>
                <BoneLine height={20} size={14} width={w} />
                <Bone style={styles.skeletonBadge} />
              </View>
            </View>
          </View>
        ))}
      </View>
    </View>
  )
}

/** Matches AddStudents sheet's grouped candidate rows with 42pt initials, name, badges, and trailing circle. */
function AddStudentsSkeleton() {
  const theme = useTheme()
  return (
    <View accessible accessibilityLabel="Loading students" style={styles.sheetList}>
      <View style={[styles.skeletonList, { backgroundColor: theme.card, borderColor: theme.border }]}>
        {(['64%', '50%', '72%', '56%', '60%'] as const).map((w, i) => (
          <View key={i}>
            {i > 0 && <View style={[styles.hairline, { backgroundColor: theme.border }]} />}
            <View style={styles.row}>
              <Bone style={styles.skeletonAvatar} />
              <View style={styles.text}>
                <BoneLine height={20} size={14} width={w} />
                <View style={styles.badges}>
                  <Bone style={styles.skeletonBadgeWide} />
                  <Bone style={styles.skeletonBadge} />
                </View>
              </View>
              <Bone style={styles.skeletonCheck} />
            </View>
          </View>
        ))}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  header: { paddingTop: 4, paddingBottom: 2, gap: 12 },
  hero: { alignItems: 'center', gap: 10, paddingBottom: 6 },
  mark: { width: 88, height: 88, borderRadius: 44, alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 26, lineHeight: 32, textAlign: 'center', marginTop: 4 },
  facts: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', gap: 6 },
  tabular: { fontVariant: ['tabular-nums'] },
  meter: { width: 160, height: 4, borderRadius: 2, overflow: 'hidden' },
  actions: { flexDirection: 'row', gap: 8 },
  action: { flex: 1, minHeight: 64, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth * 2, alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 6, paddingVertical: 10 },
  slots: { flexDirection: 'row', alignItems: 'center', gap: 6, minWidth: 0 },
  studentsHead: { gap: 0 },
  search: { marginBottom: 10 },
  text: { flex: 1, minWidth: 0, gap: 5 },
  badges: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  flex: { flex: 1, minWidth: 0, gap: 2 },
  student: { overflow: 'hidden', borderLeftWidth: StyleSheet.hairlineWidth * 2, borderRightWidth: StyleSheet.hairlineWidth * 2 },
  first: { borderTopLeftRadius: 20, borderTopRightRadius: 20, borderTopWidth: StyleSheet.hairlineWidth * 2 },
  last: { borderBottomLeftRadius: 20, borderBottomRightRadius: 20, borderBottomWidth: StyleSheet.hairlineWidth * 2 },
  hairline: DIVIDER,
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: 66 },
  selectBar: { position: 'absolute', left: NAV_INSET, right: NAV_INSET },
  selectCapsule: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 52, paddingHorizontal: 20 },
  // The bar is 52pt tall and the pill 32pt: the same 10pt inset on its top, bottom and trailing side.
  selectTrailing: { alignSelf: 'center', marginRight: -10 },
  selectCenter: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center' },
  sheetSearch: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8 },
  chipRow: { flexGrow: 0 },
  chips: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingTop: 2, paddingBottom: 4 },
  sheetList: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 48 },
  skeletonDetail: { paddingHorizontal: 16, gap: 12 },
  skeletonBadge: { width: 54, height: 22, borderRadius: 11 },
  skeletonBadgeWide: { width: 78, height: 22, borderRadius: 11 },
  skeletonMeter: { width: 160, height: 4, borderRadius: 2 },
  skeletonScheduleRow: { paddingHorizontal: 16, paddingVertical: 12, gap: 4 },
  skeletonList: { borderRadius: 20, borderWidth: StyleSheet.hairlineWidth * 2, overflow: 'hidden' },
  skeletonAvatar: { width: 42, height: 42, borderRadius: 21 },
  skeletonCheck: { width: 24, height: 24, borderRadius: 12 },
})
