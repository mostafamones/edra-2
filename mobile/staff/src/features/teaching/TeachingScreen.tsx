import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import { Notice, Text } from '../../design/components.tsx'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import type { LiveSession, StartableSchedule } from '../sessions/contract.ts'
import type { LiveSessionsModel } from '../sessions/live.ts'
import { sameContext, type AcademyContext } from '../sessions/port.ts'
import { deviceTimeZone, scheduleDetails, sessionDetails } from '../sessions/screens/format.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import { Unavailable } from '../sessions/screens/parts.tsx'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import { useRefresh } from '../sessions/screens/SessionsHomeScreen.tsx'
import { startDialog } from '../sessions/screens/StartSessionScreen.tsx'
import { useThemeColors as useColors } from '../../design/colors.ts'
import type { StartSessionModel } from '../sessions/start.ts'
import { academyNow, agenda, agendaTitle, meetingCount, type AgendaItem, type Day } from './calendar.ts'
import { CalendarStrip } from './CalendarStrip.tsx'
import { useTeachingPalette } from './palette.ts'
import type { PastSession } from './contract.ts'
import { GroupsView } from './GroupsView.tsx'
import { HistoryView } from './HistoryView.tsx'
import type { TeachingDeps } from './models.ts'
import { SchedulesView } from './SchedulesView.tsx'
import type { TimetableModel } from './timetable.ts'
import { ViewSwitcher, type TeachingView } from './ui.tsx'

export type TeachingProps = Readonly<{
  academyName: string
  context: AcademyContext
  timetable: TimetableModel
  sessions: LiveSessionsModel
  start: StartSessionModel
  onOpenSession: (session: LiveSession) => void
  onRefresh: () => Promise<unknown>
  /** Groups, Schedules and History. */
  deps: TeachingDeps
  /** Every schedule including archived ones (Schedules view). */
  directory: TimetableModel
  onOpenGroup: (groupId: string, name: string) => void
  onOpenSchedule: (scheduleId: string, title: string) => void
  onCreateSchedule: () => void
  /** Opens the group editor for a new group (optionally in a grade). */
  onCreateGroup?: (levelId: string | null) => void
  /** An ended session from History; its screen loads everything else from the server. */
  onOpenPast: (session: PastSession) => void
  /** Opens the announcements composer prefilled for a live session or future planned class. */
  onAnnounce?: (target: { sessionId: string } | { scheduleId: string; date: string; time: string }) => void
  /** Incremented by external Live Sessions shortcuts to return Teaching to today's Agenda. */
  agendaRequest?: number
  platform: Pick<SessionsPlatform, 'present' | 'useBottomInset' | 'PillMenu' | 'Menu'>
}>

/** Re-renders each minute so today and finished meetings follow the clock. */
function useMinute() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(timer)
  }, [])
  return now
}

/**
 * Teaching landing: the academy-local calendar (compact week, expandable month) and the selected day's agenda.
 * Today's live sessions open directly; today's unfinished planned meetings open the explicit start (or join)
 * confirmation. Mounted per academy selection, so the selected day never carries to another academy.
 */
