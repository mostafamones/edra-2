import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { LearningNavigator } from '../features/learning/navigation.ts'
import type { NormalizedRecord } from '../features/records/contract.ts'
import { StudentsNavigator } from '../features/students/navigation.ts'
import { openRecord } from './recordRouting.ts'

function makeRecord(overrides: Partial<NormalizedRecord> & Pick<NormalizedRecord, 'kind' | 'id' | 'label'>): NormalizedRecord {
  return {
    info: null,
    level: null,
    at: null,
    destination: null,
    artwork: null,
    artworkColor: null,
    pending: false,
    assessment: null,
    student: null,
    ...overrides,
  }
}

function makeTargets(options?: { academyId?: string; hasUnsavedChanges?: () => boolean }) {
  const learning = new LearningNavigator()
  const students = new StudentsNavigator()
  const calls: unknown[] = []
  return {
    learning,
    students,
    calls,
    targets: {
      context: { academyId: options?.academyId ?? 'a1', epoch: 1 },
      academyName: 'North Academy',
      learning,
      students,
      selectTab: (tab: string) => calls.push(['selectTab', tab]),
      openPage: (page: unknown) => calls.push(['openPage', page]),
      showSession: (session: unknown) => calls.push(['showSession', session]),
      openAssignment: (assignment: unknown) => calls.push(['openAssignment', assignment]),
      hasUnsavedChanges: options?.hasUnsavedChanges,
    },
  }
}

