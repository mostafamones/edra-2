// Run: node --test src/features/concerns/concerns.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AccountScope } from '../../core/ownership.ts'
import type { InboxRow, Message } from './api.ts'
import { ApiError } from '../../core/api.ts'
import { decodeDetail, decodeInboxPage, decodeMessage } from './api.ts'
import { CreateModel, InboxModel, merge, SearchModel, ThreadModel } from './models.ts'
import {
  activityPortraits, bubbleLayouts, cornerRadii, decodeMentions, encodeMentions, inboxRows, mentionQuery, messageActions, previewText, rowName, segments, visibleChips,
} from './present.ts'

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

test('bubbles group by sender with time breaks; only aligned facing corners tighten', () => {
  const at = (min: number) => new Date(Date.UTC(2026, 11, 14, 9, min)).toISOString()
  const layouts = bubbleLayouts([{ authorId: MONA, createdAt: at(0) }, { authorId: MONA, createdAt: at(1) }, { authorId: ME, createdAt: at(2) }, { authorId: ME, createdAt: at(40) }], ME, true)
  assert.deepEqual(layouts.map((l) => [l.timeBreak, l.gap, l.joinsPrevious, l.joinsNext, l.showName, l.showPortrait]), [
    [true, 'none', false, true, true, false], [false, 'small', true, false, false, true], [false, 'large', false, false, false, false], [true, 'none', false, false, false, false],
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
    assert.equal(cornerRadii(true, joined, false, 200, 150, null).borderBottomRightRadius, 18)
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
