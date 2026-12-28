// Academy coupon models over the bearer API. Every read and command belongs to the academy selection it was created
// in (`isCurrent`); a stale answer never commits. Nothing is stored: codes live only in the open batch screen's model
// and are dropped when it closes. Commands keep their Idempotency-Key and body until the server answers, so Retry
// replays the same request and a generation can never run twice by accident.
import { newKey } from '../../core/key.ts'
import { Model, UNREADABLE_RESPONSE, type AcademyContext, type APIError, type Result } from '../sessions/port.ts'
import type { LoadState } from '../sessions/live.ts'
import { failure, type TeachingDeps } from '../teaching/models.ts'
import { prefixTabs } from './present.ts'
import type { Coupon, CouponBatch, CouponColor, CouponBatchCodes, CouponBatchPage, CouponType, CouponTypes, GenerateBody, GenerateReceipt, IssueReceipt } from './contract.ts'

export type Outcome<T = unknown> = { ok: true; value: T } | { ok: false; message: string; uncertain: boolean; code?: string }

export const UNCERTAIN = "Couldn't confirm the change. Retry sends the same request."
export const BUSY = 'Retry or discard the unconfirmed change first.'
/** A read that ended without an answer (cancelled, or the session ended) and left nothing valid to show. */
const NO_ACCESS = 'You no longer have access to this academy.'
export const INTERRUPTED = "Couldn't load coupons. Try again."

/** One unanswered write: replayed unchanged by Retry until the server answers. */
export type PendingCommand = Readonly<{ kind: string; label: string; method: 'post' | 'patch'; path: string; key: string; body: unknown }>

