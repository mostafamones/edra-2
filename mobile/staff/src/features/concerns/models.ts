// Concerns models over the bearer API, each owned by the account scope and academy selection it was made in:
// stale answers never commit, 401 signs out, 403 FORBIDDEN drops access (NOT_PERMITTED is a role refusal).
import { ApiError, UNREADABLE_RESPONSE, type ApiClient } from '../../core/api.ts'
import { Model } from '../../core/model.ts'
import type { ConcernLive } from '../../platform/services/realtime.ts'
import type { AcademyContext, AccountScope } from '../../core/ownership.ts'
import { recordKey, toRecordRef, type ConcernLinkRecord, type ConcernLinkRef, type ConcernRecord } from '../records/contract.ts'
import { createCombinedConcernRecordSource, type RecordSearchSource } from '../records/sources.ts'
import {
  decodeAttachment, decodeDetail, decodeHistory, decodeInboxPage, decodeLinks, decodeMessage, decodeSearch, decodeStaff, decodeWindow,
  type Attachment, type Detail, type HistoryItem, type InboxRow, type Message, type SearchHit, type StaffMember,
} from './api.ts'

export type ConcernDeps = Readonly<{
  api: Pick<ApiClient, 'get' | 'post' | 'patch' | 'put' | 'delete'>
  scope: AccountScope
  context: AcademyContext
  isCurrent: (context: AcademyContext) => boolean
  onUnauthenticated: () => void | Promise<void>
  onForbidden: () => void | Promise<void>
  newId: () => string
  /** The signed-in staff member (own receipt, own messages). */
  userId: string
  /** Device uploads/downloads; null where attachments aren't available (tests, an older build). */
  media?: ConcernMedia | null
  /** Realtime hints for open threads; without it (tests, missing configuration) threads catch up on foreground. */
  live?: ConcernLive | null
}>

/** Rejoining re-runs channel authorization, so removed or suspended staff stop receiving hints (as on the web). */
const LIVE_REJOIN_MS = 20 * 60_000
/** Without a live channel, catch up on this interval instead. */
const LIVE_FALLBACK_MS = 15_000
const LIVE_COALESCE_MS = 150

export type Load = { kind: 'idle' | 'loading' | 'loaded' } | { kind: 'failed'; message: string }

const NETWORK = "Can't reach the server. Check your connection and try again."
const UNCERTAIN = "Couldn't confirm this change. Try again."
const LOST = 'You no longer have access to this conversation.'

/** Whether a failure leaves the outcome unknown (retry with the same key) rather than refused. */
export function uncertainFailure(error: unknown): boolean {
  if (!(error instanceof ApiError)) return true
  if (error.kind === 'network' || error.kind === 'cancelled') return true
  const f = error.failure
  return !!f && error.kind === 'rejected' && (f.status === 429 || f.status >= 500 || f.code === UNREADABLE_RESPONSE)
}

/**
 * One idempotency key per logical action: retrying the same unchanged action reuses it, a different payload gets a
 * new one, and a settled outcome (success or a definitive refusal) forgets it.
 */
export class RetryKeys {
  private readonly keys = new Map<string, string>()
  private readonly newId: () => string
  constructor(newId: () => string) {
    this.newId = newId
  }
  key(action: string, payload: unknown): { key: string; settle: () => void } {
    const slot = `${action}:${JSON.stringify(payload)}`
    let key = this.keys.get(slot)
    if (!key) this.keys.set(slot, (key = this.newId()))
    return { key, settle: () => void this.keys.delete(slot) }
  }
}

/**
 * Access-loss notices shared by the models of one academy selection: a concern id (that conversation ended for this
 * person) or null (the whole academy). Each model drops what it cached from it.
 */
const evictions = new WeakMap<ConcernDeps, Set<(concernId: string | null) => void>>()
function listeners(deps: ConcernDeps) {
  let set = evictions.get(deps)
  if (!set) evictions.set(deps, (set = new Set()))
  return set
}

abstract class Owned extends Model {
  protected readonly deps: ConcernDeps
  constructor(deps: ConcernDeps) {
    super()
    this.deps = deps
  }
  private readonly onEviction = (id: string | null) => this.evict(id)
  protected observeAccess() {
    listeners(this.deps).add(this.onEviction)
  }
  protected stopObservingAccess() {
    listeners(this.deps).delete(this.onEviction)
  }
  /** Which concern a FORBIDDEN from this model means (null: the academy). */
  protected get scopeId(): string | null {
    return null
  }
  /** Drops cached data for a concern (or, for null, everything) and invalidates outstanding loads. */
  protected evict(_concernId: string | null) {}
  protected get base() {
    return `api/v1/academies/${encodeURIComponent(this.deps.context.academyId)}/concerns`
  }
  protected get current() {
    return this.deps.scope.isActive && this.deps.isCurrent(this.deps.context)
  }
  protected opts<T>(decode?: (v: unknown) => T) {
    return { signal: this.deps.scope.signal, structuredErrors: true, ...(decode ? { decode } : {}) }
  }
  /** Active academy staff, for choosing participants. */
  async staff(): Promise<readonly StaffMember[] | string> {
    try {
      return await this.deps.api.get(`${this.base}/staff`, this.opts(decodeStaff))
    } catch (error) {
      return this.failure(error) ?? "Couldn't load staff."
    }
  }
  /** Access to this concern (or the academy) ended: every model of the selection drops what it cached from it. */
  protected lostAccess() {
    for (const listener of [...listeners(this.deps)]) listener(this.scopeId)
  }

  /** A message to show, or null when the failure was handled (sign-out, cancelled). */
  protected failure(error: unknown): string | null {
    const kind = error instanceof ApiError ? error.kind : 'network'
    const failure = error instanceof ApiError ? error.failure : null
    if (kind === 'unauthenticated') return void this.deps.onUnauthenticated(), null
    if (kind === 'cancelled') return null
    // 403 NOT_PERMITTED is a role refusal of this one command; access continues.
    if (failure?.code === 'NOT_PERMITTED') return failure.message || "You can't do that in this conversation."
    if (kind === 'forbidden' || failure?.code === 'FORBIDDEN') {
      this.lostAccess()
      void this.deps.onForbidden()
      return LOST
    }
    if (kind === 'network') return NETWORK
    if (failure && (failure.status === 429 || failure.status >= 500 || failure.code === UNREADABLE_RESPONSE)) return UNCERTAIN
    return failure?.message ?? (error instanceof Error ? error.message : 'Something went wrong. Try again.')
  }
}

/** The academy's inbox: ongoing (first pages, Staff room pinned by the server) and, on request, settled. */
export class InboxModel extends Owned {
  rows: readonly InboxRow[] = []
  state: Load = { kind: 'idle' }
  settledLoaded = false
  loadedAt: Date | null = null
  private generation = 0

