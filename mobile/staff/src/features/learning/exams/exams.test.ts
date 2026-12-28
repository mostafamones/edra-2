// Run: node --test src/features/learning/exams/exams.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { RequestPort, Result } from '../../sessions/port.ts'
import type { Exam, ExamStudent, StudentDetail } from './contract.ts'
import { ExamListModel, ExamModels, ExamSheetModel, ExamSheetPrefetch, ExamWorkspace } from './models.ts'
import { examEvents } from './events.ts'
import { announceable, filterStudents, markProblem, marksBody, physicalBody, workState } from './present.ts'

const context = { academyId: 'a', epoch: 1 }
const owner = { onUnauthenticated: () => {}, onForbidden: () => {} }
const tick = () => new Promise((r) => setTimeout(r, 0))

type Call = { method: string; path: string; body?: unknown; key?: string }
function port(answer: (method: string, path: string, body?: unknown) => Result<unknown>) {
  const calls: Call[] = []
  const api: RequestPort = {
    get: async <T,>(path: string) => { calls.push({ method: 'GET', path }); return answer('GET', path) as Result<T> },
    post: async <T,>(path: string, body: unknown, o?: { idempotencyKey?: string }) => { calls.push({ method: 'POST', path, body, key: o?.idempotencyKey }); return answer('POST', path, body) as Result<T> },
    patch: async <T,>(path: string, body: unknown, o?: { idempotencyKey?: string }) => { calls.push({ method: 'PATCH', path, body, key: o?.idempotencyKey }); return answer('PATCH', path, body) as Result<T> },
  }
  return { api, calls }
}

const student = (extra: Partial<ExamStudent> = {}): ExamStudent => ({
  annual_student_record_id: 'r1', full_name: 'Amal Hassan', archived: false, group_name: 'Nine A', student_code: '0042', eligible: true, version: 2,
  attempt: null, physical_draft: null, submission: null, result: null, feedback: '', publication: null, publication_state: 'unpublished', ...extra,
})
const accepted = { id: 's1', source: 'physical' as const, reason: 'physical', submitted_at: '2026-12-15T10:00:00Z', scoring_revision: 1 }
const exam = (extra: Partial<Exam> = {}): Exam => ({
  id: 'e1', academic_year_id: 'y1', title: 'Unit test', instructions: '', solution_notes: '', audience: 'level', level_id: 'g9', track_id: null, group_ids: [],
  time_limit_minutes: 30, work_started_at: null, structure_locked_at: null, issues: [], phase: 'closed', version: 3, scoring_revision: 1, year_open: true, ready: true, archived_at: null,
  opens_at: null, closes_at: null, actual_closes_at: null, max_score: '12.00', effective_max_score: '12.00', question_count: 3, fully_automatic: false,
  counts: { eligible: 2, started: 1, in_progress: 0, submitted: 1, announced: 0 },
  parts: [
    { id: 'p1', position: 1, title: 'Choices', instructions: '', kind: 'question_sheet', questions: [
      { id: 'q1', position: 1, number: 1, prompt: 'A?', model_answer: '', max_score: '1.00', excluded: false, choices: [{ id: 'c1', position: 1, label: 'x', is_correct: true }, { id: 'c2', position: 2, label: 'y', is_correct: false }] },
      { id: 'q2', position: 2, number: 2, prompt: 'B?', model_answer: '', max_score: '1.00', excluded: true, choices: [{ id: 'c3', position: 1, label: 'x', is_correct: true }] },
    ] },
    { id: 'p2', position: 2, title: 'Written', instructions: '', kind: 'written_work', questions: [
      { id: 'q3', position: 1, number: 3, prompt: 'Explain', model_answer: '', max_score: '10.00', excluded: false, choices: [] },
    ] },
  ],
  ...extra,
})
const detail = (s: ExamStudent): StudentDetail => ({
  student: s,
  detail: { departures: [], publications: [], questions: [
    { question_id: 'q1', number: 1, kind: 'question_sheet', max_score: '1.00', excluded: false, online_answer: null, physical_answer: s.physical_draft ? { choice_id: 'c1' } : null, submitted_answer: null, mark: null, score: null },
    { question_id: 'q3', number: 3, kind: 'written_work', max_score: '10.00', excluded: false, online_answer: null, physical_answer: null, submitted_answer: null, mark: s.submission ? '4' : null, score: null },
  ] },
})

