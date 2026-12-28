// Pure Concerns rules: inbox filters and order, mention text, bubble grouping, activity avatars and the message
// actions the conversation permissions allow. The server decides; these shape what is shown and offered.
import { recordKey, type ConcernLinkRecord, type RecordRef } from '../records/contract.ts'
import type { Detail, InboxRow, MediaSummary, Message, Person } from './api.ts'

export type Chip = 'unread' | 'ongoing' | 'private'
export type InboxView = Readonly<{ chips: ReadonlySet<Chip>; settled: boolean }>

/**
 * workflows.md Concerns inbox: no chips combine ongoing concerns and private chats by recent activity with the
 * Staff room pinned; Ongoing and Private narrow the category; Unread narrows either. Settled (from the menu) shows
 * settled concerns.
 */
export function inboxRows(rows: readonly InboxRow[], view: InboxView): InboxRow[] {
  const { chips, settled } = view
  const matches = rows.filter((r) => {
    if (settled) return r.status === 'settled' && (!chips.has('unread') || r.unread > 0)
    if (r.status !== 'ongoing') return false
    if (chips.has('ongoing') && !chips.has('private') && r.direct) return false
    if (chips.has('private') && !chips.has('ongoing') && !r.direct) return false
    if (chips.has('unread') && r.unread === 0) return false
    return true
  })
  return matches.sort((a, b) => (a.pinned === b.pinned ? b.updatedAt.localeCompare(a.updatedAt) : a.pinned ? -1 : 1))
}

/** Unread shows only while unread conversations exist. */
export const visibleChips = (rows: readonly InboxRow[]): Chip[] =>
  rows.some((r) => r.status === 'ongoing' && r.unread > 0) ? ['unread', 'ongoing', 'private'] : ['ongoing', 'private']

/** The name a row shows: the other person of a private chat, the Staff room, or the title. */
export function rowName(row: Pick<InboxRow, 'direct' | 'pinned' | 'title' | 'participants'>, userId: string): string {
  if (row.pinned) return 'Staff room'
  if (row.direct) return row.participants.find((p) => p.userId !== userId)?.name ?? 'Staff'
  return row.title
}

/** The row's faces: the other person of a private chat, otherwise the first two other participants (never the viewer). */
export const rowFaces = (row: Pick<InboxRow, 'direct' | 'participants'>, userId: string): Person[] =>
  row.participants.filter((p) => p.userId !== userId).slice(0, row.direct ? 1 : 2)

export type Segment = { kind: 'text'; text: string } | { kind: 'mention'; userId: string; name: string }

/** Message text with `<@id>` mentions as the person's current name (falling back to the stored text). */
export function segments(body: string, names: (userId: string) => string | null): Segment[] {
  const out: Segment[] = []
  const re = /<@([0-9a-fA-F-]{36})>/g
  let last = 0
  for (let m = re.exec(body); m; m = re.exec(body)) {
    if (m.index > last) out.push({ kind: 'text', text: body.slice(last, m.index) })
    out.push({ kind: 'mention', userId: m[1]!, name: names(m[1]!) ?? 'Staff' })
    last = m.index + m[0].length
  }
  if (last < body.length) out.push({ kind: 'text', text: body.slice(last) })
  return out
}

/** Media summary for a live message's attachments and records (quotes, inbox, accessibility). */
export function messageMediaSummary(m: Pick<Message, 'attachments' | 'records'>): MediaSummary {
  const count = m.attachments.length
  const records = m.records.length
  if (!count && !records) return null
  const voice = m.attachments.find((a) => a.kind === 'voice')
  return {
    count,
    voice: !!voice,
    ...(voice?.durationSeconds ? { seconds: voice.durationSeconds } : {}),
    ...(records > 0 ? { records } : {}),
  }
}

/** One line of preview text for a message (inbox rows, reply quotes, notifications). */
export function previewText(
  m: { body: string | null; deleted: boolean; media: { count: number; voice: boolean; seconds?: number | null; records?: number } | null },
  names: (id: string) => string | null,
): string {
  if (m.deleted) return 'Message deleted'
  if (m.body) return segments(m.body, names).map((s) => (s.kind === 'text' ? s.text : `@${s.name}`)).join('').replace(/\s+/g, ' ').trim()
  if (m.media) {
    if (m.media.count === 0) {
      return m.media.records === 1 ? 'Record' : m.media.records ? `${m.media.records} records` : ''
    }
    if (m.media.voice) return 'Voice note'
    return m.media.count === 1 ? 'Attachment' : `${m.media.count} attachments`
  }
  return ''
}

