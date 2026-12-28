import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseLateAfter } from './features/sessions/detail.ts'
import { normalizeCode } from './features/sessions/scanner.ts'
import { writeOutcome } from './features/sessions/outcome.ts'
import { normalizePhone, domesticPhone } from './features/students/present.ts'

test('staff phone normalization accepts local Egyptian input', () => assert.equal(normalizePhone('010 1234 5678'), '+201012345678'))
test('staff phone normalization rejects invalid prefixes', () => assert.equal(normalizePhone('0131234567'), null))
test('staff phone display groups digits', () => assert.equal(domesticPhone('+201012345678'), '010 1234 5678'))
test('session code normalization trims surrounding whitespace', () => assert.equal(normalizeCode(' 0042-ab '), '0042-AB'))
test('late threshold accepts zero', () => assert.equal(parseLateAfter('0'), 0))
test('late threshold rejects negative values', () => assert.equal(parseLateAfter('-1'), null))
test('late threshold rejects malformed values', () => assert.equal(parseLateAfter('abc'), null))
test('write outcomes expose uncertain mutations distinctly', () => {
  assert.equal(writeOutcome({ kind: 'network' }).kind, 'uncertain')
  assert.equal(writeOutcome({ kind: 'cancelled' }).kind, 'cancelled')
})
