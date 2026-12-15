// Shared preparation core for the exam and assignment editors. A command that went unanswered is frozen (its exact
// body and Idempotency-Key) so Retry repeats it rather than sending later edits; edits made meanwhile stay local and
// are kept after the frozen command lands. Version-guarded saves and lifecycle commands may answer a conflict when a
// lost success is replayed: the editor rereads the server copy and treats the command as done when the copy shows its
// effect, otherwise it reports the conflict and keeps local edits for an explicit rebase.
import { newKey } from '../../../core/key.ts'
import { Model, UNREADABLE_RESPONSE, type AcademyContext, type APIError, type Result } from '../../sessions/port.ts'
import type { LoadState } from '../../sessions/live.ts'
import { failure, type TeachingDeps } from '../../teaching/models.ts'

export type EditorOutcome = { ok: true } | { ok: false; message: string; uncertain: boolean; conflict: boolean }

/** One sent command, frozen until it is answered. */
export type Pending<Doc> = Readonly<{
  kind: 'create' | 'save' | 'command'
  busy: string
  method: 'post' | 'patch'
  path: string
  body: Record<string, unknown>
  key: string | null
  /** For create/save: the draft body sent. */
  draft?: string
  /** For commands: whether a server copy shows the command's effect. */
  done?: (doc: Doc) => boolean
}>

type Shape = { id?: string; questions?: { id?: string; choices?: { id?: string }[] }[] }

/** A draft body without ids, for comparing what was sent with what the server holds. */
export function withoutIds(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutIds)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).filter(([k]) => k !== 'id' && k !== 'key').sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, withoutIds(v)]))
  }
  return value
}

/**
 * Gives local parts, questions and choices without an id the server's id at the same position (the frozen create
 * or save assigned them), so later saves edit those items instead of replacing them.
 */
export function adoptIds<P extends Shape>(local: P[], server: readonly Shape[]): P[] {
  const used = new Set(local.map((p) => p.id).filter(Boolean))
  return local.map((part, pi) => {
    const match = part.id ? server.find((s) => s.id === part.id) : server[pi] && !used.has(server[pi]!.id) ? server[pi] : undefined
    if (!match) return part
    const usedQ = new Set((part.questions ?? []).map((q) => q.id).filter(Boolean))
    const questions = (part.questions ?? []).map((q, qi) => {
      const mq = q.id ? match.questions?.find((s) => s.id === q.id) : match.questions?.[qi] && !usedQ.has(match.questions[qi]!.id) ? match.questions[qi] : undefined
      if (!mq) return q
      const choices = (q.choices ?? []).map((c, ci) => (c.id || !mq.choices?.[ci]?.id ? c : { ...c, id: mq.choices[ci]!.id }))
      return { ...q, ...(q.id ? {} : { id: mq.id }), choices }
    })
    return { ...part, ...(part.id ? {} : { id: match.id }), ...(part.questions ? { questions } : {}) }
  })
}

const isUncertain = (error: APIError) =>
  error.kind === 'network' || error.kind === 'cancelled'
  || (error.kind === 'rejected' && (error.failure.status === 429 || error.failure.status >= 500 || error.failure.code === UNREADABLE_RESPONSE))

export abstract class DraftEditor<Doc extends { id: string; version: number }, Draft extends { parts: Shape[] }> extends Model {
  state: LoadState = { kind: 'idle' }
  doc: Doc | null = null
  draft: Draft
  busy: string | null = null
  /** The last command's result, shown until the next command (Retry and rebase act on it). */
  outcome: EditorOutcome | null = null
  pending: Pending<Doc> | null = null
  protected saved: string
  protected docId: string
  protected created: boolean
  private generation = 0
  private disposed = false
  protected readonly context: AcademyContext
  protected readonly deps: TeachingDeps
  protected readonly yearId: string | null
  private readonly onChanged: () => void

