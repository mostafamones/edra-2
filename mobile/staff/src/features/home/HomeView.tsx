import { FONTS } from '../../design/fonts.ts'
import { DIVIDER } from '../../design/divider.ts'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { LevelBadge } from '../students/ui.tsx'
import { useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentRef, type ReactNode } from 'react'
import { Animated, Image, PixelRatio, Pressable, type NativeScrollEvent, type NativeSyntheticEvent, RefreshControl, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native'
import { Bone, Card, Notice, Rise, Skeleton, Text } from '../../design/components.tsx'
import { useTheme, type Theme } from '../../design/theme.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import type { Academy } from '../access/academies.ts'
import type { AssignmentSummary } from '../assignments/api.ts'
import type { AssignmentsModel } from '../assignments/assignments.ts'
import { useModel as useAssignments } from '../assignments/ui.tsx'
import type { LiveSession } from '../sessions/contract.ts'
import type { LiveSessionsModel } from '../sessions/live.ts'
import { deviceTimeZone, sessionDetails } from '../sessions/screens/format.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import { useRefresh } from '../sessions/screens/SessionsHomeScreen.tsx'
import type { AttentionItem, Chat, Person, StaffHome } from './api.ts'
import { Avatar } from './Avatar.tsx'
import { shortcutCardWidth, stackShortcuts, statCardWidth } from './layout.ts'
import type { NotificationsModel } from './notifications.tsx'
import { NotificationsBell } from './NotificationsBell.tsx'
import { BAR_BUTTON, BAR_HEIGHT, PageFrame, PageTop, usePageScroll } from '../../chrome/PageTop.tsx'
import { ATTENTION_LABELS, attentionFooter, chatLabel, chatName, chatPeople, clock, homeStats, initials, markedLine, plannedOn, recentlyMarked, upcoming, withLevels, wallTime, watchRows, type PlannedRow } from './present.ts'
import { academyNow, addDays } from '../teaching/calendar.ts'
import { shortLevel } from '../students/present.ts'
import type { ProfileStatus } from './profile.ts'
import type { AcademyRead } from './read.ts'
import { StatCard } from './StatCard.tsx'
import { AcademyFace, AcademyLookContext } from '../access/AcademyFace.tsx'
import { library } from '../../design/artwork/library.generated.ts'
import { normalizeHex, palette, readPrimary } from '../../design/artwork/palette.generated.ts'
import { Artwork } from '../../design/artwork/Artwork.tsx'
import type { TimetableModel } from '../teaching/timetable.ts'
import { clockTime, timeFormat, wallClock } from '../../core/clock.ts'

type Platform = Pick<SessionsPlatform, 'PillMenu' | 'GlassButton' | 'Sheet' | 'Header' | 'useBottomInset'>

/** Anything with the Model change contract and a value, e.g. the account's chats from its other academies. */
type Observed<T> = Readonly<{ subscribe: (listener: () => void) => () => void; version: number; value: T }>

const ROLES: Record<string, string> = { owner: 'Owner', head_admin: 'Head Admin', admin: 'Admin', instructor: 'Instructor' }

export type HomeViewProps = Readonly<{
  academies: readonly Academy[]
  /** The selected academy. */
  academy: Academy
  academyIcon: string
  icon: (academy: Academy) => string
  onChoose: (academyId: string) => void
  avatarUrl: string | null
  /** The account's display name, for the greeting. */
  userName?: string | null
  onOpenSettings: () => void
  userId: string | null
  profileStatus: ProfileStatus
  onRetryProfile: () => void
  home: AcademyRead<StaffHome>
  chats: AcademyRead<readonly Chat[]>
  /** Optional extra chats (the account's private chats in other academies) and how to merge them into the row. */
  otherChats?: Observed<readonly Chat[]>
  mergeChats?: (current: readonly Chat[], others: readonly Chat[]) => readonly Chat[]
  notifications: NotificationsModel
  sessions: LiveSessionsModel
  assignments: AssignmentsModel
  onOpenChat: (chat: Chat) => void
  /** Reads ahead the first chats of the row. */
  onWarmChats?: (chats: readonly Chat[]) => void
  onOpenSession: (session: LiveSession) => void
  onOpenAssignment: (assignment: AssignmentSummary) => void
  onShowSessions: () => void
  /** Teaching's agenda on an academy-local day (Tomorrow's rows); rows stay plain without it. */
  onShowAgenda?: (day: string) => void
  onShowAssessments: () => void
  announcementUnread?: number | null
  onShowAnnouncements?: () => void
  onOpenAnnouncementInbox?: () => void
  onRefresh: () => Promise<unknown>
  /** The academy's calendar (its time zone sets "now" and the last-refresh time); the device zone until it loads. */
  timetable?: TimetableModel
  /** Opens a student's profile (Students to watch); rows stay plain without it. */
  onOpenStudent?: (student: { id: string; name: string }) => void
  platform: Platform
}>

/**
 * Home (home-rise.html + type.html): the top bar (picture, notifications, academy), the "Welcome back" large title, the
 * quick actions, Concerns (recent chats), then Today, Academy overview, Needs attention, Students to watch, Recently marked and Tomorrow.
 * Sections rise in as on the web; a skeleton covers only a slow first load. Offline keeps the last data with its
 * time and a retry. Nothing here writes.
 */
export function HomeView(props: HomeViewProps) {
  const theme = useTheme()
  const refresh = useRefresh(props.onRefresh)
  const bottom = props.platform.useBottomInset()
  const { value: data, status } = useModel(props.home)
  const zone = useAcademyZone(props.timetable)
  const updatedAt = useLastLoaded(status, data, zone)
  const first = !data && (status === 'loading' || status === 'idle')

  let overview: ReactNode
  if (!data) {
    overview = status === 'failed' ? <Notice icon="cloud-off" title="Couldn't load the academy overview" action="Retry" onAction={() => void props.home.load()} />
      : status === 'unsupported' ? <Notice icon="alert-02" title="The academy overview needs a server update" /> : null
  } else if (data.year === null) overview = <Notice icon="alert-02" title="No open academic year" />
  else {
    overview = (
      <>
        <Rise index={3}><Overview data={data} /></Rise>
        <Rise index={4}><Attention {...props} data={data} /></Rise>
        {data.watch && <Rise index={5}><Watch data={data} onOpenStudent={props.onOpenStudent} /></Rise>}
        <Rise index={6}><RecentlyMarked data={data} onOpenAssignment={props.onOpenAssignment} /></Rise>
        <Rise index={7}><Tomorrow timetable={props.timetable} onShowAgenda={props.onShowAgenda} /></Rise>
      </>
    )
  }

  // The same fixed top bar and scrolling large title as every main page; "Home" fades into the bar past the greeting.
  const firstName = props.userName?.trim().split(/\s+/)[0]
  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <PageFrame
        title="Home"
        header={<Greeting title={firstName ? `Welcome back, ${firstName}` : 'Welcome back'} timeZone={zone} />}
        leading={(
          <Pressable accessibilityRole="button" accessibilityLabel="Settings" hitSlop={6} onPress={() => props.onOpenSettings()} style={({ pressed }) => pressed && styles.pressed}>
            <Avatar uri={props.avatarUrl} name={props.userName} size={BAR_BUTTON} />
          </Pressable>
        )}
        trailing={(
          <>
            <NotificationsBell model={props.notifications} academyId={props.academy.id} announcementUnread={props.announcementUnread ?? null}
              onOpenChat={props.onOpenChat} onOpenAnnouncementInbox={props.onOpenAnnouncementInbox} diameter={BAR_BUTTON} platform={props.platform} />
            <props.platform.PillMenu deferSelection iconOnly height={BAR_BUTTON} title={props.academy.name} icon={props.icon(props.academy)}
              accessibilityLabel={`Academy, ${props.academy.name}, ${ROLES[props.academy.role] ?? props.academy.role}`}
              items={props.academies.map((a) => ({ key: a.id, title: a.name, icon: props.icon(a), checked: a.id === props.academy.id, onPress: () => props.onChoose(a.id) }))} />
          </>
        )}
      >
        <PageScroll bottom={bottom} refresh={refresh}>
          <PageTop inset={16} offsetTop={4} />
          {status === 'failed' && data && (
            <Notice icon="wifi-off-01" title="Couldn't refresh" detail={updatedAt ? `Last updated ${updatedAt}` : null} action="Retry" onAction={() => void props.onRefresh()} />
          )}
          <View style={first && styles.loadingBody}>
            <Rise index={0}><Shortcuts {...props} /></Rise>
            <Rise index={1}><Chats {...props} /></Rise>
            <Rise index={2}><HappeningNow {...props} data={data} /></Rise>
            {overview}
            <Skeleton loading={first} style={[StyleSheet.absoluteFill, { backgroundColor: theme.canvas }]}>
              <HomeBones theme={theme} />
            </Skeleton>
          </View>
        </PageScroll>
      </PageFrame>
    </View>
  )
}

