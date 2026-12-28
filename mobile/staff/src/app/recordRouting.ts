import type { AcademyContext } from '../core/ownership.ts'
import type { AssignmentRouteSummary } from '../features/assignments/workspace.ts'
import type { LearningNavigator } from '../features/learning/navigation.ts'
import type { NormalizedRecord } from '../features/records/contract.ts'
import type { SessionRouteTarget } from '../features/sessions/detail.ts'
import type { StudentsNavigator } from '../features/students/navigation.ts'
import type { TeachingPage } from '../features/teaching/pages.ts'
import type { ShellTab } from './contract.ts'

export type RecordRouteTargets = Readonly<{
  context: AcademyContext
  academyName: string
  learning: Pick<LearningNavigator, 'show' | 'push'>
  students: Pick<StudentsNavigator, 'openProfile'>
  selectTab: (tab: ShellTab) => void
  openPage: (page: TeachingPage) => void
  showSession: (session: SessionRouteTarget) => void
  openAssignment: (assignment: AssignmentRouteSummary) => void
  hasUnsavedChanges?: () => boolean
}>

function requireText(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

/**
 * Routes an available normalized record (`label !== null`) to its existing native destination
 * using minimal `Pick` navigation props and without inventing missing IDs.
 *
 * Returns `false` when the record is unavailable, invalid, unknown, missing a required target,
 * or blocked by unsaved changes.
 */
export function openRecord(record: NormalizedRecord, targets: RecordRouteTargets): boolean {
  if (record.label === null) return false
  const label = requireText(record.label)
  if (!label) return false
  if (!requireText(targets.context.academyId)) return false
  if (targets.hasUnsavedChanges?.()) return false

  switch (record.kind) {
    case 'content_lesson': {
      const lessonId = requireText(record.destination) ?? requireText(record.id)
      if (!lessonId) return false
      targets.learning.show('lessons')
      targets.learning.push({ kind: 'lesson', lessonId, title: label })
      targets.selectTab('assessments')
      return true
    }
    case 'exam': {
      const examId = requireText(record.destination) ?? requireText(record.id)
      if (!examId) return false
      targets.learning.show('exams')
      targets.learning.push({ kind: 'exam', examId, title: label })
      targets.selectTab('assessments')
      return true
    }
    case 'assignment': {
      const assignmentId = requireText(record.destination) ?? requireText(record.id)
      if (!assignmentId) return false
      targets.openAssignment({ id: assignmentId, title: label })
      return true
    }
    case 'schedule': {
      const scheduleId = requireText(record.destination) ?? requireText(record.id)
      if (!scheduleId) return false
      targets.selectTab('teaching')
      targets.openPage({ kind: 'schedule', scheduleId, title: label })
      return true
    }
    case 'session': {
      const sessionId = requireText(record.destination) ?? requireText(record.id)
      if (!sessionId) return false
      targets.showSession({
        id: sessionId,
        academy_id: targets.context.academyId,
        academy_name: targets.academyName,
        schedule_title: label,
      })
      return true
    }
    case 'student': {
      // Student routing requires the annual student record ID in `destination`, never the profile `id`.
      const annualRecordId = requireText(record.destination)
      if (!annualRecordId) return false
      targets.selectTab('students')
      targets.students.openProfile({ id: annualRecordId, name: label })
      return true
    }
    case 'group': {
      const groupId = requireText(record.destination) ?? requireText(record.id)
      if (!groupId) return false
      targets.selectTab('teaching')
      targets.openPage({ kind: 'group', groupId, name: label })
      return true
    }
    case 'submission':
    case 'result': {
      // Historical submission/result routing requires `destination` (the assessment ID) and `assessment`.
      const assessmentId = requireText(record.destination)
      if (!assessmentId) return false
      if (record.assessment === 'exam') {
        targets.learning.show('exams')
        // The exam workspace, with this student's marking sheet open when the record names one.
        const studentRecordId = requireText(record.student)
        targets.learning.push({ kind: 'exam', examId: assessmentId, title: label, ...(studentRecordId ? { recordId: studentRecordId } : {}) })
        targets.selectTab('assessments')
        return true
      }
      if (record.assessment === 'assignment') {
        // The assignment workspace, with this student's marking sheet open when the record names one.
        const studentRecordId = requireText(record.student)
        targets.openAssignment({ id: assessmentId, title: label, ...(studentRecordId ? { focusRecordId: studentRecordId } : {}) })
        return true
      }
      return false
    }
    default:
      return false
  }
}
