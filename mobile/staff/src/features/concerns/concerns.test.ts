// Run: node --test src/features/concerns/concerns.test.ts
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { AccountScope } from '../../core/ownership.ts'
import type { InboxRow, Message } from './api.ts'
import { ApiError } from '../../core/api.ts'
import { decodeDetail, decodeHistory, decodeInboxPage, decodeMessage, decodeSearch } from './api.ts'
import { CreateModel, InboxModel, merge, SearchModel, threadPrefetch, ThreadModel } from './models.ts'
import {
  activityPortraits, bubbleLayouts, cornerRadii, decodeMentions, encodeMentions, inboxRows, mentionQuery,
  messageActions, messageMediaSummary, previewText, recordHashQuery, removeHashQuery, rowName, segments,
  sharedConversationRecords, visibleChips,
} from './present.ts'
import { adaptConcernLinkRecord } from '../records/adapters.ts'
import { decodeNotifications, notificationPreview } from '../home/notificationsModel.ts'

const ME = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const MONA = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const row = (id: string, extra: Partial<InboxRow> = {}): InboxRow => ({
  id, title: id, status: 'ongoing', updatedAt: '2026-12-14T10:00:00Z', muted: false, pinned: false, direct: false, lastReadSeq: 0, unread: 0, unreadMentions: 0,
  participants: [{ userId: ME, name: 'Me', avatarUrl: null }, { userId: MONA, name: 'Mona Adel', avatarUrl: null }], last: null, ...extra,
})

test('inbox chips: none combine ongoing and private with the Staff room pinned; chips narrow; Unread shows only with unread', () => {
  const rows = [row('a', { updatedAt: '2026-12-14T09:00:00Z' }), row('staff', { pinned: true, updatedAt: '2026-12-13T09:00:00Z' }), row('p', { direct: true, unread: 2, updatedAt: '2026-12-14T11:00:00Z' }), row('s', { status: 'settled' })]
  assert.deepEqual(inboxRows(rows, { chips: new Set(), settled: false }).map((r) => r.id), ['staff', 'p', 'a'])
  assert.deepEqual(inboxRows(rows, { chips: new Set(['private']), settled: false }).map((r) => r.id), ['p'])
  assert.deepEqual(inboxRows(rows, { chips: new Set(['ongoing']), settled: false }).map((r) => r.id), ['staff', 'a'])
  assert.deepEqual(inboxRows(rows, { chips: new Set(['unread']), settled: false }).map((r) => r.id), ['p'])
  assert.deepEqual(inboxRows(rows, { chips: new Set(), settled: true }).map((r) => r.id), ['s'])
  assert.deepEqual(visibleChips(rows), ['unread', 'ongoing', 'private'])
  assert.deepEqual(visibleChips([row('a')]), ['ongoing', 'private'])
  assert.equal(rowName(row('p', { direct: true }), ME), 'Mona Adel')
  assert.equal(rowName(row('x', { pinned: true }), ME), 'Staff room')
})

test('mentions render with current names and round-trip through the composer', () => {
  const names = (id: string) => (id === MONA ? 'Mona Adel' : null)
  assert.deepEqual(segments(`Hi <@${MONA}>!`, names), [{ kind: 'text', text: 'Hi ' }, { kind: 'mention', userId: MONA, name: 'Mona Adel' }, { kind: 'text', text: '!' }])
  assert.equal(previewText({ body: `<@${MONA}> can you cover?`, deleted: false, media: null }, names), '@Mona Adel can you cover?')
  assert.equal(previewText({ body: null, deleted: false, media: { count: 1, voice: true } }, names), 'Voice note')
  assert.equal(mentionQuery('Ask @Mo'), 'Mo')
  assert.equal(mentionQuery('mail a@b'), null)
  assert.deepEqual(encodeMentions('@Mona Adel please check, @Nobody', [{ userId: MONA, name: 'Mona Adel' }]), { body: `<@${MONA}> please check, @Nobody`, mentions: [MONA] })
  assert.deepEqual(decodeMentions(`<@${MONA}> hi`, names), { text: '@Mona Adel hi', picks: [{ userId: MONA, name: 'Mona Adel' }] })
})

test('bubbles group by sender with one divider per day; only aligned facing corners tighten', () => {
  const at = (min: number, day = 14) => new Date(2026, 11, day, 9, min).toISOString()
  const layouts = bubbleLayouts([{ authorId: MONA, createdAt: at(0) }, { authorId: MONA, createdAt: at(1) }, { authorId: ME, createdAt: at(2) }, { authorId: ME, createdAt: at(50) }, { authorId: ME, createdAt: at(3, 15) }], ME, true)
  assert.deepEqual(layouts.map((l) => [l.timeBreak, l.gap, l.joinsPrevious, l.joinsNext, l.showName, l.showPortrait]), [
    [true, 'none', false, true, true, false], [false, 'small', true, false, false, true], [false, 'large', false, true, false, false],
    // Hours apart on one day still group; the next day starts with its divider.
    [false, 'small', true, false, false, false], [true, 'none', false, false, false, false],
  ])
  const incoming = cornerRadii(false, true, true, 200, 150, 200)
  assert.deepEqual(incoming, { borderTopLeftRadius: 6, borderBottomLeftRadius: 6, borderTopRightRadius: 18, borderBottomRightRadius: 6 })
})

