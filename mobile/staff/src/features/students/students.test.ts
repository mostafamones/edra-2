// Run: node --test src/features/students/students.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { RequestPort, Result } from '../sessions/port.ts'
import type { ParentReport, StudentRecord } from './contract.ts'
import { openRecord } from '../../app/recordRouting.ts'
import { LearningNavigator } from '../learning/navigation.ts'
import { DEFAULT_DIRECTORY, LessonAccessModel, mergeHistory, StudentAssessments, StudentCommands, StudentProfileModel, StudentsDirectory } from './models.ts'
import { StudentsNavigator } from './navigation.ts'
import {
  activityRows, assessmentHistoryRow, decimalText, durationLabel, draftFrom, extensionHours, extensionPreview, grantPreview, shortenedHours, draftProblems, domesticPhone, EMPTY_DRAFT, fieldErrors, filterLessons, formatScore, initials, inputFrom, isGroupCompatible,
  normalizePhone, onlineAccess, placementLine, studentAssessmentRecord, yearStats,
} from './present.ts'

const context = { academyId: 'a', epoch: 1 }
const owner = { onUnauthenticated: () => {}, onForbidden: () => {} }

function port(answer: (method: string, path: string, body?: unknown, options?: { idempotencyKey?: string }) => Result<unknown>) {
  const calls: { method: string; path: string; body?: unknown; key?: string }[] = []
  const api: RequestPort = {
    get: async <T,>(path: string) => { calls.push({ method: 'GET', path }); return answer('GET', path) as Result<T> },
    post: async <T,>(path: string, body: unknown, options?: { idempotencyKey?: string }) => { calls.push({ method: 'POST', path, body, key: options?.idempotencyKey }); return answer('POST', path, body, options) as Result<T> },
    patch: async <T,>(path: string, body: unknown, options?: { idempotencyKey?: string }) => { calls.push({ method: 'PATCH', path, body, key: options?.idempotencyKey }); return answer('PATCH', path, body, options) as Result<T> },
  }
  return { api, calls }
}

test('phones follow the web rule and display in the domestic form', () => {
  assert.equal(normalizePhone('010 1234 5678'), '+201012345678')
  assert.equal(normalizePhone('+20 115 555 1234'), '+201155551234')
  assert.equal(normalizePhone('٠١٢٣٤٥٦٧٨٩٠'), '+201234567890')
  assert.equal(normalizePhone('0131234567'), null)
  assert.equal(domesticPhone('+201012345678'), '010 1234 5678')
  assert.equal(initials('Laila  Hassan Omar'), 'LH')
  assert.equal(placementLine({ level_name: 'Grade 10', track_name: 'Science', group_name: null }), 'Grade 10 · Science')
  assert.equal(placementLine({ level_name: 'Grade 10', track_name: 'Science', group_name: 'Group A' }), 'Grade 10 · Group A')
  // No group is never spelled out (no placeholder, no stray separator).
  assert.equal(placementLine({ level_name: 'Grade 10', track_name: null, group_name: null }), 'Grade 10')
})

test('the form requires a name, Egyptian phones, a grade and the track when the grade has tracks', () => {
  const structure = { tracks: [{ id: 'sci', level_id: 'g10', name: 'Science' }] }
  assert.deepEqual(Object.keys(draftProblems(EMPTY_DRAFT, structure)).sort(), ['fullName', 'levelId', 'parentPhone', 'studentPhone'])
  const draft = { ...EMPTY_DRAFT, fullName: 'Mariam', studentPhone: '01012345678', parentPhone: '01212345678', levelId: 'g10' }
  assert.deepEqual(draftProblems(draft, structure), { trackId: 'Choose a track.' })
  assert.deepEqual(draftProblems({ ...draft, trackId: 'sci' }, structure), {})
  assert.equal(isGroupCompatible({ level_id: 'g10', track_id: null }, 'g10', 'sci'), true)
  assert.equal(isGroupCompatible({ level_id: 'g10', track_id: 'lit' }, 'g10', 'sci'), false)
})

