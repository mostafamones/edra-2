import { DIVIDER } from '../../design/divider.ts'
import { useEffect, useRef, useState, useSyncExternalStore, type ComponentRef, type ReactNode } from 'react'
import { Image, Pressable, RefreshControl, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Bone, Card, Notice, Rise, Skeleton, Text } from '../../design/components.tsx'
import { useTheme, type Theme } from '../../design/theme.ts'
import { webTokens } from '../../design/tokens.generated.ts'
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
import { NotificationsSheet, type NotificationsModel } from './notifications.tsx'
import { ATTENTION_LABELS, attentionFooter, chatLabel, chatName, chatPeople, clock, homeStats, initials, upcoming, wallTime, watchRows } from './present.ts'
import type { ProfileStatus } from './profile.ts'
import type { AcademyRead } from './read.ts'
import { CARD_WIDTH, StatCard } from './StatCard.tsx'
import type { TimetableModel } from '../teaching/timetable.ts'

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
  onOpenSession: (session: LiveSession) => void
  onOpenAssignment: (assignment: AssignmentSummary) => void
  onShowSessions: () => void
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
 * Home (home-rise.html + type.html): header with the account picture, notifications and the academy, the recent
 * chats, two raised quick actions, then Happening now, Academy overview, Needs attention and Students to watch.
 * Sections rise in as on the web; a skeleton covers only a slow first load. Offline keeps the last data with its
 * time and a retry. Nothing here writes.
 */
export function HomeView(props: HomeViewProps) {
  const theme = useTheme()
  const refresh = useRefresh(props.onRefresh)
  const bottom = props.platform.useBottomInset()
  const [bell, setBell] = useState(false)
  const pendingAnnouncements = useRef(false)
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
      </>
    )
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <Header {...props} onBell={() => setBell(true)} />
      <View style={styles.flex}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]} refreshControl={<RefreshControl {...refresh} />}>
        {status === 'failed' && data && (
          <Notice icon="wifi-off-01" title="Couldn't refresh" detail={updatedAt ? `Last updated ${updatedAt}` : null} action="Retry" onAction={() => void props.onRefresh()} />
        )}
        <Rise index={0}><Chats {...props} /></Rise>
        <Rise index={1}><Shortcuts {...props} /></Rise>
        <Rise index={2}><HappeningNow {...props} data={data} /></Rise>
        {overview}
      </ScrollView>
      <Skeleton loading={first} style={[StyleSheet.absoluteFill, { backgroundColor: theme.canvas }]}>
        <HomeBones theme={theme} />
      </Skeleton>
      </View>
      <props.platform.Sheet
        visible={bell}
        onDismiss={() => {
          setBell(false)
          if (pendingAnnouncements.current) {
            pendingAnnouncements.current = false
            props.onOpenAnnouncementInbox?.()
          }
        }}
      >
        {bell && (
          <NotificationsSheet
            model={props.notifications}
            academyId={props.academy.id}
            announcementUnread={props.announcementUnread ?? 0}
            onClose={() => setBell(false)}
            onOpen={(chat) => { setBell(false); props.onOpenChat(chat) }}
            onOpenAnnouncements={props.onOpenAnnouncementInbox ? () => {
              pendingAnnouncements.current = true
              setBell(false)
            } : undefined}
            platform={props.platform}
          />
        )}
      </props.platform.Sheet>
    </View>
  )
}

/** The time of the last successful load, for the offline notice. */
function useLastLoaded(status: string, value: unknown, timeZone: string) {
  const [at, setAt] = useState<Date | null>(null)
  useEffect(() => {
    if (status === 'loaded' && value) setAt(new Date())
  }, [status, value])
  return at ? at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', timeZone }) : null
}

/** The selected academy's IANA zone from its timetable, or the device's until that loads. */
function useAcademyZone(timetable: TimetableModel | undefined) {
  useSyncExternalStore(timetable?.subscribe ?? noSubscribe, () => timetable?.timeZone ?? null)
  return timetable?.timeZone ?? deviceTimeZone()
}
const noSubscribe = () => () => {}