test('only the final bubble beside a sender portrait gets the smaller exposed corner', () => {
  for (const joined of [false, true]) {
    const group = cornerRadii(false, joined, false, 200, 150, null, true)
    assert.equal(group.borderBottomLeftRadius, 4)
    assert.equal(group.borderBottomRightRadius, 18)
    assert.equal(group.borderTopLeftRadius, joined ? 6 : 18)
    assert.equal(cornerRadii(false, joined, false, 200, 150, null).borderBottomLeftRadius, 18)
    assert.equal(cornerRadii(true, joined, false, 200, 150, null).borderBottomRightRadius, 4)
  }
})

test('activity portraits sit at the later of each person\'s last sent or viewed message; the viewer is never shown', () => {
  const msgs = [{ id: 'm1', seq: 1, authorId: MONA }, { id: 'm2', seq: 2, authorId: ME }, { id: 'm3', seq: 3, authorId: ME }]
  const map = activityPortraits(msgs, [{ userId: MONA, lastReadSeq: 2, name: 'Mona', avatarUrl: null }, { userId: ME, lastReadSeq: 3, name: 'Me', avatarUrl: null }], ME)
  assert.deepEqual([...map.entries()].map(([id, people]) => [id, people.map((p) => p.userId)]), [['m2', [MONA]]])
})

test('message actions follow conversation permissions', () => {
  const now = Date.parse('2026-12-14T10:00:00Z')
  const m = { authorId: ME, createdAt: '2026-12-14T09:57:00Z', deletedAt: null, body: 'x' }
  assert.deepEqual(messageActions(m, ME, 'ongoing', now), ['reply', 'edit', 'delete'])
  assert.deepEqual(messageActions({ ...m, createdAt: '2026-12-14T09:50:00Z' }, ME, 'ongoing', now), ['reply', 'delete'])
  assert.deepEqual(messageActions({ ...m, authorId: MONA }, ME, 'ongoing', now), ['reply'])
  assert.deepEqual(messageActions(m, ME, 'settled', now), [])
})

const wire = (seq: number, extra: Record<string, unknown> = {}) => ({ id: `m${seq}`, concern_id: 'c', seq, revision: seq, author_id: MONA, author_name: 'Mona', body: `hi ${seq}`, mentions: [], created_at: '2026-12-14T09:00:00Z', edited_at: null, deleted_at: null, reply_to: null, reactions: [], attachments: [], ...extra })

test('decoders and merge keep the newest revision of each message', () => {
  const m = decodeMessage(wire(1, { reactions: [{ emoji: '👍', user_ids: [ME] }], attachments: [{ id: 'a', name: 'n.m4a', content_type: 'audio/mp4', bytes: 10, kind: 'voice', duration_seconds: 4 }] }))
  assert.equal(m.attachments[0]!.kind, 'voice')
  const edited = decodeMessage(wire(1, { revision: 9, body: 'edited' }))
  assert.equal(merge([m], merge([edited], []))[0]!.body, 'edited')
  assert.equal(decodeInboxPage({ has_more: false, concerns: [{ id: 'x', title: 't', status: 'ongoing', updated_at: 'u', last_read_seq: 0, unread: 1, direct: true }] }).rows[0]!.direct, true)
})

function deps(answers: (method: string, path: string) => unknown, calls: string[]) {
  const reply = async (method: string, path: string) => {
    calls.push(`${method} ${path}`)
    const value = answers(method, path)
    if (value instanceof Error) throw value
    return value
  }
  const api = {
    get: (p: string, o?: { decode?: (v: unknown) => unknown }) => reply('GET', p).then((v) => (o?.decode ? o.decode(v) : v)),
    post: (p: string, _b: unknown, _k: unknown, o?: { decode?: (v: unknown) => unknown }) => reply('POST', p).then((v) => (o?.decode ? o.decode(v) : v)),
    patch: (p: string) => reply('PATCH', p), put: (p: string) => reply('PUT', p), delete: (p: string) => reply('DELETE', p),
  }
  return { api: api as never, scope: new AccountScope(), context: { academyId: 'a', epoch: 1 }, isCurrent: () => true, onUnauthenticated: () => {}, onForbidden: () => {}, newId: () => 'id-1', userId: ME }
}

test('opening a conversation already read posts no receipt; a newer message does', async () => {
  const calls: string[] = []
  const detail = (read: number) => ({ id: 'c', title: 't', status: 'ongoing', created_at: 'x', created_by: ME, outcome: null, settled_at: null, settled_by_name: null, last_seq: 2, muted: false, version: 1, can_manage: true,
    participants: [{ user_id: ME, name: 'Me', avatar_url: null, suspended: false, last_read_seq: read, read_at: null }] })
  let read = 2
  const d = deps((method, path) => (path.endsWith('/messages') ? { messages: [wire(1), wire(2)], has_more: false, cursor: 2 } : method === 'GET' ? detail(read) : { last_read_seq: 2 }), calls)
  await new ThreadModel(d, 'c').load()
  assert.equal(calls.some((c) => c.startsWith('POST')), false)
  read = 1
  await new ThreadModel(d, 'c').load()
  assert.ok(calls.includes('POST api/v1/academies/a/concerns/c/read'))
})

