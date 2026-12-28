import type { ArtworkFields } from '../../design/artwork/resolve.ts'
// Student records models over the bearer API. Every read and command belongs to the academy selection it was
// created in (`isCurrent`); a stale answer never commits. Commands are never retried automatically.
import { newKey } from '../../core/key.ts'
import { Model, UNREADABLE_RESPONSE, type AcademyContext, type APIError, type RequestPort } from '../sessions/port.ts'
import type { LoadState } from '../sessions/live.ts'
import { failure, type TeachingDeps } from '../teaching/models.ts'
import type {
  AccessEvent, AccessFilter, AssessmentHistoryItem, AssessmentHistoryPage, DirectoryPage, DirectoryRow, Label, LearningPage, LessonAccessPage, ParentReport, Participation, RecordStatus,
  ReportAttendanceRow, ReportLink, StudentInput, StudentRecord,
} from './contract.ts'
import { assessmentAction, needsActionFirst } from './present.ts'

export type DirectoryFilter = Readonly<{
  search: string
  status: RecordStatus
  level: string | null
  /** A group id or `none` (unassigned). */
  group: string | null
  type: Participation | null
  access: AccessFilter | null
}>

export const DEFAULT_DIRECTORY: DirectoryFilter = Object.freeze({ search: '', status: 'active', level: null, group: null, type: null, access: null })

export const isFiltered = (f: DirectoryFilter) => f.status !== 'active' || !!f.level || !!f.group || !!f.type || !!f.access

const PAGE = 50

/** The open year's directory: server search and filters, 50 per page, loaded deliberately. Newest load wins. */
export class StudentsDirectory extends Model {
  state: LoadState = { kind: 'idle' }
  rows: readonly DirectoryRow[] = []
  total = 0
  academicYearId: string | null = null
  hasOpenYear = true
  filter: DirectoryFilter = DEFAULT_DIRECTORY
  isLoadingMore = false
  loadMoreError: string | null = null
  private page = 1
  private generation = 0

  readonly context: AcademyContext
  private readonly deps: TeachingDeps

  constructor(context: AcademyContext, deps: TeachingDeps) {
    super()
    this.context = context
    this.deps = deps
  }

  get hasMore() {
    return this.rows.length < this.total
  }

  path(filter: DirectoryFilter, page: number) {
    const params = [`status=${filter.status}`, `size=${PAGE}`, 'sort=name.asc']
    if (filter.search.trim()) params.push(`q=${encodeURIComponent(filter.search.trim().slice(0, 100))}`)
    if (filter.level) params.push(`level=${encodeURIComponent(filter.level)}`)
    if (filter.group) params.push(`group=${encodeURIComponent(filter.group)}`)
    if (filter.type) params.push(`type=${filter.type}`)
    if (filter.access) params.push(`access=${filter.access}`)
    if (page > 1) params.push(`page=${page}`)
    return `api/v1/academies/${this.context.academyId}/students?${params.join('&')}`
  }

  async load(filter: DirectoryFilter = this.filter): Promise<void> {
    if (filter !== this.filter) {
      this.filter = filter
      this.rows = []
      this.total = 0
    }
    const generation = ++this.generation
    this.isLoadingMore = false
    this.loadMoreError = null
    this.state = { kind: 'loading' }
    this.changed()
    const result = await this.deps.api.get<DirectoryPage>(this.path(filter, 1))
    if (generation !== this.generation || !this.deps.isCurrent(this.context)) return
    if (result.ok) {
      this.rows = result.value.students
      this.total = result.value.total
      this.academicYearId = result.value.academic_year_id
      this.hasOpenYear = result.value.academic_year_id !== null
      this.page = 1
      this.state = { kind: 'loaded' }
    } else {
      const message = await failure(this.deps.owner, result.error)
      if (generation !== this.generation) return
      this.state = message === null ? { kind: this.rows.length ? 'loaded' : 'idle' } : { kind: 'failed', message }
    }
    this.changed()
  }

