// Screen wording and derived display state, kept out of the TSX so it is testable with node --test.
import { isWrittenWork, type Actions, type AssignmentDetail, type Part, type StudentWork } from './api.ts'
import type { Mode } from './marking.ts'
import type { Pane, Tab } from './platform.ts'
import { displayScore } from './score.ts'
import type { AnnouncementView, DetailTone, WorkspaceDetails, WorkspaceProgress, WorkspaceStat } from './surface.ts'
import type { AnnounceState, Filter } from './workspace.ts'

export const SEARCH_PROMPT = 'Search students in this assessment...'

/** Overdue only while still active; the due date is advisory. */
export const isOverdue = (dueAt: string | null, state: string, now: number): boolean =>
  dueAt !== null && state === 'active' && Date.parse(dueAt) < now

/** Short date for assessment timing labels (e.g. "28 Nov"), matching the Assessments list. */
export const shortAssessmentDay = (iso: string): string =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })

export type CohortCounts = Readonly<{ total: number; marked?: number; announced?: number }>

/** Small scannable details about an assignment for the top of its marking workspace. */
export function assignmentDetails(detail: AssignmentDetail, cohort: CohortCounts | null, now = Date.now()): WorkspaceDetails {
  const status: { label: string; tone: DetailTone } =
    detail.state === 'active'
      ? { label: 'Active', tone: 'good' }
      : detail.state === 'closed'
        ? { label: 'Closed', tone: 'neutral' }
        : detail.state === 'archived'
          ? { label: 'Archived', tone: 'neutral' }
          : { label: detail.state, tone: 'neutral' }

  const meta: Array<{ text: string; tone?: DetailTone }> = []
  if (detail.dueAt !== null) {
    meta.push({ text: `Due ${shortAssessmentDay(detail.dueAt)}`, tone: isOverdue(detail.dueAt, detail.state, now) ? 'bad' : 'neutral' })
  } else if (detail.state === 'active') {
    meta.push({ text: 'No due date', tone: 'neutral' })
  }

  const studentCount = detail.recipientCount ?? cohort?.total ?? null
  const stats: WorkspaceStat[] = []
  if (studentCount !== null) stats.push({ label: studentCount === 1 ? 'Student' : 'Students', value: String(studentCount) })
  stats.push({ label: 'Marks', value: displayScore(detail.maxScore) })
  if (detail.parts.length > 1) {
    stats.push({ label: 'Parts', value: String(detail.parts.length) })
  }

  let progress: WorkspaceProgress | null = null
  if (cohort && cohort.total > 0 && cohort.marked !== undefined) {
    const announced = Math.min(cohort.total, cohort.announced ?? 0)
    const marked = Math.min(cohort.total, Math.max(announced, cohort.marked))
    const unannounced = Math.max(0, marked - announced)
    const segments: Array<{ key: string; share: number; tone: DetailTone }> = []
    if (announced > 0) segments.push({ key: 'announced', share: announced / cohort.total, tone: 'good' })
    if (unannounced > 0) segments.push({ key: 'marked', share: unannounced / cohort.total, tone: 'warn' })
    progress = {
      label: announced > 0 ? `${marked} of ${cohort.total} marked · ${announced} announced` : `${marked} of ${cohort.total} marked`,
      segments,
    }
  }

  return { kind: 'assignment', status, meta, stats, progress }
}

export function accessStatus(actions: Actions, detailState: string | undefined): string | null {
  if (!actions.mark) return detailState === 'archived' ? 'Archived · read-only' : 'Read-only'
  if (!actions.recordWork) return 'Closed · received work only'
  return null
}

export type Tone = 'green' | 'orange' | 'secondary'
export function statusTone(status: string): Tone {
  if (status === 'Announced') return 'green'
  return status === 'Marked' || status === 'Correction pending' ? 'orange' : 'secondary'
}

export const studentsEmptyTitle = (search: string, filter: Filter): string =>
  search === '' && filter === 'all' ? 'No students' : 'No matching students'

/** A workspace row read as one element: name, code when shown, score and status (the row shows no group). */
export const studentRowLabel = (s: StudentWork, max: string | null | undefined, status: string): string =>
  [s.fullName, s.studentCode, `${displayScore(s.total)} of ${displayScore(max)}`, status].filter((v) => v !== null).join(', ')

/** Students, Scan (codes usable, not selecting), then the search tab, which is the confirm button while selecting. */
export function workspaceTabs(scanAvailable: boolean, selecting: boolean, hasSearchTab: boolean): Tab[] {
  const tabs: Tab[] = [{ pane: 'students', title: 'Students', icon: 'users' }]
  if (scanAvailable && !selecting) tabs.push({ pane: 'scan', title: 'Scan', icon: 'scan' })
  if (hasSearchTab) {
    tabs.push(selecting ? { pane: 'search', title: 'Announce selected', icon: 'tick-02', search: true } : { pane: 'search', title: 'Search', icon: 'search-01', search: true })
  }
  return tabs
}

/** A tab tap: the search tab while selecting reviews the selection instead of switching. */
export const tabAction = (pane: Pane, selecting: boolean): 'review' | 'switch' => (pane === 'search' && selecting ? 'review' : 'switch')

// MARK: - Announce

export const countLabel = (count: number): string => (count === 1 ? '1 student' : `${count} students`)

export function announceStatus(state: AnnounceState): string | null {
  return state.status === 'reviewing' || state.status === 'sending' ? null : state.message
}

/** Every announcement is reviewed in the sheet first, even for one student. */
export const showsAnnounceSheet = (announcement: AnnouncementView | null): boolean => announcement !== null

/** Nothing more to send: only Close remains. */
export const announceDone = (state: AnnounceState): boolean => state.status === 'rejected' || state.status === 'failed'

export const rejection = (announcement: Pick<AnnouncementView, 'state'>, student: StudentWork): string | null =>
  announcement.state.status === 'rejected' ? (announcement.state.reasons[student.id] ?? null) : null

// MARK: - Marking

export function questionRange(page: number, pageSize: number, shown: number, count: number): string {
  const first = page * pageSize
  return `Questions ${first + 1}–${first + shown} of ${count}`
}

export function enteredText(entered: number, count: number, draftWrittenTotal: string | null, partMax: string | undefined): string {
  const text = `${entered} of ${count} entered`
  return draftWrittenTotal === null ? text : `${text} · ${draftWrittenTotal} / ${displayScore(partMax)}`
}

/** The shortcut chips show above the keyboard for Fast mark and Written Work questions. */
export const showsQuickBar = (focused: boolean, mode: Mode, part: Part | undefined): boolean =>
  focused && (mode === 'fast' || (isWrittenWork(part) && mode === 'byQuestion'))

export const leaveTitle = (name: string): string => `Save changes for ${name}?`
export const replaceMessage = (titles: readonly string[]): string => `Saving replaces the saved ${titles.join(', ')} marks entered the other way.`

/** `#RRGGBB` at `alpha` as `rgba()` (the marking quick bar's fade into the page canvas); other colors pass through. */
export function translucent(hex: string, alpha: number) {
  const match = /^#([0-9a-f]{6})$/i.exec(hex)
  if (!match) return hex
  const n = parseInt(match[1]!, 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`
}