test('work states, filters and announceability follow the staff list rules', () => {
  assert.equal(workState(student()), 'not_received')
  assert.equal(workState(student({ physical_draft: { version: 1, updated_at: '', answered: 1 } })), 'physical_draft')
  assert.equal(workState(student({ attempt: { started_at: '', deadline_at: '', departure_count: 0, finalized_at: null, superseded: false } })), 'in_progress')
  const incomplete = student({ submission: accepted, result: { complete: false, total: '1', max_score: '11', marked: 0, required: 1 } })
  const ready = student({ annual_student_record_id: 'r2', full_name: 'Omar', student_code: '0099', submission: accepted, result: { complete: true, total: '5', max_score: '11', marked: 1, required: 1 } })
  const correction = student({ annual_student_record_id: 'r3', submission: accepted, result: ready.result, publication_state: 'pending_correction' })
  const announced = student({ annual_student_record_id: 'r4', submission: accepted, result: ready.result, publication_state: 'published' })
  assert.deepEqual([incomplete, ready, correction, announced].map(workState), ['needs_marking', 'ready', 'correction', 'announced'])
  assert.deepEqual([incomplete, ready, correction, announced].map(announceable), [false, true, true, false])
  const all = [student(), incomplete, ready, correction, announced]
  assert.deepEqual(filterStudents(all, 'unannounced', '').map((s) => s.annual_student_record_id), ['r2', 'r3'])
  assert.deepEqual(filterStudents(all, 'marked', '').length, 3)
  assert.deepEqual(filterStudents(all, 'all', 'omar').map((s) => s.full_name), ['Omar'])
  assert.deepEqual(filterStudents(all, 'all', '0099').map((s) => s.full_name), ['Omar'])
})

test('marks are exact decimals within the maximum; bodies send entered answers and only changed marks', () => {
  assert.equal(markProblem('', '10'), null)
  assert.equal(markProblem('9.75', '10.00'), null)
  assert.equal(markProblem('10.5', '10.00'), 'At most 10.')
  assert.equal(markProblem('1.234', '10'), 'Use a number with at most two decimals.')
  const e = exam()
  // Excluded questions are never sent; null is an explicit blank; unentered questions are left out.
  assert.deepEqual(physicalBody(e, new Map([['q1', null], ['q2', 'c3']])), [{ question_id: 'q1', choice_id: null }])
  assert.deepEqual(marksBody(e, new Map([['q3', '7.5']]), new Map([['q3', '4']])), [{ question_id: 'q3', score: '7.5' }])
  assert.deepEqual(marksBody(e, new Map([['q3', '']]), new Map([['q3', '4']])), [{ question_id: 'q3', score: null }])
  assert.deepEqual(marksBody(e, new Map([['q3', '4']]), new Map([['q3', '4']])), [])
})

test('the exam list pages by offset with phase and search, and ignores answers for another selection', async () => {
  let current = true
  const { api, calls } = port((_m, path) => ({ ok: true, value: { total: 3, server_now: '', exams: path.includes('offset=0') ? [{ id: 'x' }, { id: 'y' }] : [{ id: 'y' }, { id: 'z' }] } }))
  const list = new ExamListModel(context, { api, isCurrent: () => current, owner })
  await list.load({ filter: 'closed', search: 'unit 1' })
  assert.equal(calls[0]!.path, 'api/v1/academies/a/exams?limit=25&offset=0&phase=closed&search=unit%201')
  await list.loadMore()
  assert.deepEqual(list.exams.map((e) => e.id), ['x', 'y', 'z'])
  assert.equal(list.done, true)
  current = false
  await list.load({ filter: 'all' })
  assert.deepEqual(list.exams.map((e) => e.id), ['x', 'y', 'z'])
})