test('a read-ahead conversation posts no receipt until opened, and is handed over once', async () => {
  const calls: string[] = []
  const detail = { id: 'c', title: 't', status: 'ongoing', created_at: 'x', created_by: ME, outcome: null, settled_at: null, settled_by_name: null, last_seq: 2, muted: false, version: 1, can_manage: true,
    participants: [{ user_id: ME, name: 'Me', avatar_url: null, suspended: false, last_read_seq: 0, read_at: null }] }
  const d = deps((method, path) => (path.endsWith('/messages') ? { messages: [wire(1), wire(2)], has_more: false, cursor: 2 } : method === 'GET' ? detail : { last_read_seq: 2 }), calls)
  const prefetch = threadPrefetch(d)
  assert.equal(threadPrefetch(d), prefetch)
  prefetch.warm([{ id: 'c', lastReadSeq: 0, formal: false }, { id: 'c', lastReadSeq: 0, formal: false }])
  await new Promise((r) => setTimeout(r, 0))
  assert.equal(calls.filter((c) => c.endsWith('/messages')).length, 1)
  assert.equal(calls.some((c) => c.startsWith('POST')), false)
  const thread = prefetch.take('c')!
  assert.equal(thread.state.kind, 'loaded')
  assert.equal(thread.messages.length, 2)
  assert.equal(prefetch.take('c'), null)
  await thread.load()
  assert.ok(calls.includes('POST api/v1/academies/a/concerns/c/read'))
  thread.dispose()
  prefetch.dispose()
})

test('a read-ahead concern has its records; once opened, history and staff are read for the details pages', async () => {
  const calls: string[] = []
  const detail = { id: 'c', title: 't', status: 'ongoing', created_at: 'x', created_by: ME, outcome: null, settled_at: null, settled_by_name: null, last_seq: 2, muted: false, version: 1, can_manage: true,
    participants: [{ user_id: ME, name: 'Me', avatar_url: null, suspended: false, last_read_seq: 2, read_at: null }] }
  const d = deps((method, path) => (
    path.endsWith('/messages') ? { messages: [wire(1), wire(2)], has_more: false, cursor: 2 }
    : path.endsWith('/links') ? { items: [] }
    : path.endsWith('/history') ? { items: [] }
    : path.endsWith('/staff') ? { items: [] }
    : method === 'GET' ? detail : { last_read_seq: 2 }), calls)
  const thread = new ThreadModel(d, 'c', 2, { formal: true })
  await thread.preload()
  assert.ok(calls.includes('GET api/v1/academies/a/concerns/c/links'))
  assert.equal(calls.some((c) => c.endsWith('/history') || c.endsWith('/staff')), false)
  await thread.load()
  await new Promise((r) => setTimeout(r, 0))
  assert.ok(calls.includes('GET api/v1/academies/a/concerns/c/history'))
  assert.ok(calls.includes('GET api/v1/academies/a/concerns/staff'))
  assert.deepEqual(thread.cachedHistory, [])
  assert.deepEqual(thread.cachedStaff, [])
  thread.dispose()
})

test('the inbox keeps loaded rows when a refresh fails', async () => {
  let fail = false
  const d = deps(() => (fail ? new Error('offline') : { has_more: false, concerns: [{ id: 'x', title: 't', status: 'ongoing', updated_at: 'u', last_read_seq: 0, unread: 0 }] }), [])
  const inbox = new InboxModel(d)
  await inbox.load()
  fail = true
  await inbox.load()
  assert.equal(inbox.rows.length, 1)
  assert.equal(inbox.state.kind, 'failed')
})

const failure = (kind: 'forbidden' | 'rejected' | 'network', code?: string, status = 403) =>
  new ApiError(kind, 'x', code ? Object.freeze({ status, code, message: `${code} message`, requestId: null, retryAfter: null, details: null }) : null)

test('NOT_PERMITTED refuses one command; FORBIDDEN (or a bare 403) drops the cached conversation', async () => {
  const detail = { id: 'c', title: 't', status: 'ongoing', created_at: 'x', created_by: ME, outcome: null, settled_at: null, settled_by_name: null, last_seq: 1, muted: false, version: 1, can_manage: true,
    participants: [{ user_id: ME, name: 'Me', avatar_url: null, suspended: false, last_read_seq: 1, read_at: null }] }
  let refusal: Error = failure('forbidden', 'NOT_PERMITTED')
  let forbidden = 0
  const d = { ...deps((method, path) => (method === 'PATCH' ? refusal : path.endsWith('/messages') ? { messages: [wire(1)], has_more: false, cursor: 1 } : detail), []), onForbidden: () => { forbidden++ } }
  const thread = new ThreadModel(d, 'c')
  await thread.load()
  const refused = await thread.rename('New')
  assert.deepEqual(refused, { ok: false, message: 'NOT_PERMITTED message', uncertain: false })
  assert.equal(forbidden, 0)
  assert.equal(thread.messages.length, 1)
  refusal = failure('forbidden')
  await thread.rename('Newer')
  assert.equal(forbidden, 1)
  assert.equal(thread.messages.length, 0)
  assert.equal(thread.detail, null)
  assert.equal(thread.state.kind, 'failed')
})

