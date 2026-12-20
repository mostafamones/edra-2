import { useState, type ReactNode } from 'react'
import { RefreshControl, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native'
import { Notice, Text } from '../../design/components.tsx'
import type { StartableSchedule } from '../sessions/contract.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import { useRefresh } from '../sessions/screens/SessionsHomeScreen.tsx'
import { useThemeColors as useColors } from '../../design/colors.ts'
import { DEFAULT_SCHEDULE_FILTER, isFiltered, scheduleDetail, scheduleRowLabel, scheduleSections, timing, type ScheduleFilter } from './schedules.ts'
import type { TimetableModel } from './timetable.ts'
import { Empty, LiveBadge, NewButton, Pending, Row, SearchField, SearchRow, SectionTitle, Tile } from './ui.tsx'

export type SchedulesViewProps = Readonly<{
  directory: TimetableModel
  liveSchedules: ReadonlySet<string>
  onOpen: (schedule: StartableSchedule) => void
  onCreate: () => void
  platform: Pick<SessionsPlatform, 'PillMenu' | 'useBottomInset'>
  header: ReactNode
}>

const KINDS = { all: 'All types', recurring: 'Weekly', one_off: 'One-off' } as const
const ATTENDANCE = { all: 'Any attendance', mandatory: 'Mandatory', optional: 'Optional' } as const
const STATUS = { active: 'Active', archived: 'Archived' } as const

/** Weekly and one-off schedules of the open year: search, status/type/grade/attendance filters, live state. */
export function SchedulesView({ directory, liveSchedules, onOpen, onCreate, platform, header }: SchedulesViewProps) {
  const colors = useColors()
  useModel(directory)
  const [filter, setFilter] = useState<ScheduleFilter>(DEFAULT_SCHEDULE_FILTER)
  const set = (patch: Partial<ScheduleFilter>) => setFilter((f) => ({ ...f, ...patch }))
  const refresh = useRefresh(() => directory.load())
  const bottom = platform.useBottomInset()
  const fontScale = Math.max(1, useWindowDimensions().fontScale)
  const weeklyWidth = Math.round(34 * fontScale)
  const oneOffWidth = Math.round(64 * fontScale)
  const schedules = directory.schedules
  const grades = [...new Map(schedules.filter((s) => s.level_id).map((s) => [s.level_id!, s.level_name ?? s.level_id!])).entries()]
  const gradeName = filter.grade ? grades.find(([id]) => id === filter.grade)?.[1] ?? 'Grade' : 'All grades'
  const sections = scheduleSections(schedules, filter)

  let body
  if (!schedules.length && directory.state.kind !== 'loaded') {
    body = directory.state.kind === 'failed'
      ? <Empty text={directory.state.message} action="Retry" onAction={() => void directory.load()} />
      : <Pending label="Loading schedules" />
  } else if (!directory.hasOpenYear) body = <Empty text="No open academic year" />
  else if (!sections.length) {
    body = isFiltered(filter) || filter.search
      ? <Empty text="No matching schedules" action="Clear filters" onAction={() => setFilter(DEFAULT_SCHEDULE_FILTER)} />
      : <Empty text="No schedules" />
  } else {
    body = sections.map((section) => (
      <View key={section.key}>
        <SectionTitle title={`${filter.status === 'archived' ? 'Archived · ' : ''}${section.title}`} detail={`${section.schedules.length}`} />
        <Tile>
          {section.schedules.map((s) => {
            const { when, lines, times } = timing(s)
            const live = liveSchedules.has(s.id) || s.live_session_id !== null
            return (
              <Row key={s.id} title={s.title}
                leading={(
                  <View style={[styles.when, { width: s.kind === 'recurring' ? weeklyWidth : oneOffWidth }]}>
                    {lines.map((line) => (
                      <Text key={line} numberOfLines={s.kind === 'recurring' ? 1 : 2} style={[styles.whenText, { color: colors.label }]}>
                        {line}
                      </Text>
                    ))}
                  </View>
                )}
                detail={scheduleDetail(s)}
                extra={[times, s.mandatory ? null : 'Optional'].filter(Boolean).join(' · ')}
                trailing={live ? <LiveBadge /> : null}
                label={scheduleRowLabel(s, { when, times, live })}
                onPress={() => onOpen(s)} />
            )
          })}
        </Tile>
      </View>
    ))
  }

  return (
    <ScrollView style={{ flex: 1 }} keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled"
      contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]} refreshControl={<RefreshControl {...refresh} />}>
      {header}
      <SearchRow action={directory.hasOpenYear ? <NewButton label="New schedule" onPress={onCreate} /> : null}>
        <SearchField value={filter.search} onChange={(search) => set({ search })} label="Search schedules" />
      </SearchRow>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.bleed} contentContainerStyle={styles.filters}>
        <platform.PillMenu title={STATUS[filter.status]} accessibilityLabel={`Status, ${STATUS[filter.status]}`}
          items={(Object.keys(STATUS) as ScheduleFilter['status'][]).map((k) => ({ key: k, title: STATUS[k], checked: filter.status === k, onPress: () => set({ status: k }) }))} />
        <platform.PillMenu title={KINDS[filter.kind]} accessibilityLabel={`Type, ${KINDS[filter.kind]}`}
          items={(Object.keys(KINDS) as ScheduleFilter['kind'][]).map((k) => ({ key: k, title: KINDS[k], checked: filter.kind === k, onPress: () => set({ kind: k }) }))} />
        {grades.length > 1 && (
          <platform.PillMenu title={gradeName} accessibilityLabel={`Grade, ${gradeName}`}
            items={[{ key: 'all', title: 'All grades', checked: !filter.grade, onPress: () => set({ grade: null }) },
              ...grades.map(([id, name]) => ({ key: id, title: name, checked: filter.grade === id, onPress: () => set({ grade: id }) }))]} />
        )}
        <platform.PillMenu title={ATTENDANCE[filter.attendance]} accessibilityLabel={`Attendance, ${ATTENDANCE[filter.attendance]}`}
          items={(Object.keys(ATTENDANCE) as ScheduleFilter['attendance'][]).map((k) => ({ key: k, title: ATTENDANCE[k], checked: filter.attendance === k, onPress: () => set({ attendance: k }) }))} />
      </ScrollView>
      {body}
      {directory.state.kind === 'failed' && schedules.length > 0 && (
        <Notice icon="wifi-off-01" title="Couldn't refresh schedules" detail={directory.state.message} action="Retry" onAction={() => void directory.load()} />
      )}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 16, paddingTop: 12, gap: 10 },
  bleed: { marginHorizontal: -16 },
  filters: { paddingHorizontal: 16, gap: 8, paddingVertical: 2 },
  when: { gap: 2 },
  whenText: { fontSize: 13, lineHeight: 17, fontWeight: '600', fontVariant: ['tabular-nums'], includeFontPadding: false },
  note: { textAlign: 'center', fontSize: 13, paddingVertical: 8 },
})
