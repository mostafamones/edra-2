// Pure presentation and form rules for Students. Validation mirrors the web (web/src/lib/phone.ts and the record
// form); the server decides.
import type { HistoricalRecord } from '../records/contract.ts'
import type { Group, GroupsPage } from '../teaching/contract.ts'
import type {
  AssessmentHistoryItem, DirectoryRow, LessonAccessState, LessonAccessStatus, ParentReport, Participation, ReportActivity, ReportStatus, StudentInput, StudentRecord,
} from './contract.ts'

export const PARTICIPATION: Record<Participation, string> = { in_person: 'In person', online_only: 'Online only' }
export const STATUS_LABEL: Record<ReportStatus, string> = { present: 'Present', late: 'Late', absent: 'Absent', excused: 'Excused' }
export const ACCESS_LABEL: Record<LessonAccessStatus, string> = { active: 'Active', expired: 'Expired', locked: 'Locked', revoked: 'Revoked' }

export const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => [...part][0] ?? '').join('').toUpperCase()

/** "Grade 10 · Group A" (the group names the track), or "Grade 10 · Science" without a group. */
export function placementLine(row: Pick<DirectoryRow, 'level_name' | 'track_name' | 'group_name'>): string {
  return (row.group_name ? [row.level_name, row.group_name] : [row.level_name, row.track_name]).filter(Boolean).join(' · ')
}

/** The profile's second line: participation and the current code while the academy uses codes. */
export function identityLine(record: Pick<StudentRecord, 'participation_type' | 'student_codes'>): string {
  return [PARTICIPATION[record.participation_type] ?? record.participation_type, record.student_codes.enabled ? record.student_codes.code : null]
    .filter(Boolean).join(' · ')
}

/** Arabic-Indic and Persian digits as ASCII. */
export const westernDigits = (value: string) =>
  value.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0))

/** The web rule: an Egyptian mobile as +201XXXXXXXXX, or null. */
export function normalizePhone(value: string): string | null {
  let national = westernDigits(value).trim().replace(/[\s().-]/g, '')
  if (national.startsWith('0020')) national = national.slice(4)
  else if (national.startsWith('+20')) national = national.slice(3)
  else if (national.startsWith('20')) national = national.slice(2)
  if (national.startsWith('0')) national = national.slice(1)
  const normalized = `+20${national}`
  return /^\+201[0125]\d{8}$/.test(normalized) ? normalized : null
}

/** +201012345678 → 010 1234 5678 for display; anything else unchanged. */
export function domesticPhone(value: string): string {
  const match = /^\+20(1\d)(\d{4})(\d{4})$/.exec(value)
  return match ? `0${match[1]} ${match[2]} ${match[3]}` : value
}

/** The web group rule: same level, and level-wide or the record's track. */
export const isGroupCompatible = (group: Pick<Group, 'level_id' | 'track_id'>, levelId: string | null, trackId: string | null) =>
  !!levelId && group.level_id === levelId && (group.track_id === null || group.track_id === trackId)

export type StudentDraft = {
  fullName: string
  studentPhone: string
  parentPhone: string
  participation: Participation
  levelId: string | null
  trackId: string | null
  groupId: string | null
}

export const EMPTY_DRAFT: StudentDraft = Object.freeze({ fullName: '', studentPhone: '', parentPhone: '', participation: 'in_person', levelId: null, trackId: null, groupId: null })

export function draftFrom(record: StudentRecord): StudentDraft {
  return {
    fullName: record.full_name, studentPhone: domesticPhone(record.student_phone), parentPhone: domesticPhone(record.parent_phone),
    participation: record.participation_type, levelId: record.level_id, trackId: record.track_id, groupId: record.primary_group_id,
  }
}

export type DraftField = 'fullName' | 'studentPhone' | 'parentPhone' | 'levelId' | 'trackId' | 'groupId'

/** Field problems before sending (the web messages); the server rechecks. */
export function draftProblems(draft: StudentDraft, structure: Pick<GroupsPage, 'tracks'> | null): Partial<Record<DraftField, string>> {
  const problems: Partial<Record<DraftField, string>> = {}
  const name = draft.fullName.trim()
  if (!name) problems.fullName = 'Enter the student’s name.'
  else if (name.length > 200) problems.fullName = 'Keep the name to 200 characters or fewer.'
  if (!draft.studentPhone.trim()) problems.studentPhone = 'Phone number is required'
  else if (!normalizePhone(draft.studentPhone)) problems.studentPhone = 'Enter a valid Egyptian mobile number'
  if (!draft.parentPhone.trim()) problems.parentPhone = 'Phone number is required'
  else if (!normalizePhone(draft.parentPhone)) problems.parentPhone = 'Enter a valid Egyptian mobile number'
  if (!draft.levelId) problems.levelId = 'Choose a grade.'
  else if (!draft.trackId && structure?.tracks.some((t) => t.level_id === draft.levelId)) problems.trackId = 'Choose a track.'
  return problems
}

