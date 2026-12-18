import { Model } from '../../core/model.ts'
import { type AcademyContext, LatestRequest } from '../../core/ownership.ts'

const sameContext = (a: AcademyContext, b: AcademyContext) =>
  a.academyId === b.academyId && a.epoch === b.epoch
import { createCommand, type WriteCommand } from '../../core/write.ts'
import {
  cancelAnnouncementSchedule,
  correctAnnouncement,
  createAnnouncement,
  deleteAnnouncement,
  deleteReaction,
  fetchAnnouncementDetail,
  fetchAnnouncementsList,
  fetchReactors,
  fetchStaffContext,
  markAnnouncementRead,
  previewAudienceCounts,
  putReaction,
  searchAttachableRecords,
  searchAudienceOptions,
  updateAnnouncement,
  withdrawAnnouncement,
  type ApiCallResult,
} from './api.ts'
import { defaultCairoInputs, isoToCairoInputs, validateCairoSchedule } from './cairoTime.ts'
import {
  ANNOUNCEMENT_BODY_MAX,
  ANNOUNCEMENT_PAGE_SIZE,
  ANNOUNCEMENT_TARGETS_MAX,
  ANNOUNCEMENT_TITLE_MAX,
  LARGE_AUDIENCE_THRESHOLD,
  canHoldOnPublish,
  isValidSingleEmoji,
  type AnnouncementDeps,
  type AnnouncementInput,
  type AnnouncementListItem,
  type AnnouncementMode,
  type AnnouncementRecord,
  type AudienceOption,
  type Box,
  type ComposerAction,
  type Counts,
  type Delivery,
  type Reactor,
  type SaveAnnouncementBody,
  type StaffAnnouncement,
  type StaffContext,
  type Target,
  type TargetKind,
} from './contract.ts'

export type TimingChoice = 'now' | 'schedule' | 'on_publish'

export type ComposerState = {
  mode: 'create' | 'edit' | 'correct'
  editingId: string | null
  expectedVersion: number | null
  title: string
  body: string
  audienceMode: AnnouncementMode
  delivery: Delivery
  targets: Target[]
  record: AnnouncementRecord | null
  timing: TimingChoice
  cairoDate: string
  cairoTime: string
  previewCounts: Counts | null
  previewState: 'idle' | 'loading' | 'loaded' | 'failed'
  previewError: string | null
  pendingCreateCommand: WriteCommand<SaveAnnouncementBody> | null
  submitting: boolean
  submitError: string | null
  initialSnapshot: string
}

export type ValidationResult =
  | {
      ok: true
      body: SaveAnnouncementBody
      requiresConfirmation: boolean
      confirmationTitle: string | null
      confirmationMessage: string | null
    }
  | { ok: false; message: string }

function snapshotComposer(c: Pick<ComposerState, 'title' | 'body' | 'audienceMode' | 'delivery' | 'targets' | 'record' | 'timing' | 'cairoDate' | 'cairoTime'>): string {
  return JSON.stringify({
    title: c.title,
    body: c.body,
    audienceMode: c.audienceMode,
    delivery: c.delivery,
    targets: c.targets.map((t) => `${t.kind}:${t.id ?? ''}`),
    record: c.record ? `${c.record.kind}:${c.record.id}` : null,
    timing: c.timing,
    cairoDate: c.cairoDate,
    cairoTime: c.cairoTime,
  })
}

export class AnnouncementsModel extends Model {
  deps: AnnouncementDeps
  private readonly onRefreshUnread?: () => void

  // Context
  contextState: 'idle' | 'loading' | 'loaded' | 'failed' = 'idle'
  staffContext: StaffContext | null = null
  contextError: string | null = null

  // List
  box: Box
  statusFilter: string | null = null
  searchQuery = ''
  items: AnnouncementListItem[] = []
  hasMore = false
  listState: 'idle' | 'loading' | 'refreshing' | 'loadingMore' | 'loaded' | 'failed' = 'idle'
  listError: string | null = null

  // Detail
  detailId: string | null = null
  detailState: 'idle' | 'loading' | 'loaded' | 'withdrawn' | 'failed' = 'idle'
  detail: StaffAnnouncement | null = null
  detailError: string | null = null
  mutating = false
  mutationError: string | null = null

