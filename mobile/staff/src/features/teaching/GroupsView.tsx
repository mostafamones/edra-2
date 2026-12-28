import { useEffect, useState } from 'react'
import { Animated, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import { PageTop, usePageScroll } from '../../chrome/PageTop.tsx'
import { Bone, BoneLine, Notice, Text } from '../../design/components.tsx'
import type { AcademyContext } from '../sessions/port.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import { useRefresh } from '../sessions/screens/SessionsHomeScreen.tsx'
import { useThemeColors as useColors } from '../../design/colors.ts'
import type { Group, GroupsPage } from './contract.ts'
import { groupEvents } from './groupManagement.ts'
import { enrollment, gradeSections, meetingLine } from './groups.ts'
import { AcademyResource, type TeachingDeps } from './models.ts'
import { Empty, IconBadge, LiveBadge, SearchField, SearchRow, SectionTitle, Tile } from './ui.tsx'
import { FilterChip } from '../../platform/chrome/Controls'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'

export type GroupsViewProps = Readonly<{
  context: AcademyContext
  deps: TeachingDeps
  /** Live schedule ids, for the Live state of a group's meeting. */
  liveSchedules: ReadonlySet<string>
  onOpen: (group: Group) => void
  platform: Pick<SessionsPlatform, 'PillMenu' | 'useBottomInset'>
  header: React.ReactNode
}>

/**
 * The open year's groups by grade: search, grade filter, meetings and active enrollment against capacity.
 * Mounted with the Teaching root, so search, filter and scroll position survive opening a group.
 */
export function GroupsView({ context, deps, liveSchedules, onOpen, platform, header }: GroupsViewProps) {
  const colors = useColors()
  const [model] = useState(() => new AcademyResource<GroupsPage>(context, { ...deps, path: (c) => `api/v1/academies/${c.academyId}/groups` }))
  useModel(model)
  useEffect(() => void model.load(), [model])
  useEffect(() => groupEvents.subscribe(() => void model.load()), [model])
  const [search, setSearch] = useState('')
  const [grade, setGrade] = useState<string | null>(null)
  const refresh = useRefresh(() => model.load())
  const bottom = platform.useBottomInset()
  const page = model.value
  const levels = page?.levels ?? []
  const sections = page ? gradeSections(page.groups, levels, search, grade) : []

  let body
  if (!page) {
    body = model.state.kind === 'failed'
      ? <Empty text={model.state.message} action="Retry" onAction={() => void model.load()} />
      : <GroupsListSkeleton />
  } else if (!page.academic_year) body = <Empty text="No open academic year" />
  else if (!page.groups.length) body = <Empty text="No groups" />
  else if (!sections.length) body = <Empty text="No matching groups" action="Clear filters" onAction={() => { setSearch(''); setGrade(null) }} />
  else {
    body = sections.map(({ level, groups, students }, index) => (
      <View key={level.id}>
        <SectionTitle title={level.name} detail={`${students} ${students === 1 ? 'student' : 'students'}`} top={index === 0 ? 4 : undefined} />
        <Tile>
          {groups.map((group) => {
            const live = group.meetings.some((m) => liveSchedules.has(m.schedule_id))
            const { full: when, short } = weeklyLine(group)
            return (
              <Pressable key={group.id} accessibilityRole="button" onPress={() => onOpen(group)}
                accessibilityLabel={[group.name, group.track_name, live && 'Live now', when, enrollment(group)].filter(Boolean).join(', ')}
                style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.fill }]}>
                <View style={styles.text}>
                  <Text variant="title" numberOfLines={1}>{group.name}</Text>
                  <View style={styles.when}>
                    {live && <LiveBadge />}
                    {!!group.track_name && <IconBadge icon="git-branch" text={group.track_name} label={`Track ${group.track_name}`} />}
                    <FitLine full={when} short={short} color={colors.secondary} />
                  </View>
                </View>
                <Seats group={group} />
                <FeatureIcon name="chevron-right" size={16} color={colors.secondary} />
              </Pressable>
            )
          })}
        </Tile>
      </View>
    ))
  }

  const scroll = usePageScroll()
  return (
    <Animated.ScrollView style={{ flex: 1 }} keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled"
      onScroll={scroll.onScroll} scrollEventThrottle={scroll.scrollEventThrottle} {...scroll.inset}
      contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]} refreshControl={<RefreshControl {...refresh} />}>
      <PageTop inset={16} offsetTop={12} style={styles.pinned}>
      {header}
      <SearchRow>
        <SearchField value={search} onChange={setSearch} label="Search groups" />
      </SearchRow>
      {levels.length > 1 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.bleed} contentContainerStyle={styles.filters}>
          <FilterChip label="All grades" accessibilityLabel="Grade, All grades" selected={!grade} onPress={() => setGrade(null)} />
          {levels.map((l) => (
            <FilterChip key={l.id} label={l.name} accessibilityLabel={`Grade, ${l.name}`} selected={grade === l.id} onPress={() => setGrade(l.id)} />
          ))}
        </ScrollView>
      )}
      </PageTop>
      {body}
      {model.state.kind === 'failed' && page && (
        <Notice icon="wifi-off-01" title="Couldn't refresh groups" detail={model.state.message} action="Retry" onAction={() => void model.load()} />
      )}
    </Animated.ScrollView>
  )
}

