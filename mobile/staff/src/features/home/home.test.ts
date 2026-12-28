// Run: node --test src/features/home/*.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ApiClient } from '../../core/api.ts'
import { AccountScope, AcademySelection } from '../../core/ownership.ts'
import { ControlledFetch, ScriptedAuth } from '../../core/testing.ts'
import type { LiveSession, StartableSchedule } from '../sessions/contract.ts'
import { decodeInbox, decodeStaffHome, type Chat, type StaffHome } from './api.ts'
import { ConversationModel } from './conversation.ts'
import { attentionFooter, chatLabel, chatName, chatPeople, homeChats, homeStats, initials, markedLine, monotonePath, plannedOn, recentlyMarked, withLevels, sparkPoints, upcoming, wallTime, watchRows } from './present.ts'
import { AcademyRead } from './read.ts'

const week = (sessions: number, attended: number, counted: number, added = 0) => ({ week: '2026-01-04', sessions, attended, counted, added })

const home = (extra: Partial<StaffHome> = {}): StaffHome => ({ year: 2026, attentionCount: 0, attention: [], studentsTotal: 20, today: [], ...extra })

test('overview cards show performance, attendance and students with the web figures and comparisons', () => {
  const weeks = [...Array(4).fill(week(2, 8, 10, 1)), ...Array(4).fill(week(3, 9, 10, 2))]
  const stats = homeStats(home({
    attendance: weeks,
    assignments: [
      { id: '1', title: 'a', marked: 10, recipients: null, average: 90, level: null }, { id: '2', title: 'b', marked: 10, recipients: null, average: 80, level: null },
      { id: '3', title: 'c', marked: 10, recipients: null, average: 70, level: null }, { id: '4', title: 'd', marked: 10, recipients: null, average: 60, level: null },
      { id: '5', title: 'e', marked: 10, recipients: null, average: 70, level: null }, { id: '6', title: 'f', marked: 30, recipients: null, average: 60, level: null },
      { id: '7', title: 'g', marked: 10, recipients: null, average: 70, level: null }, { id: '8', title: 'h', marked: 10, recipients: null, average: 70, level: null },
    ],
  }))
  assert.deepEqual(stats.map((s) => [s.label, s.value, s.change, s.tone, s.versus]), [
    ['Performance', '65%', '-10 pts', 'down', 'vs prior 4 assignments'],
    ['Attendance', '90%', '+10 pts', 'up', 'vs prior 4 weeks'],
    ['Active students', '20', '+8 new', 'up', 'vs prior 4 weeks'],
  ])
  assert.equal(stats[1].spark?.length, 8)
})

test('sections the server omits are not shown as zero', () => {
  const stats = homeStats(home())
  assert.deepEqual(stats.map((s) => [s.label, s.value, s.change, s.spark]), [['Active students', '20', null, null]])
  const empty = homeStats(home({ attendance: Array(8).fill(week(0, 0, 0)), assignments: [] }))
  assert.equal(empty[0].value, '—')
  assert.equal(empty[1].value, '—')
  assert.equal(empty[1].change, null)
})

test('sparklines skip missing weeks and fill the chart margins', () => {
  assert.deepEqual(sparkPoints([null, 5], 100, 48), [])
  const points = sparkPoints([0, null, 10, 5], 100, 48)
  assert.deepEqual(points.map((p) => p.x), [0, 50, 100])
  assert.deepEqual(points.map((p) => p.y), [42, 2, 22])
})

test('sparkline curves are monotone like recharts: smooth, never past a week between its neighbours', () => {
  assert.equal(monotonePath([{ x: 0, y: 1 }]), '')
  assert.equal(monotonePath([{ x: 0, y: 1 }, { x: 10, y: 5 }]), 'M0,1L10,5')
  const path = monotonePath([{ x: 0, y: 40 }, { x: 10, y: 10 }, { x: 20, y: 10 }, { x: 30, y: 30 }])
  assert.match(path, /^M0,40C/)
  assert.equal(path.match(/C/g)?.length, 3)
  const ys = path.slice(1).split(/[CL]/).flatMap((segment) => segment.split(',').filter((_, i) => i % 2 === 1).map(Number))
  assert.ok(ys.every((y) => y >= 10 && y <= 40), 'control points stay within the data range')
})

const person = (userId: string, name: string | null) => ({ userId, name, avatarUrl: null })
const chat = (extra: Partial<Chat>): Chat => ({ id: 'c', academyId: 'a', title: 'Exam week', direct: false, pinned: false, unread: 0, unreadMentions: 0, updatedAt: '', participants: [], ...extra })

