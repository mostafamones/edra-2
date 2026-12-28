import { useState, type ReactNode } from 'react'
import { Animated, RefreshControl, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native'
import { PageTop, usePageScroll } from '../../chrome/PageTop.tsx'
import { Bone, BoneLine, Notice, Text } from '../../design/components.tsx'
import type { StartableSchedule } from '../sessions/contract.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import { useRefresh } from '../sessions/screens/SessionsHomeScreen.tsx'
import { useThemeColors as useColors } from '../../design/colors.ts'
import { SwipeLockProvider, SwipeRow, useSwipeScrollLock } from '../../platform/chrome/SwipeRow.tsx'
import { useTeachingPalette } from './palette.ts'
import { DEFAULT_SCHEDULE_FILTER, isFiltered, scheduleMeta, scheduleRowLabel, scheduleSections, timing, type ScheduleFilter } from './schedules.ts'
import type { TimetableModel } from './timetable.ts'
import { Empty, LiveBadge, Row, ScheduleMeta, SearchField, SectionTitle, Tile } from './ui.tsx'

export type SchedulesViewProps = Readonly<{
  directory: TimetableModel
  liveSchedules: ReadonlySet<string>
  onOpen: (schedule: StartableSchedule) => void
  /** Starts the schedule's session (confirming first), or opens its live one; from a row's swipe. */
  onStart?: (schedule: StartableSchedule) => void
  platform: Pick<SessionsPlatform, 'PillMenu' | 'useBottomInset'>
  header: ReactNode
}>

const KINDS = { all: 'All types', recurring: 'Weekly', one_off: 'One-off' } as const
const ATTENDANCE = { all: 'Any attendance', mandatory: 'Mandatory', optional: 'Optional' } as const
const STATUS = { active: 'Active', archived: 'Archived' } as const

/** Weekly and one-off schedules of the open year: search, status/type/grade/attendance filters, live state. */
export function SchedulesView({ directory, liveSchedules, onOpen, onStart, platform, header }: SchedulesViewProps) {
  const colors = useColors()
  const palette = useTeachingPalette()
  const swipeLock = useSwipeScrollLock()
  useModel(directory)
  const [filter, setFilter] = useState<ScheduleFilter>(DEFAULT_SCHEDULE_FILTER)
  const set = (patch: Partial<ScheduleFilter>) => setFilter((f) => ({ ...f, ...patch }))
  const refresh = useRefresh(() => directory.load())
  const bottom = platform.useBottomInset()
  const fontScale = Math.max(1, useWindowDimensions().fontScale)
  const weeklyWidth = Math.round(34 * fontScale)
  const schedules = directory.schedules
  const grades = [...new Map(schedules.filter((s) => s.level_id).map((s) => [s.level_id!, s.level_name ?? s.level_id!])).entries()]
  const gradeName = filter.grade ? grades.find(([id]) => id === filter.grade)?.[1] ?? 'Grade' : 'All grades'
  const sections = scheduleSections(schedules, filter)

  let body
  if (!schedules.length && directory.state.kind !== 'loaded') {
    body = directory.state.kind === 'failed'
      ? <Empty text={directory.state.message} action="Retry" onAction={() => void directory.load()} />
      : <SchedulesListSkeleton />
  } else if (!directory.hasOpenYear) body = <Empty text="No open academic year" />
  else if (!sections.length) {
    body = isFiltered(filter) || filter.search
      ? <Empty text="No matching schedules" action="Clear filters" onAction={() => setFilter(DEFAULT_SCHEDULE_FILTER)} />
      : <Empty text="No schedules" />
  } else {
    body = sections.map((section, index) => (
      <View key={section.key}>
        {/* Like Students: the first section sits tight under the filters. */}
        <SectionTitle top={index === 0 ? 0 : undefined} title={`${filter.status === 'archived' ? 'Archived · ' : ''}${section.title}`} detail={`${section.schedules.length}`} />
        <Tile>
          {section.schedules.map((s) => {
            const { when, lines, times } = timing(s)
            const live = liveSchedules.has(s.id) || s.live_session_id !== null
            const row = (
              <Row title={s.title}
                // Weekly rows keep their weekday column; a one-off's date moves to the meta line, so its title keeps the width.
                leading={s.kind === 'recurring' ? (
                  <View style={[styles.when, { width: weeklyWidth }]}>
                    {lines.map((line) => (
                      <Text key={line} numberOfLines={1} style={[styles.whenText, { color: colors.label }]}>{line}</Text>
                    ))}
                  </View>
                ) : undefined}
                meta={<ScheduleMeta {...scheduleMeta(s, times, s.kind === 'recurring' ? null : when)} />}
                trailing={live ? <LiveBadge /> : null}
                label={scheduleRowLabel(s, { when, times, live })}
                onPress={() => onOpen(s)} />
            )
            // Swiping right reveals Start (Open while live); it never starts on a long swipe by itself.
            return onStart && (s.can_start || live) ? (
              <SwipeRow key={s.id} background={colors.tile} fullSwipe={false}
                leading={[{ key: 'start', title: live ? 'Open' : 'Start', icon: 'play', color: palette.brand, onPress: () => onStart(s) }]}>
                {row}
              </SwipeRow>
            ) : <View key={s.id}>{row}</View>
          })}
        </Tile>
      </View>
    ))
  }

  const scroll = usePageScroll()
  return (
    <SwipeLockProvider value={swipeLock.lock}>
    <Animated.ScrollView style={{ flex: 1 }} scrollEnabled={swipeLock.scrollEnabled} keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled"
      onScroll={scroll.onScroll} scrollEventThrottle={scroll.scrollEventThrottle} {...scroll.inset}
      contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]} refreshControl={<RefreshControl {...refresh} />}>
      <PageTop inset={16} offsetTop={12} style={styles.pinned}>
      {header}
      <SearchField value={filter.search} onChange={(search) => set({ search })} label="Search schedules" />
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
      </PageTop>
      {body}
      {directory.state.kind === 'failed' && schedules.length > 0 && (
        <Notice icon="wifi-off-01" title="Couldn't refresh schedules" detail={directory.state.message} action="Retry" onAction={() => void directory.load()} />
      )}
    </Animated.ScrollView>
    </SwipeLockProvider>
  )
}