/**
 * The page's scroll view. It must sit inside `PageFrame` so its scroll reaches the frame, which fades "Home" into the
 * bar once the greeting has passed under it.
 */
function PageScroll({ bottom, refresh, children }: { bottom: number; refresh: ReturnType<typeof useRefresh>; children: ReactNode }) {
  const scroll = usePageScroll()
  return (
    <Animated.ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]}
      onScroll={scroll.onScroll}
      scrollEventThrottle={scroll.scrollEventThrottle}
      {...scroll.inset}
      refreshControl={<RefreshControl {...refresh} />}
    >
      {children}
    </Animated.ScrollView>
  )
}

const DAY = (timeZone: string) => new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'long', day: 'numeric', month: 'long' })

/** The web Home greeting: today's date in the academy's zone over a "Welcome back" title, on the page title's edge. */
function Greeting({ title, timeZone }: { title: string; timeZone: string }) {
  const theme = useTheme()
  const { top } = useSafeAreaInsets()
  const now = useMinute()
  return (
    <View style={[styles.greeting, { paddingTop: top + BAR_HEIGHT + 10 }]}>
      <Text variant="small" color={theme.muted}>{DAY(timeZone).format(now)}</Text>
      <Text variant="section" accessibilityRole="header" numberOfLines={2} style={styles.greetingTitle}>{title}</Text>
    </View>
  )
}