  /** The academy's student labels; empty until loaded or on servers without the catalog route. */
  labels: readonly Label[] = []

  async loadLabels(): Promise<void> {
    const result = await this.deps.api.get<{ labels: Label[] }>(`api/v1/academies/${this.context.academyId}/labels?domain=students`, { structuredErrors: true })
    if (!this.deps.isCurrent(this.context) || !result.ok) return
    this.labels = result.value.labels
    this.changed()
  }

  /** Applies or removes one label on these records (all or nothing); loaded rows update in place. */
  async setLabel(recordIds: readonly string[], labelId: string, applied: boolean): Promise<string | null> {
    const result = await this.deps.api.post(`api/v1/academies/${this.context.academyId}/students/labels`,
      { record_ids: recordIds, label_id: labelId, applied }, { structuredErrors: true })
    if (!this.deps.isCurrent(this.context)) return null
    if (!result.ok) return (await failure(this.deps.owner, result.error)) ?? null
    const ids = new Set(recordIds)
    this.rows = this.rows.map((row) => {
      if (!ids.has(row.id)) return row
      const current = new Set(row.label_ids ?? [])
      if (applied) current.add(labelId)
      else current.delete(labelId)
      return { ...row, label_ids: [...current] }
    })
    this.changed()
    return null
  }

  async loadMore(): Promise<void> {
    if (!this.hasMore || this.isLoadingMore || this.state.kind !== 'loaded') return
    const generation = this.generation
    this.isLoadingMore = true
    this.loadMoreError = null
    this.changed()
    const result = await this.deps.api.get<DirectoryPage>(this.path(this.filter, this.page + 1))
    if (generation !== this.generation || !this.deps.isCurrent(this.context)) return
    this.isLoadingMore = false
    if (result.ok) {
      const seen = new Set(this.rows.map((r) => r.id))
      this.rows = [...this.rows, ...result.value.students.filter((r) => !seen.has(r.id))]
      this.total = result.value.students.length ? result.value.total : this.rows.length
      this.page += 1
    } else {
      const message = (await failure(this.deps.owner, result.error)) ?? null
      if (generation !== this.generation || !this.deps.isCurrent(this.context)) return
      this.loadMoreError = message
    }
    this.changed()
  }
}

type Part<T> = { value: T | null; state: LoadState }

/**
 * One student's profile: the record (details, contacts, permission hints) and the parent-facing report it is
 * presented from. The two load independently, so a report failure never hides the record.
 */
export class StudentProfileModel extends Model {
  record: Part<StudentRecord> = { value: null, state: { kind: 'idle' } }
  report: Part<ParentReport> = { value: null, state: { kind: 'idle' } }
  /** Older report attendance beyond the report's first rows (keyset pages of 20). */
  olderAttendance: readonly ReportAttendanceRow[] = []
  attendanceDone = false
  attendanceLoading = false
  attendanceError: string | null = null
  private generation = 0

  readonly context: AcademyContext
  readonly recordId: string
  private readonly deps: TeachingDeps

  constructor(context: AcademyContext, recordId: string, deps: TeachingDeps) {
    super()
    this.context = context
    this.recordId = recordId
    this.deps = deps
  }

  private get base() {
    return `api/v1/academies/${this.context.academyId}/students/${this.recordId}`
  }

  async load(): Promise<void> {
    const generation = ++this.generation
    this.record = { ...this.record, state: { kind: 'loading' } }
    this.report = { ...this.report, state: { kind: 'loading' } }
    this.changed()
    const [record, report] = await Promise.all([
      this.deps.api.get<StudentRecord>(this.base),
      this.deps.api.get<ParentReport>(`${this.base}/parent-report`),
    ])
    if (generation !== this.generation || !this.deps.isCurrent(this.context)) return
    const nextRecord = await this.settle(this.record, record)
    const nextReport = await this.settle(this.report, report)
    if (generation !== this.generation || !this.deps.isCurrent(this.context)) return
    this.record = nextRecord
    this.report = nextReport
    if (report.ok) {
      this.olderAttendance = []
      this.attendanceDone = (report.value.attendance?.history.length ?? 0) < 20
    }
    this.changed()
  }

