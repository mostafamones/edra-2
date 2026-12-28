import type { LiveSession } from '../sessions/contract.ts'
import type { PastSession } from './contract.ts'

// Teaching stack routing that the shell needs before the Teaching screens load (`TeachingPage.tsx` is deferred).

/** A page pushed on the Teaching stack above the landing screen. Session screens are separate routes. */
export type TeachingPage =
  | Readonly<{ kind: 'group'; groupId: string; name: string }>
  | Readonly<{ kind: 'schedule'; scheduleId: string; title: string }>
  | Readonly<{ kind: 'editor'; scheduleId: string | null }>
  | Readonly<{ kind: 'groupEditor'; groupId: string | null; levelId?: string | null }>
  /** A student opened from a group roster; their form stays on the Teaching stack too. */
  | Readonly<{ kind: 'student'; student: { id: string; name: string } }>
  | Readonly<{ kind: 'studentForm'; recordId: string }>

/** Editors protect unsaved changes, so their routes leave through the editor's own Cancel, not the back gesture. */
export const isEditorPage = (page: TeachingPage | undefined) => page?.kind === 'editor' || page?.kind === 'groupEditor' || page?.kind === 'studentForm'

/**
 * A History row as the session the attendance screen opens. The screen reads the session's real state, archive and
 * permissions from the server by id; these fields only title it until then.
 */
export function pastAsSession(session: PastSession): LiveSession {
  return { ...session, state: 'ended' }
}