/** The time of the last successful load, for the offline notice. */
function useLastLoaded(status: string, value: unknown, timeZone: string) {
  const [at, setAt] = useState<Date | null>(null)
  useEffect(() => {
    if (status === 'loaded' && value) setAt(new Date())
  }, [status, value])
  return at ? clockTime(at, timeZone) : null
}

/** The selected academy's IANA zone from its timetable, or the device's until that loads. */
function useAcademyZone(timetable: TimetableModel | undefined) {
  useSyncExternalStore(timetable?.subscribe ?? noSubscribe, () => timetable?.timeZone ?? null)
  return timetable?.timeZone ?? deviceTimeZone()
}
const noSubscribe = () => () => {}


const FACE = 68
const SMALL = 50

function Chats({ chats: model, otherChats, mergeChats, userId, profileStatus, onRetryProfile, onOpenChat, onWarmChats, academyIcon }: HomeViewProps) {
  const theme = useTheme()
  const { value: current, status } = useModel(model)
  const noOthers = useRef({ subscribe: () => () => {}, version: 0, value: [] as readonly Chat[] }).current
  const extra = otherChats ?? noOthers
  useSyncExternalStore(extra.subscribe, () => extra.version)
  const chats = current && (mergeChats ? mergeChats(current, extra.value) : current)
  // The first chats are the likely next tap: their messages load while Home is read.
  const warmKey = chats?.slice(0, 6).map((chat) => chat.id).join(',') ?? ''
  useEffect(() => {
    if (warmKey && chats) onWarmChats?.(chats.slice(0, 6))
  }, [warmKey])
  if (status === 'unsupported' || profileStatus === 'unsupported' || (chats && !chats.length)) return null
  if (!chats || !userId) {
    if (status === 'failed' || profileStatus === 'failed') {
      return <Section title="Concerns" tight><Notice icon="cloud-off" title="Couldn't load chats" action="Retry" onAction={() => { if (!userId) onRetryProfile(); void model.load() }} /></Section>
    }
    return <Section title="Concerns" tight><ChatBones theme={theme} /></Section>
  }
  return (
    <Section title="Concerns" tight>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.bleed} contentContainerStyle={styles.chats}>
      {chats.map((chat) => {
        const unread = chat.unread > 0 || chat.unreadMentions > 0
        return (
          <Pressable key={chat.id} accessibilityRole="button" accessibilityLabel={chatLabel(chat, userId)} onPress={() => onOpenChat(chat)}
            style={({ pressed }) => [styles.chat, pressed && styles.pressed]}>
            <ChatFace chat={chat} userId={userId} unread={unread} academyIcon={academyIcon} theme={theme} />
            <Text variant={unread ? 'label' : 'caption'} numberOfLines={1} ellipsizeMode="tail" color={unread ? theme.text : theme.muted} style={styles.chatName}>
              {chat.pinned ? 'Staff room' : chatName(chat, userId)}
            </Text>
          </Pressable>
        )
      })}
    </ScrollView>
    </Section>
  )
}

/**
 * The web inbox Entry avatar at 62 pt: the staff room is an Edra green circle with the academy icon; a private chat
 * shows the other person; a group overlaps its first two people (top-start, bottom-end, 2 pt canvas ring). Unread is a
 * green ring, or a green dot on a group.
 */
function ChatFace({ chat, userId, unread, academyIcon, theme }: { chat: Chat; userId: string; unread: boolean; academyIcon: string; theme: Theme }) {
  const people = chat.pinned ? [] : chatPeople(chat, userId)
  let face: ReactNode
  if (chat.pinned) {
    face = <AcademyFace icon={academyIcon} size={FACE} iconSize={30} />
  } else if (people.length === 2) {
    face = (
      <View style={styles.circleBox}>
        {people.map((person, index) => (
          <View key={person.userId} style={[styles.ringed, { backgroundColor: theme.canvas }, index === 0 ? styles.topStart : styles.bottomEnd]}>
            <PersonFace person={person} size={SMALL} />
          </View>
        ))}
        {unread && <View style={[styles.groupDot, { backgroundColor: theme.accent, borderColor: theme.canvas }]} />}
      </View>
    )
  } else if (people.length === 1) face = <PersonFace person={people[0]} size={FACE} />
  else face = <View style={[styles.circle, { backgroundColor: theme.soft }]}><FeatureIcon name="bubble-chat" size={28} color={theme.accentText} /></View>
  const ring = unread && people.length !== 2
  return <View style={[styles.faceRing, { borderColor: ring ? theme.accent : 'transparent' }]}>{face}</View>
}