  private async settle<T>(part: Part<T>, result: Awaited<ReturnType<RequestPort['get']>>): Promise<Part<T>> {
    if (result.ok) return { value: result.value as T, state: { kind: 'loaded' } }
    const message = await failure(this.deps.owner, result.error)
    return message === null ? { ...part, state: { kind: part.value ? 'loaded' : 'idle' } } : { ...part, state: { kind: 'failed', message } }
  }

  /** The next 20 older attendance rows after the last one shown. */
  async loadOlderAttendance(): Promise<void> {
    const shown = [...(this.report.value?.attendance?.history ?? []), ...this.olderAttendance]
    const last = shown.at(-1)
    if (!last || this.attendanceDone || this.attendanceLoading) return
    const generation = this.generation
    this.attendanceLoading = true
    this.attendanceError = null
    this.changed()
    const result = await this.deps.api.get<{ items: ReportAttendanceRow[] }>(
      `${this.base}/parent-report/attendance?before=${encodeURIComponent(last.started_at)}&before_id=${last.session_id}`)
    if (generation !== this.generation || !this.deps.isCurrent(this.context)) return
    this.attendanceLoading = false
    if (result.ok) {
      this.olderAttendance = [...this.olderAttendance, ...result.value.items]
      this.attendanceDone = result.value.items.length < 20
    } else {
      const message = (await failure(this.deps.owner, result.error)) ?? null
      if (generation !== this.generation || !this.deps.isCurrent(this.context)) return
      this.attendanceError = message
    }
    this.changed()
  }

  /** Applies a prefetched first page of older attendance when none has loaded yet. */
  applyPrefetchedAttendance(items: readonly ReportAttendanceRow[]): boolean {
    if (this.attendanceDone || this.attendanceLoading || this.olderAttendance.length > 0) return false
    const seen = new Set((this.report.value?.attendance?.history ?? []).map((r) => r.session_id))
    const fresh = items.filter((r) => !seen.has(r.session_id))
    this.olderAttendance = fresh
    this.attendanceDone = items.length < 20
    this.attendanceError = null
    this.changed()
    return true
  }
}

export type Outcome<T = unknown> = { ok: true; value: T } | { ok: false; message: string; uncertain: boolean; details?: unknown; code?: string }

const UNCERTAIN = "Couldn't confirm the change. Reload before trying again."

/**
 * Record commands (create, edit, archive/restore, suspend/restore, parent link). One command at a time; an
 * unanswered or 5xx request is uncertain and the caller reloads before anything is sent again.
 */
export class StudentCommands extends Model {
  busy = false

  readonly context: AcademyContext
  private readonly deps: TeachingDeps

  constructor(context: AcademyContext, deps: TeachingDeps) {
    super()
    this.context = context
    this.deps = deps
  }

  private get base() {
    return `api/v1/academies/${this.context.academyId}/students`
  }

  create(input: StudentInput) {
    return this.run<{ id: string; version: number }>((api) => api.post(this.base, input, { structuredErrors: true }))
  }

  update(recordId: string, input: StudentInput, expectedVersion: number) {
    return this.run<{ id: string; version: number }>((api) =>
      api.patch(`${this.base}/${recordId}`, { ...input, expected_version: expectedVersion }, { structuredErrors: true, idempotencyKey: newKey() }))
  }

  /** One or more records of the same year (the list's bulk actions send several). */
  setArchived(academicYearId: string, records: readonly { id: string; version: number }[], archived: boolean) {
    return this.run((api) => api.post(`${this.base}/archive`, { academic_year_id: academicYearId, records, archived }, { structuredErrors: true }))
  }

  setSuspended(records: readonly { id: string; revision: number }[], suspended: boolean, reason: string | null) {
    return this.run((api) => api.post(`${this.base}/suspension`, { records, suspended, reason }, { structuredErrors: true }))
  }