const MINUTE = 60_000
export const EDIT_WINDOW_MS = 5 * MINUTE

export type BubbleLayout = Readonly<{
  /** A day divider precedes this message: the first message of each calendar day (device time). */
  timeBreak: boolean
  /** Gap above: small within one sender's run, larger when the sender changes. */
  gap: 'none' | 'small' | 'large'
  /** Same sender as the previous / next message on the same day. */
  joinsPrevious: boolean
  joinsNext: boolean
  showName: boolean
  showPortrait: boolean
}>

const sameDay = (a: string, b: string) => new Date(a).toDateString() === new Date(b).toDateString()

/** Grouping for each message in order. Corner rounding uses `joinsPrevious`/`joinsNext` with measured widths. */
export function bubbleLayouts(messages: readonly Pick<Message, 'authorId' | 'createdAt'>[], userId: string, group: boolean): BubbleLayout[] {
  return messages.map((m, i) => {
    const prev = messages[i - 1]
    const next = messages[i + 1]
    const timeBreak = !prev || !sameDay(prev.createdAt, m.createdAt)
    const nextBreak = !next || !sameDay(m.createdAt, next.createdAt)
    const joinsPrevious = !!prev && !timeBreak && prev.authorId === m.authorId
    const joinsNext = !!next && !nextBreak && next.authorId === m.authorId
    const own = m.authorId === userId
    return {
      timeBreak, gap: !prev || timeBreak ? 'none' : joinsPrevious ? 'small' : 'large', joinsPrevious, joinsNext,
      showName: group && !own && !joinsPrevious, showPortrait: group && !own && !joinsNext,
    }
  })
}

/**
 * Facing corners of two consecutive bubbles from one sender are reduced only where their edges align across the
 * gap: on the sender's side (left for incoming, right for own) always, on the far side only when both widths match.
 * The last incoming group bubble (beside its portrait) and the last self bubble in a run have a tighter bottom corner.
 */
export function cornerRadii(own: boolean, joinsPrevious: boolean, joinsNext: boolean, width: number, prevWidth: number | null, nextWidth: number | null, showPortrait = false) {
  const full = 18, tight = 6
  const same = (a: number | null) => a !== null && Math.abs(a - width) < 1
  const near = own ? 'Right' : 'Left'
  const far = own ? 'Left' : 'Right'
  return {
    [`borderTop${near}Radius`]: joinsPrevious ? tight : full,
    [`borderBottom${near}Radius`]: joinsNext ? tight : own || showPortrait ? 4 : full,
    [`borderTop${far}Radius`]: joinsPrevious && same(prevWidth) ? tight : full,
    [`borderBottom${far}Radius`]: joinsNext && same(nextWidth) ? tight : full,
  } as Record<string, number>
}

/**
 * Activity portraits: each other participant once, at the latest message they sent or viewed, whichever is later;
 * the viewer is never shown. Returns message id → people (in participant order).
 */
export function activityPortraits(messages: readonly Pick<Message, 'id' | 'seq' | 'authorId'>[], participants: readonly Pick<Detail['participants'][number], 'userId' | 'lastReadSeq' | 'name' | 'avatarUrl'>[], userId: string) {
  const out = new Map<string, Person[]>()
  if (!messages.length) return out
  for (const p of participants) {
    if (p.userId === userId) continue
    const sent = [...messages].reverse().find((m) => m.authorId === p.userId)?.seq ?? 0
    const seq = Math.max(sent, p.lastReadSeq)
    const at = [...messages].reverse().find((m) => m.seq <= seq)
    if (!at) continue
    const list = out.get(at.id) ?? []
    list.push({ userId: p.userId, name: p.name, avatarUrl: p.avatarUrl })
    out.set(at.id, list)
  }
  return out
}

export type MessageAction = 'reply' | 'edit' | 'delete'

/** Conversation capabilities: reply while ongoing; edit own text/record messages within five minutes; delete own while ongoing. */
export function messageActions(
  m: Pick<Message, 'authorId' | 'createdAt' | 'deletedAt' | 'body'> & { records?: readonly unknown[] },
  userId: string,
  status: 'ongoing' | 'settled',
  now: number,
): MessageAction[] {
  if (m.deletedAt || status !== 'ongoing') return []
  const out: MessageAction[] = ['reply']
  const hasEditableContent = m.body !== null || (m.records?.length ?? 0) > 0
  if (m.authorId === userId && hasEditableContent && now - Date.parse(m.createdAt) < EDIT_WINDOW_MS) out.push('edit')
  if (m.authorId === userId) out.push('delete')
  return out
}

