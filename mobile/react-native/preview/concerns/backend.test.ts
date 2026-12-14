// Run: node --test preview/concerns/backend.test.ts
// The real Concerns models over the in-memory fixture backend: populated inbox, a group thread, a private chat,
// replies, reactions, mentions, voice and file attachments, and interactions, with no network path.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AccountScope } from '../../src/core/ownership.ts'
import { ApiError } from '../../src/core/api.ts'
import { DirectModel, InboxModel, SearchModel, ThreadModel, type ConcernDeps, type LocalFile } from '../../src/features/concerns/models.ts'
import { activityPortraits, bubbleLayouts, inboxRows, rowName, visibleChips } from '../../src/features/concerns/present.ts'
import { fixtureBackend } from './backend.ts'
import { FIXTURE_ACADEMY, PEOPLE } from './fixtures.ts'

let n = 0
const deps = (api = fixtureBackend({ latencyMs: 0 })): ConcernDeps & { api: ReturnType<typeof fixtureBackend> } => ({
  api, scope: new AccountScope(), context: { academyId: FIXTURE_ACADEMY, epoch: 1 }, isCurrent: () => true,
  onUnauthenticated: () => {}, onForbidden: () => {}, newId: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '9')}`, userId: PEOPLE.me.user_id,
})

test('the fixture inbox is populated: pinned Staff room, group and private chats, unread and mentions, settled on demand', async () => {
  const d = deps()
  const inbox = new InboxModel(d)
  await inbox.load()
  const rows = inboxRows(inbox.rows, { chips: new Set(), settled: false })
  assert.equal(rowName(rows[0]!, d.userId), 'Staff room')
  assert.deepEqual(rows.map((r) => rowName(r, d.userId)), ['Staff room', 'Grade 9 mock exams', 'Laila Fathy', 'Room 3 projector', 'Karim Nabil'])
  const exam = rows.find((r) => r.title === 'Grade 9 mock exams')!
  assert.equal(exam.unread, 3)
  assert.equal(exam.unreadMentions, 1)
  assert.deepEqual(visibleChips(inbox.rows), ['unread', 'ongoing', 'private'])
  assert.equal(inboxRows(inbox.rows, { chips: new Set(['private']), settled: false }).length, 2)
  await inbox.load(true)
  assert.deepEqual(inboxRows(inbox.rows, { chips: new Set(), settled: true }).map((r) => r.title), ['Evening pickup times'])
})

test('a group thread has multiple senders, replies, reactions, attachments and activity portraits; opening it reads it locally', async () => {
  const d = deps()
  const inbox = new InboxModel(d)
  await inbox.load()
  const row = inbox.rows.find((r) => r.title === 'Grade 9 mock exams')!
  const thread = new ThreadModel(d, row.id, row.lastReadSeq)
  await thread.load()
  const m = thread.messages
  assert.equal(new Set(m.map((x) => x.authorId)).size, 5)
  assert.ok(m.some((x) => x.replyTo) && m.some((x) => x.reactions.length > 1))
  assert.ok(m.some((x) => x.attachments.some((a) => a.kind === 'voice' && a.durationSeconds === 14)))
  assert.ok(m.some((x) => x.attachments.some((a) => a.kind === 'file')))
  const layouts = bubbleLayouts(m, d.userId, true)
  assert.ok(layouts.some((l) => l.joinsPrevious) && layouts.some((l) => l.timeBreak && l.gap === 'none'))
  assert.ok(activityPortraits(m, thread.detail!.participants, d.userId).size > 0)
  // The local receipt moved: the in-memory inbox no longer counts these as unread.
  await new Promise((r) => setTimeout(r, 0))
  await inbox.load()
  assert.equal(inbox.rows.find((r) => r.id === row.id)!.unread, 0)
  assert.ok(d.api.log.some((e) => e.method === 'POST' && e.path.endsWith('/read')))
})

test('interactions change only the in-memory copy: send with a reply, retry by id, react, edit, delete; settled refuses', async () => {
  const d = deps()
  const inbox = new InboxModel(d)
  await inbox.load()
  const exam = inbox.rows.find((r) => r.title === 'Grade 9 mock exams')!
  const thread = new ThreadModel(d, exam.id, exam.lastReadSeq)
  await thread.load()
  const target = thread.messages.at(-1)!
  assert.equal(await thread.send({ body: 'Thanks Karim', mentions: [], replyToId: target.id }), 'sent')
  const sent = thread.messages.at(-1)!
  assert.equal(sent.replyTo?.id, target.id)
  assert.equal((await thread.react(target.id, '👍', true)).ok, true)
  assert.ok(thread.messages.find((x) => x.id === target.id)!.reactions.some((r) => r.emoji === '👍' && r.userIds.includes(d.userId)))
  assert.equal((await thread.edit(sent.id, 'Thanks Karim!', [])).ok, true)
  assert.equal(thread.messages.at(-1)!.editedAt !== null, true)
  assert.equal((await thread.remove(sent.id)).ok, true)
  assert.ok(thread.messages.at(-1)!.deletedAt)

  const settledApi = d.api
  await inbox.load(true)
  const settled = inbox.rows.find((r) => r.status === 'settled')!
  const closed = new ThreadModel(d, settled.id, settled.lastReadSeq)
  await closed.load()
  assert.equal(closed.settled, true)
  assert.equal(closed.writable, false)
  assert.equal(await closed.send({ body: 'Late note', mentions: [], replyToId: null }), 'ignored')
  assert.equal((await closed.react(closed.messages[0]!.id, '👍', true)).ok, false)
  assert.ok(settledApi.log.every((e) => !e.path.startsWith('http')))
})

test('a private chat names the other person and keeps its two participants', async () => {
  const d = deps()
  const inbox = new InboxModel(d)
  await inbox.load()
  const chat = inbox.rows.find((r) => r.direct && r.unread > 0)!
  assert.equal(rowName(chat, d.userId), 'Laila Fathy')
  const thread = new ThreadModel(d, chat.id, chat.lastReadSeq)
  await thread.load()
  assert.equal(thread.detail?.direct, true)
  assert.equal(thread.detail?.participants.length, 2)
  assert.equal(bubbleLayouts(thread.messages, d.userId, false).filter((l) => l.showName).length, 0)
})

/** Fixture media without a device: marks the reservation arrived, as the preview's copy step does. */
const media = (api: ReturnType<typeof fixtureBackend>, released: string[] = []): NonNullable<ConcernDeps['media']> => ({
  async upload(url, file) {
    const u = api.uploads.get(url.replace('fixture://upload/', ''))
    if (u) Object.assign(u, { arrived: true, durationSeconds: file.durationSeconds })
  },
  async download(_path, attachment) { return `file:///fixture/${attachment.id}` },
  discard() {},
  release(file) { released.push(file.uri) },
})
const file = (extra: Partial<LocalFile> = {}): LocalFile => ({ uri: 'file:///cache/plan.png', name: 'plan.png', mimeType: 'image/png', bytes: 2048, kind: 'file', durationSeconds: null, temporary: true, ...extra })

