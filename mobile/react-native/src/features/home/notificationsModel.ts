import { ApiError, type ApiClient } from '../../core/api.ts'
import { Model } from '../../core/model.ts'
import type { AcademyContext, AccountScope } from '../../core/ownership.ts'

const same = (a: AcademyContext | null, b: AcademyContext | null) => a === b || (!!a && !!b && a.academyId === b.academyId && a.epoch === b.epoch)

/** One in-app concern notification (concerns OpenAPI). */
export type NotificationMedia = Readonly<{ count: number; voice: boolean; seconds?: number | null; records?: number }> | null

export type AppNotification = Readonly<{
  id: string
  kind: 'concern_added' | 'concern_message' | 'concern_mention' | 'concern_settled' | 'concern_reopened' | string
  concernId: string
  concernTitle: string
  actorName: string | null
  body: string | null
  media: NotificationMedia
  deleted: boolean
  createdAt: string
  read: boolean
}>

function decodeNotificationMedia(value: unknown): NotificationMedia {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const m = value as Record<string, unknown>
  if (typeof m.count !== 'number') return null
  const seconds = typeof m.seconds === 'number' ? m.seconds : null
  const records = typeof m.records === 'number' && m.records > 0 ? m.records : undefined
  return Object.freeze({ count: m.count, voice: m.voice === true, ...(seconds !== null ? { seconds } : {}), ...(records !== undefined ? { records } : {}) })
}

export function notificationPreview(item: Pick<AppNotification, 'body' | 'media' | 'deleted'>): string | null {
  if (item.deleted) return 'Message deleted'
  if (item.body) return item.body
  const m = item.media
  if (!m) return null
  if (m.count === 0) return m.records === 1 ? 'Record' : m.records ? `${m.records} records` : null
  if (m.voice) return 'Voice note'
  return m.count === 1 ? 'Attachment' : `${m.count} attachments`
}

export function decodeNotifications(json: unknown): readonly AppNotification[] {
  const items = (json as { items?: unknown } | null)?.items
  if (!Array.isArray(items)) throw new TypeError('items')
  return items.map((value) => {
    const item = value as Record<string, unknown>
    if (typeof item.id !== 'string' || typeof item.concern_id !== 'string' || typeof item.created_at !== 'string') throw new TypeError('notification')
    const deleted = item.deleted === true
    return Object.freeze({
      id: item.id, kind: String(item.kind), concernId: item.concern_id, concernTitle: typeof item.concern_title === 'string' ? item.concern_title : 'Concern',
      actorName: typeof item.actor_name === 'string' ? item.actor_name : null,
      body: deleted ? null : typeof item.body === 'string' ? item.body : null,
      media: deleted ? null : decodeNotificationMedia(item.media),
      deleted,
      createdAt: item.created_at, read: item.read_at !== null && item.read_at !== undefined,
    })
  })
}

export type NotificationsDeps = Readonly<{
  api: Pick<ApiClient, 'get' | 'post'>
  scope: AccountScope
  isCurrent: (context: AcademyContext) => boolean
  onUnauthenticated: () => void | Promise<void>
}>

/**
 * The selected academy's concern notifications: unread count for the bell and the newest page for the sheet. Only
 * the newest load for the current selection commits; marking read is the server's command (never offline).
 */
export class NotificationsModel extends Model {
  unread = 0
  items: readonly AppNotification[] = []
  state: 'idle' | 'loading' | 'loaded' | 'failed' = 'idle'
  /** The last failed sheet action (a refresh with items kept, or Mark all read), until the next attempt. */
  error: string | null = null
  private context: AcademyContext | null = null
  // The bell count and the sheet's page load independently; each keeps only its newest answer.
  private countGeneration = 0
  private pageGeneration = 0
  private readonly deps: NotificationsDeps

  constructor(deps: NotificationsDeps) {
    super()
    this.deps = deps
  }

  private base(context: AcademyContext) {
    return `api/v1/academies/${encodeURIComponent(context.academyId)}/notifications`
  }

  private current(context: AcademyContext) {
    return same(this.context, context) && this.deps.isCurrent(context) && this.deps.scope.isActive
  }

  private failed(error: unknown) {
    if (error instanceof ApiError && error.kind === 'unauthenticated') void this.deps.onUnauthenticated()
  }

  /** The unread count for the bell; a failure keeps the last count. */
  async refresh(context: AcademyContext | null = this.context): Promise<void> {
    if (!same(context, this.context)) {
      this.items = []
      this.unread = 0
      this.state = 'idle'
      this.error = null
      this.pageGeneration++
    }
    this.context = context
    const generation = ++this.countGeneration
    if (!context) return this.changed()
    try {
      const value = await this.deps.api.get<{ count: number }>(`${this.base(context)}/unread`, { signal: this.deps.scope.signal })
      if (generation !== this.countGeneration || !this.current(context)) return
      this.unread = typeof value?.count === 'number' ? value.count : 0
      this.changed()
    } catch (error) {
      if (generation === this.countGeneration && this.current(context)) this.failed(error)
    }
  }

  async load(): Promise<void> {
    const context = this.context
    if (!context) return
    const generation = ++this.pageGeneration
    this.state = 'loading'
    this.error = null
    this.changed()
    try {
      const items = await this.deps.api.get(`${this.base(context)}?limit=50`, { signal: this.deps.scope.signal, decode: decodeNotifications })
      if (generation !== this.pageGeneration || !this.current(context)) return
      this.items = items
      this.state = 'loaded'
    } catch (error) {
      if (generation !== this.pageGeneration || !this.current(context)) return
      this.failed(error)
      this.state = 'failed'
      this.error = "Couldn't refresh notifications"
    }
    this.changed()
  }

  /** Marks everything in this academy read once the server acknowledges. */
  async markAllRead(): Promise<void> {
    const context = this.context
    if (!context || !this.unread) return
    this.error = null
    this.changed()
    try {
      await this.deps.api.post(`${this.base(context)}/read`, {}, null, { signal: this.deps.scope.signal })
      if (!this.current(context)) return
      this.countGeneration++
      this.unread = 0
      this.items = this.items.map((item) => ({ ...item, read: true }))
      this.changed()
    } catch (error) {
      if (!this.current(context)) return
      this.failed(error)
      this.error = "Couldn't mark notifications read"
      this.changed()
    }
  }
}
