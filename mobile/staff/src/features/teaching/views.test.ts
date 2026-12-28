// Run: node --test src/features/teaching/*.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { StartableSchedule } from '../sessions/contract.ts'
import type { RequestPort, Result } from '../sessions/port.ts'
import type { Group, PastSession } from './contract.ts'
import { enrollment, gradeSections, matchStudent, meetingLine, meetingSummary } from './groups.ts'
import { attendance, attendanceLabel, historyDays, presetRange, sessionTimes } from './history.ts'
import { AcademyResource, DEFAULT_HISTORY, HistoryModel, ScheduleCommands } from './models.ts'
import { creatableKinds, draftFrom, draftProblem, inputFrom, scheduleMeetings, scheduleMeta, scheduleRowLabel, scheduleSections, timesOn, timing, DEFAULT_SCHEDULE_FILTER } from './schedules.ts'

const group = (id: string, extra: Partial<Group> = {}): Group => ({
  id, name: id, level_id: 'g10', level_name: 'Grade 10', track_id: null, track_name: null, capacity: 28, active_students: 20, meetings: [], ...extra,
})
const levels = [{ id: 'g9', name: 'Grade 9', sort_order: 1 }, { id: 'g10', name: 'Grade 10', sort_order: 2 }]

test('groups sit under their grade in order, filtered by search and grade', () => {
  const groups = [group('10 B'), group('9 A', { level_id: 'g9', level_name: 'Grade 9', active_students: 5 }), group('10 A', { track_name: 'Science' }), group('Old', { level_id: 'gone', level_name: 'Grade 8' })]
  const sections = gradeSections(groups, levels, '', null)
  assert.deepEqual(sections.map((s) => [s.level.name, s.groups.map((g) => g.id), s.students]), [
    ['Grade 9', ['9 A'], 5], ['Grade 10', ['10 B', '10 A'], 40], ['Grade 8', ['Old'], 20],
  ])
  assert.deepEqual(gradeSections(groups, levels, 'science', null).map((s) => s.groups.map((g) => g.id)), [['10 A']])
  assert.deepEqual(gradeSections(groups, levels, '', 'g9').map((s) => s.level.id), ['g9'])
  assert.equal(enrollment(group('x', { capacity: null, active_students: 1 })), '1 student')
  assert.equal(enrollment(group('x')), '20 of 28')
})

test('group meetings and roster search', () => {
  const weekly = (weekday: number, starts: string) => ({ schedule_id: 's', schedule_title: 'Algebra', weekday, occurs_on: null, starts_at: starts, ends_at: '10:15:00' })
  assert.equal(meetingSummary([weekly(7, '09:00:00'), weekly(2, '09:00:00')]), 'Tue, Sun · 09:00–10:15')
  assert.equal(meetingSummary([weekly(7, '09:00:00'), weekly(2, '08:00:00')]), 'Tue, Sun · Multiple times')
  assert.equal(meetingSummary([{ schedule_id: 's', schedule_title: 'x', weekday: null, occurs_on: '2026-12-18', starts_at: '14:00:00', ends_at: '15:00:00' }]), '18 Dec · 14:00')
  assert.equal(meetingSummary([]), null)
  assert.equal(meetingLine([weekly(6, '09:00:00'), weekly(4, '08:00:00'), weekly(2, '09:00:00')]), 'Tue, Sat 09:00 · Thu 08:00')
  assert.equal(meetingLine([weekly(2, '09:00:00'), { schedule_id: 's', schedule_title: 'x', weekday: null, occurs_on: '2026-12-18', starts_at: '14:00:00', ends_at: '15:00:00' }]), 'Tue 09:00 · 18 Dec 14:00')
  assert.equal(meetingLine([]), '')
  const student = { id: 'r', name: 'Laila Hassan', code: '4102', participation_type: 'in_person' }
  assert.ok(matchStudent(student, 'lai'))
  assert.ok(matchStudent(student, '410'))
  assert.ok(!matchStudent(student, 'karim'))
})