  // Reactors
  reactorsState: 'idle' | 'loading' | 'loaded' | 'failed' = 'idle'
  reactors: Reactor[] = []
  reactorsError: string | null = null

  // Composer
  composer: ComposerState | null = null

  // Audience picker
  audienceOptions: AudienceOption[] = []
  audienceSearchState: 'idle' | 'loading' | 'loaded' | 'failed' = 'idle'
  audienceSearchError: string | null = null

  // Record picker
  recordOptions: AnnouncementRecord[] = []
  recordsHasMore = false
  recordsSearchState: 'idle' | 'loading' | 'loadingMore' | 'loaded' | 'failed' = 'idle'
  recordsSearchError: string | null = null

  private readonly contextReq = new LatestRequest()
  private readonly listReq = new LatestRequest()
  private readonly detailReq = new LatestRequest()
  private readonly previewReq = new LatestRequest()
  private readonly audienceReq = new LatestRequest()
  private readonly recordsReq = new LatestRequest()
  private readonly reactorsReq = new LatestRequest()
  private readonly onScopeAbort: () => void

  constructor(
    deps: AnnouncementDeps,
    options?: {
      initialBox?: Box
      prefill?: { target: Target; records: AnnouncementRecord[] }
      onRefreshUnread?: () => void
    },
  ) {
    super()
    this.deps = deps
    this.box = options?.initialBox ?? 'sent'
    this.onRefreshUnread = options?.onRefreshUnread
    this.onScopeAbort = () => this.dispose()
    if (deps.scope.signal.aborted) {
      this.dispose()
    } else {
      deps.scope.signal.addEventListener('abort', this.onScopeAbort, { once: true })
    }
    if (options?.prefill) {
      this.openNewComposer(options.prefill)
    }
  }

  private isAlive(ctx: AcademyContext): boolean {
    return this.deps.scope.isActive && sameContext(this.deps.context, ctx) && this.deps.isCurrent(ctx)
  }

  dispose(): void {
    this.deps.scope.signal.removeEventListener('abort', this.onScopeAbort)
    this.contextReq.cancel()
    this.listReq.cancel()
    this.detailReq.cancel()
    this.previewReq.cancel()
    this.audienceReq.cancel()
    this.recordsReq.cancel()
    this.reactorsReq.cancel()
  }

  async loadContext(): Promise<void> {
    const ctx = this.deps.context
    const ticket = this.contextReq.begin()
    this.contextState = 'loading'
    this.contextError = null
    this.changed()

    const res = await fetchStaffContext(this.deps, ctx, ticket.signal)
    if (!res || !ticket.isCurrent() || !this.isAlive(ctx)) return

    if (res.ok) {
      this.staffContext = res.data
      this.contextState = 'loaded'
      this.contextError = null
    } else {
      this.contextState = 'failed'
      this.contextError = res.message
    }
    this.changed()
  }

  setBox(box: Box): void {
    if (this.box === box) return
    this.box = box
    this.statusFilter = null
    this.items = []
    this.hasMore = false
    this.listError = null
    void this.loadList('initial')
  }

  setStatusFilter(status: string | null): void {
    if (this.statusFilter === status) return
    this.statusFilter = status
    void this.loadList('initial')
  }

  setSearchQuery(query: string): void {
    if (this.searchQuery === query) return
    this.searchQuery = query
    this.changed()
  }

