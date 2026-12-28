// Pure calendar rules for Teaching. Days are academy-local ISO dates (`YYYY-MM-DD`); arithmetic runs on UTC dates
// so the device's own zone never shifts a day. Weeks start on Monday, as in the approved Teaching reference.
import type { LiveSession, StartableSchedule } from '../sessions/contract.ts'

export type Day = string

const parse = (day: Day) => {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d))
}
const format = (date: Date): Day => date.toISOString().slice(0, 10)

export const addDays = (day: Day, count: number): Day => {
  const date = parse(day)
  date.setUTCDate(date.getUTCDate() + count)
  return format(date)
}

/** ISO weekday: Monday 1 … Sunday 7 (the schedules contract's `weekday`). */
export const isoWeekday = (day: Day) => ((parse(day).getUTCDay() + 6) % 7) + 1

export const weekStart = (day: Day): Day => addDays(day, 1 - isoWeekday(day))

export const week = (day: Day): Day[] => Array.from({ length: 7 }, (_, i) => addDays(weekStart(day), i))

/** Whole Monday-start weeks covering the month of `day`. */
export function monthWeeks(day: Day): Day[][] {
  const first = `${day.slice(0, 7)}-01`
  const last = addDays(addMonths(first, 1), -1)
  const weeks: Day[][] = []
  for (let start = weekStart(first); start <= last; start = addDays(start, 7)) weeks.push(week(start))
  return weeks
}

/** The same day of the month `delta` months away, clamped to that month's length. */
export function addMonths(day: Day, delta: number): Day {
  const date = parse(day)
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + delta, 1))
  const length = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate()
  target.setUTCDate(Math.min(date.getUTCDate(), length))
  return format(target)
}

export const sameMonth = (a: Day, b: Day) => a.slice(0, 7) === b.slice(0, 7)

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
export const WEEKDAY_LETTERS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

export const monthLabel = (day: Day) => `${MONTHS[parse(day).getUTCMonth()]} ${parse(day).getUTCFullYear()}`
export const dayNumber = (day: Day) => parse(day).getUTCDate()
/** "Sunday 13 December 2026" for assistive technology. */
export const fullDay = (day: Day) => `${WEEKDAYS[isoWeekday(day) - 1]} ${dayNumber(day)} ${MONTHS[parse(day).getUTCMonth()]} ${parse(day).getUTCFullYear()}`
/** "Today, 13 Dec" or "Tue, 15 Dec". */
export function agendaTitle(day: Day, today: Day): string {
  const short = `${dayNumber(day)} ${MONTHS[parse(day).getUTCMonth()].slice(0, 3)}`
  if (day === today) return `Today, ${short}`
  if (day === addDays(today, 1)) return `Tomorrow, ${short}`
  if (day === addDays(today, -1)) return `Yesterday, ${short}`
  return `${WEEKDAY_LETTERS[isoWeekday(day) - 1]}, ${short}`
}

/** The academy's calendar day and wall time now (`HH:MM:SS`). */
export function academyNow(timeZone: string, now: Date): { day: Day; time: string } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(now)
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00'
  return { day: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}:${get('second')}` }
}

/** One planned meeting of a schedule on a day: a recurring slot on its weekday, or a one-off meeting on its date. */
export type Occurrence = Readonly<{ schedule: StartableSchedule; startsAt: string; endsAt: string }>

export function occurrences(schedules: readonly StartableSchedule[], day: Day): Occurrence[] {
  const weekday = isoWeekday(day)
  const items: Occurrence[] = []
  for (const schedule of schedules) {
    if (schedule.kind === 'recurring') {
      for (const slot of schedule.slots) if (slot.weekday === weekday) items.push({ schedule, startsAt: slot.starts_at, endsAt: slot.ends_at })
    } else {
      for (const meeting of schedule.meetings) if (meeting.occurs_on === day) items.push({ schedule, startsAt: meeting.starts_at, endsAt: meeting.ends_at })
    }
  }
  return items.sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.schedule.title.localeCompare(b.schedule.title))
}

/** The staff's name for a schedule's occurrence on an academy-local day, if any. */
export const occurrenceName = (schedule: Pick<StartableSchedule, 'occurrence_names'>, day: Day): string | null =>
  schedule.occurrence_names?.find((item) => item.occurs_on === day)?.name || null

export type AgendaItem =
  /** `at`: the academy wall time it started (`HH:MM:SS`). */
  | Readonly<{ kind: 'live'; session: LiveSession; at: string }>
  /**
   * `startable`: today and not finished, so it opens the start confirmation. `live`: the schedule already has a
   * live session that isn't in the loaded list; confirming joins it (the server never starts a second one).
   */
  | Readonly<{ kind: 'planned'; occurrence: Occurrence; startable: boolean; past: boolean; live: boolean }>

/**
 * The selected day's agenda in time order. Today lists live sessions and planned meetings; a planned meeting
 * whose schedule is live is shown as the live session, never twice. Other days list their planned meetings only:
 * the bearer API has no session history to say what happened on past days.
 */
export function agenda(input: {
  day: Day; today: Day; now: string; timeZone: string; schedules: readonly StartableSchedule[]; live: readonly LiveSession[]
}): AgendaItem[] {
  const { day, today, now, timeZone, schedules, live } = input
  const planned = occurrences(schedules, day)
  if (day !== today) return planned.map((occurrence) => ({ kind: 'planned', occurrence, startable: false, past: day < today, live: false }))
  const shown = new Set(live.map((session) => session.schedule_id).filter(Boolean))
  const items: AgendaItem[] = live.map((session) => ({ kind: 'live', session, at: academyNow(timeZone, new Date(session.started_at)).time }))
  for (const occurrence of planned) {
    if (shown.has(occurrence.schedule.id)) continue
    const isLive = occurrence.schedule.live_session_id !== null
    const past = !isLive && occurrence.endsAt.slice(0, 8) <= now
    items.push({ kind: 'planned', occurrence, startable: !past && (isLive || occurrence.schedule.can_start), past, live: isLive })
  }
  // One timeline: live sessions at their start, planned meetings at theirs.
  const time = (item: AgendaItem) => (item.kind === 'live' ? item.at : item.occurrence.startsAt)
  return items.sort((a, b) => time(a).localeCompare(time(b)))
}

/** Planned meetings per day, for the calendar's dots (at most three are drawn). */
export const meetingCount = (schedules: readonly StartableSchedule[], day: Day) => occurrences(schedules, day).length
