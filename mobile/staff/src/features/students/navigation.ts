import { Model } from '../sessions/port.ts'

export type StudentRef = Readonly<{ id: string; name: string }>

export type StudentRoute =
  | Readonly<{ key: string; kind: 'profile'; student: StudentRef }>
  /** Add (no record) or edit a record. */
  | Readonly<{ key: string; kind: 'form'; recordId: string | null }>
  /** The academy's coupons (types and batches), from the Students menu; not tied to a student. */
  | Readonly<{ key: string; kind: 'coupons' }>
  | Readonly<{ key: string; kind: 'couponBatch'; batch: CouponBatchRef }>

/** A batch's type name and the prefix its codes were issued with (kept whole; the title is derived). */
export type CouponBatchRef = Readonly<{ id: string; typeName: string; prefix: string }>
export type CouponRoute = Extract<StudentRoute, { kind: 'coupons' | 'couponBatch' }>

export const isCouponRoute = (route: StudentRoute): route is CouponRoute => route.kind === 'coupons' || route.kind === 'couponBatch'

const RECENT = 12

/**
 * The Students tab's stack and its "Recently viewed" row for one academy selection (made again per selection, so
 * neither carries to another academy). Recents are the profiles opened in this session only; nothing is stored.
 */
export class StudentsNavigator extends Model {
  path: readonly StudentRoute[] = []
  recent: readonly StudentRef[] = []
  private next = 0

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

  /** Records a viewed profile (also from Teaching), newest first, without duplicates. */
  viewed(student: StudentRef) {
    this.recent = [student, ...this.recent.filter((s) => s.id !== student.id)].slice(0, RECENT)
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
