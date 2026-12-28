// Exams on the shared assessment structure: the exam API mapped onto the workspace and marking surfaces the
// assignment screens render, so both assessments look and work the same. The exam models keep their rules
// (physical answers until work is accepted, Written Work marks after, all-or-nothing announcement); this file
// only maps their data and commands.
import type { AssignmentDetail, Part, Question, StudentWork } from '../../assignments/api.ts'
import { Observable, type Feedback } from '../../assignments/environment.ts'
import { EMPTY_TOTAL, NOT_ENTERED, type Entry, type Mode, type Quick, type SaveState, type Total, type WorkState } from '../../assignments/marking.ts'
import { ScanFilter } from '../../assignments/scan.ts'
import { displayScore, formatScore, hundredths } from '../../assignments/score.ts'
import type { AnnouncementView, DetailTone, MarkingSurface, WorkChoice, WorkspaceDetails, WorkspaceProgress, WorkspaceStat, WorkspaceSurface } from '../../assignments/surface.ts'
import { shortAssessmentDay } from '../../assignments/views.ts'
import { byGroup, lookupMessage, type AnnounceState, type Filter, type ListState, type Origin, type Sort } from '../../assignments/workspace.ts'
import { seedRecord } from '../../notes/present.ts'
import type { NoteRecord } from '../../records/contract.ts'
import type { TeachingDeps } from '../../teaching/models.ts'
import { failure } from '../../teaching/models.ts'
import type { CorrectionModel } from '../corrections.ts'
import type { Exam, ExamPart, ExamPhase, ExamStudent, StudentDetail } from './contract.ts'
import { ExamSheetModel, type ExamOutcome, type ExamWorkspace } from './models.ts'
import { announceable, decimal, filterStudents, markProblem, PHASE_LABEL, scoreLine, workState, type WorkFilter } from './present.ts'

const PAGE_SIZE = 5

// MARK: - Mapping

export const partTitle = (part: ExamPart) => part.title || (part.kind === 'question_sheet' ? 'Question Sheet' : 'Written Work')

function sum(values: readonly string[]): string {
  let total = 0
  for (const v of values) total += hundredths(v) ?? 0
  return formatScore(total)
}

/** The exam's parts as assessment parts: Question Sheet takes choices, Written Work takes marks. */
export function examParts(exam: Exam): Part[] {
  return exam.parts.map((part, index) => ({
    id: part.id,
    position: index + 1,
    title: partTitle(part),
    maxScore: sum(part.questions.filter((q) => !q.excluded).map((q) => q.max_score)),
    kind: part.kind === 'question_sheet' ? 'answer_sheet' : 'file_upload',
    questions: part.questions.map((q): Question => ({
      id: q.id,
      position: q.number,
      maxScore: q.max_score,
      excluded: q.excluded,
      choices: q.choices.map((c, i) => ({ id: c.id, position: i + 1, label: c.label, isCorrect: c.is_correct })),
    })),
  }))
}

/** One exam student as an assessment row. Marks and answers stay with the exam sheet. */
export function examRow(s: ExamStudent): StudentWork {
  return {
    id: s.annual_student_record_id,
    fullName: s.full_name,
    groupName: s.group_name,
    studentCode: s.student_code,
    workStatus: s.submission ? 'submitted' : 'expected',
    feedback: s.feedback,
    version: s.version,
    marks: [],
    answers: [],
    total: s.result?.total ?? null,
    marking: !s.result ? 'unmarked' : s.result.complete ? 'complete' : s.result.marked > 0 ? 'partial' : 'unmarked',
    publication: s.publication ? { revision: s.publication.revision, total: s.publication.total } : null,
    publicationState: s.publication_state,
  }
}

/** The row status, in the same words as assignments. */
export function examStatus(s: ExamStudent): string {
  switch (workState(s)) {
    case 'announced': return 'Announced'
    case 'correction': return 'Correction pending'
    case 'ready': return 'Marked'
    case 'needs_marking': return s.result && s.result.marked > 0 ? 'Partial' : 'Needs marking'
    case 'in_progress': return 'In progress'
    case 'physical_draft': return 'Physical draft'
    case 'not_received': return 'Not received'
  }
}