test('an uncertain command keeps its key for the same retry; a changed payload or a definitive outcome gets a new one', async () => {
  const keys: unknown[] = []
  let answer: unknown = failure('network')
  let n = 0
  const base = deps(() => answer, [])
  const d = { ...base, newId: () => `k${++n}`, api: { ...(base.api as object), patch: async (_p: string, _b: unknown, key: string) => { keys.push(key); if (answer instanceof Error) throw answer; return answer } } as never }
  const thread = new ThreadModel(d, 'c')
  thread.state = { kind: 'loaded' }
  await thread.edit('m1', 'a', [])
  await thread.edit('m1', 'a', [])
  await thread.edit('m1', 'b', [])
  answer = failure('rejected', 'VALIDATION', 422)
  await thread.edit('m1', 'b', [])
  await thread.edit('m1', 'b', [])
  assert.deepEqual(keys, ['k1', 'k1', 'k2', 'k2', 'k3'])
})

test('creation ids survive an uncertain retry of the same input and renew when the input changes or is refused', async () => {
  const bodies: Record<string, unknown>[] = []
  let answer: unknown = failure('network')
  let n = 0
  const uuid = (k: number) => `00000000-0000-4000-8000-${String(k).padStart(12, '0')}`
  const base = deps(() => answer, [])
  const post = async (_p: string, b: Record<string, unknown>, _k: unknown, o?: { decode?: (v: unknown) => unknown }) => {
    bodies.push(b)
    if (answer instanceof Error) throw answer
    return o?.decode ? o.decode(answer) : answer
  }
  const d = { ...base, newId: () => uuid(++n), api: { ...(base.api as object), post } as never }
  const create = new CreateModel(d)
  const input = { title: 'T', body: 'B', participantIds: [MONA], wholeTeam: false, mentions: [] }
  await create.create(input)
  await create.create(input)
  await create.create({ ...input, title: 'T2' })
  answer = failure('rejected', 'VALIDATION', 422)
  await create.create({ ...input, title: 'T2' })
  answer = { concern_id: uuid(5) }
  assert.equal(await create.create({ ...input, title: 'T2' }), uuid(5))
  assert.deepEqual(bodies.map((b) => b.concern_id), [uuid(1), uuid(1), uuid(3), uuid(3), uuid(5)])
  // A response naming another concern is unreadable: the same ids are kept for the retry.
  answer = { concern_id: uuid(99) }
  assert.equal(await create.create({ ...input, title: 'T3' }), null)
  assert.match(create.error ?? '', /confirm/)
})

test('a retried message the server refuses returns to the composer once; a direct refusal does not duplicate it', async () => {
  let answer: unknown = failure('network')
  const d = deps((method, path) => (method === 'POST' && path.endsWith('/messages') ? answer : {}), [])
  const thread = new ThreadModel(d, 'c')
  thread.state = { kind: 'loaded' }
  thread.detail = decodeDetail({ id: 'c', title: 't', status: 'ongoing', created_at: 'x', created_by: ME, outcome: null, settled_at: null, settled_by_name: null, last_seq: 0, muted: false, version: 1, can_manage: true, participants: [] })
  assert.equal(await thread.send({ body: `<@${MONA}> hi`, mentions: [MONA], replyToId: null }), 'pending')
  answer = failure('rejected', 'VALIDATION', 422)
  assert.equal(await thread.send(), 'refused')
  assert.deepEqual(thread.returned, { body: `<@${MONA}> hi`, mentions: [MONA] })
  thread.returned = null
  assert.equal(await thread.send({ body: 'again', mentions: [], replyToId: null }), 'refused')
  assert.equal(thread.returned, null)
})

test('overlapping mention names match whole names, longest first', () => {
  const KARIM = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
  const picks = [{ userId: MONA, name: 'Mona' }, { userId: KARIM, name: 'Mona Adel' }]
  assert.deepEqual(encodeMentions('@Mona Adel and @Mona, see this', picks), { body: `<@${KARIM}> and <@${MONA}>, see this`, mentions: [KARIM, MONA] })
  assert.deepEqual(encodeMentions('@Monalisa is not a pick', [{ userId: MONA, name: 'Mona' }]), { body: '@Monalisa is not a pick', mentions: [] })
  assert.deepEqual(encodeMentions('Ask @A.B (x)', [{ userId: MONA, name: 'A.B (x)' }]).mentions, [MONA])
})

test('revocation invalidates a first search in flight and skips disposed conversations', async () => {
  let finish!: (value: unknown) => void
  const delayed = new Promise((resolve) => { finish = resolve })
  const d = deps((_, path) => path.includes('/search?') ? delayed : failure('forbidden'), [])
  const search = new SearchModel(d)
  const pending = search.search('exam')
  const closed = new ThreadModel(d, 'c')
  const closing = closed.load()
  closed.dispose()
  await closing
  const active = new ThreadModel(d, 'c')
  await active.load()
  assert.equal(active.lost, true)
  assert.equal(closed.lost, false)
  finish({ items: [{ concern_id: 'c', title: 'exam', status: 'ongoing', created_at: 'x', message_id: null, body: null, author_name: null }] })
  await pending
  assert.deepEqual(search.hits, [])
  assert.equal(search.state.kind, 'idle')
})

test('light chat avatar fills contrast with white initials at every palette position', async () => {
  const { personColor } = await import('./participantColors.ts')
  const { contrast } = await import('../../design/tokens.build.ts')
  const colors = new Set(Array.from({ length: 16 }, (_, i) => personColor(String(i), false)))
  assert.equal(colors.size, 8)
  for (const color of colors) {
    const [r, g, b] = color.slice(1).match(/../g)!.map((pair) => parseInt(pair, 16))
    assert.ok(contrast({ r: r!, g: g!, b: b!, a: 1 }, { r: 255, g: 255, b: 255, a: 1 }) >= 4.5, color)
  }
})