  async loadList(mode: 'initial' | 'refresh' | 'more' = 'initial'): Promise<void> {
    const ctx = this.deps.context
    const box = this.box
    const status = this.statusFilter
    const q = this.searchQuery

    let before: string | null = null
    let beforeId: string | null = null
    if (mode === 'more') {
      const last = this.items[this.items.length - 1]
      if (!last || !this.hasMore || this.listState === 'loadingMore') return
      before = last.sort_at
      beforeId = last.id
      this.listState = 'loadingMore'
    } else {
      this.listState = mode === 'refresh' ? 'refreshing' : 'loading'
    }
    this.listError = null
    const ticket = this.listReq.begin()
    this.changed()

    const res = await fetchAnnouncementsList(
      this.deps,
      ctx,
      { box, status, q, before, beforeId, limit: ANNOUNCEMENT_PAGE_SIZE },
      ticket.signal,
    )
    if (!res || !ticket.isCurrent() || !this.isAlive(ctx)) return

    if (res.ok) {
      if (mode === 'more') {
        const seen = new Set(this.items.map((item) => item.id))
        const appended = res.data.items.filter((item) => !seen.has(item.id))
        this.items = [...this.items, ...appended]
      } else {
        this.items = res.data.items
      }
      this.hasMore = res.data.items.length >= ANNOUNCEMENT_PAGE_SIZE
      this.listState = 'loaded'
      this.listError = null
    } else {
      this.listState = mode === 'more' && this.items.length > 0 ? 'loaded' : 'failed'
      this.listError = res.message
    }
    this.changed()
  }

  async openDetail(id: string, wasUnreadHint?: boolean): Promise<void> {
    const ctx = this.deps.context
    const ticket = this.detailReq.begin()
    const listMatch = this.items.find((item) => item.id === id)
    const shouldMarkRead = (listMatch?.unread === true) || wasUnreadHint === true

    this.detailId = id
    this.detailState = 'loading'
    this.detail = null
    this.detailError = null
    this.mutationError = null
    this.reactors = []
    this.reactorsState = 'idle'
    this.reactorsError = null
    this.changed()

    const res = await fetchAnnouncementDetail(this.deps, ctx, id, ticket.signal)
    if (!res || !ticket.isCurrent() || !this.isAlive(ctx) || this.detailId !== id) return

    if (res.ok) {
      this.detail = res.data
      this.detailState = 'loaded'
      this.syncItemFromDetail(res.data)
      this.changed()

      if (res.data.received && shouldMarkRead) {
        const readRes = await markAnnouncementRead(this.deps, ctx, id)
        if (readRes?.ok && this.isAlive(ctx)) {
          this.items = this.items.map((item) => (item.id === id ? { ...item, unread: false } : item))
          this.onRefreshUnread?.()
          this.changed()
        }
      }
    } else if (res.code === 'ANNOUNCEMENT_WITHDRAWN') {
      this.detailState = 'withdrawn'
      this.detailError = res.message
      this.changed()
    } else {
      this.detailState = 'failed'
      this.detailError = res.message
      this.changed()
    }
  }

  closeDetail(): void {
    this.detailReq.cancel()
    this.reactorsReq.cancel()
    this.detailId = null
    this.detail = null
    this.detailState = 'idle'
    this.detailError = null
    this.mutationError = null
    this.reactors = []
    this.reactorsState = 'idle'
    this.changed()
  }

  private syncItemFromDetail(detail: StaffAnnouncement): void {
    this.items = this.items.map((item) =>
      item.id === detail.id
        ? {
            ...detail,
            audience: item.audience,
            unread: item.unread,
            sort_at: item.sort_at,
          }
        : item,
    )
  }

  async loadReactors(id: string): Promise<void> {
    if (!this.detail || this.detail.id !== id || !this.detail.can_see_reactors) return
    const ctx = this.deps.context
    const ticket = this.reactorsReq.begin()
    this.reactorsState = 'loading'
    this.reactorsError = null
    this.changed()

    const res = await fetchReactors(this.deps, ctx, id, ticket.signal)
    if (!res || !ticket.isCurrent() || !this.isAlive(ctx) || this.detailId !== id) return

    if (res.ok) {
      this.reactors = res.data.items
      this.reactorsState = 'loaded'
    } else {
      this.reactorsState = 'failed'
      this.reactorsError = res.message
    }
    this.changed()
  }