export function examWorkTitle(s: ExamStudent): string {
  if (s.submission) return s.submission.source === 'physical' ? 'Received · Paper' : 'Received · Online'
  if (s.attempt && !s.attempt.finalized_at && !s.attempt.superseded) return 'In progress'
  return s.physical_draft ? 'Physical draft' : 'Not received'
}

const WORK_FILTER: Record<Filter, WorkFilter> = {
  all: 'all', not_received: 'not_received', needs_marking: 'needs_marking', marked: 'marked', unpublished: 'unannounced',
}

const REJECTION_REASONS: Readonly<Record<string, string>> = {
  stale: 'Changed since you reviewed it',
  incomplete: 'Not fully marked',
  not_eligible: 'No longer in this exam',
  not_submitted: 'Not received',
}

function phaseTone(phase: ExamPhase): DetailTone {
  if (phase === 'open' || phase === 'headroom') return 'good'
  if (phase === 'scheduled' || phase === 'ready') return 'info'
  if (phase === 'preparing') return 'warn'
  return 'neutral'
}

/** Small scannable details about an exam for the top of its marking workspace. */
export function examDetails(exam: Exam, students: readonly ExamStudent[], _now = Date.now()): WorkspaceDetails {
  const status = { label: PHASE_LABEL[exam.phase] ?? exam.phase, tone: phaseTone(exam.phase) }
  const meta: Array<{ text: string; tone?: DetailTone }> = []
  if ((exam.phase === 'open' || exam.phase === 'headroom') && exam.closes_at) {
    meta.push({ text: `Closes ${shortAssessmentDay(exam.closes_at)}`, tone: 'good' })
  } else if (exam.phase === 'scheduled' && exam.opens_at) {
    meta.push({ text: `Opens ${shortAssessmentDay(exam.opens_at)}`, tone: 'info' })
  } else if (exam.phase === 'closed' && (exam.actual_closes_at ?? exam.closes_at)) {
    meta.push({ text: `Closed ${shortAssessmentDay((exam.actual_closes_at ?? exam.closes_at)!)}`, tone: 'neutral' })
  }
  if (exam.time_limit_minutes !== null) meta.push({ text: `${exam.time_limit_minutes} min`, tone: 'neutral' })

  const eligible = exam.counts.eligible
  const submitted = exam.counts.submitted
  const announced = exam.counts.announced
  const marked = students.length > 0
    ? students.filter((s) => s.submission !== null && s.result?.complete === true).length
    : announced

  const stats: WorkspaceStat[] = [
    { label: 'Submitted', value: String(submitted) },
    { label: 'Announced', value: String(announced) },
    { label: 'Marks', value: displayScore(exam.effective_max_score) },
  ]

  let progress: WorkspaceProgress | null = null
  if (eligible > 0) {
    const ann = Math.min(eligible, announced)
    const mk = Math.min(eligible, Math.max(ann, marked))
    const sub = Math.min(eligible, Math.max(mk, submitted))
    const segments: Array<{ key: string; share: number; tone: DetailTone }> = []
    if (ann > 0) segments.push({ key: 'announced', share: ann / eligible, tone: 'good' })
    if (mk > ann) segments.push({ key: 'marked', share: (mk - ann) / eligible, tone: 'warn' })
    if (sub > mk) segments.push({ key: 'submitted', share: (sub - mk) / eligible, tone: 'info' })
    progress = {
      label: mk > 0 || sub === 0 ? `${mk} of ${eligible} marked` : `${sub} of ${eligible} submitted`,
      segments,
    }
  }

  return { kind: 'exam', status, meta, stats, progress }
}

/** What the caller may do on this exam. A server that doesn't say leaves marking and announcing to its own checks. */
export function examAbilities(exam: Exam | null) {
  const readOnly = !exam || !exam.year_open || !!exam.archived_at
  const actions = exam?.actions
  const mark = !readOnly && (actions?.mark ?? true)
  return {
    readOnly,
    mark,
    recordWork: mark && (actions?.record_work ?? true),
    announce: !readOnly && (actions?.announce ?? actions?.mark ?? true),
    codes: mark && exam?.student_codes_enabled === true,
  }
}