test('attachments upload, send with the message, release the device copy, and open by authorized download', async () => {
  const api = fixtureBackend({ latencyMs: 0 })
  const released: string[] = []
  const d = { ...deps(api), media: media(api, released) }
  const inbox = new InboxModel(d)
  await inbox.load()
  const exam = inbox.rows.find((r) => r.title === 'Grade 9 mock exams')!
  const thread = new ThreadModel(d, exam.id, exam.lastReadSeq)
  await thread.load()
  assert.equal(await thread.attach(file()), null)
  assert.equal(thread.pending[0]!.state, 'uploading')
  assert.equal(await thread.send({ body: 'Plan', mentions: [], replyToId: null }), 'ignored') // still uploading
  await new Promise((r) => setTimeout(r, 0))
  await new Promise((r) => setTimeout(r, 0))
  assert.equal(thread.pending[0]!.state, 'ready')
  assert.equal(await thread.send({ body: '', mentions: [], replyToId: null }), 'sent')
  const sent = thread.messages.at(-1)!
  assert.equal(sent.body, null)
  assert.equal(sent.attachments[0]!.name, 'plan.png')
  assert.deepEqual(released, ['file:///cache/plan.png'])
  assert.equal(thread.pending.length, 0)
  const opened = await thread.open(sent.attachments[0]!, new AbortController().signal)
  assert.deepEqual(opened, { uri: `file:///fixture/${sent.attachments[0]!.id}` })
})

