import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react'
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View, type ColorValue, type StyleProp, type TextStyle } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Bone, BoneLine, InlineBone } from '../../design/components.tsx'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import type { Academy } from '../access/academies.ts'
import type { AssignmentSummary } from '../assignments/api.ts'
import type { AssignmentsModel } from '../assignments/assignments.ts'
import { useModel as useAssignments } from '../assignments/ui.tsx'
import type { LiveSession } from '../sessions/contract.ts'
import type { LiveSessionsModel } from '../sessions/live.ts'
import { sessionDetails, shortTime } from '../sessions/screens/format.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import { useRefresh } from '../sessions/screens/SessionsHomeScreen.tsx'
import { useColors } from '../sessions/screens/theme.ts'
import type { AttentionItem, Chat, StaffHome } from './api.ts'
import { Avatar } from './Avatar.tsx'
import { ChatAvatar } from './ChatAvatar.tsx'
import { useHomePalette } from './palette.ts'
import type { OtherChats } from './otherChats.ts'
import { ATTENTION_LABELS, attentionFooter, chatLabel, chatName, clock, homeChats, homeStats, initials, upcoming, wallTime, watchRows } from './present.ts'
import { shortLevel } from '../students/present.ts'
import type { AcademyRead } from './read.ts'
import type { ProfileStatus } from './profile.ts'
import { CARD_WIDTH, StatCard } from './StatCard.tsx'

type Platform = Pick<SessionsPlatform, 'PillMenu' | 'useBottomInset'>

export type HomeHeaderProps = Readonly<{
  academies: readonly Academy[]
  selectedId: string | null
  icon: (academy: Academy) => string
  onChoose: (academyId: string) => void
  avatarUrl: string | null
  onOpenSettings: () => void
  platform: Platform
}>

const ROLES: Record<string, string> = { owner: 'Owner', head_admin: 'Head Admin', admin: 'Admin', instructor: 'Instructor' }

/**
 * Home's header: the account picture (start), which opens Settings, and the academy picker (end; choosing another
 * goes through the shell's unsaved-marks guard). The picture stays without an academy so Sign out is reachable.
 */
export function HomeHeader({ academies, selectedId, icon, onChoose, avatarUrl, onOpenSettings, platform: { PillMenu } }: HomeHeaderProps) {
  const { top } = useSafeAreaInsets()
  const current = academies.find((a) => a.id === selectedId)
  return (
    <View style={[styles.header, { paddingTop: top + 8 }]}>
      <Pressable accessibilityRole="button" accessibilityLabel="Settings" hitSlop={8} onPress={onOpenSettings} style={({ pressed }) => pressed && styles.pressed}>
        <Avatar uri={avatarUrl} size={40} />
      </Pressable>
      <View style={styles.end}>
        {current && (
          <PillMenu
            deferSelection
            title={current.name}
            icon={icon(current)}
            accessibilityLabel={`Academy, ${current.name}, ${ROLES[current.role] ?? current.role}`}
            items={academies.map((a) => ({
              key: a.id,
              title: a.name,
              icon: icon(a),
              checked: a.id === selectedId,
              // Reselecting the current academy changes nothing (the controller ignores it).
              onPress: () => onChoose(a.id),
            }))}
          />
        )}
      </View>
    </View>
  )
}

export type HomeProps = Readonly<{
  /** The selected academy, for sessions and assignments opened from a task. */
  academy: Academy
  /** The selected academy's bundled icon, for the staff room. */
  academyIcon: string
  userId: string | null
  profileStatus: ProfileStatus
  onRetryProfile: () => void
  home: AcademyRead<StaffHome>
  chats: AcademyRead<readonly Chat[]>
  /** Private chats from the account's other academies, merged into the row. */
  otherChats: OtherChats
  sessions: LiveSessionsModel
  assignments: AssignmentsModel
  onOpenChat: (chat: Chat) => void
  onOpenSession: (session: LiveSession) => void
  onOpenAssignment: (assignment: AssignmentSummary) => void
  onShowSessions: () => void
  onShowAssessments: () => void
  onRefresh: () => Promise<unknown>
  platform: Platform
}>

