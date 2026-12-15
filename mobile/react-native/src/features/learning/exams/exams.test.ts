// Run: node --test src/features/learning/exams/exams.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { RequestPort, Result } from '../../sessions/port.ts'
import type { Exam, ExamStudent, StudentDetail } from './contract.ts'
import { ExamListModel, ExamModels, ExamSheetModel, ExamWorkspace } from './models.ts'
import { announceable, filterStudents, markProblem, marksBody, physicalBody, workState } from './present.ts'
import { draftBody, draftFromExam, draftProblems, ExamEditorModel, newPart, zonedInstant, zonedParts } from './editor.ts'
import { adoptIds, withoutIds } from './authoring.ts'
import { examEvents } from './events.ts'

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

test('exam drafts keep stored ids, normalize the audience and refuse what the web refuses', () => {
  const draft = draftFromExam(exam())
  const body = draftBody({ ...draft, audience: 'groups', group_ids: ['g1'], level_id: 'g9', track_id: 't1' })
  assert.equal(body.level_id, null)
  assert.equal(body.track_id, null)
  assert.deepEqual(body.group_ids, ['g1'])
  assert.equal(body.parts[0]!.id, 'p1')
  assert.equal(body.parts[0]!.questions[0]!.id, 'q1')
  assert.deepEqual(body.parts[0]!.questions[0]!.choices[0], { id: 'c1', label: 'x', is_correct: true })
  assert.equal(body.parts[1]!.questions[0]!.choices.length, 0)
  const fresh = newPart('question_sheet')
  assert.equal('id' in draftBody({ ...draft, parts: [fresh] }).parts[0]!, false)
  assert.deepEqual(draftProblems({ ...draft, title: ' ' }), ['Enter a title.'])
  assert.deepEqual(draftProblems({ ...draft, audience: 'program', track_id: null }), ['Choose a track.'])
  assert.deepEqual(draftProblems({ ...draft, time_limit_minutes: 601 }), ['The timer is 1 to 600 minutes.'])
  const two = { ...fresh, questions: [{ ...fresh.questions[0]!, choices: [{ label: 'a', is_correct: true }, { label: 'b', is_correct: true }] }] }
  assert.deepEqual(draftProblems({ ...draft, parts: [two] }), ['Choose a single correct answer.'])
  assert.deepEqual(draftProblems({ ...draft, parts: [{ ...fresh, questions: [{ ...fresh.questions[0]!, max_score: '0' }] }] }), ['Enter marks above 0 and up to 1000, with at most two decimals.'])
})

test('academy-local window times become UTC instants across daylight saving', () => {
  assert.equal(zonedInstant('2026-12-20', '08:00', 'Africa/Cairo'), '2026-12-20T06:00:00Z')
  assert.equal(zonedInstant('2026-07-01', '08:00', 'Africa/Cairo'), '2026-07-01T05:00:00Z')
  assert.equal(zonedInstant('2026-02-30', '08:00', 'Africa/Cairo'), null)
  assert.equal(zonedInstant('2026-12-20', '24:00', 'Africa/Cairo'), null)
  assert.deepEqual(zonedParts('2026-12-20T06:00:00Z', 'Africa/Cairo'), { date: '2026-12-20', time: '08:00' })
})

test('a new exam is created with one client id across an unanswered retry, then saved against its version', async () => {
  let createAnswer: Result<unknown> = { ok: false, error: { kind: 'network' } }
  let patchAnswer: Result<unknown> = { ok: true, value: exam({ version: 2, title: 'Fractions 2' }) }
  const { api, calls } = port((method) => (method === 'POST' ? createAnswer : patchAnswer))
  let emitted = 0
  const off = examEvents.subscribe(() => emitted++)
  const editor = new ExamEditorModel(context, { api, isCurrent: () => true, owner }, { yearId: 'y1' })
  assert.equal(await editor.save(), null) // no title yet: nothing is sent
  editor.edit((d) => ({ ...d, title: 'Fractions', audience: 'level', level_id: 'g9', time_limit_minutes: 30 }))
  assert.deepEqual(await editor.save(), { ok: false, message: "Couldn't confirm the change. Retry sends the same request.", uncertain: true, conflict: false })
  createAnswer = { ok: true, value: exam({ version: 1, title: 'Fractions' }) }
  assert.deepEqual(await editor.save(), { ok: true })
  const creates = calls.filter((c) => c.method === 'POST')
  assert.equal(creates.length, 2)
  assert.equal((creates[0]!.body as { exam_id: string }).exam_id, (creates[1]!.body as { exam_id: string }).exam_id)
  assert.equal((creates[0]!.body as { academic_year_id: string }).academic_year_id, 'y1')
  assert.equal(editor.isNew, false)
  assert.equal(editor.dirty, false)
  editor.edit((d) => ({ ...d, title: 'Fractions 2' }))
  assert.deepEqual(await editor.save(), { ok: true })
  const patch = calls.find((c) => c.method === 'PATCH')!
  assert.equal(patch.path, 'api/v1/exams/e1')
  assert.equal((patch.body as { expected_version: number }).expected_version, 1)
  patchAnswer = { ok: false, error: { kind: 'rejected', failure: { status: 409, code: 'EXAM_CONFLICT', message: 'Someone else changed this exam first.' } } }
  editor.edit((d) => ({ ...d, title: 'Fractions 3' }))
  assert.deepEqual(await editor.save(), { ok: false, message: 'Someone else changed this exam first.', uncertain: false, conflict: true })
  assert.equal(editor.draft.title, 'Fractions 3')
  assert.equal(emitted, 2)
  off()
})

