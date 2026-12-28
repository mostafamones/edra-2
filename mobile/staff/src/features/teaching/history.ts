// Pure rules for History: academy-day grouping, date presets, row text.
import { academyNow, addDays, agendaTitle, type Day } from './calendar.ts'
import type { PastSession } from './contract.ts'
import { shortDate } from './groups.ts'
import type { HistoryFilter } from './models.ts'
import { wallRange } from '../../core/clock.ts'

export type DatePreset = 'any' | 'week' | 'month' | 'thisMonth'
export const DATE_PRESETS: Record<DatePreset, string> = { any: 'Any date', week: 'Last 7 days', month: 'Last 30 days', thisMonth: 'This month' }

/** Inclusive academy-day bounds of a preset. */
export function presetRange(preset: DatePreset, today: Day): Pick<HistoryFilter, 'from' | 'to'> {
  if (preset === 'week') return { from: addDays(today, -6), to: today }
  if (preset === 'month') return { from: addDays(today, -29), to: today }
  if (preset === 'thisMonth') return { from: `${today.slice(0, 7)}-01`, to: today }
  return { from: null, to: null }
}

export type HistoryDay = Readonly<{ day: Day; title: string; sessions: PastSession[] }>

/** Sessions under their academy-local start day, newest day first (the server already orders newest first). */
export function historyDays(sessions: readonly PastSession[], timeZone: string, today: Day): HistoryDay[] {
  const days = new Map<Day, PastSession[]>()
  for (const session of sessions) {
    const day = academyNow(timeZone, new Date(session.started_at)).day
    const list = days.get(day) ?? days.set(day, []).get(day)!
    list.push(session)
  }
  return [...days.entries()].map(([day, list]) => ({ day, title: day.slice(0, 4) === today.slice(0, 4) ? agendaTitle(day, today) : `${shortDate(day)} ${day.slice(0, 4)}`, sessions: list }))
}

/** "09:02–10:30" in academy time. */
export const sessionTimes = (s: Pick<PastSession, 'started_at' | 'ended_at'>, timeZone: string) =>
  wallRange(academyNow(timeZone, new Date(s.started_at)).time, academyNow(timeZone, new Date(s.ended_at)).time)

/** "21/28" attended of the roster, or the roster size on an older server. */
export const attendance = (s: Pick<PastSession, 'attended_count' | 'roster_count'>) =>
  s.attended_count === null ? `${s.roster_count} on roster` : `${s.attended_count}/${s.roster_count}`

/** The spoken form of `attendance`: "21 of 28 attended". */
export const attendanceLabel = (s: Pick<PastSession, 'attended_count' | 'roster_count'>) =>
  s.attended_count === null ? `${s.roster_count} on roster` : `${s.attended_count} of ${s.roster_count} attended`