test('# query matches at caret, allows spaces, yields to @mention, and removes only the query restoring caret', () => {
  assert.deepEqual(recordHashQuery('#', { start: 1, end: 1 }), { query: '', start: 0, end: 1 })
  assert.deepEqual(recordHashQuery('Check #Grade 9 now', { start: 14, end: 14 }), { query: 'Grade 9', start: 6, end: 14 })
  assert.deepEqual(recordHashQuery('Line 1\n#prism', { start: 13, end: 13 }), { query: 'prism', start: 7, end: 13 })
  // Not triggered inside words/URLs, range selection, or when @mention follows
  assert.equal(recordHashQuery('https://edra.app#top', { start: 20, end: 20 }), null)
  assert.equal(recordHashQuery('foo#bar', { start: 7, end: 7 }), null)
  assert.equal(recordHashQuery('Check #math', { start: 6, end: 11 }), null)
  assert.equal(recordHashQuery('#math @Mo', { start: 9, end: 9 }), null)
  // Removing only the query preserves surrounding text and restores caret at query start
  assert.deepEqual(removeHashQuery('Check #Grade 9 tomorrow', { start: 6, end: 14 }), { text: 'Check  tomorrow', caret: 6 })
  assert.deepEqual(removeHashQuery('See #prism', { start: 4, end: 10 }), { text: 'See ', caret: 4 })
})

test('record summaries cover inbox, replies, search hits, notifications, deleted hiding and history events', () => {
  const names = () => null
  assert.equal(previewText({ body: null, deleted: false, media: { count: 0, voice: false, records: 1 } }, names), 'Record')
  assert.equal(previewText({ body: null, deleted: false, media: { count: 0, voice: false, records: 3 } }, names), '3 records')
  assert.equal(previewText({ body: null, deleted: true, media: { count: 0, voice: false, records: 2 } }, names), 'Message deleted')

  // Deleted message hides records on decode; live message keeps historical and unavailable records
  const live = decodeMessage(wire(1, {
    body: null,
    records: [
      { kind: 'result', id: 'r1', label: 'Unit 1', info: '38/40', destination: 'ex1', assessment: 'exam', student: 'stu1' },
      { kind: 'student', id: 's1', label: null, info: 'Secret' },
    ],
  }))
  assert.equal(live.records.length, 2)
  assert.equal(live.records[1]!.label, null)
  assert.equal(live.records[1]!.info, null)
  assert.deepEqual(messageMediaSummary(live), { count: 0, voice: false, records: 2 })
  const deleted = decodeMessage(wire(2, {
    deleted_at: '2026-12-14T09:05:00Z',
    body: null,
    records: [{ kind: 'student', id: 's1', label: 'Should hide' }],
  }))
  assert.deepEqual(deleted.records, [])

  // Search hit decodes media summary
  const hits = decodeSearch({
    items: [{ concern_id: 'c1', title: 'T', status: 'ongoing', message_id: 'm1', body: null, author_name: 'Omar', created_at: 'x', media: { count: 0, voice: false, records: 1 } }],
  })
  assert.equal(previewText({ body: hits[0]!.body, deleted: false, media: hits[0]!.media }, names), 'Record')

  // Notifications decode media summary and deleted state
  const notifs = decodeNotifications({
    items: [
      { id: 'n1', kind: 'concern_message', concern_id: 'c1', concern_title: 'T', actor_name: 'Salma', body: null, media: { count: 0, voice: false, records: 2 }, deleted: false, created_at: 'x', read_at: null },
      { id: 'n2', kind: 'concern_message', concern_id: 'c1', concern_title: 'T', actor_name: 'Salma', body: 'hi', media: { count: 0, voice: false, records: 1 }, deleted: true, created_at: 'x', read_at: null },
    ],
  })
  assert.equal(notificationPreview(notifs[0]!), '2 records')
  assert.equal(notificationPreview(notifs[1]!), 'Message deleted')

  // History decodes record_linked and record_unlinked live records
  const hist = decodeHistory({
    items: [
      { id: 'h1', kind: 'record_linked', occurred_at: 'x', actor_name: 'Salma', subject_name: null, note: null, record: { kind: 'content_lesson', id: 'l1', label: 'Prism', artwork: 'abstract/eclipse' } },
      { id: 'h2', kind: 'record_unlinked', occurred_at: 'x', actor_name: 'Salma', subject_name: null, note: null, record: { kind: 'student', id: 's1', label: null, info: 'Hidden' } },
    ],
  })
  assert.equal(hist[0]!.record?.label, 'Prism')
  assert.equal(hist[1]!.record?.label, null)
  assert.equal(hist[1]!.record?.info, null)

  // Shared conversation records omit deleted, unavailable, historical, and excluded entries
  const shared = sharedConversationRecords([
    decodeMessage(wire(1, { records: [{ kind: 'student', id: 's1', label: 'Mariam' }, { kind: 'result', id: 'r1', label: 'Old' }, { kind: 'group', id: 'g1', label: null }] })),
    decodeMessage(wire(2, { deleted_at: '2026-12-14T09:05:00Z', records: [{ kind: 'group', id: 'g2', label: 'Deleted' }] })),
  ], [])
  assert.deepEqual(shared.map((r) => `${r.kind}:${r.id}`), ['student:s1'])
})