test('chat avatars match the web inbox: the other person of a private chat, else the first two', () => {
  const group = chat({ participants: [person('me', 'Me'), person('a', 'Mona Adel'), person('b', 'Omar')] })
  assert.deepEqual(chatPeople(group, 'me').map((p) => p.userId), ['me', 'a'])
  assert.equal(chatName(group, 'me'), 'Exam week')
  const direct = chat({ direct: true, title: 'Direct message', participants: [person('me', 'Me'), person('a', 'Mona Adel')] })
  assert.deepEqual(chatPeople(direct, 'me').map((p) => p.userId), ['a'])
  assert.equal(chatName(direct, 'me'), 'Mona Adel')
  assert.equal(chatLabel({ ...direct, unread: 3, unreadMentions: 1 }, 'me'), 'Mona Adel, 3 unread messages, mentioned')
  assert.equal(initials('mona  adel kamal'), 'MA')
  assert.equal(initials(null), 'S')
  assert.equal(chatName(chat({ pinned: true, title: 'Coding School' }), 'me'), 'Staff')
})

test('Home chats: the staff room first, then the selected academy and private chats from others by activity', () => {
  const room = chat({ id: 'room', pinned: true, updatedAt: '2026-01-01' })
  const group = chat({ id: 'g', updatedAt: '2026-01-03' })
  const mine = chat({ id: 'd1', direct: true, updatedAt: '2026-01-02' })
  const away = chat({ id: 'd2', academyId: 'b', direct: true, updatedAt: '2026-01-04' })
  const awayGroup = chat({ id: 'g2', academyId: 'b', updatedAt: '2026-01-05' })
  const duplicate = chat({ id: 'd1', academyId: 'b', direct: true, updatedAt: '2026-01-06' })
  const merged = homeChats([room, group, mine], [away, awayGroup, duplicate])
  assert.deepEqual(merged.map((c) => c.id), ['room', 'd2', 'g', 'd1'])
  assert.equal(merged.find((c) => c.id === 'd1')?.academyId, 'a')
})

test('happening now keeps live sessions and the planned schedules that have not finished or started', () => {
  const live = [{ schedule_id: 's1' } as LiveSession]
  const today = [
    { id: 's1', title: 'Algebra', location: null, startsAt: '09:00:00', endsAt: '11:00:00' },
    { id: 's2', title: 'Geometry', location: 'Room 3', startsAt: '10:30:00', endsAt: '12:00:00' },
    { id: 's3', title: 'Physics', location: null, startsAt: '08:00:00', endsAt: '09:00:00' },
  ]
  assert.deepEqual(upcoming(today, live, '10:05:00').map((t) => t.id), ['s2'])
  assert.equal(wallTime(new Date('2026-12-13T08:05:09Z')), '10:05:09')
})

test('students to watch list declines first, then low averages, without repeating a student', () => {
  const s = (id: string, score: number, change: number | null) => ({ id, name: id, level: 'G10', score, change, trend: [] })
  const rows = watchRows([s('a', 70, -3), s('b', 40, -12), s('c', 30, 2), s('d', 45, null)])
  assert.deepEqual(rows.map((r) => [r.student.id, r.reason, r.figure]), [
    ['b', 'Falling', '-12 pts'], ['a', 'Falling', '-3 pts'], ['c', 'Low average', '30%'], ['d', 'Low average', '45%'],
  ])
  assert.equal(watchRows([s('a', 1, -1), s('b', 2, -1)], 1).length, 1)
})

test('decoders read the snake_case contracts and keep omitted sections unknown', () => {
  const data = decodeStaffHome({
    year: null, as_of: 'x', attention_count: 9, students: { total: 4, online: 0, levels: [] },
    attention: [{ kind: 'assignment', id: 'a', title: 'Quadratics', amount: 3, level: 'Grade 9', artwork: null, artwork_color: null }, { kind: 'future', id: 'z', title: 'z', amount: 1 }], today: [],
  })
  assert.equal(data.year, null)
  assert.equal(data.attendance, undefined)
  assert.deepEqual(data.attention.map((a) => a.id), ['a'])
  assert.equal(data.attention[0].level, 'Grade 9')
  assert.equal(decodeStaffHome({ year: 2026, as_of: 'x', attention_count: 1, students: { total: 0, online: 0, levels: [] }, attention: [{ kind: 'review', id: 'l', title: 'L', amount: 1 }], today: [] }).attention[0].level, null)
  assert.equal(attentionFooter(data), 'Showing 1 of 9')
  assert.throws(() => decodeStaffHome({ attention_count: 'x' }))
  const [entry] = decodeInbox({ has_more: false, concerns: [{ id: 'c', title: 't', direct: true, unread: 1, unread_mentions: 0, updated_at: '2026-01-01T00:00:00Z', participants: [{ user_id: 'u', name: null, avatar_url: 'https://x' }], last: { body: 'secret' } }] }, 'a')
  assert.equal(entry.academyId, 'a')
  assert.equal(entry.updatedAt, '2026-01-01T00:00:00Z')
  assert.deepEqual(entry.participants, [{ userId: 'u', name: null, avatarUrl: 'https://x' }])
  assert.equal('last' in entry, false)
})

