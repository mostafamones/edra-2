import type { NormalizedRecord, RecordKind } from './contract.ts'
import { formatCairoDateTime } from './time.ts'

export function recordIconName(kind: RecordKind): string {
  switch (kind) {
    case 'content_lesson':
      return 'hugeicons-book-open-01'
    case 'schedule':
      return 'hugeicons-calendar-03'
    case 'session':
      return 'hugeicons-clock-01'
    case 'assignment':
      return 'hugeicons-file-edit'
    case 'exam':
      return 'hugeicons-file-01'
    case 'student':
      return 'hugeicons-graduation-cap'
    case 'group':
      return 'hugeicons-user-group'
    case 'submission':
      return 'hugeicons-file-01'
    case 'result':
      return 'hugeicons-checkmark-circle-02'
  }
}

export function recordKindLabel(kind: RecordKind): string {
  switch (kind) {
    case 'content_lesson':
      return 'Lesson'
    case 'schedule':
      return 'Schedule'
    case 'session':
      return 'Session'
    case 'assignment':
      return 'Assignment'
    case 'exam':
      return 'Exam'
    case 'student':
      return 'Student'
    case 'group':
      return 'Group'
    case 'submission':
      return 'Submission'
    case 'result':
      return 'Result'
  }
}

/**
 * Formats optional secondary metadata (`info`, `level`, and Cairo `at` timestamp) without duplicates.
 * Returns `null` for unavailable records (`label === null`).
 */
export function formatRecordMeta(record: NormalizedRecord): string | null {
  if (record.label === null) return null
  const parts: string[] = []
  const pushUnique = (raw: string | null | undefined, checkContained = false) => {
    const val = raw?.trim()
    if (!val) return
    const lower = val.toLowerCase()
    const duplicate = parts.some((existing) => {
      const existingLower = existing.toLowerCase()
      return existingLower === lower || (checkContained && existingLower.includes(lower))
    })
    if (!duplicate) parts.push(val)
  }

  pushUnique(record.info)
  pushUnique(record.level, true)
  pushUnique(formatCairoDateTime(record.at))

  return parts.length > 0 ? parts.join(' · ') : null
}

/** The meta line beside a level badge (chat bubbles): pending state, info that is not the level, and the time. */
export function formatRecordDetail(record: NormalizedRecord, levelName: string | null = record.level): string | null {
  if (record.label === null) return null
  const level = levelName?.trim().toLowerCase() ?? ''
  const info = record.info?.trim()
  const parts = [
    record.pending ? 'Pending release' : null,
    info && info.toLowerCase() !== level && !level.includes(info.toLowerCase()) ? info : null,
    formatCairoDateTime(record.at),
  ].filter((part): part is string => !!part)
  return parts.length ? parts.join(' · ') : null
}

/**
 * Subtitle for compact linked-record strip cards: level when available, or record type
 * for exams/assignments without a uniform audience level. Null when unavailable.
 */
export function recordStripSubtitle(record: NormalizedRecord): string | null {
  if (record.label === null) return null
  const level = record.level?.trim() || null
  if (record.kind === 'exam' || record.kind === 'assignment') {
    return level ?? recordKindLabel(record.kind)
  }
  return level
}

export function recordAccessibilityLabel(
  record: NormalizedRecord,
  options?: { selected?: boolean; linked?: boolean },
): string {
  const kind = recordKindLabel(record.kind)
  if (record.label === null) return `${kind}, Unavailable`
  const parts = [
    kind,
    record.pending ? 'Pending release' : null,
    record.label,
    formatRecordMeta(record),
    options?.linked ? 'Linked to this concern' : null,
    options?.selected ? 'Selected' : null,
  ].filter(Boolean)
  return parts.join(', ')
}
