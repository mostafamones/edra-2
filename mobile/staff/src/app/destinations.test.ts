import assert from 'node:assert/strict'
import { test } from 'node:test'
import { barDestinations, DEFAULT_PREFS, destinationOf, moveTo, parseNavPrefs, pinnedInOrder, targetOf } from './destinations.ts'

test('the default order lists every destination and pins the first three', () => {
  assert.deepEqual(DEFAULT_PREFS.order, ['home', 'agenda', 'sessions', 'assessments', 'lessons', 'groups', 'students', 'concerns'])
  assert.deepEqual(pinnedInOrder(DEFAULT_PREFS), ['home', 'agenda', 'sessions'])
})

test('the first three rows are the bar, and an unpinned current destination takes the last slot', () => {
  const prefs = { order: ['home', 'agenda', 'students', 'sessions', 'assessments', 'lessons', 'groups', 'concerns'] as const }
  assert.deepEqual(barDestinations(prefs, 'agenda'), ['home', 'agenda', 'students'])
  assert.deepEqual(barDestinations(prefs, 'groups'), ['home', 'agenda', 'groups'])
})

test('stored preferences must be a complete order, else the default applies', () => {
  const good = { order: ['concerns', 'students', 'home', 'agenda', 'sessions', 'assessments', 'lessons', 'groups'] }
  assert.deepEqual(parseNavPrefs(JSON.stringify(good)), good)
  assert.deepEqual(pinnedInOrder(parseNavPrefs(good)), ['concerns', 'students', 'home'])
  for (const bad of [null, 'nope', '{}', { order: good.order.slice(1) }, { order: [...good.order.slice(1), 'home'] }, { order: [...good.order.slice(1), 'search'] }]) {
    assert.deepEqual(parseNavPrefs(bad), DEFAULT_PREFS)
  }
})

test('dragging a row moves it and shifts the rows between', () => {
  const order = DEFAULT_PREFS.order
  assert.deepEqual(moveTo(order, 6, 0).slice(0, 3), ['students', 'home', 'agenda'])
  assert.deepEqual(moveTo(order, 0, 2).slice(0, 3), ['agenda', 'sessions', 'home'])
  assert.deepEqual(moveTo(order, 3, 3), [...order])
  assert.deepEqual(moveTo(order, 3, 99), [...order])
  assert.equal(moveTo(order, 5, 1).length, order.length)
})

test('destinations map to a stack and view, and back', () => {
  assert.deepEqual(targetOf('agenda', { view: 'history', segment: 'lessons' }), { tab: 'teaching', view: 'agenda' })
  assert.deepEqual(targetOf('sessions', { view: 'history', segment: 'lessons' }), { tab: 'teaching', view: 'history' })
  assert.deepEqual(targetOf('sessions', { view: 'agenda', segment: 'lessons' }), { tab: 'teaching', view: 'history' })
  assert.deepEqual(targetOf('agenda', { view: 'schedules', segment: 'lessons' }), { tab: 'teaching', view: 'schedules' })
  assert.deepEqual(targetOf('assessments', { view: 'agenda', segment: 'exams' }), { tab: 'assessments', segment: 'exams' })
  assert.deepEqual(targetOf('assessments', { view: 'agenda', segment: 'lessons' }), { tab: 'assessments', segment: 'assessments' })
  assert.deepEqual(targetOf('students', { view: 'agenda', segment: 'lessons' }), { tab: 'students' })
  assert.equal(destinationOf('teaching', 'schedules', 'lessons'), 'agenda')
  assert.equal(destinationOf('teaching', 'history', 'lessons'), 'sessions')
  assert.equal(destinationOf('teaching', 'groups', 'lessons'), 'groups')
  assert.equal(destinationOf('assessments', 'agenda', 'exams'), 'assessments')
  assert.equal(destinationOf('assessments', 'agenda', 'lessons'), 'lessons')
  assert.equal(destinationOf('home', 'groups', 'exams'), 'home')
})