test('a new online-only student is created without a group; an edit never clears the group itself', () => {
  const draft = { ...EMPTY_DRAFT, fullName: ' Mariam ', studentPhone: '01012345678', parentPhone: '01212345678', levelId: 'g10', groupId: 'g1', participation: 'online_only' as const }
  const created = inputFrom(draft, 'y', false)
  assert.equal(created.primary_group_id, null)
  assert.equal(created.full_name, 'Mariam')
  assert.equal(created.student_phone, '+201012345678')
  assert.equal(inputFrom(draft, 'y', true).primary_group_id, 'g1')
  assert.deepEqual(fieldErrors({ fields: { student_phone: ['Taken'], other: 'x' } }), { studentPhone: 'Taken' })
})

const report = (extra: Partial<ParentReport> = {}): ParentReport => ({
  student: { name: 'Laila', participation: 'in_person' }, academy: { name: 'Nile', icon: 'school' }, year: { start_year: 2026, closed: false },
  latest: [
    { kind: 'attendance', at: '2026-12-13T10:00:00Z', id: 's1', title: 'Algebra', date: '2026-12-13', status: 'late', mandatory: true },
    { kind: 'result', at: '2026-12-12T10:00:00Z', type: 'exam', id: 'e1', title: 'Functions', score: 49, max_score: 50, percent: 98, announced_at: '2026-12-12T10:00:00Z', updated_at: '', corrected: true, previous_score: 45 },
    { kind: 'recovery', at: '2026-12-11T10:00:00Z', id: 'r1', title: 'Make-up', date: '2026-12-11', lessons: 1 },
  ],
  attendance: { present: 15, late: 1, absent: 2, excused: 1, rate: 88.9, recoveries: 1, weeks: [], history: [] },
  results: [
    { type: 'exam', id: 'e1', title: 'Functions', score: 49, max_score: 50, percent: 98, announced_at: '', updated_at: '', corrected: false, previous_score: null },
    { type: 'assignment', id: 'a1', title: 'Equations', score: 6.5, max_score: 10, percent: 65, announced_at: '', updated_at: '', corrected: false, previous_score: null },
  ],
  learning: { total: 12, completed: 5, lessons: [] },
  ...extra,
})

test('the profile reads activity and this year from the parent report without inventing figures', () => {
  const rows = activityRows(report().latest, (d) => d.slice(5, 10))
  assert.deepEqual(rows.map((r) => [r.title, r.figure, r.tone]), [['Algebra', 'Late', 'warn'], ['Functions', '49 / 50', 'good'], ['Make-up', '1 lesson', 'good']])
  assert.match(rows[1]!.detail, /Exam · Corrected/)
  assert.deepEqual(yearStats(report()), { attendance: { rate: 89, attended: 16, counted: 18 }, results: { average: 82, count: 2 }, learning: { completed: 5, total: 12 } })
  assert.deepEqual(yearStats(report({ attendance: null, results: [] })).attendance, null)
  assert.equal(yearStats(report({ results: [] })).results, null)
})

test('lesson filters and online access labels', () => {
  const lesson = (title: string, status: 'active' | 'locked') => ({ title, access: { status, expires_at: null, grant_id: null } })
  assert.deepEqual(filterLessons([lesson('Linear', 'active'), lesson('Quadratic', 'locked')], 'locked', '').map((l) => l.title), ['Quadratic'])
  assert.deepEqual(filterLessons([lesson('Linear', 'active'), lesson('Quadratic', 'locked')], 'all', 'lin').map((l) => l.title), ['Linear'])
  assert.equal(onlineAccess({ online_account: 'connected', manually_suspended: true, archived_at: null }).label, 'Suspended')
  assert.equal(onlineAccess({ online_account: 'not_connected', manually_suspended: false, archived_at: null }).label, 'Not connected')
})

