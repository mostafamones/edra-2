import { newKey } from '../../core/key.ts'
import type { LoadState } from '../sessions/live.ts'
import { readMessage } from '../sessions/outcome.ts'
import { Model, sameContext, UNREADABLE_RESPONSE, type AcademyContext, type APIError, type Ownership, type RequestPort } from '../sessions/port.ts'
import type { HistoryArchive, HistoryPublication, PastSession, PastSessionsPage, ScheduleInput } from './contract.ts'

export type TeachingDeps = Readonly<{ api: RequestPort; isCurrent: (context: AcademyContext) => boolean; owner: Ownership }>

/** Shared failure handling: 401 signs the scope out, 403 revalidates academies; returns the message to show. */
export async function failure(owner: Ownership, error: APIError): Promise<string | null> {
  if (error.kind === 'unauthenticated') {
    await owner.onUnauthenticated()
    return null
  }
  if (error.kind === 'forbidden') {
    void owner.onForbidden()
    return 'You no longer have access to this academy.'
  }
  if (error.kind === 'cancelled') return null
  return readMessage(error)
}

/**
 * One read of the selected academy (a group list, a group, a session's lessons). Only the newest load for the
 * current selection commits; a failed refresh keeps the last value; another academy's value is never shown.
 */
export class AcademyResource<T> extends Model {
  state: LoadState = { kind: 'idle' }
  value: T | null = null
  private generation = 0
  private readonly deps: TeachingDeps & { path: (context: AcademyContext) => string }
  readonly context: AcademyContext

  constructor(context: AcademyContext, deps: TeachingDeps & { path: (context: AcademyContext) => string }) {
    super()
    this.context = context
    this.deps = deps
  }

  async load(): Promise<void> {
    const { context, deps } = this
    const generation = ++this.generation
    this.state = { kind: 'loading' }
    this.changed()
    const result = await deps.api.get<T>(deps.path(context))
    if (generation !== this.generation || !deps.isCurrent(context)) return
    if (result.ok) {
      this.value = result.value
      this.state = { kind: 'loaded' }
    } else {
      const message = await failure(deps.owner, result.error)
      if (generation !== this.generation) return
      if (result.error.kind === 'forbidden') this.value = null
      this.state = message === null ? { kind: this.value ? 'loaded' : 'idle' } : { kind: 'failed', message }
    }
    this.changed()
  }
}

export type HistoryFilter = Readonly<{ search: string; from: string | null; to: string | null; archive: HistoryArchive; publication: HistoryPublication | null }>
export const DEFAULT_HISTORY: HistoryFilter = Object.freeze({ search: '', from: null, to: null, archive: 'active', publication: null })

const HISTORY_PAGE = 50

/** Ended sessions of the selected academy, newest first, searched and filtered by the server, paged by cursor. */
export class HistoryModel extends Model {
  state: LoadState = { kind: 'idle' }
  sessions: readonly PastSession[] = []
  filter: HistoryFilter = DEFAULT_HISTORY
  isLoadingMore = false
  loadMoreError: string | null = null
  private cursor: string | null = null
  private generation = 0
  private readonly deps: TeachingDeps
  readonly context: AcademyContext

  constructor(context: AcademyContext, deps: TeachingDeps) {
    super()
    this.context = context
    this.deps = deps
  }

  get hasMore() {
    return this.cursor !== null
  }

  private path(cursor: string | null) {
    const { search, from, to, archive, publication } = this.filter
    const params = [`state=ended`, `limit=${HISTORY_PAGE}`, `archive=${archive}`]
    // Sent only when chosen, so the unfiltered History never depends on the publication migration.
    if (publication) params.push(`publication=${publication}`)
    if (search.trim()) params.push(`q=${encodeURIComponent(search.trim().slice(0, 100))}`)
    if (from) params.push(`from=${from}`)
    if (to) params.push(`to=${to}`)
    if (cursor) params.push(`cursor=${encodeURIComponent(cursor)}`)
    return `api/v1/academies/${this.context.academyId}/sessions?${params.join('&')}`
  }

  /** Loads the first page for `filter` (default: the current one), superseding any load in flight. */
  async load(filter: HistoryFilter = this.filter): Promise<void> {
    const changedFilter = filter !== this.filter
    this.filter = filter
    if (changedFilter) {
      this.sessions = []
      this.cursor = null
    }
    const generation = ++this.generation
    this.isLoadingMore = false
    this.loadMoreError = null
    this.state = { kind: 'loading' }
    this.changed()
    const result = await this.deps.api.get<PastSessionsPage>(this.path(null))
    if (generation !== this.generation || !this.deps.isCurrent(this.context)) return
    if (result.ok) {
      this.sessions = result.value.sessions
      this.cursor = result.value.next_cursor
      this.state = { kind: 'loaded' }
    } else {
      const message = await failure(this.deps.owner, result.error)
      if (generation !== this.generation) return
      this.state = message === null ? { kind: this.sessions.length ? 'loaded' : 'idle' } : { kind: 'failed', message }
    }
    this.changed()
  }

