// Pure rules for the Schedules view and editor.
import type { StartableSchedule } from '../sessions/contract.ts'
import type { ScheduleInput } from './contract.ts'
import { hm, WEEKDAYS_SHORT } from './format.ts'
import { shortDate } from './groups.ts'
import { addDays, agendaTitle, isoWeekday, WEEKDAYS } from './calendar.ts'
import { shortLevel } from '../students/present.ts'
import { wallRange } from '../../core/clock.ts'

export type ScheduleFilter = Readonly<{
  search: string
  status: 'active' | 'archived'
  kind: 'all' | 'recurring' | 'one_off'
  /** A level id, or null for every grade. */
  grade: string | null
  attendance: 'all' | 'mandatory' | 'optional'
}>
export const DEFAULT_SCHEDULE_FILTER: ScheduleFilter = Object.freeze({ search: '', status: 'active', kind: 'all', grade: null, attendance: 'all' })

export const isFiltered = (f: ScheduleFilter) => f.status !== 'active' || f.kind !== 'all' || f.grade !== null || f.attendance !== 'all'

export const audienceText = (s: StartableSchedule) =>
  s.group_name ?? [s.level_name, s.audience === 'level' ? 'Whole grade' : s.track_name].filter(Boolean).join(' · ')

const normalizeName = (value: string | null | undefined) => (value ?? '').trim().replace(/\s+/g, ' ').toLowerCase()

const titleMatchesGroup = (s: StartableSchedule) => {
  const group = normalizeName(s.group_name)
  return group.length > 0 && normalizeName(s.title) === group
}

const rowAudience = (s: StartableSchedule) => (titleMatchesGroup(s) ? s.level_name?.trim() || null : audienceText(s) || null)

/** Beside the level badge, who a schedule is for: one group, or a whole track. Whole-grade schedules have only the level. */
export type ScheduleAudience = Readonly<{ kind: 'group' | 'track'; name: string | null }> | null

/** The group (named unless the title already names it) or the track; null for a whole grade. */
export function scheduleAudience(s: Pick<StartableSchedule, 'audience' | 'title' | 'group_name' | 'track_name'>): ScheduleAudience {
  if (s.group_name?.trim()) return { kind: 'group', name: titleMatchesGroup(s as StartableSchedule) ? null : s.group_name.trim() }
  if (s.audience === 'program' && s.track_name?.trim()) return { kind: 'track', name: s.track_name.trim() }
  return null
}

/**
 * A schedule row's meta line: the level (shortened, for its badge), the group or track badge, and beside them the
 * date (one-off rows, which have no leading column), the times and Optional. The location stays on the schedule page.
 */
export function scheduleMeta(s: StartableSchedule, times: string, date?: string | null): { level: string | null; audience: ScheduleAudience; text: string | null } {
  const level = s.level_name?.trim() ? shortLevel(s.level_name.trim()) : null
  return { level, audience: scheduleAudience(s), text: [date || null, times || null, s.mandatory ? null : 'Optional'].filter(Boolean).join(' · ') || null }
}

/** Accessible row label without repeating a group name that already serves as the schedule title. */
export function scheduleRowLabel(s: StartableSchedule, opts: { when: string; times: string; live: boolean }): string {
  return [s.title, opts.live ? 'Live' : null, opts.when, opts.times, rowAudience(s), s.mandatory ? 'Mandatory' : 'Optional']
    .filter(Boolean)
    .join(', ')
}

/** Weekly first, then one-off; one-offs by their first meeting, weekly by title. */
export function scheduleSections(schedules: readonly StartableSchedule[], f: ScheduleFilter) {
  const term = f.search.trim().toLowerCase()
  const matches = schedules.filter((s) =>
    (f.status === 'archived') === !!s.archived_at
    && (f.kind === 'all' || s.kind === f.kind)
    && (!f.grade || s.level_id === f.grade)
    && (f.attendance === 'all' || (f.attendance === 'mandatory') === s.mandatory)
    && `${s.title} ${audienceText(s)} ${s.location ?? ''}`.toLowerCase().includes(term))
  const weekly = matches.filter((s) => s.kind === 'recurring').sort((a, b) => a.title.localeCompare(b.title))
  const oneOff = matches.filter((s) => s.kind === 'one_off').sort((a, b) => firstMeeting(a).localeCompare(firstMeeting(b)) || a.title.localeCompare(b.title))
  return [
    ...(weekly.length ? [{ key: 'weekly', title: 'Weekly', schedules: weekly }] : []),
    ...(oneOff.length ? [{ key: 'one_off', title: 'One-off', schedules: oneOff }] : []),
  ]
}

