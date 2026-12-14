// Learning models over the staff lessons API (web/docs/api/learning.openapi.yaml). Every read and command belongs
// to the academy selection it was made in (`isCurrent`); stale answers never commit. The server decides editing
// rights, publication, readiness and attachment rules; these models only keep what the person is doing coherent:
// the working draft saves privately from the version it was read at, conflicts stop instead of overwriting, and an
// unanswered command keeps its key so Retry repeats it.
import { newKey } from '../../core/key.ts'
import { Model, UNREADABLE_RESPONSE, type AcademyContext, type APIError, type Result } from '../sessions/port.ts'
import type { LoadState } from '../sessions/live.ts'
import { failure, type TeachingDeps } from '../teaching/models.ts'
import type { AssessmentOption, Catalog, DraftItem, LessonAsset, LessonDetail, LessonDocument, LessonHistory, Publication } from './contract.ts'
import { canonical, draftProblem, itemForAsset, moveBlock, removeItem } from './present.ts'

export type Outcome = { ok: true } | { ok: false; message: string; uncertain: boolean; conflict: boolean }

const CONFLICT = 'CONTENT_CONFLICT'
const NOT_ALLOWED = "You can't do this for this lesson."

/** A chosen device file for a lesson document upload (bytes go straight to the signed storage URL). */
export type LessonFile = Readonly<{ uri: string; name: string; mimeType: string | null; bytes: number }>
/** Device side of document uploads: the byte transfer and deletion of the picker's temporary copy. */
export type LessonMedia = Readonly<{ upload(url: string, file: LessonFile, signal: AbortSignal): Promise<void>; release(file: LessonFile): void }>

const uncertain = (error: APIError) =>
  error.kind === 'network' || error.kind === 'cancelled'
  || (error.kind === 'rejected' && (error.failure.status === 429 || error.failure.status >= 500 || error.failure.code === UNREADABLE_RESPONSE))

/** The message for a failed command; a lesson-level FORBIDDEN is a refusal of this action, shown as such. */
async function commandFailure(deps: TeachingDeps, error: APIError): Promise<Outcome & { ok: false }> {
  if (error.kind === 'rejected' && error.failure.code === CONFLICT) {
    return { ok: false, message: 'This lesson changed elsewhere. Reload it to see the latest version.', uncertain: false, conflict: true }
  }
  if (uncertain(error)) return { ok: false, message: "Couldn't confirm the change. Retry sends the same request.", uncertain: true, conflict: false }
  if (error.kind === 'forbidden') {
    void deps.owner.onForbidden()
    return { ok: false, message: NOT_ALLOWED, uncertain: false, conflict: false }
  }
  return { ok: false, message: (await failure(deps.owner, error)) ?? '', uncertain: false, conflict: false }
}

/** The staff curriculum of one academic year (programs, section paths, lessons in authored order). */
export class CatalogModel extends Model {
  state: LoadState = { kind: 'idle' }
  catalog: Catalog | null = null
  private generation = 0
  readonly context: AcademyContext
  private readonly deps: TeachingDeps

  constructor(context: AcademyContext, deps: TeachingDeps) {
    super()
    this.context = context
    this.deps = deps
  }

  async load(yearId: string | null = this.catalog?.academic_year?.id ?? null): Promise<void> {
    const generation = ++this.generation
    this.state = { kind: 'loading' }
    this.changed()
    const result = await this.deps.api.get<Catalog>(`api/v1/academies/${this.context.academyId}/lessons${yearId ? `?year=${yearId}` : ''}`)
    if (generation !== this.generation || !this.deps.isCurrent(this.context)) return
    if (result.ok) {
      this.catalog = result.value
      this.state = { kind: 'loaded' }
    } else {
      const message = await failure(this.deps.owner, result.error)
      if (generation !== this.generation) return
      if (result.error.kind === 'forbidden') this.catalog = null
      // A failed refresh keeps the catalog already shown.
      this.state = message === null ? { kind: this.catalog ? 'loaded' : 'idle' } : { kind: 'failed', message }
    }
    this.changed()
  }
}

