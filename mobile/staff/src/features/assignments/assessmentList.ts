import { Model, type AcademyContext } from '../sessions/port.ts'
import type { LoadState } from '../sessions/live.ts'
import { failure, type TeachingDeps } from '../teaching/models.ts'
import type { GroupsPage } from '../teaching/contract.ts'
import { shortLevel } from '../students/present.ts'
import { PHASE_LABEL } from '../learning/exams/present.ts'
import type { ExamPhase } from '../learning/exams/contract.ts'

/** One row of GET /academies/{id}/assessments: the web Assessments list item (assignment or exam). */
export type AssessmentItem = Readonly<{
  id: string
  type: 'assignment' | 'exam'
  title: string
  /** Assignment state (active, closed, archived) or exam phase. */
  status: string
  audience: 'level' | 'program' | 'groups' | null
  level_id: string | null
  track_id: string | null
  group_ids: readonly string[]
  marked_count: number
  audience_count: number
  due_at: string | null
  opens_at: string | null
  closes_at: string | null
  processing_pending?: boolean
  parts: readonly { title: string; kind: string | null }[]
  labels?: readonly AssessmentLabel[]
}>
export type AssessmentLabel = Readonly<{ id: string; name: string; color: string }>
export type CommandOutcome = { ok: true } | { ok: false; message: string } | null
export type AssessmentPage = Readonly<{ total: number; items: readonly AssessmentItem[] }>

export type AssessmentType = 'all' | 'assignment' | 'exam'
export type AssessmentStatus = 'all' | 'active' | 'closed'

const ACTIVE_EXAM = ['preparing', 'ready', 'scheduled', 'open', 'headroom']
/** The web's type-qualified status keys for each mobile filter; `all` is the server default (everything but archived). */
export function statusKeys(status: AssessmentStatus, type: AssessmentType): string[] {
  if (status === 'all') return []
  const assignment = status === 'active' ? ['assignment:active'] : ['assignment:closed']
  const exam = status === 'active' ? ACTIVE_EXAM.map((p) => `exam:${p}`) : ['exam:closed']
  return type === 'assignment' ? assignment : type === 'exam' ? exam : [...assignment, ...exam]
}

const PAGE = 50

/** The combined assignments and exams list, newest first, 50 per page. Newest load wins. */
export class AssessmentListModel extends Model {
  state: LoadState = { kind: 'idle' }
  items: readonly AssessmentItem[] = []
  total = 0
  more: LoadState = { kind: 'idle' }
  type: AssessmentType = 'all'
  status: AssessmentStatus = 'active'
  search = ''
  /** The server predates this endpoint (404); the screen falls back to the assignments-only list. */
  unsupported = false
  private generation = 0
  private readonly context: AcademyContext
  private readonly deps: TeachingDeps

  constructor(context: AcademyContext, deps: TeachingDeps) {
    super()
    this.context = context
    this.deps = deps
  }

  get done() { return this.items.length >= this.total }

  /** The academy's assessment labels (loaded with the list; empty on servers without the route). */
  labels: readonly AssessmentLabel[] = []
  busy = false

  private async loadLabels() {
    const result = await this.deps.api.get<{ labels: AssessmentLabel[] }>(`api/v1/academies/${this.context.academyId}/assessments/labels`, { structuredErrors: true })
    if (!this.deps.isCurrent(this.context) || !result.ok) return
    this.labels = result.value.labels
    this.changed()
  }

  /** Applies or removes one label (the desired state, so a retry repeats harmlessly); the row updates in place. */
  async setLabel(item: AssessmentItem, label: AssessmentLabel, applied: boolean): Promise<CommandOutcome> {
    const result = await this.deps.api.post<{ label_ids: string[] }>(`api/v1/academies/${this.context.academyId}/assessments/labels`,
      { type: item.type, assessment_id: item.id, label_id: label.id, applied }, { structuredErrors: true })
    if (!this.deps.isCurrent(this.context)) return null
    if (!result.ok) return this.fail(result.error)
    const ids = new Set(result.value.label_ids)
    this.items = this.items.map((i) => (i.type === item.type && i.id === item.id ? { ...i, labels: this.labels.filter((l) => ids.has(l.id)) } : i))
    this.changed()
    return { ok: true }
  }

