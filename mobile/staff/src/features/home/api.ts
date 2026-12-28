// Wire decoders for Home: `GET /api/v1/academies/{id}/home` (web Staff Home projection, sessions-attendance
// OpenAPI) and the concern reads (concerns OpenAPI). Decoders check the fields Home relies on; anything else is an
// unreadable response. Optional Staff Home sections stay undefined when the server omits them: unknown, never zero.

export type Week = Readonly<{ week: string; sessions: number; attended: number; counted: number; added: number }>
export type TrendPoint = Readonly<{ week: string; score: number | null }>
export type Watched = Readonly<{ id: string; name: string; level: string; score: number; change: number | null; trend: readonly TrendPoint[] }>
/** `recipients`: students it was assigned to; null from servers that don't send it. */
export type MarkedAssignment = Readonly<{ id: string; title: string; marked: number; recipients: number | null; average: number; level: string | null }>
export type AttentionKind = 'attendance' | 'review' | 'assignment'
/**
 * `level`: the task's level name; `artwork`: a lesson task's own or inherited section artwork. Null when the task has
 * none or the server predates them.
 */
export type AttentionItem = Readonly<{ kind: AttentionKind; id: string; title: string; amount: number; level: string | null; artwork: string | null; artwork_color: string | null }>
export type PlannedToday = Readonly<{ id: string; title: string; location: string | null; startsAt: string; endsAt: string }>

export type StaffHome = Readonly<{
  /** Null without an open academic year. */
  year: number | null
  attentionCount: number
  /** The oldest eight tasks; `attentionCount` covers all of them. */
  attention: readonly AttentionItem[]
  studentsTotal: number
  today: readonly PlannedToday[]
  attendance?: readonly Week[]
  watch?: readonly Watched[]
  assignments?: readonly MarkedAssignment[]
}>

type Json = Record<string, unknown>

const object = (value: unknown, key: string): Json => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError(key)
  return value as Json
}
const array = (value: unknown, key: string): unknown[] => {
  if (!Array.isArray(value)) throw new TypeError(key)
  return value
}
const string = (json: Json, key: string): string => {
  const value = json[key]
  if (typeof value !== 'string') throw new TypeError(key)
  return value
}
const nullableString = (json: Json, key: string): string | null => {
  const value = json[key]
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') throw new TypeError(key)
  return value
}
const number = (json: Json, key: string): number => {
  const value = json[key]
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new TypeError(key)
  return value
}
const nullableNumber = (json: Json, key: string): number | null => (json[key] === null || json[key] === undefined ? null : number(json, key))
/** An optional section: absent stays undefined. */
const section = <T>(json: Json, key: string, item: (row: Json) => T): readonly T[] | undefined =>
  json[key] === undefined || json[key] === null ? undefined : array(json[key], key).map((row) => item(object(row, key)))

const KINDS: readonly string[] = ['attendance', 'review', 'assignment']

export function decodeStaffHome(value: unknown): StaffHome {
  const json = object(value, 'home')
  const students = object(json.students, 'students')
  return Object.freeze({
    year: nullableNumber(json, 'year'),
    attentionCount: number(json, 'attention_count'),
    // A task kind from a newer server is skipped rather than shown with a guessed destination.
    attention: array(json.attention, 'attention').map((row) => object(row, 'attention')).filter((row) => KINDS.includes(row.kind as string)).map((row) => ({
      kind: row.kind as AttentionKind, id: string(row, 'id'), title: string(row, 'title'), amount: number(row, 'amount'), level: nullableString(row, 'level'),
      artwork: nullableString(row, 'artwork'), artwork_color: nullableString(row, 'artwork_color'),
    })),
    studentsTotal: number(students, 'total'),
    today: array(json.today, 'today').map((row) => {
      const item = object(row, 'today')
      return { id: string(item, 'id'), title: string(item, 'title'), location: nullableString(item, 'location'), startsAt: string(item, 'starts_at'), endsAt: string(item, 'ends_at') }
    }),
    attendance: section(json, 'attendance', (row) => ({
      week: string(row, 'week'), sessions: number(row, 'sessions'), attended: number(row, 'attended'), counted: number(row, 'counted'), added: number(row, 'added'),
    })),
    watch: section(json, 'watch', (row) => ({
      id: string(row, 'id'), name: string(row, 'name'), level: string(row, 'level'), score: number(row, 'score'), change: nullableNumber(row, 'change'),
      trend: array(row.trend, 'trend').map((point) => {
        const p = object(point, 'trend')
        return { week: string(p, 'week'), score: nullableNumber(p, 'score') }
      }),
    })),
    assignments: section(json, 'assignments', (row) => ({
      id: string(row, 'id'), title: string(row, 'title'), marked: number(row, 'marked'), recipients: nullableNumber(row, 'recipients'), average: number(row, 'average'), level: nullableString(row, 'level'),
    })),
  })
}

export type Person = Readonly<{ userId: string; name: string | null; avatarUrl: string | null }>

/** One inbox entry: no message previews are kept. */
export type Chat = Readonly<{
  id: string
  /** The academy whose inbox listed it; its messages are read under that academy. */
  academyId: string
  title: string
  /** A private chat between two staff members. */
  direct: boolean
  /** The academy staff room. */
  pinned: boolean
  unread: number
  unreadMentions: number
  /** Latest activity, for ordering chats from several academies. */
  updatedAt: string
  participants: readonly Person[]
}>

const person = (row: Json): Person => ({ userId: string(row, 'user_id'), name: nullableString(row, 'name'), avatarUrl: nullableString(row, 'avatar_url') })

export function decodeInbox(value: unknown, academyId: string): readonly Chat[] {
  const json = object(value, 'inbox')
  return Object.freeze(array(json.concerns, 'concerns').map((row) => {
    const item = object(row, 'concern')
    return {
      id: string(item, 'id'), academyId, title: string(item, 'title'), direct: item.direct === true, pinned: item.pinned === true,
      unread: number(item, 'unread'), unreadMentions: nullableNumber(item, 'unread_mentions') ?? 0, updatedAt: nullableString(item, 'updated_at') ?? '',
      participants: (item.participants === undefined ? [] : array(item.participants, 'participants')).map((p) => person(object(p, 'participant'))),
    }
  }))
}

export type Message = Readonly<{
  id: string
  seq: number
  authorId: string
  authorName: string | null
  /** Null once deleted or for a media-only message. */
  body: string | null
  deleted: boolean
  createdAt: string
  /** Attachments the app can't open yet; shown as a label. */
  media: 'voice' | 'file' | null
}>

export type MessageWindow = Readonly<{ messages: readonly Message[]; hasMore: boolean }>

export function decodeMessage(value: unknown): Message {
  const row = object(value, 'message')
  const attachments = row.attachments === undefined ? [] : array(row.attachments, 'attachments').map((a) => object(a, 'attachment'))
  return Object.freeze({
    id: string(row, 'id'), seq: number(row, 'seq'), authorId: string(row, 'author_id'), authorName: nullableString(row, 'author_name'),
    body: nullableString(row, 'body'), deleted: nullableString(row, 'deleted_at') !== null, createdAt: string(row, 'created_at'),
    media: attachments.length ? (attachments.some((a) => a.kind === 'voice') ? 'voice' : 'file') : null,
  })
}

export function decodeMessageWindow(value: unknown): MessageWindow {
  const json = object(value, 'window')
  return Object.freeze({ messages: array(json.messages, 'messages').map(decodeMessage), hasMore: json.has_more === true })
}