// MARK: - Workspace

/**
 * One exam on the shared workspace. The exam workspace reads the whole roster, so filters, order and search apply
 * here; Scan resolves codes on the server (`student-resolution`).
 */
export class ExamWorkspaceSurface extends Observable implements WorkspaceSurface {
  readonly scan = new ScanFilter()
  private _filter: Filter = 'all'
  private _sort: Sort = 'name'
  private _search = ''
  private _isSelecting = false
  private _selection: ReadonlySet<string> = new Set()
  private _announcement: AnnouncementView | null = null
  private _marking: ExamMarking | null = null
  private _isLookingUp = false
  private _lookupError: string | null = null
  private _notice: string | null = null
  private lookupGeneration = 0
  /** A student to open once the roster arrives (from a profile, a record or a notification). */
  private focus: { recordId: string; sheet: ExamSheetModel | null; release?: () => void } | null
  private readonly unsubscribe: () => void
  readonly workspace: ExamWorkspace
  private readonly deps: TeachingDeps
  private readonly fallbackTitle: string
  private readonly feedback?: (kind: Feedback) => void

  constructor(workspace: ExamWorkspace, deps: TeachingDeps, options: {
    title: string
    feedback?: (kind: Feedback) => void
    focus?: { recordId: string; sheet: ExamSheetModel | null; release?: () => void } | null
  }) {
    super()
    this.workspace = workspace
    this.deps = deps
    this.fallbackTitle = options.title
    this.feedback = options.feedback
    this.focus = options.focus ?? null
    this.unsubscribe = workspace.subscribe(() => {
      this.openFocus()
      this.changed()
    })
    this.openFocus()
  }

  private get exam(): Exam | null { return this.workspace.exam }
  private get abilities() { return examAbilities(this.exam) }
  private raw(id: string): ExamStudent | undefined { return this.workspace.students.find((s) => s.annual_student_record_id === id) }

  get title(): string { return this.exam?.title ?? this.fallbackTitle }
  get maxScore(): string | null { return this.exam?.effective_max_score ?? null }
  get details(): WorkspaceDetails | null { return this.exam ? examDetails(this.exam, this.workspace.students) : null }
  get accessStatus(): string | null {
    const exam = this.exam
    if (!exam) return null
    if (exam.archived_at) return 'Archived · read-only'
    if (!exam.year_open) return 'Year closed · read-only'
    if (!this.abilities.mark) return 'Read-only'
    return exam.phase === 'closed' ? 'Closed · received work only' : null
  }
  get noteRecord(): NoteRecord { return seedRecord('exam', this.workspace.examId, this.title) }

  get state(): ListState {
    const s = this.workspace.state
    if (this.exam) return { status: 'loaded' }
    return s.kind === 'failed' ? { status: 'failed', message: s.message } : { status: 'loading' }
  }
  get listState(): ListState {
    const s = this.workspace.state
    if (s.kind === 'failed' && !this.workspace.students.length) return { status: 'failed', message: s.message }
    return s.kind === 'loading' && !this.workspace.students.length ? { status: 'loading' } : { status: 'loaded' }
  }
  get students(): readonly StudentWork[] {
    const rows = filterStudents(this.workspace.students, WORK_FILTER[this._filter], this._search).map(examRow)
    return this._sort === 'group' ? byGroup(rows) : rows
  }
  get total(): number { return this.students.length }
  readonly hasMore = false
  readonly isLoadingMore = false
  readonly loadMoreError = null
  readonly canSortFully = true
  get filter(): Filter { return this._filter }
  get sort(): Sort { return this._sort }
  get search(): string { return this._search }
  get canAnnounce(): boolean { return this.abilities.announce }
  get isSelecting(): boolean { return this._isSelecting }
  get selection(): ReadonlySet<string> { return this._selection }
  get announcement(): AnnouncementView | null { return this._announcement }
  get marking(): ExamMarking | null { return this._marking }
  get scanAvailable(): boolean { return this.abilities.codes }
  get isLookingUp(): boolean { return this._isLookingUp }
  get lookupError(): string | null { return this._lookupError }
  get notice(): string | null { return this._notice }
  get corrections(): CorrectionModel | null { return this.workspace.corrections }
  private get scanPaused(): boolean { return this._marking !== null || this._isLookingUp }