  async loadMore(): Promise<void> {
    if (!this.cursor || this.isLoadingMore || this.state.kind !== 'loaded') return
    const generation = this.generation
    this.isLoadingMore = true
    this.loadMoreError = null
    this.changed()
    const result = await this.deps.api.get<PastSessionsPage>(this.path(this.cursor))
    if (generation !== this.generation || !this.deps.isCurrent(this.context)) return
    this.isLoadingMore = false
    if (result.ok) {
      const known = new Set(this.sessions.map((s) => s.id))
      this.sessions = [...this.sessions, ...result.value.sessions.filter((s) => !known.has(s.id))]
      this.cursor = result.value.next_cursor
    } else {
      this.loadMoreError = await failure(this.deps.owner, result.error)
    }
    this.changed()
  }
}

export type CommandOutcome = { ok: true; id: string | null } | { ok: false; message: string; uncertain: boolean }

/**
 * Schedule create / edit / archive through the web commands. Creation has no idempotency key on the server, so an
 * unanswered request is reported as uncertain and the caller reloads the list before anything is sent again.
 */
export class ScheduleCommands extends Model {
  busy = false
  private readonly deps: TeachingDeps
  readonly context: AcademyContext

  constructor(context: AcademyContext, deps: TeachingDeps) {
    super()
    this.context = context
    this.deps = deps
  }

  create(input: ScheduleInput) {
    return this.run((api, base) => api.post<{ id: string | null }>(`${base}/schedules`, input, { structuredErrors: true }))
  }

  update(scheduleId: string, input: ScheduleInput) {
    return this.run((api, base) => api.patch<{ id: string }>(`${base}/schedules/${scheduleId}`, input, { structuredErrors: true, idempotencyKey: newKey() }))
  }

  /** Names one occurrence (an academy-local `YYYY-MM-DD`); an empty name clears it. */
  nameOccurrence(scheduleId: string, date: string, name: string) {
    return this.run((api, base) => api.patch<{ name: string | null }>(`${base}/schedules/${scheduleId}/occurrences/${date}`, { name }, { structuredErrors: true, idempotencyKey: newKey() }))
  }

  archive(scheduleId: string) {
    return this.run((api, base) => api.post<{ id: string }>(`${base}/schedules/${scheduleId}/archive`, {}, { structuredErrors: true }))
  }

  /**
   * Archives or restores an ended session (Owner, Head Admin, Admin; the server decides). Reads its current
   * `metadata_version` first; a version that changed in between (`outcome: conflict`) is read again and sent once more
   * with the same Idempotency-Key, so a retry never acts twice.
   */
  changeSessionArchive(sessionId: string, action: 'archive' | 'restore') {
    const key = newKey()
    return this.run(async (api) => {
      const path = `api/v1/sessions/${sessionId}`
      let attempt = 0
      for (;;) {
        const current = await api.get<{ session: { metadata_version: number } }>(path, { structuredErrors: true })
        if (!current.ok) return current
        const result = await api.post<{ outcome: string }>(`${path}/${action}`, { expected_version: current.value.session.metadata_version },
          { structuredErrors: true, idempotencyKey: key })
        if (!result.ok || result.value.outcome !== 'conflict' || attempt++ > 0) return result
      }
    })
  }

  private async run(send: (api: RequestPort, base: string) => ReturnType<RequestPort['post']>): Promise<CommandOutcome | null> {
    if (this.busy || !this.deps.isCurrent(this.context)) return null
    this.busy = true
    this.changed()
    try {
      const result = await send(this.deps.api, `api/v1/academies/${this.context.academyId}`)
      if (!this.deps.isCurrent(this.context)) return null
      if (result.ok) return { ok: true, id: (result.value as { id?: string | null } | null)?.id ?? null }
      const { error } = result
      if (error.kind === 'rejected') {
        const { status, message, code } = error.failure
        const uncertain = status === 429 || status >= 500 || code === UNREADABLE_RESPONSE
        return { ok: false, message: uncertain ? "Couldn't confirm the change. Reload schedules before trying again." : message, uncertain }
      }
      if (error.kind === 'network' || error.kind === 'cancelled') {
        return { ok: false, message: "Couldn't confirm the change. Reload schedules before trying again.", uncertain: true }
      }
      const message = await failure(this.deps.owner, error)
      return message === null ? null : { ok: false, message, uncertain: false }
    } finally {
      this.busy = false
      this.changed()
    }
  }
}

export { sameContext }
