// An in-memory stand-in for the staff concerns API, used only by the local preview harness and its tests. It answers
// the same paths and wire shapes as web/docs/api/concerns.openapi.yaml from synthetic fixtures, so the real models,
// decoders and views run unchanged. It has no network path: it never calls fetch, and every write changes this
// process's memory only (lost on reload). Read receipts update the in-memory copy so unread counts react.
import type { ApiClient, RequestOptions } from '../../src/core/api.ts'
import { ApiError } from '../../src/core/api.ts'
import {
  FIXTURE_ACADEMY, PEOPLE, fixtureConcerns, fixtureRecordCatalog, wireMediaSummary,
  type WireConcern, type WireMessage, type WireRecord,
} from './fixtures.ts'

type Api = Pick<ApiClient, 'get' | 'post' | 'patch' | 'put' | 'delete'>

export type FixtureLog = { method: string; path: string }[]

/** `latencyMs` makes loading states visible; the tests use 0. */
export type FixtureUpload = { id: string; name: string; kind: 'file' | 'voice'; bytes: number; contentType: string; durationSeconds: number | null; arrived: boolean }

export function fixtureBackend({ latencyMs = 180, now = Date.now(), me = PEOPLE.me.user_id } = {}): Api & {
  log: FixtureLog; concerns: WireConcern[]; uploads: Map<string, FixtureUpload>
  /** Tests: the next matching request fails once with this error (a network drop, a refusal). */
  failNext(method: string, match: RegExp, error: Error): void
  /** Tests: removes the viewer from a concern, so its routes answer 403 FORBIDDEN. */
  revoke(concernId: string): void
} {
  const failures: { method: string; match: RegExp; error: Error }[] = []
  const concerns = fixtureConcerns(now)
  const catalog = fixtureRecordCatalog(now)
  const log: FixtureLog = []
  /** Reserved attachments; `arrived` is set by the fixture media's upload (no bytes leave the device). */
  const uploads = new Map<string, FixtureUpload>()
  let revision = 1000
  let historySeq = 1000

  const resolveRefs = (raw: unknown, max: number): WireRecord[] => {
    if (!Array.isArray(raw)) return []
    if (raw.length > max) throw refused(400, 'INVALID_REQUEST', `At most ${max} records allowed.`)
    const seen = new Set<string>()
    const resolved: WireRecord[] = []
    for (const item of raw) {
      if (!item || typeof item !== 'object') throw refused(400, 'INVALID_REQUEST', 'Invalid record reference.')
      const ref = item as { kind?: unknown; id?: unknown }
      if (typeof ref.kind !== 'string' || typeof ref.id !== 'string') throw refused(400, 'INVALID_REQUEST', 'Invalid record reference.')
      const key = `${ref.kind}:${ref.id.toLowerCase()}`
      if (seen.has(key)) throw refused(400, 'INVALID_REQUEST', 'Duplicate record reference.')
      seen.add(key)
      const found = catalog.byKey.get(key)
      if (!found) throw refused(409, 'RECORD_UNAVAILABLE', 'One or more records are no longer available.')
      resolved.push(found)
    }
    return resolved
  }

  const find = (concernId: string) => {
    const c = concerns.find((x) => x.id === concernId)
    if (!c) throw refused(404, 'NOT_FOUND', 'Concern not found.')
    return c
  }
  const own = (c: WireConcern) => c.participants.find((p) => p.user_id === me)
  const visible = (c: WireConcern) => !!own(c)
  const lastSeq = (c: WireConcern) => c.messages.at(-1)?.seq ?? 0
  const bump = (m: WireMessage) => ((m.revision = ++revision), m)

  const row = (c: WireConcern) => {
    const read = own(c)?.last_read_seq ?? 0
    const unread = c.messages.filter((m) => m.seq > read && m.author_id !== me && !m.deleted_at)
    const last = c.messages.at(-1)
    return {
      id: c.id, title: c.title, status: c.status, updated_at: last?.created_at ?? c.created_at, muted: c.muted, pinned: c.pinned, direct: c.direct,
      last_read_seq: read, unread: unread.length, unread_mentions: unread.filter((m) => m.mentions.includes(me)).length,
      participants: c.participants.map(({ user_id, name, avatar_url }) => ({ user_id, name, avatar_url })),
      last: last ? {
        seq: last.seq, author_id: last.author_id, author_name: last.author_name, body: last.body, deleted: !!last.deleted_at, created_at: last.created_at,
        media: last.deleted_at ? null : wireMediaSummary(last.attachments, last.records),
      } : null,
    }
  }
  const detail = (c: WireConcern) => {
    const { messages: _m, history: _h, pinned: _p, links: _l, ...rest } = c
    return { ...rest, last_seq: lastSeq(c) }
  }
  const window = (list: WireMessage[], hasMore: boolean) => ({ messages: list, has_more: hasMore, cursor: revision })

  const message = (c: WireConcern, body: Record<string, unknown>): WireMessage => {
    const existing = c.messages.find((m) => m.id === body.message_id)
    if (existing) return existing // retry with the same id: the original
    if (c.status === 'settled') throw refused(409, 'CONCERN_SETTLED', 'This concern is settled.')
    const reply = typeof body.reply_to_id === 'string' ? c.messages.find((m) => m.id === body.reply_to_id) : undefined
    const author = Object.values(PEOPLE).find((p) => p.user_id === me)!
    const attachments = ((body.attachment_ids as string[] | undefined) ?? []).map((aid) => {
      const u = uploads.get(aid)
      if (!u?.arrived) throw refused(409, 'ATTACHMENT_UNAVAILABLE', 'This attachment is not ready.')
      return { id: u.id, name: u.name, content_type: u.contentType, bytes: u.bytes, kind: u.kind, duration_seconds: u.durationSeconds }
    })
    const records = resolveRefs(body.records, 10)
    const textBody = typeof body.body === 'string' && body.body.trim() ? body.body : null
    if (!textBody && !attachments.length && !records.length) throw refused(400, 'INVALID_REQUEST', 'Message cannot be empty.')
    const m: WireMessage = {
      id: String(body.message_id), seq: lastSeq(c) + 1, revision: ++revision, author_id: me, author_name: author.name,
      body: textBody, mentions: (body.mentions as string[] | undefined) ?? [], created_at: new Date().toISOString(),
      edited_at: null, deleted_at: null, reactions: [],
      attachments,
      records,
      reply_to: reply ? {
        id: reply.id, author_id: reply.author_id, author_name: reply.author_name, body: reply.body, deleted: !!reply.deleted_at,
        media: reply.deleted_at ? null : wireMediaSummary(reply.attachments, reply.records),
      } : null,
    }
    c.messages.push(m)
    const p = own(c)
    if (p) p.last_read_seq = m.seq
    return m
  }

  const caller = () => Object.values(PEOPLE).find((p) => p.user_id === me)
  const isManager = () => {
    const role: string | undefined = caller()?.role
    return role === 'owner' || role === 'head_admin' || role === 'admin'
  }
  const searchCandidates = (q: URLSearchParams) => {
    const kind = q.get('kind') ?? ''
    const trimmed = (q.get('q') ?? '').trim()
    if (!['student', 'group', 'session', 'schedule', 'assessment', 'content_lesson'].includes(kind)) {
      throw refused(400, 'INVALID_REQUEST', 'Unsupported candidate kind.')
    }
    if (trimmed.length > 200) {
      throw refused(400, 'INVALID_REQUEST', 'Search query is too long.')
    }
    const needle = trimmed.toLocaleLowerCase()
    const allowed = kind === 'assessment' ? ['assignment', 'exam'] : [kind]
    const items = catalog.all
      .filter((r) => allowed.includes(r.kind))
      .filter((r) => !needle || [r.label, r.level, r.info].filter(Boolean).join(' ').toLocaleLowerCase().includes(needle))
      .slice(0, 20)
    return { items }
  }

  function route(method: string, path: string, body: Record<string, unknown>): unknown {
    const prefix = `api/v1/academies/${FIXTURE_ACADEMY}/concerns`
    if (!path.startsWith(prefix)) throw refused(404, 'NOT_FOUND', 'Not part of the fixture API.')
    const [rest = '', query = ''] = path.slice(prefix.length).split('?')
    const q = new URLSearchParams(query)
    const parts = rest.split('/').filter(Boolean).map(decodeURIComponent)

    if (!parts.length && method === 'GET') {
      const status = q.get('status') ?? 'ongoing'
      const rows = concerns.filter((c) => visible(c) && c.status === status).map(row)
      return { concerns: rows.sort((a, b) => b.updated_at.localeCompare(a.updated_at)), has_more: false }
    }
    if (!parts.length && method === 'POST') {
      if (!isManager()) throw refused(403, 'FORBIDDEN', 'Only academy management can create concerns.')
      const existing = concerns.find((x) => x.id === String(body.concern_id))
      if (existing) return { concern_id: existing.id }
      const links = resolveRefs(body.records, 50)
      const nowIso = new Date().toISOString()
      const actor = caller()?.name ?? 'Staff'
      const participantIds = body.whole_team === true
        ? Object.values(PEOPLE).map((p) => p.user_id)
        : [...new Set([me, ...((body.participant_ids as string[] | undefined) ?? [])])]
      const c: WireConcern = {
        id: String(body.concern_id), title: String(body.title), status: 'ongoing', created_at: nowIso, created_by: me, outcome: null,
        settled_at: null, settled_by_name: null, muted: false, version: 1, can_manage: true, direct: false, pinned: false, links,
        history: links.map((record) => ({
          id: `${String(body.concern_id)}-h-${++historySeq}`,
          kind: 'record_linked',
          occurred_at: nowIso,
          actor_name: actor,
          subject_name: null,
          note: null,
          record,
        })),
        messages: [],
        participants: participantIds.map((uid) => {
          const p = Object.values(PEOPLE).find((x) => x.user_id === uid)
          return { user_id: uid, name: p?.name ?? null, avatar_url: null, suspended: false, last_read_seq: 0, read_at: null }
        }),
      }
      concerns.push(c)
      message(c, { message_id: body.message_id, body: body.body, mentions: body.mentions })
      return { concern_id: c.id }
    }
    if (parts[0] === 'direct' && method === 'POST') {
      const other = String(body.user_id)
      if (other === me || !Object.values(PEOPLE).some((p) => p.user_id === other)) throw refused(400, 'INVALID_PARTICIPANT', 'Choose another staff member.')
      let c = concerns.find((x) => x.direct && x.participants.some((p) => p.user_id === other) && x.participants.some((p) => p.user_id === me))
      if (!c) {
        c = {
          id: String(body.concern_id), title: 'Private', status: 'ongoing', created_at: new Date().toISOString(), created_by: me, outcome: null, settled_at: null,
          settled_by_name: null, muted: false, version: 1, can_manage: false, direct: true, pinned: false, links: [], history: [], messages: [],
          participants: [me, other].map((uid) => ({ user_id: uid, name: Object.values(PEOPLE).find((x) => x.user_id === uid)?.name ?? null, avatar_url: null, suspended: false, last_read_seq: 0, read_at: null })),
        }
        concerns.push(c)
      }
      const m = message(c, { message_id: body.message_id, body: body.body, mentions: body.mentions })
      return { concern_id: c.id, academy_id: FIXTURE_ACADEMY, message: m }
    }
    if (parts[0] === 'staff') return { items: Object.values(PEOPLE).map(({ user_id, name, avatar_url, role }) => ({ user_id, name, avatar_url, role })) }
    if (parts[0] === 'links' && parts[1] === 'candidates' && parts.length === 2 && method === 'GET') {
      if (!isManager()) throw refused(403, 'FORBIDDEN', 'Only academy management can search records before creating a concern.')
      return searchCandidates(q)
    }
    if (parts[0] === 'search') {
      const term = (q.get('q') ?? '').toLocaleLowerCase()
      return {
        items: concerns.filter(visible).flatMap((c) => [
          ...(c.title.toLocaleLowerCase().includes(term) && !c.direct ? [{ concern_id: c.id, title: c.title, status: c.status, message_id: null, body: null, author_name: null, created_at: c.created_at, media: null }] : []),
          ...c.messages.filter((m) => m.body?.toLocaleLowerCase().includes(term)).map((m) => ({
            concern_id: c.id, title: c.title, status: c.status, message_id: m.id, body: m.body, author_name: m.author_name, created_at: m.created_at,
            media: m.deleted_at ? null : wireMediaSummary(m.attachments, m.records),
          })),
        ]).slice(0, 30),
      }
    }

    const c = find(parts[0]!)
    if (!visible(c)) throw refused(403, 'FORBIDDEN', 'You no longer have access to this conversation.')
    const [, section, target, action] = parts
    if (!section && method === 'GET') return detail(c)
    if (section === 'links' && target === 'candidates' && method === 'GET') {
      return searchCandidates(q)
    }
    if (section === 'links' && !target) {
      if (method === 'GET') {
        return { items: c.direct || c.pinned ? [] : c.links }
      }
      if (c.direct || c.pinned || !c.can_manage) {
        throw refused(403, 'NOT_PERMITTED', 'Only participating leadership can change linked records on formal concerns.')
      }
      if (c.status === 'settled') {
        throw refused(409, 'CONCERN_SETTLED', 'This concern is settled.')
      }
      const actor = Object.values(PEOPLE).find((p) => p.user_id === me)?.name ?? 'Staff'
      if (method === 'POST') {
        const kind = String(body.kind ?? '')
        const entityId = String(body.entity_id ?? '')
        const key = `${kind}:${entityId.toLowerCase()}`
        const found = catalog.byKey.get(key)
        if (!found) throw refused(409, 'RECORD_UNAVAILABLE', 'This record is no longer available.')
        if (!c.links.some((r) => `${r.kind}:${r.id.toLowerCase()}` === key)) {
          if (c.links.length >= 50) throw refused(400, 'INVALID_REQUEST', 'At most 50 linked records per concern.')
          c.links.push(found)
          c.history.push({ id: `${c.id}-h-${++historySeq}`, kind: 'record_linked', occurred_at: new Date().toISOString(), actor_name: actor, subject_name: null, note: null, record: found })
        }
        return { items: c.links }
      }
      if (method === 'DELETE') {
        const kind = q.get('kind') ?? ''
        const entityId = q.get('entity_id') ?? ''
        const key = `${kind}:${entityId.toLowerCase()}`
        const idx = c.links.findIndex((r) => `${r.kind}:${r.id.toLowerCase()}` === key)
        if (idx >= 0) {
          const [removed] = c.links.splice(idx, 1)
          c.history.push({ id: `${c.id}-h-${++historySeq}`, kind: 'record_unlinked', occurred_at: new Date().toISOString(), actor_name: actor, subject_name: null, note: null, record: removed! })
        }
        return { items: c.links }
      }
    }
    if (section === 'history') return { items: c.history }
    if (section === 'read') {
      const p = own(c)!
      p.last_read_seq = Math.max(p.last_read_seq, Number(body.seq) || 0)
      p.read_at = new Date().toISOString()
      return { ok: true }
    }
    if (section === 'mute') {
      c.muted = body.muted === true
      return { muted: c.muted }
    }
    if (section === 'attachments' && !target && method === 'POST') {
      const aid = String(body.attachment_id)
      const existing = uploads.get(aid)
      if (!existing) {
        const name = String(body.name)
        const contentType = body.kind === 'voice' ? 'audio/ogg' : /\.png$/i.test(name) ? 'image/png' : /\.jpe?g$/i.test(name) ? 'image/jpeg' : /\.pdf$/i.test(name) ? 'application/pdf' : 'application/octet-stream'
        uploads.set(aid, { id: aid, name, kind: body.kind === 'voice' ? 'voice' : 'file', bytes: Number(body.bytes), contentType, durationSeconds: null, arrived: false })
      }
      return { upload_url: existing?.arrived ? null : `fixture://upload/${aid}` }
    }
    if (section === 'attachments' && target && action === 'completion') {
      const u = uploads.get(target)
      if (!u?.arrived) throw refused(409, 'ATTACHMENT_UNAVAILABLE', 'The upload has not arrived.')
      return { id: u.id, name: u.name, content_type: u.contentType, bytes: u.bytes, kind: u.kind, duration_seconds: u.durationSeconds }
    }
    if (section === 'attachments' && target && method === 'DELETE') return { discarded: uploads.delete(target) }
    if (section === 'messages' && target === 'changes') {
      const after = Number(q.get('after_revision') ?? 0)
      return window(c.messages.filter((m) => m.revision > after), false)
    }
    if (section === 'messages' && !target && method === 'GET') {
      const before = q.get('before_seq')
      const list = before ? c.messages.filter((m) => m.seq < Number(before)) : c.messages
      return window(list.slice(-40), list.length > 40)
    }
    if (section === 'messages' && !target && method === 'POST') return message(c, body)
    if (section === 'messages' && target) {
      const m = c.messages.find((x) => x.id === target)
      if (!m) throw refused(404, 'NOT_FOUND', 'Message not found.')
      if (c.status === 'settled') throw refused(409, 'CONCERN_SETTLED', 'This concern is settled.')
      if (action === 'reactions') {
        const emoji = String(body.emoji)
        let r = m.reactions.find((x) => x.emoji === emoji)
        if (!r) m.reactions.push((r = { emoji, user_ids: [] }))
        r.user_ids = r.user_ids.filter((u) => u !== me).concat(body.on ? [me] : [])
        m.reactions = m.reactions.filter((x) => x.user_ids.length)
        return bump(m)
      }
      if (m.author_id !== me) throw refused(403, 'NOT_PERMITTED', 'Only the author can change this message.')
      if (method === 'PATCH') {
        const nextBody = body.body === null || body.body === undefined ? null : String(body.body).trim() || null
        if (nextBody === null && !m.attachments.length && !m.records.length) {
          throw refused(400, 'INVALID_REQUEST', 'Message cannot be empty.')
        }
        Object.assign(m, { body: nextBody, mentions: nextBody ? (body.mentions ?? []) : [], edited_at: new Date().toISOString() })
      }
      if (method === 'DELETE') Object.assign(m, { body: null, deleted_at: new Date().toISOString(), attachments: [], records: [], reactions: [] })
      return bump(m)
    }
    if (method === 'PATCH' && !section) {
      c.title = String(body.title)
      c.version++
      return detail(c)
    }
    if (section === 'settlement' || section === 'reopening') {
      if (body.expected_version !== c.version) throw refused(409, 'VERSION_CONFLICT', 'This concern changed. Review it and try again.')
      c.status = section === 'settlement' ? 'settled' : 'ongoing'
      c.outcome = section === 'settlement' ? String(body.outcome) : null
      c.version++
      c.history.push({ id: `${c.id}-${c.version}`, kind: section === 'settlement' ? 'settled' : 'reopened', occurred_at: new Date().toISOString(), actor_name: PEOPLE.me.name, subject_name: null, note: String(body.outcome ?? body.reason ?? '') })
      return detail(c)
    }
    if (section === 'participants') {
      if (method === 'POST') {
        for (const uid of (body.user_ids as string[]) ?? []) {
          if (c.participants.some((p) => p.user_id === uid)) continue
          const p = Object.values(PEOPLE).find((x) => x.user_id === uid)
          c.participants.push({ user_id: uid, name: p?.name ?? null, avatar_url: null, suspended: false, last_read_seq: 0, read_at: null })
        }
      } else c.participants = c.participants.filter((p) => p.user_id !== target)
      c.version++
      return detail(c)
    }
    throw refused(404, 'NOT_FOUND', `No fixture route for ${method} ${path}`)
  }

  async function perform<T>(method: string, path: string, body: unknown, options: RequestOptions<T>): Promise<T> {
    log.push({ method, path })
    const failing = failures.findIndex((f) => f.method === method && f.match.test(path))
    if (failing >= 0) {
      const [f] = failures.splice(failing, 1)
      if (latencyMs) await new Promise((resolve) => setTimeout(resolve, latencyMs))
      throw f!.error
    }
    if (latencyMs) await new Promise((resolve) => setTimeout(resolve, latencyMs))
    if (options.signal?.aborted) throw new ApiError('cancelled')
    // A structured clone: callers never share the in-memory objects.
    const json: unknown = JSON.parse(JSON.stringify(route(method, path, (body ?? {}) as Record<string, unknown>)))
    return options.decode ? options.decode(json) : (json as T)
  }

  return {
    log,
    concerns,
    uploads,
    failNext: (method, match, error) => void failures.push({ method, match, error }),
    revoke(concernId) {
      const c = concerns.find((x) => x.id === concernId)
      if (c) c.participants = c.participants.filter((p) => p.user_id !== me)
    },
    get: (path, options = {}) => perform('GET', path, undefined, options),
    post: (path, body, _key, options = {}) => perform('POST', path, body, options),
    patch: (path, body, _key, options = {}) => perform('PATCH', path, body, options),
    put: (path, body, _key, options = {}) => perform('PUT', path, body, options),
    delete: (path, _key, options = {}) => perform('DELETE', path, undefined, options),
  }
}

/** As the real client reports them: a 403 is `forbidden` (with its code for structured callers), others `rejected`. */
function refused(status: number, code: string, message: string) {
  const failure = Object.freeze({ status, code, message, requestId: null, retryAfter: null, details: null })
  return status === 403 ? new ApiError('forbidden', 'forbidden', failure) : new ApiError('rejected', message, failure)
}
