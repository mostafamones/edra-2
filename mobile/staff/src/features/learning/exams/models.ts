// Exam models over the staff exams API. Every read and command belongs to the academy selection it was made in
// (`isCurrent`); stale answers never commit. The server decides who may mark, windows, sources, completeness and
// announcement; these models keep entry coherent: commands send the version they were read at, conflicts stop with
// the current row, and an unanswered command keeps its Idempotency-Key so Retry repeats the same request.
import { newKey } from '../../../core/key.ts'
import { Model, UNREADABLE_RESPONSE, type AcademyContext, type APIError, type Result } from '../../sessions/port.ts'
import type { LoadState } from '../../sessions/live.ts'
import { failure, type TeachingDeps } from '../../teaching/models.ts'
import { CorrectionModel, SIGNED_OUT_MESSAGE, type CorrectionAnswer, type CorrectionBasis, type CorrectionBody } from '../corrections.ts'
import type { AnnounceAnswer, Exam, ExamPage, ExamStudent, StudentCommandAnswer, StudentDetail } from './contract.ts'
import { examEvents } from './events.ts'
import { choiceLetter, marksBody, marksFrom, physicalBody, physicalFrom, type PhaseFilter } from './present.ts'

export type ExamOutcome =
  | { ok: true }
  | { ok: false; message: string; uncertain: boolean; conflict: boolean; failures?: { annual_student_record_id: string; reason: string }[] }

const PAGE = 25
const UNCERTAIN = "Couldn't confirm the change. Retry sends the same request."

const isUncertain = (error: APIError) =>
  error.kind === 'network' || error.kind === 'cancelled'
  || (error.kind === 'rejected' && (error.failure.status === 429 || error.failure.status >= 500 || error.failure.code === UNREADABLE_RESPONSE))

async function commandFailure(deps: TeachingDeps, error: APIError): Promise<ExamOutcome & { ok: false }> {
  if (isUncertain(error)) return { ok: false, message: UNCERTAIN, uncertain: true, conflict: false }
  if (error.kind === 'rejected') {
    const code = error.failure.code
    if (code === 'PUBLICATION_REJECTED') {
      const failures = ((error.failure.details as { failures?: { annual_student_record_id: string; reason: string }[] } | undefined)?.failures) ?? []
      return { ok: false, message: 'Some selected results can’t be announced. Nobody was announced.', uncertain: false, conflict: true, failures }
    }
    return { ok: false, message: error.failure.message, uncertain: false, conflict: code === 'EXAM_CONFLICT' || code === 'IDEMPOTENCY_CONFLICT' }
  }
  // A 403 on a command refuses this action (role, window); it is not lost membership, so the academy stays.
  if (error.kind === 'forbidden') return { ok: false, message: "You can't do this for this exam.", uncertain: false, conflict: false }
  return { ok: false, message: (await failure(deps.owner, error)) ?? '', uncertain: false, conflict: false }
}

/** One command whose key survives an unanswered attempt: the same request (signature) reuses it on Retry. */
class PendingKeys {
  private keys = new Map<string, string>()
  key(signature: string) {
    let key = this.keys.get(signature)
    if (!key) this.keys.set(signature, (key = newKey()))
    return key
  }
  settle(signature: string) { this.keys.delete(signature) }
}

/** The exam's scoring basis for corrections: every question with its original number, key and exclusion. */
export function examBasis(exam: Exam): CorrectionBasis {
  return {
    revision: exam.scoring_revision,
    maxScore: exam.effective_max_score,
    keepOneScored: true,
    fastTotals: false,
    questions: exam.parts.flatMap((part) => part.questions.map((q) => ({
      id: q.id, partId: part.id, partTitle: part.title || (part.kind === 'question_sheet' ? 'Question Sheet' : 'Written Work'), number: q.number,
      maxScore: q.max_score, choice: part.kind === 'question_sheet', excluded: q.excluded,
      choices: q.choices.map((c, i) => ({ id: c.id, letter: choiceLetter(i), label: c.label, correct: c.is_correct })),
    }))),
  }
}

