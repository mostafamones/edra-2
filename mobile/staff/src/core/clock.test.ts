import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { clockDateTime, clockTime, setTimeFormat, wallClock, wallRange } from './clock.ts'

afterEach(() => setTimeFormat(null))

test('wall times follow the account format, 24-hour by default', () => {
  assert.equal(wallClock('16:05:00'), '16:05')
  assert.equal(wallClock('9:30'), '09:30')
  setTimeFormat('12h')
  assert.equal(wallClock('16:05:00'), '4:05 PM')
  assert.equal(wallClock('00:15'), '12:15 AM')
  assert.equal(wallClock('12:00'), '12:00 PM')
  assert.equal(wallClock('soon'), 'soon')
})

test('instants format in the given zone and format', () => {
  const at = '2026-12-13T14:05:00Z'
  assert.equal(clockTime(at, 'Africa/Cairo'), '16:05')
  assert.equal(clockTime(new Date('2026-12-13T22:00:00Z'), 'UTC'), '22:00')
  assert.equal(clockTime(new Date('2026-12-13T00:00:00Z'), 'UTC'), '00:00')
  setTimeFormat('12h')
  assert.equal(clockTime(at, 'Africa/Cairo'), '4:05 PM')
  assert.equal(clockDateTime(at, { day: 'numeric', month: 'short' }, 'Africa/Cairo'), 'Dec 13, 4:05 PM')
  assert.equal(clockTime('not a date'), '')
})

test('ranges write a shared AM/PM once; compact drops whole-hour minutes', () => {
  assert.equal(wallRange('18:00', '19:30'), '18:00–19:30')
  assert.equal(wallClock('16:00', { compact: true }), '16:00')
  setTimeFormat('12h')
  assert.equal(wallRange('18:00:00', '19:30:00'), '6:00–7:30 PM')
  assert.equal(wallRange('11:30', '13:00'), '11:30 AM–1:00 PM')
  assert.equal(wallClock('16:00', { compact: true }), '4pm')
  assert.equal(wallClock('17:30', { compact: true }), '5:30pm')
  assert.equal(wallClock('00:00', { compact: true }), '12am')
})
