// Pure presentation helpers for the attendance page and its sheets (no React, no network).
import type { AttendanceSheet, AttendanceStatus } from '../contract.ts'
import type { RosterFilter } from '../detail.ts'
import { statusLabel } from './format.ts'

export const ROSTER_FILTERS: Record<RosterFilter, string> = {
  checkedIn: 'Checked in',
  all: 'All students',
  present: 'Present',
  late: 'Late',
  absent: 'Absent',
  excused: 'Excused',
  unknown: 'Not recorded',
}

/** The tone a status is drawn in; screens map tones to theme colors. */
export type StatusTone = 'accent' | 'warning' | 'danger' | 'info' | 'muted'

export function statusTone(status: AttendanceStatus): StatusTone {
  switch (status) {
    case 'present':
      return 'accent'
    case 'late':
      return 'warning'
    case 'absent':
      return 'danger'
    case 'excused':
      return 'info'
    default:
      return 'muted'
  }
}

/** A status as a roster row shows it: "Not recorded" rather than the picker's "Unknown". */
export function rosterStatus(status: AttendanceStatus) {
  return status === 'unknown' ? 'Not recorded' : statusLabel(status)
}

export type AttendanceStat = Readonly<{ status: AttendanceStatus; label: string; count: number; tone: StatusTone }>

const ORDER = ['present', 'late', 'absent', 'excused', 'unknown'] as const

/** Every status in a fixed order (so the summary never reflows as counts change), with its count. */
export function attendanceStats(counts: AttendanceSheet['counts']): AttendanceStat[] {
  return ORDER.map((status) => ({ status, label: rosterStatus(status), count: counts[status] ?? 0, tone: statusTone(status) }))
}

/** The non-zero counts read as one line ("3 present, 1 late"), or "No students". */
export function countsSentence(counts: AttendanceSheet['counts']) {
  const parts = attendanceStats(counts).filter((s) => s.count > 0).map((s) => `${s.count} ${s.label.toLowerCase()}`)
  return parts.join(', ') || 'No students'
}

/** Present and late students out of the roster: the headline of the summary card. */
export function checkedInLine(counts: AttendanceSheet['counts']) {
  return `${counts.present + counts.late} of ${counts.total} checked in`
}

/** Fractions of the roster per status for the summary bar; empty when the roster is. */
export function statusShares(counts: AttendanceSheet['counts']): { status: AttendanceStatus; share: number; tone: StatusTone }[] {
  if (counts.total <= 0) return []
  return attendanceStats(counts).filter((s) => s.count > 0).map((s) => ({ status: s.status, share: s.count / counts.total, tone: s.tone }))
}

export function rosterEmptyMessage(filter: RosterFilter, rosterSize: number) {
  if (rosterSize === 0) return 'No students on this roster'
  if (filter === 'checkedIn') return 'No students checked in yet'
  if (filter === 'unknown') return 'Every student is recorded'
  return `No students marked ${ROSTER_FILTERS[filter]}`
}

/** Which corners and borders a row draws so consecutive list rows read as one grouped tile. */
export function tileEdges(index: number, count: number) {
  return { first: index === 0, last: index === count - 1 }
}

/** Up to two initials for a name's avatar ("Mona Adel Hassan" → "MH"); "?" for an empty name. */
export function initials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return '?'
  const first = Array.from(words[0]!)[0] ?? ''
  const last = words.length > 1 ? (Array.from(words[words.length - 1]!)[0] ?? '') : ''
  return (first + last).toUpperCase()
}