/**
 * A group's weekly timing, one-off meetings left out: every weekly day and start time ("Thu, Sat 4:30 PM · Mon 1:30 PM"),
 * and the count to fall back on when that would wrap ("2 schedules", "3 times a week").
 */
function weeklyLine(group: Group): { full: string; short: string } {
  const weekly = group.meetings.filter((m) => m.weekday !== null)
  const schedules = new Set(weekly.map((m) => m.schedule_id)).size
  if (!schedules) return { full: 'No weekly schedule', short: 'No weekly schedule' }
  return { full: meetingLine(weekly), short: schedules > 1 ? `${schedules} schedules` : `${weekly.length} times a week` }
}

/** `full` on one line when it fits the space left beside the badges, otherwise `short`. */
function FitLine({ full, short, color }: { full: string; short: string; color: string }) {
  const [fits, setFits] = useState(true)
  return (
    <View style={styles.flex}>
      {/* Measures the full line, unconstrained, at the same width; never seen or announced. */}
      <Text variant="small" style={styles.measure} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
        onTextLayout={(e) => setFits(e.nativeEvent.lines.length <= 1)}>{full}</Text>
      <Text variant="small" numberOfLines={1} color={color}>{fits ? full : short}</Text>
    </View>
  )
}

/** Active enrollment against the group's limit: "19/24", or "19/∞" without one; orange when over. */
function Seats({ group }: { group: Group }) {
  const colors = useColors()
  const over = group.capacity !== null && group.active_students > group.capacity
  return (
    <View style={styles.seats} importantForAccessibility="no-hide-descendants">
      <FeatureIcon name="user-group" size={15} color={colors.secondary} />
      <Text style={[styles.count, { color: over ? colors.orange : colors.label }]}>
        {group.active_students}<Text style={{ color: colors.secondary, fontWeight: '400' }}>/{group.capacity ?? '∞'}</Text>
      </Text>
    </View>
  )
}

/** Matches GroupsView grade sections: heading + student count over grouped group rows with seats counter. */
function GroupsListSkeleton() {
  return (
    <View accessible accessibilityLabel="Loading groups" style={styles.skeletonSections}>
      {[3, 2].map((count, section) => (
        <View key={section} style={styles.skeletonSection}>
          <View style={styles.skeletonHeading}>
            <BoneLine height={22} size={15} width={section === 0 ? 116 : 96} />
            <BoneLine height={16} size={11} width={64} />
          </View>
          <Tile>
            {Array.from({ length: count }).map((_, i) => (
              <View key={i} style={styles.row}>
                <View style={styles.text}>
                  <BoneLine height={20} size={14} width={i % 2 === 0 ? '58%' : '44%'} />
                  <View style={styles.when}>
                    <Bone style={styles.skeletonBadge} />
                    <BoneLine height={16} size={11} width="46%" />
                  </View>
                </View>
                <Bone style={styles.skeletonSeats} />
              </View>
            ))}
          </Tile>
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  pinned: { gap: 10, paddingBottom: 10 },
  content: { paddingHorizontal: 16, paddingTop: 12, gap: 10 },
  bleed: { marginHorizontal: -16 },
  filters: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 11, minHeight: 60 },
  text: { flex: 1, minWidth: 0, gap: 3 },
  when: { flexDirection: 'row', alignItems: 'center', gap: 6, minWidth: 0 },
  flex: { flex: 1, minWidth: 0 },
  measure: { position: 'absolute', left: 0, right: 0, opacity: 0 },
  seats: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  count: { fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
  note: { textAlign: 'center', fontSize: 13, paddingVertical: 8 },
  skeletonSections: { gap: 16, paddingTop: 4 },
  skeletonSection: { gap: 8 },
  skeletonHeading: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: 4 },
  skeletonBadge: { width: 58, height: 22, borderRadius: 11 },
  skeletonSeats: { width: 52, height: 18, borderRadius: 9 },
})
