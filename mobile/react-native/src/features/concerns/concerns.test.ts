// Run: node --test src/features/concerns/concerns.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AccountScope } from '../../core/ownership.ts'
import type { InboxRow, Message } from './api.ts'
import { decodeInboxPage, decodeMessage } from './api.ts'
import { InboxModel, merge, ThreadModel } from './models.ts'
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