test('the directory sends search and filters, pages by 50 and drops stale answers', async () => {
  let current = true
  const { api, calls } = port((_m, path) => ({ ok: true, value: { academic_year_id: 'y', total: 60, page: path.includes('page=2') ? 2 : 1, size: 50, students: [{ id: path.includes('page=2') ? 'b' : 'a' }] } }))
  const directory = new StudentsDirectory(context, { api, isCurrent: () => current, owner })
  await directory.load({ ...DEFAULT_DIRECTORY, search: 'lai la', group: 'none', access: 'suspended', type: 'online_only' })
  assert.equal(calls[0]!.path, 'api/v1/academies/a/students?status=active&size=50&sort=name.asc&q=lai%20la&group=none&type=online_only&access=suspended')
  await directory.loadMore()
  assert.match(calls[1]!.path, /page=2$/)
  assert.deepEqual(directory.rows.map((r) => r.id), ['a', 'b'])
  current = false
  await directory.load(DEFAULT_DIRECTORY)
  assert.deepEqual(directory.rows, [], 'a stale academy never commits')
})

test('the profile keeps the record when the report fails', async () => {
  const { api } = port((_m, path) => (path.endsWith('parent-report') ? { ok: false, error: { kind: 'network' } } : { ok: true, value: { id: 'r1', full_name: 'Laila' } }))
  const profile = new StudentProfileModel(context, 'r1', { api, isCurrent: () => true, owner })
  await profile.load()
  assert.equal(profile.record.value?.full_name, 'Laila')
  assert.equal(profile.report.state.kind, 'failed')
})

test('record edits send the expected version with a key; refusals and lost answers stay distinct', async () => {
  let answer: Result<unknown> = { ok: true, value: { id: 'r1', version: 3 } }
  const { api, calls } = port(() => answer)
  const commands = new StudentCommands(context, { api, isCurrent: () => true, owner })
  const draft = draftFrom({ full_name: 'Laila', student_phone: '+201012345678', parent_phone: '+201212345678', participation_type: 'in_person', level_id: 'g10', track_id: null, primary_group_id: 'g1' } as StudentRecord)
  assert.equal(draft.studentPhone, '010 1234 5678')
  assert.deepEqual(await commands.update('r1', inputFrom(draft, 'y', true), 2), { ok: true, value: { id: 'r1', version: 3 } })
  assert.equal((calls[0]!.body as { expected_version: number }).expected_version, 2)
  assert.ok(calls[0]!.key)
  answer = { ok: false, error: { kind: 'rejected', failure: { status: 409, code: 'STALE_RECORD', message: 'Someone changed this student.' } } }
  assert.deepEqual(await commands.setArchived('y', { id: 'r1', version: 3 }, true), { ok: false, message: 'Someone changed this student.', uncertain: false, details: undefined, code: 'STALE_RECORD' })
  answer = { ok: false, error: { kind: 'network' } }
  const lost = await commands.replaceLink('r1')
  assert.equal(lost?.ok === false && lost.uncertain, true)
})

test('lesson access grants with the shown grant and revision and retries with the same key', async () => {
  let fail = true
  const { api, calls } = port((method, path) => {
    if (method === 'GET' && path.includes('/history')) return { ok: true, value: { events: [] } }
    if (method === 'GET') return { ok: true, value: { records: [{ id: 'r1', name: 'Laila', connected: true, suspended: false, access: { status: 'expired', expires_at: null, grant_id: 'g0' } }], records_has_more: false, default_days: 7, published_revision: 4, can_issue: true, manager: false } }
    return fail ? { ok: false, error: { kind: 'network' } } : { ok: true, value: { grant_id: 'g1' } }
  })
  const access = new LessonAccessModel(context, 'l1', { id: 'r1', name: 'Laila' }, { api, isCurrent: () => true, owner })
  await access.load()
  assert.equal(access.page?.published_revision, 4)
  const first = await access.grant(48)
  assert.equal(first?.ok, false)
  const sent = calls.find((c) => c.method === 'POST')!
  assert.deepEqual(sent.body, { expected_grant_id: 'g0', expected_revision: 4, extension_hours: 48 })
  fail = false
  await access.retry()
  const retried = calls.filter((c) => c.method === 'POST')
  assert.equal(retried[1]!.key, sent.key)
  assert.equal(access.pending, null)
})