/**
 * Home's chat head: the photo, or the initials on a light wash of the academy's colour (its banner primary) rather
 * than a colour per person. Without a known banner, the soft accent.
 */
function PersonFace({ person, size }: { person: Person; size: number }) {
  const theme = useTheme()
  const { artwork, artwork_color } = useContext(AcademyLookContext)
  const tint = useMemo(() => {
    const source = artwork && Object.hasOwn(library, artwork) ? library[artwork] : null
    const primary = normalizeHex(artwork_color) ?? (source ? readPrimary(source) : null)
    return primary ? palette(primary) : null
  }, [artwork, artwork_color])
  const [failed, setFailed] = useState<string | null>(null)
  const circle = { width: size, height: size, borderRadius: size / 2 }
  const background = tint ? tint.base + (theme.dark ? '2E' : '24') : theme.soft
  const ink = tint ? (theme.dark ? tint.light : tint.deep) : theme.accentText
  return (
    <View style={[styles.personFace, circle, { backgroundColor: background }]}>
      <Text variant="label" allowFontScaling={false} color={ink}
        style={{ fontSize: Math.round(size * 0.36), lineHeight: Math.round(size * 0.44) }}>{initials(person.name)}</Text>
      {!!person.avatarUrl && failed !== person.avatarUrl && (
        <Image source={{ uri: person.avatarUrl }} onError={() => setFailed(person.avatarUrl)} accessible={false}
          style={[StyleSheet.absoluteFill, circle]} />
      )}
    </View>
  )
}

function Shortcuts({ sessions, assignments, announcementUnread, onShowSessions, onShowAssessments, onShowAnnouncements }: HomeViewProps) {
  useModel(sessions)
  useAssignments(assignments)
  const { width, fontScale } = useWindowDimensions()
  const stacked = stackShortcuts(width, fontScale)
  const cardWidth = shortcutCardWidth(width)
  // Counts only from complete lists: a first page is not a total.
  const live = sessions.state.kind === 'loaded' && sessions.complete ? (sessions.sessions.length ? `${sessions.sessions.length} live now` : 'None live') : null
  const active = assignments.state.status === 'loaded' && !assignments.hasMore ? `${assignments.assignments.length} active` : null
  const announcements = announcementUnread === null || announcementUnread === undefined ? null : announcementUnread > 0 ? `${announcementUnread} unread` : 'All read'
  if (stacked) {
    return (
      <View style={[styles.pair, styles.pairStacked]}>
        <Shortcut title="Live Sessions" detail={live} icon="calendar-clock" stacked onPress={onShowSessions} />
        <Shortcut title="Assessments" detail={active} icon="file-edit" stacked onPress={onShowAssessments} />
        {onShowAnnouncements && <Shortcut title="Notices" detail={announcements} icon="megaphone-01" stacked onPress={onShowAnnouncements} />}
      </View>
    )
  }
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      decelerationRate="fast"
      snapToInterval={cardWidth + 10}
      snapToAlignment="start"
      style={[styles.bleed, styles.shortcutsScroll]}
      contentContainerStyle={styles.shortcuts}
    >
      <Shortcut title="Live Sessions" detail={live} icon="calendar-clock" width={cardWidth} onPress={onShowSessions} />
      <Shortcut title="Assessments" detail={active} icon="file-edit" width={cardWidth} onPress={onShowAssessments} />
      {onShowAnnouncements && <Shortcut title="Notices" detail={announcements} icon="megaphone-01" width={cardWidth} onPress={onShowAnnouncements} />}
    </ScrollView>
  )
}

function Shortcut({ title, detail, icon, stacked, width, onPress }: { title: string; detail: string | null; icon: string; stacked?: boolean; width?: number; onPress: () => void }) {
  const theme = useTheme()
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={[title, detail].filter(Boolean).join(', ')} onPress={onPress} style={({ pressed }) => [width !== undefined && { width }, pressed && styles.pressed]}>
      <Card style={[styles.shortcut, stacked && styles.shortcutStacked]}>
        <View style={styles.line}>
          <FeatureIcon name={icon} size={22} color={theme.muted} />
          <FeatureIcon name="arrow-up-right-01" size={18} color={theme.muted} />
        </View>
        <Text variant="cardTitle" numberOfLines={2} style={styles.shortcutTitle}>{title}</Text>
        <Text variant="small" numberOfLines={2} color={theme.muted}>{detail ?? ' '}</Text>
      </Card>
    </Pressable>
  )
}

function useMinute() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(timer)
  }, [])
  return now
}