/** An active `#query` at the caret in a new message composer. */
export type HashQuery = Readonly<{ query: string; start: number; end: number }>

const HASH_QUERY_MAX = 100

/**
 * Finds an active `#query` at a collapsed caret position on the current line.
 * Triggers only when `#` is at index 0 or immediately after whitespace (not inside words/URLs),
 * allows spaces inside the query, and yields to `@mention` tokens.
 */
export function recordHashQuery(
  text: string,
  selection: Readonly<{ start: number; end: number }>,
): HashQuery | null {
  if (selection.start !== selection.end) return null
  const caret = selection.start
  if (caret < 1 || caret > text.length) return null
  const lineStart = text.lastIndexOf('\n', caret - 1) + 1
  for (let i = caret - 1; i >= lineStart; i -= 1) {
    if (text[i] !== '#') continue
    if (i > lineStart && !/\s/.test(text[i - 1]!)) continue
    const query = text.slice(i + 1, caret)
    if (query.length > HASH_QUERY_MAX) return null
    if (/(?:^|\s)@/.test(query)) return null
    return { query, start: i, end: caret }
  }
  return null
}

/** Removes only the matched `#query` span and returns the restored caret index. */
export function removeHashQuery(
  text: string,
  range: Readonly<{ start: number; end: number }>,
): { text: string; caret: number } {
  const start = Math.max(0, Math.min(text.length, range.start))
  const end = Math.max(start, Math.min(text.length, range.end))
  return {
    text: text.slice(0, start) + text.slice(end),
    caret: start,
  }
}

/**
 * Distinct, available, linkable records shared in non-deleted messages of a conversation,
 * omitting any records already in `exclude`. Retired historical kinds are never offered.
 */
export function sharedConversationRecords(
  messages: readonly Message[],
  exclude: readonly RecordRef[],
): ConcernLinkRecord[] {
  const excluded = new Set(exclude.map((ref) => recordKey(ref)))
  const shared = new Map<string, ConcernLinkRecord>()
  for (const m of messages) {
    if (m.deletedAt) continue
    for (const record of m.records) {
      if (record.label === null || record.kind === 'submission' || record.kind === 'result') continue
      const key = recordKey(record)
      if (excluded.has(key)) continue
      shared.set(key, record as ConcernLinkRecord)
    }
  }
  return [...shared.values()]
}

/** The open `@query` at the end of the composer text, or null. */
export function mentionQuery(text: string): string | null {
  const m = /(?:^|\s)@([^\s@]{0,30})$/.exec(text)
  return m ? m[1]! : null
}

export type MentionPick = Readonly<{ userId: string; name: string }>

/** Completes the trailing `@query` with the picked person's name. */
export const completeMention = (text: string, pick: MentionPick) => text.replace(/@([^\s@]{0,30})$/, `@${pick.name} `)

/**
 * The stored body and `mentions`: each picked `@Name` still present becomes `<@id>` (the web's token); names typed
 * without picking stay plain text.
 */
export function encodeMentions(text: string, picks: readonly MentionPick[]): { body: string; mentions: string[] } {
  let body = text
  const mentions: string[] = []
  // Longest names first, whole names only: "@Mona Adel" is never read as "@Mona" followed by text.
  for (const pick of [...picks].sort((x, y) => y.name.length - x.name.length)) {
    const token = new RegExp(`@${pick.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'u')
    const found = token.exec(body)
    if (!found) continue
    body = body.slice(0, found.index) + `<@${pick.userId}>` + body.slice(found.index + found[0].length)
    if (!mentions.includes(pick.userId)) mentions.push(pick.userId)
  }
  return { body: body.trim(), mentions }
}

/** Composer text of a stored body (editing): tokens as @Name, with the picks that reproduce them. */
export function decodeMentions(body: string, names: (id: string) => string | null): { text: string; picks: MentionPick[] } {
  const picks: MentionPick[] = []
  const text = body.replace(/<@([0-9a-fA-F-]{36})>/g, (_, id: string) => {
    const name = names(id) ?? 'Staff'
    picks.push({ userId: id, name })
    return `@${name}`
  })
  return { text, picks }
}

export const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '🙏', '✅'] as const

export const formatBytes = (bytes: number) => (bytes < 1024 ? `${bytes} B` : bytes < 1024 ** 2 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 ** 2).toFixed(1)} MB`)
export const formatDuration = (seconds: number | null) => {
  const s = Math.max(0, Math.round(seconds ?? 0))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