/**
 * The request body. A new online-only student is created without a group (the form hides it); an edit keeps the
 * record's group as it is, since participation and group are independent and the form never clears a group itself.
 */
export function inputFrom(draft: StudentDraft, academicYearId: string, editing: boolean): StudentInput {
  return {
    academic_year_id: academicYearId,
    full_name: draft.fullName.trim(),
    student_phone: normalizePhone(draft.studentPhone) ?? draft.studentPhone.trim(),
    parent_phone: normalizePhone(draft.parentPhone) ?? draft.parentPhone.trim(),
    level_id: draft.levelId ?? '',
    track_id: draft.trackId,
    primary_group_id: !editing && draft.participation === 'online_only' ? null : draft.groupId,
    participation_type: draft.participation,
  }
}

/** Server field errors (`details.fields`, camel keys snake-cased) as draft fields. */
export function fieldErrors(details: unknown): Partial<Record<DraftField, string>> {
  const fields = (details as { fields?: Record<string, unknown> } | null | undefined)?.fields
  if (!fields || typeof fields !== 'object') return {}
  const map: Record<string, DraftField> = {
    full_name: 'fullName', student_phone: 'studentPhone', parent_phone: 'parentPhone', level_id: 'levelId', track_id: 'trackId', primary_group_id: 'groupId',
  }
  const out: Partial<Record<DraftField, string>> = {}
  for (const [key, value] of Object.entries(fields)) {
    const field = map[key]
    const message = Array.isArray(value) ? value[0] : value
    if (field && typeof message === 'string') out[field] = message
  }
  return out
}

export type ActivityRow = { key: string; icon: string; title: string; detail: string; figure: string; tone: 'good' | 'warn' | 'bad' | 'muted' }

const STATUS_TONE: Record<ReportStatus, ActivityRow['tone']> = { present: 'good', late: 'warn', absent: 'bad', excused: 'muted' }

/** Latest activity rows (attendance, replacement attendance, announced results), newest first as served. */
export function activityRows(latest: readonly ReportActivity[], formatDate: (iso: string) => string, limit = 6): ActivityRow[] {
  return latest.slice(0, limit).map((item) => {
    if (item.kind === 'attendance') {
      return { key: `a:${item.id}`, icon: 'calendar-clock', title: item.title, detail: `${formatDate(item.date)} · Session`, figure: STATUS_LABEL[item.status], tone: STATUS_TONE[item.status] }
    }
    if (item.kind === 'recovery') {
      return { key: `r:${item.id}`, icon: 'repeat', title: item.title, detail: `${formatDate(item.date)} · Replacement`, figure: `${item.lessons} ${item.lessons === 1 ? 'lesson' : 'lessons'}`, tone: 'good' }
    }
    return {
      key: `x:${item.type}:${item.id}`, icon: item.type === 'exam' ? 'graduation-cap' : 'file-edit', title: item.title,
      detail: `${formatDate(item.announced_at)} · ${item.type === 'exam' ? 'Exam' : 'Assignment'}${item.corrected ? ' · Corrected' : ''}`,
      figure: `${formatScore(item.score)} / ${formatScore(item.max_score)}`, tone: item.percent >= 50 ? 'good' : 'bad',
    }
  })
}

export const formatScore = (value: number) => (Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/0+$/, '').replace(/\.$/, ''))

export type YearStats = {
  attendance: { rate: number; attended: number; counted: number } | null
  results: { average: number; count: number } | null
  learning: { completed: number; total: number }
}

/** This year's figures from the report: attendance over counted sessions, the mean announced percentage, lessons. */
export function yearStats(report: ParentReport): YearStats {
  const a = report.attendance
  const counted = a ? a.present + a.late + a.absent : 0
  return {
    attendance: a && a.rate !== null && counted ? { rate: Math.round(a.rate), attended: a.present + a.late, counted } : null,
    results: report.results.length
      ? { average: Math.round(report.results.reduce((sum, r) => sum + r.percent, 0) / report.results.length), count: report.results.length }
      : null,
    learning: { completed: report.learning.completed, total: report.learning.total },
  }
}

/** "Until 25 Dec · 14:00", "Ended 10 Dec · 14:00", "No previous access" for a lesson's access state. */
export function accessDetail(access: LessonAccessState, format: (iso: string) => string): string {
  if (access.status === 'active') return access.expires_at ? `Until ${format(access.expires_at)}` : 'Active'
  if (access.status === 'expired') return access.expires_at ? `Ended ${format(access.expires_at)}` : 'Expired'
  if (access.status === 'revoked') return 'Revoked'
  return 'No previous access'
}

export type LessonFilter = 'all' | LessonAccessStatus

export function filterLessons<T extends { title: string; access: LessonAccessState }>(lessons: readonly T[], filter: LessonFilter, search: string): T[] {
  const q = search.trim().toLocaleLowerCase()
  return lessons.filter((l) => (filter === 'all' || l.access.status === filter) && (!q || l.title.toLocaleLowerCase().includes(q)))
}

