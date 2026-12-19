// Academy coupon models over the bearer API. Every read and command belongs to the academy selection it was created
// in (`isCurrent`); a stale answer never commits. Nothing is stored: codes live only in the open batch screen's model
// and are dropped when it closes. Commands keep their Idempotency-Key and body until the server answers, so Retry
// replays the same request and a generation can never run twice by accident.
import { newKey } from '../../core/key.ts'
import { Model, UNREADABLE_RESPONSE, type AcademyContext, type APIError, type Result } from '../sessions/port.ts'
import type { LoadState } from '../sessions/live.ts'
import { failure, type TeachingDeps } from '../teaching/models.ts'
import type { Coupon, CouponBatch, CouponBatchCodes, CouponBatchPage, CouponType, CouponTypes, GenerateBody, GenerateReceipt } from './contract.ts'

export type Outcome<T = unknown> = { ok: true; value: T } | { ok: false; message: string; uncertain: boolean; code?: string }

export const UNCERTAIN = "Couldn't confirm the change. Retry sends the same request."
export const BUSY = 'Retry or discard the unconfirmed change first.'

/** One unanswered write: replayed unchanged by Retry until the server answers. */
export type PendingCommand = Readonly<{ kind: string; label: string; method: 'post' | 'patch'; path: string; key: string; body: unknown }>

/** As student commands: a structured 403 is an action-level refusal (such as manager-only), not lost academy access. */
async function outcomeOf(deps: TeachingDeps, error: APIError): Promise<Exclude<Outcome, { ok: true }> | null> {
  if (error.kind === 'rejected') {
    const { status, code, message } = error.failure
    if (status === 401) {
      void deps.owner.onUnauthenticated()
      return null
    }
    const uncertain = status === 429 || status >= 500 || code === UNREADABLE_RESPONSE
    return { ok: false, message: uncertain ? UNCERTAIN : message, uncertain, code }
  }
  if (error.kind === 'network' || error.kind === 'cancelled') return { ok: false, message: UNCERTAIN, uncertain: true }
  const message = await failure(deps.owner, error)
  return message === null ? null : { ok: false, message, uncertain: false }
}

/**
 * Sends commands one at a time for an owner model. A definitive answer (success or refusal) ends the command; an
 * unanswered one stays `pending`, blocks new commands and is replayed by `retry` with its original key and body.
 */
class Commands {
  busy = false
  pending: PendingCommand | null = null
  private readonly owner: { context: AcademyContext; deps: TeachingDeps; notify: () => void }

  constructor(owner: { context: AcademyContext; deps: TeachingDeps; notify: () => void }) {
    this.owner = owner
  }

  async send<T>(command: Omit<PendingCommand, 'key'> & { key?: string }): Promise<Outcome<T> | null> {
    const { context, deps } = this.owner
    if (this.busy || !deps.isCurrent(context)) return null
    if (this.pending && this.pending.key !== command.key) return { ok: false, message: BUSY, uncertain: false }
    const action: PendingCommand = Object.freeze({ ...command, key: command.key ?? newKey() })
    this.busy = true
    this.pending = action
    this.owner.notify()
    try {
      const options = { structuredErrors: true, idempotencyKey: action.key }
      const result: Result<T> = action.method === 'patch'
        ? await deps.api.patch<T>(action.path, action.body, options)
        : await deps.api.post<T>(action.path, action.body, options)
      if (!deps.isCurrent(context)) return null
      if (result.ok) {
        this.pending = null
        return { ok: true, value: result.value }
      }
      const outcome = await outcomeOf(deps, result.error)
      if (!outcome?.uncertain) this.pending = null
      return outcome
    } finally {
      this.busy = false
      this.owner.notify()
    }
  }

  retry<T>() {
    return this.pending ? this.send<T>(this.pending) : Promise.resolve(null)
  }

  discard() {
    if (this.busy) return
    this.pending = null
    this.owner.notify()
  }
}

export type BatchFilter = Readonly<{ search: string; prefix: string | null }>
export const DEFAULT_BATCH_FILTER: BatchFilter = Object.freeze({ search: '', prefix: null })

/**
 * The academy Coupons screen: the open year's types, the academy-wide batch pages (search and prefix filter on the
 * server, 25 per page) and the type and generation commands. Made per academy selection.
 */
export class CouponsModel extends Model {
  typesState: LoadState = { kind: 'idle' }
  types: CouponTypes | null = null
  batchesState: LoadState = { kind: 'idle' }
  batches: readonly CouponBatch[] = []
  filter: BatchFilter = DEFAULT_BATCH_FILTER
  hasMore = false
  isLoadingMore = false
  loadMoreError: string | null = null
  private page = 0
  private typesGeneration = 0
  private batchesGeneration = 0
  private readonly commands: Commands