  protected override evict(concernId: string | null) {
    if (concernId === null) {
      this.generation++
      this.rows = []
      this.settledLoaded = false
      this.loadedAt = null
      this.state = { kind: 'idle' }
    } else {
      // A load already in flight may still list it: its answer is dropped.
      this.generation++
      if (this.state.kind === 'loading') this.state = { kind: this.rows.length ? 'loaded' : 'idle' }
      this.rows = this.rows.filter((r) => r.id !== concernId)
    }
    this.changed()
  }

  async load(withSettled = this.settledLoaded): Promise<void> {
    this.observeAccess()
    const generation = ++this.generation
    this.state = { kind: 'loading' }
    this.changed()
    try {
      const statuses: ('ongoing' | 'settled')[] = withSettled ? ['ongoing', 'settled'] : ['ongoing']
      const rows: InboxRow[] = []
      for (const status of statuses) {
        let cursor = ''
        for (let page = 0; page < 4; page++) {
          const result = await this.deps.api.get(`${this.base}?status=${status}&limit=50${cursor}`, this.opts(decodeInboxPage))
          rows.push(...result.rows)
          const last = result.rows.at(-1)
          if (!result.hasMore || !last) break
          cursor = `&before_updated_at=${encodeURIComponent(last.updatedAt)}&before_id=${last.id}`
        }
      }
      if (generation !== this.generation || !this.current) return
      this.rows = rows
      this.settledLoaded = withSettled
      this.loadedAt = new Date()
      this.state = { kind: 'loaded' }
    } catch (error) {
      if (generation !== this.generation || !this.current) return
      const message = this.failure(error)
      // A failed refresh keeps the rows already shown.
      this.state = message === null ? { kind: this.rows.length ? 'loaded' : 'idle' } : { kind: 'failed', message }
    }
    this.changed()
  }
}

/** Server search over titles and messages of permitted concerns; the newest query wins. */
export class SearchModel extends Owned {
  hits: readonly SearchHit[] = []
  state: Load = { kind: 'idle' }
  query = ''
  private generation = 0

  protected override evict(concernId: string | null) {
    // A pending search can return a revoked discussion even before its first hit is visible.
    this.generation++
    this.hits = concernId === null ? [] : this.hits.filter((h) => h.concernId !== concernId)
    if (concernId === null || this.state.kind === 'loading') this.state = { kind: 'idle' }
    this.changed()
  }

  async search(query: string): Promise<void> {
    this.observeAccess()
    const q = query.trim().slice(0, 200)
    const generation = ++this.generation
    this.query = q
    if (!q) {
      this.hits = []
      this.state = { kind: 'idle' }
      return this.changed()
    }
    this.state = { kind: 'loading' }
    this.changed()
    try {
      const hits = await this.deps.api.get(`${this.base}/search?q=${encodeURIComponent(q)}`, this.opts(decodeSearch))
      if (generation !== this.generation || !this.current) return
      this.hits = hits
      this.state = { kind: 'loaded' }
    } catch (error) {
      if (generation !== this.generation || !this.current) return
      this.state = { kind: 'failed', message: this.failure(error) ?? 'Search failed.' }
    }
    this.changed()
  }
}

/** A message waiting for acknowledgment; its id and record refs are reused unchanged on every retry. */
export type Outgoing = Readonly<{
  messageId: string
  body: string | null
  mentions: readonly string[]
  replyToId: string | null
  attachments: readonly Attachment[]
  records: readonly ConcernLinkRef[]
  previewRecords: readonly ConcernLinkRecord[]
}>

export type CommandOutcome = { ok: true } | { ok: false; message: string; uncertain: boolean }

export type SaveLinksOutcome =
  | Readonly<{ ok: true; links: readonly ConcernRecord[] }>
  | Readonly<{
      ok: false
      message: string
      uncertain: boolean
      partial: boolean
      appliedAdd: readonly ConcernLinkRef[]
      appliedRemove: readonly ConcernLinkRef[]
      code: string | null
    }>

export const RECORD_LIMITS = { perMessage: 10, perConcern: 50 } as const

/** A chosen photo, document or recorded voice note on this device, before it is uploaded. */
export type LocalFile = Readonly<{
  uri: string
  name: string
  mimeType: string | null
  bytes: number
  kind: 'file' | 'voice'
  durationSeconds: number | null
  /** Made by the app (a recording or a picker copy): deleted once sent or discarded. */
  temporary: boolean
}>

/** Device transfers, kept outside the model: raw byte upload to a signed URL and authorized download to a file. */
export type ConcernMedia = Readonly<{
  /** PUT the file's bytes to the one-time URL (`x-upsert: false`); a 409 means they already arrived. */
  upload(url: string, file: LocalFile, signal: AbortSignal): Promise<void>
  /** A fresh authorized download into a private file (no cache: access is rechecked on every open). */
  download(path: string, attachment: Attachment, signal: AbortSignal): Promise<string>
  /** Deletes a downloaded copy once it is no longer shown or played. */
  discard(uri: string): void
  /** Deletes an app-made temporary file (never a user's original). */
  release(file: LocalFile): void
}>

export const ATTACHMENT_LIMITS = { count: 10, bytes: 25 * 1024 * 1024, voiceSeconds: 300 } as const

/** An attachment being prepared for the next message, by its idempotent attachment id. */
export type Pending = Readonly<{
  id: string
  file: LocalFile
  state: 'uploading' | 'ready' | 'failed'
  attachment: Attachment | null
  error: string | null
}>

export type SendResult = 'sent' | 'pending' | 'refused' | 'ignored'

/**
 * One conversation: newest messages and earlier pages, catch-up from the window's cursor, the detail (participants,
 * receipts, permissions), sending text and attachments with replies and mentions (idempotent by message and
 * attachment ids), editing, deleting, reactions, mute and lifecycle commands. Read receipts move only when there is
 * something unread. Losing access drops everything cached from the conversation.
 */
export class ThreadModel extends Owned {
  readonly concernId: string
  state: Load = { kind: 'loading' }
  messages: readonly Message[] = []
  hasMore = false
  loadingEarlier = false
  earlierError: string | null = null
  refreshing = false
  cursor = 0
  detail: Detail | null = null
  links: readonly ConcernRecord[] = []
  linksState: Load = { kind: 'idle' }
  outgoing: Outgoing | null = null
  sending = false
  sendError: { message: string; uncertain: boolean } | null = null
  /** A definitively refused message, returned to the composer once (stored body with `<@id>` tokens). */
  returned: Readonly<{ body: string; mentions: readonly string[] }> | null = null
  /** A voice note uploading to be sent on its own: its bubble shows (with the reply) before the message exists. */
  voiceDraft: Readonly<{ id: string; file: LocalFile; replyToId: string | null }> | null = null
  pending: readonly Pending[] = []
  pendingRecords: readonly ConcernLinkRecord[] = []
  busy = false
  /** Access ended (FORBIDDEN): the conversation can't be reloaded from here. */
  lost = false
  private generation = 0
  private linksGeneration = 0
  private readonly formalOption: boolean
  private readSeq: number
  private readonly keys: RetryKeys
  private readonly uploads = new Map<string, AbortController>()
  private readonly inflight = new Map<string, Promise<void>>()
  /** Downloads in flight and the private copies currently shown or played (deleted on close, dispose, access loss). */
  private readonly opening = new Set<AbortController>()
  private readonly opened = new Set<string>()
  private refreshToken = 0
  private earlierToken = 0