/** Home for the selected academy: recent chats, the two main shortcuts, then the four sections. */
export function HomeScreen(props: HomeProps) {
  const colors = useColors()
  const refresh = useRefresh(props.onRefresh)
  const bottom = props.platform.useBottomInset()
  const { value: data, status } = useModel(props.home)
  let overview: ReactNode
  if (!data) {
    overview = status === 'failed' ? <Tile><RetryRow title="Couldn't load the academy overview" onPress={() => void props.home.load()} /></Tile>
      : status === 'unsupported' ? <Tile><Note text="The academy overview needs a server update" /></Tile>
      : <OverviewSkeleton />
  } else if (data.year === null) overview = <Tile><Note text="No open academic year" /></Tile>
  else {
    overview = (
      <>
        <Overview data={data} />
        <Attention {...props} data={data} />
        {data.watch && <Watch data={data} />}
      </>
    )
  }
  return (
    <ScrollView
      style={{ backgroundColor: colors.grouped }}
      contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]}
      contentInsetAdjustmentBehavior="automatic"
      refreshControl={<RefreshControl {...refresh} />}
    >
      <Chats {...props} />
      <Shortcuts {...props} />
      <HappeningNow {...props} data={data} />
      {overview}
    </ScrollView>
  )
}

function Chats({ chats: model, otherChats, userId, profileStatus, onRetryProfile, onOpenChat, academyIcon }: HomeProps) {
  const colors = useColors()
  const palette = useHomePalette()
  const { value: current, status } = useModel(model)
  const { value: others } = useModel(otherChats)
  const chats = current && homeChats(current, others)
  // Without the caller's id a private chat can't name the other person.
  if (status === 'unsupported' || profileStatus === 'unsupported' || (chats && !chats.length)) return null
  if (!chats || !userId) {
    const failed = status === 'failed' || profileStatus === 'failed'
    return failed
      ? <Tile><RetryRow title="Couldn't load chats" onPress={() => { if (!userId) onRetryProfile(); void model.load() }} /></Tile>
      : <ChatsStripSkeleton />
  }
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.bleed} contentContainerStyle={styles.chats}>
      {chats.map((chat) => {
        const unread = chat.unread > 0 || chat.unreadMentions > 0
        return (
          <Pressable key={chat.id} accessibilityRole="button" accessibilityLabel={chatLabel(chat, userId)} onPress={() => onOpenChat(chat)}
            style={({ pressed }) => [styles.chat, pressed && styles.pressed]}>
            <View style={[styles.face, unread && { borderColor: palette.green }]}>
              <ChatAvatar chat={chat} userId={userId} ring={colors.grouped} academyIcon={academyIcon} />
            </View>
            <ChatName text={chatName(chat, userId)} person={chat.direct} style={[styles.chatName, { color: unread ? colors.label : colors.secondary }, unread && styles.semibold]} />
          </Pressable>
        )
      })}
    </ScrollView>
  )
}

/**
 * A chat's name on one line. A person's full name shows when it fits, else their first name; a title, or a single
 * word that is still too long, is truncated. A hidden copy measures the full name at the same width and size.
 */
function ChatName({ text, person, style }: { text: string; person: boolean; style: StyleProp<TextStyle> }) {
  const first = text.trim().split(/\s+/)[0] || text
  const [fit, setFit] = useState<{ text: string; fits: boolean } | null>(null)
  const shown = person && fit?.text === text && !fit.fits ? first : text
  return (
    <View style={styles.nameBox}>
      {person && first !== text && (
        <Text accessible={false} importantForAccessibility="no-hide-descendants" style={[style, styles.measure]}
          onTextLayout={(event) => {
            const fits = event.nativeEvent.lines.length <= 1
            setFit((current) => (current?.text === text && current.fits === fits ? current : { text, fits }))
          }}>{text}</Text>
      )}
      <Text numberOfLines={1} style={style}>{shown}</Text>
    </View>
  )
}

