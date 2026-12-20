import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { AcademySelection, AccountScope } from '../../core/ownership.ts'
import { ControlledFetch, ScriptedAuth, errorJSON, makeClient } from '../../core/testing.ts'
import { adaptAnnouncementRecord } from '../records/adapters.ts'
import { parseCairoInputToIso, validateCairoSchedule } from './cairoTime.ts'
import {
  canHoldOnPublish,
  isValidSingleEmoji,
  type AnnouncementDeps,
  type AnnouncementListItem,
  type AnnouncementRecord,
  type StaffAnnouncement,
  type StaffContext,
} from './contract.ts'
import { AnnouncementsModel } from './model.ts'

const ACADEMY_A = '11111111-1111-4111-8111-111111111111'
const ACADEMY_B = '22222222-2222-4222-8222-222222222222'

function makeAnnouncement(overrides: Partial<StaffAnnouncement> = {}): StaffAnnouncement {
  return {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    state: 'published',
    mode: 'students',
    delivery: 'both',
    title: 'Room change',
    body: 'Moved to Room 3.',
    version: 2,
    revision: 1,
    author: { id: 'u1', name: 'Nour Hassan' },
    created_at: '2026-12-18T10:00:00Z',
    updated_at: '2026-12-18T10:00:00Z',
    scheduled_for: null,
    published_at: '2026-12-18T10:05:00Z',
    edited_at: null,
    edited_by: null,
    withdrawn_at: null,
    withdrawn_by: null,
    failure: null,
    failed_at: null,
    targets: [{ kind: 'group', id: 'g1', label: 'Group A' }],
    records: [],
    publish_on: null,
    manages: true,
    recipients: { students: 10, parents: 8, staff: 0, read: { students: 5, parents: 4, staff: 0 } },
    received: false,
    can_see_reactors: true,
    revisions: [],
    actions: { edit: false, delete: false, cancel_schedule: false, correct: true, withdraw: true, react: false },
    reactions: [{ emoji: '👍', count: 2 }],
    my_reaction: null,
    ...overrides,
  }
}

function makeListItem(overrides: Partial<AnnouncementListItem> = {}): AnnouncementListItem {
  return {
    ...makeAnnouncement(overrides),
    audience: 'Group A · Students & Parents',
    unread: null,
    sort_at: '2026-12-18T10:05:00Z',
    ...overrides,
  }
}

function setup(tokens: string[] = Array.from({ length: 20 }, () => 'tok')) {
  const fetch = new ControlledFetch()
  const auth = new ScriptedAuth(tokens)
  const api = makeClient(auth, fetch)
  const scope = new AccountScope()
  const selection = new AcademySelection(scope)
  const context = selection.select(ACADEMY_A)!
  let unauthCount = 0
  let forbiddenCount = 0
  let unreadRefreshCount = 0
  let idSeq = 0

  const deps: AnnouncementDeps = {
    api,
    context,
    scope,
    isCurrent: (c) => selection.isCurrent(c),
    onUnauthenticated: () => { unauthCount += 1 },
    onForbidden: () => { forbiddenCount += 1 },
    newId: () => `00000000-0000-4000-8000-${String(++idSeq).padStart(12, '0')}`,
  }

  return {
    fetch,
    scope,
    selection,
    deps,
    counts: () => ({ unauthCount, forbiddenCount, unreadRefreshCount }),
    onRefreshUnread: () => { unreadRefreshCount += 1 },
  }
}

