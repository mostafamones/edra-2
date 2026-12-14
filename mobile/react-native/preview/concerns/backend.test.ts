// Run: node --test preview/concerns/backend.test.ts
// The real Concerns models over the in-memory fixture backend: populated inbox, a group thread, a private chat,
// replies, reactions, mentions, voice and file attachments, and interactions, with no network path.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AccountScope } from '../../src/core/ownership.ts'
import { DirectModel, InboxModel, ThreadModel, type ConcernDeps, type LocalFile } from '../../src/features/concerns/models.ts'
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
