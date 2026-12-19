export type AnnouncementRecordKind =
  | 'content_lesson'
  | 'schedule'
  | 'session'
  | 'assignment'
  | 'exam'

export type ConcernLinkKind =
  | 'student'
  | 'group'
  | 'session'
  | 'schedule'
  | 'assignment'
  | 'exam'
  | 'content_lesson'

export type HistoricalRecordKind = 'submission' | 'result'

/** Records an academic note can attach (the notes API filters the shared record search to these). */
export type NoteRecordKind = 'session' | 'assignment' | 'exam' | 'content_lesson'

export type ConcernRecordKind = ConcernLinkKind | HistoricalRecordKind

export type RecordKind = ConcernRecordKind

export type AssessmentKind = 'assignment' | 'exam'

/**
 * Normalized native record shape used across Announcements, Concerns, and shared routing.
 * A `null` label indicates the record is unavailable to the current reader.
 */
export type NormalizedRecord<K extends RecordKind = RecordKind> = Readonly<{
  kind: K
  id: string
  label: string | null
  info: string | null
  level: string | null
  at: string | null
  destination: string | null
  artwork: string | null
  artworkColor: string | null
  pending: boolean
  assessment: AssessmentKind | null
  student: string | null
}>

export type AnnouncementRecord = NormalizedRecord<AnnouncementRecordKind>
export type ConcernLinkRecord = NormalizedRecord<ConcernLinkKind>
export type HistoricalRecord = NormalizedRecord<HistoricalRecordKind>
export type ConcernRecord = NormalizedRecord<ConcernRecordKind>
export type NoteRecord = NormalizedRecord<NoteRecordKind>

export type RecordRef<K extends RecordKind = RecordKind> = Readonly<{
  kind: K
  id: string
}>

export type AnnouncementRecordRef = RecordRef<AnnouncementRecordKind>
export type ConcernLinkRef = RecordRef<ConcernLinkKind>

export const ANNOUNCEMENT_RECORD_KINDS: readonly AnnouncementRecordKind[] = [
  'content_lesson',
  'schedule',
  'session',
  'assignment',
  'exam',
]

export const CONCERN_LINK_KINDS: readonly ConcernLinkKind[] = [
  'student',
  'group',
  'session',
  'schedule',
  'assignment',
  'exam',
  'content_lesson',
]

export const NOTE_RECORD_KINDS: readonly NoteRecordKind[] = ['session', 'assignment', 'exam', 'content_lesson']

export const HISTORICAL_RECORD_KINDS: readonly HistoricalRecordKind[] = ['submission', 'result']

export const CONCERN_RECORD_KINDS: readonly ConcernRecordKind[] = [
  ...CONCERN_LINK_KINDS,
  ...HISTORICAL_RECORD_KINDS,
]

export function recordKey(record: Pick<RecordRef, 'kind' | 'id'>): string {
  return `${record.kind}:${record.id.toLowerCase()}`
}

export function toRecordRef<K extends RecordKind>(
  record: Pick<NormalizedRecord<K>, 'kind' | 'id'>,
): RecordRef<K> {
  return { kind: record.kind, id: record.id }
}

export function isRecordAvailable(record: Pick<NormalizedRecord, 'label'>): boolean {
  return record.label !== null
}