function Shortcuts({ sessions, assignments, onShowSessions, onShowAssessments }: HomeProps) {
  useModel(sessions)
  useAssignments(assignments)
  // Counts only from complete lists: a first page is not a total.
  const live = sessions.state.kind === 'loaded' && sessions.complete ? (sessions.sessions.length ? `${sessions.sessions.length} live now` : 'None live') : null
  const active = assignments.state.status === 'loaded' && !assignments.hasMore
    ? `${assignments.assignments.length} active` : null
  return (
    <View style={styles.pair}>
      <Shortcut title="Live Sessions" detail={live} icon="calendar-clock" onPress={onShowSessions} />
      <Shortcut title="Assessments" detail={active} icon="file-edit" onPress={onShowAssessments} />
    </View>
  )
}

/** A prominent shortcut on the same elevated surface as Home's other tiles, with a restrained green icon. */
function Shortcut({ title, detail, icon, onPress }: { title: string; detail: string | null; icon: string; onPress: () => void }) {
  const colors = useColors()
  const palette = useHomePalette()
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={[title, detail].filter(Boolean).join(', ')} onPress={onPress}
      style={({ pressed }) => [styles.shortcut, { backgroundColor: colors.tile }, pressed && styles.pressed]}>
      <View style={styles.line}>
        <FeatureIcon name={icon} size={26} color={palette.green} />
        <FeatureIcon name="arrow-up-right-01" size={18} color={colors.secondary} />
      </View>
      <Text numberOfLines={2} style={[styles.shortcutTitle, { color: colors.label }]}>{title}</Text>
      {!!detail && <Text numberOfLines={2} style={[styles.small, { color: colors.secondary }]}>{detail}</Text>}
    </Pressable>
  )
}

/** Re-renders each minute so planned sessions leave once they finish. */
function useMinute() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(timer)
  }, [])
  return now
}

function HappeningNow({ sessions: model, onOpenSession, data }: HomeProps & { data: StaffHome | null }) {
  const palette = useHomePalette()
  const colors = useColors()
  const now = useMinute()
  const { state, sessions } = useModel(model)
  const planned = data && data.year !== null ? upcoming(data.today, sessions, wallTime(now)) : []
  let rows: ReactNode[]
  if (state.kind === 'failed' && !sessions.length) rows = [<RetryRow key="retry" title="Couldn't load live sessions" onPress={() => void model.load(model.context)} />]
  else if (state.kind !== 'loaded' && !sessions.length) rows = [<View key="pending" style={styles.row}><InlineBone width={180} height={14} radius={7} label="Loading live sessions" /></View>]
  else {
    rows = [
      ...sessions.map((s) => (
        <Row key={s.id} title={s.schedule_title} detail={[sessionDetails(s), `Started ${shortTime(s.started_at)}`].filter(Boolean).join(' · ')}
          leading={<Stamp text="Live" live tint={palette.green} fill={colors.fill} />} onPress={() => onOpenSession(s)} />
      )),
      ...planned.map((p) => (
        <Row key={`planned:${p.id}`} title={p.title} detail={[p.location, `${clock(p.startsAt)}–${clock(p.endsAt)}`].filter(Boolean).join(' · ')}
          leading={<Stamp text={clock(p.startsAt)} tint={colors.secondary} />} />
      )),
    ]
    if (!rows.length) rows = [<Note key="none" text="No live or upcoming sessions" />]
  }
  return <Section title="Happening now"><Tile>{rows}</Tile></Section>
}