function reads() {
  const http = new ControlledFetch()
  const scope = new AccountScope()
  const selection = new AcademySelection(scope)
  const events: string[] = []
  const api = new ApiClient({ origin: 'https://edra.test', auth: new ScriptedAuth(['t1', 't2', 't3', 't4', 't5']), fetch: http.fetch, newId: () => 'id' })
  const model = new AcademyRead({
    api, scope, path: (id) => `api/v1/academies/${id}/home`, decode: decodeStaffHome, isCurrent: (c) => selection.isCurrent(c),
    onUnauthenticated: () => void events.push('signOut'), onForbidden: () => void events.push('revalidate'),
  })
  return { http, scope, selection, events, model }
}
const body = JSON.stringify({ year: 2026, as_of: 'x', attention_count: 0, students: { total: 7, online: 0, levels: [] }, attention: [], today: [] })

test('academy reads commit only the newest load of the current academy', async () => {
  const { http, selection, model } = reads()
  const a = selection.select('a')!
  const first = model.load(a)
  await http.waitFor(1)
  const b = selection.select('b')!
  const second = model.load(b)
  await http.waitFor(2)
  assert.equal(http.call(1).url, 'https://edra.test/api/v1/academies/b/home')
  http.respond(0, 200, body)
  await first
  assert.equal(model.value as StaffHome | null, null)
  http.respond(1, 200, body)
  await second
  assert.equal(model.value?.studentsTotal, 7)
})

test('a failed refresh keeps the value; an uncoded 404 is an older server; a 403 revalidates', async () => {
  const { http, selection, model, events } = reads()
  const a = selection.select('a')!
  let load = model.load(a)
  await http.waitFor(1)
  http.respond(0, 200, body)
  await load
  load = model.load()
  await http.waitFor(2)
  http.respond(1, 500, '{"error":{"code":"INTERNAL","message":"x"}}')
  await load
  assert.equal(model.status, 'failed')
  assert.equal(model.value?.studentsTotal, 7)
  load = model.load()
  await http.waitFor(3)
  http.respond(2, 404, '<html>missing</html>')
  await load
  assert.equal(model.status, 'unsupported')
  load = model.load()
  await http.waitFor(4)
  http.respond(3, 403, '{"error":{"code":"FORBIDDEN","message":"x"}}')
  await load
  assert.deepEqual(events, ['revalidate'])
})

function conversation() {
  const http = new ControlledFetch()
  const scope = new AccountScope()
  const selection = new AcademySelection(scope)
  const context = selection.select('a')!
  let id = 0
  const api = new ApiClient({ origin: 'https://edra.test', auth: new ScriptedAuth(Array(10).fill('t')), fetch: http.fetch, newId: () => `req-${++id}` })
  let reads = 0
  const model = new ConversationModel({
    api, scope, context, concernId: 'c1', isCurrent: (c) => selection.isCurrent(c), onUnauthenticated: () => {}, onForbidden: () => {},
    onRead: () => void reads++, newId: () => `msg-${++id}`,
  })
  return { http, selection, model, reads: () => reads }
}
const message = (seq: number, extra: Record<string, unknown> = {}) => ({ id: `m${seq}`, seq, author_id: 'u', author_name: 'Mona', body: `Hi ${seq}`, deleted_at: null, created_at: '2026-12-13T08:00:00Z', attachments: [], ...extra })

