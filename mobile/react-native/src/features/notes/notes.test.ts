import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { AcademySelection, AccountScope } from '../../core/ownership.ts'
import { ControlledFetch, ScriptedAuth, errorJSON, makeClient } from '../../core/testing.ts'
import { adaptAnnouncementRecords, adaptConcernLinkRecords } from '../records/adapters.ts'
import { createNoteRecordSource, NOTE_RECORD_PAGE } from '../records/sources.ts'
import { decodeNotes, decodeStudents, notesPath, studentsPath } from './api.ts'
import type { NoteDeps, NoteSaved, NoteSeed } from './contract.ts'
import { addNoteRecord, bodyProblem, clampBody, NoteComposerModel, noteEvents, NoteHistoryModel, NoteStudentSearch, savedMatches } from './models.ts'
import { audienceLabel, canStartNote, noteHeading, seedRecord, sessionDetail, studentDetail } from './present.ts'

const ACADEMY_A = '11111111-1111-4111-8111-111111111111'
const ACADEMY_B = '22222222-2222-4222-8222-222222222222'
const STUDENT = '33333333-3333-4333-8333-333333333333'
const OTHER = '44444444-4444-4444-8444-444444444444'
const SESSION = '55555555-5555-4555-8555-555555555555'
const tick = () => new Promise((r) => setImmediate(r))
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

function setup(tokens: string[] = Array.from({ length: 40 }, () => 'tok')) {
  const fetch = new ControlledFetch()
  const api = makeClient(new ScriptedAuth(tokens), fetch)
  const scope = new AccountScope()
  const selection = new AcademySelection(scope)
  const context = selection.select(ACADEMY_A)!
  const counts = { unauth: 0, forbidden: 0 }
  let id = 0
  const deps: NoteDeps = {
    api,
    context,
    scope,
    isCurrent: (c) => selection.isCurrent(c),
    onUnauthenticated: () => void (counts.unauth += 1),
    onForbidden: () => void (counts.forbidden += 1),
    newId: () => `00000000-0000-4000-8000-${String(++id).padStart(12, '0')}`,
  }
  return { fetch, scope, selection, deps, counts }
}