/** The academy's exams, filtered by phase and title, loaded in pages. */
export class ExamListModel extends Model {
  state: LoadState = { kind: 'idle' }
  exams: ExamPage['exams'] = []
  total = 0
  more: LoadState = { kind: 'idle' }
  filter: PhaseFilter = 'all'
  search = ''
  private generation = 0
  private readonly context: AcademyContext
  private readonly deps: TeachingDeps

  constructor(context: AcademyContext, deps: TeachingDeps) {
    super()
    this.context = context
    this.deps = deps
  }

  get done() { return this.exams.length >= this.total }

  private path(offset: number) {
    const params = [`limit=${PAGE}`, `offset=${offset}`]
    if (this.filter !== 'all') params.push(`phase=${this.filter}`)
    if (this.search.trim()) params.push(`search=${encodeURIComponent(this.search.trim().slice(0, 200))}`)
    return `api/v1/academies/${this.context.academyId}/exams?${params.join('&')}`
  }

  async load(change: { filter?: PhaseFilter; search?: string } = {}): Promise<void> {
    if (change.filter !== undefined) this.filter = change.filter
    if (change.search !== undefined) this.search = change.search
    const generation = ++this.generation
    this.state = { kind: 'loading' }
    this.more = { kind: 'idle' }
    this.changed()
    const result = await this.deps.api.get<ExamPage>(this.path(0))
    if (generation !== this.generation || !this.deps.isCurrent(this.context)) return
    if (!result.ok) {
      const message = await failure(this.deps.owner, result.error)
      if (generation !== this.generation || !this.deps.isCurrent(this.context)) return
      this.state = message === null ? { kind: 'idle' } : { kind: 'failed', message }
      return this.changed()
    }
    this.exams = result.value.exams
    this.total = result.value.total
    this.state = { kind: 'loaded' }
    this.changed()
  }

  async loadMore(): Promise<void> {
    if (this.state.kind !== 'loaded' || this.more.kind === 'loading' || this.done) return
    const generation = this.generation
    this.more = { kind: 'loading' }
    this.changed()
    const result = await this.deps.api.get<ExamPage>(this.path(this.exams.length))
    if (generation !== this.generation || !this.deps.isCurrent(this.context)) return
    if (!result.ok) {
      const message = await failure(this.deps.owner, result.error)
      if (generation !== this.generation || !this.deps.isCurrent(this.context)) return
      this.more = message === null ? { kind: 'idle' } : { kind: 'failed', message }
      return this.changed()
    }
    const seen = new Set(this.exams.map((e) => e.id))
    const fresh = result.value.exams.filter((e) => !seen.has(e.id))
    this.exams = [...this.exams, ...fresh]
    this.total = fresh.length ? result.value.total : this.exams.length
    this.more = { kind: 'idle' }
    this.changed()
  }
}

/**
 * One exam's workspace: the staff document (parts, questions, key, scoring revision) and its students with work
 * and result state, plus announcement of selected results.
 */
export class ExamWorkspace extends Model {
  state: LoadState = { kind: 'idle' }
  exam: Exam | null = null
  students: ExamStudent[] = []
  announcing = false
  /** Managers' key corrections and exclusions; present once the server offers them for this exam. */
  corrections: CorrectionModel | null = null
  private generation = 0
  private disposed = false
  private readonly keys = new PendingKeys()
  readonly context: AcademyContext
  readonly examId: string
  private readonly deps: TeachingDeps

  constructor(context: AcademyContext, examId: string, deps: TeachingDeps) {
    super()
    this.context = context
    this.examId = examId
    this.deps = deps
  }

  private live(generation = this.generation) {
    return !this.disposed && generation === this.generation && this.deps.isCurrent(this.context)
  }