describe('openRecord', () => {
  test('rejects unavailable, blank-label, unknown-kind, and unsaved-changes-blocked opens', () => {
    const { targets, learning, students, calls } = makeTargets()
    assert.equal(openRecord(makeRecord({ kind: 'content_lesson', id: 'l1', label: null, destination: 'l1' }), targets), false)
    assert.equal(openRecord(makeRecord({ kind: 'content_lesson', id: 'l1', label: '   ', destination: 'l1' }), targets), false)
    assert.equal(
      openRecord(makeRecord({ kind: 'unknown' as NormalizedRecord['kind'], id: 'u1', label: 'Unknown' }), targets),
      false,
    )

    const blocked = makeTargets({ hasUnsavedChanges: () => true })
    assert.equal(
      openRecord(makeRecord({ kind: 'assignment', id: 'as-1', label: 'HW 1' }), blocked.targets),
      false,
    )

    const missingAcademy = makeTargets({ academyId: '  ' })
    assert.equal(
      openRecord(makeRecord({ kind: 'session', id: 's1', label: 'Live' }), missingAcademy.targets),
      false,
    )

    assert.equal(learning.path.length, 0)
    assert.equal(students.path.length, 0)
    assert.equal(calls.length, 0)
    assert.equal(blocked.calls.length, 0)
  })

  test('routes content_lesson, exam, assignment, schedule, session, and group with destination ?? id', () => {
    const { targets, learning, calls } = makeTargets()

    assert.equal(openRecord(makeRecord({ kind: 'content_lesson', id: 'raw-1', destination: 'dest-1', label: 'Algebra' }), targets), true)
    assert.equal(openRecord(makeRecord({ kind: 'exam', id: 'ex-1', destination: null, label: 'Midterm' }), targets), true)
    assert.equal(openRecord(makeRecord({ kind: 'assignment', id: 'as-1', destination: 'as-dest', label: 'Homework 1' }), targets), true)
    assert.equal(openRecord(makeRecord({ kind: 'schedule', id: 'sch-1', label: 'Sunday Math' }), targets), true)
    assert.equal(openRecord(makeRecord({ kind: 'session', id: 'ses-1', destination: 'ses-dest', label: 'Live Math' }), targets), true)
    assert.equal(openRecord(makeRecord({ kind: 'group', id: 'grp-1', label: 'Group A' }), targets), true)

    assert.equal(learning.segment, 'exams')
    assert.deepEqual(
      learning.path.map((r) => ({ kind: r.kind, id: 'lessonId' in r ? r.lessonId : 'examId' in r ? r.examId : null })),
      [
        { kind: 'lesson', id: 'dest-1' },
        { kind: 'exam', id: 'ex-1' },
      ],
    )

    assert.deepEqual(calls, [
      ['selectTab', 'assessments'],
      ['selectTab', 'assessments'],
      ['openAssignment', { id: 'as-dest', title: 'Homework 1' }],
      ['selectTab', 'teaching'],
      ['openPage', { kind: 'schedule', scheduleId: 'sch-1', title: 'Sunday Math' }],
      ['showSession', { id: 'ses-dest', academy_id: 'a1', academy_name: 'North Academy', schedule_title: 'Live Math' }],
      ['selectTab', 'teaching'],
      ['openPage', { kind: 'group', groupId: 'grp-1', name: 'Group A' }],
    ])
  })

  test('routes student via destination annual record only and rejects missing destination', () => {
    const { targets, students, calls } = makeTargets()

    assert.equal(openRecord(makeRecord({ kind: 'student', id: 'profile-1', destination: null, label: 'Mariam Ali' }), targets), false)
    assert.equal(openRecord(makeRecord({ kind: 'student', id: 'profile-1', destination: '   ', label: 'Mariam Ali' }), targets), false)
    assert.equal(students.path.length, 0)
    assert.equal(calls.length, 0)

    assert.equal(openRecord(makeRecord({ kind: 'student', id: 'profile-1', destination: 'annual-1', label: 'Mariam Ali' }), targets), true)
    assert.deepEqual(calls, [['selectTab', 'students']])
    assert.deepEqual(
      students.path.map((r) => (r.kind === 'profile' ? r.student : null)),
      [{ id: 'annual-1', name: 'Mariam Ali' }],
    )
  })

  test('routes historical submission/result via assessment kind and destination, plus exam student sheet when supported', () => {
    const { targets, learning, calls } = makeTargets()

    // Missing destination or assessment is rejected (never falls back to record.id)
    assert.equal(
      openRecord(makeRecord({ kind: 'submission', id: 'sub-1', destination: null, assessment: 'assignment', label: 'Sub 1' }), targets),
      false,
    )
    assert.equal(
      openRecord(makeRecord({ kind: 'result', id: 'res-1', destination: 'ex-1', assessment: null, label: 'Res 1' }), targets),
      false,
    )

    // Exam result with student opens the exam workspace on that student
    assert.equal(
      openRecord(
        makeRecord({ kind: 'result', id: 'res-1', destination: 'ex-1', assessment: 'exam', student: 'stu-rec-1', label: 'Mariam · Unit 2' }),
        targets,
      ),
      true,
    )
    assert.deepEqual(
      learning.path.map((r) =>
        r.kind === 'exam' ? { kind: r.kind, examId: r.examId, recordId: r.recordId } : null,
      ),
      [{ kind: 'exam', examId: 'ex-1', recordId: 'stu-rec-1' }],
    )

    // Exam submission without student pushes only exam
    assert.equal(
      openRecord(
        makeRecord({ kind: 'submission', id: 'sub-2', destination: 'ex-2', assessment: 'exam', student: null, label: 'Unit 3' }),
        targets,
      ),
      true,
    )
    assert.equal(learning.path.length, 2)

    // Assignment submission routes to assignment workspace
    assert.equal(
      openRecord(
        makeRecord({ kind: 'submission', id: 'sub-3', destination: 'as-9', assessment: 'assignment', student: 'stu-rec-1', label: 'HW 9' }),
        targets,
      ),
      true,
    )
    assert.deepEqual(calls, [
      ['selectTab', 'assessments'],
      ['selectTab', 'assessments'],
      ['openAssignment', { id: 'as-9', title: 'HW 9', focusRecordId: 'stu-rec-1' }],
    ])

    // Assignment result without a student opens only the workspace
    calls.length = 0
    assert.equal(
      openRecord(
        makeRecord({ kind: 'result', id: 'res-9', destination: 'as-9', assessment: 'assignment', student: '  ', label: 'HW 9' }),
        targets,
      ),
      true,
    )
    assert.deepEqual(calls, [['openAssignment', { id: 'as-9', title: 'HW 9' }]])
  })
})
