import assert from 'node:assert/strict'
import test from 'node:test'
import type { SearchHit } from '../features/concerns/api.ts'
import type { ConcernLinkRecord } from '../features/records/contract.ts'
import { groupSearchResults, runUniversalSearch } from './universalSearch.ts'

const rec = (kind: ConcernLinkRecord['kind'], id: string, label: string | null, info: string | null = null): ConcernLinkRecord => ({
  kind, id, label, info, level: null, at: null, destination: id, artwork: null, artworkColor: null, pending: false, assessment: null, student: null,
})

const hit = (concernId: string, title: string, body: string | null = null): SearchHit => ({
  concernId, title, status: 'ongoing', messageId: 'm1', body, authorName: 'Sara', createdAt: '2026-01-01T00:00:00Z',
  media: { count: 0, voice: false },
})

test('groupSearchResults buckets every staff entity kind in display order and omits unavailable records', () => {
  const sections = groupSearchResults(
    [
      rec('content_lesson', 'l1', 'Algebra 1'),
      rec('student', 's1', 'Omar Ali', 'Grade 10'),
      rec('student', 's2', null),
      rec('exam', 'e1', 'Midterm'),
      rec('group', 'g1', 'Morning A'),
    ],
    [hit('c1', 'Attendance follow-up', 'Missed two classes')],
  )
  assert.deepEqual(sections.map((s) => s.category), ['students', 'groups', 'assessments', 'lessons', 'concerns'])
  assert.equal(sections[0]!.items.length, 1)
  assert.equal(sections[0]!.items[0]!.detail, 'Grade 10')
  assert.equal(sections[4]!.items[0]!.detail, 'Sara: Missed two classes')
})

test('runUniversalSearch keeps succeeded domain results when another source fails partially', async () => {
  const controller = new AbortController()
  const state = await runUniversalSearch(
    'omar',
    {
      recordSource: {
        async search() {
          return { ok: true, items: [rec('student', 's1', 'Omar Ali')], hasMore: false, rawCount: 1 }
        },
      },
      async searchConcerns() {
        return { ok: false, message: 'Server error' }
      },
    },
    controller.signal,
  )
  assert.ok(state)
  assert.equal(state.status, 'loaded')
  assert.equal(state.sections.length, 1)
  assert.equal(state.sections[0]!.category, 'students')
  assert.equal(state.partialError, 'Concerns could not load.')
})

test('runUniversalSearch returns idle for blank queries and null when aborted', async () => {
  const controller = new AbortController()
  const idle = await runUniversalSearch(
    '   ',
    {
      recordSource: { async search() { throw new Error('should not call') } },
      async searchConcerns() { throw new Error('should not call') },
    },
    controller.signal,
  )
  assert.deepEqual(idle, { status: 'idle', sections: [], error: null, partialError: null })

  controller.abort()
  const aborted = await runUniversalSearch(
    'omar',
    {
      recordSource: { async search() { return { ok: true, items: [], hasMore: false, rawCount: 0 } } },
      async searchConcerns() { return { ok: true, hits: [] } },
    },
    controller.signal,
  )
  assert.equal(aborted, null)
})
