import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import type { AcademyContext, RequestPort, Result } from '../sessions/port.ts'
import type { AssessmentHistoryPage, LearningPage, ParentReport, ReportAttendanceRow, StudentRecord } from './contract.ts'
import { StudentIntentPredictor, StudentIntentPrefetch } from './intentPrefetch.ts'
import { StudentProfileModel } from './models.ts'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => { resolve = r })
  return { promise, resolve }
}

const flush = () => new Promise<void>((r) => setTimeout(r, 0))
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

const owner = { onUnauthenticated() {}, onForbidden() {} }
const ctxA: AcademyContext = { academyId: 'acad-a', epoch: 1 }
const ctxB: AcademyContext = { academyId: 'acad-b', epoch: 1 }
const ctxAEpoch2: AcademyContext = { academyId: 'acad-a', epoch: 2 }

const learningPayload: LearningPage = {
  offset: 0,
  lessons: [
    {
      id: 'l1',
      title: 'Lesson 1',
      access: { status: 'active', expires_at: null, grant_id: 'g1' },
      progress: { completed: 1, total: 2 },
    },
  ],
  total: 1,
  started: 1,
  completed: 0,
}

const assessmentsPayload: AssessmentHistoryPage = {
  offset: 0,
  items: [
    {
      kind: 'exam',
      id: 'ex1',
      title: 'Midterm',
      status: 'open',
      published: true,
      publication_state: 'published',
      score: 18,
      max_score: 20,
      version: 1,
      scoring_revision: 1,
      announced_at: '2026-01-10T10:00:00Z',
    } as unknown as AssessmentHistoryPage['items'][number],
  ],
  needs_action: [],
  counts: { mark: 0, announce: 0, announced: 1 },
  total: 1,
}

const attendanceRow = (id: string, startedAt: string): ReportAttendanceRow => ({
  session_id: id,
  title: `Session ${id}`,
  started_at: startedAt,
  status: 'present',
  mandatory: true,
  recovered: false,
})

function makeApi(handlers: (path: string) => Promise<Result<unknown>>) {
  const calls: string[] = []
  const api: RequestPort = {
    get: async <T>(path: string) => {
      calls.push(path)
      return (await handlers(path)) as Result<T>
    },
    post: async () => ({ ok: false, error: { kind: 'server', message: 'unexpected post' } }),
    patch: async () => ({ ok: false, error: { kind: 'server', message: 'unexpected patch' } }),
  }
  return { api, calls }
}

describe('StudentIntentPredictor', () => {
  it('returns nothing on cold start, learns recent patterns, and decays stale observations', () => {
    let time = 1_000
    const predictor = new StudentIntentPredictor({
      now: () => time,
      maxEvents: 4,
      windowMs: 60_000,
      halfLifeMs: 20_000,
      minScore: 0.75,
      maxPredictions: 2,
    })

    assert.deepEqual(predictor.predict('profile'), [])

    predictor.observe('profile', 'learning')
    assert.deepEqual(predictor.predict('profile'), ['learning'])

    // Stronger recent preference for assessments overtakes earlier learning visits.
    time += 5_000
    predictor.observe('profile', 'assessments')
    predictor.observe('profile', 'assessments')
    assert.deepEqual(predictor.predict('profile'), ['assessments', 'learning'])

    // Bounded window keeps at most maxEvents observations.
    predictor.observe('profile', 'attendance')
    predictor.observe('profile', 'attendance')
    assert.equal(predictor.size, 4)

    // Respects eligibility (e.g. online-only student cannot open attendance).
    assert.deepEqual(
      predictor.predict('profile', { eligible: new Set(['learning', 'assessments']) }),
      ['assessments'],
    )

    // Observations expire past windowMs.
    time += 61_000
    assert.equal(predictor.size, 0)
    assert.deepEqual(predictor.predict('profile'), [])
  })

  it('keeps no student identifiers and wipes learned state on clear()', () => {
    const predictor = new StudentIntentPredictor()
    predictor.observe('profile', 'learning')
    predictor.observe('learning', 'assessments')
    assert.equal(predictor.size, 2)
    predictor.clear()
    assert.equal(predictor.size, 0)
    assert.deepEqual(predictor.predict('profile'), [])
  })
})

