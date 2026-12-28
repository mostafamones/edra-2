import { useEffect, useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { Bone, BoneLine, Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { ScrollEdge } from '../../platform/chrome/StatusBarBlur'
import { SHEET_TOP_EDGE } from '../../platform/chrome/scrollEdgeLayout.ts'
import type { StartableSchedule } from '../sessions/contract.ts'
import type { AcademyContext } from '../sessions/port.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { MenuItem, SessionsPlatform } from '../sessions/screens/platform.ts'
import { startDialog } from '../sessions/screens/StartSessionScreen.tsx'
import { useThemeColors as useColors } from '../../design/colors.ts'
import type { StartSessionModel } from '../sessions/start.ts'
import { academyNow } from './calendar.ts'
import { ScheduleCommands, type TeachingDeps } from './models.ts'
import { useTeachingPalette } from './palette.ts'
import { scheduleMeetings, scheduleMeta, type MeetingRow } from './schedules.ts'
import type { TimetableModel } from './timetable.ts'
import { ActionButton, Empty, LiveBadge, PlainBadge, ScheduleMeta, SectionTitle, Tile } from './ui.tsx'
import { Badge } from '../students/ui.tsx'

export type ScheduleScreenProps = Readonly<{
  context: AcademyContext
  academyName: string
  deps: TeachingDeps
  scheduleId: string
  title: string
  directory: TimetableModel
  /** Reloads what a schedule change affects (calendar, agenda). */
  onChanged: () => void
  start: StartSessionModel
  onEdit: (schedule: StartableSchedule) => void
  platform: Pick<SessionsPlatform, 'Header' | 'present' | 'useBottomInset'>
}>

/** The academy's wall clock, re-read each minute so the next meeting rolls over while the page is open. */
function useAcademyNow(timeZone: string | null) {
  const read = () => (timeZone ? academyNow(timeZone, new Date()) : null)
  const [now, setNow] = useState(read)
  useEffect(() => {
    setNow(read())
    const timer = setInterval(() => setNow(read()), 60_000)
    return () => clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `read` only closes over the zone
  }, [timeZone])
  return now
}

/**
 * One schedule: who it is for, its next meeting with Start (or join its live session), and every meeting. Edit and
 * Archive sit in the bar's menu as the server's permission hints allow. The commands re-check; archived schedules are
 * read-only.
 */
export function ScheduleScreen({ context, academyName, deps, scheduleId, title, directory, onChanged, start, onEdit, platform }: ScheduleScreenProps) {
  const colors = useColors()
  const theme = useTheme()
  const palette = useTeachingPalette()
  useModel(directory)
  useModel(start)
  const [commands] = useState(() => new ScheduleCommands(context, deps))
  useModel(commands)
  const [problem, setProblem] = useState<string | null>(null)
  const bottom = platform.useBottomInset()
  const now = useAcademyNow(directory.timeZone)
  const schedule = directory.schedules.find((s) => s.id === scheduleId)

  if (!schedule) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.grouped }}>
        <platform.Header title={title} />
        {directory.state.kind === 'loading' ? <ScheduleDetailSkeleton /> : <Empty text="This schedule is no longer available." />}
      </View>
    )
  }
  const live = schedule.live_session_id !== null
  const archived = !!schedule.archived_at
  const { level, audience: listed } = scheduleMeta(schedule, '')
  const audience = listed?.kind === 'group' ? { kind: 'group' as const, name: schedule.group_name?.trim() || null } : listed
  const { rows, next } = scheduleMeetings(schedule, now)

  const begin = () => platform.present(startDialog(schedule, academyName, () => void start.start(schedule, academyName, context, true)))
  const archive = () => platform.present({
    style: 'actionSheet',
    title: `Archive “${schedule.title}”?`,
    message: 'It stops appearing for new sessions. Its past sessions are kept.',
    actions: [{
      title: 'Archive schedule', role: 'destructive', onPress: async () => {
        setProblem(null)
        const outcome = await commands.archive(schedule.id)
        if (!outcome) return
        if (!outcome.ok) setProblem(outcome.message)
        await directory.load()
        onChanged()
      },
    }],
  })
  const menu: MenuItem[] = archived ? [] : [
    ...(schedule.can_edit ? [{ key: 'edit', title: 'Edit', icon: 'pencil-edit-02', disabled: commands.busy, onPress: () => onEdit(schedule) }] : []),
    // A live schedule can't be archived until its session ends (the server refuses it too).
    ...(schedule.can_archive && !live ? [
      ...(schedule.can_edit ? [{ key: 'd', divider: true as const }] : []),
      { key: 'archive', title: 'Archive', icon: 'archive-02', destructive: true, disabled: commands.busy, onPress: archive },
    ] : []),
  ]
  const startNotice = !start.isPickerPresented && start.attempt?.scheduleId === schedule.id && (start.phase.kind === 'failed' || start.phase.kind === 'uncertain')
    ? start.phase.message : null
  const location = schedule.location?.trim()

  return (
    <View style={{ flex: 1, backgroundColor: colors.grouped }}>
      <platform.Header title={schedule.title}
        trailing={menu.length ? { title: 'Schedule actions', icon: 'hugeicons-more-horizontal', menu, busy: commands.busy } : undefined} />
      <View style={styles.flex}>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]}>
        <View style={[styles.hero, { backgroundColor: colors.tile, borderColor: colors.separator }]}>
          <ScheduleMeta named level={level} audience={audience}>
            <PlainBadge text={schedule.kind === 'recurring' ? 'Weekly' : 'One-off'} />
            {!schedule.mandatory && <PlainBadge text="Optional" />}
            {archived && <Badge text="Archived" tone="warn" />}
          </ScheduleMeta>

          {!archived && (
            <View style={styles.next} accessible
              accessibilityLabel={live ? `Live now${next ? `, ${next.time}` : ''}` : next ? `${next.now ? 'Now' : 'Next'}, ${next.day}, ${next.time}` : 'No upcoming meetings'}>
              {live ? <LiveBadge /> : next && <Text variant="label" color={next.now ? palette.accent : colors.secondary}>{next.now ? 'Now' : 'Next'}</Text>}
              <Text variant="cardTitle" color={next ? undefined : colors.secondary} style={next ? styles.nextDay : undefined}>{next ? next.day : 'No upcoming meetings'}</Text>
              {next && <Text variant="callout" color={colors.secondary} style={styles.tabular}>{next.time}</Text>}
            </View>
          )}

          {!!location && (
            <View style={styles.place} accessible accessibilityLabel={`Location, ${location}`}>
              <FeatureIcon name="location-01" size={16} color={colors.secondary} />
              <Text variant="small" color={colors.secondary} numberOfLines={2} style={styles.flex}>{location}</Text>
            </View>
          )}

          {!archived && schedule.can_start && (
            <ActionButton prominent title={live ? 'Open live session' : 'Start session'} busy={start.isStarting} onPress={begin} />
          )}
        </View>

        {(problem || startNotice) && <Text accessibilityLiveRegion="polite" style={[styles.problem, { color: colors.red }]}>{problem ?? startNotice}</Text>}

        <SectionTitle gap={10} title="Meetings" detail={rows.length > 1 ? String(rows.length) : undefined} />
        {rows.length ? (
          <Tile>{rows.map((row) => <Meeting key={row.key} row={row} accent={palette.accent} muted={colors.secondary} fill={theme.soft} />)}</Tile>
        ) : <Empty text="No meetings" />}
      </ScrollView>
      <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
      </View>
    </View>
  )
}