function HappeningNow({ sessions: model, onOpenSession, data, ...props }: HomeViewProps & { data: StaffHome | null }) {
  const theme = useTheme()
  const now = useMinute()
  const { state, sessions } = useModel(model)
  const zone = useAcademyZone(props.timetable)
  useModel(props.timetable ?? null)
  const planned = data && data.year !== null ? withLevels(upcoming(data.today, sessions, wallTime(now, zone)), props.timetable?.schedules ?? []) : []
  let rows: ReactNode[]
  if (state.kind === 'failed' && !sessions.length) rows = [<RetryRow key="retry" title="Couldn't load live sessions" onPress={() => void model.load(model.context)} />]
  else if (state.kind !== 'loaded' && !sessions.length) rows = [<RowBones key="bones" theme={theme} />]
  else {
    rows = [
      ...sessions.map((s) => {
        // Drawn like the planned rows below it: the start time over "Live" in the stamp column, then title, grade and place.
        const started = wallClock(wallTime(new Date(s.started_at), zone), { compact: true })
        return (
          <Row key={s.id} title={s.schedule_title} detail={s.location || (s.group_name && s.group_name !== s.schedule_title ? s.group_name : null)} level={s.level_name}
            label={[s.schedule_title, 'Live', s.level_name, sessionDetails(s), `started ${started}`].filter(Boolean).join(', ')}
            leading={<Stamp top={started} bottom="Live" bottomColor={theme.accentText} />}
            onPress={() => onOpenSession(s)} />
        )
      }),
      ...planned.map((p) => <PlannedItem key={`planned:${p.id}`} item={p} />),
    ]
    if (!rows.length) rows = [<Note key="none" text="No live or upcoming sessions" />]
  }
  return <Section title="Today"><Tile>{rows}</Tile></Section>
}

/** A planned meeting (Today and Tomorrow): start time over its end time, short like the agenda ("4pm"), a hairline, then the title and location. */
function PlannedItem({ item, onPress }: { item: PlannedRow; onPress?: () => void }) {
  const theme = useTheme()
  return (
    <Row title={item.title} detail={item.location || null} level={item.level} onPress={onPress}
      label={[item.title, item.level, item.location, `${clock(item.startsAt)} to ${clock(item.endsAt)}`].filter(Boolean).join(', ')}
      leading={<Stamp top={wallClock(item.startsAt, { compact: true })} bottom={wallClock(item.endsAt, { compact: true })} />} />
  )
}

/** A Today/Tomorrow row's leading column: a figure over a caption, then a hairline. */
function Stamp({ top, bottom, bottomColor }: { top: string; bottom: string; bottomColor?: string }) {
  const theme = useTheme()
  return (
    <View style={styles.stampBox}>
      <View style={[styles.stamp, { width: stampWidth() }]}>
        <Text variant="title" numberOfLines={1} style={styles.figure}>{top}</Text>
        <Text variant="caption" color={bottomColor ?? theme.muted} numberOfLines={1} style={styles.figure}>{bottom}</Text>
      </View>
      <View style={[styles.stampRule, { backgroundColor: theme.border }]} />
    </View>
  )
}

/**
 * Tomorrow's planned meetings from the academy timetable, as Teaching's agenda lists them; a row opens that agenda
 * on tomorrow. Shown once the timetable has loaded for an open year; the academy's calendar day decides tomorrow.
 */
function Tomorrow({ timetable, onShowAgenda }: { timetable?: TimetableModel; onShowAgenda?: (day: string) => void }) {
  const now = useMinute()
  useModel(timetable ?? null)
  if (!timetable || timetable.state.kind !== 'loaded' || !timetable.hasOpenYear || !timetable.timeZone) return null
  const day = addDays(academyNow(timetable.timeZone, now).day, 1)
  const rows = plannedOn(timetable.schedules, day)
  const open = onShowAgenda && (() => onShowAgenda(day))
  return (
    <Section title="Tomorrow">
      <Tile>{rows.length ? rows.map((row) => <PlannedItem key={row.id} item={row} onPress={open} />) : <Note text="Nothing scheduled" />}</Tile>
    </Section>
  )
}

/** The latest marked assignments with their class average; each opens the assignment. */
function RecentlyMarked({ data, onOpenAssignment }: { data: StaffHome; onOpenAssignment: HomeViewProps['onOpenAssignment'] }) {
  const rows = recentlyMarked(data.assignments ?? [])
  if (!rows.length) return null
  return (
    <Section title="Recently marked">
      <Tile>
        {rows.map((item) => (
          <Row key={item.id} title={item.title} titleLines={1} level={item.level} detail={markedLine(item)}
            onPress={() => onOpenAssignment({ id: item.id, title: item.title, dueAt: null, state: 'active', maxScore: '', recipientCount: 0 })} />
        ))}
      </Tile>
    </Section>
  )
}