  status(student: StudentWork): string {
    const raw = this.raw(student.id)
    return raw ? examStatus(raw) : 'Not received'
  }

  load(): Promise<boolean> { return this.workspace.load() }
  /** Closing the screen: lookups in flight no longer open a sheet. The shared exam workspace stays with its route. */
  cancel(): void { this.lookupGeneration += 1 }
  async reloadStudents(): Promise<void> { await this.workspace.load() }
  async loadMore(): Promise<void> {}
  async resumed(): Promise<void> { if (this._marking === null) await this.workspace.load() }

  private set(mutate: () => void) {
    mutate()
    this.changed()
  }

  async setFilter(filter: Filter): Promise<void> { this.set(() => { this._filter = filter; this._selection = new Set() }) }
  async setSort(sort: Sort): Promise<void> { this.set(() => (this._sort = sort)) }
  async setSearch(text: string): Promise<void> {
    const trimmed = text.trim()
    if (trimmed !== this._search) this.set(() => { this._search = trimmed; this._selection = new Set() })
  }

  // MARK: Selection and announcement

  setSelecting(on: boolean): void {
    if (this.workspace.announcing) return
    this.set(() => {
      this._isSelecting = on
      if (!on) this._selection = new Set()
    })
  }
  startSelecting(student: StudentWork): void {
    this.set(() => {
      this._isSelecting = true
      if (this.announceBlocker(student) === null) this._selection = new Set([...this._selection, student.id])
    })
  }
  toggleSelected(student: StudentWork): void {
    if (this.workspace.announcing) return
    const next = new Set(this._selection)
    if (next.has(student.id)) next.delete(student.id)
    else if (this.announceBlocker(student) === null) next.add(student.id)
    else return
    this.set(() => (this._selection = next))
  }

  announceBlocker(student: StudentWork): string | null {
    if (!this.canAnnounce) return "Announcing isn't available for this exam."
    const raw = this.raw(student.id)
    if (!raw) return 'No longer in this exam'
    if (!raw.submission) return 'Not received'
    if (!raw.result?.complete) return 'Not fully marked'
    if (!announceable(raw)) return 'Already announced'
    if (this._marking?.student.id === student.id && this._marking.hasChanges) return 'Has unsaved changes'
    return null
  }

  async reviewSelection(): Promise<void> {
    if (this._announcement !== null) return
    const students = this.students.filter((s) => this._selection.has(s.id))
    if (!students.length) return
    this.set(() => (this._announcement = { id: String(Date.now()), students, state: { status: 'reviewing' } }))
  }

  closeAnnouncement(): void { this.set(() => (this._announcement = null)) }

  /** All or nothing, against the versions and scoring revision shown. An unanswered attempt keeps its key. */
  async announce(): Promise<void> {
    const current = this._announcement
    if (!current || current.state.status === 'sending' || current.students.some((s) => this.announceBlocker(s) !== null)) return
    const update = (state: AnnounceState) => {
      if (this._announcement?.id !== current.id) return
      this._announcement = { ...this._announcement, state }
      this.changed()
    }
    update({ status: 'sending' })
    const outcome = await this.workspace.announce(current.students.map((s) => s.id))
    if (!outcome) return update({ status: 'reviewing' })
    if (!outcome.ok) {
      if (outcome.uncertain) {
        this.feedback?.('warning')
        return update({ status: 'uncertain', message: "Couldn't confirm the announcement. Retry: it won't announce twice." })
      }
      this.feedback?.('failure')
      if (outcome.failures) {
        const reasons = Object.fromEntries(outcome.failures.map((f) => [f.annual_student_record_id, REJECTION_REASONS[f.reason] ?? "Can't be announced"]))
        return update({ status: 'rejected', message: 'Nothing was announced. Review the refreshed list and try again.', reasons })
      }
      return update({ status: 'failed', message: outcome.message })
    }
    if (this._announcement?.id !== current.id) return
    const count = current.students.length
    this.feedback?.('success')
    this.set(() => {
      this._announcement = null
      this._isSelecting = false
      this._selection = new Set()
      this._notice = count === 1 ? 'Result announced.' : `${count} results announced.`
    })
  }

