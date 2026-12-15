// Assignment preparation for the companion: the web assignment editor's draft as the API takes it (snake_case),
// local edits and the create/save/lifecycle commands. The server validates readiness, locks, roles and versions;
// these rules keep the draft well formed (stored ids kept, legacy parts sent unchanged) and the commands retry-safe.
import { newKey } from '../../../core/key.ts'
import type { AcademyContext } from '../../sessions/port.ts'
import type { TeachingDeps } from '../../teaching/models.ts'
import { DraftEditor } from '../exams/authoring.ts'

export type PartKind = 'online_questions' | 'answer_sheet' | 'file_upload'
export const PART_LABEL: Record<PartKind, string> = { online_questions: 'Online questions', answer_sheet: 'Answer sheet', file_upload: 'Essay' }

export interface AssignmentDoc {
  id: string
  academic_year_id: string
  title: string
  instructions: string
  audience: 'level' | 'program' | 'groups'
  level_id: string | null
  track_id: string | null
  group_ids: string[]
  due_at: string | null
  state: 'active' | 'closed' | 'archived' | string
  version: number
  year_open: boolean
  has_activity: boolean
  ready: boolean
  archived_at: string | null
  parts: {
    id: string; title: string; instructions: string; max_score: string; kind: PartKind | null; response_mode?: 'typed' | 'upload' | null; issues: string[]
    questions: { id: string; prompt: string; model_answer?: string; max_score: string; choices: { id: string; label: string; is_correct: boolean }[] }[]
  }[]
}

export type DraftChoice = { id?: string; label: string; is_correct: boolean }
export type DraftQuestion = { id?: string; key: string; prompt: string; model_answer: string; max_score: string; choices: DraftChoice[] }
export type DraftPart = { id?: string; key: string; title: string; instructions: string; kind: PartKind | null; response_mode?: 'typed' | 'upload'; max_score: string; questions: DraftQuestion[] }
export type AssignmentDraft = {
  title: string; instructions: string; audience: 'level' | 'program' | 'groups'; level_id: string | null; track_id: string | null; group_ids: string[]
  due_at: string | null; parts: DraftPart[]
}

const choicesFor = (kind: PartKind | null) => kind === 'online_questions' || kind === 'answer_sheet'

export const newQuestion = (kind: PartKind): DraftQuestion => ({
  key: newKey(), prompt: '', model_answer: '', max_score: '1', choices: choicesFor(kind) ? [{ label: '', is_correct: true }, { label: '', is_correct: false }] : [],
})
export const newPart = (kind: PartKind): DraftPart => ({
  key: newKey(), title: PART_LABEL[kind], instructions: '', kind, ...(kind === 'file_upload' ? { response_mode: 'upload' as const } : {}), max_score: '', questions: [newQuestion(kind)],
})

export const EMPTY_DRAFT = (): AssignmentDraft => ({
  title: '', instructions: '', audience: 'level', level_id: null, track_id: null, group_ids: [], due_at: null, parts: [newPart('answer_sheet')],
})

export function draftFromDoc(doc: AssignmentDoc): AssignmentDraft {
  return {
    title: doc.title, instructions: doc.instructions, audience: doc.audience, level_id: doc.level_id, track_id: doc.track_id, group_ids: doc.group_ids, due_at: doc.due_at,
    parts: doc.parts.map((p) => ({
      id: p.id, key: p.id, title: p.title, instructions: p.instructions, kind: p.kind, ...(p.response_mode ? { response_mode: p.response_mode } : {}), max_score: p.max_score,
      questions: p.questions.map((q) => ({ id: q.id, key: q.id, prompt: q.prompt, model_answer: q.model_answer ?? '', max_score: q.max_score, choices: q.choices.map((c) => ({ id: c.id, label: c.label, is_correct: c.is_correct })) })),
    })),
  }
}

