// The one assessment structure the screens render. Assignments and exams each implement it over their own API,
// so the workspace (Students, Scan, filters, selection, announcement) and the marking sheet look and work the same.
import type { CorrectionModel } from '../learning/corrections.ts'
import type { NoteRecord } from '../records/contract.ts'
import type { AssignmentDetail, Question, StudentWork } from './api.ts'
import type { Entry, Mode, Quick, SaveState, Total, WorkState } from './marking.ts'
import type { AnnounceState, Filter, ListState, Origin, Sort } from './workspace.ts'

type Observed = Readonly<{ subscribe: (listener: () => void) => () => void; getVersion: () => number }>

export type AnnouncementView = Readonly<{ id: string; students: readonly StudentWork[]; state: AnnounceState }>

export type DetailTone = 'neutral' | 'good' | 'info' | 'warn' | 'bad'

export type WorkspaceStat = Readonly<{
  label: string
  value: string
  tone?: DetailTone
}>

export type WorkspaceProgress = Readonly<{
  label: string
  segments: ReadonlyArray<Readonly<{ key: string; share: number; tone: DetailTone }>>
}>

/** Small scannable details about the assessment shown above the student list. */
export type WorkspaceDetails = Readonly<{
  kind: 'assignment' | 'exam'
  status: Readonly<{ label: string; tone: DetailTone }>
  meta: ReadonlyArray<Readonly<{ text: string; tone?: DetailTone }>>
  stats: readonly WorkspaceStat[]
  progress?: WorkspaceProgress | null
}>

/** A deliberate change of the student's work (assignment work status, exam confirmation). */
export type WorkChoice = Readonly<{ status: string; title: string; disabled: boolean }>

/** One student's marking draft, as the marking sheet uses it. */
export interface MarkingSurface extends Observed {
  readonly assignment: Pick<AssignmentDetail, 'maxScore' | 'parts'>
  readonly student: StudentWork
  readonly partId: string
  readonly part: AssignmentDetail['parts'][number] | undefined
  readonly mode: Mode
  readonly modes: Mode[]
  readonly questions: readonly Question[]
  readonly pageQuestions: readonly Question[]
  readonly page: number
  readonly pageCount: number
  readonly questionIndex: number
  readonly currentQuestion: Question | undefined
  readonly enteredCount: number
  readonly draftWrittenTotal: string | null
  readonly total: Total
  readonly needsRemark: boolean
  readonly feedback: string
  readonly canEdit: boolean
  /** Feedback is saved with marks; an exam takes it only on accepted work. */
  readonly canEditFeedback: boolean
  readonly saveState: SaveState
  readonly workState: WorkState
  readonly workTitle: string
  readonly workOptions: readonly WorkChoice[]
  readonly canRecordWork: boolean
  readonly isBusy: boolean
  readonly isUncertain: boolean
  readonly isWorkUncertain: boolean
  readonly hasChanges: boolean
  readonly problems: string[]
  readonly replacements: string[]
  readonly canRequestSave: boolean
  readonly needsReplaceConfirmation: boolean
  readonly needsLeaveConfirmation: boolean
  readonly canDismiss: boolean
  /** A saved announcement of this student's result from the sheet (exams), or null. */
  readonly announceSelf: Readonly<{ title: string; message: string; busy: boolean; run: () => Promise<void> }> | null
  partScore(partId: string): string | null
  selectPart(id: string): void
  selectMode(mode: Mode): void
  goToPage(page: number): void
  goToQuestion(index: number): void
  entry(questionId: string): Entry
  setEntry(questionId: string, value: Entry): void
  setTotal(value: Total): void
  setFeedback(text: string): void
  quickValue(quick: Quick): string | null
  applyQuick(quick: Quick): void
  save(): Promise<boolean>
  recordWork(status: string): Promise<boolean>
  retryWork(): Promise<boolean>
  useLatest(): void
  reapply(): void
  discard(): void
  resumed(): Promise<void>
}

/** One assessment's workspace, as the workspace screen uses it. */
export interface WorkspaceSurface extends Observed {
  readonly title: string
  readonly maxScore: string | null
  /** Small summary details about the assessment shown above the students, or null while loading. */
  readonly details: WorkspaceDetails | null
  /** Read-only or closed state shown above the list, or null. */
  readonly accessStatus: string | null
  readonly noteRecord: NoteRecord
  readonly state: ListState
  readonly listState: ListState
  readonly students: readonly StudentWork[]
  readonly total: number
  readonly hasMore: boolean
  readonly isLoadingMore: boolean
  readonly loadMoreError: string | null
  readonly filter: Filter
  readonly sort: Sort
  readonly canSortFully: boolean
  readonly search: string
  readonly canAnnounce: boolean
  readonly isSelecting: boolean
  readonly selection: ReadonlySet<string>
  readonly announcement: AnnouncementView | null
  readonly marking: MarkingSurface | null
  readonly scanAvailable: boolean
  readonly isLookingUp: boolean
  readonly lookupError: string | null
  readonly notice: string | null
  readonly corrections: CorrectionModel | null
  /** The row's status label (Not received, Needs marking, Marked, Announced…). */
  status(student: StudentWork): string
  load(): Promise<boolean>
  cancel(): void
  reloadStudents(): Promise<void>
  loadMore(): Promise<void>
  resumed(): Promise<void>
  setFilter(filter: Filter): Promise<void>
  setSort(sort: Sort): Promise<void>
  setSearch(text: string): Promise<void>
  setSelecting(on: boolean): void
  startSelecting(student: StudentWork): void
  toggleSelected(student: StudentWork): void
  reviewSelection(): Promise<void>
  closeAnnouncement(): void
  announce(): Promise<void>
  announceBlocker(student: StudentWork): string | null
  open(student: StudentWork, origin: Origin): void
  closeMarking(): void
  scanned(codes: readonly string[]): Promise<boolean> | null
  dismissLookupError(): void
  dismissNotice(): void
}