  /** Reads the exam, then its students; true when both committed. */
  async load(): Promise<boolean> {
    const generation = ++this.generation
    if (!this.exam) this.state = { kind: 'loading' }
    this.changed()
    // The detail read settles due work first, so the student list after it is current.
    const exam = await this.deps.api.get<Exam>(`api/v1/exams/${this.examId}`)
    const students = exam.ok ? await this.deps.api.get<{ total: number; students: ExamStudent[] }>(`api/v1/exams/${this.examId}/students`) : null
    if (!this.live(generation)) return false
    const failed = !exam.ok ? exam : students && !students.ok ? students : null
    if (failed && !failed.ok) {
      const message = await failure(this.deps.owner, failed.error)
      if (!this.live(generation)) return false
      this.state = message === null ? { kind: this.exam ? 'loaded' : 'idle' } : { kind: 'failed', message }
      this.changed()
      return false
    }
    if (exam.ok) this.adopt(exam.value)
    if (students?.ok) this.students = students.value.students
    this.state = { kind: 'loaded' }
    this.changed()
    return true
  }

  /** Takes the latest exam document and keeps the corrections basis in step with it. */
  private adopt(exam: Exam) {
    this.exam = exam
    if (!exam.actions?.correct) {
      // No longer offered (role, archive, closed year): an unconfirmed command stays reachable until it settles.
      if (!this.corrections?.locked) this.corrections = null
      else this.corrections.update(examBasis(exam))
      return
    }
    if (this.corrections) this.corrections.update(examBasis(exam))
    else this.corrections = new CorrectionModel(examBasis(exam), {
      send: (body, key) => this.sendCorrection(body, key),
      // The exam and students together, so totals and announcement state follow the latest scoring.
      reload: async () => ((await this.load()) && this.exam ? examBasis(this.exam) : null),
      newKey,
      onCorrected: () => {
        void this.load()
        examEvents.emit()
      },
      // The change may have applied: exam lists refresh like after a correction (the basis reread follows).
      onAbandoned: () => examEvents.emit(),
    })
  }

  private async sendCorrection(body: CorrectionBody, key: string): Promise<CorrectionAnswer | null> {
    const generation = this.generation
    const result = await this.deps.api.post<Exam>(`api/v1/exams/${this.examId}/corrections`, body, { idempotencyKey: key, structuredErrors: true })
    if (this.disposed || !this.deps.isCurrent(this.context)) return null
    if (result.ok) {
      // A command answer carries no `actions`; the permission read stays until the reload below.
      const exam = { ...result.value, actions: this.exam?.actions }
      if (generation === this.generation) this.exam = exam
      return { ok: true, basis: examBasis(exam) }
    }
    const error = result.error
    if (isUncertain(error)) return { ok: false, kind: 'uncertain', message: UNCERTAIN }
    if (error.kind === 'rejected') {
      return { ok: false, kind: error.failure.code === 'EXAM_CONFLICT' ? 'stale' : 'refused', message: error.failure.message }
    }
    if (error.kind === 'forbidden') return { ok: false, kind: 'refused', message: "You can't correct this exam's scoring." }
    if (error.kind === 'unauthenticated') {
      // Definitive and not applied; the sign-out ends this account scope, so no command stays owed (as for assignments).
      await this.deps.owner.onUnauthenticated()
      return { ok: false, kind: 'refused', message: SIGNED_OUT_MESSAGE }
    }
    return { ok: false, kind: 'refused', message: (await failure(this.deps.owner, error)) ?? "Couldn't correct this exam." }
  }

  /** A command answered a newer row for one student: show it without a full reload. */
  replaceStudent(student: ExamStudent) {
    this.students = this.students.map((s) => (s.annual_student_record_id === student.annual_student_record_id ? student : s))
    this.changed()
  }