/** The request draft: local keys dropped; a legacy (kind null) part sends its maximum and no questions. */
export function draftBody(draft: AssignmentDraft) {
  return {
    title: draft.title.trim(), instructions: draft.instructions, audience: draft.audience,
    level_id: draft.audience === 'groups' ? null : draft.level_id, track_id: draft.audience === 'program' ? draft.track_id : null,
    group_ids: draft.audience === 'groups' ? draft.group_ids : [], due_at: draft.due_at,
    parts: draft.parts.map((p) => ({
      ...(p.id ? { id: p.id } : {}), title: p.title.trim(), instructions: p.instructions, kind: p.kind,
      ...(p.response_mode ? { response_mode: p.response_mode } : {}), max_score: p.kind === null ? p.max_score : '',
      questions: p.kind === null ? [] : p.questions.map((q) => ({
        ...(q.id ? { id: q.id } : {}), prompt: q.prompt.trim(), max_score: q.max_score.trim(),
        ...(p.response_mode ? { model_answer: q.model_answer } : {}),
        choices: choicesFor(p.kind) ? q.choices.map((c) => ({ ...(c.id ? { id: c.id } : {}), label: c.label.trim(), is_correct: c.is_correct })) : [],
      })),
    })),
  }
}

/** The web's trust-boundary rules that stop a save; completeness (readiness) is the server's. */
export function draftProblems(draft: AssignmentDraft): string[] {
  const out: string[] = []
  if (!draft.title.trim()) out.push('Enter a title.')
  if (draft.audience === 'groups' && !draft.group_ids.length) out.push('Choose at least one group.')
  if (draft.audience !== 'groups' && !draft.level_id) out.push('Choose a grade.')
  if (draft.audience === 'program' && !draft.track_id) out.push('Choose a track.')
  if (!draft.parts.length) out.push('Add at least one part.')
  if (draft.parts.length > 50) out.push('An assignment has at most 50 parts.')
  if (draft.parts.some((p) => !p.title.trim())) out.push('Name every part.')
  const typed = draft.parts.filter((p) => p.kind !== null)
  if (typed.some((p) => p.questions.length > 100)) out.push('A part has at most 100 questions.')
  if (typed.some((p) => p.questions.some((q) => !/^\d{1,4}(\.\d{1,2})?$/.test(q.max_score.trim()) || Number(q.max_score) <= 0 || Number(q.max_score) > 1000))) {
    out.push('Enter a maximum above 0 and up to 1000, with at most two decimals.')
  }
  if (typed.some((p) => p.questions.some((q) => q.choices.filter((c) => c.is_correct).length > 1))) out.push('Choose a single correct answer.')
  return [...new Set(out)]
}

export type { EditorOutcome } from '../exams/authoring.ts'

const LIFECYCLE: Record<'close' | 'reopen' | 'archive', string> = { close: 'closed', reopen: 'active', archive: 'archived' }

/** One assignment's preparation (see DraftEditor): created on the first save, then versioned saves and managers' lifecycle. */
export class AssignmentEditorModel extends DraftEditor<AssignmentDoc, AssignmentDraft> {
  protected readonly noun = 'assignment'
  protected readonly conflictCode = 'ASSIGNMENT_CONFLICT'

  constructor(context: AcademyContext, deps: TeachingDeps, existing: { assignmentId: string } | { yearId: string }, onChanged: () => void = () => {}) {
    super(context, deps, 'assignmentId' in existing ? { id: existing.assignmentId } : existing, onChanged)
    this.init()
  }

  /** Structure and target lock once a recipient has activity or the assignment is closed (text stays for managers). */
  get structureLocked() { return !!this.doc?.has_activity || this.doc?.state === 'closed' }

  protected empty() { return EMPTY_DRAFT() }
  protected fromDoc(doc: AssignmentDoc) { return draftFromDoc(doc) }
  protected body(draft: AssignmentDraft) { return draftBody(draft) }
  protected problemsOf(draft: AssignmentDraft) { return draftProblems(draft) }
  protected docPath(id: string) { return `api/v1/assignments/${id}` }
  protected createPath() { return `api/v1/academies/${this.context.academyId}/assignments` }
  protected createBody(id: string, yearId: string | null, draft: Record<string, unknown>) { return { assignment_id: id, academic_year_id: yearId, draft } }

  /** Managers: close, reopen or archive against the version read (saved preparation only). */
  lifecycle(action: 'close' | 'reopen' | 'archive') {
    return this.command('state', `api/v1/assignments/${this.docId}/state`, { action }, (doc) => doc.state === LIFECYCLE[action])
  }
}