  async toggleReaction(emoji: string): Promise<boolean> {
    if (!this.detail || !this.detail.actions.react || this.mutating) return false
    if (!isValidSingleEmoji(emoji)) {
      this.mutationError = 'Choose a single emoji.'
      this.changed()
      return false
    }
    const ctx = this.deps.context
    const id = this.detail.id
    const removing = this.detail.my_reaction === emoji
    this.mutating = true
    this.mutationError = null
    this.changed()

    const res = removing
      ? await deleteReaction(this.deps, ctx, id)
      : await putReaction(this.deps, ctx, id, emoji)
    if (!res || !this.isAlive(ctx)) {
      this.mutating = false
      return false
    }

    this.mutating = false
    if (res.ok) {
      if (this.detail && this.detail.id === id) {
        this.detail = {
          ...this.detail,
          reactions: res.data.reactions,
          my_reaction: res.data.my_reaction,
        }
        this.syncItemFromDetail(this.detail)
      }
      this.changed()
      return true
    }

    this.mutationError = res.message
    this.changed()
    return false
  }

  async deleteCurrent(): Promise<boolean> {
    if (!this.detail || !this.detail.actions.delete || this.mutating) return false
    const ctx = this.deps.context
    const { id, version } = this.detail
    this.mutating = true
    this.mutationError = null
    this.changed()

    const res = await deleteAnnouncement(this.deps, ctx, id, version, this.deps.newId())
    if (!res || !this.isAlive(ctx)) {
      this.mutating = false
      return false
    }

    this.mutating = false
    if (res.ok) {
      this.items = this.items.filter((item) => item.id !== id)
      this.closeDetail()
      return true
    }

    this.handleDetailMutationError(id, res)
    return false
  }

  async cancelCurrentSchedule(): Promise<boolean> {
    if (!this.detail || !this.detail.actions.cancel_schedule || this.mutating) return false
    const ctx = this.deps.context
    const { id, version } = this.detail
    this.mutating = true
    this.mutationError = null
    this.changed()

    const res = await cancelAnnouncementSchedule(this.deps, ctx, id, version, this.deps.newId())
    if (!res || !this.isAlive(ctx)) {
      this.mutating = false
      return false
    }

    this.mutating = false
    if (res.ok) {
      this.detail = res.data
      this.syncItemFromDetail(res.data)
      this.changed()
      return true
    }

    this.handleDetailMutationError(id, res)
    return false
  }

  async withdrawCurrent(): Promise<boolean> {
    if (!this.detail || !this.detail.actions.withdraw || this.mutating) return false
    const ctx = this.deps.context
    const { id, version } = this.detail
    this.mutating = true
    this.mutationError = null
    this.changed()

    const res = await withdrawAnnouncement(this.deps, ctx, id, { expected_version: version }, this.deps.newId())
    if (!res || !this.isAlive(ctx)) {
      this.mutating = false
      return false
    }

    this.mutating = false
    if (res.ok) {
      this.detail = res.data
      this.syncItemFromDetail(res.data)
      this.changed()
      return true
    }

    this.handleDetailMutationError(id, res)
    return false
  }

  private handleDetailMutationError(id: string, res: Extract<ApiCallResult<unknown>, { ok: false }>): void {
    this.mutationError = res.message
    this.changed()
    if (res.code === 'ANNOUNCEMENT_STALE') {
      void this.openDetail(id)
    }
  }

  // Composer lifecycle

  openNewComposer(prefill?: { target: Target; records: AnnouncementRecord[] }): void {
    const cairo = defaultCairoInputs()
    const targets = prefill ? [prefill.target] : []
    const audienceMode: AnnouncementMode = targets.some((t) => t.kind === 'staff') ? 'staff' : 'students'
    const record = prefill?.records[0] ?? null
    const draft: ComposerState = {
      mode: 'create',
      editingId: null,
      expectedVersion: null,
      title: '',
      body: '',
      audienceMode,
      delivery: 'both',
      targets,
      record,
      timing: 'now',
      cairoDate: cairo.date,
      cairoTime: cairo.time,
      previewCounts: null,
      previewState: 'idle',
      previewError: null,
      pendingCreateCommand: null,
      submitting: false,
      submitError: null,
      initialSnapshot: '',
    }
    draft.initialSnapshot = snapshotComposer(draft)
    this.composer = draft
    this.changed()
    if (draft.targets.length > 0) {
      void this.refreshAudiencePreview()
    }
  }

