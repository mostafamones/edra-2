// Pure rules for Groups: grouping by grade, search, meeting summaries.
import type { Group, GroupMeeting, GroupStudent, Level } from './contract.ts'
import { WEEKDAYS_SHORT } from './format.ts'
import { wallClock, wallRange } from '../../core/clock.ts'

export const groupLabel = (group: Pick<Group, 'name' | 'track_name'>) => (group.track_name ? `${group.name} · ${group.track_name}` : group.name)

/** "Sun, Tue · 09:00–10:15" for weekly slots, "18 Dec · 14:00" for dated meetings; null without meetings. */
export function meetingSummary(meetings: readonly GroupMeeting[]): string | null {
  if (!meetings.length) return null
  const weekly = meetings.filter((m) => m.weekday !== null)
  if (weekly.length) {
    const days = [...new Set(weekly.map((m) => m.weekday!))].sort().map((d) => WEEKDAYS_SHORT[d - 1]).join(', ')
    const times = new Set(weekly.map((m) => wallRange(m.starts_at, m.ends_at)))
    return `${days} · ${times.size === 1 ? [...times][0] : 'Multiple times'}`
  }
  const first = meetings[0]
  return `${shortDate(first.occurs_on!)} · ${wallClock(first.starts_at)}${meetings.length > 1 ? ` · +${meetings.length - 1}` : ''}`
}

/**
 * One line for a group's meetings, by start time with days that share it merged:
 * "Thu, Sat 4:30 PM", "Thu 3:00 PM · Sat 12:00 PM · 4 Sep 10:00 AM"; "" without meetings.
 */
export function meetingLine(meetings: readonly GroupMeeting[]): string {
  const weekly = new Map<string, Set<number>>()
  const dated: GroupMeeting[] = []
  for (const m of meetings) {
    if (m.weekday === null) { dated.push(m); continue }
    const start = m.starts_at.slice(0, 5)
    weekly.set(start, (weekly.get(start) ?? new Set()).add(m.weekday))
  }
  const firstDay = (days: Set<number>) => Math.min(...days)
  const parts = [...weekly].sort(([ta, a], [tb, b]) => firstDay(a) - firstDay(b) || ta.localeCompare(tb))
    .map(([start, days]) => `${[...days].sort().map((d) => WEEKDAYS_SHORT[d - 1]).join(', ')} ${wallClock(start)}`)
  const later = [...dated].sort((x, y) => `${x.occurs_on}${x.starts_at}`.localeCompare(`${y.occurs_on}${y.starts_at}`))
  return [...parts, ...later.map((m) => `${shortDate(m.occurs_on!)} ${wallClock(m.starts_at)}`)].join(' · ')
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const shortDate = (day: string) => `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`

export type GradeSection = Readonly<{ level: Level; groups: Group[]; students: number }>

/** Groups matching the search (name, grade, track) under each grade in the academy's grade order. */
export function gradeSections(groups: readonly Group[], levels: readonly Level[], search: string, grade: string | null): GradeSection[] {
  const term = search.trim().toLowerCase()
  const order = [...levels].sort((a, b) => a.sort_order - b.sort_order)
  // Grades the structure no longer lists still show their groups, after the known ones.
  for (const group of groups) if (!order.some((l) => l.id === group.level_id)) order.push({ id: group.level_id, name: group.level_name, sort_order: Infinity })
  return order
    .filter((level) => !grade || level.id === grade)
    .map((level) => {
      const matching = groups.filter((g) => g.level_id === level.id && `${g.name} ${g.level_name} ${g.track_name ?? ''}`.toLowerCase().includes(term))
      return { level, groups: matching, students: matching.reduce((sum, g) => sum + g.active_students, 0) }
    })
    .filter((section) => section.groups.length > 0)
}

/** Name or student code, case-insensitive. */
export const matchStudent = (student: GroupStudent, search: string) => {
  const term = search.trim().toLowerCase()
  return !term || student.name.toLowerCase().includes(term) || (student.code ?? '').toLowerCase().includes(term)
}

/** "21 of 28" with capacity, or "21 students" when unlimited. */
export const enrollment = (group: Pick<Group, 'active_students' | 'capacity'>) =>
  group.capacity ? `${group.active_students} of ${group.capacity}` : `${group.active_students} ${group.active_students === 1 ? 'student' : 'students'}`
