// Wire decoders for the staff concerns API (web/docs/api/concerns.openapi.yaml). Snake case in, camel out. A
// response missing a field the companion relies on is unreadable rather than guessed.
import { adaptConcernRecord, adaptConcernRecords } from '../records/adapters.ts'
import type { ConcernRecord } from '../records/contract.ts'

type Json = Record<string, unknown>
const obj = (v: unknown, key: string): Json => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new TypeError(key)
  return v as Json
}
const arr = (v: unknown, key: string): unknown[] => {
  if (!Array.isArray(v)) throw new TypeError(key)
  return v
}
const str = (j: Json, k: string): string => {
  if (typeof j[k] !== 'string') throw new TypeError(k)
  return j[k] as string
}
const nstr = (j: Json, k: string): string | null => (j[k] === null || j[k] === undefined ? null : str(j, k))
const num = (j: Json, k: string): number => {
  if (typeof j[k] !== 'number') throw new TypeError(k)
  return j[k] as number
}
const optArr = (j: Json, k: string) => (j[k] === undefined || j[k] === null ? [] : arr(j[k], k))

export type Person = Readonly<{ userId: string; name: string | null; avatarUrl: string | null }>
const person = (v: unknown): Person => {
  const j = obj(v, 'person')
  return { userId: str(j, 'user_id'), name: nstr(j, 'name'), avatarUrl: nstr(j, 'avatar_url') }
}

export type MediaSummary = Readonly<{ count: number; voice: boolean; seconds?: number | null; records?: number }> | null
const media = (v: unknown): MediaSummary => {
  if (!v) return null
  const m = obj(v, 'media')
  const count = num(m, 'count')
  const voice = m.voice === true
  const seconds = typeof m.seconds === 'number' ? m.seconds : null
  const records = typeof m.records === 'number' && m.records > 0 ? m.records : undefined
  return Object.freeze({ count, voice, ...(seconds !== null ? { seconds } : {}), ...(records !== undefined ? { records } : {}) })
}

export type Status = 'ongoing' | 'settled'

export type InboxRow = Readonly<{
  id: string
  title: string
  status: Status
  updatedAt: string
  muted: boolean
  pinned: boolean
  direct: boolean
  lastReadSeq: number
  unread: number
  unreadMentions: number
  participants: readonly Person[]
  last: Readonly<{ seq: number; authorId: string; authorName: string | null; body: string | null; deleted: boolean; createdAt: string; media: MediaSummary }> | null
}>

export function decodeInboxPage(value: unknown): { rows: readonly InboxRow[]; hasMore: boolean } {
  const j = obj(value, 'inbox')
  return {
    hasMore: j.has_more === true,
    rows: arr(j.concerns, 'concerns').map((v) => {
      const r = obj(v, 'concern')
      const last = r.last ? obj(r.last, 'last') : null
      return Object.freeze({
        id: str(r, 'id'), title: str(r, 'title'), status: str(r, 'status') as Status, updatedAt: str(r, 'updated_at'),
        muted: r.muted === true, pinned: r.pinned === true, direct: r.direct === true, lastReadSeq: num(r, 'last_read_seq'),
        unread: num(r, 'unread'), unreadMentions: typeof r.unread_mentions === 'number' ? r.unread_mentions : 0,
        participants: optArr(r, 'participants').map(person),
        last: last && {
          seq: num(last, 'seq'), authorId: str(last, 'author_id'), authorName: nstr(last, 'author_name'), body: nstr(last, 'body'),
          deleted: last.deleted === true, createdAt: str(last, 'created_at'), media: media(last.media),
        },
      })
    }),
  }
}

export type Attachment = Readonly<{ id: string; name: string; contentType: string; bytes: number; kind: 'file' | 'voice'; durationSeconds: number | null }>

export function decodeAttachment(v: unknown): Attachment {
  const a = obj(v, 'attachment')
  return Object.freeze({
    id: str(a, 'id'), name: str(a, 'name'), contentType: str(a, 'content_type'), bytes: num(a, 'bytes'), kind: a.kind === 'voice' ? 'voice' as const : 'file' as const,
    durationSeconds: typeof a.duration_seconds === 'number' ? a.duration_seconds : null,
  })
}

export type Message = Readonly<{
  id: string
  seq: number
  revision: number
  authorId: string
  authorName: string | null
  body: string | null
  mentions: readonly string[]
  createdAt: string
  editedAt: string | null
  deletedAt: string | null
  replyTo: Readonly<{ id: string; authorId: string; authorName: string | null; body: string | null; deleted: boolean; media: MediaSummary }> | null
  reactions: readonly Readonly<{ emoji: string; userIds: readonly string[] }>[]
  attachments: readonly Attachment[]
  records: readonly ConcernRecord[]
}>