  openEditComposer(announcement: StaffAnnouncement): void {
    const cairo = announcement.scheduled_for ? isoToCairoInputs(announcement.scheduled_for) : defaultCairoInputs()
    const record = announcement.records[0] ?? null
    const timing: TimingChoice = announcement.publish_on
      ? 'on_publish'
      : announcement.state === 'scheduled'
        ? 'schedule'
        : 'now'
    const draft: ComposerState = {
      mode: 'edit',
      editingId: announcement.id,
      expectedVersion: announcement.version,
      title: announcement.title,
      body: announcement.body,
      audienceMode: announcement.mode,
      delivery: announcement.delivery ?? 'both',
      targets: announcement.targets,
      record,
      timing,
      cairoDate: cairo.date,
      cairoTime: cairo.time,
      previewCounts: null,
      previewState: 'idle',
      previewError: null,
      pendingCreateCommand: null,
      submitting: false,
      submitError: null,
      initialSnapshot: '',
    }
    draft.initialSnapshot = snapshotComposer(draft)
    this.composer = draft
    this.changed()
    if (draft.targets.length > 0) {
      void this.refreshAudiencePreview()
    }
  }

  openCorrectionComposer(announcement: StaffAnnouncement): void {
    const cairo = defaultCairoInputs()
    const draft: ComposerState = {
      mode: 'correct',
      editingId: announcement.id,
      expectedVersion: announcement.version,
      title: announcement.title,
      body: announcement.body,
      audienceMode: announcement.mode,
      delivery: announcement.delivery ?? 'both',
      targets: announcement.targets,
      record: announcement.records[0] ?? null,
      timing: 'now',
      cairoDate: cairo.date,
      cairoTime: cairo.time,
      previewCounts: null,
      previewState: 'idle',
      previewError: null,
      pendingCreateCommand: null,
      submitting: false,
      submitError: null,
      initialSnapshot: '',
    }
    draft.initialSnapshot = snapshotComposer(draft)
    this.composer = draft
    this.changed()
  }

  closeComposer(): void {
    this.previewReq.cancel()
    this.audienceReq.cancel()
    this.recordsReq.cancel()
    this.composer = null
    this.changed()
  }

  isComposerDirty(): boolean {
    if (!this.composer) return false
    return snapshotComposer(this.composer) !== this.composer.initialSnapshot
  }

  setComposerTitle(title: string): void {
    if (!this.composer) return
    this.composer = { ...this.composer, title, pendingCreateCommand: null, submitError: null }
    this.changed()
  }

  setComposerBody(body: string): void {
    if (!this.composer) return
    this.composer = { ...this.composer, body, pendingCreateCommand: null, submitError: null }
    this.changed()
  }

  setComposerDelivery(delivery: Delivery): void {
    if (!this.composer || this.composer.mode === 'correct' || this.composer.audienceMode === 'staff') return
    this.composer = { ...this.composer, delivery, pendingCreateCommand: null, submitError: null }
    this.changed()
    if (this.composer.targets.length > 0) {
      void this.refreshAudiencePreview()
    }
  }

  addTarget(target: Target): void {
    if (!this.composer || this.composer.mode === 'correct') return
    let nextMode: AnnouncementMode = this.composer.audienceMode
    let nextTargets: Target[]
    let nextTiming = this.composer.timing

    if (target.kind === 'staff') {
      nextMode = 'staff'
      nextTargets = [{ kind: 'staff', id: null, label: target.label }]
      if (nextTiming === 'on_publish') nextTiming = 'now'
    } else {
      nextMode = 'students'
      const base = this.composer.targets.filter((t) => t.kind !== 'staff')
      if (base.some((t) => t.kind === target.kind && (t.id ?? null) === (target.id ?? null))) return
      if (base.length >= ANNOUNCEMENT_TARGETS_MAX) {
        this.composer = { ...this.composer, submitError: `At most ${ANNOUNCEMENT_TARGETS_MAX} audience selections are allowed.` }
        this.changed()
        return
      }
      nextTargets = [...base, target]
    }

    this.composer = {
      ...this.composer,
      audienceMode: nextMode,
      targets: nextTargets,
      timing: nextTiming,
      pendingCreateCommand: null,
      submitError: null,
    }
    this.changed()
    void this.refreshAudiencePreview()
  }