  readonly context: AcademyContext
  readonly deps: TeachingDeps

  constructor(context: AcademyContext, deps: TeachingDeps) {
    super()
    this.context = context
    this.deps = deps
    this.commands = new Commands({ context, deps, notify: () => this.changed() })
  }

  private get base() {
    return `api/v1/academies/${this.context.academyId}/coupons`
  }

  get busy() {
    return this.commands.busy
  }

  get pending() {
    return this.commands.pending
  }

  get manager() {
    return this.types?.manager ?? false
  }

  /** Types, then the batches of their open year (all years when none is open), as the web page. */
  async load(): Promise<void> {
    await this.loadTypes()
    if (this.typesState.kind === 'loaded') await this.loadBatches()
  }

  async loadTypes(): Promise<void> {
    const generation = ++this.typesGeneration
    this.typesState = { kind: 'loading' }
    this.changed()
    const result = await this.deps.api.get<CouponTypes>(`${this.base}/types`)
    if (generation !== this.typesGeneration || !this.deps.isCurrent(this.context)) return
    if (result.ok) {
      this.types = result.value
      this.typesState = { kind: 'loaded' }
    } else {
      const message = await failure(this.deps.owner, result.error)
      if (generation !== this.typesGeneration || !this.deps.isCurrent(this.context)) return
      if (result.error.kind === 'forbidden') this.types = null
      this.typesState = message === null ? { kind: this.types ? 'loaded' : 'idle' } : { kind: 'failed', message }
    }
    this.changed()
  }

  private batchesPath(page: number) {
    const query = [
      this.types?.year ? `year_id=${this.types.year.id}` : null,
      this.filter.search.trim() ? `q=${encodeURIComponent(this.filter.search.trim().slice(0, 100))}` : null,
      this.filter.prefix ? `prefix=${this.filter.prefix}` : null,
      `page=${page}`,
    ].filter(Boolean).join('&')
    return `${this.base}/batches?${query}`
  }

  /** The first page for `filter` (default: the current one). Newest load wins; a failed refresh keeps the rows. */
  async loadBatches(filter: BatchFilter = this.filter): Promise<void> {
    const generation = ++this.batchesGeneration
    const changedFilter = filter !== this.filter
    this.filter = filter
    if (changedFilter) this.batches = []
    this.batchesState = { kind: 'loading' }
    this.loadMoreError = null
    this.isLoadingMore = false
    this.changed()
    const result = await this.deps.api.get<CouponBatchPage>(this.batchesPath(0))
    if (generation !== this.batchesGeneration || !this.deps.isCurrent(this.context)) return
    if (result.ok) {
      this.batches = result.value.batches
      this.hasMore = result.value.has_more
      this.page = 0
      this.batchesState = { kind: 'loaded' }
    } else {
      const message = await failure(this.deps.owner, result.error)
      if (generation !== this.batchesGeneration || !this.deps.isCurrent(this.context)) return
      if (result.error.kind === 'forbidden') this.batches = []
      this.batchesState = message === null ? { kind: 'idle' } : { kind: 'failed', message }
    }
    this.changed()
  }

  async loadMore(): Promise<void> {
    if (!this.hasMore || this.isLoadingMore || this.batchesState.kind !== 'loaded') return
    const generation = this.batchesGeneration
    this.isLoadingMore = true
    this.loadMoreError = null
    this.changed()
    const result = await this.deps.api.get<CouponBatchPage>(this.batchesPath(this.page + 1))
    if (generation !== this.batchesGeneration || !this.deps.isCurrent(this.context)) return
    this.isLoadingMore = false
    if (result.ok) {
      const seen = new Set(this.batches.map((b) => b.id))
      this.batches = [...this.batches, ...result.value.batches.filter((b) => !seen.has(b.id))]
      this.hasMore = result.value.has_more
      this.page += 1
    } else {
      this.loadMoreError = (await failure(this.deps.owner, result.error)) ?? null
    }
    this.changed()
  }

  /**
   * Generates one batch. The key is created once and kept with the body until the server answers, and becomes the
   * batch id; while it is unconfirmed no other generation starts.
   */
  async generate(type: Pick<CouponType, 'id'>, quantity: number): Promise<Outcome<GenerateReceipt> | null> {
    const year = this.types?.year
    if (!year) return null
    const body: GenerateBody = { year_id: year.id, type_id: type.id, quantity }
    return this.finish(await this.commands.send<GenerateReceipt>({ kind: 'generate', label: 'Generate coupons', method: 'post', path: `${this.base}/batches`, body }), true)
  }