/** As student commands: a structured 403 is an action-level refusal (such as manager-only), not lost academy access. */
async function outcomeOf(deps: TeachingDeps, error: APIError, lost?: () => void): Promise<Exclude<Outcome, { ok: true }> | null> {
  if (error.kind === 'rejected') {
    const { status, code, message } = error.failure
    if (status === 401) {
      lost?.()
      void deps.owner.onUnauthenticated()
      return null
    }
    const uncertain = status === 429 || status >= 500 || code === UNREADABLE_RESPONSE
    return { ok: false, message: uncertain ? UNCERTAIN : message, uncertain, code }
  }
  if (error.kind === 'network' || error.kind === 'cancelled') return { ok: false, message: UNCERTAIN, uncertain: true }
  // An unstructured 403 or a lost session: the academy (or the account) is gone, so nothing sensitive stays shown.
  if (error.kind === 'forbidden' || error.kind === 'unauthenticated') lost?.()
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
  private readonly owner: { context: AcademyContext; deps: TeachingDeps; notify: () => void; lost?: () => void }

  constructor(owner: { context: AcademyContext; deps: TeachingDeps; notify: () => void; lost?: () => void }) {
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
      const outcome = await outcomeOf(deps, result.error, this.owner.lost)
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

/** The batch a generation created: the type's name and the prefix it was issued with (its route and title). */
export type GeneratedBatch = Readonly<{ batch_id: string; quantity: number; type_name: string; prefix: string }>

/** The code this device copied last from the rotation (session only, never stored): reopens it in its batch. */
export type CopiedCoupon = Readonly<{ id: string; batch_id: string; display_code: string; type_name: string; prefix: string }>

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
  /** The last code copied from the rotation on this screen. */
  lastCopied: CopiedCoupon | null = null
  private page = 0
  /** The type an unconfirmed copy names, as it was when sent. */
  issuing: CouponType | null = null
  /** `batches` is a valid answer for `filter` (possibly empty), kept through a cancelled refresh. */
  private batchesLoaded = false
  /** The type an unconfirmed generation names, as it was when sent (its batch keeps that prefix). */
  private generating: CouponType | null = null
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

  /**
   * Types, then the batches of their open year (all years when none is open), as the web page. A prefix tab whose
   * type was deleted or re-prefixed no longer exists, so its filter is cleared rather than left orphaned.
   */
  async load(): Promise<void> {
    await this.loadTypes()
    if (this.typesState.kind !== 'loaded' || !this.types) return
    const prefix = this.filter.prefix
    await this.loadBatches(prefix && !prefixTabs(this.types.types).includes(prefix) ? { ...this.filter, prefix: null } : this.filter)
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
      if (result.error.kind === 'forbidden' || result.error.kind === 'unauthenticated') this.types = null
      // A cancelled refresh keeps the types it had; with none, it ends in a retryable failure, never a spinner.
      this.typesState = message !== null ? { kind: 'failed', message } : this.types ? { kind: 'loaded' } : { kind: 'failed', message: INTERRUPTED }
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

  /** Sets the filter; another filter's rows are dropped at once. */
  private setFilter(filter: BatchFilter) {
    if (filter.search === this.filter.search && filter.prefix === this.filter.prefix) return
    this.filter = filter
    this.batches = []
    this.hasMore = false
    this.batchesLoaded = false
  }

  /** The first page for `filter` (default: the current one). Newest load wins; a failed refresh keeps the rows. */
  async loadBatches(filter: BatchFilter = this.filter): Promise<void> {
    const generation = ++this.batchesGeneration
    this.setFilter(filter)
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
      this.batchesLoaded = true
      this.batchesState = { kind: 'loaded' }
    } else {
      const message = await failure(this.deps.owner, result.error)
      if (generation !== this.batchesGeneration || !this.deps.isCurrent(this.context)) return
      if (result.error.kind === 'forbidden' || result.error.kind === 'unauthenticated') this.dropBatches()
      this.batchesState = message !== null ? { kind: 'failed', message } : this.batchesLoaded ? { kind: 'loaded' } : { kind: 'failed', message: INTERRUPTED }
    }
    this.changed()
  }

  private dropBatches() {
    this.batches = []
    this.hasMore = false
    this.batchesLoaded = false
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
      const message = await failure(this.deps.owner, result.error)
      if (generation !== this.batchesGeneration || !this.deps.isCurrent(this.context)) return
      if (result.error.kind === 'forbidden' || result.error.kind === 'unauthenticated') {
        this.dropBatches()
        this.batchesState = { kind: 'failed', message: message ?? INTERRUPTED }
      } else {
        this.loadMoreError = message
      }
    }
    this.changed()
  }

  /**
   * Generates one batch. The key is created once and kept with the body until the server answers, and becomes the
   * batch id; while it is unconfirmed no other generation starts.
   */
  async generate(type: CouponType, quantity: number): Promise<Outcome<GeneratedBatch> | null> {
    const year = this.types?.year
    if (!year) return null
    const body: GenerateBody = { year_id: year.id, type_id: type.id, quantity }
    const command = { kind: 'generate', label: 'Generate coupons', method: 'post', path: `${this.base}/batches`, body } as const
    if (this.commands.busy || this.commands.pending) {
      // Nothing is sent (BUSY, or null while a command runs); the unconfirmed generation keeps its type.
      const refused = await this.commands.send<GenerateReceipt>(command)
      return refused && !refused.ok ? refused : null
    }
    this.generating = type
    return this.generated(await this.commands.send<GenerateReceipt>(command))
  }

  /**
   * Copies the next code of a type from the rotation shared by every staff member. `reuse` confirms reusing a code
   * already copied this round (the server asks first). A copy keeps its key until answered, so Retry answers the same
   * code; a definitive answer refreshes the types' counts.
   */
  async issue(type: CouponType, reuse = false): Promise<Outcome<IssueReceipt> | null> {
    if (!type.id) return null
    const command = { kind: 'issue', label: `Copy ${type.name} code`, method: 'post', path: `${this.base}/types/${type.id}/issue`, body: { reuse } } as const
    if (this.commands.busy || this.commands.pending) {
      const refused = await this.commands.send<IssueReceipt>(command)
      return refused && !refused.ok ? refused : null
    }
    this.issuing = type
    return this.issued(await this.commands.send<IssueReceipt>(command))
  }

  createType(name: string, prefix: string, color: CouponColor) {
    const year = this.types?.year
    if (!year) return Promise.resolve(null)
    return this.typeCommand({ kind: 'create', label: 'New type', method: 'post', path: `${this.base}/types`, body: { year_id: year.id, name, prefix, color } })
  }

  /** The year's not-yet-created Regular changes through `default` with the year, as a prefix change. */
  changeColor(type: CouponType, color: CouponColor) {
    const year = this.types?.year
    if (!type.id && !year) return Promise.resolve(null)
    const body = type.id ? { color } : { color, year_id: year!.id }
    return this.typeCommand({ kind: 'color', label: 'Change color', method: 'patch', path: `${this.base}/types/${type.id ?? 'default'}`, body })
  }

  /**
   * Saves the type form: one command per changed field (name, prefix, color), in order, stopping at the first that is
   * refused or unconfirmed. Types reload after each definitive answer.
   */
  async saveType(type: CouponType, change: { name: string; prefix: string; color: CouponColor }): Promise<Outcome | null> {
    let last: Outcome | null = { ok: true, value: null }
    if (type.id && change.name !== type.name) last = await this.rename(type, change.name)
    if (last?.ok && change.prefix !== type.prefix) last = await this.changePrefix(type, change.prefix)
    if (last?.ok && change.color !== type.color) {
      const current = this.types?.types.find((t) => t.id === type.id) ?? type
      last = await this.changeColor(current, change.color)
    }
    return last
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

  /** Replays the unconfirmed command with its key and body; a generation answers like `generate`. */
  async retry(): Promise<Outcome<GeneratedBatch | unknown> | null> {
    const pending = this.commands.pending
    if (!pending) return null
    if (pending.kind === 'generate') return this.generated(await this.commands.retry<GenerateReceipt>())
    if (pending.kind === 'issue') return this.issued(await this.commands.retry<IssueReceipt>())
    return this.typesChanged(await this.commands.retry())
  }

  discardPending() {
    if (this.commands.busy) return
    this.generating = null
    this.issuing = null
    this.commands.discard()
  }

  private issued(outcome: Outcome<IssueReceipt> | null): Outcome<IssueReceipt> | null {
    if (!outcome || (!outcome.ok && outcome.uncertain)) return outcome
    const type = this.issuing
    this.issuing = null
    if (outcome.ok && !outcome.value.reuse_required && type) {
      const { coupon } = outcome.value
      this.lastCopied = { id: coupon.id, batch_id: coupon.batch_id, display_code: coupon.display_code, type_name: type.name, prefix: type.prefix }
    }
    void this.loadTypes()
    return outcome
  }

  private async typeCommand(command: Omit<PendingCommand, 'key'>) {
    return this.typesChanged(await this.commands.send(command))
  }

  /** A definitive answer to a type command reloads the types, their tabs and the batch list once. */
  private typesChanged<T>(outcome: Outcome<T> | null): Outcome<T> | null {
    if (outcome && (outcome.ok || !outcome.uncertain)) void this.load()
    return outcome
  }

  /**
   * A definitive answer to a generation. Success clears the filters so the new batch is listed, and refreshes once:
   * the batches, or types and batches when it created the year's Regular (a null id that now exists).
   */
  private generated(outcome: Outcome<GenerateReceipt> | null): Outcome<GeneratedBatch> | null {
    if (!outcome) return null
    if (!outcome.ok) {
      if (outcome.uncertain) return outcome
      this.generating = null
      void this.loadBatches()
      return outcome
    }
    const type = this.generating
    this.generating = null
    this.setFilter(DEFAULT_BATCH_FILTER)
    void (type && !type.id ? this.load() : this.loadBatches(DEFAULT_BATCH_FILTER))
    return { ok: true, value: { ...outcome.value, type_name: type?.name ?? '', prefix: type?.prefix ?? '' } }
  }
}

/** One batch's coupons and unused-code revocation (managers). Codes are cleared when the screen closes. */
export class CouponBatchModel extends Model {
  state: LoadState = { kind: 'idle' }
  codes: readonly Coupon[] = []
  manager = false
  /** `codes` is a valid answer (possibly empty), kept through a cancelled refresh. */
  private loaded = false
  private disposed = false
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
    this.commands = new Commands({ context, deps, notify: () => this.changed(), lost: () => this.drop(true) })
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
    if (this.disposed) return
    const generation = ++this.generation
    this.state = { kind: 'loading' }
    this.changed()
    const result = await this.deps.api.get<CouponBatchCodes>(`${this.base}/batches/${this.batchId}`)
    if (generation !== this.generation || !this.deps.isCurrent(this.context)) return
    if (result.ok) {
      this.codes = result.value.codes
      this.manager = result.value.manager
      this.loaded = true
      this.state = { kind: 'loaded' }
    } else {
      // Lost access (403) or a lost session (401) drops the codes before anything else can run.
      if (result.error.kind === 'forbidden' || result.error.kind === 'unauthenticated') this.drop()
      const message = await failure(this.deps.owner, result.error)
      if (generation !== this.generation || !this.deps.isCurrent(this.context)) return
      this.state = message !== null ? { kind: 'failed', message } : this.loaded ? { kind: 'loaded' } : { kind: 'failed', message: INTERRUPTED }
    }
    this.changed()
  }

  /** Revokes one unused code; the server refuses redeemed codes and non-managers. */
  async revoke(coupon: Pick<Coupon, 'id' | 'status'>): Promise<Outcome | null> {
    if (coupon.status !== 'unused') return null
    return this.finish(await this.commands.send({ kind: 'revoke', label: 'Revoke coupon', method: 'post', path: `${this.base}/codes/${coupon.id}/revoke`, body: {} }))
  }

  /**
   * Records codes copied or shared outside the rotation (unused ones only), so every staff member's rotation skips
   * them. They show as copied at once; the batch reloads after the server answers.
   */
  async markCopied(ids: readonly string[]): Promise<Outcome | null> {
    const unused = new Set(this.codes.filter((c) => c.status === 'unused').map((c) => c.id))
    const marked = ids.filter((id) => unused.has(id))
    if (!marked.length) return null
    const now = new Date().toISOString()
    this.codes = this.codes.map((c) => unused.has(c.id) && marked.includes(c.id) ? { ...c, copied_at: now } : c)
    this.changed()
    return this.finish(await this.commands.send({ kind: 'copied', label: 'Record copied codes', method: 'post', path: `${this.base}/codes/copied`, body: { coupon_ids: marked } }))
  }

  async retry() {
    return this.finish(await this.commands.retry())
  }

  discardPending() {
    this.commands.discard()
  }

  /**
   * The printed codes of `ids` for sharing, or null unless this batch is still open for the current academy selection
   * and every one of them is still unused. Checked again when the share sheet opens, after any confirmation.
   */
  shareable(ids: readonly string[]): readonly string[] | null {
    if (this.disposed || !this.loaded || !ids.length || !this.deps.isCurrent(this.context)) return null
    const byId = new Map(this.codes.map((c) => [c.id, c]))
    const codes = ids.map((id) => byId.get(id))
    return codes.every((c) => c?.status === 'unused') ? codes.map((c) => c!.display_code) : null
  }

  /** Drops the codes and ignores late answers (the screen closed or the academy changed). */
  dispose() {
    this.disposed = true
    this.generation += 1
    this.codes = []
    this.loaded = false
  }

  /** Forgets the codes. A command that lost access also ends the screen's content in a retryable failure. */
  private drop(command = false) {
    this.codes = []
    this.loaded = false
    if (command) this.state = { kind: 'failed', message: NO_ACCESS }
    this.changed()
  }

  private finish(outcome: Outcome | null) {
    if (outcome && (outcome.ok || !outcome.uncertain)) void this.load()
    return outcome
  }
}

/** How a share request ended. `stale`: the codes or the academy changed before the share sheet opened. */
export type ShareResult = 'shared' | 'dismissed' | 'stale' | 'failed'
export type ShareFn = (content: { message: string }) => Promise<{ action: string }>

/**
 * Opens the system share sheet for unused codes of the batch, re-checking them first. Dismissing the sheet is the
 * user's choice, not an error; a sheet that can't open is reported without the codes (never logged).
 */
export async function shareCodes(model: CouponBatchModel, ids: readonly string[], heading: string, share: ShareFn): Promise<ShareResult> {
  const codes = model.shareable(ids)
  if (!codes) return 'stale'
  try {
    const result = await share({ message: [heading, ...codes].join('\n') })
    return result.action === 'dismissedAction' ? 'dismissed' : 'shared'
  } catch {
    return 'failed'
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
