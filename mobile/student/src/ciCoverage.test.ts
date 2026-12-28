import assert from 'node:assert/strict'
import { test } from 'node:test'
import { normalizeEgyptianPhone as normalizePhone } from './auth/phone.ts'
import { AccountScope } from './core/scope.ts'
import { classDate, chronological } from './features/attendance/present.ts'

test('student phone normalization accepts Arabic digits', () => assert.equal(normalizePhone('٠١٢٣٤٥٦٧٨٩٠'), '+201234567890'))
test('student phone normalization rejects short values', () => assert.equal(normalizePhone('123'), null))
test('account scopes have independent identities', () => assert.notEqual(new AccountScope('a').userId, new AccountScope('b').userId))
test('attendance dates use Cairo calendar day', () => assert.equal(classDate('2026-12-07T22:01:00Z').day, '8'))
test('attendance timeline sorts by instant', () => {
  const a = { startsAt: '2026-12-07T21:59:00Z' } as any
  const b = { startsAt: '2026-12-07T22:01:00Z' } as any
  assert.deepEqual(chronological([b, a]), [a, b])
})
test('student account scope can be ended and reports inactive', () => {
  const scope = new AccountScope('student-1')
  assert.equal(scope.isActive, true)
  scope.end()
  assert.equal(scope.isActive, false)
})
test('student account keys remain stable', () => assert.equal(new AccountScope('student-1').userId, new AccountScope('student-1').userId))
test('student attendance presentation keeps original rows immutable', () => {
  const row = { startsAt: '2026-12-07T22:01:00Z' } as any
  chronological([row]); assert.equal(row.startsAt, '2026-12-07T22:01:00Z')
})