test('attachment limits refuse before any request; discarding releases and deletes the reservation', async () => {
  const api = fixtureBackend({ latencyMs: 0 })
  const released: string[] = []
  const d = { ...deps(api), media: media(api, released) }
  const thread = new ThreadModel(d, (await (async () => { const i = new InboxModel(d); await i.load(); return i.rows[1]!.id })()))
  await thread.load()
  const before = api.log.length
  assert.equal(await thread.attach(file({ bytes: 26 * 1024 * 1024 })), 'Files can be up to 25 MB.')
  assert.equal(await thread.attach(file({ kind: 'voice', durationSeconds: 301 })), 'Voice notes can be up to 5 minutes.')
  assert.equal(api.log.length, before)
  assert.equal(released.length, 2)
  await thread.attach(file({ uri: 'file:///cache/b.png' }))
  const id = thread.pending[0]!.id
  thread.discardAttachment(id)
  await new Promise((r) => setTimeout(r, 0))
  assert.equal(thread.pending.length, 0)
  assert.ok(released.includes('file:///cache/b.png'))
  assert.ok(api.log.some((e) => e.method === 'DELETE' && e.path.endsWith(`/attachments/${id}`)))
})

test('a voice note uploads and is sent on its own with the reply', async () => {
  const api = fixtureBackend({ latencyMs: 0 })
  const d = { ...deps(api), media: media(api) }
  const inbox = new InboxModel(d)
  await inbox.load()
  const chat = inbox.rows.find((r) => r.direct && r.unread > 0)!
  const thread = new ThreadModel(d, chat.id, chat.lastReadSeq)
  await thread.load()
  const target = thread.messages.at(-1)!
  assert.equal(await thread.sendVoice(file({ uri: 'file:///cache/v.ogg', name: 'Voice note.ogg', mimeType: 'audio/ogg', kind: 'voice', durationSeconds: 6.4 }), target.id), 'sent')
  const sent = thread.messages.at(-1)!
  assert.equal(sent.attachments[0]!.kind, 'voice')
  assert.equal(sent.attachments[0]!.durationSeconds, 6.4)
  assert.equal(sent.replyTo?.id, target.id)
})

test('a private chat starts with a text message and continues the existing one with the same person', async () => {
  const api = fixtureBackend({ latencyMs: 0 })
  const d = deps(api)
  const direct = new DirectModel(d)
  const started = await direct.start({ userId: PEOPLE.laila.user_id, body: 'Quick question', mentions: [] })
  assert.equal(started?.academyId, FIXTURE_ACADEMY)
  const existing = api.concerns.find((c) => c.direct && c.participants.some((p) => p.user_id === PEOPLE.laila.user_id))!
  assert.equal(started?.concernId, existing.id)
  assert.equal(existing.messages.at(-1)!.body, 'Quick question')
  const fresh = await direct.start({ userId: PEOPLE.hany.user_id, body: 'Hello', mentions: [] })
  assert.ok(fresh && fresh.concernId !== existing.id)
  assert.equal(await direct.start({ userId: d.userId, body: 'Me', mentions: [] }), null)
  assert.equal(direct.error, 'Choose another staff member.')
})

const exam = async (d: ConcernDeps) => {
  const inbox = new InboxModel(d)
  await inbox.load()
  const row = inbox.rows.find((r) => r.title === 'Grade 9 mock exams')!
  const thread = new ThreadModel(d, row.id, row.lastReadSeq)
  await thread.load()
  return { inbox, row, thread }
}
const tick = () => new Promise((r) => setTimeout(r, 0))

