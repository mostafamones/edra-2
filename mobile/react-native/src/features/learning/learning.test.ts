// Run: node --test src/features/learning/learning.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { RequestPort, Result } from '../sessions/port.ts'
import type { Catalog, LessonDetail, LessonRow } from './contract.ts'
import { CatalogModel, CreateLessonModel, LessonModel } from './models.ts'
import { LearningNavigator, LessonModels } from './navigation.ts'
import { catalogSections, draftProblem, materialBlocks, matchesFilter, moveBlock, publishBlockers, removeItem, rowStatus, scheduleInput } from './present.ts'

const context = { academyId: 'a', epoch: 1 }
const owner = { onUnauthenticated: () => {}, onForbidden: () => {} }
const tick = () => new Promise((r) => setTimeout(r, 0))

function port(answer: (method: string, path: string, body?: unknown) => Result<unknown>) {
  const calls: { method: string; path: string; body?: unknown; key?: string }[] = []
  const api: RequestPort = {
    get: async <T,>(path: string) => { calls.push({ method: 'GET', path }); return answer('GET', path) as Result<T> },
    post: async <T,>(path: string, body: unknown, options?: { idempotencyKey?: string }) => { calls.push({ method: 'POST', path, body, key: options?.idempotencyKey }); return answer('POST', path, body) as Result<T> },
    patch: async <T,>(path: string, body: unknown, options?: { idempotencyKey?: string }) => { calls.push({ method: 'PATCH', path, body, key: options?.idempotencyKey }); return answer('PATCH', path, body) as Result<T> },
  }
  return { api, calls, deps: { api, isCurrent: () => true, owner } }
}

const actions = { edit: true, save_version: true, submit: true, publish: false, schedule: false, request_changes: false, archive: false, restore: false }
const row = (id: string, extra: Partial<LessonRow> = {}): LessonRow => ({
  id, title: id, state: 'draft', in_review: false, program_id: 'p1', section_id: null, section_path: ['Algebra'], position: 1, version: 1, published_version: 0,
  published_revision: 0, changed: true, mine: true, access_days: 7, material: { videos: 1, documents: 0, assessments: 0, answers: 0 }, schedule: null, actions, ...extra,
})
const detail = (extra: Partial<LessonDetail> = {}): LessonDetail => ({
  id: 'l1', state: 'draft', in_review: false, review_requested_at: null, version: 3, published_version: 0, published_revision: 0, changed: true,
  planned_publication_date: null, updated_at: '2026-12-14T10:00:00Z', mine: true,
  program: { id: 'p1', academic_year_id: 'y1', level_id: 'g10', track_id: null, label: 'Grade 10', closed: false },
  draft: { title: 'Quadratics', description: '', access_days: 7, items: [{ id: 'v1', kind: 'explanation', title: 'Intro', asset_id: 'as1' }], prerequisites: [] },
  assets: [{ id: 'as1', kind: 'video', name: 'Intro.mp4', mime: 'video/mp4', status: 'ready', duration_seconds: 120, attached: true, lesson_id: 'l1' }],
  feedback: [], revisions: [], actions, ...extra,
})

test('catalog filters, sections and statuses follow the web', () => {
  const catalog: Catalog = {
    years: [], academic_year: { id: 'y1', start_year: 2026, closed: false }, manager: false,
    programs: [{ id: 'p1', level_id: 'g10', level_name: 'Grade 10', track_id: null, track_name: null }], sections: [],
    lessons: [row('a'), row('b', { state: 'published', in_review: true, changed: true }), row('c', { state: 'archived' }), row('d', { section_path: [] })],
  }
  assert.equal(rowStatus(catalog.lessons[1]!), 'review')
  assert.equal(matchesFilter(catalog.lessons[2]!, 'all'), false)
  assert.deepEqual(catalogSections(catalog, 'p1', 'all', '').map((s) => [s.title, s.lessons.map((l) => l.id)]), [['Algebra', ['a', 'b']], ['Lessons', ['d']]])
  assert.deepEqual(catalogSections(catalog, null, 'review', '').map((s) => s.lessons.map((l) => l.id)), [['b']])
  assert.deepEqual(catalogSections(catalog, null, 'all', 'alg').flatMap((s) => s.lessons.map((l) => l.id)), ['a', 'b'])
})