  // MARK: Marking

  open(student: StudentWork, _origin: Origin, sheet: ExamSheetModel | null = null, release?: () => void): void {
    if (this._marking !== null || !this.exam) return
    const model = sheet ?? new ExamSheetModel(this.workspace, student.id, this.deps)
    if (model.state.kind === 'idle') void model.load()
    this._marking = new ExamMarking(model, this.workspace, this.feedback, release)
    this.changed()
  }

  closeMarking(): void {
    this._marking?.dispose()
    this.set(() => (this._marking = null))
  }

  private openFocus() {
    const focus = this.focus
    if (!focus || !this.exam) return
    const raw = this.raw(focus.recordId)
    if (!raw && this.workspace.state.kind !== 'loaded') return
    this.focus = null
    if (raw) this.open(examRow(raw), 'row', focus.sheet, focus.release)
    else {
      focus.sheet?.dispose()
      focus.release?.()
    }
  }

  /** Typed or scanned code, resolved on the server among this exam's students. Writes nothing. */
  async lookUp(raw: string, origin: Origin): Promise<boolean> {
    const code = raw.trim()
    if (code === '' || !this.scanAvailable || this._marking !== null || this._isLookingUp) return false
    const generation = ++this.lookupGeneration
    const context = this.workspace.context
    this.set(() => {
      this._isLookingUp = true
      this._lookupError = null
    })
    const result = await this.deps.api.post<StudentDetail>(`api/v1/exams/${encodeURIComponent(this.workspace.examId)}/student-resolution`,
      { student_id: Array.from(code).slice(0, 40).join('') }, { structuredErrors: true })
    if (generation !== this.lookupGeneration || !this.deps.isCurrent(context)) return false
    this._isLookingUp = false
    if (result.ok) {
      this.workspace.replaceStudent(result.value.student)
      this.open(examRow(result.value.student), origin)
      this.changed()
      return true
    }
    const error = result.error
    if (error.kind === 'network') this._lookupError = "Can't reach the server. Try the code again."
    else if (error.kind === 'rejected') {
      this._lookupError = error.failure.status === 404 && error.failure.code === 'UNCODED_ERROR'
        ? 'Scanning exams needs a newer server.'
        : lookupMessage(error.failure.code, code, error.failure.message, 'exam')
    } else if (error.kind !== 'cancelled') this._lookupError = await failure(this.deps.owner, error)
    this.changed()
    return false
  }

  scanned(codes: readonly string[]): Promise<boolean> | null {
    const code = this.scan.recognized(codes, this.scanPaused)
    if (code === null) return null
    this.feedback?.('recognized')
    return this.lookUp(code, 'camera').then((opened) => {
      if (!opened && this._lookupError !== null) this.feedback?.('failure')
      return opened
    })
  }

  dismissLookupError(): void { this.set(() => (this._lookupError = null)) }
  dismissNotice(): void { this.set(() => (this._notice = null)) }

  dispose(): void {
    this.cancel()
    this.unsubscribe()
    this._marking?.dispose()
    this._marking = null
    if (this.focus) {
      this.focus.sheet?.dispose()
      this.focus.release?.()
      this.focus = null
    }
  }
}

// MARK: - Marking

/**
 * One exam student on the shared marking sheet. Question Sheet answers are entered from paper until work is
 * accepted (then Work › Confirm received work); Written Work marks and feedback are entered on accepted work.
 */
export class ExamMarking extends Observable implements MarkingSurface {
  private _partId: string
  private _questionIndex = 0
  private _saveState: SaveState = { status: 'idle' }
  private _workState: WorkState = { status: 'idle' }
  private readonly unsubscribe: () => void
  private partsCache: { exam: Exam; parts: Part[] } | null = null
  readonly sheet: ExamSheetModel
  private readonly workspace: ExamWorkspace
  private readonly feedbackHaptic?: (kind: Feedback) => void
  private readonly release?: () => void