  /** `lastReadSeq` from the inbox row (when known): nothing is posted unless newer messages arrive. */
  constructor(deps: ConcernDeps, concernId: string, lastReadSeq = -1, options?: { formal?: boolean }) {
    super(deps)
    this.concernId = concernId
    this.readSeq = lastReadSeq
    this.formalOption = options?.formal === true
    this.keys = new RetryKeys(deps.newId)
  }

  private get path() {
    return `${this.base}/${encodeURIComponent(this.concernId)}`
  }

  /** Whether this thread supports formal concern-level linked records (never private chats or Staff room). */
  get isFormal() {
    return this.formalOption && !this.detail?.direct
  }

  get settled() {
    return this.detail?.status === 'settled'
  }

  /** Whether new messages, attachments and reactions are possible (loaded, ongoing, access kept). */
  get writable() {
    return this.state.kind === 'loaded' && !!this.detail && !this.settled
  }

  get canAttach() {
    return this.writable && !!this.deps.media && this.pending.length < ATTACHMENT_LIMITS.count
  }

  get canAttachRecord() {
    return this.writable && this.pendingRecords.length < RECORD_LIMITS.perMessage
  }

  protected override get scopeId() {
    return this.concernId
  }

  /** Whether a pending attachment belongs to an unconfirmed send (it can't be removed or retried until then). */
  isLocked(id: string) {
    return !!this.outgoing?.attachments.some((a) => a.id === id)
  }

  /** Whether a staged message record belongs to an unconfirmed send. */
  isRecordLocked(ref: Pick<ConcernLinkRef, 'kind' | 'id'>) {
    const key = recordKey(ref)
    return !!this.outgoing?.records.some((r) => recordKey(r) === key)
  }

  /** Combined scrollable record search source bound to this conversation, academy selection and access eviction. */
  createRecordSource(): RecordSearchSource<ConcernLinkRecord> {
    return createCombinedConcernRecordSource(
      {
        api: this.deps.api,
        context: this.deps.context,
        scope: this.deps.scope,
        isCurrent: this.deps.isCurrent,
        onUnauthenticated: () => {
          void this.deps.onUnauthenticated()
        },
        onForbidden: () => {
          this.lostAccess()
          void this.deps.onForbidden()
        },
      },
      this.deps.context,
      this.concernId,
    )
  }

  /** Access to this conversation (or the academy) ended: nothing cached from it survives, and no work resumes. */
  protected override evict(concernId: string | null) {
    if (concernId !== null && concernId !== this.concernId) return
    this.generation++
    this.linksGeneration++
    this.lost = true
    this.stopLive()
    this.stopTransfers()
    for (const p of this.pending) this.deps.media?.release(p.file)
    this.messages = []
    this.detail = null
    this.links = []
    this.linksState = { kind: 'idle' }
    this.cachedHistory = null
    this.cachedStaff = null
    this.pending = []
    this.pendingRecords = []
    this.outgoing = null
    this.returned = null
    this.voiceDraft = null
    this.sendError = null
    this.hasMore = false
    this.sending = this.busy = this.refreshing = this.loadingEarlier = false
    this.earlierError = null
    this.state = { kind: 'failed', message: LOST }
    this.changed()
  }

  private stopTransfers() {
    for (const c of this.uploads.values()) c.abort()
    this.uploads.clear()
    for (const c of this.opening) c.abort()
    this.opening.clear()
    for (const uri of this.opened) this.deps.media?.discard(uri)
    this.opened.clear()
  }

  async load(): Promise<void> {
    if (this.lost) return
    this.observeAccess()
    const generation = ++this.generation
    if (!this.messages.length) this.state = { kind: 'loading' }
    this.changed()
    try {
      const [window, detail] = await Promise.all([
        this.deps.api.get(`${this.path}/messages`, this.opts(decodeWindow)),
        this.deps.api.get(this.path, this.opts(decodeDetail)),
      ])
      if (generation !== this.generation || !this.current) return
      this.adoptFirst(window, detail)
      void this.markRead()
      if (this.isFormal) void this.loadLinks()
      this.startLive()
      void this.prefetchDetails()
    } catch (error) {
      if (generation !== this.generation || !this.current) return
      const message = this.failure(error)
      if (this.state.kind === 'failed' && !this.detail) return // access lost: already cleared
      if (!this.messages.length) this.state = { kind: 'failed', message: message ?? "Couldn't load messages. Try again." }
    }
    this.changed()
  }

  private adoptFirst(window: Awaited<ReturnType<typeof decodeWindow>>, detail: Detail) {
    this.messages = merge(window.messages, [])
    this.hasMore = window.hasMore
    this.cursor = window.cursor
    this.detail = detail
    if (detail.direct) {
      this.links = []
      this.linksState = { kind: 'idle' }
    }
    // The server's receipt for this person: opening a conversation already read posts nothing.
    const own = detail.participants.find((p) => p.userId === this.deps.userId)
    if (own) this.readSeq = Math.max(this.readSeq, own.lastReadSeq)
    this.state = { kind: 'loaded' }
  }

  /**
   * Reads the newest messages, the detail and (for concerns) the linked records ahead of opening, with no side
   * effects: nothing is marked read and no live channel joins. A failure leaves the model as new, so opening loads
   * normally.
   */
  async preload(): Promise<void> {
    if (this.lost || this.messages.length) return
    this.observeAccess()
    const generation = ++this.generation
    try {
      const [window, detail] = await Promise.all([
        this.deps.api.get(`${this.path}/messages`, this.opts(decodeWindow)),
        this.deps.api.get(this.path, this.opts(decodeDetail)),
      ])
      if (generation !== this.generation || !this.current) return
      this.adoptFirst(window, detail)
      this.changed()
      // Linked records too: the header's "participants · attachments" line and the details sheet need them.
      if (this.isFormal) await this.loadLinks()
    } catch {
      // Silent: the conversation loads (and reports) when opened.
    }
  }

  /** Applies new, edited and deleted messages and reactions since the cursor, then the detail (foreground, pull). */
  async catchUp(): Promise<void> {
    if (this.state.kind !== 'loaded') return this.load()
    // One catch-up at a time: a hint arriving mid-way runs one more pass after it (nothing is missed or doubled).
    if (this.catchingUp) {
      this.catchUpAgain = true
      return
    }
    this.catchingUp = true
    try {
      await this.catchUpOnce()
    } finally {
      this.catchingUp = false
      if (this.catchUpAgain && this.current && !this.lost) {
        this.catchUpAgain = false
        void this.catchUp()
      }
    }
  }

