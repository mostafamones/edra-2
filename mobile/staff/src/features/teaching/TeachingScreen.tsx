import { useEffect, useRef, useState } from 'react'
import { Alert, Animated, Platform as RNPlatform, PixelRatio, Pressable, RefreshControl, StyleSheet, View } from 'react-native'
import { PageSlot, PageTop, usePageScroll } from '../../chrome/PageTop.tsx'
import { Bone, BoneLine, InlineBone, Notice, Text } from '../../design/components.tsx'
import { Popup } from '../../platform/chrome/Controls'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import type { LiveSession, StartableSchedule } from '../sessions/contract.ts'
import type { LiveSessionsModel } from '../sessions/live.ts'
import { sameContext, type AcademyContext } from '../sessions/port.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import { Unavailable } from '../sessions/screens/parts.tsx'
import type { MenuItem, SessionsPlatform } from '../sessions/screens/platform.ts'
import { useRefresh } from '../sessions/screens/SessionsHomeScreen.tsx'
import { startDialog } from '../sessions/screens/StartSessionScreen.tsx'
import { useThemeColors as useColors } from '../../design/colors.ts'
import type { StartSessionModel } from '../sessions/start.ts'
import { academyNow, agenda, agendaTitle, meetingCount, occurrenceName, type AgendaItem, type Day } from './calendar.ts'
import { CalendarStrip } from './CalendarStrip.tsx'
import { useTeachingPalette } from './palette.ts'
import type { PastSession } from './contract.ts'
import { GroupsView } from './GroupsView.tsx'
import { HistoryView } from './HistoryView.tsx'
import { ScheduleCommands, type TeachingDeps } from './models.ts'
import { SchedulesView } from './SchedulesView.tsx'
import type { TimetableModel } from './timetable.ts'
import { ScheduleMeta, ViewSwitcher, type TeachingView } from './ui.tsx'
import { scheduleAudience, scheduleMeta, type ScheduleAudience } from './schedules.ts'
import { shortLevel } from '../students/present.ts'
import { clockTime, wallClock } from '../../core/clock.ts'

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
  /** Opens the group editor for a new group (optionally in a grade). */
  /** An ended session from History; its screen loads everything else from the server. */
  onOpenPast: (session: PastSession) => void
  /** Opens the announcements composer prefilled for a live session or future planned class. */
  onAnnounce?: (target: { sessionId: string } | { scheduleId: string; date: string; time: string }) => void
  /** Incremented by external Live Sessions shortcuts to return Teaching to today's Agenda. */
  agendaRequest?: number
  /** The academy-local day an agenda request opens on; today when null. */
  agendaDay?: string | null
  /** Which view shows; the shell's navigation chooses it (Agenda's Agenda and Schedules, Groups, or Sessions' History). */
  view: TeachingView
  onView: (view: TeachingView) => void
  /** The caller's academy role, for menu actions the server also checks (archiving sessions). */
  role: string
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
  const [picked, setPicked] = useState<Day | null>(() => (props.agendaRequest ? props.agendaDay ?? null : null))
  const [commands] = useState(() => new ScheduleCommands(context, props.deps))
  const [expanded, setExpanded] = useState(false)
  // The calendar handle is held: the page stops scrolling so the drag belongs to the calendar.
  const [calendarDrag, setCalendarDrag] = useState(false)
  const { view, onView: setView } = props
  const lastAgendaRequest = useRef(props.agendaRequest ?? 0)
  useEffect(() => {
    const request = props.agendaRequest ?? 0
    if (request <= lastAgendaRequest.current) return
    lastAgendaRequest.current = request
    setView('agenda')
    setPicked(props.agendaDay ?? null)
  }, [props.agendaRequest])
  const selected = picked ?? today
  // Where the page sits, so a calendar drag can freeze it at the touch and put it back if it moved anyway.
  const pageY = useRef(0)
  const scroll = usePageScroll((event) => { pageY.current = event.nativeEvent.contentOffset.y })
  const page = useRef<{ setNativeProps(props: object): void; scrollTo(options: { y: number; animated: boolean }): void } | null>(null)
  const dragFrom = useRef<number | null>(null)
  const onCalendarDrag = (active: boolean) => {
    // Touch-down and the drag's start both report; the first one records where the page was.
    if (active === (dragFrom.current !== null)) return
    // Set on the native view right away: a re-render arrives after the scroll view has already started its own pull.
    page.current?.setNativeProps({ scrollEnabled: !active })
    if (active) dragFrom.current = pageY.current
    else {
      const from = dragFrom.current!
      dragFrom.current = null
      if (Math.abs(pageY.current - from) > 0.5) page.current?.scrollTo({ y: from, animated: true })
    }
    setCalendarDrag(active)
  }
  const liveSchedules = new Set<string>([
    ...live.sessions.flatMap((s) => (s.schedule_id ? [s.schedule_id] : [])),
    ...props.directory.schedules.flatMap((s) => (s.live_session_id ? [s.id] : [])),
  ])
  // Only Agenda has a switch (Agenda / Schedules); Groups and Sessions (History) are destinations of their own.
  const switcher = view === 'agenda' || view === 'schedules'
    ? <View style={styles.switcher}><ViewSwitcher value={view} onChange={setView} views={['agenda', 'schedules']} /></View>
    : null

  // Naming is per occurrence: this day's session only, never the schedule. Typing the title back clears the name.
  const saveName = async (schedule: StartableSchedule, day: Day, value: string) => {
    const name = value.trim() === schedule.title ? '' : value.trim()
    if (name === (occurrenceName(schedule, day) ?? '')) return
    const outcome = await commands.nameOccurrence(schedule.id, day, name)
    if (!outcome) return
    // The agenda's timetable and the full list (History's names) both carry occurrence names.
    if (outcome.ok) { void props.directory.load(); return void model.load(context) }
    platform.present({ style: 'alert', title: "Couldn't rename session", message: outcome.message, actions: [{ title: 'OK', role: 'cancel' }] })
  }
  // Chosen from the long-press menu: the prompt waits for the menu's dismissal so the two presentations don't overlap.
  const rename = (schedule: StartableSchedule, day: Day, current: string) => setTimeout(() =>
    Alert.prompt('Rename session', undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Save', isPreferred: true, onPress: (value?: string) => void saveName(schedule, day, value ?? '') },
    ], 'plain-text', current), MENU_CLOSE_MS)
  const archiveSession = async (session: PastSession, action: 'archive' | 'restore') => {
    const outcome = await commands.changeSessionArchive(session.id, action)
    if (!outcome) return null
    return outcome.ok ? null : outcome.message
  }
  // Groups, Schedules and History stay mounted under their pushed pages, so search, filters and scroll survive a visit.
  const others = (
    <>
      {view === 'groups' && <GroupsView context={context} deps={props.deps} liveSchedules={liveSchedules} platform={platform} header={null}
        onOpen={(group) => props.onOpenGroup(group.id, group.name)} />}
      {view === 'schedules' && <SchedulesView directory={props.directory} liveSchedules={liveSchedules} platform={platform} header={null}
        onOpen={(schedule) => props.onOpenSchedule(schedule.id, schedule.title)}
        onStart={(schedule) => {
          const session = live.sessions.find((x) => x.schedule_id === schedule.id)
          if (session) props.onOpenSession(session)
          else platform.present(startDialog(schedule, academyName, () => void start.start(schedule, academyName, context, true)))
        }} />}
      {view === 'history' && today && zone && <HistoryView context={context} deps={props.deps} timeZone={zone} today={today} platform={platform} header={null} onOpen={props.onOpenPast}
        live={live.sessions} onOpenLive={props.onOpenSession}
        schedules={props.directory.schedules} canArchive={MANAGERS.has(props.role)} onViewSchedule={props.onOpenSchedule} onRename={rename} onArchive={archiveSession} />}
    </>
  )
  if (view !== 'agenda') {
    const historyWaiting = view === 'history' && (!today || !zone)
    return (
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        {/* The switch pins with each view's search and filters; while waiting it stays fixed above the state. */}
        <PageSlot kind="controls" node={switcher}>
          {historyWaiting ? (
            timetable.state.kind === 'failed'
              ? <Unavailable title="Couldn't load schedules" message={timetable.state.message} action="Retry" onAction={() => void model.load(context)} />
              : <HistoryWaitingSkeleton />
          ) : others}
        </PageSlot>
      </View>
    )
  }

  // Without a first answer there is no academy day to show, but Groups, Schedules and History stay reachable.
  if (timetable.state.kind === 'failed' && !today) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <PageSlot kind="controls" node={switcher}>
          <Unavailable title="Couldn't load schedules" message={timetable.state.message} action="Retry" onAction={() => void model.load(context)} />
        </PageSlot>
      </View>
    )
  }
  if (!today || !selected) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <PageSlot kind="controls" node={switcher}>
          <AgendaSkeleton />
        </PageSlot>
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
      {/* The switch goes to the page's PageTop like the other views' controls, under the title rather than above the page. */}
      <PageSlot kind="controls" node={switcher}>
      <Animated.ScrollView
        ref={page as never}
        style={{ flex: 1 }}
        scrollEnabled={!calendarDrag}
        onScroll={scroll.onScroll}
        scrollEventThrottle={scroll.scrollEventThrottle} {...scroll.inset}
        contentContainerStyle={[styles.agenda, { paddingBottom: bottom + 24 }]}
        refreshControl={<RefreshControl {...refresh} />}
      >
        {/* The page title and the calendar strip scroll away under the page's top bar. */}
        <PageTop inset={16} offsetTop={16} style={styles.calendarPin}>
          <View style={[styles.calendarBleed, styles.calendarTop]}>
            <CalendarStrip selected={selected} today={today} expanded={expanded} onExpand={setExpanded} onSelect={setPicked}
              count={(day) => meetingCount(timetable.schedules, day)} onDragging={onCalendarDrag} />
          </View>
          <View style={[styles.hairline, styles.calendarBleed, { backgroundColor: colors.separator }]} />
        </PageTop>
        <View style={styles.dayLine}>
          <Text accessibilityRole="header" style={[styles.dayTitle, { color: colors.label }]}>{agendaTitle(selected, today)}</Text>
        </View>
        {timetable.state.kind === 'failed' && (
          // Offline: the last answer stays readable (read-only) with when it was fetched.
          <Notice icon="wifi-off-01" title="Couldn't refresh schedules" action="Retry" onAction={() => void model.load(context)}
            detail={timetable.loadedAt ? `Last updated ${clockTime(timetable.loadedAt, zone)}` : null} />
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
          <View style={styles.starting} accessibilityLiveRegion="polite"><InlineBone width={18} height={18} radius={9} /><Text style={[styles.small, { color: colors.secondary }]}>Starting…</Text></View>
        )}
        {!timetable.hasOpenYear && <Text style={[styles.empty, { color: colors.secondary }]}>No open academic year</Text>}
        {timetable.hasOpenYear && !items.length && (timetable.state.kind === 'loading' && !timetable.schedules.length
          ? <AgendaRowsSkeleton rows={3} label="Loading sessions" />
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
          const onPress = item.kind === 'live' ? () => props.onOpenSession(item.session) : item.startable ? () => confirm(item.occurrence.schedule) : undefined
          const schedule = item.kind === 'planned' ? item.occurrence.schedule : timetable.schedules.find((s) => s.id === item.session.schedule_id)
          const day = item.kind === 'planned' ? selected : academyNow(zone!, new Date(item.session.started_at)).day
          const name = schedule ? occurrenceName(schedule, day) : null
          const actions: MenuItem[] = [
            ...(onPress ? [{ key: 'start', title: item.kind === 'live' ? 'Open session' : item.live ? 'Join live session' : 'Start session', icon: 'hugeicons-play', onPress }] : []),
            ...(schedule?.can_edit && RNPlatform.OS === 'ios' ? [{ key: 'rename', title: 'Rename', icon: 'hugeicons-pencil-edit-02', onPress: () => rename(schedule, day, name ?? schedule.title) }] : []),
            ...(announce ? [{ key: 'announce', title: 'Add announcement', icon: 'hugeicons-megaphone-01', onPress: announce }] : []),
          ]
          return (
            <Entry key={item.kind === 'live' ? `live:${item.session.id}` : `plan:${item.occurrence.schedule.id}:${item.occurrence.startsAt}`}
              item={item} name={name} disabled={start.isStarting} onPress={onPress} actions={actions} />
          )
        })}
        {timetable.truncated && <Text style={[styles.small, styles.refreshFailed, { color: colors.secondary }]}>Some schedules didn't load.</Text>}
      </Animated.ScrollView>
      </PageSlot>
    </View>
  )
}

