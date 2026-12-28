import { useEffect, useState, type ReactNode } from 'react'
import { Animated, Easing, LayoutAnimation, Platform as RNPlatform, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import { PageTop, usePageScroll } from '../../chrome/PageTop.tsx'
import { useThemeColors as useColors } from '../../design/colors.ts'
import { Bone, BoneLine, InlineBone, Notice, Text } from '../../design/components.tsx'
import { Popup } from '../../platform/chrome/Controls'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import type { LiveSession, StartableSchedule } from '../sessions/contract.ts'
import { shortLevel } from '../students/present.ts'
import { clockTime } from '../../core/clock.ts'
import type { MenuItem } from '../sessions/screens/platform.ts'
import { occurrenceName } from './calendar.ts'
import type { AcademyContext } from '../sessions/port.ts'
import { useDebounced, useModel } from '../sessions/screens/hooks.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import { useRefresh } from '../sessions/screens/SessionsHomeScreen.tsx'
import type { Day } from './calendar.ts'
import type { HistoryArchive, HistoryPublication, PastSession } from './contract.ts'
import { attendance, attendanceLabel, DATE_PRESETS, historyDays, presetRange, sessionTimes, type DatePreset } from './history.ts'
import { DEFAULT_HISTORY, HistoryModel, type TeachingDeps } from './models.ts'
import { Empty, IconBadge, LiveBadge, Row, ScheduleMeta, SearchField, Tile } from './ui.tsx'

export type HistoryViewProps = Readonly<{
  context: AcademyContext
  deps: TeachingDeps
  timeZone: string
  today: Day
  onOpen: (session: PastSession) => void
  /** The academy's live sessions, listed above the ended ones. */
  live: readonly LiveSession[]
  onOpenLive: (session: LiveSession) => void
  /** Schedules (archived too), for occurrence names and who may rename. */
  schedules: readonly StartableSchedule[]
  /** Owner, Head Admin or Admin: may archive and restore sessions (the server re-checks). */
  canArchive: boolean
  onViewSchedule: (scheduleId: string, title: string) => void
  onRename: (schedule: StartableSchedule, day: Day, current: string) => void
  /** Archives or restores; resolves with an error message, or null when done. */
  onArchive: (session: PastSession, action: 'archive' | 'restore') => Promise<string | null>
  platform: Pick<SessionsPlatform, 'PillMenu' | 'useBottomInset' | 'present'>
  header: ReactNode
}>

const ARCHIVE: Record<HistoryArchive, string> = { active: 'Unarchived', archived: 'Archived', all: 'All sessions' }
// The web attendance sheet's names for each finalization state.
const PUBLICATION: Record<HistoryPublication, string> = { unpublished: 'Not finalized', published: 'Finalized', pending_corrections: 'Corrections pending' }
const ANY_STATUS = 'Any status'
/** Days open on first load; older days start folded. */
const OPEN_DAYS = 3

const levelBadge = (s: Pick<LiveSession, 'level_name'>) => (s.level_name?.trim() ? shortLevel(s.level_name.trim()) : null)

/**
 * Ended sessions by academy day, newest first: search (class, group, grade, track, starter), date and archive
 * filters, collapsible days. Archived sessions are excluded by default. Opening one shows its attendance, which
 * staff may still edit and finalize while it is unarchived in an open year; it never reopens or scans.
 */
export function HistoryView({ context, deps, timeZone, today, onOpen, live, onOpenLive, schedules, canArchive, onViewSchedule, onRename, onArchive, platform, header }: HistoryViewProps) {
  const colors = useColors()
  const [model] = useState(() => new HistoryModel(context, deps))
  useModel(model)
  const [search, setSearch] = useState('')
  const [preset, setPreset] = useState<DatePreset>('any')
  const [archive, setArchive] = useState<HistoryArchive>('active')
  const [publication, setPublication] = useState<HistoryPublication | null>(null)
  // Days the user opened or closed against the default (the latest OPEN_DAYS open, the rest folded).
  const [toggled, setToggled] = useState<ReadonlySet<Day>>(new Set())
  useEffect(() => void model.load(DEFAULT_HISTORY), [model])
  useDebounced(`${search}|${preset}|${archive}|${publication}`, search ? 300 : 0, () => {
    const next = { search, archive, publication, ...presetRange(preset, today) }
    const f = model.filter
    if (f.search !== next.search || f.archive !== next.archive || f.publication !== next.publication || f.from !== next.from || f.to !== next.to) void model.load(next)
  })
  const refresh = useRefresh(() => model.load())
  // Days fold and unfold with the rows below easing into place rather than jumping.
  const toggle = (day: Day) => {
    LayoutAnimation.configureNext(LayoutAnimation.create(240, LayoutAnimation.Types.easeInEaseOut, LayoutAnimation.Properties.opacity))
    setToggled((t) => { const next = new Set(t); if (!next.delete(day)) next.add(day); return next })
  }
  // Archiving confirms first (it stops the session counting); restoring doesn't. The list reloads either way.
  const changeArchive = (session: PastSession, action: 'archive' | 'restore') => {
    const run = async () => {
      const message = await onArchive(session, action)
      if (message) platform.present({ style: 'alert', title: action === 'archive' ? "Couldn't archive session" : "Couldn't restore session", message, actions: [{ title: 'OK', role: 'cancel' }] })
      void model.load()
    }
    if (action === 'restore') return void run()
    setTimeout(() => platform.present({
      style: 'alert', title: 'Archive this session?', message: "Its attendance stops counting. Nothing is deleted, and you can restore it.",
      actions: [{ title: 'Cancel', role: 'cancel' }, { title: 'Archive', role: 'destructive', onPress: () => void run() }],
    }), MENU_CLOSE_MS)
  }
  const bottom = platform.useBottomInset()
  const days = historyDays(model.sessions, timeZone, today)
  const filtered = preset !== 'any' || archive !== 'active' || publication !== null || !!search.trim()

  // Live sessions lead the list unless a filter only ended sessions can match is set.
  const term = search.trim().toLowerCase()
  const liveRows = archive === 'archived' || publication !== null ? [] : live.filter((s) =>
    `${s.schedule_title} ${s.group_name ?? ''} ${s.level_name ?? ''} ${s.track_name ?? ''} ${s.started_by_name ?? ''}`.toLowerCase().includes(term))
  const liveSection = liveRows.length > 0 && (
    <View>
      <View style={styles.day}>
        <Text style={[styles.dayTitle, { color: colors.label }]}>Live now</Text>
        <Text style={[styles.small, { color: colors.secondary }]}>{liveRows.length}</Text>
      </View>
      <Tile>
        {liveRows.map((s) => {
          const since = clockTime(s.started_at, timeZone)
          return (
            <Row key={s.id} title={s.schedule_title} trailing={<LiveBadge />} onPress={() => onOpenLive(s)}
              meta={(
                <ScheduleMeta level={levelBadge(s)} audience={null}>
                  <IconBadge icon="clock-01" text={`Since ${since}`} />
                </ScheduleMeta>
              )}
              label={[s.schedule_title, 'Live', s.level_name, `Started ${since}`].filter(Boolean).join(', ')} />
          )
        })}
      </Tile>
    </View>
  )

  let body
  if (!model.sessions.length) {
    body = model.state.kind === 'failed' ? <Empty text={model.state.message} action="Retry" onAction={() => void model.load()} />
      : model.state.kind === 'loaded' ? <Empty text={filtered ? 'No matching sessions' : 'No ended sessions yet'} action={filtered ? 'Clear filters' : undefined}
        onAction={() => { setSearch(''); setPreset('any'); setArchive('active'); setPublication(null) }} />
      : <HistoryListSkeleton />
  } else {
    body = days.map(({ day, title, sessions }, index) => {
      const open = (index < OPEN_DAYS) !== toggled.has(day)
      return (
        <View key={day}>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={`${title}, ${sessions.length} ${sessions.length === 1 ? 'session' : 'sessions'}`}
            onPress={() => toggle(day)} style={styles.day}>
            <Text style={[styles.dayTitle, { color: colors.label }]}>{title}</Text>
            <Text style={[styles.small, { color: colors.secondary }]}>{sessions.length}</Text>
            <Chevron open={open} color={colors.secondary} />
          </Pressable>
          {open && (
            <Tile>
              {sessions.map((s) => {
                const schedule = s.schedule_id ? schedules.find((x) => x.id === s.schedule_id) : undefined
                const name = (schedule && occurrenceName(schedule, day)) || s.schedule_title
                const archived = !!s.session_archived_at
                const actions: MenuItem[] = [
                  ...(s.schedule_id ? [{ key: 'schedule', title: 'View schedule', icon: 'hugeicons-calendar-03', onPress: () => onViewSchedule(s.schedule_id!, schedule?.title ?? s.schedule_title) }] : []),
                  ...(schedule?.can_edit && RNPlatform.OS === 'ios' ? [{ key: 'rename', title: 'Rename', icon: 'hugeicons-pencil-edit-02', onPress: () => onRename(schedule, day, name) }] : []),
                  ...(canArchive ? [archived
                    ? { key: 'restore', title: 'Restore', icon: 'hugeicons-archive-arrow-up', onPress: () => changeArchive(s, 'restore') }
                    : { key: 'archive', title: 'Archive', icon: 'hugeicons-archive-02', destructive: true, onPress: () => changeArchive(s, 'archive') }] : []),
                ]
                // Just the class and when it ran with its attendance: the day header already says which day.
                const times = sessionTimes(s, timeZone)
                const row = (
                  <Row title={name} trailing={<HistoryTags session={s} />} onPress={() => onOpen(s)}
                    meta={(
                      <ScheduleMeta level={levelBadge(s)} audience={null}>
                        <IconBadge icon="clock-01" text={times} />
                        <IconBadge icon="user-check-01" text={attendance(s)} label={attendanceLabel(s)} />
                      </ScheduleMeta>
                    )}
                    label={[name, s.level_name, times, attendanceLabel(s), s.publication && PUBLICATION[s.publication], archived && 'Archived'].filter(Boolean).join(', ')} />
                )
                return actions.length
                  ? <Popup key={s.id} longPress items={actions} accessibilityLabel={`Actions for ${name}`}>{row}</Popup>
                  : <View key={s.id}>{row}</View>
              })}
            </Tile>
          )}
        </View>
      )
    })
  }

  const scroll = usePageScroll(({ nativeEvent: { layoutMeasurement, contentOffset, contentSize } }) => {
    if (layoutMeasurement.height + contentOffset.y >= contentSize.height - 300 && model.hasMore && !model.loadMoreError) void model.loadMore()
  })
  return (
    <Animated.ScrollView style={{ flex: 1 }} keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled"
      contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]} refreshControl={<RefreshControl {...refresh} />}
      onScroll={scroll.onScroll} scrollEventThrottle={scroll.scrollEventThrottle} {...scroll.inset}>
      <PageTop inset={16} offsetTop={12} style={styles.pinned}>
      {header}
      <SearchField value={search} onChange={setSearch} label="Class, group or staff" />
      {/* One row of filters, scrolling sideways when they don't fit. */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterScroll} contentContainerStyle={styles.filters}>
        <platform.PillMenu title={DATE_PRESETS[preset]} accessibilityLabel={`Date, ${DATE_PRESETS[preset]}`}
          items={(Object.keys(DATE_PRESETS) as DatePreset[]).map((k) => ({ key: k, title: DATE_PRESETS[k], checked: preset === k, onPress: () => setPreset(k) }))} />
        <platform.PillMenu title={ARCHIVE[archive]} accessibilityLabel={`Sessions, ${ARCHIVE[archive]}`}
          items={(Object.keys(ARCHIVE) as HistoryArchive[]).map((k) => ({ key: k, title: ARCHIVE[k], checked: archive === k, onPress: () => setArchive(k) }))} />
        <platform.PillMenu title={publication ? PUBLICATION[publication] : ANY_STATUS} accessibilityLabel={`Attendance, ${publication ? PUBLICATION[publication] : ANY_STATUS}`}
          items={[{ key: 'any', title: ANY_STATUS, checked: publication === null, onPress: () => setPublication(null) },
            ...(Object.keys(PUBLICATION) as HistoryPublication[]).map((k) => ({ key: k, title: PUBLICATION[k], checked: publication === k, onPress: () => setPublication(k) }))]} />
      </ScrollView>
      </PageTop>
      {model.state.kind === 'failed' && model.sessions.length > 0 && (
        <Notice icon="wifi-off-01" title="Couldn't refresh history" action="Retry" onAction={() => void model.load()} />
      )}
      {liveSection}
      {body}
      {model.isLoadingMore && <InlineBone width={28} height={14} radius={7} label="Loading more history" style={styles.more} />}
      {model.loadMoreError && (
        <Pressable accessibilityRole="button" onPress={() => void model.loadMore()} style={styles.more}>
          <Text style={[styles.small, { color: colors.secondary }]}>Couldn't load more. Retry</Text>
        </Pressable>
      )}
    </Animated.ScrollView>
  )
}

