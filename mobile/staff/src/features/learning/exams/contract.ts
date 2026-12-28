// The staff exams API (web/docs/api/exams.openapi.yaml), snake_case as sent. Scores are exact decimal strings.

export type ExamPhase = 'preparing' | 'ready' | 'scheduled' | 'open' | 'headroom' | 'closed' | 'archived'
export type PublicationState = 'unpublished' | 'published' | 'pending_correction'

export interface ExamSummary {
  id: string
  title: string
  time_limit_minutes: number | null
  opens_at: string | null
  closes_at: string | null
  actual_closes_at: string | null
  max_score: string
  effective_max_score: string
  question_count: number
  phase: ExamPhase
  submitted: number
  in_progress: number
  announced: number
  processing_pending: boolean
}

export interface ExamPage {
  total: number
  server_now: string
  exams: ExamSummary[]
}

export interface ExamChoice { id: string; position: number; label: string; is_correct: boolean }
export interface ExamQuestion {
  id: string
  position: number
  number: number
  prompt: string
  model_answer: string
  max_score: string
  excluded: boolean
  choices: ExamChoice[]
}
export interface ExamPart { id: string; position: number; title: string; instructions: string; kind: 'question_sheet' | 'written_work'; questions: ExamQuestion[] }

export interface Exam {
  id: string
  academic_year_id: string
  title: string
  instructions: string
  solution_notes: string
  audience: 'level' | 'program' | 'groups' | null
  level_id: string | null
  track_id: string | null
  group_ids: string[]
  time_limit_minutes: number | null
  work_started_at: string | null
  structure_locked_at: string | null
  issues: { scope: 'exam' | 'part' | 'question'; id: string; issue: string }[]
  phase: ExamPhase
  version: number
  scoring_revision: number
  year_open: boolean
  ready: boolean
  archived_at: string | null
  opens_at: string | null
  closes_at: string | null
  actual_closes_at: string | null
  max_score: string
  effective_max_score: string
  question_count: number
  fully_automatic: boolean
  counts: { eligible: number; started: number; in_progress: number; submitted: number; announced: number }
  parts: ExamPart[]
  /**
   * Bearer detail read: what the caller may do now (absent on command answers). Older servers send `correct` only;
   * a missing `mark`, `record_work` or `announce` leaves the decision to the server, as before.
   */
  actions?: { correct: boolean; mark?: boolean; record_work?: boolean; announce?: boolean }
  /** The academy issues student codes (code entry and scanning); absent on older servers. */
  student_codes_enabled?: boolean
}

export interface ExamStudent {
  annual_student_record_id: string
  full_name: string
  archived: boolean
  group_name: string | null
  student_code: string | null
  eligible: boolean
  version: number
  attempt: { started_at: string; deadline_at: string; departure_count: number; finalized_at: string | null; superseded: boolean } | null
  physical_draft: { version: number; updated_at: string; answered: number } | null
  submission: { id: string; source: 'online' | 'physical'; reason: string; submitted_at: string; scoring_revision: number } | null
  result: { complete: boolean; total: string; max_score: string; marked: number; required: number } | null
  feedback: string
  publication: { revision: number; total: string; max_score: string; scoring_revision: number; automatic: boolean; published_at: string } | null
  publication_state: PublicationState
}

export interface QuestionDetail {
  question_id: string
  number: number
  kind: 'question_sheet' | 'written_work'
  max_score: string
  excluded: boolean
  online_answer: { choice_id: string | null; text_answer: string | null } | null
  physical_answer: { choice_id: string | null } | null
  submitted_answer: { choice_id: string | null; text_answer: string | null } | null
  mark: string | null
  score: string | null
}

export interface StudentDetail {
  student: ExamStudent
  detail: { questions: QuestionDetail[]; departures: unknown[]; publications: unknown[] }
}

/** A student command answer (saved or confirmed). */
export interface StudentCommandAnswer { outcome: 'saved' | 'confirmed'; student: ExamStudent; replayed: boolean }
export interface AnnounceAnswer { outcome: 'published'; replayed: boolean; results: { annual_student_record_id: string; outcome: string; revision: number }[] }