  protected abstract readonly noun: string
  protected abstract readonly conflictCode: string
  protected abstract empty(): Draft
  protected abstract fromDoc(doc: Doc): Draft
  protected abstract body(draft: Draft): Record<string, unknown>
  protected abstract problemsOf(draft: Draft): string[]
  protected abstract docPath(id: string): string
  protected abstract createPath(): string
  protected abstract createBody(id: string, yearId: string | null, draft: Record<string, unknown>): Record<string, unknown>

  constructor(context: AcademyContext, deps: TeachingDeps, existing: { id: string } | { yearId: string }, onChanged: () => void) {
    super()
    this.context = context
    this.deps = deps
    this.onChanged = onChanged
    this.created = 'id' in existing
    this.docId = 'id' in existing ? existing.id : newKey()
    this.yearId = 'yearId' in existing ? existing.yearId : null
    this.draft = undefined as unknown as Draft
    this.saved = ''
  }

  /** Subclasses call this once their fields exist. */
  protected init() {
    this.draft = this.empty()
    this.saved = this.created ? '' : JSON.stringify(this.body(this.draft))
    if (!this.created) this.state = { kind: 'loaded' }
  }

  get id() { return this.docId }
  get isNew() { return !this.created }
  get dirty() { return JSON.stringify(this.body(this.draft)) !== this.saved }
  get problems() { return this.problemsOf(this.draft) }

  protected live(generation?: number) {
    return !this.disposed && (generation === undefined || generation === this.generation) && this.deps.isCurrent(this.context)
  }

  /** Reads the stored copy; true when it committed. */
  async load(): Promise<boolean> {
    if (!this.created) return true
    const generation = ++this.generation
    if (!this.doc) this.state = { kind: 'loading' }
    this.changed()
    const result = await this.deps.api.get<Doc>(this.docPath(this.docId))
    if (!this.live(generation)) return false
    if (!result.ok) {
      const message = await failure(this.deps.owner, result.error)
      if (!this.live(generation)) return false
      this.state = message === null ? { kind: this.doc ? 'loaded' : 'idle' } : { kind: 'failed', message }
      this.changed()
      return false
    }
    this.base(result.value, false)
    this.state = { kind: 'loaded' }
    this.changed()
    return true
  }

  /** Takes a server copy as the baseline; local edits are kept (with adopted ids) when `keepEdits`. */
  protected base(doc: Doc, keepEdits: boolean) {
    this.doc = doc
    this.docId = doc.id
    const server = this.fromDoc(doc)
    this.saved = JSON.stringify(this.body(server))
    this.draft = keepEdits ? { ...this.draft, parts: adoptIds(this.draft.parts, server.parts) } : server
  }

  edit(change: (draft: Draft) => Draft) {
    this.draft = change(structuredClone(this.draft))
    this.changed()
  }

  /** Creates (first save) or saves against the version read; while a save is unanswered, Retry repeats it exactly. */
  async save(): Promise<EditorOutcome | null> {
    if (this.busy) return null
    if (this.pending) return this.retry()
    if (this.problems.length) return null
    const draft = this.body(this.draft)
    const frozen = JSON.stringify(draft)
    const pending: Pending<Doc> = this.created
      ? { kind: 'save', busy: 'save', method: 'patch', path: this.docPath(this.docId), body: { expected_version: this.doc!.version, draft }, key: newKey(), draft: frozen }
      : { kind: 'create', busy: 'save', method: 'post', path: this.createPath(), body: this.createBody(this.docId, this.yearId, draft), key: null, draft: frozen }
    return this.run(pending, false)
  }

  /** Repeats the frozen command with its body and key. */
  async retry(): Promise<EditorOutcome | null> {
    if (this.busy || !this.pending) return null
    return this.run(this.pending, true)
  }

