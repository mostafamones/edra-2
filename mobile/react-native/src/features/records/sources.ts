import { ApiError, type ApiClient, type ApiFailure } from '../../core/api.ts'
import type { AcademyContext, AccountScope } from '../../core/ownership.ts'
import { writeOutcome, type WriteOutcome } from '../../core/write.ts'
import { adaptAnnouncementRecords, adaptConcernLinkRecords } from './adapters.ts'
import type { AnnouncementRecord, ConcernLinkRecord, NormalizedRecord } from './contract.ts'

export type RecordSourceDeps = Readonly<{
  api: Pick<ApiClient, 'get'>
  context: AcademyContext
  scope: AccountScope
  isCurrent: (c: AcademyContext) => boolean
  onUnauthenticated: () => void
  onForbidden: () => void
}>

export type RecordPickerKindChip<K extends string = string> = Readonly<{
  key: K
  label: string
}>

export type RecordSearchResult<T extends NormalizedRecord = NormalizedRecord> =
  | Readonly<{ ok: true; items: T[]; hasMore: boolean; rawCount: number }>
  | Readonly<{ ok: false; outcome: WriteOutcome; message: string; code: string | null }>

export type RecordSearchSource<T extends NormalizedRecord = NormalizedRecord> = Readonly<{
  kinds: readonly RecordPickerKindChip[]
  defaultKind: string | null
  maxQueryLength: number
  search: (params: {
    q: string
    kind: string | null
    offset: number
    signal: AbortSignal
  }) => Promise<RecordSearchResult<T> | null>
}>

export type ConcernCandidateKind =
  | 'student'
  | 'group'
  | 'session'
  | 'schedule'
  | 'assessment'
  | 'content_lesson'

export const CONCERN_PICKER_KINDS: readonly RecordPickerKindChip<ConcernCandidateKind>[] = [
  { key: 'student', label: 'Students' },
  { key: 'group', label: 'Groups' },
  { key: 'session', label: 'Sessions' },
  { key: 'schedule', label: 'Schedules' },
  { key: 'assessment', label: 'Assessments' },
  { key: 'content_lesson', label: 'Lessons' },
]

const NETWORK_ERROR_MESSAGE = "Can't reach the server. Check your connection and try again."

function isTrueForbidden(error: ApiError): boolean {
  if (error.kind !== 'forbidden') return false
  return !error.failure || error.failure.code === 'FORBIDDEN'
}

function errorMessage(outcome: WriteOutcome): { message: string; code: string | null } {
  switch (outcome.kind) {
    case 'cancelled':
      return { message: 'Cancelled.', code: null }
    case 'unauthenticated':
      return { message: 'Session expired.', code: 'UNAUTHENTICATED' }
    case 'forbidden':
      return { message: 'Access denied.', code: 'FORBIDDEN' }
    case 'uncertain':
      if (outcome.reason === 'network') return { message: NETWORK_ERROR_MESSAGE, code: null }
      if (outcome.reason === 'throttled') {
        return {
          message: outcome.failure?.message ?? 'Too many requests. Try again shortly.',
          code: outcome.failure?.code ?? 'THROTTLED',
        }
      }
      return {
        message: outcome.failure?.message ?? 'Server error. You can retry.',
        code: outcome.failure?.code ?? null,
      }
    case 'rejected':
      return { message: outcome.failure.message, code: outcome.failure.code }
  }
}

async function runSourceGet<T>(
  deps: RecordSourceDeps,
  ctx: AcademyContext,
  path: string,
  signal: AbortSignal,
): Promise<{ ok: true; data: T } | { ok: false; outcome: WriteOutcome; message: string; code: string | null } | null> {
  if (!deps.scope.isActive || !deps.isCurrent(ctx)) return null
  try {
    const data = await deps.api.get<T>(path, { signal, structuredErrors: true })
    if (!deps.scope.isActive || !deps.isCurrent(ctx)) return null
    return { ok: true, data }
  } catch (error) {
    if (!deps.scope.isActive || !deps.isCurrent(ctx)) return null

    if (error instanceof ApiError && error.kind === 'unauthenticated') {
      deps.onUnauthenticated()
      return {
        ok: false,
        outcome: { kind: 'unauthenticated' },
        message: 'Session expired.',
        code: 'UNAUTHENTICATED',
      }
    }

    if (error instanceof ApiError && error.kind === 'forbidden') {
      if (isTrueForbidden(error)) {
        deps.onForbidden()
        return {
          ok: false,
          outcome: { kind: 'forbidden' },
          message: 'Access denied.',
          code: 'FORBIDDEN',
        }
      }
      const failure: ApiFailure = error.failure!
      return {
        ok: false,
        outcome: { kind: 'rejected', failure },
        message: failure.message,
        code: failure.code,
      }
    }

    const outcome = writeOutcome(error)
    const { message, code } = errorMessage(outcome)
    return { ok: false, outcome, message, code }
  }
}

export function createAnnouncementRecordSource(
  deps: RecordSourceDeps,
  ctx: AcademyContext = deps.context,
): RecordSearchSource<AnnouncementRecord> {
  return {
    kinds: [],
    defaultKind: null,
    maxQueryLength: 100,
    async search({ q, offset, signal }) {
      const qs = new URLSearchParams()
      const trimmed = q.trim().slice(0, 100)
      if (trimmed) qs.set('q', trimmed)
      qs.set('offset', String(Math.max(0, offset)))
      const res = await runSourceGet<{ items?: unknown; has_more?: unknown }>(
        deps,
        ctx,
        `api/v1/academies/${encodeURIComponent(ctx.academyId)}/announcements/records?${qs.toString()}`,
        signal,
      )
      if (!res) return null
      if (!res.ok) return res
      const rawItems = Array.isArray(res.data?.items) ? res.data.items : []
      return {
        ok: true,
        items: adaptAnnouncementRecords(rawItems),
        hasMore: res.data?.has_more === true,
        rawCount: rawItems.length,
      }
    },
  }
}

export function createConcernRecordSource(
  deps: RecordSourceDeps,
  ctx: AcademyContext,
  concernId: string,
): RecordSearchSource<ConcernLinkRecord> {
  return {
    kinds: CONCERN_PICKER_KINDS,
    defaultKind: 'student',
    maxQueryLength: 200,
    async search({ q, kind, signal }) {
      const activeKind = kind ?? 'student'
      const qs = new URLSearchParams()
      qs.set('kind', activeKind)
      const trimmed = q.trim().slice(0, 200)
      if (trimmed) qs.set('q', trimmed)
      const res = await runSourceGet<{ items?: unknown }>(
        deps,
        ctx,
        `api/v1/academies/${encodeURIComponent(ctx.academyId)}/concerns/${encodeURIComponent(concernId)}/links/candidates?${qs.toString()}`,
        signal,
      )
      if (!res) return null
      if (!res.ok) return res
      const rawItems = Array.isArray(res.data?.items) ? res.data.items : []
      return {
        ok: true,
        items: adaptConcernLinkRecords(rawItems),
        hasMore: false,
        rawCount: rawItems.length,
      }
    },
  }
}
