// Run: node --test src/features/teaching/*.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { LiveSession, StartableSchedule } from '../sessions/contract.ts'
import type { RequestPort, Result } from '../sessions/port.ts'
import { StartSessionModel } from '../sessions/start.ts'
import { academyNow, addMonths, agenda, agendaTitle, isoWeekday, meetingCount, monthWeeks, occurrenceName, week } from './calendar.ts'
import { TimetableModel } from './timetable.ts'

const schedule = (id: string, extra: Partial<StartableSchedule> = {}): StartableSchedule => ({
  id, title: id, kind: 'recurring', audience: 'group', mandatory: true, location: 'Room 1', group_name: 'G', level_name: null, track_name: null,
  slots: [], meetings: [], meets_today: false, live_session_id: null, can_start: true, ...extra,
})
const live = (id: string, scheduleId: string, startedAt: string): LiveSession => ({
  id, academy_id: 'a', academy_name: 'A', schedule_id: scheduleId, schedule_title: scheduleId, group_name: null, level_name: null, track_name: null,
  location: null, state: 'live', started_at: startedAt, started_by_name: null, auto_end_at: startedAt, roster_count: 3,
})

test('weeks start on Monday and months cover whole weeks', () => {
  assert.equal(isoWeekday('2026-12-13'), 7)
  assert.deepEqual(week('2026-12-13'), ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'])
  const weeks = monthWeeks('2026-12-13')
  assert.equal(weeks[0][0], '2026-11-30')
  assert.equal(weeks.at(-1)!.at(-1), '2027-01-03')
  assert.equal(weeks.length, 5)
  assert.equal(addMonths('2027-01-31', 1), '2027-02-28')
  assert.equal(addMonths('2026-12-13', -12), '2025-12-13')
})

test('the academy day and time come from its zone, not the device', () => {
  assert.deepEqual(academyNow('Africa/Cairo', new Date('2026-12-13T22:30:00Z')), { day: '2026-12-14', time: '00:30:00' })
  assert.equal(agendaTitle('2026-12-13', '2026-12-13'), 'Today, 13 Dec')
  assert.equal(agendaTitle('2026-12-14', '2026-12-13'), 'Tomorrow, 14 Dec')
  assert.equal(agendaTitle('2026-12-16', '2026-12-13'), 'Wed, 16 Dec')
})

const schedules = [
  schedule('algebra', { slots: [{ weekday: 7, starts_at: '09:00:00', ends_at: '10:15:00' }, { weekday: 2, starts_at: '09:00:00', ends_at: '10:00:00' }] }),
  schedule('geometry', { slots: [{ weekday: 7, starts_at: '10:30:00', ends_at: '11:45:00' }] }),
  schedule('early', { slots: [{ weekday: 7, starts_at: '07:00:00', ends_at: '08:00:00' }] }),
  schedule('workshop', { kind: 'one_off', meetings: [{ occurs_on: '2026-12-18', starts_at: '14:00:00', ends_at: '15:30:00' }] }),
  schedule('joined', { live_session_id: 's9', slots: [{ weekday: 7, starts_at: '12:00:00', ends_at: '13:00:00' }] }),
]

test('today merges live sessions and planned meetings in time order, never listing a live schedule twice', () => {
  const items = agenda({ day: '2026-12-13', today: '2026-12-13', now: '09:30:00', timeZone: 'Africa/Cairo', schedules, live: [live('s1', 'algebra', '2026-12-13T07:02:00Z')] })
  assert.deepEqual(items.map((i) => (i.kind === 'live' ? `live:${i.session.id}@${i.at}` : `${i.occurrence.schedule.id}:${i.startable}:${i.past}:${i.live}`)), [
    'early:false:true:false',
    'live:s1@09:02:00',
    'geometry:true:false:false',
    // Live on the server but not in the loaded list: confirming joins it.
    'joined:true:false:true',
  ])
})

test('other days list planned meetings only, and nothing on them starts', () => {
  const tuesday = agenda({ day: '2026-12-15', today: '2026-12-13', now: '09:30:00', timeZone: 'Africa/Cairo', schedules, live: [live('s1', 'algebra', '2026-12-13T07:02:00Z')] })
  assert.deepEqual(tuesday.map((i) => i.kind === 'planned' && [i.occurrence.schedule.id, i.startable, i.past]), [['algebra', false, false]])
  assert.equal(meetingCount(schedules, '2026-12-18'), 1)
  assert.equal(meetingCount(schedules, '2026-12-13'), 4)
  const yesterday = agenda({ day: '2026-12-12', today: '2026-12-13', now: '09:30:00', timeZone: 'Africa/Cairo', schedules, live: [] })
  assert.deepEqual(yesterday, [])
})

test('a schedule the server says cannot start is listed but not startable', () => {
  const items = agenda({ day: '2026-12-13', today: '2026-12-13', now: '06:00:00', timeZone: 'Africa/Cairo', schedules: [schedule('x', { can_start: false, slots: [{ weekday: 7, starts_at: '09:00:00', ends_at: '10:00:00' }] })], live: [] })
  assert.equal(items[0].kind === 'planned' && items[0].startable, false)
})

function port(pages: Record<string, Result<unknown>>) {
  const calls: string[] = []
  const api: RequestPort = {
    get: async <T,>(path: string) => {
      calls.push(path)
      return (pages[path] ?? { ok: false, error: { kind: 'network' } }) as Result<T>
    },
    post: async () => ({ ok: false, error: { kind: 'network' } }),
    patch: async () => ({ ok: false, error: { kind: 'network' } }),
  }
  return { api, calls }
}
const page = (items: StartableSchedule[], next: number | null) => ({
  ok: true as const, value: { time_zone: 'Africa/Cairo', today: '2026-12-13', academic_year: { id: 'y', start_year: 2026 }, schedules: items, next_offset: next },
})

test('the timetable loads every page for the current academy only', async () => {
  const { api, calls } = port({
    'api/v1/academies/a/schedules?limit=100&offset=0': page([schedule('one')], 100),
    'api/v1/academies/a/schedules?limit=100&offset=100': page([schedule('two'), schedule('one')], null),
  })
  let current = true
  const model = new TimetableModel({ api, isCurrent: () => current, owner: { onUnauthenticated: () => {}, onForbidden: () => {} } })
  await model.load({ academyId: 'a', epoch: 1 })
  assert.deepEqual(calls.length, 2)
  assert.deepEqual(model.schedules.map((s) => s.id), ['one', 'two'])
  assert.equal(model.today, '2026-12-13')
  current = false
  await model.load()
  assert.deepEqual(model.schedules.map((s) => s.id), ['one', 'two'], 'a stale academy never commits')
})

test('a start from the agenda opens its session once acknowledged, with the picker closed', async () => {
  const session = { ...live('s5', 'geometry', '2026-12-13T08:30:00Z'), academy_name: '' }
  const posts: unknown[] = []
  const api: RequestPort = {
    get: async () => ({ ok: false, error: { kind: 'network' } }),
    post: async <T,>(_path: string, body: unknown, options?: { idempotencyKey?: string }) => {
      posts.push([body, options?.idempotencyKey])
      return (posts.length === 1 ? { ok: false, error: { kind: 'network' } } : { ok: true, value: { outcome: 'started', session } }) as Result<T>
    },
    patch: async () => ({ ok: false, error: { kind: 'network' } }),
  }
  let key = 0
  const start = new StartSessionModel({ api, isCurrent: () => true, owner: { onUnauthenticated: () => {}, onForbidden: () => {} }, onStarted: () => {}, newKey: () => `k${++key}` })
  const context = { academyId: 'a', epoch: 1 }
  await start.start(schedule('geometry'), 'Academy A', context, true)
  assert.equal(start.phase.kind, 'uncertain')
  assert.equal(start.destination, null)
  await start.start(schedule('geometry'), 'Academy A', context)
  assert.deepEqual(posts.map((p) => (p as unknown[])[1]), ['k1', 'k1'], 'the retry reuses the key')
  const opened = start.destination as LiveSession | null
  assert.equal(opened?.id, 's5')
  assert.equal(opened?.academy_name, 'Academy A')
})

test('an occurrence name applies to its own day only and is absent on older servers', () => {
  const named = schedule('n', { occurrence_names: [{ occurs_on: '2030-02-02', name: 'Mock exam' }] })
  assert.equal(occurrenceName(named, '2030-02-02'), 'Mock exam')
  assert.equal(occurrenceName(named, '2030-02-03'), null)
  assert.equal(occurrenceName(schedule('o'), '2030-02-02'), null)
})