  removeTarget(kind: TargetKind, id: string | null): void {
    if (!this.composer || this.composer.mode === 'correct') return
    const nextTargets = this.composer.targets.filter((t) => !(t.kind === kind && (t.id ?? null) === (id ?? null)))
    const nextMode: AnnouncementMode = nextTargets.some((t) => t.kind === 'staff') ? 'staff' : 'students'
    this.composer = {
      ...this.composer,
      audienceMode: nextMode,
      targets: nextTargets,
      previewCounts: nextTargets.length === 0 ? null : this.composer.previewCounts,
      previewState: nextTargets.length === 0 ? 'idle' : this.composer.previewState,
      previewError: nextTargets.length === 0 ? null : this.composer.previewError,
      pendingCreateCommand: null,
      submitError: null,
    }
    this.changed()
    if (nextTargets.length > 0) {
      void this.refreshAudiencePreview()
    } else {
      this.previewReq.cancel()
    }
  }

  attachRecord(record: AnnouncementRecord): void {
    if (!this.composer || this.composer.mode === 'correct') return
    this.composer = {
      ...this.composer,
      record,
      pendingCreateCommand: null,
      submitError: null,
    }
    this.changed()
  }

  removeRecord(): void {
    if (!this.composer || this.composer.mode === 'correct') return
    const nextTiming = this.composer.timing === 'on_publish' ? 'now' : this.composer.timing
    this.composer = {
      ...this.composer,
      record: null,
      timing: nextTiming,
      pendingCreateCommand: null,
      submitError: null,
    }
    this.changed()
  }

  setTiming(timing: TimingChoice): void {
    if (!this.composer || this.composer.mode === 'correct') return
    if (timing === 'on_publish' && !canHoldOnPublish(this.composer.audienceMode, this.composer.record)) {
      return
    }
    this.composer = { ...this.composer, timing, pendingCreateCommand: null, submitError: null }
    this.changed()
  }

  setCairoDateTime(date: string, time: string): void {
    if (!this.composer || this.composer.mode === 'correct') return
    this.composer = { ...this.composer, cairoDate: date, cairoTime: time, pendingCreateCommand: null, submitError: null }
    this.changed()
  }

  async refreshAudiencePreview(): Promise<void> {
    if (!this.composer || this.composer.mode === 'correct') return
    if (this.composer.targets.length === 0) {
      this.composer = { ...this.composer, previewCounts: null, previewState: 'idle', previewError: null }
      this.changed()
      return
    }

    const ctx = this.deps.context
    const ticket = this.previewReq.begin()
    this.composer = { ...this.composer, previewState: 'loading', previewError: null }
    this.changed()

    const res = await previewAudienceCounts(
      this.deps,
      ctx,
      {
        mode: this.composer.audienceMode,
        delivery: this.composer.audienceMode === 'staff' ? null : this.composer.delivery,
        targets: this.composer.targets.map((t) => ({ kind: t.kind, id: t.id })),
      },
      ticket.signal,
    )
    if (!res || !ticket.isCurrent() || !this.isAlive(ctx) || !this.composer) return

    if (res.ok) {
      this.composer = {
        ...this.composer,
        previewCounts: res.data,
        previewState: 'loaded',
        previewError: null,
      }
    } else {
      this.composer = {
        ...this.composer,
        previewCounts: null,
        previewState: 'failed',
        previewError: res.message,
      }
    }
    this.changed()
  }

  async searchAudience(q: string, kind: Exclude<TargetKind, 'academy' | 'staff'> | null): Promise<void> {
    const ctx = this.deps.context
    const ticket = this.audienceReq.begin()
    this.audienceSearchState = 'loading'
    this.audienceSearchError = null
    this.changed()

    const res = await searchAudienceOptions(this.deps, ctx, { q, kind }, ticket.signal)
    if (!res || !ticket.isCurrent() || !this.isAlive(ctx)) return

    if (res.ok) {
      this.audienceOptions = res.data.items
      this.audienceSearchState = 'loaded'
    } else {
      this.audienceSearchState = 'failed'
      this.audienceSearchError = res.message
    }
    this.changed()
  }