test('window and archive retry the exact command and key, refuse dirty drafts visibly, and keep edits', async () => {
  let answer: Result<unknown> = { ok: false, error: { kind: 'network' } }
  let forbidden = 0
  const { api, calls } = port((method) => (method === 'GET' ? { ok: true, value: exam({ version: 4 }) } : answer))
  const editor = new ExamEditorModel(context, { api, isCurrent: () => true, owner: { ...owner, onForbidden: () => { forbidden++ } } }, { examId: 'e1' })
  await editor.load()
  await editor.setWindow('2026-12-20T06:00:00Z', '2026-12-20T08:00:00Z')
  assert.equal(editor.pending?.kind, 'command')
  // Retry repeats the window command (not a save) with the same body and key.
  answer = { ok: true, value: exam({ version: 5, opens_at: '2026-12-20T06:00:00Z', closes_at: '2026-12-20T08:00:00Z' }) }
  assert.deepEqual(await editor.retry(), { ok: true })
  const posts = calls.filter((c) => c.path.endsWith('/availability'))
  assert.deepEqual(posts[0]!.body, { expected_version: 4, opens_at: '2026-12-20T06:00:00Z', closes_at: '2026-12-20T08:00:00Z' })
  assert.deepEqual(posts[1]!.body, posts[0]!.body)
  assert.equal(posts[0]!.key, posts[1]!.key)
  assert.equal(calls.some((c) => c.method === 'PATCH'), false)
  // A dirty draft: archive and window are refused with a message, nothing is sent, the edit stays.
  editor.edit((d) => ({ ...d, title: 'Changed' }))
  const before = calls.length
  assert.deepEqual(await editor.archive(), { ok: false, message: 'Save or discard your changes first.', uncertain: false, conflict: false })
  assert.equal((await editor.setWindow(null, null))?.ok, false)
  assert.equal(calls.length, before)
  assert.equal(editor.draft.title, 'Changed')
  // An action-level 403 is reported without revalidating the academy.
  editor.edit((d) => ({ ...d, title: 'Unit test' }))
  answer = { ok: false, error: { kind: 'forbidden' } }
  assert.deepEqual(await editor.archive(), { ok: false, message: "You can't do this for this exam.", uncertain: false, conflict: false })
  assert.equal(forbidden, 0)
  assert.equal(calls.at(-1)!.path, 'api/v1/exams/e1/archive')
})

