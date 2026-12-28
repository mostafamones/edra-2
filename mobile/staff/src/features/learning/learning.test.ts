// Run: node --test src/features/learning/learning.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { APIError, RequestPort, Result } from '../sessions/port.ts'
import type { Catalog, LessonDetail, LessonRow } from './contract.ts'
import { CatalogModel, CreateLessonModel, LessonModel } from './models.ts'
import { TusRefused } from '../../platform/services/tus.ts'
import { LearningNavigator, LessonModels } from './navigation.ts'
import { catalogSections, draftProblem, draftStatus, isRevision, liveRevision, materialBlocks, materialCounts, materialSummary, prerequisiteGroups, suggestCoupon, togglePrerequisite, matchesFilter, moveBlock, publishBlockers, removeItem, rowStatus, scheduleInput, lessonStats, runtimeLabel, programParts, historyWhen, timeAgo, authorNames } from './present.ts'

const context = { academyId: 'a', epoch: 1 }
const owner = { onUnauthenticated: () => {}, onForbidden: () => {} }
const tick = () => new Promise((r) => setTimeout(r, 0))
const tusHeaders = { AuthorizationSignature: 'sig', AuthorizationExpire: '1798761600', VideoId: 'vid', LibraryId: 'lib' }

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

test('same-named sections keep their own banners even when a lesson overrides its artwork', () => {
  const catalog: Catalog = {
    years: [], academic_year: null, manager: false, programs: [],
    sections: ['physics/prism', 'physics/atom'].map((artwork, i) => ({ id: `s${i}`, program_id: 'p1', name: 'Algebra', path: ['Algebra'], artwork })),
    lessons: [row('a', { section_id: 's0', artwork: 'physics/orbit' }), row('b', { section_id: 's1' })],
  }
  const groups = catalogSections(catalog, 'p1', 'all', '')
  assert.deepEqual(groups.map(group => group.section?.artwork), ['physics/prism', 'physics/atom'])
  assert.equal(groups[0].lessons[0].artwork, 'physics/orbit')
})

test('catalog sections separate leaf title, full path and program without splitting strings', () => {
  const catalog: Catalog = {
    years: [], academic_year: { id: 'y1', start_year: 2026, closed: false }, manager: false,
    programs: [{ id: 'p1', level_id: 'g11', level_name: 'Grade 11', track_id: 'sci', track_name: 'Science' }],
    sections: [],
    lessons: [
      row('a', { section_id: 's1', section_path: ['Term 1 · Fall', 'Optics › Part 1'] }),
      row('b', { section_id: null, section_path: [] }),
    ],
  }
  const allPrograms = catalogSections(catalog, null, 'all', '')
  assert.deepEqual(allPrograms.map((s) => ({ title: s.title, path: s.path, program: s.program })), [
    { title: 'Optics › Part 1', path: 'Term 1 · Fall › Optics › Part 1', program: 'Grade 11 · Science' },
    { title: 'Lessons', path: 'Lessons', program: 'Grade 11 · Science' },
  ])
  const oneProgram = catalogSections(catalog, 'p1', 'all', '')
  assert.deepEqual(oneProgram.map((s) => ({ title: s.title, path: s.path, program: s.program })), [
    { title: 'Optics › Part 1', path: 'Term 1 · Fall › Optics › Part 1', program: 'Grade 11 · Science' },
    { title: 'Lessons', path: 'Lessons', program: 'Grade 11 · Science' },
  ])
  // Search matches parent segments even when only the leaf title is displayed.
  assert.deepEqual(catalogSections(catalog, null, 'all', 'fall').map((s) => s.lessons.map((l) => l.id)), [['a']])
})

test('lesson row material counts omit zeros in order while keeping full spoken summary', () => {
  assert.deepEqual(materialCounts({ videos: 1, documents: 0, assessments: 2, answers: 3 }), [
    { icon: 'video-01', count: 1 },
    { icon: 'file-edit', count: 2 },
  ])
  assert.deepEqual(materialCounts({ videos: 0, documents: 0, assessments: 0, answers: 0 }), [])
  assert.equal(materialSummary({ videos: 1, documents: 2, assessments: 1, answers: 0 }), '1 video · 2 documents · 1 assessment')
  assert.equal(materialSummary({ videos: 0, documents: 0, assessments: 0, answers: 0 }), 'No materials')
})