  createType(name: string, prefix: string) {
    const year = this.types?.year
    if (!year) return Promise.resolve(null)
    return this.typeCommand({ kind: 'create', label: 'New type', method: 'post', path: `${this.base}/types`, body: { year_id: year.id, name, prefix } })
  }

  rename(type: CouponType, name: string) {
    if (!type.id) return Promise.resolve(null)
    return this.typeCommand({ kind: 'rename', label: 'Rename', method: 'patch', path: `${this.base}/types/${type.id}`, body: { name } })
  }

  /** The year's not-yet-created Regular changes through `default` with the year. */
  changePrefix(type: CouponType, prefix: string) {
    const year = this.types?.year
    if (!type.id && !year) return Promise.resolve(null)
    const body = type.id ? { prefix } : { prefix, year_id: year!.id }
    return this.typeCommand({ kind: 'prefix', label: 'Change prefix', method: 'patch', path: `${this.base}/types/${type.id ?? 'default'}`, body })
  }

  deleteType(type: CouponType) {
    if (!type.id || type.is_default) return Promise.resolve(null)
    return this.typeCommand({ kind: 'delete', label: 'Delete type', method: 'post', path: `${this.base}/types/${type.id}/delete`, body: {} })
  }

  retry() {
    const pending = this.commands.pending
    if (!pending) return Promise.resolve(null)
    return pending.kind === 'generate' ? this.commands.retry<GenerateReceipt>().then((o) => this.finish(o, true)) : this.commands.retry().then((o) => this.finish(o, false))
  }

  discardPending() {
    this.commands.discard()
  }

  private async typeCommand(command: Omit<PendingCommand, 'key'>) {
    return this.finish(await this.commands.send(command), false)
  }

  /** A definitive answer refreshes what it may have changed: types (and the batch tabs) or the batch list. */
  private finish<T>(outcome: Outcome<T> | null, generated: boolean): Outcome<T> | null {
    if (outcome && (outcome.ok || !outcome.uncertain)) void (generated ? this.loadBatches() : this.load())
    return outcome
  }
}

/** One batch's coupons and unused-code revocation (managers). Codes are cleared when the screen closes. */
export class CouponBatchModel extends Model {
  state: LoadState = { kind: 'idle' }
  codes: readonly Coupon[] = []
  manager = false
  private generation = 0
  private readonly commands: Commands

  readonly context: AcademyContext
  readonly batchId: string
  readonly deps: TeachingDeps

  constructor(context: AcademyContext, batchId: string, deps: TeachingDeps) {
    super()
    this.context = context
    this.batchId = batchId
    this.deps = deps
    this.commands = new Commands({ context, deps, notify: () => this.changed() })
  }

  private get base() {
    return `api/v1/academies/${this.context.academyId}/coupons`
  }

  get busy() {
    return this.commands.busy
  }

  get pending() {
    return this.commands.pending
  }

  async load(): Promise<void> {
    const generation = ++this.generation
    this.state = { kind: 'loading' }
    this.changed()
    const result = await this.deps.api.get<CouponBatchCodes>(`${this.base}/batches/${this.batchId}`)
    if (generation !== this.generation || !this.deps.isCurrent(this.context)) return
    if (result.ok) {
      this.codes = result.value.codes
      this.manager = result.value.manager
      this.state = { kind: 'loaded' }
    } else {
      const message = await failure(this.deps.owner, result.error)
      if (generation !== this.generation || !this.deps.isCurrent(this.context)) return
      if (result.error.kind === 'forbidden') this.codes = []
      this.state = message === null ? { kind: 'idle' } : { kind: 'failed', message }
    }
    this.changed()
  }

  /** Revokes one unused code; the server refuses redeemed codes and non-managers. */
  async revoke(coupon: Pick<Coupon, 'id' | 'status'>): Promise<Outcome | null> {
    if (coupon.status !== 'unused') return null
    return this.finish(await this.commands.send({ kind: 'revoke', label: 'Revoke coupon', method: 'post', path: `${this.base}/codes/${coupon.id}/revoke`, body: {} }))
  }

  async retry() {
    return this.finish(await this.commands.retry())
  }

  discardPending() {
    this.commands.discard()
  }

  /** Drops the codes and ignores late answers (the screen closed or the academy changed). */
  dispose() {
    this.generation += 1
    this.codes = []
  }

  private finish(outcome: Outcome | null) {
    if (outcome && (outcome.ok || !outcome.uncertain)) void this.load()
    return outcome
  }
}

/** "Coupons changed": a batch command succeeded; the Coupons list reloads its counts. */
export const couponEvents = (() => {
  const listeners = new Set<() => void>()
  return {
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    emit() {
      for (const listener of listeners) listener()
    },
  }
})()