/** Matches ScheduleScreen's hero card (badges, next meeting, action button) and meetings tile. */
function ScheduleDetailSkeleton() {
  const colors = useColors()
  return (
    <View accessible accessibilityLabel="Loading schedule" style={styles.content}>
      <View style={[styles.hero, { backgroundColor: colors.tile, borderColor: colors.separator }]}>
        <View style={styles.skeletonBadges}>
          <Bone style={styles.skeletonBadge} />
          <Bone style={styles.skeletonBadgeWide} />
          <Bone style={styles.skeletonBadge} />
        </View>
        <View style={styles.next}>
          <BoneLine height={16} size={11} width={44} />
          <BoneLine height={28} size={19} width="62%" />
          <BoneLine height={18} size={13} width="42%" />
        </View>
        <Bone style={styles.skeletonButton} />
      </View>
      <BoneLine height={22} size={14} width={96} />
      <Tile>
        {[0, 1, 2].map((i) => (
          <View key={i} style={styles.meeting}>
            <View style={styles.flex}>
              <BoneLine height={20} size={14} width={i === 0 ? '48%' : '40%'} />
              <BoneLine height={14} size={10} width="32%" />
            </View>
            <BoneLine height={18} size={12} width={86} />
          </View>
        ))}
      </Tile>
    </View>
  )
}

/** A meeting line: the day (and, for one-offs, weekday and year) with its times; the next one is marked, past ones fade. */
function Meeting({ row, accent, muted, fill }: { row: MeetingRow; accent: string; muted: string; fill: string }) {
  return (
    <View accessible accessibilityLabel={[row.day, row.detail, row.time, row.next ? 'Next' : null, row.past ? 'Past' : null].filter(Boolean).join(', ')}
      style={[styles.meeting, row.past && styles.past]}>
      <View style={styles.flex}>
        <Text variant="title">{row.day}</Text>
        {!!row.detail && <Text variant="caption" color={muted}>{row.detail}</Text>}
      </View>
      {row.next && <View style={[styles.nextPill, { backgroundColor: fill }]}><Text variant="label" color={accent}>Next</Text></View>}
      <Text variant="callout" color={row.next ? undefined : muted} style={styles.tabular}>{row.time}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 10 },
  flex: { flex: 1, minWidth: 0 },
  hero: { borderRadius: 20, borderWidth: StyleSheet.hairlineWidth * 2, padding: 16, gap: 14 },
  next: { gap: 2 },
  nextDay: { fontSize: 22, lineHeight: 28, marginTop: 2 },
  tabular: { fontVariant: ['tabular-nums'] },
  place: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  problem: { fontSize: 14, lineHeight: 19, marginHorizontal: 4, marginTop: 4 },
  meeting: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, paddingHorizontal: 16, minHeight: 56 },
  nextPill: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 9 },
  past: { opacity: 0.45 },
  skeletonBadges: { flexDirection: 'row', gap: 6 },
  skeletonBadge: { width: 54, height: 22, borderRadius: 11 },
  skeletonBadgeWide: { width: 82, height: 22, borderRadius: 11 },
  skeletonButton: { height: 50, borderRadius: 25 },
})