describe('StudentIntentPrefetch', () => {
  it('defers background work to avoid blocking visible content and cancels before firing when dismissed', async () => {
    const { api, calls } = makeApi(async () => ({ ok: true, value: learningPayload }))
    const prefetch = new StudentIntentPrefetch({
      context: ctxA,
      userId: 'staff-1',
      deps: { api, isCurrent: () => true, owner },
      deferMs: 30,
      ttlMs: 2_000,
    })

    prefetch.recordNavigation('profile', 'learning')
    prefetch.schedule({ recordId: 'r1', eligible: new Set(['learning']) })

    // Nothing sent immediately while visible content is rendering.
    assert.equal(calls.length, 0)

    // Leaving the profile before deferMs elapses cancels the scheduled prefetch completely.
    prefetch.cancelPending('r1')
    await wait(50)
    assert.equal(calls.length, 0)
    prefetch.dispose()
  })

  it('prefetches likely learning, assessments, and attendance destinations with bounded concurrency and single handover', async () => {
    let time = 10_000
    let inFlight = 0
    let maxInFlight = 0
    const gates: Record<string, ReturnType<typeof deferred<Result<unknown>>>> = {}

    const { api, calls } = makeApi(async (path) => {
      inFlight++
      maxInFlight = Math.max(maxInFlight, inFlight)
      const gate = deferred<Result<unknown>>()
      gates[path] = gate
      try {
        return await gate.promise
      } finally {
        inFlight--
      }
    })

    const prefetch = new StudentIntentPrefetch({
      context: ctxA,
      userId: 'staff-1',
      deps: { api, isCurrent: () => true, owner },
      now: () => time,
      deferMs: 0,
      ttlMs: 30_000,
      freshMs: 10_000,
      maxConcurrent: 1,
      maxPredictions: 3,
    })

    prefetch.recordNavigation('profile', 'learning')
    prefetch.recordNavigation('profile', 'assessments')
    prefetch.recordNavigation('profile', 'attendance')

    const cursor = { before: '2026-01-01T10:00:00Z', beforeId: 's20' }
    prefetch.schedule({
      recordId: 'r1',
      eligible: new Set(['learning', 'assessments', 'attendance']),
      attendanceCursor: cursor,
    })

    // Only one request runs at a time (bounded concurrency = 1).
    assert.equal(calls.length, 1)
    assert.equal(maxInFlight, 1)

    const p1 = calls[0]!
    gates[p1]!.resolve({ ok: true, value: p1.includes('/learning') ? learningPayload : p1.includes('/assessments') ? assessmentsPayload : { items: [attendanceRow('s21', '2025-12-20T10:00:00Z')] } })
    await flush()
    assert.equal(calls.length, 2)
    assert.equal(maxInFlight, 1)

    const p2 = calls[1]!
    gates[p2]!.resolve({ ok: true, value: p2.includes('/learning') ? learningPayload : p2.includes('/assessments') ? assessmentsPayload : { items: [attendanceRow('s21', '2025-12-20T10:00:00Z')] } })
    await flush()
    assert.equal(calls.length, 3)
    assert.equal(maxInFlight, 1)

    const p3 = calls[2]!
    gates[p3]!.resolve({ ok: true, value: p3.includes('/learning') ? learningPayload : p3.includes('/assessments') ? assessmentsPayload : { items: [attendanceRow('s21', '2025-12-20T10:00:00Z')] } })
    await flush()

    // Learning handover works once and is fresh.
    const learning = prefetch.takeLearning('r1', ctxA, 'staff-1')
    assert.ok(learning)
    assert.equal(learning.fresh, true)
    assert.equal(learning.model.lessons.length, 1)
    assert.equal(prefetch.takeLearning('r1', ctxA, 'staff-1'), null)

    // Assessments handover after freshMs refreshes in background while handing over existing data.
    time += 12_000
    const assessments = prefetch.takeAssessments('r1', ctxA, 'staff-1')
    assert.ok(assessments)
    assert.equal(assessments.fresh, false)
    assert.equal(assessments.model.items.length, 1)
    assert.equal(calls.length, 4)
    gates[calls[3]!]!.resolve({ ok: true, value: assessmentsPayload })
    await flush()

    // Attendance handover checks cursor and applies cleanly to StudentProfileModel.
    assert.equal(prefetch.takeAttendance('r1', ctxA, { before: 'wrong', beforeId: 'wrong' }, 'staff-1'), null)

    // Re-schedule attendance to test valid cursor handover and StudentProfileModel integration.
    prefetch.schedule({
      recordId: 'r2',
      eligible: new Set(['attendance']),
      attendanceCursor: cursor,
    })
    assert.equal(calls.length, 5)
    gates[calls[4]!]!.resolve({ ok: true, value: { items: [attendanceRow('s21', '2025-12-20T10:00:00Z')] } })
    await flush()

    const rows = prefetch.takeAttendance('r2', ctxA, cursor, 'staff-1')
    assert.ok(rows)
    assert.equal(rows.length, 1)

    const profile = new StudentProfileModel(ctxA, 'r2', { api, isCurrent: () => true, owner })
    profile.report = {
      value: {
        student: { participation: 'in_person' },
        attendance: { present: 20, late: 0, absent: 0, excused: 0, history: [attendanceRow('s20', '2026-01-01T10:00:00Z')] },
      } as unknown as ParentReport,
      state: { kind: 'loaded' },
    }
    profile.record = { value: { id: 'r2' } as StudentRecord, state: { kind: 'loaded' } }
    assert.equal(profile.applyPrefetchedAttendance(rows), true)
    assert.equal(profile.olderAttendance.length, 1)
    assert.equal(profile.attendanceDone, true)

    prefetch.dispose()
  })

  it('enforces account/academy scope isolation, quick expiry, bounded cache, and stale work cancellation', async () => {
    let time = 1_000
    let current = true
    const pending: ReturnType<typeof deferred<Result<unknown>>>[] = []
    const { api, calls } = makeApi(async () => {
      const gate = deferred<Result<unknown>>()
      pending.push(gate)
      return gate.promise
    })

    const prefetch = new StudentIntentPrefetch({
      context: ctxA,
      userId: 'staff-1',
      deps: { api, isCurrent: () => current, owner },
      now: () => time,
      deferMs: 0,
      ttlMs: 40,
      maxEntries: 2,
      maxConcurrent: 1,
    })

    prefetch.recordNavigation('profile', 'learning')
    prefetch.schedule({ recordId: 'r1', eligible: new Set(['learning']) })
    assert.equal(calls.length, 1)

    // Switching to another student cancels the in-flight stale prefetch for r1.
    prefetch.schedule({ recordId: 'r2', eligible: new Set(['learning']) })
    pending[0]!.resolve({ ok: true, value: learningPayload })
    await flush()
    assert.equal(prefetch.takeLearning('r1', ctxA, 'staff-1'), null)

    // Finish r2 load.
    assert.equal(calls.length, 2)
    pending[1]!.resolve({ ok: true, value: learningPayload })
    await flush()

    // Scope isolation: wrong academy, wrong epoch, or wrong account cannot take the entry.
    assert.equal(prefetch.takeLearning('r2', ctxB, 'staff-1'), null)
    assert.equal(prefetch.takeLearning('r2', ctxAEpoch2, 'staff-1'), null)
    assert.equal(prefetch.takeLearning('r2', ctxA, 'staff-2'), null)

    // Bounded cache evicts oldest entries when maxEntries is exceeded.
    prefetch.schedule({ recordId: 'r3', eligible: new Set(['learning']) })
    pending[2]!.resolve({ ok: true, value: learningPayload })
    await flush()
    prefetch.schedule({ recordId: 'r4', eligible: new Set(['learning']) })
    pending[3]!.resolve({ ok: true, value: learningPayload })
    await flush()
    assert.equal(prefetch.cachedCount, 2)
    assert.equal(prefetch.takeLearning('r2', ctxA, 'staff-1'), null)

    // Quick expiry drops stale entries automatically.
    time += 50
    await wait(60)
    assert.equal(prefetch.cachedCount, 0)
    assert.equal(prefetch.takeLearning('r3', ctxA, 'staff-1'), null)
    assert.equal(prefetch.takeLearning('r4', ctxA, 'staff-1'), null)

    // Invalidation clears cache while retaining session navigation patterns.
    prefetch.schedule({ recordId: 'r5', eligible: new Set(['learning']) })
    pending[4]!.resolve({ ok: true, value: learningPayload })
    await flush()
    assert.equal(prefetch.cachedCount, 1)
    prefetch.invalidateCache()
    assert.equal(prefetch.cachedCount, 0)
    assert.deepEqual(prefetch.predictor.predict('profile'), ['learning'])

    // Losing active scope blocks scheduling and handover; dispose wipes everything.
    current = false
    prefetch.schedule({ recordId: 'r6', eligible: new Set(['learning']) })
    assert.equal(calls.length, 5)
    prefetch.dispose()
    assert.equal(prefetch.predictor.size, 0)
  })
})

