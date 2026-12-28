import { DIVIDER } from '../../design/divider.ts'
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { selectionAsync } from 'expo-haptics'
import { Animated, Linking, Pressable, RefreshControl, ScrollView, Share, StyleSheet, View } from 'react-native'
import { PageTop, usePageScroll } from '../../chrome/PageTop.tsx'
import { Bone, BoneLine, InlineBone, Notice, Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import type { AcademyContext } from '../sessions/port.ts'
import { useDebounced, useModel } from '../sessions/screens/hooks.ts'
import type { MenuItem, SessionsPlatform } from '../sessions/screens/platform.ts'
import { GlassCapsule, Popup } from '../../platform/chrome/Controls'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { SwipeLockProvider, SwipeRow, useSwipeScrollLock, type SwipeAction } from '../../platform/chrome/SwipeRow.tsx'
import { useRefresh } from '../sessions/screens/SessionsHomeScreen.tsx'
import type { GroupsPage } from '../teaching/contract.ts'
import { groupEvents } from '../teaching/groupManagement.ts'
import { AcademyResource, type TeachingDeps } from '../teaching/models.ts'
import { Empty, SearchField, SectionTitle } from '../teaching/ui.tsx'
import type { AccessFilter, DirectoryRow, Label, Participation, RecordStatus } from './contract.ts'
import { DEFAULT_DIRECTORY, isFiltered, StudentCommands, StudentsDirectory, type DirectoryFilter } from './models.ts'
import type { StudentRef, StudentsNavigator } from './navigation.ts'
import { callUrl, PARTICIPATION, placementLine, shortLevel, standingSummary, whatsappUrl } from './present.ts'
import { studentEvents } from './events.ts'
import { Badge, Initials, LabelStrip, LevelBadge, StandingBadge, ValueBadge } from './ui.tsx'

const STATUS: Record<RecordStatus, string> = { active: 'Active', archived: 'Archived', all: 'All records' }
const ACCESS: Record<AccessFilter, string> = { suspended: 'Suspended', has_access: 'Has access' }

/**
 * student.html: the open year's students, searched by name, phone or code on the server, with record, grade,
 * group, participation and online-access filters, Recently viewed (this session) and initials. Mounted per
 * academy selection.
 */
export function StudentsScreen({ context, deps, navigator, manager, onAddNote, searchRequest, platform }: {
  context: AcademyContext
  deps: TeachingDeps
  navigator: StudentsNavigator
  /** Owners and admins: parent links, suspension, archiving and select mode (the server re-checks every command). */
  manager: boolean
  /** A row's menu and swipe start a note about that student. */
  onAddNote?: (student: StudentRef) => void
  /** Raised by the shell's Search button: focus the search field. */
  searchRequest?: number
  platform: Pick<SessionsPlatform, 'PillMenu' | 'Menu' | 'useBottomInset' | 'present'>
}) {
  const theme = useTheme()
  const swipeLock = useSwipeScrollLock()
  const [model] = useState(() => new StudentsDirectory(context, deps))
  const [commands] = useState(() => new StudentCommands(context, deps))
  useModel(commands)
  useModel(model)
  useModel(navigator)
  const selection = navigator.selection
  useModel(selection)
  const [structure] = useState(() => new AcademyResource<GroupsPage>(context, { ...deps, path: (c) => `api/v1/academies/${c.academyId}/groups` }))
  useModel(structure)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<Omit<DirectoryFilter, 'search'>>(DEFAULT_DIRECTORY)
  useEffect(() => {
    void structure.load()
    void model.load(DEFAULT_DIRECTORY)
    void model.loadLabels()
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
  // Filters the rows were loaded with whose per-row value isn't already on the row (level and status are).
  const applied = model.filter
  const filtered = [applied.group && 'group', applied.type && 'type', applied.access && 'access'].filter(Boolean).join(',')
  const open = (student: StudentRef) => navigator.openProfile(student)
  const label = (value: string | null, names: Record<string, string>, all: string) => (value ? names[value] ?? all : all)
  const levelNames = Object.fromEntries(levels.map((l) => [l.id, l.name]))
  const groupNames: Record<string, string> = { none: 'Unassigned', ...Object.fromEntries((structure.value?.groups ?? []).map((g) => [g.id, g.name])) }

  const scroll = usePageScroll()
  const selecting = selection.selecting
  const showRecent = !searching && !selecting && navigator.recent.length > 0
  useEffect(() => () => selection.setSelecting(false), [selection])

  const fail = (title: string, message: string) => platform.present({ style: 'alert', title, message, actions: [{ title: 'OK', role: 'cancel' }] })
  const confirm = (title: string, message: string | undefined, action: string, destructive: boolean, run: () => Promise<void>) => platform.present({
    style: 'alert', title, message,
    actions: [{ title: 'Cancel', role: 'cancel' }, { title: action, role: destructive ? 'destructive' : 'default', onPress: () => void run() }],
  })
  // Archive and suspension take several records of the open year in one request; the list reloads after.
  const archive = (rows: readonly DirectoryRow[], archived: boolean) => {
    const who = rows.length === 1 ? rows[0].full_name : `${rows.length} students`
    confirm(archived ? `Archive ${who}?` : `Restore ${who}?`,
      archived ? 'Their history stays. Archiving removes them from active lists and blocks the parent link.' : undefined,
      archived ? 'Archive' : 'Restore', archived, async () => {
        if (!model.academicYearId) return
        const outcome = await commands.setArchived(model.academicYearId, rows.map((r) => ({ id: r.id, version: r.version })), archived)
        if (!outcome) return
        if (!outcome.ok) fail(archived ? "Couldn't archive" : "Couldn't restore", outcome.message)
        else selection.setSelecting(false)
        studentEvents.emit()
      })
  }
  const suspend = (rows: readonly DirectoryRow[], suspended: boolean) => {
    const who = rows.length === 1 ? rows[0].full_name : `${rows.length} students`
    confirm(suspended ? `Suspend online access for ${who}?` : `Restore online access for ${who}?`, undefined,
      suspended ? 'Suspend' : 'Restore', suspended, async () => {
        const outcome = await commands.setSuspended(rows.map((r) => ({ id: r.id, revision: r.suspension_revision ?? 0 })), suspended, null)
        if (!outcome) return
        if (!outcome.ok) fail(suspended ? "Couldn't suspend access" : "Couldn't restore access", outcome.message)
        else selection.setSelecting(false)
        studentEvents.emit()
      })
  }
  const shareReport = async (row: DirectoryRow) => {
    const outcome = await commands.readLink(row.id)
    if (!outcome) return
    if (!outcome.ok) return fail("Couldn't open the parent report", outcome.message)
    if (outcome.value.link) void Share.share({ message: outcome.value.link.url })
  }
  const openUrl = (url: string) => void Linking.openURL(url).catch(() => fail("Couldn't open", 'This device has no app for that link.'))

  const labelMenu = (rows: readonly DirectoryRow[]): MenuItem[] => (model.labels.length && rows.length ? [{
    key: 'labels', title: 'Labels', icon: 'tag-01', submenu: model.labels.map((label) => {
      const applied = rows.every((r) => r.label_ids?.includes(label.id))
      return {
        key: `label:${label.id}`, title: label.name, checked: applied,
        onPress: () => void model.setLabel(rows.map((r) => r.id), label.id, !applied).then((message) => { if (message) fail("Couldn't change labels", message) }),
      }
    }),
  }] : [])
  const menuFor = (row: DirectoryRow, student: StudentRef): MenuItem[] => {
    const items: MenuItem[] = []
    if (onAddNote) items.push({ key: 'note', title: 'Add note', icon: 'file-edit', onPress: () => onAddNote(student) })
    const contact: MenuItem[] = []
    if (row.parent_phone) {
      contact.push({ key: 'callParent', title: 'Call parent', icon: 'smart-phone-01', onPress: () => openUrl(callUrl(row.parent_phone!)) })
      contact.push({ key: 'waParent', title: 'WhatsApp parent', icon: 'bubble-chat', onPress: () => openUrl(whatsappUrl(row.parent_phone!)) })
    }
    if (row.student_phone) contact.push({ key: 'callStudent', title: 'Call student', icon: 'smart-phone-01', onPress: () => openUrl(callUrl(row.student_phone!)) })
    if (contact.length) items.push(...(items.length ? [{ key: 'd1', divider: true } as const] : []), ...contact)
    items.push(...labelMenu([row]))
    if (manager) {
      const archived = !!row.archived_at
      const manage: MenuItem[] = []
      if (!archived) manage.push({ key: 'report', title: 'Share parent report', icon: 'share-08', onPress: () => void shareReport(row) })
      if (!archived) {
        manage.push(row.manually_suspended
          ? { key: 'restoreAccess', title: 'Restore', icon: 'user-check-01', onPress: () => suspend([row], false) }
          : { key: 'suspend', title: 'Suspend', icon: 'user-block-01', onPress: () => suspend([row], true) })
      }
      manage.push(archived
        ? { key: 'restore', title: 'Restore', icon: 'archive-arrow-up', onPress: () => archive([row], false) }
        : { key: 'archive', title: 'Archive', icon: 'archive-02', destructive: true, onPress: () => archive([row], true) })
      items.push(...(items.length ? [{ key: 'd2', divider: true } as const] : []), ...manage)
    }
    return items
  }
  /** Asks whether to reach the student or the parent, listing only the numbers on file. */
  const contact = (row: DirectoryRow, kind: 'call' | 'whatsapp') => {
    const url = kind === 'call' ? callUrl : whatsappUrl
    const verb = kind === 'call' ? 'Call' : 'Message'
    platform.present({
      style: 'actionSheet', title: row.full_name,
      actions: [
        ...(row.student_phone ? [{ title: `${verb} student`, onPress: () => openUrl(url(row.student_phone!)) }] : []),
        ...(row.parent_phone ? [{ title: `${verb} parent`, onPress: () => openUrl(url(row.parent_phone!)) }] : []),
      ],
    })
  }
  const swipesFor = (row: DirectoryRow, student: StudentRef): Swipes => {
    const reachable = !!(row.student_phone || row.parent_phone)
    return {
      leading: reachable ? [
        { key: 'call', title: 'Call', icon: 'call-02', color: CALL, onPress: () => contact(row, 'call') },
        { key: 'wa', title: 'Text', icon: 'whatsapp', color: WHATSAPP, onPress: () => contact(row, 'whatsapp') },
      ] : [],
      trailing: onAddNote ? [{ key: 'note', title: 'Note', icon: 'note-add', color: NOTE, onPress: () => onAddNote(student) }] : [],
    }
  }
  const choose = (id: string) => {
    void selectionAsync().catch(() => {})
    selection.toggleSelected(id)
  }
  // Rows are memoized on their own data and selection; their handlers read the latest closures through this ref, so a
  // selection tap re-renders only the tapped row (each row hosts a native context menu, which is costly to rebuild).
  const latest = useRef({ choose, open, menuFor, swipesFor, selecting })
  latest.current = { choose, open, menuFor, swipesFor, selecting }
  const [actions] = useState<RowActions>(() => ({
    press: (row) => (latest.current.selecting ? latest.current.choose(row.id) : latest.current.open({ id: row.id, name: row.full_name })),
    menu: (row) => latest.current.menuFor(row, { id: row.id, name: row.full_name }),
    swipes: (row) => latest.current.swipesFor(row, { id: row.id, name: row.full_name }),
  }))
  const chosen = model.rows.filter((r) => selection.selected.has(r.id))
  const allChosen = model.rows.length > 0 && chosen.length === model.rows.length
  const bulk: MenuItem[] = [
    ...labelMenu(chosen),
    { key: 'suspend', title: 'Suspend', icon: 'user-block-01', disabled: !chosen.some((r) => !r.archived_at && !r.manually_suspended), onPress: () => suspend(chosen.filter((r) => !r.archived_at && !r.manually_suspended), true) },
    { key: 'restoreAccess', title: 'Restore', icon: 'user-check-01', disabled: !chosen.some((r) => !r.archived_at && r.manually_suspended), onPress: () => suspend(chosen.filter((r) => !r.archived_at && r.manually_suspended), false) },
    { key: 'd', divider: true },
    { key: 'restore', title: 'Restore from archive', icon: 'archive-arrow-up', disabled: !chosen.some((r) => r.archived_at), onPress: () => archive(chosen.filter((r) => r.archived_at), false) },
    { key: 'archive', title: 'Archive', icon: 'archive-02', destructive: true, disabled: !chosen.some((r) => !r.archived_at), onPress: () => archive(chosen.filter((r) => !r.archived_at), true) },
  ]
  const header = (
    <View style={styles.header}>
      <PageTop inset={16} offsetTop={8} style={styles.pinned}>
      <SearchField value={search} onChange={setSearch} label="Name, phone or student code" focusRequest={searchRequest} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters} style={styles.bleed}>
        <platform.PillMenu title={STATUS[filter.status]} accessibilityLabel={`Records, ${STATUS[filter.status]}`}
          items={(Object.keys(STATUS) as RecordStatus[]).map((k) => ({ key: k, title: STATUS[k], checked: filter.status === k, onPress: () => set({ status: k }) }))} />
        {levels.length > 0 && (
          <platform.PillMenu title={label(filter.level, levelNames, 'All grades')} accessibilityLabel={`Grade, ${label(filter.level, levelNames, 'All grades')}`}
            items={[{ key: 'all', title: 'All grades', checked: !filter.level, onPress: () => set({ level: null, group: null }) },
              ...levels.map((l) => ({ key: l.id, title: l.name, checked: filter.level === l.id, onPress: () => set({ level: l.id, group: null }) }))]} />
        )}
        <platform.PillMenu fitTitles title={label(filter.group, groupNames, 'All groups')} accessibilityLabel={`Group, ${label(filter.group, groupNames, 'All groups')}`}
          items={[{ key: 'all', title: 'All groups', checked: !filter.group, onPress: () => set({ group: null }) },
            { key: 'none', title: 'Unassigned', checked: filter.group === 'none', onPress: () => set({ group: 'none' }) },
            ...groups.map((g) => ({ key: g.id, title: g.name, checked: filter.group === g.id, onPress: () => set({ group: g.id }) }))]} />
        <platform.PillMenu title={filter.type ? PARTICIPATION[filter.type] : 'Any type'} accessibilityLabel={`Participation, ${filter.type ? PARTICIPATION[filter.type] : 'Any type'}`}
          items={[{ key: 'any', title: 'Any type', checked: !filter.type, onPress: () => set({ type: null }) },
            ...(Object.keys(PARTICIPATION) as Participation[]).map((k) => ({ key: k, title: PARTICIPATION[k], checked: filter.type === k, onPress: () => set({ type: k }) }))]} />
        <platform.PillMenu title={filter.access ? ACCESS[filter.access] : 'Any access'} accessibilityLabel={`Online access, ${filter.access ? ACCESS[filter.access] : 'Any access'}`}
          items={[{ key: 'all', title: 'Any access', checked: !filter.access, onPress: () => set({ access: null }) },
            ...(Object.keys(ACCESS) as AccessFilter[]).map((k) => ({ key: k, title: ACCESS[k], checked: filter.access === k, onPress: () => set({ access: k }) }))]} />
      </ScrollView>
      </PageTop>
      {model.state.kind === 'failed' && model.rows.length > 0 && (
        <Notice icon="wifi-off-01" title="Couldn't refresh students" detail={model.state.message} action="Retry" onAction={() => void model.load()} />
      )}
      {showRecent && (
        <View>
          <SectionTitle top={0} title="Recently viewed" trailing={
            <Pressable accessibilityRole="button" accessibilityLabel="Clear recently viewed" hitSlop={10} onPress={() => navigator.clearRecent()}
              style={({ pressed }) => pressed && styles.pressed}>
              <Text variant="callout" color={theme.accentText}>Clear</Text>
            </Pressable>
          } />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.recent} style={styles.bleed}>
            {navigator.recent.map((s) => (
              <Pressable key={s.id} accessibilityRole="button" accessibilityLabel={s.name} onPress={() => open(s)} style={({ pressed }) => [styles.face, pressed && styles.pressed]}>
                <Initials name={s.name} size={56} />
                <Text variant="caption" numberOfLines={1} ellipsizeMode="tail" style={styles.faceName}>{shortName(s.name)}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      )}
      {model.rows.length > 0 && <SectionTitle gap={12} top={showRecent ? undefined : 0} title={searching ? 'Results' : 'All students'} detail={String(model.total)} />}
    </View>
  )

  let empty
  if (model.state.kind === 'failed') empty = <Empty text={model.state.message} action="Retry" onAction={() => void model.load()} />
  else if (model.state.kind !== 'loaded') empty = <StudentsListSkeleton />
  else if (!model.hasOpenYear) empty = <Empty text="No open academic year" />
  else if (searching) empty = <Empty text="No matching students" action="Clear filters" onAction={() => { setSearch(''); setFilter(DEFAULT_DIRECTORY) }} />
  else empty = <Empty text="No students yet" />

  return (
    <View style={styles.flex}>
    <SwipeLockProvider value={swipeLock.lock}>
    <Animated.FlatList
      scrollEnabled={swipeLock.scrollEnabled}
      style={{ flex: 1, backgroundColor: theme.canvas }}
      onScroll={scroll.onScroll}
      scrollEventThrottle={scroll.scrollEventThrottle} {...scroll.inset}
      ListHeaderComponentStyle={styles.top}
      data={model.rows}
      keyExtractor={(row) => row.id}
      ListHeaderComponent={header}
      ListEmptyComponent={empty}
      keyboardDismissMode="on-drag"
      keyboardShouldPersistTaps="handled"
      initialNumToRender={12}
      maxToRenderPerBatch={10}
      windowSize={7}
      contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: bottom + (selecting ? 88 : 24) }}
      extraData={selection.selected}
      refreshControl={<RefreshControl {...refresh} />}
      onEndReachedThreshold={0.5}
      onEndReached={() => { if (!model.loadMoreError) void model.loadMore() }}
      ListFooterComponent={model.isLoadingMore ? <InlineBone width={28} height={14} radius={7} label="Loading more students" style={[styles.more, { alignSelf: 'center' }]} /> : model.loadMoreError ? (
        <Notice icon="cloud-off" title="Couldn't load more students" detail={model.loadMoreError} action="Retry" onAction={() => void model.loadMore()} />
      ) : undefined}
      renderItem={({ item, index }) => {
        return (
          <StudentRow row={item} first={index === 0} last={index === model.rows.length - 1} filtered={filtered}
            selecting={selecting} selected={selection.selected.has(item.id)} labels={model.labels} actions={actions} />
        )
      }}
    />
    </SwipeLockProvider>
    {selecting && (
      <View style={[styles.selectBar, { bottom: bottom + 10 }]} pointerEvents="box-none">
        <GlassCapsule style={styles.selectCapsule}>
          <Pressable accessibilityRole="button" hitSlop={8} onPress={() => selection.selectOnly(allChosen ? [] : model.rows.map((r) => r.id))}
            style={({ pressed }) => pressed && styles.pressed}>
            <Text variant="callout" color={theme.accentText}>{allChosen ? 'Deselect all' : 'Select all'}</Text>
          </Pressable>
          <Text variant="title" style={styles.selectCount}>{chosen.length ? `${chosen.length} selected` : 'Select students'}</Text>
          <platform.Menu items={bulk} accessibilityLabel="Actions for selected students" disabled={!chosen.length || commands.busy}>
            <View style={[styles.actionsTrigger, !chosen.length && styles.dim]}>
              <Text variant="callout" color={theme.accentText}>Actions</Text>
            </View>
          </platform.Menu>
        </GlassCapsule>
      </View>
    )}
    </View>
  )
}

/** "Abdelrahman T.": the first name and the family initial, so namesakes in Recently viewed stay apart. */
const shortName = (name: string) => {
  const parts = name.trim().split(/\s+/)
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : parts[0]
}

type RowActions = { press: (row: DirectoryRow) => void; menu: (row: DirectoryRow) => MenuItem[]; swipes: (row: DirectoryRow) => Swipes }
type Swipes = { leading: SwipeAction[]; trailing: SwipeAction[] }

const StudentRow = memo(function StudentRow({ row, first, last, filtered, selecting, selected, labels, actions }: {
  row: DirectoryRow; first: boolean; last: boolean; filtered: string; selecting: boolean; selected: boolean; labels: readonly Label[]; actions: RowActions
}) {
  const theme = useTheme()
  const swipes = useMemo(() => actions.swipes(row), [actions, row])
  return (
    <View style={[styles.rowShell, { backgroundColor: theme.card }, first && styles.first, last && styles.last]}>
      {!first && <View style={[styles.hairline, { backgroundColor: theme.border }]} />}
      <SwipeRow leading={swipes.leading} trailing={swipes.trailing} disabled={selecting} background={theme.card}>
        <RowContent row={row} labels={labels} filtered={filtered} actions={actions} />
      </SwipeRow>
      {/* Select mode lays a tap target and its check over the row, so the row and its native menu never re-render
          or re-measure when the mode or a selection changes. */}
      {selecting && (
        <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: selected }} accessibilityLabel={row.full_name}
          onPress={() => actions.press(row)} style={({ pressed }) => [StyleSheet.absoluteFill, styles.selectOverlay, pressed && { backgroundColor: theme.fill }]}>
          <FeatureIcon name={selected ? 'checkmark-circle-02' : 'circle'} size={24} color={selected ? theme.accentText : theme.muted} />
        </Pressable>
      )}
      {/* The card's edges are drawn over the row, so the row's own background never covers them at the corners. */}
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.edges, { borderColor: theme.border }, first && styles.first, last && styles.last]} />
    </View>
  )
})

