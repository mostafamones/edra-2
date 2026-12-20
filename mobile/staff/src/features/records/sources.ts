import { ApiError, type ApiClient, type ApiFailure } from '../../core/api.ts'
import type { AcademyContext, AccountScope } from '../../core/ownership.ts'
import { writeOutcome, type WriteOutcome } from '../../core/write.ts'
import { adaptAnnouncementRecords, adaptConcernLinkRecords, adaptNoteRecords } from './adapters.ts'
import { recordKey, type AnnouncementRecord, type ConcernLinkRecord, type NormalizedRecord, type NoteRecord } from './contract.ts'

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
  | Readonly<{ ok: true; items: T[]; hasMore: boolean; rawCount: number; partialError?: string | null }>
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

/**
 * Records an academic note can attach (`GET .../notes/records?q=&offset=`). The server filters other kinds out of
 * each raw page of up to 36, so `rawCount` advances the offset by the raw page size while `has_more` decides paging.
 * The note's own session is never offered.
 */
export function createNoteRecordSource(
  deps: RecordSourceDeps,
  ctx: AcademyContext = deps.context,
  options: { excludeSessionId?: string | null } = {},
): RecordSearchSource<NoteRecord> {
  const excluded = options.excludeSessionId ? recordKey({ kind: 'session', id: options.excludeSessionId }) : null
  return {
    kinds: [],
    defaultKind: null,
    maxQueryLength: 100,
    async search({ q, offset, signal }) {
      const qs = new URLSearchParams()
      const trimmed = q.trim().slice(0, 100)
      if (trimmed) qs.set('q', trimmed)
      qs.set('offset', String(Math.min(10_000, Math.max(0, offset))))
      const res = await runSourceGet<{ items?: unknown; has_more?: unknown }>(
        deps,
        ctx,
        `api/v1/academies/${encodeURIComponent(ctx.academyId)}/notes/records?${qs.toString()}`,
        signal,
      )
      if (!res) return null
      if (!res.ok) return res
      const items = adaptNoteRecords(res.data?.items).filter((r) => r.label !== null && recordKey(r) !== excluded)
      const hasMore = res.data?.has_more === true
      // The server pages 36 raw search rows before filtering; when it says more exist, step past the whole page.
      return { ok: true, items, hasMore, rawCount: hasMore ? NOTE_RECORD_PAGE : items.length }
    },
  }
}

/** The raw page size of the shared record search behind `notes/records`. */
export const NOTE_RECORD_PAGE = 36

function concernCandidatesPath(academyId: string, concernId: string | null, qs: URLSearchParams): string {
  const base = `api/v1/academies/${encodeURIComponent(academyId)}/concerns`
  return concernId === null
    ? `${base}/links/candidates?${qs.toString()}`
    : `${base}/${encodeURIComponent(concernId)}/links/candidates?${qs.toString()}`
}