const schedule = (id: string, extra: Partial<StartableSchedule> = {}): StartableSchedule => ({
  id, title: id, kind: 'recurring', audience: 'group', mandatory: true, location: null, group_id: 'g', group_name: '10 A', level_id: 'g10', level_name: 'Grade 10',
  track_name: null, slots: [{ weekday: 7, starts_at: '09:00:00', ends_at: '10:15:00' }], meetings: [], meets_today: false, live_session_id: null, can_start: true,
  archived_at: null, can_edit: true, can_archive: true, ...extra,
})

test('schedules split into weekly and one-off and honour status, type, grade and attendance filters', () => {
  const list = [
    schedule('Geometry'), schedule('Algebra'),
    schedule('Workshop', { kind: 'one_off', slots: [], meetings: [{ occurs_on: '2026-12-18', starts_at: '14:00:00', ends_at: '15:30:00' }], mandatory: false }),
    schedule('Old', { archived_at: '2026-10-01T00:00:00Z' }),
    schedule('Nine', { level_id: 'g9' }),
  ]
  assert.deepEqual(scheduleSections(list, DEFAULT_SCHEDULE_FILTER).map((s) => [s.title, s.schedules.map((x) => x.id)]), [
    ['Weekly', ['Algebra', 'Geometry', 'Nine']], ['One-off', ['Workshop']],
  ])
  const f = DEFAULT_SCHEDULE_FILTER
  assert.deepEqual(scheduleSections(list, { ...f, status: 'archived' }).flatMap((s) => s.schedules.map((x) => x.id)), ['Old'])
  assert.deepEqual(scheduleSections(list, { ...f, attendance: 'optional' }).flatMap((s) => s.schedules.map((x) => x.id)), ['Workshop'])
  assert.deepEqual(scheduleSections(list, { ...f, grade: 'g9' }).flatMap((s) => s.schedules.map((x) => x.id)), ['Nine'])
  assert.deepEqual(scheduleSections(list, { ...f, kind: 'one_off', search: 'work' }).flatMap((s) => s.schedules.map((x) => x.id)), ['Workshop'])
  assert.deepEqual(timing(list[2]), { when: '18 Dec', lines: ['18 Dec'], times: '14:00–15:30' })
  assert.deepEqual(timing(schedule('Single')), { when: 'Sun', lines: ['Sun'], times: '09:00–10:15' })
  assert.equal(timesOn(schedule('Single'), '2026-12-27'), '09:00–10:15')
  assert.equal(timesOn(schedule('Single'), '2026-12-28'), '')
  assert.deepEqual(timing(schedule('Stacked', {
    slots: [
      { weekday: 6, starts_at: '16:30:00', ends_at: '18:00:00' },
      { weekday: 4, starts_at: '16:30:00', ends_at: '18:00:00' },
      { weekday: 4, starts_at: '19:00:00', ends_at: '20:30:00' },
    ],
  })), { when: 'Thu, Sat', lines: ['Thu', 'Sat'], times: 'Multiple times' })
  assert.deepEqual(timing(schedule('ThreeDays', {
    slots: [
      { weekday: 5, starts_at: '10:00:00', ends_at: '11:00:00' },
      { weekday: 1, starts_at: '10:00:00', ends_at: '11:00:00' },
      { weekday: 3, starts_at: '10:00:00', ends_at: '11:00:00' },
    ],
  })), { when: 'Mon, Wed, Fri', lines: ['Mon', 'Wed', 'Fri'], times: '10:00–11:00' })
  assert.deepEqual(timing(schedule('MultiOneOff', {
    kind: 'one_off',
    slots: [],
    meetings: [
      { occurs_on: '2026-12-18', starts_at: '14:00:00', ends_at: '15:30:00' },
      { occurs_on: '2026-12-20', starts_at: '14:00:00', ends_at: '15:30:00' },
    ],
  })), { when: '18 Dec +1', lines: ['18 Dec +1'], times: '14:00–15:30' })

  const matching = schedule('  preparatory   3 a 1 ', {
    title: '  preparatory   3 a 1 ',
    group_name: 'Preparatory 3 A 1',
    level_name: 'Third Preparatory',
    track_name: 'Science',
    location: 'Main hall',
  })
  assert.deepEqual(scheduleMeta(matching, 'Multiple times'), { level: 'Prep 3', audience: { kind: 'group', name: null }, text: 'Multiple times' })
  assert.equal(
    scheduleRowLabel(matching, { when: 'Thu, Sat', times: 'Multiple times', live: false }),
    '  preparatory   3 a 1 , Thu, Sat, Multiple times, Third Preparatory, Mandatory',
  )

  const matchingNoLevel = schedule('Preparatory 3 A 1', {
    group_name: 'Preparatory 3 A 1',
    level_name: null,
    location: 'Main hall',
  })
  assert.deepEqual(scheduleMeta(matchingNoLevel, '13:30–15:00'), { level: null, audience: { kind: 'group', name: null }, text: '13:30–15:00' })
  assert.equal(
    scheduleRowLabel(matchingNoLevel, { when: 'Sat', times: '13:30–15:00', live: false }),
    'Preparatory 3 A 1, Sat, 13:30–15:00, Mandatory',
  )

  const matchingNoLocation = schedule('Preparatory 3 A 1', {
    group_name: 'Preparatory 3 A 1',
    level_name: 'Third Preparatory',
    location: null,
  })
  assert.deepEqual(scheduleMeta(matchingNoLocation, '13:30–15:00'), { level: 'Prep 3', audience: { kind: 'group', name: null }, text: '13:30–15:00' })
  assert.equal(
    scheduleRowLabel(matchingNoLocation, { when: 'Sat', times: '13:30–15:00', live: false }),
    'Preparatory 3 A 1, Sat, 13:30–15:00, Third Preparatory, Mandatory',
  )

  const matchingNeither = schedule('Preparatory 3 A 1', {
    group_name: 'Preparatory 3 A 1',
    level_name: null,
    location: null,
  })
  assert.deepEqual(scheduleMeta(matchingNeither, ''), { level: null, audience: { kind: 'group', name: null }, text: null })
  assert.equal(
    scheduleRowLabel(matchingNeither, { when: 'Sat', times: '13:30–15:00', live: false }),
    'Preparatory 3 A 1, Sat, 13:30–15:00, Mandatory',
  )

  const nonMatching = schedule('Algebra', {
    group_name: '10 A',
    level_name: 'Grade 10',
    location: 'Room 2',
  })
  assert.deepEqual(scheduleMeta(nonMatching, '09:00–10:15'), { level: 'Grade 10', audience: { kind: 'group', name: '10 A' }, text: '09:00–10:15' })
  assert.equal(
    scheduleRowLabel(nonMatching, { when: 'Sun', times: '09:00–10:15', live: true }),
    'Algebra, Live, Sun, 09:00–10:15, 10 A, Mandatory',
  )

  const noGroup = schedule('Revision', {
    group_id: null,
    group_name: null,
    audience: 'level',
    level_name: 'Third Preparatory',
    location: 'Hall A',
  })
  assert.deepEqual(scheduleMeta({ ...noGroup, mandatory: false }, '10:00–11:00'), { level: 'Prep 3', audience: null, text: '10:00–11:00 · Optional' })
  assert.deepEqual(scheduleMeta({ ...noGroup, audience: 'program', track_name: 'Science' }, '10:00–11:00', '18 Dec'),
    { level: 'Prep 3', audience: { kind: 'track', name: 'Science' }, text: '18 Dec · 10:00–11:00' })
})

