import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { AcademySelection, AccountScope } from '../../core/ownership.ts'
import { ControlledFetch, ScriptedAuth, makeClient } from '../../core/testing.ts'
import { formatRecordMeta, recordAccessibilityLabel, recordStripSubtitle } from './present.ts'
import {
  adaptAnnouncementRecord,
  adaptConcernLinkRecord,
  adaptConcernRecord,
} from './adapters.ts'
import { toRecordRef } from './contract.ts'
import { mergeLinkedAndSearchRecords, RecordSearchController } from './search.ts'
import {
  CONCERN_PICKER_KINDS,
  createAnnouncementRecordSource,
  createCombinedConcernRecordSource,
  createConcernRecordSource,
  mergeConcernCandidates,
  type RecordSourceDeps,
} from './sources.ts'

function makeDeps() {
  const mock = new ControlledFetch()
  const auth = new ScriptedAuth(Array.from({ length: 20 }, () => 'tok'))
  const api = makeClient(auth, mock)
  const scope = new AccountScope()
  const selection = new AcademySelection(scope)
  const context = selection.select('a1')!
  let unauthCount = 0
  let forbiddenCount = 0

  const deps: RecordSourceDeps = {
    api,
    context,
    scope,
    isCurrent: (c) => selection.isCurrent(c),
    onUnauthenticated: () => {
      unauthCount += 1
    },
    onForbidden: () => {
      forbiddenCount += 1
    },
  }

  return {
    mock,
    scope,
    deps,
    switchAcademy: () => {
      selection.select('a2')
    },
    counts: () => ({ unauthCount, forbiddenCount }),
  }
}

describe('records adapters & contracts', () => {
  it('normalizes announcement artwork_color and concern artworkColor, and redacts null-label records', () => {
    const ann = adaptAnnouncementRecord({
      kind: 'content_lesson',
      id: 'l1',
      label: 'Light through a prism',
      info: 'Physics',
      level: 'Second Secondary',
      at: '2026-12-18T14:00:00Z',
      destination: 'l1',
      artwork: 'physics/prism',
      artwork_color: '#113366',
      pending: true,
    })
    assert.deepEqual(ann, {
      kind: 'content_lesson',
      id: 'l1',
      label: 'Light through a prism',
      info: 'Physics',
      level: 'Second Secondary',
      at: '2026-12-18T14:00:00Z',
      destination: 'l1',
      artwork: 'physics/prism',
      artworkColor: '#113366',
      pending: true,
      assessment: null,
      student: null,
    })

    // Outbound ref only keeps kind + id
    assert.deepEqual(toRecordRef(ann!), { kind: 'content_lesson', id: 'l1' })

    // Announcement adapter rejects concern-only kinds
    assert.equal(adaptAnnouncementRecord({ kind: 'student', id: 's1', label: 'Mariam' }), null)
    assert.equal(adaptAnnouncementRecord({ kind: 'submission', id: 'sub1', label: 'Sub' }), null)

    // Concern link adapter normalizes camelCase artworkColor and rejects historical kinds
    const link = adaptConcernLinkRecord({
      kind: 'content_lesson',
      id: 'l2',
      label: 'Optics',
      artwork: 'physics/prism',
      artworkColor: '#224488',
    })
    assert.equal(link?.artworkColor, '#224488')
    assert.equal(link?.pending, false)
    assert.equal(adaptConcernLinkRecord({ kind: 'result', id: 'r1', label: 'Res' }), null)

    // Concern record adapter accepts historical submission/result
    const hist = adaptConcernRecord({
      kind: 'result',
      id: 'res-1',
      label: 'Unit 2 Exam',
      info: '38 / 40',
      destination: 'ex-1',
      assessment: 'exam',
      student: 'stu-annual-1',
    })
    assert.equal(hist?.kind, 'result')
    assert.equal(hist?.assessment, 'exam')
    assert.equal(hist?.student, 'stu-annual-1')

    // Null-label redacts all metadata/artwork/routing fields
    const redacted = adaptConcernRecord({
      kind: 'student',
      id: 's1',
      label: null,
      info: 'Secret',
      level: 'Grade 10',
      at: '2026-12-18T14:00:00Z',
      destination: 'annual-1',
      artwork: 'physics/prism',
      artworkColor: '#000',
      assessment: 'exam',
      student: 'annual-1',
    })
    assert.deepEqual(redacted, {
      kind: 'student',
      id: 's1',
      label: null,
      info: null,
      level: null,
      at: null,
      destination: null,
      artwork: null,
      artworkColor: null,
      pending: false,
      assessment: null,
      student: null,
    })
    assert.equal(formatRecordMeta(redacted!), null)
    assert.equal(recordAccessibilityLabel(redacted!), 'Student, Unavailable')
  })

  it('deduplicates info/level/at metadata in formatRecordMeta', () => {
    const rec = adaptConcernRecord({
      kind: 'group',
      id: 'g1',
      label: 'Group A',
      info: 'Second Secondary',
      level: 'Second Secondary',
    })!
    assert.equal(formatRecordMeta(rec), 'Second Secondary')
  })
})