test('the Students stack keeps recents newest first without duplicates', () => {
  const nav = new StudentsNavigator()
  nav.openProfile({ id: 'a', name: 'A' })
  nav.openProfile({ id: 'b', name: 'B' })
  nav.viewed({ id: 'a', name: 'A' })
  assert.deepEqual(nav.recent.map((s) => s.id), ['a', 'b'])
  nav.pop(1)
  assert.equal(nav.path.length, 1)
  nav.openForm(null)
  nav.replaceTop({ kind: 'profile', student: { id: 'c', name: 'C' } })
  assert.deepEqual(nav.path.map((r) => r.kind), ['profile', 'profile'])
  assert.equal(nav.recent[0]!.id, 'c')
})

test('directory pagination stops on an empty page and drops late failures from stale loads', async () => {
  let emptyPage2 = true
  const { api } = port((_m, path) => {
    if (path.includes('page=2')) {
      return emptyPage2
        ? { ok: true, value: { academic_year_id: 'y', total: 60, page: 2, size: 50, students: [] } }
        : { ok: false, error: { kind: 'forbidden' } }
    }
    return { ok: true, value: { academic_year_id: 'y', total: 60, page: 1, size: 50, students: [{ id: 'a' }] } }
  })
  const directory = new StudentsDirectory(context, { api, isCurrent: () => true, owner })
  await directory.load(DEFAULT_DIRECTORY)
  assert.equal(directory.hasMore, true)
  await directory.loadMore()
  assert.equal(directory.hasMore, false)

  // A failure awaiting owner.onForbidden must not overwrite a newer load's clean state.
  emptyPage2 = false
  let releaseForbidden: () => void = () => {}
  const slowOwner = {
    onUnauthenticated: () => {},
    onForbidden: () => new Promise<void>((resolve) => { releaseForbidden = resolve }),
  }
  const dir2 = new StudentsDirectory(context, { api, isCurrent: () => true, owner: slowOwner })
  await dir2.load(DEFAULT_DIRECTORY)
  const pendingMore = dir2.loadMore()
  await new Promise((r) => setTimeout(r, 0))
  await dir2.load({ ...DEFAULT_DIRECTORY, search: 'new' })
  releaseForbidden()
  await pendingMore
  assert.equal(dir2.loadMoreError, null)
  assert.equal(formatScore(6.5), '6.5')
  assert.equal(formatScore(10), '10')
})

test('staff extensions add whole hours or days to current access, or start now after expiry', () => {
  const now = new Date('2026-12-13T14:00:00Z')
  const active = { status: 'active' as const, expires_at: '2026-12-20T14:00:00Z', grant_id: 'g' }
  const expired = { status: 'expired' as const, expires_at: '2026-12-10T14:00:00Z', grant_id: 'g' }
  assert.equal(extensionHours('2', 'days'), 48)
  assert.equal(extensionHours('٣', 'hours'), 3)
  for (const bad of ['0', '-1', '1.5', '', 'x', '99999999999']) assert.equal(extensionHours(bad, 'hours'), null)
  assert.deepEqual(extensionPreview(active, 48, now), { from: 'current', end: new Date('2026-12-22T14:00:00Z') })
  assert.deepEqual(extensionPreview(expired, 5, now), { from: 'now', end: new Date('2026-12-13T19:00:00Z') })
  assert.equal(extensionPreview({ status: 'revoked', expires_at: '2026-12-20T14:00:00Z', grant_id: 'g' }, 5, now), null)
  assert.equal(extensionPreview({ status: 'locked', expires_at: null, grant_id: null }, 5, now), null)
})

test('a new grant starts its own period and says how much active access it removes', () => {
  const now = new Date('2026-12-13T14:00:00Z')
  const end = grantPreview(7, now)
  assert.equal(end.toISOString(), '2026-12-20T14:00:00.000Z')
  assert.equal(shortenedHours({ status: 'active', expires_at: '2026-12-25T14:00:00Z', grant_id: 'g' }, end, now), 120)
  assert.equal(shortenedHours({ status: 'active', expires_at: '2026-12-15T14:00:00Z', grant_id: 'g' }, end, now), null)
  assert.equal(shortenedHours({ status: 'expired', expires_at: '2026-12-25T14:00:00Z', grant_id: 'g' }, end, now), null)
  assert.equal(durationLabel(120), '5 days')
  assert.equal(durationLabel(30), '1 day 6 hours')
  assert.equal(durationLabel(5), '5 hours')
})