  constructor(sheet: ExamSheetModel, workspace: ExamWorkspace, feedback?: (kind: Feedback) => void, release?: () => void) {
    super()
    this.sheet = sheet
    this.workspace = workspace
    this.feedbackHaptic = feedback
    this.release = release
    this._partId = workspace.exam?.parts[0]?.id ?? ''
    this.unsubscribe = sheet.subscribe(() => this.changed())
  }

  private get exam(): Exam | null { return this.workspace.exam }
  private get abilities() { return examAbilities(this.exam) }
  private get raw(): ExamStudent | null {
    return this.sheet.student ?? this.workspace.students.find((s) => s.annual_student_record_id === this.sheet.recordId) ?? null
  }
  private get loaded(): boolean { return this.sheet.detail !== null && this.sheet.student !== null }

  get assignment(): Pick<AssignmentDetail, 'maxScore' | 'parts'> {
    const exam = this.exam
    if (!exam) return { maxScore: '0', parts: [] }
    if (this.partsCache?.exam !== exam) this.partsCache = { exam, parts: examParts(exam) }
    return { maxScore: exam.effective_max_score, parts: this.partsCache.parts }
  }
  get student(): StudentWork {
    const raw = this.raw
    return raw ? examRow(raw) : { ...examRow({ annual_student_record_id: this.sheet.recordId, full_name: '', archived: false, group_name: null, student_code: null,
      eligible: true, version: 0, attempt: null, physical_draft: null, submission: null, result: null, feedback: '', publication: null, publication_state: 'unpublished' }) }
  }
  get partId(): string { return this._partId }
  get part(): Part | undefined { return this.assignment.parts.find((p) => p.id === this._partId) }
  readonly mode: Mode = 'byQuestion'
  readonly modes: Mode[] = ['byQuestion']
  get questions(): readonly Question[] { return this.part?.questions ?? [] }
  get page(): number { return Math.floor(this._questionIndex / PAGE_SIZE) }
  get pageCount(): number { return Math.max(1, Math.ceil(this.questions.length / PAGE_SIZE)) }
  get pageQuestions(): readonly Question[] {
    const start = this.page * PAGE_SIZE
    return this.questions.slice(start, start + PAGE_SIZE)
  }
  get questionIndex(): number { return this._questionIndex }
  get currentQuestion(): Question | undefined { return this.questions[this._questionIndex] }
  readonly total: Total = EMPTY_TOTAL
  readonly needsRemark = false
  get enteredCount(): number {
    return this.questions.filter((q) => !q.excluded && this.entry(q.id).kind !== 'notEntered').length
  }
  /** Draft Written Work total of the selected part; Question Sheet answers are scored by the server. */
  get draftWrittenTotal(): string | null {
    if (this.choicePart) return null
    let total = 0
    for (const q of this.questions) {
      if (q.excluded) continue
      const entry = this.entry(q.id)
      if (entry.kind !== 'score') continue
      const value = hundredths(entry.text)
      if (value === null) return null
      total += value
    }
    return formatScore(total)
  }
  get feedback(): string { return this.sheet.feedback }

  private get choicePart(): boolean { return this.part?.kind === 'answer_sheet' }
  private get base(): boolean {
    return this.loaded && this.abilities.mark && !this.sheet.busy && this._saveState.status !== 'uncertain' && this._workState.status !== 'uncertain'
  }
  /** Paper answers until work is accepted; marks once it is. */
  get canEdit(): boolean {
    const raw = this.raw
    if (!this.base || !raw) return false
    return this.choicePart ? !raw.submission && this.abilities.recordWork : !!raw.submission
  }
  get canEditFeedback(): boolean { return this.base && !!this.raw?.submission }

