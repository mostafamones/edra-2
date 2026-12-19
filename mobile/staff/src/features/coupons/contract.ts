// Academy coupons over the bearer API (web/docs/api/coupons.openapi.yaml). Snake_case fields as served.

export type CouponType = Readonly<{
  /** Null for the year's academy Regular that has not been created yet (generation or a prefix change creates it). */
  id: string | null
  name: string
  prefix: string
  is_default: boolean
}>

export type CouponTypes = Readonly<{
  /** Presentation hint for type management and revocation; the server decides. */
  manager: boolean
  /** The newest open academic year, or null when every year is closed. */
  year: Readonly<{ id: string; start_year: number }> | null
  types: readonly CouponType[]
}>

export type CouponBatch = Readonly<{
  id: string
  created_at: string
  /** The prefix printed on this batch's codes, kept when the type's prefix changes. */
  prefix: string
  quantity: number
  type_name: string
  created_by_name: string | null
  closed: boolean
  redeemed: number
  revoked: number
}>

export type CouponBatchPage = Readonly<{ manager: boolean; page: number; page_size: number; has_more: boolean; batches: readonly CouponBatch[] }>

export type CouponStatus = 'unused' | 'redeemed' | 'revoked'

export type Coupon = Readonly<{
  id: string
  code: string
  prefix: string
  /** Printed form, such as REG-AB7K-9M3R. A credential: never log it. */
  display_code: string
  status: CouponStatus
  redeemed_at: string | null
  student_name: string | null
  lesson_title: string | null
}>

export type CouponBatchCodes = Readonly<{ manager: boolean; codes: readonly Coupon[] }>

export type GenerateBody = Readonly<{ year_id: string; type_id: string | null; quantity: number }>
export type GenerateReceipt = Readonly<{ batch_id: string; quantity: number }>