  /** Reads (creating on first read) the private parent link; managers only. */
  readLink(recordId: string) {
    return this.run<ReportLink>((api) => api.get(`${this.base}/${recordId}/parent-report/link`, { structuredErrors: true }), false)
  }

  /** Closes the current link for good and issues a new one. Not idempotent: an unanswered request is reread. */
  replaceLink(recordId: string) {
    return this.run<ReportLink>((api) => api.post(`${this.base}/${recordId}/parent-report/link`, { action: 'replace' }, { structuredErrors: true }))
  }

  private async run<T>(send: (api: RequestPort) => Promise<Awaited<ReturnType<RequestPort['get']>>>, exclusive = true): Promise<Outcome<T> | null> {
    if ((exclusive && this.busy) || !this.deps.isCurrent(this.context)) return null
    if (exclusive) {
      this.busy = true
      this.changed()
    }
    try {
      const result = await send(this.deps.api)
      if (!this.deps.isCurrent(this.context)) return null
      if (result.ok) return { ok: true, value: result.value as T }
      return await outcomeOf(this.deps, result.error)
    } finally {
      if (exclusive) {
        this.busy = false
        this.changed()
      }
    }
  }
}

async function outcomeOf(deps: TeachingDeps, error: APIError): Promise<Exclude<Outcome, { ok: true }> | null> {
  if (error.kind === 'rejected') {
    const { status, code, message, details } = error.failure
    if (status === 401) {
      void deps.owner.onUnauthenticated()
      return null
    }
    const uncertain = status === 429 || status >= 500 || code === UNREADABLE_RESPONSE
    return { ok: false, message: uncertain ? UNCERTAIN : message, uncertain, details, code }
  }
  if (error.kind === 'network' || error.kind === 'cancelled') return { ok: false, message: UNCERTAIN, uncertain: true }
  const message = await failure(deps.owner, error)
  return message === null ? null : { ok: false, message, uncertain: false }
}

/** The record's lessons with access state and progress (all pages, at most 20). */
export class StudentLearning extends Model {
  state: LoadState = { kind: 'idle' }
  lessons: LearningPage['lessons'] = []
  total = 0
  completed = 0
  private generation = 0

  readonly context: AcademyContext
  readonly recordId: string
  private readonly deps: TeachingDeps

  constructor(context: AcademyContext, recordId: string, deps: TeachingDeps) {
    super()
    this.context = context
    this.recordId = recordId
    this.deps = deps
  }

  cancel(): void {
    this.generation++
  }

  async load(): Promise<void> {
    const generation = ++this.generation
    if (this.state.kind !== 'loaded') this.state = { kind: 'loading' }
    this.changed()
    const lessons: LearningPage['lessons'] = []
    for (let page = 0; page < 20; page++) {
      const result = await this.deps.api.get<LearningPage>(`api/v1/academies/${this.context.academyId}/students/${this.recordId}/learning?offset=${lessons.length}`)
      if (generation !== this.generation || !this.deps.isCurrent(this.context)) return
      if (!result.ok) {
        const message = await failure(this.deps.owner, result.error)
        if (generation !== this.generation || !this.deps.isCurrent(this.context)) return
        this.state = message === null ? { kind: 'idle' } : { kind: 'failed', message }
        return this.changed()
      }
      lessons.push(...result.value.lessons)
      this.total = result.value.total
      this.completed = result.value.completed
      if (!result.value.lessons.length || lessons.length >= result.value.total) break
    }
    this.lessons = lessons
    this.state = { kind: 'loaded' }
    this.changed()
  }
}

/** Appends a page to the history, once per assessment (a page may repeat rows already shown, or repeat itself). */
export function mergeHistory(items: readonly AssessmentHistoryItem[], page: readonly AssessmentHistoryItem[]): AssessmentHistoryItem[] {
  const seen = new Set(items.map((item) => `${item.kind}:${item.id}`))
  const merged = [...items]
  for (const item of page) {
    const key = `${item.kind}:${item.id}`
    if (seen.has(key)) continue
    seen.add(key)
    merged.push(item)
  }
  return merged
}