test('a lost create followed by edits retries the frozen draft once, then keeps the newer edits with server ids', async () => {
  let create: Result<unknown> = { ok: false, error: { kind: 'network' } }
  const stored = exam({ version: 1, title: 'Fractions', parts: [{ ...exam().parts[0]!, questions: [exam().parts[0]!.questions[0]!] }] })
  const { api, calls } = port((method) => (method === 'POST' ? create : { ok: true, value: exam({ version: 2 }) }))
  const editor = new ExamEditorModel(context, { api, isCurrent: () => true, owner }, { yearId: 'y1' })
  editor.edit((d) => ({ ...d, title: 'Fractions', audience: 'level', level_id: 'g9', time_limit_minutes: 30, parts: [newPart('question_sheet')] }))
  editor.edit((d) => ({ ...d, parts: [{ ...d.parts[0]!, title: 'Choices', questions: [{ ...d.parts[0]!.questions[0]!, prompt: 'A?', choices: [{ label: 'x', is_correct: true }, { label: 'y', is_correct: false }] }] }] }))
  assert.equal((await editor.save())?.ok, false)
  const frozen = calls[0]!.body
  // Edited while unconfirmed: Save retries exactly what was sent, not the newer draft.
  editor.edit((d) => ({ ...d, title: 'Fractions (revised)' }))
  create = { ok: true, value: stored }
  assert.deepEqual(await editor.save(), { ok: true })
  const creates = calls.filter((c) => c.method === 'POST')
  assert.equal(creates.length, 2)
  assert.deepEqual(creates[1]!.body, frozen)
  // The newer edit survives, now on top of the created exam, with the server's part/question/choice ids adopted.
  assert.equal(editor.isNew, false)
  assert.equal(editor.draft.title, 'Fractions (revised)')
  assert.equal(editor.dirty, true)
  assert.equal(editor.draft.parts[0]!.id, 'p1')
  assert.equal(editor.draft.parts[0]!.questions[0]!.id, 'q1')
  assert.deepEqual(editor.draft.parts[0]!.questions[0]!.choices.map((c) => c.id), ['c1', 'c2'])
  assert.deepEqual(await editor.save(), { ok: true })
  const patch = calls.find((c) => c.method === 'PATCH')!
  assert.equal((patch.body as { draft: { title: string; parts: { id?: string }[] } }).draft.title, 'Fractions (revised)')
  assert.equal((patch.body as { draft: { parts: { id?: string }[] } }).draft.parts[0]!.id, 'p1')
  assert.equal(calls.filter((c) => c.method === 'POST').length, 2)
})

test('a replayed save that answers a conflict is reconciled from the server copy, or reported with edits kept', async () => {
  let saved = exam({ version: 3, title: 'Saved title' })
  let patch: Result<unknown> = { ok: false, error: { kind: 'network' } }
  const { api, calls } = port((method) => (method === 'GET' ? { ok: true, value: saved } : patch))
  const editor = new ExamEditorModel(context, { api, isCurrent: () => true, owner }, { examId: 'e1' })
  saved = exam({ version: 2 })
  await editor.load()
  editor.edit((d) => ({ ...d, title: 'Saved title' }))
  assert.equal((await editor.save())?.ok, false)
  editor.edit((d) => ({ ...d, instructions: 'Newer' }))
  // The first attempt landed (version 3 holds what was sent); the replay meets the version guard.
  saved = exam({ version: 3, title: 'Saved title' })
  patch = { ok: false, error: { kind: 'rejected', failure: { status: 409, code: 'EXAM_CONFLICT', message: 'Someone else changed this exam first.' } } }
  assert.deepEqual(await editor.retry(), { ok: true })
  assert.equal(editor.exam!.version, 3)
  assert.equal(editor.draft.instructions, 'Newer')
  assert.equal(editor.dirty, true)
  const keys = calls.filter((c) => c.method === 'PATCH').map((c) => c.key)
  assert.equal(keys[0], keys[1])
  // Someone else's change instead: an honest conflict, local edits kept; rebase takes the latest version under them.
  saved = exam({ version: 5, title: 'Their title' })
  assert.deepEqual(await editor.save(), { ok: false, message: 'Someone else changed this exam first.', uncertain: false, conflict: true })
  assert.equal(editor.draft.instructions, 'Newer')
  assert.equal(await editor.rebase(), true)
  assert.equal(editor.exam!.version, 5)
  assert.equal(editor.draft.instructions, 'Newer')
  assert.equal(editor.dirty, true)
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

test('server ids are adopted by position only for items without one; id-free comparison ignores ids and keys', () => {
  type P = { id?: string; key?: string; questions: { id?: string; key?: string; choices?: { id?: string; label?: string }[] }[] }
  const local: P[] = [{ key: 'k', questions: [{ key: 'q', choices: [{ label: 'a' }] }] }, { id: 'p9', questions: [] }]
  const server = [{ id: 'p1', questions: [{ id: 'q1', choices: [{ id: 'c1' }] }] }, { id: 'p2', questions: [] }]
  const adopted = adoptIds(local, server)
  assert.equal(adopted[0]!.id, 'p1')
  assert.equal(adopted[0]!.questions[0]!.id, 'q1')
  assert.equal(adopted[0]!.questions[0]!.choices![0]!.id, 'c1')
  assert.equal(adopted[1]!.id, 'p9')
  assert.deepEqual(withoutIds({ id: 'x', key: 'y', b: [{ id: 'z', a: 1 }] }), { b: [{ a: 1 }] })
})