test('the schedule editor mirrors the web rules and sends the bearer shape', () => {
  assert.deepEqual(creatableKinds('instructor'), ['one_off'])
  assert.deepEqual(creatableKinds('head_admin'), ['recurring', 'one_off'])
  const draft = draftFrom(null, 'one_off', '2026-12-13')
  assert.equal(draftProblem(draft), 'Enter a name of at least 2 characters.')
  const named = { ...draft, title: ' Revision ', groupId: 'g1', location: ' Hall 1 ' }
  assert.equal(draftProblem(named), null)
  assert.equal(draftProblem({ ...named, items: [{ ...named.items[0], startsAt: '11:00', endsAt: '10:00' }] }), 'End time must be after the start time.')
  assert.equal(draftProblem({ ...named, items: [named.items[0], named.items[0]] }), 'Another session already starts at this time on this date.')
  assert.equal(draftProblem({ ...named, audience: 'program', groupId: null, levelId: 'g10' }), 'Choose a track.')
  assert.deepEqual(inputFrom({ ...named, mandatory: false }), {
    title: 'Revision', kind: 'one_off', audience: 'group', group_id: 'g1', level_id: null, track_id: null, mandatory: false, location: 'Hall 1',
    slots: [], meetings: [{ date: '2026-12-13', starts_at: '10:00', ends_at: '11:00' }],
  })
  // Editing keeps the schedule's own meetings.
  assert.deepEqual(draftFrom(schedule('Algebra'), 'recurring', '2026-12-13').items, [{ weekday: 7, date: '2026-12-13', startsAt: '09:00', endsAt: '10:15' }])
})

