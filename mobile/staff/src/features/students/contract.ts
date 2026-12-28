// Wire types for the staff student records API (web/docs/api/students.openapi.yaml) and the learning access API
// (learning.openapi.yaml). Snake case as served; only the fields the companion reads.

export type Participation = 'in_person' | 'online_only'
export type OnlineAccount = 'not_connected' | 'connected' | 'suspended'
export type RecordStatus = 'active' | 'archived' | 'all'
export type AccessFilter = 'suspended' | 'has_access'

/** A directory row (no contacts). */
export interface DirectoryRow {
  id: string
  full_name: string
  /** +201XXXXXXXXX; absent from servers before the list sent phones. */
  student_phone?: string
  parent_phone?: string
  level_id: string
  level_name: string
  track_id: string | null
  track_name: string | null
  primary_group_id: string | null
  group_name: string | null
  participation_type: Participation
  archived_at: string | null
  version: number
  online_account?: OnlineAccount
  manually_suspended?: boolean
  suspension_revision?: number
  /** The academy's student labels on this record (catalog ids). */
  label_ids?: string[]
  /** The web's academic standing from announced results; null before any result. */
  standing?: Standing | null
}

export type StandingTier = 'A+' | 'A' | 'B' | 'C' | 'D' | 'F'
export type StandingTrend = 'up_fast' | 'up' | 'steady' | 'down' | 'down_fast'

/** A tier once 4 results are announced (null while in progress) and its trend, as the web's standing badge. */
export interface Standing {
  tier: StandingTier | null
  previous_tier: StandingTier | null
  trend: StandingTrend
  score: number | null
  previous_score: number | null
  result_count: number
}

export interface DirectoryPage {
  academic_year_id: string | null
  total: number
  year_total?: number
  page: number
  size: number
  students: DirectoryRow[]
}

/** Presentation hints only; every command is rechecked by the server. */
export interface RecordActions {
  edit_contact: boolean
  edit_placement: boolean
  archive: boolean
  change_group: boolean
  suspend: boolean
  preview_parent_report: boolean
  manage_parent_report_link: boolean
}

/** GET /students/{recordId}: one annual record with contacts. */
export interface StudentRecord {
  id: string
  full_name: string
  student_phone: string
  parent_phone: string
  academic_year: { id: string; start_year: number; closed: boolean }
  level_id: string
  level_name: string
  track_id: string | null
  track_name: string | null
  primary_group_id: string | null
  group_name: string | null
  participation_type: Participation
  archived_at: string | null
  version: number
  student_codes: { enabled: boolean; code: string | null }
  online_account: OnlineAccount
  manually_suspended: boolean
  suspension_revision: number
  latest_suspension_change: { action: string; reason: string | null; at: string; actor_name: string | null } | null
  actions: RecordActions
}

/** The record create/edit body (`StudentInput`). */
export interface StudentInput {
  academic_year_id: string
  full_name: string
  student_phone: string
  parent_phone: string
  level_id: string
  track_id: string | null
  primary_group_id: string | null
  participation_type: Participation
}

export type ReportStatus = 'present' | 'late' | 'absent' | 'excused'

export interface ReportResult {
  type: 'assignment' | 'exam'
  id: string
  title: string
  score: number
  max_score: number
  percent: number
  announced_at: string
  updated_at: string
  corrected: boolean
  previous_score: number | null
}

export interface ReportAttendanceRow {
  session_id: string
  title: string
  started_at: string
  status: ReportStatus
  mandatory: boolean
  recovered: boolean
}

export type ReportActivity =
  | { kind: 'attendance'; at: string; id: string; title: string; date: string; status: ReportStatus; mandatory: boolean }
  | { kind: 'recovery'; at: string; id: string; title: string; date: string; lessons: number }
  | (ReportResult & { kind: 'result'; at: string })

/** GET /students/{recordId}/parent-report: the parent-facing projection the staff profile is built from. */
export interface ParentReport {
  student: { name: string; participation: Participation }
  academy: { name: string; icon: string }
  year: { start_year: number; closed: boolean }
  latest: ReportActivity[]
  attendance: {
    present: number
    late: number
    absent: number
    excused: number
    rate: number | null
    recoveries: number
    weeks: { week_start: string; attended: number; absent: number }[]
    history: ReportAttendanceRow[]
  } | null
  results: ReportResult[]
  learning: {
    total: number
    completed: number
    lessons: { id: string; title: string | null; access: LessonAccessStatus; completed_items: number; total_items: number }[]
  }
}

export interface ReportLink {
  available: boolean
  link: { url: string; created_at: string } | null
}

export type LessonAccessStatus = 'locked' | 'active' | 'expired' | 'revoked'

export interface LessonAccessState {
  status: LessonAccessStatus
  expires_at: string | null
  grant_id: string | null
}

/** GET /students/{recordId}/learning: lessons in the record's scope with access and progress. */
export interface LearningPage {
  offset: number
  total: number
  started: number
  completed: number
  lessons: { id: string; title: string; access: LessonAccessState; progress: { completed: number; total: number } | null }[]
}

/**
 * GET /students/{recordId}/assessments?offset=: the staff assessment history. Private marking (`score`/`maximum`,
 * `complete`) and the announced result (`publication`) are separate; `pending_correction` means they differ.
 */
export interface AssessmentHistoryPage {
  offset: number
  total: number
  /** First page only: the year's counts (to mark, to announce, announced). Absent from older servers. */
  counts?: { mark: number; announce: number; announced: number } | null
  /** First page only: every item that needs action this year, marking first. Absent from older servers. */
  needs_action?: AssessmentHistoryItem[] | null
  items: AssessmentHistoryItem[]
}
export interface AssessmentHistoryItem {
  id: string
  title: string
  kind: 'assignment' | 'exam'
  work: string | null
  complete: boolean
  score: string | null
  maximum: string | null
  publication_state: string | null
  publication: { total: string; max_score?: string; published_at: string } | null
  /** What the instructor has to do: mark submitted work, or announce a complete result / a correction. */
  action?: 'mark' | 'announce' | null
  /** The assignment recipient / exam work version a publication sends as `expected_version`. */
  version?: number | null
  /** Exams: the scoring revision a publication sends as `expected_scoring_revision`. */
  scoring_revision?: number | null
}

/** GET /lessons/{lessonId}/access?q=: one page of eligible students. */
export interface LessonAccessPage {
  records: { id: string; name: string; connected: boolean; suspended: boolean; access: LessonAccessState }[]
  records_has_more: boolean
  default_days: number
  published_revision: number
  can_issue: boolean
  manager: boolean
}

export interface AccessEvent {
  id: string
  kind: string
  issued_at: string
  starts_at: string
  expires_at: string
  previous_expiry: string | null
  revoked_at: string | null
  reason: string | null
}

/** A catalog label (`GET /academies/{id}/labels?domain=`); `color` is a web palette key. */
export interface Label {
  id: string
  name: string
  color: string
}