/** home-rise.html: profile at the start, then notifications and the academy at the end. */
function Header({ academies, academy, icon, onChoose, avatarUrl, onOpenSettings, notifications, announcementUnread, onBell, platform }: HomeViewProps & { onBell: () => void }) {
  const theme = useTheme()
  const { top } = useSafeAreaInsets()
  useModel(notifications)
  const totalUnread = notifications.unread + (announcementUnread ?? 0)
  const unread = totalUnread > 0
  return (
    <View style={[styles.header, { paddingTop: top + 8 }]}>
      <Pressable accessibilityRole="button" accessibilityLabel="Settings" hitSlop={8} onPress={onOpenSettings} style={({ pressed }) => pressed && styles.pressed}>
        <Avatar uri={avatarUrl} size={40} />
      </Pressable>
      <View style={styles.end}>
        <View accessible={false}>
          <platform.GlassButton icon="hugeicons-notification-02" accessibilityLabel={unread ? `Notifications, ${totalUnread} unread` : 'Notifications'} diameter={42} onPress={onBell} />
          {unread && <View pointerEvents="none" style={[styles.badge, { backgroundColor: theme.danger, borderColor: theme.canvas }]} />}
        </View>
        <View style={styles.pill}>
          <platform.PillMenu title={academy.name} icon={icon(academy)} accessibilityLabel={`Academy, ${academy.name}, ${ROLES[academy.role] ?? academy.role}`}
            items={academies.map((a) => ({ key: a.id, title: a.name, icon: icon(a), checked: a.id === academy.id, onPress: () => onChoose(a.id) }))} />
        </View>
      </View>
    </View>
  )
}

const FACE = 62
const SMALL = 41

function Chats({ chats: model, otherChats, mergeChats, userId, profileStatus, onRetryProfile, onOpenChat, academyIcon }: HomeViewProps) {
  const theme = useTheme()
  const { value: current, status } = useModel(model)
  const noOthers = useRef({ subscribe: () => () => {}, version: 0, value: [] as readonly Chat[] }).current
  const extra = otherChats ?? noOthers
  useSyncExternalStore(extra.subscribe, () => extra.version)
  const chats = current && (mergeChats ? mergeChats(current, extra.value) : current)
  if (status === 'unsupported' || profileStatus === 'unsupported' || (chats && !chats.length)) return null
  if (!chats || !userId) {
    if (status === 'failed' || profileStatus === 'failed') {
      return <Notice icon="cloud-off" title="Couldn't load chats" action="Retry" onAction={() => { if (!userId) onRetryProfile(); void model.load() }} />
    }
    return <ChatBones theme={theme} />
  }
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.bleed} contentContainerStyle={styles.chats}>
      {chats.map((chat) => {
        const unread = chat.unread > 0 || chat.unreadMentions > 0
        return (
          <Pressable key={chat.id} accessibilityRole="button" accessibilityLabel={chatLabel(chat, userId)} onPress={() => onOpenChat(chat)}
            style={({ pressed }) => [styles.chat, pressed && styles.pressed]}>
            <ChatFace chat={chat} userId={userId} unread={unread} academyIcon={academyIcon} theme={theme} />
            <Text variant={unread ? 'label' : 'caption'} numberOfLines={2} color={unread ? theme.text : theme.muted} style={styles.chatName}>
              {chat.pinned ? 'Staff room' : chatName(chat, userId)}
            </Text>
          </Pressable>
        )
      })}
    </ScrollView>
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
    const primary = theme.dark ? webTokens.dark.primary : webTokens.light.primary
    face = <View style={[styles.circle, { backgroundColor: primary }]}><FeatureIcon name={academyIcon} size={28} color={theme.onAccent} /></View>
  } else if (people.length === 2) {
    face = (
      <View style={styles.circleBox}>
        {people.map((person, index) => (
          <View key={person.userId} style={[styles.ringed, { backgroundColor: theme.canvas }, index === 0 ? styles.topStart : styles.bottomEnd]}>
            <Face person={person} size={SMALL} theme={theme} />
          </View>
        ))}
        {unread && <View style={[styles.groupDot, { backgroundColor: theme.accent, borderColor: theme.canvas }]} />}
      </View>
    )
  } else if (people.length === 1) face = <Face person={people[0]} size={FACE} theme={theme} />
  else face = <View style={[styles.circle, { backgroundColor: theme.soft }]}><FeatureIcon name="bubble-chat" size={26} color={theme.accentText} /></View>
  const ring = unread && people.length !== 2
  return <View style={[styles.faceRing, { borderColor: ring ? theme.accent : 'transparent' }]}>{face}</View>
}

