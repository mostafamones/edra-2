// Concerns models over the bearer API, each owned by the account scope and academy selection it was made in:
// stale answers never commit, 401 signs out, 403 FORBIDDEN drops access (NOT_PERMITTED is a role refusal).
import { ApiError, UNREADABLE_RESPONSE, type ApiClient } from '../../core/api.ts'
import { Model } from '../../core/model.ts'
import type { AcademyContext, AccountScope } from '../../core/ownership.ts'
import {
  decodeDetail, decodeHistory, decodeInboxPage, decodeMessage, decodeSearch, decodeStaff, decodeWindow,
  type Detail, type HistoryItem, type InboxRow, type Message, type SearchHit, type StaffMember,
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
}>

export type Load = { kind: 'idle' | 'loading' | 'loaded' } | { kind: 'failed'; message: string }

const NETWORK = "Can't reach the server. Check your connection and try again."
const UNCERTAIN = "Couldn't confirm this change. Try again."

abstract class Owned extends Model {
  protected readonly deps: ConcernDeps
  constructor(deps: ConcernDeps) {
    super()
    this.deps = deps
  }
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
  /** A message to show, or null when the failure was handled (sign-out, cancelled). */
  protected failure(error: unknown): string | null {
    const kind = error instanceof ApiError ? error.kind : 'network'
    const failure = error instanceof ApiError ? error.failure : null
    if (kind === 'unauthenticated') return void this.deps.onUnauthenticated(), null
    if (kind === 'cancelled') return null
    if (kind === 'forbidden' || failure?.code === 'FORBIDDEN') return void this.deps.onForbidden(), 'You no longer have access to this conversation.'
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

  async load(withSettled = this.settledLoaded): Promise<void> {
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

  async search(query: string): Promise<void> {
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

/** A text message waiting for acknowledgment; its id is reused on every retry. */
export type Outgoing = Readonly<{ messageId: string; body: string; mentions: readonly string[]; replyToId: string | null }>

export type CommandOutcome = { ok: true } | { ok: false; message: string; uncertain: boolean }

/**
 * One conversation: newest messages and earlier pages, catch-up from the window's cursor, the detail (participants,
 * receipts, permissions), sending text with replies and mentions (idempotent by message id), editing, deleting,
 * reactions, mute and lifecycle commands. Read receipts move only when there is something unread.
 */
export class ThreadModel extends Owned {
  readonly concernId: string
  state: Load = { kind: 'loading' }
  messages: readonly Message[] = []
  hasMore = false
  loadingEarlier = false
  cursor = 0
  detail: Detail | null = null
  outgoing: Outgoing | null = null
  sending = false
  sendError: { message: string; uncertain: boolean } | null = null
  /** Text of a definitively refused message, returned to the composer once. */
  returned: string | null = null
  busy = false
  private generation = 0
  private readSeq: number

  /** `lastReadSeq` from the inbox row (when known): nothing is posted unless newer messages arrive. */
  constructor(deps: ConcernDeps, concernId: string, lastReadSeq = -1) {
    super(deps)
    this.concernId = concernId
    this.readSeq = lastReadSeq
  }

  private get path() {
    return `${this.base}/${encodeURIComponent(this.concernId)}`
  }

  get settled() {
    return this.detail?.status === 'settled'
  }

  async load(): Promise<void> {
    const generation = ++this.generation
    if (!this.messages.length) this.state = { kind: 'loading' }
    this.changed()
    try {
      const [window, detail] = await Promise.all([
        this.deps.api.get(`${this.path}/messages`, this.opts(decodeWindow)),
        this.deps.api.get(this.path, this.opts(decodeDetail)),
      ])
      if (generation !== this.generation || !this.current) return
      this.messages = merge(window.messages, [])
      this.hasMore = window.hasMore
      this.cursor = window.cursor
      this.detail = detail
      // The server's receipt for this person: opening a conversation already read posts nothing.
      const own = detail.participants.find((p) => p.userId === this.deps.userId)
      if (own) this.readSeq = Math.max(this.readSeq, own.lastReadSeq)
      this.state = { kind: 'loaded' }
      void this.markRead()
    } catch (error) {
      if (generation !== this.generation || !this.current) return
      const message = this.failure(error)
      if (!this.messages.length) this.state = { kind: 'failed', message: message ?? "Couldn't load messages. Try again." }
    }
    this.changed()
  }

  /** Applies new, edited and deleted messages and reactions since the cursor (foreground, pull to refresh). */
  async catchUp(): Promise<void> {
    if (this.state.kind !== 'loaded') return this.load()
    const generation = this.generation
    try {
      for (let i = 0; i < 10; i++) {
        const window = await this.deps.api.get(`${this.path}/messages/changes?after_revision=${this.cursor}`, this.opts(decodeWindow))
        if (generation !== this.generation || !this.current) return
        this.messages = merge(window.messages, this.messages)
        this.cursor = Math.max(this.cursor, window.cursor)
        if (!window.hasMore) break
      }
      this.detail = await this.deps.api.get(this.path, this.opts(decodeDetail))
      if (generation !== this.generation || !this.current) return
      this.changed()
      void this.markRead()
    } catch (error) {
      if (this.current) this.failure(error)
    }
  }

  async loadEarlier(): Promise<void> {
    const first = this.messages[0]
    if (!first || !this.hasMore || this.loadingEarlier) return
    this.loadingEarlier = true
    this.changed()
    try {
      const window = await this.deps.api.get(`${this.path}/messages?before_seq=${first.seq}`, this.opts(decodeWindow))
      if (!this.current) return
      this.messages = merge(window.messages, this.messages)
      this.hasMore = window.hasMore
    } catch (error) {
      if (this.current) this.failure(error)
    } finally {
      if (this.current) {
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
      if (error instanceof ApiError && error.kind === 'unauthenticated') void this.deps.onUnauthenticated()
    }
  }

  /** Sends new text (with an optional reply and mentions), or with no argument retries the unacknowledged message. */
  async send(message?: { body: string; mentions: readonly string[]; replyToId: string | null }): Promise<boolean> {
    if (this.sending) return false
    if (message) {
      const body = message.body.trim()
      if (!body || this.outgoing || body.length > 4000) return false
      this.outgoing = Object.freeze({ messageId: this.deps.newId(), body, mentions: message.mentions, replyToId: message.replyToId })
    }
    const outgoing = this.outgoing
    if (!outgoing) return false
    this.sending = true
    this.sendError = null
    this.changed()
    try {
      const sent = await this.deps.api.post(`${this.path}/messages`, {
        message_id: outgoing.messageId, body: outgoing.body, mentions: outgoing.mentions, reply_to_id: outgoing.replyToId, attachment_ids: [],
      }, null, this.opts(decodeMessage))
      if (!this.current) return false
      this.outgoing = null
      this.messages = merge([sent], this.messages)
      this.readSeq = Math.max(this.readSeq, sent.seq)
      return true
    } catch (error) {
      if (!this.current) return false
      const kind = error instanceof ApiError ? error.kind : 'network'
      const failure = error instanceof ApiError ? error.failure : null
      if (kind === 'network' || kind === 'cancelled' || (failure && (failure.status === 429 || failure.status >= 500 || failure.code === UNREADABLE_RESPONSE))) {
        this.sendError = { message: "Couldn't confirm the message was sent.", uncertain: true }
      } else {
        const message = this.failure(error)
        this.sendError = { message: message ?? "Couldn't send the message.", uncertain: false }
        this.outgoing = null
        this.returned = outgoing.body
      }
      return false
    } finally {
      if (this.current) {
        this.sending = false
        this.changed()
      }
    }
  }

  discardOutgoing() {
    if (this.sending) return
    this.outgoing = null
    this.sendError = null
    this.changed()
  }

  edit(messageId: string, body: string, mentions: readonly string[]) {
    return this.command(() => this.deps.api.patch(`${this.path}/messages/${messageId}`, { body: body.trim(), mentions }, this.deps.newId(), this.opts(decodeMessage)), true)
  }

  remove(messageId: string) {
    return this.command(() => this.deps.api.delete(`${this.path}/messages/${messageId}`, null, this.opts(decodeMessage)), true)
  }

  react(messageId: string, emoji: string, on: boolean) {
    return this.command(() => this.deps.api.post(`${this.path}/messages/${messageId}/reactions`, { emoji, on }, null, this.opts(decodeMessage)), true)
  }

  mute(muted: boolean) {
    return this.command(async () => {
      await this.deps.api.put(`${this.path}/mute`, { muted }, null, this.opts())
      if (this.detail) this.detail = { ...this.detail, muted }
    })
  }

  rename(title: string) {
    return this.lifecycle(() => this.deps.api.patch(this.path, { title: title.trim() }, this.deps.newId(), this.opts()))
  }

  settle(outcome: string) {
    const version = this.detail?.version ?? 0
    return this.lifecycle(() => this.deps.api.post(`${this.path}/settlement`, { outcome: outcome.trim(), expected_version: version }, this.deps.newId(), this.opts()))
  }

  reopen(reason: string) {
    const version = this.detail?.version ?? 0
    return this.lifecycle(() => this.deps.api.post(`${this.path}/reopening`, { reason: reason.trim(), expected_version: version }, this.deps.newId(), this.opts()))
  }

  addParticipants(userIds: readonly string[]) {
    return this.lifecycle(() => this.deps.api.post(`${this.path}/participants`, { user_ids: userIds }, this.deps.newId(), this.opts()))
  }

  removeParticipant(userId: string) {
    return this.lifecycle(() => this.deps.api.delete(`${this.path}/participants/${userId}`, this.deps.newId(), this.opts()))
  }

  async history(): Promise<readonly HistoryItem[] | string> {
    try {
      return await this.deps.api.get(`${this.path}/history`, this.opts(decodeHistory))
    } catch (error) {
      return this.failure(error) ?? "Couldn't load history."
    }
  }

  /** A lifecycle command, then the detail and messages reread (a refused stale version reloads too). */
  private async lifecycle(run: () => Promise<unknown>): Promise<CommandOutcome> {
    const outcome = await this.command(run)
    if (this.current) void this.catchUp()
    return outcome
  }

  private async command(run: () => Promise<unknown>, returnsMessage = false): Promise<CommandOutcome> {
    if (this.busy || !this.current) return { ok: false, message: 'Busy.', uncertain: false }
    this.busy = true
    this.changed()
    try {
      const result = await run()
      if (!this.current) return { ok: false, message: '', uncertain: false }
      if (returnsMessage) this.messages = merge([result as Message], this.messages)
      return { ok: true }
    } catch (error) {
      const message = this.failure(error)
      const failure = error instanceof ApiError ? error.failure : null
      const uncertain = !(error instanceof ApiError) || error.kind === 'network' || message === UNCERTAIN || (!!failure && failure.status >= 500)
      return { ok: false, message: message ?? '', uncertain }
    } finally {
      if (this.current) {
        this.busy = false
        this.changed()
      }
    }
  }
}

/** A new concern with its text opening message, idempotent by the concern and message ids kept until it succeeds. */
export class CreateModel extends Owned {
  busy = false
  error: string | null = null
  private ids: { concernId: string; messageId: string } | null = null

  async create(input: { title: string; body: string; participantIds: readonly string[]; wholeTeam: boolean; mentions: readonly string[] }): Promise<string | null> {
    if (this.busy || !this.current) return null
    this.ids ??= { concernId: this.deps.newId(), messageId: this.deps.newId() }
    this.busy = true
    this.error = null
    this.changed()
    try {
      const result = await this.deps.api.post<{ concern_id: string }>(this.base, {
        concern_id: this.ids.concernId, message_id: this.ids.messageId, title: input.title.trim(), body: input.body.trim(),
        participant_ids: input.participantIds, whole_team: input.wholeTeam, mentions: input.mentions,
      }, null, this.opts())
      if (!this.current) return null
      this.ids = null
      return result.concern_id
    } catch (error) {
      if (!this.current) return null
      this.error = this.failure(error) ?? "Couldn't create the concern."
      return null
    } finally {
      if (this.current) {
        this.busy = false
        this.changed()
      }
    }
  }
}

/** Ordered by seq without duplicates; a newer copy (higher revision) replaces the older one. */
export function merge(incoming: readonly Message[], existing: readonly Message[]): readonly Message[] {
  const byId = new Map(existing.map((m) => [m.id, m]))
  for (const m of incoming) {
    const old = byId.get(m.id)
    if (!old || m.revision >= old.revision) byId.set(m.id, m)
  }
  return Object.freeze([...byId.values()].sort((a, b) => a.seq - b.seq))
}
