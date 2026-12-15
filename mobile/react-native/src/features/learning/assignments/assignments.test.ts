// Run: node --test src/features/learning/assignments/assignments.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { RequestPort, Result } from '../../sessions/port.ts'
import { AssignmentEditorModel, draftBody, draftFromDoc, draftProblems, newPart, type AssignmentDoc } from './editor.ts'

const context = { academyId: 'a', epoch: 1 }
const owner = { onUnauthenticated: () => {}, onForbidden: () => {} }
type Call = { method: string; path: string; body?: unknown; key?: string }
function port(answer: (method: string, path: string) => Result<unknown>) {
  const calls: Call[] = []
  const api: RequestPort = {
    get: async <T,>(path: string) => { calls.push({ method: 'GET', path }); return answer('GET', path) as Result<T> },
    post: async <T,>(path: string, body: unknown, o?: { idempotencyKey?: string }) => { calls.push({ method: 'POST', path, body, key: o?.idempotencyKey }); return answer('POST', path) as Result<T> },
    patch: async <T,>(path: string, body: unknown, o?: { idempotencyKey?: string }) => { calls.push({ method: 'PATCH', path, body, key: o?.idempotencyKey }); return answer('PATCH', path) as Result<T> },
  }
  return { api, calls }
}
const doc = (extra: Partial<AssignmentDoc> = {}): AssignmentDoc => ({
  id: 'as1', academic_year_id: 'y1', title: 'Fractions', instructions: '', audience: 'level', level_id: 'g9', track_id: null, group_ids: [], due_at: null,
  state: 'active', version: 1, year_open: true, has_activity: false, ready: true, archived_at: null,
  parts: [
    { id: 'p1', title: 'Answers', instructions: '', max_score: '1', kind: 'answer_sheet', issues: [], questions: [{ id: 'q1', prompt: '', max_score: '1', choices: [{ id: 'c1', label: 'A', is_correct: true }, { id: 'c2', label: 'B', is_correct: false }] }] },
    { id: 'p2', title: 'Old', instructions: '', max_score: '5', kind: null, issues: [], questions: [] },
    { id: 'p3', title: 'Essay', instructions: '', max_score: '10', kind: 'file_upload', response_mode: 'upload', issues: [], questions: [{ id: 'q3', prompt: 'Write', model_answer: 'Model', max_score: '10', choices: [] }] },
  ],
  ...extra,
})

test('assignment drafts keep ids, send legacy parts as maxima and essays with model answers', () => {
  const body = draftBody(draftFromDoc(doc()))
  assert.deepEqual(body.parts[0]!.questions[0]!.choices, [{ id: 'c1', label: 'A', is_correct: true }, { id: 'c2', label: 'B', is_correct: false }])
  assert.deepEqual(body.parts[1], { id: 'p2', title: 'Old', instructions: '', kind: null, max_score: '5', questions: [] })
  assert.deepEqual(body.parts[2]!.questions[0], { id: 'q3', prompt: 'Write', max_score: '10', model_answer: 'Model', choices: [] })
  assert.equal(body.parts[2]!.response_mode, 'upload')
  const essay = newPart('file_upload')
  assert.equal(essay.response_mode, 'upload')
  assert.equal(essay.questions[0]!.choices.length, 0)
  const groups = draftBody({ ...draftFromDoc(doc()), audience: 'groups', group_ids: ['g1'] })
  assert.equal(groups.level_id, null)
})

test('assignment drafts refuse what the web refuses before saving', () => {
  const draft = draftFromDoc(doc())
  assert.deepEqual(draftProblems(draft), [])
  assert.deepEqual(draftProblems({ ...draft, title: '' }), ['Enter a title.'])
  assert.deepEqual(draftProblems({ ...draft, parts: [] }), ['Add at least one part.'])
  assert.deepEqual(draftProblems({ ...draft, audience: 'groups', level_id: null }), ['Choose at least one group.'])
  const bad = { ...draft, parts: [{ ...draft.parts[0]!, questions: [{ ...draft.parts[0]!.questions[0]!, max_score: '1001' }] }] }
  assert.deepEqual(draftProblems(bad), ['Enter a maximum above 0 and up to 1000, with at most two decimals.'])
})