  get saveState(): SaveState { return this._saveState }
  get workState(): WorkState { return this._workState }
  get workTitle(): string { return this.raw ? examWorkTitle(this.raw) : 'Not received' }
  get workOptions(): readonly WorkChoice[] {
    const raw = this.raw
    if (!raw || raw.submission || !this.abilities.recordWork || !this.loaded) return []
    return [{ status: 'confirm', title: 'Confirm received work', disabled: !(this.sheet.physical.size > 0 || raw.physical_draft) }]
  }
  get canRecordWork(): boolean {
    return this.workOptions.some((o) => !o.disabled) && !this.hasChanges && !this.isBusy && this._saveState.status !== 'uncertain'
  }
  get isBusy(): boolean { return this.sheet.busy !== null }
  get isUncertain(): boolean { return this._saveState.status === 'uncertain' }
  get isWorkUncertain(): boolean { return this._workState.status === 'uncertain' }
  get hasChanges(): boolean { return this.sheet.dirty }
  readonly replacements: string[] = []
  readonly needsReplaceConfirmation = false

  get problems(): string[] {
    const exam = this.exam
    if (!exam) return []
    return exam.parts.filter((p) => p.kind === 'written_work').flatMap((p) => p.questions.flatMap((q) => {
      if (q.excluded) return []
      const problem = markProblem(this.sheet.marks.get(q.id) ?? '', q.max_score)
      return problem ? [`${partTitle(p)}, question ${q.number}: ${problem}`] : []
    }))
  }
  get canRequestSave(): boolean {
    return this.isUncertain || (this.loaded && this.abilities.mark && !this.isBusy && this.hasChanges && this.problems.length === 0)
  }
  get needsLeaveConfirmation(): boolean { return this.hasChanges || this.isUncertain || this.isWorkUncertain }
  get canDismiss(): boolean { return !(this.hasChanges || this.isBusy || this.isUncertain || this.isWorkUncertain) }

  get announceSelf(): MarkingSurface['announceSelf'] {
    const raw = this.raw
    if (!raw || !this.abilities.announce || !announceable(raw) || this.sheet.dirty) return null
    const correction = raw.publication_state === 'pending_correction'
    return {
      title: correction ? 'Announce correction' : 'Announce result',
      message: [raw.full_name, scoreLine(raw), raw.publication ? `Official now ${decimal(raw.publication.total)} / ${decimal(raw.publication.max_score)}` : null].filter(Boolean).join(' · '),
      busy: this.sheet.busy === 'announce',
      run: async () => {
        const outcome = await this.sheet.announce()
        if (outcome && !outcome.ok) this.set(() => (this._saveState = { status: 'failed', message: outcome.message }))
        else if (outcome?.ok) this.feedbackHaptic?.('success')
      },
    }
  }

  partScore(partId: string): string | null {
    const detail = this.sheet.detail
    const part = this.exam?.parts.find((p) => p.id === partId)
    if (!detail || !part) return null
    const ids = new Set(part.questions.filter((q) => !q.excluded).map((q) => q.id))
    const scores = detail.questions.filter((q) => ids.has(q.question_id) && q.score !== null).map((q) => q.score!)
    return scores.length ? sum(scores) : null
  }

  private set(mutate: () => void) {
    mutate()
    this.changed()
  }

  selectPart(id: string): void {
    if (id === this._partId || !this.assignment.parts.some((p) => p.id === id)) return
    this.set(() => {
      this._partId = id
      this._questionIndex = 0
    })
  }
  selectMode(): void {}
  goToQuestion(index: number): void {
    if (!Number.isInteger(index) || index < 0 || index >= this.questions.length) return
    this.set(() => (this._questionIndex = index))
  }
  goToPage(page: number): void { this.goToQuestion(page * PAGE_SIZE) }

  private partOf(questionId: string): ExamPart | undefined {
    return this.exam?.parts.find((p) => p.questions.some((q) => q.id === questionId))
  }

  entry(questionId: string): Entry {
    const part = this.partOf(questionId)
    const raw = this.raw
    if (!part || !raw) return NOT_ENTERED
    if (part.kind === 'question_sheet') {
      if (raw.submission) {
        const answer = this.sheet.detail?.questions.find((q) => q.question_id === questionId)?.submitted_answer
        return answer ? { kind: 'choice', choiceId: answer.choice_id } : NOT_ENTERED
      }
      return this.sheet.physical.has(questionId) ? { kind: 'choice', choiceId: this.sheet.physical.get(questionId) ?? null } : NOT_ENTERED
    }
    const text = this.sheet.marks.get(questionId) ?? ''
    return text === '' ? NOT_ENTERED : { kind: 'score', text }
  }

