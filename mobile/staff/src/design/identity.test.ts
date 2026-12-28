import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { linkedRecordLine } from './identity.ts'

const read = (relative: string) => readFileSync(new URL(relative, import.meta.url), 'utf8')

test('a sheet names its linked record under the title', () => {
  assert.equal(linkedRecordLine('Late deadline', 'Physics · Nine A'), 'Physics · Nine A')
  assert.equal(linkedRecordLine('Mona Hassan', '  Unit 3 quiz '), 'Unit 3 quiz')
})

test('the linked name is not repeated when the title already has it, or when it is empty', () => {
  assert.equal(linkedRecordLine('Finalize Physics attendance', 'physics'), null)
  assert.equal(linkedRecordLine('Add attendee', ''), null)
  assert.equal(linkedRecordLine('Add attendee', '   '), null)
  assert.equal(linkedRecordLine('Add attendee', null), null)
  assert.equal(linkedRecordLine('Add attendee', undefined), null)
})

test('linked student, assessment, and lesson sheets render SheetIdentity without bar subtitle touch deadlocks', () => {
  const sheetChecks = [
    ['../features/students/ProfileInsights.tsx', '<SheetIdentity title="Details" name={record.full_name} />'],
    ['../features/students/ProfileInsights.tsx', '<SheetIdentity title="Attendance" name={studentName ?? report?.student.name} />'],
    ['../features/students/StudentProfile.tsx', '<SheetIdentity title="Manage student" name={record.full_name} />'],
    ['../features/students/StudentProfile.tsx', '<SheetIdentity title="Parent report" name={record.full_name} detail={yearLabel(record.academic_year.start_year)} />'],
    ['../features/students/StudentProfile.tsx', 'studentName={record.full_name}'],
    ['../features/students/Assessments.tsx', '<SheetIdentity title="Assessments" name={record.full_name} />'],
    ['../features/students/LearningAccess.tsx', '<SheetIdentity title="Learning access" name={record.full_name} />'],
    ['../features/students/LearningAccess.tsx', '<SheetIdentity title={reviewTitle} name={record.full_name} />'],
    ['../features/assignments/WorkspaceScreen.tsx', '<SheetIdentity title="Announce" name={model.title} />'],
    ['../features/assignments/WorkspaceScreen.tsx', 'assessmentTitle={model.title}'],
    ['../features/assignments/CorrectionsSheet.tsx', '<SheetIdentity title="Answer key" name={assessmentTitle} />'],
    ['../features/assignments/CorrectionsSheet.tsx', '<SheetIdentity title={`Question ${q.number}`} name={assessmentTitle} />'],
    ['../features/learning/CorrectionsSheet.tsx', '<SheetIdentity title="Answer key" name={assessmentTitle} />'],
    ['../features/learning/CorrectionsSheet.tsx', '<SheetIdentity title={`Question ${q.number}`} name={assessmentTitle} />'],
    ['../features/learning/LessonEditor.tsx', '<SheetIdentity title="Prerequisites" name={model.draft?.title} />'],
    ['../features/learning/LessonEditor.tsx', '<SheetIdentity title="Add material" name={lessonTitle} />'],
    ['../features/learning/LessonEditor.tsx', '<SheetIdentity title="Existing assessment" name={model.draft?.title} />'],
    ['../features/learning/LessonEditor.tsx', '<SheetIdentity title="Uploaded files" name={model.draft?.title} />'],
    ['../features/learning/LessonEditor.tsx', '<SheetIdentity title={item.title} name={model.draft?.title} />'],
    ['../features/learning/LessonEditor.tsx', '<SheetIdentity title="Rename" name={lessonTitle} />'],
    ['../features/learning/LessonScreen.tsx', "<SheetIdentity title={open ? 'Reschedule' : 'Publication'} name={model.draft?.title} />"],
    ['../features/learning/LessonScreen.tsx', '<SheetIdentity title={title} name={lessonTitle} />'],
  ] as const
  for (const [file, snippet] of sheetChecks) {
    assert.ok(read(file).includes(snippet), `${file} should include ${snippet}`)
  }

  for (const file of ['../features/students/Assessments.tsx', '../features/students/LearningAccess.tsx']) {
    assert.doesNotMatch(read(file), /<platform\.Header[^>]*subtitle=/, `${file} should not pass subtitle to a sheet Header`)
  }
  const sheet = read('../platform/chrome/Sheet.ios.tsx')
  // The principal two-line title never sits beside a trailing item; the iOS 26 system subtitle replaces it.
  assert.match(sheet, /\{!systemSubtitle && !!bar\?\.subtitle && !bar\?\.trailing && \(/)
  assert.match(sheet, /createModifier\('navigationSubtitle', \{ subtitle \}\)/)
})