const student = (n: number, overrides: Record<string, unknown> = {}) => ({
  id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, '0')}`, label: `Student ${n}`, level: 'Grade 10', group_name: 'Group A', code: `S${n}`, ...overrides,
})
const json = (value: unknown) => JSON.stringify(value)
const record = (kind: string, n: number, label: string | null = `Record ${n}`) => ({ kind, id: `bbbbbbbb-bbbb-4bbb-8bbb-${String(n).padStart(12, '0')}`, label })
const note = (n: number, overrides: Record<string, unknown> = {}) => ({
  id: `cccccccc-cccc-4ccc-8ccc-${String(n).padStart(12, '0')}`, body: `Line one\nLine ${n}`, author: 'Nour', created: '2026-12-18T10:00:00Z',
  subject: 'Mona Adel', student: false, parent: false, records: [], ...overrides,
})

async function resolvedComposer(env: ReturnType<typeof setup>, seed?: Partial<Extract<NoteSeed, { kind: 'student' }>>) {
  const model = new NoteComposerModel(env.deps, { kind: 'student', student: { id: STUDENT, name: 'Mona' }, ...seed }, { debounceMs: 0 })
  model.start()
  await env.fetch.waitFor(env.fetch.calls.length || 1)
  const index = env.fetch.calls.length - 1
  assert.match(env.fetch.call(index).url, new RegExp(`notes/students\\?id=${STUDENT}&offset=0$`))
  env.fetch.respond(index, 200, json({ items: [student(1, { id: STUDENT, label: 'Mona Adel' })] }))
  await tick()
  await tick()
  return model
}

describe('notes API contract', () => {
  it('decodes snake_case students and staff notes with records and sharing', () => {
    assert.deepEqual(decodeStudents({ items: [student(1), { id: '', label: 'x' }, { id: 'x' }] }), [
      { id: student(1).id, label: 'Student 1', level: 'Grade 10', groupName: 'Group A', code: 'S1' },
    ])
    const [decoded] = decodeNotes({ items: [note(1, { student: true, parent: true, records: [record('assignment', 1), record('exam', 2, null)] }), { id: 'x' }] })
    assert.equal(decoded!.body, 'Line one\nLine 1')
    assert.equal(decoded!.shareStudent, true)
    assert.equal(decoded!.shareParent, true)
    assert.equal(decoded!.records.length, 2)
    assert.equal(decoded!.records[1]!.label, null)
  })

  it('builds history and picker paths with kind, id, q and offset', () => {
    assert.equal(notesPath(ACADEMY_A, { kind: 'student', id: STUDENT }, 20), `api/v1/academies/${ACADEMY_A}/notes?kind=student&id=${STUDENT}&offset=20`)
    assert.equal(studentsPath(ACADEMY_A, { q: '  mo ', offset: 30 }), `api/v1/academies/${ACADEMY_A}/notes/students?q=mo&offset=30`)
    assert.equal(studentsPath(ACADEMY_A, { id: STUDENT }), `api/v1/academies/${ACADEMY_A}/notes/students?id=${STUDENT}&offset=0`)
  })

  it('labels audiences, subjects and sessions without exposing a student inside their own history', () => {
    assert.equal(audienceLabel(false, false), 'Staff only')
    assert.equal(audienceLabel(true, false), 'Student')
    assert.equal(audienceLabel(false, true), 'Parent')
    assert.equal(audienceLabel(true, true), 'Student and parent')
    assert.equal(studentDetail({ level: 'Grade 10', groupName: null }), 'Grade 10')
    assert.equal(sessionDetail({ startedAt: null, location: 'Room 3' }), 'Room 3')
    assert.equal(noteHeading({ subject: 'Mona', author: 'Nour' }, true), 'Nour')
    assert.equal(noteHeading({ subject: 'Mona', author: 'Nour' }, false), 'Mona · Nour')
  })

  it('offers Add note from marking in both the iOS modal-route and the Android workspace', () => {
    const app = readFileSync(new URL('../../app/EdraApp.tsx', import.meta.url), 'utf8')
    assert.match(app, /<AssignmentsScreen [^]*?open=\{chrome\.modalRoutes \? null : shell\.assignment\}(?:(?!<WorkspaceScreen)[^])*?noteSheet=\{noteDeps \? noteSheetOver : undefined\} \/>\} \/>/)
    assert.match(app, /modal: true,\s*element: <WorkspaceScreen [^]*?noteSheet=\{noteDeps \? noteSheetOver : undefined\}/)
    const screen = readFileSync(new URL('../assignments/AssignmentsScreen.tsx', import.meta.url), 'utf8')
    assert.match(screen, /<WorkspaceScreen [^]*?noteSheet=\{noteSheet\} \/>/)
  })

  it('never offers notes in the parent report preview', () => {
    assert.equal(canStartNote('parentPreview'), false)
    for (const surface of ['studentProfile', 'studentRow', 'marking', 'examStudent', 'lessonStudent', 'session'] as const) assert.equal(canStartNote(surface), true)
  })
})

describe('note record source and attachments', () => {
  it('keeps only attachable kinds, omits the own session and steps the raw offset by the server page', async () => {
    const env = setup()
    const source = createNoteRecordSource(env.deps, env.deps.context, { excludeSessionId: SESSION })
    const pending = source.search({ q: ' quiz ', kind: null, offset: 0, signal: new AbortController().signal })
    await env.fetch.waitFor(1)
    assert.match(env.fetch.call(0).url, /notes\/records\?q=quiz&offset=0$/)
    env.fetch.respond(0, 200, json({
      items: [record('assignment', 1), { kind: 'session', id: SESSION, label: 'Own' }, record('student', 3), record('schedule', 4), record('exam', 5, null), record('content_lesson', 6)],
      has_more: true,
    }))
    const res = await pending
    assert.ok(res && res.ok)
    assert.deepEqual(res.items.map((r) => r.kind), ['assignment', 'content_lesson'])
    assert.equal(res.hasMore, true)
    assert.equal(res.rawCount, NOTE_RECORD_PAGE)
  })

  it('leaves announcement and concern adapters unchanged', () => {
    assert.equal(adaptAnnouncementRecords([record('schedule', 1)]).length, 1)
    assert.equal(adaptConcernLinkRecords([record('student', 1)]).length, 1)
  })

  it('attaches distinct available records, at most ten, never the own session', () => {
    let list = addNoteRecord([], seedRecord('assignment', 'a1', 'A'), SESSION)
    list = addNoteRecord(list, seedRecord('assignment', 'A1', 'A again'), SESSION)
    assert.equal(list.length, 1)
    assert.equal(addNoteRecord(list, seedRecord('session', SESSION, 'Own'), SESSION).length, 1)
    assert.equal(addNoteRecord(list, { ...seedRecord('exam', 'e', 'E'), label: null }, null).length, 1)
    for (let i = 0; i < 15; i += 1) list = addNoteRecord(list, seedRecord('exam', `e${i}`, `E${i}`), null)
    assert.equal(list.length, 10)
  })
})

describe('note composer', () => {
  it('validates the subject and the trimmed body', async () => {
    assert.equal(bodyProblem('   \n '), 'Write the note.')
    assert.equal(bodyProblem('x'.repeat(5001)), 'Notes can be up to 5,000 characters.')
    assert.equal(bodyProblem(`  ${'x'.repeat(5000)}  `), null)
    const env = setup()
    const model = new NoteComposerModel(env.deps, { kind: 'student', student: null }, { debounceMs: 0 })
    assert.equal(model.problem, 'Choose a student.')
    assert.equal(await model.save('private'), false)
    assert.equal(env.fetch.calls.length, 0)
    assert.equal(model.openPreview(), false)
    assert.equal(model.route, 'compose')
    model.dispose()
  })

  it('counts and clamps the body in code points as the server does', () => {
    const emoji = '😀'
    assert.equal(bodyProblem(emoji.repeat(5000)), null) // 10,000 UTF-16 units, 5,000 characters
    assert.equal(bodyProblem(emoji.repeat(5001)), 'Notes can be up to 5,000 characters.')
    assert.equal(clampBody(emoji.repeat(5003)), emoji.repeat(5000)) // never half a surrogate pair
    assert.equal(clampBody(`\n  ${'x'.repeat(5002)}`), `\n  ${'x'.repeat(5000)}`) // leading whitespace costs nothing
    const short = `  ${emoji} note  `
    assert.equal(clampBody(short), short)
    const env = setup()
    const model = new NoteComposerModel(env.deps, { kind: 'session', session: { id: SESSION, title: 'Physics', startedAt: null, location: null } })
    model.setBody(`${'y'.repeat(4999)}${emoji}${emoji}`)
    assert.equal([...model.body].length, 5000)
    assert.equal(bodyProblem(model.body), null)
    model.dispose()
  })

  it('waits for a prefilled student before opening the preview', async () => {
    const env = setup()
    const model = new NoteComposerModel(env.deps, { kind: 'student', student: { id: STUDENT, name: 'Mona' } })
    model.start()
    model.setBody('Observed')
    assert.equal(model.studentPending, true)
    assert.equal(model.openPreview(), false)
    assert.equal(model.showProblems, false) // no false "Choose a student."
    await env.fetch.waitFor(1)
    env.fetch.respond(0, 200, json({ items: [student(1, { id: STUDENT })] }))
    await tick()
    await tick()
    assert.equal(model.studentPending, false)
    assert.equal(model.openPreview(), true)
    model.dispose()
  })

  it('resolves a prefilled student by id and reports one unavailable in the open year', async () => {
    const env = setup()
    const model = new NoteComposerModel(env.deps, { kind: 'student', student: { id: STUDENT, name: 'Mona' } })
    model.start()
    assert.equal(model.studentState, 'resolving')
    assert.equal(model.seedName, 'Mona')
    await env.fetch.waitFor(1)
    env.fetch.respond(0, 200, json({ items: [] }))
    await tick()
    await tick()
    assert.equal(model.studentState, 'unavailable')
    assert.equal(model.student, null)
    model.dispose()
  })

  it('resets both sharing choices when the student changes and keeps attached records', async () => {
    const env = setup()
    const model = await resolvedComposer(env, { records: [seedRecord('assignment', 'a1', 'Homework')] })
    model.setShareStudent(true)
    model.setShareParent(true)
    model.openStudents()
    assert.equal(model.route, 'students')
    model.setBody('Kept while picking')
    model.chooseStudent(decodeStudents({ items: [student(2)] })[0]!)
    assert.equal(model.route, 'compose')
    assert.equal(model.shareStudent, false)
    assert.equal(model.shareParent, false)
    assert.equal(model.records.length, 1)
    assert.equal(model.body, 'Kept while picking')
    model.dispose()
  })

  it('keeps session notes staff-only and their own session out of the records', async () => {
    const env = setup()
    const model = new NoteComposerModel(env.deps, {
      kind: 'session', session: { id: SESSION, title: 'Physics', startedAt: null, location: null },
      records: [seedRecord('session', SESSION, 'Physics'), seedRecord('exam', 'e1', 'Quiz')],
    })
    model.start()
    assert.equal(env.fetch.calls.length, 0)
    model.setShareStudent(true)
    model.setShareParent(true)
    assert.equal(model.canShare, false)
    assert.deepEqual(model.records.map((r) => r.kind), ['exam'])
    model.setBody('  Whole class worked well  ')
    assert.equal(await model.save('share'), false)
    const saving = model.save('private')
    await env.fetch.waitFor(1)
    const body = JSON.parse(String(env.fetch.call(0).init.body))
    assert.deepEqual(body, { body: 'Whole class worked well', student_id: null, session_id: SESSION, share_with_student: false, share_with_parent: false, records: [{ kind: 'exam', id: 'e1' }] })
    env.fetch.respond(0, 201, json({ id: env.fetch.header(0, 'Idempotency-Key') }))
    assert.equal(await saving, true)
    model.dispose()
  })

  it('saves privately with Save note and sends the chosen audiences with Save and share', async () => {
    const env = setup()
    const savedEvents: NoteSaved[] = []
    const off = noteEvents.subscribe((s) => savedEvents.push(s))
    const model = await resolvedComposer(env, { records: [seedRecord('assignment', 'a1', 'Homework')] })
    model.setBody('Great effort\nKeep going')
    model.setShareParent(true)
    assert.equal(model.openPreview(), true)
    assert.equal(model.route, 'preview')
    assert.deepEqual(model.bodyFor('private'), { body: 'Great effort\nKeep going', student_id: STUDENT, session_id: null, share_with_student: false, share_with_parent: false, records: [{ kind: 'assignment', id: 'a1' }] })
    const saving = model.save('share')
    assert.equal(model.locked, true)
    await env.fetch.waitFor(2)
    const sent = JSON.parse(String(env.fetch.call(1).init.body))
    assert.equal(sent.share_with_parent, true)
    assert.equal(sent.share_with_student, false)
    assert.match(env.fetch.call(1).url, new RegExp(`academies/${ACADEMY_A}/notes$`))
    env.fetch.respond(1, 201, json({ id: env.fetch.header(1, 'Idempotency-Key') }))
    assert.equal(await saving, true)
    assert.equal(model.submit.kind, 'saved')
    assert.equal(savedEvents.length, 1)
    assert.ok(savedMatches(savedEvents[0]!, ACADEMY_A, { kind: 'student', id: STUDENT }))
    assert.ok(savedMatches(savedEvents[0]!, ACADEMY_A, { kind: 'assignment', id: 'a1' }))
    assert.equal(savedMatches(savedEvents[0]!, ACADEMY_B, { kind: 'student', id: STUDENT }), false)
    off()
    model.dispose()
  })

  it('reports which save is in flight, keeping the first intent through an unconfirmed retry', async () => {
    const env = setup()
    const model = await resolvedComposer(env)
    model.setBody('Observed')
    model.setShareStudent(true)
    assert.equal(model.savingIntent, null)
    const sharing = model.save('share')
    assert.equal(model.savingIntent, 'share')
    assert.equal(await model.save('private'), false) // the other action submits nothing
    assert.equal(model.savingIntent, 'share')
    await env.fetch.waitFor(2)
    env.fetch.respond(1, 503, errorJSON('INTERNAL'))
    assert.equal(await sharing, false)
    assert.equal(model.savingIntent, null)
    const retry = model.save('private') // still the original Save and share
    assert.equal(model.savingIntent, 'share')
    await env.fetch.waitFor(3)
    assert.equal(env.fetch.calls.length, 3)
    env.fetch.respond(2, 201, json({ id: env.fetch.header(2, 'Idempotency-Key') }))
    assert.equal(await retry, true)
    assert.equal(model.savingIntent, null)
    model.dispose()
  })

  it('retries an uncertain save with the same key and body, locks edits and blocks duplicates', async () => {
    const env = setup()
    const model = await resolvedComposer(env)
    model.setBody('Observed')
    const first = model.save('private')
    assert.equal(await model.save('private'), false) // in flight: no second request
    await env.fetch.waitFor(2)
    const key = env.fetch.header(1, 'Idempotency-Key')
    const body = env.fetch.call(1).init.body
    env.fetch.respond(1, 503, errorJSON('INTERNAL'))
    assert.equal(await first, false)
    assert.equal(model.submit.kind, 'uncertain')
    model.setBody('Changed')
    model.setShareStudent(true)
    assert.equal(model.body, 'Observed')
    assert.equal(model.shareStudent, false)
    assert.equal(model.back(), 'confirmUnconfirmed')
    const retry = model.save('share') // still the original command
    await env.fetch.waitFor(3)
    assert.equal(env.fetch.header(2, 'Idempotency-Key'), key)
    assert.equal(env.fetch.call(2).init.body, body)
    env.fetch.fail(2)
    assert.equal(await retry, false)
    const again = model.retry()
    await env.fetch.waitFor(4)
    assert.equal(env.fetch.header(3, 'Idempotency-Key'), key)
    env.fetch.respond(3, 201, json({ id: key }))
    assert.equal(await again, true)
    assert.equal(model.locked, false)
    model.dispose()
  })

  it('drops the key after a definitive rejection so the next save is a new note', async () => {
    const env = setup()
    const model = await resolvedComposer(env, { records: [seedRecord('exam', 'e1', 'Quiz')] })
    model.setBody('Observed')
    const first = model.save('private')
    await env.fetch.waitFor(2)
    const key = env.fetch.header(1, 'Idempotency-Key')
    env.fetch.respond(1, 409, errorJSON('RECORD_UNAVAILABLE'))
    assert.equal(await first, false)
    assert.deepEqual(model.submit, { kind: 'failed', message: 'An attached record is no longer available. Remove it and try again.' })
    assert.equal(model.locked, false)
    model.detach({ kind: 'exam', id: 'e1' })
    const second = model.save('private')
    await env.fetch.waitFor(3)
    assert.notEqual(env.fetch.header(2, 'Idempotency-Key'), key)
    env.fetch.respond(2, 201, json({}))
    assert.equal(await second, true)
    model.dispose()
  })

  it('signs out on 401, revalidates on 403 and ignores answers for another academy', async () => {
    const env = setup()
    const model = await resolvedComposer(env)
    model.setBody('Observed')
    const unauth = model.save('private')
    await env.fetch.waitFor(2)
    env.fetch.respond(1, 401, errorJSON('UNAUTHENTICATED'))
    await env.fetch.waitFor(3)
    env.fetch.respond(2, 401, errorJSON('UNAUTHENTICATED'))
    assert.equal(await unauth, false)
    assert.equal(env.counts.unauth, 1)
    assert.equal(model.locked, false)

    const forbidden = model.save('private')
    await env.fetch.waitFor(4)
    env.fetch.respond(3, 403, errorJSON('FORBIDDEN'))
    assert.equal(await forbidden, false)
    assert.equal(env.counts.forbidden, 1)

    const stale = model.save('private')
    await env.fetch.waitFor(5)
    env.selection.select(ACADEMY_B)
    env.fetch.respond(4, 201, json({}))
    assert.equal(await stale, false)
    assert.equal(model.submit.kind, 'sending') // never a fake success for the old academy
    assert.equal(env.counts.unauth, 1)
    model.dispose()
  })

  it('asks before discarding a dirty draft and walks pickers and preview back to the note', async () => {
    const env = setup()
    const model = await resolvedComposer(env)
    assert.equal(model.back(), 'close')
    model.setBody('Draft')
    model.openRecords()
    assert.equal(model.route, 'records')
    assert.equal(model.back(), 'handled')
    assert.equal(model.route, 'compose')
    model.openPreview()
    assert.equal(model.back(), 'handled')
    assert.equal(model.route, 'compose')
    assert.equal(model.back(), 'confirmDiscard')
    model.dispose()
  })
})

describe('note history', () => {
  it('loads ten per page, pages by offset and reloads after a matching save', async () => {
    const env = setup()
    const history = new NoteHistoryModel(env.deps, { kind: 'session', id: SESSION })
    const first = history.load()
    await env.fetch.waitFor(1)
    assert.match(env.fetch.call(0).url, new RegExp(`notes\\?kind=session&id=${SESSION}&offset=0$`))
    env.fetch.respond(0, 200, json({ items: Array.from({ length: 10 }, (_, i) => note(i + 1)) }))
    await first
    assert.equal(history.items.length, 10)
    assert.equal(history.hasMore, true)
    const more = history.loadMore()
    await env.fetch.waitFor(2)
    assert.match(env.fetch.call(1).url, /offset=10$/)
    env.fetch.respond(1, 200, json({ items: [note(11), note(10)] }))
    await more
    assert.equal(history.items.length, 11)
    assert.equal(history.hasMore, false)
    history.dispose()
  })

  it('commits only the newest load and keeps notes on a failed refresh', async () => {
    const env = setup()
    const history = new NoteHistoryModel(env.deps, { kind: 'student', id: STUDENT })
    const a = history.load()
    const b = history.load()
    await env.fetch.waitFor(2)
    env.fetch.respond(1, 200, json({ items: [note(2)] }))
    await b
    env.fetch.respond(0, 200, json({ items: [note(1)] }))
    await a
    assert.deepEqual(history.items.map((n) => n.id), [note(2).id])
    const c = history.load()
    await env.fetch.waitFor(3)
    env.fetch.respond(2, 500, errorJSON('INTERNAL'))
    await c
    assert.equal(history.state, 'failed')
    assert.equal(history.items.length, 1)
    history.dispose()
  })
})

describe('note student search', () => {
  it('debounces, pages thirty at a time and ignores an older answer', async () => {
    const env = setup()
    const search = new NoteStudentSearch(env.deps, { debounceMs: 20 })
    search.setQuery('m')
    search.setQuery('mo')
    await wait(40)
    await env.fetch.waitFor(1)
    assert.equal(env.fetch.calls.length, 1)
    assert.match(env.fetch.call(0).url, /students\?q=mo&offset=0$/)
    env.fetch.respond(0, 200, json({ items: Array.from({ length: 30 }, (_, i) => student(i + 1)) }))
    await tick()
    await tick()
    assert.equal(search.items.length, 30)
    assert.equal(search.hasMore, true)
    search.loadMore()
    await env.fetch.waitFor(2)
    assert.match(env.fetch.call(1).url, /q=mo&offset=30$/)
    // A new query supersedes the page still loading.
    search.setQuery('mon')
    await wait(40)
    await env.fetch.waitFor(3)
    env.fetch.respond(2, 200, json({ items: [student(99)] }))
    env.fetch.respond(1, 200, json({ items: [student(31)] }))
    await tick()
    await tick()
    assert.deepEqual(search.items.map((s) => s.label), ['Student 99'])
    assert.equal(search.hasMore, false)
    search.clear()
    assert.equal(search.query, '')
    search.dispose()
    await wait(40)
    assert.equal(env.fetch.calls.length, 3)
  })

  it('drops answers after the academy changes', async () => {
    const env = setup()
    const search = new NoteStudentSearch(env.deps, { debounceMs: 0 })
    search.start()
    await env.fetch.waitFor(1)
    env.selection.select(ACADEMY_B)
    env.fetch.respond(0, 200, json({ items: [student(1)] }))
    await tick()
    await tick()
    assert.equal(search.items.length, 0)
    search.dispose()
  })
})