test('announcing keeps the key for an unanswered retry, sends versions and the scoring revision, and reports rejected selections', async () => {
  const s1 = student({ submission: accepted, result: { complete: true, total: '5', max_score: '11', marked: 1, required: 1 }, version: 4 })
  let answer: Result<unknown> = { ok: false, error: { kind: 'network' } }
  const { api, calls } = port((method, path) => {
    if (method === 'GET' && path.endsWith('/students')) return { ok: true, value: { total: 1, students: [s1] } }
    if (method === 'GET') return { ok: true, value: exam({ scoring_revision: 2 }) }
    return answer
  })
  const workspace = new ExamWorkspace(context, 'e1', { api, isCurrent: () => true, owner })
  await workspace.load()
  const first = await workspace.announce(['r1'])
  assert.deepEqual(first, { ok: false, message: "Couldn't confirm the change. Retry sends the same request.", uncertain: true, conflict: false })
  answer = { ok: true, value: { outcome: 'published', replayed: true, results: [] } }
  assert.deepEqual(await workspace.announce(['r1']), { ok: true })
  const posts = calls.filter((c) => c.method === 'POST')
  assert.equal(posts[0]!.path, 'api/v1/exams/e1/results/publications')
  assert.deepEqual(posts[0]!.body, { expected_scoring_revision: 2, items: [{ annual_student_record_id: 'r1', expected_version: 4 }] })
  assert.equal(posts[0]!.key, posts[1]!.key)
  await tick()
  answer = { ok: false, error: { kind: 'rejected', failure: { status: 409, code: 'PUBLICATION_REJECTED', message: 'x', details: { failures: [{ annual_student_record_id: 'r1', reason: 'stale' }] } } } }
  const rejected = await workspace.announce(['r1'])
  assert.equal(rejected?.ok, false)
  assert.deepEqual(rejected && !rejected.ok ? rejected.failures : null, [{ annual_student_record_id: 'r1', reason: 'stale' }])
  // A definitive refusal starts a new request next time (new key).
  await workspace.announce(['r1'])
  const last = calls.filter((c) => c.method === 'POST').slice(-2)
  assert.notEqual(last[0]!.key, last[1]!.key)
  workspace.dispose()
})

test('the marking sheet saves physical answers against the draft version, confirms after saving, and keeps the key until answered', async () => {
  let s = student({ physical_draft: { version: 3, updated_at: '', answered: 1 } })
  let fail = true
  const { api, calls } = port((method, path) => {
    if (method === 'GET' && path === 'api/v1/exams/e1') return { ok: true, value: exam() }
    if (method === 'GET' && path.endsWith('/students')) return { ok: true, value: { total: 1, students: [s] } }
    if (method === 'GET') return { ok: true, value: detail(s) }
    if (path.endsWith('/physical-answers')) {
      if (fail) { fail = false; return { ok: false, error: { kind: 'network' } } }
      s = { ...s, physical_draft: { version: (s.physical_draft?.version ?? 0) + 1, updated_at: '', answered: 1 } }
      return { ok: true, value: { outcome: 'saved', student: s, replayed: false } }
    }
    s = { ...s, submission: accepted }
    return { ok: true, value: { outcome: 'confirmed', student: s, replayed: false } }
  })
  const deps = { api, isCurrent: () => true, owner }
  const workspace = new ExamWorkspace(context, 'e1', deps)
  await workspace.load()
  const sheet = new ExamSheetModel(workspace, 'r1', deps)
  await sheet.load()
  assert.equal(sheet.physical.get('q1'), 'c1')
  sheet.setChoice('q1', null)
  assert.equal(sheet.physicalDirty, true)
  assert.equal((await sheet.savePhysical())?.ok, false)
  assert.deepEqual(await sheet.savePhysical(), { ok: true })
  const saves = calls.filter((c) => c.path.endsWith('/physical-answers'))
  assert.deepEqual(saves[0]!.body, { expected_version: 3, answers: [{ question_id: 'q1', choice_id: null }] })
  assert.equal(saves[0]!.key, saves[1]!.key)
  await tick(); await tick()
  // Confirming with unsaved entry saves it first, then confirms against the newer draft version.
  sheet.setChoice('q1', 'c2')
  await sheet.confirm()
  assert.equal(calls.filter((c) => c.path.endsWith('/physical-answers')).length, 3)
  const confirm = calls.find((c) => c.path.endsWith('/confirmation'))!
  assert.deepEqual(confirm.body, { expected_version: 5 })
  await tick(); await tick()
  assert.equal(workspace.students[0]!.submission?.source, 'physical')
  sheet.dispose(); workspace.dispose()
})