test('a new assignment keeps its client id across an unanswered create, then saves against its version and reports changes', async () => {
  let create: Result<unknown> = { ok: false, error: { kind: 'network' } }
  let patch: Result<unknown> = { ok: true, value: doc({ version: 2, title: 'Fractions 2' }) }
  const { api, calls } = port((method) => (method === 'POST' ? create : patch))
  let changed = 0
  const editor = new AssignmentEditorModel(context, { api, isCurrent: () => true, owner }, { yearId: 'y1' }, () => changed++)
  editor.edit((d) => ({ ...d, title: 'Fractions', level_id: 'g9' }))
  assert.equal((await editor.save())?.ok, false)
  create = { ok: true, value: doc() }
  assert.deepEqual(await editor.save(), { ok: true })
  const posts = calls.filter((c) => c.method === 'POST')
  assert.equal((posts[0]!.body as { assignment_id: string }).assignment_id, (posts[1]!.body as { assignment_id: string }).assignment_id)
  assert.equal(posts[0]!.path, 'api/v1/academies/a/assignments')
  editor.edit((d) => ({ ...d, title: 'Fractions 2' }))
  assert.deepEqual(await editor.save(), { ok: true })
  const saved = calls.find((c) => c.method === 'PATCH')!
  assert.equal(saved.path, 'api/v1/assignments/as1')
  assert.equal((saved.body as { expected_version: number }).expected_version, 1)
  patch = { ok: false, error: { kind: 'rejected', failure: { status: 409, code: 'ASSIGNMENT_CONFLICT', message: 'Someone changed it.' } } }
  editor.edit((d) => ({ ...d, title: 'Fractions 3' }))
  assert.deepEqual(await editor.save(), { ok: false, message: 'Someone changed it.', uncertain: false, conflict: true })
  assert.equal(editor.draft.title, 'Fractions 3')
  assert.equal(changed, 2)
})

test('lifecycle retries the exact command and key, refuses dirty drafts visibly, and locks structure once work exists', async () => {
  let answer: Result<unknown> = { ok: false, error: { kind: 'network' } }
  const { api, calls } = port((method) => (method === 'GET' ? { ok: true, value: doc({ has_activity: true }) } : answer))
  const editor = new AssignmentEditorModel(context, { api, isCurrent: () => true, owner }, { assignmentId: 'as1' })
  await editor.load()
  assert.equal(editor.structureLocked, true)
  await editor.lifecycle('close')
  answer = { ok: true, value: doc({ state: 'closed', version: 2 }) }
  assert.deepEqual(await editor.retry(), { ok: true })
  const posts = calls.filter((c) => c.path.endsWith('/state'))
  assert.deepEqual(posts[0]!.body, { expected_version: 1, action: 'close' })
  assert.deepEqual(posts[1]!.body, posts[0]!.body)
  assert.equal(posts[0]!.key, posts[1]!.key)
  assert.equal(calls.some((c) => c.method === 'PATCH'), false)
  editor.edit((d) => ({ ...d, title: 'x' }))
  assert.deepEqual(await editor.lifecycle('archive'), { ok: false, message: 'Save or discard your changes first.', uncertain: false, conflict: false })
  assert.equal(calls.filter((c) => c.path.endsWith('/state')).length, 2)
})

test('a replayed lifecycle command whose first attempt landed reconciles from the server copy', async () => {
  let stored = doc({ version: 1 })
  let answer: Result<unknown> = { ok: false, error: { kind: 'network' } }
  const { api } = port((method) => (method === 'GET' ? { ok: true, value: stored } : answer))
  const editor = new AssignmentEditorModel(context, { api, isCurrent: () => true, owner }, { assignmentId: 'as1' })
  await editor.load()
  await editor.lifecycle('archive')
  stored = doc({ version: 2, state: 'archived', archived_at: '2030-01-02T00:00:00Z' })
  answer = { ok: false, error: { kind: 'rejected', failure: { status: 409, code: 'ASSIGNMENT_CONFLICT', message: 'Someone changed it.' } } }
  assert.deepEqual(await editor.retry(), { ok: true })
  assert.equal(editor.doc!.state, 'archived')
  // Without the effect on the server, the conflict is reported honestly.
  stored = doc({ version: 3, state: 'archived' })
  answer = { ok: false, error: { kind: 'network' } }
  await editor.lifecycle('reopen')
  answer = { ok: false, error: { kind: 'rejected', failure: { status: 409, code: 'ASSIGNMENT_CONFLICT', message: 'Someone changed it.' } } }
  assert.deepEqual(await editor.retry(), { ok: false, message: 'Someone changed it.', uncertain: false, conflict: true })
})

test('a refused save (403) is reported for the action without revalidating the academy', async () => {
  let forbidden = 0
  const { api } = port((method) => (method === 'GET' ? { ok: true, value: doc() } : { ok: false, error: { kind: 'forbidden' } }))
  const editor = new AssignmentEditorModel(context, { api, isCurrent: () => true, owner: { ...owner, onForbidden: () => { forbidden++ } } }, { assignmentId: 'as1' })
  await editor.load()
  editor.edit((d) => ({ ...d, title: 'Changed' }))
  assert.deepEqual(await editor.save(), { ok: false, message: "You can't do this for this assignment.", uncertain: false, conflict: false })
  assert.equal(forbidden, 0)
  assert.equal(editor.draft.title, 'Changed')
})

test('an editor read for another academy selection never commits', async () => {
  let current = true
  const { api } = port(() => ({ ok: true, value: doc() }))
  const editor = new AssignmentEditorModel(context, { api, isCurrent: () => current, owner }, { assignmentId: 'as1' })
  current = false
  await editor.load()
  assert.equal(editor.doc, null)
})