  private catchingUp = false
  private catchUpAgain = false
  private live: { leave: () => void; rejoin: ReturnType<typeof setTimeout> } | null = null
  private poll: ReturnType<typeof setInterval> | null = null
  private liveSync: ReturnType<typeof setTimeout> | null = null

  /**
   * Joins the conversation's private channel (the web's live thread): commit hints catch up from the change feed,
   * a dropped channel polls until it is back, and rejoining periodically re-runs the server's channel authorization.
   */
  private startLive() {
    if (this.live || !this.deps.live || this.lost || !this.current) return
    const leave = this.deps.live.join({ academyId: this.deps.context.academyId, concernId: this.concernId, userId: this.deps.userId }, {
      changed: (revision) => { if (revision === null || revision > this.cursor) this.syncSoon() },
      refresh: () => this.syncSoon(),
      status: (live) => {
        if (!live) return this.startPolling()
        this.stopPolling()
        this.syncSoon() // anything committed while disconnected
      },
    })
    const rejoin = setTimeout(() => { this.stopLive(); this.startLive() }, LIVE_REJOIN_MS)
    this.live = { leave, rejoin }
  }

  private stopLive() {
    if (this.live) {
      clearTimeout(this.live.rejoin)
      this.live.leave()
      this.live = null
    }
    this.stopPolling()
    if (this.liveSync) clearTimeout(this.liveSync)
    this.liveSync = null
  }

  private syncSoon() {
    if (this.liveSync) return
    this.liveSync = setTimeout(() => {
      this.liveSync = null
      if (this.current && !this.lost) void this.catchUp()
    }, LIVE_COALESCE_MS)
  }

  private startPolling() {
    this.poll ??= setInterval(() => { if (this.current && !this.lost) void this.catchUp() }, LIVE_FALLBACK_MS)
  }

  private stopPolling() {
    if (this.poll) clearInterval(this.poll)
    this.poll = null
  }

  private async catchUpOnce(): Promise<void> {
    const generation = this.generation
    const token = ++this.refreshToken
    this.refreshing = true
    this.changed()
    try {
      for (let i = 0; i < 10; i++) {
        const window = await this.deps.api.get(`${this.path}/messages/changes?after_revision=${this.cursor}`, this.opts(decodeWindow))
        if (generation !== this.generation || !this.current) return
        this.messages = merge(window.messages, this.messages)
        this.cursor = Math.max(this.cursor, window.cursor)
        if (!window.hasMore) break
      }
      const detail = await this.deps.api.get(this.path, this.opts(decodeDetail))
      if (generation !== this.generation || !this.current) return
      this.detail = detail
      if (this.outgoing && this.messages.some((m) => m.id === this.outgoing!.messageId)) {
        const reconciled = this.outgoing
        this.outgoing = null
        this.sendError = null
        this.releaseSent(reconciled)
      }
      void this.markRead()
      if (this.isFormal) void this.loadLinks()
    } catch (error) {
      if (generation === this.generation && this.current) this.failure(error)
    } finally {
      // Cleared by whichever refresh is newest, even when a reload advanced the generation meanwhile.
      if (token === this.refreshToken && this.current) {
        this.refreshing = false
        this.changed()
      }
    }
  }

  async loadEarlier(): Promise<void> {
    const first = this.messages[0]
    if (!first || !this.hasMore || this.loadingEarlier) return
    const generation = this.generation
    const token = ++this.earlierToken
    this.loadingEarlier = true
    this.earlierError = null
    this.changed()
    try {
      const window = await this.deps.api.get(`${this.path}/messages?before_seq=${first.seq}`, this.opts(decodeWindow))
      if (generation !== this.generation || !this.current) return
      this.messages = merge(window.messages, this.messages)
      this.hasMore = window.hasMore
    } catch (error) {
      if (generation === this.generation && this.current) this.earlierError = this.failure(error)
    } finally {
      if (token === this.earlierToken && this.current) {
        this.loadingEarlier = false
        this.changed()
      }
    }
  }

  /** Moves the receipt to the newest loaded message, only when something newer than the known receipt is loaded. */
  private async markRead() {
    const seq = this.messages.at(-1)?.seq ?? 0
    if (seq <= this.readSeq) return
    const previous = this.readSeq
    this.readSeq = seq
    try {
      await this.deps.api.post(`${this.path}/read`, { seq }, null, this.opts())
    } catch (error) {
      if (!this.current) return
      this.readSeq = previous
      // Access loss (FORBIDDEN) evicts like any other read; other receipt failures stay quiet and retry next time.
      if (error instanceof ApiError && (error.kind === 'unauthenticated' || (error.kind === 'forbidden' && error.failure?.code !== 'NOT_PERMITTED'))) this.failure(error)
    }
  }

  /** Loads formal concern linked records independently of the message list so failures degrade gracefully. */
  async loadLinks(): Promise<void> {
    if (this.lost || !this.isFormal || !this.current) return
    const generation = this.generation
    const linksGen = ++this.linksGeneration
    // A refresh keeps what was read (none is an answer too), so the header never drops back to loading.
    const had = this.linksState.kind === 'loaded'
    if (!had) this.linksState = { kind: 'loading' }
    this.changed()
    try {
      const items = await this.deps.api.get(`${this.path}/links`, this.opts(decodeLinks))
      if (generation !== this.generation || linksGen !== this.linksGeneration || !this.current || !this.isFormal) return
      this.links = items
      this.linksState = { kind: 'loaded' }
    } catch (error) {
      if (generation !== this.generation || linksGen !== this.linksGeneration || !this.current) return
      const message = this.failure(error)
      if (this.lost) return
      this.linksState = message === null
        ? { kind: had ? 'loaded' : 'idle' }
        : { kind: 'failed', message }
    }
    this.changed()
  }