function Overview({ data }: { data: StaffHome }) {
  const theme = useTheme()
  const { width, fontScale } = useWindowDimensions()
  const cardWidth = statCardWidth(width, fontScale)
  const stats = homeStats(data)
  const rail = useRef<ComponentRef<typeof ScrollView>>(null)
  const [offset, setOffset] = useState(0)
  const [extent, setExtent] = useState({ content: 0, view: 0 })
  const step = cardWidth + 12
  // The arrows' state follows where the rail comes to rest, not every scroll frame, so a swipe never re-renders midway.
  const settle = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const x = e.nativeEvent.contentOffset.x
    setOffset((current) => (Math.abs(current - x) < 1 ? current : x))
  }
  const scroll = (direction: 1 | -1) => rail.current?.scrollTo({ x: Math.max(0, offset + direction * step), animated: true })
  return (
    <View>
      <View style={[styles.line, styles.headingRow]}>
        <Text variant="section" accessibilityRole="header" color={theme.heading} style={styles.flex}>Academy overview</Text>
        {extent.content > extent.view + 2 && (
          <View style={styles.steps}>
            <Step label="Previous statistic" flip disabled={offset < 2} onPress={() => scroll(-1)} />
            <Step label="Next statistic" disabled={offset + extent.view >= extent.content - 2} onPress={() => scroll(1)} />
          </View>
        )}
      </View>
      <ScrollView ref={rail} horizontal showsHorizontalScrollIndicator={false} snapToInterval={step} snapToAlignment="start" decelerationRate="normal"
        style={styles.bleed} contentContainerStyle={styles.stats} onMomentumScrollEnd={settle} onScrollEndDrag={settle}
        onContentSizeChange={(content) => setExtent((e) => ({ ...e, content }))} onLayout={(e) => { const view = e.nativeEvent.layout.width; setExtent((x) => ({ ...x, view })) }}>
        {stats.map((stat) => <StatCard key={stat.label} stat={stat} width={cardWidth} />)}
      </ScrollView>
    </View>
  )
}

function Step({ label, disabled, onPress, flip }: { label: string; disabled: boolean; onPress: () => void; flip?: boolean }) {
  const theme = useTheme()
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} hitSlop={6} onPress={onPress}
      style={({ pressed }) => [styles.step, disabled && styles.disabled, pressed && styles.pressed]}>
      <View style={flip && styles.flip}><FeatureIcon name="chevron-right" size={17} color={theme.muted} /></View>
    </Pressable>
  )
}

const ATTENTION_ICONS = { attendance: 'calendar-clock', review: 'book-open-01', assignment: 'file-edit' } as const

function Attention({ data, academy, onOpenSession, onOpenAssignment }: HomeViewProps & { data: StaffHome }) {
  const theme = useTheme()
  // Each task opens its real destination; lessons have none in the app yet, so they are listed only.
  const open = (item: AttentionItem) => {
    if (item.kind === 'attendance') {
      return () => onOpenSession({ id: item.id, academy_id: academy.id, academy_name: academy.name, schedule_title: item.title, group_name: null, level_name: null,
        track_name: null, location: null, state: 'ended', started_at: '', started_by_name: null, auto_end_at: '', roster_count: 0 })
    }
    if (item.kind === 'assignment') return () => onOpenAssignment({ id: item.id, title: item.title, dueAt: null, state: 'active', maxScore: '', recipientCount: 0 })
    return undefined
  }
  const footer = attentionFooter(data)
  return (
    <Section title="Needs attention">
      <Tile>
        {data.attention.length
          ? data.attention.map((item) => (
            <Row key={`${item.kind}:${item.id}`} title={item.title} titleLines={1} level={item.level} detail={`${ATTENTION_LABELS[item.kind]}${item.kind === 'assignment' ? ` · ${item.amount}` : ''}`}
              leading={(() => {
                const icon = <View style={[styles.iconWell, { backgroundColor: theme.fill }]}><FeatureIcon name={ATTENTION_ICONS[item.kind]} size={20} color={theme.muted} /></View>
                // A lesson shows its artwork (its own or its section's), as in the library; other tasks keep the icon.
                return item.kind === 'review' ? <Artwork artwork={item.artwork} artwork_color={item.artwork_color} size={38} fallback={icon} /> : icon
              })()}
              onPress={open(item)} />
          ))
          : <Note text="All caught up" />}
      </Tile>
      {footer && <Text variant="caption" color={theme.muted} style={styles.footer}>{footer}</Text>}
    </Section>
  )
}

function Watch({ data, onOpenStudent }: { data: StaffHome; onOpenStudent?: HomeViewProps['onOpenStudent'] }) {
  const theme = useTheme()
  const rows = watchRows(data.watch ?? [])
  return (
    <Section title="Students to watch">
      <Tile>
        {rows.length
          ? rows.map(({ student, reason, figure }) => (
            <Row key={student.id} title={student.name} detail={`${reason} · ${shortLevel(student.level)}`}
              onPress={onOpenStudent ? () => onOpenStudent({ id: student.id, name: student.name }) : undefined}
              leading={<View style={[styles.initials, { backgroundColor: theme.fill }]}><Text variant="label" allowFontScaling={false} color={theme.muted}>{initials(student.name)}</Text></View>}
              trailing={<Text variant="title" color={theme.danger} style={styles.figure}>{figure}</Text>} />
          ))
          : <Note text="No students to watch" />}
      </Tile>
    </Section>
  )
}