describe('shared FilterChip adoption under search', () => {
  const files = [
    'LearningAccess.tsx',
    '../coupons/ui.tsx',
    '../records/RecordPicker.tsx',
    '../announcements/AnnouncementsScreen.tsx',
    '../concerns/ConcernsScreen.tsx',
    '../learning/LearningScreen.tsx',
    '../learning/LessonPages.tsx',
    '../teaching/GroupsView.tsx',
    '../assignments/AssessmentsList.tsx',
    '../assignments/AssignmentsScreen.tsx',
    '../assignments/WorkspaceScreen.tsx',
  ]

  for (const rel of files) {
    it(`${rel} uses shared FilterChip from platform/chrome/Controls`, () => {
      const source = readFileSync(new URL(rel, import.meta.url), 'utf8')
      assert.match(source, /import\s*\{[^}]*\bFilterChip\b[^}]*\}\s*from\s*['"]\.\.\/\.\.\/platform\/chrome\/Controls['"]/)
      assert.match(source, /<FilterChip\b/)
    })
  }

  it('replaces single-dimension PillMenu/MenuPill filter rows in LessonPages, GroupsView, and AssignmentsScreen', () => {
    const lessonPages = readFileSync(new URL('../learning/LessonPages.tsx', import.meta.url), 'utf8')
    const groupsView = readFileSync(new URL('../teaching/GroupsView.tsx', import.meta.url), 'utf8')
    const assignmentsScreen = readFileSync(new URL('../assignments/AssignmentsScreen.tsx', import.meta.url), 'utf8')
    assert.doesNotMatch(lessonPages, /<platform\.PillMenu\b/)
    assert.doesNotMatch(groupsView, /<platform\.PillMenu\b/)
    assert.doesNotMatch(assignmentsScreen, /<MenuPill\b/)
  })

  it('preserves non-filter controls such as SegmentedControl and Sort MenuPill', () => {
    const announcements = readFileSync(new URL('../announcements/AnnouncementsScreen.tsx', import.meta.url), 'utf8')
    const workspace = readFileSync(new URL('../assignments/WorkspaceScreen.tsx', import.meta.url), 'utf8')
    assert.match(announcements, /<SegmentedControl\b/)
    assert.doesNotMatch(announcements, /<platform\.PillMenu\b/)
    assert.match(workspace, /<MenuPill\b[^>]*label="Sort"/s)
  })
})
