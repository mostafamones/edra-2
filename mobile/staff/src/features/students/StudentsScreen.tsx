import { DIVIDER } from '../../design/divider.ts'
import { useEffect, useState } from 'react'
import { ActivityIndicator, FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import { Notice, Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import type { AcademyContext } from '../sessions/port.ts'
import { useDebounced, useModel } from '../sessions/screens/hooks.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import { useRefresh } from '../sessions/screens/SessionsHomeScreen.tsx'
import type { GroupsPage } from '../teaching/contract.ts'
import { groupEvents } from '../teaching/groupManagement.ts'
import { AcademyResource, type TeachingDeps } from '../teaching/models.ts'
import { Empty, Pending, SearchField, SectionTitle } from '../teaching/ui.tsx'
import type { AccessFilter, DirectoryRow, Participation, RecordStatus } from './contract.ts'
import { DEFAULT_DIRECTORY, isFiltered, StudentsDirectory, type DirectoryFilter } from './models.ts'
import type { StudentRef, StudentsNavigator } from './navigation.ts'
import { PARTICIPATION, placementLine } from './present.ts'
import { studentEvents } from './events.ts'
import { Badge, Initials } from './ui.tsx'

const STATUS: Record<RecordStatus, string> = { active: 'Active', archived: 'Archived', all: 'All records' }
const ACCESS: Record<AccessFilter, string> = { suspended: 'Suspended', has_access: 'Has access' }

/**
 * student.html: the open year's students, searched by name, phone or code on the server, with record, grade,
 * group, participation and online-access filters, Recently viewed (this session) and initials. Mounted per
 * academy selection.
 */
export function StudentsScreen({ context, deps, navigator, onAddNote, platform }: {
  context: AcademyContext
  deps: TeachingDeps
  navigator: StudentsNavigator
  /** A row's actions (long press or the accessibility action) start a note about that student. */
  onAddNote?: (student: StudentRef) => void
  platform: Pick<SessionsPlatform, 'PillMenu' | 'useBottomInset' | 'present'>
}) {
  const theme = useTheme()
  const [model] = useState(() => new StudentsDirectory(context, deps))
  useModel(model)
  useModel(navigator)
  const [structure] = useState(() => new AcademyResource<GroupsPage>(context, { ...deps, path: (c) => `api/v1/academies/${c.academyId}/groups` }))
  useModel(structure)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<Omit<DirectoryFilter, 'search'>>(DEFAULT_DIRECTORY)
  useEffect(() => {
    void structure.load()
    void model.load(DEFAULT_DIRECTORY)
  }, [model, structure])
  useEffect(() => studentEvents.subscribe(() => void model.load()), [model])
  useEffect(() => groupEvents.subscribe(() => void structure.load()), [structure])
  useDebounced(`${search}|${JSON.stringify(filter)}`, search ? 300 : 0, () => {
    const next = { ...filter, search }
    if (JSON.stringify(next) !== JSON.stringify(model.filter)) void model.load(next)
  })
  const refresh = useRefresh(() => Promise.all([model.load(), structure.load()]))
  const bottom = platform.useBottomInset()
  const set = (patch: Partial<typeof filter>) => setFilter((f) => ({ ...f, ...patch }))
  const levels = structure.value?.levels ?? []
  const groups = (structure.value?.groups ?? []).filter((g) => !filter.level || g.level_id === filter.level)
  const searching = !!search.trim() || isFiltered({ ...filter, search })
  const open = (student: StudentRef) => navigator.openProfile(student)
  const label = (value: string | null, names: Record<string, string>, all: string) => (value ? names[value] ?? all : all)
  const levelNames = Object.fromEntries(levels.map((l) => [l.id, l.name]))
  const groupNames: Record<string, string> = { none: 'No group', ...Object.fromEntries((structure.value?.groups ?? []).map((g) => [g.id, g.name])) }

  const header = (
    <View style={styles.header}>
      <SearchField value={search} onChange={setSearch} label="Name, phone or student code" />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters} style={styles.bleed}>
        <platform.PillMenu title={STATUS[filter.status]} accessibilityLabel={`Records, ${STATUS[filter.status]}`}
          items={(Object.keys(STATUS) as RecordStatus[]).map((k) => ({ key: k, title: STATUS[k], checked: filter.status === k, onPress: () => set({ status: k }) }))} />
        {levels.length > 0 && (
          <platform.PillMenu title={label(filter.level, levelNames, 'All grades')} accessibilityLabel={`Grade, ${label(filter.level, levelNames, 'All grades')}`}
            items={[{ key: 'all', title: 'All grades', checked: !filter.level, onPress: () => set({ level: null, group: null }) },
              ...levels.map((l) => ({ key: l.id, title: l.name, checked: filter.level === l.id, onPress: () => set({ level: l.id, group: null }) }))]} />
        )}
        <platform.PillMenu title={label(filter.group, groupNames, 'All groups')} accessibilityLabel={`Group, ${label(filter.group, groupNames, 'All groups')}`}
          items={[{ key: 'all', title: 'All groups', checked: !filter.group, onPress: () => set({ group: null }) },
            { key: 'none', title: 'No group', checked: filter.group === 'none', onPress: () => set({ group: 'none' }) },
            ...groups.map((g) => ({ key: g.id, title: g.name, checked: filter.group === g.id, onPress: () => set({ group: g.id }) }))]} />
        <platform.PillMenu title={filter.type ? PARTICIPATION[filter.type] : 'Any type'} accessibilityLabel={`Participation, ${filter.type ? PARTICIPATION[filter.type] : 'Any type'}`}
          items={[{ key: 'any', title: 'Any type', checked: !filter.type, onPress: () => set({ type: null }) },
            ...(Object.keys(PARTICIPATION) as Participation[]).map((k) => ({ key: k, title: PARTICIPATION[k], checked: filter.type === k, onPress: () => set({ type: k }) }))]} />
        <platform.PillMenu title={filter.access ? ACCESS[filter.access] : 'Any access'} accessibilityLabel={`Online access, ${filter.access ? ACCESS[filter.access] : 'Any access'}`}
          items={[{ key: 'all', title: 'Any access', checked: !filter.access, onPress: () => set({ access: null }) },
            ...(Object.keys(ACCESS) as AccessFilter[]).map((k) => ({ key: k, title: ACCESS[k], checked: filter.access === k, onPress: () => set({ access: k }) }))]} />
      </ScrollView>
      {model.state.kind === 'failed' && model.rows.length > 0 && (
        <Notice icon="wifi-off-01" title="Couldn't refresh students" detail={model.state.message} action="Retry" onAction={() => void model.load()} />
      )}
      {!searching && navigator.recent.length > 0 && (
        <View>
          <SectionTitle title="Recently viewed" />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.recent} style={styles.bleed}>
            {navigator.recent.map((s) => (
              <Pressable key={s.id} accessibilityRole="button" accessibilityLabel={s.name} onPress={() => open(s)} style={({ pressed }) => [styles.face, pressed && styles.pressed]}>
                <Initials name={s.name} size={56} />
                <Text variant="caption" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={styles.faceName}>{s.name.split(/\s+/)[0]}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      )}
      {model.rows.length > 0 && <SectionTitle gap={12} title={searching ? 'Results' : 'All students'} detail={String(model.total)} />}
    </View>
  )

  let empty
  if (model.state.kind === 'failed') empty = <Empty text={model.state.message} action="Retry" onAction={() => void model.load()} />
  else if (model.state.kind !== 'loaded') empty = <Pending label="Loading students" />
  else if (!model.hasOpenYear) empty = <Empty text="No open academic year" />
  else if (searching) empty = <Empty text="No matching students" action="Clear filters" onAction={() => { setSearch(''); setFilter(DEFAULT_DIRECTORY) }} />
  else empty = <Empty text="No students yet" />

  return (
    <FlatList
      style={{ flex: 1, backgroundColor: theme.canvas }}
      data={model.rows}
      keyExtractor={(row) => row.id}
      ListHeaderComponent={header}
      ListEmptyComponent={empty}
      keyboardDismissMode="on-drag"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: bottom + 24 }}
      refreshControl={<RefreshControl {...refresh} />}
      onEndReachedThreshold={0.5}
      onEndReached={() => { if (!model.loadMoreError) void model.loadMore() }}
      ListFooterComponent={model.isLoadingMore ? <ActivityIndicator style={styles.more} /> : model.loadMoreError ? (
        <Notice icon="cloud-off" title="Couldn't load more students" detail={model.loadMoreError} action="Retry" onAction={() => void model.loadMore()} />
      ) : undefined}
      renderItem={({ item, index }) => {
        const student = { id: item.id, name: item.full_name }
        return (
          <StudentRow row={item} first={index === 0} last={index === model.rows.length - 1} onPress={() => open(student)}
            onAddNote={onAddNote ? () => onAddNote(student) : undefined}
            onActions={onAddNote ? () => platform.present({
              style: 'actionSheet',
              title: item.full_name,
              actions: [{ title: 'Add note', onPress: () => onAddNote(student) }, { title: 'Cancel', role: 'cancel' }],
            }) : undefined} />
        )
      }}
    />
  )
}

function StudentRow({ row, first, last, onPress, onActions, onAddNote }: {
  row: DirectoryRow; first: boolean; last: boolean; onPress: () => void; onActions?: () => void; onAddNote?: () => void
}) {
  const theme = useTheme()
  const line = placementLine(row)
  const status = row.archived_at ? 'Archived' : row.manually_suspended ? 'Suspended' : null
  return (
    <View style={[styles.rowShell, { backgroundColor: theme.card, borderColor: theme.border }, first && styles.first, last && styles.last]}>
      {!first && <View style={[styles.hairline, { backgroundColor: theme.border }]} />}
      <Pressable accessibilityRole="button" accessibilityLabel={[row.full_name, line, PARTICIPATION[row.participation_type], status].filter(Boolean).join(', ')}
        onPress={onPress} onLongPress={onActions}
        accessibilityActions={onAddNote ? [{ name: 'activate' }, { name: 'addNote', label: 'Add note' }] : undefined}
        onAccessibilityAction={(e) => (e.nativeEvent.actionName === 'addNote' ? onAddNote?.() : onPress())}
        style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.fill }]}>
        <Initials name={row.full_name} />
        <View style={styles.text}>
          <Text variant="title" numberOfLines={2}>{row.full_name}</Text>
          <Text variant="small" color={theme.muted} numberOfLines={2}>{row.participation_type === 'online_only' ? `${line} · Online` : line}</Text>
        </View>
        {status && <Badge text={status} tone={row.archived_at ? 'muted' : 'bad'} />}
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  header: { paddingTop: 8, paddingBottom: 12, gap: 12 },
  bleed: { marginHorizontal: -16 },
  filters: { flexDirection: 'row', gap: 8, paddingHorizontal: 16 },
  recent: { flexDirection: 'row', gap: 14, paddingHorizontal: 16 },
  face: { width: 80, alignItems: 'center', gap: 6 },
  faceName: { textAlign: 'center' },
  pressed: { opacity: 0.6 },
  rowShell: { overflow: 'hidden', borderLeftWidth: StyleSheet.hairlineWidth * 2, borderRightWidth: StyleSheet.hairlineWidth * 2 },
  first: { borderTopLeftRadius: 20, borderTopRightRadius: 20, borderTopWidth: StyleSheet.hairlineWidth * 2 },
  last: { borderBottomLeftRadius: 20, borderBottomRightRadius: 20, borderBottomWidth: StyleSheet.hairlineWidth * 2 },
  hairline: DIVIDER,
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 11, minHeight: 64 },
  text: { flex: 1, minWidth: 0, gap: 2 },
  more: { paddingVertical: 16 },
})