  /** A lifecycle command (window, close, reopen, archive): only on saved preparation, so nothing local is discarded. */
  protected async command(busy: string, path: string, body: Record<string, unknown>, done: (doc: Doc) => boolean): Promise<EditorOutcome | null> {
    if (this.busy) return null
    if (this.pending) return this.report({ ok: false, message: 'Finish the unconfirmed change first: Retry it.', uncertain: false, conflict: false })
    if (this.dirty) return this.report({ ok: false, message: 'Save or discard your changes first.', uncertain: false, conflict: false })
    if (!this.doc) return null
    return this.run({ kind: 'command', busy, method: 'post', path, body: { expected_version: this.doc.version, ...body }, key: newKey(), done }, false)
  }

  /** Rereads the latest copy as the baseline after a conflict, keeping local edits to save on top of it. */
  async rebase(): Promise<boolean> {
    this.pending = null
    this.outcome = null
    const keep = this.dirty
    const generation = ++this.generation
    const result = await this.deps.api.get<Doc>(this.docPath(this.docId))
    if (!this.live(generation)) return false
    if (!result.ok) {
      this.report({ ok: false, message: (await this.message(result.error)), uncertain: false, conflict: true })
      return false
    }
    this.base(result.value, keep)
    this.changed()
    return true
  }

  private report(outcome: EditorOutcome) {
    this.outcome = outcome.ok ? null : outcome
    this.changed()
    return outcome
  }

  /** An action-level refusal: a 403 here is this command, not lost membership, so the academy is not revalidated. */
  private async message(error: APIError): Promise<string> {
    if (error.kind === 'forbidden') return `You can't do this for this ${this.noun}.`
    if (error.kind === 'rejected') {
      const fields = (error.failure.details as { fields?: { message?: string }[] } | undefined)?.fields
      return fields?.[0]?.message ?? error.failure.message
    }
    return (await failure(this.deps.owner, error)) ?? `Couldn't change this ${this.noun}.`
  }

  private async run(pending: Pending<Doc>, replay: boolean): Promise<EditorOutcome | null> {
    this.pending = pending
    this.busy = pending.busy
    this.outcome = null
    this.changed()
    const options = { structuredErrors: true, ...(pending.key ? { idempotencyKey: pending.key } : {}) }
    const result: Result<Doc> = pending.method === 'post'
      ? await this.deps.api.post<Doc>(pending.path, pending.body, options)
      : await this.deps.api.patch<Doc>(pending.path, pending.body, options)
    this.busy = null
    if (!this.live()) return null
    if (result.ok) return this.settle(pending, result.value)
    if (isUncertain(result.error)) return this.report({ ok: false, message: "Couldn't confirm the change. Retry sends the same request.", uncertain: true, conflict: false })
    const conflict = result.error.kind === 'rejected' && result.error.failure.code === this.conflictCode
    if (conflict && replay && pending.kind !== 'create') {
      // A lost success replayed against a newer version: check whether the server copy already shows it.
      const current = await this.deps.api.get<Doc>(this.docPath(this.docId))
      if (!this.live()) return null
      if (current.ok && this.landed(pending, current.value)) return this.settle(pending, current.value)
    }
    this.pending = null
    return this.report({ ok: false, message: await this.message(result.error), uncertain: false, conflict })
  }

  private landed(pending: Pending<Doc>, doc: Doc) {
    if (pending.done) return pending.done(doc)
    const sent = JSON.parse(pending.draft ?? 'null') as unknown
    return JSON.stringify(withoutIds(this.body(this.fromDoc(doc)))) === JSON.stringify(withoutIds(sent))
  }

  /** The command landed: the server copy becomes the baseline; edits made after it was sent stay local. */
  private settle(pending: Pending<Doc>, doc: Doc): EditorOutcome {
    const newer = pending.kind === 'command' ? this.dirty : JSON.stringify(this.body(this.draft)) !== pending.draft
    this.created = true
    this.pending = null
    this.base(doc, newer)
    this.onChanged()
    return this.report({ ok: true })
  }

  dispose() { this.disposed = true }
}
