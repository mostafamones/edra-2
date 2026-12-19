import { ApiError, UNREADABLE_RESPONSE, type ApiClient } from '../../core/api.ts'
import { Model } from '../../core/model.ts'
import type { AcademyContext, AccountScope } from '../../core/ownership.ts'
import { decodeMessage, decodeMessageWindow, type Message } from './api.ts'

export type ConversationDeps = Readonly<{
  api: Pick<ApiClient, 'get' | 'post'>
  scope: AccountScope
  context: AcademyContext
  concernId: string
  isCurrent: (context: AcademyContext) => boolean
  onUnauthenticated: () => void | Promise<void>
  onForbidden: () => void | Promise<void>
  /** After the server records a read (refreshes the Home chats' unread state). */
  onRead?: () => void
  newId: () => string
}>

/** A text message waiting for acknowledgment; its id is the idempotency identity, reused on every retry. */
export type Outgoing = Readonly<{ messageId: string; body: string }>

export type ConversationState = { kind: 'loading' } | { kind: 'loaded' } | { kind: 'failed'; message: string }

const NETWORK = "Can't reach the server. Check your connection and try again."

/**
 * One concern's messages (newest page, earlier pages on request), read receipts and text sending, owned by the
 * account scope and academy selection it was opened in. Sending keeps the message id until the server acknowledges
 * it: an uncertain outcome (no response, throttling, 5xx, unreadable 2xx) offers Retry with the same id, which the
 * server treats as the same message.
 */
export class ConversationModel extends Model {
  state: ConversationState = { kind: 'loading' }
  messages: readonly Message[] = []
  hasMore = false
  loadingEarlier = false
  outgoing: Outgoing | null = null
  sending = false
  /** Set when the last send failed; `uncertain` keeps the message for Retry. */
  sendError: { message: string; uncertain: boolean } | null = null
  private readonly deps: ConversationDeps
  private generation = 0
  private readSeq = 0

  constructor(deps: ConversationDeps) {
    super()
    this.deps = deps
  }

  private get base() {
    const { context, concernId } = this.deps
    return `api/v1/academies/${encodeURIComponent(context.academyId)}/concerns/${encodeURIComponent(concernId)}`
  }

  private get current() {
    return this.deps.scope.isActive && this.deps.isCurrent(this.deps.context)
  }

  /** Common failure handling; returns a message to show, or null when the failure was handled elsewhere. */
  private failure(error: unknown): string | null {
    const kind = error instanceof ApiError ? error.kind : 'network'
    if (kind === 'unauthenticated') return void this.deps.onUnauthenticated(), null
    if (kind === 'forbidden') return void this.deps.onForbidden(), "You no longer have access to this conversation."
    if (kind === 'cancelled') return null
    if (kind === 'network') return NETWORK
    return error instanceof ApiError && error.failure ? error.failure.message : "Couldn't load messages. Try again."
  }

  async load(): Promise<void> {
    const generation = ++this.generation
    if (!this.messages.length) this.state = { kind: 'loading' }
    this.changed()
    try {
      const window = await this.deps.api.get(`${this.base}/messages`, { signal: this.deps.scope.signal, structuredErrors: true, decode: decodeMessageWindow })
      if (generation !== this.generation || !this.current) return
      this.messages = merge(window.messages, [])
      this.hasMore = window.hasMore
      this.state = { kind: 'loaded' }
      void this.markRead()
    } catch (error) {
      if (generation !== this.generation || !this.current) return
      const message = this.failure(error)
      // A failed refresh keeps the loaded messages.
      if (!this.messages.length) this.state = { kind: 'failed', message: message ?? "Couldn't load messages. Try again." }
    }
    this.changed()
  }

  async loadEarlier(): Promise<void> {
    const first = this.messages[0]
    if (!first || !this.hasMore || this.loadingEarlier) return
    const generation = this.generation
    this.loadingEarlier = true
    this.changed()
    try {
      const window = await this.deps.api.get(`${this.base}/messages?before_seq=${first.seq}`, { signal: this.deps.scope.signal, structuredErrors: true, decode: decodeMessageWindow })
      if (generation !== this.generation || !this.current) return
      this.messages = merge(window.messages, this.messages)
      this.hasMore = window.hasMore
    } catch (error) {
      if (!this.current) return
      this.failure(error)
    } finally {
      if (this.current) {
        this.loadingEarlier = false
        this.changed()
      }
    }
  }

  /** Records reading up to the newest loaded message; best effort, the next open repeats it. */
  private async markRead() {
    const seq = this.messages[this.messages.length - 1]?.seq ?? 0
    if (seq <= this.readSeq) return
    try {
      await this.deps.api.post(`${this.base}/read`, { seq }, null, { signal: this.deps.scope.signal })
      if (!this.current) return
      this.readSeq = Math.max(this.readSeq, seq)
      this.deps.onRead?.()
    } catch (error) {
      if (this.current && error instanceof ApiError && error.kind === 'unauthenticated') void this.deps.onUnauthenticated()
    }
  }

  /** Sends new text, or (with no argument) retries the unacknowledged message unchanged. */
  async send(text?: string): Promise<boolean> {
    if (this.sending) return false
    if (text !== undefined) {
      const body = text.trim()
      // A different message can't replace one whose outcome is unknown: retry or discard it first.
      if (!body || this.outgoing) return false
      this.outgoing = Object.freeze({ messageId: this.deps.newId(), body })
    }
    const outgoing = this.outgoing
    if (!outgoing) return false
    this.sending = true
    this.sendError = null
    this.changed()
    try {
      const message = await this.deps.api.post(`${this.base}/messages`, { message_id: outgoing.messageId, body: outgoing.body }, null, {
        signal: this.deps.scope.signal, structuredErrors: true, decode: decodeMessage,
      })
      if (!this.current) return false
      this.outgoing = null
      this.messages = merge([message], this.messages)
      void this.markRead()
      return true
    } catch (error) {
      if (!this.current) return false
      const kind = error instanceof ApiError ? error.kind : 'network'
      const failure = error instanceof ApiError ? error.failure : null
      if (kind === 'unauthenticated' || kind === 'forbidden') {
        this.failure(error)
        this.sendError = { message: kind === 'forbidden' ? "You no longer have access to this conversation." : NETWORK, uncertain: true }
      } else if (kind === 'network' || kind === 'cancelled' || (failure && (failure.status === 429 || failure.status >= 500 || failure.code === UNREADABLE_RESPONSE))) {
        this.sendError = { message: "Couldn't confirm the message was sent.", uncertain: true }
      } else {
        // Definitive: nothing was posted. The text goes back to the composer.
        this.sendError = { message: failure?.message ?? "Couldn't send the message.", uncertain: false }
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

  /** Text of a definitively refused message, for the composer to take back once. */
  returned: string | null = null

  discardOutgoing() {
    if (this.sending) return
    this.outgoing = null
    this.sendError = null
    this.changed()
  }
}

/** Ordered by seq without duplicates; a newer copy of a message replaces the older one. */
function merge(incoming: readonly Message[], existing: readonly Message[]): readonly Message[] {
  const byId = new Map(existing.map((message) => [message.id, message]))
  for (const message of incoming) byId.set(message.id, message)
  return Object.freeze([...byId.values()].sort((a, b) => a.seq - b.seq))
}