const firstMeeting = (s: StartableSchedule) => (s.meetings[0] ? `${s.meetings[0].occurs_on} ${s.meetings[0].starts_at}` : '9999')

/** Leading column lines (one distinct weekday per line for weekly, date for one-off), readable `when`, and `times`. */
export function timing(s: StartableSchedule): { when: string; lines: string[]; times: string } {
  const items = s.kind === 'recurring' ? s.slots : s.meetings
  const times = new Set(items.map((m) => wallRange(m.starts_at, m.ends_at)))
  const lines = s.kind === 'recurring'
    ? [...new Set(s.slots.map((slot) => slot.weekday))].sort((a, b) => a - b).map((d) => WEEKDAYS_SHORT[d - 1]).filter(Boolean)
    : s.meetings.length ? [`${shortDate(s.meetings[0].occurs_on)}${s.meetings.length > 1 ? ` +${s.meetings.length - 1}` : ''}`] : []
  return { when: lines.join(', '), lines, times: times.size === 1 ? [...times][0] : times.size ? 'Multiple times' : '' }
}

/** The times a schedule meets on one academy day: "15:00–16:30", comma-joined when it meets more than once. */
export function timesOn(s: StartableSchedule, day: string): string {
  const items = s.kind === 'recurring' ? s.slots.filter((x) => x.weekday === isoWeekday(day)) : s.meetings.filter((m) => m.occurs_on === day)
  return [...new Set(items.map((m) => wallRange(m.starts_at, m.ends_at)))].join(', ')
}

/** Every meeting as a line: "Sun 09:00–10:15" or "18 Dec 2026 14:00–15:30". */
export function meetingLines(s: StartableSchedule): string[] {
  if (s.kind === 'recurring') return s.slots.map((slot) => `${WEEKDAYS_SHORT[slot.weekday - 1]} · ${wallRange(slot.starts_at, slot.ends_at)}`)
  return s.meetings.map((m) => `${shortDate(m.occurs_on)} ${m.occurs_on.slice(0, 4)} · ${wallRange(m.starts_at, m.ends_at)}`)
}

export type MeetingRow = Readonly<{ key: string; day: string; detail: string | null; time: string; next: boolean; past: boolean }>
export type NextMeeting = Readonly<{ day: string; time: string; now: boolean }>

/**
 * The schedule page's meetings: weekly slots by weekday, one-offs by date (past ones flagged), and the next meeting
 * from the academy's `now` (`null` until the timetable knows its time zone). A meeting under way counts as next.
 */
export function scheduleMeetings(s: StartableSchedule, now: { day: string; time: string } | null): { rows: MeetingRow[]; next: NextMeeting | null } {
  const span = (a: string, b: string) => wallRange(a, b)
  if (s.kind === 'recurring') {
    const slots = [...s.slots].sort((a, b) => a.weekday - b.weekday || a.starts_at.localeCompare(b.starts_at))
    let found: { day: string; slot: (typeof slots)[number] } | null = null
    for (let i = 0; now && !found && i <= 7; i++) {
      const day = addDays(now.day, i)
      const slot = slots.find((x) => x.weekday === isoWeekday(day) && (i > 0 || x.ends_at > now.time))
      if (slot) found = { day, slot }
    }
    return {
      rows: slots.map((slot) => ({
        key: `${slot.weekday}-${slot.starts_at}`, day: WEEKDAYS[slot.weekday - 1] ?? '', detail: null, time: span(slot.starts_at, slot.ends_at),
        next: found?.slot === slot, past: false,
      })),
      next: found && now ? {
        day: agendaTitle(found.day, now.day), time: span(found.slot.starts_at, found.slot.ends_at),
        now: found.day === now.day && found.slot.starts_at <= now.time,
      } : null,
    }
  }
  const meetings = [...s.meetings].sort((a, b) => a.occurs_on.localeCompare(b.occurs_on) || a.starts_at.localeCompare(b.starts_at))
  const isPast = (m: (typeof meetings)[number]) => !!now && (m.occurs_on < now.day || (m.occurs_on === now.day && m.ends_at <= now.time))
  const upcoming = now ? meetings.find((m) => !isPast(m)) ?? null : null
  return {
    rows: meetings.map((m) => ({
      key: `${m.occurs_on}-${m.starts_at}`, day: shortDate(m.occurs_on), detail: `${WEEKDAYS[isoWeekday(m.occurs_on) - 1]} ${m.occurs_on.slice(0, 4)}`,
      time: span(m.starts_at, m.ends_at), next: m === upcoming, past: isPast(m),
    })),
    next: upcoming && now ? {
      day: agendaTitle(upcoming.occurs_on, now.day), time: span(upcoming.starts_at, upcoming.ends_at),
      now: upcoming.occurs_on === now.day && upcoming.starts_at <= now.time,
    } : null,
  }
}