describe('RecordSearchController & sources', () => {
  it('debounces initial empty query and query updates at 250ms and sends exact announcement URLs', async () => {
    const env = makeDeps()
    const source = createAnnouncementRecordSource(env.deps)
    const controller = new RecordSearchController(source, { debounceMs: 10 })

    assert.equal(controller.kinds.length, 0)
    controller.start()
    assert.equal(controller.state, 'loading')
    assert.equal(env.mock.calls.length, 0)

    await new Promise((r) => setTimeout(r, 20))
    await env.mock.waitFor(1)
    assert.equal(
      env.mock.call(0).url,
      'https://api.example.test/api/v1/academies/a1/announcements/records?offset=0',
    )
    env.mock.respond(0, 200, JSON.stringify({
      items: [{ kind: 'content_lesson', id: 'l1', label: 'Lesson 1', artwork_color: '#112233', pending: true }],
      has_more: false,
    }))
    await new Promise((r) => setImmediate(r))
    assert.equal(controller.state, 'loaded')
    assert.equal(controller.items.length, 1)
    assert.equal(controller.items[0]?.artworkColor, '#112233')

    controller.setQuery('  optics ')
    await new Promise((r) => setTimeout(r, 20))
    await env.mock.waitFor(2)
    assert.equal(
      env.mock.call(1).url,
      'https://api.example.test/api/v1/academies/a1/announcements/records?q=optics&offset=0',
    )
    env.mock.respond(1, 200, JSON.stringify({ items: [], has_more: false }))
    await new Promise((r) => setImmediate(r))
    assert.equal(controller.items.length, 0)

    controller.clear()
    await new Promise((r) => setTimeout(r, 20))
    await env.mock.waitFor(3)
    assert.equal(
      env.mock.call(2).url,
      'https://api.example.test/api/v1/academies/a1/announcements/records?offset=0',
    )
    controller.dispose()
  })

  it('tracks raw offset separately from deduped rows, guards empty/no-progress, and preserves rows on loadMore retry', async () => {
    const env = makeDeps()
    const controller = new RecordSearchController(createAnnouncementRecordSource(env.deps), { debounceMs: 5 })

    controller.start()
    await env.mock.waitFor(1)
    env.mock.respond(0, 200, JSON.stringify({
      items: [
        { kind: 'session', id: 's1', label: 'S1' },
        { kind: 'session', id: 's2', label: 'S2' },
      ],
      has_more: true,
    }))
    await new Promise((r) => setImmediate(r))
    assert.equal(controller.rawOffset, 2)
    assert.equal(controller.items.length, 2)
    assert.equal(controller.hasMore, true)

    // Load more: duplicate s2 + new s3 -> rawOffset becomes 4, items.length becomes 3
    controller.loadMore()
    // Duplicate loadMore call while loadingMore is ignored
    controller.loadMore()
    await env.mock.waitFor(2)
    assert.equal(env.mock.calls.length, 2)
    assert.match(env.mock.call(1).url, /offset=2$/)
    env.mock.respond(1, 200, JSON.stringify({
      items: [
        { kind: 'session', id: 's2', label: 'S2' },
        { kind: 'session', id: 's3', label: 'S3' },
      ],
      has_more: true,
    }))
    await new Promise((r) => setImmediate(r))
    assert.equal(controller.items.map((i) => i.id).join(','), 's1,s2,s3')
    assert.equal(controller.rawOffset, 4)

    // Next loadMore fails -> preserves loaded rows, sets loadMoreError, keeps hasMore=true
    controller.loadMore()
    await env.mock.waitFor(3)
    assert.match(env.mock.call(2).url, /offset=4$/)
    env.mock.respond(2, 500, JSON.stringify({ error: { code: 'INTERNAL', message: 'Temporary failure' } }))
    await new Promise((r) => setImmediate(r))
    assert.equal(controller.state, 'loaded')
    assert.equal(controller.items.length, 3)
    assert.equal(controller.loadMoreError, 'Temporary failure')
    assert.equal(controller.hasMore, true)

    // Retry loadMore succeeds with empty page even though has_more:true -> guards no-progress
    controller.retry()
    await env.mock.waitFor(4)
    assert.match(env.mock.call(3).url, /offset=4$/)
    env.mock.respond(3, 200, JSON.stringify({ items: [], has_more: true }))
    await new Promise((r) => setImmediate(r))
    assert.equal(controller.loadMoreError, null)
    assert.equal(controller.hasMore, false)
    assert.equal(controller.items.length, 3)
    controller.dispose()
  })

  it('supports concern source kinds, kind switching, max q=200, and ignores late/stale responses', async () => {
    const env = makeDeps()
    const source = createConcernRecordSource(env.deps, env.deps.context, 'c-123')
    assert.deepEqual(
      CONCERN_PICKER_KINDS.map((k) => k.label),
      ['Students', 'Groups', 'Sessions', 'Schedules', 'Assessments', 'Lessons'],
    )
    const controller = new RecordSearchController(source, { debounceMs: 5 })
    assert.equal(controller.kind, 'student')

    controller.start()
    await env.mock.waitFor(1)
    assert.equal(
      env.mock.call(0).url,
      'https://api.example.test/api/v1/academies/a1/concerns/c-123/links/candidates?kind=student',
    )

    // Switch kind before first response arrives -> first response is ignored
    controller.setKind('assessment')
    await env.mock.waitFor(2)
    assert.equal(
      env.mock.call(1).url,
      'https://api.example.test/api/v1/academies/a1/concerns/c-123/links/candidates?kind=assessment',
    )
    env.mock.respond(0, 200, JSON.stringify({ items: [{ kind: 'student', id: 'st-old', label: 'Stale Student' }] }))
    await new Promise((r) => setImmediate(r))
    assert.equal(controller.items.length, 0)

    env.mock.respond(1, 200, JSON.stringify({
      items: [{ kind: 'exam', id: 'ex-1', label: 'Unit 2 Exam', artworkColor: '#334455' }],
    }))
    await new Promise((r) => setImmediate(r))
    assert.equal(controller.items.length, 1)
    assert.equal(controller.items[0]?.kind, 'exam')
    assert.equal(controller.hasMore, false)

    // Academy context switch invalidates in-flight request
    controller.setQuery('x'.repeat(250))
    await env.mock.waitFor(3)
    const qParam = new URL(env.mock.call(2).url).searchParams.get('q') ?? ''
    assert.equal(qParam.length, 200)
    env.switchAcademy()
    env.mock.respond(2, 200, JSON.stringify({ items: [{ kind: 'exam', id: 'ex-stale', label: 'Wrong Academy' }] }))
    await new Promise((r) => setImmediate(r))
    assert.equal(controller.items.length, 1)
    assert.equal(controller.items[0]?.id, 'ex-1')
    controller.dispose()
  })

  it('forwards 401 and true 403 auth callbacks only while context/scope is active', async () => {
    const env = makeDeps()
    const controller = new RecordSearchController(createAnnouncementRecordSource(env.deps), { debounceMs: 5 })

    controller.start()
    await new Promise((r) => setTimeout(r, 15))
    await env.mock.waitFor(1)
    env.mock.respond(0, 401, JSON.stringify({ error: { code: 'UNAUTHENTICATED', message: 'Expired' } }))
    await env.mock.waitFor(2)
    env.mock.respond(1, 401, JSON.stringify({ error: { code: 'UNAUTHENTICATED', message: 'Expired' } }))
    await new Promise((r) => setImmediate(r))
    assert.equal(env.counts().unauthCount, 1)
    assert.equal(controller.state, 'failed')

    controller.retry()
    await env.mock.waitFor(3)
    env.mock.respond(2, 403, JSON.stringify({ error: { code: 'FORBIDDEN', message: 'No access' } }))
    await new Promise((r) => setImmediate(r))
    assert.equal(env.counts().forbiddenCount, 1)

    // Ended scope ignores late 401
    controller.retry()
    await env.mock.waitFor(4)
    env.scope.end()
    env.mock.respond(3, 401, JSON.stringify({ error: { code: 'UNAUTHENTICATED', message: 'Expired' } }))
    await new Promise((r) => setImmediate(r))
    assert.equal(env.counts().unauthCount, 1)
    controller.dispose()
  })

  it('formats strip subtitles with level or assessment type fallback and hides unavailable details', () => {
    const withLevel = adaptConcernRecord({ kind: 'exam', id: 'e1', label: 'Mock', level: 'Grade 9' })!
    const examNoLevel = adaptConcernRecord({ kind: 'exam', id: 'e2', label: 'Placement', level: null, info: 'All levels' })!
    const assignmentNoLevel = adaptConcernRecord({ kind: 'assignment', id: 'a1', label: 'Sheet', level: null })!
    const studentNoLevel = adaptConcernRecord({ kind: 'student', id: 's1', label: 'Mariam', level: null })!
    const unavailable = adaptConcernRecord({ kind: 'exam', id: 'e3', label: null, level: 'Grade 9' })!
    assert.equal(recordStripSubtitle(withLevel), 'Grade 9')
    assert.equal(recordStripSubtitle(examNoLevel), 'Exam')
    assert.equal(recordStripSubtitle(assignmentNoLevel), 'Assignment')
    assert.equal(recordStripSubtitle(studentNoLevel), null)
    assert.equal(recordStripSubtitle(unavailable), null)
  })

  it('merges combined concern candidates deterministically, surfaces partial errors, and deduplicates auth callbacks', async () => {
    const s1 = adaptConcernLinkRecord({ kind: 'student', id: 'S1', label: 'Grade 9 Student' })!
    const s1Dup = adaptConcernLinkRecord({ kind: 'student', id: 's1', label: 'Grade 9 Student' })!
    const g1 = adaptConcernLinkRecord({ kind: 'group', id: 'g1', label: 'Grade 9' })!
    const l1 = adaptConcernLinkRecord({ kind: 'content_lesson', id: 'l1', label: 'Optics', artwork: 'abstract/eclipse' })!
    const unavail = adaptConcernLinkRecord({ kind: 'session', id: 'x1', label: null })!
    const merged = mergeConcernCandidates([[s1, s1Dup], [g1], [unavail], [l1]], 'grade 9')
    // Exact match ("Grade 9") ranks first, then prefix ("Grade 9 Student"), then non-label ("Optics"); unavailable & duplicate omitted.
    assert.deepEqual(merged.map((r) => `${r.kind}:${r.id}`), ['group:g1', 'student:S1', 'content_lesson:l1'])

    // Combined source fans out across all 6 kinds and handles partial errors without hiding succeeded results
    const env = makeDeps()
    const source = createCombinedConcernRecordSource(env.deps, env.deps.context, 'c-99')
    assert.equal(source.kinds.length, 0)
    assert.equal(source.defaultKind, null)
    const controller = new RecordSearchController(source, { debounceMs: 5 })
    controller.start()
    await env.mock.waitFor(6)
    const urls = env.mock.calls.map((c) => new URL(c.url).searchParams.get('kind'))
    assert.deepEqual(urls, ['student', 'group', 'session', 'schedule', 'assessment', 'content_lesson'])

    env.mock.respond(0, 200, JSON.stringify({ items: [{ kind: 'student', id: 'st-1', label: 'Mariam' }] }))
    env.mock.respond(1, 500, JSON.stringify({ error: { code: 'INTERNAL', message: 'Oops' } }))
    env.mock.respond(2, 200, JSON.stringify({ items: [{ kind: 'session', id: 'se-1', label: 'Physics Lab' }] }))
    env.mock.respond(3, 200, JSON.stringify({ items: [] }))
    env.mock.respond(4, 200, JSON.stringify({ items: [{ kind: 'exam', id: 'ex-1', label: 'Mock Exam' }] }))
    env.mock.respond(5, 200, JSON.stringify({ items: [] }))
    await new Promise((r) => setImmediate(r))
    assert.equal(controller.state, 'loaded')
    assert.equal(controller.items.length, 3)
    assert.equal(controller.partialError, "Some record types couldn't load.")

    // Cancel aborts in-flight combined search and ignores late responses
    controller.setQuery('lab')
    await new Promise((r) => setTimeout(r, 15))
    await env.mock.waitFor(12)
    controller.cancel()
    for (let i = 6; i < 12; i++) {
      env.mock.respond(i, 200, JSON.stringify({ items: [{ kind: 'student', id: `late-${i}`, label: 'Late' }] }))
    }
    await new Promise((r) => setImmediate(r))
    assert.equal(controller.items.length, 3)

    // 403 FORBIDDEN across all 6 kinds fires onForbidden at most once
    controller.setQuery('forbidden')
    await new Promise((r) => setTimeout(r, 15))
    await env.mock.waitFor(18)
    for (let i = 12; i < 18; i++) {
      env.mock.respond(i, 403, JSON.stringify({ error: { code: 'FORBIDDEN', message: 'Denied' } }))
    }
    await new Promise((r) => setImmediate(r))
    assert.equal(env.counts().forbiddenCount, 1)
    assert.equal(controller.state, 'failed')
    controller.dispose()
  })

  it('offers matching linked records first, prefers search rows, omits selected and historical records', () => {
    const linkedLesson = adaptConcernLinkRecord({ kind: 'content_lesson', id: 'l1', label: 'Prism', level: 'Grade 9' })!
    const linkedStudent = adaptConcernLinkRecord({ kind: 'student', id: 'st1', label: 'Mariam', level: 'Grade 9' })!
    const richerLesson = adaptConcernLinkRecord({ kind: 'content_lesson', id: 'l1', label: 'Prism', level: 'Grade 9', info: 'Physics · Unit 2' })!
    const otherGroup = adaptConcernLinkRecord({ kind: 'group', id: 'g1', label: 'Prism Group', level: 'Grade 9' })!
    const { items, linkedKeys } = mergeLinkedAndSearchRecords({
      linked: [linkedLesson, linkedStudent],
      searchItems: [otherGroup, richerLesson],
      query: 'prism',
      selectedRefs: [{ kind: 'group', id: 'g1' }],
      omitSelected: true,
    })
    assert.deepEqual(items.map((r) => `${r.kind}:${r.id}`), ['content_lesson:l1'])
    assert.equal(items[0]?.info, 'Physics · Unit 2')
    assert.equal(linkedKeys.has('content_lesson:l1'), true)
  })

  it('targets the pre-creation candidate route when concernId is null without fabricating an id', async () => {
    const env = makeDeps()
    const source = createCombinedConcernRecordSource(env.deps, env.deps.context, null)
    const controller = new RecordSearchController(source, { debounceMs: 5 })

    controller.setQuery(`  ${'a'.repeat(210)}  `)
    await new Promise((r) => setTimeout(r, 15))
    await env.mock.waitFor(6)

    const paths = env.mock.calls.map((c) => new URL(c.url).pathname)
    const kinds = env.mock.calls.map((c) => new URL(c.url).searchParams.get('kind'))
    const queries = env.mock.calls.map((c) => new URL(c.url).searchParams.get('q'))
    assert.deepEqual(paths, Array(6).fill('/api/v1/academies/a1/concerns/links/candidates'))
    assert.deepEqual(kinds, ['student', 'group', 'session', 'schedule', 'assessment', 'content_lesson'])
    assert.ok(queries.every((q) => q === 'a'.repeat(200)))

    env.mock.respond(0, 200, JSON.stringify({ items: [{ kind: 'student', id: 'st-1', label: 'Amal' }] }))
    env.mock.respond(1, 200, JSON.stringify({ items: [] }))
    env.mock.respond(2, 200, JSON.stringify({ items: [] }))
    env.mock.respond(3, 200, JSON.stringify({ items: [] }))
    env.mock.respond(4, 200, JSON.stringify({ items: [{ kind: 'assignment', id: 'as-1', label: 'Essay' }] }))
    env.mock.respond(5, 200, JSON.stringify({ items: [{ kind: 'content_lesson', id: 'ls-1', label: 'Optics', artwork_color: '#112233' }] }))
    await new Promise((r) => setImmediate(r))
    assert.equal(controller.state, 'loaded')
    assert.deepEqual(controller.items.map((r) => `${r.kind}:${r.id}`), ['student:st-1', 'assignment:as-1', 'content_lesson:ls-1'])
    assert.equal(controller.items[2]?.artworkColor, '#112233')

    // Academy switch drops in-flight pre-creation results
    controller.setQuery('optics')
    await new Promise((r) => setTimeout(r, 15))
    await env.mock.waitFor(12)
    env.switchAcademy()
    for (let i = 6; i < 12; i++) {
      env.mock.respond(i, 200, JSON.stringify({ items: [{ kind: 'student', id: `other-${i}`, label: 'Other Academy' }] }))
    }
    await new Promise((r) => setImmediate(r))
    assert.deepEqual(controller.items.map((r) => r.id), ['st-1', 'as-1', 'ls-1'])
    controller.dispose()
  })
})