/** Matches SchedulesView sections: heading + count over grouped rows with weekday column and meta badges. */
function SchedulesListSkeleton() {
  return (
    <View accessible accessibilityLabel="Loading schedules" style={styles.skeletonSections}>
      {[3, 2].map((count, section) => (
        <View key={section} style={styles.skeletonSection}>
          <View style={styles.skeletonHeading}>
            <BoneLine height={22} size={15} width={section === 0 ? 112 : 84} />
            <BoneLine height={16} size={11} width={18} />
          </View>
          <Tile>
            {Array.from({ length: count }).map((_, i) => (
              <View key={i} style={styles.skeletonRow}>
                <View style={styles.skeletonDay}>
                  <BoneLine height={16} size={11} width={30} />
                  {i % 2 === 0 && <BoneLine height={16} size={11} width={28} />}
                </View>
                <View style={styles.skeletonText}>
                  <BoneLine height={20} size={14} width={i % 2 === 0 ? '64%' : '52%'} />
                  <View style={styles.skeletonMeta}>
                    <Bone style={styles.skeletonBadge} />
                    <Bone style={styles.skeletonBadgeWide} />
                  </View>
                </View>
              </View>
            ))}
          </Tile>
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  pinned: { gap: 12, paddingBottom: 4 },
  content: { paddingHorizontal: 16, paddingTop: 12, gap: 12 },
  bleed: { marginHorizontal: -16 },
  filters: { paddingHorizontal: 16, gap: 8, paddingVertical: 2 },
  when: { gap: 2 },
  whenText: { fontSize: 13, lineHeight: 17, fontWeight: '600', fontVariant: ['tabular-nums'], includeFontPadding: false },
  note: { textAlign: 'center', fontSize: 13, paddingVertical: 8 },
  skeletonSections: { gap: 16 },
  skeletonSection: { gap: 8 },
  skeletonHeading: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: 4 },
  skeletonRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, minHeight: 56 },
  skeletonDay: { width: 34, gap: 2 },
  skeletonText: { flex: 1, minWidth: 0, gap: 4 },
  skeletonMeta: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  skeletonBadge: { width: 48, height: 22, borderRadius: 11 },
  skeletonBadgeWide: { width: 92, height: 22, borderRadius: 11 },
})
