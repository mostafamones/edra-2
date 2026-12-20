// Run: node --test src/features/assignments/corrections.test.ts
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { errorJSON } from '../../core/testing.ts'
import { decodeDetail, decodeStudent, studentStatus } from './api.ts'
import { AssignmentsModel } from './assignments.ts'
import { MarkingModel } from './marking.ts'
import { DETAIL, Harness, page, saved, student, summary } from './testing.ts'
import { WorkspaceModel } from './workspace.ts'

const base = JSON.parse(DETAIL)
/** Work has begun: a manager may correct; q2 is excluded (numbers unchanged). */
const corrected = (o: { correct?: boolean; revision?: number; excludeQ1?: boolean } = {}) => JSON.stringify({
  ...base,
  scoring_revision: o.revision ?? 2,
  has_activity: true,
  actions: { ...base.actions, correct: o.correct ?? true },
  parts: base.parts.map((p: { id: string; questions: { id: string }[] }) => p.id !== 'p1' ? p : {
    ...p, questions: p.questions.map((q) => ({ ...q, excluded: q.id === 'q2' || (q.id === 'q1' && !!o.excludeQ1) })),
  }),
})

async function workspace(detail = corrected()) {
  const h = new Harness()
  const model = new WorkspaceModel(summary, h.context, new AssignmentsModel(h.env))
  const load = model.load()
  await h.fetch.waitFor(1)
  h.fetch.respond(0, 200, detail)
  await h.fetch.waitFor(2)
  h.fetch.respond(1, 200, page([student('s1')]))
  await load
  return { h, model }
}

/** Answers the reload that follows a landed correction (detail, then students). */
async function answerReload(h: Harness, from: number, detail: string) {
  await h.fetch.waitFor(from + 1)
  h.fetch.respond(from, 200, detail)
  await h.fetch.waitFor(from + 2)
  h.fetch.respond(from + 1, 200, page([student('s1', { publication: 'pending_correction' })]))
}