function Face({ person, size, theme }: { person: Person; size: number; theme: Theme }) {
  const [failed, setFailed] = useState<string | null>(null)
  const shape = { width: size, height: size, borderRadius: size / 2 }
  if (person.avatarUrl && failed !== person.avatarUrl) {
    return <Image source={{ uri: person.avatarUrl }} style={shape} accessibilityIgnoresInvertColors onError={() => setFailed(person.avatarUrl)} />
  }
  return (
    <View style={[shape, styles.center, { backgroundColor: theme.soft }]}>
      <Text variant="label" allowFontScaling={false} color={theme.accentText}>{initials(person.name)}</Text>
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
        {onShowAnnouncements && <Shortcut title="Announcements" detail={announcements} icon="megaphone-01" stacked onPress={onShowAnnouncements} />}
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
      {onShowAnnouncements && <Shortcut title="Announcements" detail={announcements} icon="megaphone-01" width={cardWidth} onPress={onShowAnnouncements} />}
    </ScrollView>
  )
}

function Shortcut({ title, detail, icon, stacked, width, onPress }: { title: string; detail: string | null; icon: string; stacked?: boolean; width?: number; onPress: () => void }) {
  const theme = useTheme()
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={[title, detail].filter(Boolean).join(', ')} onPress={onPress} style={({ pressed }) => [width !== undefined && { width }, pressed && styles.pressed]}>
      <Card style={[styles.shortcut, stacked && styles.shortcutStacked]}>
        <View style={styles.line}>
          <FeatureIcon name={icon} size={26} color={theme.accentText} />
          <FeatureIcon name="arrow-up-right-01" size={18} color={theme.accentText} />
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
  const planned = data && data.year !== null ? upcoming(data.today, sessions, wallTime(now, zone)) : []
  let rows: ReactNode[]
  if (state.kind === 'failed' && !sessions.length) rows = [<RetryRow key="retry" title="Couldn't load live sessions" onPress={() => void model.load(model.context)} />]
  else if (state.kind !== 'loaded' && !sessions.length) rows = [<RowBones key="bones" theme={theme} />]
  else {
    rows = [
      ...sessions.map((s) => (
        <Row key={s.id} title={s.schedule_title} detail={sessionDetails(s) || null}
          leading={<View style={[styles.live, { backgroundColor: theme.soft }]}><View style={[styles.dot, { backgroundColor: theme.accentText }]} /><Text variant="label" color={theme.accentText}>Live</Text></View>}
          onPress={() => onOpenSession(s)} />
      )),
      ...planned.map((p) => (
        <Row key={`planned:${p.id}`} title={p.title} detail={[p.location, `${clock(p.startsAt)}–${clock(p.endsAt)}`].filter(Boolean).join(' · ')}
          leading={<View style={styles.stamp}><Text variant="label" color={theme.muted}>{clock(p.startsAt)}</Text></View>} />
      )),
    ]
    if (!rows.length) rows = [<Note key="none" text="No live or upcoming sessions" />]
  }
  return <Section title="Happening now"><Tile>{rows}</Tile></Section>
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
      <ScrollView ref={rail} horizontal showsHorizontalScrollIndicator={false} snapToInterval={step} decelerationRate="fast" style={styles.bleed}
        contentContainerStyle={styles.stats} scrollEventThrottle={32} onScroll={(e) => setOffset(e.nativeEvent.contentOffset.x)}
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
            <Row key={`${item.kind}:${item.id}`} title={item.title} detail={`${ATTENTION_LABELS[item.kind]}${item.kind === 'assignment' ? ` · ${item.amount}` : ''}`}
              leading={<View style={[styles.iconWell, { backgroundColor: theme.soft }]}><FeatureIcon name={ATTENTION_ICONS[item.kind]} size={20} color={theme.accentText} /></View>}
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
            <Row key={student.id} title={student.name} detail={`${reason} · ${student.level}`}
              onPress={onOpenStudent ? () => onOpenStudent({ id: student.id, name: student.name }) : undefined}
              leading={<View style={[styles.initials, { backgroundColor: theme.soft }]}><Text variant="label" allowFontScaling={false} color={theme.accentText}>{initials(student.name)}</Text></View>}
              trailing={<Text variant="title" color={theme.danger} style={styles.figure}>{figure}</Text>} />
          ))
          : <Note text="No students to watch" />}
      </Tile>
    </Section>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const theme = useTheme()
  return (
    <View>
      <Text variant="section" accessibilityRole="header" color={theme.heading} style={styles.headingRow}>{title}</Text>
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

function Row({ title, detail, leading, trailing, onPress }: { title: string; detail?: string | null; leading?: ReactNode; trailing?: ReactNode; onPress?: () => void }) {
  const theme = useTheme()
  const content = (
    <>
      {leading}
      <View style={styles.text}>
        <Text variant="title" numberOfLines={2}>{title}</Text>
        {!!detail && <Text variant="small" numberOfLines={2} color={theme.muted}>{detail}</Text>}
      </View>
      {trailing}
      {onPress && <FeatureIcon name="chevron-right" size={16} color={theme.muted} />}
    </>
  )
  const label = [title, detail].filter(Boolean).join(', ')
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
          <Bone style={{ width: 48, height: 10, borderRadius: 6, marginTop: 4 }} />
          <View style={{ height: 13 }} />
        </View>
      ))}
    </View>
  )
}

