import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { AnnouncementRecord } from '../features/announcements/contract.ts'
import { LearningNavigator } from '../features/learning/navigation.ts'
import { openAnnouncementRecord } from './announcementRouting.ts'

function makeTargets() {
  const learning = new LearningNavigator()
  const calls: unknown[] = []
  return {
    learning,
    calls,
    targets: {
      context: { academyId: 'a1', epoch: 1 },
      academyName: 'North Academy',
      learning,
      selectTab: (tab: string) => calls.push(['selectTab', tab]),
      openPage: (page: unknown) => calls.push(['openPage', page]),
      showSession: (session: unknown) => calls.push(['showSession', session]),
      openAssignment: (assignment: unknown) => calls.push(['openAssignment', assignment]),
    },
  }
}

describe('openAnnouncementRecord', () => {
  test('ignores unavailable records (label === null)', () => {
    const { targets, learning, calls } = makeTargets()
    const unavailable: AnnouncementRecord = { kind: 'content_lesson', id: 'l1', label: null, destination: 'l1' }
    assert.equal(openAnnouncementRecord(unavailable, targets), false)
    assert.equal(learning.path.length, 0)
    assert.equal(calls.length, 0)
  })

  test('routes content_lesson and exam via learning.show/push and selectTab(assessments) using destination ?? id', () => {
    const { targets, learning, calls } = makeTargets()
    assert.equal(openAnnouncementRecord({ kind: 'content_lesson', id: 'raw-1', destination: 'dest-1', label: 'Algebra' }, targets), true)
    assert.equal(learning.segment, 'lessons')
    assert.deepEqual(learning.path.map((r) => ({ kind: r.kind, lessonId: 'lessonId' in r ? r.lessonId : null, title: 'title' in r ? r.title : null })), [
      { kind: 'lesson', lessonId: 'dest-1', title: 'Algebra' },
    ])
    assert.deepEqual(calls, [['selectTab', 'assessments']])

    assert.equal(openAnnouncementRecord({ kind: 'exam', id: 'ex-1', destination: null, label: 'Midterm' }, targets), true)
    assert.equal(learning.segment, 'exams')
    assert.equal((learning.path[1] as { examId: string }).examId, 'ex-1')
    assert.deepEqual(calls, [['selectTab', 'assessments'], ['selectTab', 'assessments']])
  })

  test('routes assignment, schedule, and session with narrowed props and no invented data', () => {
    const { targets, calls } = makeTargets()
    assert.equal(openAnnouncementRecord({ kind: 'assignment', id: 'as-1', destination: 'as-dest', label: 'Homework 1' }, targets), true)
    assert.equal(openAnnouncementRecord({ kind: 'schedule', id: 'sch-1', label: 'Sunday Math' }, targets), true)
    assert.equal(openAnnouncementRecord({ kind: 'session', id: 'ses-1', destination: 'ses-dest', label: 'Live Math' }, targets), true)

    assert.deepEqual(calls, [
      ['openAssignment', { id: 'as-dest', title: 'Homework 1' }],
      ['selectTab', 'teaching'],
      ['openPage', { kind: 'schedule', scheduleId: 'sch-1', title: 'Sunday Math' }],
      ['showSession', { id: 'ses-dest', academy_id: 'a1', academy_name: 'North Academy', schedule_title: 'Live Math' }],
    ])
  })
})