/**
 * The row itself with its long-press menu; independent of select mode. `filtered` names the applied filters whose
 * value the row shows after a divider (group, type, access); its labels then follow as color dots and a count.
 */
const RowContent = memo(function RowContent({ row, labels, filtered, actions }: { row: DirectoryRow; labels: readonly Label[]; filtered: string; actions: RowActions }) {
  const theme = useTheme()
  const level = shortLevel(row.level_name)
  const status = row.archived_at ? 'Archived' : row.manually_suspended ? 'Suspended' : null
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the catalog changes the menu's Labels submenu
  const menu = useMemo(() => actions.menu(row), [actions, row, labels])
  const applied = labels.filter((label) => row.label_ids?.includes(label.id))
  const values = filterValues(row, filtered, status)
  const body = (
    <Pressable accessibilityRole="button"
      accessibilityLabel={[row.full_name, placementLine(row), PARTICIPATION[row.participation_type], status, row.standing && standingSummary(row.standing)].filter(Boolean).join(', ')}
      onPress={() => actions.press(row)} style={({ pressed }) => [styles.row, { backgroundColor: theme.card }, pressed && { backgroundColor: theme.fill }]}>
      <Initials name={row.full_name} size={42} />
      <View style={styles.text}>
        <Text variant="title" numberOfLines={1} ellipsizeMode="tail">{row.full_name}</Text>
        <View style={styles.meta}>
          <LevelBadge name={level} />
          {row.standing && <StandingBadge standing={row.standing} />}
          {status && <Badge text={status} tone={row.archived_at ? 'muted' : 'bad'} />}
          {values.length > 0 && <View style={[styles.divider, { backgroundColor: theme.border }]} />}
          {values.map((value) => <ValueBadge key={value.text} text={value.text} shrink={value.shrink} />)}
          <LabelStrip labels={applied} compact={values.length > 0} />
        </View>
      </View>
    </Pressable>
  )
  return menu.length ? <Popup longPress items={menu} accessibilityLabel={`Actions for ${row.full_name}`}>{body}</Popup> : body
})