const historyItem = (over: Record<string, unknown> = {}) => ({
  id: 'x1', title: 'Quiz 1', kind: 'assignment' as const, work: 'submitted', complete: true, score: '8.50', maximum: '10.00',
  publication_state: 'published', publication: { total: '9.00', max_score: '10', published_at: '2026-12-01T10:00:00Z' }, ...over,
})

test('assessment history keeps private marking, the announced result and corrections apart (web labels)', () => {
  assert.equal(decimalText('8.50'), '8.5')
  assert.equal(decimalText('10.00'), '10')
  assert.equal(decimalText('0.25'), '0.25')
  assert.deepEqual(assessmentHistoryRow(historyItem()),
    { work: 'Submitted', marking: '8.5 / 10', announced: '9 / 10', correction: false, markingAbsent: false, announcedAbsent: false })
  // Absent values are flagged so both read in the muted color.
  assert.deepEqual(assessmentHistoryRow(historyItem({ work: null, score: null, publication: null, publication_state: null })),
    { work: 'No work recorded', marking: 'Not marked', announced: 'Not announced', correction: false, markingAbsent: true, announcedAbsent: true })
  const pending = assessmentHistoryRow(historyItem({ complete: false, publication_state: 'pending_correction', work: 'late' }))
  assert.equal(pending.marking, '8.5 / 10 · Incomplete')
  assert.equal(pending.work, 'Submitted late')
  assert.equal(pending.correction, true)
  assert.equal(assessmentHistoryRow(historyItem({ work: 'needs_review' })).work, 'needs review')
})

test('assessment history pages deliberately, ignores stale answers and keeps a failed page retryable', async () => {
  const pages: Record<number, Result<unknown>> = {
    0: { ok: true, value: { offset: 0, total: 3, items: [historyItem({ id: 'a' }), historyItem({ id: 'b' })] } },
    2: { ok: false, error: { kind: 'rejected', failure: { status: 500, code: 'INTERNAL', message: 'Try again.' } } },
  }
  const { api, calls } = port((_m, path) => pages[Number(/offset=(\d+)/.exec(path)![1])]!)
  let current = true
  const model = new StudentAssessments(context, 'r1', { api, isCurrent: () => current, owner })
  await model.load()
  assert.equal(calls[0]!.path, 'api/v1/academies/a/students/r1/assessments?offset=0')
  assert.deepEqual(model.items.map((i) => i.id), ['a', 'b'])
  assert.equal(model.done, false)
  await model.loadMore()
  assert.equal(model.more.kind, 'failed')
  assert.deepEqual(model.items.map((i) => i.id), ['a', 'b'])
  // Retry: an overlapping item is not duplicated; an empty page ends paging.
  pages[2] = { ok: true, value: { offset: 2, total: 3, items: [historyItem({ id: 'b' }), historyItem({ id: 'c' })] } }
  await model.loadMore()
  assert.deepEqual(model.items.map((i) => i.id), ['a', 'b', 'c'])
  assert.equal(model.done, true)
  // Another academy selection: the answer never commits.
  current = false
  pages[0] = { ok: true, value: { offset: 0, total: 1, items: [historyItem({ id: 'z' })] } }
  await model.load()
  assert.deepEqual(model.items.map((i) => i.id), ['a', 'b', 'c'])
})