  /**
   * Saves staged formal concern record link changes (removals first to free capacity, then additions).
   * Reloads authoritative server truth if a call fails midway so partial saves never leave stale state.
   */
  async saveLinks(
    add: readonly ConcernLinkRef[],
    remove: readonly ConcernLinkRef[],
  ): Promise<SaveLinksOutcome> {
    if (this.busy || !this.current || !this.isFormal) {
      return { ok: false, message: 'Busy.', uncertain: false, partial: false, appliedAdd: [], appliedRemove: [], code: null }
    }
    if (add.length + remove.length === 0) {
      return { ok: true, links: this.links }
    }
    const generation = this.generation
    this.busy = true
    this.changed()
    const appliedRemove: ConcernLinkRef[] = []
    const appliedAdd: ConcernLinkRef[] = []
    let latest: readonly ConcernRecord[] = this.links
    try {
      for (const ref of remove) {
        const qs = new URLSearchParams({ kind: ref.kind, entity_id: ref.id })
        latest = await this.deps.api.delete(`${this.path}/links?${qs.toString()}`, null, this.opts(decodeLinks))
        if (generation !== this.generation || !this.current) {
          return { ok: false, message: '', uncertain: false, partial: false, appliedAdd, appliedRemove, code: null }
        }
        appliedRemove.push(ref)
        this.links = latest
        this.linksState = { kind: 'loaded' }
      }
      for (const ref of add) {
        latest = await this.deps.api.post(`${this.path}/links`, { kind: ref.kind, entity_id: ref.id }, null, this.opts(decodeLinks))
        if (generation !== this.generation || !this.current) {
          return { ok: false, message: '', uncertain: false, partial: false, appliedAdd, appliedRemove, code: null }
        }
        appliedAdd.push(ref)
        this.links = latest
        this.linksState = { kind: 'loaded' }
      }
      return { ok: true, links: this.links }
    } catch (error) {
      const uncertain = uncertainFailure(error)
      const code = error instanceof ApiError ? error.failure?.code ?? null : null
      const baseMessage = this.failure(error)
      const partial = appliedRemove.length + appliedAdd.length > 0
      if (generation === this.generation && this.current && !this.lost) {
        // Reload server truth so any already-applied mutations match the server exactly.
        try {
          const fresh = await this.deps.api.get(`${this.path}/links`, this.opts(decodeLinks))
          if (generation === this.generation && this.current && !this.lost) {
            this.links = fresh
            this.linksState = { kind: 'loaded' }
          }
        } catch {
          // Keep last known links; UI still shows failure and retry.
        }
        if (code === 'CONCERN_SETTLED' || code === 'NOT_PERMITTED') {
          void this.catchUp()
        }
      }
      const fallback = code === 'RECORD_UNAVAILABLE'
        ? 'One or more records are no longer available.'
        : uncertain
          ? UNCERTAIN
          : baseMessage ?? "Couldn't save linked records."
      const message = partial ? `Some changes were saved before an error occurred. ${fallback}` : fallback
      return { ok: false, message, uncertain, partial, appliedAdd, appliedRemove, code }
    } finally {
      if (this.current) {
        this.busy = false
        this.changed()
      }
    }
  }

  /** Stages an available academy record for the next message (ordered, distinct, max 10). */
  attachRecord(record: ConcernLinkRecord): string | null {
    if (!this.writable) return this.settled ? 'This concern is settled.' : "Can't attach records right now."
    if (record.label === null) return 'This record is unavailable.'
    const key = recordKey(record)
    if (this.pendingRecords.some((r) => recordKey(r) === key)) return null
    if (this.pendingRecords.length >= RECORD_LIMITS.perMessage) {
      return `Up to ${RECORD_LIMITS.perMessage} records per message.`
    }
    this.pendingRecords = [...this.pendingRecords, record]
    this.changed()
    return null
  }

  /** Removes a staged message record unless it belongs to an unconfirmed send. */
  removePendingRecord(ref: Pick<ConcernLinkRef, 'kind' | 'id'>): void {
    if (this.isRecordLocked(ref)) return
    const key = recordKey(ref)
    const next = this.pendingRecords.filter((r) => recordKey(r) !== key)
    if (next.length === this.pendingRecords.length) return
    this.pendingRecords = next
    this.changed()
  }

  /** Reserves, uploads and verifies a file for the next message. Limits are checked first; the server rechecks. */
  async attach(file: LocalFile): Promise<string | null> {
    const refuse = (message: string) => (this.deps.media?.release(file), message)
    if (!this.canAttach) return refuse(this.settled ? 'This concern is settled.' : `Up to ${ATTACHMENT_LIMITS.count} attachments per message.`)
    if (file.bytes <= 0) return refuse("This file is empty.")
    if (file.bytes > ATTACHMENT_LIMITS.bytes) return refuse('Files can be up to 25 MB.')
    if (file.kind === 'voice' && (file.durationSeconds ?? 0) > ATTACHMENT_LIMITS.voiceSeconds) return refuse('Voice notes can be up to 5 minutes.')
    const id = this.deps.newId()
    this.pending = [...this.pending, { id, file, state: 'uploading', attachment: null, error: null }]
    this.changed()
    this.track(id)
    return null
  }

  /**
   * Records are sent alone: uploads the voice note, then sends it (with the reply, if any) as its own message. A
   * failed upload stays in the composer with Retry.
   */
  async sendVoice(file: LocalFile, replyToId: string | null): Promise<SendResult | string> {
    if (this.outgoing || this.pending.length || this.pendingRecords.length || !this.writable) return (this.deps.media?.release(file), 'ignored')
    const refused = await this.attach(file)
    if (refused) return refused
    const id = this.pending.at(-1)!.id
    const generation = this.generation
    this.voiceDraft = { id, file, replyToId }
    this.changed()
    try {
      await this.inflight.get(id)
      if (this.pending.find((p) => p.id === id)?.state !== 'ready') return 'ignored'
      return await this.send({ body: '', mentions: [], replyToId })
    } finally {
      // The outgoing message (or, after a failed upload, the composer's Retry row) takes over from the draft.
      if (generation === this.generation && this.voiceDraft?.id === id) {
        this.voiceDraft = null
        this.changed()
      }
    }
  }

  private track(id: string) {
    const run = this.upload(id).finally(() => this.inflight.delete(id))
    this.inflight.set(id, run)
  }

  /** Retries a failed upload with the same attachment id (the reservation is retry-safe). */
  retryAttachment(id: string) {
    const p = this.pending.find((x) => x.id === id)
    if (!p || p.state !== 'failed' || !this.writable || this.isLocked(id)) return
    this.update(id, { state: 'uploading', error: null })
    this.track(id)
  }

  /** Removes an unsent attachment: the device copy is released and the server reservation discarded. */
  discardAttachment(id: string) {
    const p = this.pending.find((x) => x.id === id)
    if (!p || this.isLocked(id)) return
    const upload = this.inflight.get(id)
    this.uploads.get(id)?.abort()
    this.uploads.delete(id)
    this.pending = this.pending.filter((x) => x.id !== id)
    this.deps.media?.release(p.file)
    this.changed()
    this.deleteReservation(id, upload)
  }

  /**
   * Best effort: discards an unsent reservation, again after a cancelled upload settles (native transfers can
   * finish after cancellation). One the server keeps expires on its own.
   */
  private deleteReservation(id: string, upload?: Promise<void>) {
    if (!this.current) return
    const remove = () => void this.deps.api.delete(`${this.path}/attachments/${id}`, null, this.opts()).catch(() => {})
    remove()
    if (upload) void upload.then(() => this.current && remove())
  }

  private update(id: string, change: Partial<Pending>) {
    this.pending = this.pending.map((p) => (p.id === id ? { ...p, ...change } : p))
    this.changed()
  }