test('FORBIDDEN evicts the thread, its inbox row and search hits; NOT_PERMITTED only refuses the command', async () => {
  const api = fixtureBackend({ latencyMs: 0 })
  let forbidden = 0
  const d = { ...deps(api), onForbidden: () => { forbidden++ } }
  const { inbox, row, thread } = await exam(d)
  const search = new SearchModel(d)
  await search.search('Room')
  assert.ok(search.hits.some((h) => h.concernId === row.id))
  // Someone else's message: a role refusal, nothing is dropped.
  const other = thread.messages.find((m) => m.authorId !== d.userId)!
  const refused = await thread.edit(other.id, 'x', [])
  assert.equal(refused.ok, false)
  assert.equal(forbidden, 0)
  assert.ok(thread.messages.length > 0)
  api.revoke(row.id)
  await thread.catchUp()
  assert.equal(forbidden, 1)
  assert.equal(thread.messages.length, 0)
  assert.equal(thread.detail, null)
  assert.equal(thread.state.kind, 'failed')
  assert.equal(inbox.rows.some((r) => r.id === row.id), false)
  assert.equal(search.hits.some((h) => h.concernId === row.id), false)
  assert.ok(inbox.rows.length > 0) // other conversations stay
})

test('a FORBIDDEN read receipt evicts too', async () => {
  const api = fixtureBackend({ latencyMs: 0 })
  const d = deps(api)
  const inbox = new InboxModel(d)
  await inbox.load()
  const row = inbox.rows.find((r) => r.title === 'Grade 9 mock exams')!
  api.failNext('POST', /\/read$/, new ApiError('forbidden', 'forbidden', Object.freeze({ status: 403, code: 'FORBIDDEN', message: 'x', requestId: null, retryAfter: null, details: null })))
  const thread = new ThreadModel(d, row.id, row.lastReadSeq)
  await thread.load()
  await tick()
  assert.equal(thread.state.kind, 'failed')
  assert.equal(thread.messages.length, 0)
  assert.equal(inbox.rows.some((r) => r.id === row.id), false)
})

test('every open is a fresh authorized download; closing, disposing or losing access deletes copies, and a late download is discarded', async () => {
  const api = fixtureBackend({ latencyMs: 0 })
  const downloads: string[] = []
  const discarded: string[] = []
  let gate: (() => void) | null = null
  let n = 0
  const d = {
    ...deps(api),
    media: {
      ...media(api),
      async download(_p: string, a: { id: string }) {
        const uri = `file:///open/${++n}-${a.id}`
        downloads.push(uri)
        if (n === 3) await new Promise<void>((r) => { gate = r })
        return uri
      },
      discard(uri: string) { discarded.push(uri) },
    },
  }
  const { row, thread } = await exam(d)
  const voice = thread.messages.flatMap((m) => m.attachments).find((a) => a.kind === 'voice')!
  const first = await thread.open(voice, new AbortController().signal)
  const second = await thread.open(voice, new AbortController().signal)
  assert.equal(downloads.length, 2)
  assert.notDeepEqual(first, second)
  thread.close((first as { uri: string }).uri)
  assert.deepEqual(discarded, [downloads[0]])
  const late = thread.open(voice, new AbortController().signal)
  await tick()
  api.revoke(row.id)
  await thread.catchUp() // access ends while the third download is in flight
  assert.ok(discarded.includes(downloads[1]!)) // the open copy went with the access
  gate!()
  assert.deepEqual(await late, { error: '' })
  assert.ok(discarded.includes(downloads[2]!)) // the late file is deleted, not kept
  assert.deepEqual(await thread.open(voice, new AbortController().signal), { error: '' })
  assert.equal(downloads.length, 3)
})