test('marks save only changes with the work version; a conflict shows the current row and keeps local entry', async () => {
  const s = student({ submission: accepted, result: { complete: false, total: '1', max_score: '11', marked: 0, required: 1 }, version: 6 })
  let answer: Result<unknown> = { ok: false, error: { kind: 'rejected', failure: { status: 409, code: 'EXAM_CONFLICT', message: 'Changed.', details: { reason: 'conflict', current: { ...s, version: 7 } } } } }
  const { api, calls } = port((method, path) => {
    if (method === 'GET' && path === 'api/v1/exams/e1') return { ok: true, value: exam() }
    if (method === 'GET' && path.endsWith('/students')) return { ok: true, value: { total: 1, students: [s] } }
    if (method === 'GET') return { ok: true, value: detail(s) }
    return answer
  })
  const deps = { api, isCurrent: () => true, owner }
  const workspace = new ExamWorkspace(context, 'e1', deps)
  await workspace.load()
  const sheet = new ExamSheetModel(workspace, 'r1', deps)
  await sheet.load()
  sheet.setMark('q3', '8')
  sheet.setFeedback('Clear method')
  const conflict = await sheet.saveMarks()
  assert.deepEqual(conflict, { ok: false, message: 'Changed.', uncertain: false, conflict: true })
  assert.deepEqual(calls.find((c) => c.path.endsWith('/marks'))!.body, { expected_version: 6, marks: [{ question_id: 'q3', score: '8' }], feedback: 'Clear method' })
  assert.equal(workspace.students[0]!.version, 7)
  assert.equal(sheet.marks.get('q3'), '8')
  answer = { ok: false, error: { kind: 'rejected', failure: { status: 422, code: 'INVALID_SCORE', message: 'Enter a mark from 0 up to the maximum.' } } }
  assert.deepEqual(await sheet.saveMarks(), { ok: false, message: 'Enter a mark from 0 up to the maximum.', uncertain: false, conflict: false })
  sheet.dispose(); workspace.dispose()
})

test('a sheet for another academy selection never commits its read', async () => {
  let current = true
  const s = student()
  const { api } = port((method, path) => (path === 'api/v1/exams/e1' ? { ok: true, value: exam() } : path.endsWith('/students') ? { ok: true, value: { total: 1, students: [s] } } : { ok: true, value: detail(s) }))
  const deps = { api, isCurrent: () => current, owner }
  const workspace = new ExamWorkspace(context, 'e1', deps)
  await workspace.load()
  const sheet = new ExamSheetModel(workspace, 'r1', deps)
  current = false
  await sheet.load()
  assert.equal(sheet.student, null)
})

test('exam workspaces are shared by routes and disposed a tick after the last route leaves', async () => {
  let made = 0
  const models = new ExamModels((id) => { made++; return new ExamWorkspace(context, id, { api: port(() => ({ ok: true, value: {} })).api, isCurrent: () => true, owner }) })
  const a = models.acquire('e1')
  const b = models.acquire('e1')
  assert.equal(a.model, b.model)
  a.release(); a.release()
  b.release()
  // Re-acquired before the tick: the same workspace survives.
  const c = models.acquire('e1')
  assert.equal(c.model, a.model)
  c.release()
  await tick()
  assert.equal(models.peek('e1'), null)
  assert.equal(made, 1)
})

test('confirming received work reads the draft version fresh and confirms nothing when that read fails', async () => {
  let s = student({ physical_draft: { version: 3, updated_at: '', answered: 1 } })
  let reads = 0
  let failRead = false
  const { api, calls } = port((method, path) => {
    if (method === 'GET' && path === 'api/v1/exams/e1') return { ok: true, value: exam() }
    if (method === 'GET' && path.endsWith('/students')) return { ok: true, value: { total: 1, students: [s] } }
    if (method === 'GET') { reads++; return failRead ? { ok: false, error: { kind: 'network' } } : { ok: true, value: detail(s) } }
    return { ok: true, value: { outcome: 'confirmed', student: { ...s, submission: accepted }, replayed: false } }
  })
  const deps = { api, isCurrent: () => true, owner }
  const workspace = new ExamWorkspace(context, 'e1', deps)
  await workspace.load()
  const sheet = new ExamSheetModel(workspace, 'r1', deps)
  await sheet.load()
  // Someone else saved the draft meanwhile: the fresh read carries version 4.
  s = { ...s, physical_draft: { version: 4, updated_at: '', answered: 1 } }
  failRead = true
  const refused = await sheet.confirm()
  assert.equal(refused?.ok, false)
  assert.equal(calls.some((c) => c.path.endsWith('/confirmation')), false)
  failRead = false
  assert.deepEqual(await sheet.confirm(), { ok: true })
  assert.deepEqual(calls.find((c) => c.path.endsWith('/confirmation'))!.body, { expected_version: 4 })
  assert.ok(reads >= 3)
  sheet.dispose(); workspace.dispose()
})