  private async upload(id: string) {
    const media = this.deps.media
    const p = this.pending.find((x) => x.id === id)
    if (!media || !p) return
    const controller = new AbortController()
    this.uploads.set(id, controller)
    const abort = () => controller.abort()
    this.deps.scope.signal.addEventListener('abort', abort)
    const generation = this.generation
    const live = () => !controller.signal.aborted && generation === this.generation && this.current && this.pending.some((x) => x.id === id)
    // Discard, dispose and access loss abort every step: the reservation, the byte transfer and the completion.
    const options = <T>(decode?: (v: unknown) => T) => ({ ...this.opts(decode), signal: controller.signal })
    try {
      const reserved = await this.deps.api.post<{ upload_url?: string | null }>(`${this.path}/attachments`, {
        attachment_id: id, kind: p.file.kind, name: safeName(p.file.name), bytes: p.file.bytes,
      }, null, options())
      if (!live()) return
      if (reserved.upload_url) await media.upload(reserved.upload_url, p.file, controller.signal)
      if (!live()) return
      const attachment = await this.deps.api.post(`${this.path}/attachments/${id}/completion`, {}, null, options(decodeAttachment))
      if (!live()) return
      this.update(id, { state: 'ready', attachment })
    } catch (error) {
      if (!live() || controller.signal.aborted) return
      this.update(id, { state: 'failed', error: this.failure(error) ?? "Couldn't upload the file." })
    } finally {
      this.uploads.delete(id)
      this.deps.scope.signal.removeEventListener('abort', abort)
    }
  }

  /**
   * Sends new text, ready attachments and staged records (with an optional reply and mentions), or with no argument
   * retries the unacknowledged message. `pending`: accepted but unconfirmed (the composer clears; Retry resends the
   * exact same id and record refs).
   */
  async send(message?: { body: string; mentions: readonly string[]; replyToId: string | null }): Promise<SendResult> {
    if (this.sending || !this.current) return 'ignored'
    if (message) {
      if (this.outgoing || !this.writable) return 'ignored'
      if (this.pending.some((p) => p.state !== 'ready')) return 'ignored'
      const body = message.body.trim()
      const attachments = this.pending.map((p) => p.attachment!).filter(Boolean)
      const previewRecords = Object.freeze([...this.pendingRecords])
      const records = Object.freeze(previewRecords.map(toRecordRef))
      if ((!body && !attachments.length && !records.length) || body.length > 4000) return 'ignored'
      this.outgoing = Object.freeze({
        messageId: this.deps.newId(),
        body: body || null,
        mentions: message.mentions,
        replyToId: message.replyToId,
        attachments,
        records,
        previewRecords,
      })
    }
    const outgoing = this.outgoing
    if (!outgoing) return 'ignored'
    const generation = this.generation
    this.sending = true
    this.sendError = null
    this.changed()
    try {
      const sent = await this.deps.api.post(`${this.path}/messages`, {
        message_id: outgoing.messageId,
        body: outgoing.body,
        mentions: outgoing.mentions,
        reply_to_id: outgoing.replyToId,
        attachment_ids: outgoing.attachments.map((a) => a.id),
        ...(outgoing.records.length ? { records: outgoing.records } : {}),
      }, null, this.opts(decodeMessage))
      if (generation !== this.generation || !this.current) return 'ignored'
      this.outgoing = null
      this.releaseSent(outgoing)
      this.messages = merge([sent], this.messages)
      this.readSeq = Math.max(this.readSeq, sent.seq)
      return 'sent'
    } catch (error) {
      if (generation !== this.generation || !this.current) return 'ignored'
      if (uncertainFailure(error)) {
        this.sendError = { message: "Couldn't confirm the message was sent.", uncertain: true }
        return 'pending'
      }
      const code = error instanceof ApiError ? error.failure?.code ?? null : null
      const reason = this.failure(error)
      if (generation !== this.generation) return 'refused' // access lost
      const actionable = code === 'RECORD_UNAVAILABLE'
        ? 'One or more attached records are no longer available. Remove unavailable records and try again.'
        : reason ?? "Couldn't send the message."
      this.sendError = { message: actionable, uncertain: false }
      this.outgoing = null
      // Attachments and staged records stay with the composer so the user can adjust/remove them; text comes back once on retry.
      if (outgoing.body && !message) this.returned = { body: outgoing.body, mentions: outgoing.mentions }
      return 'refused'
    } finally {
      // Never left set across a reload; an access loss already cleared it.
      if (this.current) {
        this.sending = false
        this.changed()
      }
    }
  }

  private releaseSent(outgoing: Outgoing) {
    const sent = new Set(outgoing.attachments.map((a) => a.id))
    for (const p of this.pending) if (sent.has(p.id)) this.deps.media?.release(p.file)
    this.pending = this.pending.filter((p) => !sent.has(p.id))
    if (outgoing.records.length) {
      const sentRecords = new Set(outgoing.records.map((r) => recordKey(r)))
      this.pendingRecords = this.pendingRecords.filter((r) => !sentRecords.has(recordKey(r)))
    }
  }

  /** Deletes an app-made device file this conversation no longer needs (a discarded recording). */
  release(file: LocalFile) {
    this.deps.media?.release(file)
  }

  discardOutgoing() {
    if (this.sending) return
    this.outgoing = null
    this.sendError = null
    this.changed()
  }

  /** Downloads an attachment for opening or playback (a private cached file). */
  async open(attachment: Attachment, signal: AbortSignal): Promise<{ uri: string } | { error: string }> {
    const media = this.deps.media
    if (!media) return { error: "Attachments can't be opened here." }
    if (!this.current || this.state.kind === 'failed') return { error: '' }
    // Every open is a fresh authorized download, cancelled with the caller, the conversation or access.
    const controller = new AbortController()
    const abort = () => controller.abort()
    signal.addEventListener('abort', abort)
    this.deps.scope.signal.addEventListener('abort', abort)
    this.opening.add(controller)
    const generation = this.generation
    try {
      const uri = await media.download(`${this.path}/attachments/${attachment.id}`, attachment, controller.signal)
      if (controller.signal.aborted || generation !== this.generation || !this.current) {
        media.discard(uri)
        return { error: '' }
      }
      this.opened.add(uri)
      return { uri }
    } catch (error) {
      if (controller.signal.aborted || generation !== this.generation) return { error: '' }
      const failure = error instanceof ApiError ? error.failure : null
      if (failure?.status === 404) return { error: "This attachment isn't available." }
      return { error: this.failure(error) ?? "Couldn't open the attachment." }
    } finally {
      this.opening.delete(controller)
      signal.removeEventListener('abort', abort)
      this.deps.scope.signal.removeEventListener('abort', abort)
    }
  }

  /** The opened copy is no longer shown or played: delete it. */
  close(uri: string) {
    if (!this.opened.delete(uri)) return
    this.deps.media?.discard(uri)
  }

  edit(messageId: string, body: string | null, mentions: readonly string[]) {
    const trimmed = body === null ? null : body.trim() || null
    const payload = { body: trimmed, mentions: trimmed ? mentions : [] }
    return this.keyed(`edit:${messageId}`, payload, (key) => this.deps.api.patch(`${this.path}/messages/${messageId}`, payload, key, this.opts(decodeMessage)), true)
  }