  setEntry(questionId: string, value: Entry): void {
    const part = this.partOf(questionId)
    const question = part?.questions.find((q) => q.id === questionId)
    if (!part || !question || question.excluded || !this.canEdit) return
    if (this._saveState.status === 'failed') this._saveState = { status: 'idle' }
    if (part.kind === 'question_sheet') this.sheet.setChoice(questionId, value.kind === 'choice' ? value.choiceId : undefined)
    else this.sheet.setMark(questionId, value.kind === 'score' ? value.text.slice(0, 8) : '')
  }

  setTotal(): void {}
  setFeedback(text: string): void {
    if (text === this.sheet.feedback) return
    this.sheet.setFeedback(text.slice(0, 5000))
  }

  quickValue(quick: Quick): string | null {
    const limit = hundredths(this.currentQuestion?.maxScore ?? '')
    if (limit === null || this.choicePart) return null
    if (quick === 'zero') return '0'
    if (quick === 'full') return formatScore(limit)
    return limit % 2 === 0 ? formatScore(limit / 2) : null
  }
  applyQuick(quick: Quick): void {
    const value = this.quickValue(quick)
    if (value !== null && this.currentQuestion) this.setEntry(this.currentQuestion.id, { kind: 'score', text: value })
  }

  private outcomeState(outcome: ExamOutcome & { ok: false }): SaveState {
    if (outcome.uncertain) return { status: 'uncertain', message: "Couldn't confirm the save. Retry: it won't save twice." }
    return { status: 'failed', message: outcome.conflict ? `${outcome.message} The latest work is shown.` : outcome.message }
  }

  /** Saves paper answers (before acceptance) or marks and feedback (after); Retry repeats the same request. */
  async save(): Promise<boolean> {
    if (this.isBusy || !this.canRequestSave) return false
    this.set(() => (this._saveState = { status: 'saving' }))
    const outcome = this.sheet.physicalDirty ? await this.sheet.savePhysical() : await this.sheet.saveMarks()
    if (!outcome) {
      this.set(() => (this._saveState = { status: 'idle' }))
      return false
    }
    if (outcome.ok) {
      this.feedbackHaptic?.('success')
      this.set(() => (this._saveState = { status: 'idle' }))
      return true
    }
    this.feedbackHaptic?.(outcome.uncertain ? 'warning' : 'failure')
    if (outcome.conflict) void this.sheet.load()
    this.set(() => (this._saveState = this.outcomeState(outcome)))
    return false
  }

  async recordWork(status: string): Promise<boolean> {
    if (status !== 'confirm' || !this.canRecordWork) return false
    return this.confirmWork()
  }
  async retryWork(): Promise<boolean> {
    return this.isWorkUncertain && !this.isBusy ? this.confirmWork() : false
  }
  private async confirmWork(): Promise<boolean> {
    this.set(() => (this._workState = { status: 'saving' }))
    const outcome = await this.sheet.confirm()
    if (outcome?.ok) {
      this.feedbackHaptic?.('success')
      this.set(() => (this._workState = { status: 'idle' }))
      return true
    }
    if (!outcome) {
      this.set(() => (this._workState = { status: 'idle' }))
      return false
    }
    this.feedbackHaptic?.(outcome.uncertain ? 'warning' : 'failure')
    this.set(() => (this._workState = outcome.uncertain
      ? { status: 'uncertain', message: "Couldn't confirm the received work. Retry." }
      : { status: 'failed', message: outcome.message }))
    return false
  }

  useLatest(): void {}
  reapply(): void {}

  /** Drops the draft: the sheet rereads the saved work. Nothing changes while a request is in flight. */
  discard(): void {
    if (this.isBusy) return
    this._saveState = { status: 'idle' }
    this._workState = { status: 'idle' }
    void this.sheet.load()
    this.changed()
  }

  async resumed(): Promise<void> {
    if (this.isUncertain) await this.save()
  }

  dispose(): void {
    this.unsubscribe()
    this.sheet.dispose()
    this.release?.()
  }
}

