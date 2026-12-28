import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decodeDetail, decodeStudent, type Part } from './api.ts'
import { DETAIL, student } from './testing.ts'
import * as v from './views.ts'

const part = (kind: string | null): Part => ({ id: 'p', position: 1, title: 'P', maxScore: '10', kind, questions: [] })

test('access status follows server actions', () => {
  assert.equal(v.accessStatus({ mark: true, recordWork: true, announce: true, correct: false }, 'active'), null)
  assert.equal(v.accessStatus({ mark: true, recordWork: false, announce: true, correct: false }, 'closed'), 'Closed · received work only')
  assert.equal(v.accessStatus({ mark: false, recordWork: false, announce: false, correct: false }, 'archived'), 'Archived · read-only')
  assert.equal(v.accessStatus({ mark: false, recordWork: false, announce: false, correct: false }, 'closed'), 'Read-only')
})

test('overdue only while active', () => {
  const now = Date.parse('2026-11-19T12:00:00Z')
  assert.equal(v.isOverdue('2026-11-18T00:00:00Z', 'active', now), true)
  assert.equal(v.isOverdue('2026-11-18T00:00:00Z', 'closed', now), false)
  assert.equal(v.isOverdue('2026-11-20T00:00:00Z', 'active', now), false)
  assert.equal(v.isOverdue(null, 'active', now), false)
})

test('tabs: scan only when usable and not selecting; search tab becomes the confirm button', () => {
  const panes = (t: ReturnType<typeof v.workspaceTabs>) => t.map((x) => `${x.pane}:${x.title}`)
  assert.deepEqual(panes(v.workspaceTabs(true, false, true)), ['students:Students', 'scan:Scan', 'search:Search'])
  assert.deepEqual(panes(v.workspaceTabs(true, true, true)), ['students:Students', 'search:Announce selected'])
  assert.deepEqual(panes(v.workspaceTabs(false, false, false)), ['students:Students'])
  assert.equal(v.tabAction('search', true), 'review')
  assert.equal(v.tabAction('search', false), 'switch')
  assert.equal(v.tabAction('students', true), 'switch')
})

test('row wording', () => {
  assert.equal(v.statusTone('Announced'), 'green')
  assert.equal(v.statusTone('Correction pending'), 'orange')
  assert.equal(v.statusTone('Partial · correction pending'), 'secondary')
  assert.equal(v.studentsEmptyTitle('', 'all'), 'No students')
  assert.equal(v.studentsEmptyTitle('am', 'all'), 'No matching students')
  assert.equal(v.studentsEmptyTitle('', 'marked'), 'No matching students')
  assert.equal(v.countLabel(1), '1 student')
  assert.equal(v.countLabel(3), '3 students')
})

test('announce states', () => {
  const s = decodeStudent(student())
  const rejected = { id: 'k', students: [s], state: { status: 'rejected', message: 'Nothing', reasons: { s1: 'Not fully marked' } } } as const
  assert.equal(v.rejection(rejected, s), 'Not fully marked')
  assert.equal(v.announceDone(rejected.state), true)
  assert.equal(v.announceStatus(rejected.state), 'Nothing')
  assert.equal(v.announceStatus({ status: 'sending' }), null)
  assert.equal(v.announceDone({ status: 'uncertain', message: 'x' }), false)
})

test('every announcement is reviewed in the sheet, even for one student', () => {
  const s = decodeStudent(student())
  assert.equal(v.showsAnnounceSheet(null), false)
  assert.equal(v.showsAnnounceSheet({ id: 'k', students: [s], state: { status: 'reviewing' } }), true)
  assert.equal(v.showsAnnounceSheet({ id: 'k', students: [s], state: { status: 'sending' } }), true)
})

test('marking wording and quick bar', () => {
  assert.equal(v.questionRange(1, 5, 2, 7), 'Questions 6–7 of 7')
  assert.equal(v.enteredText(3, 7, null, '14'), '3 of 7 entered')
  assert.equal(v.enteredText(3, 7, '4.5', '14.00'), '3 of 7 entered · 4.5 / 14')
  assert.equal(v.showsQuickBar(true, 'fast', part(null)), true)
  assert.equal(v.showsQuickBar(true, 'byQuestion', part('file_upload')), true)
  assert.equal(v.showsQuickBar(true, 'byQuestion', part('answer_sheet')), false)
  assert.equal(v.showsQuickBar(false, 'fast', part(null)), false)
  assert.equal(v.leaveTitle('Amal'), 'Save changes for Amal?')
  assert.equal(v.replaceMessage(['Written', 'Legacy']), 'Saving replaces the saved Written, Legacy marks entered the other way.')
})

test('workspace row label: name, code, score and status; never the group', () => {
  const s = decodeStudent(student())
  const label = v.studentRowLabel(s, '10', 'Marked')
  assert.ok(label.startsWith(`${s.fullName}, 0001, `), label)
  assert.ok(label.endsWith(' of 10, Marked'), label)
  assert.ok(!label.includes('Nine A'), label)
  assert.equal(v.studentRowLabel({ ...s, studentCode: null }, '10', 'Marked').split(', ').length, 3)
})

test('assignment details summarize status, timing, structure and full-cohort progress', () => {
  const now = Date.parse('2026-11-20T12:00:00Z')
  const raw = JSON.parse(DETAIL)
  const active = decodeDetail({ ...raw, due_at: '2026-11-18T12:00:00Z', recipient_count: 24 })
  const overdue = v.assignmentDetails(active, { total: 24, marked: 10, announced: 4 }, now)
  assert.equal(overdue.kind, 'assignment')
  assert.deepEqual(overdue.status, { label: 'Active', tone: 'good' })
  assert.equal(overdue.meta[0]?.tone, 'bad')
  assert.match(overdue.meta[0]!.text, /^Due /)
  assert.deepEqual(overdue.stats, [
    { label: 'Students', value: '24' },
    { label: 'Marks', value: '26' },
    { label: 'Parts', value: '3' },
  ])
  assert.equal(overdue.progress?.label, '10 of 24 marked · 4 announced')
  assert.deepEqual(overdue.progress?.segments.map((s) => s.key), ['announced', 'marked'])

  // Closed assignment is never overdue, and omits progress when cohort counts are paged (marked undefined).
  const closed = decodeDetail({ ...raw, state: 'closed', due_at: '2026-11-18T12:00:00Z', parts: [raw.parts[1]] })
  const closedDetails = v.assignmentDetails(closed, { total: 120 }, now)
  assert.deepEqual(closedDetails.status, { label: 'Closed', tone: 'neutral' })
  assert.equal(closedDetails.meta[0]?.tone, 'neutral')
  assert.equal(closedDetails.progress, null)
  // Single part skips the Parts column.
  assert.deepEqual(closedDetails.stats.map((s) => s.label), ['Students', 'Marks'])
})