  remove(messageId: string) {
    return this.command(() => this.deps.api.delete(`${this.path}/messages/${messageId}`, null, this.opts(decodeMessage)), true)
  }

  react(messageId: string, emoji: string, on: boolean) {
    if (!this.writable) return Promise.resolve<CommandOutcome>({ ok: false, message: 'This concern is settled.', uncertain: false })
    return this.command(() => this.deps.api.post(`${this.path}/messages/${messageId}/reactions`, { emoji, on }, null, this.opts(decodeMessage)), true)
  }

  mute(muted: boolean) {
    return this.command(async () => {
      await this.deps.api.put(`${this.path}/mute`, { muted }, null, this.opts())
      if (this.detail) this.detail = { ...this.detail, muted }
    })
  }

  rename(title: string) {
    const payload = { title: title.trim() }
    return this.lifecycle('rename', payload, (key) => this.deps.api.patch(this.path, payload, key, this.opts()))
  }

  settle(outcome: string) {
    const payload = { outcome: outcome.trim(), expected_version: this.detail?.version ?? 0 }
    return this.lifecycle('settle', payload, (key) => this.deps.api.post(`${this.path}/settlement`, payload, key, this.opts()))
  }

  reopen(reason: string) {
    const payload = { reason: reason.trim(), expected_version: this.detail?.version ?? 0 }
    return this.lifecycle('reopen', payload, (key) => this.deps.api.post(`${this.path}/reopening`, payload, key, this.opts()))
  }

  addParticipants(userIds: readonly string[]) {
    const payload = { user_ids: [...userIds].sort() }
    return this.lifecycle('add', payload, (key) => this.deps.api.post(`${this.path}/participants`, payload, key, this.opts()))
  }

  removeParticipant(userId: string) {
    return this.lifecycle('remove', userId, (key) => this.deps.api.delete(`${this.path}/participants/${userId}`, key, this.opts()))
  }

  /** Server search within this conversation (all of its history, not only loaded pages). */
  async search(query: string, signal?: AbortSignal): Promise<readonly SearchHit[] | string> {
    const q = query.trim().slice(0, 200)
    if (!q) return []
    try {
      const hits = await this.deps.api.get(`${this.base}/search?q=${encodeURIComponent(q)}`, { ...this.opts(decodeSearch), ...(signal ? { signal } : {}) })
      return hits.filter((h) => h.concernId === this.concernId && h.messageId)
    } catch (error) {
      return this.failure(error) ?? ''
    }
  }

  /** The last history read, shown at once when the History page opens (it reads again behind it). */
  cachedHistory: readonly HistoryItem[] | null = null
  /** The last staff read, shown at once when Add participants opens (it reads again behind it). */
  cachedStaff: readonly StaffMember[] | null = null

  async history(): Promise<readonly HistoryItem[] | string> {
    try {
      const items = await this.deps.api.get(`${this.path}/history`, this.opts(decodeHistory))
      if (this.current && !this.lost) this.cachedHistory = items
      return items
    } catch (error) {
      return this.failure(error) ?? "Couldn't load history."
    }
  }

  override async staff(): Promise<readonly StaffMember[] | string> {
    const staff = await super.staff()
    if (typeof staff !== 'string' && this.current && !this.lost) this.cachedStaff = staff
    return staff
  }

  /** Reads what the details sheet's pages show (history; staff for managers), once per opening, so they open on data. */
  private async prefetchDetails() {
    if (this.lost || !this.detail || this.detail.direct) return
    if (this.isFormal && !this.cachedHistory) await this.history()
    if (this.detail?.canManage && this.detail.status === 'ongoing' && !this.cachedStaff) await this.staff()
  }

  /** Releases device copies of unsent attachments (the conversation closed). Server reservations expire. */
  dispose() {
    this.stopObservingAccess()
    this.stopLive()
    this.generation++
    this.linksGeneration++
    const unsent = this.pending.filter((p) => !this.isLocked(p.id)).map((p) => [p.id, this.inflight.get(p.id)] as const)
    this.stopTransfers()
    for (const p of this.pending) this.deps.media?.release(p.file)
    this.pending = []
    this.pendingRecords = []
    for (const [id, upload] of unsent) this.deleteReservation(id, upload)
  }

  /** A lifecycle command, then the detail and messages reread before it reports (a stale version reloads too). */
  private async lifecycle(action: string, payload: unknown, run: (key: string) => Promise<unknown>): Promise<CommandOutcome> {
    const outcome = await this.keyed(action, payload, run)
    if (this.current && this.detail) await this.catchUp()
    return outcome
  }

  /** A command whose idempotency key survives retries of the same unchanged action until it is settled. */
  private async keyed(action: string, payload: unknown, run: (key: string) => Promise<unknown>, returnsMessage = false): Promise<CommandOutcome> {
    const { key, settle } = this.keys.key(action, payload)
    const outcome = await this.command(() => run(key), returnsMessage)
    if (outcome.ok || !outcome.uncertain) settle()
    return outcome
  }

  private async command(run: () => Promise<unknown>, returnsMessage = false): Promise<CommandOutcome> {
    if (this.busy || !this.current) return { ok: false, message: 'Busy.', uncertain: false }
    const generation = this.generation
    this.busy = true
    this.changed()
    try {
      const result = await run()
      if (generation !== this.generation || !this.current) return { ok: false, message: '', uncertain: false }
      if (returnsMessage) this.messages = merge([result as Message], this.messages)
      return { ok: true }
    } catch (error) {
      const uncertain = uncertainFailure(error)
      const message = this.failure(error)
      return { ok: false, message: uncertain ? UNCERTAIN : message ?? '', uncertain }
    } finally {
      if (this.current) {
        this.busy = false
        this.changed()
      }
    }
  }
}

/** Storage-safe display name: no path separators or control characters, at most 255 characters. */
export function safeName(name: string): string {
  // eslint-disable-next-line no-control-regex
  const clean = name.replace(/[\u0000-\u001f\u007f/\\]/g, '_').trim()
  return (clean || 'Attachment').slice(-255)
}

/** A new concern with its text opening message. Ids are kept for retries of the same input, renewed when it changes. */
export class CreateModel extends Owned {
  busy = false
  error: string | null = null
  private ids: { concernId: string; messageId: string; input: string } | null = null

  /** Combined scrollable record search source for pre-creation linking (management only). */
  createRecordSource(): RecordSearchSource<ConcernLinkRecord> {
    return createCombinedConcernRecordSource(
      {
        api: this.deps.api,
        context: this.deps.context,
        scope: this.deps.scope,
        isCurrent: this.deps.isCurrent,
        onUnauthenticated: () => {
          void this.deps.onUnauthenticated()
        },
        onForbidden: () => {
          this.lostAccess()
          void this.deps.onForbidden()
        },
      },
      this.deps.context,
      null,
    )
  }

