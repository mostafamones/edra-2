// Wire types for the Teaching bearer reads and schedule commands (web/docs/api/sessions-attendance.openapi.yaml),
// kept in the server's snake_case like `sessions/contract.ts`. Only the fields Teaching reads.
import type { ArtworkFields } from '../../design/artwork/resolve.ts'
import type { LiveSession } from '../sessions/contract.ts'

export interface GroupMeeting {
  schedule_id: string
  schedule_title: string
  /** Recurring: ISO weekday (1 = Monday); one-off: null. */
  weekday: number | null
  occurs_on: string | null
  starts_at: string
  ends_at: string
}

export interface Group {
  id: string
  name: string
  level_id: string
  level_name: string
  track_id: string | null
  track_name: string | null
  /** Null when unlimited. */
  capacity: number | null
  active_students: number
  meetings: GroupMeeting[]
  /** Absent on older servers. */
  notes?: string | null
  archived_at?: string | null
  /** The edit version (`expected_updated_at`); absent on older servers, which can't take edits. */
  updated_at?: string
}

/** Group create/edit body. */
export interface GroupInput {
  name: string
  level_id: string
  track_id: string | null
  capacity: number | null
  notes: string | null
}

/** A student directory row (students OpenAPI), without contacts. */
export interface StudentRow {
  id: string
  full_name: string
  level_id: string
  level_name: string
  track_id: string | null
  track_name: string | null
  primary_group_id: string | null
  group_name: string | null
  participation_type: string
  archived_at: string | null
  version: number
}

export interface StudentPage {
  academic_year_id: string | null
  total: number
  page: number
  size: number
  students: StudentRow[]
}

export type GroupChangeProblem = 'missing' | 'stale' | 'archived' | 'incompatible'

/** POST /students/group-preview: fresh placement of each selected record and what blocks the change. */
export interface GroupChangePreview {
  destination: { id: string; name: string; level_name: string; track_name: string | null } | null
  rows: {
    id: string
    full_name: string | null
    current_group_name: string | null
    version: number | null
    archived: boolean
    problem: GroupChangeProblem | null
    changes: boolean
  }[]
  changed: number
  unchanged: number
  problems: Record<GroupChangeProblem, number>
}

export interface Level {
  id: string
  name: string
  sort_order: number
}

export interface GroupsPage {
  academic_year: { id: string; start_year: number } | null
  levels: Level[]
  tracks: { id: string; level_id: string; name: string }[]
  groups: Group[]
  can_manage: boolean
}

export interface GroupStudent {
  /** Annual record id. */
  id: string
  name: string
  code: string | null
  participation_type: string
}

export interface GroupDetail {
  group: Group
  students: GroupStudent[]
}

/** A `state=ended` history row. */
export interface PastSession extends Omit<LiveSession, 'state'> {
  state: 'ended'
  ended_at: string
  ended_by_name: string | null
  end_reason: 'manual' | 'auto'
  session_archived_at: string | null
  session_archived_by_name: string | null
  /** Present or late on the current sheet; null on an older server. */
  attended_count: number | null
  /** Attendance finalization state; null or absent before the History publication migration. */
  publication?: HistoryPublication | null
  /** How many times attendance was finalized. */
  publication_count?: number | null
}

/** The attendance sheet's finalization state, as the web reports it. */
export type HistoryPublication = 'unpublished' | 'published' | 'pending_corrections'

export interface PastSessionsPage {
  sessions: PastSession[]
  next_cursor: string | null
}

export type HistoryArchive = 'active' | 'archived' | 'all'

export interface TaughtLessons {
  revision: number
  lock_reason: 'archived' | 'year_closed' | 'finalized' | null
  /** `artwork`/`artwork_color` are optional: current servers omit them and the row shows the lesson glyph. */
  items: ({ lesson_id: string; revision: number; title: string } & ArtworkFields)[]
}

/** The body of a schedule create or edit (`ScheduleInput`). Times are `HH:mm`. */
export interface ScheduleInput {
  title: string
  kind: 'recurring' | 'one_off'
  audience: 'group' | 'level' | 'program'
  group_id: string | null
  level_id: string | null
  track_id: string | null
  mandatory: boolean
  location: string | null
  slots: { weekday: number; starts_at: string; ends_at: string }[]
  meetings: { date: string; starts_at: string; ends_at: string }[]
}
