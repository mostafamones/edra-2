import type { AccountScope, AcademyContext } from '../../core/ownership.ts'
import type { ApiClient } from '../../core/api.ts'

export const ANNOUNCEMENT_TITLE_MAX = 150
export const ANNOUNCEMENT_BODY_MAX = 5000
export const ANNOUNCEMENT_TARGETS_MAX = 100
export const ANNOUNCEMENT_PAGE_SIZE = 25
export const LARGE_AUDIENCE_THRESHOLD = 100

export const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'] as const

export type AnnouncementDeps = {
  api: Pick<ApiClient, 'get' | 'post' | 'patch' | 'put' | 'delete'>
  context: AcademyContext
  scope: AccountScope
  isCurrent: (c: AcademyContext) => boolean
  onUnauthenticated: () => void
  onForbidden: () => void
  newId: () => string
}

export type TargetKind =
  | 'level'
  | 'student'
  | 'academy'
  | 'staff'
  | 'group'
  | 'class'
  | 'session'
  | 'assignment'
  | 'exam'

export type Target = {
  kind: TargetKind
  id: string | null
  label: string
}

export type AnnouncementRecordKind = 'content_lesson' | 'schedule' | 'session' | 'assignment' | 'exam'

export type AnnouncementRecord = {
  kind: AnnouncementRecordKind
  id: string
  label: string | null
  info?: string | null
  destination?: string | null
  pending?: boolean
  artwork?: string | null
  artwork_color?: string | null
  level?: string | null
  at?: string | null
}

export type Box = 'sent' | 'drafts' | 'received'
export type AnnouncementState = 'draft' | 'scheduled' | 'failed' | 'published' | 'withdrawn'
export type AnnouncementMode = 'students' | 'staff'
export type Delivery = 'students' | 'parents' | 'both'
export type PublishOnKind = 'assignment' | 'exam' | 'content_lesson'

export type PublishOn = {
  kind: PublishOnKind
  id: string
}

export type Counts = {
  students: number
  parents: number
  staff: number
}

export type ReactionEntry = {
  emoji: string
  count: number
}

export type ReactionSummary = {
  reactions: ReactionEntry[]
  my_reaction: string | null
}

export type AnnouncementActions = {
  edit: boolean
  delete: boolean
  cancel_schedule: boolean
  correct: boolean
  withdraw: boolean
  react: boolean
}

export type AnnouncementRevision = {
  revision: number
  title: string
  body: string
  replaced_at: string
  replaced_by: string | null
}

export type StaffAnnouncement = {
  id: string
  state: AnnouncementState
  mode: AnnouncementMode
  delivery: Delivery | null
  title: string
  body: string
  version: number
  revision: number
  author: {
    id: string
    name: string | null
  }
  created_at: string
  updated_at: string
  scheduled_for: string | null
  published_at: string | null
  edited_at: string | null
  edited_by: string | null
  withdrawn_at: string | null
  withdrawn_by: string | null
  failure: string | null
  failed_at: string | null
  targets: Target[]
  records: AnnouncementRecord[]
  publish_on: PublishOn | null
  manages: boolean
  recipients: (Counts & { read: Counts | null }) | null
  received: boolean
  can_see_reactors: boolean
  revisions: AnnouncementRevision[]
  actions: AnnouncementActions
  reactions: ReactionEntry[]
  my_reaction: string | null
}

export type AnnouncementListItem = StaffAnnouncement & {
  audience: string | null
  unread: boolean | null
  sort_at: string
}

export type AnnouncementListPage = {
  items: AnnouncementListItem[]
}

export type ScopeItem = {
  kind: 'level' | 'group'
  id: string
  label: string
}

export type StaffContext = {
  role: string
  year_id: string | null
  manager: boolean
  can_publish: boolean
  scope: ScopeItem[]
}

export type AudienceOption = {
  kind: Exclude<TargetKind, 'academy' | 'staff'>
  id: string
  label: string
  detail: string | null
}

export type AudienceSearchPage = {
  items: AudienceOption[]
}

export type Reactor = {
  kind: 'student' | 'parent' | 'staff'
  emoji: string
  reacted_at: string
  name: string | null
}

export type ReactorsPage = {
  items: Reactor[]
}

export type RecordsSearchPage = {
  items: AnnouncementRecord[]
  has_more: boolean
}

export type AnnouncementInput = {
  title: string
  body: string
  mode: AnnouncementMode
  delivery: Delivery | null
  targets: { kind: TargetKind; id: string | null }[]
  records: { kind: AnnouncementRecordKind; id: string }[]
  publish_on: PublishOn | null
}

export type ComposerAction = 'draft' | 'schedule' | 'publish'

export type SaveAnnouncementBody = {
  announcement: AnnouncementInput
  action: ComposerAction
  scheduled_for: string | null
}

export type PatchAnnouncementBody = SaveAnnouncementBody & {
  expected_version: number
}

export type CorrectAnnouncementBody = {
  expected_version: number
  title: string
  body: string
}

export type WithdrawAnnouncementBody = {
  expected_version: number
}

export const PUBLISH_ON_KINDS: readonly AnnouncementRecordKind[] = ['assignment', 'exam', 'content_lesson']

export function canHoldOnPublish(mode: AnnouncementMode, record: AnnouncementRecord | null): boolean {
  return mode === 'students' && !!record && record.pending === true && PUBLISH_ON_KINDS.includes(record.kind)
}

export function isValidSingleEmoji(value: string): boolean {
  if (value.length < 1 || value.length > 16) return false
  if (/[\s\p{Cc}]/u.test(value)) return false
  return /\p{Extended_Pictographic}|\p{Regional_Indicator}|⃣/u.test(value)
}

const FAILURE_MESSAGES: Record<string, string> = {
  author_unavailable: 'The author no longer has an active staff membership.',
  not_permitted: 'You do not have permission to publish to this audience.',
  no_scope: 'No publishing scope is assigned for the open academic year.',
  audience_rejected: 'Part of the selected audience is outside your publishing scope.',
  target_unavailable: 'A selected audience target is no longer available.',
  no_recipients: 'The selected audience had no eligible recipients.',
  year_closed: 'The academic year is closed.',
  validation: 'The announcement could not be validated for publication.',
}

export function failureReasonText(failure: string | null): string | null {
  if (!failure) return null
  return FAILURE_MESSAGES[failure] ?? `Could not publish (${failure}).`
}