/** Creates a draft lesson in a program; the client's lesson id makes a retry of the same request safe. */
export class CreateLessonModel extends Model {
  busy = false
  error: string | null = null
  private pending: { id: string; input: string } | null = null
  readonly context: AcademyContext
  private readonly deps: TeachingDeps

  constructor(context: AcademyContext, deps: TeachingDeps) {
    super()
    this.context = context
    this.deps = deps
  }

  async create(input: { yearId: string; levelId: string; trackId: string | null; title: string }): Promise<string | null> {
    if (this.busy || !this.deps.isCurrent(this.context)) return null
    const body = { year_id: input.yearId, level_id: input.levelId, track_id: input.trackId, title: input.title.trim() }
    const signature = canonical(body)
    if (this.pending?.input !== signature) this.pending = { id: newKey(), input: signature }
    const id = this.pending.id
    this.busy = true
    this.error = null
    this.changed()
    const result = await this.deps.api.post<{ id: string }>(`api/v1/academies/${this.context.academyId}/lessons`, { lesson_id: id, ...body }, { structuredErrors: true })
    if (!this.deps.isCurrent(this.context)) return null
    this.busy = false
    if (result.ok) {
      this.pending = null
      this.changed()
      return id
    }
    const outcome = await commandFailure(this.deps, result.error)
    // An unanswered creation keeps its id so Retry answers the same lesson.
    if (!outcome.uncertain) this.pending = null
    this.error = outcome.message || "Couldn't create the lesson."
    this.changed()
    return null
  }
}

export type SaveState =
  | { kind: 'saved' }
  | { kind: 'dirty' }
  | { kind: 'saving' }
  | { kind: 'failed'; message: string; uncertain: boolean }
  | { kind: 'conflict'; message: string }
  | { kind: 'invalid'; message: string }

export type UploadState = Readonly<{ assetId: string; name: string; state: 'uploading' | 'failed'; message: string | null }>

const AUTOSAVE_MS = 1200

/**
 * One lesson: the detail (live version, working draft, uploads, feedback, revisions, permission hints) and, for people
 * who may edit, the working draft. Edits save privately after a short pause from the version that was read; a save
 * answered with a newer version stops as a conflict (nothing is overwritten). Lifecycle commands save first and name
 * the version they act on. Students keep seeing the published snapshot until a manager publishes.
 */
export class LessonModel extends Model {
  state: LoadState = { kind: 'idle' }
  detail: LessonDetail | null = null
  /** The working copy being edited (null until loaded). */
  draft: LessonDocument | null = null
  save: SaveState = { kind: 'saved' }
  busy = false
  /** The unanswered lifecycle command and its key, repeated by Retry. */
  pendingCommand: { label: string; run: (key: string) => Promise<Result<unknown>>; key: string } | null = null
  history: LessonHistory | null = null
  historyState: LoadState = { kind: 'idle' }
  publication: Publication | null = null
  publicationState: LoadState = { kind: 'idle' }
  options: readonly AssessmentOption[] | null = null
  optionsState: LoadState = { kind: 'idle' }
  uploads: readonly UploadState[] = []
  private saved = ''
  private saveKey: { key: string; signature: string } | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private generation = 0
  private disposed = false
  private readonly transfers = new Map<string, AbortController>()
  private readonly retryFiles = new Map<string, LessonFile>()
  readonly context: AcademyContext
  readonly lessonId: string
  private readonly deps: TeachingDeps
  private readonly media: LessonMedia | null

  constructor(context: AcademyContext, lessonId: string, deps: TeachingDeps, media: LessonMedia | null = null) {
    super()
    this.context = context
    this.lessonId = lessonId
    this.deps = deps
    this.media = media
  }

  private get path() {
    return `api/v1/academies/${this.context.academyId}/lessons/${this.lessonId}`
  }

  private live(generation = this.generation) {
    return !this.disposed && generation === this.generation && this.deps.isCurrent(this.context)
  }