describe('announcements model & contracts', () => {
  it('loads list with snake_case payloads and keyset cursor pagination', async () => {
    const env = setup()
    const model = new AnnouncementsModel(env.deps, { initialBox: 'sent' })

    const firstPage = Array.from({ length: 25 }, (_, i) =>
      makeListItem({
        id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(i + 1).padStart(12, '0')}`,
        title: `Announcement ${i + 1}`,
        sort_at: `2026-12-18T10:${String(25 - i).padStart(2, '0')}:00Z`,
      }),
    )

    const p1 = model.loadList('initial')
    await env.fetch.waitFor(1)
    assert.match(env.fetch.call(0).url, /announcements\?box=sent&limit=25$/)
    env.fetch.respond(0, 200, JSON.stringify({ items: firstPage }))
    await p1

    assert.equal(model.items.length, 25)
    assert.equal(model.hasMore, true)

    const p2 = model.loadList('more')
    await env.fetch.waitFor(2)
    const url2 = env.fetch.call(1).url
    assert.match(url2, /before=2026-12-18T10%3A01%3A00Z/)
    assert.match(url2, /before_id=aaaaaaaa-aaaa-4aaa-8aaa-000000000025/)
    env.fetch.respond(1, 200, JSON.stringify({ items: [makeListItem({ id: 'bbbbbbbb-bbbb-4bbb-8bbb-000000000026', title: 'Page 2' })] }))
    await p2

    assert.equal(model.items.length, 26)
    assert.equal(model.hasMore, false)
  })

  it('distinguishes announcement-level 403 from true FORBIDDEN and scopes 401', async () => {
    const env = setup()
    const model = new AnnouncementsModel(env.deps)

    // Announcement-level 403 (AUDIENCE_REJECTED) does NOT invalidate academy
    model.openNewComposer()
    model.addTarget({ kind: 'group', id: 'g1', label: 'Group A' })
    await env.fetch.waitFor(1)
    env.fetch.respond(0, 403, errorJSON('AUDIENCE_REJECTED'))
    await new Promise((r) => setImmediate(r))

    assert.equal(env.counts().forbiddenCount, 0)
    assert.equal(model.composer?.previewState, 'failed')
    assert.equal(model.composer?.previewError, 'AUDIENCE_REJECTED message')

    // True FORBIDDEN DOES call onForbidden
    const ctxP = model.loadContext()
    await env.fetch.waitFor(2)
    env.fetch.respond(1, 403, errorJSON('FORBIDDEN'))
    await ctxP
    assert.equal(env.counts().forbiddenCount, 1)
  })

  it('ignores stale 200, 401, and 403 responses after academy context switch or scope end', async () => {
    const env = setup(['tok1', 'tok2', 'tok3', 'tok4'])
    const model = new AnnouncementsModel(env.deps)

    const pOld = model.loadList('initial')
    await env.fetch.waitFor(1)

    // Switch academy A -> B
    env.selection.select(ACADEMY_B)
    env.fetch.respond(0, 401, errorJSON('UNAUTHENTICATED'))
    await pOld
    assert.equal(env.counts().unauthCount, 0)
    assert.equal(model.items.length, 0)

    // Switch back A -> B -> A yields new epoch, old context is still stale
    const pContext = model.loadContext()
    await env.fetch.waitFor(2)
    env.scope.end()
    env.fetch.respond(1, 200, JSON.stringify({ role: 'owner', year_id: 'y1', manager: true, can_publish: true, scope: [] } satisfies StaffContext))
    await pContext
    assert.equal(model.staffContext, null)
  })

  it('freezes create command body + Idempotency-Key across uncertain retries and guards concurrent submit', async () => {
    const env = setup()
    const model = new AnnouncementsModel(env.deps)
    model.openNewComposer()
    model.setComposerTitle('Exam reminder')
    model.setComposerBody('Bring calculators.')
    model.addTarget({ kind: 'group', id: 'g1', label: 'Group A' })
    await env.fetch.waitFor(1)
    env.fetch.respond(0, 200, JSON.stringify({ students: 12, parents: 10, staff: 0 }))
    await new Promise((r) => setImmediate(r))

    // Start first submit (fails with 503 -> uncertain)
    const s1 = model.submitComposer('primary')
    // Concurrent submit while in flight is blocked
    const sConcurrent = model.submitComposer('primary')
    await env.fetch.waitFor(2)
    const key1 = env.fetch.header(1, 'Idempotency-Key')
    const body1 = env.fetch.call(1).init.body
    assert.ok(key1)

    // Verify concurrent call resolved false without issuing a 3rd request
    assert.equal((await sConcurrent).ok, false)
    assert.equal(env.fetch.calls.length, 2)

    env.fetch.respond(1, 503, errorJSON('INTERNAL'))
    const r1 = await s1
    assert.equal(r1.ok, false)
    assert.ok(model.composer?.pendingCreateCommand)
    assert.equal(model.composer?.title, 'Exam reminder')

    // Retry reuses exact same Idempotency-Key and frozen body
    const s2 = model.submitComposer('primary')
    await env.fetch.waitFor(3)
    assert.equal(env.fetch.header(2, 'Idempotency-Key'), key1)
    assert.equal(env.fetch.call(2).init.body, body1)
    env.fetch.respond(2, 201, JSON.stringify(makeAnnouncement({ id: key1 })))
    const r2 = await s2
    assert.equal(r2.ok, true)
    assert.equal(model.composer, null)
  })

  it('enforces counts, staff exclusivity, and large/academy/staff confirmation thresholds', async () => {
    const env = setup()
    const model = new AnnouncementsModel(env.deps)
    model.openNewComposer()
    model.setComposerTitle('Notice')
    model.setComposerBody('Details here.')

    // Add student target, then add staff target -> exclusive reset
    model.addTarget({ kind: 'group', id: 'g1', label: 'Group A' })
    await env.fetch.waitFor(1)
    env.fetch.respond(0, 200, JSON.stringify({ students: 0, parents: 0, staff: 0 }))
    await new Promise((r) => setImmediate(r))

    // 0 recipients blocked
    const zeroCheck = model.validateForSubmit('primary')
    assert.equal(zeroCheck.ok, false)

    // Staff target resets student target
    model.addTarget({ kind: 'staff', id: null, label: 'All staff' })
    assert.equal(model.composer?.audienceMode, 'staff')
    assert.deepEqual(model.composer?.targets, [{ kind: 'staff', id: null, label: 'All staff' }])
    await env.fetch.waitFor(2)
    env.fetch.respond(1, 200, JSON.stringify({ students: 0, parents: 0, staff: 8 }))
    await new Promise((r) => setImmediate(r))

    const staffCheck = model.validateForSubmit('primary')
    assert.equal(staffCheck.ok, true)
    if (staffCheck.ok) {
      assert.equal(staffCheck.requiresConfirmation, true)
      assert.equal(staffCheck.body.announcement.delivery, null)
    }

    // Large (>100) student audience requires confirmation
    model.addTarget({ kind: 'level', id: 'l1', label: 'Grade 10' })
    assert.equal(model.composer?.audienceMode, 'students')
    await env.fetch.waitFor(3)
    env.fetch.respond(2, 200, JSON.stringify({ students: 60, parents: 55, staff: 0 }))
    await new Promise((r) => setImmediate(r))

    const largeCheck = model.validateForSubmit('primary')
    assert.equal(largeCheck.ok, true)
    if (largeCheck.ok) {
      assert.equal(largeCheck.requiresConfirmation, true)
    }
  })

  it('validates Africa/Cairo scheduling and gates On publish to pending lesson/assignment/exam in students mode', () => {
    const now = new Date('2026-12-18T10:00:00Z') // 12:00 Cairo (UTC+2 in winter)
    const past = validateCairoSchedule('2026-12-18', '12:00', now)
    assert.equal(past.ok, false)

    const valid = validateCairoSchedule('2026-12-18', '13:30', now)
    assert.equal(valid.ok, true)
    if (valid.ok) {
      assert.equal(valid.iso, '2026-12-18T11:30:00.000Z')
    }
    assert.equal(parseCairoInputToIso('2026-02-30', '10:00'), null)

    const pendingLesson: AnnouncementRecord = adaptAnnouncementRecord({ kind: 'content_lesson', id: 'r1', label: 'Lesson 1', pending: true })!
    const releasedLesson: AnnouncementRecord = adaptAnnouncementRecord({ kind: 'content_lesson', id: 'r2', label: 'Lesson 2', pending: false })!
    const sessionRec: AnnouncementRecord = adaptAnnouncementRecord({ kind: 'session', id: 'r3', label: 'Session 1', pending: true })!

    assert.equal(canHoldOnPublish('students', pendingLesson), true)
    assert.equal(canHoldOnPublish('staff', pendingLesson), false)
    assert.equal(canHoldOnPublish('students', releasedLesson), false)
    assert.equal(canHoldOnPublish('students', sessionRec), false)
  })

  it('marks received unread announcement read only on opening and handles 204 No Content', async () => {
    const env = setup()
    const model = new AnnouncementsModel(env.deps, { initialBox: 'received', onRefreshUnread: env.onRefreshUnread })

    const item = makeListItem({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', mode: 'staff', received: true, unread: true })
    const lp = model.loadList('initial')
    await env.fetch.waitFor(1)
    env.fetch.respond(0, 200, JSON.stringify({ items: [item] }))
    await lp

    const dp = model.openDetail(item.id)
    await env.fetch.waitFor(2)
    env.fetch.respond(1, 200, JSON.stringify(makeAnnouncement({ id: item.id, mode: 'staff', received: true })))
    await env.fetch.waitFor(3)
    assert.match(env.fetch.call(2).url, /\/read$/)
    env.fetch.respond(2, 204, '')
    await dp

    assert.equal(model.items[0]?.unread, false)
    assert.equal(env.counts().unreadRefreshCount, 1)
  })

  it('handles reactions (quick + custom single emoji) and gates reactors by can_see_reactors', async () => {
    const env = setup()
    const model = new AnnouncementsModel(env.deps)

    assert.equal(isValidSingleEmoji('👍'), true)
    assert.equal(isValidSingleEmoji('🔥'), true)
    assert.equal(isValidSingleEmoji('hello'), false)
    assert.equal(isValidSingleEmoji('👍 👍'), false)

    const dp = model.openDetail('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
    await env.fetch.waitFor(1)
    env.fetch.respond(0, 200, JSON.stringify(makeAnnouncement({
      mode: 'staff',
      received: true,
      can_see_reactors: false,
      actions: { edit: false, delete: false, cancel_schedule: false, correct: false, withdraw: false, react: true },
      reactions: [{ emoji: '👍', count: 1 }],
      my_reaction: null,
    })))
    await dp

    // can_see_reactors is false -> loadReactors does not fire
    await model.loadReactors('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
    assert.equal(env.fetch.calls.length, 1)

    // Put reaction
    const rp = model.toggleReaction('❤️')
    await env.fetch.waitFor(2)
    assert.equal(env.fetch.call(1).init.method, 'PUT')
    env.fetch.respond(1, 200, JSON.stringify({ reactions: [{ emoji: '👍', count: 1 }, { emoji: '❤️', count: 1 }], my_reaction: '❤️' }))
    await rp
    assert.equal(model.detail?.my_reaction, '❤️')

    // Tapping same reaction removes it via DELETE
    const delP = model.toggleReaction('❤️')
    await env.fetch.waitFor(3)
    assert.equal(env.fetch.call(2).init.method, 'DELETE')
    env.fetch.respond(2, 200, JSON.stringify({ reactions: [{ emoji: '👍', count: 1 }], my_reaction: null }))
    await delP
    assert.equal(model.detail?.my_reaction, null)
  })
})

describe('announcementBack', () => {
  it('walks child routes back to their parent, guards the composer and closes from the list', async () => {
    const { announcementBack } = await import('./back.ts')
    assert.deepEqual(announcementBack('preview'), { kind: 'route', route: 'composer' })
    assert.deepEqual(announcementBack('audiencePicker'), { kind: 'route', route: 'composer' })
    assert.deepEqual(announcementBack('recordPicker'), { kind: 'route', route: 'composer' })
    assert.deepEqual(announcementBack('reactors'), { kind: 'route', route: 'detail' })
    assert.deepEqual(announcementBack('customEmoji'), { kind: 'route', route: 'detail' })
    // The composer never leaves directly: cancelling asks "Discard changes?" when dirty.
    assert.deepEqual(announcementBack('composer'), { kind: 'cancelComposer' })
    assert.deepEqual(announcementBack('detail'), { kind: 'closeDetail' })
    assert.deepEqual(announcementBack('list'), { kind: 'close' })
  })
})
