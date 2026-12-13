import { useEffect, useState } from 'react'
import { FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native'
import type { AcademyContext } from '../sessions/port.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import { useRefresh } from '../sessions/screens/SessionsHomeScreen.tsx'
import { useColors } from '../sessions/screens/theme.ts'
import type { GroupDetail, GroupStudent } from './contract.ts'
import { enrollment, groupLabel, matchStudent, shortDate } from './groups.ts'
import { AcademyResource, type TeachingDeps } from './models.ts'
import { useTeachingPalette } from './palette.ts'
import { Empty, hm, LiveBadge, Pending, Row, SearchField, SectionTitle, Tile, WEEKDAYS_SHORT } from './ui.tsx'

export type GroupScreenProps = Readonly<{
  context: AcademyContext
  deps: TeachingDeps
  groupId: string
  name: string
  liveSchedules: ReadonlySet<string>
  onOpenSchedule: (scheduleId: string, title: string) => void
  /**
   * Opens a student's record. Not passed until the companion has a student page (Students tab), so roster rows
   * stay plain rows rather than links to nothing.
   */
  onOpenStudent?: (student: GroupStudent) => void
  platform: Pick<SessionsPlatform, 'Header' | 'useBottomInset'>
}>

/** One group: enrollment, its schedules' meetings (opening the schedule) and its active roster, searchable by name or code. */
export function GroupScreen({ context, deps, groupId, name, liveSchedules, onOpenSchedule, onOpenStudent, platform }: GroupScreenProps) {
  const colors = useColors()
  const palette = useTeachingPalette()
  const [model] = useState(() => new AcademyResource<GroupDetail>(context, { ...deps, path: (c) => `api/v1/academies/${c.academyId}/groups/${groupId}` }))
  useModel(model)
  useEffect(() => void model.load(), [model])
  const [search, setSearch] = useState('')
  const refresh = useRefresh(() => model.load())
  const bottom = platform.useBottomInset()
  const detail = model.value

  if (!detail) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <platform.Header title={name} />
        {model.state.kind === 'failed' ? <Empty text={model.state.message} action="Retry" onAction={() => void model.load()} /> : <Pending label="Loading group" />}
      </View>
    )
  }
  const { group, students } = detail
  const visible = students.filter((s) => matchStudent(s, search))
  // One row per schedule: its meetings in a line.
  const schedules = [...new Map(group.meetings.map((m) => [m.schedule_id, m.schedule_title])).entries()]

  const header = (
    <View style={styles.header}>
      <Text style={[styles.facts, { color: colors.secondary }]}>
        {[group.level_name, group.track_name, enrollment(group), group.capacity ? null : 'No capacity limit'].filter(Boolean).join(' · ')}
      </Text>
      {schedules.length > 0 && (
        <>
          <SectionTitle title="Schedule" />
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
      <SectionTitle title="Students" detail={String(students.length)} />
      {students.length > 0 && <SearchField value={search} onChange={setSearch} label="Name or student code" />}
    </View>
  )

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <platform.Header title={groupLabel(group)} />
      <FlatList
        data={visible}
        keyExtractor={(s) => s.id}
        ListHeaderComponent={header}
        ListEmptyComponent={<Empty text={students.length ? 'No matching students' : 'No students'} />}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: bottom + 24 }}
        refreshControl={<RefreshControl {...refresh} />}
        renderItem={({ item, index }) => (
          <View style={[styles.student, { backgroundColor: colors.tile }, index === 0 && styles.first, index === visible.length - 1 && styles.last]}>
            {index > 0 && <View style={[styles.hairline, { backgroundColor: colors.separator }]} />}
            <Row title={item.name} detail={item.code ? `#${item.code}` : null} extra={item.participation_type === 'online_only' ? 'Online' : null}
              leading={<View style={[styles.initials, { backgroundColor: colors.fill }]}><Text allowFontScaling={false} style={[styles.initialsText, { color: palette.accent }]}>{initials(item.name)}</Text></View>}
              onPress={onOpenStudent ? () => onOpenStudent(item) : undefined} />
          </View>
        )}
      />
      {model.state.kind === 'failed' && <Text style={[styles.note, { color: colors.secondary }]}>Couldn't refresh this group.</Text>}
    </View>
  )
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase()

const styles = StyleSheet.create({
  header: { paddingTop: 12, paddingBottom: 4 },
  facts: { fontSize: 15, lineHeight: 20, marginHorizontal: 4 },
  student: { overflow: 'hidden' },
  first: { borderTopLeftRadius: 18, borderTopRightRadius: 18 },
  last: { borderBottomLeftRadius: 18, borderBottomRightRadius: 18 },
  hairline: { height: StyleSheet.hairlineWidth, marginLeft: 64 },
  initials: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  initialsText: { fontSize: 13, fontWeight: '600' },
  note: { textAlign: 'center', fontSize: 13, paddingVertical: 8 },
})
