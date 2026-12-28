// Run: node --test src/features/assignments/assessmentList.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { audienceLine, markedShare, statusKeys, timing } from './assessmentList.ts'

const names = {
  academic_year: null, can_manage: false,
  levels: [{ id: 'l2', name: 'Second Secondary', sort_order: 2 }],
  tracks: [{ id: 't1', level_id: 'l2', name: 'Science' }],
  groups: [{ id: 'g1', name: 'Nine A' }, { id: 'g2', name: 'Nine B' }, { id: 'g3', name: 'Nine C' }],
} as never

test('status filters map to the web status keys', () => {
  assert.deepEqual(statusKeys('all', 'all'), [])
  assert.deepEqual(statusKeys('closed', 'assignment'), ['assignment:closed'])
  assert.deepEqual(statusKeys('closed', 'all'), ['assignment:closed', 'exam:closed'])
  assert.ok(statusKeys('active', 'exam').includes('exam:open'))
})

test('audience reads as short level, track or groups', () => {
  assert.equal(audienceLine({ audience: 'program', level_id: 'l2', track_id: 't1', group_ids: [] }, names), 'Sec 2 · Science')
  assert.equal(audienceLine({ audience: 'groups', level_id: null, track_id: null, group_ids: ['g1', 'g2'] }, names), 'Nine A, Nine B')
  assert.equal(audienceLine({ audience: 'groups', level_id: null, track_id: null, group_ids: ['g1', 'g2', 'g3'] }, names), '3 groups')
  assert.equal(audienceLine({ audience: null, level_id: null, track_id: null, group_ids: [] }, names), 'No audience yet')
})

test('timing: overdue assignments, open and scheduled exams', () => {
  const now = Date.parse('2026-12-10T12:00:00Z')
  assert.deepEqual(timing({ type: 'assignment', status: 'active', due_at: '2026-11-28T10:00:00Z', opens_at: null, closes_at: null }, now), { text: 'Due 28 Nov', tone: 'bad' })
  assert.deepEqual(timing({ type: 'assignment', status: 'closed', due_at: null, opens_at: null, closes_at: null }, now), { text: 'Closed', tone: 'neutral' })
  assert.deepEqual(timing({ type: 'exam', status: 'open', due_at: null, opens_at: null, closes_at: '2026-12-13T10:00:00Z' }, now), { text: 'Open · closes 13 Dec', tone: 'good' })
  assert.deepEqual(timing({ type: 'exam', status: 'scheduled', due_at: null, opens_at: '2026-12-20T10:00:00Z', closes_at: null }, now), { text: 'Opens 20 Dec', tone: 'info' })
})

test('marked share', () => {
  assert.equal(markedShare({ marked_count: 0, audience_count: 0 }), 0)
  assert.equal(markedShare({ marked_count: 76, audience_count: 152 }), 0.5)
})

test('a server without the combined list is reported as unsupported', async () => {
  const { AssessmentListModel } = await import('./assessmentList.ts')
  const deps = {
    api: { get: async () => ({ ok: false, error: { kind: 'rejected', failure: { status: 404, code: 'UNCODED_ERROR', message: '' } } }) },
    isCurrent: () => true, owner: { onUnauthenticated: async () => {} },
  } as never
  const model = new AssessmentListModel({ academyId: 'a', epoch: 1 }, deps)
  await model.load()
  assert.equal(model.unsupported, true)
})

const item = (patch: object) => ({ id: 'x', type: 'assignment', title: 'T', status: 'active', audience: null, level_id: null, track_id: null, group_ids: [], marked_count: 0, audience_count: 0, due_at: null, opens_at: null, closes_at: null, parts: [], ...patch }) as never

function fakeDeps(routes: Record<string, unknown>, calls: { path: string; body?: unknown }[]) {
  const answer = (path: string) => {
    const value = routes[path]
    return value === undefined ? { ok: false, error: { kind: 'rejected', failure: { status: 404, code: 'NOT_FOUND', message: 'Missing' } } } : { ok: true, value }
  }
  return {
    api: {
      get: async (path: string) => { calls.push({ path }); return answer(path.split('?')[0]) },
      post: async (path: string, body: unknown) => { calls.push({ path, body }); return answer(path) },
    },
    isCurrent: () => true, owner: { onUnauthenticated: async () => {}, onForbidden: async () => {} },
  } as never
}

test('closing an assignment reads its version first; archiving an active one with work is refused', async () => {
  const { AssessmentListModel } = await import('./assessmentList.ts')
  const calls: { path: string; body?: unknown }[] = []
  const model = new AssessmentListModel({ academyId: 'a', epoch: 1 }, fakeDeps({
    'api/v1/assignments/x': { version: 7, state: 'active', has_activity: true },
    'api/v1/assignments/x/state': {},
    'api/v1/academies/a/assessments': { total: 0, items: [] },
  }, calls))
  assert.deepEqual(await model.lifecycle(item({}), 'close'), { ok: true })
  assert.deepEqual(calls.find((c) => c.path.endsWith('/state'))?.body, { expected_version: 7, action: 'close' })
  assert.deepEqual(await model.lifecycle(item({}), 'archive'), { ok: false, message: 'Close this assignment before archiving it.' })
})

test('an exam closes 30 seconds after the server clock', async () => {
  const { AssessmentListModel } = await import('./assessmentList.ts')
  const calls: { path: string; body?: unknown }[] = []
  const model = new AssessmentListModel({ academyId: 'a', epoch: 1 }, fakeDeps({
    'api/v1/exams/x': { version: 3, phase: 'open', opens_at: '2026-12-22T08:00:00.000Z', server_now: '2026-12-22T09:00:00.000Z' },
    'api/v1/exams/x/availability': {},
    'api/v1/academies/a/assessments': { total: 0, items: [] },
  }, calls))
  assert.deepEqual(await model.lifecycle(item({ type: 'exam', status: 'open' }), 'close'), { ok: true })
  assert.deepEqual(calls.find((c) => c.path.endsWith('/availability'))?.body, { expected_version: 3, opens_at: '2026-12-22T08:00:00.000Z', closes_at: '2026-12-22T09:00:30.000Z' })
})

test('a label change updates the row in place', async () => {
  const { AssessmentListModel } = await import('./assessmentList.ts')
  const calls: { path: string; body?: unknown }[] = []
  const model = new AssessmentListModel({ academyId: 'a', epoch: 1 }, fakeDeps({
    'api/v1/academies/a/assessments': { total: 1, items: [item({ labels: [] })] },
    'api/v1/academies/a/assessments/labels': { labels: [{ id: 'l1', name: 'Revision', color: 'blue' }], label_ids: ['l1'] },
  }, calls))
  await model.load()
  await new Promise((r) => setTimeout(r, 0))
  assert.deepEqual(await model.setLabel(model.items[0], model.labels[0], true), { ok: true })
  assert.deepEqual(model.items[0].labels?.map((l) => l.id), ['l1'])
})