test('materials keep attached documents with their video and answers with their assessment', () => {
  const items = [
    { id: 'v', kind: 'explanation' as const, title: 'V', asset_id: 'x' },
    { id: 'd', kind: 'document' as const, title: 'D', asset_id: 'y', attached: true as const },
    { id: 'a', kind: 'assessment' as const, title: 'A', assessment_id: 's', assessment_kind: 'assignment' as const },
    { id: 'n', kind: 'answer' as const, title: 'N', asset_id: 'z', assessment_id: 's', assessment_kind: 'assignment' as const },
  ]
  assert.deepEqual(materialBlocks(items).map((b) => [b.item.id, b.children.map((c) => c.id)]), [['v', ['d']], ['a', ['n']]])
  // Moving the assessment block above the video keeps the document attached to its video.
  assert.deepEqual(moveBlock(items, 1, -1).map((i) => i.id), ['a', 'n', 'v', 'd'])
  // Removing the video leaves its document standalone; removing the assessment turns its answer into a document.
  assert.equal(removeItem(items, 'v').find((i) => i.id === 'd')!.attached, undefined)
  assert.equal(removeItem(items, 'a').find((i) => i.id === 'n')!.kind, 'document')
})

test('drafts, readiness and schedule input are checked like the web before sending', () => {
  const d = detail()
  assert.equal(draftProblem({ ...d.draft, title: ' ' }), 'Enter a title.')
  assert.equal(draftProblem({ ...d.draft, access_days: 0 }), 'Enter at least one day of access.')
  assert.equal(draftProblem(d.draft), null)
  assert.deepEqual(publishBlockers(d.draft, d.assets), [])
  assert.equal(publishBlockers(d.draft, [{ ...d.assets[0]!, status: 'processing' }]).length, 2)
  assert.deepEqual(scheduleInput('2026-12-20', '18:00'), { date: '2026-12-20', time: '18:00' })
  assert.equal(scheduleInput('2026-02-30', '18:00'), null)
  assert.equal(scheduleInput('2026-12-20', '24:00'), null)
})

test('the catalog keeps what it showed when a refresh fails', async () => {
  let fail = false
  const { deps } = port(() => (fail ? { ok: false, error: { kind: 'network' } } : { ok: true, value: { years: [], academic_year: null, manager: false, programs: [], sections: [], lessons: [row('a')] } }))
  const catalog = new CatalogModel(context, deps)
  await catalog.load()
  fail = true
  await catalog.load()
  assert.equal(catalog.catalog?.lessons.length, 1)
  assert.equal(catalog.state.kind, 'failed')
})

test('edits save privately from the version read; a newer version is a conflict and nothing is overwritten', async () => {
  let version = 3
  let conflict = false
  const { deps, calls } = port((method) => {
    if (method === 'GET') return { ok: true, value: detail({ version }) }
    if (conflict) return { ok: false, error: { kind: 'rejected', failure: { status: 409, code: 'CONTENT_CONFLICT', message: 'x', details: { version: 9 } } } }
    version += 1
    return { ok: true, value: { id: 'l1', version } }
  })
  const model = new LessonModel(context, 'l1', deps)
  await model.load()
  model.setTitle('Quadratic functions')
  assert.equal(model.dirty, true)
  assert.equal(await model.saveNow(), true)
  const patch = calls.find((c) => c.method === 'PATCH')!
  assert.deepEqual((patch.body as { version: number }).version, 3)
  assert.equal(model.detail?.version, 4)
  assert.equal(model.dirty, false)
  conflict = true
  model.setDescription('Parabolas')
  assert.equal(await model.saveNow(), false)
  assert.equal(model.save.kind, 'conflict')
  // Further edits wait for Reload; the server copy is never overwritten.
  model.setTitle('Other')
  assert.equal(model.draft?.title, 'Quadratic functions')
  conflict = false
  await model.reload()
  assert.equal(model.save.kind, 'saved')
  model.dispose()
})

test('an unanswered save keeps its key for Retry; invalid drafts are not sent', async () => {
  let fail = true
  const { deps, calls } = port((method) => (method === 'GET' ? { ok: true, value: detail() } : fail ? { ok: false, error: { kind: 'network' } } : { ok: true, value: { id: 'l1', version: 4 } }))
  const model = new LessonModel(context, 'l1', deps)
  await model.load()
  model.setTitle('')
  assert.equal(await model.saveNow(), false)
  assert.equal(model.save.kind, 'invalid')
  assert.equal(calls.filter((c) => c.method === 'PATCH').length, 0)
  model.setTitle('New title')
  await model.saveNow()
  assert.equal(model.save.kind, 'failed')
  fail = false
  await model.saveNow()
  const keys = calls.filter((c) => c.method === 'PATCH').map((c) => c.key)
  assert.equal(keys.length, 2)
  assert.equal(keys[0], keys[1])
  model.dispose()
})