function Overview({ data }: { data: StaffHome }) {
  const colors = useColors()
  const stats = homeStats(data)
  const rail = useRef<ComponentRef<typeof ScrollView>>(null)
  const [offset, setOffset] = useState(0)
  const [extent, setExtent] = useState({ content: 0, view: 0 })
  const step = CARD_WIDTH + 12
  const atStart = offset < 2
  const atEnd = offset + extent.view >= extent.content - 2
  const scroll = (direction: 1 | -1) => rail.current?.scrollTo({ x: Math.max(0, offset + direction * step), animated: true })
  return (
    <View>
      <View style={[styles.line, styles.headingRow]}>
        <Heading title="Academy overview" inline />
        {extent.content > extent.view + 2 && (
          <View style={styles.steps}>
            <StepButton label="Previous statistic" disabled={atStart} onPress={() => scroll(-1)} flip color={colors.secondary} />
            <StepButton label="Next statistic" disabled={atEnd} onPress={() => scroll(1)} color={colors.secondary} />
          </View>
        )}
      </View>
      <ScrollView
        ref={rail}
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={step}
        decelerationRate="fast"
        style={styles.bleed}
        contentContainerStyle={styles.stats}
        scrollEventThrottle={32}
        onScroll={(event) => setOffset(event.nativeEvent.contentOffset.x)}
        onContentSizeChange={(content) => setExtent((e) => ({ ...e, content }))}
        onLayout={(event) => {
          const view = event.nativeEvent.layout.width
          setExtent((e) => ({ ...e, view }))
        }}
      >
        {stats.map((stat) => <StatCard key={stat.label} stat={stat} />)}
      </ScrollView>
    </View>
  )
}

function StepButton({ label, disabled, onPress, flip, color }: { label: string; disabled: boolean; onPress: () => void; flip?: boolean; color: ColorValue }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} hitSlop={6} onPress={onPress}
      style={({ pressed }) => [styles.step, disabled && styles.disabled, pressed && styles.pressed]}>
      <View style={flip && styles.flip}><FeatureIcon name="chevron-right" size={17} color={color} /></View>
    </Pressable>
  )
}

const ATTENTION_ICONS = { attendance: 'calendar-clock', review: 'book-open-01', assignment: 'file-edit' } as const

function Attention({ data, academy, onOpenSession, onOpenAssignment }: HomeProps & { data: StaffHome }) {
  const colors = useColors()
  // Each task opens its real destination; lessons have none in the app yet, so they are listed only.
  const open = (item: AttentionItem) => {
    if (item.kind === 'attendance') return () => onOpenSession(seedSession(item, academy))
    if (item.kind === 'assignment') return () => onOpenAssignment({ id: item.id, title: item.title, dueAt: null, state: 'active', maxScore: '', recipientCount: 0 })
    return undefined
  }
  const footer = attentionFooter(data)
  return (
    <Section title="Needs attention">
      <Tile>
        {data.attention.length
          ? data.attention.map((item) => (
            <Row key={`${item.kind}:${item.id}`} title={item.title}
              detail={`${ATTENTION_LABELS[item.kind]}${item.kind === 'assignment' ? ` · ${item.amount}` : ''}`}
              leading={<FeatureIcon name={ATTENTION_ICONS[item.kind]} size={22} color={colors.secondary} />} onPress={open(item)} />
          ))
          : <Note text="All caught up" />}
      </Tile>
      {footer && <Text style={[styles.small, styles.footer, { color: colors.secondary }]}>{footer}</Text>}
    </Section>
  )
}

/**
 * An ended session from a Finalize attendance task. The session screen loads everything else from the server by
 * id (state, archive, permissions); these fields only title it until then.
 */
function seedSession(item: AttentionItem, academy: Academy): LiveSession {
  return {
    id: item.id, academy_id: academy.id, academy_name: academy.name, schedule_title: item.title, group_name: null, level_name: null,
    track_name: null, location: null, state: 'ended', started_at: '', started_by_name: null, auto_end_at: '', roster_count: 0,
  }
}

