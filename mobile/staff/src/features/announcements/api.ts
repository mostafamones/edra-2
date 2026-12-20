import { ApiError, UNREADABLE_RESPONSE, type ApiFailure } from '../../core/api.ts'
import type { AcademyContext } from '../../core/ownership.ts'
import { writeOutcome, type WriteOutcome } from '../../core/write.ts'
import { adaptAnnouncementRecords } from '../records/adapters.ts'
import type {
  AnnouncementDeps,
  AnnouncementListItem,
  AnnouncementListPage,
  AnnouncementMode,
  AudienceSearchPage,
  Box,
  CorrectAnnouncementBody,
  Counts,
  Delivery,
  PatchAnnouncementBody,
  ReactionSummary,
  ReactorsPage,
  SaveAnnouncementBody,
  StaffAnnouncement,
  StaffContext,
  TargetKind,
  WithdrawAnnouncementBody,
} from './contract.ts'

export type ApiCallResult<T> =
  | { ok: true; data: T }
  | { ok: false; outcome: WriteOutcome; message: string; code: string | null }

export const NETWORK_ERROR_MESSAGE = "Can't reach the server. Check your connection and try again."

function basePath(academyId: string): string {
  return `api/v1/academies/${academyId}/announcements`
}

export function isTrueForbidden(error: ApiError): boolean {
  if (error.kind !== 'forbidden') return false
  return !error.failure || error.failure.code === 'FORBIDDEN'
}

function errorMessage(outcome: WriteOutcome): { message: string; code: string | null } {
  switch (outcome.kind) {
    case 'cancelled':
      return { message: 'Cancelled.', code: null }
    case 'unauthenticated':
      return { message: 'Session expired.', code: 'UNAUTHENTICATED' }
    case 'forbidden':
      return { message: 'Access denied.', code: 'FORBIDDEN' }
    case 'uncertain':
      if (outcome.reason === 'network') return { message: NETWORK_ERROR_MESSAGE, code: null }
      if (outcome.reason === 'throttled') return { message: outcome.failure?.message ?? 'Too many requests. Try again shortly.', code: outcome.failure?.code ?? 'THROTTLED' }
      return { message: outcome.failure?.message ?? 'Server error. You can retry.', code: outcome.failure?.code ?? null }
    case 'rejected':
      return { message: outcome.failure.message, code: outcome.failure.code }
  }
}

async function runRequest<T>(
  deps: AnnouncementDeps,
  ctx: AcademyContext,
  call: () => Promise<T>,
  allow204 = false,
): Promise<ApiCallResult<T> | null> {
  try {
    const data = await call()
    if (!deps.scope.isActive || !deps.isCurrent(ctx)) return null
    return { ok: true, data }
  } catch (error) {
    if (!deps.scope.isActive || !deps.isCurrent(ctx)) return null

    if (
      allow204 &&
      error instanceof ApiError &&
      error.kind === 'rejected' &&
      error.failure?.status === 204 &&
      error.failure.code === UNREADABLE_RESPONSE
    ) {
      return { ok: true, data: undefined as T }
    }

    if (error instanceof ApiError && error.kind === 'unauthenticated') {
      deps.onUnauthenticated()
      return { ok: false, outcome: { kind: 'unauthenticated' }, message: 'Session expired.', code: 'UNAUTHENTICATED' }
    }

    if (error instanceof ApiError && error.kind === 'forbidden') {
      if (isTrueForbidden(error)) {
        deps.onForbidden()
        return { ok: false, outcome: { kind: 'forbidden' }, message: 'Access denied.', code: 'FORBIDDEN' }
      }
      const failure: ApiFailure = error.failure!
      return {
        ok: false,
        outcome: { kind: 'rejected', failure },
        message: failure.message,
        code: failure.code,
      }
    }

    const outcome = writeOutcome(error)
    const { message, code } = errorMessage(outcome)
    return { ok: false, outcome, message, code }
  }
}

export function fetchStaffContext(
  deps: AnnouncementDeps,
  ctx: AcademyContext,
  signal?: AbortSignal,
) {
  return runRequest(deps, ctx, () =>
    deps.api.get<StaffContext>(`${basePath(ctx.academyId)}/context`, { signal, structuredErrors: true }),
  )
}

function normalizeAnnouncement<T extends StaffAnnouncement>(item: T): T {
  return {
    ...item,
    records: adaptAnnouncementRecords(item.records),
  }
}

function normalizeListPage(page: AnnouncementListPage): AnnouncementListPage {
  return {
    ...page,
    items: page.items.map((item: AnnouncementListItem) => normalizeAnnouncement(item)),
  }
}

export function fetchAnnouncementsList(
  deps: AnnouncementDeps,
  ctx: AcademyContext,
  params: {
    box: Box
    status?: string | null
    q?: string
    before?: string | null
    beforeId?: string | null
    limit?: number
  },
  signal?: AbortSignal,
) {
  const qs = new URLSearchParams()
  qs.set('box', params.box)
  if (params.status) qs.set('status', params.status)
  if (params.q && params.q.trim()) qs.set('q', params.q.trim())
  if (params.before && params.beforeId) {
    qs.set('before', params.before)
    qs.set('before_id', params.beforeId)
  }
  qs.set('limit', String(params.limit ?? 25))
  return runRequest(deps, ctx, async () =>
    normalizeListPage(
      await deps.api.get<AnnouncementListPage>(`${basePath(ctx.academyId)}?${qs.toString()}`, {
        signal,
        structuredErrors: true,
      }),
    ),
  )
}

