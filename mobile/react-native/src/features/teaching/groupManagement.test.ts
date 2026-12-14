// Run: node --test src/features/teaching/groupManagement.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { RequestPort, Result } from '../sessions/port.ts'
import { GroupCommands, groupEvents, groupProblem, parseCapacity, problemSummary, StudentDirectory } from './groupManagement.ts'

const context = { academyId: 'a', epoch: 1 }
const owner = () => {
  const calls: string[] = []
  return { calls, owner: { onUnauthenticated: () => void calls.push('signed out'), onForbidden: () => void calls.push('forbidden') } }
}
const rejected = (status: number, code: string, message: string) => ({ ok: false as const, error: { kind: 'rejected' as const, failure: { status, code, message } } })

test('capacity and group drafts follow the web limits', () => {
  assert.equal(parseCapacity(''), null)
  assert.equal(parseCapacity(' 30 '), 30)
  assert.equal(parseCapacity('0'), 'invalid')
  assert.equal(parseCapacity('2.5'), 'invalid')
  assert.equal(parseCapacity('-3'), 'invalid')
  const draft = { name: 'Grade 10 A', levelId: 'g10', capacity: '30', notes: '' }
  assert.equal(groupProblem(draft), null)
  assert.equal(groupProblem({ ...draft, name: ' A ' }), 'Enter a name of 2 to 100 characters.')
  assert.equal(groupProblem({ ...draft, levelId: null }), 'Choose a grade.')
  assert.match(groupProblem({ ...draft, capacity: 'ten' })!, /whole number/)
  assert.match(groupProblem({ ...draft, notes: 'x'.repeat(2001) })!, /2000/)
})

test('placement conflicts are summarized with counts; none means the move can be confirmed', () => {
  assert.equal(problemSummary({ missing: 0, stale: 0, archived: 0, incompatible: 0 }), null)
  assert.equal(problemSummary({ missing: 0, stale: 2, archived: 1, incompatible: 0 }), '2 changed since you selected them · 1 is archived')
  assert.equal(problemSummary({ missing: 1, stale: 0, archived: 0, incompatible: 3 }), '1 no longer exists · 3 are in another grade or track')
})

test('group saves send the last-read version and report conflicts, failures and lost answers', async () => {
  const sent: [string, unknown][] = []
  let answer: Result<unknown> = { ok: true, value: { id: 'new' } }
  const api: RequestPort = {
    get: async () => ({ ok: false, error: { kind: 'network' } }),
    post: async <T,>(path: string, body: unknown) => { sent.push([path, body]); return answer as Result<T> },
    patch: async <T,>(path: string, body: unknown) => { sent.push([path, body]); return answer as Result<T> },
  }
  const { calls, owner: ownership } = owner()
  let current = true
  const commands = new GroupCommands(context, { api, isCurrent: () => current, owner: ownership })
  const input = { name: 'A', level_id: 'g10', track_id: null, capacity: 30, notes: null }
  assert.deepEqual(await commands.create(input), { ok: true, id: 'new' })
  answer = rejected(409, 'STALE_GROUP', 'Someone changed this group.')
  assert.deepEqual(await commands.update('g1', input, '2026-12-01T00:00:00Z'), { ok: false, message: 'Someone changed this group.', uncertain: false })
  assert.deepEqual(sent[1], ['api/v1/academies/a/groups/g1', { ...input, expected_updated_at: '2026-12-01T00:00:00Z' }])
  answer = { ok: false, error: { kind: 'network' } }
  assert.equal((await commands.archive('g1'))!.ok, false)
  assert.equal(sent[2]![0], 'api/v1/academies/a/groups/g1/archive')
  answer = rejected(503, 'UNAVAILABLE', 'Down')
  assert.deepEqual(await commands.move('y', [{ id: 's', version: 3 }], null), { ok: false, message: "Couldn't confirm the change. Reload before trying again.", uncertain: true })
  assert.deepEqual(sent[3], ['api/v1/academies/a/students/group', { academic_year_id: 'y', records: [{ id: 's', version: 3 }], group_id: null }])
  answer = { ok: false, error: { kind: 'forbidden' } }
  assert.equal((await commands.create(input))!.ok, false)
  assert.deepEqual(calls, ['forbidden'])
  current = false
  assert.equal(await commands.create(input), null, 'another academy never sends')
  assert.equal(sent.length, 5)
})

