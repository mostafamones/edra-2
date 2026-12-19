import { ApiError } from '../../core/api.ts'
import { Model } from '../../core/model.ts'
import { LatestRequest, type RequestTicket } from '../../core/ownership.ts'
import { adaptAnnouncementRecords } from '../records/adapters.ts'
import type { AnnouncementDeps, AnnouncementRecord, Target } from '../announcements/contract.ts'

export type PrefillQuery =
  | Readonly<{ sessionId: string }>
  | Readonly<{ scheduleId: string; date: string; time: string }>

export type AnnouncementPrefill = {
  target: Target
  records: AnnouncementRecord[]
}

type ContextSnapshot = {
  can_publish: boolean
  manager: boolean
  year_id: string | null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function decodeUnread(json: unknown): number {
  if (!isRecord(json) || typeof json.unread !== 'number' || !Number.isFinite(json.unread)) {
    throw new TypeError('unread')
  }
  return Math.max(0, Math.trunc(json.unread))
}

function decodeContext(json: unknown): ContextSnapshot {
  if (
    !isRecord(json) ||
    typeof json.can_publish !== 'boolean' ||
    typeof json.manager !== 'boolean' ||
    (json.year_id !== null && typeof json.year_id !== 'string')
  ) {
    throw new TypeError('context')
  }
  return {
    can_publish: json.can_publish,
    manager: json.manager,
    year_id: json.year_id,
  }
}

function decodePrefill(json: unknown): AnnouncementPrefill {
  if (!isRecord(json) || !isRecord(json.target) || typeof json.target.kind !== 'string' || typeof json.target.label !== 'string') {
    throw new TypeError('prefill.target')
  }
  if (!Array.isArray(json.records)) {
    throw new TypeError('prefill.records')
  }
  return {
    target: json.target as Target,
    records: adaptAnnouncementRecords(json.records),
  }
}

function isActualAccessLoss(error: ApiError): boolean {
  return error.kind === 'forbidden' && (!error.failure || error.failure.code === 'FORBIDDEN')
}

function prefillFailureMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.kind === 'network') return "Can't reach the server. Check your connection and try again."
    if (error.failure?.message) return error.failure.message
    if (error.message) return error.message
  }
  return "Couldn't prepare the announcement."
}

function linkAbort(scopeSignal: AbortSignal, requestSignal: AbortSignal): { signal: AbortSignal; unlink: () => void } {
  if (scopeSignal.aborted) {
    const controller = new AbortController()
    controller.abort()
    return { signal: controller.signal, unlink: () => {} }
  }
  const controller = new AbortController()
  const abort = () => controller.abort()
  if (requestSignal.aborted) {
    controller.abort()
    return { signal: controller.signal, unlink: () => {} }
  }
  scopeSignal.addEventListener('abort', abort, { once: true })
  requestSignal.addEventListener('abort', abort, { once: true })
  return {
    signal: controller.signal,
    unlink: () => {
      scopeSignal.removeEventListener('abort', abort)
      requestSignal.removeEventListener('abort', abort)
    },
  }
}

/**
 * Academy-scoped entry state for staff announcements: unread count for Home and the bell,
 * publishing context for Teaching/Session menus, and class/session prefill loading.
 */
export class AnnouncementEntryModel extends Model {
  unread: number | null = null
  canPublish = false
  manager = false
  yearId: string | null = null
  prefillLoading = false
  prefillError: string | null = null

  private closed = false
  private readonly deps: AnnouncementDeps
  private readonly unreadReq = new LatestRequest()
  private readonly contextReq = new LatestRequest()
  private readonly prefillReq = new LatestRequest()

  constructor(deps: AnnouncementDeps) {
    super()
    this.deps = deps
  }

  private isActive(ticket: RequestTicket): boolean {
    return !this.closed && this.deps.scope.isActive && this.deps.isCurrent(this.deps.context) && ticket.isCurrent()
  }

  private basePath(): string {
    return `api/v1/academies/${encodeURIComponent(this.deps.context.academyId)}/announcements`
  }

  private handleAccessError(error: unknown): void {
    if (!(error instanceof ApiError)) return
    if (error.kind === 'unauthenticated') {
      this.deps.onUnauthenticated()
    } else if (isActualAccessLoss(error)) {
      this.deps.onForbidden()
    }
  }

  async refreshUnread(): Promise<void> {
    if (this.closed || !this.deps.scope.isActive || !this.deps.isCurrent(this.deps.context)) return
    const ticket = this.unreadReq.begin()
    const { signal, unlink } = linkAbort(this.deps.scope.signal, ticket.signal)
    try {
      const count = await this.deps.api.get(`${this.basePath()}/unread`, { signal, decode: decodeUnread })
      if (!this.isActive(ticket)) return
      this.unread = count
      this.changed()
    } catch (error) {
      if (this.isActive(ticket)) this.handleAccessError(error)
    } finally {
      unlink()
    }
  }

  async refreshContext(): Promise<void> {
    if (this.closed || !this.deps.scope.isActive || !this.deps.isCurrent(this.deps.context)) return
    const ticket = this.contextReq.begin()
    const { signal, unlink } = linkAbort(this.deps.scope.signal, ticket.signal)
    try {
      const ctx = await this.deps.api.get(`${this.basePath()}/context`, { signal, decode: decodeContext })
      if (!this.isActive(ticket)) return
      this.canPublish = ctx.can_publish
      this.manager = ctx.manager
      this.yearId = ctx.year_id
      this.changed()
    } catch (error) {
      if (this.isActive(ticket)) this.handleAccessError(error)
    } finally {
      unlink()
    }
  }

  async refresh(): Promise<void> {
    await Promise.all([this.refreshUnread(), this.refreshContext()])
  }

  async loadPrefill(query: PrefillQuery): Promise<AnnouncementPrefill | null> {
    if (this.closed || !this.deps.scope.isActive || !this.deps.isCurrent(this.deps.context)) return null
    const ticket = this.prefillReq.begin()
    const { signal, unlink } = linkAbort(this.deps.scope.signal, ticket.signal)
    this.prefillLoading = true
    this.prefillError = null
    this.changed()
    const qs = 'sessionId' in query
      ? `session_id=${encodeURIComponent(query.sessionId)}`
      : `schedule_id=${encodeURIComponent(query.scheduleId)}&date=${encodeURIComponent(query.date)}&time=${encodeURIComponent(query.time)}`
    try {
      const prefill = await this.deps.api.get(`${this.basePath()}/prefill?${qs}`, {
        signal,
        structuredErrors: true,
        decode: decodePrefill,
      })
      if (!this.isActive(ticket)) return null
      this.prefillLoading = false
      this.changed()
      return prefill
    } catch (error) {
      if (!this.isActive(ticket)) return null
      this.prefillLoading = false
      if (error instanceof ApiError && (error.kind === 'unauthenticated' || isActualAccessLoss(error))) {
        this.handleAccessError(error)
        this.changed()
        return null
      }
      this.prefillError = prefillFailureMessage(error)
      this.changed()
      return null
    } finally {
      unlink()
    }
  }

  dismissPrefillError(): void {
    if (this.prefillError === null) return
    this.prefillError = null
    this.changed()
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    this.unreadReq.cancel()
    this.contextReq.cancel()
    this.prefillReq.cancel()
    this.prefillLoading = false
  }
}
