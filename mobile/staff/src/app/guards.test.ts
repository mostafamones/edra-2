// Run: node --test src/app/guards.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { markingGuard } from '../features/assignments/assignments.ts'
import type { MarkingModel } from '../features/assignments/marking.ts'
import { recordGuardDialog, switchDialog } from './guards.ts'
import type { SwitchGuard } from './shell.ts'

type Fake = { isBusy: boolean; isSaving: boolean; isWorkSaving: boolean; hasChanges: boolean; isUncertain: boolean; needsLeaveConfirmation: boolean; canRequestSave: boolean; retried: number; retryWork: () => Promise<boolean> }
const marking = (o: Partial<Fake> = {}) => {
  const m: Fake = {
    isBusy: false, isSaving: false, isWorkSaving: false, hasChanges: false, isUncertain: false, needsLeaveConfirmation: false, canRequestSave: false, retried: 0,
    retryWork: async () => (m.retried++, false), ...o,
  }
  return m
}
const as = (m: Fake) => m as unknown as MarkingModel
const guard = (m: Fake, calls: string[]): SwitchGuard => ({
  academy: { id: 'b' } as SwitchGuard['academy'], marking: as(m), kind: markingGuard(as(m))!,
  save: async () => void calls.push('save'), retryWork: async () => void calls.push('retryWork'), discard: () => void calls.push('discard'),
})
const titles = (d: { actions: readonly { title: string }[] }) => d.actions.map((a) => a.title)
const records = (m: Fake | null) => ({ activeMarking: m && as(m), get leaveGuard() { return markingGuard(m && as(m)) } })

test('classifies what leaving the marking sheet runs into', () => {
  assert.equal(markingGuard(null), null)
  assert.equal(markingGuard(as(marking())), null)
  assert.equal(markingGuard(as(marking({ isBusy: true, isSaving: true, hasChanges: true }))), 'busy')
  assert.equal(markingGuard(as(marking({ isBusy: true, isWorkSaving: true, needsLeaveConfirmation: true }))), 'busy')
  assert.equal(markingGuard(as(marking({ hasChanges: true, needsLeaveConfirmation: true }))), 'marks')
  assert.equal(markingGuard(as(marking({ isUncertain: true, needsLeaveConfirmation: true }))), 'marks')
  assert.equal(markingGuard(as(marking({ needsLeaveConfirmation: true }))), 'work')
})

test('a request in flight only says it is finishing: no Save, Retry or Discard to press', () => {
  const calls: string[] = []
  const saving = switchDialog(guard(marking({ isBusy: true, isSaving: true, hasChanges: true }), calls))
  assert.equal(saving.title, 'Saving marks')
  assert.deepEqual(titles(saving), ['OK'])
  const work = switchDialog(guard(marking({ isBusy: true, isWorkSaving: true }), calls))
  assert.equal(work.title, 'Recording work status')
  assert.deepEqual(titles(work), ['OK'])
  work.actions[0]!.onPress?.()
  assert.deepEqual(calls, [])

  const record = recordGuardDialog(records(marking({ isBusy: true, isWorkSaving: true })), 'record')!
  assert.equal(record.title, 'Recording work status')
  assert.equal(record.message, 'Open this record when it finishes.')
  assert.deepEqual(titles(record), ['OK'])
})

test('an unconfirmed work status is named, never treated as unsaved marks', () => {
  const calls: string[] = []
  const m = marking({ needsLeaveConfirmation: true })
  const d = switchDialog(guard(m, calls))
  assert.equal(d.title, 'Work status not confirmed')
  assert.equal(d.message, 'It may already have applied.')
  assert.deepEqual(titles(d), ['Retry', 'Switch without confirming', 'Keep open'])
  d.actions[0]!.onPress?.()
  d.actions[1]!.onPress?.()
  assert.deepEqual(calls, ['retryWork', 'discard'])

  const state = records(m)
  const record = recordGuardDialog(state, 'assessment')!
  assert.equal(record.title, 'Work status not confirmed')
  assert.doesNotMatch(record.message ?? '', /unsaved/)
  assert.deepEqual(titles(record), ['Retry', 'OK'])
  record.actions[0]!.onPress?.()
  assert.equal(m.retried, 1)
  // Re-checked on press: a request now in flight is never repeated.
  m.isBusy = true
  record.actions[0]!.onPress?.()
  assert.equal(m.retried, 1)
})

test('unsaved marks keep Save / Discard / Keep editing; an unconfirmed save offers Retry', () => {
  const calls: string[] = []
  const d = switchDialog(guard(marking({ hasChanges: true, needsLeaveConfirmation: true, canRequestSave: true }), calls))
  assert.equal(d.title, 'Save marks before switching academy?')
  assert.deepEqual(titles(d), ['Save', 'Discard', 'Keep editing'])
  assert.equal(d.actions[0]!.disabled, false)
  const retry = switchDialog(guard(marking({ isUncertain: true, needsLeaveConfirmation: true, canRequestSave: true }), calls))
  assert.equal(retry.title, 'Marks not confirmed')
  assert.deepEqual(titles(retry), ['Retry', 'Discard', 'Keep editing'])

  assert.equal(recordGuardDialog(records(null), 'record'), null)
  assert.equal(recordGuardDialog(records(marking()), 'record'), null)
  const record = recordGuardDialog(records(marking({ hasChanges: true, needsLeaveConfirmation: true })), 'record')!
  assert.equal(record.title, 'Unsaved marks')
  assert.equal(record.message, 'Save or discard your unsaved assignment marks before opening this record.')
})