const FIRST_PAGE = 8
const NEXT_PAGE = 20

export type AnnounceOutcome = { ok: true } | { ok: false; message: string; uncertain: boolean }

/**
 * The record's assessment history: a small first page with the year's Needs action list and counts, then larger
 * pages as the list scrolls. A reload starts over; answers from an older load or another academy selection never
 * commit. One row's result can be announced from here (the publication commands, all or nothing, keyed until
 * answered); the history reloads after, so an announced item leaves Needs action for its place in the list.
 */
export class StudentAssessments extends Model {
  state: LoadState = { kind: 'idle' }
  items: AssessmentHistoryItem[] = []
  /** Every item that needs action this year (server list; on older servers, those among the loaded pages). */
  needsAction: AssessmentHistoryItem[] = []
  counts: { mark: number; announce: number; announced: number } | null = null
  total = 0
  more: LoadState = { kind: 'idle' }
  /** The row being announced (`kind:id`). */
  announcing: string | null = null
  /** Where the sheet's list was scrolled, restored when it reopens (view state; not observed). */
  offset = 0
  private nextOffset = 0
  private generation = 0
  private serverNeeds = false
  private readonly keys = new Map<string, string>()

  readonly context: AcademyContext
  readonly recordId: string
  private readonly deps: TeachingDeps

  constructor(context: AcademyContext, recordId: string, deps: TeachingDeps) {
    super()
    this.context = context
    this.recordId = recordId
    this.deps = deps
  }

  get done() { return this.state.kind === 'loaded' && this.nextOffset >= this.total }

  cancel(): void {
    this.generation++
  }

  async load(): Promise<void> {
    const generation = ++this.generation
    if (this.state.kind !== 'loaded') this.state = { kind: 'loading' }
    this.more = { kind: 'idle' }
    this.changed()
    const page = await this.page(0, FIRST_PAGE, generation)
    if (!page) return
    if (!page.ok) {
      this.state = page.message === null ? { kind: 'idle' } : { kind: 'failed', message: page.message }
      return this.changed()
    }
    this.items = mergeHistory([], page.value.items)
    this.serverNeeds = Array.isArray(page.value.needs_action)
    this.counts = page.value.counts ?? null
    this.needsAction = this.serverNeeds ? page.value.needs_action! : needsActionFirst(this.items.filter((i) => assessmentAction(i) !== null))
    // Count server rows, not distinct ones, so the next page starts after everything this one covered.
    this.nextOffset = page.value.items.length
    this.total = this.nextOffset ? page.value.total : 0
    this.state = { kind: 'loaded' }
    this.changed()
  }

  async loadMore(): Promise<void> {
    if (this.state.kind !== 'loaded' || this.more.kind === 'loading' || this.done) return
    const generation = this.generation
    this.more = { kind: 'loading' }
    this.changed()
    const page = await this.page(this.nextOffset, NEXT_PAGE, generation)
    if (!page) return
    if (!page.ok) {
      this.more = page.message === null ? { kind: 'idle' } : { kind: 'failed', message: page.message }
      return this.changed()
    }
    // Count server rows even when a shifting page overlaps the previous one.
    this.nextOffset += page.value.items.length
    this.items = mergeHistory(this.items, page.value.items)
    if (!this.serverNeeds) this.needsAction = needsActionFirst(this.items.filter((i) => assessmentAction(i) !== null))
    this.total = page.value.total
    // An empty page ends paging even if the total says otherwise (the history changed meanwhile).
    if (!page.value.items.length) this.total = this.items.length
    this.more = { kind: 'idle' }
    this.changed()
  }