test('an action-level 403 on marking is reported without revalidating the academy', async () => {
  let forbidden = 0
  const s = student({ submission: accepted, result: { complete: false, total: '1', max_score: '11', marked: 0, required: 1 } })
  const { api } = port((method, path) => (method === 'GET' ? (path === 'api/v1/exams/e1' ? { ok: true, value: exam() } : path.endsWith('/students') ? { ok: true, value: { total: 1, students: [s] } } : { ok: true, value: detail(s) }) : { ok: false, error: { kind: 'forbidden' } }))
  const deps = { api, isCurrent: () => true, owner: { ...owner, onForbidden: () => { forbidden++ } } }
  const workspace = new ExamWorkspace(context, 'e1', deps)
  await workspace.load()
  const sheet = new ExamSheetModel(workspace, 'r1', deps)
  await sheet.load()
  sheet.setMark('q3', '5')
  assert.deepEqual(await sheet.saveMarks(), { ok: false, message: "You can't do this for this exam.", uncertain: false, conflict: false })
  assert.equal(forbidden, 0)
})


test('the answer key is offered only when the server grants corrections, and lists original numbers and exclusions', async () => {
  let granted = false
  const { api } = port((method, path) => {
    if (path.endsWith('/students')) return { ok: true, value: { total: 0, students: [] } }
    return { ok: true, value: exam({ structure_locked_at: '2026-12-15T10:00:00Z', ...(granted ? { actions: { correct: true } } : {}) }) }
  })
  const workspace = new ExamWorkspace(context, 'e1', { api, isCurrent: () => true, owner })
  await workspace.load()
  assert.equal(workspace.corrections, null) // instructors, older servers: no entry point
  granted = true
  await workspace.load()
  const c = workspace.corrections!
  assert.deepEqual(c.basis.questions.map((q) => [q.number, q.choice, q.excluded]), [[1, true, false], [2, true, true], [3, false, false]])
  granted = false
  await workspace.load()
  assert.equal(workspace.corrections, null) // permission gone (archived, role changed)
  workspace.dispose()
})

test('exam corrections send the reviewed revision with a key, retry unanswered ones as is, and need review after a changed basis', async () => {
  let answer: Result<unknown> = { ok: false, error: { kind: 'network' } }
  let revision = 2
  const { api, calls } = port((method, path) => {
    if (method === 'GET' && path.endsWith('/students')) return { ok: true, value: { total: 0, students: [] } }
    if (method === 'GET') return { ok: true, value: exam({ scoring_revision: revision, effective_max_score: '11.00', actions: { correct: true } }) }
    return answer
  })
  let emitted = 0
  const off = examEvents.subscribe(() => emitted++)
  const workspace = new ExamWorkspace(context, 'e1', { api, isCurrent: () => true, owner })
  await workspace.load()
  const c = workspace.corrections!
  c.select('q1')
  c.choose('c2')
  assert.equal(await c.correctKey(), false)
  assert.equal(c.status.kind, 'uncertain')
  answer = { ok: true, value: exam({ scoring_revision: 3 }) }
  assert.equal(await c.retry(), true)
  const posts = calls.filter((x) => x.method === 'POST')
  assert.equal(posts[0]!.path, 'api/v1/exams/e1/corrections')
  assert.deepEqual(posts[0]!.body, { kind: 'key', question_id: 'q1', choice_id: 'c2', expected_scoring_revision: 2 })
  assert.equal(posts[0]!.key, posts[1]!.key)
  assert.equal(workspace.exam?.actions?.correct, true) // kept until the reload
  await tick()
  assert.equal(emitted, 1)

  // Excluding the last scored question is refused before sending; the impact names the new maximum.
  revision = 3
  await workspace.load()
  c.select('q3')
  assert.equal(c.excludeBlocker(), null)
  assert.match(c.impact('exclusion'), /from 11 to 1\./)
  answer = { ok: false, error: { kind: 'rejected', failure: { status: 409, code: 'EXAM_CONFLICT', message: 'The answer key or exclusions changed.' } } }
  revision = 4
  assert.equal(await c.exclude(), false)
  assert.equal(c.selected, 'q3')
  assert.equal(c.stale, true)
  assert.equal(await c.exclude(), false) // not sent until reviewed
  assert.equal(calls.filter((x) => x.method === 'POST').length, 3)
  c.review()
  answer = { ok: false, error: { kind: 'forbidden' } }
  assert.equal(await c.exclude(), false)
  assert.deepEqual(c.status, { kind: 'failed', message: "You can't correct this exam's scoring." })
  const sent = calls.filter((x) => x.method === 'POST')
  assert.deepEqual(sent[3]!.body, { kind: 'exclusion', question_id: 'q3', expected_scoring_revision: 4 })
  assert.notEqual(sent[3]!.key, sent[2]!.key)
  off()
  workspace.dispose()
})

