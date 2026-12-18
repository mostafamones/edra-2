export const ACADEMY_TIMEZONE = 'Africa/Cairo'

export type CairoDateTimeParts = {
  date: string // YYYY-MM-DD
  time: string // HH:MM
}

function getCairoParts(date: Date): { year: number; month: number; day: number; hour: number; minute: number } {
  try {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: ACADEMY_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
    const parts = fmt.formatToParts(date)
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? '0')
    return {
      year: get('year'),
      month: get('month'),
      day: get('day'),
      hour: get('hour') % 24,
      minute: get('minute'),
    }
  } catch {
    // Fallback to UTC+2 if Intl timezone data is unavailable.
    const shifted = new Date(date.getTime() + 2 * 60 * 60 * 1000)
    return {
      year: shifted.getUTCFullYear(),
      month: shifted.getUTCMonth() + 1,
      day: shifted.getUTCDate(),
      hour: shifted.getUTCHours(),
      minute: shifted.getUTCMinutes(),
    }
  }
}

const pad2 = (n: number) => String(n).padStart(2, '0')

export function isoToCairoInputs(iso: string): CairoDateTimeParts {
  const parsed = new Date(iso)
  if (Number.isNaN(parsed.getTime())) return defaultCairoInputs()
  const p = getCairoParts(parsed)
  return {
    date: `${p.year}-${pad2(p.month)}-${pad2(p.day)}`,
    time: `${pad2(p.hour)}:${pad2(p.minute)}`,
  }
}

export function defaultCairoInputs(now: Date = new Date()): CairoDateTimeParts {
  const future = new Date(now.getTime() + 60 * 60 * 1000)
  const p = getCairoParts(future)
  return {
    date: `${p.year}-${pad2(p.month)}-${pad2(p.day)}`,
    time: `${pad2(p.hour)}:${pad2(p.minute)}`,
  }
}

/**
 * Converts a `YYYY-MM-DD` + `HH:MM` wall-clock time in Africa/Cairo into an ISO-8601 UTC instant.
 * Returns null if the date or time is invalid.
 */
export function parseCairoInputToIso(dateStr: string, timeStr: string): string | null {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim())
  const timeMatch = /^(\d{2}):(\d{2})$/.exec(timeStr.trim())
  if (!dateMatch || !timeMatch) return null

  const year = Number(dateMatch[1])
  const month = Number(dateMatch[2])
  const day = Number(dateMatch[3])
  const hour = Number(timeMatch[1])
  const minute = Number(timeMatch[2])

  if (month < 1 || month > 12 || day < 1 || day > 31 || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return null
  }

  // Verify calendar validity (e.g. reject Feb 30).
  const check = new Date(Date.UTC(year, month - 1, day, hour, minute, 0, 0))
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null
  }

  // Iteratively refine UTC instant so that getCairoParts(instant) matches the requested wall-clock time.
  let guess = Date.UTC(year, month - 1, day, hour, minute, 0, 0) - 2 * 60 * 60 * 1000
  for (let i = 0; i < 3; i++) {
    const p = getCairoParts(new Date(guess))
    const actualAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, 0, 0)
    const targetAsUtc = Date.UTC(year, month - 1, day, hour, minute, 0, 0)
    const diff = targetAsUtc - actualAsUtc
    if (diff === 0) break
    guess += diff
  }

  const finalParts = getCairoParts(new Date(guess))
  if (
    finalParts.year !== year ||
    finalParts.month !== month ||
    finalParts.day !== day ||
    finalParts.hour !== hour ||
    finalParts.minute !== minute
  ) {
    return null
  }

  return new Date(guess).toISOString()
}

export type ScheduleValidation =
  | { ok: true; iso: string }
  | { ok: false; message: string }

export function validateCairoSchedule(dateStr: string, timeStr: string, now: Date = new Date()): ScheduleValidation {
  const iso = parseCairoInputToIso(dateStr, timeStr)
  if (!iso) {
    return { ok: false, message: 'Enter a valid date (YYYY-MM-DD) and time (HH:MM) in Cairo time.' }
  }
  const targetMs = Date.parse(iso)
  const minMs = now.getTime() + 60 * 1000
  const maxMs = now.getTime() + 365 * 24 * 60 * 60 * 1000
  if (targetMs < minMs) {
    return { ok: false, message: 'Scheduled time must be at least 1 minute in the future.' }
  }
  if (targetMs > maxMs) {
    return { ok: false, message: 'Scheduled time must be within 1 year.' }
  }
  return { ok: true, iso }
}

export function formatCairoDateTime(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  try {
    return new Intl.DateTimeFormat(undefined, {
      timeZone: ACADEMY_TIMEZONE,
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(d)
  } catch {
    const p = getCairoParts(d)
    return `${p.year}-${pad2(p.month)}-${pad2(p.day)} ${pad2(p.hour)}:${pad2(p.minute)}`
  }
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  try {
    return new Intl.DateTimeFormat(undefined, {
      timeZone: ACADEMY_TIMEZONE,
      month: 'short',
      day: 'numeric',
    }).format(d)
  } catch {
    const p = getCairoParts(d)
    return `${pad2(p.month)}/${pad2(p.day)}`
  }
}
