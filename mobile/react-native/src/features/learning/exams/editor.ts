// Exam preparation for the companion: the web exam editor's draft as the API takes it (snake_case), local edits,
// and the create/save/window/archive commands. The server validates readiness, locks, roles and versions; these
// rules only keep the draft well formed (ids kept for existing parts, questions and choices) and the commands
// retry-safe (the create id and each command's Idempotency-Key survive an unanswered attempt).
import { newKey } from '../../../core/key.ts'
import { Model, UNREADABLE_RESPONSE, type AcademyContext, type APIError } from '../../sessions/port.ts'
import type { LoadState } from '../../sessions/live.ts'
import { failure, type TeachingDeps } from '../../teaching/models.ts'
import type { Exam } from './contract.ts'
import { examEvents } from './events.ts'

export type DraftChoice = { id?: string; label: string; is_correct: boolean }
export type DraftQuestion = { id?: string; key: string; prompt: string; model_answer: string; max_score: string; choices: DraftChoice[] }
export type DraftPart = { id?: string; key: string; title: string; instructions: string; kind: 'question_sheet' | 'written_work'; questions: DraftQuestion[] }
export type ExamDraft = {
  title: string
  instructions: string
  solution_notes: string
  audience: 'level' | 'program' | 'groups' | null
  level_id: string | null
  track_id: string | null
  group_ids: string[]
  time_limit_minutes: number | null
  parts: DraftPart[]
}

export const EMPTY_DRAFT: ExamDraft = {
  title: '', instructions: '', solution_notes: '', audience: null, level_id: null, track_id: null, group_ids: [], time_limit_minutes: null, parts: [],
}

/** The editable draft of a stored exam (existing ids kept; local keys for list identity). */
export function draftFromExam(exam: Exam): ExamDraft {
  return {
    title: exam.title, instructions: exam.instructions ?? '', solution_notes: exam.solution_notes ?? '', audience: exam.audience ?? null,
    level_id: exam.level_id ?? null, track_id: exam.track_id ?? null, group_ids: exam.group_ids ?? [], time_limit_minutes: exam.time_limit_minutes ?? null,
    parts: exam.parts.map((p) => ({
      id: p.id, key: p.id, title: p.title, instructions: p.instructions, kind: p.kind,
      questions: p.questions.map((q) => ({ id: q.id, key: q.id, prompt: q.prompt, model_answer: q.model_answer, max_score: q.max_score, choices: q.choices.map((c) => ({ id: c.id, label: c.label, is_correct: c.is_correct })) })),
    })),
  }
}

/** The request draft: local keys dropped, ids sent only for stored items. */
export function draftBody(draft: ExamDraft) {
  return {
    title: draft.title.trim(), instructions: draft.instructions, solution_notes: draft.solution_notes, audience: draft.audience,
    level_id: draft.audience === 'groups' ? null : draft.level_id, track_id: draft.audience === 'program' ? draft.track_id : null,
    group_ids: draft.audience === 'groups' ? draft.group_ids : [], time_limit_minutes: draft.time_limit_minutes,
    parts: draft.parts.map((p) => ({
      ...(p.id ? { id: p.id } : {}), title: p.title.trim(), instructions: p.instructions, kind: p.kind,
      questions: p.questions.map((q) => ({
        ...(q.id ? { id: q.id } : {}), prompt: q.prompt, model_answer: q.model_answer, max_score: q.max_score.trim(),
        choices: p.kind === 'written_work' ? [] : q.choices.map((c) => ({ ...(c.id ? { id: c.id } : {}), label: c.label, is_correct: c.is_correct })),
      })),
    })),
  }
}

