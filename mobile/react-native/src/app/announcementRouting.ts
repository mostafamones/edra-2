import type { AcademyContext } from '../core/ownership.ts'
import type { AnnouncementRecord } from '../features/announcements/contract.ts'
import type { AssignmentRouteSummary } from '../features/assignments/workspace.ts'
import type { LearningNavigator } from '../features/learning/navigation.ts'
import type { SessionRouteTarget } from '../features/sessions/detail.ts'
import type { TeachingPage } from '../features/teaching/TeachingPage.tsx'
import type { ShellTab } from './contract.ts'

export type AnnouncementRouteTargets = Readonly<{
  context: AcademyContext
  academyName: string
  learning: Pick<LearningNavigator, 'show' | 'push'>
  selectTab: (tab: ShellTab) => void
  openPage: (page: TeachingPage) => void
  showSession: (session: SessionRouteTarget) => void
  openAssignment: (assignment: AssignmentRouteSummary) => void
}>

/**
 * Routes an available attached announcement record (`label !== null`) to its existing destination
 * using `destination ?? id` and narrowed route props without inventing missing fields.
 */
export function openAnnouncementRecord(record: AnnouncementRecord, targets: AnnouncementRouteTargets): boolean {
  if (record.label === null) return false
  const targetId = record.destination ?? record.id
  switch (record.kind) {
    case 'content_lesson':
      targets.learning.show('lessons')
      targets.learning.push({ kind: 'lesson', lessonId: targetId, title: record.label })
      targets.selectTab('assessments')
      return true
    case 'exam':
      targets.learning.show('exams')
      targets.learning.push({ kind: 'exam', examId: targetId, title: record.label })
      targets.selectTab('assessments')
      return true
    case 'assignment':
      targets.openAssignment({ id: targetId, title: record.label })
      return true
    case 'schedule':
      targets.selectTab('teaching')
      targets.openPage({ kind: 'schedule', scheduleId: targetId, title: record.label })
      return true
    case 'session':
      targets.showSession({
        id: targetId,
        academy_id: targets.context.academyId,
        academy_name: targets.academyName,
        schedule_title: record.label,
      })
      return true
  }
}