test('message records enforce distinct/max-10, immutable retry payload, catchUp reconciliation and RECORD_UNAVAILABLE refusal', async () => {
  const posted: Record<string, unknown>[] = []
  let answer: unknown = failure('network')
  let n = 0
  const base = deps(() => answer, [])
  const d = {
    ...base,
    newId: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '1')}`,
    api: {
      ...(base.api as object),
      post: async (_p: string, body: Record<string, unknown>, _k: unknown, o?: { decode?: (v: unknown) => unknown }) => {
        posted.push(body)
        if (answer instanceof Error) throw answer
        return o?.decode ? o.decode(answer) : answer
      },
    } as never,
  }
  const thread = new ThreadModel(d, 'c', -1, { formal: true })
  thread.state = { kind: 'loaded' }
  thread.detail = decodeDetail({ id: 'c', title: 't', status: 'ongoing', created_at: 'x', created_by: ME, outcome: null, settled_at: null, settled_by_name: null, last_seq: 0, muted: false, version: 1, can_manage: true, participants: [] })

  // Unavailable rejected; distinct enforced; max 10 enforced
  assert.equal(thread.attachRecord(adaptConcernLinkRecord({ kind: 'student', id: 'u1', label: null })!), 'This record is unavailable.')
  for (let i = 1; i <= 10; i++) {
    assert.equal(thread.attachRecord(adaptConcernLinkRecord({ kind: 'student', id: `s${i}`, label: `S${i}` })!), null)
  }
  assert.equal(thread.attachRecord(adaptConcernLinkRecord({ kind: 'student', id: 's1', label: 'S1' })!), null) // duplicate no-op
  assert.equal(thread.pendingRecords.length, 10)
  assert.equal(thread.attachRecord(adaptConcernLinkRecord({ kind: 'student', id: 's11', label: 'S11' })!), 'Up to 10 records per message.')

  // Trim back to 2 and test record-only send + uncertain retry with immutable message_id + records refs
  for (let i = 3; i <= 10; i++) thread.removePendingRecord({ kind: 'student', id: `s${i}` })
  assert.equal(await thread.send({ body: '', mentions: [], replyToId: null }), 'pending')
  assert.equal(thread.isRecordLocked({ kind: 'student', id: 's1' }), true)
  thread.removePendingRecord({ kind: 'student', id: 's1' }) // locked during unconfirmed send
  assert.equal(thread.pendingRecords.length, 2)

  // Retry fails definitively with RECORD_UNAVAILABLE -> actionable message, outgoing cleared, pending records kept removable
  answer = failure('rejected', 'RECORD_UNAVAILABLE', 409)
  assert.equal(await thread.send(), 'refused')
  assert.equal(thread.outgoing, null)
  assert.match(thread.sendError?.message ?? '', /no longer available/i)
  assert.equal(thread.pendingRecords.length, 2)
  assert.deepEqual(posted[0]!.message_id, posted[1]!.message_id)
  assert.deepEqual(posted[0]!.records, posted[1]!.records)

  // Remove offending record and succeed
  thread.removePendingRecord({ kind: 'student', id: 's2' })
  answer = wire(5, { id: '00000000-0000-4000-8000-000000000002', body: null, records: [{ kind: 'student', id: 's1', label: 'S1' }] })
  assert.equal(await thread.send({ body: '', mentions: [], replyToId: null }), 'sent')
  assert.equal(thread.pendingRecords.length, 0)
  assert.equal(thread.messages.at(-1)!.records[0]!.id, 's1')

  // Unconfirmed outgoing message reconciles cleanly when catchUp receives it from server
  const r3 = adaptConcernLinkRecord({ kind: 'group', id: 'g3', label: 'Group 3' })!
  assert.equal(thread.attachRecord(r3), null)
  answer = failure('network')
  assert.equal(await thread.send({ body: 'check group', mentions: [], replyToId: null }), 'pending')
  const pendingId = thread.outgoing!.messageId
  const apiObj = d.api as unknown as { get: (path: string, o?: { decode?: (v: unknown) => unknown }) => Promise<unknown> }
  const prevGet = apiObj.get
  apiObj.get = async (path, o) => {
    if (path.includes('/messages/changes')) {
      const payload = {
        messages: [wire(6, { id: pendingId, body: 'check group', records: [{ kind: 'group', id: 'g3', label: 'Group 3' }] })],
        has_more: false,
        cursor: 6,
      }
      return o?.decode ? o.decode(payload) : payload
    }
    if (path.endsWith('/links')) return o?.decode ? o.decode({ items: [] }) : { items: [] }
    const det = { id: 'c', title: 't', status: 'ongoing', created_at: 'x', created_by: ME, outcome: null, settled_at: null, settled_by_name: null, last_seq: 6, muted: false, version: 1, can_manage: true, participants: [] }
    return o?.decode ? o.decode(det) : det
  }
  await thread.catchUp()
  apiObj.get = prevGet
  assert.equal(thread.outgoing, null)
  assert.equal(thread.sendError, null)
  assert.equal(thread.pendingRecords.length, 0)
  assert.ok(thread.messages.some((m) => m.id === pendingId && m.records[0]?.id === 'g3'))
})

test('a formal concern with no linked records stays loaded while its links refresh', async () => {
  let release: (() => void) | null = null
  const base = deps(() => ({}), [])
  const d = {
    ...base,
    api: {
      get: async (path: string, o?: { decode?: (v: unknown) => unknown }) => {
        if (path.endsWith('/links') && release === null) await new Promise<void>((resolve) => { release = resolve })
        return o?.decode ? o.decode({ items: [] }) : { items: [] }
      },
    } as never,
  }
  const thread = new ThreadModel(d, 'c1', -1, { formal: true })
  thread.state = { kind: 'loaded' }
  const first = thread.loadLinks()
  assert.equal(thread.linksState.kind, 'loading')
  release!()
  await first
  assert.equal(thread.linksState.kind, 'loaded')
  // The refresh on open: none linked is an answer, so the header's subtitle never drops back to loading.
  const again = thread.loadLinks()
  assert.equal(thread.linksState.kind, 'loaded')
  await again
  assert.equal(thread.linksState.kind, 'loaded')
  assert.equal(thread.links.length, 0)
})

test('formal concern saveLinks runs removals before additions and reloads server truth on partial save failure', async () => {
  const ops: string[] = []
  let links = [
    { kind: 'group', id: 'g1', label: 'Group 1' },
    { kind: 'exam', id: 'e1', label: 'Exam 1' },
  ]
  const base = deps(() => ({}), [])
  const d = {
    ...base,
    api: {
      get: async (path: string, o?: { decode?: (v: unknown) => unknown }) => {
        ops.push(`GET ${path}`)
        if (path.endsWith('/links')) return o?.decode ? o.decode({ items: links }) : { items: links }
        return {}
      },
      delete: async (path: string, _k: unknown, o?: { decode?: (v: unknown) => unknown }) => {
        ops.push(`DELETE ${path}`)
        const qs = new URLSearchParams(path.split('?')[1] ?? '')
        links = links.filter((r) => !(r.kind === qs.get('kind') && r.id === qs.get('entity_id')))
        return o?.decode ? o.decode({ items: links }) : { items: links }
      },
      post: async (path: string, body: { kind: string; entity_id: string }, _k: unknown, o?: { decode?: (v: unknown) => unknown }) => {
        ops.push(`POST ${path} ${body.kind}:${body.entity_id}`)
        if (body.entity_id === 'bad') throw failure('rejected', 'RECORD_UNAVAILABLE', 409)
        links = [...links, { kind: body.kind, id: body.entity_id, label: `Added ${body.entity_id}` }]
        return o?.decode ? o.decode({ items: links }) : { items: links }
      },
      patch: async () => ({}),
      put: async () => ({}),
    } as never,
  }
  const thread = new ThreadModel(d, 'c1', -1, { formal: true })
  thread.state = { kind: 'loaded' }
  thread.detail = decodeDetail({ id: 'c1', title: 'Formal', status: 'ongoing', created_at: 'x', created_by: ME, outcome: null, settled_at: null, settled_by_name: null, last_seq: 0, muted: false, version: 1, can_manage: true, participants: [] })
  await thread.loadLinks()
  assert.equal(thread.links.length, 2)

  const outcome = await thread.saveLinks(
    [{ kind: 'student', id: 's1' }, { kind: 'student', id: 'bad' }],
    [{ kind: 'group', id: 'g1' }],
  )
  assert.equal(outcome.ok, false)
  assert.equal(outcome.partial, true)
  assert.equal(outcome.code, 'RECORD_UNAVAILABLE')
  assert.deepEqual(outcome.appliedRemove, [{ kind: 'group', id: 'g1' }])
  assert.deepEqual(outcome.appliedAdd, [{ kind: 'student', id: 's1' }])
  // Server truth reloaded after partial failure: g1 removed, s1 added, e1 kept
  assert.deepEqual(thread.links.map((r) => r.id), ['e1', 's1'])
  assert.ok(ops.at(-1)?.startsWith('GET api/v1/academies/a/concerns/c1/links'))
})

test('CreateModel searches pre-creation candidates, enforces 50 distinct refs atomically, and handles retries/refusals', async () => {
  const calls: string[] = []
  const bodies: Record<string, unknown>[] = []
  let getAnswer: unknown = { items: [] }
  let postAnswer: unknown = failure('network')
  let n = 0
  let unauth = 0
  let forbidden = 0
  const uuid = (k: number) => `00000000-0000-4000-8000-${String(k).padStart(12, '0')}`
  const base = deps(() => postAnswer, [])
  const get = async (path: string) => {
    calls.push(path)
    if (getAnswer instanceof Error) throw getAnswer
    return getAnswer
  }
  const post = async (_p: string, b: Record<string, unknown>, _k: unknown, o?: { decode?: (v: unknown) => unknown }) => {
    bodies.push(b)
    if (postAnswer instanceof Error) throw postAnswer
    return o?.decode ? o.decode(postAnswer) : postAnswer
  }
  const d = {
    ...base,
    onUnauthenticated: () => { unauth++ },
    onForbidden: () => { forbidden++ },
    newId: () => uuid(++n),
    api: { ...(base.api as object), get, post } as never,
  }
  const create = new CreateModel(d)

  // Pre-creation record source targets academy creation route with no concern id
  const source = create.createRecordSource()
  getAnswer = { items: [{ kind: 'student', id: uuid(10), label: 'Mariam' }] }
  const found = await source.search({ q: '  Mar  ', kind: null, offset: 0, signal: new AbortController().signal })
  assert.ok(found && found.ok)
  assert.equal(calls.length, 6)
  assert.ok(calls.every((p) => p.startsWith('api/v1/academies/a/concerns/links/candidates?kind=') && p.endsWith('&q=Mar')))

  // 403 FORBIDDEN on creation candidates triggers onForbidden once
  getAnswer = failure('forbidden', 'FORBIDDEN', 403)
  const denied = await source.search({ q: '', kind: null, offset: 0, signal: new AbortController().signal })
  assert.ok(denied && !denied.ok && denied.code === 'FORBIDDEN')
  assert.equal(forbidden, 1)

  // 401 UNAUTHENTICATED triggers onUnauthenticated once
  getAnswer = new ApiError('unauthenticated')
  const expired = await source.search({ q: '', kind: null, offset: 0, signal: new AbortController().signal })
  assert.ok(expired && !expired.ok && expired.code === 'UNAUTHENTICATED')
  assert.equal(unauth, 1)

  // Distinct refs (case-insensitive) capped at 50, preserved with same ids on uncertain retry
  const refs = [
    { kind: 'student' as const, id: uuid(10) },
    { kind: 'student' as const, id: uuid(10).toUpperCase() }, // duplicate deduped
    ...Array.from({ length: 55 }, (_, i) => ({ kind: 'content_lesson' as const, id: uuid(100 + i) })),
  ]
  const input = {
    title: 'With records',
    body: 'Opening',
    participantIds: [MONA],
    wholeTeam: false,
    mentions: [],
    records: refs,
  }
  assert.equal(await create.create(input), null)
  postAnswer = { concern_id: uuid(1) }
  assert.equal(await create.create(input), uuid(1))
  assert.equal(bodies[0]!.concern_id, bodies[1]!.concern_id)
  assert.equal(bodies[0]!.message_id, bodies[1]!.message_id)
  assert.equal((bodies[0]!.records as unknown[]).length, 50)
  assert.deepEqual(bodies[0]!.records, bodies[1]!.records)

  // Definitive RECORD_UNAVAILABLE clears retry ids and allows resubmitting after removing offending record
  postAnswer = failure('rejected', 'RECORD_UNAVAILABLE', 409)
  const failingInput = { ...input, records: [{ kind: 'student' as const, id: uuid(10) }, { kind: 'group' as const, id: uuid(20) }] }
  assert.equal(await create.create(failingInput), null)
  assert.ok(create.error)
  const failedConcernId = bodies.at(-1)!.concern_id
  postAnswer = { concern_id: uuid(5) }
  assert.equal(await create.create({ ...input, records: [{ kind: 'student' as const, id: uuid(10) }] }), uuid(5))
  assert.notEqual(bodies.at(-1)!.concern_id, failedConcernId)
  assert.deepEqual(bodies.at(-1)!.records, [{ kind: 'student', id: uuid(10) }])
})

test('concerns and records components call React hooks unconditionally before any early return', () => {
  const here = dirname(fileURLToPath(import.meta.url))
  const dirs = [here, join(here, '../records')]
  const files = dirs.flatMap((dir) => readdirSync(dir)
    .filter((name) => /\.(ts|tsx)$/.test(name) && !name.endsWith('.test.ts'))
    .map((name) => join(dir, name)))
  const hookRe = /^use[A-Z]/
  const violations: string[] = []

  const hasReturn = (node: ts.Node): boolean => {
    let found = false
    const walk = (x: ts.Node) => {
      if (found || ts.isFunctionDeclaration(x) || ts.isFunctionExpression(x) || ts.isArrowFunction(x)) return
      if (ts.isReturnStatement(x)) {
        found = true
        return
      }
      ts.forEachChild(x, walk)
    }
    walk(node)
    return found
  }

  for (const file of files) {
    const src = readFileSync(file, 'utf8')
    const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
    const checkFn = (fn: ts.FunctionLikeDeclarationBase, name: string) => {
      if (!fn.body || !ts.isBlock(fn.body)) return
      let sawReturn = false
      const scan = (node: ts.Node, conditional: boolean) => {
        if (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node)) return
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && hookRe.test(node.expression.text)) {
          if (sawReturn || conditional) {
            const { line } = sf.getLineAndCharacterOfPosition(node.getStart())
            violations.push(`${file}:${line + 1} (${name}) calls ${node.expression.text} ${sawReturn ? 'after early return' : 'conditionally'}`)
          }
        }
        const nextCond = conditional
          || ts.isIfStatement(node)
          || ts.isConditionalExpression(node)
          || ts.isForStatement(node)
          || ts.isForOfStatement(node)
          || ts.isWhileStatement(node)
        ts.forEachChild(node, (child) => scan(child, nextCond))
      }
      for (const stmt of fn.body.statements) {
        scan(stmt, false)
        if (hasReturn(stmt)) sawReturn = true
      }
    }
    const visit = (node: ts.Node) => {
      if (ts.isFunctionDeclaration(node) && node.name && /^[A-Z]|^use[A-Z]/.test(node.name.text)) {
        checkFn(node, node.name.text)
      }
      if (
        ts.isVariableDeclaration(node)
        && ts.isIdentifier(node.name)
        && /^[A-Z]|^use[A-Z]/.test(node.name.text)
        && node.initializer
        && (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))
      ) {
        checkFn(node.initializer, node.name.text)
      }
      ts.forEachChild(node, visit)
    }
    visit(sf)
  }

  assert.deepEqual(violations, [])
})