export function TeachingScreen(props: TeachingProps) {
  const { timetable: model, sessions: live, start, context, academyName, platform } = props
  const colors = useColors()
  const timetable = useModel(model)
  useModel(live)
  useModel(start)
  const now = useMinute()
  const bottom = platform.useBottomInset()
  const refresh = useRefresh(props.onRefresh)
  const zone = timetable.timeZone
  const clock = zone ? academyNow(zone, now) : null
  const today: Day | null = clock?.day ?? timetable.today
  const [picked, setPicked] = useState<Day | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [view, setView] = useState<TeachingView>('agenda')
  const lastAgendaRequest = useRef(props.agendaRequest ?? 0)
  useEffect(() => {
    const request = props.agendaRequest ?? 0
    if (request <= lastAgendaRequest.current) return
    lastAgendaRequest.current = request
    setView('agenda')
    setPicked(null)
  }, [props.agendaRequest])
  const selected = picked ?? today
  const liveSchedules = new Set<string>([
    ...live.sessions.flatMap((s) => (s.schedule_id ? [s.schedule_id] : [])),
    ...props.directory.schedules.flatMap((s) => (s.live_session_id ? [s.id] : [])),
  ])
  const switcher = <View style={styles.switcher}><ViewSwitcher value={view} onChange={setView} /></View>

  // Groups, Schedules and History stay mounted under their pushed pages, so search, filters and scroll survive a visit.
  const others = (
    <>
      {view === 'groups' && <GroupsView context={context} deps={props.deps} liveSchedules={liveSchedules} platform={platform} header={null}
        onOpen={(group) => props.onOpenGroup(group.id, group.name)} onCreate={props.onCreateGroup} />}
      {view === 'schedules' && <SchedulesView directory={props.directory} liveSchedules={liveSchedules} platform={platform} header={null}
        onOpen={(schedule) => props.onOpenSchedule(schedule.id, schedule.title)} onCreate={props.onCreateSchedule} />}
      {view === 'history' && today && zone && <HistoryView context={context} deps={props.deps} timeZone={zone} today={today} platform={platform} header={null} onOpen={props.onOpenPast} />}
    </>
  )
  if (view !== 'agenda') {
    const historyWaiting = view === 'history' && (!today || !zone)
    return (
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        {switcher}
        {historyWaiting ? (
          timetable.state.kind === 'failed'
            ? <Unavailable title="Couldn't load schedules" message={timetable.state.message} action="Retry" onAction={() => void model.load(context)} />
            : <View style={styles.center}><ActivityIndicator accessibilityLabel="Loading" /></View>
        ) : others}
      </View>
    )
  }

  // Without a first answer there is no academy day to show, but Groups, Schedules and History stay reachable.
  if (timetable.state.kind === 'failed' && !today) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        {switcher}
        <Unavailable title="Couldn't load schedules" message={timetable.state.message} action="Retry" onAction={() => void model.load(context)} />
      </View>
    )
  }
  if (!today || !selected) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        {switcher}
        <View style={styles.center}><ActivityIndicator accessibilityLabel="Loading schedules" /></View>
      </View>
    )
  }

  const items = agenda({ day: selected, today, now: clock?.time ?? '00:00:00', timeZone: zone!, schedules: timetable.schedules, live: live.sessions })
  const begin = (schedule: StartableSchedule) => void start.start(schedule, academyName, context, true)
  const confirm = (schedule: StartableSchedule) => platform.present(startDialog(schedule, academyName, () => begin(schedule)))

  // An agenda start that didn't get an answer (or was refused) reports here; Retry reuses its key.
  const attempt = start.attempt
  const notice = !start.isPickerPresented && attempt && sameContext(attempt.context, context) && (start.phase.kind === 'uncertain' || start.phase.kind === 'failed')
    ? start.phase.message : null
  const retry = notice && start.phase.kind === 'uncertain' ? timetable.schedules.find((s) => s.id === attempt!.scheduleId) : undefined

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      {switcher}
      <CalendarStrip selected={selected} today={today} expanded={expanded} onExpand={setExpanded} onSelect={setPicked}
        count={(day) => meetingCount(timetable.schedules, day)} />
      <View style={[styles.hairline, { backgroundColor: colors.separator }]} />
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[styles.agenda, { paddingBottom: bottom + 24 }]}
        refreshControl={<RefreshControl {...refresh} />}
      >
        <View style={styles.dayLine}>
          <Text accessibilityRole="header" style={[styles.dayTitle, { color: colors.label }]}>{agendaTitle(selected, today)}</Text>
          {!!zone && zone !== deviceTimeZone() && <Text style={[styles.small, { color: colors.secondary }]}>{zoneName(zone)} time</Text>}
        </View>
        {timetable.state.kind === 'failed' && (
          // Offline: the last answer stays readable (read-only) with when it was fetched.
          <Notice icon="wifi-off-01" title="Couldn't refresh schedules" action="Retry" onAction={() => void model.load(context)}
            detail={timetable.loadedAt ? `Last updated ${timetable.loadedAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: zone ?? undefined })}` : null} />
        )}
        {notice && (
          <View style={[styles.notice, { backgroundColor: colors.fill }]} accessibilityLiveRegion="polite">
            <Text style={[styles.small, styles.flex, { color: colors.label }]}>{notice}</Text>
            {retry && (
              <Pressable accessibilityRole="button" hitSlop={6} onPress={() => begin(retry)} disabled={start.isStarting}>
                <Text style={[styles.small, styles.strong, { color: colors.accentText }]}>Retry</Text>
              </Pressable>
            )}
          </View>
        )}
        {start.isStarting && !start.isPickerPresented && (
          <View style={styles.starting} accessibilityLiveRegion="polite"><ActivityIndicator /><Text style={[styles.small, { color: colors.secondary }]}>Starting…</Text></View>
        )}
        {!timetable.hasOpenYear && <Text style={[styles.empty, { color: colors.secondary }]}>No open academic year</Text>}
        {timetable.hasOpenYear && !items.length && (timetable.state.kind === 'loading' && !timetable.schedules.length
          ? <ActivityIndicator style={styles.pending} />
          : <Text style={[styles.empty, { color: colors.secondary }]}>No sessions</Text>)}
        {items.map((item) => {
          const announce = !props.onAnnounce ? undefined
            : item.kind === 'live' ? () => props.onAnnounce!({ sessionId: item.session.id })
            : !item.past ? () => props.onAnnounce!(
                item.live && item.occurrence.schedule.live_session_id
                  ? { sessionId: item.occurrence.schedule.live_session_id }
                  : { scheduleId: item.occurrence.schedule.id, date: selected, time: hm(item.occurrence.startsAt) },
              )
            : undefined
          return (
            <Entry key={item.kind === 'live' ? `live:${item.session.id}` : `plan:${item.occurrence.schedule.id}:${item.occurrence.startsAt}`}
              item={item} disabled={start.isStarting} platform={platform}
              onPress={item.kind === 'live' ? () => props.onOpenSession(item.session) : item.startable ? () => confirm(item.occurrence.schedule) : undefined}
              onAnnounce={announce} />
          )
        })}
        {timetable.truncated && <Text style={[styles.small, styles.refreshFailed, { color: colors.secondary }]}>Some schedules didn't load.</Text>}
      </ScrollView>
    </View>
  )
}

