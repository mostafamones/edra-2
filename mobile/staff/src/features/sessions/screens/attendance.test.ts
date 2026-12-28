// Run: node --test mobile/staff/src/features/sessions/screens/attendance.test.ts (Node ≥ 22.18, no dependencies).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { AttendanceSheet } from '../contract.ts'
import {
  attendanceStats, checkedInLine, countsSentence, initials, ROSTER_FILTERS, rosterEmptyMessage, rosterStatus, statusShares, statusTone, tileEdges,
} from './attendance.ts'

const counts = (patch: Partial<AttendanceSheet['counts']>): AttendanceSheet['counts'] => ({
  present: 0, late: 0, absent: 0, excused: 0, unknown: 0, total: 0, ...patch,
})

test('every status keeps its place in the summary, zeros included', () => {
  const stats = attendanceStats(counts({ present: 3, unknown: 2, total: 5 }))
  assert.deepEqual(stats.map((s) => s.status), ['present', 'late', 'absent', 'excused', 'unknown'])
  assert.deepEqual(stats.map((s) => s.count), [3, 0, 0, 0, 2])
  assert.equal(stats[4]!.label, 'Not recorded')
})

test('status tones match the web attendance colors', () => {
  assert.equal(statusTone('present'), 'accent')
  assert.equal(statusTone('late'), 'warning')
  assert.equal(statusTone('absent'), 'danger')
  assert.equal(statusTone('excused'), 'info')
  assert.equal(statusTone('unknown'), 'muted')
  assert.equal(rosterStatus('unknown'), 'Not recorded')
  assert.equal(rosterStatus('late'), 'Late')
})

test('the summary reads the non-zero counts and the checked-in headline', () => {
  const c = counts({ present: 4, late: 1, absent: 2, total: 9, unknown: 2 })
  assert.equal(countsSentence(c), '4 present, 1 late, 2 absent, 2 not recorded')
  assert.equal(countsSentence(counts({})), 'No students')
  // Late students did check in.
  assert.equal(checkedInLine(c), '5 of 9 checked in')
})

test('the status bar splits the roster by share and is empty without a roster', () => {
  const shares = statusShares(counts({ present: 3, absent: 1, total: 4 }))
  assert.deepEqual(shares.map((s) => [s.status, s.share]), [['present', 0.75], ['absent', 0.25]])
  assert.deepEqual(statusShares(counts({})), [])
})

test('empty roster messages name the filter', () => {
  assert.equal(rosterEmptyMessage('all', 0), 'No students on this roster')
  assert.equal(rosterEmptyMessage('checkedIn', 5), 'No students checked in yet')
  assert.equal(rosterEmptyMessage('unknown', 5), 'Every student is recorded')
  assert.equal(rosterEmptyMessage('late', 5), `No students marked ${ROSTER_FILTERS.late}`)
})

test('consecutive rows round only the outer corners of their tile', () => {
  assert.deepEqual(tileEdges(0, 1), { first: true, last: true })
  assert.deepEqual(tileEdges(0, 3), { first: true, last: false })
  assert.deepEqual(tileEdges(1, 3), { first: false, last: false })
  assert.deepEqual(tileEdges(2, 3), { first: false, last: true })
})

test('avatars use first and last initials, including non-Latin names', () => {
  assert.equal(initials('Mona Adel Hassan'), 'MH')
  assert.equal(initials('  omar  '), 'O')
  assert.equal(initials('منى حسن'), 'مح')
  assert.equal(initials(''), '?')
})

const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8')

test('the attendance page and sheets use the design system, not the legacy system palette', () => {
  for (const file of ['SessionScreen.tsx', 'FinalizeReviewSheet.tsx', 'LateDeadlineSheet.tsx', 'AddAttendeeScreen.tsx', 'attendanceUi.tsx']) {
    const source = read(`./${file}`)
    assert.doesNotMatch(source, /from '\.\/theme\.ts'/, `${file} imports the legacy palette`)
    assert.match(source, /design\/(theme|components)\.tsx?'/, `${file} uses the design system`)
  }
})

test('attendance sheets name their session under the title', () => {
  const screen = read('./SessionScreen.tsx')
  assert.match(screen, /<LateDeadlineSheet sessionTitle=\{model\.session\.schedule_title\}/)
  assert.match(screen, /<AddAttendeeScreen sessionTitle=\{model\.session\.schedule_title\}/)
  assert.match(read('./ScannerScreen.tsx'), /<AddAttendeeScreen sessionTitle=\{sessionTitle\}/)
  for (const file of ['FinalizeReviewSheet.tsx', 'LateDeadlineSheet.tsx', 'AddAttendeeScreen.tsx']) assert.match(read(`./${file}`), /<SheetIdentity /, file)
})

test('roster rows keep the status picker, double-tap Present and the accessibility actions', () => {
  const screen = read('./SessionScreen.tsx')
  assert.match(screen, /DOUBLE_TAP_MS = 280/)
  assert.match(screen, /\{ name: 'markPresent', label: 'Mark present' \}/)
  assert.match(screen, /accessibilityLabel=\{describeStudent\(entry, saving\)\}/)
  // Unconfirmed status changes still offer Retry with the same command, or Discard.
  assert.match(screen, /model\.retryStatus\(pending\)/)
  assert.match(screen, /model\.discardStatus\(pending\)/)
})
