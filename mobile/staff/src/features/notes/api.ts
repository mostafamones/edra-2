import { ApiError } from '../../core/api.ts'
import type { AcademyContext } from '../../core/ownership.ts'
import { writeOutcome, type WriteOutcome } from '../../core/write.ts'
import { adaptConcernRecords } from '../records/adapters.ts'
import type { NoteDeps, NoteHistorySource, NoteInputBody, NoteStudent, StaffNote } from './contract.ts'
import { NOTE_SEARCH_MAX } from './contract.ts'

export type NoteCall<T> =
  | Readonly<{ ok: true; data: T }>
  | Readonly<{ ok: false; outcome: WriteOutcome; message: string; code: string | null }>

export const NETWORK_MESSAGE = "Can't reach the server. Check your connection and try again."

const MESSAGES: Record<string, string> = {
  INVALID_REQUEST: 'Check the note and try again.',
  TARGET_UNAVAILABLE: 'This student or session isn’t active in the open year.',
  RECORD_UNAVAILABLE: 'An attached record is no longer available. Remove it and try again.',
  IDEMPOTENCY_CONFLICT: 'This note was already saved differently. Start a new note.',
  NOT_FOUND: 'This note subject isn’t available.',
}

const base = (academyId: string) => `api/v1/academies/${encodeURIComponent(academyId)}/notes`

function isTrueForbidden(error: ApiError): boolean {
  return error.kind === 'forbidden' && (!error.failure || error.failure.code === 'FORBIDDEN')
}

function describe(outcome: WriteOutcome): { message: string; code: string | null } {
  switch (outcome.kind) {
    case 'cancelled':
      return { message: 'Cancelled.', code: null }
    case 'unauthenticated':
      return { message: 'Session expired.', code: 'UNAUTHENTICATED' }
    case 'forbidden':
      return { message: 'You no longer have access to this academy.', code: 'FORBIDDEN' }
    case 'uncertain':
      if (outcome.reason === 'network') return { message: NETWORK_MESSAGE, code: null }
      if (outcome.reason === 'throttled') return { message: 'Too many requests. Try again shortly.', code: outcome.failure?.code ?? 'THROTTLED' }
      return { message: 'Server error. You can retry.', code: outcome.failure?.code ?? null }
    case 'rejected':
      return { message: MESSAGES[outcome.failure.code] ?? outcome.failure.message, code: outcome.failure.code }
  }
}

/**
 * One request owned by the academy selection it started in. A late answer from another account or academy
 * returns null (never committed, never signs anyone out); 401 signs the scope out; a membership 403 revalidates.
 */
export async function runNoteCall<T>(deps: NoteDeps, ctx: AcademyContext, call: () => Promise<T>): Promise<NoteCall<T> | null> {
  if (!deps.scope.isActive || !deps.isCurrent(ctx)) return null
  try {
    const data = await call()
    if (!deps.scope.isActive || !deps.isCurrent(ctx)) return null
    return { ok: true, data }
  } catch (error) {
    if (!deps.scope.isActive || !deps.isCurrent(ctx)) return null
    if (error instanceof ApiError && error.kind === 'unauthenticated') {
      deps.onUnauthenticated()
      return { ok: false, outcome: { kind: 'unauthenticated' }, ...describe({ kind: 'unauthenticated' }) }
    }
    if (error instanceof ApiError && error.kind === 'forbidden') {
      if (isTrueForbidden(error)) {
        deps.onForbidden()
        return { ok: false, outcome: { kind: 'forbidden' }, ...describe({ kind: 'forbidden' }) }
      }
      const outcome: WriteOutcome = { kind: 'rejected', failure: error.failure! }
      return { ok: false, outcome, ...describe(outcome) }
    }
    const outcome = writeOutcome(error)
    return { ok: false, outcome, ...describe(outcome) }
  }
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null)

export function decodeStudent(raw: unknown): NoteStudent | null {
  if (!isObject(raw)) return null
  const id = text(raw.id)
  const label = text(raw.label)
  if (!id || !label) return null
  return {
    id,
    label: label.trim(),
    level: text(raw.level)?.trim() ?? '',
    groupName: text(raw.group_name)?.trim() ?? null,
    code: text(raw.code)?.trim() ?? null,
  }
}

export function decodeStudents(raw: unknown): NoteStudent[] {
  const items = isObject(raw) && Array.isArray(raw.items) ? raw.items : []
  return items.map(decodeStudent).filter((s): s is NoteStudent => s !== null)
}

export function decodeNote(raw: unknown): StaffNote | null {
  if (!isObject(raw)) return null
  const id = text(raw.id)
  const body = typeof raw.body === 'string' ? raw.body : null
  const created = text(raw.created)
  if (!id || body === null || !created) return null
  return {
    id,
    body,
    author: text(raw.author)?.trim() ?? 'Staff',
    created,
    subject: text(raw.subject)?.trim() ?? '',
    shareStudent: raw.student === true,
    shareParent: raw.parent === true,
    // Shared record adapter; student/group/historical kinds never come from notes but are tolerated as unavailable.
    records: adaptConcernRecords(raw.records),
  }
}

export function decodeNotes(raw: unknown): StaffNote[] {
  const items = isObject(raw) && Array.isArray(raw.items) ? raw.items : []
  return items.map(decodeNote).filter((n): n is StaffNote => n !== null)
}

export function notesPath(academyId: string, source: NoteHistorySource, offset: number): string {
  const qs = new URLSearchParams({ kind: source.kind, id: source.id, offset: String(Math.max(0, offset)) })
  return `${base(academyId)}?${qs.toString()}`
}

export function studentsPath(academyId: string, query: { q?: string; id?: string; offset?: number }): string {
  const qs = new URLSearchParams()
  const q = (query.q ?? '').trim().slice(0, NOTE_SEARCH_MAX)
  if (q) qs.set('q', q)
  if (query.id) qs.set('id', query.id)
  qs.set('offset', String(Math.max(0, query.offset ?? 0)))
  return `${base(academyId)}/students?${qs.toString()}`
}

export function readNotes(deps: NoteDeps, ctx: AcademyContext, source: NoteHistorySource, offset: number, signal?: AbortSignal) {
  return runNoteCall(deps, ctx, () => deps.api.get(notesPath(ctx.academyId, source, offset), { signal, structuredErrors: true, decode: decodeNotes }))
}

export function findStudents(deps: NoteDeps, ctx: AcademyContext, query: { q?: string; id?: string; offset?: number }, signal?: AbortSignal) {
  return runNoteCall(deps, ctx, () => deps.api.get(studentsPath(ctx.academyId, query), { signal, structuredErrors: true, decode: decodeStudents }))
}

/** `POST .../notes` with the note id as its Idempotency-Key; an identical retry answers 201 again. */
export function createNote(deps: NoteDeps, ctx: AcademyContext, key: string, body: NoteInputBody) {
  return runNoteCall(deps, ctx, () => deps.api.post<{ id?: unknown }>(base(ctx.academyId), body, key, { structuredErrors: true }))
}
