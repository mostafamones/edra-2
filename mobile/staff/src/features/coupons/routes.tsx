import type { AcademyContext } from '../sessions/port.ts'
import type { CouponRoute, StudentsNavigator } from '../students/navigation.ts'
import type { TeachingDeps } from '../teaching/models.ts'
import { CouponBatchScreen } from './CouponBatchScreen.tsx'
import { CouponsScreen } from './CouponsScreen.tsx'
import type { CouponsPlatform } from './ui.tsx'

/** The Students stack's coupon routes (academy-level, not tied to a student). */
export function CouponRouteScreen({ route, context, deps, academyName, timeZone, navigator, platform }: {
  route: CouponRoute; context: AcademyContext; deps: TeachingDeps; academyName: string; timeZone: string | null
  navigator: Pick<StudentsNavigator, 'openCouponBatch'>; platform: CouponsPlatform
}) {
  return route.kind === 'coupons'
    ? <CouponsScreen context={context} deps={deps} timeZone={timeZone} platform={platform} onOpenBatch={(batch) => navigator.openCouponBatch(batch)} />
    : <CouponBatchScreen context={context} deps={deps} batch={route.batch} academyName={academyName} timeZone={timeZone} platform={platform} />
}
