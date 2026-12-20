// Pure Home presentation rules, kept beside the screen so tests run under plain Node.
import type { LiveSession } from '../sessions/contract.ts'
import type { AttentionKind, Chat, MarkedAssignment, Person, PlannedToday, StaffHome, Watched, Week } from './api.ts'

// --- Academy overview: a port of web `src/modules/home/components/stats.tsx` (same figures, periods and copy).

export type Tone = 'up' | 'down' | 'flat'
export type Stat = Readonly<{ label: string; value: string; change: string | null; tone: Tone; spark: readonly (number | null)[] | null; versus: string }>

/** Present and late over present, late and absent; null when nothing was counted. */
export const rate = (weeks: readonly Pick<Week, 'attended' | 'counted'>[]) => {
  const counted = weeks.reduce((sum, week) => sum + week.counted, 0)
  return counted ? Math.round((weeks.reduce((sum, week) => sum + week.attended, 0) / counted) * 100) : null
}
/** Marked-student weighted average; null when nobody is marked. */
const average = (items: readonly MarkedAssignment[]) => {
  const marked = items.reduce((total, item) => total + item.marked, 0)
  return marked ? Math.round(items.reduce((total, item) => total + item.average * item.marked, 0) / marked) : null
}
const sum = (weeks: readonly Week[], key: 'sessions' | 'added') => weeks.reduce((total, week) => total + week[key], 0)
const tone = (delta: number): Tone => (delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat')
const signed = (delta: number) => `${delta > 0 ? '+' : ''}${delta}`
const WEEKS = 'vs prior 4 weeks'

/** Headline numbers: the last four weeks against the four before, with a twelve-week sparkline. */
export function homeStats(data: StaffHome): Stat[] {
  const weeks = data.attendance
  const last = weeks?.slice(-4) ?? [], before = weeks?.slice(-8, -4) ?? []
  const now = rate(last), then = rate(before)
  const marks = data.assignments, recent = average(marks?.slice(-4) ?? []), earlier = average(marks?.slice(-8, -4) ?? [])
  const stats: Stat[] = []
  if (weeks) {
    stats.push({
      label: 'Attendance · 4 weeks', value: now === null ? '—' : `${now}%`, versus: WEEKS, spark: weeks.map((week) => rate([week])),
      ...(now !== null && then !== null ? { change: `${signed(now - then)} pts`, tone: tone(now - then) } : { change: null, tone: 'flat' as const }),
    })
    const sessions = sum(last, 'sessions') - sum(before, 'sessions')
    stats.push({ label: 'Sessions · 4 weeks', value: String(sum(last, 'sessions')), change: signed(sessions), tone: tone(sessions), spark: weeks.map((week) => week.sessions), versus: WEEKS })
  }
  stats.push({
    label: 'Active students', value: String(data.studentsTotal), versus: WEEKS,
    change: weeks ? `${signed(sum(last, 'added'))} new` : null, tone: weeks ? tone(sum(last, 'added')) : 'flat', spark: weeks?.map((week) => week.added) ?? null,
  })
  if (marks) {
    stats.push({
      label: 'Assignment average', value: recent === null ? '—' : `${recent}%`, versus: 'vs prior 4 assignments', spark: marks.map((item) => item.average),
      ...(recent !== null && earlier !== null ? { change: `${signed(recent - earlier)} pts`, tone: tone(recent - earlier) } : { change: null, tone: 'flat' as const }),
    })
  }
  return stats
}

/**
 * The web tile texture as screen geometry: points across `width` (missing values skipped so the trend spans the
 * tile), y on [0, max] inside the chart's 2 pt top and 6 pt bottom margins.
 */
export function sparkPoints(values: readonly (number | null)[], width: number, height: number): { x: number; y: number }[] {
  const series = values.filter((value): value is number => value !== null)
  if (series.length < 2) return []
  const max = Math.max(...series), min = Math.min(0, ...series)
  const top = 2, bottom = height - 6
  const span = max - min || 1
  return series.map((value, index) => ({ x: (index / (series.length - 1)) * width, y: bottom - ((value - min) / span) * (bottom - top) }))
}

/**
 * d3/recharts `curveMonotoneX` through the points as an SVG path: smooth, never overshooting between weeks.
 * Two points draw a straight line, as d3 does.
 */
export function monotonePath(points: readonly { x: number; y: number }[]): string {
  const n = points.length
  if (n < 2) return ''
  const f = (v: number) => Number(v.toFixed(2))
  if (n === 2) return `M${f(points[0].x)},${f(points[0].y)}L${f(points[1].x)},${f(points[1].y)}`
  const sign = (v: number) => (v < 0 ? -1 : 1)
  const tangents = points.map((p, i) => {
    if (i === 0 || i === n - 1) return 0
    const a = points[i - 1], b = points[i + 1]
    const h0 = p.x - a.x, h1 = b.x - p.x
    const s0 = (p.y - a.y) / (h0 || 1), s1 = (b.y - p.y) / (h1 || 1)
    const q = (s0 * h1 + s1 * h0) / (h0 + h1 || 1)
    return (sign(s0) + sign(s1)) * Math.min(Math.abs(s0), Math.abs(s1), 0.5 * Math.abs(q)) || 0
  })
  const end = (a: { x: number; y: number }, b: { x: number; y: number }, t: number) => {
    const h = b.x - a.x
    return h ? (3 * (b.y - a.y) / h - t) / 2 : t
  }
  tangents[0] = end(points[0], points[1], tangents[1])
  tangents[n - 1] = end(points[n - 2], points[n - 1], tangents[n - 2])
  let d = `M${f(points[0].x)},${f(points[0].y)}`
  for (let i = 1; i < n; i++) {
    const a = points[i - 1], b = points[i]
    const dx = (b.x - a.x) / 3
    d += `C${f(a.x + dx)},${f(a.y + dx * tangents[i - 1])},${f(b.x - dx)},${f(b.y - dx * tangents[i])},${f(b.x)},${f(b.y)}`
  }
  return d
}

// --- Chats: web `inbox.tsx` Entry avatars.

/** A private chat shows only the other person; others show their first two participants. */
export function chatPeople(chat: Chat, userId: string): readonly Person[] {
  return chat.direct ? chat.participants.filter((person) => person.userId !== userId).slice(0, 1) : chat.participants.slice(0, 2)
}

/** "Staff" for the staff room, the other person's name for a private chat (web `concernName`), else the title. */
export function chatName(chat: Chat, userId: string): string {
  if (chat.pinned) return 'Staff'
  return chat.direct ? chat.participants.find((person) => person.userId !== userId)?.name ?? 'Staff' : chat.title
}

/**
 * Home's chat row: the selected academy's chats (its staff room first, as the server lists it) with private chats
 * from the account's other academies merged in by latest activity. A chat listed twice keeps the selected
 * academy's entry.
 */
export function homeChats(current: readonly Chat[], others: readonly Chat[]): readonly Chat[] {
  const seen = new Set(current.map((chat) => chat.id))
  const pinned = current.filter((chat) => chat.pinned)
  const rest = [...current.filter((chat) => !chat.pinned), ...others.filter((chat) => chat.direct && !seen.has(chat.id))]
  return [...pinned, ...rest.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0))]
}