test('lifecycle commands save first, then name the saved version; an unanswered command retries with its key', async () => {
  let version = 3
  let dropAction = true
  const { deps, calls } = port((method, path) => {
    if (method === 'GET') return { ok: true, value: detail({ version }) }
    if (method === 'PATCH') { version += 1; return { ok: true, value: { id: 'l1', version } } }
    if (path.endsWith('/actions') && dropAction) { dropAction = false; return { ok: false, error: { kind: 'network' } } }
    return { ok: true, value: { id: 'l1' } }
  })
  const model = new LessonModel(context, 'l1', deps)
  await model.load()
  model.setTitle('Ready')
  const first = await model.act('submit')
  assert.deepEqual(first, { ok: false, message: "Couldn't confirm the change. Retry sends the same request.", uncertain: true, conflict: false })
  const action = calls.find((c) => c.path.endsWith('/actions'))!
  assert.deepEqual(action.body, { action: 'submit', version: 4 })
  assert.deepEqual(await model.retry(), { ok: true })
  const actions = calls.filter((c) => c.path.endsWith('/actions'))
  assert.equal(actions[0]!.key, actions[1]!.key)
  model.dispose()
})

test('documents upload by the client asset id, then join the draft; a failed transfer retries with the same id', async () => {
  let failTransfer = true
  const released: string[] = []
  const { deps, calls } = port((method) => {
    if (method === 'GET') return { ok: true, value: detail() }
    if (method === 'PATCH') return { ok: true, value: { id: 'l1', version: 4 } }
    return { ok: true, value: { upload: { method: 'PUT', url: 'https://storage.example/signed' } } }
  })
  const media = {
    upload: async () => { if (failTransfer) { failTransfer = false; throw new Error('offline') } },
    release: (f: { uri: string }) => void released.push(f.uri),
  }
  const model = new LessonModel(context, 'l1', deps, media)
  await model.load()
  await model.uploadDocument({ uri: 'file:///cache/notes.pdf', name: 'Notes.pdf', mimeType: 'application/pdf', bytes: 2048 })
  assert.equal(model.uploads[0]!.state, 'failed')
  const assetId = model.uploads[0]!.assetId
  model.retryUpload(assetId)
  await tick(); await tick(); await tick()
  assert.equal(model.uploads.length, 0)
  assert.ok(model.draft!.items.some((i) => i.asset_id === assetId && i.kind === 'document' && i.title === 'Notes'))
  const starts = calls.filter((c) => c.path.endsWith('/uploads'))
  assert.deepEqual(starts.map((c) => (c.body as { asset_id: string }).asset_id), [assetId, assetId])
  assert.ok(calls.some((c) => c.path.endsWith(`/assets/${assetId}`)))
  assert.deepEqual(released, ['file:///cache/notes.pdf'])
  model.dispose()
})

test('creating a lesson reuses its id for an unanswered retry of the same input', async () => {
  let fail = true
  const { deps, calls } = port(() => (fail ? { ok: false, error: { kind: 'network' } } : { ok: true, value: { id: 'x', version: 1 } }))
  const model = new CreateLessonModel(context, deps)
  const input = { yearId: 'y1', levelId: 'g10', trackId: null, title: 'Vectors' }
  assert.equal(await model.create(input), null)
  fail = false
  const id = await model.create(input)
  const ids = calls.map((c) => (c.body as { lesson_id: string }).lesson_id)
  assert.equal(ids[0], ids[1])
  assert.equal(id, ids[0])
})

test('lesson routes share one model per lesson, disposed when no route shows it', () => {
  const nav = new LearningNavigator()
  let disposed = 0
  const models = new LessonModels((id) => ({ id, dispose: () => { disposed++ } }))
  nav.push({ kind: 'lesson', lessonId: 'l1', title: 'L' })
  nav.push({ kind: 'editor', lessonId: 'l1' })
  assert.equal(models.get('l1'), models.get('l1'))
  models.keep(nav.lessonIds)
  assert.equal(disposed, 0)
  nav.pop(0)
  models.keep(nav.lessonIds)
  assert.equal(disposed, 1)
  nav.show('assessments')
  assert.equal(nav.segment, 'assessments')
})