  async create(input: {
    title: string
    body: string
    participantIds: readonly string[]
    wholeTeam: boolean
    mentions: readonly string[]
    records?: readonly ConcernLinkRef[]
  }): Promise<string | null> {
    if (this.busy || !this.current) return null
    const seen = new Set<string>()
    const records: ConcernLinkRef[] = []
    for (const ref of input.records ?? []) {
      const key = recordKey(ref)
      if (seen.has(key) || records.length >= RECORD_LIMITS.perConcern) continue
      seen.add(key)
      records.push({ kind: ref.kind, id: ref.id })
    }
    const payload = {
      title: input.title.trim(),
      body: input.body.trim(),
      participant_ids: [...input.participantIds].sort(),
      whole_team: input.wholeTeam,
      mentions: input.mentions,
      ...(records.length ? { records } : {}),
    }
    const signature = JSON.stringify(payload)
    if (this.ids?.input !== signature) this.ids = { concernId: this.deps.newId(), messageId: this.deps.newId(), input: signature }
    const ids = this.ids
    this.busy = true
    this.error = null
    this.changed()
    try {
      const result = await this.deps.api.post(this.base, { concern_id: ids.concernId, message_id: ids.messageId, ...payload }, null, this.opts(decodeCreated(ids.concernId)))
      if (!this.current) return null
      this.ids = null
      return result
    } catch (error) {
      if (!this.current) return null
      const uncertain = uncertainFailure(error)
      this.error = uncertain ? "Couldn't confirm the concern was created. Try again." : this.failure(error) ?? "Couldn't create the concern."
      if (!uncertain) this.ids = null
      return null
    } finally {
      if (this.current) {
        this.busy = false
        this.changed()
      }
    }
  }
}

/**
 * Starts (or reopens) the private chat with one staff member with a text first message. The server returns the
 * existing chat when there is one; ids are kept for retries of the same input. The chat may belong to another academy.
 */
export class DirectModel extends Owned {
  busy = false
  error: string | null = null
  private ids: { concernId: string; messageId: string; input: string } | null = null

  async start(input: { userId: string; body: string; mentions: readonly string[] }): Promise<{ concernId: string; academyId: string } | null> {
    if (this.busy || !this.current) return null
    const payload = { user_id: input.userId, body: input.body.trim(), mentions: input.mentions }
    if (!payload.body || payload.body.length > 4000) return null
    const signature = JSON.stringify(payload)
    if (this.ids?.input !== signature) this.ids = { concernId: this.deps.newId(), messageId: this.deps.newId(), input: signature }
    const ids = this.ids
    this.busy = true
    this.error = null
    this.changed()
    try {
      const result = await this.deps.api.post(`${this.base}/direct`, {
        concern_id: ids.concernId, message_id: ids.messageId, ...payload,
      }, null, this.opts(decodeDirect))
      if (!this.current) return null
      this.ids = null
      return result
    } catch (error) {
      if (!this.current) return null
      const uncertain = uncertainFailure(error)
      this.error = uncertain ? "Couldn't confirm the message was sent. Try again." : this.failure(error) ?? "Couldn't start the chat."
      if (!uncertain) this.ids = null
      return null
    } finally {
      if (this.current) {
        this.busy = false
        this.changed()
      }
    }
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const field = (value: unknown, key: string) => {
  const v = value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined
  if (typeof v !== 'string' || !UUID.test(v)) throw new TypeError(key)
  return v
}

/** A created concern is the one this request named (creation is idempotent by that id); anything else is unreadable. */
const decodeCreated = (expected: string) => (value: unknown) => {
  const id = field(value, 'concern_id')
  if (id.toLowerCase() !== expected.toLowerCase()) throw new TypeError('concern_id')
  return id
}

/** A private chat: the server may answer with an existing chat, possibly in another shared academy. */
const decodeDirect = (value: unknown) => ({ concernId: field(value, 'concern_id'), academyId: field(value, 'academy_id') })

/** Ordered by seq without duplicates; a newer copy (higher revision) replaces the older one. */
export function merge(incoming: readonly Message[], existing: readonly Message[]): readonly Message[] {
  const byId = new Map(existing.map((m) => [m.id, m]))
  for (const m of incoming) {
    const old = byId.get(m.id)
    if (!old || m.revision >= old.revision) byId.set(m.id, m)
  }
  return Object.freeze([...byId.values()].sort((a, b) => a.seq - b.seq))
}

/** A chat to read ahead: what its route would construct its thread with. */
export type ThreadSeed = Readonly<{ id: string; lastReadSeq: number; formal: boolean }>

/**
 * Conversations read ahead from Home's chat row and the inbox, so opening one shows its messages at once (the
 * route still reloads, marks read and goes live). A few at a time; one not opened within two minutes is dropped,
 * and a route takes each once.
 */
export class ThreadPrefetch {
  static readonly LIMIT = 6
  static readonly PARALLEL = 2
  static readonly TTL = 120_000
  private readonly entries = new Map<string, { model: ThreadModel; timer: ReturnType<typeof setTimeout> }>()
  private queue: ThreadModel[] = []
  private running = 0
  private readonly deps: ConcernDeps

  constructor(deps: ConcernDeps) {
    this.deps = deps
  }

  /** Reads ahead the first few of these chats (in the order shown), keeping any already waiting. */
  warm(seeds: readonly ThreadSeed[]) {
    for (const seed of seeds.slice(0, ThreadPrefetch.LIMIT)) {
      if (this.entries.has(seed.id)) continue
      const model = new ThreadModel(this.deps, seed.id, seed.lastReadSeq, { formal: seed.formal })
      this.entries.set(seed.id, { model, timer: setTimeout(() => this.drop(seed.id), ThreadPrefetch.TTL) })
      this.queue.push(model)
    }
    this.pump()
  }

  private pump() {
    while (this.running < ThreadPrefetch.PARALLEL && this.queue.length) {
      const model = this.queue.shift()!
      this.running++
      void model.preload().finally(() => {
        this.running--
        this.pump()
      })
    }
  }

  /** The waiting conversation, now owned by the caller (whose screen loads and disposes it); null when none. */
  take(concernId: string): ThreadModel | null {
    const entry = this.entries.get(concernId)
    if (!entry) return null
    clearTimeout(entry.timer)
    this.entries.delete(concernId)
    this.queue = this.queue.filter((m) => m !== entry.model)
    return entry.model
  }

  private drop(concernId: string) {
    const entry = this.take(concernId)
    entry?.dispose()
  }

  /** Drops everything waiting (the selection ended); reads already sent are discarded when they land. */
  dispose() {
    for (const id of [...this.entries.keys()]) this.drop(id)
  }
}

const prefetches = new WeakMap<ConcernDeps, ThreadPrefetch>()

/** The read-ahead cache of one academy selection's concern models. */
export function threadPrefetch(deps: ConcernDeps): ThreadPrefetch {
  let prefetch = prefetches.get(deps)
  if (!prefetch) prefetches.set(deps, (prefetch = new ThreadPrefetch(deps)))
  return prefetch
}
