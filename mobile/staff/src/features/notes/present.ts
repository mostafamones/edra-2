import { formatCairoDateTime } from '../records/time.ts'
import type { NoteRecord, NoteRecordKind } from '../records/contract.ts'
import type { NoteSession, NoteStudent, StaffNote } from './contract.ts'

/** Who can read a note besides staff. */
export function audienceLabel(student: boolean, parent: boolean): string {
  if (student && parent) return 'Student and parent'
  if (student) return 'Student'
  if (parent) return 'Parent'
  return 'Staff only'
}

export const noteAudience = (note: Pick<StaffNote, 'shareStudent' | 'shareParent'>) => audienceLabel(note.shareStudent, note.shareParent)

/** Level and group under the student's name. */
export function studentDetail(student: Pick<NoteStudent, 'level' | 'groupName'>): string {
  return [student.level, student.groupName].filter(Boolean).join(' · ')
}

export function sessionDetail(session: Pick<NoteSession, 'startedAt' | 'location'>): string {
  return [session.startedAt ? formatCairoDateTime(session.startedAt) : null, session.location].filter(Boolean).join(' · ')
}

/** History rows name the student only outside that student's own history. */
export function noteHeading(note: Pick<StaffNote, 'subject' | 'author'>, inStudentHistory: boolean): string {
  return inStudentHistory || !note.subject ? note.author : `${note.subject} · ${note.author}`
}

export function noteAccessibilityLabel(note: StaffNote, inStudentHistory: boolean): string {
  return [noteHeading(note, inStudentHistory), formatCairoDateTime(note.created), noteAudience(note), note.body].filter(Boolean).join(', ')
}

/**
 * Surfaces that may start a note. The parent report preview shows what a parent sees and never offers staff
 * actions or note history.
 */
export type NoteSurface = 'studentProfile' | 'studentRow' | 'marking' | 'examStudent' | 'lessonStudent' | 'session' | 'parentPreview'

export function canStartNote(surface: NoteSurface): boolean {
  return surface !== 'parentPreview'
}

/** A record the opening screen attaches by default (its own assignment, exam or lesson); the server freezes the title. */
export function seedRecord(kind: NoteRecordKind, id: string, label: string): NoteRecord {
  return { kind, id, label, info: null, level: null, at: null, destination: null, artwork: null, artworkColor: null, pending: false, assessment: null, student: null }
}
