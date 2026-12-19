import type { ApiClient } from '../../core/api.ts'
import type { AcademyContext, AccountScope } from '../../core/ownership.ts'
import type { NormalizedRecord, NoteRecord, NoteRecordKind } from '../records/contract.ts'

/**
 * The staff academic notes API (web `docs/api/notes.openapi.yaml`): immutable notes about one annual student record
 * or one session. The server rechecks membership, tenant and the open year on every request.
 */
export type NoteDeps = Readonly<{
  api: Pick<ApiClient, 'get' | 'post'>
  context: AcademyContext
  scope: AccountScope
  isCurrent: (c: AcademyContext) => boolean
  onUnauthenticated: () => void
  onForbidden: () => void
  newId: () => string
}>

export const NOTE_BODY_MAX = 5000
export const NOTE_RECORDS_MAX = 10
export const NOTES_PAGE = 10
export const NOTE_STUDENTS_PAGE = 30
export const NOTE_SEARCH_MAX = 100

/** History sources: a student's notes, a session's notes (whole-class and attaching), or notes attaching a record. */
export type NoteHistoryKind = 'student' | 'session' | 'exam' | 'assignment' | 'content_lesson'
export type NoteHistorySource = Readonly<{ kind: NoteHistoryKind; id: string }>

/** An active open-year student a note can be about (`GET .../notes/students`). */
export type NoteStudent = Readonly<{
  id: string
  label: string
  level: string
  groupName: string | null
  code: string | null
}>

/** A session a whole-class note is about; title, time and location come from the screen that opened it. */
export type NoteSession = Readonly<{
  id: string
  title: string
  startedAt: string | null
  location: string | null
}>

/** A note as staff read it. Records are frozen titles resolved for the reader (`label: null` = unavailable). */
export type StaffNote = Readonly<{
  id: string
  body: string
  author: string
  created: string
  /** The student's name, or "Whole class" for a session note. */
  subject: string
  shareStudent: boolean
  shareParent: boolean
  records: readonly NormalizedRecord[]
}>

/**
 * What a screen supplies when it starts a note. A student is resolved by id on the server (only its id is
 * trusted); the name is shown meanwhile. Records are an optional prefilled activity, never a share.
 */
export type NoteSeed =
  | Readonly<{ kind: 'student'; student: Readonly<{ id: string; name?: string | null }> | null; records?: readonly NoteRecord[] }>
  | Readonly<{ kind: 'session'; session: NoteSession; records?: readonly NoteRecord[] }>

export type NoteInputBody = Readonly<{
  body: string
  student_id: string | null
  session_id: string | null
  share_with_student: boolean
  share_with_parent: boolean
  records: readonly Readonly<{ kind: NoteRecordKind; id: string }>[]
}>

/** Fired after an acknowledged save so open histories of the same subject or records reload. */
export type NoteSaved = Readonly<{ academyId: string; sources: readonly NoteHistorySource[] }>