export function createConcernRecordSource(
  deps: RecordSourceDeps,
  ctx: AcademyContext,
  concernId: string | null = null,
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
        concernCandidatesPath(ctx.academyId, concernId, qs),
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

/**
 * Deterministically merges per-kind concern candidate lists into one scrollable list.
 * Interleaves kinds round-robin, ranks direct label matches first when `query` is non-empty,
 * omits unavailable entries (`label === null`), and deduplicates by `recordKey`.
 */
export function mergeConcernCandidates(
  perKindLists: readonly (readonly ConcernLinkRecord[])[],
  query: string,
): ConcernLinkRecord[] {
  const needle = query.trim().toLocaleLowerCase()
  const ranked: { item: ConcernLinkRecord; tier: number; round: number; bucket: number }[] = []
  const seen = new Set<string>()
  const maxLen = perKindLists.reduce((max, list) => Math.max(max, list.length), 0)

  for (let round = 0; round < maxLen; round += 1) {
    for (let bucket = 0; bucket < perKindLists.length; bucket += 1) {
      const item = perKindLists[bucket]?.[round]
      if (!item || item.label === null) continue
      const key = recordKey(item)
      if (seen.has(key)) continue
      seen.add(key)

      let tier = 3
      if (needle) {
        const lower = item.label.trim().toLocaleLowerCase()
        if (lower === needle) tier = 0
        else if (lower.startsWith(needle)) tier = 1
        else if (lower.includes(needle)) tier = 2
      } else {
        tier = 0
      }
      ranked.push({ item, tier, round, bucket })
    }
  }

  ranked.sort((a, b) => a.tier - b.tier || a.round - b.round || a.bucket - b.bucket || recordKey(a.item).localeCompare(recordKey(b.item)))
  return ranked.map((entry) => entry.item)
}

/**
 * Combined scrollable search over all supported concern candidate kinds.
 * Queries the documented per-kind bearer endpoint in parallel, deterministically merges
 * and deduplicates results, guards stale responses/races, and surfaces partial errors
 * without hiding succeeded kinds.
 */
export function createCombinedConcernRecordSource(
  deps: RecordSourceDeps,
  ctx: AcademyContext,
  concernId: string | null = null,
): RecordSearchSource<ConcernLinkRecord> {
  const candidateKinds: readonly ConcernCandidateKind[] = CONCERN_PICKER_KINDS.map((chip) => chip.key)
  return {
    kinds: [],
    defaultKind: null,
    maxQueryLength: 200,
    async search({ q, signal }) {
      if (!deps.scope.isActive || !deps.isCurrent(ctx)) return null
      const trimmed = q.trim().slice(0, 200)
      let unauthFired = false
      let forbiddenFired = false
      const guardedDeps: RecordSourceDeps = {
        ...deps,
        onUnauthenticated: () => {
          if (unauthFired) return
          unauthFired = true
          deps.onUnauthenticated()
        },
        onForbidden: () => {
          if (forbiddenFired) return
          forbiddenFired = true
          deps.onForbidden()
        },
      }

      const results = await Promise.all(
        candidateKinds.map((kind) => {
          const qs = new URLSearchParams()
          qs.set('kind', kind)
          if (trimmed) qs.set('q', trimmed)
          return runSourceGet<{ items?: unknown }>(
            guardedDeps,
            ctx,
            concernCandidatesPath(ctx.academyId, concernId, qs),
            signal,
          )
        }),
      )

      if (!deps.scope.isActive || !deps.isCurrent(ctx) || signal.aborted) return null

      const perKind: ConcernLinkRecord[][] = []
      let succeeded = 0
      let authFailure: Extract<RecordSearchResult<ConcernLinkRecord>, { ok: false }> | null = null
      let firstFailure: Extract<RecordSearchResult<ConcernLinkRecord>, { ok: false }> | null = null
      let failedCount = 0

      for (const res of results) {
        if (!res) return null
        if (res.ok) {
          succeeded += 1
          const rawItems = Array.isArray(res.data?.items) ? res.data.items : []
          perKind.push(adaptConcernLinkRecords(rawItems))
        } else {
          failedCount += 1
          perKind.push([])
          if (res.outcome.kind === 'unauthenticated') {
            authFailure = res
          } else if (res.outcome.kind === 'forbidden' && authFailure?.outcome.kind !== 'unauthenticated') {
            authFailure = res
          }
          if (!firstFailure) firstFailure = res
        }
      }

      if (authFailure) return authFailure
      if (succeeded === 0) return firstFailure ?? { ok: false, outcome: { kind: 'uncertain', reason: 'network', failure: null }, message: NETWORK_ERROR_MESSAGE, code: null }

      const merged = mergeConcernCandidates(perKind, trimmed)
      return {
        ok: true,
        items: merged,
        hasMore: false,
        rawCount: merged.length,
        partialError: failedCount > 0 ? "Some record types couldn't load." : null,
      }
    },
  }
}
