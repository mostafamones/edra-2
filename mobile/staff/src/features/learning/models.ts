// Learning models over the staff lessons API (web/docs/api/learning.openapi.yaml). Every read and command belongs
// to the academy selection it was made in (`isCurrent`); stale answers never commit. The server decides editing
// rights, publication, readiness and attachment rules; these models only keep what the person is doing coherent:
// the working draft saves privately from the version it was read at, conflicts stop instead of overwriting, and an
// unanswered command keeps its key so Retry repeats it.
import { newKey } from '../../core/key.ts'
import { Model, UNREADABLE_RESPONSE, type AcademyContext, type APIError, type Result } from '../sessions/port.ts'
import type { LoadState } from '../sessions/live.ts'
import { failure, type TeachingDeps } from '../teaching/models.ts'
import type { AssessmentOption, Catalog, Prerequisite, RequirementOptions, DraftItem, LessonAsset, LessonDetail, LessonDocument, LessonHistory, Publication } from './contract.ts'
import { canonical, draftProblem, itemForAsset, moveBlock, removeItem } from './present.ts'
import { tusFileRefused, videoTarget } from '../../platform/services/tus.ts'

export type Outcome = { ok: true } | { ok: false; message: string; uncertain: boolean; conflict: boolean }

const CONFLICT = 'CONTENT_CONFLICT'
const NOT_ALLOWED = "You can't do this for this lesson."
/** Content's YEAR_CLOSED message (web `contentMessage("year_closed")`). */
const YEAR_CLOSED = 'This academic year is closed. Its content is read-only.'

/** A chosen device file for a lesson document upload (bytes go straight to the signed storage URL). */
export type LessonFile = Readonly<{ uri: string; name: string; mimeType: string | null; bytes: number }>
/** Notices to the tab: a lesson changed (the catalog rereads later) or its access ended (it leaves the catalog). */
export type LessonHooks = Readonly<{ onChanged?: () => void; onLost?: (lessonId: string) => void }>

/**
 * Presigned Bunny Stream TUS credentials for one video: the validated HTTPS creation endpoint, the four presigned
 * headers to send on every TUS request, the asset id sent as the `title` metadata and when the headers expire (ms).
 * Credentials: never logged.
 */
export type VideoUpload = Readonly<{ url: string; headers: Readonly<Record<string, string>>; assetId: string; expiresAt: number | null }>
/**
 * A created TUS upload, the offset the provider acknowledged and the provider video it belongs to (kept in memory
 * only, by asset id). A Retry continues it only while the server answers the same VideoId and LibraryId.
 */
export type TusPoint = Readonly<{ location: string; offset: number; videoId: string; libraryId: string }>
/**
 * What the lesson keeps for one video transfer: where a Retry continues (`resume`), the acknowledged progress
 * (`onPoint`, null when the upload must start over or was refused) and fresh credentials for the same provider video
 * (`refresh`: `complete` when the provider already has the bytes, `refused` when the server definitively refuses,
 * null when none are available now).
 */
export type VideoTransfer = Readonly<{
  resume: TusPoint | null
  onPoint(point: TusPoint | null): void
  refresh(): Promise<VideoUpload | 'complete' | 'refused' | null>
}>

/** `POST .../uploads` upload target: a signed storage PUT for documents, TUS credentials for videos. */
type UploadTarget =
  | { method: 'PUT'; url: string }
  | { method: 'TUS'; url: string; headers?: Record<string, string>; expires_at?: string }

/** Device side of lesson uploads: the byte transfers and deletion of the picker's temporary copy. */
export type LessonMedia = Readonly<{
  upload(url: string, file: LessonFile, signal: AbortSignal): Promise<void>
  /** Sends a video's bytes to the provider over resumable TUS; absent where videos can't be picked. */
  uploadVideo?(target: VideoUpload, file: LessonFile, signal: AbortSignal, transfer: VideoTransfer): Promise<void>
  release(file: LessonFile): void
}>

/** The server's video limit (2 GB). */
export const MAX_VIDEO_BYTES = 2 * 1024 ** 3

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
  // The shared message for this code is about attendance; content answers with its own.
  if (error.kind === 'rejected' && error.failure.code === 'YEAR_CLOSED') return { ok: false, message: YEAR_CLOSED, uncertain: false, conflict: false }
  return { ok: false, message: (await failure(deps.owner, error)) ?? '', uncertain: false, conflict: false }
}

