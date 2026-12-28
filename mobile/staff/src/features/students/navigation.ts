import type { AssignmentRouteSummary } from '../assignments/workspace.ts'
import { Model } from '../sessions/port.ts'

export type StudentRef = Readonly<{ id: string; name: string }>

export type StudentRoute =
  | Readonly<{ key: string; kind: 'profile'; student: StudentRef }>
  /** Add (no record) or edit a record. */
  | Readonly<{ key: string; kind: 'form'; recordId: string | null }>
  /** The academy's coupons (types and batches), from the Students menu; not tied to a student. */
  | Readonly<{ key: string; kind: 'coupons' }>
  | Readonly<{ key: string; kind: 'couponBatch'; batch: CouponBatchRef }>
  /** One of a student's exams, opened from their profile on this stack so Back returns to the profile. */
  | Readonly<{ key: string; kind: 'examStudent'; examId: string; recordId: string; title: string }>
  /** One of a student's assignments: the marking workspace, presented over the profile. */
  | Readonly<{ key: string; kind: 'assignment'; assignment: AssignmentRouteSummary }>

/** A batch's type name and the prefix its codes were issued with (kept whole; the title is derived). */
export type CouponBatchRef = Readonly<{
  id: string; typeName: string; prefix: string
  /** The type's resolved palette color, for the batch header. */
  color?: import('../coupons/contract.ts').CouponColor
  /** The batch row's details when opened from the list (absent when opened from a copied code). */
  quantity?: number; createdAt?: string; createdBy?: string | null
  /** A coupon to open as soon as the batch loads (the last copied code). */
  focus?: string
}>
export type CouponRoute = Extract<StudentRoute, { kind: 'coupons' | 'couponBatch' }>

export const isCouponRoute = (route: StudentRoute): route is CouponRoute => route.kind === 'coupons' || route.kind === 'couponBatch'

/**
 * Marking routes presented full screen over the profile (an exam student's marking, an assignment workspace). The
 * shell's navigation steps aside for them, as it does for the Learning tab's workspace.
 */
export const isFullScreenStudentRoute = (route: StudentRoute): boolean => route.kind === 'assignment' || route.kind === 'examStudent'

const RECENT = 12

/**
 * The Students tab's stack and its "Recently viewed" row for one academy selection (made again per selection, so
 * neither carries to another academy). Recents are the profiles opened in this session only; nothing is stored.
 */
export class StudentsNavigator extends Model {
  path: readonly StudentRoute[] = []
  recent: readonly StudentRef[] = []
  /**
   * Select mode and its chosen records, a model of their own: a selection tap must not re-render the app shell,
   * which follows this navigator's version.
   */
  readonly selection = new StudentSelection()
  private next = 0

  /**
   * The navigator for a newly selected academy. Academy-level pages (Coupons) stay open with the same route key, so
   * the native stack keeps the page without a transition; record pages (profiles, forms, batches) and recents close.
   */
  static continuing(previous: StudentsNavigator | null): StudentsNavigator {
    const next = new StudentsNavigator()
    if (!previous) return next
    next.path = previous.path.filter((route) => route.kind === 'coupons')
    next.next = previous.next
    return next
  }

  openProfile(student: StudentRef) {
    this.path = [...this.path, { key: `profile:${student.id}:${++this.next}`, kind: 'profile', student }]
    this.viewed(student)
  }

  openForm(recordId: string | null) {
    this.path = [...this.path, { key: `form:${recordId ?? 'new'}:${++this.next}`, kind: 'form', recordId }]
    this.changed()
  }

  /** Opens Coupons on top of the stack, or returns to it when it is already open. */
  openCoupons() {
    const at = this.path.findIndex((r) => r.kind === 'coupons')
    this.path = at >= 0 ? this.path.slice(0, at + 1) : [...this.path, { key: `coupons:${++this.next}`, kind: 'coupons' }]
    this.changed()
  }

  openCouponBatch(batch: CouponBatchRef) {
    this.path = [...this.path, { key: `couponBatch:${batch.id}:${++this.next}`, kind: 'couponBatch', batch }]
    this.changed()
  }

  /** A student's exam marking, on top of their profile. */
  openExamStudent(examId: string, recordId: string, title: string) {
    this.path = [...this.path, { key: `examStudent:${examId}:${recordId}:${++this.next}`, kind: 'examStudent', examId, recordId, title }]
    this.changed()
  }

  /** An assignment's marking workspace, over the profile it was opened from. */
  openAssignment(assignment: AssignmentRouteSummary) {
    this.path = [...this.path, { key: `assignment:${assignment.id}:${++this.next}`, kind: 'assignment', assignment }]
    this.changed()
  }

  /** Records a viewed profile (also from Teaching), newest first, without duplicates. */
  viewed(student: StudentRef) {
    this.recent = [student, ...this.recent.filter((s) => s.id !== student.id)].slice(0, RECENT)
    this.changed()
  }

  clearRecent() {
    this.recent = []
    this.changed()
  }

  /** Keeps the first `length` routes (the native stack popped the rest). */
  pop = (length: number) => {
    if (length >= this.path.length) return
    this.path = this.path.slice(0, length)
    this.changed()
  }

  /** Replaces a finished add form with the new student's profile. */
  replaceTop(route: Omit<Extract<StudentRoute, { kind: 'profile' }>, 'key'>) {
    this.path = [...this.path.slice(0, -1), { ...route, key: `profile:${route.student.id}:${++this.next}` }]
    this.viewed(route.student)
  }
}

/** Select mode (the Students top bar's check button) and the chosen record ids. */
export class StudentSelection extends Model {
  selecting = false
  selected: ReadonlySet<string> = new Set()

  setSelecting(on: boolean) {
    this.selecting = on
    this.selected = new Set()
    this.changed()
  }

  toggleSelected(id: string) {
    const next = new Set(this.selected)
    if (!next.delete(id)) next.add(id)
    this.selected = next
    this.changed()
  }

  /** Selects exactly these ids (Select all / Deselect all). */
  selectOnly(ids: readonly string[]) {
    this.selected = new Set(ids)
    this.changed()
  }
}
