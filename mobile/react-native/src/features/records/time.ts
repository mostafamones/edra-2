export const ACADEMY_TIMEZONE = 'Africa/Cairo'

export function getCairoParts(date: Date): {
  year: number
  month: number
  day: number
  hour: number
  minute: number
} {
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