  /**
   * Announces this student's result for one assessment against the versions the history showed (the exam's scoring
   * revision too). An unanswered attempt keeps its key for Retry; any answer reloads the history.
   */
  async announce(item: AssessmentHistoryItem): Promise<AnnounceOutcome | null> {
    if (this.announcing || item.version == null || (item.kind === 'exam' && item.scoring_revision == null)) {
      return this.announcing ? null : { ok: false, message: 'Refresh to announce this result.', uncertain: false }
    }
    const row = `${item.kind}:${item.id}`
    const entry = { annual_student_record_id: this.recordId, expected_version: item.version }
    const body = item.kind === 'exam' ? { expected_scoring_revision: item.scoring_revision, items: [entry] } : { items: [entry] }
    const path = `api/v1/${item.kind === 'exam' ? 'exams' : 'assignments'}/${encodeURIComponent(item.id)}/results/publications`
    const signature = `${path}:${JSON.stringify(body)}`
    let key = this.keys.get(signature)
    if (!key) this.keys.set(signature, (key = newKey()))
    const generation = this.generation
    this.announcing = row
    this.changed()
    const result = await this.deps.api.post<unknown>(path, body, { idempotencyKey: key, structuredErrors: true })
    if (this.announcing === row) this.announcing = null
    if (generation !== this.generation || !this.deps.isCurrent(this.context)) return null
    if (result.ok) {
      this.keys.delete(signature)
      void this.load()
      return { ok: true }
    }
    const error = result.error
    const uncertain = error.kind === 'network' || error.kind === 'cancelled'
      || (error.kind === 'rejected' && (error.failure.status === 429 || error.failure.status >= 500 || error.failure.code === UNREADABLE_RESPONSE))
    if (!uncertain) {
      this.keys.delete(signature)
      void this.load()
    }
    this.changed()
    if (uncertain) return { ok: false, message: "Couldn't confirm the announcement. Retry sends the same request.", uncertain }
    if (error.kind === 'rejected') {
      const message = error.failure.code === 'PUBLICATION_REJECTED' ? "This result can't be announced yet. The list has been refreshed." : error.failure.message
      return { ok: false, message, uncertain }
    }
    if (error.kind === 'forbidden') return { ok: false, message: "You can't announce this result.", uncertain }
    return { ok: false, message: (await failure(this.deps.owner, error)) ?? "Couldn't announce.", uncertain }
  }

  /** One page, or null when the answer is stale. */
  private async page(offset: number, limit: number, generation: number): Promise<{ ok: true; value: AssessmentHistoryPage } | { ok: false; message: string | null } | null> {
    const result = await this.deps.api.get<AssessmentHistoryPage>(`api/v1/academies/${this.context.academyId}/students/${this.recordId}/assessments?offset=${offset}&limit=${limit}`)
    const stale = () => generation !== this.generation || !this.deps.isCurrent(this.context)
    if (stale()) return null
    if (result.ok) return { ok: true, value: { ...result.value, items: result.value.items ?? [] } }
    const message = await failure(this.deps.owner, result.error)
    return stale() ? null : { ok: false, message }
  }
}

/**
 * One lesson's access for one student, as the lesson Access tab: the row (found by name search, then id), the
 * published revision the grant names, whether this person may issue or revoke, and the history. Grant, extend and
 * revoke keep their Idempotency-Key until answered, so Retry repeats the same action.
 */
export class LessonAccessModel extends Model {
  state: LoadState = { kind: 'idle' }
  row: LessonAccessPage['records'][number] | null = null
  page: Omit<LessonAccessPage, 'records'> | null = null
  events: readonly AccessEvent[] = []
  /** The lesson's banner art; null until loaded or when the lesson can't be read. */
  artwork: ArtworkFields | null = null
  busy = false
  /** The unanswered action and its key, reused by Retry. */
  pending: { action: 'grant' | 'extend' | 'revoke'; key: string; body: unknown } | null = null
  private generation = 0

  readonly context: AcademyContext
  readonly lessonId: string
  readonly record: { id: string; name: string }
  private readonly deps: TeachingDeps

  constructor(context: AcademyContext, lessonId: string, record: { id: string; name: string }, deps: TeachingDeps) {
    super()
    this.context = context
    this.lessonId = lessonId
    this.record = record
    this.deps = deps
  }

