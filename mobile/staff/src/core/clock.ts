/**
 * The account's time format (Settings → Time format, `preferences.time_format` from `GET /api/v1/account`) for every
 * time label in the app. The app shell sets it from the account before rendering, so labels computed in plain
 * functions follow it too. Until the account loads, labels use 24-hour, the server's default.
 * Values sent to the server or held in editors stay `HH:MM`; only what is shown goes through here.
 */
export type TimeFormat = '12h' | '24h'

let current: TimeFormat = '24h'

export function setTimeFormat(format: TimeFormat | null | undefined) {
  current = format ?? '24h'
}

export const timeFormat = (): TimeFormat => current

/** `Intl` options that add the hour and minute in the account's format to `options` (a date, a time zone). */
export function withClock(options: Intl.DateTimeFormatOptions = {}): Intl.DateTimeFormatOptions {
  return current === '12h'
    ? { ...options, hour: 'numeric', minute: '2-digit', hourCycle: 'h12' }
    : { ...options, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }
}

/** Fixed English locale so both formats read the same everywhere ("16:30", "4:30 PM"). */
const LOCALE = 'en-US'

/** An instant's time of day, in `timeZone` (else the device's): "16:30" or "4:30 PM". */
export function clockTime(at: Date | string, timeZone?: string | null): string {
  const date = typeof at === 'string' ? new Date(at) : at
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString(LOCALE, withClock(timeZone ? { timeZone } : {}))
}

/** An instant's date and time, e.g. `{ day: 'numeric', month: 'short' }` → "Dec 13, 16:30" / "Dec 13, 4:30 PM". */
export function clockDateTime(at: Date | string, date: Intl.DateTimeFormatOptions, timeZone?: string | null): string {
  const value = typeof at === 'string' ? new Date(at) : at
  if (Number.isNaN(value.getTime())) return ''
  return value.toLocaleString(LOCALE, withClock({ ...date, ...(timeZone ? { timeZone } : {}) }))
}

type Wall = Readonly<{ hours: number; minutes: string }>

const parseWall = (value: string): Wall | null => {
  const match = /^(\d{1,2}):(\d{2})/.exec(value)
  return match ? { hours: Number(match[1]), minutes: match[2] } : null
}

const hour12 = (hours: number) => (hours % 12 === 0 ? 12 : hours % 12)
const meridiem = (hours: number) => (hours < 12 ? 'AM' : 'PM')

/**
 * A wall time ("16:05" or "16:05:00", no time zone) as shown: "16:05" or "4:05 PM". `compact` (tight lists like the
 * agenda) drops whole-hour minutes in 12-hour: "4pm", "5:30pm"; 24-hour is unchanged.
 */
export function wallClock(value: string, { compact = false }: { compact?: boolean } = {}): string {
  const wall = parseWall(value)
  if (!wall) return value
  const { hours, minutes } = wall
  if (current === '24h') return `${String(hours).padStart(2, '0')}:${minutes}`
  if (compact) return `${hour12(hours)}${minutes === '00' ? '' : `:${minutes}`}${meridiem(hours).toLowerCase()}`
  return `${hour12(hours)}:${minutes} ${meridiem(hours)}`
}

/** A wall-time range; in 12-hour a shared AM/PM is written once: "18:00–19:30", "6:00–7:30 PM", "11:30 AM–1:00 PM". */
export function wallRange(start: string, end: string): string {
  const a = parseWall(start)
  const b = parseWall(end)
  if (current === '12h' && a && b && meridiem(a.hours) === meridiem(b.hours)) {
    return `${hour12(a.hours)}:${a.minutes}–${wallClock(end)}`
  }
  return `${wallClock(start)}–${wallClock(end)}`
}