const zoneName = (zone: string) => (zone.split('/').pop() ?? zone).replace(/_/g, ' ')
const hm = (time: string) => time.slice(0, 5)

function Entry({ item, onPress, onAnnounce, disabled, platform }: {
  item: AgendaItem
  onPress?: () => void
  onAnnounce?: () => void
  disabled: boolean
  platform: Pick<SessionsPlatform, 'Menu'>
}) {
  const colors = useColors()
  const palette = useTeachingPalette()
  let start: string, end: string | null, title: string, detail: string, stripe: string | undefined, badge: string | null = null
  if (item.kind === 'live') {
    const s = item.session
    start = hm(item.at)
    end = null
    title = s.schedule_title
    detail = sessionDetails(s)
    stripe = palette.accent
    badge = 'Live'
  } else {
    const { schedule, startsAt, endsAt } = item.occurrence
    start = hm(startsAt)
    end = hm(endsAt)
    title = schedule.title
    detail = [scheduleDetails(schedule), schedule.mandatory ? null : 'Optional'].filter(Boolean).join(' · ')
    stripe = item.startable && !item.live ? palette.accent : undefined
    if (item.live) badge = 'Live'
  }
  const live = badge !== null
  const label = [title, live ? 'Live' : null, end ? `${start} to ${end}` : `Started ${start}`, detail].filter(Boolean).join(', ')
  const body = (
    <>
      <View style={styles.time}>
        <Text style={[styles.timeText, { color: live ? palette.accent : colors.label }]}>{start}</Text>
        {end && <Text style={[styles.small, { color: colors.secondary }]}>{end}</Text>}
      </View>
      <View style={[styles.card, { backgroundColor: live ? palette.liveFill : colors.tile, borderColor: live ? 'transparent' : colors.separator }]}>
        <View style={[styles.stripe, { backgroundColor: stripe ?? colors.secondary }, !stripe && styles.faint]} />
        <View style={styles.titleLine}>
          <Text numberOfLines={2} style={[styles.title, styles.flex, { color: colors.label }]}>{title}</Text>
          {live ? (
            <View style={styles.badge}><View style={[styles.dot, { backgroundColor: palette.accent }]} /><Text style={[styles.badgeText, { color: palette.accent }]}>Live</Text></View>
          ) : onPress ? <FeatureIcon name="chevron-right" size={16} color={colors.secondary} /> : null}
        </View>
        {!!detail && <Text numberOfLines={2} style={[styles.small, { color: colors.secondary }]}>{detail}</Text>}
      </View>
    </>
  )
  const past = item.kind === 'planned' && item.past
  const main = !onPress
    ? <View accessible accessibilityLabel={label} style={[styles.entryMain, past && styles.past]}>{body}</View>
    : (
      <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={item.kind === 'live' ? 'Opens the session' : live ? 'Joins the live session' : 'Starts a session'}
        accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.entryMain, pressed && styles.pressed]}>
        {body}
      </Pressable>
    )
  if (!onAnnounce) return main
  return (
    <View style={styles.entryRow}>
      {main}
      <platform.Menu
        items={[{ key: 'announce', title: 'Announce', icon: 'hugeicons-megaphone-01', onPress: onAnnounce }]}
        accessibilityLabel={`Actions for ${title}`}
        style={styles.menuButton}
      >
        <FeatureIcon name="more-horizontal" size={18} color={colors.secondary} />
      </platform.Menu>
    </View>
  )
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  switcher: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 8 },
  hairline: { height: StyleSheet.hairlineWidth },
  agenda: { paddingHorizontal: 16, paddingTop: 16, gap: 12 },
  dayLine: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, marginBottom: 2 },
  dayTitle: { fontSize: 17, lineHeight: 22, fontWeight: '600' },
  small: { fontSize: 14, lineHeight: 19 },
  strong: { fontWeight: '600' },
  flex: { flex: 1 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 14, padding: 12 },
  starting: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  empty: { textAlign: 'center', paddingVertical: 32, fontSize: 15 },
  pending: { paddingVertical: 32 },
  refreshFailed: { alignSelf: 'center', paddingVertical: 8 },
  entryMain: { flex: 1, flexDirection: 'row', gap: 10, alignItems: 'stretch' },
  entryRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  menuButton: { minWidth: 32, minHeight: 36, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  past: { opacity: 0.6 },
  pressed: { opacity: 0.6 },
  time: { width: 50, paddingTop: 13 },
  timeText: { fontSize: 14, lineHeight: 19, fontWeight: '600', fontVariant: ['tabular-nums'] },
  card: { flex: 1, borderRadius: 17, borderWidth: StyleSheet.hairlineWidth * 2, paddingVertical: 13, paddingLeft: 20, paddingRight: 14, gap: 3 },
  stripe: { position: 'absolute', left: 8, top: 14, bottom: 14, width: 3, borderRadius: 2 },
  faint: { opacity: 0.4 },
  titleLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: 16, lineHeight: 21, fontWeight: '600' },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  badgeText: { fontSize: 13, fontWeight: '600' },
})