  /**
   * Announces the chosen students' complete results against the scoring revision and versions shown, all or nothing.
   * An unanswered attempt keeps its key; a refusal or conflict reloads for review.
   */
  async announce(recordIds: readonly string[]): Promise<ExamOutcome | null> {
    const exam = this.exam
    if (!exam || this.announcing || !recordIds.length) return null
    const items = recordIds.flatMap((id) => {
      const s = this.students.find((x) => x.annual_student_record_id === id)
      return s ? [{ annual_student_record_id: id, expected_version: s.version }] : []
    })
    if (items.length !== recordIds.length) return { ok: false, message: 'Refresh the list and select the students again.', uncertain: false, conflict: true }
    const body = { expected_scoring_revision: exam.scoring_revision, items }
    const signature = `announce:${JSON.stringify(body)}`
    const generation = this.generation
    this.announcing = true
    this.changed()
    const result: Result<AnnounceAnswer> = await this.deps.api.post<AnnounceAnswer>(`api/v1/exams/${this.examId}/results/publications`, body,
      { idempotencyKey: this.keys.key(signature), structuredErrors: true })
    this.announcing = false
    if (!this.live(generation)) return null
    if (result.ok) {
      this.keys.settle(signature)
      this.changed()
      void this.load()
      examEvents.emit()
      return { ok: true }
    }
    const outcome = await commandFailure(this.deps, result.error)
    if (!outcome.uncertain) {
      this.keys.settle(signature)
      void this.load()
    }
    this.changed()
    return outcome
  }

  dispose() {
    this.disposed = true
  }
}

/**
 * One student's marking sheet: physical answers (Question Sheet, until work is accepted), confirmation of received
 * physical work, Written Work marks and feedback on accepted work, and a single-student announcement. Edits stay
 * local until saved; saves send the version read and keep their key until answered.
 */
export class ExamSheetModel extends Model {
  state: LoadState = { kind: 'idle' }
  student: ExamStudent | null = null
  detail: StudentDetail['detail'] | null = null
  physical = new Map<string, string | null>()
  marks = new Map<string, string>()
  feedback = ''
  busy: 'physical' | 'confirm' | 'marks' | 'announce' | null = null
  private savedPhysical = new Map<string, string | null>()
  private savedMarks = new Map<string, string>()
  private savedFeedback = ''
  private generation = 0
  private disposed = false
  private readonly keys = new PendingKeys()
  readonly workspace: ExamWorkspace
  readonly recordId: string
  private readonly deps: TeachingDeps

  constructor(workspace: ExamWorkspace, recordId: string, deps: TeachingDeps) {
    super()
    this.workspace = workspace
    this.recordId = recordId
    this.deps = deps
  }

  private live(generation = this.generation) {
    return !this.disposed && generation === this.generation && this.deps.isCurrent(this.workspace.context)
  }

  private get path() {
    return `api/v1/exams/${this.workspace.examId}/students/${this.recordId}`
  }

  get physicalDirty() {
    return this.physical.size !== this.savedPhysical.size || [...this.physical].some(([k, v]) => !this.savedPhysical.has(k) || this.savedPhysical.get(k) !== v)
  }
  get marksDirty() {
    return this.feedback !== this.savedFeedback || [...this.marks].some(([k, v]) => (this.savedMarks.get(k) ?? '') !== v)
  }
  get dirty() { return this.physicalDirty || this.marksDirty }

  /** Reads the student's row and detail; true only when this read committed. */
  async load(): Promise<boolean> {
    const generation = ++this.generation
    if (!this.student) this.state = { kind: 'loading' }
    this.changed()
    const result = await this.deps.api.get<StudentDetail>(this.path)
    if (!this.live(generation)) return false
    if (!result.ok) {
      const message = await failure(this.deps.owner, result.error)
      if (!this.live(generation)) return false
      this.state = message === null ? { kind: this.student ? 'loaded' : 'idle' } : { kind: 'failed', message }
      this.changed()
      return false
    }
    this.apply(result.value)
    this.state = { kind: 'loaded' }
    this.changed()
    return true
  }

  private apply(value: StudentDetail) {
    this.student = value.student
    this.detail = value.detail
    this.physical = physicalFrom(value.detail.questions)
    this.savedPhysical = new Map(this.physical)
    this.marks = marksFrom(value.detail.questions)
    this.savedMarks = new Map(this.marks)
    this.feedback = value.student.feedback
    this.savedFeedback = this.feedback
    this.workspace.replaceStudent(value.student)
  }

  /** Chooses a choice, an explicit blank (null), or clears entry (undefined) for one Question Sheet question. */
  setChoice(questionId: string, choice: string | null | undefined) {
    if (choice === undefined) this.physical.delete(questionId)
    else this.physical.set(questionId, choice)
    this.physical = new Map(this.physical)
    this.changed()
  }

