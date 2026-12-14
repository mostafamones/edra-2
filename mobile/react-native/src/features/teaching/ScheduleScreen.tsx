import { useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { Text } from '../../design/components.tsx'
import type { StartableSchedule } from '../sessions/contract.ts'
import type { AcademyContext } from '../sessions/port.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import { startDialog } from '../sessions/screens/StartSessionScreen.tsx'
import { useThemeColors as useColors } from '../../design/colors.ts'
import type { StartSessionModel } from '../sessions/start.ts'
import { ScheduleCommands, type TeachingDeps } from './models.ts'
import { audienceText, meetingLines } from './schedules.ts'
import type { TimetableModel } from './timetable.ts'
import { ActionButton, Empty, LiveBadge, Pending, Row, SectionTitle, Tag, Tile } from './ui.tsx'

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

/**
 * One schedule: kind, attendance, audience, location and meetings, with Start (or join its live session), Edit and
 * Archive as the server's permission hints allow. The commands re-check; archived schedules are read-only.
 */
export function ScheduleScreen({ context, academyName, deps, scheduleId, title, directory, onChanged, start, onEdit, platform }: ScheduleScreenProps) {
  const colors = useColors()
  useModel(directory)
  useModel(start)
  const [commands] = useState(() => new ScheduleCommands(context, deps))
  useModel(commands)
  const [problem, setProblem] = useState<string | null>(null)
  const bottom = platform.useBottomInset()
  const schedule = directory.schedules.find((s) => s.id === scheduleId)

  if (!schedule) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.grouped }}>
        <platform.Header title={title} />
        {directory.state.kind === 'loading' ? <Pending label="Loading schedule" /> : <Empty text="This schedule is no longer available." />}
      </View>
    )
  }
  const live = schedule.live_session_id !== null
  const archived = !!schedule.archived_at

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
  const startNotice = !start.isPickerPresented && start.attempt?.scheduleId === schedule.id && (start.phase.kind === 'failed' || start.phase.kind === 'uncertain')
    ? start.phase.message : null

  return (
    <View style={{ flex: 1, backgroundColor: colors.grouped }}>
      <platform.Header title={schedule.title} />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]}>
        <View style={styles.tags}>
          <Tag text={schedule.kind === 'recurring' ? 'Weekly' : 'One-off'} tint={colors.secondary} />
          <Tag text={schedule.mandatory ? 'Mandatory' : 'Optional'} tint={colors.secondary} />
          {archived && <Tag text="Archived" tint={colors.orange} />}
          {live && <LiveBadge />}
        </View>
        <Tile>
          <Row title="Audience" detail={audienceText(schedule) || '—'} />
          <Row title="Location" detail={schedule.location ?? '—'} />
        </Tile>
        <SectionTitle gap={10} title="Meetings" detail={directory.timeZone ? `${(directory.timeZone.split('/').pop() ?? '').replace(/_/g, ' ')} time` : undefined} />
        <Tile>{meetingLines(schedule).map((line) => <Row key={line} title={line} />)}</Tile>
        {(problem || startNotice) && <Text accessibilityLiveRegion="polite" style={[styles.problem, { color: colors.red }]}>{problem ?? startNotice}</Text>}
        {!archived && (
          <View style={styles.actions}>
            {schedule.can_start && <ActionButton prominent title={live ? 'Open live session' : 'Start session'} busy={start.isStarting} onPress={begin} />}
            {schedule.can_edit && <ActionButton title="Edit schedule" disabled={commands.busy} onPress={() => onEdit(schedule)} />}
            {schedule.can_archive && !live && <ActionButton destructive title="Archive schedule" busy={commands.busy} onPress={archive} />}
          </View>
        )}
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 10 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginBottom: 4 },
  actions: { gap: 10, marginTop: 14 },
  problem: { fontSize: 14, lineHeight: 19, marginHorizontal: 4, marginTop: 8 },
})