  private get base() {
    return `api/v1/academies/${this.context.academyId}/lessons/${this.lessonId}/access`
  }

  cancel(): void {
    this.generation++
  }

  async load(): Promise<void> {
    const generation = ++this.generation
    if (this.state.kind !== 'loaded') this.state = { kind: 'loading' }
    this.changed()
    const q = encodeURIComponent(this.record.name.trim().slice(0, 100))
    let found: LessonAccessPage['records'][number] | null = null
    let meta: LessonAccessPage | null = null
    // The banner is decoration: read alongside the access and never fail the page over it.
    const detail = this.artwork ? null : this.deps.api.get<ArtworkFields>(`api/v1/academies/${this.context.academyId}/lessons/${this.lessonId}`)
    for (let page = 0; page < 10 && !found; page++) {
      const result = await this.deps.api.get<LessonAccessPage>(`${this.base}?q=${q}&page=${page}`)
      if (generation !== this.generation || !this.deps.isCurrent(this.context)) return
      if (!result.ok) {
        const message = await failure(this.deps.owner, result.error)
        if (generation !== this.generation || !this.deps.isCurrent(this.context)) return
        this.state = message === null ? { kind: 'idle' } : { kind: 'failed', message }
        return this.changed()
      }
      meta = result.value
      found = result.value.records.find((r) => r.id === this.record.id) ?? null
      if (!result.value.records_has_more) break
    }
    const history = found ? await this.deps.api.get<{ events: AccessEvent[] }>(`${this.base}/${this.record.id}/history`) : null
    if (generation !== this.generation || !this.deps.isCurrent(this.context)) return
    this.row = found
    if (meta) {
      const { records: _records, ...rest } = meta
      this.page = rest
    }
    this.events = history?.ok ? history.value.events : []
    const art = detail ? await detail : null
    if (generation !== this.generation || !this.deps.isCurrent(this.context)) return
    if (art?.ok) this.artwork = { artwork: art.value.artwork ?? null, artwork_color: art.value.artwork_color ?? null }
    this.state = { kind: 'loaded' }
    this.changed()
  }

  /** Grants the default duration, or extends by `hours` (current or expired access). */
  grant(hours: number | null) {
    if (!this.page) return Promise.resolve(null)
    const body = { expected_grant_id: this.row?.access.grant_id ?? null, expected_revision: this.page.published_revision, ...(hours ? { extension_hours: hours } : {}) }
    return this.send({ action: hours ? 'extend' : 'grant', key: newKey(), body })
  }

  revoke(reason: string) {
    const grantId = this.row?.access.grant_id
    if (!grantId) return Promise.resolve(null)
    return this.send({ action: 'revoke', key: newKey(), body: { grant_id: grantId, reason: reason.trim() } })
  }

  /** Repeats the unanswered action with its original key and body. */
  retry() {
    return this.pending ? this.send(this.pending) : Promise.resolve(null)
  }

  discardPending() {
    this.pending = null
    this.changed()
  }

  private async send(action: NonNullable<LessonAccessModel['pending']>): Promise<Outcome | null> {
    if (this.busy || !this.deps.isCurrent(this.context)) return null
    this.busy = true
    this.pending = action
    this.changed()
    try {
      const path = `${this.base}/${this.record.id}/${action.action === 'revoke' ? 'revoke' : 'grant'}`
      const result = await this.deps.api.post(path, action.body, { structuredErrors: true, idempotencyKey: action.key })
      if (!this.deps.isCurrent(this.context)) return null
      if (result.ok) {
        this.pending = null
        void this.load()
        return { ok: true, value: result.value }
      }
      const outcome = await outcomeOf(this.deps, result.error)
      // Only an unanswered request keeps its key for Retry; a definitive refusal ends the action.
      if (!outcome?.uncertain) this.pending = null
      if (outcome && !outcome.uncertain) void this.load()
      return outcome
    } finally {
      this.busy = false
      this.changed()
    }
  }
}