/** Online access as the web shows it: suspension first, then connection. */
export function onlineAccess(record: Pick<StudentRecord, 'online_account' | 'manually_suspended' | 'archived_at'>): { label: string; tone: 'good' | 'bad' | 'muted' } {
  if (record.manually_suspended) return { label: 'Suspended', tone: 'bad' }
  if (record.archived_at) return { label: 'Suspended by archival', tone: 'muted' }
  if (record.online_account === 'connected') return { label: 'Active', tone: 'good' }
  return { label: 'Not connected', tone: 'muted' }
}

export const yearLabel = (startYear: number) => `${startYear}–${String((startYear + 1) % 100).padStart(2, '0')}`

export type AccessUnit = 'hours' | 'days'
const MAX_HOURS = 2147483647
const HOUR = 3_600_000

/** A staff extension's additional time in hours: a positive whole number of hours or days, or null. */
export function extensionHours(amount: string, unit: AccessUnit): number | null {
  const text = westernDigits(amount).trim()
  if (!/^\d{1,10}$/.test(text)) return null
  const hours = Number(text) * (unit === 'days' ? 24 : 1)
  return hours >= 1 && hours <= MAX_HOURS ? hours : null
}

/**
 * The learning-access rule for an extension: added to the current expiry while access is active, otherwise
 * starting now. Revoked or never-granted access is not extended.
 */
export function extensionPreview(access: LessonAccessState, hours: number, now: Date): { from: 'current' | 'now'; end: Date } | null {
  if ((access.status !== 'active' && access.status !== 'expired') || !access.expires_at) return null
  const current = new Date(access.expires_at).getTime()
  const active = access.status === 'active' && current > now.getTime()
  return { from: active ? 'current' : 'now', end: new Date((active ? current : now.getTime()) + hours * HOUR) }
}

/** A new grant starts its own period of the lesson's published duration from now. */
export const grantPreview = (days: number, now: Date) => new Date(now.getTime() + days * 24 * HOUR)

/** Hours of remaining active access a new grant ending at `end` would remove, or null when it doesn't shorten. */
export function shortenedHours(access: LessonAccessState, end: Date, now: Date): number | null {
  if (access.status !== 'active' || !access.expires_at) return null
  const current = new Date(access.expires_at).getTime()
  if (current <= now.getTime() || current <= end.getTime()) return null
  return Math.round((current - end.getTime()) / HOUR)
}

/** 48 → "2 days", 30 → "1 day 6 hours", 5 → "5 hours". */
export function durationLabel(hours: number): string {
  const days = Math.floor(hours / 24)
  const rest = hours % 24
  const part = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`
  return [days ? part(days, 'day') : null, rest || !days ? part(rest, 'hour') : null].filter(Boolean).join(' ')
}

/** An exact decimal string without trailing zeros ("8.50" → "8.5"); anything else as sent. */
export const decimalText = (value: string) => (/^-?\d+(\.\d+)?$/.test(value) ? value.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '') : value)

/** The web student sheet's work labels (an unknown status reads as its words). */
export const WORK_LABEL: Record<string, string> = {
  expected: 'Awaiting submission', not_received: 'Not submitted', submitted: 'Submitted', late: 'Submitted late',
  in_progress: 'In progress', excused: 'Excused', missing: 'Missing',
}

/**
 * One assessment history row as the web shows it: the work status, private marking and the announced result kept
 * apart (a pending correction never replaces the official result).
 */
export function assessmentHistoryRow(item: AssessmentHistoryItem) {
  const of = (value: string, max: string | null | undefined) => `${decimalText(value)}${max ? ` / ${decimalText(max)}` : ''}`
  return {
    work: item.work ? WORK_LABEL[item.work] ?? item.work.replaceAll('_', ' ') : 'No work recorded',
    marking: item.score === null ? 'Not marked' : `${of(item.score, item.maximum)}${item.complete ? '' : ' · Incomplete'}`,
    announced: item.publication ? of(item.publication.total, item.publication.max_score) : 'Not announced',
    correction: item.publication_state === 'pending_correction',
    /** Absent values ("Not marked", "Not announced") read in the muted color, as every other missing value. */
    markingAbsent: item.score === null,
    announcedAbsent: !item.publication,
  }
}

/** An assessment the profile can open: a history row or an announced result. */
export type StudentAssessmentLink = Readonly<{ kind: 'exam' | 'assignment'; id: string; title: string }>

/**
 * The shared record route for one of this student's assessments: the exam opens with this student's marking
 * (the exam student route), an assignment opens its workspace (which has no per-student route yet).
 */
export function studentAssessmentRecord(link: StudentAssessmentLink, recordId: string): HistoricalRecord {
  return {
    kind: 'result', id: link.id, label: link.title, info: null, level: null, at: null, destination: link.id,
    artwork: null, artworkColor: null, pending: false, assessment: link.kind, student: recordId,
  }
}
