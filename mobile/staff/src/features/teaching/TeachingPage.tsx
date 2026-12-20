import { View } from 'react-native'
import type { LiveSession } from '../sessions/contract.ts'
import type { LiveSessionsModel } from '../sessions/live.ts'
import type { AcademyContext } from '../sessions/port.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import type { StartSessionModel } from '../sessions/start.ts'
import type { PastSession } from './contract.ts'
import { StudentForm } from '../students/StudentForm.tsx'
import { StudentProfile } from '../students/StudentProfile.tsx'
import { GroupEditor } from './GroupEditor.tsx'
import { GroupScreen } from './GroupScreen.tsx'
import type { TeachingDeps } from './models.ts'
import { ScheduleEditor } from './ScheduleEditor.tsx'
import { ScheduleScreen } from './ScheduleScreen.tsx'
import type { TimetableModel } from './timetable.ts'
import { Empty } from './ui.tsx'

/** A page pushed on the Teaching stack above the landing screen. Session screens are separate routes. */
export type TeachingPage =
  | Readonly<{ kind: 'group'; groupId: string; name: string }>
  | Readonly<{ kind: 'schedule'; scheduleId: string; title: string }>
  | Readonly<{ kind: 'editor'; scheduleId: string | null }>
  | Readonly<{ kind: 'groupEditor'; groupId: string | null; levelId?: string | null }>
  /** A student opened from a group roster; their form stays on the Teaching stack too. */
  | Readonly<{ kind: 'student'; student: { id: string; name: string } }>
  | Readonly<{ kind: 'studentForm'; recordId: string }>

/** Editors protect unsaved changes, so their routes leave through the editor's own Cancel, not the back gesture. */
export const isEditorPage = (page: TeachingPage | undefined) => page?.kind === 'editor' || page?.kind === 'groupEditor' || page?.kind === 'studentForm'

export type TeachingPageProps = Readonly<{
  page: TeachingPage
  context: AcademyContext
  academy: Readonly<{ name: string; role: string }>
  deps: TeachingDeps
  directory: TimetableModel
  timetable: TimetableModel
  sessions: LiveSessionsModel
  start: StartSessionModel
  openPage: (page: TeachingPage) => void
  onViewedStudent?: (student: { id: string; name: string }) => void
  /** Pops this page (and anything above it), plus `below` pages under it. */
  close: (below?: number) => void
  platform: SessionsPlatform
}>

export function TeachingPageScreen(props: TeachingPageProps) {
  const { page, context, academy, deps, directory, timetable, sessions, start, openPage, onViewedStudent, close, platform } = props
  useModel(sessions)
  useModel(directory)
  const changed = () => void timetable.load(context)
  if (page.kind === 'group') {
    const liveSchedules = new Set<string>([
      ...sessions.sessions.flatMap((s) => (s.schedule_id ? [s.schedule_id] : [])),
      ...directory.schedules.flatMap((s) => (s.live_session_id ? [s.id] : [])),
    ])
    return <GroupScreen context={context} deps={deps} groupId={page.groupId} name={page.name} liveSchedules={liveSchedules} platform={platform}
      onOpenSchedule={(scheduleId, title) => openPage({ kind: 'schedule', scheduleId, title })}
      onEdit={() => openPage({ kind: 'groupEditor', groupId: page.groupId })}
      onOpenStudent={(student) => {
        const ref = { id: student.id, name: student.name }
        onViewedStudent?.(ref)
        openPage({ kind: 'student', student: ref })
      }} />
  }
  if (page.kind === 'student') {
    return <StudentProfile context={context} deps={deps} student={page.student} timeZone={timetable.timeZone} platform={platform}
      onEdit={(recordId) => openPage({ kind: 'studentForm', recordId })} />
  }
  if (page.kind === 'studentForm') {
    return <StudentForm context={context} deps={deps} recordId={page.recordId} platform={platform} onDone={() => close()} />
  }
  if (page.kind === 'groupEditor') {
    return <GroupEditor context={context} deps={deps} groupId={page.groupId} levelId={page.levelId} platform={platform}
      onDone={({ createdId, archived }) => {
        // An archived group's page goes with the editor; a new group opens on its own page.
        close(archived && page.groupId ? 1 : 0)
        if (createdId) openPage({ kind: 'group', groupId: createdId, name: 'Group' })
      }} />
  }
  if (page.kind === 'schedule') {
    return <ScheduleScreen context={context} academyName={academy.name} deps={deps} scheduleId={page.scheduleId} title={page.title} directory={directory}
      onChanged={changed} start={start} platform={platform} onEdit={(schedule) => openPage({ kind: 'editor', scheduleId: schedule.id })} />
  }
  const schedule = page.scheduleId ? directory.schedules.find((s) => s.id === page.scheduleId) ?? null : null
  if (page.scheduleId && !schedule) {
    return <View style={{ flex: 1 }}><platform.Header title="Edit schedule" /><Empty text="This schedule is no longer available." /></View>
  }
  return <ScheduleEditor context={context} deps={deps} role={academy.role} schedule={schedule} directory={directory} onChanged={changed} platform={platform}
    onDone={(createdId) => {
      close()
      const created = createdId ? directory.schedules.find((s) => s.id === createdId) : undefined
      if (created) openPage({ kind: 'schedule', scheduleId: created.id, title: created.title })
    }} />
}

/**
 * A History row as the session the attendance screen opens. The screen reads the session's real state, archive and
 * permissions from the server by id; these fields only title it until then.
 */
export function pastAsSession(session: PastSession): LiveSession {
  return { ...session, state: 'ended' }
}