/** Problems that stop a save (the web's trust-boundary rules); readiness gaps are the server's issues list. */
export function draftProblems(draft: ExamDraft): string[] {
  const out: string[] = []
  if (!draft.title.trim()) out.push('Enter a title.')
  if (draft.audience === 'groups' && !draft.group_ids.length) out.push('Choose at least one group.')
  if ((draft.audience === 'level' || draft.audience === 'program') && !draft.level_id) out.push('Choose a grade.')
  if (draft.audience === 'program' && !draft.track_id) out.push('Choose a track.')
  if (draft.time_limit_minutes !== null && (!Number.isInteger(draft.time_limit_minutes) || draft.time_limit_minutes < 1 || draft.time_limit_minutes > 600)) out.push('The timer is 1 to 600 minutes.')
  if (draft.parts.length > 20) out.push('An exam has at most 20 parts.')
  if (draft.parts.some((p) => !p.title.trim())) out.push('Give every part a title.')
  const questions = draft.parts.flatMap((p) => p.questions)
  if (questions.length > 300) out.push('An exam has at most 300 questions.')
  if (questions.some((q) => !/^\d{1,4}(\.\d{1,2})?$/.test(q.max_score.trim()) || Number(q.max_score) <= 0 || Number(q.max_score) > 1000)) out.push('Enter marks above 0 and up to 1000, with at most two decimals.')
  if (draft.parts.some((p) => p.kind === 'question_sheet' && p.questions.some((q) => q.choices.filter((c) => c.is_correct).length > 1))) out.push('Choose a single correct answer.')
  if (draft.parts.some((p) => p.questions.some((q) => q.choices.length > 10))) out.push('A question has at most 10 choices.')
  return [...new Set(out)]
}

export const newPart = (kind: DraftPart['kind']): DraftPart => ({
  key: newKey(), title: kind === 'question_sheet' ? 'Question Sheet' : 'Written Work', instructions: '', kind, questions: [newQuestion(kind)],
})
export const newQuestion = (kind: DraftPart['kind']): DraftQuestion => ({
  key: newKey(), prompt: '', model_answer: '', max_score: '1',
  choices: kind === 'question_sheet' ? [{ label: '', is_correct: true }, { label: '', is_correct: false }] : [],
})

/** The UTC instant of an academy-local date ("YYYY-MM-DD") and time ("HH:mm"), with daylight saving. */
export function zonedInstant(date: string, time: string, zone: string): string | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim())
  const t = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time.trim())
  if (!d || !t) return null
  const wall = Date.UTC(+d[1]!, +d[2]! - 1, +d[3]!, +t[1]!, +t[2]!)
  const check = new Date(wall)
  if (check.getUTCMonth() !== +d[2]! - 1 || check.getUTCDate() !== +d[3]!) return null
  const offset = (at: number) => {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      .formatToParts(new Date(at)).map((p) => [p.type, p.value]))
    return Date.UTC(+parts.year!, +parts.month! - 1, +parts.day!, +parts.hour!, +parts.minute!) - at
  }
  // Two passes settle the offset across a daylight-saving change.
  let instant = wall - offset(wall)
  instant = wall - offset(instant)
  return new Date(instant).toISOString().replace('.000Z', 'Z')
}