test('lesson overview status and live revision omit v0 and archived revisions', () => {
  assert.equal(draftStatus(detail({ state: 'published', in_review: true, changed: true, published_version: 2 })), 'In review')
  assert.equal(draftStatus(detail({ state: 'draft', changed: true, feedback: [{ id: 'f1', body: 'Fix', author_id: 'u1', created_at: '2026-12-14T10:00:00Z' }] })), 'Changes requested')
  assert.equal(draftStatus(detail({ state: 'published', changed: false, published_version: 2 })), 'Published')
  assert.equal(draftStatus(detail({ state: 'archived', published_version: 2 })), 'Archived')

  assert.equal(liveRevision({ state: 'draft', published_revision: 0 }), null)
  assert.equal(liveRevision({ state: 'archived', published_revision: 2 }), null)
  assert.deepEqual(liveRevision({ state: 'published', published_revision: 2 }), { short: 'v2', spoken: 'Version 2 live' })
  assert.deepEqual(liveRevision({ state: 'draft', published_revision: 3 }), { short: 'v3', spoken: 'Version 3 live' })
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

test('videos upload over TUS with the presigned credentials by the client asset id, skip completion and join the draft as processing', async () => {
  let failTransfer = true
  const headers = { AuthorizationSignature: 'sig', AuthorizationExpire: '1798761600', VideoId: 'vid', LibraryId: 'lib' }
  const sent: { url: string; headers: Record<string, string>; assetId: string; mime: string | null }[] = []
  const released: string[] = []
  const { deps, calls } = port((method) => {
    if (method === 'GET') return { ok: true, value: detail() }
    if (method === 'PATCH') return { ok: true, value: { id: 'l1', version: 4 } }
    return { ok: true, value: { asset_id: 'x', kind: 'video', upload: { method: 'TUS', url: 'https://video.example/tusupload', headers, expires_at: '2027-01-01T00:00:00Z' } } }
  })
  const media = {
    upload: async () => { throw new Error('documents only') },
    uploadVideo: async (target: { url: string; headers: Readonly<Record<string, string>>; assetId: string }, file: { mimeType: string | null }) => {
      sent.push({ url: target.url, headers: { ...target.headers }, assetId: target.assetId, mime: file.mimeType })
      if (failTransfer) { failTransfer = false; throw new Error('offline') }
    },
    release: (f: { uri: string }) => void released.push(f.uri),
  }
  const model = new LessonModel(context, 'l1', deps, media)
  await model.load()
  assert.equal(model.canUploadVideo, true)
  await model.uploadVideo({ uri: 'file:///cache/intro.mov', name: 'Intro.mov', mimeType: null, bytes: 10_000 })
  assert.equal(model.uploads[0]!.state, 'failed')
  const assetId = model.uploads[0]!.assetId
  model.retryUpload(assetId)
  await tick(); await tick(); await tick()
  assert.equal(model.uploads.length, 0)
  const starts = calls.filter((c) => c.path.endsWith('/uploads'))
  assert.deepEqual(starts.map((c) => c.body), [0, 1].map(() => ({ asset_id: assetId, kind: 'video', name: 'Intro.mov', mime: 'video/mp4', size: 10_000 })))
  assert.deepEqual(sent, [0, 1].map(() => ({ url: 'https://video.example/tusupload', headers, assetId, mime: 'video/mp4' })))
  // No document completion for videos: the server synchronizes processing.
  assert.ok(!calls.some((c) => c.method === 'POST' && c.path.endsWith(`/assets/${assetId}`)))
  assert.equal(model.detail!.assets.find((a) => a.id === assetId)!.status, 'processing')
  assert.ok(model.draft!.items.some((i) => i.asset_id === assetId && i.kind === 'explanation' && i.title === 'Intro'))
  assert.deepEqual(released, ['file:///cache/intro.mov'])
  model.dispose()
})

test('a video the provider already has is not sent again; non-videos and oversized files are refused before any request', async () => {
  const { deps, calls } = port((method, path) => {
    if (method === 'GET' && path.includes('/assets/')) return { ok: true, value: { id: path.split('/').at(-1), status: 'ready' } }
    if (method === 'GET') return { ok: true, value: detail() }
    return { ok: true, value: { asset_id: 'x', kind: 'video', upload: null } }
  })
  let sends = 0
  const model = new LessonModel(context, 'l1', deps, { upload: async () => {}, uploadVideo: async () => { sends++ }, release: () => {} })
  await model.load()
  await model.uploadVideo({ uri: 'file:///cache/a.mp4', name: 'A.mp4', mimeType: 'video/mp4', bytes: 5 }, 'a')
  assert.equal(sends, 0)
  assert.equal(model.uploads.length, 0)
  // No credentials means the provider already has the bytes: its real state is read instead of assuming processing.
  await tick()
  assert.ok(calls.some((c) => c.method === 'GET' && c.path.endsWith('/assets/a')))
  assert.equal(model.detail!.assets.find((a) => a.id === 'a')!.status, 'ready')
  const before = calls.length
  await model.uploadVideo({ uri: 'file:///cache/b.pdf', name: 'B.pdf', mimeType: 'application/pdf', bytes: 5 })
  await model.uploadVideo({ uri: 'file:///cache/c.mp4', name: 'C.mp4', mimeType: 'video/mp4', bytes: 3 * 1024 ** 3 })
  assert.equal(calls.length, before)
  await model.uploadVideo({ uri: 'file:///cache/d.mp4', name: 'D.mp4', mimeType: '', bytes: 5 })
  assert.equal(calls.length, before)
  assert.deepEqual(model.uploads.map((u) => u.message), ['Choose a video file.', 'Choose a video up to 2 GB.', 'Choose a video file.'])
  // Without a video transport (no library picker) the editor offers no video upload.
  const plain = new LessonModel(context, 'l1', deps, { upload: async () => {}, release: () => {} })
  await plain.load()
  assert.equal(plain.canUploadVideo, false)
  model.dispose(); plain.dispose()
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

test('saves are serialized: an edit made during a save is saved next, and saveNow waits for both', async () => {
  let version = 3
  const sent: string[] = []
  let release: (() => void) | null = null
  const { deps } = port(() => ({ ok: true, value: detail({ version }) }))
  deps.api.patch = async <T,>(_p: string, body: unknown) => {
    sent.push((body as { document: { title: string } }).document.title)
    if (sent.length === 1) await new Promise<void>((r) => { release = r })
    version += 1
    return { ok: true, value: { id: 'l1', version } } as Result<T>
  }
  const model = new LessonModel(context, 'l1', deps)
  await model.load()
  model.setTitle('First')
  const first = model.saveNow()
  await tick()
  model.setTitle('Second')
  const done = model.saveNow() // Done while the first save is in flight
  release!()
  assert.equal(await done, true)
  assert.equal(await first, false) // the first returned with newer edits still unsaved
  assert.deepEqual(sent, ['First', 'Second'])
  assert.equal(model.dirty, false)
  assert.equal(model.detail?.version, 5)
  model.dispose()
})

test('an empty access-day count is invalid, not ignored; a reload restores the stored value', async () => {
  const { deps, calls } = port(() => ({ ok: true, value: detail() }))
  const model = new LessonModel(context, 'l1', deps)
  await model.load()
  model.setAccessDays(0)
  assert.equal(await model.saveNow(), false)
  assert.equal(model.save.kind, 'invalid')
  assert.equal(calls.filter((c) => c.method === 'PATCH').length, 0)
  await model.reload()
  assert.equal(model.draft?.access_days, 7)
  model.dispose()
})

test('repeating an unanswered schedule reuses its key; a cancel that lost the race says what happened', async () => {
  let drop = true
  let cancelState = 'published'
  const manager = { ...actions, publish: true, schedule: true }
  const { deps, calls } = port((method, path, body) => {
    if (method === 'GET' && path.endsWith('/publication')) return { ok: true, value: { schedule: { generation: 2, state: 'pending', scheduled_for: '2026-12-20T16:00:00Z', next_attempt_at: null, reason: null }, candidate: null } }
    if (method === 'GET') return { ok: true, value: detail({ actions: manager }) }
    if ((body as { action?: string }).action === 'schedule' && drop) { drop = false; return { ok: false, error: { kind: 'network' } } }
    if ((body as { action?: string }).action === 'cancel') return { ok: true, value: { state: cancelState, generation: 2, scheduled_for: 'x' } }
    return { ok: true, value: { state: 'pending', generation: 3, scheduled_for: 'x' } }
  })
  const model = new LessonModel(context, 'l1', deps)
  await model.load()
  await model.loadPublication()
  assert.equal((await model.schedulePublication('2026-12-21', '18:00'))?.ok, false)
  assert.equal((await model.schedulePublication('2026-12-21', '18:00'))?.ok, true)
  const schedules = calls.filter((c) => (c.body as { action?: string } | undefined)?.action === 'schedule')
  assert.equal(schedules[0]!.key, schedules[1]!.key)
  assert.equal((schedules[0]!.body as { generation: number }).generation, 2)
  assert.deepEqual(await model.cancelPublication(), { ok: false, message: 'This schedule had already published.', uncertain: false, conflict: false })
  cancelState = 'cancelled'
  assert.deepEqual(await model.cancelPublication(), { ok: true })
  model.dispose()
})

test('the catalog rereads only after a change, and drops a lesson whose access ended', async () => {
  let loads = 0
  const { deps } = port((_m, path) => {
    if (path.includes('/lessons/')) return { ok: false, error: { kind: 'forbidden' } }
    loads++
    return { ok: true, value: { years: [], academic_year: null, manager: false, programs: [], sections: [], lessons: [row('l1'), row('l2')] } }
  })
  const catalog = new CatalogModel(context, deps)
  await catalog.load()
  await catalog.refreshIfStale()
  assert.equal(loads, 1)
  const model = new LessonModel(context, 'l1', deps, null, { onChanged: () => catalog.markStale(), onLost: (id) => catalog.evict(id) })
  await model.load()
  assert.deepEqual(catalog.catalog?.lessons.map((l) => l.id), ['l2'])
  catalog.markStale()
  await catalog.refreshIfStale()
  assert.equal(loads, 2)
  // A read that answers after eviction doesn't bring it back.
  assert.deepEqual(catalog.catalog?.lessons.map((l) => l.id), ['l2'])
})

test('only the newest history read commits', async () => {
  const answers: ((v: Result<unknown>) => void)[] = []
  const { deps } = port(() => ({ ok: true, value: detail() }))
  const model = new LessonModel(context, 'l1', deps)
  await model.load()
  deps.api.get = <T,>() => new Promise<Result<T>>((r) => answers.push(r as (v: Result<unknown>) => void))
  const older = model.loadHistory()
  const newer = model.loadHistory()
  answers[1]!({ ok: true, value: { drafts: [], revisions: [{ revision: 2, at: 'x', by: null, saved_at: null, title: 'new' }] } })
  await newer
  answers[0]!({ ok: true, value: { drafts: [], revisions: [{ revision: 1, at: 'x', by: null, saved_at: null, title: 'old' }] } })
  await older
  assert.equal(model.history?.revisions[0]!.revision, 2)
  model.dispose()
})

test('a refused document is released before dismissal and cannot retry', async () => {
  const released: string[] = []
  const { deps } = port((method) => (method === 'GET' ? { ok: true, value: detail() } : { ok: false, error: { kind: 'rejected', failure: { status: 422, code: 'CONTENT_REJECTED', message: 'Choose a supported document up to 25 MB.' } } }))
  const model = new LessonModel(context, 'l1', deps, { upload: async () => {}, release: (f) => void released.push(f.uri) })
  await model.load()
  await model.uploadDocument({ uri: 'file:///cache/big.zip', name: 'big.zip', mimeType: 'application/zip', bytes: 1 })
  assert.equal(model.uploads[0]!.message, 'Choose a supported document up to 25 MB.')
  assert.deepEqual(released, ['file:///cache/big.zip'])
  assert.equal(model.canRetryUpload(model.uploads[0]!.assetId), false)
  model.dismissUpload(model.uploads[0]!.assetId)
  assert.equal(model.uploads.length, 0)
  assert.deepEqual(released, ['file:///cache/big.zip'])
  model.dispose()
})

test('an upload answered with the other kind of target fails without sending and needs a new pick', async () => {
  const { deps } = port((method) => {
    if (method === 'GET') return { ok: true, value: detail() }
    return { ok: true, value: { asset_id: 'x', kind: 'video', upload: { method: 'PUT', url: 'https://direct-uploads.example/v' } } }
  })
  let sends = 0
  const released: string[] = []
  const model = new LessonModel(context, 'l1', deps, { upload: async () => { sends++ }, uploadVideo: async () => { sends++ }, release: (f) => void released.push(f.uri) })
  await model.load()
  await model.uploadVideo({ uri: 'file:///cache/a.mp4', name: 'A.mp4', mimeType: 'video/mp4', bytes: 5 }, 'a')
  assert.equal(sends, 0)
  assert.deepEqual(model.uploads.map((u) => [u.state, u.message]), [['failed', "Couldn't start the upload."]])
  assert.equal(model.canRetryUpload('a'), false)
  assert.deepEqual(released, ['file:///cache/a.mp4'])
  model.dispose()

  // A document answered with TUS credentials is just as unusable.
  const tus = port((method) => ({ ok: true, value: method === 'GET' ? detail() : { upload: { method: 'TUS', url: 'https://video.bunnycdn.com/tusupload', headers: tusHeaders } } }))
  const docs: string[] = []
  const doc = new LessonModel(context, 'l1', tus.deps, { upload: async () => { sends++ }, release: (f) => void docs.push(f.uri) })
  await doc.load()
  await doc.uploadDocument({ uri: 'file:///cache/n.pdf', name: 'n.pdf', mimeType: 'application/pdf', bytes: 5 }, 'n')
  assert.equal(sends, 0)
  assert.equal(doc.canRetryUpload('n'), false)
  assert.deepEqual(docs, ['file:///cache/n.pdf'])
  doc.dispose()
})

test('a picked video that can no longer be read as chosen is released and must be chosen again', async () => {
  const { deps } = port((method) => ({ ok: true, value: method === 'GET' ? detail() : { upload: { method: 'TUS', url: 'https://video.bunnycdn.com/tusupload', headers: tusHeaders } } }))
  const released: string[] = []
  let sends = 0
  const model = new LessonModel(context, 'l1', deps, {
    upload: async () => {}, release: (f) => void released.push(f.uri),
    uploadVideo: async (_t, _f, _s, transfer) => {
      sends++
      transfer.onPoint({ location: 'https://video.bunnycdn.com/tusupload/u1', offset: 0, videoId: 'vid', libraryId: 'lib' })
      throw new TusRefused('file')
    },
  })
  await model.load()
  await model.uploadVideo({ uri: 'file:///cache/clip.mp4', name: 'Clip.mp4', mimeType: 'video/mp4', bytes: 100 }, 'clip')
  assert.deepEqual(model.uploads.map((u) => [u.state, u.message]), [['failed', 'Choose the video again.']])
  assert.equal(model.canRetryUpload('clip'), false)
  model.retryUpload('clip')
  await tick()
  assert.equal(sends, 1)
  assert.deepEqual(released, ['file:///cache/clip.mp4'])
  model.dispose()
  assert.equal(released.length, 1)
})

test('invalid video picks release immediately and cannot be retried', async () => {
  const { deps, calls } = port(() => ({ ok: true, value: detail() }))
  const released: string[] = []
  const model = new LessonModel(context, 'l1', deps, {
    upload: async () => {}, uploadVideo: async () => {}, release: (file) => void released.push(file.uri),
  })
  await model.load()
  for (const bytes of [0, -1, 2 * 1024 ** 3 + 1]) {
    const uri = 'file:///cache/' + bytes
    await model.uploadVideo({ uri, name: 'clip.mp4', mimeType: 'video/mp4', bytes }, uri)
    assert.equal(model.canRetryUpload(uri), false)
    model.retryUpload(uri)
    assert.equal(released.at(-1), uri)
    model.dismissUpload(uri)
  }
  model.dispose()
  assert.equal(released.length, 3)
  assert.equal(calls.length, 1)
})

test('reloading cancels an active video and ignores late completion', async () => {
  const headers = { AuthorizationSignature: 'sig', AuthorizationExpire: '1798761600', VideoId: 'vid', LibraryId: 'lib' }
  const { deps } = port((method) => ({ ok: true, value: method === 'GET' ? detail() : { upload: { method: 'TUS', url: 'https://video.bunnycdn.com/tusupload', headers } } }))
  const released: string[] = []
  let finish!: () => void
  let signal!: AbortSignal
  const model = new LessonModel(context, 'l1', deps, {
    upload: async () => {}, release: (file) => void released.push(file.uri),
    uploadVideo: async (_url, _file, active) => {
      signal = active
      await new Promise<void>((resolve) => { finish = resolve })
    },
  })
  await model.load()
  const pending = model.uploadVideo({ uri: 'file:///cache/clip', name: 'clip.mp4', mimeType: 'video/mp4', bytes: 42 }, 'clip')
  await tick()
  await model.reload()
  assert.equal(signal.aborted, true)
  assert.deepEqual(model.uploads, [])
  assert.equal(model.canRetryUpload('clip'), false)
  finish()
  await pending
  assert.deepEqual(model.draft, detail().draft)
  model.dispose()
  assert.deepEqual(released, ['file:///cache/clip'])
})

test('coupon suggestions follow the web: revision words in English and Arabic, never replacing a matching choice', () => {
  const types = [{ id: 'reg', name: 'Regular' }, { id: 'rev', name: 'Revision' }, { id: 'rv2', name: 'مراجعة نهائية' }]
  assert.equal(isRevision('Final revision: vectors'), true)
  assert.equal(isRevision('مراجعة الوحدة الأولى'), true)
  assert.equal(isRevision('ملخص الدرس'), true)
  assert.equal(isRevision('Vectors'), false)
  assert.equal(suggestCoupon('Final revision: vectors', 'reg', types)?.id, 'rev')
  assert.equal(suggestCoupon('Final revision: vectors', 'rev', types), null)
  assert.equal(suggestCoupon('Vectors', 'rev', types)?.id, 'reg')
  assert.equal(suggestCoupon('Vectors', null, types), null)
  assert.equal(suggestCoupon('مراجعة نهائية للمنهج', null, types)?.id, 'rv2')
  assert.equal(suggestCoupon('ab', 'reg', types), null)
})

test('prerequisites: a lesson requires activation, an assessment adds submission, removing the lesson removes its assessments', () => {
  let list = togglePrerequisite([], { lesson_id: 'L1', kind: 'exam', assessment_id: 'E1' })
  assert.deepEqual(list, [{ lesson_id: 'L1', kind: 'access' }, { lesson_id: 'L1', kind: 'exam', assessment_id: 'E1' }])
  list = togglePrerequisite(list, { lesson_id: 'L2', kind: 'access' })
  list = togglePrerequisite(list, { lesson_id: 'L1', kind: 'assignment', assessment_id: 'A1' })
  assert.deepEqual(prerequisiteGroups(list).map((g) => [g.lessonId, g.access, g.assessments.map((a) => a.assessment_id)]), [['L1', true, ['E1', 'A1']], ['L2', true, []]])
  // Unchecking one assessment keeps the lesson; unchecking the lesson drops its assessments.
  list = togglePrerequisite(list, { lesson_id: 'L1', kind: 'exam', assessment_id: 'E1' })
  assert.deepEqual(list.filter((p) => p.lesson_id === 'L1').map((p) => p.kind), ['access', 'assignment'])
  list = togglePrerequisite(list, { lesson_id: 'L1', kind: 'access' })
  assert.deepEqual(list, [{ lesson_id: 'L2', kind: 'access' }])
})

test('lesson settings load their choices for the current lesson and save with the draft (type cleared without its key)', async () => {
  let current = true
  const options = { coupon_types: [{ id: 'reg', name: 'Regular' }], lesson_types: [{ id: 't1', name: 'Revision', retired: false }], lessons: [{ id: 'L2', title: 'Vectors', assessments: null }] }
  const { api, calls } = port((method, path) => {
    if (method === 'GET' && path.endsWith('/requirement-options')) return { ok: true, value: options }
    if (method === 'GET') return { ok: true, value: detail({ draft: { ...detail().draft, type_id: 't1' } }) }
    return { ok: true, value: { id: 'l1', version: 4 } }
  })
  const model = new LessonModel(context, 'l1', { api, isCurrent: () => current, owner })
  await model.load()
  await model.loadRequirements()
  assert.equal(calls.at(-1)!.path, 'api/v1/academies/a/lessons/l1/requirement-options')
  assert.deepEqual(model.requirements, options)
  model.setCouponType('reg')
  model.setLessonType(null)
  model.setPrerequisites([{ lesson_id: 'L2', kind: 'access' }])
  assert.equal(await model.saveNow(), true)
  const document = (calls.find((c) => c.method === 'PATCH')!.body as { document: Record<string, unknown> }).document
  assert.equal(document.coupon_type_id, 'reg')
  assert.equal('type_id' in document, false)
  assert.deepEqual(document.prerequisites, [{ lesson_id: 'L2', kind: 'access' }])
  // A failed read keeps the last choices; an answer for another academy selection never commits.
  current = false
  const before = model.requirements
  await model.loadRequirements()
  assert.equal(model.requirements, before)
  model.dispose()
})

test('a refused settings read shows its message and stays retryable', async () => {
  const { api } = port((method, path) => (path.endsWith('/requirement-options')
    ? { ok: false, error: { kind: 'rejected', failure: { status: 500, code: 'INTERNAL', message: 'Try again.' } } }
    : { ok: true, value: detail() }))
  const model = new LessonModel(context, 'l1', { api, isCurrent: () => true, owner })
  await model.load()
  await model.loadRequirements()
  assert.equal(model.requirementsState.kind, 'failed')
  assert.equal(model.requirements, null)
  model.dispose()
})

test('a definitive video provider refusal releases the clip without retrying', async () => {
  const { deps, calls } = port((method) => method === 'GET' ? { ok: true, value: detail() } : {
    ok: false, error: { kind: 'rejected', failure: { status: 422, code: 'CONTENT_REJECTED', message: 'Video uploads are unavailable.' } },
  })
  const released: string[] = []
  const model = new LessonModel(context, 'l1', deps, {
    upload: async () => {}, uploadVideo: async () => assert.fail('Unexpected transfer'), release: (file) => void released.push(file.uri),
  })
  await model.load()
  await model.uploadVideo({ uri: 'file:///cache/clip', name: 'clip.mp4', mimeType: 'video/mp4', bytes: 42 }, 'clip')
  assert.equal(model.uploads[0]?.message, 'Video uploads are unavailable.')
  assert.equal(model.canRetryUpload('clip'), false)
  model.retryUpload('clip')
  assert.equal(calls.length, 2)
  assert.deepEqual(released, ['file:///cache/clip'])
  model.dispose()
  assert.equal(released.length, 1)
})

test('lesson upload refusals release the picker copy while transient failures keep it for retry', async () => {
  const cases: [APIError, boolean][] = [
    [{ kind: 'forbidden' }, false],
    [{ kind: 'rejected', failure: { status: 409, code: 'YEAR_CLOSED', message: 'Closed' } }, false],
    [{ kind: 'rejected', failure: { status: 409, code: 'CONTENT_ARCHIVED', message: 'Archived' } }, false],
    [{ kind: 'rejected', failure: { status: 429, code: 'THROTTLED', message: 'Wait' } }, true],
    [{ kind: 'rejected', failure: { status: 500, code: 'INTERNAL', message: 'Retry' } }, true],
  ]
  for (const [error, retry] of cases) {
    const { deps } = port((method) => method === 'GET' ? { ok: true, value: detail() } : { ok: false, error })
    const released: string[] = []
    const model = new LessonModel(context, 'l1', deps, { upload: async () => {}, release: (file) => void released.push(file.uri) })
    await model.load()
    await model.uploadDocument({ uri: 'file:///cache/doc', name: 'doc.pdf', mimeType: 'application/pdf', bytes: 42 }, 'doc')
    assert.equal(model.canRetryUpload('doc'), retry)
    assert.equal(released.length, retry ? 0 : 1)
    model.dispose()
    assert.equal(released.length, 1)
  }
})


test('a malformed TUS target is refused before any transfer and cannot be retried', async () => {
  const targets: unknown[] = [
    { method: 'TUS', url: 'http://video.bunnycdn.com/tusupload', headers: tusHeaders },
    { method: 'TUS', url: '//video.bunnycdn.com/tusupload', headers: tusHeaders },
    { method: 'TUS', url: 'tusupload', headers: tusHeaders },
    { method: 'TUS', url: 'https://video.bunnycdn.com/tusupload', headers: { ...tusHeaders, VideoId: '' } },
    { method: 'TUS', url: 'https://video.bunnycdn.com/tusupload', headers: { ...tusHeaders, LibraryId: undefined } },
    { method: 'TUS', url: 'https://video.bunnycdn.com/tusupload', headers: { ...tusHeaders, AuthorizationSignature: '  ' } },
    { method: 'TUS', url: 'https://video.bunnycdn.com/tusupload', headers: { ...tusHeaders, AuthorizationExpire: 'x\r\nInjected: 1' } },
    { method: 'TUS', url: 'https://video.bunnycdn.com/tusupload' },
  ]
  for (const upload of targets) {
    const { deps } = port((method) => ({ ok: true, value: method === 'GET' ? detail() : { upload } }))
    let sends = 0
    const released: string[] = []
    const model = new LessonModel(context, 'l1', deps, { upload: async () => { sends++ }, uploadVideo: async () => { sends++ }, release: (f) => void released.push(f.uri) })
    await model.load()
    await model.uploadVideo({ uri: 'file:///cache/a.mp4', name: 'A.mp4', mimeType: 'video/mp4', bytes: 5 }, 'a')
    assert.equal(sends, 0)
    assert.deepEqual(model.uploads.map((u) => [u.state, u.message]), [['failed', "Couldn't start the upload."]])
    assert.equal(model.canRetryUpload('a'), false)
    assert.deepEqual(released, ['file:///cache/a.mp4'])
    model.dispose()
  }
})

test('a retried video continues from the acknowledged TUS offset; success, dismissal and refusal forget it', async () => {
  const { deps } = port((method) => ({ ok: true, value: method === 'GET' ? detail() : { upload: { method: 'TUS', url: 'https://video.bunnycdn.com/tusupload', headers: tusHeaders, expires_at: '2027-01-01T00:00:00Z' } } }))
  const seen: unknown[] = []
  let outcome: 'fail' | 'refuse' | 'ok' = 'fail'
  const model = new LessonModel(context, 'l1', deps, {
    upload: async () => {}, release: () => {},
    uploadVideo: async (target, _file, _signal, transfer) => {
      seen.push(transfer.resume)
      assert.equal(target.expiresAt, Date.parse('2027-01-01T00:00:00Z'))
      if (outcome === 'ok') return
      if (outcome === 'refuse') { transfer.onPoint(null); throw new Error('refused') }
      transfer.onPoint({ location: 'https://video.bunnycdn.com/tusupload/u1', offset: 52_428_800, videoId: 'vid', libraryId: 'lib' })
      throw new Error('offline')
    },
  })
  await model.load()
  const file = { uri: 'file:///cache/big.mp4', name: 'Big.mp4', mimeType: 'video/mp4', bytes: 100_000_000 }
  await model.uploadVideo(file, 'big')
  model.retryUpload('big')
  await tick(); await tick()
  assert.deepEqual(seen, [null, { location: 'https://video.bunnycdn.com/tusupload/u1', offset: 52_428_800, videoId: 'vid', libraryId: 'lib' }])
  outcome = 'refuse'
  model.retryUpload('big')
  await tick(); await tick()
  outcome = 'ok'
  model.retryUpload('big')
  await tick(); await tick()
  assert.equal(seen.at(-1), null, 'a refusal forgets the upload')
  assert.equal(model.uploads.length, 0)
  // A later upload with the same id starts without a remembered location after success.
  outcome = 'fail'
  await model.uploadVideo(file, 'big')
  assert.equal(seen.at(-1), null)
  // Dismissing forgets it too.
  model.dismissUpload('big')
  outcome = 'ok'
  await model.uploadVideo(file, 'big')
  assert.equal(seen.at(-1), null)
  model.dispose()
})

test('a TUS credential refresh asks the server again for the same asset id; late progress after cancel is ignored', async () => {
  let answer: unknown = { method: 'TUS', url: 'https://video.bunnycdn.com/tusupload', headers: tusHeaders, expires_at: '2027-01-01T00:00:00Z' }
  const { deps, calls } = port((method) => ({ ok: true, value: method === 'GET' ? detail() : { upload: answer } }))
  let transfer!: Parameters<NonNullable<import('./models.ts').LessonMedia['uploadVideo']>>[3]
  let finish!: () => void
  const model = new LessonModel(context, 'l1', deps, {
    upload: async () => {}, release: () => {},
    uploadVideo: async (_target, _file, _signal, active) => {
      transfer = active
      await new Promise<void>((resolve) => { finish = resolve })
    },
  })
  await model.load()
  const pending = model.uploadVideo({ uri: 'file:///cache/v.mp4', name: 'V.mp4', mimeType: 'video/mp4', bytes: 10 }, 'v')
  await tick()
  answer = { ...(answer as object), headers: { ...tusHeaders, AuthorizationSignature: 'sig2' } }
  const fresh = await transfer.refresh()
  assert.ok(fresh && fresh !== 'complete' && fresh !== 'refused')
  assert.equal(fresh.headers.AuthorizationSignature, 'sig2')
  answer = null
  assert.equal(await transfer.refresh(), 'complete')
  const starts = calls.filter((c) => c.path.endsWith('/uploads'))
  assert.equal(starts.length, 3)
  assert.ok(starts.every((c) => (c.body as { asset_id: string }).asset_id === 'v'))
  model.dismissUpload('v')
  transfer.onPoint({ location: 'https://video.bunnycdn.com/tusupload/late', offset: 5, videoId: 'vid', libraryId: 'lib' })
  assert.equal(await transfer.refresh(), null)
  assert.equal(calls.filter((c) => c.path.endsWith('/uploads')).length, 3)
  finish()
  await pending
  model.dispose()
})

test('a closed academic year shows the content message, and an asset reread keeps the known duration', async () => {
  const { deps } = port((method, path) => {
    if (method === 'GET' && path.includes('/assets/')) return { ok: true, value: { id: 'as1', status: 'processing' } }
    if (method === 'GET') return { ok: true, value: detail() }
    return { ok: false, error: { kind: 'rejected', failure: { status: 409, code: 'YEAR_CLOSED', message: 'This academic year is closed. Attendance is read-only.' } } }
  })
  const model = new LessonModel(context, 'l1', deps, { upload: async () => {}, uploadVideo: async () => {}, release: () => {} })
  await model.load()
  await model.uploadVideo({ uri: 'file:///cache/v.mp4', name: 'V.mp4', mimeType: 'video/mp4', bytes: 10 }, 'v')
  assert.equal(model.uploads[0]?.message, 'This academic year is closed. Its content is read-only.')
  await model.refreshAsset('as1')
  const asset = model.detail!.assets.find((a) => a.id === 'as1')!
  assert.deepEqual([asset.status, asset.duration_seconds], ['processing', 120])
  model.dispose()
})

test('a refresh answered with no credentials mid-upload rereads the asset at once', async () => {
  const tus = { method: 'TUS', url: 'https://video.bunnycdn.com/tusupload', headers: tusHeaders, expires_at: '2027-01-01T00:00:00Z' }
  let starts = 0
  const { deps, calls } = port((method, path) => {
    if (method === 'GET' && path.includes('/assets/')) return { ok: true, value: { id: 'v', status: 'ready' } }
    if (method === 'GET') return { ok: true, value: detail() }
    return { ok: true, value: { upload: starts++ === 0 ? tus : null } }
  })
  const model = new LessonModel(context, 'l1', deps, {
    upload: async () => {}, release: () => {},
    uploadVideo: async (_target, _file, _signal, transfer) => { assert.equal(await transfer.refresh(), 'complete') },
  })
  await model.load()
  await model.uploadVideo({ uri: 'file:///cache/v.mp4', name: 'V.mp4', mimeType: 'video/mp4', bytes: 10 }, 'v')
  await tick()
  assert.ok(calls.some((c) => c.method === 'GET' && c.path.endsWith('/assets/v')), 'asset reread without waiting for the poll')
  assert.equal(model.detail!.assets.find((a) => a.id === 'v')?.status, 'ready')
  model.dispose()
})

test('a definitive refresh refusal fails the upload with its message; an uncertain one lets the transport retry', async () => {
  const tus = { method: 'TUS', url: 'https://video.bunnycdn.com/tusupload', headers: tusHeaders, expires_at: '2027-01-01T00:00:00Z' }
  const cases: [Result<unknown>, 'refused' | null, boolean][] = [
    [{ ok: false, error: { kind: 'rejected', failure: { status: 409, code: 'CONTENT_ARCHIVED', message: 'This lesson is archived.' } } }, 'refused', false],
    [{ ok: false, error: { kind: 'forbidden' } }, 'refused', false],
    [{ ok: true, value: { upload: { method: 'PUT', url: 'https://storage.example/x' } } }, 'refused', false],
    [{ ok: true, value: { upload: { ...tus, url: 'http://video.bunnycdn.com/tusupload' } } }, 'refused', false],
    [{ ok: false, error: { kind: 'network' } }, null, true],
    [{ ok: false, error: { kind: 'rejected', failure: { status: 503, code: 'UNAVAILABLE', message: 'Later' } } }, null, true],
  ]
  for (const [again, expected, retryable] of cases) {
    let starts = 0
    const { deps } = port((method) => method === 'GET' ? { ok: true, value: detail() } : starts++ === 0 ? { ok: true, value: { upload: tus } } : again)
    const released: string[] = []
    const model = new LessonModel(context, 'l1', deps, {
      upload: async () => {}, release: (f) => void released.push(f.uri),
      uploadVideo: async (_target, _file, _signal, transfer) => {
        const answer = await transfer.refresh()
        assert.equal(answer, expected, JSON.stringify(again))
        throw new Error('stopped')
      },
    })
    await model.load()
    await model.uploadVideo({ uri: 'file:///cache/v.mp4', name: 'V.mp4', mimeType: 'video/mp4', bytes: 10 }, 'v')
    assert.equal(model.uploads[0]?.state, 'failed')
    assert.equal(model.canRetryUpload('v'), retryable, JSON.stringify(again))
    assert.equal(released.length, retryable ? 0 : 1, JSON.stringify(again))
    if (!again.ok && again.error.kind === 'rejected' && again.error.failure.status === 409) assert.equal(model.uploads[0]?.message, 'This lesson is archived.')
    if (again.ok) assert.equal(model.uploads[0]?.message, "Couldn't start the upload.")
    if (retryable) assert.equal(model.uploads[0]?.message, "The upload didn't finish. Retry it.")
    model.dispose()
  }
})

test('lesson stats count videos and assessments and total known video runtime', () => {
  const items = [
    { id: '1', kind: 'explanation', title: 'A', asset_id: 'a' },
    { id: '2', kind: 'document', title: 'Notes', attached: true },
    { id: '3', kind: 'explanation', title: 'B', asset_id: 'b' },
    { id: '4', kind: 'assessment', title: 'Quiz', assessment_kind: 'exam', assessment_id: 'q' },
  ] as const
  const assets = new Map([['a', { duration_seconds: 1128 }], ['b', { duration_seconds: null }]])
  assert.deepEqual(lessonStats(items as never, assets), { videos: 2, runtime: '19 min', assessments: 1 })
  assert.equal(runtimeLabel(0), null)
  assert.equal(runtimeLabel(20), '<1 min')
  assert.equal(runtimeLabel(3600), '1 h')
  assert.equal(runtimeLabel(3900), '1 h 5 min')
})

test('a lesson program shows its grade, and its track only when it has one', () => {
  assert.deepEqual(programParts({ label: 'Third Preparatory · All tracks', track_id: null }), { level: 'Third Preparatory', track: null })
  assert.deepEqual(programParts({ label: 'Second Secondary · Science', track_id: 't' }), { level: 'Second Secondary', track: 'Science' })
  assert.deepEqual(programParts({ label: 'Third Preparatory', track_id: null }), { level: 'Third Preparatory', track: null })
})

test('Edit never stacks a second editor for the same lesson', () => {
  const nav = new LearningNavigator()
  nav.push({ kind: 'lesson', lessonId: 'a', title: 'A' })
  nav.push({ kind: 'editor', lessonId: 'a' })
  nav.push({ kind: 'editor', lessonId: 'a' })
  assert.deepEqual(nav.path.map((r) => r.kind), ['lesson', 'editor'])
})

test('history times and authors read as on the web', () => {
  const now = new Date('2026-12-26T12:00:00Z')
  const plain = (iso: string) => `day ${iso.slice(0, 10)}`
  assert.equal(historyWhen('2026-12-26T08:00:00Z', now, 'Africa/Cairo', plain), 'Today, 10:00 AM')
  assert.equal(historyWhen('2026-12-25T08:00:00Z', now, 'Africa/Cairo', plain), 'Yesterday, 10:00 AM')
  assert.equal(historyWhen('2026-12-01T08:00:00Z', now, 'Africa/Cairo', plain), 'day 2026-12-01')
  assert.equal(timeAgo('2026-12-26T11:59:30Z', now), 'just now')
  assert.equal(timeAgo('2026-12-26T11:00:00Z', now), '1 hour ago')
  assert.equal(timeAgo('2026-12-23T12:00:00Z', now), '3 days ago')
  assert.equal(authorNames(['Mona Adel', 'Omar Said']), 'Mona, Omar')
  assert.equal(authorNames(['Mona Adel', 'Omar Said', 'Ali K']), 'Mona, 2 others')
})