/** The staff curriculum of one academic year (programs, section paths, lessons in authored order). */
export class CatalogModel extends Model {
  state: LoadState = { kind: 'idle' }
  catalog: Catalog | null = null
  /** A lesson changed since the catalog was read (saved, created, published…): reread when the list shows again. */
  stale = false
  private generation = 0
  readonly context: AcademyContext
  private readonly deps: TeachingDeps

  constructor(context: AcademyContext, deps: TeachingDeps) {
    super()
    this.context = context
    this.deps = deps
  }

  markStale() {
    this.stale = true
  }

  /** Reloads only when something changed since the last read. */
  refreshIfStale(): Promise<void> {
    return this.stale ? this.load() : Promise.resolve()
  }

  /** Access to a lesson ended: it leaves the list now (a load in flight may still name it, so it is dropped too). */
  evict(lessonId: string) {
    if (!this.catalog?.lessons.some((l) => l.id === lessonId)) return
    this.catalog = { ...this.catalog, lessons: this.catalog.lessons.filter((l) => l.id !== lessonId) }
    this.evicted.add(lessonId)
    this.changed()
  }
  private readonly evicted = new Set<string>()

  async load(yearId: string | null = this.catalog?.academic_year?.id ?? null): Promise<void> {
    const generation = ++this.generation
    this.stale = false
    this.state = { kind: 'loading' }
    this.changed()
    const result = await this.deps.api.get<Catalog>(`api/v1/academies/${this.context.academyId}/lessons${yearId ? `?year=${yearId}` : ''}`)
    if (generation !== this.generation || !this.deps.isCurrent(this.context)) return
    if (result.ok) {
      const evicted = this.evicted
      this.catalog = evicted.size ? { ...result.value, lessons: result.value.lessons.filter((l) => !evicted.has(l.id)) } : result.value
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
  pendingCommand: { label: string; signature: string; run: (key: string) => Promise<Result<unknown>>; key: string; reload: boolean; publication: boolean } | null = null
  history: LessonHistory | null = null
  historyState: LoadState = { kind: 'idle' }
  publication: Publication | null = null
  publicationState: LoadState = { kind: 'idle' }
  options: readonly AssessmentOption[] | null = null
  optionsState: LoadState = { kind: 'idle' }
  requirements: RequirementOptions | null = null
  requirementsState: LoadState = { kind: 'idle' }
  uploads: readonly UploadState[] = []
  private saved = ''
  private saveKey: { key: string; signature: string } | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private generation = 0
  private disposed = false
  private readonly transfers = new Map<string, AbortController>()
  private readonly retryFiles = new Map<string, { file: LessonFile; kind: 'document' | 'video' }>()
  /** Created TUS uploads by asset id, so a Retry continues from the provider's offset (memory only). */
  private readonly resumes = new Map<string, TusPoint>()
  private saving: Promise<boolean> | null = null
  /** Per-read tokens: only the newest history/options/publication/asset read commits. */
  private readonly reads = new Map<string, number>()
  readonly context: AcademyContext
  readonly lessonId: string
  private readonly deps: TeachingDeps
  private readonly media: LessonMedia | null
  private readonly hooks: LessonHooks

  constructor(context: AcademyContext, lessonId: string, deps: TeachingDeps, media: LessonMedia | null = null, hooks: LessonHooks = {}) {
    super()
    this.context = context
    this.lessonId = lessonId
    this.deps = deps
    this.media = media
    this.hooks = hooks
  }

  /** Starts a read named `name`; the returned check is true only while it is the newest such read and still current. */
  private read(name: string) {
    const token = (this.reads.get(name) ?? 0) + 1
    this.reads.set(name, token)
    const generation = this.generation
    return () => this.reads.get(name) === token && this.live(generation)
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

  get canUploadVideo() {
    return this.canUpload && !!this.media?.uploadVideo
  }

  async load(): Promise<void> {
    const generation = ++this.generation
    this.clearUploads()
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
      if (result.error.kind === 'forbidden') {
        this.detail = this.draft = null
        this.hooks.onLost?.(this.lessonId)
      }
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

  /** The coupon type that controls access (null: none). */
  setCouponType = (id: string | null) => this.edit((d) => ({ ...d, coupon_type_id: id }))
  /** The academy lesson type; clearing it leaves the document without the key, as on the web. */
  setLessonType = (id: string | null) => this.edit((d) => {
    const { type_id: _t, ...rest } = d
    return id ? { ...rest, type_id: id } : rest
  })
  setPrerequisites = (prerequisites: Prerequisite[]) => this.edit((d) => ({ ...d, prerequisites }))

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
    // One save at a time: wait for the active one, then save whatever changed meanwhile.
    while (this.saving) await this.saving
    if (this.disposed) return !this.dirty
    const run = this.saveOnce()
    this.saving = run
    try {
      return await run
    } finally {
      if (this.saving === run) this.saving = null
    }
  }

  private async saveOnce(): Promise<boolean> {
    const detail = this.detail
    if (!detail || !this.draft || !this.dirty) return !this.dirty
    if (this.save.kind === 'conflict') return false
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
      this.hooks.onChanged?.()
      // Edits made while saving go next (a waiting saveNow saves them straight away).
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
      const body = { action, version: this.detail!.version, ...(feedback.trim() ? { feedback: feedback.trim() } : {}) }
      return { signature: `actions:${canonical(body)}`, run: (key) => this.deps.api.post(`${this.path}/actions`, body, { idempotencyKey: key, structuredErrors: true }) }
    })
  }

  /** Saves the working draft as a version (before first publication). */
  saveVersion() {
    return this.command('Save version', async () => {
      if (!(await this.saveNow()) && this.dirty) return null
      const body = { version: this.detail!.version }
      return { signature: `versions:${canonical(body)}`, run: (key) => this.deps.api.post(`${this.path}/versions`, body, { idempotencyKey: key, structuredErrors: true }) }
    }, true, !!this.detail?.actions.schedule)
  }

  async loadPublication(): Promise<void> {
    if (!this.detail?.actions.schedule) return
    const current = this.read('publication')
    this.publicationState = { kind: 'loading' }
    this.changed()
    const result = await this.deps.api.get<Publication>(`${this.path}/publication`, { structuredErrors: true })
    if (!current()) return
    if (result.ok) {
      this.publication = result.value
      this.publicationState = { kind: 'loaded' }
    } else {
      const outcome = await commandFailure(this.deps, result.error)
      if (!current()) return
      this.publicationState = { kind: 'failed', message: outcome.message || "Couldn't load the schedule." }
    }
    this.changed()
  }

  /**
   * Schedules publication at an academy-local (Cairo) date and time, naming the schedule generation read (0 when
   * none), as the web does: unsaved edits save first, and with no saved version the server saves one. The server's
   * worker publishes; this does not.
   */
  schedulePublication(date: string, time: string) {
    return this.command('Schedule publication', async () => {
      if (!(await this.saveNow()) && this.dirty) return null
      const body = { action: 'schedule', date, time, generation: this.publication?.schedule?.generation ?? 0 }
      return { signature: `publication:${canonical(body)}`, run: (key) => this.deps.api.post(`${this.path}/publication`, body, { idempotencyKey: key, structuredErrors: true }) }
    }, false, true)
  }

  /** Cancels the schedule read. The worker may have won the race: the answer says what actually happened. */
  async cancelPublication(): Promise<Outcome | null> {
    const generation = this.publication?.schedule?.generation
    if (!generation) return null
    let state: string | null = null
    const outcome = await this.command('Cancel schedule', async () => {
      const body = { action: 'cancel', generation }
      return {
        signature: `publication:${canonical(body)}`,
        run: async (key) => {
          const result = await this.deps.api.post<{ state: string }>(`${this.path}/publication`, body, { idempotencyKey: key, structuredErrors: true })
          if (result.ok) state = result.value.state
          return result
        },
      }
    }, false, true)
    if (!outcome?.ok || state === null || state === 'cancelled') return outcome
    return { ok: false, message: state === 'published' ? 'This schedule had already published.' : 'This schedule changed. Review it and try again.', uncertain: false, conflict: false }
  }

  /** Repeats the unanswered command with its original key. */
  retry(): Promise<Outcome | null> {
    const pending = this.pendingCommand
    return pending ? this.run(pending, pending.reload, pending.publication) : Promise.resolve(null)
  }

  discardPending() {
    this.pendingCommand = null
    this.changed()
  }

  /**
   * Runs a command once its preparation (saving first) is done. Repeating the same unanswered command (same
   * signature: action and body) reuses its Idempotency-Key, so a second tap can't apply it twice.
   */
  private async command(label: string, prepare: () => Promise<{ signature: string; run: (key: string) => Promise<Result<unknown>> } | null>, reload = true, publication = false): Promise<Outcome | null> {
    if (this.busy || !this.detail || !this.deps.isCurrent(this.context)) return null
    this.busy = true
    this.changed()
    const prepared = await prepare()
    this.busy = false
    if (!prepared) {
      this.changed()
      return { ok: false, message: this.save.kind === 'invalid' || this.save.kind === 'failed' || this.save.kind === 'conflict' ? this.save.message : "Save the draft first.", uncertain: false, conflict: this.save.kind === 'conflict' }
    }
    const key = this.pendingCommand?.signature === prepared.signature ? this.pendingCommand.key : newKey()
    return this.run({ label, signature: prepared.signature, run: prepared.run, key, reload, publication }, reload, publication)
  }

  private async run(pending: NonNullable<LessonModel['pendingCommand']>, reload = true, publication = false): Promise<Outcome | null> {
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
      this.hooks.onChanged?.()
      this.changed()
      if (publication) await this.loadPublication()
      if (reload && !this.dirty) await this.load()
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
    const current = this.read('history')
    this.historyState = { kind: 'loading' }
    this.changed()
    const result = await this.deps.api.get<LessonHistory>(`${this.path}/history`)
    if (!current()) return
    if (result.ok) {
      this.history = result.value
      this.historyState = { kind: 'loaded' }
    } else {
      const message = await failure(this.deps.owner, result.error)
      if (!current()) return
      this.historyState = message === null ? { kind: 'idle' } : { kind: 'failed', message }
    }
    this.changed()
  }

  async loadOptions(): Promise<void> {
    const current = this.read('options')
    this.optionsState = { kind: 'loading' }
    this.changed()
    const result = await this.deps.api.get<{ assessments: AssessmentOption[] }>(`${this.path}/assessment-options`)
    if (!current()) return
    if (result.ok) {
      this.options = result.value.assessments
      this.optionsState = { kind: 'loaded' }
    } else {
      const message = await failure(this.deps.owner, result.error)
      if (!current()) return
      this.optionsState = message === null ? { kind: 'idle' } : { kind: 'failed', message }
    }
    this.changed()
  }

  /** The settings choices: coupon types, prerequisite candidates and lesson types. */
  async loadRequirements(): Promise<void> {
    const current = this.read('requirements')
    this.requirementsState = { kind: 'loading' }
    this.changed()
    const result = await this.deps.api.get<RequirementOptions>(`${this.path}/requirement-options`)
    if (!current()) return
    if (result.ok) {
      this.requirements = { coupon_types: result.value.coupon_types ?? [], lesson_types: result.value.lesson_types ?? [], lessons: result.value.lessons ?? [] }
      this.requirementsState = { kind: 'loaded' }
    } else {
      const message = await failure(this.deps.owner, result.error)
      if (!current()) return
      this.requirementsState = message === null ? { kind: 'idle' } : { kind: 'failed', message }
    }
    this.changed()
  }

  /** Rereads one upload's state (videos are synchronized with their provider by the server). */
  async refreshAsset(assetId: string): Promise<void> {
    const current = this.read(`asset:${assetId}`)
    const result = await this.deps.api.get<{ id: string; status: string; duration_seconds?: number | null }>(`api/v1/academies/${this.context.academyId}/assets/${assetId}`)
    if (!current() || !result.ok || !this.detail) return
    const { status, duration_seconds: duration } = result.value
    if (typeof status !== 'string') return
    // The asset read carries no duration today: keep the one the lesson already has.
    this.detail = {
      ...this.detail,
      assets: this.detail.assets.map((a) => (a.id === assetId ? { ...a, status, duration_seconds: typeof duration === 'number' ? duration : a.duration_seconds } : a)),
    }
    this.changed()
  }

  /**
   * Uploads a document (PDF, Word, PowerPoint, image; up to 25 MB): registers it by the client's asset id, sends the
   * bytes to the signed storage URL, completes it, then adds it to the draft. Retry reuses the same asset id, so a
   * file is never uploaded twice.
   */
  uploadDocument(file: LessonFile, assetId = newKey()): Promise<void> {
    return this.uploadAsset('document', file, assetId)
  }

  /**
   * Uploads an explanation video: registers it by the client's asset id, sends the bytes to Bunny Stream over TUS
   * with the presigned credentials (none when the provider already has them), then adds it to the draft as a
   * processing video. The server synchronizes processing; the lesson rereads its state. Retry reuses the asset id,
   * so the server answers fresh credentials for the same provider video.
   */
  uploadVideo(file: LessonFile, assetId = newKey()): Promise<void> {
    return this.uploadAsset('video', file, assetId)
  }

  private async uploadAsset(kind: 'document' | 'video', file: LessonFile, assetId: string): Promise<void> {
    const media = this.media
    const sendVideo = media?.uploadVideo
    if (!media || (kind === 'video' && !sendVideo) || !this.editable || !this.live()) {
      media?.release(file)
      return
    }
    const mime = file.mimeType ?? (kind === 'video' ? 'video/mp4' : 'application/octet-stream')
    const invalidSize = !Number.isSafeInteger(file.bytes) || file.bytes <= 0
    // An empty or non-video type is invalid video metadata; the provider needs a real `filetype`.
    const notVideo = kind === 'video' && (!mime.trim() || !mime.startsWith('video/'))
    if (invalidSize || notVideo || (kind === 'video' && file.bytes > MAX_VIDEO_BYTES)) {
      media.release(file)
      const message = invalidSize ? 'Choose a readable, non-empty file.' : notVideo ? 'Choose a video file.' : 'Choose a video up to 2 GB.'
      this.setUpload({ assetId, name: file.name, state: 'failed', message })
      return
    }
    const generation = this.generation
    const controller = new AbortController()
    this.transfers.set(assetId, controller)
    this.retryFiles.set(assetId, { file, kind })
    this.setUpload({ assetId, name: file.name, state: 'uploading', message: null })
    const fail = async (error: APIError | null, message: string, final = false) => {
      if (!this.live(generation)) return
      const outcome = error ? await commandFailure(this.deps, error) : null
      if (!this.live(generation) || controller.signal.aborted) return
      // A refused file, unavailable provider or unusable upload target needs a new pick after the cause is resolved.
      // Keep the original bytes and asset id only for errors a retry might recover from.
      if (final || (error && !outcome?.uncertain && (error.kind === 'forbidden' || error.kind === 'rejected'))) {
        this.retryFiles.delete(assetId)
        this.resumes.delete(assetId)
        media.release(file)
      }
      this.setUpload({ assetId, name: file.name, state: 'failed', message: outcome?.message || message })
    }
    const body = { asset_id: assetId, kind, name: file.name.slice(0, 250), mime, size: file.bytes }
    const begin = () => this.deps.api.post<{ upload: UploadTarget | null }>(`${this.path}/uploads`, body, { structuredErrors: true })
    const active = () => this.live(generation) && !controller.signal.aborted
    // Fresh credentials for the same provider video (the server answers the same video for the same asset id).
    // Uncertain failures answer null (the transport retries with backoff); a definitive refusal or an unusable target
    // stops the upload at once. No credentials means the provider already has the bytes.
    const outcome: { refusal: { error: APIError | null } | null; providerHadBytes: boolean } = { refusal: null, providerHadBytes: false }
    const refresh = async (): Promise<VideoUpload | 'complete' | 'refused' | null> => {
      if (!active()) return null
      const again = await begin()
      if (!active()) return null
      if (!again.ok) {
        if (uncertain(again.error)) return null
        outcome.refusal = { error: again.error }
        return 'refused'
      }
      const next = again.value.upload
      if (!next) {
        outcome.providerHadBytes = true
        return 'complete'
      }
      const fresh = next.method === 'TUS' ? videoTarget(next, assetId) : null
      if (fresh) return fresh
      outcome.refusal = { error: null }
      return 'refused'
    }
    try {
      const started = await begin()
      if (!active()) return
      if (!started.ok) return void (await fail(started.error, "Couldn't start the upload."))
      const target = started.value.upload
      if (target) {
        // Videos go to the provider over TUS; documents PUT to signed storage. Any other answer is not this contract and,
        // like an unusable target on a refresh, needs a new pick.
        if (target.method !== (kind === 'video' ? 'TUS' : 'PUT')) return void (await fail(null, "Couldn't start the upload.", true))
        // A TUS answer without an HTTPS endpoint and all four presigned headers is never sent anywhere.
        const video = target.method === 'TUS' ? videoTarget(target, assetId) : null
        if (target.method === 'TUS' && !video) return void (await fail(null, "Couldn't start the upload.", true))
        const sendable = { ...file, mimeType: mime }
        try {
          if (video) {
            await sendVideo!(video, sendable, controller.signal, {
              resume: this.resumes.get(assetId) ?? null,
              onPoint: (point) => {
                if (!active()) return
                if (point) this.resumes.set(assetId, point)
                else this.resumes.delete(assetId)
              },
              refresh,
            })
          } else {
            await media.upload(target.url, sendable, controller.signal)
          }
        } catch (error) {
          if (controller.signal.aborted) return
          // The picked file can't be read as it was chosen (shorter, unreadable): no retry can send it.
          if (tusFileRefused(error)) return void (await fail(null, 'Choose the video again.', true))
          // A malformed target needs a new pick, as at the start; an API refusal follows the usual rules.
          const { refusal } = outcome
          if (refusal) return void (await fail(refusal.error, "Couldn't start the upload.", refusal.error === null))
          return void (await fail(null, "The upload didn't finish. Retry it."))
        }
      }
      if (!this.live(generation) || controller.signal.aborted) return
      if (kind === 'document') {
        const done = await this.deps.api.post(`api/v1/academies/${this.context.academyId}/assets/${assetId}`, { action: 'complete' }, { structuredErrors: true })
        if (!this.live(generation) || controller.signal.aborted) return
        if (!done.ok) return void (await fail(done.error, "Couldn't finish the upload."))
      }
      this.uploads = this.uploads.filter((u) => u.assetId !== assetId)
      this.retryFiles.delete(assetId)
      this.resumes.delete(assetId)
      media.release(file)
      const known = this.detail?.assets.find((a) => a.id === assetId)
      const asset: LessonAsset = {
        id: assetId, kind, name: file.name, mime, status: kind === 'document' ? 'ready' : 'processing',
        duration_seconds: known?.duration_seconds ?? null, attached: true, lesson_id: this.lessonId,
      }
      if (this.detail) this.detail = { ...this.detail, assets: [...this.detail.assets.filter((a) => a.id !== assetId), asset] }
      this.reattach(asset)
      // The provider already had the bytes (no credentials answered, at the start or on a refresh mid-upload): read its
      // real state now rather than assume processing until the next poll.
      if (kind === 'video' && (!target || outcome.providerHadBytes)) void this.refreshAsset(assetId)
    } finally {
      if (this.transfers.get(assetId) === controller) this.transfers.delete(assetId)
    }
  }

  canRetryUpload(assetId: string) {
    return this.retryFiles.has(assetId) && this.editable
  }

  retryUpload(assetId: string) {
    if (!this.canRetryUpload(assetId) || this.transfers.has(assetId)) return
    const pending = this.retryFiles.get(assetId)
    if (pending) void this.uploadAsset(pending.kind, pending.file, assetId)
  }

  dismissUpload(assetId: string) {
    this.transfers.get(assetId)?.abort()
    const pending = this.retryFiles.get(assetId)
    if (pending) this.media?.release(pending.file)
    this.retryFiles.delete(assetId)
    this.resumes.delete(assetId)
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
    this.clearUploads()
  }

  private clearUploads() {
    this.uploads = []
    for (const c of this.transfers.values()) c.abort()
    this.transfers.clear()
    for (const pending of this.retryFiles.values()) this.media?.release(pending.file)
    this.retryFiles.clear()
    this.resumes.clear()
  }
}

/** The first field message of an INVALID_REQUEST (`details.fields`), if any. */
function fieldMessage(details: unknown): string | null {
  const fields = (details as { fields?: { message?: unknown }[] } | null)?.fields
  const message = Array.isArray(fields) ? fields.find((f) => typeof f?.message === 'string')?.message : null
  return typeof message === 'string' ? message : null
}

export type { DraftItem }