  /**
   * Managers' Close and Archive, through the same commands as the web: list rows carry no version, so the latest
   * record is read first. Exams close by moving the scheduled close 30 seconds ahead (the completion period still
   * applies; the server refuses once students have started).
   */
  async lifecycle(item: AssessmentItem, action: 'close' | 'archive'): Promise<CommandOutcome> {
    if (this.busy) return null
    this.busy = true
    this.changed()
    try {
      const outcome = item.type === 'assignment' ? await this.assignmentLifecycle(item.id, action) : await this.examLifecycle(item.id, action)
      if (outcome?.ok) void this.load()
      return outcome
    } finally {
      this.busy = false
      this.changed()
    }
  }

  private async assignmentLifecycle(id: string, action: 'close' | 'archive'): Promise<CommandOutcome> {
    const read = await this.deps.api.get<{ version: number; state: string; has_activity: boolean }>(`api/v1/assignments/${id}`, { structuredErrors: true })
    if (!this.deps.isCurrent(this.context)) return null
    if (!read.ok) return this.fail(read.error)
    if (action === 'archive' && read.value.state === 'active' && read.value.has_activity) return { ok: false, message: 'Close this assignment before archiving it.' }
    const result = await this.deps.api.post(`api/v1/assignments/${id}/state`, { expected_version: read.value.version, action }, { structuredErrors: true })
    if (!this.deps.isCurrent(this.context)) return null
    return result.ok ? { ok: true } : this.fail(result.error)
  }

  private async examLifecycle(id: string, action: 'close' | 'archive'): Promise<CommandOutcome> {
    const read = await this.deps.api.get<{ version: number; phase: string; opens_at: string | null; server_now: string }>(`api/v1/exams/${id}`, { structuredErrors: true })
    if (!this.deps.isCurrent(this.context)) return null
    if (!read.ok) return this.fail(read.error)
    const { version, phase, opens_at, server_now } = read.value
    if (action === 'archive') {
      const result = await this.deps.api.post(`api/v1/exams/${id}/archive`, { expected_version: version }, { structuredErrors: true })
      if (!this.deps.isCurrent(this.context)) return null
      return result.ok ? { ok: true } : this.fail(result.error)
    }
    if (phase !== 'open') return { ok: false, message: 'This exam is no longer open.' }
    const closesAt = new Date(Date.parse(server_now) + 30_000).toISOString()
    const result = await this.deps.api.post(`api/v1/exams/${id}/availability`, { expected_version: version, opens_at, closes_at: closesAt }, { structuredErrors: true })
    if (!this.deps.isCurrent(this.context)) return null
    if (!result.ok && result.error.kind === 'rejected' && /window_locked/i.test(JSON.stringify(result.error.failure))) {
      return { ok: false, message: "Students have started, so this can't close early." }
    }
    return result.ok ? { ok: true } : this.fail(result.error)
  }

  private async fail(error: Parameters<typeof failure>[1]): Promise<CommandOutcome> {
    const message = await failure(this.deps.owner, error)
    return message === null ? null : { ok: false, message }
  }

  path(offset: number) {
    const params = [`limit=${PAGE}`, `offset=${offset}`]
    if (this.type !== 'all') params.push(`type=${this.type}`)
    for (const key of statusKeys(this.status, this.type)) params.push(`status=${encodeURIComponent(key)}`)
    if (this.search.trim()) params.push(`q=${encodeURIComponent(this.search.trim().slice(0, 100))}`)
    return `api/v1/academies/${this.context.academyId}/assessments?${params.join('&')}`
  }