  async searchRecords(q: string, mode: 'initial' | 'more' = 'initial'): Promise<void> {
    const ctx = this.deps.context
    const offset = mode === 'more' ? this.recordOptions.length : 0
    if (mode === 'more' && (!this.recordsHasMore || this.recordsSearchState === 'loadingMore')) return

    const ticket = this.recordsReq.begin()
    this.recordsSearchState = mode === 'more' ? 'loadingMore' : 'loading'
    this.recordsSearchError = null
    this.changed()

    const res = await searchAttachableRecords(this.deps, ctx, { q, offset }, ticket.signal)
    if (!res || !ticket.isCurrent() || !this.isAlive(ctx)) return

    if (res.ok) {
      if (mode === 'more') {
        const seen = new Set(this.recordOptions.map((r) => `${r.kind}:${r.id}`))
        this.recordOptions = [
          ...this.recordOptions,
          ...res.data.items.filter((r) => !seen.has(`${r.kind}:${r.id}`)),
        ]
      } else {
        this.recordOptions = res.data.items
      }
      this.recordsHasMore = res.data.has_more
      this.recordsSearchState = 'loaded'
    } else {
      this.recordsSearchState = mode === 'more' && this.recordOptions.length > 0 ? 'loaded' : 'failed'
      this.recordsSearchError = res.message
    }
    this.changed()
  }

  validateForSubmit(intent: 'draft' | 'primary', now: Date = new Date()): ValidationResult {
    const c = this.composer
    if (!c) return { ok: false, message: 'Composer is closed.' }

    const title = c.title.trim()
    if (!title) return { ok: false, message: 'Enter a title.' }
    if (title.length > ANNOUNCEMENT_TITLE_MAX) {
      return { ok: false, message: `Title must be ${ANNOUNCEMENT_TITLE_MAX} characters or fewer.` }
    }
    if (!c.body.trim()) return { ok: false, message: 'Enter a message.' }
    if (c.body.length > ANNOUNCEMENT_BODY_MAX) {
      return { ok: false, message: `Message must be ${ANNOUNCEMENT_BODY_MAX} characters or fewer.` }
    }

    if (c.mode === 'correct') {
      return {
        ok: true,
        body: {
          announcement: {
            title,
            body: c.body,
            mode: c.audienceMode,
            delivery: c.audienceMode === 'staff' ? null : c.delivery,
            targets: c.targets.map((t) => ({ kind: t.kind, id: t.id })),
            records: c.record ? [{ kind: c.record.kind, id: c.record.id }] : [],
            publish_on: null,
          },
          action: 'publish',
          scheduled_for: null,
        },
        requiresConfirmation: false,
        confirmationTitle: null,
        confirmationMessage: null,
      }
    }

    if (c.targets.length === 0) {
      return { ok: false, message: 'Select an audience.' }
    }

    const action: ComposerAction =
      intent === 'draft' || c.timing === 'on_publish'
        ? 'draft'
        : c.timing === 'schedule'
          ? 'schedule'
          : 'publish'

    let scheduledFor: string | null = null
    if (action === 'schedule') {
      const sched = validateCairoSchedule(c.cairoDate, c.cairoTime, now)
      if (!sched.ok) return { ok: false, message: sched.message }
      scheduledFor = sched.iso
    }

    const publishOn =
      c.timing === 'on_publish' && canHoldOnPublish(c.audienceMode, c.record) && c.record
        ? { kind: c.record.kind as 'assignment' | 'exam' | 'content_lesson', id: c.record.id }
        : null

    if (action === 'publish' || action === 'schedule') {
      if (c.previewState === 'failed') {
        return { ok: false, message: c.previewError ?? 'Audience is invalid.' }
      }
      if (c.previewState !== 'loaded' || !c.previewCounts) {
        return { ok: false, message: 'Wait for recipient counts to finish loading.' }
      }
      const total =
        c.audienceMode === 'staff'
          ? c.previewCounts.staff
          : c.previewCounts.students + c.previewCounts.parents
      if (total <= 0) {
        return { ok: false, message: 'The selected audience has no recipients.' }
      }
    }

    const input: AnnouncementInput = {
      title,
      body: c.body,
      mode: c.audienceMode,
      delivery: c.audienceMode === 'staff' ? null : c.delivery,
      targets: c.targets.map((t) => ({ kind: t.kind, id: t.id })),
      records: c.record ? [{ kind: c.record.kind, id: c.record.id }] : [],
      publish_on: publishOn,
    }

    let requiresConfirmation = false
    let confirmationTitle: string | null = null
    let confirmationMessage: string | null = null

    if (action === 'publish' && c.previewCounts) {
      const counts = c.previewCounts
      const total = c.audienceMode === 'staff' ? counts.staff : counts.students + counts.parents
      const isAcademy = c.targets.some((t) => t.kind === 'academy')
      const isStaff = c.audienceMode === 'staff'
      if (isStaff || isAcademy || total > LARGE_AUDIENCE_THRESHOLD) {
        requiresConfirmation = true
        confirmationTitle = isStaff
          ? 'Publish to all staff?'
          : isAcademy
            ? 'Publish to entire academy?'
            : `Publish to ${total} recipients?`
        confirmationMessage = isStaff
          ? `This will notify ${counts.staff} staff members.`
          : `Students: ${counts.students} · Parents: ${counts.parents}`
      }
    }

    return {
      ok: true,
      body: {
        announcement: input,
        action,
        scheduled_for: scheduledFor,
      },
      requiresConfirmation,
      confirmationTitle,
      confirmationMessage,
    }
  }