test('the student directory filters by grade or group and keeps only the newest answer', async () => {
  const paths: string[] = []
  const pending: ((value: Result<unknown>) => void)[] = []
  const api: RequestPort = {
    get: <T,>(path: string) => { paths.push(path); return new Promise<Result<T>>((resolve) => pending.push(resolve as (value: Result<unknown>) => void)) },
    post: async () => ({ ok: false, error: { kind: 'network' } }),
    patch: async () => ({ ok: false, error: { kind: 'network' } }),
  }
  const directory = new StudentDirectory(context, { api, isCurrent: () => true, owner: owner().owner })
  const row = (id: string) => ({ id, full_name: id, version: 1 }) as never
  const first = directory.load({ search: 'ali', level: 'g10' })
  const second = directory.load({ group: 'g1' })
  assert.deepEqual(paths, ['api/v1/academies/a/students?status=active&size=100&q=ali&level=g10', 'api/v1/academies/a/students?status=active&size=100&group=g1'])
  pending[1]!({ ok: true, value: { academic_year_id: 'y', total: 1, page: 1, size: 100, students: [row('new')] } })
  await second
  pending[0]!({ ok: true, value: { academic_year_id: 'y', total: 1, page: 1, size: 100, students: [row('old')] } })
  await first
  assert.deepEqual(directory.rows.map((r) => r.id), ['new'])
  assert.equal(directory.academicYearId, 'y')
  assert.equal(directory.state, 'loaded')
})

test('group changes notify open lists until they unsubscribe', () => {
  let heard = 0
  const stop = groupEvents.subscribe(() => heard++)
  groupEvents.emit()
  stop()
  groupEvents.emit()
  assert.equal(heard, 1)
})

test('a group of more than 100 students loads every page of members with their versions', async () => {
  const paths: string[] = []
  const page = (ids: string[], total: number) => ({ ok: true as const, value: { academic_year_id: 'y', total, page: 1, size: 100, students: ids.map((id) => ({ id, version: 2 })) } })
  const api: RequestPort = {
    get: async <T,>(path: string) => {
      paths.push(path)
      return (path.endsWith('page=2') ? page(['c'], 3) : page(['a', 'b'], 3)) as Result<T>
    },
    post: async () => ({ ok: false, error: { kind: 'network' } }),
    patch: async () => ({ ok: false, error: { kind: 'network' } }),
  }
  const directory = new StudentDirectory(context, { api, isCurrent: () => true, owner: owner().owner })
  await directory.load({ group: 'g1' }, { all: true })
  assert.deepEqual(paths, ['api/v1/academies/a/students?status=active&size=100&group=g1', 'api/v1/academies/a/students?status=active&size=100&group=g1&page=2'])
  assert.deepEqual(directory.rows.map((r) => r.id), ['a', 'b', 'c'])
  assert.equal(directory.complete, true)
  await directory.load({}, { size: 15 })
  assert.equal(paths.at(-1), 'api/v1/academies/a/students?status=active&size=15')
})

test('group edits send an Idempotency-Key UUID', async () => {
  let key: string | undefined
  const api: RequestPort = {
    get: async () => ({ ok: false, error: { kind: 'network' } }),
    post: async () => ({ ok: false, error: { kind: 'network' } }),
    patch: async <T,>(_path: string, _body: unknown, options?: { idempotencyKey?: string }) => { key = options?.idempotencyKey; return { ok: true, value: { id: 'g1' } } as Result<T> },
  }
  const commands = new GroupCommands(context, { api, isCurrent: () => true, owner: owner().owner })
  await commands.update('g1', { name: 'A', level_id: 'g10', track_id: null, capacity: null, notes: null }, '2026-12-01T00:00:00Z')
  assert.match(key ?? '', /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
})