/**
 * The row's value for each applied filter; access is left out when the Suspended badge already says it. Only the
 * group name, which has no length limit, shrinks; the short type and access values always show in full.
 */
function filterValues(row: DirectoryRow, filtered: string, status: string | null): { text: string; shrink: boolean }[] {
  if (!filtered) return []
  const applied = new Set(filtered.split(','))
  return [
    applied.has('group') ? { text: row.group_name ?? 'Unassigned', shrink: true } : null,
    applied.has('type') ? { text: PARTICIPATION[row.participation_type], shrink: false } : null,
    applied.has('access') && !status ? { text: ACCESS[row.manually_suspended ? 'suspended' : 'has_access'], shrink: false } : null,
  ].filter((value): value is { text: string; shrink: boolean } => !!value)
}

/** Matches StudentsScreen's grouped list of rows with 42pt initials circle, name, and level/meta badges. */
function StudentsListSkeleton() {
  const theme = useTheme()
  return (
    <View accessible accessibilityLabel="Loading students" style={[styles.skeletonCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
      {(['60%', '48%', '72%', '54%', '64%', '50%'] as const).map((w, i) => (
        <View key={i}>
          {i > 0 && <View style={[styles.hairline, { backgroundColor: theme.border }]} />}
          <View style={styles.row}>
            <Bone style={styles.skeletonAvatar} />
            <View style={styles.text}>
              <BoneLine height={20} size={14} width={w} />
              <View style={styles.meta}>
                <Bone style={styles.skeletonBadge} />
                <Bone style={styles.skeletonBadgeSmall} />
              </View>
            </View>
          </View>
        </View>
      ))}
    </View>
  )
}

const WHATSAPP = '#25D366'
const CALL = '#3B82F6'
const NOTE = '#F59E0B'

const styles = StyleSheet.create({
  flex: { flex: 1 },
  selectBar: { position: 'absolute', left: 16, right: 16, alignItems: 'stretch' },
  selectCapsule: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 20 },
  selectCount: { flex: 1, textAlign: 'center' },
  actionsTrigger: { minHeight: 36, justifyContent: 'center' },
  dim: { opacity: 0.4 },
  header: { paddingTop: 8, paddingBottom: 12, gap: 12 },
  top: { zIndex: 10 },
  pinned: { gap: 12, paddingBottom: 4 },
  bleed: { marginHorizontal: -16 },
  filters: { flexDirection: 'row', gap: 8, paddingHorizontal: 16 },
  recent: { flexDirection: 'row', gap: 14, paddingHorizontal: 16 },
  face: { width: 76, alignItems: 'center', gap: 6 },
  faceName: { textAlign: 'center' },
  pressed: { opacity: 0.6 },
  rowShell: { overflow: 'hidden' },
  selectOverlay: { alignItems: 'flex-end', justifyContent: 'center', paddingHorizontal: 18 },
  edges: { borderLeftWidth: StyleSheet.hairlineWidth * 2, borderRightWidth: StyleSheet.hairlineWidth * 2 },
  first: { borderTopLeftRadius: 20, borderTopRightRadius: 20, borderTopWidth: StyleSheet.hairlineWidth * 2 },
  last: { borderBottomLeftRadius: 20, borderBottomRightRadius: 20, borderBottomWidth: StyleSheet.hairlineWidth * 2 },
  hairline: DIVIDER,
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: 66 },
  text: { flex: 1, minWidth: 0, gap: 5 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 6, minWidth: 0, overflow: 'hidden' },
  divider: { width: StyleSheet.hairlineWidth * 2, height: 14, borderRadius: 1, marginHorizontal: 2 },
  more: { paddingVertical: 16 },
  skeletonCard: { borderRadius: 20, borderWidth: StyleSheet.hairlineWidth * 2, overflow: 'hidden' },
  skeletonAvatar: { width: 42, height: 42, borderRadius: 21 },
  skeletonBadge: { width: 54, height: 22, borderRadius: 11 },
  skeletonBadgeSmall: { width: 44, height: 22, borderRadius: 11 },
})
