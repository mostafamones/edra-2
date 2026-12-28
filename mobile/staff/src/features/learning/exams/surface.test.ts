// Run: node --test src/features/learning/exams/surface.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { RequestPort, Result } from '../../sessions/port.ts'
import type { Exam, ExamStudent, StudentDetail } from './contract.ts'
import { ExamWorkspace } from './models.ts'
import { examAbilities, examParts, examRow, examStatus, ExamWorkspaceSurface } from './surface.ts'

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

const accepted = { id: 's1', source: 'physical' as const, reason: 'physical', submitted_at: '2026-12-15T10:00:00Z', scoring_revision: 1 }
const student = (extra: Partial<ExamStudent> = {}): ExamStudent => ({
  annual_student_record_id: 'r1', full_name: 'Amal Hassan', archived: false, group_name: 'Nine A', student_code: '0042', eligible: true, version: 2,
  attempt: null, physical_draft: null, submission: null, result: null, feedback: '', publication: null, publication_state: 'unpublished', ...extra,
})
const exam = (extra: Partial<Exam> = {}): Exam => ({
  id: 'e1', academic_year_id: 'y1', title: 'Unit test', instructions: '', solution_notes: '', audience: 'level', level_id: 'g9', track_id: null, group_ids: [],
  time_limit_minutes: 30, work_started_at: null, structure_locked_at: null, issues: [], phase: 'open', version: 3, scoring_revision: 1, year_open: true, ready: true, archived_at: null,
  opens_at: null, closes_at: null, actual_closes_at: null, max_score: '12.00', effective_max_score: '11.00', question_count: 3, fully_automatic: false,
  counts: { eligible: 2, started: 1, in_progress: 0, submitted: 1, announced: 0 },
  actions: { correct: false, mark: true, record_work: true, announce: true }, student_codes_enabled: true,
  parts: [
    { id: 'p1', position: 1, title: '', instructions: '', kind: 'question_sheet', questions: [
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
    { question_id: 'q1', number: 1, kind: 'question_sheet', max_score: '1.00', excluded: false, online_answer: null, physical_answer: null, submitted_answer: s.submission ? { choice_id: 'c1', text_answer: null } : null, mark: null, score: s.submission ? '1' : null },
    { question_id: 'q3', number: 3, kind: 'written_work', max_score: '10.00', excluded: false, online_answer: null, physical_answer: null, submitted_answer: null, mark: s.submission ? '4' : null, score: s.submission ? '4' : null },
  ] },
})

const ready = student({ annual_student_record_id: 'r2', full_name: 'Omar Said', group_name: 'Nine B', student_code: '0099', submission: accepted, result: { complete: true, total: '5', max_score: '11', marked: 1, required: 1 } })
const waiting = student({ annual_student_record_id: 'r3', full_name: 'Badr Ali', group_name: 'Nine A', submission: accepted, result: { complete: false, total: '1', max_score: '11', marked: 0, required: 1 } })

function setup(students: ExamStudent[] = [student(), ready, waiting], examValue: Exam = exam(), extra?: (method: string, path: string, body?: unknown) => Result<unknown> | null) {
  const { api, calls } = port((method, path, body) => {
    const custom = extra?.(method, path, body)
    if (custom) return custom
    if (path === 'api/v1/exams/e1') return { ok: true, value: examValue }
    if (path === 'api/v1/exams/e1/students') return { ok: true, value: { total: students.length, students } }
    const one = students.find((s) => path === `api/v1/exams/e1/students/${s.annual_student_record_id}`)
    if (one) return { ok: true, value: detail(one) }
    return { ok: false, error: { kind: 'network' } }
  })
  const deps = { api, isCurrent: () => true, owner }
  const workspace = new ExamWorkspace(context, 'e1', deps)
  return { workspace, deps, calls }
}

test('exam parts and rows map onto the assessment structure in the same words as assignments', () => {
  const parts = examParts(exam())
  assert.deepEqual(parts.map((p) => [p.title, p.kind, p.maxScore]), [['Question Sheet', 'answer_sheet', '1'], ['Written', 'file_upload', '10']])
  assert.deepEqual(parts[0]!.questions.map((q) => [q.position, q.excluded, q.choices.map((c) => c.position)]), [[1, false, [1, 2]], [2, true, [1]]])
  assert.equal(examRow(ready).marking, 'complete')
  assert.equal(examRow(waiting).marking, 'unmarked')
  assert.deepEqual([student(), waiting, ready, { ...ready, publication_state: 'published' as const }].map(examStatus), ['Not received', 'Needs marking', 'Marked', 'Announced'])
})

test('an older server without marking actions leaves marking to the server; codes need the flag', () => {
  const old = exam({ actions: { correct: false }, student_codes_enabled: undefined })
  assert.deepEqual(examAbilities(old), { readOnly: false, mark: true, recordWork: true, announce: true, codes: false })
  assert.equal(examAbilities(exam({ archived_at: '2026-12-01T00:00:00Z' })).mark, false)
  assert.equal(examAbilities(exam({ actions: { correct: false, mark: true, record_work: false, announce: true } })).recordWork, false)
})

test('the workspace filters, searches and orders the loaded roster like the assignment workspace', async () => {
  const { workspace, deps } = setup()
  const surface = new ExamWorkspaceSurface(workspace, deps, { title: 'Unit test' })
  await surface.load()
  assert.equal(surface.state.status, 'loaded')
  assert.equal(surface.scanAvailable, true)
  assert.deepEqual(surface.students.map((s) => s.fullName), ['Amal Hassan', 'Omar Said', 'Badr Ali'])
  await surface.setFilter('needs_marking')
  assert.deepEqual(surface.students.map((s) => s.id), ['r3'])
  await surface.setFilter('unpublished')
  assert.deepEqual(surface.students.map((s) => s.id), ['r2'])
  await surface.setFilter('all')
  await surface.setSort('group')
  assert.deepEqual(surface.students.map((s) => s.groupName), ['Nine A', 'Nine A', 'Nine B'])
  await surface.setSearch('0099')
  assert.deepEqual(surface.students.map((s) => s.id), ['r2'])
})

test('selection keeps only announceable rows and announcing sends the reviewed versions once', async () => {
  const { workspace, deps, calls } = setup(undefined, undefined, (method, path) =>
    method === 'POST' && path === 'api/v1/exams/e1/results/publications' ? { ok: true, value: { outcome: 'published', replayed: false, results: [] } } : null)
  const surface = new ExamWorkspaceSurface(workspace, deps, { title: 'Unit test' })
  await surface.load()
  const [amal, omar, badr] = surface.students
  assert.equal(surface.announceBlocker(amal!), 'Not received')
  assert.equal(surface.announceBlocker(badr!), 'Not fully marked')
  surface.startSelecting(amal!)
  assert.equal(surface.selection.size, 0)
  surface.toggleSelected(omar!)
  await surface.reviewSelection()
  assert.deepEqual(surface.announcement?.students.map((s) => s.id), ['r2'])
  await surface.announce()
  const post = calls.find((c) => c.method === 'POST')!
  assert.deepEqual(post.body, { expected_scoring_revision: 1, items: [{ annual_student_record_id: 'r2', expected_version: 2 }] })
  assert.equal(surface.announcement, null)
  assert.equal(surface.isSelecting, false)
  assert.equal(surface.notice, 'Result announced.')
})

test('a scanned code resolves on the server and opens that student on the shared marking sheet', async () => {
  const { workspace, deps, calls } = setup(undefined, undefined, (method, path, body) => {
    if (method !== 'POST' || path !== 'api/v1/exams/e1/student-resolution') return null
    return (body as { student_id: string }).student_id === '0099'
      ? { ok: true, value: detail(ready) }
      : { ok: false, error: { kind: 'rejected', failure: { status: 404, code: 'STUDENT_CODE_NOT_FOUND', message: 'nope' } } }
  })
  const feedback: string[] = []
  const surface = new ExamWorkspaceSurface(workspace, deps, { title: 'Unit test', feedback: (k) => feedback.push(k) })
  await surface.load()
  assert.equal(await surface.scanned(['1234']), false)
  assert.equal(surface.lookupError, 'No student has code 1234.')
  assert.deepEqual(feedback, ['recognized', 'failure'])
  surface.dismissLookupError()
  // The refused code stays suppressed while it is in view.
  assert.equal(surface.scanned(['1234']), null)
  assert.equal(await surface.scanned(['1234', '0099']), true)
  assert.equal(surface.marking?.student.id, 'r2')
  assert.equal(calls.filter((c) => c.path === 'api/v1/exams/e1/student-resolution').length, 2)
  // Recognition pauses while the sheet is open.
  assert.equal(surface.scanned(['5555']), null)
})

test('marking: paper answers before acceptance, marks after; Work confirms received paper work', async () => {
  const draft = student({ physical_draft: { version: 1, updated_at: '', answered: 1 } })
  const { workspace, deps, calls } = setup([draft, ready], undefined, (method, path) => {
    if (method === 'PATCH' && path === 'api/v1/exams/e1/students/r1/physical-answers') return { ok: true, value: { outcome: 'saved', student: draft, replayed: false } }
    if (method === 'PATCH' && path === 'api/v1/exams/e1/students/r2/marks') return { ok: false, error: { kind: 'network' } }
    return null
  })
  const surface = new ExamWorkspaceSurface(workspace, deps, { title: 'Unit test' })
  await surface.load()

  surface.open(surface.students[0]!, 'row')
  await tick()
  const paper = surface.marking!
  assert.equal(paper.part?.kind, 'answer_sheet')
  assert.equal(paper.canEdit, true)
  assert.equal(paper.canEditFeedback, false)
  assert.deepEqual(paper.workOptions.map((o) => [o.title, o.disabled]), [['Confirm received work', false]])
  paper.setEntry('q1', { kind: 'choice', choiceId: 'c2' })
  assert.equal(paper.hasChanges, true)
  assert.equal(paper.canRecordWork, false)
  assert.equal(await paper.save(), true)
  assert.deepEqual(calls.find((c) => c.method === 'PATCH')?.body, { expected_version: 1, answers: [{ question_id: 'q1', choice_id: 'c2' }] })
  surface.closeMarking()

  surface.open(surface.students[1]!, 'row')
  await tick()
  const marks = surface.marking!
  assert.equal(marks.canEdit, false) // accepted work: the Question Sheet shows the submitted answers read-only
  assert.deepEqual(marks.entry('q1'), { kind: 'choice', choiceId: 'c1' })
  marks.selectPart('p2')
  assert.equal(marks.canEdit, true)
  assert.equal(marks.partScore('p2'), '4')
  marks.applyQuick('full')
  assert.deepEqual(marks.entry('q3'), { kind: 'score', text: '10' })
  assert.equal(marks.draftWrittenTotal, '10')
  assert.equal(await marks.save(), false)
  assert.equal(marks.saveState.status, 'uncertain')
  assert.equal(marks.canEdit, false)
  const first = calls.filter((c) => c.method === 'PATCH' && c.path.endsWith('/r2/marks'))
  assert.equal(await marks.save(), false)
  const again = calls.filter((c) => c.method === 'PATCH' && c.path.endsWith('/r2/marks'))
  // Retry repeats the same request with the same key.
  assert.equal(again.length, first.length + 1)
  assert.equal(again.at(-1)!.key, first.at(-1)!.key)
  assert.equal(marks.canDismiss, false)
})

test('a focused student opens once the roster arrives', async () => {
  const { workspace, deps } = setup()
  const surface = new ExamWorkspaceSurface(workspace, deps, { title: 'Unit test', focus: { recordId: 'r3', sheet: null } })
  assert.equal(surface.marking === null, true)
  await surface.load()
  assert.equal(surface.marking?.student.id, 'r3')
})

test('exam workspace exposes small assessment details above the students', async () => {
  const { workspace, deps } = setup([student(), ready, waiting], exam({
    phase: 'open',
    closes_at: '2026-12-20T18:00:00Z',
    time_limit_minutes: 45,
    counts: { eligible: 3, started: 2, in_progress: 0, submitted: 2, announced: 0 },
  }))
  const surface = new ExamWorkspaceSurface(workspace, deps, { title: 'Unit test' })
  await surface.load()
  const details = surface.details
  assert.ok(details)
  assert.equal(details.kind, 'exam')
  assert.deepEqual(details.status, { label: 'Open', tone: 'good' })
  assert.equal(details.meta.length, 2)
  assert.match(details.meta[0]!.text, /^Closes /)
  assert.equal(details.meta[1]!.text, '45 min')
  assert.deepEqual(details.stats, [
    { label: 'Submitted', value: '2' },
    { label: 'Announced', value: '0' },
    { label: 'Marks', value: '11' },
  ])
  assert.equal(details.progress?.label, '1 of 3 marked')
  assert.deepEqual(details.progress?.segments.map((s) => s.key), ['marked', 'submitted'])
})