  setMark(questionId: string, value: string) {
    this.marks = new Map(this.marks).set(questionId, value)
    this.changed()
  }

  setFeedback(value: string) {
    this.feedback = value
    this.changed()
  }

  private async command<T extends { student?: ExamStudent }>(busy: NonNullable<ExamSheetModel['busy']>, signature: string,
    run: (key: string) => Promise<Result<T>>, after?: (value: T) => void): Promise<ExamOutcome | null> {
    if (this.busy) return null
    const generation = this.generation
    this.busy = busy
    this.changed()
    const result = await run(this.keys.key(signature))
    this.busy = null
    if (!this.live(generation)) return null
    if (result.ok) {
      this.keys.settle(signature)
      // The answered row (with the new draft or work version) applies at once; the reread below refreshes the rest.
      if (result.value.student) {
        this.student = result.value.student
        this.workspace.replaceStudent(result.value.student)
      }
      after?.(result.value)
      // Reread the detail so marks, scores and history reflect the server (also refreshes the workspace row).
      void this.load()
      return { ok: true }
    }
    const outcome = await commandFailure(this.deps, result.error)
    if (!outcome.uncertain) this.keys.settle(signature)
    if (outcome.conflict) {
      const current = result.error.kind === 'rejected' ? (result.error.failure.details as { current?: ExamStudent } | undefined)?.current : undefined
      if (current) this.workspace.replaceStudent(current)
    }
    this.changed()
    return outcome
  }

  /** Saves the whole physical draft (entered questions) against the draft version read. */
  savePhysical(): Promise<ExamOutcome | null> {
    const exam = this.workspace.exam
    const student = this.student
    if (!exam || !student) return Promise.resolve(null)
    const body = { expected_version: student.physical_draft?.version ?? 0, answers: physicalBody(exam, this.physical) }
    return this.command('physical', `physical:${JSON.stringify(body)}`,
      (key) => this.deps.api.patch<StudentCommandAnswer>(`${this.path}/physical-answers`, body, { idempotencyKey: key, structuredErrors: true }))
  }

  /**
   * Records the received physical work as final (it never announces). Unsaved answers are saved first; the draft
   * version is then read fresh, and nothing is confirmed if that read fails.
   */
  async confirm(): Promise<ExamOutcome | null> {
    if (this.busy) return null
    if (this.physicalDirty) {
      const saved = await this.savePhysical()
      if (!saved || !saved.ok) return saved
    }
    if (!(await this.load())) return { ok: false, message: "Couldn't refresh this student's work. Nothing was confirmed; try again.", uncertain: false, conflict: false }
    const student = this.student
    if (!student) return null
    const body = { expected_version: student.physical_draft?.version ?? 0 }
    return this.command('confirm', `confirm:${JSON.stringify(body)}`,
      (key) => this.deps.api.post<StudentCommandAnswer>(`${this.path}/confirmation`, body, { idempotencyKey: key, structuredErrors: true }))
  }

  /** Saves changed Written Work marks and feedback against the work version read. */
  saveMarks(): Promise<ExamOutcome | null> {
    const exam = this.workspace.exam
    const student = this.student
    if (!exam || !student || !this.marksDirty) return Promise.resolve(null)
    const marks = marksBody(exam, this.marks, this.savedMarks)
    const body = { expected_version: student.version, ...(marks.length ? { marks } : {}), ...(this.feedback !== this.savedFeedback ? { feedback: this.feedback } : {}) }
    return this.command('marks', `marks:${JSON.stringify(body)}`,
      (key) => this.deps.api.patch<StudentCommandAnswer>(`${this.path}/marks`, body, { idempotencyKey: key, structuredErrors: true }))
  }

  /** Announces this student's complete saved result (after the screen's explicit review). */
  async announce(): Promise<ExamOutcome | null> {
    if (this.busy) return null
    this.busy = 'announce'
    this.changed()
    const outcome = await this.workspace.announce([this.recordId])
    this.busy = null
    if (outcome?.ok) void this.load()
    this.changed()
    return outcome
  }