test('the last scored exam question cannot be excluded', async () => {
  const { api } = port((method, path) => path.endsWith('/students')
    ? { ok: true, value: { total: 0, students: [] } }
    : { ok: true, value: exam({ actions: { correct: true }, parts: [exam().parts[0]!] }) })
  const workspace = new ExamWorkspace(context, 'e1', { api, isCurrent: () => true, owner })
  await workspace.load()
  const c = workspace.corrections!
  c.select('q1') // q2 is already excluded
  assert.equal(c.excludeBlocker(), 'At least one question must keep counting.')
  assert.equal(await c.exclude(), false)
  workspace.dispose()
})

test('an exam correction 401 drops the command and signs out like assignments; a stale answer neither signs out nor drops it', async () => {
  let current = true
  const signOuts: number[] = []
  const { api, calls } = port((method, path) => {
    if (method === 'GET' && path.endsWith('/students')) return { ok: true, value: { total: 0, students: [] } }
    if (method === 'GET') return { ok: true, value: exam({ scoring_revision: 2, actions: { correct: true } }) }
    return { ok: false, error: { kind: 'unauthenticated' } }
  })
  const workspace = new ExamWorkspace(context, 'e1', { api, isCurrent: () => current, owner: { ...owner, onUnauthenticated: () => void signOuts.push(1) } })
  await workspace.load()
  const c = workspace.corrections!
  c.select('q1')
  c.choose('c2')
  assert.equal(await c.correctKey(), false)
  assert.deepEqual(c.status, { kind: 'failed', message: 'Your session ended. Sign in again.' })
  assert.equal(c.locked, false, 'nothing is owed to a later account')
  assert.equal(await c.retry(), false)
  assert.deepEqual(signOuts, [1])

  // Another selection now: nothing commits or signs out; the unconfirmed command keeps the sheet locked.
  current = false
  assert.equal(await c.correctKey(), false)
  assert.equal(c.status.kind, 'uncertain')
  assert.equal(c.locked, true)
  c.select(null)
  assert.equal(c.selected, 'q1')
  assert.deepEqual(signOuts, [1])
  assert.equal(calls.filter((x) => x.method === 'POST').length, 2)
  workspace.dispose()
})

test('offline exam correction: Retry repeats it; Close without confirming clears it at once, rereads, and a failed reread can be retried', async () => {
  let post: Result<unknown> = { ok: false, error: { kind: 'network' } }
  let read: Result<unknown> = { ok: true, value: exam({ scoring_revision: 2, actions: { correct: true } }) }
  let roster: ExamStudent[] = []
  const { api, calls } = port((method, path) => {
    if (method === 'POST') return post
    if (path.endsWith('/students')) return { ok: true, value: { total: roster.length, students: roster } }
    return read
  })
  let emitted = 0
  const off = examEvents.subscribe(() => emitted++)
  const workspace = new ExamWorkspace(context, 'e1', { api, isCurrent: () => true, owner })
  await workspace.load()
  const c = workspace.corrections!
  c.select('q3')
  assert.equal(await c.exclude(), false)
  assert.equal(await c.retry(), false)
  const posts = calls.filter((x) => x.method === 'POST')
  assert.equal(posts.length, 2)
  assert.equal(posts[0]!.key, posts[1]!.key)
  assert.deepEqual(posts[0]!.body, posts[1]!.body)
  assert.equal(c.locked, true)

  read = { ok: false, error: { kind: 'network' } }
  assert.equal(c.abandon(), true)
  assert.equal(c.locked, false, 'the sheet may close at once, even offline')
  assert.deepEqual([c.selected, c.status.kind], [null, 'idle'])
  assert.equal(emitted, 1, 'exam lists refresh: the change may have applied')
  await tick()
  assert.equal(c.recheck, 'failed')
  assert.equal(await c.retry(), false, 'no retry is owed afterwards')
  c.select('q3')
  post = { ok: true, value: exam({ scoring_revision: 9 }) }
  assert.equal(await c.exclude(), false, 'a new correction waits for the latest basis')
  assert.equal(calls.filter((x) => x.method === 'POST').length, 2)

  read = { ok: true, value: exam({ scoring_revision: 3, effective_max_score: '2.00', actions: { correct: true } }) }
  roster = [student({ publication_state: 'pending_correction' })]
  await c.refresh()
  assert.equal(c.recheck, null)
  assert.equal(c.basis.revision, 3)
  assert.equal(c.stale, true, 'the kept selection reviews the latest basis first')
  assert.equal(workspace.students[0]!.publication_state, 'pending_correction')
  off()
  workspace.dispose()
})