const past = (id: string, startedAt: string, extra: Partial<PastSession> = {}): PastSession => ({
  id, academy_id: 'a', academy_name: 'A', schedule_title: id, group_name: null, level_name: null, track_name: null, location: null, state: 'ended',
  started_at: startedAt, started_by_name: null, auto_end_at: startedAt, roster_count: 28, ended_at: '2026-12-13T08:30:00Z', ended_by_name: null,
  end_reason: 'manual', session_archived_at: null, session_archived_by_name: null, attended_count: 21, ...extra,
})

test('history groups by academy day and shows academy times', () => {
  const days = historyDays([past('a', '2026-12-13T07:00:00Z'), past('b', '2026-12-12T22:30:00Z'), past('c', '2026-12-11T08:00:00Z')], 'Africa/Cairo', '2026-12-13')
  // 22:30 UTC on the 12th is 00:30 on the 13th in Cairo.
  assert.deepEqual(days.map((d) => [d.title, d.sessions.map((s) => s.id)]), [['Today, 13 Dec', ['a', 'b']], ['Fri, 11 Dec', ['c']]])
  assert.equal(sessionTimes(past('a', '2026-12-13T07:00:00Z'), 'Africa/Cairo'), '09:00–10:30')
  assert.equal(attendance(past('a', 'x')), '21/28')
  assert.equal(attendanceLabel(past('a', 'x')), '21 of 28 attended')
  assert.equal(attendance(past('a', 'x', { attended_count: null })), '28 on roster')
  assert.deepEqual(presetRange('week', '2026-12-13'), { from: '2026-12-07', to: '2026-12-13' })
  assert.deepEqual(presetRange('thisMonth', '2026-12-13'), { from: '2026-12-01', to: '2026-12-13' })
})

function fakePort(answers: Result<unknown>[]) {
  const calls: { method: string; path: string; body?: unknown }[] = []
  const next = async <T,>(method: string, path: string, body?: unknown) => {
    calls.push({ method, path, body })
    return (answers.shift() ?? { ok: false, error: { kind: 'network' } }) as Result<T>
  }
  const api: RequestPort = {
    get: (path) => next('GET', path),
    post: (path, body) => next('POST', path, body),
    patch: (path, body) => next('PATCH', path, body),
  }
  return { api, calls }
}
const owner = () => {
  const events: string[] = []
  return { events, owner: { onUnauthenticated: () => void events.push('signOut'), onForbidden: () => void events.push('revalidate') } }
}
const context = { academyId: 'a', epoch: 1 }

test('history asks the server for ended sessions with the filters and pages by cursor', async () => {
  const { api, calls } = fakePort([
    { ok: true, value: { sessions: [past('a', '2026-12-13T07:00:00Z')], next_cursor: 'c1' } },
    { ok: true, value: { sessions: [past('a', '2026-12-13T07:00:00Z'), past('b', '2026-12-12T07:00:00Z')], next_cursor: null } },
  ])
  const model = new HistoryModel(context, { api, isCurrent: () => true, owner: owner().owner })
  await model.load({ ...DEFAULT_HISTORY, search: 'alg ebra', from: '2026-12-07', to: '2026-12-13' })
  assert.equal(calls[0].path, 'api/v1/academies/a/sessions?state=ended&limit=50&archive=active&q=alg%20ebra&from=2026-12-07&to=2026-12-13')
  await model.loadMore()
  assert.match(calls[1].path, /cursor=c1$/)
  assert.deepEqual(model.sessions.map((s) => s.id), ['a', 'b'])
  assert.equal(model.hasMore, false)
})