/** Long enough for the context menu's dismissal before an alert presents. */
const MENU_CLOSE_MS = 450

/** The day's disclosure chevron, turning as it opens and closes. */
function Chevron({ open, color }: { open: boolean; color: string }) {
  const [turn] = useState(() => new Animated.Value(open ? 1 : 0))
  useEffect(() => {
    Animated.timing(turn, { toValue: open ? 1 : 0, duration: 240, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }).start()
  }, [open, turn])
  return (
    <Animated.View style={{ transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '90deg'] }) }] }}>
      <FeatureIcon name="chevron-right" size={14} color={color} />
    </Animated.View>
  )
}

/** Archived, and the attendance finalization state when the server reports one (never inferred from its absence). */
// Icons rather than text tags, so the row's time and attendance badges keep their width. The row label speaks them.
const PUBLICATION_ICON: Record<HistoryPublication, string> = { unpublished: 'file-edit', published: 'checkmark-circle-02', pending_corrections: 'alert-02' }

function HistoryTags({ session }: { session: PastSession }) {
  const colors = useColors()
  const state = session.publication
  // Blue, so a finalized session never reads as a green live one.
  const tint = state === 'published' ? colors.blue : state === 'pending_corrections' ? colors.orange : colors.secondary
  const icons = [
    state ? <FeatureIcon key="publication" name={PUBLICATION_ICON[state]} size={18} color={tint} /> : null,
    session.session_archived_at ? <FeatureIcon key="archived" name="archive-02" size={18} color={colors.orange} /> : null,
  ].filter(Boolean)
  return icons.length ? <View style={styles.tags}>{icons}</View> : null
}

