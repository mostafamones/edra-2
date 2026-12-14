import { useEffect, useState } from 'react'
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import { Notice, Text } from '../../design/components.tsx'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import type { AcademyContext } from '../sessions/port.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import { useRefresh } from '../sessions/screens/SessionsHomeScreen.tsx'
import { useThemeColors as useColors } from '../../design/colors.ts'
import type { Group, GroupsPage } from './contract.ts'
import { groupEvents } from './groupManagement.ts'
import { enrollment, gradeSections, groupLabel, meetingSummary } from './groups.ts'
import { AcademyResource, type TeachingDeps } from './models.ts'
import { useTeachingPalette } from './palette.ts'
import { Empty, Pending, Row, SearchField, SectionTitle, Tile } from './ui.tsx'

export type GroupsViewProps = Readonly<{
  context: AcademyContext
  deps: TeachingDeps
  /** Live schedule ids, for the Live state of a group's meeting. */
  liveSchedules: ReadonlySet<string>
  onOpen: (group: Group) => void
  /** Opens the group editor; offered only to people who manage groups. */
  onCreate?: (levelId: string | null) => void
  platform: Pick<SessionsPlatform, 'PillMenu' | 'useBottomInset'>
  header: React.ReactNode
}>

/**
 * The open year's groups by grade: search, grade filter, meetings and active enrollment against capacity.
 * Mounted with the Teaching root, so search, filter and scroll position survive opening a group.
 */
export function GroupsView({ context, deps, liveSchedules, onOpen, onCreate, platform, header }: GroupsViewProps) {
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
  const gradeName = grade ? levels.find((l) => l.id === grade)?.name ?? 'Grade' : 'All grades'

  let body
  if (!page) {
    body = model.state.kind === 'failed'
      ? <Empty text={model.state.message} action="Retry" onAction={() => void model.load()} />
      : <Pending label="Loading groups" />
  } else if (!page.academic_year) body = <Empty text="No open academic year" />
  else if (!page.groups.length) body = <Empty text="No groups" />
  else if (!sections.length) body = <Empty text="No matching groups" action="Clear filters" onAction={() => { setSearch(''); setGrade(null) }} />
  else {
    body = sections.map(({ level, groups, students }) => (
      <View key={level.id}>
        <SectionTitle title={level.name} detail={`${students} ${students === 1 ? 'student' : 'students'}`} />
        <Tile>
          {groups.map((group) => {
            const live = group.meetings.some((m) => liveSchedules.has(m.schedule_id))
            return (
              <Row key={group.id} title={groupLabel(group)} detail={live ? 'Live now' : meetingSummary(group.meetings) ?? 'No schedule'}
                trailing={<Seats group={group} />} onPress={() => onOpen(group)}
                label={[groupLabel(group), live ? 'Live now' : meetingSummary(group.meetings) ?? 'No schedule', enrollment(group)].join(', ')} />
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
      <SearchField value={search} onChange={setSearch} label="Search groups" />
      {(levels.length > 1 || (onCreate && page?.can_manage && page.academic_year)) && (
        <View style={styles.filters}>
          {levels.length > 1 && (
            <platform.PillMenu title={gradeName} accessibilityLabel={`Grade, ${gradeName}`}
              items={[{ key: 'all', title: 'All grades', checked: !grade, onPress: () => setGrade(null) },
                ...levels.map((l) => ({ key: l.id, title: l.name, checked: grade === l.id, onPress: () => setGrade(l.id) }))]} />
          )}
          <View style={{ flex: 1 }} />
          {onCreate && page?.can_manage && page.academic_year && (
            <Pressable accessibilityRole="button" accessibilityLabel="New group" onPress={() => onCreate(grade)} hitSlop={6}
              style={({ pressed }) => [styles.create, { backgroundColor: colors.tile, borderColor: colors.separator, opacity: pressed ? 0.6 : 1 }]}>
              <FeatureIcon name="add-01" size={18} color={colors.accentText} />
              <Text variant="callout" color={colors.accentText}>New group</Text>
            </Pressable>
          )}
        </View>
      )}
      {body}
      {model.state.kind === 'failed' && page && (
        <Notice icon="wifi-off-01" title="Couldn't refresh groups" detail={model.state.message} action="Retry" onAction={() => void model.load()} />
      )}
    </ScrollView>
  )
}

/** Active enrollment against capacity, with a meter when the group has a capacity. */
function Seats({ group }: { group: Group }) {
  const colors = useColors()
  const palette = useTeachingPalette()
  const full = group.capacity ? group.active_students / group.capacity : 0
  return (
    <View style={styles.seats} importantForAccessibility="no-hide-descendants">
      <Text style={[styles.count, { color: colors.label }]}>
        {group.active_students}<Text style={{ color: colors.secondary, fontWeight: '400' }}> / {group.capacity ?? '∞'}</Text>
      </Text>
      {group.capacity ? (
        <View style={[styles.meter, { backgroundColor: colors.fill }]}>
          <View style={{ width: `${Math.min(100, full * 100)}%`, height: '100%', backgroundColor: full > 1 ? colors.orange : palette.accent }} />
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 16, paddingTop: 12, gap: 10 },
  filters: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  create: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 14, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth * 2 },
  seats: { alignItems: 'flex-end', gap: 4, minWidth: 56 },
  count: { fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
  meter: { width: 48, height: 4, borderRadius: 2, overflow: 'hidden' },
  note: { textAlign: 'center', fontSize: 13, paddingVertical: 8 },
})