function Section({ title, tight, children }: { title: string; tight?: boolean; children: ReactNode }) {
  const theme = useTheme()
  return (
    <View>
      <Text variant="section" accessibilityRole="header" color={theme.heading} style={[styles.headingRow, tight && styles.headingTight]}>{title}</Text>
      {children}
    </View>
  )
}

function Tile({ children }: { children: ReactNode }) {
  const theme = useTheme()
  const rows = (Array.isArray(children) ? children : [children]).filter(Boolean)
  return (
    <Card>
      {rows.map((row, i) => (
        <View key={i}>
          {i > 0 && <View style={[styles.hairline, { backgroundColor: theme.border }]} />}
          {row}
        </View>
      ))}
    </Card>
  )
}

function Row({ title, detail, leading, trailing, onPress, label: spoken, level, titleLines = 2 }: {
  title: string; detail?: string | null; leading?: ReactNode; trailing?: ReactNode; onPress?: () => void; label?: string
  /** A level badge on the detail line, before the detail. */
  level?: string | null
  titleLines?: number
}) {
  const theme = useTheme()
  const content = (
    <>
      {leading}
      <View style={styles.text}>
        <Text variant="title" numberOfLines={titleLines}>{title}</Text>
        {level ? (
          <View style={styles.meta}>
            <LevelBadge name={shortLevel(level)} />
            {!!detail && <Text variant="small" numberOfLines={1} color={theme.muted} style={styles.flex}>{detail}</Text>}
          </View>
        ) : !!detail && <Text variant="small" numberOfLines={2} color={theme.muted}>{detail}</Text>}
      </View>
      {trailing}
      {onPress && <FeatureIcon name="chevron-right" size={16} color={theme.muted} />}
    </>
  )
  const label = spoken ?? [title, level, detail].filter(Boolean).join(', ')
  if (!onPress) return <View accessible accessibilityLabel={label} style={styles.row}>{content}</View>
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.fill }]}>{content}</Pressable>
}

