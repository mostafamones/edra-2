import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { AccountScope, type AcademyContext } from '../../core/ownership.ts'
import { ControlledFetch, ScriptedAuth, errorJSON, makeClient } from '../../core/testing.ts'
import type { AnnouncementDeps } from '../announcements/contract.ts'
import { AnnouncementEntryModel } from './announcementEntry.ts'

function makeEnv(fetch: ControlledFetch, options?: { academyId?: string; epoch?: number }) {
  const scope = new AccountScope()
  let current: AcademyContext = { academyId: options?.academyId ?? 'a1', epoch: options?.epoch ?? 1 }
  let unauthenticated = 0
  let forbidden = 0
  const client = makeClient(new ScriptedAuth(Array.from({ length: 20 }, () => 'tok')), fetch)
  const deps: AnnouncementDeps = {
    api: client,
    context: current,
    scope,
    isCurrent: (c) => c.academyId === current.academyId && c.epoch === current.epoch,
    onUnauthenticated: () => { unauthenticated += 1 },
    onForbidden: () => { forbidden += 1 },
    newId: () => 'req-1',
  }
  return {
    scope,
    deps,
    setCurrent(next: AcademyContext) { current = next },
    get unauthenticated() { return unauthenticated },
    get forbidden() { return forbidden },
  }
}

describe('AnnouncementEntryModel', () => {
  test('refresh loads unread count and publishing context', async () => {
    const fetch = new ControlledFetch()
    const env = makeEnv(fetch)
    const model = new AnnouncementEntryModel(env.deps)

    const p = model.refresh()
    await fetch.waitFor(2)
    assert.match(fetch.call(0).url, /api\/v1\/academies\/a1\/announcements\/unread$/)
    assert.match(fetch.call(1).url, /api\/v1\/academies\/a1\/announcements\/context$/)
    fetch.respond(0, 200, JSON.stringify({ unread: 4 }))
    fetch.respond(1, 200, JSON.stringify({ role: 'instructor', year_id: 'y1', manager: false, can_publish: true, scope: [] }))
    await p

    assert.equal(model.unread, 4)
    assert.equal(model.canPublish, true)
    assert.equal(model.manager, false)
    assert.equal(model.yearId, 'y1')
  })

  test('loadPrefill queries session_id or schedule_id+date+time and surfaces actionable failure', async () => {
    const fetch = new ControlledFetch()
    const env = makeEnv(fetch)
    const model = new AnnouncementEntryModel(env.deps)

    const p1 = model.loadPrefill({ sessionId: 's1' })
    await fetch.waitFor(1)
    assert.match(fetch.call(0).url, /api\/v1\/academies\/a1\/announcements\/prefill\?session_id=s1$/)
    fetch.respond(0, 200, JSON.stringify({
      target: { kind: 'session', id: 's1', label: 'Math 101' },
      records: [{ kind: 'session', id: 's1', label: 'Math 101' }],
    }))
    const res1 = await p1
    assert.equal(res1?.target.label, 'Math 101')
    assert.equal(res1?.records.length, 1)
    assert.equal(model.prefillLoading, false)
    assert.equal(model.prefillError, null)

    const p2 = model.loadPrefill({ scheduleId: 'sch1', date: '2026-12-18', time: '14:30' })
    await fetch.waitFor(2)
    assert.match(fetch.call(1).url, /api\/v1\/academies\/a1\/announcements\/prefill\?schedule_id=sch1&date=2026-12-18&time=14%3A30$/)
    fetch.respond(1, 404, errorJSON('RECORD_UNAVAILABLE'))
    const res2 = await p2
    assert.equal(res2, null)
    assert.equal(model.prefillLoading, false)
    assert.equal(model.prefillError, 'RECORD_UNAVAILABLE message')
    assert.equal(env.forbidden, 0)
  })

  test('stale academy context, closed model, or ended scope never commits state or callbacks', async () => {
    const fetch = new ControlledFetch()
    const env = makeEnv(fetch)
    const model = new AnnouncementEntryModel(env.deps)

    const p1 = model.refresh()
    await fetch.waitFor(2)
    env.setCurrent({ academyId: 'a2', epoch: 2 })
    fetch.respond(0, 200, JSON.stringify({ unread: 9 }))
    fetch.respond(1, 401, errorJSON('UNAUTHENTICATED'))
    await fetch.waitFor(3)
    fetch.respond(2, 401, errorJSON('UNAUTHENTICATED'))
    await p1
    assert.equal(model.unread, null)
    assert.equal(env.unauthenticated, 0)

    const env2 = makeEnv(new ControlledFetch())
    const fetch2 = new ControlledFetch()
    const envClosed = makeEnv(fetch2)
    const model2 = new AnnouncementEntryModel(envClosed.deps)
    const p2 = model2.refreshUnread()
    await fetch2.waitFor(1)
    model2.close()
    fetch2.respond(0, 200, JSON.stringify({ unread: 5 }))
    await p2
    assert.equal(model2.unread, null)

    const fetch3 = new ControlledFetch()
    const envScope = makeEnv(fetch3)
    const model3 = new AnnouncementEntryModel(envScope.deps)
    const p3 = model3.refreshContext()
    await fetch3.waitFor(1)
    envScope.scope.end()
    fetch3.respond(0, 200, JSON.stringify({ can_publish: true, manager: true, year_id: 'y1' }))
    await p3
    assert.equal(model3.canPublish, false)
    void env2
  })

  test('generation guard drops older refresh response after newer refresh', async () => {
    const fetch = new ControlledFetch()
    const env = makeEnv(fetch)
    const model = new AnnouncementEntryModel(env.deps)

    const first = model.refreshUnread()
    await fetch.waitFor(1)
    const second = model.refreshUnread()
    await fetch.waitFor(2)

    fetch.respond(1, 200, JSON.stringify({ unread: 2 }))
    await second
    assert.equal(model.unread, 2)

    fetch.respond(0, 200, JSON.stringify({ unread: 99 }))
    await first
    assert.equal(model.unread, 2)
  })

  test('401 signs out and actual 403 FORBIDDEN triggers academy revalidation, coded 403 does not', async () => {
    const fetch = new ControlledFetch()
    const env = makeEnv(fetch)
    const model = new AnnouncementEntryModel(env.deps)

    const p403Coded = model.loadPrefill({ sessionId: 's1' })
    await fetch.waitFor(1)
    fetch.respond(0, 403, errorJSON('NOT_PERMITTED'))
    assert.equal(await p403Coded, null)
    assert.equal(env.forbidden, 0)
    assert.equal(model.prefillError, 'NOT_PERMITTED message')

    const p403True = model.refreshUnread()
    await fetch.waitFor(2)
    fetch.respond(1, 403, errorJSON('FORBIDDEN'))
    await p403True
    assert.equal(env.forbidden, 1)

    const p401 = model.refreshContext()
    await fetch.waitFor(3)
    fetch.respond(2, 401, errorJSON('UNAUTHENTICATED'))
    await fetch.waitFor(4)
    fetch.respond(3, 401, errorJSON('UNAUTHENTICATED'))
    await p401
    assert.equal(env.unauthenticated, 1)
  })
})