test('an exam read started before leaving never settles the recheck; nothing leaves a correction while it sends', async () => {
  const gets: Array<(value: Result<unknown>) => void> = []
  let post: (value: Result<unknown>) => void = () => {}
  const api: RequestPort = {
    get: <T,>() => new Promise<Result<T>>((resolve) => gets.push(resolve as (value: Result<unknown>) => void)),
    post: <T,>() => new Promise<Result<T>>((resolve) => (post = resolve as (value: Result<unknown>) => void)),
    patch: async () => ({ ok: false, error: { kind: 'network' } }),
  }
  const answerLoad = async (index: number, revision: number) => {
    gets[index]!({ ok: true, value: exam({ scoring_revision: revision, actions: { correct: true } }) })
    await tick()
    gets[index + 1]!({ ok: true, value: { total: 0, students: [] } })
    await tick()
  }
  const workspace = new ExamWorkspace(context, 'e1', { api, isCurrent: () => true, owner })
  const first = workspace.load()
  await answerLoad(0, 2)
  await first
  const c = workspace.corrections!
  c.select('q1')
  c.choose('c2')
  const send = c.correctKey()
  assert.equal(c.abandon(), false)
  assert.equal(c.busy, true)
  post({ ok: false, error: { kind: 'network' } })
  assert.equal(await send, false)

  const earlier = workspace.load() // still unanswered when the manager leaves
  assert.equal(c.abandon(), true)
  await tick()
  assert.equal(gets.length, 4)
  // The earlier read answers late with the pre-correction basis (and its students): it can't commit.
  gets[2]!({ ok: true, value: exam({ scoring_revision: 2, actions: { correct: true } }) })
  await tick()
  gets[4]!({ ok: true, value: { total: 0, students: [] } })
  assert.equal(await earlier, false)
  assert.equal(c.recheck, 'loading')
  gets[3]!({ ok: true, value: exam({ scoring_revision: 3, actions: { correct: true } }) })
  await tick()
  gets[5]!({ ok: true, value: { total: 0, students: [] } })
  await tick()
  assert.equal(c.recheck, null)
  assert.equal(c.basis.revision, 3)
  assert.equal(c.reviewed, 3)
  workspace.dispose()
})

test('a prefetched marking sheet is read once, handed over once, and its workspace hold ends with it', async () => {
  const s = student({ submission: accepted })
  const { api, calls } = port((_method, path) => {
    if (path === 'api/v1/exams/e1') return { ok: true, value: exam() }
    if (path.endsWith('/students')) return { ok: true, value: { total: 1, students: [s] } }
    return { ok: true, value: detail(s) }
  })
  const deps = { api, isCurrent: () => true, owner }
  const exams = new ExamModels((id) => new ExamWorkspace(context, id, deps))
  const prefetch = new ExamSheetPrefetch(exams, deps)
  prefetch.warm(['e1'], 'r1')
  prefetch.warm(['e1'], 'r1')
  await tick(); await tick(); await tick()
  assert.equal(calls.filter((c) => c.path === 'api/v1/exams/e1/students/r1').length, 1)
  const taken = prefetch.take('e1', 'r1')!
  assert.equal(taken.sheet.state.kind, 'loaded')
  assert.equal(taken.sheet.workspace.exam?.id, 'e1')
  assert.equal(prefetch.take('e1', 'r1'), null)
  taken.sheet.dispose(); taken.release()
  await tick()
  assert.equal(exams.peek('e1'), null)
  // Untaken entries are dropped with their holds.
  prefetch.warm(['e1'], 'r2')
  prefetch.dispose()
  await tick()
  assert.equal(exams.peek('e1'), null)
  assert.equal(prefetch.take('e1', 'r2'), null)
})
