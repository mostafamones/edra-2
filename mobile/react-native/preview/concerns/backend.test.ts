// Run: node --test preview/concerns/backend.test.ts
// The real Concerns models over the in-memory fixture backend: populated inbox, a group thread, a private chat,
// replies, reactions, mentions, voice and file attachments, and interactions, with no network path.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AccountScope } from '../../src/core/ownership.ts'
import { InboxModel, ThreadModel, type ConcernDeps } from '../../src/features/concerns/models.ts'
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
  assert.equal(await thread.send({ body: 'Thanks Karim', mentions: [], replyToId: target.id }), true)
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
  assert.equal(await closed.send({ body: 'Late note', mentions: [], replyToId: null }), false)
  assert.equal(closed.sendError?.uncertain, false)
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
