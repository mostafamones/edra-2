// Run: node --test src/features/home/notifications.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AccountScope } from '../../core/ownership.ts'
import { decodeNotifications, NotificationsModel } from './notificationsModel.ts'

const raw = (id: string, extra: Record<string, unknown> = {}) => ({
  id, kind: 'concern_message', concern_id: `c-${id}`, concern_title: 'Late homework', actor_name: 'Mona', body: 'Hi', created_at: '2026-12-14T08:00:00Z', read_at: null, ...extra,
})

test('notifications decode concern rows and hide deleted bodies', () => {
  const [one, two] = decodeNotifications({ items: [raw('1'), raw('2', { deleted: true, read_at: '2026-12-14T09:00:00Z', concern_title: null })] })
  assert.deepEqual([one!.concernId, one!.body, one!.read], ['c-1', 'Hi', false])
  assert.deepEqual([two!.concernTitle, two!.body, two!.read], ['Concern', null, true])
  assert.throws(() => decodeNotifications({ items: [{ id: 1 }] }))
  assert.throws(() => decodeNotifications({}))
})

test('the bell count and sheet follow the selected academy only', async () => {
  const gets: string[] = []
  const posts: string[] = []
  const answers: Record<string, unknown> = {
    'api/v1/academies/a/notifications/unread': { count: 3 },
    'api/v1/academies/b/notifications/unread': { count: 1 },
    'api/v1/academies/a/notifications?limit=50': { items: [raw('1')] },
  }
  const api = {
    get: async (path: string, options?: { decode?: (value: unknown) => unknown }) => {
      gets.push(path)
      const value = answers[path]
      return options?.decode ? options.decode(value) : value
    },
    post: async (path: string) => { posts.push(path); return null },
  }
  let selected = 'a'
  const model = new NotificationsModel({ api: api as never, scope: new AccountScope(), isCurrent: (c) => c.academyId === selected, onUnauthenticated: () => {} })
  const a = { academyId: 'a', epoch: 1 }
  await model.refresh(a)
  // A fresh object for the same selection keeps what loaded.
  await Promise.all([model.load(), model.refresh({ ...a })])
  assert.equal(model.unread, 3)
  assert.equal(model.state, 'loaded', 'a count refresh never strands the sheet loading')
  assert.equal(model.items.length, 1)
  await model.markAllRead()
  assert.deepEqual(posts, ['api/v1/academies/a/notifications/read'])
  assert.equal(model.unread, 0)
  assert.equal(model.items[0]!.read, true)
  selected = 'b'
  await model.refresh({ academyId: 'b', epoch: 2 })
  assert.equal(model.unread, 1)
  assert.deepEqual(model.items, [], 'another academy starts empty')
})

test('a failed refresh or Mark all read keeps the list and says what failed', async () => {
  let fail = false
  const api = {
    get: async (_path: string, options?: { decode?: (value: unknown) => unknown }) => {
      if (fail) throw new Error('offline')
      return options?.decode ? options.decode({ items: [raw('1')] }) : { count: 1 }
    },
    post: async () => { throw new Error('offline') },
  }
  const model = new NotificationsModel({ api: api as never, scope: new AccountScope(), isCurrent: () => true, onUnauthenticated: () => {} })
  await model.refresh({ academyId: 'a', epoch: 1 })
  await model.load()
  fail = true
  await model.load()
  assert.equal(model.items.length, 1)
  assert.equal(model.error, "Couldn't refresh notifications")
  await model.markAllRead()
  assert.equal(model.error, "Couldn't mark notifications read")
  assert.equal(model.unread, 1)
})