export function decodeMessage(value: unknown): Message {
  const m = obj(value, 'message')
  const reply = m.reply_to ? obj(m.reply_to, 'reply_to') : null
  const deletedAt = nstr(m, 'deleted_at')
  return Object.freeze({
    id: str(m, 'id'), seq: num(m, 'seq'), revision: typeof m.revision === 'number' ? m.revision : 0, authorId: str(m, 'author_id'),
    authorName: nstr(m, 'author_name'), body: nstr(m, 'body'), mentions: optArr(m, 'mentions').map(String), createdAt: str(m, 'created_at'),
    editedAt: nstr(m, 'edited_at'), deletedAt,
    replyTo: reply && { id: str(reply, 'id'), authorId: str(reply, 'author_id'), authorName: nstr(reply, 'author_name'), body: nstr(reply, 'body'), deleted: reply.deleted === true, media: media(reply.media) },
    reactions: optArr(m, 'reactions').map((v) => {
      const r = obj(v, 'reaction')
      return { emoji: str(r, 'emoji'), userIds: arr(r.user_ids, 'user_ids').map(String) }
    }),
    attachments: deletedAt ? [] : optArr(m, 'attachments').map(decodeAttachment),
    records: deletedAt ? [] : Object.freeze(adaptConcernRecords(optArr(m, 'records'))),
  })
}

export type MessageWindow = Readonly<{ messages: readonly Message[]; hasMore: boolean; cursor: number }>
export function decodeWindow(value: unknown): MessageWindow {
  const j = obj(value, 'window')
  return { messages: arr(j.messages, 'messages').map(decodeMessage), hasMore: j.has_more === true, cursor: typeof j.cursor === 'number' ? j.cursor : 0 }
}

export type Participant = Person & Readonly<{ suspended: boolean; lastReadSeq: number; readAt: string | null }>

export type Detail = Readonly<{
  id: string
  title: string
  status: Status
  createdAt: string
  createdBy: string
  outcome: string | null
  settledAt: string | null
  settledByName: string | null
  lastSeq: number
  muted: boolean
  version: number
  canManage: boolean
  direct: boolean
  participants: readonly Participant[]
}>

export function decodeDetail(value: unknown): Detail {
  const d = obj(value, 'detail')
  return Object.freeze({
    id: str(d, 'id'), title: str(d, 'title'), status: str(d, 'status') as Status, createdAt: str(d, 'created_at'), createdBy: str(d, 'created_by'),
    outcome: nstr(d, 'outcome'), settledAt: nstr(d, 'settled_at'), settledByName: nstr(d, 'settled_by_name'), lastSeq: num(d, 'last_seq'),
    muted: d.muted === true, version: num(d, 'version'), canManage: d.can_manage === true, direct: d.direct === true,
    participants: arr(d.participants, 'participants').map((v) => {
      const p = obj(v, 'participant')
      return { ...person(p), suspended: p.suspended === true, lastReadSeq: num(p, 'last_read_seq'), readAt: nstr(p, 'read_at') }
    }),
  })
}

export type HistoryItem = Readonly<{ id: string; kind: string; occurredAt: string; actorName: string | null; subjectName: string | null; note: string | null; record: ConcernRecord | null }>
export const decodeHistory = (value: unknown): readonly HistoryItem[] =>
  arr(obj(value, 'history').items, 'items').map((v) => {
    const h = obj(v, 'item')
    return Object.freeze({
      id: str(h, 'id'), kind: str(h, 'kind'), occurredAt: str(h, 'occurred_at'),
      actorName: nstr(h, 'actor_name'), subjectName: nstr(h, 'subject_name'), note: nstr(h, 'note'),
      record: h.record ? adaptConcernRecord(h.record) : null,
    })
  })

export const decodeLinks = (value: unknown): readonly ConcernRecord[] =>
  Object.freeze(adaptConcernRecords(arr(obj(value, 'links').items, 'items')))

export type StaffMember = Readonly<{ userId: string; role: string; name: string | null; avatarUrl: string | null }>
export const decodeStaff = (value: unknown): readonly StaffMember[] =>
  arr(obj(value, 'staff').items, 'items').map((v) => {
    const s = obj(v, 'staff')
    return { userId: str(s, 'user_id'), role: str(s, 'role'), name: nstr(s, 'name'), avatarUrl: nstr(s, 'avatar_url') }
  })

export type SearchHit = Readonly<{ concernId: string; title: string; status: Status; messageId: string | null; body: string | null; authorName: string | null; createdAt: string; media: MediaSummary }>
export const decodeSearch = (value: unknown): readonly SearchHit[] =>
  arr(obj(value, 'search').items, 'items').map((v) => {
    const h = obj(v, 'hit')
    return { concernId: str(h, 'concern_id'), title: str(h, 'title'), status: str(h, 'status') as Status, messageId: nstr(h, 'message_id'), body: nstr(h, 'body'), authorName: nstr(h, 'author_name'), createdAt: str(h, 'created_at'), media: media(h.media) }
  })