const MANAGERS = new Set(['owner', 'head_admin', 'admin'])
/** Managers create weekly and one-off schedules; instructors one-offs only (web `creatableKinds`). The server re-checks. */
export const creatableKinds = (role: string): ScheduleInput['kind'][] => (MANAGERS.has(role) ? ['recurring', 'one_off'] : ['one_off'])

export type Draft = {
  title: string
  kind: ScheduleInput['kind']
  audience: ScheduleInput['audience']
  groupId: string | null
  levelId: string | null
  trackId: string | null
  mandatory: boolean
  location: string
  /** Weekly: weekday + times; one-off: date + times. */
  items: { weekday: number; date: string; startsAt: string; endsAt: string }[]
}

export function draftFrom(s: StartableSchedule | null, kind: ScheduleInput['kind'], today: string): Draft {
  if (!s) {
    return { title: '', kind, audience: 'group', groupId: null, levelId: null, trackId: null, mandatory: true, location: '',
      items: [{ weekday: 1, date: today, startsAt: '10:00', endsAt: '11:00' }] }
  }
  return {
    title: s.title, kind: s.kind, audience: s.audience, groupId: s.group_id ?? null,
    levelId: s.audience === 'group' ? null : s.level_id ?? null, trackId: s.audience === 'program' ? s.track_id ?? null : null,
    mandatory: s.mandatory, location: s.location ?? '',
    items: s.kind === 'recurring'
      ? s.slots.map((slot) => ({ weekday: slot.weekday, date: today, startsAt: hm(slot.starts_at), endsAt: hm(slot.ends_at) }))
      : s.meetings.map((m) => ({ weekday: 1, date: m.occurs_on, startsAt: hm(m.starts_at), endsAt: hm(m.ends_at) })),
  }
}

/** The first problem a submit would hit, mirroring the web form's rules (the server decides). */
export function draftProblem(d: Draft): string | null {
  const title = d.title.trim()
  if (title.length < 2) return 'Enter a name of at least 2 characters.'
  if (title.length > 100) return 'Keep the name to 100 characters or fewer.'
  if (d.location.trim().length > 120) return 'Keep the location to 120 characters or fewer.'
  if (d.audience === 'group' && !d.groupId) return 'Choose a group.'
  if (d.audience !== 'group' && !d.levelId) return 'Choose a grade.'
  if (d.audience === 'program' && !d.trackId) return 'Choose a track.'
  if (!d.items.length) return d.kind === 'recurring' ? 'Add at least one weekly slot.' : 'Add at least one session.'
  if (d.items.some((i) => i.startsAt >= i.endsAt)) return 'End time must be after the start time.'
  const keys = d.items.map((i) => `${d.kind === 'recurring' ? i.weekday : i.date}@${i.startsAt}`)
  if (new Set(keys).size !== keys.length) return d.kind === 'recurring' ? 'Another slot already starts at this time on this day.' : 'Another session already starts at this time on this date.'
  return null
}

export function inputFrom(d: Draft): ScheduleInput {
  return {
    title: d.title.trim(), kind: d.kind, audience: d.audience,
    group_id: d.audience === 'group' ? d.groupId : null,
    level_id: d.audience === 'group' ? null : d.levelId,
    track_id: d.audience === 'program' ? d.trackId : null,
    mandatory: d.mandatory, location: d.location.trim() || null,
    slots: d.kind === 'recurring' ? d.items.map((i) => ({ weekday: i.weekday, starts_at: i.startsAt, ends_at: i.endsAt })) : [],
    meetings: d.kind === 'one_off' ? d.items.map((i) => ({ date: i.date, starts_at: i.startsAt, ends_at: i.endsAt })) : [],
  }
}

/** Quarter-hour times for the time menus, 06:00–23:45. */
export const TIMES = Array.from({ length: 72 }, (_, i) => {
  const minutes = 6 * 60 + i * 15
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
})