test('a conversation loads, records the read and keeps a message id until the send is acknowledged', async () => {
  const { http, model, reads } = conversation()
  const load = model.load()
  await http.waitFor(1)
  assert.equal(http.call(0).url, 'https://edra.test/api/v1/academies/a/concerns/c1/messages')
  http.respond(0, 200, JSON.stringify({ messages: [message(2), message(1, { body: null, deleted_at: 'x' })], has_more: true, cursor: 2 }))
  await load
  assert.deepEqual(model.messages.map((m) => [m.seq, m.deleted]), [[1, true], [2, false]])
  await http.waitFor(2)
  assert.equal(http.call(1).url, 'https://edra.test/api/v1/academies/a/concerns/c1/read')
  assert.equal(http.call(1).init.body, '{"seq":2}')
  http.respond(1, 200, '{"last_read_seq":2,"read_at":null}')

  let send = model.send('  Room 3 is free  ')
  await http.waitFor(3)
  const sent = JSON.parse(http.call(2).init.body as string)
  assert.equal(sent.body, 'Room 3 is free')
  assert.equal(await model.send('another'), false, 'a second message waits for the first')
  http.fail(2)
  assert.equal(await send, false)
  assert.equal(model.sendError?.uncertain, true)
  send = model.send()
  await http.waitFor(4)
  assert.equal(JSON.parse(http.call(3).init.body as string).message_id, sent.message_id, 'Retry resends the same message')
  http.respond(3, 200, JSON.stringify(message(3, { id: sent.message_id, body: 'Room 3 is free' })))
  assert.equal(await send, true)
  assert.equal(model.outgoing, null)
  assert.deepEqual(model.messages.map((m) => m.seq), [1, 2, 3])
  await http.waitFor(5)
  http.respond(4, 200, '{"last_read_seq":3,"read_at":null}')
  await new Promise((r) => setImmediate(r))
  assert.equal(reads(), 2)
})

test('a refused send returns the text to the composer; a switch away stops commits', async () => {
  const { http, selection, model } = conversation()
  let send = model.send('hello')
  await http.waitFor(1)
  http.respond(0, 409, '{"error":{"code":"CONCERN_SETTLED","message":"This concern is settled."}}')
  assert.equal(await send, false)
  assert.deepEqual([model.outgoing, model.returned, model.sendError?.uncertain], [null, 'hello', false])

  send = model.send('again')
  await http.waitFor(2)
  selection.select('b')
  http.respond(1, 200, JSON.stringify(message(1)))
  assert.equal(await send, false)
  assert.deepEqual(model.messages, [])
})

test('tomorrow lists the day\'s recurring and one-off meetings in time order, with occurrence names', () => {
  const base = { audience: 'group', mandatory: true, group_name: null, level_name: null, track_name: null, meets_today: false, live_session_id: null, can_start: true } as const
  const schedules: StartableSchedule[] = [
    { ...base, id: 'r', title: 'Grammar', kind: 'recurring', location: 'Room 2', slots: [{ weekday: 3, starts_at: '11:00:00', ends_at: '12:00:00' }, { weekday: 4, starts_at: '08:00:00', ends_at: '09:00:00' }], meetings: [] },
    { ...base, id: 'o', title: 'Review', kind: 'one_off', location: null, slots: [], meetings: [{ occurs_on: '2026-12-23', starts_at: '09:30:00', ends_at: '10:30:00' }],
      occurrence_names: [{ occurs_on: '2026-12-23', name: 'Mock exam' }] },
  ]
  // 2026-12-23 is a Wednesday (ISO 3).
  assert.deepEqual(plannedOn(schedules, '2026-12-23').map((row) => [row.title, row.location, row.startsAt, row.endsAt]), [
    ['Mock exam', null, '09:30:00', '10:30:00'],
    ['Grammar', 'Room 2', '11:00:00', '12:00:00'],
  ])
  assert.deepEqual(plannedOn(schedules, '2026-12-26'), [])
})

test('recently marked shows the latest marked assignments newest first', () => {
  const marks = ['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) => ({ id, title: id, marked: 10, recipients: null, average: 50 + i, level: null }))
  assert.deepEqual(recentlyMarked(marks).map((m) => m.id), ['f', 'e', 'd', 'c'])
  assert.deepEqual(recentlyMarked(marks.slice(0, 2)).map((m) => m.id), ['b', 'a'])
})

test('recently marked reads "marked/recipients" when the server sends recipients', () => {
  assert.equal(markedLine({ id: 'a', title: 'a', marked: 115, recipients: 156, average: 70, level: null }), '115/156 marked')
  assert.equal(markedLine({ id: 'a', title: 'a', marked: 12, recipients: null, average: 70, level: null }), '12 marked')
})

test("today's rows take their schedule's level from the timetable", () => {
  const schedule = { id: 's1', level_name: '2nd Sec' } as StartableSchedule
  const rows = withLevels([{ id: 's1', title: 'A', location: null, startsAt: '09:00:00', endsAt: '10:00:00' }, { id: 's2', title: 'B', location: null, startsAt: '10:00:00', endsAt: '11:00:00' }], [schedule])
  assert.deepEqual(rows.map((r) => r.level), ['2nd Sec', null])
})