test('history sends the finalization filter only when one is chosen', async () => {
  const { api, calls } = fakePort([{ ok: true, value: { sessions: [], next_cursor: null } }, { ok: true, value: { sessions: [], next_cursor: null } }])
  const model = new HistoryModel(context, { api, isCurrent: () => true, owner: owner().owner })
  await model.load({ ...DEFAULT_HISTORY, publication: 'pending_corrections' })
  assert.equal(calls[0].path, 'api/v1/academies/a/sessions?state=ended&limit=50&archive=active&publication=pending_corrections')
  await model.load(DEFAULT_HISTORY)
  assert.doesNotMatch(calls[1].path, /publication/)
})

test('academy reads drop a stale answer and revalidate on 403', async () => {
  let current = true
  const { owner: o, events } = owner()
  const { api } = fakePort([{ ok: true, value: 1 }, { ok: false, error: { kind: 'forbidden' } }])
  const model = new AcademyResource<number>(context, { api, isCurrent: () => current, owner: o, path: () => 'x' })
  current = false
  await model.load()
  assert.equal(model.value, null)
  current = true
  await model.load()
  assert.equal(model.state.kind, 'failed')
  assert.deepEqual(events, ['revalidate'])
})

test('schedule commands report refusals, and an unanswered create as uncertain', async () => {
  const { api, calls } = fakePort([
    { ok: false, error: { kind: 'rejected', failure: { status: 403, code: 'NOT_PERMITTED', message: 'You do not have permission to create this schedule.' } } },
    { ok: false, error: { kind: 'network' } },
    { ok: true, value: { id: 's1' } },
  ])
  const commands = new ScheduleCommands(context, { api, isCurrent: () => true, owner: owner().owner })
  const input = inputFrom({ ...draftFrom(null, 'one_off', '2026-12-13'), title: 'Revision', groupId: 'g1' })
  assert.deepEqual(await commands.create(input), { ok: false, message: 'You do not have permission to create this schedule.', uncertain: false })
  assert.deepEqual(await commands.create(input), { ok: false, message: "Couldn't confirm the change. Reload schedules before trying again.", uncertain: true })
  assert.deepEqual(await commands.archive('s1'), { ok: true, id: 's1' })
  assert.deepEqual(calls.map((c) => `${c.method} ${c.path}`), ['POST api/v1/academies/a/schedules', 'POST api/v1/academies/a/schedules', 'POST api/v1/academies/a/schedules/s1/archive'])
})

test('the schedule page finds the next meeting, under way or upcoming, and flags past one-offs', () => {
  const weekly = schedule('Algebra', { slots: [{ weekday: 7, starts_at: '09:00:00', ends_at: '10:15:00' }, { weekday: 3, starts_at: '09:00:00', ends_at: '10:15:00' }] })
  // 2026-12-23 is a Wednesday.
  const during = scheduleMeetings(weekly, { day: '2026-12-23', time: '10:00:00' })
  assert.deepEqual(during.rows.map((r) => [r.day, r.time, r.next]), [['Wednesday', '09:00–10:15', true], ['Sunday', '09:00–10:15', false]])
  assert.deepEqual(during.next, { day: 'Today, 23 Dec', time: '09:00–10:15', now: true })
  assert.deepEqual(scheduleMeetings(weekly, { day: '2026-12-23', time: '11:00:00' }).next, { day: 'Sun, 27 Dec', time: '09:00–10:15', now: false })
  assert.equal(scheduleMeetings(weekly, null).next, null)

  const oneOff = schedule('Workshop', { kind: 'one_off', slots: [], meetings: [
    { occurs_on: '2026-12-24', starts_at: '14:00:00', ends_at: '15:30:00' }, { occurs_on: '2026-12-18', starts_at: '14:00:00', ends_at: '15:30:00' },
  ] })
  const result = scheduleMeetings(oneOff, { day: '2026-12-23', time: '12:00:00' })
  assert.deepEqual(result.rows.map((r) => [r.day, r.detail, r.past, r.next]), [['18 Dec', 'Friday 2026', true, false], ['24 Dec', 'Thursday 2026', false, true]])
  assert.deepEqual(result.next, { day: 'Tomorrow, 24 Dec', time: '14:00–15:30', now: false })
  assert.equal(scheduleMeetings(oneOff, { day: '2026-12-25', time: '09:00:00' }).next, null)
})