export function fetchAnnouncementDetail(
  deps: AnnouncementDeps,
  ctx: AcademyContext,
  id: string,
  signal?: AbortSignal,
) {
  return runRequest(deps, ctx, async () =>
    normalizeAnnouncement(
      await deps.api.get<StaffAnnouncement>(`${basePath(ctx.academyId)}/${id}`, {
        signal,
        structuredErrors: true,
      }),
    ),
  )
}

export function markAnnouncementRead(
  deps: AnnouncementDeps,
  ctx: AcademyContext,
  id: string,
) {
  return runRequest(
    deps,
    ctx,
    () => deps.api.post<void>(`${basePath(ctx.academyId)}/${id}/read`, {}, null, { structuredErrors: true }),
    true,
  )
}

export function createAnnouncement(
  deps: AnnouncementDeps,
  ctx: AcademyContext,
  body: SaveAnnouncementBody,
  idempotencyKey: string,
) {
  return runRequest(deps, ctx, async () =>
    normalizeAnnouncement(
      await deps.api.post<StaffAnnouncement>(basePath(ctx.academyId), body, idempotencyKey, {
        structuredErrors: true,
      }),
    ),
  )
}

export function updateAnnouncement(
  deps: AnnouncementDeps,
  ctx: AcademyContext,
  id: string,
  body: PatchAnnouncementBody,
  idempotencyKey: string,
) {
  return runRequest(deps, ctx, async () =>
    normalizeAnnouncement(
      await deps.api.patch<StaffAnnouncement>(`${basePath(ctx.academyId)}/${id}`, body, idempotencyKey, {
        structuredErrors: true,
      }),
    ),
  )
}

export function deleteAnnouncement(
  deps: AnnouncementDeps,
  ctx: AcademyContext,
  id: string,
  expectedVersion: number,
  idempotencyKey: string,
) {
  return runRequest(
    deps,
    ctx,
    () => deps.api.delete<void>(`${basePath(ctx.academyId)}/${id}?expected_version=${expectedVersion}`, idempotencyKey, { structuredErrors: true }),
    true,
  )
}

export function cancelAnnouncementSchedule(
  deps: AnnouncementDeps,
  ctx: AcademyContext,
  id: string,
  expectedVersion: number,
  idempotencyKey: string,
) {
  return runRequest(deps, ctx, async () =>
    normalizeAnnouncement(
      await deps.api.delete<StaffAnnouncement>(
        `${basePath(ctx.academyId)}/${id}/schedule?expected_version=${expectedVersion}`,
        idempotencyKey,
        { structuredErrors: true },
      ),
    ),
  )
}

export function correctAnnouncement(
  deps: AnnouncementDeps,
  ctx: AcademyContext,
  id: string,
  body: CorrectAnnouncementBody,
  idempotencyKey: string,
) {
  return runRequest(deps, ctx, async () =>
    normalizeAnnouncement(
      await deps.api.post<StaffAnnouncement>(
        `${basePath(ctx.academyId)}/${id}/correction`,
        body,
        idempotencyKey,
        { structuredErrors: true },
      ),
    ),
  )
}

export function withdrawAnnouncement(
  deps: AnnouncementDeps,
  ctx: AcademyContext,
  id: string,
  body: WithdrawAnnouncementBody,
  idempotencyKey: string,
) {
  return runRequest(deps, ctx, async () =>
    normalizeAnnouncement(
      await deps.api.post<StaffAnnouncement>(
        `${basePath(ctx.academyId)}/${id}/withdrawal`,
        body,
        idempotencyKey,
        { structuredErrors: true },
      ),
    ),
  )
}

export function putReaction(
  deps: AnnouncementDeps,
  ctx: AcademyContext,
  id: string,
  emoji: string,
) {
  return runRequest(deps, ctx, () =>
    deps.api.put<ReactionSummary>(`${basePath(ctx.academyId)}/${id}/reaction`, { emoji }, null, { structuredErrors: true }),
  )
}

export function deleteReaction(
  deps: AnnouncementDeps,
  ctx: AcademyContext,
  id: string,
) {
  return runRequest(deps, ctx, () =>
    deps.api.delete<ReactionSummary>(`${basePath(ctx.academyId)}/${id}/reaction`, null, { structuredErrors: true }),
  )
}

export function fetchReactors(
  deps: AnnouncementDeps,
  ctx: AcademyContext,
  id: string,
  signal?: AbortSignal,
) {
  return runRequest(deps, ctx, () =>
    deps.api.get<ReactorsPage>(`${basePath(ctx.academyId)}/${id}/reactions`, { signal, structuredErrors: true }),
  )
}

export function searchAudienceOptions(
  deps: AnnouncementDeps,
  ctx: AcademyContext,
  params: { q: string; kind: Exclude<TargetKind, 'academy' | 'staff'> | null },
  signal?: AbortSignal,
) {
  const qs = new URLSearchParams()
  if (params.q.trim()) qs.set('q', params.q.trim())
  if (params.kind) qs.set('kind', params.kind)
  return runRequest(deps, ctx, () =>
    deps.api.get<AudienceSearchPage>(`${basePath(ctx.academyId)}/audience?${qs.toString()}`, { signal, structuredErrors: true }),
  )
}

export function previewAudienceCounts(
  deps: AnnouncementDeps,
  ctx: AcademyContext,
  body: { mode: AnnouncementMode; delivery: Delivery | null; targets: { kind: TargetKind; id: string | null }[] },
  signal?: AbortSignal,
) {
  return runRequest(deps, ctx, () =>
    deps.api.post<Counts>(`${basePath(ctx.academyId)}/audience`, body, null, { signal, structuredErrors: true }),
  )
}