function RowBones({ theme }: { theme: Theme }) {
  return (
    <View style={styles.row} accessible accessibilityLabel="Loading live sessions">
      <Bone style={{ width: 46, height: 22, borderRadius: 11 }} />
      <View style={styles.text}><Bone style={{ width: '55%', height: 14 }} /><Bone style={{ width: '35%', height: 12, marginTop: 6, backgroundColor: theme.fill }} /></View>
    </View>
  )
}

/** The first-load placeholder, laid out like Home so content replaces it in place. */
function HomeBones({ theme }: { theme: Theme }) {
  return (
    <View style={styles.content}>
      <ChatBones theme={theme} />
      <View style={styles.pair}><Bone style={[styles.flex, { height: 116, borderRadius: 20 }]} /><Bone style={[styles.flex, { height: 116, borderRadius: 20 }]} /></View>
      <Bone style={[styles.headingRow, { width: '44%', height: 16 }]} />
      <Bone style={{ height: 137, borderRadius: 20 }} />
      <Bone style={[styles.headingRow, { width: '44%', height: 16 }]} />
      <Bone style={{ height: 125, borderRadius: 20, width: CARD_WIDTH }} />
    </View>
  )
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingBottom: 10 },
  end: { flexDirection: 'row', alignItems: 'center', gap: 10, marginStart: 'auto', flexShrink: 1, minWidth: 0 },
  pill: { flexShrink: 1, minWidth: 0 },
  badge: { position: 'absolute', top: 6, end: 7, width: 10, height: 10, borderRadius: 5, borderWidth: 2 },
  content: { paddingHorizontal: 16, paddingTop: 4 },
  bleed: { marginHorizontal: -16 },
  chats: { flexDirection: 'row', paddingHorizontal: 12, gap: 6 },
  clip: { overflow: 'hidden' },
  chat: { width: 78, alignItems: 'center', gap: 5 },
  faceRing: { width: 70, height: 70, borderRadius: 35, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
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
  shortcutsScroll: { marginTop: 20 },
  shortcuts: { paddingHorizontal: 16, gap: 10 },
  flex: { flex: 1, minWidth: 0 },
  shortcut: { padding: 12, gap: 2, flex: 1 },
  shortcutStacked: { flex: 0 },
  shortcutTitle: { marginTop: 9 },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headingRow: { marginTop: 26, marginBottom: 10, marginHorizontal: 6 },
  steps: { flexDirection: 'row', gap: 4 },
  step: { padding: 6, minWidth: 32, minHeight: 32, alignItems: 'center', justifyContent: 'center' },
  flip: { transform: [{ scaleX: -1 }] },
  stats: { paddingHorizontal: 16, gap: 12 },
  hairline: DIVIDER,
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 13, minHeight: 66 },
  text: { flex: 1, minWidth: 0, gap: 2 },
  live: { minWidth: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 5, paddingHorizontal: 8, gap: 5, borderRadius: 22 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  stamp: { minWidth: 52, alignItems: 'center' },
  iconWell: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  initials: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  figure: { fontVariant: ['tabular-nums'] },
  footer: { marginTop: 8, marginHorizontal: 16 },
  pressed: { opacity: 0.62 },
  disabled: { opacity: 0.3 },
})
