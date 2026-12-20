import {
  ANNOUNCEMENT_RECORD_KINDS,
  CONCERN_LINK_KINDS,
  CONCERN_RECORD_KINDS,
  NOTE_RECORD_KINDS,
  type AnnouncementRecord,
  type AnnouncementRecordKind,
  type AssessmentKind,
  type ConcernLinkKind,
  type ConcernLinkRecord,
  type ConcernRecord,
  type ConcernRecordKind,
  type NormalizedRecord,
  type NoteRecord,
  type NoteRecordKind,
  type RecordKind,
} from './contract.ts'

const ANNOUNCEMENT_KIND_SET = new Set<string>(ANNOUNCEMENT_RECORD_KINDS)
const CONCERN_LINK_KIND_SET = new Set<string>(CONCERN_LINK_KINDS)
const CONCERN_RECORD_KIND_SET = new Set<string>(CONCERN_RECORD_KINDS)
const NOTE_RECORD_KIND_SET = new Set<string>(NOTE_RECORD_KINDS)

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function optionalString(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

function optionalAssessment(value: unknown): AssessmentKind | null {
  return value === 'assignment' || value === 'exam' ? value : null
}

function normalizeRecord<K extends RecordKind>(
  raw: unknown,
  allowedKinds: ReadonlySet<string>,
  options: { allowPending: boolean },
): NormalizedRecord<K> | null {
  if (!isPlainObject(raw)) return null
  const kind = typeof raw.kind === 'string' && allowedKinds.has(raw.kind) ? (raw.kind as K) : null
  const id = optionalString(raw.id)
  if (!kind || !id) return null

  const label = raw.label === null ? null : optionalString(raw.label)
  if (label === null) {
    return {
      kind,
      id,
      label: null,
      info: null,
      level: null,
      at: null,
      destination: null,
      artwork: null,
      artworkColor: null,
      pending: false,
      assessment: null,
      student: null,
    }
  }

  return {
    kind,
    id,
    label,
    info: optionalString(raw.info),
    level: optionalString(raw.level),
    at: optionalString(raw.at),
    destination: optionalString(raw.destination),
    artwork: optionalString(raw.artwork),
    artworkColor: optionalString(raw.artworkColor ?? raw.artwork_color),
    pending: options.allowPending ? raw.pending === true : false,
    assessment: optionalAssessment(raw.assessment),
    student: optionalString(raw.student),
  }
}

export function adaptAnnouncementRecord(raw: unknown): AnnouncementRecord | null {
  return normalizeRecord<AnnouncementRecordKind>(raw, ANNOUNCEMENT_KIND_SET, { allowPending: true })
}

export function adaptAnnouncementRecords(rawList: unknown): AnnouncementRecord[] {
  if (!Array.isArray(rawList)) return []
  const out: AnnouncementRecord[] = []
  for (const item of rawList) {
    const adapted = adaptAnnouncementRecord(item)
    if (adapted) out.push(adapted)
  }
  return out
}

export function adaptConcernLinkRecord(raw: unknown): ConcernLinkRecord | null {
  return normalizeRecord<ConcernLinkKind>(raw, CONCERN_LINK_KIND_SET, { allowPending: false })
}

export function adaptConcernLinkRecords(rawList: unknown): ConcernLinkRecord[] {
  if (!Array.isArray(rawList)) return []
  const out: ConcernLinkRecord[] = []
  for (const item of rawList) {
    const adapted = adaptConcernLinkRecord(item)
    if (adapted) out.push(adapted)
  }
  return out
}

export function adaptConcernRecord(raw: unknown): ConcernRecord | null {
  return normalizeRecord<ConcernRecordKind>(raw, CONCERN_RECORD_KIND_SET, { allowPending: false })
}

export function adaptConcernRecords(rawList: unknown): ConcernRecord[] {
  if (!Array.isArray(rawList)) return []
  const out: ConcernRecord[] = []
  for (const item of rawList) {
    const adapted = adaptConcernRecord(item)
    if (adapted) out.push(adapted)
  }
  return out
}

/** A note attachment or note record-search row; other kinds (students, groups, schedules) are dropped. */
export function adaptNoteRecord(raw: unknown): NoteRecord | null {
  return normalizeRecord<NoteRecordKind>(raw, NOTE_RECORD_KIND_SET, { allowPending: false })
}

export function adaptNoteRecords(rawList: unknown): NoteRecord[] {
  if (!Array.isArray(rawList)) return []
  const out: NoteRecord[] = []
  for (const item of rawList) {
    const adapted = adaptNoteRecord(item)
    if (adapted) out.push(adapted)
  }
  return out
}