test('dispose aborts uploads, releases files and deletes unsent reservations (again after a late transfer)', async () => {
  const api = fixtureBackend({ latencyMs: 0 })
  const released: string[] = []
  let finish: (() => void) | null = null
  const base = media(api, released)
  const d = { ...deps(api), media: { ...base, upload: async (url: string, f: LocalFile, s: AbortSignal) => { await new Promise<void>((r) => { finish = r }); await base.upload(url, f, s) } } }
  const { thread } = await exam(d)
  await thread.attach(file())
  await tick()
  const id = thread.pending[0]!.id
  thread.dispose()
  assert.deepEqual(released, ['file:///cache/plan.png'])
  finish!()
  await tick(); await tick()
  const deletes = api.log.filter((e) => e.method === 'DELETE' && e.path.endsWith(`/attachments/${id}`))
  assert.equal(deletes.length, 2)
  assert.equal(api.log.some((e) => e.path.endsWith(`/attachments/${id}/completion`)), false)
})

test('a failed upload retries with the same attachment id; discard removes it', async () => {
  const api = fixtureBackend({ latencyMs: 0 })
  let fail = true
  const base = media(api)
  const d = { ...deps(api), media: { ...base, upload: async (url: string, f: LocalFile, s: AbortSignal) => { if (fail) { fail = false; throw new Error('offline') } await base.upload(url, f, s) } } }
  const { thread } = await exam(d)
  await thread.attach(file())
  await tick(); await tick()
  const p = thread.pending[0]!
  assert.equal(p.state, 'failed')
  thread.retryAttachment(p.id)
  await tick(); await tick(); await tick()
  assert.equal(thread.pending[0]!.state, 'ready')
  assert.equal(thread.pending[0]!.id, p.id)
  assert.equal(api.log.filter((e) => e.method === 'POST' && e.path.endsWith('/attachments')).length, 2)
})

test('attachments of an unconfirmed send are locked until it is confirmed or discarded; flags never stay set', async () => {
  const api = fixtureBackend({ latencyMs: 0 })
  const d = { ...deps(api), media: media(api) }
  const { thread } = await exam(d)
  await thread.attach(file())
  await tick(); await tick(); await tick()
  api.failNext('POST', /\/messages$/, new ApiError('network'))
  assert.equal(await thread.send({ body: 'plan', mentions: [], replyToId: null }), 'pending')
  const id = thread.pending[0]!.id
  assert.equal(thread.isLocked(id), true)
  thread.discardAttachment(id)
  assert.equal(thread.pending.length, 1)
  assert.equal(await thread.send(), 'sent')
  assert.equal(thread.pending.length, 0)
  assert.equal(thread.sending, false)
  // A reload while refreshing still clears the refresh flag.
  const refresh = thread.catchUp()
  const reload = thread.load()
  await Promise.all([refresh, reload])
  assert.equal(thread.refreshing, false)
  assert.equal(thread.busy, false)
})

test('a private chat keeps its ids for an uncertain retry, reports another academy, and refuses unreadable answers', async () => {
  const calls: Record<string, unknown>[] = []
  let answer: unknown = new ApiError('network')
  let n = 0
  const uuid = (k: number) => `00000000-0000-4000-8000-${String(k).padStart(12, '7')}`
  const api = fixtureBackend({ latencyMs: 0 })
  const d = { ...deps(api), newId: () => uuid(++n), api: { ...api, post: async (_p: string, body: Record<string, unknown>, _k: unknown, o?: { decode?: (v: unknown) => unknown }) => {
    calls.push(body)
    if (answer instanceof Error) throw answer
    return o?.decode ? o.decode(answer) : answer
  } } as never }
  const direct = new DirectModel(d)
  const input = { userId: PEOPLE.omar.user_id, body: 'Hi', mentions: [] }
  assert.equal(await direct.start(input), null)
  answer = { concern_id: 'not-a-uuid', academy_id: FIXTURE_ACADEMY }
  assert.equal(await direct.start(input), null) // unreadable: uncertain, ids kept
  const other = '11111111-1111-4111-8111-111111111111'
  answer = { concern_id: uuid(50), academy_id: other }
  assert.deepEqual(await direct.start(input), { concernId: uuid(50), academyId: other })
  assert.deepEqual(calls.map((c) => c.concern_id), [uuid(1), uuid(1), uuid(1)])
  assert.deepEqual(calls.map((c) => c.message_id), [uuid(2), uuid(2), uuid(2)])
})
