import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sameTabScene } from './tabScene.ts'

const a = 'a'
const b = 'b'

test('a hidden tab skips shell re-renders, including the one that hides it', () => {
  assert.equal(sameTabScene({ active: false, revision: 'x:1', children: a }, { active: false, revision: 'x:1', children: b }), true)
  assert.equal(sameTabScene({ active: true, revision: 'x:1', children: a }, { active: false, revision: 'x:1', children: b }), true)
})

test('the selected tab renders new content, and a tab being selected renders its latest content', () => {
  assert.equal(sameTabScene({ active: true, revision: 'x:1', children: a }, { active: true, revision: 'x:1', children: b }), false)
  assert.equal(sameTabScene({ active: true, revision: 'x:1', children: a }, { active: true, revision: 'x:1', children: a }), true)
  assert.equal(sameTabScene({ active: false, revision: 'x:1', children: a }, { active: true, revision: 'x:1', children: a }), false)
})

test('a revision change (another academy) re-renders hidden tabs too', () => {
  assert.equal(sameTabScene({ active: false, revision: 'x:1', children: a }, { active: false, revision: 'y:2', children: b }), false)
})