/** Matches HistoryView day sections: collapsible day header over grouped session rows with meta badges. */
function HistoryListSkeleton() {
  return (
    <View accessible accessibilityLabel="Loading history" style={styles.skeletonDays}>
      {[3, 2].map((count, section) => (
        <View key={section}>
          <View style={styles.day}>
            <BoneLine height={22} size={14} width={section === 0 ? 112 : 136} />
            <View style={styles.skeletonSpacer} />
            <BoneLine height={16} size={11} width={18} />
          </View>
          <Tile>
            {Array.from({ length: count }).map((_, i) => (
              <View key={i} style={styles.skeletonRow}>
                <View style={styles.skeletonText}>
                  <BoneLine height={20} size={14} width={i % 2 === 0 ? '64%' : '50%'} />
                  <View style={styles.skeletonMeta}>
                    <Bone style={styles.skeletonBadge} />
                    <Bone style={styles.skeletonBadgeWide} />
                    <Bone style={styles.skeletonBadge} />
                  </View>
                </View>
                <Bone style={styles.skeletonTag} />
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
  tags: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  content: { paddingHorizontal: 16, paddingTop: 12, gap: 4 },
  // Bleeds to the screen edges so pills scroll under them, padded back to the page's inset.
  filterScroll: { marginHorizontal: -16 },
  filters: { flexDirection: 'row', gap: 8, paddingHorizontal: 16 },
  day: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40, paddingHorizontal: 4 },
  dayTitle: { fontSize: 17, fontWeight: '600', flex: 1 },
  small: { fontSize: 14 },
  more: { alignSelf: 'center', paddingVertical: 12 },
  skeletonDays: { gap: 10 },
  skeletonSpacer: { flex: 1 },
  skeletonRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, minHeight: 56 },
  skeletonText: { flex: 1, minWidth: 0, gap: 4 },
  skeletonMeta: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  skeletonBadge: { width: 48, height: 22, borderRadius: 11 },
  skeletonBadgeWide: { width: 84, height: 22, borderRadius: 11 },
  skeletonTag: { width: 20, height: 20, borderRadius: 10 },
})
