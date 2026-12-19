import { Model } from '../../core/model.ts'
import { LatestRequest } from '../../core/ownership.ts'
import { createNoteRecordSource } from '../records/sources.ts'
import { RecordSearchController } from '../records/search.ts'
import { NOTE_RECORD_KINDS, recordKey, type NoteRecord } from '../records/contract.ts'
import { createNote, findStudents, readNotes } from './api.ts'
import {
  NOTE_BODY_MAX,
  NOTE_RECORDS_MAX,
  NOTE_STUDENTS_PAGE,
  NOTES_PAGE,
  type NoteDeps,
  type NoteHistorySource,
  type NoteInputBody,
  type NoteSaved,
  type NoteSeed,
  type NoteSession,
  type NoteStudent,
  type StaffNote,
} from './contract.ts'

export const NOTE_SEARCH_DEBOUNCE_MS = 250

/** "A note was saved": histories showing one of its sources in the same academy reload. */
export const noteEvents = (() => {
  const listeners = new Set<(saved: NoteSaved) => void>()
  return {
    subscribe(listener: (saved: NoteSaved) => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    emit(saved: NoteSaved) {
      for (const listener of [...listeners]) listener(saved)
    },
  }
})()

export function savedMatches(saved: NoteSaved, academyId: string, source: NoteHistorySource): boolean {
  return saved.academyId === academyId && saved.sources.some((s) => s.kind === source.kind && s.id.toLowerCase() === source.id.toLowerCase())
}

type LoadState = 'idle' | 'loading' | 'loaded' | 'failed'

/**
 * One subject's or record's notes, newest first, ten per page (`GET .../notes?kind=&id=&offset=`). Only the newest
 * load commits; a page that comes back full means another may exist. Owned by the academy selection it was made in.
 */
export class NoteHistoryModel extends Model {
  items: readonly StaffNote[] = []
  state: LoadState = 'idle'
  error: string | null = null
  hasMore = false
  loadingMore = false
  loadMoreError: string | null = null
  readonly source: NoteHistorySource
  private readonly deps: NoteDeps
  private readonly ctx
  private readonly req = new LatestRequest()
  private generation = 0
  private disposed = false

  constructor(deps: NoteDeps, source: NoteHistorySource) {
    super()
    this.deps = deps
    this.ctx = deps.context
    this.source = source
  }

  async load(): Promise<void> {
    if (this.disposed) return
    const gen = ++this.generation
    const ticket = this.req.begin()
    // A reload keeps the shown notes until the new first page arrives.
    if (!this.items.length) this.state = 'loading'
    this.error = null
    this.loadMoreError = null
    this.loadingMore = false
    this.changed()
    const res = await readNotes(this.deps, this.ctx, this.source, 0, ticket.signal)
    if (!res || this.disposed || gen !== this.generation || !ticket.isCurrent()) return
    if (res.ok) {
      this.items = res.data
      this.hasMore = res.data.length >= NOTES_PAGE
      this.state = 'loaded'
    } else if (res.outcome.kind !== 'cancelled') {
      this.state = 'failed'
      this.error = res.message
    }
    this.changed()
  }

  async loadMore(): Promise<void> {
    if (this.disposed || !this.hasMore || this.loadingMore || this.state !== 'loaded') return
    const gen = this.generation
    const ticket = this.req.begin()
    const offset = this.items.length
    this.loadingMore = true
    this.loadMoreError = null
    this.changed()
    const res = await readNotes(this.deps, this.ctx, this.source, offset, ticket.signal)
    if (!res || this.disposed || gen !== this.generation || !ticket.isCurrent()) return
    this.loadingMore = false
    if (res.ok) {
      const seen = new Set(this.items.map((n) => n.id))
      this.items = [...this.items, ...res.data.filter((n) => !seen.has(n.id))]
      this.hasMore = res.data.length >= NOTES_PAGE
    } else if (res.outcome.kind !== 'cancelled') {
      this.loadMoreError = res.message
    }
    this.changed()
  }

  retry(): void {
    if (this.loadMoreError !== null && this.items.length) void this.loadMore()
    else void this.load()
  }

  dispose(): void {
    this.disposed = true
    this.generation += 1
    this.req.cancel()
  }
}

type SearchState = 'idle' | 'loading' | 'loadingMore' | 'loaded' | 'failed'

/**
 * The composer's student picker (`GET .../notes/students?q=&offset=`, thirty per page): 250 ms debounced search,
 * Clear, Load more, newest-request ownership and disposal. Offsets count the rows the server returned.
 */
export class NoteStudentSearch extends Model {
  query = ''
  items: readonly NoteStudent[] = []
  state: SearchState = 'idle'
  error: string | null = null
  loadMoreError: string | null = null
  hasMore = false
  private offset = 0
  private readonly deps: NoteDeps
  private readonly ctx
  private readonly debounceMs: number
  private readonly req = new LatestRequest()
  private timer: ReturnType<typeof setTimeout> | null = null
  private generation = 0
  private disposed = false

  constructor(deps: NoteDeps, options?: { debounceMs?: number }) {
    super()
    this.deps = deps
    this.ctx = deps.context
    this.debounceMs = options?.debounceMs ?? NOTE_SEARCH_DEBOUNCE_MS
  }

  private clearTimer() {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
  }

  private schedule(delay: number) {
    if (this.disposed) return
    this.clearTimer()
    this.req.cancel()
    const gen = ++this.generation
    this.state = 'loading'
    this.error = null
    this.loadMoreError = null
    this.changed()
    this.timer = setTimeout(() => {
      this.timer = null
      if (!this.disposed && gen === this.generation) void this.run('initial', gen)
    }, delay)
  }

  start(): void {
    this.schedule(0)
  }

  setQuery(q: string): void {
    if (this.disposed) return
    this.query = q
    this.schedule(this.debounceMs)
  }

  clear(): void {
    if (this.query !== '') this.setQuery('')
  }

  loadMore(): void {
    if (this.disposed || !this.hasMore || this.state !== 'loaded') return
    void this.run('more', this.generation)
  }

  retry(): void {
    if (this.disposed) return
    this.clearTimer()
    if (this.items.length && this.loadMoreError !== null) return void this.run('more', this.generation)
    void this.run('initial', ++this.generation)
  }

  dispose(): void {
    this.disposed = true
    this.clearTimer()
    this.generation += 1
    this.req.cancel()
  }

  private async run(mode: 'initial' | 'more', gen: number): Promise<void> {
    const ticket = this.req.begin()
    const offset = mode === 'more' ? this.offset : 0
    if (mode === 'more') {
      this.state = 'loadingMore'
      this.loadMoreError = null
    } else {
      this.state = 'loading'
      this.error = null
    }
    this.changed()
    const res = await findStudents(this.deps, this.ctx, { q: this.query, offset }, ticket.signal)
    if (!res || this.disposed || gen !== this.generation || !ticket.isCurrent()) return
    if (res.ok) {
      const page = res.data
      if (mode === 'more') {
        const seen = new Set(this.items.map((s) => s.id))
        this.items = [...this.items, ...page.filter((s) => !seen.has(s.id))]
      } else {
        this.items = page
      }
      this.offset = offset + page.length
      this.hasMore = page.length >= NOTE_STUDENTS_PAGE
      this.state = 'loaded'
    } else if (res.outcome.kind === 'cancelled') {
      this.state = this.items.length ? 'loaded' : 'idle'
    } else if (mode === 'more') {
      this.state = 'loaded'
      this.loadMoreError = res.message
    } else {
      this.items = []
      this.hasMore = false
      this.offset = 0
      this.state = 'failed'
      this.error = res.message
    }
    this.changed()
  }
}

export type ComposerRoute = 'compose' | 'preview' | 'students' | 'records'
export type SaveIntent = 'private' | 'share'
export type StudentState = 'none' | 'resolving' | 'resolved' | 'unavailable' | 'failed'
export type SubmitState =
  | Readonly<{ kind: 'idle' }>
  | Readonly<{ kind: 'sending' }>
  /** May have applied: the same key and body are kept for Retry. */
  | Readonly<{ kind: 'uncertain'; message: string }>
  | Readonly<{ kind: 'failed'; message: string }>
  | Readonly<{ kind: 'saved' }>

/** What Back (header, Android) does on the current route. */
export type ComposerBack = 'handled' | 'busy' | 'confirmDiscard' | 'confirmUnconfirmed' | 'close'

type Command = Readonly<{ key: string; body: NoteInputBody; intent: SaveIntent }>

const BODY_REQUIRED = 'Write the note.'
const BODY_TOO_LONG = `Notes can be up to ${NOTE_BODY_MAX.toLocaleString('en-US')} characters.`
const STUDENT_REQUIRED = 'Choose a student.'

/** The trimmed note body; inner line breaks stay. */
export const trimBody = (body: string) => body.trim()

export function bodyProblem(body: string): string | null {
  const trimmed = trimBody(body)
  if (!trimmed) return BODY_REQUIRED
  // Characters as the server counts them (code points).
  if ([...trimmed].length > NOTE_BODY_MAX) return BODY_TOO_LONG
  return null
}

/**
 * Keeps a typed or pasted body within the limit as the server counts it: code points of the trimmed text. Surrounding
 * whitespace never costs content, and a cut never splits a surrogate pair.
 */
export function clampBody(body: string): string {
  const points = [...body]
  if (points.length <= NOTE_BODY_MAX) return body
  const lead = points.length - [...body.trimStart()].length
  return points.slice(0, lead + NOTE_BODY_MAX).join('')
}

/** Adds a record unless it is unavailable, another kind, the note's own session, already attached or over ten. */
export function addNoteRecord(records: readonly NoteRecord[], record: NoteRecord, ownSessionId: string | null): readonly NoteRecord[] {
  if (record.label === null || !NOTE_RECORD_KINDS.includes(record.kind)) return records
  if (ownSessionId && record.kind === 'session' && record.id.toLowerCase() === ownSessionId.toLowerCase()) return records
  if (records.length >= NOTE_RECORDS_MAX || records.some((r) => recordKey(r) === recordKey(record))) return records
  return [...records, record]
}

/**
 * One note being written in the composer sheet: subject (a student resolved by id, or a session), body, the
 * independent Student and Parent sharing choices (student notes only; both start off and reset whenever the student
 * changes), up to ten distinct records and the preview. Saving keeps one Idempotency-Key (the note id) and body
 * until the server answers; an uncertain answer locks the note so Retry resends exactly the same request.
 */
export class NoteComposerModel extends Model {
  readonly subject: 'student' | 'session'
  readonly session: NoteSession | null
  student: NoteStudent | null = null
  studentState: StudentState = 'none'
  studentError: string | null = null
  /** The name the opening screen knew, shown while the student resolves. */
  seedName: string | null = null
  body = ''
  shareStudent = false
  shareParent = false
  records: readonly NoteRecord[] = []
  route: ComposerRoute = 'compose'
  submit: SubmitState = { kind: 'idle' }
  /** Validation shows after the first attempt to preview or save. */
  showProblems = false
  readonly recordSearch: RecordSearchController<NoteRecord>
  private studentSearch: NoteStudentSearch | null = null
  private command: Command | null = null
  private readonly deps: NoteDeps
  private readonly ctx
  private readonly seedStudentId: string | null
  private readonly seedRecords: readonly string[]
  private readonly req = new LatestRequest()
  private readonly debounceMs: number | undefined
  private disposed = false
  private onSaved: ((saved: NoteSaved) => void) | null

  constructor(deps: NoteDeps, seed: NoteSeed, options?: { debounceMs?: number; onSaved?: (saved: NoteSaved) => void }) {
    super()
    this.deps = deps
    this.ctx = deps.context
    this.debounceMs = options?.debounceMs
    this.onSaved = options?.onSaved ?? null
    this.subject = seed.kind
    this.session = seed.kind === 'session' ? seed.session : null
    this.seedStudentId = seed.kind === 'student' ? seed.student?.id ?? null : null
    this.seedName = seed.kind === 'student' ? seed.student?.name?.trim() || null : null
    let records: readonly NoteRecord[] = []
    for (const record of seed.records ?? []) records = addNoteRecord(records, record, this.session?.id ?? null)
    this.records = records
    this.seedRecords = records.map(recordKey)
    this.recordSearch = new RecordSearchController<NoteRecord>(null, { debounceMs: this.debounceMs })
  }

  /** Resolves a prefilled student by id; without one, a student note starts by choosing a student. */
  start(): void {
    if (this.subject !== 'student') return
    if (this.seedStudentId) void this.resolveStudent()
    else this.openStudents()
  }

  async resolveStudent(): Promise<void> {
    const id = this.seedStudentId
    if (!id || this.disposed) return
    const ticket = this.req.begin()
    this.studentState = 'resolving'
    this.studentError = null
    this.changed()
    const res = await findStudents(this.deps, this.ctx, { id, offset: 0 }, ticket.signal)
    if (!res || this.disposed || !ticket.isCurrent()) return
    // The picker may have chosen someone meanwhile.
    if (this.student && this.student.id !== id) return
    if (res.ok) {
      const match = res.data.find((s) => s.id.toLowerCase() === id.toLowerCase()) ?? null
      this.student = match
      this.studentState = match ? 'resolved' : 'unavailable'
    } else if (res.outcome.kind !== 'cancelled') {
      this.studentState = 'failed'
      this.studentError = res.message
    }
    this.changed()
  }

  get students(): NoteStudentSearch {
    return (this.studentSearch ??= new NoteStudentSearch(this.deps, { debounceMs: this.debounceMs }))
  }

  /** In flight or unconfirmed: nothing may change until it is retried or deliberately dropped. */
  get locked(): boolean {
    return this.command !== null
  }

  get sending(): boolean {
    return this.submit.kind === 'sending'
  }

  /** The save in flight ("Save note" or "Save and share"), or null; an unconfirmed retry keeps its first intent. */
  get savingIntent(): SaveIntent | null {
    return this.sending ? this.command?.intent ?? null : null
  }

  /** A prefilled student still resolving: Preview waits rather than asking to choose a student. */
  get studentPending(): boolean {
    return this.subject === 'student' && !this.student && this.studentState === 'resolving'
  }

  get canShare(): boolean {
    return this.subject === 'student' && (this.shareStudent || this.shareParent)
  }

  get dirty(): boolean {
    if (this.body.trim() || this.shareStudent || this.shareParent) return true
    if (this.subject === 'student' && (this.student?.id ?? this.seedStudentId) !== this.seedStudentId) return true
    const keys = this.records.map(recordKey)
    return keys.length !== this.seedRecords.length || keys.some((k, i) => k !== this.seedRecords[i])
  }

  /** The first problem preventing a save, or null. */
  get problem(): string | null {
    if (this.subject === 'student' && !this.student) return STUDENT_REQUIRED
    return bodyProblem(this.body)
  }

  get canAttachMore(): boolean {
    return !this.locked && this.records.length < NOTE_RECORDS_MAX
  }

  setBody(body: string): void {
    if (this.locked) return
    this.body = clampBody(body)
    this.clearFailure()
    this.changed()
  }

  setShareStudent(on: boolean): void {
    if (this.locked || this.subject !== 'student') return
    this.shareStudent = on
    this.clearFailure()
    this.changed()
  }

  setShareParent(on: boolean): void {
    if (this.locked || this.subject !== 'student') return
    this.shareParent = on
    this.clearFailure()
    this.changed()
  }

  openStudents(): void {
    if (this.locked || this.subject !== 'student') return
    this.route = 'students'
    const search = this.students
    if (search.state === 'idle') search.start()
    this.changed()
  }

  /** A different student resets both sharing choices; attached activities stay. */
  chooseStudent(student: NoteStudent): void {
    if (this.locked || this.subject !== 'student') return
    if (this.student?.id !== student.id) {
      this.shareStudent = false
      this.shareParent = false
    }
    this.req.cancel()
    this.student = student
    this.studentState = 'resolved'
    this.studentError = null
    this.route = 'compose'
    this.clearFailure()
    this.changed()
  }

  openRecords(): void {
    if (!this.canAttachMore) return
    this.recordSearch.setSource(createNoteRecordSource(this.deps, this.ctx, { excludeSessionId: this.session?.id ?? null }))
    this.recordSearch.start()
    this.route = 'records'
    this.changed()
  }

  attach(record: NoteRecord): void {
    if (this.locked) return
    this.records = addNoteRecord(this.records, record, this.session?.id ?? null)
    this.route = 'compose'
    this.recordSearch.cancel()
    this.clearFailure()
    this.changed()
  }

  detach(record: Pick<NoteRecord, 'kind' | 'id'>): void {
    if (this.locked) return
    this.records = this.records.filter((r) => recordKey(r) !== recordKey(record))
    this.clearFailure()
    this.changed()
  }

  /** Back from a picker or the preview returns to the note, keeping everything written. */
  returnToCompose(): void {
    if (this.route === 'records') this.recordSearch.cancel()
    this.route = 'compose'
    this.changed()
  }

  openPreview(): boolean {
    if (this.studentPending) return false
    this.showProblems = true
    if (this.problem !== null) {
      this.changed()
      return false
    }
    this.route = 'preview'
    this.changed()
    return true
  }

  back(): ComposerBack {
    if (this.route === 'students' || this.route === 'records') {
      this.returnToCompose()
      return 'handled'
    }
    if (this.sending) return 'busy'
    if (this.submit.kind === 'uncertain') return 'confirmUnconfirmed'
    if (this.route === 'preview') {
      this.returnToCompose()
      return 'handled'
    }
    return this.dirty ? 'confirmDiscard' : 'close'
  }

  /** The request a save would send now. "Save note" keeps the note staff-only; "Save and share" sends the choices. */
  bodyFor(intent: SaveIntent): NoteInputBody {
    const share = intent === 'share' && this.subject === 'student'
    return {
      body: trimBody(this.body),
      student_id: this.subject === 'student' ? this.student?.id ?? null : null,
      session_id: this.session?.id ?? null,
      share_with_student: share && this.shareStudent,
      share_with_parent: share && this.shareParent,
      records: this.records.map((r) => ({ kind: r.kind, id: r.id })),
    }
  }

  /** Saves once. While a request is unconfirmed this only retries it, unchanged. */
  async save(intent: SaveIntent): Promise<boolean> {
    if (this.disposed || this.sending) return false
    if (this.command) return this.send(this.command)
    this.showProblems = true
    if (this.problem !== null || (intent === 'share' && !this.canShare)) {
      this.changed()
      return false
    }
    const command: Command = Object.freeze({ key: this.deps.newId(), body: Object.freeze(this.bodyFor(intent)), intent })
    this.command = command
    return this.send(command)
  }

  retry(): Promise<boolean> {
    return this.command && !this.sending ? this.send(this.command) : Promise.resolve(false)
  }

  /** Leaves an unconfirmed save deliberately: the note may exist; its history is reread by whoever shows it. */
  dropUnconfirmed(): void {
    if (this.sending || !this.command) return
    const sources = this.sourcesFor(this.command.body)
    this.command = null
    this.submit = { kind: 'idle' }
    this.changed()
    noteEvents.emit({ academyId: this.ctx.academyId, sources })
  }

  dispose(): void {
    this.disposed = true
    this.req.cancel()
    this.recordSearch.dispose()
    this.studentSearch?.dispose()
    this.onSaved = null
  }

  private clearFailure() {
    if (this.submit.kind === 'failed') this.submit = { kind: 'idle' }
  }

  private sourcesFor(body: NoteInputBody): NoteHistorySource[] {
    const sources: NoteHistorySource[] = []
    if (body.student_id) sources.push({ kind: 'student', id: body.student_id })
    if (body.session_id) sources.push({ kind: 'session', id: body.session_id })
    for (const r of body.records) sources.push({ kind: r.kind, id: r.id })
    return sources
  }

  private async send(command: Command): Promise<boolean> {
    this.submit = { kind: 'sending' }
    this.changed()
    const res = await createNote(this.deps, this.ctx, command.key, command.body)
    // A late answer for an academy or account that is gone commits nothing.
    if (!res || this.disposed || this.command !== command) return false
    if (res.ok) {
      this.command = null
      this.submit = { kind: 'saved' }
      this.changed()
      const saved = { academyId: this.ctx.academyId, sources: this.sourcesFor(command.body) }
      noteEvents.emit(saved)
      this.onSaved?.(saved)
      return true
    }
    if (res.outcome.kind === 'uncertain' || res.outcome.kind === 'cancelled') {
      this.submit = { kind: 'uncertain', message: res.message }
    } else {
      // Definitive: nothing was saved under this key (or the scope is ending).
      this.command = null
      this.submit = { kind: 'failed', message: res.message }
    }
    this.changed()
    return false
  }
}