  dispose() {
    this.disposed = true
  }
}

/**
 * Exam workspaces shared by an exam's routes. A workspace no route uses is disposed on the next tick (so a route
 * replaced in the same render keeps it), and all of them when the Learning tab's selection ends.
 */
export class ExamModels {
  private readonly entries = new Map<string, { model: ExamWorkspace; users: number; timer: ReturnType<typeof setTimeout> | null }>()
  private readonly make: (examId: string) => ExamWorkspace

  constructor(make: (examId: string) => ExamWorkspace) {
    this.make = make
  }

  /** The workspace for a route; call the returned release when the route goes away. */
  acquire(examId: string): { model: ExamWorkspace; release: () => void } {
    let entry = this.entries.get(examId)
    if (!entry) this.entries.set(examId, (entry = { model: this.make(examId), users: 0, timer: null }))
    if (entry.timer) clearTimeout(entry.timer)
    entry.timer = null
    entry.users++
    const held = entry
    let released = false
    return {
      model: held.model,
      release: () => {
        if (released) return
        released = true
        if (--held.users > 0 || this.entries.get(examId) !== held) return
        held.timer = setTimeout(() => {
          if (held.users > 0 || this.entries.get(examId) !== held) return
          held.model.dispose()
          this.entries.delete(examId)
        }, 0)
      },
    }
  }

  peek(examId: string) { return this.entries.get(examId)?.model ?? null }

  dispose() {
    for (const entry of this.entries.values()) {
      if (entry.timer) clearTimeout(entry.timer)
      entry.model.dispose()
    }
    this.entries.clear()
  }
}

/**
 * One student's exam marking read ahead of navigation (from the profile's Needs action list), so the pushed sheet
 * opens on data. An entry not taken within a minute is dropped with its workspace hold; a route takes it once.
 */
export class ExamSheetPrefetch {
  static readonly TTL = 60_000
  /** Older than this when taken, the sheet shows what it has and reads again. */
  static readonly FRESH = 10_000
  private readonly entries = new Map<string, { sheet: ExamSheetModel; release: () => void; timer: ReturnType<typeof setTimeout>; at: number }>()
  private readonly exams: ExamModels
  private readonly deps: TeachingDeps

  constructor(exams: ExamModels, deps: TeachingDeps) {
    this.exams = exams
    this.deps = deps
  }

  /** Starts (or keeps fresh) reads for these exams' sheets of one record. */
  warm(examIds: readonly string[], recordId: string) {
    for (const examId of examIds) {
      const key = `${examId}:${recordId}`
      if (this.entries.has(key)) continue
      const handle = this.exams.acquire(examId)
      const sheet = new ExamSheetModel(handle.model, recordId, this.deps)
      if (!handle.model.exam && handle.model.state.kind !== 'loading') void handle.model.load()
      void sheet.load()
      const timer = setTimeout(() => this.drop(key), ExamSheetPrefetch.TTL)
      this.entries.set(key, { sheet, release: handle.release, timer, at: Date.now() })
    }
  }

  /** The prefetched sheet with its workspace hold, now owned by the caller; null when none is waiting. */
  take(examId: string, recordId: string): { sheet: ExamSheetModel; release: () => void } | null {
    const key = `${examId}:${recordId}`
    const entry = this.entries.get(key)
    if (!entry) return null
    clearTimeout(entry.timer)
    this.entries.delete(key)
    // A read that failed is retried by a fresh sheet.
    if (entry.sheet.state.kind === 'failed') {
      entry.sheet.dispose()
      entry.release()
      return null
    }
    if (Date.now() - entry.at > ExamSheetPrefetch.FRESH && entry.sheet.state.kind !== 'loading') void entry.sheet.load()
    return { sheet: entry.sheet, release: entry.release }
  }

  private drop(key: string) {
    const entry = this.entries.get(key)
    if (!entry) return
    clearTimeout(entry.timer)
    this.entries.delete(key)
    entry.sheet.dispose()
    entry.release()
  }

  dispose() {
    for (const key of [...this.entries.keys()]) this.drop(key)
  }
}