export const initials = (name: string | null) =>
  (name ?? 'Staff').split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase()

export function chatLabel(chat: Chat, userId: string): string {
  const parts = [chatName(chat, userId)]
  if (chat.unread > 0) parts.push(`${chat.unread} unread ${chat.unread === 1 ? 'message' : 'messages'}`)
  if (chat.unreadMentions > 0) parts.push('mentioned')
  return parts.join(', ')
}

// --- Happening now: live sessions, then today's planned schedules that haven't finished and aren't live.

/** The academy's wall-clock time (`HH:MM:SS`), as `staff_home` reports today's times. */
export function wallTime(now: Date, timeZone = 'Africa/Cairo'): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(now)
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '00'
  return `${get('hour')}:${get('minute')}:${get('second')}`
}

export function upcoming(today: readonly PlannedToday[], live: readonly LiveSession[], now: string): PlannedToday[] {
  const running = new Set(live.map((session) => session.schedule_id).filter(Boolean))
  return today.filter((item) => !running.has(item.id) && item.endsAt.slice(0, 8) > now)
}

/** `HH:MM` from a wall time. */
export const clock = (time: string) => time.slice(0, 5)

// --- Needs attention and Students to watch (web `alerts.tsx` and `watch.tsx`).

export const ATTENTION_LABELS: Record<AttentionKind, string> = {
  attendance: 'Finalize attendance',
  review: 'Lesson awaiting publication',
  assignment: 'Online assignment submissions to mark',
}

export type WatchRow = Readonly<{ student: Watched; reason: 'Falling' | 'Low average'; figure: string }>

/** Falling first (largest decline), then low averages (lowest first) not already listed, up to `limit` rows. */
export function watchRows(students: readonly Watched[], limit = 6): WatchRow[] {
  const falling = students.filter((s) => s.change !== null && s.change < 0).sort((a, b) => a.change! - b.change! || a.score - b.score)
  const shown = new Set(falling.map((s) => s.id))
  const low = students.filter((s) => s.score < 50 && !shown.has(s.id)).sort((a, b) => a.score - b.score)
  return [
    ...falling.map((student) => ({ student, reason: 'Falling' as const, figure: `${Math.round(student.change!)} pts` })),
    ...low.map((student) => ({ student, reason: 'Low average' as const, figure: `${Math.round(student.score)}%` })),
  ].slice(0, limit)
}

/** "Showing 8 of 12" only when the server listed fewer tasks than it counted. */
export const attentionFooter = (data: StaffHome) => (data.attentionCount > data.attention.length ? `Showing ${data.attention.length} of ${data.attentionCount}` : null)