function RetryRow({ title, onPress }: { title: string; onPress: () => void }) {
  const theme = useTheme()
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${title}, Retry`} onPress={onPress} style={styles.row}>
      <Text variant="body" color={theme.muted} style={styles.flex}>{title}</Text>
      <Text variant="button" color={theme.accentText}>Retry</Text>
    </Pressable>
  )
}

function Note({ text }: { text: string }) {
  const theme = useTheme()
  return <View style={styles.row}><Text variant="body" color={theme.muted}>{text}</Text></View>
}

function ChatBones(_props: { theme: Theme }) {
  return (
    <View style={[styles.bleed, styles.chats, styles.clip]} accessible accessibilityLabel="Loading chats">
      {[0, 1, 2, 3, 4].map((i) => (
        <View key={i} style={styles.chat}>
          <View style={[styles.faceRing, styles.clearRing]}><Bone style={{ width: FACE, height: FACE, borderRadius: FACE / 2 }} /></View>
          {/* The name's 17 pt caption line. */}
          <View style={styles.boneLine17}><Bone style={{ width: 48, height: 10, borderRadius: 5 }} /></View>
        </View>
      ))}
    </View>
  )
}

/** A text line's box at its line height with a bone of `width` inside, so bones take the text's exact space. */
function LineBone({ height, size, width }: { height: number; size: number; width: number | `${number}%` }) {
  return <View style={{ height, justifyContent: 'center' }}><Bone style={{ width, height: size, borderRadius: size / 2 }} /></View>
}

/** A Today row: the start/end stamp, its hairline, then the title and level/location line. */
/** One width for every row's time stamp, so the dividers line up: fits "12:30pm" (12-hour) or "16:30" at the text size. */
const stampWidth = () => Math.round((timeFormat() === '12h' ? 64 : 48) * PixelRatio.getFontScale())

function RowBones({ theme }: { theme: Theme }) {
  return (
    <View style={styles.row} accessible accessibilityLabel="Loading live sessions">
      <View style={styles.stampBox}>
        <View style={[styles.stamp, { width: stampWidth() }]}><LineBone height={21} size={12} width={40} /><LineBone height={17} size={9} width={30} /></View>
        <View style={[styles.stampRule, { backgroundColor: theme.border }]} />
      </View>
      <View style={styles.text}><LineBone height={21} size={13} width="60%" /><LineBone height={19} size={11} width="38%" /></View>
    </View>
  )
}

/** A Needs attention row: the icon well, the one-line title and the level/kind line. */
function TaskBones() {
  return (
    <View style={styles.row}>
      <Bone style={{ width: 38, height: 38, borderRadius: 19 }} />
      <View style={styles.text}><LineBone height={21} size={13} width="62%" /><LineBone height={19} size={11} width="44%" /></View>
    </View>
  )
}

function HeadingBone({ width, tight }: { width: number; tight?: boolean }) {
  return <View style={[styles.headingRow, tight && styles.headingTight]}><LineBone height={24} size={15} width={width} /></View>
}

/** The first-load placeholder: the same sections, cards, rows and line boxes as Home, so content replaces it in place. */
function HomeBones({ theme }: { theme: Theme }) {
  const { width, fontScale } = useWindowDimensions()
  const shortcut = shortcutCardWidth(width)
  const stat = statCardWidth(width, fontScale)
  const divider = <View style={[styles.hairline, { backgroundColor: theme.border }]} />
  return (
    <View>
      <View style={[styles.bleed, styles.shortcutsScroll, styles.clip]}>
        <View style={[styles.shortcuts, { flexDirection: 'row' }]}>
          {[0, 1, 2].map((i) => (
            <Card key={i} style={[styles.shortcut, { width: shortcut, flex: 0 }]}>
              <View style={styles.line}><Bone style={{ width: 22, height: 22, borderRadius: 6 }} /><Bone style={{ width: 18, height: 18, borderRadius: 5 }} /></View>
              <View style={styles.shortcutTitle}><LineBone height={22} size={13} width="70%" /></View>
              <LineBone height={19} size={11} width="45%" />
            </Card>
          ))}
        </View>
      </View>
      <HeadingBone width={92} tight />
      <ChatBones theme={theme} />
      <HeadingBone width={58} />
      <Card><RowBones theme={theme} />{divider}<RowBones theme={theme} /></Card>
      <HeadingBone width={150} />
      <View style={[styles.bleed, styles.clip]}>
        <View style={[styles.stats, { flexDirection: 'row' }]}>
          {[0, 1].map((i) => (
            <Card key={i} style={{ width: stat }}>
              <View style={styles.statBody}>
                <LineBone height={19} size={11} width="55%" />
                <LineBone height={38} size={24} width="35%" />
                <LineBone height={16} size={10} width="50%" />
              </View>
            </Card>
          ))}
        </View>
      </View>
      <HeadingBone width={132} />
      <Card><TaskBones />{divider}<TaskBones />{divider}<TaskBones /></Card>
    </View>
  )
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 16, paddingTop: 4 },
  boneLine17: { height: 17, justifyContent: 'center' },
  // StatCard's body (padding 20, gap 6), for its placeholder.
  statBody: { padding: 20, gap: 6 },
  greeting: { paddingHorizontal: 20, gap: 2 },
  greetingTitle: { fontFamily: FONTS.pageTitle, fontSize: 22, lineHeight: 28 },
  loadingBody: { minHeight: 640 },
  bleed: { marginHorizontal: -16 },
  chats: { flexDirection: 'row', paddingHorizontal: 12, gap: 2 },
  clip: { overflow: 'hidden' },
  chat: { width: 80, alignItems: 'center', gap: 2 },
  faceRing: { width: FACE + 8, height: FACE + 8, borderRadius: FACE / 2 + 4, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  clearRing: { borderColor: 'transparent' },
  circle: { width: FACE, height: FACE, borderRadius: FACE / 2, alignItems: 'center', justifyContent: 'center' },
  circleBox: { width: FACE, height: FACE },
  ringed: { position: 'absolute', padding: 2, borderRadius: SMALL / 2 + 2 },
  topStart: { top: -2, start: -2 },
  bottomEnd: { bottom: -2, end: -2 },
  groupDot: { position: 'absolute', top: 0, end: 0, width: 12, height: 12, borderRadius: 6, borderWidth: 2 },
  center: { alignItems: 'center', justifyContent: 'center' },
  chatName: { textAlign: 'center', alignSelf: 'stretch' },
  pair: { flexDirection: 'row', gap: 12, marginTop: 20 },
  pairStacked: { flexDirection: 'column' },
  shortcutsScroll: { marginTop: 12 },
  shortcuts: { paddingHorizontal: 16, gap: 10 },
  flex: { flex: 1, minWidth: 0 },
  shortcut: { padding: 12, gap: 2, flex: 1 },
  shortcutStacked: { flex: 0 },
  shortcutTitle: { marginTop: 9 },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headingRow: { marginTop: 26, marginBottom: 10, marginHorizontal: 6 },
  // The chat faces carry their own 4 pt ring margin.
  headingTight: { marginBottom: 2 },
  // The 32 pt arrows overhang the 24 pt heading line so the gap below matches the other sections' headings.
  steps: { flexDirection: 'row', gap: 4, marginVertical: -4 },
  step: { padding: 6, minWidth: 32, minHeight: 32, alignItems: 'center', justifyContent: 'center' },
  flip: { transform: [{ scaleX: -1 }] },
  stats: { paddingHorizontal: 16, gap: 12 },
  hairline: DIVIDER,
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 13, minHeight: 66 },
  text: { flex: 1, minWidth: 0, gap: 2 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  stamp: { alignItems: 'flex-start' },
  stampBox: { flexDirection: 'row', alignItems: 'center', gap: 12, alignSelf: 'stretch' },
  stampRule: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch', marginVertical: 2 },
  iconWell: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  personFace: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  initials: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  figure: { fontVariant: ['tabular-nums'] },
  footer: { marginTop: 8, marginHorizontal: 16 },
  pressed: { opacity: 0.62 },
  disabled: { opacity: 0.3 },
})
