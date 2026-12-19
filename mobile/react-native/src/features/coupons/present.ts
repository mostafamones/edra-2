import type { Coupon, CouponBatch, CouponStatus, CouponType } from './contract.ts'

export const STATUS_LABEL: Record<CouponStatus, string> = { unused: 'Unused', redeemed: 'Redeemed', revoked: 'Revoked' }
export type CodeFilter = CouponStatus | 'all'
export const CODE_FILTERS: readonly { key: CodeFilter; title: string }[] = [
  { key: 'all', title: 'All' }, { key: 'unused', title: 'Unused' }, { key: 'redeemed', title: 'Redeemed' }, { key: 'revoked', title: 'Revoked' },
]

export const MAX_QUANTITY = 1000

/** The web's type tabs: the first three letters of each type's current prefix, unique and sorted. */
export function prefixTabs(types: readonly CouponType[]): string[] {
  return [...new Set(types.map((t) => t.prefix.slice(0, 3)))].sort()
}

/** Two to four letters, upper-cased; null when invalid (the server normalizes the same way). */
export function normalizePrefix(value: string): string | null {
  const prefix = value.trim().toUpperCase()
  return /^[A-Z]{2,4}$/.test(prefix) ? prefix : null
}

export function normalizeName(value: string): string | null {
  const name = value.trim()
  return name.length >= 1 && name.length <= 80 ? name : null
}

/** A whole number of coupons from 1 to 1000, or null. */
export function parseQuantity(value: string): number | null {
  if (!/^\d{1,4}$/.test(value.trim())) return null
  const n = Number(value.trim())
  return n >= 1 && n <= MAX_QUANTITY ? n : null
}

/** A stable key for the type a generation names (null id: the year's not-yet-created Regular). */
export const typeKey = (type: Pick<CouponType, 'id'>) => type.id ?? 'default'

export const couponCount = (n: number) => `${n} ${n === 1 ? 'coupon' : 'coupons'}`

/** "Regular · REG". */
export const batchTitle = (batch: Pick<CouponBatch, 'type_name' | 'prefix'>) => `${batch.type_name} · ${batch.prefix}`

/** "10 coupons · 2 redeemed · 1 revoked", omitting zero counts. */
export function batchCounts(batch: Pick<CouponBatch, 'quantity' | 'redeemed' | 'revoked'>): string {
  return [couponCount(batch.quantity), batch.redeemed ? `${batch.redeemed} redeemed` : null, batch.revoked ? `${batch.revoked} revoked` : null].filter(Boolean).join(' · ')
}

export function filterCodes(codes: readonly Coupon[], filter: CodeFilter): readonly Coupon[] {
  return filter === 'all' ? codes : codes.filter((c) => c.status === filter)
}

export function statusCounts(codes: readonly Coupon[]): Record<CouponStatus, number> {
  const counts: Record<CouponStatus, number> = { unused: 0, redeemed: 0, revoked: 0 }
  for (const c of codes) counts[c.status] += 1
  return counts
}

/** The redemption line of a used coupon: student and lesson when known. */
export function redemptionLine(coupon: Pick<Coupon, 'student_name' | 'lesson_title'>): string | null {
  return [coupon.student_name, coupon.lesson_title].filter(Boolean).join(' · ') || null
}

/**
 * The text handed to the system share sheet for unused codes, one printed code per line. Only unused coupons are
 * distributed; redeemed and revoked codes are never shared.
 */
export function shareMessage(codes: readonly Coupon[], academyName: string, typeName: string): string | null {
  const unused = codes.filter((c) => c.status === 'unused')
  if (!unused.length) return null
  return [`${academyName} · ${typeName}`, ...unused.map((c) => c.display_code)].join('\n')
}

/** A code for VoiceOver/TalkBack: each character spoken, groups separated (`REG-AB7K` → `R E G, A B 7 K`). */
export function spokenCode(displayCode: string): string {
  return displayCode.split('-').map((group) => group.split('').join(' ')).join(', ')
}