test('assessment paging advances past a completely overlapping page', async () => {
  const { api, calls } = port((_method, path) => {
    const offset = Number(path.split('offset=')[1])
    const ids = offset === 4 ? ['c'] : ['a', 'b']
    return { ok: true, value: { offset, total: 5, items: ids.map((id) => historyItem({ id })) } }
  })
  const model = new StudentAssessments(context, 'r1', { api, isCurrent: () => true, owner })
  await model.load()
  await model.loadMore()
  assert.equal(model.done, false)
  await model.loadMore()
  assert.deepEqual(calls.map((c) => c.path.split('offset=')[1]), ['0', '2', '4'])
  assert.deepEqual(model.items.map((item) => item.id), ['a', 'b', 'c'])
  assert.equal(model.done, true)
})

test('history merging keeps one row per assessment across and within pages', () => {
  const a = historyItem({ id: 'a' }) as never
  const b = historyItem({ id: 'b' }) as never
  const examA = historyItem({ id: 'a', kind: 'exam' }) as never
  // A page that repeats itself, or rows already shown, adds each assessment once; an exam and an assignment may share an id.
  assert.deepEqual(mergeHistory([], [a, a, b]).map((i) => `${i.kind}:${i.id}`), ['assignment:a', 'assignment:b'])
  assert.deepEqual(mergeHistory([a], [b, a, examA]).map((i) => `${i.kind}:${i.id}`), ['assignment:a', 'assignment:b', 'exam:a'])
})

test('a first page with repeated rows still pages from the server offset', async () => {
  const { api, calls } = port((_m, path) => {
    const offset = Number(path.split('offset=')[1])
    return { ok: true, value: { offset, total: 3, items: offset === 0 ? [historyItem({ id: 'a' }), historyItem({ id: 'a' })] : [historyItem({ id: 'b' })] } }
  })
  const model = new StudentAssessments(context, 'r1', { api, isCurrent: () => true, owner })
  await model.load()
  assert.deepEqual(model.items.map((i) => i.id), ['a'])
  await model.loadMore()
  assert.deepEqual(calls.map((c) => c.path.split('offset=')[1]), ['0', '2'])
  assert.deepEqual(model.items.map((i) => i.id), ['a', 'b'])
  assert.equal(model.done, true)
})

test('history rows open the exam with this student or the assignment workspace through the shared route', () => {
  const route = (options: { unsaved?: boolean; academyId?: string } = {}) => {
    const learning = new LearningNavigator()
    const students = new StudentsNavigator()
    const calls: unknown[] = []
    const targets = {
      context: { academyId: options.academyId ?? 'a', epoch: 1 }, academyName: 'North', learning, students,
      selectTab: (tab: string) => calls.push(['tab', tab]), openPage: (page: unknown) => calls.push(['page', page]),
      showSession: (session: unknown) => calls.push(['session', session]), openAssignment: (assignment: unknown) => calls.push(['assignment', assignment]),
      hasUnsavedChanges: () => !!options.unsaved,
    }
    return { learning, students, calls, targets }
  }
  const exam = route()
  assert.equal(openRecord(studentAssessmentRecord({ kind: 'exam', id: 'ex1', title: 'Midterm' }, 'rec1'), exam.targets), true)
  assert.equal(exam.learning.segment, 'exams')
  assert.deepEqual(exam.learning.path.map((r) => r.kind === 'examStudent' ? [r.kind, r.examId, r.recordId] : [r.kind]), [['exam'], ['examStudent', 'ex1', 'rec1']])
  assert.deepEqual(exam.calls, [['tab', 'assessments']])

  // Assignments have no per-student route: the workspace opens (which also selects its tab).
  const assignment = route()
  assert.equal(openRecord(studentAssessmentRecord({ kind: 'assignment', id: 'as1', title: 'Homework' }, 'rec1'), assignment.targets), true)
  assert.deepEqual(assignment.calls, [['assignment', { id: 'as1', title: 'Homework' }]])
  assert.equal(assignment.learning.path.length, 0)

  // Unsaved marks or a missing academy never navigate.
  for (const blocked of [route({ unsaved: true }), route({ academyId: ' ' })]) {
    assert.equal(openRecord(studentAssessmentRecord({ kind: 'exam', id: 'ex1', title: 'Midterm' }, 'rec1'), blocked.targets), false)
    assert.equal(blocked.learning.path.length, 0)
    assert.equal(blocked.calls.length, 0)
  }
})