  async submitComposer(intent: 'draft' | 'primary', now: Date = new Date()): Promise<{ ok: boolean; saved?: StaffAnnouncement }> {
    const c = this.composer
    if (!c || c.submitting) return { ok: false }

    const validated = this.validateForSubmit(intent, now)
    if (!validated.ok) {
      this.composer = { ...c, submitError: validated.message }
      this.changed()
      return { ok: false }
    }

    const ctx = this.deps.context
    this.composer = { ...c, submitting: true, submitError: null }
    this.changed()

    if (c.mode === 'correct' && c.editingId && c.expectedVersion !== null) {
      const res = await correctAnnouncement(
        this.deps,
        ctx,
        c.editingId,
        {
          expected_version: c.expectedVersion,
          title: validated.body.announcement.title,
          body: validated.body.announcement.body,
        },
        this.deps.newId(),
      )
      return this.finishComposerSubmit(res, false)
    }

    if (c.mode === 'edit' && c.editingId && c.expectedVersion !== null) {
      const res = await updateAnnouncement(
        this.deps,
        ctx,
        c.editingId,
        {
          expected_version: c.expectedVersion,
          ...validated.body,
        },
        this.deps.newId(),
      )
      return this.finishComposerSubmit(res, false)
    }

    // Create: freeze command body + Idempotency-Key UUID for uncertain retries
    const command = c.pendingCreateCommand ?? createCommand(validated.body, this.deps.newId)
    this.composer = { ...this.composer!, pendingCreateCommand: command }
    const res = await createAnnouncement(this.deps, ctx, command.body, command.key)
    return this.finishComposerSubmit(res, true)
  }

  private finishComposerSubmit(
    res: ApiCallResult<StaffAnnouncement> | null,
    isCreate: boolean,
  ): { ok: boolean; saved?: StaffAnnouncement } {
    if (!res || !this.composer) {
      if (this.composer) {
        this.composer = { ...this.composer, submitting: false }
        this.changed()
      }
      return { ok: false }
    }

    if (res.ok) {
      const saved = res.data
      if (this.detail && this.detail.id === saved.id) {
        this.detail = saved
        this.syncItemFromDetail(saved)
      }
      this.composer = null
      this.changed()
      void this.loadList('refresh')
      return { ok: true, saved }
    }

    const keepFrozenCommand = isCreate && res.outcome.kind === 'uncertain'
    this.composer = {
      ...this.composer,
      submitting: false,
      submitError: res.message,
      pendingCreateCommand: keepFrozenCommand ? this.composer.pendingCreateCommand : null,
    }
    this.changed()
    return { ok: false }
  }
}
