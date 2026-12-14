// Concerns models over the bearer API, each owned by the account scope and academy selection it was made in:
// stale answers never commit, 401 signs out, 403 FORBIDDEN drops access (NOT_PERMITTED is a role refusal).
import { ApiError, UNREADABLE_RESPONSE, type ApiClient } from '../../core/api.ts'
import { Model } from '../../core/model.ts'
import type { AcademyContext, AccountScope } from '../../core/ownership.ts'
import {
  decodeAttachment, decodeDetail, decodeHistory, decodeInboxPage, decodeMessage, decodeSearch, decodeStaff, decodeWindow,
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
}>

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
  /** Access to this concern (or the academy) ended: drop what was cached from it. */
  protected lostAccess() {}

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

/** A message waiting for acknowledgment; its id is reused on every retry. */
export type Outgoing = Readonly<{ messageId: string; body: string | null; mentions: readonly string[]; replyToId: string | null; attachments: readonly Attachment[] }>

export type CommandOutcome = { ok: true } | { ok: false; message: string; uncertain: boolean }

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
  /** The attachment's bytes as a private cached file uri. */
  download(path: string, attachment: Attachment, signal: AbortSignal): Promise<string>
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
  outgoing: Outgoing | null = null
  sending = false
  sendError: { message: string; uncertain: boolean } | null = null
  /** A definitively refused message, returned to the composer once (stored body with `<@id>` tokens). */
  returned: Readonly<{ body: string; mentions: readonly string[] }> | null = null
  pending: readonly Pending[] = []
  busy = false
  private generation = 0
  private readSeq: number
  private readonly keys: RetryKeys
  private readonly uploads = new Map<string, AbortController>()
  private readonly inflight = new Map<string, Promise<void>>()

  /** `lastReadSeq` from the inbox row (when known): nothing is posted unless newer messages arrive. */
  constructor(deps: ConcernDeps, concernId: string, lastReadSeq = -1) {
    super(deps)
    this.concernId = concernId
    this.readSeq = lastReadSeq
    this.keys = new RetryKeys(deps.newId)
  }

  private get path() {
    return `${this.base}/${encodeURIComponent(this.concernId)}`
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

  protected override lostAccess() {
    this.generation++
    for (const p of this.pending) this.deps.media?.release(p.file)
    for (const c of this.uploads.values()) c.abort()
    this.uploads.clear()
    this.messages = []
    this.detail = null
    this.pending = []
    this.outgoing = null
    this.returned = null
    this.hasMore = false
    this.state = { kind: 'failed', message: 'You no longer have access to this conversation.' }
    this.changed()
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
      if (this.state.kind === 'failed' && !this.detail) return // access lost: already cleared
      if (!this.messages.length) this.state = { kind: 'failed', message: message ?? "Couldn't load messages. Try again." }
    }
    this.changed()
  }

  /** Applies new, edited and deleted messages and reactions since the cursor, then the detail (foreground, pull). */
  async catchUp(): Promise<void> {
    if (this.state.kind !== 'loaded') return this.load()
    const generation = this.generation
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
      void this.markRead()
    } catch (error) {
      if (generation === this.generation && this.current) this.failure(error)
    } finally {
      if (generation === this.generation && this.current) {
        this.refreshing = false
        this.changed()
      }
    }
  }

  async loadEarlier(): Promise<void> {
    const first = this.messages[0]
    if (!first || !this.hasMore || this.loadingEarlier) return
    const generation = this.generation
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
      if (generation === this.generation && this.current) {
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
    if (this.outgoing || this.pending.length || !this.writable) return (this.deps.media?.release(file), 'ignored')
    const refused = await this.attach(file)
    if (refused) return refused
    const id = this.pending.at(-1)!.id
    await this.inflight.get(id)
    if (this.pending.find((p) => p.id === id)?.state !== 'ready') return 'ignored'
    return this.send({ body: '', mentions: [], replyToId })
  }

  private track(id: string) {
    const run = this.upload(id).finally(() => this.inflight.delete(id))
    this.inflight.set(id, run)
  }

  /** Retries a failed upload with the same attachment id (the reservation is retry-safe). */
  retryAttachment(id: string) {
    const p = this.pending.find((x) => x.id === id)
    if (!p || p.state !== 'failed' || !this.writable) return
    this.update(id, { state: 'uploading', error: null })
    this.track(id)
  }

  /** Removes an unsent attachment: the device copy is released and the server reservation discarded. */
  discardAttachment(id: string) {
    const p = this.pending.find((x) => x.id === id)
    if (!p) return
    this.uploads.get(id)?.abort()
    this.uploads.delete(id)
    this.pending = this.pending.filter((x) => x.id !== id)
    this.deps.media?.release(p.file)
    this.changed()
    // Best effort: an unsent reservation the server keeps expires on its own.
    void this.deps.api.delete(`${this.path}/attachments/${id}`, null, this.opts()).catch(() => {})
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
    const live = () => generation === this.generation && this.current && this.pending.some((x) => x.id === id)
    try {
      const reserved = await this.deps.api.post<{ upload_url?: string | null }>(`${this.path}/attachments`, {
        attachment_id: id, kind: p.file.kind, name: safeName(p.file.name), bytes: p.file.bytes,
      }, null, this.opts())
      if (!live()) return
      if (reserved.upload_url) await media.upload(reserved.upload_url, p.file, controller.signal)
      if (!live()) return
      const attachment = await this.deps.api.post(`${this.path}/attachments/${id}/completion`, {}, null, this.opts(decodeAttachment))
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
   * Sends new text and ready attachments (with an optional reply and mentions), or with no argument retries the
   * unacknowledged message. `pending`: accepted but unconfirmed (the composer clears; Retry resends the same id).
   */
  async send(message?: { body: string; mentions: readonly string[]; replyToId: string | null }): Promise<SendResult> {
    if (this.sending || !this.current) return 'ignored'
    if (message) {
      if (this.outgoing || !this.writable) return 'ignored'
      if (this.pending.some((p) => p.state !== 'ready')) return 'ignored'
      const body = message.body.trim()
      const attachments = this.pending.map((p) => p.attachment!).filter(Boolean)
      if ((!body && !attachments.length) || body.length > 4000) return 'ignored'
      this.outgoing = Object.freeze({ messageId: this.deps.newId(), body: body || null, mentions: message.mentions, replyToId: message.replyToId, attachments })
    }
    const outgoing = this.outgoing
    if (!outgoing) return 'ignored'
    const generation = this.generation
    this.sending = true
    this.sendError = null
    this.changed()
    try {
      const sent = await this.deps.api.post(`${this.path}/messages`, {
        message_id: outgoing.messageId, body: outgoing.body, mentions: outgoing.mentions, reply_to_id: outgoing.replyToId,
        attachment_ids: outgoing.attachments.map((a) => a.id),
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
      const reason = this.failure(error)
      if (generation !== this.generation) return 'refused' // access lost
      this.sendError = { message: reason ?? "Couldn't send the message.", uncertain: false }
      this.outgoing = null
      // The attachments stay with the composer; the text comes back once.
      if (outgoing.body && !message) this.returned = { body: outgoing.body, mentions: outgoing.mentions }
      return 'refused'
    } finally {
      if (generation === this.generation && this.current) {
        this.sending = false
        this.changed()
      }
    }
  }

  private releaseSent(outgoing: Outgoing) {
    const sent = new Set(outgoing.attachments.map((a) => a.id))
    for (const p of this.pending) if (sent.has(p.id)) this.deps.media?.release(p.file)
    this.pending = this.pending.filter((p) => !sent.has(p.id))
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
    try {
      return { uri: await media.download(`${this.path}/attachments/${attachment.id}`, attachment, signal) }
    } catch (error) {
      if (signal.aborted) return { error: '' }
      const failure = error instanceof ApiError ? error.failure : null
      if (failure?.status === 404) return { error: "This attachment isn't available." }
      return { error: this.failure(error) ?? "Couldn't open the attachment." }
    }
  }

  edit(messageId: string, body: string, mentions: readonly string[]) {
    const payload = { body: body.trim(), mentions }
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

  async history(): Promise<readonly HistoryItem[] | string> {
    try {
      return await this.deps.api.get(`${this.path}/history`, this.opts(decodeHistory))
    } catch (error) {
      return this.failure(error) ?? "Couldn't load history."
    }
  }

  /** Releases device copies of unsent attachments (the conversation closed). Server reservations expire. */
  dispose() {
    for (const c of this.uploads.values()) c.abort()
    this.uploads.clear()
    for (const p of this.pending) this.deps.media?.release(p.file)
    this.pending = []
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
      if (generation === this.generation && this.current) {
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

  async create(input: { title: string; body: string; participantIds: readonly string[]; wholeTeam: boolean; mentions: readonly string[] }): Promise<string | null> {
    if (this.busy || !this.current) return null
    const payload = {
      title: input.title.trim(), body: input.body.trim(), participant_ids: [...input.participantIds].sort(), whole_team: input.wholeTeam, mentions: input.mentions,
    }
    const signature = JSON.stringify(payload)
    if (this.ids?.input !== signature) this.ids = { concernId: this.deps.newId(), messageId: this.deps.newId(), input: signature }
    const ids = this.ids
    this.busy = true
    this.error = null
    this.changed()
    try {
      const result = await this.deps.api.post<{ concern_id: string }>(this.base, { concern_id: ids.concernId, message_id: ids.messageId, ...payload }, null, this.opts())
      if (!this.current) return null
      this.ids = null
      return result.concern_id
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
      const result = await this.deps.api.post<{ concern_id: string; academy_id: string }>(`${this.base}/direct`, {
        concern_id: ids.concernId, message_id: ids.messageId, ...payload,
      }, null, this.opts())
      if (!this.current) return null
      this.ids = null
      return { concernId: result.concern_id, academyId: result.academy_id }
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

/** Ordered by seq without duplicates; a newer copy (higher revision) replaces the older one. */
export function merge(incoming: readonly Message[], existing: readonly Message[]): readonly Message[] {
  const byId = new Map(existing.map((m) => [m.id, m]))
  for (const m of incoming) {
    const old = byId.get(m.id)
    if (!old || m.revision >= old.revision) byId.set(m.id, m)
  }
  return Object.freeze([...byId.values()].sort((a, b) => a.seq - b.seq))
}