  get editable() {
    return !!this.detail?.actions.edit && this.detail.state !== 'archived'
  }

  /** Unsaved edits (or a save not yet acknowledged). */
  get dirty() {
    return !!this.draft && canonical(this.draft) !== this.saved
  }

  get canUpload() {
    return !!this.media && this.editable
  }

  async load(): Promise<void> {
    const generation = ++this.generation
    if (!this.detail) this.state = { kind: 'loading' }
    this.changed()
    const result = await this.deps.api.get<LessonDetail>(this.path)
    if (!this.live(generation)) return
    if (result.ok) {
      this.apply(result.value)
      this.state = { kind: 'loaded' }
    } else {
      const message = await failure(this.deps.owner, result.error)
      if (!this.live(generation)) return
      if (result.error.kind === 'forbidden') this.detail = this.draft = null
      this.state = message === null ? { kind: this.detail ? 'loaded' : 'idle' } : { kind: 'failed', message }
    }
    this.changed()
  }

  /** Takes a fresh detail; the working copy follows it (callers only reload when nothing unsaved would be lost). */
  private apply(detail: LessonDetail) {
    this.detail = detail
    this.draft = structuredClone(detail.draft)
    this.saved = canonical(detail.draft)
    this.save = { kind: 'saved' }
  }

  /** Replaces the working copy with an edit and schedules a private save. */
  edit(change: (draft: LessonDocument) => LessonDocument) {
    if (!this.draft || !this.editable || this.save.kind === 'conflict') return
    this.draft = change(structuredClone(this.draft))
    this.save = this.dirty ? { kind: 'dirty' } : { kind: 'saved' }
    this.changed()
    this.schedule()
  }

  setTitle = (title: string) => this.edit((d) => ({ ...d, title }))
  setDescription = (description: string) => this.edit((d) => ({ ...d, description }))
  setAccessDays = (days: number) => this.edit((d) => ({ ...d, access_days: days }))
  setItemTitle = (id: string, title: string) => this.edit((d) => ({ ...d, items: d.items.map((i) => (i.id === id ? { ...i, title } : i)) }))
  move = (index: number, delta: -1 | 1) => this.edit((d) => ({ ...d, items: moveBlock(d.items, index, delta) }))
  remove = (id: string) => this.edit((d) => ({ ...d, items: removeItem(d.items, id) }))

  /** Attaches a document to the video right before it (or detaches it). The server rechecks the rule. */
  setAttached(id: string, attached: boolean) {
    this.edit((d) => {
      const items = d.items.map((i) => {
        if (i.id !== id) return i
        if (attached) return { ...i, attached: true as const }
        const { attached: _a, ...rest } = i
        return rest
      })
      return { ...d, items }
    })
  }

  attachAssessment(option: AssessmentOption) {
    if (this.draft?.items.some((i) => i.kind === 'assessment' && i.assessment_id === option.id)) return
    this.edit((d) => ({ ...d, items: [...d.items, { id: newKey(), kind: 'assessment', title: option.title, assessment_kind: option.kind, assessment_id: option.id }] }))
  }

  /** Puts an already uploaded file (ready or still processing) back in the draft without uploading it again. */
  reattach(asset: Pick<LessonAsset, 'id' | 'kind' | 'name'>) {
    if (this.draft?.items.some((i) => i.asset_id === asset.id)) return
    this.edit((d) => ({ ...d, items: [...d.items, itemForAsset(asset, newKey())] }))
  }