/** An instant as academy-local date and time strings. */
export function zonedParts(iso: string, zone: string): { date: string; time: string } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(new Date(iso)).map((p) => [p.type, p.value]))
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` }
}

export type EditorOutcome = { ok: true } | { ok: false; message: string; uncertain: boolean; conflict: boolean }

const isUncertain = (error: APIError) =>
  error.kind === 'network' || error.kind === 'cancelled'
  || (error.kind === 'rejected' && (error.failure.status === 429 || error.failure.status >= 500 || error.failure.code === UNREADABLE_RESPONSE))

/**
 * One exam's preparation. A new exam is created on the first save with a client id kept until the create is
 * answered; later saves send the version read. Window and archive are managers' commands (the server decides).
 */
export class ExamEditorModel extends Model {
  state: LoadState = { kind: 'idle' }
  exam: Exam | null = null
  draft: ExamDraft
  saved: string
  busy: 'save' | 'window' | 'archive' | null = null
  private examId: string
  private created: boolean
  private keys = new Map<string, string>()
  private disposed = false
  private readonly context: AcademyContext
  private readonly deps: TeachingDeps
  private readonly yearId: string | null

  constructor(context: AcademyContext, deps: TeachingDeps, existing: { examId: string } | { yearId: string }) {
    super()
    this.context = context
    this.deps = deps
    this.created = 'examId' in existing
    this.examId = 'examId' in existing ? existing.examId : newKey()
    this.yearId = 'yearId' in existing ? existing.yearId : null
    this.draft = structuredClone(EMPTY_DRAFT)
    this.saved = JSON.stringify(draftBody(this.draft))
    if (!this.created) this.state = { kind: 'loaded' }
  }

  get id() { return this.examId }
  get isNew() { return !this.created }
  get dirty() { return JSON.stringify(draftBody(this.draft)) !== this.saved }
  get problems() { return draftProblems(this.draft) }
  /** Structure edits are refused once answers or marks exist; the target and timer once work starts. */
  get locked() { return { structure: !!this.exam?.structure_locked_at, target: !!this.exam?.work_started_at } }

  private live() { return !this.disposed && this.deps.isCurrent(this.context) }

  async load(): Promise<void> {
    if (!this.created) return
    this.state = { kind: 'loading' }
    this.changed()
    const result = await this.deps.api.get<Exam>(`api/v1/exams/${this.examId}`)
    if (!this.live()) return
    if (!result.ok) {
      const message = await failure(this.deps.owner, result.error)
      if (!this.live()) return
      this.state = message === null ? { kind: 'idle' } : { kind: 'failed', message }
      return this.changed()
    }
    this.apply(result.value)
    this.state = { kind: 'loaded' }
    this.changed()
  }

  private apply(exam: Exam) {
    this.exam = exam
    this.examId = exam.id
    this.draft = draftFromExam(exam)
    this.saved = JSON.stringify(draftBody(this.draft))
  }

  edit(change: (draft: ExamDraft) => ExamDraft) {
    this.draft = change(structuredClone(this.draft))
    this.changed()
  }

  private key(signature: string) {
    let key = this.keys.get(signature)
    if (!key) this.keys.set(signature, (key = newKey()))
    return key
  }

  private async outcome(error: APIError): Promise<EditorOutcome & { ok: false }> {
    if (isUncertain(error)) return { ok: false, message: "Couldn't confirm the change. Retry sends the same request.", uncertain: true, conflict: false }
    if (error.kind === 'rejected') {
      const fields = (error.failure.details as { fields?: { message?: string }[] } | undefined)?.fields
      return { ok: false, message: fields?.[0]?.message ?? error.failure.message, uncertain: false, conflict: error.failure.code === 'EXAM_CONFLICT' }
    }
    return { ok: false, message: (await failure(this.deps.owner, error)) ?? '', uncertain: false, conflict: false }
  }

  /** Creates the exam (first save) or saves preparation against the version read. */
  async save(): Promise<EditorOutcome | null> {
    if (this.busy || this.problems.length) return null
    const draft = draftBody(this.draft)
    this.busy = 'save'
    this.changed()
    const result = this.created
      ? await this.deps.api.patch<Exam>(`api/v1/exams/${this.examId}`, { expected_version: this.exam!.version, draft }, { structuredErrors: true, idempotencyKey: this.key(`save:${this.exam!.version}:${JSON.stringify(draft)}`) })
      : await this.deps.api.post<Exam>(`api/v1/academies/${this.context.academyId}/exams`, { exam_id: this.examId, academic_year_id: this.yearId, draft }, { structuredErrors: true })
    this.busy = null
    if (!this.live()) return null
    if (result.ok) {
      this.created = true
      this.keys.clear()
      this.apply(result.value)
      this.changed()
      examEvents.emit()
      return { ok: true }
    }
    const outcome = await this.outcome(result.error)
    this.changed()
    return outcome
  }

  /** Managers: sets (both instants) or clears (both null) the window against the version read. */
  async setWindow(opensAt: string | null, closesAt: string | null): Promise<EditorOutcome | null> {
    if (this.busy || !this.exam || this.dirty) return null
    const body = { expected_version: this.exam.version, opens_at: opensAt, closes_at: closesAt }
    return this.command('window', `api/v1/exams/${this.examId}/availability`, body)
  }

  async archive(): Promise<EditorOutcome | null> {
    if (this.busy || !this.exam) return null
    return this.command('archive', `api/v1/exams/${this.examId}/archive`, { expected_version: this.exam.version })
  }

  private async command(busy: 'window' | 'archive', path: string, body: Record<string, unknown>): Promise<EditorOutcome | null> {
    this.busy = busy
    this.changed()
    const signature = `${busy}:${JSON.stringify(body)}`
    const result = await this.deps.api.post<Exam>(path, body, { structuredErrors: true, idempotencyKey: this.key(signature) })
    this.busy = null
    if (!this.live()) return null
    if (result.ok) {
      this.keys.delete(signature)
      this.apply(result.value)
      this.changed()
      examEvents.emit()
      return { ok: true }
    }
    const outcome = await this.outcome(result.error)
    if (!outcome.uncertain) this.keys.delete(signature)
    this.changed()
    return outcome
  }

  dispose() { this.disposed = true }
}
