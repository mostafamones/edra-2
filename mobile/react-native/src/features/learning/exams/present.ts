// Pure exam rules for the companion. The server decides permissions, windows, sources and announcement; these
// only label state, filter rows and shape what is sent.
import type { Exam, ExamPhase, ExamStudent, QuestionDetail } from './contract.ts'

export const PHASE_LABEL: Record<ExamPhase, string> = {
  preparing: 'Preparing', ready: 'Ready', scheduled: 'Scheduled', open: 'Open', headroom: 'Closing', closed: 'Closed', archived: 'Archived',
}

export type PhaseFilter = 'all' | 'open' | 'scheduled' | 'closed' | 'preparing' | 'archived'
export const PHASE_FILTERS: { key: PhaseFilter; title: string }[] = [
  { key: 'all', title: 'All' }, { key: 'open', title: 'Open' }, { key: 'scheduled', title: 'Scheduled' }, { key: 'closed', title: 'Closed' },
  { key: 'preparing', title: 'Preparing' }, { key: 'archived', title: 'Archived' },
]

export type WorkFilter = 'all' | 'not_received' | 'needs_marking' | 'marked' | 'unannounced'
export const WORK_FILTERS: { key: WorkFilter; title: string }[] = [
  { key: 'all', title: 'All' }, { key: 'not_received', title: 'Not received' }, { key: 'needs_marking', title: 'Needs marking' },
  { key: 'marked', title: 'Marked' }, { key: 'unannounced', title: 'Unannounced' },
]

export type WorkState = 'not_received' | 'physical_draft' | 'in_progress' | 'needs_marking' | 'ready' | 'correction' | 'announced'
export const WORK_LABEL: Record<WorkState, string> = {
  not_received: 'Not received', physical_draft: 'Physical draft', in_progress: 'In progress', needs_marking: 'Needs marking',
  ready: 'Not announced', correction: 'Correction pending', announced: 'Announced',
}

/** One student's work as the staff list shows it: accepted work first, then drafts and attempts. */
export function workState(s: ExamStudent): WorkState {
  if (s.submission) {
    if (!s.result || !s.result.complete) return 'needs_marking'
    if (s.publication_state === 'published') return 'announced'
    return s.publication_state === 'pending_correction' ? 'correction' : 'ready'
  }
  if (s.attempt && !s.attempt.finalized_at && !s.attempt.superseded) return 'in_progress'
  return s.physical_draft ? 'physical_draft' : 'not_received'
}

export function matchesWork(s: ExamStudent, filter: WorkFilter): boolean {
  const state = workState(s)
  switch (filter) {
    case 'all': return true
    case 'not_received': return state === 'not_received' || state === 'physical_draft' || state === 'in_progress'
    case 'needs_marking': return state === 'needs_marking'
    case 'marked': return state === 'ready' || state === 'correction' || state === 'announced'
    case 'unannounced': return state === 'ready' || state === 'correction'
  }
}

/** Complete, saved and not yet official (or a pending correction): what Announce may submit. */
export const announceable = (s: ExamStudent) => {
  const state = workState(s)
  return state === 'ready' || state === 'correction'
}

export function filterStudents(students: readonly ExamStudent[], filter: WorkFilter, search: string) {
  const q = search.trim().toLocaleLowerCase()
  return students.filter((s) => matchesWork(s, filter)
    && (!q || s.full_name.toLocaleLowerCase().includes(q) || (s.student_code ?? '').toLocaleLowerCase() === q))
}

/** An exact decimal string without trailing zeros. */
export const decimal = (value: string) => (/^\d+(\.\d+)?$/.test(value) ? value.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '') : value)

export function scoreLine(s: ExamStudent): string {
  if (s.result) return `${decimal(s.result.total)} / ${decimal(s.result.max_score)}${s.result.complete ? '' : ` · ${s.result.marked}/${s.result.required} marked`}`
  return '—'
}

export const choiceLetter = (index: number) => String.fromCharCode(65 + (index % 26))

/** A Written Work mark as entered: blank clears, otherwise 0..max with at most two decimals (the server rechecks). */
export function markProblem(value: string, max: string): string | null {
  const v = value.trim()
  if (!v) return null
  if (!/^\d{1,5}(\.\d{1,2})?$/.test(v)) return 'Use a number with at most two decimals.'
  return Number(v) > Number(max) ? `At most ${decimal(max)}.` : null
}

/** Physical answer entry: question id → choice id, null for an explicit blank; absent means not entered. */
export type PhysicalEntry = ReadonlyMap<string, string | null>

export function physicalFrom(questions: readonly QuestionDetail[]): Map<string, string | null> {
  const entry = new Map<string, string | null>()
  for (const q of questions) if (q.kind === 'question_sheet' && q.physical_answer) entry.set(q.question_id, q.physical_answer.choice_id)
  return entry
}

export function marksFrom(questions: readonly QuestionDetail[]): Map<string, string> {
  return new Map(questions.filter((q) => q.kind === 'written_work').map((q) => [q.question_id, q.mark ?? '']))
}

/** The whole physical draft in exam order (entered questions only; excluded ones are skipped). */
export function physicalBody(exam: Exam, entry: PhysicalEntry) {
  return exam.parts.filter((p) => p.kind === 'question_sheet').flatMap((p) => p.questions)
    .filter((q) => !q.excluded && entry.has(q.id)).map((q) => ({ question_id: q.id, choice_id: entry.get(q.id) ?? null }))
}

/** Changed marks only (null clears), in exam order. */
export function marksBody(exam: Exam, marks: ReadonlyMap<string, string>, saved: ReadonlyMap<string, string>) {
  return exam.parts.filter((p) => p.kind === 'written_work').flatMap((p) => p.questions)
    .filter((q) => !q.excluded && (marks.get(q.id) ?? '') !== (saved.get(q.id) ?? ''))
    .map((q) => ({ question_id: q.id, score: (marks.get(q.id) ?? '').trim() || null }))
}

/** Physical answers can be entered until work is accepted (from either source); the server decides window and eligibility. */
export const physicalEditable = (s: ExamStudent) => !s.submission