  async load(change: { type?: AssessmentType; status?: AssessmentStatus; search?: string } = {}): Promise<void> {
    Object.assign(this, Object.fromEntries(Object.entries(change).filter(([, v]) => v !== undefined)))
    const generation = ++this.generation
    if (this.state.kind !== 'loaded') this.state = { kind: 'loading' }
    this.more = { kind: 'idle' }
    this.changed()
    const result = await this.deps.api.get<AssessmentPage>(this.path(0), { structuredErrors: true })
    if (generation !== this.generation || !this.deps.isCurrent(this.context)) return
    if (!result.ok && result.error.kind === 'rejected' && result.error.failure.status === 404) {
      this.unsupported = true
      return this.changed()
    }
    if (!result.ok) {
      const message = await failure(this.deps.owner, result.error)
      if (generation !== this.generation || !this.deps.isCurrent(this.context)) return
      this.state = message === null ? { kind: 'idle' } : { kind: 'failed', message }
      return this.changed()
    }
    this.items = result.value.items
    this.total = result.value.total
    this.state = { kind: 'loaded' }
    this.changed()
    if (!this.labels.length) void this.loadLabels()
  }

  async loadMore(): Promise<void> {
    if (this.state.kind !== 'loaded' || this.more.kind === 'loading' || this.done) return
    const generation = this.generation
    this.more = { kind: 'loading' }
    this.changed()
    const result = await this.deps.api.get<AssessmentPage>(this.path(this.items.length))
    if (generation !== this.generation || !this.deps.isCurrent(this.context)) return
    if (!result.ok) {
      const message = await failure(this.deps.owner, result.error)
      if (generation !== this.generation || !this.deps.isCurrent(this.context)) return
      this.more = message === null ? { kind: 'idle' } : { kind: 'failed', message }
      return this.changed()
    }
    const seen = new Set(this.items.map((i) => `${i.type}:${i.id}`))
    this.items = [...this.items, ...result.value.items.filter((i) => !seen.has(`${i.type}:${i.id}`))]
    this.total = result.value.total
    this.more = { kind: 'idle' }
    this.changed()
  }
}

/** "Sec 2 · Science", "Nine A, Nine B", "4 groups" (the web's audience line, with short levels). */
export function audienceLine(item: Pick<AssessmentItem, 'audience' | 'level_id' | 'track_id' | 'group_ids'>, names: GroupsPage | null): string {
  if (item.audience === null) return 'No audience yet'
  if (item.audience === 'groups') {
    const known = item.group_ids.map((id) => names?.groups.find((g) => g.id === id)?.name).filter((n): n is string => !!n)
    if (known.length === item.group_ids.length && known.length <= 2) return known.join(', ')
    return `${item.group_ids.length} ${item.group_ids.length === 1 ? 'group' : 'groups'}`
  }
  const level = names?.levels.find((l) => l.id === item.level_id)?.name
  const track = item.track_id ? names?.tracks.find((t) => t.id === item.track_id)?.name : undefined
  return [level ? shortLevel(level) : 'Program-wide', track].filter(Boolean).join(' · ')
}

export type Tone = 'neutral' | 'good' | 'info' | 'warn' | 'bad'

const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })

/** The row's timing: "Due 28 Nov" (bad when overdue), "Open · closes 3 Dec", "Closed", with a tone. */
export function timing(item: Pick<AssessmentItem, 'type' | 'status' | 'due_at' | 'opens_at' | 'closes_at'>, now: number): { text: string; tone: Tone } {
  if (item.type === 'assignment') {
    if (item.status === 'closed') return { text: 'Closed', tone: 'neutral' }
    if (item.status === 'archived') return { text: 'Archived', tone: 'neutral' }
    if (!item.due_at) return { text: 'No due date', tone: 'neutral' }
    return { text: `Due ${day(item.due_at)}`, tone: Date.parse(item.due_at) < now ? 'bad' : 'neutral' }
  }
  const phase = item.status as ExamPhase
  const label = PHASE_LABEL[phase] ?? item.status
  if ((phase === 'open' || phase === 'headroom') && item.closes_at) return { text: `${label} · closes ${day(item.closes_at)}`, tone: 'good' }
  if (phase === 'scheduled' && item.opens_at) return { text: `Opens ${day(item.opens_at)}`, tone: 'info' }
  return { text: label, tone: phase === 'preparing' ? 'warn' : phase === 'ready' ? 'info' : 'neutral' }
}

/** Marked share 0..1 (0 with no audience). */
export const markedShare = (item: Pick<AssessmentItem, 'marked_count' | 'audience_count'>) =>
  item.audience_count > 0 ? Math.min(1, item.marked_count / item.audience_count) : 0