function Watch({ data }: { data: StaffHome }) {
  const colors = useColors()
  const palette = useHomePalette()
  const rows = watchRows(data.watch ?? [])
  return (
    <Section title="Students to watch">
      <Tile>
        {rows.length
          ? rows.map(({ student, reason, figure }) => (
            <Row key={student.id} title={student.name} detail={`${reason} · ${shortLevel(student.level)}`}
              leading={(
                <View style={[styles.initials, { backgroundColor: palette.avatar }]}>
                  <Text allowFontScaling={false} style={[styles.initialsText, { color: palette.avatarText }]}>{initials(student.name)}</Text>
                </View>
              )}
              trailing={<Text style={[styles.figure, { color: palette.decline }]}>{figure}</Text>} />
          ))
          : <Note text="No students to watch" />}
      </Tile>
    </Section>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View>
      <Heading title={title} />
      {children}
    </View>
  )
}

/** A section heading inset to the tiles' content, slightly muted so the tiles lead. */
function Heading({ title, inline }: { title: string; inline?: boolean }) {
  const colors = useColors()
  return <Text accessibilityRole="header" style={[styles.heading, inline ? styles.flex : styles.headingRow, { color: colors.label }]}>{title}</Text>
}

/** A rounded tile of rows separated by hairlines. */
function Tile({ children }: { children: ReactNode }) {
  const colors = useColors()
  const rows = (Array.isArray(children) ? children : [children]).filter(Boolean)
  return (
    <View style={[styles.tile, { backgroundColor: colors.tile }]}>
      {rows.map((row, i) => (
        <View key={i}>
          {i > 0 && <View style={[styles.hairline, { backgroundColor: colors.separator }]} />}
          {row}
        </View>
      ))}
    </View>
  )
}

/** A row; only rows with a destination are buttons and show the chevron. */
function Row({ title, detail, leading, trailing, onPress }: { title: string; detail?: string; leading?: ReactNode; trailing?: ReactNode; onPress?: () => void }) {
  const colors = useColors()
  const content = (
    <>
      {leading}
      <View style={styles.text}>
        <Text numberOfLines={2} style={[styles.rowTitle, { color: colors.label }]}>{title}</Text>
        {!!detail && <Text numberOfLines={2} style={[styles.small, { color: colors.secondary }]}>{detail}</Text>}
      </View>
      {trailing}
      {onPress && <FeatureIcon name="chevron-right" size={16} color={colors.secondary} />}
    </>
  )
  const label = [title, detail].filter(Boolean).join(', ')
  if (!onPress) return <View accessible accessibilityLabel={label} style={styles.row}>{content}</View>
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.fill }]}>
      {content}
    </Pressable>
  )
}

function Stamp({ text, live, tint, fill }: { text: string; live?: boolean; tint: ColorValue; fill?: ColorValue }) {
  return (
    <View style={[styles.stamp, live && { backgroundColor: fill, borderRadius: 22 }]}>
      {live && <View style={[styles.dot, { backgroundColor: tint }]} />}
      <Text style={[styles.stampText, { color: tint }]}>{text}</Text>
    </View>
  )
}