/** Long enough for the context menu's dismissal animation to finish. */
const MENU_CLOSE_MS = 450
const MANAGERS = new Set(['owner', 'head_admin', 'admin'])

const hm = (time: string) => time.slice(0, 5)

/** The agenda's time column at the default text size. */
const TIME_WIDTH = 62

function Entry({ item, name, onPress, disabled, actions }: {
  item: AgendaItem
  /** The staff's name for this occurrence, replacing the schedule title. */
  name: string | null
  onPress?: () => void
  disabled: boolean
  /** Shown on long press. */
  actions: MenuItem[]
}) {
  const colors = useColors()
  const palette = useTeachingPalette()
  let start: string, end: string | null, title: string, detail: string, stripe: string | undefined, badge: string | null = null
  let who: { level: string | null; audience: ScheduleAudience }
  if (item.kind === 'live') {
    const s = item.session
    start = wallClock(item.at, { compact: true })
    end = null
    title = name ?? s.schedule_title
    who = {
      level: s.level_name?.trim() ? shortLevel(s.level_name.trim()) : null,
      audience: scheduleAudience({ title: s.schedule_title, group_name: s.group_name, track_name: s.track_name, audience: s.track_name ? 'program' : 'level' }),
    }
    detail = s.location?.trim() ?? ''
    stripe = palette.accent
    badge = 'Live'
  } else {
    const { schedule, startsAt, endsAt } = item.occurrence
    start = wallClock(startsAt, { compact: true })
    end = wallClock(endsAt, { compact: true })
    title = name ?? schedule.title
    who = scheduleMeta(schedule, '')
    detail = [schedule.location?.trim(), schedule.mandatory ? null : 'Optional'].filter(Boolean).join(' · ')
    stripe = item.startable && !item.live ? palette.accent : undefined
    if (item.live) badge = 'Live'
  }
  const live = badge !== null
  const label = [title, live ? 'Live' : null, who.level, who.audience && (who.audience.kind === 'group' ? `Group ${who.audience.name ?? ''}`.trim() : `Track ${who.audience.name}`), end ? `${start} to ${end}` : `Started ${start}`, detail].filter(Boolean).join(', ')
  const body = (
    <>
      {/* Wide enough for "12:30pm" on one line at the current text size; the card takes what's left. */}
      <View style={[styles.time, { width: Math.round(TIME_WIDTH * PixelRatio.getFontScale()) }]}>
        <Text numberOfLines={1} style={[styles.timeText, { color: live ? palette.accent : colors.label }]}>{start}</Text>
        {end && <Text numberOfLines={1} style={[styles.small, { color: colors.secondary }]}>{end}</Text>}
      </View>
      <View style={[styles.card, { backgroundColor: live ? palette.liveFill : colors.tile, borderColor: live ? 'transparent' : colors.separator }]}>
        <View style={[styles.stripe, { backgroundColor: stripe ?? colors.secondary }, !stripe && styles.faint]} />
        <View style={styles.titleLine}>
          <Text numberOfLines={2} style={[styles.title, styles.flex, { color: colors.label }]}>{title}</Text>
          {live ? (
            <View style={styles.badge}><View style={[styles.dot, { backgroundColor: palette.accent }]} /><Text style={[styles.badgeText, { color: palette.accent }]}>Live</Text></View>
          ) : onPress ? <FeatureIcon name="chevron-right" size={16} color={colors.secondary} /> : null}
        </View>
        <ScheduleMeta level={who.level} audience={who.audience} text={detail || null} />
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
  if (!actions.length) return main
  return <Popup longPress items={actions} accessibilityLabel={`Actions for ${title}`}>{main}</Popup>
}

const AGENDA_WIDTHS = ['64%', '50%', '72%', '56%'] as const

/** Matches Teaching Agenda: week strip, day heading, and time-column session cards. */
function AgendaSkeleton() {
  const colors = useColors()
  return (
    <View accessible accessibilityLabel="Loading schedules" style={styles.agenda}>
      <View style={styles.skeletonCalendar}>
        <View style={styles.skeletonCalendarBar}>
          <BoneLine height={23} size={15} width={116} />
          <View style={styles.skeletonArrows}>
            <Bone style={styles.skeletonArrow} />
            <Bone style={styles.skeletonArrow} />
          </View>
        </View>
        <View style={styles.skeletonWeek}>
          {Array.from({ length: 7 }).map((_, i) => (
            <View key={i} style={styles.skeletonDay}>
              <Bone style={styles.skeletonWeekday} />
              <Bone style={styles.skeletonDayCircle} />
            </View>
          ))}
        </View>
        <View style={styles.skeletonHandle}>
          <Bone style={styles.skeletonGrip} />
        </View>
      </View>
      <View style={[styles.hairline, styles.calendarBleed, { backgroundColor: colors.separator }]} />
      <View style={styles.dayLine}>
        <BoneLine height={22} size={15} width={84} />
      </View>
      <AgendaRowsSkeleton rows={4} />
    </View>
  )
}

/** Matches agenda entry rows: start/end time column beside a striped session card. */
function AgendaRowsSkeleton({ rows, label }: { rows: number; label?: string }) {
  const colors = useColors()
  const timeWidth = Math.round(TIME_WIDTH * PixelRatio.getFontScale())
  return (
    <View accessible={!!label} accessibilityLabel={label} style={styles.skeletonEntries}>
      {Array.from({ length: rows }).map((_, i) => (
        <View key={i} style={styles.entryMain}>
          <View style={[styles.time, { width: timeWidth, gap: 4 }]}>
            <BoneLine height={19} size={11} width={44} />
            <BoneLine height={17} size={10} width={36} />
          </View>
          <View style={[styles.card, { backgroundColor: colors.tile, borderColor: colors.separator }]}>
            <View style={[styles.stripe, { backgroundColor: colors.separator }]} />
            <BoneLine height={20} size={13} width={AGENDA_WIDTHS[i % AGENDA_WIDTHS.length]} />
            <View style={styles.skeletonMeta}>
              <Bone style={styles.skeletonBadge} />
              <Bone style={styles.skeletonBadgeWide} />
            </View>
          </View>
        </View>
      ))}
    </View>
  )
}

/** Matches History view while waiting for academy day: search field, filter pills, day heading, and grouped session rows. */
function HistoryWaitingSkeleton() {
  const colors = useColors()
  return (
    <View accessible accessibilityLabel="Loading history" style={styles.agenda}>
      <Bone style={styles.skeletonSearch} />
      <View style={styles.skeletonFilters}>
        <Bone style={[styles.skeletonPill, { width: 88 }]} />
        <Bone style={[styles.skeletonPill, { width: 72 }]} />
        <Bone style={[styles.skeletonPill, { width: 96 }]} />
      </View>
      <BoneLine height={22} size={14} width={96} />
      <View style={[styles.skeletonTile, { backgroundColor: colors.tile, borderColor: colors.separator }]}>
        {[0, 1, 2].map((i) => (
          <View key={i}>
            {i > 0 && <View style={[styles.hairline, { backgroundColor: colors.separator }]} />}
            <View style={styles.skeletonHistoryRow}>
              <View style={styles.skeletonHistoryText}>
                <BoneLine height={20} size={13} width={AGENDA_WIDTHS[i % AGENDA_WIDTHS.length]} />
                <BoneLine height={17} size={10} width="46%" />
              </View>
              <Bone style={styles.skeletonTag} />
            </View>
          </View>
        ))}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  switcher: { paddingHorizontal: 16, paddingTop: 4 },
  calendarPin: { marginBottom: 4 },
  calendarBleed: { marginHorizontal: -16 },
  calendarTop: { marginTop: 12 },
  hairline: { height: StyleSheet.hairlineWidth },
  agenda: { paddingHorizontal: 16, paddingTop: 16, gap: 12 },
  skeletonCalendar: { marginHorizontal: -4, gap: 6 },
  skeletonCalendarBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8, minHeight: 36 },
  skeletonArrows: { flexDirection: 'row', gap: 12 },
  skeletonArrow: { width: 22, height: 22, borderRadius: 11 },
  skeletonWeek: { flexDirection: 'row' },
  skeletonDay: { flex: 1, height: 60, alignItems: 'center', justifyContent: 'center', gap: 6 },
  skeletonWeekday: { width: 12, height: 10, borderRadius: 5 },
  skeletonDayCircle: { width: 32, height: 32, borderRadius: 16 },
  skeletonHandle: { height: 24, alignItems: 'center', justifyContent: 'center' },
  skeletonGrip: { width: 38, height: 4, borderRadius: 2 },
  skeletonEntries: { gap: 12 },
  skeletonMeta: { flexDirection: 'row', gap: 6, marginTop: 2 },
  skeletonBadge: { width: 42, height: 18, borderRadius: 6 },
  skeletonBadgeWide: { width: 76, height: 18, borderRadius: 6 },
  skeletonSearch: { height: 44, borderRadius: 22 },
  skeletonFilters: { flexDirection: 'row', gap: 8 },
  skeletonPill: { height: 34, borderRadius: 17 },
  skeletonTile: { borderRadius: 20, borderWidth: StyleSheet.hairlineWidth * 2, overflow: 'hidden' },
  skeletonHistoryRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 13, minHeight: 62 },
  skeletonHistoryText: { flex: 1, gap: 4 },
  skeletonTag: { width: 52, height: 18, borderRadius: 6 },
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
  entryMain: { flex: 1, flexDirection: 'row', gap: 12, alignItems: 'stretch' },
  past: { opacity: 0.6 },
  pressed: { opacity: 0.6 },
  time: { justifyContent: 'center' },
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