describe('assignment answer key', () => {
  test('is offered only when the server grants corrections; the authoring entry points are gone', async () => {
    const { model } = await workspace(corrected({ correct: false }))
    assert.equal(model.corrections, null)
    assert.equal('onEdit' in model, false)
    const legacy = await workspace(DETAIL) // older servers send no `correct`: nothing is offered
    assert.equal(legacy.model.corrections, null)
  })

  test('lists original numbers, current keys and exclusions', async () => {
    const { model } = await workspace()
    const c = model.corrections!
    const choices = c.basis.questions.filter((q) => q.partId === 'p1')
    assert.deepEqual(choices.map((q) => [q.number, q.excluded, q.choices.find((x) => x.correct)?.letter]), [[1, false, 'A'], [2, true, 'B']])
    assert.equal(c.basis.questions.filter((q) => q.partId === 'p2').every((q) => !q.choice), true)
    assert.equal(c.basis.revision, 2)
  })

  test('a key correction sends the reviewed revision with a key, then refreshes the workspace', async () => {
    const { h, model } = await workspace()
    const c = model.corrections!
    c.select('q1')
    c.choose('c1a') // the current key is not a change
    assert.equal(c.choice, null)
    c.choose('c1b')
    assert.match(c.impact('key'), /from A to B/)
    assert.match(c.impact('key'), /official until you announce/)
    const send = c.correctKey()
    await h.fetch.waitFor(3)
    assert.equal(h.path(2).pathname, '/api/v1/assignments/asg/corrections')
    assert.deepEqual(h.body(2), { kind: 'key', question_id: 'q1', choice_id: 'c1b', expected_scoring_revision: 2 })
    assert.ok(h.key(2))
    h.fetch.respond(2, 200, corrected({ revision: 3 }).replace('"actions"', '"ignored"'))
    assert.equal(await send, true)
    assert.equal(c.notice, 'Answer key corrected for question 1.')
    assert.equal(c.selected, null)
    assert.equal(model.actions.correct, true) // a command answer never drops the permission read
    await answerReload(h, 3, corrected({ revision: 3 }))
    await new Promise((r) => setImmediate(r))
    assert.equal(c.basis.revision, 3)
    assert.equal(model.students[0]!.publicationState, 'pending_correction')
  })

  test('an unanswered exclusion retries the same body and key; the confirmation names re-marking and the maximum', async () => {
    const { h, model } = await workspace()
    const c = model.corrections!
    c.select('w3')
    assert.match(c.impact('exclusion'), /from 26 to 24/)
    assert.match(c.impact('exclusion'), /Fast-marked totals in Written need re-marking/)
    assert.match(c.impact('exclusion'), /can't be undone/)
    const first = c.exclude()
    await h.fetch.waitFor(3)
    h.fetch.fail(2)
    assert.equal(await first, false)
    assert.equal(c.status.kind, 'uncertain')
    assert.equal(c.locked, true)
    c.select(null) // can't leave an unconfirmed command
    assert.equal(c.selected, 'w3')
    const retry = c.retry()
    await h.fetch.waitFor(4)
    assert.equal(h.key(3), h.key(2))
    assert.equal(h.fetch.call(3).init.body, h.fetch.call(2).init.body)
    h.fetch.respond(3, 200, corrected({ revision: 3 }))
    assert.equal(await retry, true)
    assert.equal(c.notice, 'Question 3 excluded.')
  })

  test('a changed basis keeps the selection, shows the latest and needs a deliberate review before a new correction', async () => {
    const { h, model } = await workspace()
    const c = model.corrections!
    c.select('q1')
    c.choose('c1b')
    const send = c.correctKey()
    await h.fetch.waitFor(3)
    h.fetch.respond(2, 409, errorJSON('ASSIGNMENT_CONFLICT'))
    await answerReload(h, 3, corrected({ revision: 4 }))
    assert.equal(await send, false)
    assert.equal(c.selected, 'q1')
    assert.equal(c.choice, 'c1b')
    assert.equal(c.stale, true)
    assert.equal(await c.correctKey(), false) // refused until reviewed
    assert.equal(h.fetch.calls.length, 5)
    c.review()
    const again = c.correctKey()
    await h.fetch.waitFor(6)
    assert.deepEqual(h.body(5), { kind: 'key', question_id: 'q1', choice_id: 'c1b', expected_scoring_revision: 4 })
    assert.notEqual(h.key(5), h.key(2)) // a new correction, not a replay
    h.fetch.respond(5, 200, corrected({ revision: 5 }))
    assert.equal(await again, true)
  })

  test('a refused correction (not a manager) is reported without revalidating the academy; excluded questions offer nothing', async () => {
    const { h, model } = await workspace()
    const c = model.corrections!
    c.select('q2')
    assert.equal(c.excludeBlocker(), 'Already excluded')
    assert.equal(await c.exclude(), false)
    c.choose('c2a')
    assert.equal(c.choice, null)
    c.select('q1')
    const send = c.exclude()
    await h.fetch.waitFor(3)
    h.fetch.respond(2, 403, errorJSON('FORBIDDEN'))
    assert.equal(await send, false)
    assert.deepEqual(c.status, { kind: 'failed', message: "You can't correct this assignment's scoring." })
    assert.deepEqual(h.forbidden, [])
  })

  test('answers for another academy selection never commit', async () => {
    const { h, model } = await workspace()
    const c = model.corrections!
    c.select('q1')
    c.choose('c1b')
    const send = c.correctKey()
    await h.fetch.waitFor(3)
    h.selection.select('B')
    h.fetch.respond(2, 200, corrected({ revision: 3 }))
    assert.equal(await send, false)
    assert.equal(c.basis.revision, 2)
    assert.equal(h.fetch.calls.length, 3)
    assert.deepEqual(h.signedOut, [])
  })

  test('a sending or unconfirmed correction locks the sheet until it lands; Retry repeats it', async () => {
    const { h, model } = await workspace()
    const c = model.corrections!
    c.select('q1')
    c.choose('c1b')
    const send = c.correctKey()
    assert.equal(c.locked, true)
    c.select(null) // Back is inert while sending
    assert.equal(c.selected, 'q1')
    await h.fetch.waitFor(3)
    h.fetch.fail(2)
    assert.equal(await send, false)
    assert.equal(c.locked, true)
    const retry = c.retry()
    await h.fetch.waitFor(4)
    assert.equal(h.key(3), h.key(2))
    h.fetch.respond(3, 200, corrected({ revision: 3 }))
    assert.equal(await retry, true)
    assert.equal(c.locked, false)
  })

  test('a 401 drops the command and signs out; a stale 401 does neither', async () => {
    const { h, model } = await workspace()
    const c = model.corrections!
    c.select('q1')
    c.choose('c1b')
    const send = c.correctKey()
    await h.fetch.waitFor(3)
    h.fetch.respond(2, 401, '')
    await h.fetch.waitFor(4)
    h.fetch.respond(3, 401, '')
    assert.equal(await send, false)
    assert.deepEqual(c.status, { kind: 'failed', message: 'Your session ended. Sign in again.' })
    assert.equal(c.locked, false, 'nothing is owed to a later account')
    assert.equal(await c.retry(), false)
    assert.equal(h.fetch.calls.length, 4)
    assert.equal(h.signedOut.length, 1)

    const stale = await workspace()
    const d = stale.model.corrections!
    d.select('q1')
    d.choose('c1b')
    const late = d.correctKey()
    await stale.h.fetch.waitFor(3)
    stale.h.selection.select('B')
    stale.h.fetch.respond(2, 401, '')
    assert.equal(await late, false)
    assert.deepEqual(stale.h.signedOut, [])
  })
})

describe('marking after corrections', () => {
  const detail = decodeDetail(JSON.parse(corrected()))
  const make = (h: Harness, s: object) => {
    const savedStudents: unknown[] = []
    const model = new MarkingModel(h.env, { onDefaults: () => {}, onSaved: (x) => void savedStudents.push(x) }, detail, decodeStudent(s), h.context, 'p1', 'byQuestion')
    return { model, saved: savedStudents }
  }

  test('excluded questions keep their saved answer but are never entered, counted or sent', async () => {
    const h = new Harness()
    const { model } = make(h, student('s1', { answers: [{ question_id: 'q2', part_id: 'p1', choice_id: 'c2a', score: '0' }] }))
    assert.deepEqual(model.entry('q2'), { kind: 'choice', choiceId: 'c2a' })
    model.setEntry('q2', { kind: 'choice', choiceId: 'c2b' })
    assert.deepEqual(model.entry('q2'), { kind: 'choice', choiceId: 'c2a' })
    assert.equal(model.scoredQuestions.length, 1)
    model.setEntry('q1', { kind: 'choice', choiceId: 'c1b' })
    assert.equal(model.enteredCount, 1)
    const save = model.save()
    await h.fetch.waitFor(1)
    assert.deepEqual(h.body(0).answers, [{ question_id: 'q1', choice_id: 'c1b' }])
    h.fetch.respond(0, 200, saved(student('s1', { version: 2 })))
    assert.equal(await save, true)
  })

  test('a fast total awaiting re-marking starts empty, so entering the earlier mark re-marks it', async () => {
    const h = new Harness()
    const remark = student('s1', { marks: [{ part_id: 'p2', kind: 'mark', score: '10.00', reason: null, from_answers: false, requires_remark: true }], marking: 'partial' })
    assert.equal(studentStatus(decodeStudent(remark)), 'Needs re-marking')
    const { model } = make(h, remark)
    model.selectPart('p2')
    assert.equal(model.mode, 'fast')
    assert.equal(model.needsRemark, true)
    assert.equal(model.total.text, '')
    model.setTotal({ ...model.total, text: '10' })
    assert.equal(model.hasChanges, true)
    const save = model.save()
    await h.fetch.waitFor(1)
    assert.deepEqual(h.body(0).marks, [{ part_id: 'p2', score: '10' }])
    h.fetch.respond(0, 200, saved(student('s1', { version: 2 })))
    assert.equal(await save, true)
  })
})

describe('work status in marking', () => {
  const detail = decodeDetail(JSON.parse(DETAIL))
  const make = (h: Harness, s: object, d = detail) => {
    const savedStudents: unknown[] = []
    const model = new MarkingModel(h.env, { onDefaults: () => {}, onSaved: (x) => void savedStudents.push(x) }, d, decodeStudent(s), h.context, null, 'byQuestion')
    return { model, saved: savedStudents }
  }
  const work = (status: string, version: number) => ({ ...student('s1', { version }), work_status: status })

  test('offers what the domain allows: no new received work once closed, no missing or excused with marks', () => {
    const h = new Harness()
    const marked = make(h, student('s1', { marks: [{ part_id: 'p3', kind: 'mark', score: '5', reason: null }] })).model
    assert.deepEqual(marked.workOptions.map((o) => [o.status, o.disabled]), [['late', false], ['missing', true], ['excused', true], ['expected', true]])
    const closed = decodeDetail({ ...base, state: 'closed', actions: { mark: true, record_work: false, announce: true } })
    const waiting = make(h, work('expected', 1), closed).model
    assert.deepEqual(waiting.workOptions.map((o) => [o.status, o.disabled]), [['submitted', true], ['late', true], ['missing', false], ['excused', false]])
    const readOnly = make(h, student(), decodeDetail({ ...base, actions: { mark: false } })).model
    assert.deepEqual(readOnly.workOptions, [])
  })

  test('records against the version shown and refuses while marks are unsaved', async () => {
    const h = new Harness()
    const { model, saved: acknowledged } = make(h, work('expected', 3))
    model.setEntry('q1', { kind: 'choice', choiceId: 'c1a' })
    assert.equal(model.canRecordWork, false)
    assert.equal(await model.recordWork('missing'), false)
    model.discard()
    const send = model.recordWork('missing')
    await h.fetch.waitFor(1)
    assert.equal(h.path(0).pathname, '/api/v1/assignments/asg/students/s1/work')
    assert.deepEqual(h.body(0), { expected_version: 3, status: 'missing' })
    assert.equal(model.canEdit, false) // the version is moving
    h.fetch.respond(0, 200, JSON.stringify({ outcome: 'saved', student: work('missing', 4) }))
    assert.equal(await send, true)
    assert.equal(model.student.workStatus, 'missing')
    assert.equal(acknowledged.length, 1)
  })

  test('an unanswered change retries the same request; a conflict that already shows it counts as done', async () => {
    const h = new Harness()
    const { model } = make(h, work('expected', 3))
    const first = model.recordWork('submitted')
    await h.fetch.waitFor(1)
    h.fetch.fail(0)
    assert.equal(await first, false)
    assert.equal(model.workState.status, 'uncertain')
    assert.equal(model.needsLeaveConfirmation, true)
    const retry = model.retryWork()
    await h.fetch.waitFor(2)
    assert.equal(h.fetch.call(1).init.body, h.fetch.call(0).init.body)
    h.fetch.respond(1, 409, errorJSON('MARKS_CONFLICT', { current: work('submitted', 4) }))
    assert.equal(await retry, true)
    assert.equal(model.student.version, 4)
  })

  test('a conflicting change elsewhere shows the latest work; refusals keep their message', async () => {
    const h = new Harness()
    const { model } = make(h, work('expected', 3))
    const send = model.recordWork('excused')
    await h.fetch.waitFor(1)
    h.fetch.respond(0, 409, errorJSON('MARKS_CONFLICT', { current: work('late', 5) }))
    assert.equal(await send, false)
    assert.equal(model.student.workStatus, 'late')
    assert.equal(model.workState.status, 'failed')
    const refused = model.recordWork('expected')
    await h.fetch.waitFor(2)
    h.fetch.respond(1, 409, errorJSON('HAS_MARKS'))
    assert.equal(await refused, false)
    assert.deepEqual(model.workState, { status: 'failed', message: 'This student has marks. Clear them before recording the work as missing, excused or not received.' })
  })

  test('nothing dismisses or discards a work status in flight', async () => {
    const h = new Harness()
    const { model } = make(h, work('expected', 3))
    const send = model.recordWork('missing')
    assert.equal(model.isWorkSaving, true)
    assert.equal(model.isBusy, true)
    assert.equal(model.canDismiss, false)
    model.discard()
    assert.equal(model.isWorkSaving, true, 'Discard waits for the answer')
    assert.equal(await model.retryWork(), false, 'no second request while one is in flight')
    assert.equal(await model.save(), false)
    await h.fetch.waitFor(1)
    h.fetch.respond(0, 200, JSON.stringify({ outcome: 'saved', student: work('missing', 4) }))
    assert.equal(await send, true)
    assert.equal(model.canDismiss, true)
    assert.equal(h.fetch.calls.length, 1)
  })

  test('an unconfirmed work status offers Retry, not Save; leaving it deliberately rereads the students', async () => {
    const h = new Harness()
    const abandoned: number[] = []
    const model = new MarkingModel(h.env, { onDefaults: () => {}, onSaved: () => {}, onAbandoned: () => void abandoned.push(1) },
      detail, decodeStudent(work('expected', 3)), h.context, null, 'byQuestion')
    const first = model.recordWork('excused')
    await h.fetch.waitFor(1)
    h.fetch.fail(0)
    assert.equal(await first, false)
    assert.equal(model.isWorkUncertain, true)
    assert.equal(model.canDismiss, false)
    assert.equal(model.canRequestSave, false, 'Save has nothing to send')
    assert.equal(await model.save(), false)
    assert.equal(model.canEdit, false, 'no new marks while it is owed')
    model.discard()
    assert.equal(model.isWorkUncertain, false)
    assert.equal(model.canDismiss, true)
    assert.deepEqual(abandoned, [1])
    assert.equal(await model.retryWork(), false, 'nothing is owed after leaving it')
    assert.equal(h.fetch.calls.length, 1)
  })

  test('a 401 ends the work request and signs out; a stale answer does neither', async () => {
    const h = new Harness()
    const { model } = make(h, work('expected', 3))
    const send = model.recordWork('missing')
    await h.fetch.waitFor(1)
    h.fetch.respond(0, 401, '')
    await h.fetch.waitFor(2)
    h.fetch.respond(1, 401, '')
    assert.equal(await send, false)
    assert.deepEqual(model.workState, { status: 'failed', message: 'Your session ended. Sign in again.' })
    assert.equal(model.canDismiss, true)
    assert.equal(h.signedOut.length, 1)

    const s = new Harness()
    const late = make(s, work('expected', 3)).model
    const pending = late.recordWork('missing')
    await s.fetch.waitFor(1)
    s.selection.select('B')
    s.fetch.respond(0, 401, '')
    assert.equal(await pending, false)
    assert.deepEqual(s.signedOut, [])
  })
})

describe('leaving an unconfirmed assignment correction', () => {
  const settle = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r)) }

  test('offline: Retry repeats it; Close without confirming clears it at once, rereads, and a failed reread can be retried', async () => {
    const { h, model } = await workspace()
    const c = model.corrections!
    c.select('q1')
    c.choose('c1b')
    const send = c.correctKey()
    await h.fetch.waitFor(3)
    h.fetch.fail(2)
    assert.equal(await send, false)
    const retry = c.retry()
    await h.fetch.waitFor(4)
    assert.equal(h.key(3), h.key(2))
    assert.equal(h.fetch.call(3).init.body, h.fetch.call(2).init.body)
    assert.equal(c.abandon(), false, 'nothing leaves a correction while it sends')
    assert.equal(c.busy, true)
    h.fetch.fail(3)
    assert.equal(await retry, false)
    assert.equal(c.locked, true)

    assert.equal(c.abandon(), true)
    assert.equal(c.locked, false, 'the sheet may close at once, even offline')
    assert.deepEqual([c.selected, c.choice, c.status.kind], [null, null, 'idle'])
    assert.equal(c.recheck, 'loading')
    await h.fetch.waitFor(5)
    assert.equal(h.path(4).pathname, '/api/v1/assignments/asg')
    h.fetch.fail(4)
    await settle()
    assert.equal(c.recheck, 'failed')
    assert.equal(await c.retry(), false, 'no retry is owed afterwards')
    c.select('q1')
    c.choose('c1b')
    assert.equal(await c.correctKey(), false, 'a new correction waits for the latest basis')
    assert.equal(await c.exclude(), false)
    c.review()
    assert.equal(c.unsettled, true)
    assert.equal(h.fetch.calls.length, 5)

    const refresh = c.refresh()
    await answerReload(h, 5, corrected({ revision: 3 }))
    await refresh
    await settle()
    assert.equal(c.recheck, null)
    assert.equal(c.basis.revision, 3)
    assert.equal(c.stale, true, 'the kept selection reviews the latest basis first')
    assert.equal(model.students[0]!.publicationState, 'pending_correction')
    assert.equal(h.fetch.calls.filter((x) => x.init.method === 'POST').length, 2)
  })

  test('a read started before leaving never settles the recheck; only the reread after it does', async () => {
    const { h, model } = await workspace()
    const c = model.corrections!
    c.select('w3')
    const send = c.exclude()
    await h.fetch.waitFor(3)
    h.fetch.fail(2)
    await send
    const earlier = model.load() // e.g. a pull to refresh, still unanswered
    await h.fetch.waitFor(4)
    assert.equal(c.abandon(), true)
    await h.fetch.waitFor(5)
    h.fetch.respond(3, 200, corrected({ revision: 2 })) // the pre-correction basis, answered late
    assert.equal(await earlier, false)
    assert.equal(c.recheck, 'loading')
    assert.equal(c.basis.revision, 2)
    await answerReload(h, 4, corrected({ revision: 3 }))
    await settle()
    assert.equal(c.recheck, null)
    assert.equal(c.basis.revision, 3)
    assert.equal(c.reviewed, 3, 'nothing selected: the latest basis is the reviewed one')
  })

  test('leaving keeps an open marking draft and an announcement under review', async () => {
    const { h, model } = await workspace()
    model.open(decodeStudent(student('s1')), 'row')
    const marking = model.marking!
    marking.setFeedback('Good work')
    model.reviewAnnouncement([decodeStudent(student('s1', { marking: 'complete' }))])
    const c = model.corrections!
    c.select('q1')
    c.choose('c1b')
    const send = c.correctKey()
    await h.fetch.waitFor(3)
    h.fetch.fail(2)
    await send
    assert.equal(c.abandon(), true)
    await answerReload(h, 3, corrected({ revision: 3 }))
    await settle()
    assert.equal(model.marking, marking)
    assert.equal(marking.feedback, 'Good work')
    assert.ok(model.announcement)
  })
})