function RetryRow({ title, onPress }: { title: string; onPress: () => void }) {
  const colors = useColors()
  const palette = useHomePalette()
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${title}, Retry`} onPress={onPress} style={styles.row}>
      <Text style={[styles.rowTitle, styles.text, { color: colors.secondary, fontWeight: '400' }]}>{title}</Text>
      <Text style={[styles.rowTitle, { color: palette.green }]}>Retry</Text>
    </Pressable>
  )
}

function Note({ text }: { text: string }) {
  const colors = useColors()
  return <View style={styles.row}><Text style={[styles.rowTitle, { color: colors.secondary, fontWeight: '400' }]}>{text}</Text></View>
}

/** Matches HomeScreen's horizontal avatar strip of recent chats. */
function ChatsStripSkeleton() {
  return (
    <View accessible accessibilityLabel="Loading chats" style={[styles.bleed, styles.chats, styles.skeletonChats]}>
      {[0, 1, 2, 3, 4].map((i) => (
        <View key={i} style={styles.chat}>
          <Bone style={styles.skeletonChatFace} />
          <BoneLine height={15} size={10} width={48} />
        </View>
      ))}
    </View>
  )
}

/** Matches HomeScreen's overview heading and grouped tile rows. */
function OverviewSkeleton({ label = 'Loading academy overview' }: { label?: string }) {
  const colors = useColors()
  return (
    <View accessible accessibilityLabel={label} style={styles.skeletonOverview}>
      <View style={styles.headingRow}>
        <BoneLine height={23} size={15} width={108} />
      </View>
      <View style={[styles.tile, { backgroundColor: colors.tile }]}>
        {[0, 1, 2].map((i) => (
          <View key={i}>
            {i > 0 && <View style={[styles.hairline, { backgroundColor: colors.separator }]} />}
            <View style={styles.row}>
              <View style={styles.text}>
                <BoneLine height={20} size={14} width={i % 2 === 0 ? '60%' : '46%'} />
                <BoneLine height={16} size={11} width="38%" />
              </View>
              <BoneLine height={20} size={14} width={40} />
            </View>
          </View>
        ))}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingBottom: 12 },
  // The pill aligns itself to the start of its box, so the box shrinks to it and is pushed to the end.
  end: { flexShrink: 1, marginStart: 'auto' },
  content: { paddingHorizontal: 16, paddingTop: 4 },
  bleed: { marginHorizontal: -16 },
  chats: { paddingHorizontal: 12, gap: 4 },
  chat: { width: 70, alignItems: 'center', gap: 5 },
  // 50 pt avatar, 2 pt gap, 2 pt unread ring.
  face: { width: 58, height: 58, borderRadius: 29, borderWidth: 2, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  chatName: { fontSize: 12, lineHeight: 15, textAlign: 'center', alignSelf: 'stretch' },
  nameBox: { alignSelf: 'stretch' },
  measure: { position: 'absolute', top: 0, start: 0, end: 0, opacity: 0 },
  pair: { flexDirection: 'row', gap: 12, marginTop: 20 },
  shortcut: { flex: 1, minWidth: 0, padding: 16, borderRadius: 20, gap: 2 },
  shortcutTitle: { fontSize: 17, lineHeight: 22, fontWeight: '600', marginTop: 16 },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  // Inset to the tiles' row content; 18 pt semibold at 85% so the tiles lead.
  heading: { fontSize: 18, lineHeight: 23, fontWeight: '600', opacity: 0.85 },
  headingRow: { marginTop: 28, marginBottom: 10, marginHorizontal: 16 },
  steps: { flexDirection: 'row', gap: 4 },
  step: { padding: 6, minWidth: 32, minHeight: 32, alignItems: 'center', justifyContent: 'center' },
  flip: { transform: [{ scaleX: -1 }] },
  stats: { paddingHorizontal: 16, gap: 12 },
  tile: { borderRadius: 20, overflow: 'hidden' },
  hairline: { height: StyleSheet.hairlineWidth, marginLeft: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, minHeight: 64 },
  text: { flex: 1, minWidth: 0, gap: 2 },
  rowTitle: { fontSize: 16, lineHeight: 21, fontWeight: '500' },
  small: { fontSize: 14, lineHeight: 19 },
  semibold: { fontWeight: '600' },
  flex: { flex: 1 },
  footer: { marginTop: 8, marginHorizontal: 16 },
  stamp: { minWidth: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 5, paddingHorizontal: 8, gap: 5 },
  stampText: { fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'] },
  dot: { width: 6, height: 6, borderRadius: 3 },
  initials: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  initialsText: { fontSize: 13, fontWeight: '500' },
  figure: { fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
  pending: { paddingVertical: 20, alignItems: 'center' },
  pressed: { opacity: 0.62 },
  disabled: { opacity: 0.3 },
  skeletonChats: { flexDirection: 'row' },
  skeletonChatFace: { width: 50, height: 50, borderRadius: 25, margin: 4 },
  skeletonOverview: { marginTop: 4 },
})
