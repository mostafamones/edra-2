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

/** The first line of shared codes: academy and type, each kept whole (a type name may itself contain " · "). */
export const shareHeading = (academyName: string, typeName: string) => `${academyName} · ${typeName}`

/** The coupons that may be distributed: unused only; redeemed and revoked codes are never shared. */
export const unusedIds = (codes: readonly Coupon[]) => codes.filter((c) => c.status === 'unused').map((c) => c.id)

/** A code for VoiceOver/TalkBack: each character spoken, groups separated (`REG-AB7K` → `R E G, A B 7 K`). */
export function spokenCode(displayCode: string): string {
  return displayCode.split('-').map((group) => group.split('').join(' ')).join(', ')
}

/** Unused codes of a batch row (neither redeemed nor revoked). */
export const batchUnused = (batch: Pick<CouponBatch, 'quantity' | 'redeemed' | 'revoked'>) => Math.max(0, batch.quantity - batch.redeemed - batch.revoked)

/** The copy half of a type's ticket: its glyph, label and whether it can be tapped. */
export function ticketState(type: Pick<CouponType, 'id' | 'unused' | 'available'>, flashing: boolean): { icon: string; hint: string; disabled: boolean } {
  if (flashing) return { icon: 'tick-02', hint: 'Copied', disabled: false }
  if (!type.id || !type.unused) return { icon: 'copy-01', hint: 'No unused codes', disabled: true }
  if (!type.available) return { icon: 'repeat', hint: 'Review reuse', disabled: false }
  return { icon: 'copy-01', hint: 'Copy next', disabled: false }
}

/** Codes are compared without spaces or hyphens, case-insensitively. */
const normalizeCode = (value: string) => value.replace(/[\s-]/g, '').toLowerCase()

/** A batch's codes for a status filter and a search over codes and the students who redeemed them. */
export function searchCodes(codes: readonly Coupon[], filter: CodeFilter, query: string): readonly Coupon[] {
  const needle = normalizeCode(query)
  const name = query.trim().toLowerCase()
  return filterCodes(codes, filter).filter((c) => !needle || normalizeCode(c.display_code).includes(needle)
    || (c.status === 'redeemed' && !!name && !!c.student_name?.toLowerCase().includes(name)))
}

/** Unused codes already copied or shared for distribution. */
export const copiedCount = (codes: readonly Coupon[]) => codes.filter((c) => c.status === 'unused' && !!c.copied_at).length

/** A batch's codes as the web's CSV export (`coupon,status`, CRLF) and its file name. */
export function couponsCsv(codes: readonly Coupon[]): string {
  return ['coupon,status', ...codes.map((c) => `${c.display_code},${c.status}`)].join('\r\n')
}

export const csvName = (prefix: string, createdAt?: string) => `coupons-${prefix.toLowerCase()}${createdAt ? `-${createdAt.slice(0, 10)}` : ''}.csv`
