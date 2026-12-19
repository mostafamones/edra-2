// Run: node --test src/platform/chrome/coverBack.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BackHandlers, coverBack } from './coverBack.ts'

test('Android Back on a cover goes to the content first and dismisses only when allowed', () => {
  const routed: string[] = []
  const handled = () => { routed.push('content'); return true }
  const unhandled = () => false
  // The announcements cover disables dismissal: Back reaches its routes instead of being swallowed.
  assert.equal(coverBack({ visible: true, handler: handled, dismissDisabled: true, requested: false }), 'handled')
  assert.deepEqual(routed, ['content'])
  assert.equal(coverBack({ visible: true, handler: null, dismissDisabled: true, requested: false }), 'ignore')
  assert.equal(coverBack({ visible: true, handler: unhandled, dismissDisabled: true, requested: false }), 'ignore')
  // Ordinary covers keep dismissing on an unhandled Back, once.
  assert.equal(coverBack({ visible: true, handler: null, dismissDisabled: false, requested: false }), 'dismiss')
  assert.equal(coverBack({ visible: true, handler: unhandled, dismissDisabled: false, requested: true }), 'ignore')
  // A closing cover ignores Back and never asks the content.
  assert.equal(coverBack({ visible: false, handler: handled, dismissDisabled: false, requested: false }), 'ignore')
  assert.deepEqual(routed, ['content'])
})

test('the newest registered handler answers and unregistering never drops another', () => {
  const handlers = new BackHandlers()
  const outer = () => true
  const inner = () => true
  const removeOuter = handlers.register(outer)
  const removeInner = handlers.register(inner)
  assert.equal(handlers.current, inner)
  // A re-render registers the new handler before the old one's cleanup runs in some orders.
  const next = () => true
  const removeNext = handlers.register(next)
  removeInner()
  assert.equal(handlers.current, next)
  removeNext()
  assert.equal(handlers.current, outer)
  removeOuter()
  assert.equal(handlers.current, null)
})