  private schedule() {
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.saveNow(), AUTOSAVE_MS)
  }

  /** Saves the working copy now (also before lifecycle commands). True when nothing remains unsaved. */
  async saveNow(): Promise<boolean> {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    const detail = this.detail
    if (!detail || !this.draft || !this.dirty) return !this.dirty
    if (this.save.kind === 'saving' || this.save.kind === 'conflict') return false
    const problem = draftProblem(this.draft)
    if (problem) {
      this.save = { kind: 'invalid', message: problem }
      this.changed()
      return false
    }
    const document = structuredClone(this.draft)
    const signature = `${detail.version}:${canonical(document)}`
    // One key per (version, document): a retry of the same unanswered save repeats it.
    if (this.saveKey?.signature !== signature) this.saveKey = { key: newKey(), signature }
    const generation = this.generation
    this.save = { kind: 'saving' }
    this.changed()
    const result = await this.deps.api.patch<{ version: number }>(this.path, { version: detail.version, document }, { idempotencyKey: this.saveKey.key, structuredErrors: true })
    if (!this.live(generation)) return false
    if (result.ok) {
      this.saveKey = null
      this.detail = { ...detail, version: result.value.version, changed: true, draft: document }
      this.saved = canonical(document)
      // Edits made while saving go next.
      this.save = this.dirty ? { kind: 'dirty' } : { kind: 'saved' }
      this.changed()
      if (this.dirty) this.schedule()
      return !this.dirty
    }
    const outcome = await commandFailure(this.deps, result.error)
    if (!this.live(generation)) return false
    if (outcome.conflict) this.save = { kind: 'conflict', message: 'This lesson was changed elsewhere. Reload to continue; your unsaved edits here will be lost.' }
    else {
      if (!outcome.uncertain) this.saveKey = null
      const fields = result.error.kind === 'rejected' ? fieldMessage(result.error.failure.details) : null
      this.save = { kind: 'failed', message: fields ?? (outcome.message || "Couldn't save the draft."), uncertain: outcome.uncertain }
    }
    this.changed()
    return false
  }

  /** After a conflict (or to drop unsaved edits): the latest lesson replaces the working copy. */
  async reload(): Promise<void> {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.saveKey = null
    this.detail = null
    this.draft = null
    this.save = { kind: 'saved' }
    await this.load()
  }

  /** Submit, publish now, request changes, send feedback, archive or restore: saves first, then names the version. */
  act(action: 'submit' | 'publish' | 'request_changes' | 'feedback' | 'archive' | 'restore', feedback = '') {
    const label = { submit: 'Send for review', publish: 'Publish', request_changes: 'Request changes', feedback: 'Send feedback', archive: 'Archive', restore: 'Restore' }[action]
    return this.command(label, async () => {
      if (!(await this.saveNow()) && this.dirty) return null
      const version = this.detail!.version
      return (key) => this.deps.api.post(`${this.path}/actions`, { action, version, ...(feedback.trim() ? { feedback: feedback.trim() } : {}) }, { idempotencyKey: key, structuredErrors: true })
    })
  }

  /** Saves the working draft as a version (before first publication, or for a schedule). */
  saveVersion() {
    return this.command('Save version', async () => {
      if (!(await this.saveNow()) && this.dirty) return null
      const version = this.detail!.version
      return (key) => this.deps.api.post(`${this.path}/versions`, { version }, { idempotencyKey: key, structuredErrors: true })
    }, true, !!this.detail?.actions.schedule)
  }

  async loadPublication(): Promise<void> {
    if (!this.detail?.actions.schedule) return
    const generation = this.generation
    this.publicationState = { kind: 'loading' }
    this.changed()
    const result = await this.deps.api.get<Publication>(`${this.path}/publication`, { structuredErrors: true })
    if (!this.live(generation)) return
    if (result.ok) {
      this.publication = result.value
      this.publicationState = { kind: 'loaded' }
    } else {
      const outcome = await commandFailure(this.deps, result.error)
      this.publicationState = { kind: 'failed', message: outcome.message || "Couldn't load the schedule." }
    }
    this.changed()
  }

  /** Schedules the latest saved version at an academy-local (Cairo) date and time, naming the schedule read. */
  schedulePublication(date: string, time: string) {
    const generation = this.publication?.schedule?.generation ?? 0
    return this.command('Schedule publication', async () =>
      (key) => this.deps.api.post(`${this.path}/publication`, { action: 'schedule', date, time, generation }, { idempotencyKey: key, structuredErrors: true }), true, true)
  }

  cancelPublication() {
    const generation = this.publication?.schedule?.generation
    if (!generation) return Promise.resolve<Outcome | null>(null)
    return this.command('Cancel schedule', async () =>
      (key) => this.deps.api.post(`${this.path}/publication`, { action: 'cancel', generation }, { idempotencyKey: key, structuredErrors: true }), true, true)
  }

  /** Repeats the unanswered command with its original key. */
  retry(): Promise<Outcome | null> {
    const pending = this.pendingCommand
    return pending ? this.run(pending) : Promise.resolve(null)
  }

  discardPending() {
    this.pendingCommand = null
    this.changed()
  }

  private async command(label: string, prepare: () => Promise<((key: string) => Promise<Result<unknown>>) | null>, reloadAfter = true, publication = false): Promise<Outcome | null> {
    if (this.busy || !this.detail || !this.deps.isCurrent(this.context)) return null
    this.busy = true
    this.changed()
    const run = await prepare()
    this.busy = false
    if (!run) {
      this.changed()
      return { ok: false, message: this.save.kind === 'invalid' || this.save.kind === 'failed' || this.save.kind === 'conflict' ? this.save.message : "Save the draft first.", uncertain: false, conflict: this.save.kind === 'conflict' }
    }
    return this.run({ label, run, key: newKey() }, reloadAfter, publication)
  }

  private async run(pending: NonNullable<LessonModel['pendingCommand']>, reloadAfter = true, publication = false): Promise<Outcome | null> {
    if (this.busy || !this.deps.isCurrent(this.context)) return null
    const generation = this.generation
    this.busy = true
    this.pendingCommand = pending
    this.changed()
    const result = await pending.run(pending.key)
    if (!this.live(generation)) return null
    this.busy = false
    if (result.ok) {
      this.pendingCommand = null
      this.changed()
      if (publication) await this.loadPublication()
      if (reloadAfter && !this.dirty) await this.load()
      return { ok: true }
    }
    const outcome = await commandFailure(this.deps, result.error)
    if (!this.live(generation)) return null
    if (!outcome.uncertain) this.pendingCommand = null
    this.changed()
    // A conflict means the lesson moved on: show its current state (nothing unsaved is lost here; commands save first).
    if (outcome.conflict && !this.dirty) await this.load()
    if (outcome.conflict && publication) await this.loadPublication()
    return outcome
  }

  async loadHistory(): Promise<void> {
    const generation = this.generation
    this.historyState = { kind: 'loading' }
    this.changed()
    const result = await this.deps.api.get<LessonHistory>(`${this.path}/history`)
    if (!this.live(generation)) return
    if (result.ok) {
      this.history = result.value
      this.historyState = { kind: 'loaded' }
    } else {
      const message = await failure(this.deps.owner, result.error)
      this.historyState = message === null ? { kind: 'idle' } : { kind: 'failed', message }
    }
    this.changed()
  }

  async loadOptions(): Promise<void> {
    const generation = this.generation
    this.optionsState = { kind: 'loading' }
    this.changed()
    const result = await this.deps.api.get<{ assessments: AssessmentOption[] }>(`${this.path}/assessment-options`)
    if (!this.live(generation)) return
    if (result.ok) {
      this.options = result.value.assessments
      this.optionsState = { kind: 'loaded' }
    } else {
      const message = await failure(this.deps.owner, result.error)
      this.optionsState = message === null ? { kind: 'idle' } : { kind: 'failed', message }
    }
    this.changed()
  }

  /** Rereads one upload's state (videos are synchronized with their provider by the server). */
  async refreshAsset(assetId: string): Promise<void> {
    const generation = this.generation
    const result = await this.deps.api.get<{ id: string; status: string }>(`api/v1/academies/${this.context.academyId}/assets/${assetId}`)
    if (!this.live(generation) || !result.ok || !this.detail) return
    this.detail = { ...this.detail, assets: this.detail.assets.map((a) => (a.id === assetId ? { ...a, status: result.value.status } : a)) }
    this.changed()
  }

  /**
   * Uploads a document (PDF, Word, PowerPoint, image; up to 25 MB): registers it by the client's asset id, sends the
   * bytes to the signed storage URL, completes it, then adds it to the draft. Retry reuses the same asset id, so a
   * file is never uploaded twice. Videos are not uploaded from the companion.
   */
  async uploadDocument(file: LessonFile, assetId = newKey()): Promise<void> {
    if (!this.media || !this.editable) return
    const generation = this.generation
    const controller = new AbortController()
    this.transfers.set(assetId, controller)
    this.retryFiles.set(assetId, file)
    this.setUpload({ assetId, name: file.name, state: 'uploading', message: null })
    const fail = async (error: APIError | null, message: string) => {
      if (!this.live(generation)) return
      const outcome = error ? await commandFailure(this.deps, error) : null
      this.setUpload({ assetId, name: file.name, state: 'failed', message: outcome?.message || message })
    }
    try {
      const started = await this.deps.api.post<{ upload: { method: 'PUT'; url: string } | null }>(`${this.path}/uploads`, {
        asset_id: assetId, kind: 'document', name: file.name.slice(0, 250), mime: file.mimeType ?? 'application/octet-stream', size: file.bytes,
      }, { structuredErrors: true })
      if (!this.live(generation) || controller.signal.aborted) return
      if (!started.ok) return void (await fail(started.error, "Couldn't start the upload."))
      if (started.value.upload) {
        try {
          await this.media.upload(started.value.upload.url, file, controller.signal)
        } catch {
          if (controller.signal.aborted) return
          return void (await fail(null, "The upload didn't finish. Retry it."))
        }
      }
      if (!this.live(generation) || controller.signal.aborted) return
      const done = await this.deps.api.post(`api/v1/academies/${this.context.academyId}/assets/${assetId}`, { action: 'complete' }, { structuredErrors: true })
      if (!this.live(generation)) return
      if (!done.ok) return void (await fail(done.error, "Couldn't finish the upload."))
      this.uploads = this.uploads.filter((u) => u.assetId !== assetId)
      this.retryFiles.delete(assetId)
      this.media.release(file)
      const asset: LessonAsset = { id: assetId, kind: 'document', name: file.name, mime: file.mimeType, status: 'ready', duration_seconds: null, attached: true, lesson_id: this.lessonId }
      if (this.detail) this.detail = { ...this.detail, assets: [...this.detail.assets.filter((a) => a.id !== assetId), asset] }
      this.reattach(asset)
    } finally {
      this.transfers.delete(assetId)
    }
  }

  retryUpload(assetId: string) {
    const file = this.retryFiles.get(assetId)
    if (file) void this.uploadDocument(file, assetId)
  }

  dismissUpload(assetId: string) {
    this.transfers.get(assetId)?.abort()
    const file = this.retryFiles.get(assetId)
    if (file) this.media?.release(file)
    this.retryFiles.delete(assetId)
    this.uploads = this.uploads.filter((u) => u.assetId !== assetId)
    this.changed()
  }

  private setUpload(upload: UploadState) {
    this.uploads = [...this.uploads.filter((u) => u.assetId !== upload.assetId), upload]
    this.changed()
  }

  /** The screen closed: pending saves stop (unsaved edits were guarded by the screen) and transfers are cancelled. */
  dispose() {
    this.disposed = true
    if (this.timer) clearTimeout(this.timer)
    for (const c of this.transfers.values()) c.abort()
    this.transfers.clear()
    for (const file of this.retryFiles.values()) this.media?.release(file)
    this.retryFiles.clear()
  }
}

/** The first field message of an INVALID_REQUEST (`details.fields`), if any. */
function fieldMessage(details: unknown): string | null {
  const fields = (details as { fields?: { message?: unknown }[] } | null)?.fields
  const message = Array.isArray(fields) ? fields.find((f) => typeof f?.message === 'string')?.message : null
  return typeof message === 'string' ? message : null
}

export type { DraftItem }
